// Runs the real server on a spare port with an empty database and checks accounts and saves.
//   node test/server.js        (Node 24+; also run while building the Docker image)
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const crypto = require('node:crypto');
const { createApp } = require('../server/main.js'), push = require('../server/push.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imjang-test-'));
const pushed = []; let pushCode = 201;   // what the server would have sent to the push services
const app = createApp({ dataDir: dir, staticDir: path.join(__dirname, '..'),
  sendPush: async (key, subject, sub, payload) => { pushed.push({ endpoint: sub.endpoint, payload, subject }); return pushCode; } });

app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + app.address().port;
  const call = async (method, p, body, tok) => {
    const r = await fetch(base + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}),
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    return { status: r.status, j, text, type: r.headers.get('content-type') || '', cache: r.headers.get('cache-control') };
  };
  const save = (name, extra) => Object.assign({ pet: { sp: 'cat', name }, logs: { '2026-11-27': [{ n: 'x', k: 500 }] }, ts: Date.now() }, extra);
  let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
  try {
    // the app's files, and nothing else
    let r = await call('GET', '/');
    ok(r.status === 200 && r.type.startsWith('text/html') && r.text.includes('imjang'), 'serves the page at /');
    ok(r.cache === 'no-cache', 'page is revalidated');
    ok((await call('GET', '/sw.js')).cache === 'no-cache', 'service worker is revalidated');
    ok((await call('GET', '/manifest.webmanifest')).status === 200, 'manifest');
    ok((await call('GET', '/icons/icon-192.png')).type === 'image/png', 'icon');
    ok((await call('GET', '/pet/cat-1-happy.webp')).type === 'image/webp', 'pet art');
    ok((await call('GET', '/privacy.html')).status === 200, 'privacy page');
    ok((await call('GET', '/vendor/zxing-library-0.21.3.min.js')).type.startsWith('text/javascript'), 'barcode reader script');
    for (const p of ['/server/main.js', '/test/server.js', '/deploy/deploy-vm.sh', '/Dockerfile', '/data/imjang.db', '/.git/config', '/pet/../server/main.js', '/README.md'])
      ok((await call('GET', p)).status === 404, 'hidden: ' + p);
    ok((await call('GET', '/health')).text === 'ok', 'health');
    ok((await call('GET', '/api/ping')).j.ok === true, 'ping');

    // sign up
    ok((await call('POST', '/api/register', { name: 'a', password: 'secret1', consent: true })).j.error === 'name', 'name too short');
    ok((await call('POST', '/api/register', { name: 'me@x.com', password: 'secret1', consent: true })).j.error === 'nameChars', 'no e-mail as name');
    ok((await call('POST', '/api/register', { name: 'มะลิ', password: '123', consent: true })).j.error === 'pw', 'password too short');
    ok((await call('POST', '/api/register', { name: 'มะลิ', password: 'secret1' })).j.error === 'consent', 'consent required');
    r = await call('POST', '/api/register', { name: '  มะลิ  Cat ', password: 'secret1', consent: true });
    ok(r.status === 200 && r.j.me.name === 'มะลิ Cat' && r.j.token, 'registered');
    ok(/^[A-HJKMNP-TV-Z2-9]{4}(-[A-HJKMNP-TV-Z2-9]{4}){3}$/.test(r.j.recovery), 'recovery code given at sign-up');
    const A = r.j.token, RC1 = r.j.recovery;
    ok((await call('POST', '/api/register', { name: 'มะลิ cat', password: 'secret2', consent: true })).status === 409, 'name taken (any case)');

    // sign in
    ok((await call('POST', '/api/login', { name: 'มะลิ cat', password: 'nope' })).status === 401, 'wrong password');
    r = await call('POST', '/api/login', { name: 'มะลิ CAT', password: 'secret1' });
    ok(r.status === 200, 'login'); const B = r.j.token;   // a second device
    ok((await call('GET', '/api/me', undefined, A)).j.me.name === 'มะลิ Cat', 'me');
    ok((await call('GET', '/api/me', undefined, 'x'.repeat(40))).status === 401, 'bad token');

    // saves: first write, then a second device that is behind gets 409 with the newer copy
    r = await call('GET', '/api/save', undefined, A);
    ok(r.j.rev === 0 && r.j.data === null, 'empty save');
    ok((await call('PUT', '/api/save', { base: 0, data: { nope: 1 } }, A)).status === 400, 'save shape checked');
    r = await call('PUT', '/api/save', { base: 0, data: save('Mali') }, A);
    ok(r.status === 200 && r.j.rev === 1, 'first save');
    r = await call('PUT', '/api/save', { base: 0, data: save('Other') }, B);
    ok(r.status === 409 && r.j.rev === 1 && r.j.data.pet.name === 'Mali', 'stale save refused with the newer copy');
    r = await call('PUT', '/api/save', { base: 1, data: save('Both') }, B);
    ok(r.status === 200 && r.j.rev === 2, 'save after catching up');
    ok((await call('GET', '/api/save', undefined, A)).j.data.pet.name === 'Both', 'other device reads it');
    ok((await call('PUT', '/api/save', { base: 2, data: save('Big', { pad: 'x'.repeat(1100 * 1024) }) }, A)).status === 413, 'too big');

    // password change signs the other device out
    ok((await call('POST', '/api/password', { old: 'bad', password: 'secret9' }, A)).j.error === 'oldPw', 'old password checked');
    ok((await call('POST', '/api/password', { old: 'secret1', password: 'secret9' }, A)).status === 200, 'password changed');
    ok((await call('GET', '/api/me', undefined, B)).status === 401, 'other device signed out');
    ok((await call('GET', '/api/me', undefined, A)).status === 200, 'this device still in');

    // forgotten password: the recovery code (any case, no dashes) sets a new one, signs everyone out, and is replaced
    const A2 = (await call('POST', '/api/login', { name: 'มะลิ cat', password: 'secret9' })).j.token;
    ok((await call('POST', '/api/recover', { name: 'มะลิ cat', code: 'AAAA-AAAA-AAAA-AAAA', password: 'fresh12' })).j.error === 'badCode', 'wrong recovery code');
    ok((await call('POST', '/api/recover', { name: 'nobody', code: RC1, password: 'fresh12' })).j.error === 'badCode', 'recovery code of someone else');
    ok((await call('POST', '/api/recover', { name: 'มะลิ cat', code: RC1, password: '12' })).j.error === 'pw', 'new password checked');
    r = await call('POST', '/api/recover', { name: 'มะลิ cat', code: RC1.toLowerCase().replace(/-/g, ' '), password: 'fresh12' });
    ok(r.status === 200 && r.j.token && r.j.recovery && r.j.recovery !== RC1, 'recovered with a new code');
    const RC2 = r.j.recovery;
    ok((await call('GET', '/api/me', undefined, A2)).status === 401, 'recovery signs other devices out');
    ok((await call('POST', '/api/login', { name: 'มะลิ cat', password: 'fresh12' })).status === 200, 'new password works');
    ok((await call('POST', '/api/recover', { name: 'มะลิ cat', code: RC1, password: 'other12' })).status === 400, 'old code used up');
    ok((await call('GET', '/api/save', undefined, r.j.token)).j.data.pet.name === 'Both', 'save kept after recovery');
    const R = r.j.token;
    ok((await call('POST', '/api/recovery', { password: 'wrong' }, R)).j.error === 'badPw', 'new code needs the password');
    const r3 = await call('POST', '/api/recovery', { password: 'fresh12' }, R);
    ok(r3.status === 200 && r3.j.recovery !== RC2, 'new code on request');
    ok((await call('POST', '/api/recover', { name: 'มะลิ cat', code: RC2, password: 'other12' })).status === 400, 'replaced code stops working');
    ok((await call('POST', '/api/recover', { name: 'มะลิ cat', code: r3.j.recovery, password: 'secret9' })).status === 200, 'latest code works');
    const A3 = (await call('POST', '/api/login', { name: 'มะลิ cat', password: 'secret9' })).j.token;

    // logout
    ok((await call('POST', '/api/logout', {}, A3)).status === 200 && (await call('GET', '/api/me', undefined, A3)).status === 401, 'logout');

    // delete: needs the password, then the account, its save and sessions are gone
    const C = (await call('POST', '/api/login', { name: 'มะลิ cat', password: 'secret9' })).j.token;
    ok((await call('POST', '/api/delete', { password: 'wrong' }, C)).j.error === 'badPw', 'delete needs the password');
    ok((await call('POST', '/api/delete', { password: 'secret9' }, C)).status === 200, 'deleted');
    ok((await call('GET', '/api/me', undefined, C)).status === 401, 'session gone');
    ok((await call('POST', '/api/login', { name: 'มะลิ cat', password: 'secret9' })).status === 401, 'account gone');
    r = await call('POST', '/api/register', { name: 'มะลิ cat', password: 'secret1', consent: true });
    ok(r.status === 200 && (await call('GET', '/api/save', undefined, r.j.token)).j.rev === 0, 'name free again, old save not inherited');

    // ---- web push ----
    // the example in RFC 8291, appendix A
    ok(push.encrypt('When I grow up, I want to be a watermelon',
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), priv: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') }).toString('base64url')
      === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'payload encryption matches RFC 8291');
    const jwk = push.newVapid(), vh = push.vapidHeader(jwk, 'https://fcm.googleapis.com/fcm/send/x', 'https://imjang.cpxsim.online', Date.now());
    const [vm0, h64, p64, s64, k64] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(vh), claims = JSON.parse(Buffer.from(p64, 'base64url'));
    ok(vm0 && k64 === push.publicKey(jwk) && claims.aud === 'https://fcm.googleapis.com' && claims.exp - Date.now() / 1000 < 86400
      && crypto.verify('sha256', Buffer.from(h64 + '.' + p64), { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s64, 'base64url')), 'VAPID token signed');
    const P = (await call('POST', '/api/login', { name: 'มะลิ cat', password: 'secret1' })).j.token;
    const ec = crypto.createECDH('prime256v1'); ec.generateKeys();
    const mkSub = (id, host) => ({ endpoint: `https://${host || 'fcm.googleapis.com'}/send/${id}`, keys: { p256dh: ec.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
    const subTo = (sub, tok, tz, lang) => call('POST', '/api/push/subscribe', { sub, tz: tz || 'Asia/Bangkok', lang: lang || 'th' }, tok);
    ok(Buffer.from((await call('GET', '/api/push/key')).j.key, 'base64url').length === 65, 'public key');
    ok((await subTo(mkSub('a'))).status === 401, 'subscribing needs a sign-in');
    for (const h of ['evil.example', 'localhost', '127.0.0.1', 'fcm.googleapis.com.evil.example', 'fcm.googleapis.com:8080', 'x@evil.example', 'evilpush.apple.com'])
      ok((await subTo(mkSub('a', h), P)).status === 400, 'refused push host: ' + h);
    ok((await subTo(Object.assign(mkSub('a'), { endpoint: 'http://fcm.googleapis.com/send/a' }), P)).status === 400, 'https only');
    ok((await subTo(Object.assign(mkSub('a'), { keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'), auth: 'AAAAAAAAAAAAAAAAAAAAAA' } }), P)).status === 400, 'key must be on the curve');
    ok((await subTo(mkSub('a'), P)).status === 200 && (await subTo(mkSub('apple', 'web.push.apple.com'), P, 'Nowhere/Bad', 'en')).status === 200, 'subscribed');
    const day = '2026-12-01', at = hm => Date.parse(`${day}T${hm}:00+07:00`);
    let rev = 0;
    const put = async logs => { rev = (await call('PUT', '/api/save', { base: rev, data: { pet: { sp: 'cat', name: 'โมจิ' }, logs: { [day]: logs }, remind: { on: false, b: '08:00', l: '12:00', d: '18:30' }, ts: 1 } }, P)).j.rev; };
    await app.pushTick(at('08:00')); ok(pushed.length === 0, 'nothing without a save');
    await put([{ n: 'x', k: 1, m: 'b' }]);
    await app.pushTick(at('07:59')); ok(pushed.length === 0, 'not before the time');
    await app.pushTick(at('08:00')); ok(pushed.length === 0, 'not for a meal already logged');
    await app.pushTick(at('12:00')); ok(pushed.length === 2, 'lunch to both devices');
    ok(pushed[0].payload.slot === 'l' && pushed.some(x => x.payload.title === 'โมจิ หิวแล้ว ถึงเวลามื้อกลางวัน') && pushed.some(x => x.payload.title === 'โมจิ: time for lunch'), 'in each device\'s language');
    ok(pushed[0].subject === 'https://imjang.cpxsim.online', 'contact is the site, not a person');
    await app.pushTick(at('12:01')); await app.pushTick(at('12:09')); ok(pushed.length === 2, 'once only');
    ok((await subTo(mkSub('a'), P)).status === 200, 'app reopened, subscribes again'); await app.pushTick(at('12:05')); ok(pushed.length === 2, 'still once');
    await app.pushTick(at('18:41')); ok(pushed.length === 2, 'too late after a long outage');
    await app.pushTick(at('18:39')); ok(pushed.length === 4, 'up to ten minutes late');
    await app.pushTick(Date.parse('2026-12-02T12:00:00+07:00')); ok(pushed.length === 6, 'again the next day');
    ok((await subTo(mkSub('tokyo'), P, 'Asia/Tokyo')).status === 200, 'another time zone');
    await app.pushTick(Date.parse('2026-12-03T10:00:00+07:00')); ok(pushed.length === 7 && pushed[6].endpoint.endsWith('tokyo'), 'at that device\'s own noon');
    ok((await call('POST', '/api/push/test', { endpoint: mkSub('a').endpoint }, P)).status === 200 && pushed.length === 8, 'test notification');
    ok((await call('POST', '/api/push/test', { endpoint: mkSub('zzz').endpoint }, P)).status === 404, 'only own devices');
    await call('POST', '/api/push/unsubscribe', { endpoint: mkSub('tokyo').endpoint }, P);
    pushCode = 410; ok((await call('POST', '/api/push/test', { endpoint: mkSub('apple', 'web.push.apple.com').endpoint }, P)).status === 502, 'a dead subscription');
    ok((await call('POST', '/api/push/test', { endpoint: mkSub('apple', 'web.push.apple.com').endpoint }, P)).status === 404, '… is removed');
    pushCode = 201;
    for (let i = 0; i < 12; i++) await subTo(mkSub('many' + i), P);
    pushed.length = 0; await app.pushTick(Date.parse('2026-12-04T12:00:00+07:00')); ok(pushed.length === 10, 'at most ten devices');
    // weekly summary: Monday 2026-12-07 09:00 Bangkok; days logged in the 7 days before
    const put2 = async (logs, w) => { rev = (await call('PUT', '/api/save', { base: rev, data: { pet: { sp: 'cat', name: 'โมจิ' }, logs, remind: { b: '08:00', l: '12:00', d: '18:30', w }, ts: 1 } }, P)).j.rev; };
    const wk = { '2026-12-01': [{ m: 'b' }], '2026-12-03': [{ m: 'l' }], '2026-12-06': [{ m: 'd' }], '2026-12-07': [{ m: 'b' }], '2026-11-29': [{ m: 'b' }] };
    await put2(wk);
    pushed.length = 0; await app.pushTick(Date.parse('2026-12-06T09:00:00+07:00')); ok(!pushed.some(x => x.payload.slot === 'w'), 'not on a Sunday');
    pushed.length = 0; await app.pushTick(Date.parse('2026-12-07T09:02:00+07:00'));
    const wks = pushed.filter(x => x.payload.slot === 'w');
    ok(wks.length === 10 && wks.some(x => x.payload.body === 'บันทึกไว้ 3 จาก 7 วัน แตะเพื่อดูสรุป'), 'weekly summary on Monday, counting the 7 days before');
    pushed.length = 0; await app.pushTick(Date.parse('2026-12-07T09:05:00+07:00')); ok(pushed.length === 0, 'weekly once');
    await put2({}); pushed.length = 0; await app.pushTick(Date.parse('2026-12-14T09:00:00+07:00')); ok(!pushed.some(x => x.payload.slot === 'w'), 'nothing for an empty week');
    await put2(wk, false); pushed.length = 0; await app.pushTick(Date.parse('2026-12-21T09:00:00+07:00')); ok(!pushed.some(x => x.payload.slot === 'w'), 'weekly can be turned off');
    await call('POST', '/api/logout', {}, P);
    pushed.length = 0; await app.pushTick(Date.parse('2026-12-05T12:00:00+07:00')); ok(pushed.length === 0, 'signing out ends the notifications');
    ok((await call('GET', '/server/push.js')).status === 404, 'push source hidden');

    // too many wrong tries from one address (earlier wrong ones count too; right ones don't)
    let last, n429 = 0;
    for (let i = 0; i < 25; i++) { last = await call('POST', '/api/login', { name: 'nobody', password: 'xxxxxx' }); if (last.status === 429) n429++; }
    ok(last.status === 429 && n429 >= 5, 'wrong sign-ins are limited');
    ok((await call('POST', '/api/recover', { name: 'มะลิ cat', code: r3.j.recovery, password: 'x12345' })).status === 429, 'recovery limited too');

    console.log(`server test passed (${n} checks)`);
  } catch (e) {
    console.error('server test FAILED:', e.message); process.exitCode = 1;
  } finally {
    // the database closes when the server has closed; only then can Windows remove its folder
    app.close(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} });
    app.closeAllConnections();
  }
});
