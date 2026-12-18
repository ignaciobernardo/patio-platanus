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
  const trozos = []; for await (const c of req) trozos.push(c);
  const crudo = Buffer.concat(trozos), tipo = req.headers["content-type"] || "", campos = {}, adjuntos = [];
  if (/^multipart\/form-data/.test(tipo)) {                    // a message with files: the fields, and each file with its name, type and text
    for (const [k, v] of await new Response(crudo, { headers: { "content-type": tipo } }).formData()) typeof v === "string" ? campos[k] = v.replace(/\r\n/g, "\n") : adjuntos.push({ campo: k, nombre: v.name, tipo: v.type, texto: await v.text() });
  } else Object.assign(campos, Object.fromEntries(new URLSearchParams(crudo.toString())));
  const para = campos.to || "", antes = pedidos.filter(p => p.campos.to === para).length;
  const p = { metodo: req.method, ruta: req.url, auth: req.headers.authorization, tipo, campos, adjuntos, id: "" }; pedidos.push(p);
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
const { servidor, validar, creaAdmin, barrer, barrerAdmision, barrerAsistencia, plazoDesde, legible } = await import("./server.mjs");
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
  assert.match(await (await fetch(base + "/admin/simple", { headers: auth })).text(), /admin@platan\.us/);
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
  const html = await (await fetch(base + "/admin/simple", { headers: auth })).text();
  assert.match(html, /Ana Pérez/); assert.match(html, /<p>1 persona · 0 aprobadas de 24 puestos · 0 con correo de aprobado · 0 confirmaron · 0 no quedaron</);
  const c = await (await fetch(base + "/admin.csv", { headers: auth })).text();
  assert.match(c, /Ana Pérez,ana@ejemplo\.com,linkedin\.com\/in\/ana,ana,medium,"founder, hacker",vegana/);
});
test("escapa html y fórmulas", async () => {
  await post({ nombre: "<script>alert(1)</script>", correo: "a@b.co", nivel: "pro", alimentacion: "=HYPERLINK(1)" });
  const html = await (await fetch(base + "/admin/simple", { headers: auth })).text();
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
const lista = async () => (await fetch(base + "/admin/simple", { headers: auth })).text();
const enFila = (html, correo, celda) => new RegExp(`<tr>(?:(?!</tr>).)*${correo.replace(/\./g, "\\.")}(?:(?!</tr>).)*<td>${celda}</td></tr>`, "s").test(html);
const TEXTO = (nombre, responder) => `Hola ${nombre}:

Recibimos tu inscripción al Platanus Poker Night 2026.

Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y te avisaremos por este correo.

Jueves 17 de diciembre, 18:30 a 00:00
Platanus HQ. Mejor ven en Uber; también hay estacionamiento en la calle.
24 jugadores: 3 mesas y 1 mesa final
Buy-in $25.000, recompra de $25.000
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
    for (const mal of [["correo:probar"], ["correo:probar", "sin-arroba"], ["correo:anteriores", "todos"]]) assert.match((await orden(mal, env)).salida, /^Uso: node server\.mjs admin:create .* \| correo:probar <destino> \| correo:anteriores \[enviar\] \| aprobado:probar <destino> \| rechazado:probar <destino> \| calendario:confirmados \[enviar\] \| calendario:probar <destino>\n$/);
    assert.equal(pedidos.length, n + 5);                        // vieja1, vieja3, the failing one twice, the test email
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- admission, in three steps: inscrito → aprobado → correo de aprobado enviado
const accion = (ruta, campos, extra = {}) => fetch(base + ruta, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", ...auth, ...extra }, body: new URLSearchParams(campos) });
const idDe = async correo => +(await fila(correo)).id;
const ASUNTO_APROBADO = "Confirma tu puesto en el Poker Night";
const aprobados = correo => hacia(correo).filter(p => p.campos.subject === ASUNTO_APROBADO);
test("aprobar no envía nada; el correo de aprobado sale cuando se pide, una vez por dirección", async () => {
  await quieto();
  assert.equal((await inscribe({ nombre: "Pía Rojas Lagos", correo: "pia@ejemplo.com" })).status, 201); await quieto();
  const id = await idDe("pia@ejemplo.com"); assert.equal(hacia("pia@ejemplo.com").length, 1);   // the confirmation, nothing else
  let html = await lista();
  assert.match(html, /<th scope="col">Admisión<\/th>/); assert.match(html, new RegExp(`<form method="post" action="/admin/aprobar"><input type="hidden" name="id" value="${id}"><button type="submit" class="chico" aria-label="Aprobar: Pía Rojas Lagos">Aprobar</button>`));
  // without a session, or from another site, the buttons do nothing
  assert.equal((await fetch(base + "/admin/aprobar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `id=${id}` })).headers.get("location"), "/admin/login");
  assert.equal((await accion("/admin/aprobar", { id }, { origin: "https://otro.ejemplo" })).status, 403);
  assert.equal((await accion("/admin/aprobar", { id }, { origin: "null" })).status, 403);   // a page that hides where it comes from is not trusted either
  assert.equal((await fila("pia@ejemplo.com")).estado, "");
  // step 2: approved, by whom and when, and still no email
  let r = await accion("/admin/aprobar", { id }, { origin: base });
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), `/admin/simple?m=aprobado&id=${id}`);
  let f = await fila("pia@ejemplo.com"); assert.equal(f.estado, "aprobado"); assert.equal(f.estado_por, "admin@platan.us"); assert.match(f.estado_fecha, /^\d{4}-\d\d-\d\dT/); assert.equal(f.admision, "");
  await new Promise(r => setTimeout(r, 100)); assert.equal(aprobados("pia@ejemplo.com").length, 0);
  html = await (await fetch(base + `/admin/simple?m=aprobado&id=${id}`, { headers: auth })).text();
  assert.match(html, /Aprobaste a Pía Rojas Lagos\. El correo de aprobado no sale hasta que lo envíes\./); assert.match(html, /1 aprobada de 24 puestos · 0 con correo de aprobado/);
  assert.match(html, /<b>Inscrito<\/b><i>→<\/i><b class="ahora">Aprobado<\/b><i>→<\/i>Correo enviado/);
  assert.match(html, /aria-label="Enviar correo de aprobado: Pía Rojas Lagos"/); assert.match(html, /aria-label="Quitar aprobación: Pía Rojas Lagos"/);
  // approving twice, or taking back, changes only what it should
  assert.equal((await accion("/admin/aprobar", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);
  assert.equal((await accion("/admin/desaprobar", { id })).headers.get("location"), `/admin/simple?m=desaprobado&id=${id}`); assert.equal((await fila("pia@ejemplo.com")).estado, "");
  assert.equal((await accion("/admin/enviar-aprobado", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);   // not approved: no email
  await accion("/admin/aprobar", { id });
  // the preview shows her email before it goes
  const vista = await (await fetch(base + `/admin/correo-aprobado?id=${id}`, { headers: auth })).text();
  assert.match(vista, /Hola Pía:/); assert.match(vista, /src="\/correo\/aprobado\/cartas\.jpg"/);
  // step 3: the email, through Mailgun, with the same sender and reply address as the confirmation
  r = await accion("/admin/enviar-aprobado", { id }); assert.equal(r.headers.get("location"), `/admin/simple?m=encolado&id=${id}`);
  await hasta(async () => (await fila("pia@ejemplo.com")).admision === "enviado");
  const [p, ...mas] = aprobados("pia@ejemplo.com"); assert.equal(mas.length, 0);
  assert.equal(p.campos.from, "Platanus Poker Night <poker@prueba.test>"); assert.equal(p.campos["h:Reply-To"], "hola@prueba.test");
  assert.match(p.campos.text, /^Hola Pía:\n\nTienes un puesto en el Platanus Poker Night 2026\./); assert.match(p.campos.text, /Si no puedes venir, avísanos con el botón de arriba para poder darle tu puesto a otra persona\./);
  assert.match(p.campos.text, /El buy-in es de \$25\.000 y se paga al llegar\. Durante la noche puedes hacer una recompra de \$25\.000 si quieres\./);
  assert.match(p.campos.text, /Confirmo que voy: https:\/\/poker\.platan\.us\/asistencia\/[A-Za-z0-9_-]{24}\nNo podré ir: https:\/\/poker\.platan\.us\/asistencia\/[A-Za-z0-9_-]{24}\?r=no/);
  assert.match(p.campos.html, /cartas\.jpg/); assert.doesNotMatch(p.campos.text, /AWS/);
  f = await fila("pia@ejemplo.com"); assert.equal(f.admision_detalle, p.id); assert.equal(f.admision_intentos, "1");
  html = await lista(); assert.match(html, /<b>Inscrito<\/b><i>→<\/i><b>Aprobado<\/b><i>→<\/i><b class="ahora">Correo enviado<\/b>/); assert.match(html, /1 aprobada de 24 puestos · 1 con correo de aprobado/);
  // once: pressing again sends nothing, and an approval whose email went out cannot be taken back here
  assert.equal((await accion("/admin/enviar-aprobado", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);
  assert.equal((await accion("/admin/desaprobar", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);
  // another sign-up with her address, approved too: no second email
  await inscribe({ nombre: "Pía Otra Vez", correo: "pia@ejemplo.com" }); await quieto();
  const otra = await idDe("pia@ejemplo.com"); assert.notEqual(otra, id); await accion("/admin/aprobar", { id: otra });
  assert.equal((await accion("/admin/enviar-aprobado", { id: otra })).headers.get("location"), `/admin/simple?m=repetido&id=${otra}`);
  assert.match(await (await fetch(base + `/admin/simple?m=repetido&id=${otra}`, { headers: auth })).text(), /pia@ejemplo\.com ya recibió un correo de admisión desde otra inscripción: no se envió otro\./);
  await new Promise(r => setTimeout(r, 100)); assert.equal(aprobados("pia@ejemplo.com").length, 1);
  // the CSV carries every step
  const c = await fila("pia@ejemplo.com"); for (const k of ["estado", "estado_fecha", "estado_por", "admision", "admision_fecha", "admision_detalle", "admision_intentos"]) assert.ok(k in c, k);
});
test("enviar a todos los aprobados que no lo tienen, con una página para confirmar", async () => {
  await quieto();
  for (const [nombre, correo] of [["Uno Lote", "lote1@ejemplo.com"], ["Dos Lote", "lote2@ejemplo.com"], ["Tres Lote", "lote3@ejemplo.com"]]) await inscribe({ nombre, correo });
  await quieto(); await accion("/admin/aprobar", { id: await idDe("lote1@ejemplo.com") }); await accion("/admin/aprobar", { id: await idDe("lote2@ejemplo.com") });
  // the duplicate approved row of pia is not offered: her address already has it
  const html = await lista(); assert.match(html, /<a href="\/admin\/enviar-aprobados">Enviar el correo de aprobado a las 2 personas aprobadas que no lo tienen<\/a>/);
  const conf = await (await fetch(base + "/admin/enviar-aprobados", { headers: auth })).text();
  assert.match(conf, /<li>Uno Lote · lote1@ejemplo\.com<\/li><li>Dos Lote · lote2@ejemplo\.com<\/li><\/ul>/); assert.doesNotMatch(conf, /Tres Lote|pia@/); assert.match(conf, />Enviar a 2 personas<\/button>/);
  assert.equal(aprobados("lote1@ejemplo.com").length + aprobados("lote2@ejemplo.com").length, 0);   // seeing the page sends nothing
  const ids = [...conf.matchAll(/name="id" value="(\d+)"/g)].map(m => m[1]);
  const r = await fetch(base + "/admin/enviar-aprobados", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", ...auth }, body: ids.map(i => `id=${i}`).join("&") });
  assert.equal(r.headers.get("location"), "/admin/simple?m=todos&n=2");
  await hasta(async () => (await fila("lote1@ejemplo.com")).admision === "enviado" && (await fila("lote2@ejemplo.com")).admision === "enviado");
  assert.equal(aprobados("lote1@ejemplo.com").length, 1); assert.equal(aprobados("lote2@ejemplo.com").length, 1); assert.equal(aprobados("lote3@ejemplo.com").length, 0);
  assert.match(await (await fetch(base + "/admin/enviar-aprobados", { headers: auth })).text(), /No hay personas aprobadas sin su correo\./);
  assert.doesNotMatch(await lista(), /href="\/admin\/enviar-aprobados"/);
});
test("si Mailgun rechaza el correo de aprobado queda en error y se puede reintentar", async () => {
  await quieto(); const id = await idDe("falla401@ejemplo.com"); await accion("/admin/aprobar", { id });
  await accion("/admin/enviar-aprobado", { id }); await hasta(async () => (await fila("falla401@ejemplo.com")).admision === "error");
  assert.equal((await fila("falla401@ejemplo.com")).admision_detalle, "401 Forbidden"); assert.equal(await barrerAdmision(Date.now() + 1e9), 0);   // a no is not retried on its own
  const html = await lista(); assert.match(html, /<b>Aprobado<\/b><i>→<\/i><b class="ahora mal">Correo con error<\/b>/); assert.match(html, /aria-label="Reintentar el correo: Sin Permiso"/); assert.match(html, /<div class="detalle">401 Forbidden<\/div>/);
  assert.equal((await accion("/admin/enviar-aprobado", { id })).headers.get("location"), `/admin/simple?m=encolado&id=${id}`);   // pressed again: one more try
  await hasta(async () => (await fila("falla401@ejemplo.com")).admision === "error" && aprobados("falla401@ejemplo.com").length === 2);
});

const principal = html => html.split('<details class="eliminados">')[0], eliminados = html => html.split('<details class="eliminados">')[1] || "";
test("no quedó: su propio correo, y nunca a una dirección que ya recibió el de aprobado", async () => {
  await quieto();
  await inscribe({ nombre: "Bruno Vera", correo: "bruno@ejemplo.com" }); await quieto(); const id = await idDe("bruno@ejemplo.com");
  assert.match(await lista(), /aria-label="No quedó: Bruno Vera">No quedó<\/button>/);
  assert.equal((await accion("/admin/rechazar", { id })).headers.get("location"), `/admin/simple?m=rechazado&id=${id}`);
  assert.equal((await fila("bruno@ejemplo.com")).estado, "rechazado");
  let html = await (await fetch(base + `/admin/simple?m=rechazado&id=${id}`, { headers: auth })).text();
  assert.match(html, /Marcaste que Bruno Vera no quedó\. El correo no sale hasta que lo envíes\./); assert.match(html, /· 1 no quedó<\/p>/);
  assert.match(html, /<b>Inscrito<\/b><i>→<\/i><b class="ahora">No quedó<\/b><i>→<\/i>Correo enviado/);
  assert.match(html, /aria-label="Enviar correo de no quedó: Bruno Vera"/); assert.match(html, /aria-label="Deshacer: Bruno Vera"/);
  // the other decision's buttons do nothing on this row
  assert.equal((await accion("/admin/aprobar", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);
  assert.equal((await accion("/admin/enviar-aprobado", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);
  assert.match(await (await fetch(base + `/admin/correo-rechazado?id=${id}`, { headers: auth })).text(), /Hola Bruno:[\s\S]*Esta vez no tenemos un puesto para ti/);
  assert.equal((await accion("/admin/enviar-rechazado", { id })).headers.get("location"), `/admin/simple?m=encolado&id=${id}`);
  await hasta(async () => (await fila("bruno@ejemplo.com")).admision === "enviado");
  const [p, ...mas] = hacia("bruno@ejemplo.com").filter(p => p.campos.subject === "Sobre tu inscripción al Poker Night"); assert.equal(mas.length, 0);
  assert.match(p.campos.text, /^Hola Bruno:\n\nEsta vez no tenemos un puesto para ti en el Platanus Poker Night 2026\.\n\nGracias por inscribirte\./); assert.doesNotMatch(p.campos.text, /Buy-in|Recompra|Jueves/);
  assert.match(p.campos.html, /\/correo\/noche\/patio\.jpg/);
  html = await lista(); assert.match(html, /<b>Inscrito<\/b><i>→<\/i><b>No quedó<\/b><i>→<\/i><b class="ahora">Correo enviado<\/b>/);
  // pía has her approval email from another row: that address never gets the other one
  const otra = (await filas()).filter(f => f.correo === "pia@ejemplo.com" && f.admision === "").at(-1).id;
  await accion("/admin/desaprobar", { id: otra }); assert.equal((await accion("/admin/rechazar", { id: otra })).headers.get("location"), `/admin/simple?m=rechazado&id=${otra}`);
  assert.equal((await accion("/admin/enviar-rechazado", { id: otra })).headers.get("location"), `/admin/simple?m=repetido&id=${otra}`);
  assert.doesNotMatch((await (await fetch(base + "/admin/enviar-rechazados", { headers: auth })).text()), /pia@/);
  await new Promise(r => setTimeout(r, 100)); assert.equal(hacia("pia@ejemplo.com").filter(p => p.campos.subject === "Sobre tu inscripción al Poker Night").length, 0);
  // for everyone who did not get a seat, from the same kind of page
  for (const [nombre, correo] of [["Cata No", "no1@ejemplo.com"], ["Feña No", "no2@ejemplo.com"]]) await inscribe({ nombre, correo });
  await quieto(); for (const c of ["no1@ejemplo.com", "no2@ejemplo.com"]) await accion("/admin/rechazar", { id: await idDe(c) });
  assert.match(await lista(), /<a href="\/admin\/enviar-rechazados">Enviar el correo de no quedó a las 2 personas que no lo tienen<\/a>/);
  const conf = await (await fetch(base + "/admin/enviar-rechazados", { headers: auth })).text();
  assert.match(conf, /<h1>Enviar el correo de no quedó<\/h1>/); assert.match(conf, /<li>Cata No · no1@ejemplo\.com<\/li><li>Feña No · no2@ejemplo\.com<\/li><\/ul>/);
  const r = await fetch(base + "/admin/enviar-rechazados", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", ...auth }, body: [...conf.matchAll(/name="id" value="(\d+)"/g)].map(m => `id=${m[1]}`).join("&") });
  assert.equal(r.headers.get("location"), "/admin/simple?m=todos&n=2");
  await hasta(async () => (await fila("no1@ejemplo.com")).admision === "enviado" && (await fila("no2@ejemplo.com")).admision === "enviado");
  assert.match(await (await fetch(base + "/admin/enviar-rechazados", { headers: auth })).text(), /No hay personas que no quedaron sin su correo\./);
});
test("eliminar saca a alguien de la lista sin borrarlo; borrar para siempre es otro paso", async () => {
  await quieto();
  await inscribe({ nombre: "Spam Spam", correo: "spam@ejemplo.com" }); await quieto(); const id = await idDe("spam@ejemplo.com");
  const antes = +(await lista()).match(/<p>(\d+) personas/)[1];
  assert.equal((await accion("/admin/eliminar", { id })).headers.get("location"), `/admin/simple?m=eliminado&id=${id}`);
  let html = await (await fetch(base + `/admin/simple?m=eliminado&id=${id}`, { headers: auth })).text();
  assert.match(html, /Eliminaste el registro de Spam Spam\. Queda abajo, en Eliminados, por si hay que restaurarlo\./);
  assert.doesNotMatch(principal(html).split('role="status"')[1], /spam@ejemplo\.com/); assert.equal(+html.match(/<p>(\d+) personas/)[1], antes - 1);
  assert.match(eliminados(html), /<summary>Eliminados \(1\)<\/summary>/); assert.match(eliminados(html), /Spam Spam/); assert.match(eliminados(html), /aria-label="Restaurar: Spam Spam"/); assert.match(eliminados(html), new RegExp(`href="/admin/borrar\\?id=${id}"`));
  assert.equal((await fila("spam@ejemplo.com")).eliminado.length > 0, true); assert.equal((await fila("spam@ejemplo.com")).eliminado_por, "admin@platan.us");   // still in the CSV, marked
  assert.equal((await accion("/admin/aprobar", { id })).headers.get("location"), `/admin/simple?m=nada&id=${id}`);   // a deleted row takes no decision
  // back, and out again
  assert.equal((await accion("/admin/restaurar", { id })).headers.get("location"), `/admin/simple?m=restaurado&id=${id}`); assert.match(principal(await lista()), /spam@ejemplo\.com/);
  await accion("/admin/eliminar", { id });
  // erasing: only a deleted row, only after its own page, and then it is gone from everywhere
  const vivo = await idDe("bruno@ejemplo.com");
  assert.match(await (await fetch(base + `/admin/borrar?id=${vivo}`, { headers: auth })).text(), /Ese registro no está entre los eliminados/);
  assert.equal((await accion("/admin/borrar", { id: vivo })).headers.get("location"), "/admin/simple?m=nada"); assert.ok(await fila("bruno@ejemplo.com"));
  assert.match(await (await fetch(base + `/admin/borrar?id=${id}`, { headers: auth })).text(), /<h1>Borrar para siempre el registro de Spam Spam<\/h1>/);
  assert.equal((await accion("/admin/borrar", { id })).headers.get("location"), "/admin/simple?m=borrado");
  assert.equal(await fila("spam@ejemplo.com"), undefined); assert.doesNotMatch(await lista(), /Spam Spam/);
  // while its email is on its way a row cannot be deleted
  await inscribe({ nombre: "Lenta Tres", correo: "lento3@ejemplo.com" }); await hasta(() => retenidos.length === 1); retenidos.pop()(); await quieto();
  const l = await idDe("lento3@ejemplo.com"); await accion("/admin/aprobar", { id: l }); await accion("/admin/enviar-aprobado", { id: l }); await hasta(() => retenidos.length === 1);
  assert.match(await lista(), /<b class="ahora">Enviando correo<\/b>/); assert.doesNotMatch(await lista(), /aria-label="Eliminar: Lenta Tres"/);
  assert.equal((await accion("/admin/eliminar", { id: l })).headers.get("location"), `/admin/simple?m=nada&id=${l}`);
  retenidos.pop()(); await hasta(async () => (await fila("lento3@ejemplo.com")).admision === "enviado");
  assert.match(await lista(), /aria-label="Eliminar: Lenta Tres"/);   // sent: it can leave the list now
});

// ---- attendance: the approval email asks to confirm, with a deadline; the person answers on their own page
const claveDe = texto => texto.match(/\/asistencia\/([A-Za-z0-9_-]{24})/)[1];
const responder = (clave, r, extra = {}) => fetch(base + "/asistencia/" + clave, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", ...extra }, body: new URLSearchParams({ r }) });
test("confirmar asistencia: la página no cambia nada al abrirla, el botón sí; el admin lo muestra", async () => {
  await quieto();
  await inscribe({ nombre: "Tere Soto", correo: "tere@ejemplo.com" }); await quieto(); const id = await idDe("tere@ejemplo.com");
  await accion("/admin/aprobar", { id }); await accion("/admin/enviar-aprobado", { id }); await hasta(async () => (await fila("tere@ejemplo.com")).admision === "enviado");
  const [p] = aprobados("tere@ejemplo.com"), clave = claveDe(p.campos.text);
  assert.match(p.campos.text, /confírmanos que vienes antes del (lunes|martes|miércoles|jueves|viernes|sábado|domingo) \d+ de diciembre a las \d\d:\d\d\./);
  assert.match(p.campos.html, new RegExp(`href="https://poker\\.platan\\.us/asistencia/${clave}"[^>]*>Confirmo que voy</a>`)); assert.match(p.campos.html, new RegExp(`/asistencia/${clave}\\?r=no"[^>]*>No podré ir</a>`));
  let f = await fila("tere@ejemplo.com"); assert.equal(f.asistencia, ""); assert.match(f.confirmar_hasta, /^\d{4}-\d\d-\d\dT/); assert.ok(!("clave" in f));   // the key never goes to the CSV
  let html = await lista(); assert.match(html, /Esperando que confirme hasta el/);
  // opening the link (as a mail scanner does) changes nothing
  let pag = await (await fetch(base + "/asistencia/" + clave)).text();
  assert.match(pag, /Tere, tienes un puesto en el Platanus Poker Night 2026\./); assert.match(pag, /El buy-in es de \$25\.000 y se paga al llegar\./); assert.match(pag, /value="si"><button type="submit" class="si">Confirmo que voy/);
  assert.match(await (await fetch(base + "/asistencia/" + clave + "?r=no")).text(), /¿No puedes ir, Tere\?/);
  assert.equal((await fila("tere@ejemplo.com")).asistencia, "");
  // from another site, or with a made-up key, nothing either
  assert.equal((await responder(clave, "si", { origin: "https://otro.ejemplo" })).status, 403);
  assert.equal((await fetch(base + "/asistencia/claveinventadaclaveinventada")).status, 404);
  assert.equal((await responder("claveinventadaclaveinventada", "si")).status, 404);
  assert.equal((await fila("tere@ejemplo.com")).asistencia, "");
  // she confirms; then she cannot come after all
  let r = await responder(clave, "si", { origin: base }); assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "/asistencia/" + clave);
  f = await fila("tere@ejemplo.com"); assert.equal(f.asistencia, "confirmado");
  assert.match(await (await fetch(base + "/asistencia/" + clave)).text(), /Listo, Tere: te esperamos\./);
  html = await lista(); assert.match(html, /<b class="ahora">Confirmó<\/b>/); assert.match(html, /· 1 confirmó · /);
  await responder(clave, "no"); assert.equal((await fila("tere@ejemplo.com")).asistencia, "no_va");
  assert.match(await (await fetch(base + "/asistencia/" + clave)).text(), /Gracias por avisarnos\./);
  await responder(clave, "si"); assert.equal((await fila("tere@ejemplo.com")).asistencia, "no_va");   // a seat given up is not taken back from the link
  assert.match(await lista(), /<b class="ahora mal">No va<\/b>/);
});
test("recordatorios antes del plazo, y vence si nadie responde; el admin puede pedir otra vez", async () => {
  await quieto();
  await inscribe({ nombre: "Lalo Paz", correo: "lalo@ejemplo.com" }); await quieto(); const id = await idDe("lalo@ejemplo.com");
  await accion("/admin/aprobar", { id }); await accion("/admin/enviar-aprobado", { id }); await hasta(async () => (await fila("lalo@ejemplo.com")).admision === "enviado");
  const plazo = Date.parse((await fila("lalo@ejemplo.com")).confirmar_hasta), recuerdos = () => hacia("lalo@ejemplo.com").filter(p => p.campos.subject === "Recordatorio: confirma tu puesto en el Poker Night");
  const suelta = setInterval(() => { while (retenidos.length) retenidos.pop()(); }, 5);   // others approved in earlier tests get their reminders too: the fake must not hold them
  try {
    await barrerAsistencia(plazo - 7 * 3600e3); assert.equal(recuerdos().length, 0);          // not yet
    await barrerAsistencia(plazo - 5 * 3600e3); assert.equal(recuerdos().length, 1);          // 6 h before
    await barrerAsistencia(plazo - 4 * 3600e3); assert.equal(recuerdos().length, 1);          // not twice
    await barrerAsistencia(plazo - 1800e3); assert.equal(recuerdos().length, 2);              // 1 h before
  } finally { clearInterval(suelta); }
  assert.match(recuerdos()[0].campos.text, /^Hola Lalo:\n\nTodavía no confirmas tu puesto en el Platanus Poker Night 2026\./); assert.equal(claveDe(recuerdos()[0].campos.text), claveDe(aprobados("lalo@ejemplo.com")[0].campos.text));
  assert.equal((await fila("lalo@ejemplo.com")).recordatorios, "2");
  await barrerAsistencia(plazo + 1000); assert.equal((await fila("lalo@ejemplo.com")).asistencia, "vencido");
  const clave = claveDe(recuerdos()[0].campos.text);
  assert.match(await (await fetch(base + "/asistencia/" + clave)).text(), /El plazo para confirmar venció\./);
  await responder(clave, "si"); assert.equal((await fila("lalo@ejemplo.com")).asistencia, "vencido");       // too late from the link
  let html = await lista(); assert.match(html, /No confirmó a tiempo/); assert.match(html, /aria-label="Pedir confirmación otra vez: Lalo Paz"/);
  assert.equal((await accion("/admin/pedir-confirmacion", { id })).headers.get("location"), `/admin/simple?m=pedido&id=${id}`);
  const f = await fila("lalo@ejemplo.com"); assert.equal(f.asistencia, ""); assert.ok(Date.parse(f.confirmar_hasta) > Date.now()); assert.equal(recuerdos().length, 3);
  assert.equal(claveDe(recuerdos()[2].campos.text), clave);   // the same link works again
  await responder(clave, "si"); assert.equal((await fila("lalo@ejemplo.com")).asistencia, "confirmado");
});
test("el plazo: 24 horas, nunca después del mediodía del jueves; y aprobado después, hasta que empiece", () => {
  const h = 3600e3, mediodia = Date.parse("2026-12-17T12:00:00-03:00"), empieza = Date.parse("2026-12-17T18:30:00-03:00");
  assert.equal(plazoDesde(Date.parse("2026-12-15T10:00:00-03:00")), Date.parse("2026-12-16T10:00:00-03:00"));
  assert.equal(plazoDesde(Date.parse("2026-12-16T20:00:00-03:00")), mediodia); assert.equal(plazoDesde(mediodia + h), empieza);
  assert.equal(legible("2026-12-16T13:00:00Z"), "miércoles 16 de diciembre a las 10:00");
});
test("el admin nuevo: su página y sus archivos, y una API con las mismas reglas que los botones", async () => {
  assert.equal((await fetch(base + "/admin/api/datos")).status, 401);                      // signed out: the app goes to the sign-in page
  const pag = await (await fetch(base + "/admin", { headers: auth })).text();               // the built app, or the plain list when it was not built
  if (pag.includes('<div id="app"></div>')) {
    const js = pag.match(/src="(\/admin\/app\/assets\/[\w-]+\.js)"/)[1], r = await fetch(base + js);
    assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /javascript/); assert.match(r.headers.get("cache-control"), /immutable/);
    assert.match(await (await fetch(base + "/admin/login")).text(), /<link rel="stylesheet" href="\/admin\/app\/assets\/entrada-[\w-]+\.css">/);
  } else assert.match(pag, /Inscripciones Poker Night 2026/);
  assert.equal((await fetch(base + "/admin/app/assets/no-existe.js")).status, 404);
  assert.equal((await fetch(base + "/admin/app/assets/%2e%2e%2fserver.mjs", { redirect: "manual", headers: auth })).status, 303);   // only the built files, by name
  await quieto(); await inscribe({ nombre: "Vale Soto", correo: "vale@ejemplo.com" }); await quieto(); const id = await idDe("vale@ejemplo.com");
  const datos = async () => (await fetch(base + "/admin/api/datos", { headers: auth })).json();
  let d = await datos(); assert.equal(d.yo, "admin@platan.us"); assert.equal(d.puestos, 24); assert.equal(d.correos, true);
  assert.deepEqual(Object.keys(d.filas.find(f => f.id === id)).sort(), ["admision", "admision_detalle", "admision_fecha", "alimentacion", "asistencia", "asistencia_fecha", "aviso", "aviso_detalle", "confirmar_hasta", "correo", "creado", "eliminado", "eliminado_por", "enlace", "estado", "estado_fecha", "estado_por", "id", "linkedin", "llego", "llego_por", "nivel", "nombre", "origen", "recordatorios", "rol", "rut", "x"]);
  const api = (accion, ids, extra = { origin: base }) => fetch(base + "/admin/api/accion", { method: "POST", headers: { "content-type": "application/json", ...auth, ...extra }, body: JSON.stringify({ accion, ids }) });
  assert.equal((await api("aprobar", [id], { origin: "https://otro.ejemplo" })).status, 403);
  assert.equal((await api("aprobar", [id], {})).status, 403);                               // a call that does not say where it comes from
  assert.equal((await fetch(base + "/admin/api/accion", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: base, ...auth }, body: "accion=aprobar&ids=" + id })).status, 415);
  assert.equal((await api("borrar-todo", [id])).status, 400); assert.equal((await api("aprobar", [id, id])).status, 400); assert.equal((await api("aprobar", [])).status, 400);
  let r = await (await api("aprobar", [id])).json();
  assert.deepEqual(r.aviso, { texto: "Aprobaste a Vale Soto. El correo de aprobado no sale hasta que lo envíes." });
  assert.equal(r.datos.filas.find(f => f.id === id).estado, "aprobado"); assert.equal((await fila("vale@ejemplo.com")).estado_por, "admin@platan.us");
  assert.equal((await (await api("aprobar", [id])).json()).aviso.mal, true);               // already a step further
  r = await (await api("enviar-aprobado", [id])).json(); assert.equal(r.aviso.texto, "Enviando el correo de aprobado a Vale Soto.");
  await hasta(async () => (await fila("vale@ejemplo.com")).admision === "enviado");
  const texto = JSON.stringify(await datos()), v = JSON.parse(texto).filas.find(f => f.id === id);
  assert.equal(v.enlace, true); assert.ok(Date.parse(v.confirmar_hasta) > Date.now());
  assert.ok(!texto.includes(claveDe(aprobados("vale@ejemplo.com")[0].campos.text)));       // the person's link never reaches the admin
  assert.equal((await (await api("eliminar", [id])).json()).datos.filas.find(f => f.id === id).eliminado !== "", true);
  assert.equal((await (await api("restaurar", [id])).json()).aviso.texto, "Vale Soto vuelve a la lista.");
});
test("la invitación de calendario: el archivo, y un correo al confirmar, una sola vez; la página también la ofrece", async () => {
  const { ics, google, EVENTO } = await import("./calendario.mjs");
  const t = ics({ id: 7, url: "https://poker.platan.us/asistencia/abc", ahora: new Date("2026-12-16T18:00:00Z") }), lineas = t.split("\r\n");
  assert.ok(t.endsWith("END:VCALENDAR\r\n")); assert.ok(lineas.every(l => Buffer.byteLength(l) <= 75 && !/[\r\n]/.test(l)));
  const sin = t.replace(/\r\n /g, "");                         // unfolded
  for (const l of ["UID:poker-night-2026-7@poker.platan.us", "DTSTAMP:20261216T180000Z", "DTSTART:20261217T213000Z", "DTEND:20261218T030000Z", "SUMMARY:Platanus Poker Night 2026",
    "LOCATION:Platanus HQ\\, Soria 667\\, Las Condes\\, Santiago", "URL:https://poker.platan.us/asistencia/abc", "METHOD:PUBLISH", "TRIGGER:-PT2H"]) assert.ok(sin.split("\r\n").includes(l), l);
  assert.match(sin, /^DESCRIPTION:El buy-in es de \$25\.000 y se paga al llegar\..*\\n.*https:\/\/poker\.platan\.us\/asistencia\/abc\?r=no$/m);
  const g = new URL(google("https://poker.platan.us/asistencia/abc")); assert.equal(g.searchParams.get("dates"), `${EVENTO.inicio}/${EVENTO.fin}`); assert.equal(g.searchParams.get("text"), "Platanus Poker Night 2026");
  // the whole way: approved, the email, the page, then "Confirmo que voy"
  await quieto(); await inscribe({ nombre: "Cata Lagos", correo: "calendario@ejemplo.com" }); await quieto(); const id = await idDe("calendario@ejemplo.com");
  await accion("/admin/aprobar", { id }); await accion("/admin/enviar-aprobado", { id }); await hasta(async () => (await fila("calendario@ejemplo.com")).admision === "enviado");
  const clave = claveDe(aprobados("calendario@ejemplo.com")[0].campos.text), invitaciones = () => hacia("calendario@ejemplo.com").filter(p => p.campos.subject === "Confirmado: Poker Night, jueves 17 a las 18:30");
  const r = await fetch(base + `/asistencia/${clave}/platanus-poker-night.ics`);
  assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /^text\/calendar/); assert.match(r.headers.get("content-disposition"), /filename="platanus-poker-night\.ics"/);
  assert.match(await r.text(), new RegExp(`UID:poker-night-2026-${id}@poker\\.platan\\.us`));
  assert.equal((await fetch(base + `/asistencia/${"x".repeat(24)}/platanus-poker-night.ics`)).status, 404);
  assert.equal(invitaciones().length, 0);                      // opening the page or the file sends nothing
  await responder(clave, "si"); await hasta(() => invitaciones().length === 1);
  const inv = invitaciones()[0];
  assert.match(inv.tipo, /^multipart\/form-data/); assert.equal(inv.adjuntos.length, 1); assert.equal(inv.adjuntos[0].campo, "attachment"); assert.equal(inv.adjuntos[0].nombre, "platanus-poker-night.ics");
  assert.match(inv.adjuntos[0].tipo, /^text\/calendar/); assert.match(inv.adjuntos[0].texto, new RegExp(`UID:poker-night-2026-${id}@poker\\.platan\\.us`)); assert.match(inv.adjuntos[0].texto.replace(/\r\n /g, ""), new RegExp(`/asistencia/${clave}\\?r=no`));
  assert.match(inv.campos.text, /^Hola Cata:\n\nListo, te esperamos el jueves\./); assert.match(inv.campos.text, /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/); assert.match(inv.campos.text, new RegExp(`No podré ir: .*/asistencia/${clave}\\?r=no`));
  assert.match(await (await fetch(base + "/asistencia/" + clave)).text(), new RegExp(`Agrégalo a tu calendario: .*href="/asistencia/${clave}/platanus-poker-night\\.ics"`));
  await responder(clave, "si"); await new Promise(r => setTimeout(r, 150)); assert.equal(invitaciones().length, 1);   // once
});

