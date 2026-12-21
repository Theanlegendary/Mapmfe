'use strict';
/**
 * Security helpers: admin auth, rate limiting, CORS allowlist, security headers,
 * input validation, and a locked-down resolver for Google Maps short links.
 */
const crypto = require('crypto');
const fetch  = require('node-fetch');

// ── Admin auth ───────────────────────────────────────────────────────────────
function timingSafeEq(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function isLoopbackDirect(req) {
  const ip = (req.socket && req.socket.remoteAddress) || '';
  const viaProxy = !!(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for']);
  return !viaProxy && (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1');
}

/**
 * Protects admin-only endpoints.
 *  - ADMIN_TOKEN set  -> caller must send it (X-Admin-Token header or Authorization: Bearer).
 *  - ADMIN_TOKEN unset -> only direct localhost requests are allowed (dev); everything else is refused.
 */
function requireAdmin(req, res, next) {
  const token = process.env.ADMIN_TOKEN;
  if (token) {
    const auth = req.headers['authorization'] || '';
    const supplied = req.headers['x-admin-token'] || (auth.startsWith('Bearer ') ? auth.slice(7) : '');
    if (supplied && timingSafeEq(supplied, token)) return next();
    return res.status(401).json({ error: 'Admin token required', code: 'ADMIN_AUTH' });
  }
  if (isLoopbackDirect(req)) return next();
  return res.status(403).json({ error: 'Admin endpoints are disabled: set ADMIN_TOKEN on the server', code: 'ADMIN_DISABLED' });
}

// ── Rate limiting (in-memory, per IP, per server instance) ──────────────────
function rateLimit({ windowMs = 60000, max = 60, body } = {}) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs);
  if (timer.unref) timer.unref();

  return (req, res, next) => {
    const key = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset <= now) {
      if (hits.size > 20000) hits.clear(); // memory guard
      e = { count: 0, reset: now + windowMs };
      hits.set(key, e);
    }
    e.count++;
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - e.count)));
    if (e.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((e.reset - now) / 1000)));
      return res.status(429).json(body !== undefined ? body : { error: 'Too many requests, please slow down' });
    }
    next();
  };
}

// ── CORS: same-origin, the production site, localhost, and ALLOWED_ORIGINS ──
const DEFAULT_ORIGINS = ['https://mapmfe.vercel.app'];
function corsOptions(req, cb) {
  const origin = req.header('Origin');
  let ok = !origin; // non-browser / same-origin requests carry no Origin
  if (origin) {
    try {
      const u = new URL(origin);
      const extra = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
      ok = u.host === req.headers.host ||
           DEFAULT_ORIGINS.includes(origin) ||
           extra.includes(origin) ||
           u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    } catch (_) { ok = false; }
  }
  cb(null, { origin: ok });
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  next();
}

// ── Validation helpers ───────────────────────────────────────────────────────
function cleanStr(v, max = 200) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max);
}
function finiteNum(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}
function inCambodia(lat, lng) {
  return lat !== null && lng !== null && lat >= 9.5 && lat <= 15.0 && lng >= 102.0 && lng <= 108.0;
}

// ── Safe Google Maps short-link resolution (prevents SSRF) ──────────────────
const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)*(?:google\.com|google\.com\.[a-z]{2}|google\.[a-z]{2}|goo\.gl|g\.co)$/i;
function isAllowedMapsUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && !x.port && !x.username && GOOGLE_HOST.test(x.hostname);
  } catch (_) { return false; }
}

async function resolveGoogleShortUrl(startUrl, maxHops = 5) {
  let url = String(startUrl).replace(/^http:\/\//i, 'https://');
  for (let i = 0; i <= maxHops; i++) {
    if (!isAllowedMapsUrl(url)) throw new Error('Blocked: not a Google Maps URL');
    const resp = await fetch(url, {
      method: 'GET',
      redirect: 'manual',      // validate every hop ourselves
      timeout: 8000,
      size: 2 * 1024 * 1024,   // max 2MB body
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,km;q=0.8'
      }
    });
    const loc = resp.headers.get('location');
    if (resp.status >= 300 && resp.status < 400 && loc) {
      url = new URL(loc, url).toString();
      continue;
    }
    return { url, body: await resp.text() };
  }
  throw new Error('Too many redirects');
}

// Only allow image uploads of known types, verified by magic bytes.
const IMAGE_MAGIC = {
  png:  b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47,
  jpg:  b => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
  gif:  b => b.length > 6 && b.slice(0, 3).toString('ascii') === 'GIF',
  webp: b => b.length > 12 && b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP'
};

module.exports = {
  requireAdmin, rateLimit, corsOptions, securityHeaders,
  cleanStr, finiteNum, inCambodia,
  isAllowedMapsUrl, resolveGoogleShortUrl, IMAGE_MAGIC
};
