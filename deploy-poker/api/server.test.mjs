// node --test api/   (in-memory database, random port)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { servidor, validar, creaAdmin } = await import("./server.mjs");
let base;
before(() => new Promise(r => servidor.listen(0, () => { base = `http://127.0.0.1:${servidor.address().port}`; r(); })));
after(() => servidor.close());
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
