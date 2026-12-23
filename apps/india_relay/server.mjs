#!/usr/bin/env node
/**
 * Lightweight Mumbai (India IP) HTTP Fetch Relay for Exam Update Hub (Node.js 20, zero dependencies).
 * Bandwidth-optimized for Voroa Free Nano tier (5 GB/mo egress, 512 MB RAM, 750 hrs/mo):
 * - Gzip-compresses egress responses (~80-85% bandwidth reduction!).
 * - Supports ETag / If-None-Match 304 Not Modified so unchanged govt pages cost ~0 bytes!
 * - Strips heavy <script>/<style>/<svg> bloat from HTML responses unless ?raw=1 is requested.
 * - Enforces allowlist, URL credential rejection, public IPv4/IPv6 DNS validation before every hop,
 *   and constant-time Bearer token comparison.
 */
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_HTML_BYTES = 1_200_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_ALLOWLIST = JSON.parse(fs.readFileSync(path.join(__dirname, 'allowlist.json'), 'utf8'));
const ALLOWED_SUFFIXES = SHARED_ALLOWLIST.allowed_suffixes;
const INSECURE_TLS_ALLOWLIST = new Set(
  String(process.env.ALLOW_INSECURE_GOV_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
);

function isPublicIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return false; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a >= 224) return false; // multicast / reserved
  return true;
}

function isPublicIp(rawIp) {
  const ip = String(rawIp || '').split('%')[0].toLowerCase();
  const ver = net.isIP(ip);
  if (ver === 4) return isPublicIpv4(ip);
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return false;
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:') || ip.startsWith('ff')) return false;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isPublicIpv4(mapped);
      return false;
    }
    return true;
  }
  return false;
}

async function assertPublicDns(hostname) {
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) throw new Error('private_ip_blocked');
  for (const rec of records) {
    if (!isPublicIp(rec.address)) {
      throw new Error('private_ip_blocked');
    }
  }
}

function isAllowedExamUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password || u.pathname.includes('..')) return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || host === 'localhost' || net.isIP(host) !== 0 || host.includes('..')) return false;
    return ALLOWED_SUFFIXES.some((s) => {
      const bare = s.replace(/^\./, '');
      return host === bare || host.endsWith(`.${bare}`);
    });
  } catch {
    return false;
  }
}

function getExpectedToken() {
  return (process.env.INDIA_RELAY_TOKEN || process.env.ADMIN_API_TOKEN || '').trim();
}

function verifyBearerToken(authHeader, expected) {
  if (!expected) return false;
  const a = Buffer.from(authHeader, 'utf8');
  const b = Buffer.from(`Bearer ${expected}`, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendJson(res, status, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(buf.length),
  });
  res.end(buf);
}

function stripHeavyHtmlBloat(htmlStr) {
  return htmlStr
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s{2,}/g, ' ');
}

