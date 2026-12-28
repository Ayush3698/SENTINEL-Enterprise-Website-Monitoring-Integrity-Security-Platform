import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import crypto from 'node:crypto';
import { sha256Hex } from './crypto.js';

export interface TotpEnrollment {
  secretBase32: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
}

export async function generateTotpEnrollment(email: string, issuer = 'LaunchPixel SENTINEL'): Promise<TotpEnrollment> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  const otpauthUrl = totp.toString();
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 2,
    color: { dark: '#0f172a', light: '#f8fafc' },
  });
  return {
    secretBase32: secret.base32,
    otpauthUrl,
    qrCodeDataUrl,
  };
}

export function verifyTotpCode(secretBase32: string, code: string): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const totp = new OTPAuth.TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  const delta = totp.validate({ token: code, window: 1 });
  return delta !== null;
}

export function generateBackupCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${code.slice(0, 4)}-${code.slice(4)}`;
    plain.push(formatted);
    hashes.push(sha256Hex(formatted));
  }
  return { plain, hashes };
}

export function hashBackupCode(code: string): string {
  return sha256Hex(code.trim().toUpperCase());
}
