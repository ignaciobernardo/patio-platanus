// Walks the admin sign-in in a headless browser: wrong password, right password, list, sign out. node admin.mjs <base> <correo> <clave> <out>
import { createRequire } from 'module'; import { readFileSync } from 'fs';
const { chromium } = createRequire('/Users/natochi/projects/fable-hero/_tools/')('playwright');
const [base, correo, clave, out] = process.argv.slice(2);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 760 } });
if (base.includes('localhost')) await p.route('**/logo.svg', r => r.fulfill({ contentType: 'image/svg+xml', body: readFileSync(new URL('../web/logo.svg', import.meta.url)) }));
await p.goto(base + '/admin'); console.log('sin sesión →', new URL(p.url()).pathname);
await p.fill('[name=correo]', correo); await p.fill('[name=clave]', 'no-es'); await p.click('button'); console.log('clave mala →', await p.textContent('[role=alert]'));
await p.screenshot({ path: out + '_login.png' });
await p.fill('[name=clave]', clave); await p.click('button'); await p.waitForURL('**/admin'); console.log('entra →', await p.textContent('.cuenta p'));
await p.screenshot({ path: out + '_lista.png' });
await p.click('text=Salir'); console.log('sale →', new URL(p.url()).pathname); await p.goto(base + '/admin'); console.log('después →', new URL(p.url()).pathname);
await b.close();
