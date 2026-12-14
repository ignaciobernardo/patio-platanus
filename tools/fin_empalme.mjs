// Is the hand-over from the form's ink (DOM) to the film's ink (WebGL) seen? Photographs the signed sheet just before the
// ending starts and held on a given frame, and says how much the page differs between the two.
//   node tools/fin_empalme.mjs <n> [cuadro=0] [--motor firefox|webkit] → renders/_pod/shots/empalmeN_{dom,film}.png
import { createRequire } from "node:module";
const require = createRequire("/Users/natochi/projects/fable-hero/_tools/");
const pw = require("playwright");
const arg = process.argv.slice(2), n = +arg[0] || 3, cuadro = arg[1] && !arg[1].startsWith("--") ? +arg[1] : 0, motor = arg.includes("--motor") ? arg[arg.indexOf("--motor") + 1] : "chromium";
const dir = new URL("../renders/_pod/shots/", import.meta.url).pathname;
const b = await pw[motor].launch(motor === "chromium" ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
p.on("pageerror", e => console.log("ERROR de página:", e.message));
await p.addInitScript(() => { const s = document.createElement("style"); s.textContent = "#grain{display:none!important}"; document.addEventListener("DOMContentLoaded", () => document.head.append(s)); });
await p.goto(`http://localhost:8144/web/2/?registrado&fin=${n}&cuadro=${cuadro}#inscripcion`); await p.waitForTimeout(3200);
const bot = p.locator(".elige button").nth(n - 1); await bot.hover(); await p.waitForTimeout(2500);   // the picture leans toward the pointer: let it settle before comparing
await bot.click(); await p.waitForTimeout(1150);
await p.screenshot({ path: `${dir}empalme${n}_dom.png` });
await p.waitForFunction(() => getComputedStyle(document.getElementById("ficha")).visibility === "hidden", null, { timeout: 15000 }); await p.waitForTimeout(700);
await p.screenshot({ path: `${dir}empalme${n}_film.png` });
console.log(JSON.stringify(await p.evaluate(() => { const r = document.getElementById("hframe").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })));
await b.close();
