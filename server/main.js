// Server for อิ่มจัง (Imjang): serves the app and keeps each account's save, so it follows the user to a new phone.
// No extra packages: node:http + node:sqlite + node:crypto (Node 24+). Same shape as the detective game's server.
//
//   PORT=8080 DATA_DIR=./data node server/main.js        (serves the folder above server/)
//
// API (JSON; signed-in calls send "Authorization: Bearer <token>"):
//   GET  /health                 -> "ok" when the database answers
//   GET  /api/ping               -> { ok, v } (the page uses it to learn that accounts are available here)
//   POST /api/register           { name, password, consent: true } -> { token, me }
//   POST /api/login              { name, password }  -> { token, me }
//   POST /api/logout
//   GET  /api/me                 -> { me }
//   GET  /api/save               -> { rev, ts, data } (rev 0 and data null when nothing is saved yet)
//   PUT  /api/save               { base, data }      -> { rev } or 409 { rev, ts, data } when another device saved first
//   POST /api/password           { old, password }   -> { ok } (other devices are signed out)
//   POST /api/delete             { password }        -> { ok } (account, save and sessions are gone)
//   POST /api/recover            { name, code, password } -> { token, me, recovery } forgotten password: the recovery code
//                                given at sign-up sets a new password, signs out every device and is replaced by a new code
//   POST /api/recovery           { password }        -> { recovery } a new recovery code (the old one stops working)
//   GET  /api/push/key           -> { key } the public key browsers subscribe with
//   POST /api/push/subscribe     { sub, tz, lang }   -> { ok } meal reminders to this device (tied to this sign-in)
//   POST /api/push/unsubscribe   { endpoint }        -> { ok }
//   POST /api/push/test          { endpoint }        -> { ok } or 502: a test notification to this device
//
// There is no e-mail. The recovery code (16 letters/digits, ~78 bits) is shown once at sign-up for the user to keep;
// only its scrypt hash is stored. An admin can still reset a password by hand (server/admin.js).
//
// The save is the page's own state object (food log, weight, plan, pet …) kept as JSON. The server checks only
// its size and shape, and for devices that asked for notifications reads the pet's name, the meal times and whether
// that meal was logged today. Nothing else in it is read. Health data: see privacy.html.
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const push = require('./push.js');

const SESSION_DAYS = 365;
const MAX_SAVE = 1024 * 1024;        // a year of use is ~100 KB; logs are kept for 14 days
const API_V = 1;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [kind, s, h] = String(stored).split('$');
  if (kind !== 'scrypt' || !s || !h) return false;
  const want = Buffer.from(h, 'hex');
  return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(s, 'hex'), want.length), want);
}
const sha = t => crypto.createHash('sha256').update(t).digest('hex');

function openDb(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'imjang.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, pw TEXT NOT NULL,
      consent INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS saves (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      rev INTEGER NOT NULL, ts INTEGER NOT NULL, json TEXT NOT NULL, updated INTEGER NOT NULL);`);
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'recovery'))
    db.exec("ALTER TABLE users ADD COLUMN recovery TEXT NOT NULL DEFAULT ''");
  // A subscription belongs to one sign-in: signing out, changing the password, recovery or deleting the account ends it.
  // sent: the last day each meal's reminder went out, {b,l,d}.
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subs (
      endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
      p256dh TEXT NOT NULL, auth TEXT NOT NULL, tz TEXT NOT NULL, lang TEXT NOT NULL,
      sent TEXT NOT NULL DEFAULT '{}', fails INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS push_user ON push_subs(user_id);
    CREATE INDEX IF NOT EXISTS push_session ON push_subs(session);`);
  if (!db.prepare("SELECT 1 FROM meta WHERE k = 'vapid'").get())
    db.prepare("INSERT INTO meta (k, v) VALUES ('vapid', ?)").run(JSON.stringify(push.newVapid()));
  return db;
}

// Recovery codes: no 0/O, 1/I/L or U, grouped XXXX-XXXX-XXXX-XXXX; typed in any case, with or without dashes/spaces.
const RC_ABC = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const newRecovery = () => Array.from({ length: 16 }, () => RC_ABC[crypto.randomInt(RC_ABC.length)]).join('').replace(/(.{4})(?!$)/g, '$1-');
const cleanRecovery = c => String(c || '').toUpperCase().replace(/[\s-]/g, '');

