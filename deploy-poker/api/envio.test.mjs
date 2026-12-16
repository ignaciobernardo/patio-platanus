// node --test api/envio.test.mjs — the SMTP way of envio.mjs, against a made-up SMTP server on this machine. Nothing leaves it.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { configuracion, enviar, mime } from "./envio.mjs";

// A server that speaks just enough SMTP and remembers what it was told. `dice` changes one answer: { AUTH: "535 no", RCPT: "451 luego", … }
async function falso(dice = {}) {
  const visto = { auth: "", de: "", para: [], datos: "", ordenes: [] };
  const srv = net.createServer(c => {
    let buf = "", enDatos = false; c.setEncoding("utf8"); c.write("220 falso ESMTP\r\n");
    c.on("data", t => {
      buf += t;
      for (;;) {
        if (enDatos) { const i = buf.indexOf("\r\n.\r\n"); if (i < 0) return; visto.datos = buf.slice(0, i + 2); buf = buf.slice(i + 5); enDatos = false; c.write((dice.FIN || "250 Great success") + "\r\n"); continue; }
        const i = buf.indexOf("\r\n"); if (i < 0) return; const l = buf.slice(0, i); buf = buf.slice(i + 2); const o = l.split(/[ :]/)[0].toUpperCase(); visto.ordenes.push(o);
        if (o === "EHLO") c.write("250-falso\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (o === "AUTH") { visto.auth = Buffer.from(l.split(" ")[2], "base64").toString(); c.write((dice.AUTH || "235 2.0.0 OK") + "\r\n"); }
        else if (o === "MAIL") { visto.de = l.match(/<(.*)>/)[1]; c.write("250 OK\r\n"); }
        else if (o === "RCPT") { visto.para.push(l.match(/<(.*)>/)[1]); c.write((dice.RCPT || "250 OK") + "\r\n"); }
        else if (o === "DATA") { enDatos = true; c.write("354 sigue\r\n"); }
        else if (o === "QUIT") { c.write("221 chao\r\n"); c.end(); }
        else c.write("500 ?\r\n");
      }
    });
    c.on("error", () => {});
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  return { visto, puerto: srv.address().port, cierra: () => new Promise(r => srv.close(r)) };
}
const ENV = p => ({ MAILGUN_SMTP_HOST: "127.0.0.1", MAILGUN_SMTP_PORT: String(p), MAILGUN_SMTP_USER: "poker@mg.prueba.test", MAILGUN_SMTP_PASS: "clave-de-prueba", MAILGUN_SMTP_SECURE: "0",
  MAIL_FROM: "Platanus Poker Night <poker@mg.prueba.test>", MAIL_REPLY_TO: "respuestas@prueba.test", MAIL_BCC: "copia@prueba.test" });
const M = { para: "ana@ejemplo.com", asunto: "Recibimos tu inscripción al Poker Night", texto: "Hola Ana:\n\n.una línea que empieza con punto\nñandú\n", html: "<p>Hola <b>Ana</b>: ñandú</p>\n" };
const parte = (datos, tipo) => Buffer.from(datos.split(`Content-Type: ${tipo}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n`)[1].split("\r\n--")[0].replace(/\r\n/g, ""), "base64").toString();

test("por SMTP: login, remitente, destinatario, copia oculta y el mensaje entero", async () => {
  const s = await falso();
  try {
    const cfg = configuracion(ENV(s.puerto)); assert.equal(cfg.transporte, "smtp"); assert.equal(cfg.activo, true); assert.equal(cfg.dominio, "mg.prueba.test");
    const r = await enviar(M, cfg); assert.equal(r.ok, true, r.error); assert.match(r.id, /^<[0-9a-f]{32}@mg\.prueba\.test>$/);
    assert.equal(s.visto.auth, "\0poker@mg.prueba.test\0clave-de-prueba"); assert.equal(s.visto.de, "poker@mg.prueba.test");
    assert.deepEqual(s.visto.para, ["ana@ejemplo.com", "copia@prueba.test"]);                       // the blind copy is a recipient of the envelope…
    const cab = s.visto.datos.split("\r\n\r\n")[0];
    assert.doesNotMatch(s.visto.datos, /copia@prueba\.test/); assert.doesNotMatch(cab, /^Bcc:/mi);   // …and appears nowhere in the message
    assert.match(cab, /^From: "Platanus Poker Night" <poker@mg\.prueba\.test>$/m); assert.match(cab, /^To: <ana@ejemplo\.com>$/m); assert.match(cab, /^Reply-To: <respuestas@prueba\.test>$/m);
    const asunto = cab.match(/^Subject: ((?:.*\r\n )*.*)$/m)[1].split("\r\n ").map(p => Buffer.from(p.match(/^=\?UTF-8\?B\?(.*)\?=$/)[1], "base64").toString()).join("");
    assert.equal(asunto, M.asunto); assert.match(cab, /^Date: \w{3}, \d{2} \w{3} \d{4} \d\d:\d\d:\d\d \+0000$/m); assert.match(cab, /^Content-Type: multipart\/alternative; boundary="=_[0-9a-f]+"$/m);
    assert.equal(parte(s.visto.datos, "text/plain"), M.texto); assert.equal(parte(s.visto.datos, "text/html"), M.html);
    for (const l of s.visto.datos.split("\r\n")) assert.ok(l.length <= 78, "línea larga: " + l.slice(0, 40));
    assert.deepEqual(s.visto.ordenes.slice(0, 6), ["EHLO", "AUTH", "MAIL", "RCPT", "RCPT", "DATA"]);
  } finally { await s.cierra(); }
});

test("la copia oculta no va en una prueba, ni dos veces a la misma persona", async () => {
  const s = await falso();
  try {
    const cfg = configuracion(ENV(s.puerto));
    assert.equal((await enviar(M, cfg, { copia: false })).ok, true); assert.deepEqual(s.visto.para, ["ana@ejemplo.com"]);
    s.visto.para.length = 0; assert.equal((await enviar({ ...M, para: "Copia@prueba.test" }, cfg)).ok, true); assert.deepEqual(s.visto.para, ["Copia@prueba.test"]);
    assert.equal(configuracion({ ...ENV(s.puerto), MAIL_BCC: "dos@x.cl, tres@x.cl" }).copia, "");   // one address or none
  } finally { await s.cierra(); }
});

test("lo que el servidor rechaza: no se reintenta un login malo, sí un 'más tarde'; la clave no sale en el error", async () => {
  let s = await falso({ AUTH: "535 5.7.0 Mailgun is not loving your login or password" });
  try {
    const r = await enviar(M, configuracion(ENV(s.puerto))); assert.equal(r.ok, false); assert.equal(r.reintentar, false); assert.match(r.error, /^AUTH: 535/);
    assert.doesNotMatch(JSON.stringify(r), /clave-de-prueba|Y2xhdmUtZGUtcHJ1ZWJh/); assert.deepEqual(s.visto.para, []);
  } finally { await s.cierra(); }
  s = await falso({ RCPT: "451 4.3.0 inténtalo más tarde" });
  try { const r = await enviar(M, configuracion(ENV(s.puerto))); assert.equal(r.ok, false); assert.equal(r.reintentar, true); assert.match(r.error, /^RCPT TO: 451/); assert.equal(s.visto.datos, ""); } finally { await s.cierra(); }
  s = await falso({ FIN: "550 5.7.1 remitente no verificado" });
  try { const r = await enviar(M, configuracion(ENV(s.puerto))); assert.equal(r.ok, false); assert.equal(r.reintentar, false); assert.match(r.error, /^mensaje: 550/); } finally { await s.cierra(); }
});

test("sin servidor o sin respuesta: nunca lanza y dice que se puede reintentar", async () => {
  const cerrado = net.createServer(); await new Promise(r => cerrado.listen(0, "127.0.0.1", r)); const puerto = cerrado.address().port; await new Promise(r => cerrado.close(r));
  const caida = await enviar(M, configuracion(ENV(puerto))); assert.equal(caida.ok, false); assert.equal(caida.reintentar, true); assert.match(caida.error, /^red: /);
  const mudo = net.createServer(() => {}); await new Promise(r => mudo.listen(0, "127.0.0.1", r));
  try { const cfg = configuracion(ENV(mudo.address().port)); cfg.plazo = 300; const r = await enviar(M, cfg); assert.equal(r.ok, false); assert.equal(r.reintentar, true); assert.match(r.error, /^sin respuesta en 0\.3 s \(conexión\)$/); }
  finally { mudo.closeAllConnections?.(); await new Promise(r => mudo.close(r)); }
});

test("la configuración: SMTP cuando hay login, apagado si falta algo, y la clave escondida", () => {
  const c = configuracion({ MAILGUN_SMTP_USER: `"poker@hm.ejemplo.cl"`, MAILGUN_SMTP_PASS: "secreta", MAIL_FROM: "a@b.cl" });
  assert.equal(c.activo, true); assert.equal(c.transporte, "smtp"); assert.equal(c.host, "smtp.mailgun.org"); assert.equal(c.puerto, 587); assert.equal(c.seguro, false); assert.equal(c.dominio, "hm.ejemplo.cl");
  assert.doesNotMatch(JSON.stringify(c) + Object.keys(c).join(), /secreta|llave/); assert.equal(c.llave, "secreta");
  assert.deepEqual(configuracion({ MAILGUN_SMTP_USER: "u@d.cl" }).faltan, ["MAILGUN_SMTP_PASS", "MAIL_FROM"]); assert.equal(configuracion({ MAILGUN_SMTP_USER: "u@d.cl" }).activo, false);
  assert.equal(configuracion({ MAILGUN_SMTP_USER: "u@d.cl", MAILGUN_SMTP_PASS: "x", MAIL_FROM: "a@b.cl", MAILGUN_SMTP_SECURE: "true", MAILGUN_SMTP_PORT: "465" }).seguro, true);
  assert.equal(configuracion({}).transporte, "api"); assert.deepEqual(configuracion({}).faltan, ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAIL_FROM"]);
});

test("las cabeceras no dejan pasar otra línea, y un nombre con acentos va codificado", () => {
  const m = mime({ de: "Inscripción Poker <poker@d.cl>", para: "ana@ejemplo.com", responder: "", asunto: "Hola\r\nBcc: otro@x.cl", texto: "t", html: "<p>h</p>" });
  const cab = m.datos.split("\r\n\r\n")[0];
  assert.doesNotMatch(cab, /^Bcc:/m); assert.match(cab, /^Subject: Hola Bcc: otro@x\.cl$/m); assert.match(cab, /^From: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <poker@d\.cl>$/m); assert.doesNotMatch(cab, /^Reply-To:/m); assert.equal(m.sobre, "poker@d.cl");
});
test("con un archivo (la invitación de calendario): el texto y el HTML siguen siendo alternativas, y el archivo va aparte", async () => {
  const s = await falso(), ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nSUMMARY:Platanus Poker Night 2026\r\nEND:VCALENDAR\r\n";
  try {
    const r = await enviar({ ...M, adjuntos: [{ nombre: "platanus poker\r\nX: y.ics", tipo: "text/calendar; charset=utf-8; method=PUBLISH", contenido: ics }] }, configuracion(ENV(s.puerto)));
    assert.equal(r.ok, true, r.error);
    const d = s.visto.datos, cab = d.split("\r\n\r\n")[0], mezcla = cab.match(/^Content-Type: multipart\/mixed; boundary="(=_[0-9a-f]+)"$/m)[1];
    assert.match(d, new RegExp(`--${mezcla}\\r\\nContent-Type: multipart/alternative; boundary="=_[0-9a-f]+"\\r\\n`));
    assert.equal(parte(d, "text/plain"), M.texto); assert.equal(parte(d, "text/html"), M.html);
    const archivo = d.split(`--${mezcla}\r\n`)[2];
    assert.match(archivo, /^Content-Type: text\/calendar; charset=utf-8; method=PUBLISH;\r\n name="platanus_poker_X__y\.ics"\r\nContent-Disposition: attachment;\r\n filename="platanus_poker_X__y\.ics"\r\n/);   // a name cannot add a header
    assert.equal(Buffer.from(archivo.split("\r\n\r\n")[1].split(`\r\n--${mezcla}--`)[0].replace(/\r\n/g, ""), "base64").toString(), ics);
    assert.ok(d.endsWith(`--${mezcla}--\r\n`)); for (const l of d.split("\r\n")) assert.ok(l.length <= 78, "línea larga: " + l.slice(0, 40));
  } finally { await s.cierra(); }
});
