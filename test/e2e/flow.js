// usage: node flow.js <appDir> <outDir> <th|en> [width height]
// Walks the whole first-run flow like a user and screenshots every step.
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const port = 5200 + Math.floor(Math.random() * 500);
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(port);
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const pg = await b.newPage();
  const errs = [], wide = [];
  pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  pg.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
  await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument(l => { if (!localStorage.getItem('imjang.v1')) localStorage.setItem('imjang.v1', JSON.stringify({ lang: l })); }, lang);
  await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' });
  let n = 0;
  const shot = async name => {
    await wait(250);
    const w = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (w > 0) wide.push(`${name}: +${w}px`);
    await pg.screenshot({ path: path.join(out, `${lang}-${String(++n).padStart(2, '0')}-${name}.png`), fullPage: true });
  };
  const click = async s => { await pg.waitForSelector(s, { visible: true }); await pg.click(s); await wait(150); };
  const wheelTo = async (id, index) => { await pg.$eval('#' + id, (el, i) => { el.scrollTop = i * 48; el.dispatchEvent(new Event('scroll')); }, index); await wait(200); };
  // intro
  for (let i = 0; i < 3; i++) { await shot('intro' + (i + 1)); await click('#nx'); }
  await shot('welcome'); await click('[data-s="cat"]'); await click('#go');
  await click('#hb'); await wait(1200); await shot('hatch'); await click('#ok');
  await shot('name'); await click('#ok');
  await shot('intro-say'); await click('#nx');
  await shot('goal'); await click('[data-v="lose"]');
  await shot('goalR'); await click('#nx');
  await shot('sex'); await click('[data-v="f"]');
  await shot('age'); await click('#ok');
  await shot('ageR'); await click('#nx');
  await wheelTo('ww', 65 - 30); await shot('hw'); await click('#ok');
  await shot('bmr'); const bmrChip = await pg.$eval('.ans', e => e.textContent); await click('#nx');
  await shot('gw'); const gwChip = await pg.$eval('.ans', e => e.textContent); await click('#ok');
  await shot('act'); await click('[data-v="1"]');
  await shot('tdee'); const tdeeChip = await pg.$eval('.ans', e => e.textContent); await click('#nx');
  await shot('speed'); await click('[data-v="1"]');
  await shot('gap'); const gapChip = await pg.$eval('.ans', e => e.textContent); await click('#nx');
  await shot('event'); await click('[data-v="trip"]');
  const d = new Date(Date.now() + 200 * 864e5), iso = d.toISOString().slice(0, 10);
  await pg.$eval('#in', (e, v) => { e.value = v; }, iso);
  await shot('evDate'); await click('#ok');
  await shot('evR'); await click('#nx');
  await shot('plan');
  const plan = await pg.evaluate(() => ({ eq: [...document.querySelectorAll('.eq b')].map(b => b.textContent), big: document.querySelector('.big').textContent, ev: (document.querySelector('.evnote') || {}).textContent, state: JSON.parse(localStorage.getItem('imjang.v1')).plan }));
  await click('#ok');
  await shot('tut0');
  for (let i = 0; i < 3; i++) { await click('#feed1'); await wait(800); }
  await shot('tut-full'); await click('#nx');
  await shot('tut-fat'); await click('#nx');
  await shot('tut-ok'); await click('#nx');
  await shot('pledge');
  // trace the heart: same shape as the app draws
  const pts = await pg.$eval('#trace', cv => {
    const r = cv.getBoundingClientRect(), w = cv.clientWidth, h = cv.clientHeight, s = Math.min(w * 0.8 / 32, h * 0.82 / 30), ox = w / 2, oy = h / 2 - s * 2, o = [];
    for (let k = 0; k <= 80; k++) { const a = k / 80 * Math.PI * 2; o.push([r.left + ox + 16 * Math.sin(a) ** 3 * s, r.top + oy - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * s]); }
    return o;
  });
  await pg.mouse.move(pts[0][0], pts[0][1]); await pg.mouse.down();
  for (const [x, y] of pts) await pg.mouse.move(x, y, { steps: 2 });
  await pg.mouse.up();
  const pledgeOn = await pg.$eval('#ok', e => !e.disabled);
  await shot('pledge-done'); await click('#ok');
  await shot('home');
  const home = await pg.evaluate(() => ({ say: document.querySelector('.say').textContent, onboarded: JSON.parse(localStorage.getItem('imjang.v1')).onboarded }));
  console.log(JSON.stringify({ lang, chips: { bmrChip, gwChip, tdeeChip, gapChip }, plan, pledgeOn, home, wide, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
