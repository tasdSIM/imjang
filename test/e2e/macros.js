// usage: node macros.js <appDir> <outDir> <th|en> [w h] — protein/fat/carb shown in the food list, summary, custom entry and meals
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const port = 6100 + Math.floor(Math.random() * 300);
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(port);
const wait = ms => new Promise(r => setTimeout(r, ms));
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'dog', name: 'x' }, prof: { sex: 'm', age: 35, h: 175, w: 80, gw: 72, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1730, tdee: 2380, target: 1830, dir: -1, weeks: 16, rate: .5, p: 128, f: 51, c: 211 }, coins: 0, days: 1, logs: {} };
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const pg = await b.newPage(); const errs = [], wide = [], r = {};
  pg.on('pageerror', e => errs.push(e.message));
  await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument(s => { if (!sessionStorage.getItem('s')) { localStorage.setItem('imjang.v1', s); sessionStorage.setItem('s', 1); } Date.prototype.getHours = function () { return 12; }; }, JSON.stringify(seed));
  await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' });
  const click = async s => { await pg.waitForSelector(s, { visible: true }); await pg.click(s); await wait(200); };
  const chkWide = async n => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(`${n}: +${w}`); };
  await click('#add');
  r.firstRow = await pg.$eval('.food', e => e.innerText.replace(/\s+/g, ' '));
  await click('[data-cat="one"]'); await click('[data-f="kapao"]'); await click('[data-p="1.5"]');
  r.summary = await pg.$eval('.selsum', e => e.innerText.replace(/\s+/g, ' '));
  await chkWide('list'); await pg.screenshot({ path: path.join(out, `${lang}-m-list.png`) });
  await click('#fd'); await wait(2300);
  await click('#add'); await click('[data-t="custom"]');
  await pg.type('#cn', 'Protein shake'); await pg.type('#cp', '30'); await pg.type('#cfat', '3'); await pg.type('#cc', '8');
  await chkWide('custom'); await pg.screenshot({ path: path.join(out, `${lang}-m-custom.png`) });
  await click('#cf'); await wait(2300);
  r.logged = await pg.evaluate(() => todayLog().map(m => [m.n, m.k, m.p, m.f, m.c]));
  r.mealMac = await pg.$$eval('.meal .mac', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  r.totals = await pg.evaluate(() => totals());
  await chkWide('home'); await pg.screenshot({ path: path.join(out, `${lang}-m-home.png`), fullPage: true });
  // empty everything -> error, nothing logged
  await click('#add'); await click('[data-t="custom"]'); await click('#cf');
  r.emptyErr = await pg.$eval('#ce', e => e.textContent); r.countAfterEmpty = await pg.evaluate(() => todayLog().length);
  r.khaosoi = await pg.evaluate(() => FOODS.find(f => f[0] === 'khaosoi').slice(4, 8));
  console.log(JSON.stringify({ lang, ...r, wide, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
