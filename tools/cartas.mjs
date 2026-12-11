// Headless check of the clickable cards: node cartas.mjs [outPrefix] [w] [h]
import { createRequire } from 'module';
const require = createRequire('/Users/natochi/projects/fable-hero/_tools/');
const { chromium } = require('playwright');
const [out = 'cartas', w = '1440', h = '810'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.log('PAGEERR', String(e).slice(0, 400)));
p.on('response', r => { if (r.status() >= 400) console.log(r.status(), r.url()); });
await p.goto('http://localhost:8144/web/2/#mesa', { waitUntil: 'load' });
await p.waitForTimeout(2500); await p.screenshot({ path: out + '_a.png' });
await p.locator('button.zona').nth(2).click(); await p.waitForTimeout(260); await p.screenshot({ path: out + '_b.png' });
await p.waitForTimeout(900); await p.screenshot({ path: out + '_c.png' });
await p.locator('.carta:not([hidden])').click(); await p.waitForTimeout(1200); await p.screenshot({ path: out + '_d.png' });
console.log('en mano tras devolver:', await p.locator('.carta:not([hidden])').count());
await b.close();
