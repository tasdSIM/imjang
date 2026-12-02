// usage: node daily.js <appDir> <outDir> <th|en> [w h] — reminders, streak rewards, water, activity, calendar file, new foods
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('puppeteer-core');
const [root, out, lang = 'th', W = '390', H = '844'] = process.argv.slice(2);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const port = 6700 + Math.floor(Math.random() * 300);
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(port);
const wait = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0'), dk = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const y = new Date(); y.setDate(y.getDate() - 1);
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'chick', name: 'Piyo' }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins: 0, days: 2, streak: 2, lastDay: dk(y), logs: { [dk(y)]: [{ e: '🍚', n: 'x', k: 500, p: 0, f: 0, c: 0, m: 'l', t: '12:00' }] }, weights: [{ d: dk(y), w: 60 }] };
const dl = path.resolve(out, 'dl'); fs.rmSync(dl, { recursive: true, force: true }); fs.mkdirSync(dl, { recursive: true });
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const pg = await b.newPage(); const errs = [], wide = [], r = {};
  pg.on('pageerror', e => errs.push(e.message));
  const cdp = await b.target().createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
  await pg.evaluateOnNewDocument(s => { if (!sessionStorage.getItem('s')) { localStorage.setItem('imjang.v1', s); sessionStorage.setItem('s', 1); } Date.prototype.getHours = function () { return 12; }; Date.prototype.getMinutes = function () { return 30; }; }, JSON.stringify(seed));
  await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' });
  const click = async s => { await pg.waitForSelector(s, { visible: true }); await pg.click(s); await wait(250); };
  const chkWide = async n => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(`${n}: +${w}`); };
  const txt = s => pg.$eval(s, e => e.innerText.replace(/\s+/g, ' ')).catch(() => null);

  r.nudge = await txt('.nudge');
  r.day = await txt('.daycard');
  r.cups = await pg.$$eval('.cup', e => e.length);
  await chkWide('home'); await pg.screenshot({ path: path.join(out, `${lang}-d-home.png`), fullPage: true });
  // nudge opens the add sheet on lunch
  await click('#ngo'); r.nudgeSlot = await pg.evaluate(() => mslot);
  await click('[data-cat="all"]'); await pg.type('#q', 'ไตปลา'); r.findTaipla = await pg.$$eval('.food .fn', e => e.map(x => x.textContent));
  await pg.$eval('#q', e => e.value = ''); await pg.type('#q', 'mangosteen'); r.findMangosteen = await pg.$$eval('.food .fn', e => e.map(x => x.textContent));
  await pg.evaluate(() => { q = ''; drawAdd(); });
  // feed -> streak 3 milestone
  await click('[data-cat="fruit"]'); await click('[data-f="mangosteen"]'); await click('#fd'); await wait(2500);
  r.afterFeed = await pg.evaluate(() => [S.streak, S.coins]);
  r.mileSheet = await txt('#sheet');
  await chkWide('mile'); await pg.screenshot({ path: path.join(out, `${lang}-d-mile.png`) });
  await click('#cl');
  r.nudgeAfterFeed = await txt('.nudge');
  // water
  await click('[data-cup="3"]'); r.w1 = await pg.evaluate(() => S.water[today()]);
  await click('[data-cup="3"]'); r.w2 = await pg.evaluate(() => S.water[today()]);
  const g = await pg.evaluate(() => waterGoal()); r.waterGoal = g;
  const c0 = await pg.evaluate(() => S.coins);
  await click(`[data-cup="${g - 1}"]`); await wait(200);
  r.popWater = await txt('.pop');
  await pg.screenshot({ path: path.join(out, `${lang}-d-water.png`) });
  r.waterCoins = (await pg.evaluate(() => S.coins)) - c0;
  await click(`[data-cup="${g - 1}"]`); await click(`[data-cup="${g - 1}"]`); r.waterCoinsAgain = (await pg.evaluate(() => S.coins)) - c0;
  // activity
  const before = await pg.evaluate(() => goalOf());
  await click('#mvadd'); await click('[data-a="run"]'); await click('[data-m="30"]');
  r.mvPreview = await txt('#mvk');
  await chkWide('move'); await pg.screenshot({ path: path.join(out, `${lang}-d-move.png`) });
  const c1 = await pg.evaluate(() => S.coins);
  await click('#mvs'); await wait(300);
  r.goal = [before, await pg.evaluate(() => goalOf())];
  r.moveCoins = (await pg.evaluate(() => S.coins)) - c1;
  r.kcalCard = await txt('.card');
  r.day2 = await txt('.daycard');
  // custom minutes + delete
  await click('#mvadd'); await click('[data-a="yoga"]'); await pg.type('#mvn', '25'); r.mvCustom = await txt('#mvk');
  await click('#mvs'); await wait(300);
  r.moves = await pg.evaluate(() => movesOf().map(m => [m.a, m.min, m.k]));
  await click('#mvadd'); await click('[data-mx="1"]'); r.movesAfterDel = await pg.evaluate(() => movesOf().length); await click('#cl');
  // streak sheet
  await click('#stk'); r.streakSheet = await txt('#sheet');
  await chkWide('streak'); await pg.screenshot({ path: path.join(out, `${lang}-d-streak.png`) }); await click('#cl');
  // settings: reminders
  await click('#set');
  await pg.$eval('#rmcal', e => e.scrollIntoView({ block: 'center' })); await wait(200);
  await chkWide('settings'); await pg.screenshot({ path: path.join(out, `${lang}-d-settings.png`) });
  await pg.$eval('[data-rm="d"]', e => { e.value = '19:15'; e.dispatchEvent(new Event('change')); });
  await click('#rmcal'); for (let i = 0; i < 30 && !fs.readdirSync(dl).some(f => f.endsWith('.ics')); i++) await wait(200);
  const ics = fs.readdirSync(dl).find(f => f.endsWith('.ics'));
  const icsT = ics ? fs.readFileSync(path.join(dl, ics), 'utf8') : '';
  r.ics = [ics, (icsT.match(/BEGIN:VEVENT/g) || []).length, (icsT.match(/VALARM/g) || []).length / 2, /DTSTART:\d{8}T191500/.test(icsT), /RRULE:FREQ=DAILY/.test(icsT), icsT.includes('\r\n'), (icsT.match(/SUMMARY:.*/g) || []).join(' | ')];
  await pg.$eval('#rmon', e => e.click()); await wait(100);
  await pg.evaluate(() => { S.logs[today()] = S.logs[today()].filter(m => m.m !== 'l'); save(); });
  await click('#cl'); r.nudgeWhenOff = await txt('.nudge');
  r.remind = await pg.evaluate(() => S.remind);
  // reload keeps it all
  await pg.reload({ waitUntil: 'networkidle0' });
  r.afterReload = await pg.evaluate(() => [S.water[today()], movesOf().length, S.remind.on, S.remind.d]);
  console.log(JSON.stringify({ lang, W, ...r, wide, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
