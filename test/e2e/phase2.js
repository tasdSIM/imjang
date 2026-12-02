// usage: node phase2.js <appDir> <outDir> <th|en> [w h]
// History, quick picks, meal slots, categories, weigh-ins and "why this goal".
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const port = 5800 + Math.floor(Math.random() * 300);
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(port);
const wait = ms => new Promise(r => setTimeout(r, ms));
const key = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const kapao = { id: 'kapao', por: 1, e: '🍳', n: 'ข้าวกะเพราไก่ไข่ดาว', k: 620, p: 28, f: 28, c: 60, m: 'l', t: '12:10' };
const latte = { id: 'latte', por: 1, e: '☕', n: 'ลาเต้เย็น (ไม่หวาน)', k: 150, p: 8, f: 7, c: 12, m: 'b', t: '08:00' };
const logs = {};
for (let i = 1; i <= 6; i++) logs[key(i)] = [latte, kapao, ...(i % 2 ? [{ e: '🍽️', n: 'ส้มตำร้านป้า', k: 150, p: 0, f: 0, c: 0, m: 'd', t: '18:30' }] : [])];
logs[key(3)].push({ e: '🍕', n: 'old item without slot', k: 900, p: 0, f: 0, c: 0 }); // older saves had no slot or time
// an older save: no weights, no start
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'chick', name: lang === 'th' ? 'ไข่ดาว' : 'Sunny' }, prof: { sex: 'f', age: 30, h: 160, w: 65, gw: 60, act: 1, sp: 1 }, plan: { bmr: 1340, tdee: 1840, target: 1380, dir: -1, capped: true, weeks: 12, rate: .42, p: 104, f: 38, c: 156 }, coins: 30, days: 6, streak: 6, lastDay: key(1), logs, bonus: {} };
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const pg = await b.newPage();
  const errs = [], wide = [], r = {};
  pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument(s => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('imjang.v1', s); sessionStorage.setItem('seeded', '1'); } Date.prototype.getHours = function () { return 12; }; }, JSON.stringify(seed));
  await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' });
  const click = async s => { await pg.waitForSelector(s, { visible: true }); await pg.click(s); await wait(200); };
  const shot = async (name, full = true) => {
    await wait(250);
    const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth));
    if (w > 0) wide.push(`${name}: +${w}px`);
    await pg.screenshot({ path: path.join(out, `${lang}-${name}.png`), fullPage: full });
  };
  r.migrated = await pg.evaluate(() => ({ weights: S.weights, start: S.prof.start, goal: S.prof.goal }));
  r.week = await pg.$$eval('.wday', bs => bs.map(b => b.className + '|' + b.querySelector('.dot').className));
  await shot('home');
  // a past day
  await click(`[data-day="${key(3)}"]`);
  r.day = await pg.evaluate(() => ({ groups: [...document.querySelectorAll('#sheet .mg-h b')].map(x => x.textContent), kcal: document.querySelector('#sheet .card .fd').textContent }));
  await shot('day', false); await click('#cl');
  // add sheet: slot follows the clock (12:00 -> lunch), quick picks, categories
  await click('#add');
  r.slot = await pg.$eval('.slots .on', e => e.dataset.sl);
  r.quick = await pg.$$eval('.qk', bs => bs.map(b => b.textContent));
  await shot('add', false);
  await click('[data-cat="fruit"]'); r.fruit = await pg.$$eval('.food', bs => bs.length);
  await click('[data-cat="all"]'); r.all = await pg.$$eval('.food', bs => bs.length);
  await click('[data-sl="s"]');
  await click('[data-qk="0"]'); await wait(2400);
  r.afterQuick = await pg.evaluate(() => { const l = todayLog(); return { n: l.length, last: l[l.length - 1] }; });
  // weigh in: 63.4 kg -> target changes
  if (await pg.evaluate(() => !document.querySelector('#wrap').classList.contains('hidden'))) await click('#cl');
  await click('#wt');
  await shot('weight0', false);
  const setW = async (kg, dec) => {
    await pg.$eval('#wk', (el, i) => { el.scrollTop = i * 48; el.dispatchEvent(new Event('scroll')); }, kg - 30);
    await pg.$eval('#wdc', (el, i) => { el.scrollTop = i * 48; el.dispatchEvent(new Event('scroll')); }, dec);
    await wait(150); await click('#ws');
  };
  await setW(63, 4);
  r.w1 = await pg.evaluate(() => ({ w: S.prof.w, target: S.plan.target, msg: document.querySelector('#sheet .evnote') && document.querySelector('#sheet .evnote').textContent, weights: S.weights.length }));
  await shot('weight1', false);
  // reach the goal: 59.8 kg -> +50 coins, plan is maintenance, offer to switch
  const coins0 = await pg.evaluate(() => S.coins);
  await setW(59, 8);
  r.w2 = await pg.evaluate(c0 => ({ coins: S.coins - c0, dir: S.plan.dir, target: S.plan.target, tdee: S.plan.tdee, keepBtn: !!document.querySelector('#keep'), msg: document.querySelector('#sheet .evnote').textContent }), coins0);
  await shot('weight2', false);
  await click('#keep');
  r.keep = await pg.evaluate(() => ({ goal: S.prof.goal, gw: S.prof.gw, start: S.prof.start, msg: document.querySelector('#sheet .evnote').textContent, chartDots: document.querySelectorAll('.wchart circle').length }));
  await shot('weight3', false);
  await click('#cl');
  await shot('home2');
  // why this goal
  await click('#set'); await click('#why');
  r.why = await pg.evaluate(() => ({ view, eq: document.querySelector('.eq') && document.querySelector('.eq').textContent.replace(/\s+/g, ' ').trim() }));
  await click('#ok'); r.back = await pg.evaluate(() => view);
  console.log(JSON.stringify({ lang, ...r, wide, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
