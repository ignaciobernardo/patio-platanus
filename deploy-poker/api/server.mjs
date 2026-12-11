// Sign-ups for Platanus Poker Night. One file, no dependencies: Node's own http and sqlite.
//   POST /api/inscripciones   the form on the page (JSON)
//   GET  /api/health          for the container health check
//   GET  /admin, /admin.csv   the list, behind HTTP Basic (any user, password = ADMIN_TOKEN). Off when ADMIN_TOKEN is unset.
// Env: PORT (8145), DB_PATH (./data/inscripciones.db), ADMIN_TOKEN, CORS_ORIGIN (local development only).
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { timingSafeEqual } from "node:crypto";

const PORT = +(process.env.PORT || 8145), DB_PATH = process.env.DB_PATH || "./data/inscripciones.db";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "", CORS = process.env.CORS_ORIGIN || "";
const NIVELES = ["nunca jugué", "beginner", "medium", "pro"], ROLES = ["inversor", "founder", "hacker"];

if (DB_PATH !== ":memory:") mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS inscripciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creado TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  nombre TEXT NOT NULL, correo TEXT NOT NULL DEFAULT '', linkedin TEXT NOT NULL DEFAULT '', x TEXT NOT NULL DEFAULT '',
  nivel TEXT NOT NULL, rol TEXT NOT NULL DEFAULT '', alimentacion TEXT NOT NULL DEFAULT ''
);`);
if (!db.prepare("PRAGMA table_info(inscripciones)").all().some(c => c.name === "correo")) db.exec("ALTER TABLE inscripciones ADD COLUMN correo TEXT NOT NULL DEFAULT ''");   // databases made before the field existed
const insertar = db.prepare("INSERT INTO inscripciones (nombre, correo, linkedin, x, nivel, rol, alimentacion) VALUES (?, ?, ?, ?, ?, ?, ?)");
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
function admin(req) {
  if (!ADMIN_TOKEN) return false;
  const m = /^Basic (.+)$/.exec(req.headers.authorization || ""); if (!m) return false;
  const clave = Buffer.from(m[1], "base64").toString("utf8").split(":").slice(1).join(":"), a = Buffer.from(clave), b = Buffer.from(ADMIN_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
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
      insertar.run(datos.nombre, datos.correo, datos.linkedin, datos.x, datos.nivel, datos.rol, datos.alimentacion);
      return manda(201, { ok: true });
    }
    if (ruta === "/admin" || ruta === "/admin.csv") {
      if (!ADMIN_TOKEN) return manda(404, { error: "No existe." });
      if (!admin(req)) { res.writeHead(401, { "www-authenticate": 'Basic realm="Poker Night", charset="UTF-8"', "cache-control": "no-store" }); return res.end("Clave requerida."); }
      const filas = todas.all(), cols = ["id", "creado", "nombre", "correo", "linkedin", "x", "nivel", "rol", "alimentacion"];
      if (ruta === "/admin.csv") { res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="inscripciones-poker.csv"', "cache-control": "no-store" }); return res.end("﻿" + [cols.join(","), ...filas.map(f => cols.map(c => csv(f[c])).join(","))].join("\n") + "\n"); }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" });
      return res.end(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Inscripciones Poker Night</title>
<style>body{margin:0;padding:32px clamp(16px,4vw,56px);background:#0a0a0a;color:#fff;font:15px/1.45 system-ui,sans-serif}h1{font-size:22px;margin:0 0 4px}p{margin:0 0 24px}a{color:#FFEC40}div{overflow-x:auto}table{border-collapse:collapse;min-width:100%}th,td{text-align:left;padding:8px 18px 8px 0;vertical-align:top;white-space:nowrap}th{color:#FFEC40;font-weight:700}td:nth-child(3){font-weight:700}</style>
<h1>Inscripciones Poker Night 2026</h1><p>${filas.length} ${filas.length === 1 ? "persona" : "personas"}. <a href="/admin.csv">Descargar CSV</a></p>
<div><table><thead><tr>${cols.map(c => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${filas.map(f => `<tr>${cols.map(c => `<td>${esc(f[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></html>`);
    }
    manda(404, { error: "No existe." });
  } catch (e) { console.error(e); if (!res.headersSent) manda(500, { error: "Error del servidor." }); else res.end(); }
});
if (import.meta.url === `file://${process.argv[1]}`) servidor.listen(PORT, () => console.log(`inscripciones en :${PORT}, base ${DB_PATH}, admin ${ADMIN_TOKEN ? "con clave" : "apagado"}`));
