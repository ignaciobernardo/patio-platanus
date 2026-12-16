// Sends one email through Mailgun, with nothing but Node. Two ways, picked by the variables that are set:
//   SMTP, the way Platanus' other event apps do (hack, forum): smtp.mailgun.org:587 with STARTTLS and the domain's SMTP login.
//     MAILGUN_SMTP_USER, MAILGUN_SMTP_PASS (both, or this way is not used), MAILGUN_SMTP_HOST (smtp.mailgun.org), MAILGUN_SMTP_PORT (587),
//     MAILGUN_SMTP_SECURE (true or 1: TLS from the first byte, as on port 465; otherwise STARTTLS, which is then required).
//   The HTTP API: POST {MAILGUN_BASE_URL}/v3/{MAILGUN_DOMAIN}/messages with Basic auth "api:<key>".
//     MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_BASE_URL (https://api.mailgun.net).
// For both: MAIL_FROM (required; without it, or without the login or the key, sending is off), MAIL_REPLY_TO (optional: where answers go),
// MAIL_BCC (optional: one address that gets a blind copy of every confirmation).
// Nothing here knows about poker or the database: server.mjs decides who gets what and keeps the outcome.
import net from "node:net";
import tls from "node:tls";
import { randomBytes } from "node:crypto";
const corto = s => String(s).replace(/\s+/g, " ").trim().slice(0, 200);
const ascii = s => /^[\x20-\x7e]*$/.test(s);

// One address and nothing else. validar() in server.mjs lets "x<ana@ejemplo.com>" and "ana@ejemplo.com,x" through, and Mailgun would deliver both to ana:
// the same inbox written many ways would get around the one-email-per-address rule. Anything with list or display-name characters is not sent.
export const enviable = d => typeof d === "string" && d.length <= 200 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/.test(d);

export function configuracion(env = process.env) {            // → { activo, faltan, transporte, dominio, de, responder, copia, plazo, … } and the key or password, hidden
  const v = k => String(env[k] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();   // an env file read without a parser leaves the quotes in
  const comun = { de: v("MAIL_FROM"), responder: v("MAIL_REPLY_TO"), copia: enviable(v("MAIL_BCC")) ? v("MAIL_BCC") : "" };
  const oculta = (c, valor) => Object.defineProperty(c, "llave", { value: valor, enumerable: false });   // not enumerable: logging or serialising the configuration never shows it
  if (v("MAILGUN_SMTP_USER") || v("MAILGUN_SMTP_PASS")) {
    const faltan = ["MAILGUN_SMTP_USER", "MAILGUN_SMTP_PASS", "MAIL_FROM"].filter(k => !v(k)), usuario = v("MAILGUN_SMTP_USER");
    return oculta({ activo: !faltan.length, faltan, transporte: "smtp", host: v("MAILGUN_SMTP_HOST") || "smtp.mailgun.org", puerto: +v("MAILGUN_SMTP_PORT") || 587,
      seguro: /^(1|true)$/i.test(v("MAILGUN_SMTP_SECURE")), usuario, dominio: usuario.split("@")[1] || "", ...comun, plazo: 20000 }, v("MAILGUN_SMTP_PASS"));
  }
  const faltan = ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAIL_FROM"].filter(k => !v(k));
  return oculta({ activo: !faltan.length, faltan, transporte: "api", dominio: v("MAILGUN_DOMAIN"), base: (v("MAILGUN_BASE_URL") || "https://api.mailgun.net").replace(/\/+$/, ""), ...comun, plazo: 10000 }, v("MAILGUN_API_KEY"));
}

// → { ok: true, id } or { ok: false, error, reintentar }. Never throws. `reintentar` says whether trying later can help:
// yes for the network, a timeout and what the server calls temporary (5xx and 429 over HTTP, 4xx over SMTP); no for a bad login, an
// unverified sender or a rejected address. copia: false leaves the blind copy out (a test message is nobody else's business).
// adjuntos: [{ nombre, tipo, contenido }] (the calendar invitation), after the text and the HTML.
export async function enviar({ para, asunto, texto, html, adjuntos = [] }, cfg = configuracion(), { copia = true } = {}) {
  if (!cfg.activo) return { ok: false, error: `correos apagados: falta ${cfg.faltan.join(", ")}`, reintentar: false };
  if (!enviable(para)) return { ok: false, error: "dirección no admitida para envío", reintentar: false };
  const oculta = copia && cfg.copia && cfg.copia.toLowerCase() !== para.toLowerCase() ? cfg.copia : "";
  try {
    if (cfg.transporte === "smtp") { const m = mime({ de: cfg.de, para, responder: cfg.responder, asunto, texto, html, adjuntos }); return await smtp(cfg, m.sobre, [para, ...(oculta ? [oculta] : [])], m.datos, m.id); }
    const campos = adjuntos.length ? new FormData() : new URLSearchParams();   // files go as a multipart form
    for (const [k, v] of [["from", cfg.de], ["to", para], ["subject", asunto], ["text", texto], ["html", html], ...(cfg.responder ? [["h:Reply-To", cfg.responder]] : []), ...(oculta ? [["bcc", oculta]] : [])]) campos.append(k, v);
    for (const a of adjuntos) campos.append("attachment", new Blob([a.contenido], { type: una(a.tipo) }), archivo(a.nombre));
    const r = await fetch(`${cfg.base}/v3/${encodeURIComponent(cfg.dominio)}/messages`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(cfg.plazo),   // the timeout covers the body too
      headers: { authorization: "Basic " + Buffer.from("api:" + cfg.llave).toString("base64") }, body: campos });
    const cuerpo = await r.text(); let j = null; try { j = JSON.parse(cuerpo); } catch {}
    if (r.ok) return { ok: true, id: corto(j?.id || "") };
    return { ok: false, error: corto(`${r.status} ${j?.message || cuerpo || r.statusText}`), reintentar: r.status === 429 || r.status >= 500 };
  } catch (e) {
    return { ok: false, error: corto(e?.name === "TimeoutError" ? `sin respuesta en ${cfg.plazo / 1000} s` : `red: ${e?.cause?.code || e?.code || e?.message || e}`), reintentar: true };
  }
}

