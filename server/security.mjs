import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ensureDataDirs, resolveDataDir } from './config.mjs';

const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

export function isValidProjectId(id) {
  return typeof id === 'string' && PROJECT_ID_RE.test(id);
}

/**
 * Ensures `childPath` resolves strictly inside `baseDir` (path-traversal guard).
 */
export function safeJoin(baseDir, ...segments) {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, ...segments);
  if (target === base) return target;
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return target;
}

/**
 * Loads or creates a persistent 32-byte random install token at ~/.subdrop/token (0600).
 */
export function getOrCreateInstallToken(dataDir = resolveDataDir()) {
  ensureDataDirs(dataDir);
  const tokenPath = path.join(dataDir, 'token');
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (/^[a-f0-9]{64}$/.test(existing)) {
      return existing;
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(tokenPath, token + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(tokenPath, 0o600);
  } catch {
    // ignore
  }
  return token;
}

export function verifyTokenConstantTime(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getAllowedHosts(port) {
  const p = Number(port);
  return new Set([
    `127.0.0.1:${p}`,
    `localhost:${p}`,
    `[::1]:${p}`,
  ]);
}

export function getAllowedOrigins(port) {
  const p = Number(port);
  return new Set([
    `http://127.0.0.1:${p}`,
    `http://localhost:${p}`,
    `http://[::1]:${p}`,
  ]);
}

export function isLoopbackOrigin(origin, port) {
  if (!origin) return true; // non-browser CLI/curl requests omit Origin
  return getAllowedOrigins(port).has(String(origin).trim().toLowerCase());
}

/**
 * Checks whether an IPv4 or IPv6 literal is loopback, private, link-local, multicast, or unspecified.
 */
export function isPrivateOrReservedIp(ipRaw) {
  const ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice(7));
  }
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(ip)) return true;
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return true;
}

/**
 * Validates an external URL and optionally resolves DNS to block SSRF against private/loopback/metadata IPs.
 */
export async function validateSafeHttpUrl(rawUrl, { allowLoopback = false, resolveDns = true } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) throw new Error('Missing URL hostname');

  if (!allowLoopback) {
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === 'metadata.google.internal') {
      throw new Error('Private or loopback destination is blocked');
    }
    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      throw new Error('Private or loopback IP destination is blocked');
    }
    if (resolveDns && !net.isIP(hostname)) {
      const addrs = await dns.lookup(hostname, { all: true, verbatim: true });
      if (!addrs.length) throw new Error('Could not resolve hostname');
      for (const addr of addrs) {
        if (isPrivateOrReservedIp(addr.address)) {
          throw new Error('Destination resolves to a private or loopback IP address');
        }
      }
    }
  }
  return parsed;
}

/**
 * Validates a caller-supplied AI baseUrl (http/https only, blocks metadata IP 169.254.169.254 and creds).
 * Loopback IS allowed for local Ollama / LM Studio / vLLM servers.
 */
export function validateAiBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid base URL (must be http:// or https://)');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL must use http:// or https://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Base URL must not include embedded credentials');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    throw new Error('Cloud metadata addresses are blocked');
  }
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Parses an HTTP Range header safely (handles bytes=start-end, bytes=start-, bytes=-suffix).
 * Returns null if no Range header, { invalid: true } for 416, or { start, end }.
 */
export function parseByteRange(header, totalSize) {
  if (!header) return null;
  if (!Number.isFinite(totalSize) || totalSize <= 0) return { invalid: true };
  const m = String(header).trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return { invalid: true };
  const [, rawStart, rawEnd] = m;
  if (!rawStart && !rawEnd) return { invalid: true };

  let start;
  let end;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : totalSize - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return { invalid: true };
    if (start < 0 || start >= totalSize || end < start) return { invalid: true };
    end = Math.min(end, totalSize - 1);
  }
  return { start, end };
}

/**
 * Streams a file with Range support and guaranteed stream error handling so crashes never happen.
 */
export function sendMediaFile(req, res, filePath, contentType = 'application/octet-stream') {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return res.status(404).end();
  } catch {
    return res.status(404).end();
  }

  const total = stat.size;
  const range = parseByteRange(req.headers.range, total);
  if (range?.invalid) {
    res.setHeader('Content-Range', `bytes */${total}`);
    return res.status(416).end();
  }

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);

  let stream;
  if (range) {
    const chunkSize = range.end - range.start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
    res.setHeader('Content-Length', String(chunkSize));
    stream = fs.createReadStream(filePath, { start: range.start, end: range.end });
  } else {
    res.setHeader('Content-Length', String(total));
    stream = fs.createReadStream(filePath);
  }

  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(404).end();
    } else {
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
}

/**
 * Strips internal absolute filesystem paths (work_dir, local_file, etc.) from API payloads.
 */
export function sanitizePublicProject(row) {
  if (!row || typeof row !== 'object') return null;
  const out = { ...row };
  delete out.work_dir;
  delete out.local_file_path;
  delete out.owner_pid;
  // Scrub any accidental absolute paths inside error messages
  if (typeof out.error_msg === 'string') {
    out.error_msg = scrubAbsolutePaths(out.error_msg);
  }
  return out;
}

export function scrubAbsolutePaths(str = '') {
  return String(str || '')
    .replace(/\/Users\/[^\s"')]+/g, '[local-path]')
    .replace(/\/home\/[^\s"')]+/g, '[local-path]')
    .replace(/\/private\/tmp\/[^\s"')]+/g, '[temp-path]')
    .replace(/[A-Za-z]:\\[^\s"')]+/g, '[local-path]');
}

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function parseSqliteUtc(ts) {
  if (!ts) return 0;
  const s = String(ts).trim();
  const iso = s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function isProcessAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}
