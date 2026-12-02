// usage: node account.js <appDir> <outDir> <th|en> [w h] — accounts + sync against the real server (server/main.js)
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const port = 7100 + Math.floor(Math.random() * 400), base = `http://127.0.0.1:${port}/`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'imjang-e2e-'));
const srv = spawn(process.execPath, [path.join(root, 'server', 'main.js')], { env: Object.assign({}, process.env, { PORT: port, DATA_DIR: dataDir }), stdio: 'pipe' });
srv.stderr.on('data', d => { if (!/ExperimentalWarning|--trace-warnings/.test(d)) process.stderr.write('[srv] ' + d); });
const wait = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0'), dk = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const T = dk(new Date());
const seed = (name, sp, coins) => ({ lang, introSeen: true, onboarded: true, pet: { sp, name }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins, days: 5, streak: 1, lastDay: T, logs: { [T]: [{ e: '🍚', n: 'rice', k: 500, p: 0, f: 0, c: 0, m: 'l', t: '12:00' }] }, weights: [{ d: T, w: 60 }], ts: 1000 });
const NAME = lang === 'th' ? 'มะลิ ' + port : 'Mali ' + port;
const errs = [], wide = [], r = {};

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + 'health')).ok) break; } catch (e) {} await wait(100); }
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  async function device(tag, state) {
    const ctx = await b.createBrowserContext(), pg = await ctx.newPage();
    pg.on('pageerror', e => errs.push(tag + ': ' + e.message));
    await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
    if (state) await pg.evaluateOnNewDocument(s => { if (!localStorage.getItem('imjang.v1')) localStorage.setItem('imjang.v1', s); }, JSON.stringify(state));
    else await pg.evaluateOnNewDocument(l => { if (!localStorage.getItem('imjang.v1')) localStorage.setItem('imjang.v1', JSON.stringify({ lang: l, introSeen: true })); }, lang);
    await pg.goto(base, { waitUntil: 'networkidle0' }); await wait(400);
    pg.tag = tag; return pg;
  }
  const click = async (pg, s) => { await pg.waitForSelector(s, { visible: true, timeout: 5000 }); await pg.click(s); await wait(250); };
  const txt = (pg, s) => pg.$eval(s, e => e.innerText.replace(/\s+/g, ' ')).catch(() => null);
  const shot = (pg, n) => pg.screenshot({ path: path.join(out, `${lang}-ac-${n}.png`) });
  const chkWide = async (pg, n) => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(`${n}: +${w}`); };
  const settle = pg => pg.waitForFunction(() => !acBusy && !acDirty(), { timeout: 8000 }).catch(() => 'timeout');
  const acct = async (tok) => (await (await fetch(base + 'api/save', { headers: { Authorization: 'Bearer ' + tok } })).json());

  // ---- A: has data, creates the account ----
  const A = await device('A', seed('Momo', 'dog', 77));
  r.gate = await txt(A, '#sheet'); await chkWide(A, 'gate'); await shot(A, 'gate');
  await A.keyboard.press('Escape'); await wait(200);
  await A.mouse.click(20, 20); await wait(200);
  r.gateStays = await A.evaluate(() => !document.querySelector('#wrap').classList.contains('hidden') && !!document.querySelector('#gr'));
  await click(A, '#gr');
  await A.type('#an', NAME); await A.type('#ap', 'secret1');
  await click(A, '#ago'); r.noConsent = await txt(A, '#ae');
  await shot(A, 'register'); await chkWide(A, 'register');
  await A.click('#ak'); await click(A, '#ago'); await wait(800);
  // recovery code is shown once; Continue stays off until the box is ticked, and the sheet can't be dismissed
  r.rcSheet = await txt(A, '#sheet'); await chkWide(A, 'recovery'); await shot(A, 'recovery');
  r.rcCode = await A.$eval('#rcv', e => e.textContent);
  r.rcNextOff = await A.$eval('#rcn', e => e.disabled);
  await A.mouse.click(20, 20); await A.keyboard.press('Escape'); await wait(200); r.rcStays = !!(await A.$('#rcv'));
  await A.click('#rcok'); await click(A, '#rcn'); await wait(800);
  await settle(A);
  r.afterGate = await A.evaluate(() => [view, document.querySelector('#wrap').classList.contains('hidden')]);
  await click(A, '#set');
  r.cardIn = await A.$eval('.card #acst', e => e.closest('.card').innerText.replace(/\s+/g, ' ')).catch(() => null);
  await A.$eval('#acst', e => e.scrollIntoView({ block: 'center' })); await shot(A, 'settings-in'); await chkWide(A, 'settings-in');
  const tokA = await A.evaluate(() => ACCT.tok);
  r.serverAfterReg = await acct(tokA).then(s => [s.rev, s.data && s.data.pet.name, s.data && s.data.coins]);
  await click(A, '#cl');
  // A logs water -> pushed
  await click(A, '[data-cup="2"]'); await wait(1800); await settle(A);
  r.serverWaterA = await acct(tokA).then(s => [s.rev, s.data.water[T]]);

  // ---- B: new phone, signs in from the welcome screen ----
  const B = await device('B', null);
  r.welcomeLink = await txt(B, '#wl'); r.welcomeBtn = await txt(B, '#go'); await shot(B, 'welcome');
  await click(B, '#wl'); await B.type('#an', NAME.toUpperCase()); await B.type('#ap', 'wrongpw'); await click(B, '#ago'); await wait(400);
  r.wrongPw = await txt(B, '#ae');
  await B.$eval('#ap', e => e.value = ''); await B.type('#ap', 'secret1'); await click(B, '#ago'); await wait(1200);
  r.bView = await B.evaluate(() => [view, S.pet.name, S.coins, S.water[today()] || 0]);
  await shot(B, 'b-home');
  // B logs activity -> A pulls when it comes back to the foreground
  await click(B, '#mvadd'); await click(B, '[data-a="walk"]'); await click(B, '[data-m="30"]'); await click(B, '#mvs'); await wait(1800); await settle(B);
  await A.evaluate(() => acPull(true)); await wait(800);
  r.aSeesMove = await A.evaluate(() => (S.moves[today()] || []).map(m => m.a));
  r.aHomeShows = await txt(A, '.daycard');

  // ---- conflict: A offline adds water, B online adds food; A comes back -> both kept ----
  await A.setOfflineMode(true);
  await click(A, '[data-cup="5"]'); await wait(1800);
  r.aOffline = await A.evaluate(() => [acSt, acDirty()]);
  await B.evaluate(() => { S.logs[today()].push({ e: '🍌', n: 'banana', k: 105, p: 1, f: 0, c: 27, m: 's', t: '15:00' }); save(); }); await wait(1800); await settle(B);
  await A.setOfflineMode(false); await A.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(1500); await settle(A);
  r.merged = await A.evaluate(() => [S.water[today()], S.logs[today()].map(x => x.n).join(','), (S.moves[today()] || []).length]);
  await B.evaluate(() => acPull(true)); await wait(800);
  r.bAfterMerge = await B.evaluate(() => [S.water[today()], S.logs[today()].map(x => x.n).join(',')]);
  r.serverRev = await acct(tokA).then(s => s.rev);

  // ---- C: a phone that already has its own pet signs in -> asked which to keep ----
  const C = await device('C', seed('Kiwi', 'chick', 5));
  await click(C, '#gi'); await C.type('#an', NAME); await C.type('#ap', 'secret1'); await click(C, '#ago'); await wait(1000);
  r.pickSheet = await txt(C, '#sheet'); await shot(C, 'pick'); await chkWide(C, 'pick');
  await click(C, '#pa'); await wait(500);
  r.cTook = await C.evaluate(() => [view, S.pet.name, S.water[today()]]);

  // ---- B signs out -> its data leaves the device, the account keeps it ----
  await click(B, '#set'); await B.$eval('#aco', e => e.scrollIntoView({ block: 'center' })); await click(B, '#aco');
  r.outSheet = await txt(B, '#sheet'); await shot(B, 'signout');
  await click(B, '#y'); await wait(500);
  r.bAfterOut = await B.evaluate(() => [view, S.onboarded, localStorage.getItem('imjang.acct')]);
  r.accountKept = await acct(tokA).then(s => s.data && s.data.pet.name);

  // ---- change password on A: C is signed out, A stays ----
  await click(A, '#set'); await A.$eval('#acp', e => e.scrollIntoView({ block: 'center' })); await click(A, '#acp');
  await A.type('#po', 'secret1'); await A.type('#pn', 'secret2'); await click(A, '#y'); await wait(600);
  r.pwDone = await txt(A, '#sheet'); await click(A, '#n');
  await C.evaluate(() => { S.coins += 1; save(); }); await wait(2000);
  r.cExpired = await C.evaluate(() => [acSt, !!ACCT.tok]);
  r.cGate = await txt(C, '#sheet'); await shot(C, 'expired');

  // ---- reset warns about the account ----
  await click(A, '#rt'); r.resetAsk = await txt(A, '#sheet'); await click(A, '#n');

  // ---- new recovery code from settings ----
  await A.$eval('#acrc', e => e.scrollIntoView({ block: 'center' })); await click(A, '#acrc');
  await A.type('#rp', 'nope'); await click(A, '#y'); await wait(300); r.rcNewWrong = await txt(A, '#ae');
  await A.$eval('#rp', e => e.value = ''); await A.type('#rp', 'secret2'); await click(A, '#y'); await wait(400);
  r.rcNewCode = await A.$eval('#rcv', e => e.textContent).catch(() => null);
  await A.click('#rcok'); await click(A, '#rcn'); await wait(300);
  r.rcBackToSettings = !!(await A.$('#acrc'));
  r.oldCodeDead = (await fetch(base + 'api/recover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME, code: r.rcCode, password: 'zzz999' }) })).status;

  // ---- delete the account on A ----
  await A.$eval('#acd', e => e.scrollIntoView({ block: 'center' })); await click(A, '#acd');
  await A.type('#dp', 'nope'); await click(A, '#y'); await wait(400); r.delWrong = await txt(A, '#ae');
  await shot(A, 'delete');
  await A.$eval('#dp', e => e.value = ''); await A.type('#dp', 'secret2'); await click(A, '#y'); await wait(500);
  r.delDone = await txt(A, '#sheet');
  r.aAfterDel = await A.evaluate(() => [S.pet.name, localStorage.getItem('imjang.acct')]);
  r.loginAfterDel = (await fetch(base + 'api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME, password: 'secret2' }) })).status;
  await click(A, '#n'); await wait(300);
  r.aAfterDelView = await A.evaluate(() => [view, S.onboarded, document.querySelector('#go').textContent]);

  // ---- D: brand-new user must sign up before hatching ----
  const D = await device('D', null);
  await click(D, '#go'); r.dSheet = await txt(D, 'h3');
  await click(D, '#n'); r.dStillWelcome = await D.evaluate(() => view);
  await click(D, '#go'); await D.type('#an', 'D' + NAME); await D.type('#ap', 'secret1'); await D.click('#ak'); await click(D, '#ago'); await wait(1000);
  const dCode = await D.$eval('#rcv', e => e.textContent); await D.click('#rcok'); await click(D, '#rcn'); await wait(800);
  r.dAfter = await D.evaluate(() => [view, !!ACCT && !!ACCT.tok]);

  // ---- E: forgot the password -> recovery code (typed lower case, no dashes) ----
  const E = await device('E', null);
  await click(E, '#wl'); await E.type('#an', 'D' + NAME); await click(E, '#afg');
  r.forgotSheet = await txt(E, '#sheet'); await chkWide(E, 'forgot'); await shot(E, 'forgot');
  await E.type('#fc', 'AAAA-BBBB-CCCC-DDDD'); await E.type('#fp', 'newpass1'); await click(E, '#fgo'); await wait(400);
  r.forgotWrong = await txt(E, '#ae');
  await E.$eval('#fc', e => e.value = ''); await E.type('#fc', dCode.toLowerCase().replace(/-/g, ''));
  await click(E, '#fgo'); await wait(600);
  r.forgotNewCode = await E.$eval('#rcv', e => e.textContent).catch(() => null);
  await E.click('#rcok'); await click(E, '#rcn'); await wait(800);
  r.eAfter = await E.evaluate(() => [view, !!ACCT && !!ACCT.tok, document.querySelector('#go') && document.querySelector('#go').textContent]);
  await D.evaluate(() => acPull(true)); await wait(800);
  r.dSignedOut = await D.evaluate(() => [acSt, !!document.querySelector('#gi')]);
  r.newPwWorks = (await fetch(base + 'api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'D' + NAME, password: 'newpass1' }) })).status;

  // ---- reload keeps sign-in on a device ----
  console.log(JSON.stringify({ lang, W, ...r, wide, errs }, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; }).finally(() => { srv.kill(); setTimeout(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) {} }, 300); });
