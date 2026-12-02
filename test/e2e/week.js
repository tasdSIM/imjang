// usage: node week.js <appDir> <outDir> <th|en> [w] — the 7-day summary sheet with 14 days of seeded data, and with none
const http = require('http'), fs = require('fs'), path = require('path'), puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390'] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const port = 6400 + Math.floor(Math.random() * 300);
const srv = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(port);
const wait = ms => new Promise(r => setTimeout(r, ms)), pad = n => String(n).padStart(2, '0'), dk = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return dk(d); };
const meal = (k, p, m) => ({ e: '🍚', n: 'x', k, p, f: 10, c: 50, m });
// last 7 days (1..7 ago): 6 logged; 1400 target; days 1,2,3,5 near (±10%), 4 over, 6 under, 7 none
const logs = { [ago(1)]: [meal(700, 40, 'l'), meal(690, 35, 'd')], [ago(2)]: [meal(1450, 80, 'l')], [ago(3)]: [meal(1300, 70, 'd')], [ago(4)]: [meal(1900, 60, 'd')], [ago(5)]: [meal(1500, 90, 'l')], [ago(6)]: [meal(600, 20, 'b')],
  // the 7 before: 3 logged, about 1800
  [ago(8)]: [meal(1800, 50, 'l')], [ago(10)]: [meal(1750, 50, 'l')], [ago(12)]: [meal(1850, 50, 'l')] };
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'bunny', name: 'Pom' }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose', start: { d: ago(20), w: 61, rate: .3 } },
  plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins: 5, days: 20, streak: 6, lastDay: ago(1), logs,
  water: { [ago(1)]: 8, [ago(2)]: 8, [ago(3)]: 3 }, moves: { [ago(5)]: [{ a: 'walk', min: 30, k: 0, t: '07:00' }] },
  weights: [{ d: ago(9), w: 60.4 }, { d: ago(5), w: 60.1 }, { d: ago(1), w: 59.8 }], ts: 1 };
const r = {}, errs = [], wide = [];
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  async function page(state) {
    const ctx = await b.createBrowserContext(), pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.setViewport({ width: +W, height: 844, deviceScaleFactor: 2 });
    await pg.evaluateOnNewDocument(s => { if (!sessionStorage.s) { localStorage.setItem('imjang.v1', s); sessionStorage.s = 1; } }, JSON.stringify(state));
    await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' }); await wait(300); return pg;
  }
  const chk = async (pg, n) => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(n + w); };
  const A = await page(seed);
  r.btn = await A.$eval('#wk7', e => e.textContent);
  await A.click('#wk7'); await wait(300);
  r.sheet = await A.$eval('#sheet', e => e.innerText.replace(/\s+/g, ' '));
  r.stats = await A.evaluate(() => { const w = weekStats(yest()); return [w.logged, w.near, w.avgK, w.avgG, Math.round(w.avgP), w.water, w.mvMin, w.wFrom, w.wTo]; });
  r.bars = await A.$$eval('.wk7b', e => e.map(x => { const f = x.querySelector('.fill'); return f ? f.className.replace('fill ', '') : '-'; }));
  await chk(A, 'week'); await A.screenshot({ path: path.join(out, `${lang}-week.png`) });
  await A.evaluate(() => document.querySelector('#sheet').scrollTo(0, 9999)); await wait(100); await A.screenshot({ path: path.join(out, `${lang}-week2.png`) });
  await A.click('#cl'); await wait(200);
  await A.evaluate(() => openAdd('w')); await wait(200); r.fromNotification = await A.$eval('#sheet h3', e => e.textContent);
  const B = await page(Object.assign({}, seed, { logs: {}, water: {}, moves: {}, weights: [{ d: ago(30), w: 60 }] }));
  await B.click('#wk7'); await wait(300); r.empty = await B.$eval('#sheet', e => e.innerText.replace(/\s+/g, ' ')); await chk(B, 'empty');
  console.log(JSON.stringify({ lang, W, ...r, wide, errs }, null, 1)); await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; srv.close(); });
