// usage: node scenes.js <appDir> <outDir> — buying and switching scenes in the wardrobe, plus home in each scene
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('puppeteer-core');
const [root, out] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(5793);
const wait = ms => new Promise(r => setTimeout(r, ms));
const day = new Date(), key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const seed = { lang: 'th', introSeen: true, onboarded: true, pet: { sp: 'bunny', name: 'สำลี' }, prof: { sex: 'f', age: 30, h: 160, w: 65, gw: 58, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1340, tdee: 1840, target: 1380, dir: -1, weeks: 14, rate: .42, p: 104, f: 38, c: 156 }, coins: 170, days: 4, streak: 2, lastDay: key, logs: { [key]: [{ e: '🍚', n: 'ข้าว', k: 600, p: 10, f: 5, c: 100 }] } };
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const errs = [], res = {};
  const pg = await b.newPage();
  pg.on('pageerror', e => errs.push(e.message));
  pg.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
  await pg.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument((s, h) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('imjang.v1', s); sessionStorage.setItem('seeded', '1'); } Date.prototype.getHours = () => h; }, JSON.stringify(seed), 12);
  await pg.goto('http://localhost:5793/', { waitUntil: 'networkidle0' });
  const click = async s => { await pg.waitForSelector(s, { visible: true }); await pg.click(s); await wait(250); };
  const homeShot = async name => { await click('#cl'); await wait(300); await (await pg.$('#stage')).screenshot({ path: path.join(out, `home-${name}.png`) }); };
  await (await pg.$('#stage')).screenshot({ path: path.join(out, 'home-room.png') });
  await click('#wd'); await click('[data-wt="bg"]');
  await pg.screenshot({ path: path.join(out, 'ward-bg.png') });
  await click('[data-bb="sea"]'); res.afterSea = await pg.evaluate(() => ({ bg: S.bg, coins: S.coins, owned: S.bgOwned, stage: document.querySelector('#stage .roombg').getAttribute('src') }));
  await homeShot('sea');
  await click('#wd'); await click('[data-bb="stars"]'); res.afterStars = await pg.evaluate(() => ({ bg: S.bg, coins: S.coins }));
  await click('[data-bb="forest"]'); res.poor = await pg.$eval('#we', e => e.textContent);
  await pg.screenshot({ path: path.join(out, 'ward-bg2.png') });
  await homeShot('stars');
  await click('#wd'); await click('[data-bu="sea"]'); res.useSea = await pg.evaluate(() => S.bg);
  await click('#cl');
  await pg.reload({ waitUntil: 'networkidle0' }); res.afterReload = await pg.evaluate(() => ({ bg: S.bg, owned: S.bgOwned }));
  // forest preview (owned for the shot only) and dark mode
  await pg.evaluate(() => { S.bgOwned.push('forest'); S.bg = 'forest'; rHome(); });
  await wait(300); await (await pg.$('#stage')).screenshot({ path: path.join(out, 'home-forest.png') });
  await pg.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  for (const id of ['room', 'stars']) { await pg.evaluate(i => { S.bg = i; rHome(); }, id); await wait(300); await (await pg.$('#stage')).screenshot({ path: path.join(out, `dark-${id}.png`) }); }
  console.log(JSON.stringify({ ...res, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
