// cd deploy-poker && node --test api/server.test.mjs   (in-memory database, random ports, a fake Mailgun: nothing leaves this machine)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";

// A fake Mailgun on a random local port: the only mail service these tests can reach. What it answers depends on who the message is for,
// so each test scripts it with the address it signs up:
//   falla500…  always 500        una500…, una429…  fail once, then accept        falla401…  401 Forbidden
//   lento…     held until the test lets it go         cuelga…  never answered      anyone else  accepted, with an id
const pedidos = [], retenidos = [];
const mailgun = createServer(async (req, res) => {
  let cuerpo = ""; for await (const c of req) cuerpo += c;
  const campos = Object.fromEntries(new URLSearchParams(cuerpo)), para = campos.to || "", antes = pedidos.filter(p => p.campos.to === para).length;
  const p = { metodo: req.method, ruta: req.url, auth: req.headers.authorization, tipo: req.headers["content-type"], campos, id: "" }; pedidos.push(p);
  const di = (codigo, obj) => { res.writeHead(codigo, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (para.startsWith("cuelga")) return;
  if (para.startsWith("lento")) await new Promise(r => retenidos.push(r));
  if (para.startsWith("falla500") || (para.startsWith("una500") && !antes)) return di(500, { message: "Internal Server Error" });
  if (para.startsWith("una429") && !antes) return di(429, { message: "Too Many Requests" });
  if (para.startsWith("falla401")) { res.writeHead(401); return res.end("Forbidden"); }
  di(200, { id: p.id = `<${pedidos.length}.prueba@mg.prueba.test>`, message: "Queued. Thank you." });
});
await new Promise(r => mailgun.listen(0, "127.0.0.1", r));
// every mail variable is set here, so a real key in the shell that runs the tests is never used
const CORREO_ENV = { CORREO_DISENO: "texto", MAILGUN_API_KEY: "llave-de-prueba", MAILGUN_DOMAIN: "mg.prueba.test", MAILGUN_BASE_URL: `http://127.0.0.1:${mailgun.address().port}`, MAIL_FROM: "Platanus Poker Night <poker@prueba.test>", MAIL_REPLY_TO: "hola@prueba.test" };
Object.assign(process.env, { DB_PATH: ":memory:" }, CORREO_ENV);
const { servidor, validar, creaAdmin, barrer } = await import("./server.mjs");
const { correoTexto, cargaDiseno, seguro, MUESTRA } = await import("./correo.mjs");
const { configuracion, enviar, enviable } = await import("./envio.mjs");
let base;
before(() => new Promise(r => servidor.listen(0, () => { base = `http://127.0.0.1:${servidor.address().port}`; r(); })));
after(() => { servidor.close(); mailgun.close(); mailgun.closeAllConnections(); });
const post = (b, h = {}) => fetch(base + "/api/inscripciones", { method: "POST", headers: { "content-type": "application/json", ...h }, body: typeof b === "string" ? b : JSON.stringify(b) });
const entrar = (correo, clave) => fetch(base + "/admin/login", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ correo, clave }) });
const auth = {};                                               // filled by the first test: the session cookie of a signed-in admin
test("login con correo y contraseña", async () => {
  const clave = creaAdmin("admin@platan.us");
  assert.equal((await fetch(base + "/admin", { redirect: "manual" })).headers.get("location"), "/admin/login");
  assert.equal((await fetch(base + "/admin.csv", { redirect: "manual" })).status, 303);
  assert.match(await (await fetch(base + "/admin/login")).text(), /name="clave" type="password"/);
  assert.equal((await entrar("admin@platan.us", "mala")).status, 401);
  assert.equal((await entrar("nadie@platan.us", clave)).status, 401);
  const r = await entrar("Admin@Platan.us", clave), galleta = r.headers.get("set-cookie");
  assert.equal(r.status, 303); assert.match(galleta, /^poker_admin=[\w-]{40,}; Path=\/admin; HttpOnly; Secure; SameSite=Lax/);
  auth.cookie = galleta.split(";")[0];
  assert.match(await (await fetch(base + "/admin", { headers: auth })).text(), /admin@platan\.us/);
  // signing out ends that session for good, and a new password ends every session
  const otra = (await entrar("admin@platan.us", clave)).headers.get("set-cookie").split(";")[0];
  assert.equal((await fetch(base + "/admin/logout", { method: "POST", redirect: "manual", headers: { cookie: otra } })).status, 303);
  assert.equal((await fetch(base + "/admin", { redirect: "manual", headers: { cookie: otra } })).status, 303);
  assert.equal((await fetch(base + "/admin", { redirect: "manual", headers: { cookie: "poker_admin=inventada" } })).status, 303);
});
const buena = { nombre: "Ana Pérez", correo: " Ana@Ejemplo.com ", linkedin: "linkedin.com/in/ana", x: "@ana", nivel: "medium", rol: ["founder", "hacker", "otro"], alimentacion: "vegana" };