// ---- the message as it travels over SMTP: headers, then the text and the HTML as alternatives, both in base64 (any character, short lines)
const una = s => String(s).replace(/[\r\n]+/g, " ").trim();    // a header is one line: nothing that came from outside can start another
const b64 = s => Buffer.from(String(s), "utf8").toString("base64");
function palabra(s) {                                          // a header's text: as it is when plain, as RFC 2047 encoded words when it has accents
  s = una(s); if (ascii(s)) return s;
  const trozos = []; let t = "";
  for (const c of s) { if (Buffer.byteLength(t + c) > 42) { trozos.push(t); t = ""; } t += c; }   // cut between characters, each word under 75 bytes
  if (t) trozos.push(t);
  return trozos.map(x => `=?UTF-8?B?${b64(x)}?=`).join("\r\n ");
}
function direccion(s) { s = una(s); const m = s.match(/^"?([^"<]*?)"?\s*<([^<>\s]+)>$/); return m ? { nombre: m[1].trim(), correo: m[2] } : { nombre: "", correo: s }; }   // "Name <a@b>" or a bare address
const cabecera = d => d.nombre ? `${ascii(d.nombre) ? `"${d.nombre.replace(/["\\]/g, "")}"` : palabra(d.nombre)} <${d.correo}>` : `<${d.correo}>`;
const archivo = n => una(n).replace(/[^\w.-]/g, "_").slice(0, 80) || "adjunto";   // a file name that cannot break its header
export function mime({ de, para, responder, asunto, texto, html, adjuntos = [] }) {   // → { sobre: the sender's bare address, id, datos: the message }
  const d = direccion(de), marca = "=_" + randomBytes(12).toString("hex"), mezcla = "=_" + randomBytes(12).toString("hex"), id = `<${randomBytes(16).toString("hex")}@${d.correo.split("@")[1] || "localhost"}>`;
  const lineas = cuerpo => b64(cuerpo).replace(/.{1,76}/g, "$&\r\n");
  const parte = (tipo, cuerpo) => `--${marca}\r\nContent-Type: ${tipo}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lineas(cuerpo)}`;
  const alternativas = parte("text/plain", texto) + parte("text/html", html) + `--${marca}--\r\n`;
  const cab = [`From: ${cabecera(d)}`, `To: <${una(para)}>`, ...(responder ? [`Reply-To: ${cabecera(direccion(responder))}`] : []), `Subject: ${palabra(asunto)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`, `Message-ID: ${id}`, "MIME-Version: 1.0",
    adjuntos.length ? `Content-Type: multipart/mixed; boundary="${mezcla}"` : `Content-Type: multipart/alternative; boundary="${marca}"`];
  if (!adjuntos.length) return { sobre: d.correo, id, datos: cab.join("\r\n") + "\r\n\r\n" + alternativas };
  // with files: the two alternatives inside a mixed message, then each file
  const adjunto = a => `--${mezcla}\r\nContent-Type: ${una(a.tipo)};\r\n name="${archivo(a.nombre)}"\r\nContent-Disposition: attachment;\r\n filename="${archivo(a.nombre)}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${lineas(a.contenido)}`;
  return { sobre: d.correo, id, datos: cab.join("\r\n") + "\r\n\r\n" + `--${mezcla}\r\nContent-Type: multipart/alternative; boundary="${marca}"\r\n\r\n` + alternativas + adjuntos.map(adjunto).join("") + `--${mezcla}--\r\n` };
}

