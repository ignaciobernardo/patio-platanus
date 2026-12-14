// The real path, without writing anything: opens the assembled site (or the official one), fills the sheet, signs it, and answers
// the sign-up request itself inside the browser (nothing reaches the server). Then watches what the sheet does.
//   node tools/fin_envio.mjs <url> [--motor firefox|webkit] [ancho alto] → renders/_pod/shots/envio_<motor>_*.jpg
import { createRequire } from "node:module";
const require = createRequire("/Users/natochi/projects/fable-hero/_tools/");
const pw = require("playwright");
const arg = process.argv.slice(2), url = arg[0], motor = arg.includes("--motor") ? arg[arg.indexOf("--motor") + 1] : "chromium";
const nums = arg.filter(a => /^\d+$/.test(a)).map(Number), [W, H] = nums.length >= 2 ? nums : [1440, 900];
const dir = new URL("../renders/_pod/shots/", import.meta.url).pathname;
const b = await pw[motor].launch(motor === "chromium" ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
const p = await b.newPage({ viewport: { width: W, height: H } });
let pedidos = 0, cuerpo = null; const malos = [];
await p.route("**/api/inscripciones", r => { pedidos++; cuerpo = r.request().postData(); r.fulfill({ status: 201, contentType: "application/json", body: '{"ok":true}' }); });
p.on("pageerror", e => console.log("ERROR de página:", e.message)); p.on("response", r => { if (r.status() >= 400) malos.push(r.status() + " " + r.url()); });
await p.goto(url + "#inscripcion"); await p.waitForTimeout(3500);
await p.fill("input[name=nombre]", "Prueba Local"); await p.fill("input[name=correo]", "prueba@example.com"); await p.fill("input[name=alimentacion]", "Ninguna");
await p.locator("label.op", { has: p.locator("input[value=medium]") }).click(); await p.locator("label.op", { has: p.locator("input[value=founder]") }).click();
await p.locator("button.firma").click(); const t0 = Date.now();
for (const ms of [600, 1200, 1500, 1800, 2100, 2500, 3200]) { await p.waitForTimeout(Math.max(0, ms - (Date.now() - t0))); await p.screenshot({ path: `${dir}envio_${motor}_${String(ms).padStart(4, "0")}.jpg`, quality: 85 }); }
console.log(motor, W + "x" + H, "· pedidos de inscripción interceptados:", pedidos, "· enviado:", cuerpo && Object.keys(JSON.parse(cuerpo)).join(","));
console.log("  estado:", JSON.stringify(await p.evaluate(() => ({ aviso: document.getElementById("aviso").textContent, nota: document.getElementById("nota").textContent, ficha: getComputedStyle(document.getElementById("ficha")).visibility, hijos: [...document.getElementById("hframe").children].map(e => e.tagName + (e.className ? "." + e.className : "")).join(" "), cancion: document.getElementById("song").getAttribute("src"), foto: document.querySelector("#hframe img.fin")?.naturalWidth }))));
console.log("  respuestas con error:", malos.length ? malos.join(" | ") : "ninguna");
await b.close();