const nameKey = n => n.normalize('NFC').toLowerCase();
function cleanName(n) {
  n = String(n || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 20) return [null, 'name'];
  if (/[@<>]|https?:|www\./i.test(n) || /[\u0000-\u001f]/.test(n)) return [null, 'nameChars'];
  return [n, null];
}
const okPw = pw => typeof pw === 'string' && pw.length >= 6 && pw.length <= 72;
// The page's state: an object with a pet and a food log. Nothing else is checked.
const okSave = d => d && typeof d === 'object' && !Array.isArray(d) && d.pet && typeof d.pet === 'object' && d.logs && typeof d.logs === 'object' && !Array.isArray(d.logs);
const meOf = r => ({ id: r.id, name: r.name, created: r.created });

// Errors go out as short codes; the page shows them in Thai or English.
const E = code => ({ error: code });

function createApp({ dataDir, staticDir, sendPush = push.send, pushSubject = 'https://imjang.cpxsim.online' }) {
  const db = openDb(dataDir);
  const q = {
    byId: db.prepare('SELECT * FROM users WHERE id = ?'),
    byName: db.prepare('SELECT * FROM users WHERE name_key = ?'),
    insert: db.prepare('INSERT INTO users (id, name, name_key, pw, consent, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    setPw: db.prepare('UPDATE users SET pw = ?, updated = ? WHERE id = ?'),
    setRecovery: db.prepare('UPDATE users SET recovery = ?, updated = ? WHERE id = ?'),
    dropAll: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    delUser: db.prepare('DELETE FROM users WHERE id = ?'),
    session: db.prepare('SELECT * FROM sessions WHERE token = ?'),
    addSession: db.prepare('INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)'),
    dropSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    dropOthers: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?'),
    oldSessions: db.prepare('DELETE FROM sessions WHERE created < ?'),
    save: db.prepare('SELECT rev, ts, json FROM saves WHERE user_id = ?'),
    putSave: db.prepare(`INSERT INTO saves (user_id, rev, ts, json, updated) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET rev = excluded.rev, ts = excluded.ts, json = excluded.json, updated = excluded.updated`),
    subs: db.prepare('SELECT p.*, s.json FROM push_subs p JOIN saves s ON s.user_id = p.user_id'),
    sub: db.prepare('SELECT * FROM push_subs WHERE endpoint = ? AND user_id = ?'),
    putSub: db.prepare(`INSERT INTO push_subs (endpoint, user_id, session, p256dh, auth, tz, lang, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET sent = CASE WHEN user_id = excluded.user_id THEN sent ELSE '{}' END, user_id = excluded.user_id,
        session = excluded.session, p256dh = excluded.p256dh, auth = excluded.auth, tz = excluded.tz, lang = excluded.lang, fails = 0`),
    dropSub: db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?'),
    goneSub: db.prepare('DELETE FROM push_subs WHERE endpoint = ?'),
    oldSubs: db.prepare('DELETE FROM push_subs WHERE user_id = ? AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created DESC, rowid DESC LIMIT 10)'),
    sentSub: db.prepare('UPDATE push_subs SET sent = ? WHERE endpoint = ?'),
    failSub: db.prepare('UPDATE push_subs SET fails = ? WHERE endpoint = ?'),
  };
  const vapid = JSON.parse(db.prepare("SELECT v FROM meta WHERE k = 'vapid'").get().v);
  q.oldSessions.run(Date.now() - SESSION_DAYS * 864e5);

  // Per address, 15 minutes: at most 20 wrong passwords / recovery codes (successful sign-ins don't count, so a
  // family on one Wi-Fi isn't blocked), and at most 20 sign-ups.
  const fails = new Map(), signups = new Map();
  const recent = (m, ip) => { const now = Date.now(), t = (m.get(ip) || []).filter(x => now - x < 15 * 60e3); m.set(ip, t);
    if (m.size > 5000) for (const [k, v] of m) if (!v.some(x => now - x < 15 * 60e3)) m.delete(k); return t; };
  const blocked = ip => recent(fails, ip).length >= 20;
  const failed = (ip, out) => { recent(fails, ip).push(Date.now()); return out; };
  function limited(ip) { const t = recent(signups, ip); t.push(Date.now()); return t.length > 20; }
  function newSession(id) {
    const token = crypto.randomBytes(32).toString('base64url');
    q.addSession.run(sha(token), id, Date.now());
    return token;
  }
  const bearer = req => (/^Bearer (\S{20,100})$/.exec(req.headers.authorization || '') || [])[1];
  function auth(req) {
    const tok = bearer(req); if (!tok) return null;
    const s = q.session.get(sha(tok));
    if (!s || s.created < Date.now() - SESSION_DAYS * 864e5) return null;
    return q.byId.get(s.user_id) || null;
  }
  const saveOf = id => {
    const s = q.save.get(id);
    return s ? { rev: s.rev, ts: s.ts, data: JSON.parse(s.json) } : { rev: 0, ts: 0, data: null };
  };

  // ---- meal reminders ----
  const MEALS = { th: { b: 'มื้อเช้า', l: 'มื้อกลางวัน', d: 'มื้อเย็น' }, en: { b: 'breakfast', l: 'lunch', d: 'dinner' } };
  const WINDOW = 10;                 // minutes after the set time a reminder may still go out (a restart, a slow minute)
  let closing = false, ticking = null;
  // Mondays at 09:00: how many of the last seven days had food logged (nothing is sent for an empty week).
  const WEEKLY_AT = 9 * 60;
  function weekText(lang, pet, n) {
    return lang === 'en' ? { title: `${pet || 'Imjang'}: your week is ready`, body: `You logged ${n} of the last 7 days. Tap to see your summary.` }
      : { title: `สรุปสัปดาห์ของ${pet || 'อิ่มจัง'}มาแล้ว`, body: `บันทึกไว้ ${n} จาก 7 วัน แตะเพื่อดูสรุป` };
  }
  const daysBack = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  function reminderText(lang, pet, slot) {
    const m = MEALS[lang][slot];
    return lang === 'en' ? { title: `${pet || 'Imjang'}: time for ${m}`, body: 'Tap to log your meal.' }
      : { title: `${pet || 'อิ่มจัง'} หิวแล้ว ถึงเวลา${m}`, body: 'แตะเพื่อบันทึกมื้ออาหาร' };
  }
  async function deliver(sub, payload, ttl) {
    const code = await sendPush(vapid, pushSubject, sub, payload, ttl);
    if (closing) return code;
    if (code === 404 || code === 410) q.goneSub.run(sub.endpoint);          // the browser dropped it
    else if (code >= 200 && code < 300) q.failSub.run(0, sub.endpoint);
    else {
      console.error('push', new URL(sub.endpoint).hostname, code);
      if (sub.fails >= 30) q.goneSub.run(sub.endpoint); else q.failSub.run(sub.fails + 1, sub.endpoint);
    }
    return code;
  }
  async function runTick(now) {
    const jobs = [];
    for (const sub of q.subs.all()) {
      const { day, min } = push.localTime(sub.tz, now);
      let data; try { data = JSON.parse(sub.json); } catch (e) { continue; }
      const times = data.remind || {}, sent = JSON.parse(sub.sent), logged = Array.isArray(data.logs[day]) ? data.logs[day] : [];
      for (const slot of ['b', 'l', 'd']) {
        const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(times[slot] || ''); if (!t) continue;
        const late = min - (+t[1] * 60 + +t[2]);
        if (late < 0 || late >= WINDOW || sent[slot] === day) continue;
        sent[slot] = day; q.sentSub.run(JSON.stringify(sent), sub.endpoint);  // noted first, so it can never go out twice
        if (logged.some(x => x && x.m === slot)) continue;
        const pet = String(data.pet && data.pet.name || '').slice(0, 20);
        jobs.push([sub, Object.assign(reminderText(sub.lang, pet, slot), { slot })]);
      }
      const late = min - WEEKLY_AT;
      if (times.w !== false && new Date(day + 'T00:00:00Z').getUTCDay() === 1 && late >= 0 && late < WINDOW && sent.w !== day) {
        sent.w = day; q.sentSub.run(JSON.stringify(sent), sub.endpoint);
        let n = 0; for (let i = 1; i <= 7; i++) { const l = data.logs[daysBack(day, i)]; if (Array.isArray(l) && l.length) n++; }
        if (n) jobs.push([sub, Object.assign(weekText(sub.lang, String(data.pet && data.pet.name || '').slice(0, 20), n), { slot: 'w' })]);
      }
    }
    for (let i = 0; i < jobs.length && !closing; i += 20) await Promise.all(jobs.slice(i, i + 20).map(([s, p]) => deliver(s, p, 1800)));
  }
  // one round at a time
  const pushTick = (now = Date.now()) => ticking || (ticking = runTick(now).catch(e => console.error('push tick', e)).finally(() => { ticking = null; }));
  const timer = setInterval(pushTick, 30e3); timer.unref();
  const tests = new Map();

  const routes = {
    'GET /api/push/key': () => [200, { key: push.publicKey(vapid) }],
    'POST /api/push/subscribe': (req, b) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      const s = push.cleanSub(b.sub); if (!s) return [400, E('bad')];
      q.putSub.run(s.endpoint, r.id, sha(bearer(req)), s.p256dh, s.auth, push.cleanTz(b.tz), b.lang === 'en' ? 'en' : 'th', Date.now());
      q.oldSubs.run(r.id, r.id);
      return [200, { ok: true }];
    },
    'POST /api/push/unsubscribe': (req, b) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      q.dropSub.run(String(b.endpoint || ''), r.id);
      return [200, { ok: true }];
    },
    'POST /api/push/test': async (req, b) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      const t = recent(tests, r.id); if (t.length >= 5) return [429, E('tooMany')];
      const sub = q.sub.get(String(b.endpoint || ''), r.id); if (!sub) return [404, E('notFound')];
      t.push(Date.now());
      const code = await deliver(sub, sub.lang === 'en' ? { title: 'Imjang', body: 'Notifications work on this device.' } : { title: 'อิ่มจัง', body: 'เครื่องนี้รับการแจ้งเตือนได้แล้ว' }, 60);
      return code >= 200 && code < 300 ? [200, { ok: true }] : [502, E('push')];
    },
    'GET /health': () => { db.prepare('SELECT 1').get(); return [200, 'ok']; },
    'GET /api/ping': () => [200, { ok: true, v: API_V }],
    'POST /api/register': (req, b, ip) => {
      if (limited(ip)) return [429, E('tooMany')];
      const [name, err] = cleanName(b.name); if (err) return [400, E(err)];
      if (!okPw(b.password)) return [400, E('pw')];
      if (b.consent !== true) return [400, E('consent')];
      if (q.byName.get(nameKey(name))) return [409, E('taken')];
      const id = 'u_' + crypto.randomBytes(9).toString('base64url'), now = Date.now();
      q.insert.run(id, name, nameKey(name), hashPassword(b.password), now, now, now);
      const recovery = newRecovery();
      q.setRecovery.run(hashPassword(cleanRecovery(recovery)), now, id);
      return [200, { token: newSession(id), me: meOf(q.byId.get(id)), recovery }];
    },
    'POST /api/login': (req, b, ip) => {
      if (blocked(ip)) return [429, E('tooMany')];
      const r = q.byName.get(nameKey(String(b.name || '').normalize('NFC').replace(/\s+/g, ' ').trim()));
      if (!r || !checkPassword(String(b.password || ''), r.pw)) return failed(ip, [401, E('wrong')]);
      return [200, { token: newSession(r.id), me: meOf(r) }];
    },
    'POST /api/logout': req => { const t = bearer(req); if (t) q.dropSession.run(sha(t)); return [200, { ok: true }]; },
    'GET /api/me': req => { const r = auth(req); return r ? [200, { me: meOf(r) }] : [401, E('auth')]; },
    'GET /api/save': req => { const r = auth(req); return r ? [200, saveOf(r.id)] : [401, E('auth')]; },
    'PUT /api/save': (req, b) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      if (!Number.isInteger(b.base) || b.base < 0 || !okSave(b.data)) return [400, E('bad')];
      const json = JSON.stringify(b.data);
      if (json.length > MAX_SAVE) return [413, E('big')];
      let out;
      // One writer at a time per account: a save made from an older copy is refused and sent the newer one.
      db.exec('BEGIN IMMEDIATE');
      try {
        const cur = q.save.get(r.id), rev = cur ? cur.rev : 0;
        if (b.base !== rev) out = [409, saveOf(r.id)];
        else {
          const ts = Number.isFinite(b.data.ts) ? Math.round(b.data.ts) : Date.now();
          q.putSave.run(r.id, rev + 1, ts, json, Date.now());
          out = [200, { rev: rev + 1 }];
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return out;
    },
    'POST /api/password': (req, b, ip) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      if (blocked(ip)) return [429, E('tooMany')];
      if (!checkPassword(String(b.old || ''), r.pw)) return failed(ip, [400, E('oldPw')]);
      if (!okPw(b.password)) return [400, E('pw')];
      q.setPw.run(hashPassword(b.password), Date.now(), r.id);
      q.dropOthers.run(r.id, sha(bearer(req)));
      return [200, { ok: true }];
    },
    'POST /api/recover': (req, b, ip) => {
      if (blocked(ip)) return [429, E('tooMany')];
      const r = q.byName.get(nameKey(String(b.name || '').normalize('NFC').replace(/\s+/g, ' ').trim()));
      const code = cleanRecovery(b.code);
      if (!r || !r.recovery || code.length !== 16 || !checkPassword(code, r.recovery)) return failed(ip, [400, E('badCode')]);
      if (!okPw(b.password)) return [400, E('pw')];
      const recovery = newRecovery(), now = Date.now();
      q.setPw.run(hashPassword(b.password), now, r.id);
      q.setRecovery.run(hashPassword(cleanRecovery(recovery)), now, r.id);
      q.dropAll.run(r.id);
      return [200, { token: newSession(r.id), me: meOf(r), recovery }];
    },
    'POST /api/recovery': (req, b, ip) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      if (blocked(ip)) return [429, E('tooMany')];
      if (!checkPassword(String(b.password || ''), r.pw)) return failed(ip, [400, E('badPw')]);
      const recovery = newRecovery();
      q.setRecovery.run(hashPassword(cleanRecovery(recovery)), Date.now(), r.id);
      return [200, { recovery }];
    },
    'POST /api/delete': (req, b, ip) => {
      const r = auth(req); if (!r) return [401, E('auth')];
      if (blocked(ip)) return [429, E('tooMany')];
      if (!checkPassword(String(b.password || ''), r.pw)) return failed(ip, [400, E('badPw')]);
      q.delUser.run(r.id);  // sessions and the save go with it (ON DELETE CASCADE)
      return [200, { ok: true }];
    },
  };

  // ---- the app's own files (only these; never server/, deploy/, data …) ----
  const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', webmanifest: 'application/manifest+json',
    png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon' };
  const STATIC = /^\/(index\.html|privacy\.html|sw\.js|manifest\.webmanifest|(?:icons|pet|bg)\/[\w.-]+\.(?:png|webp|svg)|vendor\/[\w.-]+\.js)$/;
  const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), key = req.method + ' ' + url.pathname;
    const send = (code, body) => {
      const json = typeof body !== 'string';
      res.writeHead(code, Object.assign({ 'Content-Type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, SEC));
      res.end(json ? JSON.stringify(body) : body);
    };
    if (req.method === 'GET' || req.method === 'HEAD') {
      const p = url.pathname === '/' ? '/index.html' : url.pathname, m = STATIC.exec(p);
      if (m) {
        let body; try { body = fs.readFileSync(path.join(staticDir, m[1])); } catch (e) { return send(404, E('notFound')); }
        const ext = m[1].split('.').pop();
        // pages and the service worker are checked on every visit; pictures are kept a day
        const cache = /^(html|webmanifest)$/.test(ext) || m[1] === 'sw.js' ? 'no-cache' : 'public, max-age=86400';
        res.writeHead(200, Object.assign({ 'Content-Type': TYPES[ext], 'Cache-Control': cache }, SEC));
        return res.end(req.method === 'HEAD' ? undefined : body);
      }
    }
    const fn = routes[key];
    if (!fn) return send(404, E('notFound'));
    const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', c => { raw += c; if (raw.length > MAX_SAVE + 64 * 1024) { send(413, E('big')); req.destroy(); } });
    req.on('end', async () => {
      if (res.headersSent) return;
      let b = {};
      if (raw) { try { b = JSON.parse(raw); } catch (e) { return send(400, E('bad')); } }
      if (!b || typeof b !== 'object' || Array.isArray(b)) return send(400, E('bad'));
      try { const [code, body] = await fn(req, b, ip); send(code, body); }
      catch (e) { console.error(key, e); send(500, E('server')); }
    });
  });
  server.pushTick = pushTick;
  server.on('close', () => { closing = true; clearInterval(timer); Promise.resolve(ticking).then(() => db.close()); });
  return server;
}

module.exports = { createApp, openDb, hashPassword };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const port = +process.env.PORT || 8080;
  createApp({ dataDir: process.env.DATA_DIR || path.join(root, 'data'), staticDir: process.env.STATIC_DIR || root })
    .listen(port, () => console.log('imjang server on :' + port));
}
