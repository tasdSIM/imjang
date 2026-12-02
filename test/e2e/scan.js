// usage: node scan.js <appDir> <outDir> <th|en> [w h] — photo matched to the food table (fake AI) and barcode lookup (Open Food Facts faked)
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
const pad = n => String(n).padStart(2, '0'), T = (d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()))(new Date());
const seed = { lang, introSeen: true, onboarded: true, pet: { sp: 'cat', name: 'Mali' }, prof: { sex: 'f', age: 30, h: 160, w: 60, gw: 55, act: 1, sp: 1, goal: 'lose' }, plan: { bmr: 1300, tdee: 1800, target: 1400, dir: -1, weeks: 16, rate: .3, p: 90, f: 45, c: 160 }, coins: 0, days: 2, streak: 1, lastDay: T, logs: { [T]: [] }, weights: [{ d: T, w: 60 }] };
const COKE = fs.readFileSync(path.join(__dirname, 'off-coke.json'), 'utf8');
const r = {}, errs = [], wide = [];
let offCalls = 0, offMode = 'ok';

// an EAN-13 barcode drawn on a canvas in the page, saved as a PNG for the file input
async function barcodePng(pg, code, file) {
  const b64 = await pg.evaluate(code => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = L.map(p => p.split('').map(b => b === '0' ? '1' : '0').reverse().join(''));
    const R = L.map(p => p.split('').map(b => b === '0' ? '1' : '0').join(''));
    const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const d = code.split('').map(Number), par = PAR[d[0]];
    let bits = '101'; for (let i = 1; i <= 6; i++) bits += (par[i - 1] === 'L' ? L : G)[d[i]]; bits += '01010'; for (let i = 7; i <= 12; i++) bits += R[d[i]]; bits += '101';
    const m = 4, q = 40, c = document.createElement('canvas'); c.width = bits.length * m + q * 2; c.height = 260;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
    [...bits].forEach((b, i) => { if (b === '1') x.fillRect(q + i * m, 20, m, 220); });
    return c.toDataURL('image/png').split(',')[1];
  }, code);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
}

