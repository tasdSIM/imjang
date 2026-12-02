// usage: node move.js <appDir> <outDir> <th|en> [w h] — GitHub Pages hands the user (and their data) to imjang.cpxsim.online
// Both addresses are faked with request interception: the old one serves files from disk, the new one is the real server.
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const port = 7600 + Math.floor(Math.random() * 300);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'imjang-mv-'));
const srv = spawn(process.execPath, [path.join(root, 'server', 'main.js')], { env: Object.assign({}, process.env, { PORT: port, DATA_DIR: dataDir }), stdio: 'ignore' });
const OLD = 'https://tasdsim.github.io/imjang/', NEW = 'https://imjang.cpxsim.online/';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0'), T = (d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()))(new Date());
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'bunny', name: 'Pom' }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins: 321, days: 40, streak: 9, lastDay: T, logs: { [T]: [{ e: '🍚', n: 'rice', k: 500, p: 0, f: 0, c: 0, m: 'l', t: '12:00' }] }, myFoods: [{ id: 'u_1', e: '🍲', n: 'แกงแม่', k: 333, p: 1, f: 1, c: 1 }], weights: [{ d: T, w: 60 }], ts: 1000 };
const r = {}, errs = [], wide = [];
(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch (e) {} await wait(100); }
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  async function page(state) {
    const ctx = await b.createBrowserContext(), pg = await ctx.newPage();
    await pg.setBypassServiceWorker(true);
    await pg.setRequestInterception(true);
    pg.on('request', async q => {
      const u = q.url();
      try {
        if (u.startsWith(OLD)) {
          let p = decodeURIComponent(new URL(u).pathname.slice('/imjang/'.length).split('?')[0]) || 'index.html';
          const f = path.join(root, p);
          if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return q.respond({ status: 404, body: '' });
          return q.respond({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
        }
        if (u.startsWith(NEW)) {
          const res = await fetch(`http://127.0.0.1:${port}/` + u.slice(NEW.length).split('#')[0], { method: q.method(), headers: q.headers(), body: ['GET', 'HEAD'].includes(q.method()) ? undefined : q.postData() });
          return q.respond({ status: res.status, contentType: res.headers.get('content-type') || '', body: Buffer.from(await res.arrayBuffer()) });
        }
        if (/fonts\.(googleapis|gstatic)\.com/.test(u)) return q.respond({ status: 200, contentType: 'text/css', body: '' });
        q.continue();
      } catch (e) { q.abort(); }
    });
    pg.on('pageerror', e => errs.push(e.message));
    await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
    if (state) await pg.evaluateOnNewDocument(s => { if (location.hostname.endsWith('github.io') && !localStorage.getItem('imjang.v1')) localStorage.setItem('imjang.v1', s); }, JSON.stringify(state));
    return pg;
  }
  const chkWide = async (pg, n) => { const w = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (w > 0) wide.push(`${n}: +${w}`); };

  // 1. someone with data on the old address
  const A = await page(seed);
  await A.goto(OLD, { waitUntil: 'networkidle0' }); await wait(300);
  r.oldUrl = A.url(); r.oldView = await A.evaluate(() => view);
  r.movedScreen = await A.$eval('#app', e => e.innerText.replace(/\s+/g, ' ')).catch(() => null);
  await chkWide(A, 'moved'); await A.screenshot({ path: path.join(out, `${lang}-mv-old.png`) });
  await Promise.all([A.waitForNavigation({ waitUntil: 'networkidle0' }), A.click('#mvgo')]); await wait(800);
  r.newUrl = A.url();
  r.askSheet = await A.$eval('#sheet', e => e.innerText.replace(/\s+/g, ' ')).catch(() => null);
  await chkWide(A, 'ask'); await A.screenshot({ path: path.join(out, `${lang}-mv-new.png`) });
  await A.click('#y'); await wait(500);
  r.newState = await A.evaluate(() => [view, S.pet.sp, S.pet.name, S.coins, S.streak, S.myFoods.length, (S.logs[today()] || []).length, location.hostname, 'movedAt' in S]);
  // 2. opening the old address again goes straight to the new one
  await A.goto(OLD, { waitUntil: 'networkidle0' }); await wait(300);
  r.againUrl = A.url(); r.againView = await A.evaluate(() => view);

  // 3. nobody's data on the old address: straight to the new one
  const B = await page(null);
  await B.goto(OLD, { waitUntil: 'networkidle0' }); await wait(300);
  r.emptyUrl = B.url(); r.emptyView = await B.evaluate(() => view);

  // 4. a bad link on the new address is ignored
  const C = await page(null);
  await C.goto(NEW + '#move=z.garbage', { waitUntil: 'networkidle0' }); await wait(400);
  r.badLink = await C.evaluate(() => [location.hash, document.querySelector('#wrap').classList.contains('hidden'), view]);

  console.log(JSON.stringify({ lang, W, ...r, wide, errs }, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; }).finally(() => { srv.kill(); setTimeout(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) {} }, 300); });
