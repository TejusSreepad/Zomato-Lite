const crypto = require('crypto');

const COOKIE = 'tb_visitor';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function ipOf(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
}

const ipHash = req => hash('ip:' + ipOf(req));

// Anonymous browser identity: lets users edit/delete their own reviews and vote once
// without phone sign-in. Stored in an HttpOnly cookie, hashed before saving.
function visitorKey(req, res) {
  let token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token || !/^[A-Za-z0-9_-]{32,}$/.test(token)) {
    token = crypto.randomBytes(24).toString('base64url');
    const parts = [`${COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=31536000'];
    const proto = String(req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : ''));
    if (proto.split(',')[0].trim() === 'https') parts.push('Secure');
    const existing = res.getHeader('set-cookie');
    const list = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
    res.setHeader('set-cookie', [...list, parts.join('; ')]);
  }
  return hash('visitor:' + token);
}

function isModerator(req) {
  const expected = String(process.env.MODERATOR_TOKEN || '');
  const got = String(req.headers['x-moderator-token'] || '');
  if (!expected || !got) return false;
  const a = Buffer.from(got), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { COOKIE, visitorKey, ipHash, isModerator };
