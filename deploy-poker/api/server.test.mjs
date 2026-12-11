// node --test api/   (in-memory database, random port)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:"; process.env.ADMIN_TOKEN = "clave-de-prueba";
const { servidor, validar } = await import("./server.mjs");
let base;
before(() => new Promise(r => servidor.listen(0, () => { base = `http://127.0.0.1:${servidor.address().port}`; r(); })));
after(() => servidor.close());
const post = (b, h = {}) => fetch(base + "/api/inscripciones", { method: "POST", headers: { "content-type": "application/json", ...h }, body: typeof b === "string" ? b : JSON.stringify(b) });
const auth = { authorization: "Basic " + Buffer.from("x:clave-de-prueba").toString("base64") };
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
  assert.equal((await fetch(base + "/admin")).status, 401);
  assert.equal((await fetch(base + "/admin", { headers: { authorization: "Basic " + Buffer.from("x:mala").toString("base64") } })).status, 401);
  const html = await (await fetch(base + "/admin", { headers: auth })).text();
  assert.match(html, /Ana Pérez/); assert.match(html, /1 persona\./);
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