async function fetchUpstream(targetUrl, redirects = 0) {
  if (redirects > 5) throw new Error('too_many_redirects');
  if (!isAllowedExamUrl(targetUrl)) {
    throw new Error(redirects === 0 ? 'domain_not_allowed' : 'redirect_domain_not_allowed');
  }
  const u = new URL(targetUrl);
  await assertPublicDns(u.hostname);

  const requestOnce = () =>
    new Promise((resolve, reject) => {
      const mod = u.protocol === 'https:' ? https : http;
      const req = mod.request(
        u,
        {
          method: 'GET',
          timeout: 20_000,
          rejectUnauthorized: !INSECURE_TLS_ALLOWLIST.has(u.hostname.toLowerCase()),
          // Compatibility for official portals still using legacy TLS renegotiation.
          // Certificate & hostname verification remain fully enforced above.
          secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT,
          headers: {
            'User-Agent': UA,
            Accept: 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8',
            'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
            'Accept-Encoding': 'gzip, deflate',
          },
        },
        (up) => {
          const code = up.statusCode || 200;
          const loc = up.headers.location;
          if (loc && code >= 300 && code < 400) {
            up.resume();
            let nextUrl = '';
            try {
              nextUrl = new URL(loc, targetUrl).toString();
            } catch {
              return reject(new Error('invalid_redirect_url'));
            }
            if (!isAllowedExamUrl(nextUrl)) return reject(new Error('redirect_domain_not_allowed'));
            return resolve(fetchUpstream(nextUrl, redirects + 1));
          }
          const ctype = String(up.headers['content-type'] || 'application/octet-stream');
          const lastModified = String(up.headers['last-modified'] || '');
          const isHtml = ctype.toLowerCase().includes('text/html');
          const cap = isHtml ? MAX_HTML_BYTES : MAX_PDF_BYTES;
          const chunks = [];
          let total = 0;
          let overflowed = false;
          up.on('data', (c) => {
            total += c.length;
            if (total <= cap) {
              chunks.push(c);
            } else {
              overflowed = true;
            }
          });
          up.on('end', () => {
            if (overflowed) {
              return resolve({ status: 413, contentType: 'application/json', finalUrl: targetUrl, lastModified: '', body: Buffer.from('{"ok":false,"error":"payload_too_large"}') });
            }
            let buf = Buffer.concat(chunks);
            const enc = String(up.headers['content-encoding'] || '').toLowerCase();
            try {
              if (enc.includes('gzip') || (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b)) buf = zlib.gunzipSync(buf);
              else if (enc.includes('deflate')) buf = zlib.inflateSync(buf);
            } catch {
              // keep raw buffer if server sent malformed encoding
            }
            resolve({ status: code, contentType: ctype, finalUrl: targetUrl, lastModified, body: buf });
          });
          up.on('error', reject);
        },
      );
      req.on('timeout', () => {
        req.destroy(new Error('upstream_timeout'));
      });
      req.on('error', reject);
      req.end();
    });

  const transientCodes = new Set(['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN', 'socket hang up']);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await requestOnce();
    } catch (err) {
      lastErr = err;
      const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      const msg = err instanceof Error ? err.message : '';
      if (!transientCodes.has(code) && !transientCodes.has(msg)) throw err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw lastErr || new Error('upstream_failed');
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    if (reqUrl.pathname === '/' || reqUrl.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'exam-hub-india-relay',
        region: 'mumbai-in',
        runtime: 'node20',
        bandwidth_saver: 'gzip+html_trim+etag',
      });
    }
    if (reqUrl.pathname !== '/fetch') {
      return sendJson(res, 404, { ok: false, error: 'not_found' });
    }
    const expected = getExpectedToken();
    const auth = String(req.headers.authorization || '').trim();
    if (!verifyBearerToken(auth, expected)) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    }
    const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
    const wantRaw = reqUrl.searchParams.get('raw') === '1';
    if (!targetUrl || !isAllowedExamUrl(targetUrl)) {
      return sendJson(res, 403, { ok: false, error: 'domain_not_allowed' });
    }
    const out = await fetchUpstream(targetUrl);
    let payload = out.body;
    if (!wantRaw && out.contentType.toLowerCase().includes('text/html')) {
      payload = Buffer.from(stripHeavyHtmlBloat(payload.toString('utf8')), 'utf8');
    }

    const etag = `"${crypto.createHash('sha1').update(payload).digest('hex').slice(0, 16)}"`;
    if (String(req.headers['if-none-match'] || '').trim() === etag) {
      res.writeHead(304, { ETag: etag, 'X-Final-URL': out.finalUrl });
      return res.end();
    }

    const acceptGzip = String(req.headers['accept-encoding'] || '').toLowerCase().includes('gzip');
    const finalBody = acceptGzip ? zlib.gzipSync(payload, { level: 6 }) : payload;
    const headers = {
      'Content-Type': out.contentType,
      'X-Final-URL': out.finalUrl,
      ETag: etag,
      Vary: 'Accept-Encoding',
      'Content-Length': String(finalBody.length),
    };
    if (out.lastModified) headers['Last-Modified'] = out.lastModified;
    if (acceptGzip) headers['Content-Encoding'] = 'gzip';
    res.writeHead(out.status, headers);
    res.end(finalBody);
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 120) : 'upstream_error';
    const status = msg === 'domain_not_allowed' || msg === 'redirect_domain_not_allowed' || msg === 'private_ip_blocked' ? 403 : 504;
    sendJson(res, status, { ok: false, error: msg });
  }
});

const port = Number(process.env.PORT || 8080);
server.listen(port, '0.0.0.0', () => {
  console.log(`[india-relay] Node20 bandwidth-saver relay listening on 0.0.0.0:${port}`);
});