test("reloj: se lee sin sesión; solo un admin lo cambia, desde el mismo sitio", async () => {
  const r = await fetch(base + "/api/reloj");
  assert.equal(r.status, 200); assert.equal(r.headers.get("cache-control"), "no-store");
  const e = await r.json();
  assert.equal(e.niveles.length, 22); assert.equal(e.i, 0); assert.equal(e.corre, false); assert.ok(Math.abs(e.ahora - Date.now()) < 5000);
  assert.equal((await fetch(base + "/api/reloj", { method: "POST" })).status, 405);
  const accion = (b, h = {}) => fetch(base + "/admin/api/reloj", { method: "POST", headers: { "content-type": "application/json", origin: base, ...h }, body: JSON.stringify(b) });
  assert.equal((await fetch(base + "/admin/api/reloj", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: '{"accion":"iniciar"}' })).status, 401);
  assert.equal((await accion({ accion: "iniciar" }, { ...auth, origin: "https://otro.example" })).status, 403);
  assert.equal((await fetch(base + "/admin/reloj", { redirect: "manual" })).status, 303);
  assert.match(await (await fetch(base + "/admin/reloj", { headers: auth })).text(), /Reloj de ciegas/);
  const ok = await accion({ accion: "iniciar" }, auth); assert.equal(ok.status, 200);
  assert.equal((await ok.json()).corre, true);
  assert.equal((await (await fetch(base + "/api/reloj")).json()).corre, true);    // the screen sees it
  const s = await (await accion({ accion: "siguiente" }, auth)).json(); assert.equal(s.i, 1);
  const malo = await accion({ accion: "nivel", n: 2, nivel: { chica: 1, grande: "x", minutos: 20 } }, auth);
  assert.equal(malo.status, 422); assert.match((await malo.json()).error, /Revisa/);
  await accion({ accion: "pausar" }, auth); await accion({ accion: "ir", n: 0 }, auth);
  const fin = await (await fetch(base + "/api/reloj")).json(); assert.equal(fin.i, 0); assert.equal(fin.corre, false);
});

