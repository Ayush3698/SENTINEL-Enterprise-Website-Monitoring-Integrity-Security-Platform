import dns from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { env } from '../config/env.js';
import { Errors } from './httpError.js';

export interface ValidatedTarget {
  url: URL;
  hostname: string;
  port: number;
  resolvedIp: string;
  family: 4 | 6;
  isDemoTarget: boolean;
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const ALLOWED_PUBLIC_PORTS = new Set([80, 443]);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

const BLOCKED_IPV4_RANGES = new Set([
  'unspecified',
  'broadcast',
  'multicast',
  'linkLocal',
  'loopback',
  'private',
  'reserved',
  'carrierGradeNat',
]);

const BLOCKED_IPV6_RANGES = new Set([
  'unspecified',
  'linkLocal',
  'multicast',
  'loopback',
  'uniqueLocal',
  'reserved',
  'discard',
  'benchmarking',
  'orchid2',
]);

/**
 * Checks whether an IPv4 or IPv6 address (including IPv4-mapped IPv6 addresses)
 * falls inside any non-public, internal, loopback, link-local, metadata, or reserved range.
 */
export function isBlockedIp(rawIp: string): { blocked: boolean; reason?: string } {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '');
  if (!ipaddr.isValid(cleaned)) {
    return { blocked: true, reason: `Invalid IP address: ${cleaned}` };
  }

  let parsed = ipaddr.parse(cleaned);

  // Unwrap IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:169.254.169.254
  if (parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).isIPv4MappedAddress()) {
    parsed = (parsed as ipaddr.IPv6).toIPv4Address();
  }

  if (parsed.kind() === 'ipv4') {
    const v4 = parsed as ipaddr.IPv4;
    const range = v4.range();
    if (BLOCKED_IPV4_RANGES.has(range)) {
      return { blocked: true, reason: `Blocked IPv4 range: ${range} (${cleaned})` };
    }
    const octets = v4.octets;
    // Explicitly guard cloud metadata endpoint 169.254.169.254 & 100.64.0.0/10
    if (octets[0] === 169 && octets[1] === 254) {
      return { blocked: true, reason: `Blocked link-local / cloud metadata IP (${cleaned})` };
    }
    if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) {
      return { blocked: true, reason: `Blocked CGNAT IP (${cleaned})` };
    }
    if (octets[0] === 0) {
      return { blocked: true, reason: `Blocked unspecified network (${cleaned})` };
    }
    return { blocked: false };
  }

  const v6 = parsed as ipaddr.IPv6;
  const range = v6.range();
  if (BLOCKED_IPV6_RANGES.has(range)) {
    return { blocked: true, reason: `Blocked IPv6 range: ${range} (${cleaned})` };
  }
  return { blocked: false };
}

// TODO: RE-ENABLE BEFORE PRODUCTION — remove TEMP_LOCAL_TESTING_MODE alias allowance when done testing localhost:8000.
function getLocalDemoHostAliases(): Set<string> {
  const configured = env.SCANNER_DEMO_TARGET_HOST.trim().toLowerCase();
  const aliases = new Set<string>([configured]);
  if (env.TEMP_LOCAL_TESTING_MODE && env.NODE_ENV !== 'production') {
    const colonIdx = configured.lastIndexOf(':');
    if (colonIdx !== -1) {
      const host = configured.slice(0, colonIdx);
      const port = configured.slice(colonIdx + 1);
      if (host === 'localhost') aliases.add(`127.0.0.1:${port}`);
      if (host === '127.0.0.1') aliases.add(`localhost:${port}`);
    }
  }
  return aliases;
}

