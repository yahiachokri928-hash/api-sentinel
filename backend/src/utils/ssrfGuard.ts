import { lookup } from 'dns/promises';
import net from 'net';
import { env } from '../config/env';

const ALWAYS_BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.internal',
]);

const LOCAL_HOSTNAMES = new Set([
  'localhost',
  'host.docker.internal',
]);

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

function isLinkLocalMetadataIpv4(ip: string): boolean {
  const num = ipv4ToUint32(ip);
  if (num === null) return false;
  return ((num & 0xffff0000) >>> 0) === 0xa9fe0000; // 169.254.0.0/16
}

function isPrivateIpv4(ip: string): boolean {
  const num = ipv4ToUint32(ip);
  if (num === null) return false;
  return (
    ((num & 0xff000000) >>> 0) === 0x00000000 || // 0.0.0.0/8
    ((num & 0xff000000) >>> 0) === 0x0a000000 || // 10.0.0.0/8
    ((num & 0xffc00000) >>> 0) === 0x64400000 || // 100.64.0.0/10
    ((num & 0xff000000) >>> 0) === 0x7f000000 || // 127.0.0.0/8
    ((num & 0xffff0000) >>> 0) === 0xa9fe0000 || // 169.254.0.0/16
    ((num & 0xfff00000) >>> 0) === 0xac100000 || // 172.16.0.0/12
    ((num & 0xffff0000) >>> 0) === 0xc0a80000 || // 192.168.0.0/16
    (num >>> 24) >= 224 // multicast & reserved
  );
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateIpv4(mapped);
    }
    return true;
  }
  const firstGroup = lower.split(':')[0] || '0';
  const val = parseInt(firstGroup, 16);
  if (Number.isNaN(val)) return true;
  // fc00::/7 (unique local) and fe80::/10 (link-local)
  if ((val & 0xfe00) === 0xfc00) return true;
  if ((val & 0xffc0) === 0xfe80) return true;
  return false;
}

function isBlockedIp(ip: string, allowLocal: boolean): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    if (isLinkLocalMetadataIpv4(ip)) return true;
    return allowLocal ? false : isPrivateIpv4(ip);
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped) && isLinkLocalMetadataIpv4(mapped)) return true;
    }
    return allowLocal ? false : isPrivateIpv6(ip);
  }
  return false;
}

export class UnsafeUrlError extends Error {
  public readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

export async function assertSafeTargetUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UnsafeUrlError('Only http and https protocols are allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (ALWAYS_BLOCKED_HOSTS.has(hostname)) {
    throw new UnsafeUrlError(`Target host "${hostname}" is blocked by SSRF policy`);
  }

  if (!env.ALLOW_LOCAL_TARGETS) {
    if (
      LOCAL_HOSTNAMES.has(hostname) ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.localhost')
    ) {
      throw new UnsafeUrlError(`Local host "${hostname}" is blocked by SSRF policy`);
    }
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname, env.ALLOW_LOCAL_TARGETS)) {
      throw new UnsafeUrlError(`Target IP "${hostname}" is blocked by SSRF policy`);
    }
    return parsed;
  }

  if (!env.ALLOW_LOCAL_TARGETS) {
    let addresses: Array<{ address: string }>;
    try {
      addresses = await lookup(hostname, { all: true });
    } catch {
      return parsed; // Allow creating monitors for domains that resolve later
    }
    for (const entry of addresses) {
      if (isBlockedIp(entry.address, false)) {
        throw new UnsafeUrlError(
          `Host "${hostname}" resolves to a private IP blocked by SSRF policy`
        );
      }
    }
  }

  return parsed;
}
