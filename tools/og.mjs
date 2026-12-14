// A share image with words on it (not in use: the user kept og.jpg = og/og_2_patio_limpia.png without text, 2026-12-14). 1200 x 630: the patio picture with the
// event's words on it, in the page's type, and written as a light JPEG (WhatsApp skips images over ~300 KB).
//   node tools/og.mjs   → renders/_pod/og_con_texto.jpg (and prints its weight)
import { createRequire } from "node:module"; import { pathToFileURL } from "node:url"; import fs from "node:fs";
const require = createRequire("/Users/natochi/projects/fable-hero/_tools/");
const pw = require("playwright");
const R = new URL("../", import.meta.url).pathname, foto = pathToFileURL(R + "og/og_2_patio_limpia.png").href, out = R + "renders/_pod/og_con_texto.jpg";
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:1200px;height:630px;background:#050504;overflow:hidden}
.foto{position:absolute;inset:0;background:url("${foto}") center/cover}
.sombra{position:absolute;inset:0;background:linear-gradient(90deg, rgba(5,5,4,.9) 0%, rgba(5,5,4,.72) 38%, rgba(5,5,4,.1) 66%, rgba(5,5,4,0) 80%)}
.texto{position:absolute;left:64px;bottom:64px;width:640px;color:#fff;font-family:Ubuntu,sans-serif}
h1{margin:0;font-size:64px;line-height:1.04;font-weight:700;letter-spacing:-.6px}
.fecha{margin:20px 0 0;font-size:28px;line-height:1.25;font-weight:700;color:#FFEC40}
.lugar{margin:6px 0 0;font-size:24px;line-height:1.3;color:#d9d6cc}
.cta{margin:26px 0 0;font-size:28px;line-height:1.2;font-weight:700}
</style></head><body><div class="foto"></div><div class="sombra"></div><div class="texto">
<h1>Platanus<br>Poker Night 2026</h1>
<p class="fecha">Jueves 17 de diciembre · 18:30 a 00:00</p>
<p class="lugar">Platanus HQ · 24 jugadores · buy-in $25.000</p>
<p class="cta">Inscríbete en poker.platan.us</p></div></body></html>`;
const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const tmp = R + "renders/_pod/og.html"; fs.writeFileSync(tmp, html); await p.goto(pathToFileURL(tmp).href); await p.waitForTimeout(300);
const ok = await p.evaluate(() => document.fonts.check("700 64px Ubuntu")), cajas = await p.evaluate(() => [...document.querySelectorAll(".texto *")].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)]; }));
await p.screenshot({ path: out, type: "jpeg", quality: 84 }); await b.close(); fs.rmSync(tmp);
console.log("og.jpg", Math.round(fs.statSync(out).size / 1024), "KB · Ubuntu:", ok, "· texto (izq, der, arriba, abajo):", JSON.stringify(cajas));
