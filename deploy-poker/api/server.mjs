// Sign-ups for Platanus Poker Night. No dependencies: Node's own http, sqlite and fetch.
// This file is the service; correo.mjs writes the confirmation email (the designs are in correos/) and envio.mjs hands it to Mailgun.
//   POST /api/inscripciones   the form on the page (JSON). It answers first; the confirmation email goes out afterwards and its outcome is kept on the row.
//   GET  /api/health          for the container health check
//   GET  /admin, /admin.csv   the list, for signed-in admins
//   GET|POST /admin/login, POST /admin/logout   email + password, the way forum.platan.us/admin does it:
//                             scrypt password hashes, sessions in the database, an HttpOnly cookie holding a token whose hash is stored.
// Admins are made from the command line (inside the container: docker exec poker-api node server.mjs admin:create correo@platan.us):
//   node server.mjs admin:create <correo> [contraseña]   creates the admin or resets the password, and prints it
//   node server.mjs admin:list | admin:delete <correo>
// The confirmation email, from the same command line:
//   node server.mjs correo:probar <destino>      sends it with made-up data to one address, to see it in a real inbox
//   node server.mjs correo:anteriores            counts the people who signed up while no email was going out (rows marked `anterior`); sends nothing
//   node server.mjs correo:anteriores enviar     sends it to them, one per address. Nothing else ever writes to them: not the start, not the retries.
// Env: PORT (8145), DB_PATH (./data/inscripciones.db), CORS_ORIGIN (local development only), INSECURE_COOKIE=1 (local http only),
//      MAILGUN_SMTP_USER, MAILGUN_SMTP_PASS, MAIL_FROM (the way hack and forum send; without any of the three no email is sent and the rest
//      works the same), MAILGUN_SMTP_HOST, MAILGUN_SMTP_PORT, MAILGUN_SMTP_SECURE, or the HTTP API's MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_BASE_URL
//      (see envio.mjs), MAIL_REPLY_TO and MAIL_BCC (optional), CORREO_DISENO (noche | hoja | texto; default noche).
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { timingSafeEqual, scryptSync, randomBytes, createHash } from "node:crypto";
import { cargaDiseno, MUESTRA } from "./correo.mjs";
import { configuracion, enviar, enviable } from "./envio.mjs";

const PORT = +(process.env.PORT || 8145), DB_PATH = process.env.DB_PATH || "./data/inscripciones.db";
const CORS = process.env.CORS_ORIGIN || "", SEGURA = process.env.INSECURE_COOKIE ? "" : " Secure;";
const NIVELES = ["nunca jugué", "beginner", "medium", "pro"], ROLES = ["inversor", "founder", "hacker"];

if (DB_PATH !== ":memory:") mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`PRAGMA busy_timeout = 4000;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS inscripciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creado TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  nombre TEXT NOT NULL, correo TEXT NOT NULL DEFAULT '', linkedin TEXT NOT NULL DEFAULT '', x TEXT NOT NULL DEFAULT '',
  nivel TEXT NOT NULL, rol TEXT NOT NULL DEFAULT '', alimentacion TEXT NOT NULL DEFAULT '',
  aviso TEXT NOT NULL DEFAULT 'anterior', aviso_fecha TEXT NOT NULL DEFAULT '', aviso_detalle TEXT NOT NULL DEFAULT '', aviso_intentos INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT NOT NULL UNIQUE COLLATE NOCASE, clave TEXT NOT NULL, creado TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')));
CREATE TABLE IF NOT EXISTS sesiones (token TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE, vence INTEGER NOT NULL);
PRAGMA foreign_keys = ON;`);
// Databases made before a field existed get it here. The confirmation email's state is in `aviso`: '' pending · enviado · error · repetido · anterior.
// Its default is 'anterior' on purpose: adding the column marks every row that was already there, in the same step, as someone who signed up before the emails,
// and those are never sent on their own (only `correo:anteriores enviar` does it). A row is pending only when the sign-up below says so.
const columnas = db.prepare("PRAGMA table_info(inscripciones)").all().map(c => c.name);
for (const [c, tipo] of [["correo", "TEXT NOT NULL DEFAULT ''"], ["aviso", "TEXT NOT NULL DEFAULT 'anterior'"], ["aviso_fecha", "TEXT NOT NULL DEFAULT ''"], ["aviso_detalle", "TEXT NOT NULL DEFAULT ''"], ["aviso_intentos", "INTEGER NOT NULL DEFAULT 0"]])
  if (!columnas.includes(c)) db.exec(`ALTER TABLE inscripciones ADD COLUMN ${c} ${tipo}`);
