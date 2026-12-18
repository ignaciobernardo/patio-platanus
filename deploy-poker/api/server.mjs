// Sign-ups for Platanus Poker Night. No dependencies: Node's own http, sqlite and fetch.
// This file is the service; correo.mjs writes the confirmation email (the designs are in correos/) and envio.mjs hands it to Mailgun.
//   POST /api/inscripciones   the form on the page (JSON). It answers first; the confirmation email goes out afterwards and its outcome is kept on the row.
//   GET  /api/health          for the container health check
//   GET  /admin               the admin (a React app on Beautiful UI, built from ../admin-ui into admin-app/), for signed-in admins.
//                             It reads GET /admin/api/datos and acts through POST /admin/api/accion, the same actions as the forms below.
//   GET  /admin/simple, /admin.csv   the plain list without JavaScript (the earlier admin, kept as a fallback), and the CSV
//   GET|POST /admin/login, POST /admin/logout   email + password, the way forum.platan.us/admin does it:
//                             scrypt password hashes, sessions in the database, an HttpOnly cookie holding a token whose hash is stored.
// Admins are made from the command line (inside the container: docker exec poker-api node server.mjs admin:create correo@platan.us):
//   node server.mjs admin:create <correo> [contraseña]   creates the admin or resets the password, and prints it
//   node server.mjs admin:list | admin:delete <correo>
// The confirmation email, from the same command line:
//   node server.mjs correo:probar <destino>      sends it with made-up data to one address, to see it in a real inbox
//   node server.mjs correo:anteriores            counts the people who signed up while no email was going out (rows marked `anterior`); sends nothing
//   node server.mjs correo:anteriores enviar     sends it to them, one per address. Nothing else ever writes to them: not the start, not the retries.
//   node server.mjs aprobado:probar <destino>    sends the approval email with made-up data to one address (rechazado:probar: the other one)
// Admission, from /admin, in three steps: inscrito → aprobado or no quedó → its email sent. Deciding sends nothing; the email (aprobado.mjs,
// rechazado.mjs) goes out only when an organiser presses its button, for one person or for everyone with that decision who does not have it.
// A row can be deleted: it leaves the list for a section of deleted rows, where it can be restored or erased for good.
// Attendance (adapted from Platanus AI Native): the approval email has a deadline and two buttons, "Confirmo que voy" and "No podré ir",
// that lead to the person's own page (/asistencia/<clave>); it says the buy-in is paid on arrival. Reminders go out 6 h and 1 h before
// the deadline; past it, the seat shows as expired in /admin and an organiser can ask again.
// Calendar (calendario.mjs): pressing "Confirmo que voy" sends a short email with the event as an .ics attachment and a Google Calendar link,
// once per person; the page offers both too (/asistencia/<clave>/platanus-poker-night.ics). For the people who confirmed before that existed:
//   node server.mjs calendario:confirmados [enviar]   counts them (and sends nothing), or sends them the invitation, once each
//   node server.mjs calendario:probar <destino>       sends it with made-up data to one address
// The door (llegada.mjs): the admin's view "Entrada" marks who arrived (actions llego / no-llego) and POST /admin/api/agregar adds a walk-in
// (name, RUT, email if any) as approved and arrived, never written to. GET /api/llegada gives other systems the counts, never a name.
// Blind clock (reloj.mjs): the big screen /reloj (a static page of poker-web) reads GET /api/reloj every second; the organisers change it
// from GET /admin/reloj (reloj-panel.html) through POST /admin/api/reloj { accion, … }. One row in the table `reloj`.
// Entries and rebuys (fichas.mjs), in the same panel below the clock: who paid the buy-in at the door, who bought back in, who is out, and one
// entry's chip stack. GET /admin/api/fichas is the panel's view: the approved people (names read from `inscripciones`) and the walk-ins, each with
// their record, the totals and the last changes; POST /admin/api/fichas { accion, … } changes it and answers with the same view. One row in the
// table `fichas`. GET /api/reloj carries counts of it (`mesa`: playing, entries, rebuys, add-ons, pot, average stack) while the organisers leave it on
// and someone has paid, the chips of one entry, and for 15 seconds after an entry or a rebuy the confetti line `anuncio` (the organisers asked
// for it on the screen): first name and last initial only, never a full name or an address, and the server stops sending it after 15 seconds.
// Env: PORT (8145), DB_PATH (./data/inscripciones.db), CORS_ORIGIN (local development only), INSECURE_COOKIE=1 (local http only),
//      MAILGUN_SMTP_USER, MAILGUN_SMTP_PASS, MAIL_FROM (the way hack and forum send; without any of the three no email is sent and the rest
//      works the same), MAILGUN_SMTP_HOST, MAILGUN_SMTP_PORT, MAILGUN_SMTP_SECURE, or the HTTP API's MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_BASE_URL
//      (see envio.mjs), MAIL_REPLY_TO and MAIL_BCC (optional), CORREO_DISENO (noche | hoja | texto; default noche).
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual, scryptSync, randomBytes, createHash } from "node:crypto";
import { cargaDiseno, MUESTRA } from "./correo.mjs";
import { configuracion, enviar, enviable } from "./envio.mjs";
import { correoAprobado, BUYIN } from "./aprobado.mjs";
import { correoRechazado } from "./rechazado.mjs";
import { correoConfirmado, ics, google, ARCHIVO } from "./calendario.mjs";
import { colado, cuentasLlegada } from "./llegada.mjs";
import { aplica, avanza, sano } from "./reloj.mjs";
import { aplicaFichas, cuentas, sano as sanoFichas } from "./fichas.mjs";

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
  aviso TEXT NOT NULL DEFAULT 'anterior', aviso_fecha TEXT NOT NULL DEFAULT '', aviso_detalle TEXT NOT NULL DEFAULT '', aviso_intentos INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT '', estado_fecha TEXT NOT NULL DEFAULT '', estado_por TEXT NOT NULL DEFAULT '',
  admision TEXT NOT NULL DEFAULT '', admision_fecha TEXT NOT NULL DEFAULT '', admision_detalle TEXT NOT NULL DEFAULT '', admision_intentos INTEGER NOT NULL DEFAULT 0,
  eliminado TEXT NOT NULL DEFAULT '', eliminado_por TEXT NOT NULL DEFAULT '',
  asistencia TEXT NOT NULL DEFAULT '', asistencia_fecha TEXT NOT NULL DEFAULT '', confirmar_hasta TEXT NOT NULL DEFAULT '', clave TEXT NOT NULL DEFAULT '', recordatorios INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT NOT NULL UNIQUE COLLATE NOCASE, clave TEXT NOT NULL, creado TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')));
CREATE TABLE IF NOT EXISTS sesiones (token TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE, vence INTEGER NOT NULL);
PRAGMA foreign_keys = ON;`);
db.exec("CREATE TABLE IF NOT EXISTS reloj (id INTEGER PRIMARY KEY CHECK (id = 1), estado TEXT NOT NULL)");
db.exec("CREATE TABLE IF NOT EXISTS fichas (id INTEGER PRIMARY KEY CHECK (id = 1), estado TEXT NOT NULL)");
// Databases made before a field existed get it here. The confirmation email's state is in `aviso`: '' pending · enviado · error · repetido · anterior.
// Its default is 'anterior' on purpose: adding the column marks every row that was already there, in the same step, as someone who signed up before the emails,
// and those are never sent on their own (only `correo:anteriores enviar` does it). A row is pending only when the sign-up below says so.
const columnas = db.prepare("PRAGMA table_info(inscripciones)").all().map(c => c.name);
for (const [c, tipo] of [["correo", "TEXT NOT NULL DEFAULT ''"], ["aviso", "TEXT NOT NULL DEFAULT 'anterior'"], ["aviso_fecha", "TEXT NOT NULL DEFAULT ''"], ["aviso_detalle", "TEXT NOT NULL DEFAULT ''"], ["aviso_intentos", "INTEGER NOT NULL DEFAULT 0"],
  ["estado", "TEXT NOT NULL DEFAULT ''"], ["estado_fecha", "TEXT NOT NULL DEFAULT ''"], ["estado_por", "TEXT NOT NULL DEFAULT ''"],   // admission: '' inscrito · aprobado, and who and when
  ["admision", "TEXT NOT NULL DEFAULT ''"], ["admision_fecha", "TEXT NOT NULL DEFAULT ''"], ["admision_detalle", "TEXT NOT NULL DEFAULT ''"], ["admision_intentos", "INTEGER NOT NULL DEFAULT 0"],   // the decision's email: '' not asked · pendiente · enviado · error
  ["eliminado", "TEXT NOT NULL DEFAULT ''"], ["eliminado_por", "TEXT NOT NULL DEFAULT ''"],   // when and by whom a row was deleted ('' = in the list)
  ["asistencia", "TEXT NOT NULL DEFAULT ''"], ["asistencia_fecha", "TEXT NOT NULL DEFAULT ''"],   // '' no answer yet · confirmado · no_va · vencido
  ["confirmar_hasta", "TEXT NOT NULL DEFAULT ''"], ["clave", "TEXT NOT NULL DEFAULT ''"], ["recordatorios", "INTEGER NOT NULL DEFAULT 0"],   // the deadline, the link's key, how many reminders went out
  ["calendario", "TEXT NOT NULL DEFAULT ''"], ["calendario_detalle", "TEXT NOT NULL DEFAULT ''"]])   // the calendar invitation after confirming: '' · enviado · error, and its id or error
  if (!columnas.includes(c)) db.exec(`ALTER TABLE inscripciones ADD COLUMN ${c} ${tipo}`);
for (const c of ["rut", "llego", "llego_por", "origen"])        // the door (llegada.mjs): a walk-in's RUT, when someone arrived and who marked it, 'puerta' for a walk-in
  if (!columnas.includes(c)) db.exec(`ALTER TABLE inscripciones ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
