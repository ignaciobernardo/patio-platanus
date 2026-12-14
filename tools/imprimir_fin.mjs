// "Prints" what the endings of the sign-up sheet need (blender/finales.py), the way imprimir.mjs prints the form:
//   web/ficha/registrado.html → assets/hoja_registrado.png   the sheet underneath
//   web/ficha/sello.html      → assets/hoja_sello.png        the stamp's ink, on a transparent page
//   web/ficha/carta.html      → assets/poker/card_registrado.png (the card's face for the render) + web/carta_registrado.jpg (in the hand)
// node tools/imprimir_fin.mjs [registrado|sello|carta ...]
import { createRequire } from 'module';
import { existsSync } from 'fs';
const require = createRequire('/Users/natochi/projects/fable-hero/_tools/');
const { chromium } = require('playwright');
const ROOT = new URL('..', import.meta.url).pathname, cuales = process.argv.slice(2);
const quiere = n => (!cuales.length || cuales.includes(n)) && existsSync(`${ROOT}web/ficha/${n}.html`);
const b = await chromium.launch({ channel: 'chrome', headless: true });
if (quiere('registrado') || quiere('sello')) {
  const p = await b.newPage({ viewport: { width: 420, height: 594 }, deviceScaleFactor: 4 });
  for (const [n, out, clara] of [['registrado', 'assets/hoja_registrado.png', false], ['sello', 'assets/hoja_sello.png', true]]) {
    if (!quiere(n)) continue;
    await p.goto(`http://localhost:8144/web/ficha/${n}.html`, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
    await p.screenshot({ path: ROOT + out, omitBackground: clara }); console.log(out);
  }
  await p.close();
}
if (quiere('carta')) {
  const p = await b.newPage({ viewport: { width: 504, height: 704 }, deviceScaleFactor: 2 });
  await p.goto('http://localhost:8144/web/ficha/carta.html', { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
  await p.screenshot({ path: ROOT + 'assets/poker/card_registrado.png' });
  await p.screenshot({ path: ROOT + 'web/carta_registrado.jpg', type: 'jpeg', quality: 90 }); console.log('carta');
}
await b.close();
