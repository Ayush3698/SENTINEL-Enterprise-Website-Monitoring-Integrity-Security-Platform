import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../../config/env.js';
import { decryptBuffer, encryptBuffer, sha256Hex } from '../../lib/crypto.js';

export interface StoredObjectMeta {
  storageProvider: 'local' | 's3';
  storageKey: string;
  sha256Digest: string;
  fileSizeBytes: number;
}

class StorageService {
  private s3Client: S3Client | null = null;
  private localBaseDir: string;

  constructor() {
    // Always resolve relative LOCAL_STORAGE_DIR against apps/api root (works identically from root, apps/api, src/, and dist/)
    const apiPackageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    this.localBaseDir = path.isAbsolute(env.LOCAL_STORAGE_DIR)
      ? env.LOCAL_STORAGE_DIR
      : path.resolve(apiPackageRoot, env.LOCAL_STORAGE_DIR);
    if (env.STORAGE_PROVIDER === 's3') {
      this.s3Client = new S3Client({
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT || undefined,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        credentials:
          env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
            ? {
                accessKeyId: env.S3_ACCESS_KEY_ID,
                secretAccessKey: env.S3_SECRET_ACCESS_KEY,
              }
            : undefined,
      });
    }
  }

  private resolveSafeLocalPath(key: string): string {
    const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.includes('..')) {
      throw new Error('Invalid storage key: path traversal blocked');
    }
    const full = path.resolve(this.localBaseDir, normalized);
    if (!full.startsWith(this.localBaseDir + path.sep) && full !== this.localBaseDir) {
      throw new Error('Resolved path escapes storage base directory');
    }
    return full;
  }

  async putObject(key: string, plaintext: Buffer, contentType: string): Promise<StoredObjectMeta> {
    const sha256Digest = sha256Hex(plaintext);
    const fileSizeBytes = plaintext.length;

    if (env.STORAGE_PROVIDER === 's3' && this.s3Client) {
      const encrypted = encryptBuffer(plaintext);
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: key,
          Body: encrypted,
          ContentType: 'application/octet-stream',
          ServerSideEncryption: 'AES256',
          Metadata: {
            'sentinel-sha256': sha256Digest,
            'sentinel-content-type': contentType,
          },
        })
      );
      return { storageProvider: 's3', storageKey: key, sha256Digest, fileSizeBytes };
    }

    const fullPath = this.resolveSafeLocalPath(key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    const encrypted = encryptBuffer(plaintext);
    await fs.writeFile(fullPath, encrypted);
    return { storageProvider: 'local', storageKey: key, sha256Digest, fileSizeBytes };
  }

  async getObject(provider: string, key: string): Promise<Buffer> {
    if (provider === 's3' && this.s3Client) {
      const res = await this.s3Client.send(
        new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key })
      );
      const chunks: Uint8Array[] = [];
      for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
      }
      return decryptBuffer(Buffer.concat(chunks));
    }

    const fullPath = this.resolveSafeLocalPath(key);
    const raw = await fs.readFile(fullPath);
    return decryptBuffer(raw);
  }

  async deleteObject(provider: string, key: string): Promise<void> {
    if (provider === 's3' && this.s3Client) {
      await this.s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      return;
    }
    const fullPath = this.resolveSafeLocalPath(key);
    await fs.rm(fullPath, { force: true });
  }
}

export const storageService = new StorageService();
