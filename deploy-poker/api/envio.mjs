// Sends one email through Mailgun's HTTP API with fetch, the way Platanus' other event apps do. No SDK, no dependencies:
//   POST {MAILGUN_BASE_URL}/v3/{MAILGUN_DOMAIN}/messages, Basic auth "api:<key>", a form with from, to, subject, text, html and h:Reply-To.
// Env: MAILGUN_API_KEY, MAILGUN_DOMAIN, MAIL_FROM (all three or sending is off), MAILGUN_BASE_URL (https://api.mailgun.net), MAIL_REPLY_TO (optional).
// Nothing here knows about poker or the database: server.mjs decides who gets what and keeps the outcome.
const corto = s => String(s).replace(/\s+/g, " ").trim().slice(0, 200);

export function configuracion(env = process.env) {            // → { activo, faltan, dominio, base, de, responder, plazo } and the key, hidden
  const v = k => String(env[k] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();   // an env file read without a parser leaves the quotes in
  const faltan = ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAIL_FROM"].filter(k => !v(k));
  const c = { activo: !faltan.length, faltan, dominio: v("MAILGUN_DOMAIN"), base: (v("MAILGUN_BASE_URL") || "https://api.mailgun.net").replace(/\/+$/, ""), de: v("MAIL_FROM"), responder: v("MAIL_REPLY_TO"), plazo: 10000 };
  return Object.defineProperty(c, "llave", { value: v("MAILGUN_API_KEY"), enumerable: false });   // not enumerable: logging or serialising the configuration never shows the key
}

// One address and nothing else. validar() in server.mjs lets "x<ana@ejemplo.com>" and "ana@ejemplo.com,x" through, and Mailgun would deliver both to ana:
// the same inbox written many ways would get around the one-email-per-address rule. Anything with list or display-name characters is not sent.
export const enviable = d => typeof d === "string" && d.length <= 200 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/.test(d);

// → { ok: true, id } or { ok: false, error, reintentar }. Never throws. `reintentar` says whether trying later can help:
// yes for the network, a timeout, 5xx and 429; no for the other 4xx (a bad key, an unverified sender, a rejected address).
export async function enviar({ para, asunto, texto, html }, cfg = configuracion()) {
  if (!cfg.activo) return { ok: false, error: `correos apagados: falta ${cfg.faltan.join(", ")}`, reintentar: false };
  if (!enviable(para)) return { ok: false, error: "dirección no admitida para envío", reintentar: false };
  try {
    const campos = new URLSearchParams({ from: cfg.de, to: para, subject: asunto, text: texto, html });
    if (cfg.responder) campos.set("h:Reply-To", cfg.responder);
    const r = await fetch(`${cfg.base}/v3/${encodeURIComponent(cfg.dominio)}/messages`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(cfg.plazo),   // the timeout covers the body too
      headers: { authorization: "Basic " + Buffer.from("api:" + cfg.llave).toString("base64") }, body: campos });
    const cuerpo = await r.text(); let j = null; try { j = JSON.parse(cuerpo); } catch {}
    if (r.ok) return { ok: true, id: corto(j?.id || "") };
    return { ok: false, error: corto(`${r.status} ${j?.message || cuerpo || r.statusText}`), reintentar: r.status === 429 || r.status >= 500 };
  } catch (e) {
    return { ok: false, error: corto(e?.name === "TimeoutError" ? `sin respuesta en ${cfg.plazo / 1000} s` : `red: ${e?.cause?.code || e?.message || e}`), reintentar: true };
  }
}
