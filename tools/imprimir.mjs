// "Prints" the sign-up sheet: screenshots web/ficha/impresa.html as the paper's texture and writes where each field,
// option and the signature line sit on the page (web/ficha.json, in page units 420 x 594). Also the prop paper.
import { createRequire } from 'module';
import { writeFileSync } from 'fs';
const require = createRequire('/Users/natochi/projects/fable-hero/_tools/');
const { chromium } = require('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 420, height: 594 }, deviceScaleFactor: 4 });
await p.goto('http://localhost:8144/web/ficha/impresa.html', { waitUntil: 'load' }); await p.waitForTimeout(400);
await p.screenshot({ path: ROOT + 'assets/hoja_form.png' });
const zonas = await p.evaluate(() => {
  const r = e => { const q = e.getBoundingClientRect(); return [+q.x.toFixed(2), +q.y.toFixed(2), +q.width.toFixed(2), +q.height.toFixed(2)]; };
  return { campos: Object.fromEntries([...document.querySelectorAll('[data-campo]')].map(e => [e.dataset.campo, r(e)])),
           ops: [...document.querySelectorAll('[data-op]')].map(e => ({ campo: e.dataset.op.split(':')[0], valor: e.dataset.op.split(':')[1], texto: e.textContent, r: r(e) })) };
});
writeFileSync(ROOT + 'web/ficha.json', JSON.stringify(zonas));
await p.goto('http://localhost:8144/web/ficha/spv.html', { waitUntil: 'load' }); await p.waitForTimeout(300);
await p.screenshot({ path: ROOT + 'assets/hoja_spv.png' });
await b.close(); console.log(JSON.stringify(zonas).slice(0, 300));
