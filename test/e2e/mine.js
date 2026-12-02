// usage: node mine.js <appDir> <outDir> <th|en> [w h] — My foods, search, delete, and backup export -> erase -> import
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const port = 6400 + Math.floor(Math.random() * 300);
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(port);
const wait = ms => new Promise(r => setTimeout(r, ms));
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'bunny', name: 'Momo' }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins: 77, days: 9, logs: {} };
const dl = path.resolve(out, 'dl'); fs.rmSync(dl, { recursive: true, force: true }); fs.mkdirSync(dl, { recursive: true });
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const pg = await b.newPage(); const errs = [], wide = [], r = {};
  pg.on('pageerror', e => errs.push(e.message));
  const cdp = await b.target().createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument(s => { if (!sessionStorage.getItem('s')) { localStorage.setItem('imjang.v1', s); sessionStorage.setItem('s', 1); } Date.prototype.getHours = function () { return 12; }; }, JSON.stringify(seed));
  await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' });
  const click = async s => { await pg.waitForSelector(s, { visible: true }); await pg.click(s); await wait(200); };
  const chkWide = async n => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(`${n}: +${w}`); };

  // 1. no "My foods" chip yet
  await click('#add');
  r.mineChipBefore = await pg.$('[data-cat="mine"]') !== null;
  // 2. custom with a name and the box ticked -> kept
  await click('[data-t="custom"]');
  await pg.type('#cn', 'Overnight oats'); await pg.type('#ck', '320'); await pg.type('#cp', '12');
  await chkWide('custom'); await pg.screenshot({ path: path.join(out, `${lang}-mine-custom.png`) });
  await click('#cf'); await wait(2300);
  // 3. custom without a name -> logged, not kept
  await click('#add'); await click('[data-t="custom"]'); await pg.type('#ck', '150'); await click('#cf'); await wait(2300);
  // 4. custom with a name but box unticked -> not kept
  await click('#add'); await click('[data-t="custom"]'); await pg.type('#cn', 'Street snack'); await pg.type('#ck', '200'); await click('#km'); await click('#cf'); await wait(2300);
  r.myFoods = await pg.evaluate(() => S.myFoods.map(m => [m.n, m.k, m.p]));
  r.logged = await pg.evaluate(() => todayLog().map(m => [m.id || '-', m.n, m.k]));
  // 5. chip shows, list first row is the kept food, quick pick too
  await click('#add');
  r.mineChipAfter = await pg.$('[data-cat="mine"]') !== null;
  r.firstAll = await pg.$eval('.food .fn', e => e.textContent);
  r.quick = await pg.$$eval('.qk', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  // 6. pick it with portion x2 and feed
  await click('[data-cat="mine"]');
  await chkWide('mine'); await pg.screenshot({ path: path.join(out, `${lang}-mine-list.png`) });
  const id = await pg.evaluate(() => S.myFoods[0].id);
  await click(`[data-f="${id}"]`); await click('[data-p="2"]');
  r.sum = await pg.$eval('.selsum', e => e.innerText.replace(/\s+/g, ' '));
  r.portions = await pg.$$eval('[data-p]', els => els.map(e => e.textContent));
  await chkWide('portion'); await click('#fd'); await wait(2300);
  r.lastLog = await pg.evaluate(() => { const l = todayLog(); const m = l[l.length - 1]; return [m.id, m.n, m.k, m.p]; });
  // 7. search: spaces ignored, every category, kept food found
  await click('#add');
  await pg.type('#q', lang === 'th' ? 'กะเพรา หมู' : 'basil  pork');
  r.searchBasil = await pg.$$eval('.food .fn', els => els.slice(0, 4).map(e => e.textContent));
  r.chipsHiddenWhileSearching = await pg.$('.cats') === null;
  await pg.$eval('#q', e => e.value = ''); await pg.type('#q', 'oats');
  r.searchOats = await pg.$$eval('.food .fn', els => els.map(e => e.textContent));
  await pg.$eval('#q', e => e.value = ''); await pg.type('#q', 'zzzz');
  r.nores = await pg.$eval('.foods', e => e.innerText);
  await pg.screenshot({ path: path.join(out, `${lang}-mine-search.png`) });
  // 8. delete takes two taps
  await pg.evaluate(() => { q = ''; cat = 'mine'; drawAdd(); });
  await click(`[data-del="${id}"]`);
  r.afterOneTap = await pg.evaluate(() => S.myFoods.length);
  r.armedLabel = await pg.$eval(`[data-del="${id}"]`, e => e.textContent);
  await pg.screenshot({ path: path.join(out, `${lang}-mine-del.png`) });
  await click(`[data-del="${id}"]`);
  r.afterTwoTaps = await pg.evaluate(() => S.myFoods.length);
  r.catAfterDelete = await pg.evaluate(() => cat);
  r.logKeptAfterDelete = await pg.evaluate(() => todayLog().filter(m => m.n === 'Overnight oats').length);
  r.quickAfterDelete = await pg.$$eval('.qk', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  await pg.evaluate(() => closeSheet());
  // put one kept food back for the backup
  await pg.evaluate(() => { keepMine({ n: 'Kept for backup', k: 111, p: 1, f: 1, c: 1 }); S.coins = 77; save(); });

  // 9. backup export
  await click('#set');
  r.bkCard = await pg.$eval('#bkl', e => e.textContent);
  await chkWide('settings'); await pg.screenshot({ path: path.join(out, `${lang}-bk-settings.png`), fullPage: true });
  await click('#bko'); for (let i = 0; i < 30 && !fs.readdirSync(dl).some(f => f.endsWith('.json')); i++) await wait(200);
  const files = fs.readdirSync(dl); r.downloaded = files;
  const bk = JSON.parse(fs.readFileSync(path.join(dl, files[0]), 'utf8'));
  r.bkShape = [bk.app, bk.v, !!bk.at, bk.data.pet.name, bk.data.myFoods.length, Object.keys(bk.data.logs).length];
  r.bkLabelAfter = await pg.$eval('#bkl', e => e.textContent);
  // 10. bad file -> error, nothing changes
  const badF = path.join(out, 'bad.json'); fs.writeFileSync(badF, '{"hello":1}');
  await (await pg.$('#bkf')).uploadFile(badF); await wait(400);
  r.badErr = await pg.$eval('#bke', e => e.textContent);
  // 11. erase everything
  await click('#rt'); await click('#y'); await wait(300);
  r.afterReset = await pg.evaluate(() => [view, S.pet.name, S.myFoods.length, S.coins]);
  // import from the welcome screen: open settings by code (welcome has no gear in every build)
  await chkWide('welcome'); await pg.screenshot({ path: path.join(out, `${lang}-bk-welcome.png`) });
  // bad file on the welcome screen first
  let [fc] = await Promise.all([pg.waitForFileChooser(), pg.click('#wk')]); await fc.accept([badF]); await wait(400);
  r.welcomeBadErr = await pg.$eval('#wke', e => e.textContent);
  [fc] = await Promise.all([pg.waitForFileChooser(), pg.click('#wk')]); await fc.accept([path.join(dl, files[0])]); await wait(500);
  r.confirm = await pg.$eval('#sheet', e => e.innerText.replace(/\s+/g, ' '));
  await chkWide('confirm'); await pg.screenshot({ path: path.join(out, `${lang}-bk-confirm.png`) });
  await click('#y'); await wait(500);
  r.afterImport = await pg.evaluate(() => [view, S.pet.sp, S.pet.name, S.myFoods.map(m => m.n), S.coins, S.days, todayLog().length, S.lastBackup]);
  await pg.screenshot({ path: path.join(out, `${lang}-bk-home.png`) });
  // 12. survives reload
  await pg.reload({ waitUntil: 'networkidle0' });
  r.afterReload = await pg.evaluate(() => [view, S.pet.name, S.myFoods.length]);
  console.log(JSON.stringify({ lang, W, ...r, wide, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
