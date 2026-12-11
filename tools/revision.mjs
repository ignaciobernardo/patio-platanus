// Full pass over /web/2/: every view, both sizes, console and network errors, focus order, layout overlaps.
import { createRequire } from 'module';
const require = createRequire('/Users/natochi/projects/fable-hero/_tools/');
const { chromium } = require('playwright');
const out = process.argv[2] || 'rev';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const fallas = [];
for (const [nombre, w, h] of [['escritorio', 1440, 810], ['telefono', 390, 800], ['apaisado', 844, 390], ['ancho', 2200, 900]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  p.on('pageerror', e => fallas.push(`${nombre}: PAGEERR ${String(e).slice(0, 200)}`));
  p.on('console', m => { if (m.type() === 'error') fallas.push(`${nombre}: consola ${m.text().slice(0, 200)}`); });
  p.on('response', r => { if (r.status() >= 400) fallas.push(`${nombre}: ${r.status()} ${r.url()}`); });
  await p.goto('http://localhost:8144/web/2/', { waitUntil: 'load' }); await p.waitForTimeout(1800);
  await p.screenshot({ path: `${out}_${nombre}_0.png` });
  const cajas = async sel => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.offsetParent !== null && !e.hidden).map(e => { if (e.closest('#ficha')) e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { t: (e.getAttribute('aria-label') || e.textContent || e.name || '').trim().slice(0, 24), x: r.x, y: r.y, w: r.width, h: r.height }; }), sel);
  const dentro = (c, vista) => { for (const k of c) if (k.x < -1 || k.y < -1 || k.x + k.w > w + 1 || k.y + k.h > h + 1) fallas.push(`${nombre}/${vista}: "${k.t}" fuera de pantalla (${Math.round(k.x)},${Math.round(k.y)} ${Math.round(k.w)}x${Math.round(k.h)})`); };
  const chicos = (c, vista, min = 24) => { for (const k of c) if (k.w < min || k.h < min) fallas.push(`${nombre}/${vista}: "${k.t}" mide ${Math.round(k.w)}x${Math.round(k.h)} px`); };
  dentro(await cajas('.bar > *'), 'patio');
  await p.click('#go'); await p.waitForTimeout(1500);
  let z = await cajas('button.zona'); dentro(z, 'mesa'); chicos(z, 'mesa'); dentro(await cajas('.bar > *'), 'mesa');
  if (z.length !== 5) fallas.push(`${nombre}/mesa: ${z.length} cartas clicables`);
  await p.screenshot({ path: `${out}_${nombre}_1.png` });
  await p.evaluate(() => { const zs = [...document.querySelectorAll('button.zona')]; (zs.find(e => { const r = e.getBoundingClientRect(); return r.x > 0 && r.right < innerWidth; }) || zs[2]).click(); }); await p.waitForTimeout(900);
  dentro(await cajas('.carta'), 'carta en mano'); await p.screenshot({ path: `${out}_${nombre}_1b.png` });
  await p.keyboard.press('Escape'); await p.waitForTimeout(900);
  if (await p.locator('.carta:not([hidden])').count()) fallas.push(`${nombre}: la carta no vuelve con Esc`);
  await p.click('#form'); await p.waitForTimeout(2600);
  const c = await cajas('#ficha input:is([type=text], [type=email]):not([name=web]), #ficha label.op, #ficha .firma'); dentro(c, 'hoja'); chicos(c, 'hoja', 14);
  const bar = await cajas('.bar > *');
  for (const k of c) for (const q of bar) if (k.x < q.x + q.w && q.x < k.x + k.w && k.y < q.y + q.h && q.y < k.y + k.h) fallas.push(`${nombre}/hoja: "${k.t}" queda bajo "${q.t}"`);
  const foco = []; for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); foco.push(await p.evaluate(() => { const e = document.activeElement; return (e.name || e.id || e.className || e.tagName) + (e.hidden ? '(hidden)' : ''); })); }
  console.log(nombre, 'orden de foco:', foco.join(' > '));
  await p.screenshot({ path: `${out}_${nombre}_2.png` });
  await p.click('#back'); await p.waitForTimeout(1300);
  if (!(await p.locator('#go').isVisible())) fallas.push(`${nombre}: Volver desde la hoja no deja el botón del patio`);
  await p.close();
}
// reduced motion
{ const p = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 720 } })).newPage();
  p.on('pageerror', e => fallas.push(`movimiento reducido: ${String(e).slice(0, 200)}`));
  await p.goto('http://localhost:8144/web/2/', { waitUntil: 'load' }); await p.waitForTimeout(800);
  await p.click('#go'); await p.waitForTimeout(400); await p.click('#form'); await p.waitForTimeout(600);
  if (!(await p.locator('#ficha [name=nombre]').isVisible())) fallas.push('movimiento reducido: la hoja no aparece'); await p.close(); }
await b.close();
console.log(fallas.length ? 'FALLAS:\n' + [...new Set(fallas)].join('\n') : 'sin fallas automáticas');