test("entradas y recompras: solo un admin, desde el mismo sitio; la pantalla recibe cuentas y, por 15 s, nombre de pila e inicial", async () => {
  const fichas = (b, h = {}) => fetch(base + "/admin/api/fichas", { method: "POST", headers: { "content-type": "application/json", origin: base, ...auth, ...h }, body: JSON.stringify(b) });
  const vista = async () => (await fetch(base + "/admin/api/fichas", { headers: auth })).json();
  assert.equal((await fetch(base + "/admin/api/fichas")).status, 401);
  assert.equal((await fetch(base + "/admin/api/fichas", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: "{}" })).status, 401);
  assert.equal((await fichas({ accion: "agregar", nombre: "Nadie" }, { origin: "https://otro.example" })).status, 403);
  assert.equal((await fetch(base + "/admin/api/fichas", { method: "POST", headers: { origin: base, ...auth }, body: "accion=agregar" })).status, 415);
  await quieto(); await inscribe({ nombre: "Rosa Fichas Mora", correo: "fichas@ejemplo.com" }); await quieto();
  const id = await idDe("fichas@ejemplo.com"), k = "i" + id;
  assert.ok(!(await vista()).jugadores.some(j => j.id === k));                  // not approved yet: not on the list
  assert.equal((await fichas({ accion: "entrada", jugador: k, valor: true })).status, 422);
  await accion("/admin/aprobar", { id });
  const v0 = await vista(), rosa = v0.jugadores.find(j => j.id === k);
  assert.deepEqual([rosa.nombre, rosa.entrada, rosa.recompras, rosa.fuera], ["Rosa Fichas Mora", false, 0, false]);
  assert.equal(v0.precio, 25000); assert.deepEqual(v0.desglose, []); assert.equal(v0.cuentas.entradas, 0);
  assert.equal((await (await fetch(base + "/api/reloj")).json()).mesa, undefined);   // nobody paid: nothing on the screen
  assert.equal((await (await fetch(base + "/api/reloj")).json()).fichas, undefined);  // no chips written yet: no chip sheet
  let r = await fichas({ accion: "entrada", jugador: k, valor: true }); assert.equal(r.status, 200);
  assert.deepEqual((await (await fetch(base + "/api/reloj")).json()).anuncio, { id: 1, tipo: "entrada", texto: "Rosa F. se suma con 25" });   // the confetti line: first name and an initial
  let v = await r.json(); assert.equal(v.cuentas.entradas, 1); assert.equal(v.cuentas.pozo, 25000); assert.equal(v.historial[0].texto, "Rosa Fichas Mora pagó la entrada"); assert.equal(v.historial[0].quien, "admin@platan.us");
  v = await (await fichas({ accion: "agregar", nombre: "Tomás de la Puerta" })).json();
  const tomas = v.jugadores.find(j => j.manual); assert.equal(tomas.nombre, "Tomás de la Puerta");
  await fichas({ accion: "entrada", jugador: tomas.id, valor: true }); await fichas({ accion: "recompra", jugador: k, delta: 1 });
  assert.equal((await (await fetch(base + "/api/reloj")).json()).anuncio.texto, "Rosa F. recompra con 25");
  const otra = await fichas({ accion: "recompra", jugador: k, delta: 1 }); assert.equal(otra.status, 422);
  const malo = await otra.json(); assert.match(malo.error, /ya hizo su recompra/); assert.ok(Array.isArray(malo.jugadores));   // with the view, so the panel shows the truth
  await fichas({ accion: "addon", jugador: k, delta: 1 });
  assert.equal((await (await fetch(base + "/api/reloj")).json()).anuncio.texto, "Rosa F. hace addon con 25");
  v = await vista(); assert.equal(v.maxAddons, 1); assert.equal(v.cuentas.addons, 1); assert.equal(v.jugadores.find(j => j.id === k).addons, 1);
  await fichas({ accion: "addon", jugador: k, delta: -1 });
  await fichas({ accion: "ajustes", desglose: [{ valor: 25, cantidad: 8, color: "blanca" }, { valor: 100, cantidad: 8 }] });
  await fichas({ accion: "fuera", jugador: tomas.id, valor: true });
  v = await vista();
  assert.deepEqual([v.cuentas.entradas, v.cuentas.recompras, v.cuentas.pozo, v.cuentas.porEntrada, v.cuentas.vivos, v.cuentas.promedio], [2, 1, 75000, 1000, 1, 3000]);
  const pantalla = await fetch(base + "/api/reloj"), texto = await pantalla.clone().text();
  assert.deepEqual((await pantalla.json()).mesa, { vivos: 1, entradas: 2, recompras: 1, addons: 0, pozo: 75000, promedio: 3000 });
  assert.doesNotMatch(texto, /Fichas Mora|de la Puerta|fichas@/);   // never a full name or an address: only the confetti line's first name and initial
  await fichas({ accion: "ajustes", mostrar: false });
  const oculto = await (await fetch(base + "/api/reloj")).json();
  assert.equal(oculto.mesa, undefined);
  assert.deepEqual(oculto.fichas, [{ valor: 25, cantidad: 8, color: "blanca" }, { valor: 100, cantidad: 8, color: "" }]);   // the chip values stay: no secret
  await accion("/admin/eliminar", { id });                                     // taken off the sign-ups after paying: still counted, still listed
  v = await vista(); assert.equal(v.cuentas.entradas, 2); assert.ok(v.jugadores.find(j => j.id === k).fueraDeLista);
  await accion("/admin/restaurar", { id });
});