(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const click = async (pg, s) => { await pg.waitForSelector(s, { visible: true, timeout: 6000 }); await pg.click(s); await wait(250); };
  const txt = (pg, s) => pg.$eval(s, e => e.innerText.replace(/\s+/g, ' ')).catch(() => null);
  const chkWide = async (pg, n) => { const w = await pg.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth)); if (w > 0) wide.push(`${n}: +${w}`); };
  async function page(fakeAI) {
    const ctx = await b.createBrowserContext(), pg = await ctx.newPage();
    pg.on('pageerror', e => errs.push(e.message));
    await pg.setViewport({ width: +W, height: +H, deviceScaleFactor: 2 });
    await pg.setRequestInterception(true);
    pg.on('request', q => {
      const u = q.url();
      if (u.startsWith('https://world.openfoodfacts.org/api/')) {
        offCalls++;
        if (offMode === 'down') return q.abort();
        const code = u.match(/product\/(\d+)/)[1];
        if (code === '8851959132012') return q.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: COKE });
        if (code === '8850000000019') return q.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ status: 1, code, product: { product_name: 'Mystery snack', nutriments: {} } }) });
        return q.respond({ status: 404, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ status: 0, code }) });
      }
      if (/images\.openfoodfacts|fonts\.(googleapis|gstatic)/.test(u)) return q.respond({ status: 200, body: '' });
      q.continue();
    });
    await pg.evaluateOnNewDocument((s, fake) => {
      if (!sessionStorage.getItem('s')) { localStorage.setItem('imjang.v1', s); sessionStorage.setItem('s', 1); }
      if (fake) {
        window.__prompts = [];
        const sample = async (prompt, opts) => { window.__prompts.push({ prompt, images: (opts.images || []).length }); return { text: 'Here: ' + JSON.stringify({ items: [
          { id: 'kmj', portion: 1.4, th: 'ข้าวมันไก่', en: 'Chicken rice', emoji: '🍗', kcal: 500 },
          { id: null, portion: 1, th: 'ไข่ต้มยางมะตูม', en: 'Soft-boiled egg', emoji: '🥚', kcal: 75, p: 6, f: 5, c: 1 },
          { id: 'no_such_id', portion: 1, th: 'น้ำแข็งใส', en: 'Shaved ice', emoji: '🍧', kcal: 210, p: 1, f: 2, c: 45 }] }) }; };
        sample.limits = async () => ({ images: true });
        window.claude = { use: async n => n === 'sample' ? sample : null };
      }
    }, JSON.stringify(seed), fakeAI);
    await pg.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' }); await wait(300);
    return pg;
  }
  const png = path.resolve(out, 'food.png'); const bcPng = path.resolve(out, 'coke-barcode.png'); const blank = path.resolve(out, 'blank.png');

  // ---- 1. photo: matched to the table ----
  const P = await page(true);
  await P.screenshot({ path: png });
  await click(P, '#add'); await click(P, '[data-t="photo"]');
  r.photoTip = await txt(P, '#sheet .mute');
  const fi = await P.$('#pf'); await fi.uploadFile(png); await wait(1200);
  const pr = await P.evaluate(() => window.__prompts[0]);
  r.prompt = [pr.images, pr.prompt.includes('CATALOG'), pr.prompt.includes('kmj|ข้าวมันไก่'), pr.prompt.split('\n').filter(l => /^\w+\|/.test(l)).length];
  r.items = await P.evaluate(() => photo.items.map(i => [i.src, i.id || '-', i.n, i.por, i.k]));
  r.photoUI = await txt(P, '#sheet');
  await chkWide(P, 'photo'); await P.screenshot({ path: path.join(out, `${lang}-scan-photo.png`), fullPage: false });
  await click(P, '[data-pp="0:2"]'); r.afterPor = await P.evaluate(() => [photo.items[0].k, photo.items[0].p, photoTotal()]);
  await click(P, '[data-pp="1:2"]'); r.aiPor = await P.evaluate(() => photo.items[1].k);
  // just the chicken rice -> logged as that table food
  await P.click('[data-c="1"]'); await wait(150); await P.click('[data-c="2"]'); await wait(150);
  await click(P, '#pg'); await wait(2500);
  r.loggedOne = await P.evaluate(() => S.logs[today()].map(i => [i.id || '-', i.por || 1, i.n, i.k]));
  await P.evaluate(() => { const c = document.querySelector('#cl'); if (c) c.click(); });
  // all three -> one combined entry
  await wait(300); await click(P, '#add'); await click(P, '[data-t="photo"]');
  await (await P.$('#pf')).uploadFile(png); await wait(1200);
  await click(P, '#pg'); await wait(2500);
  r.loggedAll = await P.evaluate(() => { const l = S.logs[today()]; const i = l[l.length - 1]; return [i.id || '-', i.n, i.k]; });
  r.quickHasKmj = await P.evaluate(() => quickList().some(i => i.id === 'kmj'));
  r.noScanTabInClaude = !(await P.$('[data-t="scan"]'));

  // ---- 2. barcode ----
  const B = await page(false);
  await barcodePng(B, '8851959132012', bcPng);
  await B.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 200); window.__blank = c.toDataURL('image/png').split(',')[1]; });
  fs.writeFileSync(blank, Buffer.from(await B.evaluate(() => window.__blank), 'base64'));
  await click(B, '#add');
  r.tabs = await B.$$eval('.tabs button', e => e.map(x => x.textContent));
  await click(B, '[data-t="scan"]');
  r.scanIdle = await txt(B, '#sheet'); await chkWide(B, 'scan-idle'); await B.screenshot({ path: path.join(out, `${lang}-scan-idle.png`) });
  // typed number
  await B.type('#bn', '8851959132012'); await click(B, '#bgo'); await wait(600);
  r.found = await txt(B, '#sheet'); await chkWide(B, 'scan-found'); await B.screenshot({ path: path.join(out, `${lang}-scan-found.png`) });
  r.foundState = await B.evaluate(() => [bc.st, bc.g, Math.round(bc.p.k100 * bc.g / 100), bc.p.sg, bc.p.pg]);
  await click(B, '[data-g="100"]'); r.at100 = await B.evaluate(() => Math.round(bc.p.k100));
  await B.$eval('#bg', e => { e.value = '200'; e.dispatchEvent(new Event('change')); }); await wait(200);
  r.at200 = await txt(B, '.selsum');
  await click(B, '#bfd'); await wait(2500);
  r.loggedScan = await B.evaluate(() => { const l = S.logs[today()]; const i = l[l.length - 1]; return [i.id ? 'u_' : '-', i.por, i.n, i.k]; });
  r.kept = await B.evaluate(() => S.myFoods.map(m => [m.n, m.k, m.b]));
  await B.evaluate(() => { const c = document.querySelector('#cl'); if (c) c.click(); }); await wait(300);
  // photo of the same barcode -> read on the device (ZXing on this desktop), found in my foods without asking OFF
  const calls0 = offCalls;
  await click(B, '#add'); await click(B, '[data-t="scan"]');
  await (await B.$('#bf')).uploadFile(bcPng); await wait(3500);
  r.decoded = await B.evaluate(() => [bc.st, bc.code, !!bc.mine, typeof window.ZXing]);
  r.offCallsForRescan = offCalls - calls0;
  // a photo with no barcode
  await click(B, '#bre'); await (await B.$('#bf')).uploadFile(blank); await wait(2500);
  r.noBarcode = await txt(B, '.err');
  // unknown product -> enter myself, kept with the code
  await B.$eval('#bn', e => e.value = ''); await B.type('#bn', '8850000000026'); await click(B, '#bgo'); await wait(600);
  r.none = await txt(B, '.err'); await B.screenshot({ path: path.join(out, `${lang}-scan-none.png`) });
  await click(B, '#bman'); r.customHasCode = await txt(B, '#sheet .mute');
  await B.type('#cn', 'ขนมปังหน้าบ้าน'); await B.type('#ck', '250'); await click(B, '#cf'); await wait(2500);
  r.keptUnknown = await B.evaluate(() => S.myFoods.find(m => m.b === '8850000000026'));
  await B.evaluate(() => { const c = document.querySelector('#cl'); if (c) c.click(); }); await wait(300);
  await click(B, '#add'); await click(B, '[data-t="scan"]'); await B.type('#bn', '8850000000026'); await click(B, '#bgo'); await wait(400);
  r.unknownNowMine = await txt(B, '#sheet .card'); await B.screenshot({ path: path.join(out, `${lang}-scan-mine.png`) }); await click(B, '[data-bp="2"]'); r.mineX2 = await txt(B, '.selsum');
  // product without energy data
  await click(B, '#bre'); await B.$eval('#bn', e => e.value = ''); await B.type('#bn', '8850000000019'); await click(B, '#bgo'); await wait(600);
  r.noNut = await txt(B, '.err');
  await click(B, '#bman'); r.prefill = await B.$eval('#cn', e => e.value);
  // network down
  await click(B, '[data-t="scan"]'); offMode = 'down';
  await B.$eval('#bn', e => e.value = ''); await B.type('#bn', '8859999999992'); await click(B, '#bgo'); await wait(800);
  r.netDown = await txt(B, '.err'); offMode = 'ok';
  // bad number
  await B.$eval('#bn', e => e.value = ''); await B.type('#bn', '123'); await click(B, '#bgo'); await wait(300);
  r.badNum = await txt(B, '.err');
  // reload keeps the kept foods with their codes
  await B.reload({ waitUntil: 'networkidle0' });
  r.afterReload = await B.evaluate(() => S.myFoods.filter(m => m.b).length);

  console.log(JSON.stringify({ lang, W, ...r, wide, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; srv.close(); });