const marcaLlegada = db.prepare("UPDATE inscripciones SET llego = ?, llego_por = ? WHERE id = ? AND llego = '' AND estado = 'aprobado' AND eliminado = ''");
const quitaLlegada = db.prepare("UPDATE inscripciones SET llego = '', llego_por = '' WHERE id = ? AND llego <> ''");
const insertaColado = db.prepare(`INSERT INTO inscripciones (nombre, correo, rut, nivel, aviso, aviso_fecha, estado, estado_fecha, estado_por, admision, admision_fecha, origen, llego, llego_por)
  VALUES (?, ?, ?, '', 'puerta', ?, 'aprobado', ?, ?, 'puerta', ?, 'puerta', ?, ?)`);   // 'puerta' in aviso and admision: no sweep ever writes to them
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
.cuenta{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 20px;margin:0 0 22px}.cuenta p{margin:0;color:#b9b9b9}.tabla{overflow-x:auto}table{border-collapse:collapse;min-width:100%}th,td{text-align:left;padding:9px 22px 9px 0;vertical-align:top;white-space:nowrap}th{color:#FFEC40;font-weight:700;font-size:13px}td.n{font-weight:700}td.f{color:#b9b9b9}.vacio{color:#b9b9b9}
.pasos{color:#6f6f6f;font-size:13px;margin-bottom:6px}.pasos b{color:#fff}.pasos b.ahora{color:#FFEC40}.pasos b.mal{color:#ff8a7a}.pasos i{font-style:normal;padding:0 6px;color:#4a4a4a}
.acciones{display:flex;gap:8px}.acciones form{margin:0}.chico{height:32px;padding:0 12px;border-radius:8px;font-size:13px}.detalle{color:#ff8a7a;font-size:13px;white-space:normal;max-width:280px;margin-top:4px}
.aviso{margin:0 0 22px;padding:12px 16px;border-radius:10px;background:#1c1c1c;color:#fff}.aviso.mal{color:#ff8a7a}.lote{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px;margin:-6px 0 24px}.lote form{margin:0}
.quieto{height:32px;padding:0;background:none;color:#8a8a8a;font-size:13px;font-weight:400;text-decoration:underline}.quieto:hover{background:none;color:#fff}
details.eliminados{margin-top:40px}details.eliminados summary{cursor:pointer;font-weight:700;color:#b9b9b9}details.eliminados table{margin-top:14px}.confirma{max-width:640px}.confirma .marca{margin-bottom:22px}.confirma ul{margin:18px 0 26px;padding-left:20px;color:#d8d8d8}.confirma .acciones{gap:12px}</style>${cuerpoHtml}</html>`;
// The built admin (npm run build in ../admin-ui): its page, its files, and the sign-in page's stylesheet. Without it /admin is the plain list.
const APP = join(dirname(fileURLToPath(import.meta.url)), "admin-app");
const appPagina = existsSync(join(APP, "index.html")) ? readFileSync(join(APP, "index.html"), "utf8") : null;
const entradaCss = (() => { try { return JSON.parse(readFileSync(join(APP, ".vite", "manifest.json"), "utf8"))["src/entrada.css"]?.file || null; } catch { return null; } })();
const TIPOS = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8" };
const TEMA = `<script>(function(){var t=localStorage.getItem("poker-tema");if(t?t==="oscuro":matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.classList.add("dark")})()</script>`;
const paginaEntrar = (error = "", correo = "") => entradaCss ? `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Entrar · Poker Night</title><link rel="icon" href="/favicon.svg">${TEMA}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" rel="stylesheet"><link rel="stylesheet" href="/admin/app/${entradaCss}">
<main class="entrada"><form method="post" action="/admin/login" class="entrada-caja"><div class="entrada-marca"><img src="/favicon.svg" width="24" height="24" alt="">Poker Night</div>
<h1>Inscripciones</h1><p${error ? ' class="entrada-error" role="alert"' : ' class="entrada-nota"'}>${error ? esc(error) : "Entra con tu correo de admin."}</p>
<label>Correo<input name="correo" type="email" autocomplete="username" required autofocus value="${esc(correo)}" class="entrada-campo"></label>
<label>Contraseña<input name="clave" type="password" autocomplete="current-password" required class="entrada-campo"></label>
<button type="submit" class="entrada-boton">Entrar</button></form></main></html>` : paginaEntrarSimple(error, correo);
const paginaEntrarSimple = (error = "", correo = "") => hoja("Entrar · Poker Night", `<main class="entrar"><form method="post" action="/admin/login">
<div class="marca">${MARCA}</div><h1>Inscripciones Poker Night</h1><p${error ? ' class="error" role="alert"' : ""}>${error ? esc(error) : "Entra con tu correo de admin."}</p>
<label>Correo<input name="correo" type="email" autocomplete="username" required autofocus value="${esc(correo)}"></label>
<label>Contraseña<input name="clave" type="password" autocomplete="current-password" required></label>
<button type="submit">Entrar</button></form></main>`);
const COLS = [["estado", "Admisión"], ["creado", "Fecha"], ["nombre", "Nombre"], ["correo", "Correo"], ["linkedin", "LinkedIn"], ["x", "X"], ["nivel", "Nivel"], ["rol", "Soy"], ["alimentacion", "Alimentación"], ["aviso", "Confirmación"]];
const AVISOS = { "": "Pendiente", enviado: "Enviado", error: "Error", repetido: "Ya enviado (repetido)", anterior: "No enviado (anterior)" };   // what the organisers read in the last column
const fecha = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" });
const enlace = (c, v, f) => { if (c === "estado") return admisionCelda(f); if (c === "aviso") return esc(AVISOS[v] ?? v) + (v === "error" && f.aviso_detalle ? ": " + esc(f.aviso_detalle) : ""); if (!v) return ""; const t = esc(v); if (c === "correo") return `<a href="mailto:${t}">${t}</a>`; if (c === "x") return `<a href="https://x.com/${encodeURIComponent(v)}" rel="noreferrer">@${t}</a>`; if (c === "linkedin") { const u = /^https?:\/\//i.test(v) ? v : "https://" + v.replace(/^\/+/, ""); return /^https?:\/\/([\w-]+\.)*linkedin\.com(\/|$)/i.test(u) ? `<a href="${esc(u)}" rel="noreferrer">${t}</a>` : t; } if (c === "creado") { const d = new Date(v); return isNaN(d) ? t : esc(fecha.format(d)); } return t; };
const paginaLista = (quien, todasLasFilas, aviso = null) => {
  const filas = todasLasFilas.filter(f => !f.eliminado), fuera = todasLasFilas.filter(f => f.eliminado), cuenta = e => filas.filter(f => f.estado === e);
  const aprobados = cuenta("aprobado"), rechazados = cuenta("rechazado");
  const lote = Object.entries(DECISION).map(([e, d]) => { const n = sinCorreo(todasLasFilas, e).length; return n ? `<a href="${d.lote}">Enviar el ${d.correo} a ${n === 1 ? `la persona${d.quienes ? " " + d.quienes : ""} que no lo tiene` : `las ${n} personas${d.quienes ? " " + d.quienes + "s" : ""} que no lo tienen`}</a>` : ""; }).join("");
  return hoja("Inscripciones · Poker Night", `<main class="panel"><header class="arriba"><div class="marca" style="margin:0">${MARCA}</div>
<form method="post" action="/admin/logout"><span>${esc(quien.correo)}</span><button type="submit" class="suave">Salir</button></form></header>
<div class="cuenta"><h1>Inscripciones Poker Night 2026</h1><p>${filas.length} ${filas.length === 1 ? "persona" : "personas"} · ${aprobados.length} ${aprobados.length === 1 ? "aprobada" : "aprobadas"} de ${PUESTOS} puestos · ${aprobados.filter(f => f.admision === "enviado").length} con correo de aprobado · ${aprobados.filter(f => f.asistencia === "confirmado").length} ${aprobados.filter(f => f.asistencia === "confirmado").length === 1 ? "confirmó" : "confirmaron"} · ${rechazados.length} no ${rechazados.length === 1 ? "quedó" : "quedaron"}</p>${todasLasFilas.length ? '<a href="/admin.csv">Descargar CSV</a>' : ""}</div>
${aviso ? `<p class="aviso${aviso.mal ? " mal" : ""}" role="status">${esc(aviso.texto)}</p>` : ""}
<div class="lote">${lote}${Object.values(DECISION).map(d => `<a href="${d.ver}" target="_blank" rel="noopener">Ver el ${d.correo}</a>`).join("")}</div>
${filas.length ? `<div class="tabla"><table><thead><tr>${COLS.map(([, t]) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${filas.map(f => `<tr>${COLS.map(([c]) => `<td${c === "nombre" ? ' class="n"' : c === "creado" ? ' class="f"' : ""}>${enlace(c, f[c], f)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : '<p class="vacio">Todavía no hay inscripciones.</p>'}
${fuera.length ? `<details class="eliminados"><summary>Eliminados (${fuera.length})</summary><div class="tabla"><table><thead><tr><th scope="col">Nombre</th><th scope="col">Correo</th><th scope="col">Eliminado</th><th scope="col"></th></tr></thead><tbody>${fuera.map(f => `<tr><td class="n">${esc(f.nombre)}</td><td>${esc(f.correo)}</td><td class="f">${esc(fecha.format(new Date(f.eliminado)))}${f.eliminado_por ? ` · ${esc(f.eliminado_por)}` : ""}</td><td><div class="acciones">${boton("restaurar", f.id, "Restaurar", f.nombre, "suave")}<a class="quieto" style="line-height:32px" href="/admin/borrar?id=${f.id}">Borrar para siempre</a></div></td></tr>`).join("")}</tbody></table></div></details>` : ""}</main>`); };

// ---- admission. One cell per person shows the three steps (the reached ones in white, the current one in yellow, red when its email failed)
// and the buttons for what can come next. The two decisions differ only in their words and their email.
const PUESTOS = 24;
const DECISION = {
  aprobado: { paso: "Aprobado", correo: "correo de aprobado", quienes: "aprobada", vacio: "No hay personas aprobadas sin su correo.", enviar: "Enviar correo de aprobado", deshacer: "Quitar aprobación", lote: "/admin/enviar-aprobados", ver: "/admin/correo-aprobado", uno: "/admin/enviar-aprobado", hacer: correoAprobado },
  rechazado: { paso: "No quedó", correo: "correo de no quedó", quienes: "", vacio: "No hay personas que no quedaron sin su correo.", enviar: "Enviar correo de no quedó", deshacer: "Deshacer", lote: "/admin/enviar-rechazados", ver: "/admin/correo-rechazado", uno: "/admin/enviar-rechazado", hacer: correoRechazado },
};
// the people with that decision and no email yet: never someone deleted, nor an address that already got a decision's email from another row
const sinCorreo = (todasLasFilas, estado) => todasLasFilas.filter(f => !f.eliminado && f.estado === estado && f.admision === "" && enviable(f.correo) && !todasLasFilas.some(o => o.id !== f.id && o.correo === f.correo && ["pendiente", "enviado"].includes(o.admision)));
const boton = (accion, id, texto, nombre, clase = "") => `<form method="post" action="/admin/${accion}"><input type="hidden" name="id" value="${id}"><button type="submit" class="chico${clase ? " " + clase : ""}" aria-label="${esc(texto)}: ${esc(nombre)}">${esc(texto)}</button></form>`;
function admisionCelda(f) {
  const d = DECISION[f.estado], paso = !d ? 1 : f.admision === "" ? 2 : 3;  // on its way or failed, the email is the current step too
  const nombres = ["Inscrito", d ? d.paso : "Aprobado", f.admision === "pendiente" ? "Enviando correo" : f.admision === "error" ? "Correo con error" : "Correo enviado"];
  const pasos = `<div class="pasos">${nombres.map((t, i) => i < paso ? `<b${i === paso - 1 ? ` class="ahora${f.admision === "error" && i === 2 ? " mal" : ""}"` : ""}>${t}</b>` : t).join("<i>→</i>")}</div>`;
  const quitar = f.admision === "pendiente" ? [] : [boton("eliminar", f.id, "Eliminar", f.nombre, "quieto")];
  let a = !d ? [boton("aprobar", f.id, "Aprobar", f.nombre), boton("rechazar", f.id, "No quedó", f.nombre, "suave")]
    : f.admision === "" ? [boton(d.uno.slice(7), f.id, d.enviar, f.nombre), boton("desaprobar", f.id, d.deshacer, f.nombre, "suave")]
    : f.admision === "error" ? [boton(d.uno.slice(7), f.id, "Reintentar el correo", f.nombre), boton("desaprobar", f.id, d.deshacer, f.nombre, "suave")] : [];
  const cuando = f.admision === "enviado" && f.admision_fecha ? `<div class="pasos">${esc(fecha.format(new Date(f.admision_fecha)))}</div>` : "";
  const asiste = f.estado === "aprobado" && f.admision === "enviado" ? asistenciaLinea(f) : "";
  if (f.estado === "aprobado" && f.admision === "enviado" && (f.asistencia === "vencido" || !f.clave)) a.push(boton("pedir-confirmacion", f.id, f.clave ? "Pedir confirmación otra vez" : "Pedir confirmación", f.nombre));
  return pasos + cuando + asiste + `<div class="acciones">${[...a, ...quitar].join("")}</div>` + (f.admision === "error" && f.admision_detalle ? `<div class="detalle">${esc(f.admision_detalle)}</div>` : "");
}
const paginaConfirma = (faltan, estado) => { const d = DECISION[estado]; return hoja(`Enviar el ${d.correo} · Poker Night`, `<main class="panel confirma"><div class="marca">${MARCA}</div>
<h1>Enviar el ${d.correo}</h1>${faltan.length ? `<p>Le llega a ${faltan.length === 1 ? "esta persona" : `estas ${faltan.length} personas`}, una vez a cada una${ENVIO.copia ? `, con copia oculta a ${esc(ENVIO.copia)}` : ""}:</p>
<ul>${faltan.map(f => `<li>${esc(f.nombre)} · ${esc(f.correo)}</li>`).join("")}</ul>
<div class="acciones"><form method="post" action="${d.lote}">${faltan.map(f => `<input type="hidden" name="id" value="${f.id}">`).join("")}<button type="submit">Enviar a ${faltan.length} ${faltan.length === 1 ? "persona" : "personas"}</button></form><a href="${LISTA}" style="align-self:center">Volver sin enviar</a></div>`
  : `<p>${d.vacio}</p><p><a href="${LISTA}">Volver</a></p>`}</main>`); };
const paginaBorrar = f => hoja("Borrar · Poker Night", `<main class="panel confirma"><div class="marca">${MARCA}</div>
${f ? `<h1>Borrar para siempre el registro de ${esc(f.nombre)}</h1><p>${esc(f.correo)}. Se borra todo lo que escribió en la hoja y no se puede deshacer.</p>
<div class="acciones" style="margin-top:26px"><form method="post" action="/admin/borrar"><input type="hidden" name="id" value="${f.id}"><button type="submit">Borrar para siempre</button></form><a href="${LISTA}" style="align-self:center">Volver sin borrar</a></div>`
  : `<h1>Ese registro no está entre los eliminados</h1><p>Solo se borra para siempre lo que antes se eliminó.</p><p><a href="${LISTA}">Volver</a></p>`}</main>`);
const LISTA = "/admin/simple";                                 // the plain list: where its forms come back to
const ahoraEs = ruta => `${LISTA}?${new URLSearchParams(ruta)}`;
const porId = db.prepare("SELECT * FROM inscripciones WHERE id = ?");
const decide = db.prepare("UPDATE inscripciones SET estado = ?, estado_fecha = ?, estado_por = ? WHERE id = ? AND estado = '' AND eliminado = ''");
const desaprueba = db.prepare("UPDATE inscripciones SET estado = '', estado_fecha = ?, estado_por = ?, admision = '', admision_fecha = '', admision_detalle = '', admision_intentos = 0 WHERE id = ? AND estado IN ('aprobado', 'rechazado') AND admision IN ('', 'error') AND eliminado = ''");
const encola = db.prepare("UPDATE inscripciones SET admision = 'pendiente', admision_fecha = ?, admision_detalle = '', admision_intentos = 0 WHERE id = ? AND estado = ? AND admision IN ('', 'error') AND eliminado = ''");
const otraAdmitida = db.prepare("SELECT 1 FROM inscripciones WHERE correo = ? AND id <> ? AND admision IN ('pendiente', 'enviado') LIMIT 1");
const elimina = db.prepare("UPDATE inscripciones SET eliminado = ?, eliminado_por = ? WHERE id = ? AND eliminado = '' AND admision <> 'pendiente'");
const restaura = db.prepare("UPDATE inscripciones SET eliminado = '', eliminado_por = '' WHERE id = ? AND eliminado <> ''");
const borra = db.prepare("DELETE FROM inscripciones WHERE id = ? AND eliminado <> ''");   // only what was deleted first
// ---- attendance. The deadline: 24 h after the approval email, but never after noon of the event day (and, approved later than that,
// until the event starts). Reminders at the marks in MARCAS before it, at most one per sweep, counted so none repeats.
const EVENTO = Date.parse("2026-12-17T18:30:00-03:00"), TOPE = Date.parse("2026-12-17T12:00:00-03:00"), VENTANA = 24 * 3600e3, MARCAS = [6 * 3600e3, 3600e3];
const SITIO = (process.env.SITIO_URL || "https://poker.platan.us").replace(/\/+$/, "");
export const plazoDesde = t => t >= TOPE ? EVENTO : Math.min(t + VENTANA, TOPE);
const etapa = (plazo, t) => MARCAS.filter(h => t >= plazo - h).length;
const partes = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" });
export const legible = iso => { const p = Object.fromEntries(partes.formatToParts(new Date(iso)).map(x => [x.type, x.value])); return `${p.weekday} ${p.day} de ${p.month} a las ${p.hour}:${p.minute}`; };
const prepara = db.prepare("UPDATE inscripciones SET clave = CASE WHEN clave = '' THEN ? ELSE clave END, confirmar_hasta = ?, recordatorios = ?, asistencia = '', asistencia_fecha = '' WHERE id = ?");
const preparaPlazo = (id, ahora = Date.now()) => { const plazo = plazoDesde(ahora); prepara.run(randomBytes(18).toString("base64url"), new Date(plazo).toISOString(), etapa(plazo, ahora), id); };
const porClave = db.prepare("SELECT * FROM inscripciones WHERE clave = ? AND clave <> ''");
const responde = db.prepare("UPDATE inscripciones SET asistencia = ?, asistencia_fecha = ? WHERE id = ?");
const esperando = db.prepare("SELECT * FROM inscripciones WHERE estado = 'aprobado' AND admision = 'enviado' AND asistencia = '' AND eliminado = '' AND confirmar_hasta <> '' ORDER BY id");
const cuenta = db.prepare("UPDATE inscripciones SET recordatorios = ? WHERE id = ?");
function asistenciaLinea(f) {                                  // what the organisers read under the steps of an approved person whose email went out
  const t = f.asistencia === "confirmado" ? `<b class="ahora">Confirmó</b> · ${esc(fecha.format(new Date(f.asistencia_fecha)))}`
    : f.asistencia === "no_va" ? `<b class="ahora mal">No va</b> · avisó el ${esc(fecha.format(new Date(f.asistencia_fecha)))}`
    : f.asistencia === "vencido" ? `<b class="ahora mal">No confirmó a tiempo</b> · venció el ${esc(fecha.format(new Date(f.confirmar_hasta)))}`
    : f.confirmar_hasta ? `Esperando que confirme hasta el ${esc(fecha.format(new Date(f.confirmar_hasta)))}${f.recordatorios ? ` · ${f.recordatorios} ${f.recordatorios === 1 ? "recordatorio" : "recordatorios"}` : ""}`
    : "Su correo no pedía confirmar";
  return `<div class="pasos">${t}</div>`;
}
export async function barrerAsistencia(ahora = Date.now()) {  // → how many reminders it sent. Expires what is past its deadline.
  if (!ENVIO.activo) return 0; let n = 0;
  for (const f of esperando.all()) {
    const plazo = Date.parse(f.confirmar_hasta);
    if (ahora >= plazo) { responde.run("vencido", ya(), f.id); console.log(`asistencia ${f.id}: venció`); continue; }
    const toca = etapa(plazo, ahora); if (f.recordatorios >= toca) continue;
    const r = await enviar(mensajeDecision(f, { recordatorio: true }), ENVIO).catch(e => ({ ok: false, error: String(e), reintentar: true }));
    if (r.ok || !r.reintentar) cuenta.run(toca, f.id);         // a "later" from Mailgun is tried at the next sweep
    console.log(`asistencia ${f.id}: recordatorio ${toca} ${r.ok ? "enviado" : "falló: " + r.error}`); if (r.ok) n++;
  }
  return n;
}
async function pideConfirmacion(id) {                         // an organiser asks again: a new deadline from now and the reminder, at once
  const f = porId.get(id); if (!f || f.eliminado || f.estado !== "aprobado" || f.admision !== "enviado" || !["", "vencido"].includes(f.asistencia)) return "nada";
  if (!ENVIO.activo) return "apagado";
  preparaPlazo(f.id); const g = porId.get(f.id);
  const r = await enviar(mensajeDecision(g, { recordatorio: !!f.clave }), ENVIO);
  console.log(`asistencia ${f.id}: pedido ${r.ok ? "enviado" : "falló: " + r.error}`);
  return r.ok ? "pedido" : "pedidofallo";
}
const marcaCalendario = db.prepare("UPDATE inscripciones SET calendario = ?, calendario_detalle = ? WHERE id = ?");
const urlAsistencia = f => `${SITIO}/asistencia/${f.clave}`;
const leeReloj = () => { const f = db.prepare("SELECT estado FROM reloj WHERE id = 1").get(); try { return sano(f ? JSON.parse(f.estado) : null); } catch { return sano(null); } };
const guardaReloj = e => db.prepare("INSERT INTO reloj (id, estado) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET estado = excluded.estado").run(JSON.stringify(e));
// with the server's time, so each screen can correct its own clock; and the table's counts while they are on (no names: this page is public)
// and the chips of one entry (value, color, how many), smallest first, for the screen's "what each chip is worth" sheet: it is no secret
// and, for 15 seconds after an entry or a rebuy is paid, the screen's confetti line: first name and last initial only ("Diego R. se suma con 25")
let anuncio = null, anuncios = 0;
const corto = nombre => { const p = String(nombre).trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0].toUpperCase()}.` : p[0] || "Alguien"; };
function anuncia(antes, e, jugador, nombre) {
  const a = antes.jugadores[jugador], d = e.jugadores[jugador]; if (!d) return;
  const extra = (d.extra || 0) - (a?.extra || 0), tipo = d.entrada && !a?.entrada ? "entrada" : (d.addons || 0) > (a?.addons || 0) ? "addon"
    : (d.recompras || 0) > (a?.recompras || 0) || extra > 0 ? "recompra" : null;
  const monto = tipo === "recompra" && extra > 0 ? extra : e.precio, lucas = monto % 1000 ? "$" + String(monto).replace(/\B(?=(\d{3})+(?!\d))/g, ".") : String(monto / 1000);
  if (tipo) anuncio = { id: ++anuncios, tipo, texto: `${corto(nombre)} ${tipo === "entrada" ? "se suma" : tipo === "addon" ? "hace addon" : "recompra"} con ${lucas}`, hasta: Date.now() + 15e3 };
}
const relojPublico = (ahora = Date.now()) => {
  const mesa = mesaPublica(), fichas = leeFichas().desglose.map(f => ({ ...f })).sort((x, y) => x.valor - y.valor);
  const aviso = anuncio && Date.now() < anuncio.hasta ? { id: anuncio.id, tipo: anuncio.tipo, texto: anuncio.texto } : null;
  return { ...avanza(leeReloj(), ahora), ahora, ...(mesa ? { mesa } : {}), ...(fichas.length ? { fichas } : {}), ...(aviso ? { anuncio: aviso } : {}) };
};
const leeFichas = () => { const f = db.prepare("SELECT estado FROM fichas WHERE id = 1").get(); try { return sanoFichas(f ? JSON.parse(f.estado) : null); } catch { return sanoFichas(null); } };
const guardaFichas = e => db.prepare("INSERT INTO fichas (id, estado) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET estado = excluded.estado").run(JSON.stringify(e));
const aprobadosFichas = db.prepare("SELECT id, nombre, asistencia, llego, origen FROM inscripciones WHERE estado = 'aprobado' AND eliminado = '' ORDER BY id");
function mesaPublica() { const e = leeFichas(), c = cuentas(e); return e.mostrar && c.entradas ? { vivos: c.vivos, entradas: c.entradas, recompras: c.recompras, addons: c.addons, pozo: c.pozo, promedio: c.promedio, ...(c.premios ? { premios: c.premios } : {}) } : null; }
// the panel's view: every approved person, with their record or none yet, then the walk-ins; and someone who paid and has since left the approved
// list (un-approved, deleted) stays too, because their money is in the pot. The same list gives aplicaFichas the names it may act on.
function vistaFichas(e = leeFichas()) {
  const jugadores = [], vistos = new Set(), nada = { entrada: false, recompras: 0, addons: 0, fuera: false };
  for (const f of aprobadosFichas.all()) {                   // a walk-in added from the admin's door view is an approved row with origen 'puerta'; `llego` is the door's check-in
    const k = "i" + f.id; vistos.add(k);
    jugadores.push({ id: k, ...nada, ...e.jugadores[k], nombre: f.nombre, asistencia: f.asistencia, llego: !!f.llego, puerta: f.origen === "puerta" });
  }
  for (const [k, r] of Object.entries(e.jugadores)) {
    if (vistos.has(k)) continue;
    if (k[0] === "m") jugadores.push({ id: k, ...r, manual: true, asistencia: "" });
    else if (r.entrada) jugadores.push({ id: k, ...r, nombre: porId.get(+k.slice(1))?.nombre || `Inscripción ${k.slice(1)}`, asistencia: "", fueraDeLista: true });
  }
  const { precio, maxRecompras, maxAddons, descuento, desglose, mostrar, reparto, n } = e;
  return { n, precio, maxRecompras, maxAddons, descuento, desglose, mostrar, reparto, jugadores, cuentas: cuentas(e), historial: e.historial.slice(-10).reverse() };
}
const PANEL_RELOJ = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "reloj-panel.html"), "utf8");
async function mandaCalendario(id) {                           // → 'enviado' | 'fallo' | 'apagado' | 'nada'. The invitation once a person confirms, once per person
  const f = porId.get(id); if (!f || f.eliminado || f.estado !== "aprobado" || f.asistencia !== "confirmado" || !f.clave || f.calendario === "enviado") return "nada";
  if (!ENVIO.activo) return "apagado";
  const r = await enviar({ para: f.correo, ...correoConfirmado({ nombre: f.nombre }, { url: urlAsistencia(f), id: f.id }) }, ENVIO).catch(e => ({ ok: false, error: String(e?.message || e) }));
  marcaCalendario.run(r.ok ? "enviado" : "error", r.ok ? r.id : r.error, f.id);
  console.log(`calendario ${f.id}: ${r.ok ? "enviado " + r.id : "falló: " + r.error}`);
  return r.ok ? "enviado" : "fallo";
}
const paginaAsistencia = (f, aviso = "", r = "") => {          // the person's own page, in the email's colours
  const ahora = Date.now(), plazo = f && Date.parse(f.confirmar_hasta), vencio = f && (f.asistencia === "vencido" || (f.asistencia === "" && ahora >= plazo));
  const boton = (valor, texto, fuerte) => `<form method="post"><input type="hidden" name="r" value="${valor}"><button type="submit" class="${fuerte ? "si" : "no"}">${texto}</button></form>`;
  const datos = `<p class="hechos"><b>Jueves 17 de diciembre, 18:30 a 00:00</b><br>Platanus HQ. Mejor ven en Uber; también hay estacionamiento en la calle.</p>`;
  const cuerpo = !f ? `<h1>Este enlace no sirve</h1><p>Si te inscribiste y tienes dudas, responde al correo que te mandamos.</p>`
    : f.asistencia === "confirmado" ? `<h1>Listo, ${esc(f.nombre.split(" ")[0])}: te esperamos.</h1>${datos}<p class="buyin">${esc(BUYIN)}</p><p class="cal">Agrégalo a tu calendario: <a href="${esc(google(urlAsistencia(f)))}" target="_blank" rel="noopener">Google Calendar</a> · <a href="/asistencia/${esc(f.clave)}/${ARCHIVO}">Apple, Outlook u otro (.ics)</a></p><p class="suave">¿Al final no puedes ir? Avísanos para darle tu puesto a otra persona.</p>${boton("no", "No podré ir", false)}`
    : f.asistencia === "no_va" ? `<h1>Gracias por avisarnos.</h1><p>Le daremos tu puesto a otra persona. Si cambias de planes, responde al correo que te mandamos y vemos si queda un lugar.</p>`
    : vencio ? `<h1>El plazo para confirmar venció.</h1><p>Era hasta el ${esc(legible(f.confirmar_hasta))}. Si igual quieres venir, responde al correo que te mandamos y vemos si queda un puesto.</p>`
    : r === "no" ? `<h1>¿No puedes ir, ${esc(f.nombre.split(" ")[0])}?</h1><p>Si nos avisas, le damos tu puesto a otra persona.</p><div class="botones">${boton("no", "No podré ir", true)}${boton("si", "Sí voy", false)}</div>`
    : `<h1>${esc(f.nombre.split(" ")[0])}, tienes un puesto en el Platanus Poker Night 2026.</h1>${datos}<p class="buyin">${esc(BUYIN)}</p><p>Confírmanos que vienes antes del ${esc(legible(f.confirmar_hasta))}.</p><div class="botones">${boton("si", "Confirmo que voy", true)}${boton("no", "No podré ir", false)}</div>`;
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Confirma tu puesto · Poker Night</title><link rel="icon" href="/favicon.svg">
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#050504;color:#fff;font:17px/1.55 "Ubuntu",system-ui,sans-serif}main{max-width:600px;margin:0 auto;padding:0 0 64px}
img.foto{display:block;width:100%;height:auto}.texto{padding:8px 28px 0}h1{font-size:28px;line-height:1.2;margin:18px 0 18px}p{margin:0 0 16px}.hechos{color:#d9d6cc}.hechos b{color:#FFEC40}.buyin{font-weight:700}.suave{color:#a8a8a0}
.aviso{color:#FFEC40;font-weight:700}.botones{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}form{margin:0}button{font:inherit;font-weight:700;height:52px;padding:0 24px;border:0;border-radius:10px;cursor:pointer}
button.si{background:#FFEC40;color:#050504}button.si:hover{background:#fff27a}button.no{background:#1c1c1c;color:#fff}button.no:hover{background:#2a2a2a}button:focus-visible{outline:2px solid #fff;outline-offset:3px}
.pie{margin-top:44px;color:#a8a8a0;font-size:15px}.pie a,.cal a{color:#FFEC40}</style>
<main><img class="foto" src="/correo/aprobado/cartas.jpg" width="1200" height="630" alt="Cinco cartas sobre la mesa de poker con los datos de la noche"><div class="texto">${aviso ? `<p class="aviso" role="status">${esc(aviso)}</p>` : ""}${cuerpo}<p class="pie">Platanus · <a href="https://poker.platan.us">poker.platan.us</a></p></div></main></html>`;
};
const golpesAsistencia = new Map();                            // at most 20 answers per address every 10 minutes
function frenaAsistencia(ip) { const ahora = Date.now(), l = (golpesAsistencia.get(ip) || []).filter(t => ahora - t < 600e3); l.push(ahora); golpesAsistencia.set(ip, l); return l.length > 20; }

function pideAdmision(id, estado) {                            // → 'encolado' | 'repetido' | 'apagado' | 'nada'. Queues one decision's email (one per address); the send starts at once
  const f = porId.get(id); if (!f || f.eliminado || f.estado !== estado || !["", "error"].includes(f.admision)) return "nada";
  if (!ENVIO.activo) return "apagado";
  if (otraAdmitida.get(f.correo, f.id)) return "repetido";
  if (!encola.run(ya(), f.id, estado).changes) return "nada";
  if (estado === "aprobado") preparaPlazo(f.id);               // the approval email carries its deadline and the person's link
  admite({ ...porId.get(f.id), admision_intentos: 0 }).catch(e => console.error("admisión", f.id, e));
  return "encolado";
}
const lote = estado => f => { const r = f.getAll("id").map(Number).map(id => pideAdmision(id, estado)); return ahoraEs({ m: r.includes("apagado") ? "apagado" : "todos", n: r.filter(x => x === "encolado").length }); };
const ACCIONES = {                                             // POST /admin/<acción> with id=… → where to go next, with a message the list page writes
  "/admin/aprobar": (f, quien) => ahoraEs({ m: decide.run("aprobado", ya(), quien.correo, +f.get("id")).changes ? "aprobado" : "nada", id: +f.get("id") }),
  "/admin/rechazar": (f, quien) => ahoraEs({ m: decide.run("rechazado", ya(), quien.correo, +f.get("id")).changes ? "rechazado" : "nada", id: +f.get("id") }),
  "/admin/desaprobar": (f, quien) => ahoraEs({ m: desaprueba.run(ya(), quien.correo, +f.get("id")).changes ? "desaprobado" : "nada", id: +f.get("id") }),
  "/admin/enviar-aprobado": f => ahoraEs({ m: pideAdmision(+f.get("id"), "aprobado"), id: +f.get("id") }),
  "/admin/enviar-rechazado": f => ahoraEs({ m: pideAdmision(+f.get("id"), "rechazado"), id: +f.get("id") }),
  "/admin/enviar-aprobados": lote("aprobado"),
  "/admin/enviar-rechazados": lote("rechazado"),
  "/admin/eliminar": (f, quien) => ahoraEs({ m: elimina.run(ya(), quien.correo, +f.get("id")).changes ? "eliminado" : "nada", id: +f.get("id") }),
  "/admin/restaurar": f => ahoraEs({ m: restaura.run(+f.get("id")).changes ? "restaurado" : "nada", id: +f.get("id") }),
  "/admin/pedir-confirmacion": async f => ahoraEs({ m: await pideConfirmacion(+f.get("id")), id: +f.get("id") }),
  "/admin/llego": (f, quien) => ahoraEs({ m: marcaLlegada.run(ya(), quien.correo, +f.get("id")).changes ? "llego" : "nada", id: +f.get("id") }),
  "/admin/no-llego": f => ahoraEs({ m: quitaLlegada.run(+f.get("id")).changes ? "nollego" : "nada", id: +f.get("id") }),
  "/admin/borrar": f => { const g = porId.get(+f.get("id")), ok = borra.run(+f.get("id")).changes; if (ok) console.log(`borrado ${g.id} (eliminado el ${g.eliminado})`); return ahoraEs({ m: ok ? "borrado" : "nada" }); },
};
const VISIBLES = ["id", "creado", "nombre", "correo", "linkedin", "x", "nivel", "rol", "alimentacion", "aviso", "aviso_detalle", "estado", "estado_fecha", "estado_por",
  "admision", "admision_fecha", "admision_detalle", "eliminado", "eliminado_por", "asistencia", "asistencia_fecha", "confirmar_hasta", "recordatorios",
  "rut", "llego", "llego_por", "origen"];
const datosAdmin = quien => ({ yo: quien.correo, puestos: PUESTOS, correos: !!ENVIO.activo,
  filas: todas.all().map(f => ({ ...Object.fromEntries(VISIBLES.map(c => [c, f[c] ?? ""])), enlace: !!f.clave })) });   // `clave` never leaves: whoever has it answers for the person
const UNA = new Set(["aprobar", "rechazar", "desaprobar", "enviar-aprobado", "enviar-rechazado", "eliminar", "restaurar", "borrar", "pedir-confirmacion", "llego", "no-llego"]), VARIAS = new Set(["enviar-aprobados", "enviar-rechazados"]);
function avisoDe(q) {                                         // the message after an action: fixed words, and the person's name read from the database
  const m = q.get("m"), f = q.get("id") ? porId.get(+q.get("id")) : null, n = +q.get("n") || 0, quien = f ? f.nombre : "esa persona", d = f && DECISION[f.estado];
  return { aprobado: { texto: `Aprobaste a ${quien}. El correo de aprobado no sale hasta que lo envíes.` }, rechazado: { texto: `Marcaste que ${quien} no quedó. El correo no sale hasta que lo envíes.` },
    desaprobado: { texto: `${quien} vuelve a quedar por revisar.` }, encolado: { texto: `Enviando el ${d ? d.correo : "correo"} a ${quien}.` },
    todos: { texto: n ? `Enviando el correo a ${n} ${n === 1 ? "persona" : "personas"}.` : "No había a quién enviarle.", mal: !n },
    repetido: { texto: `${f ? f.correo : "Esa dirección"} ya recibió un correo de admisión desde otra inscripción: no se envió otro.`, mal: true },
    eliminado: { texto: `Eliminaste el registro de ${quien}. Queda abajo, en Eliminados, por si hay que restaurarlo.` }, restaurado: { texto: `${quien} vuelve a la lista.` },
    borrado: { texto: "Se borró el registro para siempre." },
    pedido: { texto: `Le pedimos a ${quien} que confirme otra vez, con plazo hasta el ${f && f.confirmar_hasta ? legible(f.confirmar_hasta) : "nuevo plazo"}.` },
    pedidofallo: { texto: `No se pudo mandar el pedido de confirmación a ${quien}: revisa el registro del servidor.`, mal: true },
    llego: { texto: `${quien} llegó.` }, nollego: { texto: `${quien} queda como que no ha llegado.` },
    apagado: { texto: "Los correos están apagados en el servidor: no se envió nada.", mal: true }, nada: { texto: "No había nada que hacer: esa fila ya estaba en otro paso.", mal: true } }[m] || null;
}
// A decision's email goes out like the confirmation: tried at once, then by the sweep after 1, 5 and 20 minutes when Mailgun says "later".
const pendientesAdm = db.prepare("SELECT * FROM inscripciones WHERE admision = 'pendiente' AND eliminado = '' ORDER BY id");
const tomaAdm = db.prepare("UPDATE inscripciones SET admision_intentos = admision_intentos + 1, admision_fecha = ? WHERE id = ? AND admision = 'pendiente' AND estado IN ('aprobado', 'rechazado') AND eliminado = '' AND admision_intentos = ?");
const cierraAdm = db.prepare("UPDATE inscripciones SET admision = ?, admision_fecha = ?, admision_detalle = ? WHERE id = ?"), anotaAdm = db.prepare("UPDATE inscripciones SET admision_detalle = ? WHERE id = ?");
const mensajeDecision = (f, opciones = {}) => ({ para: f.correo, ...DECISION[f.estado].hacer({ nombre: f.nombre }, { responder: !!ENVIO.responder,
  ...(f.estado === "aprobado" && f.clave && f.confirmar_hasta ? { confirmar: { url: `${SITIO}/asistencia/${f.clave}`, hasta: legible(f.confirmar_hasta) } } : {}), ...opciones }) });
async function admite(f) {
  if (f.admision_intentos >= INTENTOS) return cierraAdm.run("error", ya(), f.admision_detalle || "sin respuesta", f.id);
  if (!tomaAdm.run(ya(), f.id, f.admision_intentos).changes) return;
  let m; try { m = mensajeDecision(porId.get(f.id)); } catch (e) { return cierraAdm.run("error", ya(), "el correo no se pudo armar: " + String(e?.message || e).slice(0, 150), f.id); }
  const r = await enviar(m, ENVIO), n = f.admision_intentos + 1;
  if (r.ok) cierraAdm.run("enviado", ya(), r.id, f.id);
  else if (!r.reintentar || n >= INTENTOS) cierraAdm.run("error", ya(), r.error, f.id);
  else anotaAdm.run(r.error, f.id);
  console.log(`admisión ${f.id} (${f.estado}): ${r.ok ? "enviado " + r.id : `intento ${n} de ${INTENTOS}, ${r.reintentar && n < INTENTOS ? "se reintenta" : "queda en error"}: ${r.error}`}`);
}
let barriendoAdm = false;
export async function barrerAdmision(ahora = Date.now()) {     // → how many rows it tried, one after the other
  if (!ENVIO.activo || barriendoAdm) return 0; barriendoAdm = true; let n = 0;
  try { for (const f of pendientesAdm.all()) if (!f.admision_intentos || !(ahora - Date.parse(f.admision_fecha) < ESPERAS[Math.min(f.admision_intentos, ESPERAS.length) - 1])) { await admite(f).catch(e => console.error("admisión", f.id, e)); n++; } }
  finally { barriendoAdm = false; }
  return n;
}

// ---- the confirmation email. Only a sign-up that arrives while sending is on makes a pending row (aviso = ''), and only pending rows are sent on their own:
// once right after the answer, and again by barrer() when Mailgun failed or a restart left them halfway. One email per address: a second sign-up with an
// address that has its email, or is getting it, is `repetido`, so the form cannot be used to fill someone's inbox.
const ENVIO = configuracion(), DISENO = cargaDiseno();         // DISENO is a promise that never rejects: a broken design becomes the plain one
const INTENTOS = 4, ESPERAS = [60e3, 300e3, 1200e3], PAUSA = 400;   // a try right after the sign-up, then 1, 5 and 20 minutes later; after the fourth the row stays in `error`. PAUSA: between two messages of correo:anteriores
const ya = () => new Date().toISOString().slice(0, 19) + "Z";  // same shape as `creado`
const enCamino = db.prepare("SELECT 1 FROM inscripciones WHERE correo = ? AND aviso IN ('', 'enviado') LIMIT 1"), yaEnviado = db.prepare("SELECT 1 FROM inscripciones WHERE correo = ? AND aviso = 'enviado' LIMIT 1");
const pendientes = db.prepare("SELECT * FROM inscripciones WHERE aviso = '' AND eliminado = '' ORDER BY id");   // never `anterior`: those wait for the command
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
async function calendarios(mandar) {                          // calendario:confirmados [enviar]: the people who confirmed before the invitation existed, only when someone asks
  const lista = db.prepare("SELECT * FROM inscripciones WHERE estado = 'aprobado' AND asistencia = 'confirmado' AND eliminado = '' AND clave <> '' AND calendario <> 'enviado' ORDER BY id").all();
  if (!mandar) return console.log(`${lista.length} ${lista.length === 1 ? "persona confirmada" : "personas confirmadas"} sin la invitación de calendario:\n${lista.map(f => `  ${f.id} ${f.nombre}`).join("\n")}\nNo se envió nada. Para enviar: node server.mjs calendario:confirmados enviar`);
  if (!ENVIO.activo) { process.exitCode = 1; return console.log(`Correos apagados: falta ${ENVIO.faltan.join(", ")}. No se envió nada.`); }
  let bien = 0, i = 0;
  for (const f of lista) { if (i++) await new Promise(r => setTimeout(r, PAUSA)); if (await mandaCalendario(f.id) === "enviado") bien++; }
  console.log(`Enviadas ${bien} de ${lista.length}.`); if (bien < lista.length) process.exitCode = 1;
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
    if (ruta === "/api/llegada") return req.method === "GET"     // the door, for other systems: counts only, from any site
      ? manda(200, { ...cuentasLlegada(todas.all()), ahora: Date.now() }, { "access-control-allow-origin": "*" }) : manda(405, { error: "Método no permitido." }, { allow: "GET" });
    if (ruta === "/api/reloj") return req.method === "GET" ? manda(200, relojPublico()) : manda(405, { error: "Método no permitido." }, { allow: "GET" });
    const cal = ruta.match(/^\/asistencia\/([A-Za-z0-9_-]{20,40})\/platanus-poker-night\.ics$/);
    if (cal && req.method === "GET") {                          // the event for the person's calendar: read only, like the page
      const f = porClave.get(cal[1]);
      if (!f || f.eliminado || f.estado !== "aprobado") { res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); return res.end("No existe."); }
      res.writeHead(200, { "content-type": "text/calendar; charset=utf-8; method=PUBLISH", "content-disposition": `attachment; filename="${ARCHIVO}"`, "cache-control": "no-store", "x-robots-tag": "noindex" });
      return res.end(ics({ id: f.id, url: urlAsistencia(f) }));
    }
    const asis = ruta.match(/^\/asistencia\/([A-Za-z0-9_-]{20,40})$/);
    if (asis || ruta.startsWith("/asistencia")) {                 // the attendance page: GET shows it (mail scanners open links, so a GET never changes anything), POST answers
      const pag = (codigo, texto) => { res.writeHead(codigo, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "x-frame-options": "DENY", "referrer-policy": "same-origin" }); res.end(texto); };
      const f = asis ? porClave.get(asis[1]) : null, vale = f && !f.eliminado && f.estado === "aprobado" ? f : null;
      const q = new URL(req.url, "http://x").searchParams;
      if (req.method === "POST") {
        const de = req.headers.origin || req.headers.referer; let propio = true; try { if (de) propio = new URL(de).host === req.headers.host; } catch { propio = false; }
        if (!propio) return pag(403, paginaAsistencia(vale, "No pudimos guardar tu respuesta desde ahí: vuelve a abrir el enlace del correo."));
        if (frenaAsistencia(ipDe(req))) return pag(429, paginaAsistencia(vale, "Demasiados intentos. Prueba en unos minutos."));
        let b; try { b = new URLSearchParams(await cuerpo(req)); } catch { return pag(400, paginaAsistencia(vale)); }
        if (!vale) return pag(404, paginaAsistencia(null));
        const r = b.get("r"), plazo = Date.parse(vale.confirmar_hasta), ahora = Date.now();
        let confirmo = false;
        if (r === "si" && vale.asistencia === "" && ahora < plazo) { responde.run("confirmado", ya(), vale.id); console.log(`asistencia ${vale.id}: confirmó`); confirmo = true; }
        else if (r === "no" && ["", "confirmado", "vencido"].includes(vale.asistencia)) { responde.run("no_va", ya(), vale.id); console.log(`asistencia ${vale.id}: no va`); }
        res.writeHead(303, { location: ruta, "cache-control": "no-store" }); res.end();
        if (confirmo) mandaCalendario(vale.id).catch(e => console.error("calendario", vale.id, e));   // after the answer and not awaited, like the sign-up's email
        return;
      }
      return pag(vale ? 200 : 404, paginaAsistencia(vale, "", q.get("r") || ""));
    }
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
      const html = (codigo, texto, extra = {}) => { res.writeHead(codigo, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "x-frame-options": "DENY", "referrer-policy": "same-origin", ...extra }); res.end(texto); };   // same-origin: the admin's own forms carry their Origin, nothing leaves for other sites
      const va = (a, extra = {}) => { res.writeHead(303, { location: a, "cache-control": "no-store", ...extra }); res.end(); };
      const app = ruta.match(/^\/admin\/app\/(assets\/[\w-]+\.(js|css))$/);
      if (app) {                                                 // the built app's files: no data in them, and the sign-in page needs its stylesheet
        let b; try { b = readFileSync(join(APP, app[1])); } catch { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); return res.end("No existe."); }
        res.writeHead(200, { "content-type": TIPOS[app[2]], "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" }); return res.end(b);
      }
      if (ruta === "/admin/login" && req.method === "GET") return admin(req) ? va("/admin") : html(200, paginaEntrar());
      if (ruta === "/admin/login" && req.method === "POST") {
        if (frenaEntrada(ipDe(req))) return html(429, paginaEntrar("Demasiados intentos. Espera unos minutos."));
        let f; try { f = new URLSearchParams(await cuerpo(req)); } catch { return html(400, paginaEntrar("Datos inválidos.")); }
        const correo = limpio(f.get("correo"), 200), token = entra(correo, String(f.get("clave") || "").slice(0, 200));
        if (!token) { console.log("entrada fallida", correo); return html(401, paginaEntrar("Correo o contraseña incorrectos.", correo)); }
        return va("/admin", { "set-cookie": pon(token, DIAS * 86400) });
      }
      if (ruta === "/admin/logout" && req.method === "POST") { const t = galleta(req); if (t) db.prepare("DELETE FROM sesiones WHERE token = ?").run(sha(t)); return va("/admin/login", { "set-cookie": pon("", 0) }); }
      const json = (codigo, obj) => { res.writeHead(codigo, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" }); res.end(JSON.stringify(obj)); };
      const quien = admin(req);
      if (ruta.startsWith("/admin/api/")) {                      // the app's two calls. Signed out: a 401 it turns into the sign-in page
        if (!quien) return json(401, { error: "Tu sesión terminó." });
        if (ruta === "/admin/api/datos" && req.method === "GET") return json(200, datosAdmin(quien));
        if (ruta === "/admin/api/reloj" && req.method === "POST") {   // a button of the clock's panel: same checks as the app's actions
          const de = req.headers.origin || req.headers.referer; let propio = !!de; try { if (de) propio = new URL(de).host === req.headers.host; } catch { propio = false; }
          if (!propio) return json(403, { error: "Prohibido." });
          if (!/^application\/json/.test(req.headers["content-type"] || "")) return json(415, { error: "Se espera JSON." });
          let b; try { b = JSON.parse(await cuerpo(req)); } catch { return json(400, { error: "Datos inválidos." }); }
          const ahora = Date.now(), e = aplica(leeReloj(), b, ahora);
          if (e.error) return json(422, { error: e.error, ...relojPublico(ahora) });
          guardaReloj(e); console.log(`reloj: ${String(b.accion).slice(0, 20)} por ${quien.correo} → nivel ${e.i + 1}${e.corre ? "" : " (detenido)"}`);
          return json(200, { ...avanza(e, ahora), ahora });
        }
        if (ruta === "/admin/api/fichas" && req.method === "GET") return json(200, vistaFichas());
        if (ruta === "/admin/api/fichas" && req.method === "POST") {   // a tap in "Entradas y recompras": same checks as the clock's buttons
          const de = req.headers.origin || req.headers.referer; let propio = !!de; try { if (de) propio = new URL(de).host === req.headers.host; } catch { propio = false; }
          if (!propio) return json(403, { error: "Prohibido." });
          if (!/^application\/json/.test(req.headers["content-type"] || "")) return json(415, { error: "Se espera JSON." });
          let b; try { b = JSON.parse(await cuerpo(req)); } catch { return json(400, { error: "Datos inválidos." }); }
          const antes = leeFichas(), v = vistaFichas(antes), inscritos = Object.fromEntries(v.jugadores.filter(j => j.id[0] === "i").map(j => [j.id, j.nombre]));
          const e = aplicaFichas(antes, b, quien.correo, Date.now(), inscritos);   // read, apply and write with no await between: two taps at once never lose one
          if (e.error) return json(422, { error: e.error, ...v });
          if (e !== antes) { guardaFichas(e); try { anuncia(antes, e, b.jugador, inscritos[b.jugador] || e.jugadores[b.jugador]?.nombre || ""); } catch {} }
          console.log(`fichas: ${String(b?.accion).slice(0, 20)} por ${quien.correo}`);
          return json(200, vistaFichas(e));
        }
        if (ruta === "/admin/api/agregar" && req.method === "POST") {   // someone at the door who never signed up: approved, arrived, and never written to
          const de = req.headers.origin || req.headers.referer; let propio = !!de; try { if (de) propio = new URL(de).host === req.headers.host; } catch { propio = false; }
          if (!propio) return json(403, { error: "Prohibido." });
          if (!/^application\/json/.test(req.headers["content-type"] || "")) return json(415, { error: "Se espera JSON." });
          let b; try { b = JSON.parse(await cuerpo(req)); } catch { return json(400, { error: "Datos inválidos." }); }
          const v = colado(b); if (v.error) return json(422, { error: v.error });
          const { nombre, rut, correo } = v.datos;
          const otra = todas.all().find(f => !f.eliminado && f.estado === "aprobado" && ((rut && f.rut === rut) || (correo && f.correo === correo)));
          if (otra) return json(409, { error: `${otra.nombre} ya está en la lista con ${rut && otra.rut === rut ? "ese RUT" : "ese correo"}: márcalo en Entrada.` });
          const t = ya(), id = Number(insertaColado.run(nombre, correo, rut, t, t, quien.correo, t, t, quien.correo).lastInsertRowid);
          console.log(`puerta: ${id} agregado por ${quien.correo}`);
          return json(200, { aviso: { texto: `Agregaste a ${nombre}. Quedó como que llegó.` }, id, datos: datosAdmin(quien) });
        }
        if (ruta === "/admin/api/accion" && req.method === "POST") {
          const de = req.headers.origin || req.headers.referer; let propio = !!de; try { if (de) propio = new URL(de).host === req.headers.host; } catch { propio = false; }
          if (!propio) return json(403, { error: "Prohibido." });   // fetch always says where it comes from; JSON from another site would need a preflight too
          if (!/^application\/json/.test(req.headers["content-type"] || "")) return json(415, { error: "Se espera JSON." });
          let b; try { b = JSON.parse(await cuerpo(req)); } catch { return json(400, { error: "Datos inválidos." }); }
          const accion = String(b?.accion || ""), ids = Array.isArray(b?.ids) ? b.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0).slice(0, 1000) : [];
          if (!(UNA.has(accion) ? ids.length === 1 : VARIAS.has(accion))) return json(400, { error: "Esa acción no existe." });
          const destino = await ACCIONES["/admin/" + accion](new URLSearchParams(ids.map(i => ["id", String(i)])), quien);   // the forms' own code, and its message
          return json(200, { aviso: avisoDe(new URL(destino, "http://x").searchParams), datos: datosAdmin(quien) });
        }
        return json(404, { error: "No existe." });
      }
      if (!quien) return va("/admin/login");
      if (ruta === "/admin/reloj" && req.method === "GET") return html(200, PANEL_RELOJ);
      if (req.method === "POST" && ACCIONES[ruta]) {            // a button of the admin: only from a page of this same site (the cookie is SameSite=Lax too)
        const de = req.headers.origin || req.headers.referer; let propio = true; try { if (de) propio = new URL(de).host === req.headers.host; } catch { propio = false; }
        if (!propio) return html(403, "Prohibido.");
        let f; try { f = new URLSearchParams(await cuerpo(req)); } catch { return va("/admin"); }
        return va(await ACCIONES[ruta](f, quien));
      }
      const filas = todas.all();
      if (ruta === "/admin.csv") { const cols = ["id", "creado", "nombre", "correo", "linkedin", "x", "nivel", "rol", "alimentacion", "aviso", "aviso_fecha", "aviso_detalle", "aviso_intentos", "estado", "estado_fecha", "estado_por", "admision", "admision_fecha", "admision_detalle", "admision_intentos", "eliminado", "eliminado_por", "asistencia", "asistencia_fecha", "confirmar_hasta", "recordatorios", "origen", "rut", "llego", "llego_por"]; res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="inscripciones-poker.csv"', "cache-control": "no-store" }); return res.end("﻿" + [cols.join(","), ...filas.map(f => cols.map(c => csv(f[c])).join(","))].join("\n") + "\n"); }
      const q = new URL(req.url, "http://x").searchParams;
      for (const [estado, d] of Object.entries(DECISION)) {
        if (ruta === d.lote) return html(200, paginaConfirma(sinCorreo(filas, estado), estado));
        if (ruta === d.ver) { const f = porId.get(+q.get("id")); return html(200, d.hacer({ nombre: (f || MUESTRA).nombre }, { sitio: "", responder: !!ENVIO.responder,   // with this person's link and deadline, or a made-up one
          ...(estado === "aprobado" ? { confirmar: f && f.clave && f.confirmar_hasta ? { url: `${SITIO}/asistencia/${f.clave}`, hasta: legible(f.confirmar_hasta) } : { url: "#", hasta: legible(new Date(plazoDesde(Date.now())).toISOString()) } } : {}) }).html); }   // the email as it would go out: for one person with ?id=…, else with made-up data
      }
      if (ruta === "/admin/borrar") { const f = porId.get(+q.get("id")); return html(200, paginaBorrar(f && f.eliminado ? f : null)); }
      if (ruta === "/admin" && appPagina) return html(200, appPagina);
      if (ruta !== LISTA && ruta !== "/admin") return va("/admin");
      return html(200, paginaLista(quien, filas, avisoDe(new URL(req.url, "http://x").searchParams)));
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
    const barre = () => barrer().then(() => barrerAdmision()).then(() => barrerAsistencia()).catch(e => console.error("barrido", e));
    if (ENVIO.activo) { barre(); setInterval(barre, 30e3); }    // at the start for what a restart left pending, then every 30 s for the retries
  });
  else if (orden === "admin:create" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo || "")) console.log(`Admin listo: ${correo}\nContraseña: ${creaAdmin(correo, clave)}\nEntrar en https://poker.platan.us/admin`);
  else if (orden === "admin:list") for (const a of db.prepare("SELECT correo, creado FROM admins ORDER BY id").all()) console.log(a.correo, a.creado);
  else if (orden === "admin:delete" && correo) console.log(db.prepare("DELETE FROM admins WHERE correo = ?").run(correo).changes ? "Eliminado" : "No existía", correo);
  else if (orden === "correo:probar" && enviable(correo) && !clave) { const r = await enviar(await mensaje({ ...MUESTRA, correo }), ENVIO, { copia: false }), d = await DISENO; console.log(r.ok ? `Enviado a ${correo} con el diseño ${d.diseno}${d.motivo ? ` (${d.motivo})` : ""}: ${r.id}` : `No se envió: ${r.error}`); if (!r.ok) process.exitCode = 1; }
  else if ((orden === "aprobado:probar" || orden === "rechazado:probar") && enviable(correo) && !clave) { const r = await enviar(mensajeDecision({ ...MUESTRA, correo, estado: orden.split(":")[0], clave: "ejemplo-de-enlace-de-prueba", confirmar_hasta: new Date(plazoDesde(Date.now())).toISOString() }), ENVIO, { copia: false }); console.log(r.ok ? `Enviado a ${correo}: ${r.id}` : `No se envió: ${r.error}`); if (!r.ok) process.exitCode = 1; }
  else if (orden === "correo:anteriores" && (!correo || correo === "enviar") && !clave) await anteriores(correo === "enviar");   // here `correo` is only the second word
  else if (orden === "calendario:confirmados" && (!correo || correo === "enviar") && !clave) await calendarios(correo === "enviar");
  else if (orden === "calendario:probar" && enviable(correo) && !clave) { const r = await enviar({ para: correo, ...correoConfirmado({ nombre: MUESTRA.nombre }, { url: `${SITIO}/asistencia/ejemplo-de-enlace-de-prueba`, id: 0 }) }, ENVIO, { copia: false }); console.log(r.ok ? `Enviado a ${correo}: ${r.id}` : `No se envió: ${r.error}`); if (!r.ok) process.exitCode = 1; }
  else console.log("Uso: node server.mjs admin:create <correo> [contraseña] | admin:list | admin:delete <correo> | correo:probar <destino> | correo:anteriores [enviar] | aprobado:probar <destino> | rechazado:probar <destino> | calendario:confirmados [enviar] | calendario:probar <destino>");
}