test("validar limpia y rechaza", () => {
  assert.equal(validar({ nombre: "", nivel: "pro" }).error, "Falta tu nombre.");
  assert.equal(validar({ nombre: "Ana", nivel: "pro" }).error, "Falta tu correo.");
  assert.equal(validar({ nombre: "Ana", correo: "ana@", nivel: "pro" }).error, "Revisa tu correo.");
  assert.equal(validar({ nombre: "Ana", correo: "a@b.co", nivel: "experto" }).error, "Marca tu nivel de poker.");
  assert.equal(validar([]).error, "Datos inválidos.");
  const { datos } = validar(buena);
  assert.deepEqual(datos, { nombre: "Ana Pérez", correo: "ana@ejemplo.com", linkedin: "linkedin.com/in/ana", x: "ana", nivel: "medium", rol: "founder, hacker", alimentacion: "vegana" });
  assert.equal(validar({ nombre: "A".repeat(500), correo: "a@b.co", nivel: "pro" }).datos.nombre.length, 120);
});
test("guarda una inscripción y aparece en el admin y el csv", async () => {
  assert.equal((await post(buena)).status, 201);
  const html = await (await fetch(base + "/admin", { headers: auth })).text();
  assert.match(html, /Ana Pérez/); assert.match(html, /<p>1 persona</);
  const c = await (await fetch(base + "/admin.csv", { headers: auth })).text();
  assert.match(c, /Ana Pérez,ana@ejemplo\.com,linkedin\.com\/in\/ana,ana,medium,"founder, hacker",vegana/);
});
test("escapa html y fórmulas", async () => {
  await post({ nombre: "<script>alert(1)</script>", correo: "a@b.co", nivel: "pro", alimentacion: "=HYPERLINK(1)" });
  const html = await (await fetch(base + "/admin", { headers: auth })).text();
  assert.ok(!html.includes("<script>alert")); assert.match(html, /&lt;script&gt;/);
  assert.match(await (await fetch(base + "/admin.csv", { headers: auth })).text(), /'=HYPERLINK\(1\)/);
});
test("rechaza lo que no corresponde", async () => {
  assert.equal((await post({ nombre: "Ana" })).status, 422);
  assert.equal((await post("{no json")).status, 400);
  assert.equal((await post(buena, { "content-type": "text/plain" })).status, 415);
  assert.equal((await fetch(base + "/api/inscripciones")).status, 405);
  assert.equal((await post({ ...buena, nombre: "x".repeat(9000) })).status, 400);
});
test("el campo trampa no guarda nada", async () => {
  const antes = (await (await fetch(base + "/admin.csv", { headers: auth })).text()).split("\n").length;
  assert.equal((await post({ ...buena, nombre: "Bot", web: "http://spam" })).status, 200);
  assert.equal((await (await fetch(base + "/admin.csv", { headers: auth })).text()).split("\n").length, antes);
});
test("frena después de cinco por dirección", async () => {
  const h = { "cf-connecting-ip": "203.0.113.9" }; const r = [];
  for (let i = 0; i < 6; i++) r.push((await post(buena, h)).status);
  assert.deepEqual(r, [201, 201, 201, 201, 201, 429]);
});

// ---- the confirmation email
let ips = 0;                                                   // each sign-up below comes from its own address, so the limit of five stays out of the way
const inscribe = b => post({ nivel: "pro", ...b }, { "cf-connecting-ip": `198.51.100.${++ips}` });
const hasta = async (fn, ms = 4000) => { for (const fin = Date.now() + ms; ;) { const v = await fn(); if (v) return v; if (Date.now() > fin) throw new Error("no llegó a tiempo: " + fn); await new Promise(r => setTimeout(r, 10)); } };
const hacia = correo => pedidos.filter(p => p.campos.to === correo);   // what the fake Mailgun got for one address
function leeCsv(t) {                                           // the admin's CSV → objects: the tests read each row's state where the organisers do
  const filas = []; let f = [], c = "", q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch !== '"') c += ch; else if (t[i + 1] === '"') { c += '"'; i++; } else q = false; }
    else if (ch === '"') q = true; else if (ch === ",") { f.push(c); c = ""; } else if (ch === "\n") { f.push(c); filas.push(f); f = []; c = ""; } else c += ch; }
  const [cab, ...resto] = filas; return resto.map(r => Object.fromEntries(cab.map((k, i) => [k, r[i]])));
}
const filas = async () => leeCsv((await (await fetch(base + "/admin.csv", { headers: auth })).text()).replace(/^\ufeff/, ""));
const fila = async correo => (await filas()).findLast(f => f.correo === correo);   // the newest sign-up with that address
const estado = async correo => { const f = await fila(correo); return [f.aviso, +f.aviso_intentos, f.aviso_detalle]; };
const quieto = () => hasta(async () => !(await filas()).some(f => f.aviso === ""));   // nothing pending, so nothing is on its way to the fake
const lista = async () => (await fetch(base + "/admin", { headers: auth })).text();
const enFila = (html, correo, celda) => new RegExp(`<tr>(?:(?!</tr>).)*${correo.replace(/\./g, "\\.")}(?:(?!</tr>).)*<td>${celda}</td></tr>`, "s").test(html);
const TEXTO = (nombre, responder) => `Hola ${nombre}:

Recibimos tu inscripción al Platanus Poker Night 2026.

Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y te avisaremos por este correo.

Jueves 17 de diciembre, 18:30 a 00:00
Platanus HQ. No hay estacionamiento: ven en Uber.
24 jugadores: 3 mesas y 1 mesa final
Buy-in $25.000, más $25.000 extra
Pizza y whisky. Chelas, sin alcohol, bebidas y música.
${responder ? "\n¿Algo que corregir? Responde a este correo.\n" : ""}
Platanus
poker.platan.us
`;

