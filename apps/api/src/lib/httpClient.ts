import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { env } from '../config/env.js';
import { Errors } from './httpError.js';
import { validateOutboundUrl, type ValidatedTarget } from './ssrfGuard.js';

export interface SafeFetchResult {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  finalUrl: string;
  redirectChain: { url: string; status: number; location?: string }[];
  responseTimeMs: number;
  bytesRead: number;
}

export interface SafeFetchOptions {
  allowedDomain?: string;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  method?: 'GET' | 'HEAD';
}

function pinnedLookup(resolvedIp: string, family: 4 | 6): LookupFunction {
  return (_hostname, opts, cb) => {
    // Node 20+/26 autoSelectFamily passes { all: true } and expects an array of { address, family } records.
    if (opts && typeof opts === 'object' && opts.all) {
      cb(null, [{ address: resolvedIp, family }]);
      return;
    }
    cb(null, resolvedIp, family);
  };
}

function singleRequest(
  target: ValidatedTarget,
  opts: { timeoutMs: number; maxBytes: number; method: 'GET' | 'HEAD' }
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const client = target.url.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: target.url.protocol,
        hostname: target.hostname,
        port: target.port,
        path: `${target.url.pathname}${target.url.search}`,
        method: opts.method,
        timeout: opts.timeoutMs,
        lookup: pinnedLookup(target.resolvedIp, target.family),
        headers: {
          'User-Agent': env.SCANNER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'Accept-Encoding': 'identity',
          Host: target.url.host,
        },
        servername: target.hostname,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;

        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > opts.maxBytes) {
            req.destroy();
            reject(Errors.badRequest(`Response exceeded maximum allowed size (${opts.maxBytes} bytes)`));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });

        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${opts.timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * Performs a bounded HTTP/HTTPS fetch with:
 * - DNS rebinding protection (pinned IP per request)
 * - Full SSRF validation before the initial request AND on every redirect hop
 * - Response size limits, redirect count limits, and strict timeouts
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = Math.min(options.timeoutMs ?? env.SCANNER_HTTP_TIMEOUT_MS, 30000);
  const maxRedirects = Math.min(options.maxRedirects ?? env.SCANNER_MAX_REDIRECTS, 10);
  const maxBytes = Math.min(options.maxBytes ?? env.SCANNER_MAX_RESPONSE_BYTES, 20_000_000);
  const method = options.method ?? 'GET';

  const start = Date.now();
  let currentUrl = rawUrl;
  const redirectChain: { url: string; status: number; location?: string }[] = [];

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateOutboundUrl(currentUrl, {
      allowedDomain: options.allowedDomain,
    });

    const res = await singleRequest(validated, { timeoutMs, maxBytes, method });
    const location = typeof res.headers.location === 'string' ? res.headers.location : undefined;

    if (res.statusCode >= 300 && res.statusCode < 400 && location) {
      redirectChain.push({ url: currentUrl, status: res.statusCode, location });
      if (hop === maxRedirects) {
        throw Errors.badRequest(`Maximum redirect limit (${maxRedirects}) exceeded`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    const normalizedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers)) {
      if (Array.isArray(v)) normalizedHeaders[k.toLowerCase()] = v.join(', ');
      else if (typeof v === 'string') normalizedHeaders[k.toLowerCase()] = v;
    }

    return {
      statusCode: res.statusCode,
      headers: normalizedHeaders,
      body: res.body,
      finalUrl: currentUrl,
      redirectChain,
      responseTimeMs: Date.now() - start,
      bytesRead: res.body.length,
    };
  }

  throw Errors.badRequest('Redirect loop detected');
}
