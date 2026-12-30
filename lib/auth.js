const crypto = require('crypto');

const COOKIE = 'tb_session';
const SESSION_DAYS = 30;
const OTP_MINUTES = 10;

const secret = () => process.env.OTP_SECRET || process.env.DATABASE_URL || 'truebite-dev-secret';
const hmac = value => crypto.createHmac('sha256', secret()).update(value).digest('hex');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function normalizePhone(input) {
  let s = String(input || '').replace(/\D/g, '');
  if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
  return /^[6-9]\d{9}$/.test(s) ? s : null;
}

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

const ipHash = req => hmac('ip:' + ipOf(req));

function setCookie(req, res, value, maxAgeSeconds) {
  const parts = [`${COOKIE}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : ''));
  if (proto.split(',')[0].trim() === 'https') parts.push('Secure');
  const existing = res.getHeader('set-cookie');
  const list = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
  res.setHeader('set-cookie', [...list, parts.join('; ')]);
}

function sessionCookie(req, res, token) {
  if (token) setCookie(req, res, token, SESSION_DAYS * 86400);
  else setCookie(req, res, '', 0);
}

async function sendSms(phone, code) {
  const sid = process.env.TWILIO_ACCOUNT_SID, tok = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_FROM;
  if (!sid || !tok || !from) return false;
  const auth = Buffer.from(`${sid}:${tok}`).toString('base64');
  const body = new URLSearchParams({ To: `+91${phone}`, From: from, Body: `Your truebite verification code is ${code}. It expires in ${OTP_MINUTES} minutes.` });
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!r.ok) throw new Error('Could not send SMS right now.');
  return true;
}

async function createOtp(q, phone, req) {
  const [recent] = await q(
    `select created_at from otps where phone=$1 and created_at>now()-interval '30 seconds' order by created_at desc limit 1`, [phone]);
  if (recent) throw Object.assign(new Error('Wait 30 seconds before requesting another code.'), { status: 429 });
  const [count] = await q(`select count(*)::int as n from otps where phone=$1 and created_at>now()-interval '15 minutes'`, [phone]);
  if (count.n >= 5) throw Object.assign(new Error('Too many codes requested. Try again in 15 minutes.'), { status: 429 });
  const [ipCount] = await q(`select count(*)::int as n from otps where created_at>now()-interval '1 hour' and ip_hash=$1`, [ipHash(req)]);
  if (ipCount.n >= 20) throw Object.assign(new Error('Too many requests from this network.'), { status: 429 });

  const code = String(crypto.randomInt(100000, 1000000));
  await q('delete from otps where phone=$1', [phone]);
  await q('insert into otps(phone, code_hash, ip_hash, expires_at) values($1,$2,$3,now()+interval \'10 minutes\')',
    [phone, hmac(`otp:${phone}:${code}`), ipHash(req)]);
  const smsSent = await sendSms(phone, code);
  return { smsSent, devCode: smsSent ? undefined : code };
}

async function verifyOtp(q, phone, code, req, res) {
  const [otp] = await q(
    `select id, code_hash, attempts from otps where phone=$1 and expires_at>now() order by id desc limit 1`, [phone]);
  if (!otp) throw Object.assign(new Error('Code expired. Request a new one.'), { status: 400 });
  if (otp.attempts >= 5) throw Object.assign(new Error('Too many wrong attempts. Request a new code.'), { status: 429 });
  const expected = hmac(`otp:${phone}:${String(code || '').trim()}`);
  if (expected !== otp.code_hash) {
    await q('update otps set attempts=attempts+1 where id=$1', [otp.id]);
    throw Object.assign(new Error('Wrong code.'), { status: 400 });
  }
  await q('delete from otps where phone=$1', [phone]);
  const [user] = await q(
    `insert into users(phone) values($1) on conflict (phone) do update set phone=excluded.phone returning id, phone`, [phone]);
  const token = crypto.randomBytes(32).toString('base64url');
  await q('insert into sessions(token_hash, user_id, expires_at) values($1,$2,now()+($3||\' days\')::interval)',
    [sha256(token), user.id, String(SESSION_DAYS)]);
  sessionCookie(req, res, token);
  return { id: user.id, phone: user.phone };
}

async function currentUser(q, req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const [row] = await q(
    `select u.id, u.phone from sessions s join users u on u.id=s.user_id
     where s.token_hash=$1 and s.expires_at>now()`, [sha256(token)]);
  return row || null;
}

async function logout(q, req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await q('delete from sessions where token_hash=$1', [sha256(token)]);
  sessionCookie(req, res, null);
}

const moderators = () => new Set(String(process.env.MODERATOR_PHONES || '').split(/[,\s]+/).filter(normalizePhone));
const isModerator = user => !!(user && moderators().has(user.phone));

module.exports = { COOKIE, normalizePhone, hmac, ipHash, createOtp, verifyOtp, currentUser, logout, isModerator, sessionCookie };
