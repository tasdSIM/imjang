// usage: node push.js <appDir> <outDir> <th|en> [w] — notification switch in settings (fake push service in the page), real server
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process'), puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390'] = process.argv.slice(2);
const port = 7100 + Math.floor(Math.random() * 400), base = `http://localhost:${port}/`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imjang-pn-'));
const srv = spawn(process.execPath, [path.join(root, 'server', 'main.js')], { env: { ...process.env, PORT: port, DATA_DIR: dir }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms)), d = new Date(), T = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'dog', name: 'Momo' }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins: 5, days: 5, streak: 1, lastDay: T, logs: { [T]: [] }, weights: [{ d: T, w: 60 }], ts: 1000 };
const { DatabaseSync } = require('node:sqlite');
const rows = () => { const db = new DatabaseSync(path.join(dir, 'imjang.db'), { readOnly: true }); const r = db.prepare('select tz,lang from push_subs').all(); db.close(); return r.map(x => x.tz + '|' + x.lang); };
const saved = async tok => (await (await fetch(base + 'api/save', { headers: { Authorization: 'Bearer ' + tok } })).json()).data;
const r = {}, errs = [], wide = [];
(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + 'health')).ok) break; } catch (e) {} await wait(100); }
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const pg = await b.newPage(); pg.on('pageerror', e => errs.push(e.message)); await pg.setViewport({ width: +W, height: 844, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument(s => {
    if (!sessionStorage.s) { localStorage.setItem('imjang.v1', s); sessionStorage.s = 1; }
    let sub = null; const perm = () => sessionStorage.perm || 'default';
    Object.defineProperty(Notification, 'permission', { get: perm });
    Notification.requestPermission = async () => { sessionStorage.perm = sessionStorage.next || 'granted'; return perm(); };
    PushManager.prototype.getSubscription = async () => sub;
    PushManager.prototype.subscribe = async o => {
      const u = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), p = u(await crypto.subtle.exportKey('raw', k.publicKey)), au = u(crypto.getRandomValues(new Uint8Array(16)));
      // the browser keeps its subscription across reloads: same endpoint for the tab
      sessionStorage.ep = sessionStorage.ep || 'https://fcm.googleapis.com/fcm/send/fake-' + p.slice(0, 8); const ep = sessionStorage.ep;
      sub = { endpoint: ep, options: { applicationServerKey: o.applicationServerKey.buffer }, toJSON: () => ({ endpoint: ep, keys: { p256dh: p, auth: au } }), unsubscribe: async () => { sub = null; return true; } };
      return sub;
    };
  }, JSON.stringify(seed));
  const click = async s => { await pg.waitForSelector(s, { visible: true, timeout: 6000 }); await pg.$eval(s, e => e.scrollIntoView({ block: 'center' })); await pg.click(s); await wait(500); };
  const txt = s => pg.$eval(s, e => e.innerText.replace(/\s+/g, ' ')).catch(() => null);
  const chk = async n => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(n + w); };
  await pg.goto(base, { waitUntil: 'networkidle0' }); await wait(500);
  await click('#gr'); await pg.type('#an', 'push ' + port); await pg.type('#ap', 'secret1'); await click('#ak'); await click('#ago'); await wait(700); await click('#rcok'); await click('#rcn'); await wait(900);
  await click('#set'); r.off = await txt('#pnbox'); r.icsHidden = !(await pg.$('#rmcal'));
  await pg.evaluate(() => { sessionStorage.next = 'denied'; }); await click('#pn');
  r.denied = [await txt('#pnm'), await pg.$eval('#pn', e => e.checked), rows().length];
  await pg.evaluate(() => { sessionStorage.next = 'granted'; }); await click('#pn'); await wait(700);
  r.on = [await pg.$eval('#pn', e => e.checked), rows(), !!(await pg.$('#pnt'))];
  // weekly summary switch is saved with the account
  const tok = await pg.evaluate(() => ACCT.tok);
  r.weekOn = await pg.$eval('#pnw', e => e.checked); await click('#pnw'); await wait(2200); r.weekOffSaved = (await saved(tok)).remind.w;
  await click('#pnw'); await wait(2200); r.weekOnSaved = (await saved(tok)).remind.w;
  await pg.$eval('#pnbox', e => e.scrollIntoView({ block: 'center' })); await chk('on'); await pg.screenshot({ path: path.join(out, `${lang}-push.png`) });
  await pg.reload({ waitUntil: 'networkidle0' }); await wait(900); r.reload = rows().length;
  await click('#set'); await click('#pn'); await wait(600); r.turnedOff = [rows().length, await pg.evaluate(() => localStorage.getItem('imjang.push'))];
  await click('#pn'); await wait(700); const n1 = rows().length;
  await click('#aco'); await click('#y'); await wait(900); r.signOut = [n1, rows().length, await pg.evaluate(() => [view, localStorage.getItem('imjang.push')])];
  await pg.evaluate(s => { SRV = false; S = Object.assign(defState(), JSON.parse(s)); normalize(); go('home'); openAdd('l'); }, JSON.stringify(seed)); await wait(300);
  r.tap = await pg.evaluate(() => [tab, mslot, !!document.querySelector('#q')]);
  console.log(JSON.stringify({ lang, W, ...r, wide, errs })); await b.close();
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; }).finally(() => { srv.kill(); setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} process.exit(); }, 400); });
