// Headless screenshot of the scene: node shot.mjs [url] [out] [waitMs] [w] [h]
import { createRequire } from 'module';
const require = createRequire('/Users/natochi/projects/fable-hero/_tools/');
const { chromium } = require('playwright');
const [url = 'http://localhost:8144/', out = 'shot', wait = '3500', w = '1600', h = '900'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.log('PAGEERR', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type().toUpperCase(), m.text().slice(0, 400)); });
p.on('response', r => { if (r.status() >= 400) console.log(r.status(), r.url()); });
await p.goto(url, { waitUntil: 'load' });
await p.waitForTimeout(+wait);
await p.screenshot({ path: out + '.png' });
await b.close();