test("la puerta: marcar quién llegó, agregar a quien se coló, y cuentas públicas sin nombres", async () => {
  const api = (accion, ids) => fetch(base + "/admin/api/accion", { method: "POST", headers: { "content-type": "application/json", origin: base, ...auth }, body: JSON.stringify({ accion, ids }) });
  const agregar = (b, h = {}) => fetch(base + "/admin/api/agregar", { method: "POST", headers: { "content-type": "application/json", origin: base, ...auth, ...h }, body: JSON.stringify(b) });
  const llegada = async () => (await fetch(base + "/api/llegada")).json();
  const r0 = await fetch(base + "/api/llegada");
  assert.equal(r0.status, 200); assert.equal(r0.headers.get("access-control-allow-origin"), "*"); assert.equal(r0.headers.get("cache-control"), "no-store");
  const c0 = await r0.json(); assert.deepEqual(Object.keys(c0).sort(), ["ahora", "colados", "confirmados", "faltan", "llegaron"]);
  assert.equal((await fetch(base + "/api/llegada", { method: "POST" })).status, 405);
  await quieto(); await inscribe({ nombre: "Tomás Puerta", correo: "puerta@ejemplo.com" }); await quieto(); const id = await idDe("puerta@ejemplo.com");
  assert.equal((await (await api("llego", [id])).json()).aviso.mal, true);                   // not approved: nothing to mark
  await api("aprobar", [id]);
  let r = await (await api("llego", [id])).json(), f = r.datos.filas.find(x => x.id === id);
  assert.equal(r.aviso.texto, "Tomás Puerta llegó."); assert.ok(Date.parse(f.llego)); assert.equal(f.llego_por, "admin@platan.us");
  assert.equal((await llegada()).llegaron, c0.llegaron + 1);
  assert.equal((await (await api("llego", [id])).json()).aviso.mal, true);                   // marked twice: the first time stays
  r = await (await api("no-llego", [id])).json(); assert.equal(r.datos.filas.find(x => x.id === id).llego, "");
  assert.equal((await llegada()).llegaron, c0.llegaron);
  assert.equal((await fetch(base + "/admin/api/agregar", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: "{}" })).status, 401);
  assert.equal((await agregar({ nombre: "Nadie" }, { origin: "https://otro.example" })).status, 403);
  assert.equal((await agregar({ nombre: "X" })).status, 422);
  assert.match((await (await agregar({ nombre: "Ana Colada", rut: "12.345.678-9" })).json()).error, /RUT/);
  r = await (await agregar({ nombre: "Ana Colada", rut: "123456785", correo: "Colada@Ejemplo.com" })).json();
  assert.equal(r.aviso.texto, "Agregaste a Ana Colada. Quedó como que llegó.");
  const a = r.datos.filas.find(x => x.id === r.id);
  assert.deepEqual([a.estado, a.origen, a.rut, a.correo, a.estado_por, !!a.llego, a.aviso, a.admision], ["aprobado", "puerta", "12.345.678-5", "colada@ejemplo.com", "admin@platan.us", true, "puerta", "puerta"]);
  assert.equal((await agregar({ nombre: "Ana Otra Vez", rut: "12345678-5" })).status, 409);    // the same RUT
  assert.equal((await agregar({ nombre: "Tomás Otra Vez", correo: "puerta@ejemplo.com" })).status, 409);   // an address already approved
  const c = await llegada(); assert.equal(c.llegaron, c0.llegaron + 1); assert.equal(c.colados, c0.colados + 1); assert.ok(!JSON.stringify(c).includes("Ana"));
  await barrer(); await barrerAdmision(); await barrerAsistencia();                          // no sweep writes to a walk-in
  assert.ok(!pedidos.some(p => p.campos.to === "colada@ejemplo.com"));
  assert.match(await (await fetch(base + "/admin.csv", { headers: auth })).text(), /Ana Colada.*,puerta,12\.345\.678-5,/);
});