const insertar = db.prepare("INSERT INTO inscripciones (nombre, correo, linkedin, x, nivel, rol, alimentacion, aviso) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
const todas = db.prepare("SELECT * FROM inscripciones ORDER BY id");

const limpio = (v, max) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
export function validar(b) {                                   // → { datos } or { error }
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "Datos inválidos." };
  const nombre = limpio(b.nombre, 120), nivel = limpio(b.nivel, 20), correo = limpio(b.correo, 200).toLowerCase();
  if (nombre.length < 2) return { error: "Falta tu nombre." };
  if (!correo) return { error: "Falta tu correo." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { error: "Revisa tu correo." };
  if (!NIVELES.includes(nivel)) return { error: "Marca tu nivel de poker." };
  const rol = (Array.isArray(b.rol) ? b.rol : []).filter(r => ROLES.includes(r));
  return { datos: { nombre, correo, linkedin: limpio(b.linkedin, 200), x: limpio(b.x, 60).replace(/^@+/, ""), nivel, rol: [...new Set(rol)].join(", "), alimentacion: limpio(b.alimentacion, 200) } };
}

// at most 5 sign-ups per address every 10 minutes
const golpes = new Map();
function frena(ip) {
  const ahora = Date.now(), lista = (golpes.get(ip) || []).filter(t => ahora - t < 600e3);
  if (lista.length >= 5) { golpes.set(ip, lista); return true; }
  lista.push(ahora); golpes.set(ip, lista);
  if (golpes.size > 5000) for (const [k, v] of golpes) if (!v.some(t => ahora - t < 600e3)) golpes.delete(k);
  return false;
}
const ipDe = req => (req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?");
const cuerpo = req => new Promise((ok, mal) => {
  let n = 0; const partes = [];
  req.on("data", c => { n += c.length; if (n > 8192) mal(new Error("grande")); else partes.push(c); });   // past the limit the rest is read and dropped
  req.on("end", () => ok(Buffer.concat(partes).toString("utf8"))); req.on("error", mal);
});
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const csv = s => { s = String(s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };   // no spreadsheet formulas

// ---- admins: scrypt passwords, sessions kept as the hash of a random token that only the browser's cookie holds
const GALLETA = "poker_admin", DIAS = 14;
export function cifra(clave) { const sal = randomBytes(16); return `scrypt$${sal.toString("base64")}$${scryptSync(clave, sal, 64, { N: 16384, r: 8, p: 1 }).toString("base64")}`; }
function coincide(clave, guardada) {
  const [tipo, sal, llave] = String(guardada).split("$"); if (tipo !== "scrypt" || !sal || !llave) return false;
  const quiero = Buffer.from(llave, "base64"); return timingSafeEqual(quiero, scryptSync(clave, Buffer.from(sal, "base64"), quiero.length, { N: 16384, r: 8, p: 1 }));
}
const sha = t => createHash("sha256").update(t).digest("hex"), FALSA = cifra("x");
export function creaAdmin(correo, clave) {                    // → the password (a random one when none is given)
  clave = clave || randomBytes(9).toString("base64url");
  db.prepare("INSERT INTO admins (correo, clave) VALUES (?, ?) ON CONFLICT(correo) DO UPDATE SET clave = excluded.clave").run(correo.trim(), cifra(clave));
  db.prepare("DELETE FROM sesiones WHERE admin_id = (SELECT id FROM admins WHERE correo = ?)").run(correo.trim());   // a new password signs the old sessions out
  return clave;
}
function entra(correo, clave) {                               // → session token or null
  const a = db.prepare("SELECT id, clave FROM admins WHERE correo = ?").get(correo);
  if (!(a ? coincide(clave, a.clave) : (coincide(clave, FALSA), false))) return null;   // same work when the email is unknown, so timing does not tell which emails are admins
  const token = randomBytes(32).toString("base64url"), ahora = Date.now();
  db.prepare("INSERT INTO sesiones (token, admin_id, vence) VALUES (?, ?, ?)").run(sha(token), a.id, ahora + DIAS * 864e5);
  db.prepare("DELETE FROM sesiones WHERE vence < ?").run(ahora);
  return token;
}
const galleta = req => { const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + GALLETA + "=([^;]+)")); return m ? decodeURIComponent(m[1]) : ""; };
const pon = (token, edad) => `${GALLETA}=${encodeURIComponent(token)}; Path=/admin; HttpOnly;${SEGURA} SameSite=Lax; Max-Age=${edad}`;
function admin(req) { const t = galleta(req); return t ? db.prepare("SELECT a.id, a.correo FROM sesiones s JOIN admins a ON a.id = s.admin_id WHERE s.token = ? AND s.vence > ?").get(sha(t), Date.now()) || null : null; }
const intentos = new Map();                                    // at most 10 sign-in attempts per address every 15 minutes
function frenaEntrada(ip) { const ahora = Date.now(), l = (intentos.get(ip) || []).filter(t => ahora - t < 900e3); l.push(ahora); intentos.set(ip, l); return l.length > 10; }
const MARCA = `<img src="/logo.svg" alt="Platanus" height="26">`;
const hoja = (titulo, cuerpoHtml) => `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title><link rel="icon" href="/favicon.svg">
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#0a0a0a;color:#fff;font:15px/1.45 "Ubuntu",system-ui,sans-serif}a{color:#FFEC40}h1{font-size:24px;line-height:1.15;margin:0}
.entrar{min-height:100vh;display:grid;place-items:center;padding:24px}.entrar form{width:min(360px,100%);display:grid;gap:14px}.marca{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px;margin-bottom:6px}
.entrar p{margin:0;color:#b9b9b9}label{display:grid;gap:6px;font-weight:700;font-size:13px}input{height:48px;padding:0 14px;border:0;font-weight:400;border-radius:10px;background:#1c1c1c;color:#fff;font:inherit;font-size:16px}input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid #FFEC40;outline-offset:2px}
button{height:48px;padding:0 20px;border:0;border-radius:10px;background:#FFEC40;color:#0a0a0a;font:inherit;font-weight:700;cursor:pointer}button:hover{background:#fff27a}.error{color:#ff8a7a !important;font-weight:700}
.panel{padding:28px clamp(16px,4vw,56px) 56px}.arriba{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 24px;margin-bottom:28px}.arriba form{display:flex;align-items:center;gap:14px}.arriba span{color:#b9b9b9}.suave{height:36px;padding:0 14px;background:#1c1c1c;color:#fff}.suave:hover{background:#2a2a2a}
.cuenta{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 20px;margin:0 0 22px}.cuenta p{margin:0;color:#b9b9b9}.tabla{overflow-x:auto}table{border-collapse:collapse;min-width:100%}th,td{text-align:left;padding:9px 22px 9px 0;vertical-align:top;white-space:nowrap}th{color:#FFEC40;font-weight:700;font-size:13px}td.n{font-weight:700}td.f{color:#b9b9b9}.vacio{color:#b9b9b9}</style>${cuerpoHtml}</html>`;
const paginaEntrar = (error = "", correo = "") => hoja("Entrar · Poker Night", `<main class="entrar"><form method="post" action="/admin/login">
<div class="marca">${MARCA}</div><h1>Inscripciones Poker Night</h1><p${error ? ' class="error" role="alert"' : ""}>${error ? esc(error) : "Entra con tu correo de admin."}</p>
<label>Correo<input name="correo" type="email" autocomplete="username" required autofocus value="${esc(correo)}"></label>
<label>Contraseña<input name="clave" type="password" autocomplete="current-password" required></label>
<button type="submit">Entrar</button></form></main>`);
const COLS = [["creado", "Fecha"], ["nombre", "Nombre"], ["correo", "Correo"], ["linkedin", "LinkedIn"], ["x", "X"], ["nivel", "Nivel"], ["rol", "Soy"], ["alimentacion", "Alimentación"], ["aviso", "Confirmación"]];
const AVISOS = { "": "Pendiente", enviado: "Enviado", error: "Error", repetido: "Ya enviado (repetido)", anterior: "No enviado (anterior)" };   // what the organisers read in the last column
const fecha = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" });
const enlace = (c, v, f) => { if (c === "aviso") return esc(AVISOS[v] ?? v) + (v === "error" && f.aviso_detalle ? ": " + esc(f.aviso_detalle) : ""); if (!v) return ""; const t = esc(v); if (c === "correo") return `<a href="mailto:${t}">${t}</a>`; if (c === "x") return `<a href="https://x.com/${encodeURIComponent(v)}" rel="noreferrer">@${t}</a>`; if (c === "linkedin") { const u = /^https?:\/\//i.test(v) ? v : "https://" + v.replace(/^\/+/, ""); return /^https?:\/\/([\w-]+\.)*linkedin\.com(\/|$)/i.test(u) ? `<a href="${esc(u)}" rel="noreferrer">${t}</a>` : t; } if (c === "creado") { const d = new Date(v); return isNaN(d) ? t : esc(fecha.format(d)); } return t; };
const paginaLista = (quien, filas) => hoja("Inscripciones · Poker Night", `<main class="panel"><header class="arriba"><div class="marca" style="margin:0">${MARCA}</div>
<form method="post" action="/admin/logout"><span>${esc(quien.correo)}</span><button type="submit" class="suave">Salir</button></form></header>
<div class="cuenta"><h1>Inscripciones Poker Night 2026</h1><p>${filas.length} ${filas.length === 1 ? "persona" : "personas"}</p>${filas.length ? '<a href="/admin.csv">Descargar CSV</a>' : ""}</div>
${filas.length ? `<div class="tabla"><table><thead><tr>${COLS.map(([, t]) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${filas.map(f => `<tr>${COLS.map(([c]) => `<td${c === "nombre" ? ' class="n"' : c === "creado" ? ' class="f"' : ""}>${enlace(c, f[c], f)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : '<p class="vacio">Todavía no hay inscripciones.</p>'}</main>`);

// ---- the confirmation email. Only a sign-up that arrives while sending is on makes a pending row (aviso = ''), and only pending rows are sent on their own:
// once right after the answer, and again by barrer() when Mailgun failed or a restart left them halfway. One email per address: a second sign-up with an
// address that has its email, or is getting it, is `repetido`, so the form cannot be used to fill someone's inbox.
const ENVIO = configuracion(), DISENO = cargaDiseno();         // DISENO is a promise that never rejects: a broken design becomes the plain one
const INTENTOS = 4, ESPERAS = [60e3, 300e3, 1200e3], PAUSA = 400;   // a try right after the sign-up, then 1, 5 and 20 minutes later; after the fourth the row stays in `error`. PAUSA: between two messages of correo:anteriores
const ya = () => new Date().toISOString().slice(0, 19) + "Z";  // same shape as `creado`
const enCamino = db.prepare("SELECT 1 FROM inscripciones WHERE correo = ? AND aviso IN ('', 'enviado') LIMIT 1"), yaEnviado = db.prepare("SELECT 1 FROM inscripciones WHERE correo = ? AND aviso = 'enviado' LIMIT 1");
const pendientes = db.prepare("SELECT * FROM inscripciones WHERE aviso = '' ORDER BY id");   // never `anterior`: those wait for the command
const toma = db.prepare("UPDATE inscripciones SET aviso_intentos = aviso_intentos + 1, aviso_fecha = ? WHERE id = ? AND aviso = '' AND aviso_intentos = ?");
const cierra = db.prepare("UPDATE inscripciones SET aviso = ?, aviso_fecha = ?, aviso_detalle = ? WHERE id = ?"), anota = db.prepare("UPDATE inscripciones SET aviso_detalle = ? WHERE id = ?");
const mensaje = async f => ({ para: f.correo, ...(await DISENO).correoRegistro({ nombre: f.nombre, correo: f.correo, linkedin: f.linkedin, x: f.x, nivel: f.nivel, rol: f.rol, alimentacion: f.alimentacion }, { responder: !!ENVIO.responder }) });
async function avisa(f) {                                      // one try for one pending row; whatever happens is written on the row
  if (yaEnviado.get(f.correo)) return cierra.run("repetido", ya(), "esa dirección ya tiene su correo", f.id);
  if (f.aviso_intentos >= INTENTOS) return cierra.run("error", ya(), f.aviso_detalle || "sin respuesta", f.id);   // the process died during its last try
  if (!toma.run(ya(), f.id, f.aviso_intentos).changes) return;   // counted before sending: a try that dies halfway still counts, and the same try is never taken twice
  const r = await enviar(await mensaje(f), ENVIO), n = f.aviso_intentos + 1;
  if (r.ok) cierra.run("enviado", ya(), r.id, f.id);
  else if (!r.reintentar || n >= INTENTOS) cierra.run("error", ya(), r.error, f.id);
  else anota.run(r.error, f.id);                               // still pending: barrer() tries again once ESPERAS[n - 1] has passed
  console.log(`aviso ${f.id}: ${r.ok ? "enviado " + r.id : `intento ${n} de ${INTENTOS}, ${r.reintentar && n < INTENTOS ? "se reintenta" : "queda en error"}: ${r.error}`}`);   // the row's number, not the address
}
let barriendo = false;
export async function barrer(ahora = Date.now()) {            // → how many rows it tried. `ahora` is a parameter so the tests can move the clock.
  if (!ENVIO.activo || barriendo) return 0; barriendo = true; let n = 0;
  try { for (const f of pendientes.all()) if (!f.aviso_intentos || !(ahora - Date.parse(f.aviso_fecha) < ESPERAS[Math.min(f.aviso_intentos, ESPERAS.length) - 1])) { await avisa(f).catch(e => console.error("aviso", f.id, e)); n++; } }   // one row that breaks does not stop the rest
  finally { barriendo = false; }
  return n;
}
async function anteriores(mandar) {                           // correo:anteriores [enviar]: the people from before the emails, one per address, only when someone asks
  const filas = db.prepare("SELECT * FROM inscripciones WHERE aviso = 'anterior' ORDER BY id").all(), una = new Map();
  for (const f of filas) if (!una.has(f.correo)) una.set(f.correo, f);   // the earliest sign-up of each address
  const lista = [...una.values()].filter(f => enviable(f.correo) && !enCamino.get(f.correo));   // not the ones who signed up again later and have it
  if (!mandar) return console.log(`${lista.length} ${lista.length === 1 ? "dirección recibiría" : "direcciones recibirían"} la confirmación (${filas.length} ${filas.length === 1 ? "inscripción anterior" : "inscripciones anteriores"}). No se envió nada.\nPara enviar: node server.mjs correo:anteriores enviar`);
  if (!ENVIO.activo) { process.exitCode = 1; return console.log(`Correos apagados: falta ${ENVIO.faltan.join(", ")}. No se envió nada.`); }
  let bien = 0, mal = 0, seguidas = 0;
  for (const f of lista) {
    if (bien + mal) await new Promise(r => setTimeout(r, PAUSA));
    const r = await enviar(await mensaje(f), ENVIO);
    if (r.ok) { cierra.run("enviado", ya(), r.id, f.id); bien++; seguidas = 0; continue; }
    db.prepare("UPDATE inscripciones SET aviso_detalle = ?, aviso_intentos = aviso_intentos + 1 WHERE id = ?").run(r.error, f.id); mal++;   // stays `anterior`: running the command again tries it again
    console.log(`Falló ${f.correo}: ${r.error}`);
    if (++seguidas >= 3) { console.log("Tres fallas seguidas: se detiene aquí. Revisa la configuración con correo:probar."); break; }
  }
  // the other rows of an address that now has its email are repeats, and so are the old rows of someone who signed up again
  db.prepare("UPDATE inscripciones SET aviso = 'repetido', aviso_fecha = ?, aviso_detalle = 'esa dirección ya tiene su correo' WHERE aviso = 'anterior' AND correo IN (SELECT correo FROM inscripciones WHERE aviso = 'enviado')").run(ya());
  console.log(`Enviados ${bien} de ${lista.length}.${mal ? ` Fallaron ${mal}: siguen como anterior, corre el comando otra vez.` : ""}`);
  if (bien < lista.length) process.exitCode = 1;
}

export const servidor = createServer(async (req, res) => {
  const ruta = new URL(req.url, "http://x").pathname;
  const manda = (codigo, obj, extra = {}) => { res.writeHead(codigo, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(CORS ? { "access-control-allow-origin": CORS, "access-control-allow-headers": "content-type" } : {}), ...extra }); res.end(JSON.stringify(obj)); };
  try {
    if (ruta === "/api/health") return manda(200, { ok: true });
    if (ruta === "/api/inscripciones") {
      if (req.method === "OPTIONS") return manda(204, {});
      if (req.method !== "POST") return manda(405, { error: "Método no permitido." }, { allow: "POST" });
      if (!/^application\/json/.test(req.headers["content-type"] || "")) return manda(415, { error: "Se espera JSON." });
      let b; try { b = JSON.parse(await cuerpo(req)); } catch { return manda(400, { error: "Datos inválidos." }); }
      if (b && b.web) return manda(200, { ok: true });           // the hidden field only bots fill: say yes, keep nothing
      const { datos, error } = validar(b); if (error) return manda(422, { error });
      if (frena(ipDe(req))) return manda(429, { error: "Demasiados intentos. Prueba en unos minutos." });
      const aviso = !ENVIO.activo ? "anterior" : enCamino.get(datos.correo) ? "repetido" : "";   // decided with the insert, so two sign-ups at once cannot both be pending
      const id = Number(insertar.run(datos.nombre, datos.correo, datos.linkedin, datos.x, datos.nivel, datos.rol, datos.alimentacion, aviso).lastInsertRowid);
      manda(201, { ok: true });
      if (aviso === "") avisa({ id, ...datos, aviso_intentos: 0 }).catch(e => console.error("aviso", id, e));   // after the answer and not awaited: a slow or broken mail service never costs a sign-up
      return;
    }
    if (ruta === "/admin" || ruta.startsWith("/admin/") || ruta === "/admin.csv") {
      const html = (codigo, texto, extra = {}) => { res.writeHead(codigo, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "x-frame-options": "DENY", "referrer-policy": "no-referrer", ...extra }); res.end(texto); };
      const va = (a, extra = {}) => { res.writeHead(303, { location: a, "cache-control": "no-store", ...extra }); res.end(); };
      if (ruta === "/admin/login" && req.method === "GET") return admin(req) ? va("/admin") : html(200, paginaEntrar());
      if (ruta === "/admin/login" && req.method === "POST") {
        if (frenaEntrada(ipDe(req))) return html(429, paginaEntrar("Demasiados intentos. Espera unos minutos."));
        let f; try { f = new URLSearchParams(await cuerpo(req)); } catch { return html(400, paginaEntrar("Datos inválidos.")); }
        const correo = limpio(f.get("correo"), 200), token = entra(correo, String(f.get("clave") || "").slice(0, 200));
        if (!token) { console.log("entrada fallida", correo); return html(401, paginaEntrar("Correo o contraseña incorrectos.", correo)); }
        return va("/admin", { "set-cookie": pon(token, DIAS * 86400) });
      }
      if (ruta === "/admin/logout" && req.method === "POST") { const t = galleta(req); if (t) db.prepare("DELETE FROM sesiones WHERE token = ?").run(sha(t)); return va("/admin/login", { "set-cookie": pon("", 0) }); }
      const quien = admin(req); if (!quien) return va("/admin/login");
      const filas = todas.all();
      if (ruta === "/admin.csv") { const cols = ["id", "creado", "nombre", "correo", "linkedin", "x", "nivel", "rol", "alimentacion", "aviso", "aviso_fecha", "aviso_detalle", "aviso_intentos"]; res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="inscripciones-poker.csv"', "cache-control": "no-store" }); return res.end("﻿" + [cols.join(","), ...filas.map(f => cols.map(c => csv(f[c])).join(","))].join("\n") + "\n"); }
      if (ruta !== "/admin") return va("/admin");
      return html(200, paginaLista(quien, filas));
    }
    manda(404, { error: "No existe." });
  } catch (e) { console.error(e); if (!res.headersSent) manda(500, { error: "Error del servidor." }); else res.end(); }
});
if (import.meta.url === `file://${process.argv[1]}`) {
  const [orden, correo, clave] = process.argv.slice(2);
  if (!orden) servidor.listen(PORT, async () => {
    console.log(`inscripciones en :${servidor.address().port}, base ${DB_PATH}, ${db.prepare("SELECT count(*) n FROM admins").get().n} admins`);
    const d = await DISENO;                                     // said once at the start: whether emails go out, and if not, which variable is missing. Never the key.
    console.log(ENVIO.activo ? `correos encendidos: diseño ${d.diseno}${d.motivo ? ` (${d.motivo})` : ""}, de ${ENVIO.de}, dominio ${ENVIO.dominio}${ENVIO.transporte === "smtp" ? ` por SMTP (${ENVIO.host}:${ENVIO.puerto})` : ""}${ENVIO.responder ? `, respuestas a ${ENVIO.responder}` : ""}${ENVIO.copia ? `, copia oculta a ${ENVIO.copia}` : ""}` : `correos apagados: falta ${ENVIO.faltan.join(", ")}. Las inscripciones se guardan igual.`);
    const barre = () => barrer().catch(e => console.error("barrido", e));
    if (ENVIO.activo) { barre(); setInterval(barre, 30e3); }    // at the start for what a restart left pending, then every 30 s for the retries
  });
  else if (orden === "admin:create" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo || "")) console.log(`Admin listo: ${correo}\nContraseña: ${creaAdmin(correo, clave)}\nEntrar en https://poker.platan.us/admin`);
  else if (orden === "admin:list") for (const a of db.prepare("SELECT correo, creado FROM admins ORDER BY id").all()) console.log(a.correo, a.creado);
  else if (orden === "admin:delete" && correo) console.log(db.prepare("DELETE FROM admins WHERE correo = ?").run(correo).changes ? "Eliminado" : "No existía", correo);
  else if (orden === "correo:probar" && enviable(correo) && !clave) { const r = await enviar(await mensaje({ ...MUESTRA, correo }), ENVIO, { copia: false }), d = await DISENO; console.log(r.ok ? `Enviado a ${correo} con el diseño ${d.diseno}${d.motivo ? ` (${d.motivo})` : ""}: ${r.id}` : `No se envió: ${r.error}`); if (!r.ok) process.exitCode = 1; }
  else if (orden === "correo:anteriores" && (!correo || correo === "enviar") && !clave) await anteriores(correo === "enviar");   // here `correo` is only the second word
  else console.log("Uso: node server.mjs admin:create <correo> [contraseña] | admin:list | admin:delete <correo> | correo:probar <destino> | correo:anteriores [enviar]");
}
