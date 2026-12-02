// Web Push for meal reminders, with node:crypto only: VAPID (RFC 8292) and aes128gcm payloads (RFC 8291).
// The payload is encrypted for the one browser that subscribed; the push service (Google, Apple, Mozilla,
// Microsoft) can see that a message was sent but not what it says.
'use strict';
const crypto = require('node:crypto');

const b64u = b => Buffer.from(b).toString('base64url');
const un64 = s => Buffer.from(String(s || ''), 'base64url');
// Only the browsers' own push services: the address comes from the client, and the server must not be made to
// call anything else with it.
const HOSTS = [/^fcm\.googleapis\.com$/, /^([\w-]+\.)*push\.apple\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];

function cleanSub(s) {
  if (!s || typeof s !== 'object' || typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || !s.keys) return null;
  let u; try { u = new URL(s.endpoint); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !HOSTS.some(h => h.test(u.hostname))) return null;
  const p = un64(s.keys.p256dh), a = un64(s.keys.auth);
  if (p.length !== 65 || p[0] !== 4 || a.length !== 16) return null;
  try { crypto.ECDH.convertKey(p, 'prime256v1'); } catch (e) { return null; }  // must be a point on the curve
  return { endpoint: u.href, p256dh: b64u(p), auth: b64u(a) };
}

function newVapid() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return privateKey.export({ format: 'jwk' });
}
const publicKey = jwk => b64u(Buffer.concat([Buffer.from([4]), un64(jwk.x), un64(jwk.y)]));

function vapidHeader(jwk, endpoint, subject, now) {
  const part = o => b64u(JSON.stringify(o));
  const body = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject });
  const sig = crypto.sign('sha256', Buffer.from(body), { key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${body}.${b64u(sig)}, k=${publicKey(jwk)}`;
}

// fixed: { salt, priv } only for the RFC 8291 example in the tests
function encrypt(text, sub, fixed) {
  const ua = un64(sub.p256dh), salt = fixed ? fixed.salt : crypto.randomBytes(16), dh = crypto.createECDH('prime256v1');
  if (fixed) dh.setPrivateKey(fixed.priv); else dh.generateKeys();
  const as = dh.getPublicKey(), hk = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hk(dh.computeSecret(ua), un64(sub.auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const cek = hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

// -> HTTP status of the push service, 0 when it could not be reached
async function send(jwk, subject, sub, payload, ttl) {
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000), body: encrypt(JSON.stringify(payload), sub),
      headers: { Authorization: vapidHeader(jwk, sub.endpoint, subject, Date.now()), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high' } });
    if (r.body) await r.body.cancel().catch(() => {});
    return r.status;
  } catch (e) { return 0; }
}

// Local day and minute of the day in an IANA time zone.
const fmts = new Map();
function localTime(tz, now) {
  let f = fmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', calendar: 'gregory', numberingSystem: 'latn' }); fmts.set(tz, f); }
  const p = {}; for (const x of f.formatToParts(now)) p[x.type] = x.value;
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
function cleanTz(tz) {
  if (typeof tz === 'string' && tz.length <= 60) try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch (e) {}
  return 'Asia/Bangkok';
}

module.exports = { cleanSub, newVapid, publicKey, vapidHeader, encrypt, send, localTime, cleanTz };