test("la confirmación sale por Mailgun con la llave, el remitente y la dirección de respuesta", async () => {
  assert.equal((await inscribe({ nombre: "Rita Soto Vega", correo: " Rita@Ejemplo.com" })).status, 201);
  const f = await hasta(async () => { const f = await fila("rita@ejemplo.com"); return f.aviso === "enviado" && f; });
  const [p, ...mas] = hacia("rita@ejemplo.com");
  assert.equal(mas.length, 0);
  assert.equal(p.metodo, "POST"); assert.equal(p.ruta, "/v3/mg.prueba.test/messages");
  assert.equal(p.auth, "Basic " + Buffer.from("api:llave-de-prueba").toString("base64"));
  assert.match(p.tipo, /^application\/x-www-form-urlencoded/);
  assert.deepEqual(Object.keys(p.campos).sort(), ["from", "h:Reply-To", "html", "subject", "text", "to"]);
  assert.equal(p.campos.from, "Platanus Poker Night <poker@prueba.test>");
  assert.equal(p.campos["h:Reply-To"], "hola@prueba.test");
  assert.equal(p.campos.subject, "Recibimos tu inscripción al Poker Night");
  assert.equal(p.campos.text, TEXTO("Rita", true));
  assert.match(p.campos.html, /^<!doctype html>/); assert.match(p.campos.html, /<p[^>]*>Hola Rita:<\/p>/); assert.match(p.campos.html, /Responde a este correo\./);
  // the outcome is on the row, and the organisers see it in the list and in the csv
  assert.equal(f.aviso_detalle, p.id); assert.equal(f.aviso_intentos, "1"); assert.match(f.aviso_fecha, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  const html = await lista();
  assert.match(html, /<th scope="col">Confirmación<\/th>/); assert.ok(enFila(html, "rita@ejemplo.com", "Enviado"));
});
test("el 201 no espera al correo", async () => {
  assert.equal((await inscribe({ nombre: "Lenta Paz", correo: "lento@ejemplo.com" })).status, 201);   // the fake has not answered and will not until the test lets it
  await hasta(() => retenidos.length === 1);                  // the message did leave...
  assert.deepEqual(await estado("lento@ejemplo.com"), ["", 1, ""]);   // ...and the saved row waits as pending
  assert.ok(enFila(await lista(), "lento@ejemplo.com", "Pendiente"));
  retenidos.pop()();
  await hasta(async () => (await fila("lento@ejemplo.com")).aviso === "enviado");
});
test("una sola confirmación por dirección", async () => {
  // rita has hers. Anyone can type her address in the form again: the sign-up is saved and nothing is sent
  assert.equal((await inscribe({ nombre: "Otra Rita", correo: "rita@ejemplo.com" })).status, 201);
  const f = await fila("rita@ejemplo.com"); assert.equal(f.nombre, "Otra Rita"); assert.equal(f.aviso, "repetido");
  assert.ok(enFila(await lista(), "rita@ejemplo.com", "Ya enviado \\(repetido\\)"));
  // two at the same moment with a new address: one email
  assert.deepEqual((await Promise.all([1, 2].map(() => inscribe({ nombre: "Dos Veces", correo: "doble@ejemplo.com" })))).map(r => r.status), [201, 201]);
  await hasta(async () => (await filas()).filter(f => f.correo === "doble@ejemplo.com").map(f => f.aviso).sort().join() === "enviado,repetido");
  // while the first one is still on its way, the second is already a repeat
  await inscribe({ nombre: "En Camino", correo: "lento2@ejemplo.com" }); await hasta(() => retenidos.length === 1);
  await inscribe({ nombre: "En Camino", correo: "lento2@ejemplo.com" }); assert.equal((await fila("lento2@ejemplo.com")).aviso, "repetido");
  retenidos.pop()(); await quieto();
  // the same inbox dressed as a list or with a display name passes validar(): saved, never sent
  for (const disfraz of ["x<rita@ejemplo.com>", "rita@ejemplo.com,x"]) {
    assert.equal((await inscribe({ nombre: "Disfraz", correo: disfraz })).status, 201);
    await hasta(async () => (await fila(disfraz)).aviso === "error");
    assert.deepEqual(await estado(disfraz), ["error", 1, "dirección no admitida para envío"]);
  }
  assert.ok(!enviable("x<rita@ejemplo.com>")); assert.ok(!enviable("rita@ejemplo.com,x")); assert.ok(!enviable("rita")); assert.ok(enviable("rita.soto+poker@ejemplo.com"));
  // the hidden field: nothing saved, so nothing sent
  assert.equal((await post({ nombre: "Bot", correo: "bot@ejemplo.com", nivel: "pro", web: "http://spam" })).status, 200);
  await new Promise(r => setTimeout(r, 150));
  assert.equal(pedidos.filter(p => p.campos.to.includes("rita@ejemplo.com")).length, 1);
  assert.equal(hacia("doble@ejemplo.com").length, 1); assert.equal(hacia("lento2@ejemplo.com").length, 1); assert.equal(hacia("bot@ejemplo.com").length, 0);
});
test("si Mailgun falla la inscripción queda guardada y el correo se reintenta con esperas", async () => {
  await quieto(); const min = 60e3;
  // one 500: saved and pending. The sweep sends it once its minute has passed, not before
  assert.equal((await inscribe({ nombre: "Una Vez", correo: "una500@ejemplo.com" })).status, 201);
  await hasta(async () => (await fila("una500@ejemplo.com")).aviso_detalle);
  assert.deepEqual(await estado("una500@ejemplo.com"), ["", 1, "500 Internal Server Error"]);
  assert.equal(await barrer(), 0); assert.equal(hacia("una500@ejemplo.com").length, 1);
  assert.equal(await barrer(Date.now() + 2 * min), 1);
  assert.deepEqual((await estado("una500@ejemplo.com")).slice(0, 2), ["enviado", 2]);
  // a 429 is a "later" too
  assert.equal((await inscribe({ nombre: "Muy Rápido", correo: "una429@ejemplo.com" })).status, 201);
  await hasta(async () => (await fila("una429@ejemplo.com")).aviso_detalle);
  assert.deepEqual(await estado("una429@ejemplo.com"), ["", 1, "429 Too Many Requests"]);
  assert.equal(await barrer(Date.now() + 2 * min), 1);
  assert.deepEqual((await estado("una429@ejemplo.com")).slice(0, 2), ["enviado", 2]);
  // a 401 is a no: error at once, and no sweep tries again
  assert.equal((await inscribe({ nombre: "Sin Permiso", correo: "falla401@ejemplo.com" })).status, 201);
  await hasta(async () => (await fila("falla401@ejemplo.com")).aviso === "error");
  assert.deepEqual(await estado("falla401@ejemplo.com"), ["error", 1, "401 Forbidden"]);
  assert.equal(await barrer(Date.now() + 1e9), 0); assert.equal(hacia("falla401@ejemplo.com").length, 1);
  // always 500: four tries, each wait longer than the one before (1, 5, 20 minutes), then error with the reason
  assert.equal((await inscribe({ nombre: "Siempre Falla", correo: "falla500@ejemplo.com" })).status, 201);
  await hasta(async () => (await fila("falla500@ejemplo.com")).aviso_detalle);
  assert.equal(await barrer(Date.now() + 0.5 * min), 0);
  assert.equal(await barrer(Date.now() + 2 * min), 1); assert.deepEqual(await estado("falla500@ejemplo.com"), ["", 2, "500 Internal Server Error"]);
  assert.equal(await barrer(Date.now() + 2 * min), 0);
  assert.equal(await barrer(Date.now() + 6 * min), 1); assert.deepEqual(await estado("falla500@ejemplo.com"), ["", 3, "500 Internal Server Error"]);
  assert.equal(await barrer(Date.now() + 6 * min), 0);
  assert.equal(await barrer(Date.now() + 21 * min), 1); assert.deepEqual(await estado("falla500@ejemplo.com"), ["error", 4, "500 Internal Server Error"]);
  assert.equal(await barrer(Date.now() + 1e9), 0); assert.equal(hacia("falla500@ejemplo.com").length, 4);
  const html = await lista();                                   // the person is in the list either way
  assert.match(html, /Siempre Falla/); assert.ok(enFila(html, "falla500@ejemplo.com", "Error: 500 Internal Server Error"));
});
test("enviar nunca lanza: sin red, sin respuesta, dirección rara", async () => {
  const m = { para: "nadie@ejemplo.com", asunto: "a", texto: "t", html: "<p>t</p>" };
  const cerrado = createServer(); await new Promise(r => cerrado.listen(0, "127.0.0.1", r));
  const puerto = cerrado.address().port; await new Promise(r => cerrado.close(r));   // a local port nobody listens on any more
  const caida = await enviar(m, configuracion({ ...CORREO_ENV, MAILGUN_BASE_URL: `http://127.0.0.1:${puerto}/` }));
  assert.equal(caida.ok, false); assert.equal(caida.reintentar, true); assert.match(caida.error, /^red: /);
  const apurada = configuracion(CORREO_ENV); apurada.plazo = 150;   // 10 s in the service
  assert.deepEqual(await enviar({ ...m, para: "cuelga@ejemplo.com" }, apurada), { ok: false, error: "sin respuesta en 0.15 s", reintentar: true });
  assert.equal(configuracion(CORREO_ENV).plazo, 10000);
  const n = pedidos.length;
  assert.deepEqual(await enviar({ ...m, para: "a@ejemplo.com, b@ejemplo.com" }, configuracion(CORREO_ENV)), { ok: false, error: "dirección no admitida para envío", reintentar: false });
  assert.equal(pedidos.length, n);
  assert.deepEqual(await enviar(m, configuracion(CORREO_ENV)), { ok: true, id: hacia("nadie@ejemplo.com")[0].id });
});
test("el diseño de texto dice lo acordado, escapa los datos y reemplaza a un diseño roto", async () => {
  assert.deepEqual(Object.keys(correoTexto(MUESTRA)).sort(), ["asunto", "html", "texto"]);
  assert.equal(correoTexto(MUESTRA).texto, TEXTO("Ana", false)); assert.equal(correoTexto(MUESTRA, { responder: true }).texto, TEXTO("Ana", true));
  assert.ok(!correoTexto(MUESTRA).html.includes("Responde")); assert.match(correoTexto(MUESTRA).html, /<a href="https:\/\/poker\.platan\.us"[^>]*>poker\.platan\.us<\/a>/);
  const malo = correoTexto({ ...MUESTRA, nombre: `<img/src=x/onerror=alert(1)>&"' Pérez` });
  assert.ok(!malo.html.includes("<img")); assert.match(malo.html, /Hola &lt;img\/src=x\/onerror=alert\(1\)&gt;&amp;&quot;&#39;:/);
  // and through the service: what Mailgun receives for a name with markup
  assert.equal((await inscribe({ nombre: "<b>Eva</b> Díaz", correo: "eva@ejemplo.com" })).status, 201);
  const [p] = await hasta(() => { const l = hacia("eva@ejemplo.com"); return l.length && l; });
  assert.match(p.campos.html, /Hola &lt;b&gt;Eva&lt;\/b&gt;:/); assert.ok(!p.campos.html.includes("<b>")); assert.match(p.campos.text, /^Hola <b>Eva<\/b>:\n/);
  // CORREO_DISENO: the plain one when asked, when the design does not exist, and when the name is not a design's name
  assert.deepEqual(await cargaDiseno("texto"), { diseno: "texto", nombre: "Texto simple", correoRegistro: correoTexto, motivo: "" });
  for (const pedido of ["no-existe-este-diseno", "../server", ""]) { const d = await cargaDiseno(pedido); assert.equal(d.diseno, "texto"); assert.equal(d.correoRegistro, correoTexto); assert.match(d.motivo, /^no se pudo usar/); }
  // a design that throws, or returns half an email, for one person: that person gets the plain one
  const callado = console.error; console.error = () => {};
  try { for (const roto of [() => { throw new Error("a medias"); }, () => ({ asunto: "hola", texto: "", html: "<p>" }), () => null]) assert.deepEqual(seguro(roto, "roto")(MUESTRA, { responder: true }), correoTexto(MUESTRA, { responder: true })); }
  finally { console.error = callado; }
  const bueno = { asunto: "a", texto: "t", html: "<p>t</p>" }; assert.equal(seguro(() => bueno)(MUESTRA, {}), bueno);
});

// ---- the service in its own process, on a database file: the start, the commands, and a database from before the emails
const SERVER = fileURLToPath(new URL("./server.mjs", import.meta.url));
const entorno = extra => ({ PATH: process.env.PATH, NODE_NO_WARNINGS: "1", PORT: "0", ...extra });   // nothing inherited: each test gives the variables it means
const junta = h => { let s = ""; h.stdout.on("data", d => s += d); h.stderr.on("data", d => s += d); return () => s; };
async function arranca(env) {                                  // node server.mjs → { puerto, salida(), fin() }
  const h = spawn(process.execPath, [SERVER], { env: entorno(env), stdio: ["ignore", "pipe", "pipe"] }), salida = junta(h);
  const fin = () => new Promise(r => { if (h.exitCode !== null || h.signalCode) return r(); h.once("exit", r); h.kill(); });
  try { await hasta(() => /correos (encendidos|apagados)/.test(salida()) || h.exitCode !== null, 8000); return { puerto: +salida().match(/inscripciones en :(\d+)/)[1], salida, fin }; }
  catch (e) { await fin(); throw new Error("el servicio no partió: " + salida()); }
}
const orden = (args, env) => new Promise(r => { const h = spawn(process.execPath, [SERVER, ...args], { env: entorno(env), stdio: ["ignore", "pipe", "pipe"] }), salida = junta(h); h.on("close", codigo => r({ codigo, salida: salida() })); });
const mira = archivo => { const d = new DatabaseSync(archivo); try { return d.prepare("SELECT * FROM inscripciones ORDER BY id").all(); } finally { d.close(); } };
const manda = (s, b) => fetch(`http://127.0.0.1:${s.puerto}/api/inscripciones`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

test("sin las variables los correos quedan apagados y lo demás sigue igual", async () => {
  await quieto(); const m = { para: "nadie@ejemplo.com", asunto: "a", texto: "t", html: "<p>t</p>" }, n = pedidos.length;
  for (const k of ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAIL_FROM"]) {
    const c = configuracion({ ...CORREO_ENV, [k]: " " });
    assert.equal(c.activo, false); assert.deepEqual(c.faltan, [k]);
    assert.deepEqual(await enviar(m, c), { ok: false, error: `correos apagados: falta ${k}`, reintentar: false });
  }
  assert.deepEqual(configuracion({}).faltan, ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAIL_FROM"]);
  assert.equal(configuracion({ ...CORREO_ENV, MAILGUN_BASE_URL: "" }).base, "https://api.mailgun.net");
  const c = configuracion({ ...CORREO_ENV, MAIL_FROM: `"Platanus Poker Night <poker@prueba.test>"`, MAIL_REPLY_TO: "" });   // an env file read with the quotes left in
  assert.equal(c.activo, true); assert.equal(c.de, "Platanus Poker Night <poker@prueba.test>"); assert.equal(c.responder, "");
  assert.ok(!JSON.stringify(c).includes("llave-de-prueba")); assert.ok(!inspect(c).includes("llave-de-prueba"));   // printing the configuration never shows the key
  // the real service without the key: it says so once, saves the sign-up and writes to nobody
  const dir = mkdtempSync(join(tmpdir(), "poker-correo-")), archivo = join(dir, "apagado.db"), sinLlave = { ...CORREO_ENV, DB_PATH: archivo, MAILGUN_API_KEY: "" };
  try {
    const s = await arranca(sinLlave);
    try {
      assert.match(s.salida(), /^correos apagados: falta MAILGUN_API_KEY\. Las inscripciones se guardan igual\.$/m);
      assert.equal((await manda(s, { nombre: "Sin Correo Hoy", correo: "apagada@ejemplo.com", nivel: "pro" })).status, 201);
      assert.equal((await manda(s, { nombre: "x" })).status, 422);
    } finally { await s.fin(); }
    assert.deepEqual(mira(archivo).map(f => [f.nombre, f.correo, f.aviso, f.aviso_intentos]), [["Sin Correo Hoy", "apagada@ejemplo.com", "anterior", 0]]);   // not pending: turning the emails on later sends her nothing by itself
    let o = await orden(["correo:probar", "destino@ejemplo.com"], sinLlave);
    assert.equal(o.codigo, 1); assert.match(o.salida, /^No se envió: correos apagados: falta MAILGUN_API_KEY/);
    o = await orden(["correo:anteriores", "enviar"], sinLlave);
    assert.equal(o.codigo, 1); assert.match(o.salida, /^Correos apagados: falta MAILGUN_API_KEY\. No se envió nada\./);
    assert.equal(mira(archivo)[0].aviso, "anterior");
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(pedidos.length, n);
});
test("una base de antes de los correos: sus filas quedan anterior y solo el comando les escribe", async () => {
  await quieto(); const dir = mkdtempSync(join(tmpdir(), "poker-correo-")), archivo = join(dir, "antes.db"), env = { ...CORREO_ENV, DB_PATH: archivo };
  const estados = () => mira(archivo).map(f => f.aviso), viejas = ["vieja1@ejemplo.com", "vieja3@ejemplo.com", "falla500-vieja@ejemplo.com"], aViejas = () => viejas.map(c => hacia(c).length);
  try {
    // the table as it is in production today, with people already in it
    const antes = new DatabaseSync(archivo);
    antes.exec(`CREATE TABLE inscripciones (id INTEGER PRIMARY KEY AUTOINCREMENT, creado TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      nombre TEXT NOT NULL, correo TEXT NOT NULL DEFAULT '', linkedin TEXT NOT NULL DEFAULT '', x TEXT NOT NULL DEFAULT '', nivel TEXT NOT NULL, rol TEXT NOT NULL DEFAULT '', alimentacion TEXT NOT NULL DEFAULT '');
      INSERT INTO inscripciones (nombre, correo, nivel) VALUES ('Vieja Uno', 'vieja1@ejemplo.com', 'pro'), ('Vieja Uno Otra Vez', 'vieja1@ejemplo.com', 'pro'), ('Vieja Dos', 'vieja2@ejemplo.com', 'medium'),
        ('Sin Correo', '', 'beginner'), ('Vieja Tres', 'vieja3@ejemplo.com', 'pro'), ('Vieja Que Falla', 'falla500-vieja@ejemplo.com', 'pro');`);
    antes.close();
    // first start with the emails on: the columns appear, the old rows are `anterior`, and neither the start nor new sign-ups send them anything
    let s = await arranca(env);
    try {
      assert.match(s.salida(), /^correos encendidos: diseño texto, de Platanus Poker Night <poker@prueba\.test>, dominio mg\.prueba\.test, respuestas a hola@prueba\.test$/m);
      assert.ok(!s.salida().includes("llave-de-prueba"));
      assert.deepEqual(estados(), Array(6).fill("anterior"));
      assert.equal((await manda(s, { nombre: "Nueva Persona", correo: "nueva@ejemplo.com", nivel: "pro" })).status, 201);
      assert.equal((await manda(s, { nombre: "Vieja Dos", correo: "vieja2@ejemplo.com", nivel: "pro" })).status, 201);   // someone from before signs up again: now she does get it
      await hasta(() => estados().filter(e => e === "enviado").length === 2);
    } finally { await s.fin(); }
    assert.deepEqual(estados(), [...Array(6).fill("anterior"), "enviado", "enviado"]);
    assert.deepEqual(aViejas(), [0, 0, 0]); assert.equal(hacia("vieja2@ejemplo.com").length, 1); assert.equal(hacia("nueva@ejemplo.com").length, 1);
    // a restart with one row left pending halfway: the sweep at the start sends that one and still none of the old ones
    const d = new DatabaseSync(archivo); d.prepare("INSERT INTO inscripciones (nombre, correo, nivel, aviso) VALUES ('Quedó A Medias', 'a-medias@ejemplo.com', 'pro', '')").run(); d.close();
    s = await arranca(env);
    try { await hasta(() => estados().at(-1) === "enviado"); } finally { await s.fin(); }
    assert.deepEqual(estados(), [...Array(6).fill("anterior"), "enviado", "enviado", "enviado"]);
    assert.deepEqual(aViejas(), [0, 0, 0]); assert.equal(hacia("a-medias@ejemplo.com").length, 1);
    // the command without `enviar` counts and touches nothing: vieja1 once, vieja3, the one that will fail; not vieja2 (she has hers), not the row without an address
    const n = pedidos.length; let o = await orden(["correo:anteriores"], env);
    assert.equal(o.codigo, 0); assert.match(o.salida, /^3 direcciones recibirían la confirmación \(6 inscripciones anteriores\)\. No se envió nada\./);
    assert.equal(pedidos.length, n); assert.deepEqual(estados().slice(0, 6), Array(6).fill("anterior"));
    // with `enviar`: one per address. What fails stays `anterior` for the next run
    o = await orden(["correo:anteriores", "enviar"], env);
    assert.equal(o.codigo, 1); assert.match(o.salida, /^Falló falla500-vieja@ejemplo\.com: 500 Internal Server Error$/m); assert.match(o.salida, /^Enviados 2 de 3\. Fallaron 1: siguen como anterior/m);
    assert.deepEqual(estados().slice(0, 6), ["enviado", "repetido", "repetido", "anterior", "enviado", "anterior"]);
    assert.deepEqual(aViejas(), [1, 1, 1]); assert.equal(hacia("vieja2@ejemplo.com").length, 1);
    assert.equal(hacia("vieja1@ejemplo.com")[0].campos.text, TEXTO("Vieja", true));
    // again: only what failed is tried, nobody gets a second one
    o = await orden(["correo:anteriores", "enviar"], env);
    assert.match(o.salida, /^Enviados 0 de 1\. Fallaron 1/m); assert.deepEqual(aViejas(), [1, 1, 2]);
    assert.deepEqual(mira(archivo).filter(f => f.aviso === "anterior").map(f => [f.correo, f.aviso_intentos, f.aviso_detalle]), [["", 0, ""], ["falla500-vieja@ejemplo.com", 2, "500 Internal Server Error"]]);
    // correo:probar writes to the address given, with made-up data, and leaves no sign-up behind
    o = await orden(["correo:probar", "destino@ejemplo.com"], env);
    assert.equal(o.codigo, 0); assert.equal(o.salida, `Enviado a destino@ejemplo.com con el diseño texto: ${hacia("destino@ejemplo.com")[0].id}\n`);
    assert.equal(hacia("destino@ejemplo.com").length, 1); assert.equal(hacia("destino@ejemplo.com")[0].campos.text, TEXTO("Ana", true));
    assert.equal(mira(archivo).length, 9);
    for (const mal of [["correo:probar"], ["correo:probar", "sin-arroba"], ["correo:anteriores", "todos"]]) assert.match((await orden(mal, env)).salida, /^Uso: node server\.mjs admin:create .* \| correo:probar <destino> \| correo:anteriores \[enviar\]\n$/);
    assert.equal(pedidos.length, n + 5);                        // vieja1, vieja3, the failing one twice, the test email
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
