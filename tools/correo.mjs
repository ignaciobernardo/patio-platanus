// Local preview of the sign-up emails. Sends nothing: it only writes files.
//   node tools/correo.mjs            every design in deploy-poker/api/correos/*.mjs
//   → web/correo/<diseño>.html (the email as it is sent), <diseño>.txt (subject + plain text) and web/correo/index.html
//   seen at http://localhost:8144/web/correo/
import { readdirSync, writeFileSync, mkdirSync } from "fs";
const ROOT = new URL("..", import.meta.url).pathname, DIR = ROOT + "deploy-poker/api/correos/", OUT = ROOT + "web/correo/";
mkdirSync(OUT, { recursive: true });
// a made-up person, the same one the tests use
const datos = { nombre: "Ana Pérez", correo: "ana@ejemplo.com", linkedin: "linkedin.com/in/ana", x: "ana", nivel: "medium", rol: "founder, hacker", alimentacion: "vegana" };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hechos = [];
for (const f of readdirSync(DIR).filter(f => f.endsWith(".mjs")).sort()) {
  const slug = f.slice(0, -4);
  try {
    const m = await import(DIR + f + "?" + Date.now());
    const c = m.correoRegistro(datos, { sitio: "http://localhost:8144/deploy-poker/site", responder: true });
    writeFileSync(OUT + slug + ".html", c.html); writeFileSync(OUT + slug + ".txt", `Asunto: ${c.asunto}\n\n${c.texto}\n`);
    hechos.push({ slug, nombre: m.nombre || slug, asunto: c.asunto, kb: (Buffer.byteLength(c.html) / 1024).toFixed(1) });
    console.log("ok", slug, (Buffer.byteLength(c.html) / 1024).toFixed(1) + " KB");
  } catch (e) { console.log("FALLA", slug, String(e && e.stack || e).slice(0, 400)); }
}
const CONFIRMAR = { url: "https://poker.platan.us/asistencia/ejemplo", hasta: "miércoles 16 de diciembre a las 10:00" };   // a made-up link and deadline, for the preview
for (const [slug, archivo, fn, titulo, extra] of [["aprobado", "aprobado.mjs", "correoAprobado", "Correo de aprobado", { confirmar: CONFIRMAR }], ["recordatorio", "aprobado.mjs", "correoAprobado", "Recordatorio para confirmar", { confirmar: CONFIRMAR, recordatorio: true }], ["rechazado", "rechazado.mjs", "correoRechazado", "Correo de no quedó", {}], ["confirmado", "calendario.mjs", "correoConfirmado", "Confirmado, con la invitación de calendario", { url: "https://poker.platan.us/asistencia/ejemplo", id: 0 }]]) {   // the admission emails, shown with the others
  const m = await import(ROOT + "deploy-poker/api/" + archivo + "?" + Date.now()), c = m[fn](datos, { sitio: "http://localhost:8144/deploy-poker/site", responder: true, ...extra });
  writeFileSync(OUT + slug + ".html", c.html); writeFileSync(OUT + slug + ".txt", `Asunto: ${c.asunto}\n\n${c.texto}\n`);
  hechos.push({ slug, nombre: titulo, asunto: c.asunto, kb: (Buffer.byteLength(c.html) / 1024).toFixed(1) }); console.log("ok", slug);
}
writeFileSync(OUT + "index.html", `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Correos · Poker Night</title>
<style>body{margin:0;padding:40px 40px 80px;background:#0c0c0c;color:#f4f4f0;font:15px/1.45 "Ubuntu","Helvetica Neue",Arial,sans-serif}h1{font-size:22px;margin:0 0 6px}p{margin:0 0 4px;color:#a8a8a0}
section{margin-top:56px}h2{font-size:18px;margin:0 0 4px}.par{display:flex;gap:32px;align-items:flex-start;margin-top:20px;flex-wrap:wrap}iframe{border:0;background:#fff;height:1100px}a{color:#FFEC40}</style>
<h1>Correo al inscribirse</h1><p>Vista local con datos de ejemplo. No se envía nada.</p>
${hechos.map(h => `<section><h2>${esc(h.nombre)}</h2><p>Asunto: ${esc(h.asunto)}</p><p>${h.kb} KB · <a href="${h.slug}.html">solo el correo</a> · <a href="${h.slug}.txt">texto plano</a></p>
<div class="par"><iframe src="${h.slug}.html" width="640" title="${esc(h.nombre)}, escritorio"></iframe><iframe src="${h.slug}.html" width="375" title="${esc(h.nombre)}, teléfono"></iframe></div></section>`).join("\n")}
</html>`);
console.log(hechos.length, "diseños → http://localhost:8144/web/correo/");