// ---- the conversation with the server. The password only travels inside TLS: without STARTTLS the conversation stops before the login
// (a server on this same machine is the one exception: that is how the tests talk to theirs).
const aqui = h => h === "127.0.0.1" || h === "localhost" || h === "::1";
function smtp(cfg, sobre, destinos, datos, id) {
  return new Promise(resuelve => {
    let s, buf = "", espera = null, hecho = false, etapa = "conexión";
    const fin = r => {                                         // once: the answer, and the connection closed (politely when all went well)
      if (hecho) return; hecho = true; clearTimeout(reloj);
      try { if (r.ok) { s.end("QUIT\r\n"); setTimeout(() => s.destroy(), 2000).unref(); } else s?.destroy(); } catch {}
      resuelve(r);
    };
    const falla = (error, reintentar) => fin({ ok: false, error: corto(error), reintentar });
    const reloj = setTimeout(() => falla(`sin respuesta en ${cfg.plazo / 1000} s (${etapa})`, true), cfg.plazo);
    const trata = () => {                                      // a whole answer: lines "250-…" and then "250 …"
      if (!espera) return; const ls = buf.split("\r\n");
      for (let i = 0; i < ls.length - 1; i++) if (/^\d{3}( |$)/.test(ls[i])) { buf = ls.slice(i + 1).join("\r\n"); const e = espera; espera = null; return e({ codigo: +ls[i].slice(0, 3), texto: ls.slice(0, i + 1).join(" | ") }); }
    };
    const lee = () => new Promise(ok => { espera = ok; trata(); });
    const oye = z => { z.setEncoding("utf8"); z.on("data", t => { buf += t; trata(); }); z.on("error", e => falla(`red: ${e.code || e.message}`, true)); z.on("close", () => falla(`conexión cerrada (${etapa})`, true)); };
    const di = (linea, nombre) => { etapa = nombre; s.write(linea + "\r\n"); return lee(); };
    const mal = r => falla(`${etapa}: ${r.texto}`, r.codigo < 500);   // 4xx is "try later", 5xx is "no"
    (async () => {
      s = cfg.seguro ? tls.connect({ host: cfg.host, port: cfg.puerto, servername: cfg.host }) : net.connect({ host: cfg.host, port: cfg.puerto }); oye(s);
      let r = await lee(); if (r.codigo !== 220) return mal(r);
      r = await di("EHLO poker.platan.us", "EHLO"); if (r.codigo !== 250) return mal(r);
      if (!cfg.seguro) {
        if (/\bSTARTTLS\b/i.test(r.texto)) {
          r = await di("STARTTLS", "STARTTLS"); if (r.codigo !== 220) return mal(r);
          for (const ev of ["data", "error", "close"]) s.removeAllListeners(ev);
          const t = tls.connect({ socket: s, servername: cfg.host }); await new Promise((ok, no) => { t.once("secureConnect", ok); t.once("error", no); });
          s = t; buf = ""; oye(s);
          r = await di("EHLO poker.platan.us", "EHLO"); if (r.codigo !== 250) return mal(r);
        } else if (!aqui(cfg.host)) return falla("el servidor no ofrece STARTTLS: la clave no se manda sin cifrar", false);
      }
      r = await di("AUTH PLAIN " + Buffer.from(`\0${cfg.usuario}\0${cfg.llave}`).toString("base64"), "AUTH"); if (r.codigo !== 235) return mal(r);
      r = await di(`MAIL FROM:<${sobre}>`, "MAIL FROM"); if (r.codigo !== 250) return mal(r);
      for (const d of destinos) { r = await di(`RCPT TO:<${d}>`, "RCPT TO"); if (r.codigo !== 250 && r.codigo !== 251) return mal(r); }
      r = await di("DATA", "DATA"); if (r.codigo !== 354) return mal(r);
      etapa = "mensaje"; s.write(datos.replace(/^\./gm, "..") + ".\r\n"); r = await lee(); if (r.codigo !== 250) return mal(r);
      fin({ ok: true, id });
    })().catch(e => falla(`red: ${e?.code || e?.message || e}`, true));
  });
}
