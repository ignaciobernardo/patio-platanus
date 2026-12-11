// Loads the assembled deploy-poker/site from a throwaway local server and walks patio → mesa → hoja, listing anything missing.
import { createRequire } from 'module';
const { chromium } = createRequire('/Users/natochi/projects/fable-hero/_tools/')('playwright');
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 800 } }), bad = [];
p.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); }); p.on('pageerror', e => bad.push(String(e)));
await p.goto(process.argv[2]); await p.waitForTimeout(1500); console.log(JSON.stringify(bad)); await p.click('#go'); await p.waitForTimeout(1500); console.log(await p.evaluate(() => document.body.className), JSON.stringify(bad)); await p.click('#form', { timeout: 4000 }); await p.waitForTimeout(2800);
console.log('campos', await p.locator('#ficha input:is([type=text], [type=email])').count(), 'problemas', JSON.stringify(bad)); await b.close();
