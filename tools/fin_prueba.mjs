// Plays an ending of the sign-up sheet in a headless browser, through the page's local picker, and photographs it as it goes.
//   node tools/fin_prueba.mjs <n> [ancho alto] [--motor firefox|webkit] → renders/_pod/shots/finN_<ms>.jpg + what the console said
import { createRequire } from "node:module";
const require = createRequire("/Users/natochi/projects/fable-hero/_tools/");
const pw = require("playwright");
const arg = process.argv.slice(2), n = +arg[0] || 3, motor = arg.includes("--motor") ? arg[arg.indexOf("--motor") + 1] : "chromium";
const [W, H] = arg[1] && !arg[1].startsWith("--") ? [+arg[1], +arg[2]] : [1440, 900];
const dir = new URL("../renders/_pod/shots/", import.meta.url).pathname;
await (await import("node:fs/promises")).mkdir(dir, { recursive: true });
const b = await pw[motor].launch(motor === "chromium" ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
p.on("console", m => { if (m.type() !== "log") console.log("consola:", m.type(), m.text()); }); p.on("pageerror", e => console.log("ERROR de página:", e.message, "\n", (e.stack || "").split("\n").slice(0, 5).join("\n")));
p.on("requestfailed", r => console.log("no cargó:", r.url().replace("http://localhost:8144", "")));
await p.goto(`http://localhost:8144/web/2/?registrado&fin=${n}#inscripcion`); await p.waitForTimeout(3200);
const boton = p.locator(".elige button").nth(n - 1); console.log("botón:", await boton.textContent(), "· deshabilitado:", await boton.isDisabled());
await p.screenshot({ path: `${dir}fin${n}_antes.jpg`, quality: 85 });
await boton.click(); const t0 = Date.now();
for (const ms of arg.includes("--fino") ? [1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2400, 2600, 3000, 4200] : [700, 1500, 1800, 2100, 2400, 2700, 3000, 3600, 4600]) {
  await p.waitForTimeout(Math.max(0, ms - (Date.now() - t0))); await p.screenshot({ path: `${dir}fin${n}_${String(ms).padStart(4, "0")}.jpg`, quality: 85 });
}
console.log("estado:", await p.evaluate(() => ({ aviso: document.getElementById("aviso").textContent, ficha: getComputedStyle(document.getElementById("ficha")).visibility, hijos: [...document.getElementById("hframe").children].map(e => e.tagName + (e.className ? "." + e.className : "")) })));
await b.close();