export function isLocalTestWebsite(domain: string, primaryUrl?: string): boolean {
  if (env.NODE_ENV === 'production') return false;
  if (!env.SCANNER_ALLOW_LOCAL_DEMO_TARGET && !env.TEMP_LOCAL_TESTING_MODE) return false;
  const aliases = getLocalDemoHostAliases();
  const normDomain = domain.trim().toLowerCase();
  if (aliases.has(normDomain)) return true;
  if (primaryUrl) {
    try {
      const u = new URL(primaryUrl);
      const hostWithPort = u.port ? `${u.hostname}:${u.port}` : u.hostname;
      if (aliases.has(hostWithPort.toLowerCase())) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function isLocalDemoHostAllowed(url: URL): boolean {
  if (env.NODE_ENV === 'production') {
    return false;
  }
  if (!env.SCANNER_ALLOW_LOCAL_DEMO_TARGET && !env.TEMP_LOCAL_TESTING_MODE) {
    return false;
  }
  const hostWithPort = (url.port ? `${url.hostname}:${url.port}` : url.hostname).toLowerCase();
  return getLocalDemoHostAliases().has(hostWithPort);
}

export function assertMatchesAllowedDomain(url: URL, allowedDomain: string): void {
  const targetHost = url.hostname.toLowerCase();
  const targetHostWithPort = url.port ? `${targetHost}:${url.port}` : targetHost;
  const normalizedAllowed = allowedDomain.toLowerCase().trim();

  // Exact match or subdomain of the verified registered domain (without port mismatch)
  if (normalizedAllowed.includes(':')) {
    if (targetHostWithPort !== normalizedAllowed) {
      throw Errors.ssrfBlocked(`Host ${targetHostWithPort} is outside approved scan domain ${normalizedAllowed}`);
    }
    return;
  }
  if (targetHost !== normalizedAllowed && !targetHost.endsWith(`.${normalizedAllowed}`)) {
    throw Errors.ssrfBlocked(`Host ${targetHost} is outside approved scan domain ${normalizedAllowed}`);
  }
}

export async function validateOutboundUrl(
  rawUrl: string,
  options: {
    allowedDomain?: string;
    allowDemoTarget?: boolean;
    dnsLookup?: (hostname: string) => Promise<{ address: string; family: number }[]>;
  } = {}
): Promise<ValidatedTarget> {
  if (env.SCANNER_KILL_SWITCH) {
    throw Errors.scannerDisabled();
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw Errors.ssrfBlocked('Malformed URL');
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw Errors.ssrfBlocked(`Disallowed URL protocol: ${url.protocol}`);
  }

  if (url.username || url.password) {
    throw Errors.ssrfBlocked('Embedded credentials in URLs are prohibited');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;

  // Development-only exception strictly pinned to the controlled local demo target host:port
  const demoAllowed = (options.allowDemoTarget ?? true) && isLocalDemoHostAllowed(url);
  if (demoAllowed) {
    if (options.allowedDomain) {
      assertMatchesAllowedDomain(url, options.allowedDomain);
    }
    return {
      url,
      hostname,
      port,
      resolvedIp: '127.0.0.1',
      family: 4,
      isDemoTarget: true,
    };
  }

  if (!ALLOWED_PUBLIC_PORTS.has(port)) {
    throw Errors.ssrfBlocked(`Disallowed target port: ${port}. Only ports 80 and 443 are permitted.`);
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw Errors.ssrfBlocked(`Hostname is blocked by SSRF policy: ${hostname}`);
  }

  if (options.allowedDomain) {
    assertMatchesAllowedDomain(url, options.allowedDomain);
  }

  // Literal IP check
  if (net.isIP(hostname) !== 0) {
    const check = isBlockedIp(hostname);
    if (check.blocked) {
      throw Errors.ssrfBlocked(check.reason || 'Blocked literal IP address');
    }
    return {
      url,
      hostname,
      port,
      resolvedIp: hostname,
      family: net.isIP(hostname) === 6 ? 6 : 4,
      isDemoTarget: false,
    };
  }

  // Resolve ALL A/AAAA records and verify every single one is publicly routable
  const lookupFn =
    options.dnsLookup ?? ((host: string) => dns.lookup(host, { all: true, verbatim: true }));

  let records: { address: string; family: number }[];
  try {
    records = await lookupFn(hostname);
  } catch {
    throw Errors.ssrfBlocked(`DNS resolution failed for ${hostname}`);
  }

  if (!records || records.length === 0) {
    throw Errors.ssrfBlocked(`No DNS records resolved for ${hostname}`);
  }

  for (const record of records) {
    const check = isBlockedIp(record.address);
    if (check.blocked) {
      throw Errors.ssrfBlocked(
        `DNS for ${hostname} resolved to blocked address: ${check.reason}`
      );
    }
  }

  const first = records[0]!;
  return {
    url,
    hostname,
    port,
    resolvedIp: first.address,
    family: first.family === 6 ? 6 : 4,
    isDemoTarget: false,
  };
}
