// Photos for LinkedIn with the event's words on them, 1080 x 1350 (4:5). The picture is one of linkedin/fotos/*_4x5.jpg; the text is
// set in the page's type (Ubuntu), white on a dark fade, the date in the Platanus yellow. Nothing here is published.
//   node tools/linkedin.mjs   → linkedin/fotos/4_patio_con_texto.jpg, 5_cartas_con_texto.jpg
import { createRequire } from "node:module"; import { pathToFileURL } from "node:url"; import fs from "node:fs";
const require = createRequire("/Users/natochi/projects/fable-hero/_tools/");
const pw = require("playwright");
const D = new URL("../linkedin/fotos/", import.meta.url).pathname;
const pieza = ({ foto, arriba = false, lineas }) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:1080px;height:1350px;background:#050504;overflow:hidden}
.foto{position:absolute;inset:0;background:url("${pathToFileURL(D + foto).href}") center/cover}
.sombra{position:absolute;inset:0;background:${arriba ? "linear-gradient(180deg, rgba(5,5,4,.92) 0%, rgba(5,5,4,.78) 24%, rgba(5,5,4,0) 46%)" : "linear-gradient(0deg, rgba(5,5,4,.96) 0%, rgba(5,5,4,.88) 30%, rgba(5,5,4,.35) 52%, rgba(5,5,4,0) 64%)"}}
.texto{position:absolute;left:84px;right:84px;${arriba ? "top:92px" : "bottom:96px"};color:#fff;font-family:Ubuntu,sans-serif}
h1{margin:0;font-size:82px;line-height:1.02;font-weight:700;letter-spacing:-1px}
.fecha{margin:26px 0 0;font-size:38px;line-height:1.2;font-weight:700;color:#FFEC40}
.dato{margin:10px 0 0;font-size:30px;line-height:1.35;color:#d9d6cc}
.cta{margin:34px 0 0;font-size:34px;line-height:1.2;font-weight:700}
</style></head><body><div class="foto"></div><div class="sombra"></div><div class="texto">${lineas}</div></body></html>`;
const PIEZAS = {
  "4_patio_con_texto.jpg": { foto: "1_patio_4x5.jpg", lineas: `<h1>Platanus<br>Poker Night 2026</h1>
<p class="fecha">Jueves 17 de diciembre · 18:30 a 00:00</p>
<p class="dato">Platanus HQ · 24 jugadores · 3 mesas y una mesa final</p>
<p class="dato">Buy-in $25.000 · recompra $25.000 · pizza y whisky</p>
<p class="cta">Inscríbete en poker.platan.us</p>` },
  "5_cartas_con_texto.jpg": { foto: "2_cartas_4x5.jpg", arriba: true, lineas: `<h1>Platanus<br>Poker Night 2026</h1>
<p class="fecha">Jueves 17 de diciembre · Platanus HQ</p>
<p class="cta" style="margin-top:22px">Inscríbete en poker.platan.us</p>` },
};
const solo = process.argv.slice(2);
const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
for (const [nombre, d] of Object.entries(PIEZAS)) {
  if (solo.length && !solo.includes(nombre)) continue;
  const html = D + ".pieza.html"; fs.writeFileSync(html, pieza(d)); await p.goto(pathToFileURL(html).href); await p.waitForTimeout(300);
  const f = await p.evaluate(() => [document.fonts.check("700 82px Ubuntu"), [...document.querySelectorAll(".texto *")].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)]; })]);
  await p.screenshot({ path: D + nombre, type: "jpeg", quality: 92 }); fs.rmSync(html);
  console.log(nombre, "Ubuntu:", f[0], "· cajas de texto (izq, der, arriba, abajo):", JSON.stringify(f[1]));
}
await b.close();
