#!/usr/bin/env node
/**
 * Lightweight Mumbai (India IP) HTTP Fetch Relay for Exam Update Hub (Node.js 20, zero dependencies).
 * Runs on Voroa Free Nano tier (512 MB RAM, Mumbai region, ~25 MB RAM usage).
 */
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_BYTES = 12 * 1024 * 1024;
const ALLOWED_SUFFIXES = [
  '.gov.in',
  '.nic.in',
  '.org.in',
  '.ac.in',
  'ibps.in',
  'nabard.org',
  'allahabadhighcourt.in',
  'delhihighcourt.nic.in',
  'patnahighcourt.gov.in',
  'sci.gov.in',
];

function isAllowedExamUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!host) return false;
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

function sendJson(res, status, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(buf.length),
  });
  res.end(buf);
}

function fetchUpstream(targetUrl, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('too_many_redirects'));
    const u = new URL(targetUrl);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      {
        method: 'GET',
        timeout: 20_000,
        rejectUnauthorized: false,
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
          const nextUrl = new URL(loc, targetUrl).toString();
          if (!isAllowedExamUrl(nextUrl)) return reject(new Error('redirect_domain_not_allowed'));
          return resolve(fetchUpstream(nextUrl, redirects + 1));
        }
        const chunks = [];
        let total = 0;
        up.on('data', (c) => {
          total += c.length;
          if (total <= MAX_BYTES) chunks.push(c);
        });
        up.on('end', () => {
          let buf = Buffer.concat(chunks);
          const enc = String(up.headers['content-encoding'] || '').toLowerCase();
          try {
            if (enc.includes('gzip')) buf = zlib.gunzipSync(buf);
            else if (enc.includes('deflate')) buf = zlib.inflateSync(buf);
          } catch {
            // keep raw buffer if server sent malformed encoding
          }
          resolve({
            status: code,
            contentType: String(up.headers['content-type'] || 'application/octet-stream'),
            finalUrl: targetUrl,
            body: buf,
          });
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
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    if (reqUrl.pathname === '/' || reqUrl.pathname === '/health') {
      return sendJson(res, 200, { ok: true, service: 'exam-hub-india-relay', region: 'mumbai-in', runtime: 'node20' });
    }
    if (reqUrl.pathname !== '/fetch') {
      return sendJson(res, 404, { ok: false, error: 'not_found' });
    }
    const expected = getExpectedToken();
    const auth = String(req.headers.authorization || '').trim();
    if (!expected || auth !== `Bearer ${expected}`) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    }
    const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
    if (!targetUrl || !isAllowedExamUrl(targetUrl)) {
      return sendJson(res, 403, { ok: false, error: 'domain_not_allowed' });
    }
    const out = await fetchUpstream(targetUrl);
    res.writeHead(out.status, {
      'Content-Type': out.contentType,
      'X-Final-URL': out.finalUrl,
      'Content-Length': String(out.body.length),
    });
    res.end(out.body);
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 120) : 'upstream_error';
    sendJson(res, 504, { ok: false, error: msg });
  }
});

const port = Number(process.env.PORT || 8080);
server.listen(port, '0.0.0.0', () => {
  console.log(`[india-relay] Node20 relay listening on 0.0.0.0:${port}`);
});
