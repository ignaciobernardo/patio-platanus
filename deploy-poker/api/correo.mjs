// The email a person gets when they sign up. The designs live in ./correos/<diseño>.mjs and each one exports
//   nombre                                                    its human name
//   correoRegistro(datos, { sitio, responder }) → { asunto, texto, html }
// CORREO_DISENO picks one: noche | hoja | texto (default noche). `texto` is the plain one written in this file, and it is also what goes out
// when the chosen design is missing or throws: a broken template must not cost anyone their confirmation.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// a made-up person, the same one the tests use: for correo:probar, and to try a design once when it loads
export const MUESTRA = { nombre: "Ana Pérez", correo: "ana@ejemplo.com", linkedin: "linkedin.com/in/ana", x: "ana", nivel: "medium", rol: "founder, hacker", alimentacion: "vegana" };

const ASUNTO = "Recibimos tu inscripción al Poker Night";
const HECHOS = ["Jueves 17 de diciembre, 18:30 a 00:00", "Platanus HQ. Mejor ven en Uber; también hay estacionamiento en la calle.", "24 jugadores: 3 mesas y 1 mesa final", "Buy-in $25.000, recompra de $25.000", "Pizza y whisky. Chelas, sin alcohol, bebidas y música."];
export function correoTexto(datos, { sitio = "https://poker.platan.us", responder = false } = {}) {   // the built-in design: the same words as text and as bare HTML
  const primer = String(datos?.nombre ?? "").trim().split(/\s+/)[0], visible = sitio.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const parrafos = [primer ? `Hola ${primer}:` : "Hola:", "Recibimos tu inscripción al Platanus Poker Night 2026.", "Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y te avisaremos por este correo.",
    HECHOS, ...(responder ? ["¿Algo que corregir? Responde a este correo."] : [])];   // `responder` only when someone reads the replies
  return { asunto: ASUNTO,
    texto: [...parrafos.map(p => [].concat(p).join("\n")), `Platanus\n${visible}`].join("\n\n") + "\n",
    html: `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(ASUNTO)}</title></head>
<body style="margin:0;padding:24px;background:#ffffff;color:#111111;font:16px/1.5 Arial,Helvetica,sans-serif">
${parrafos.map(p => `<p style="margin:0 0 16px">${[].concat(p).map(esc).join("<br>\n")}</p>`).join("\n")}
<p style="margin:0">Platanus<br>
<a href="${esc(sitio)}" style="color:#111111">${esc(visible)}</a></p>
</body></html>
` };
}

const sirve = c => !!c && ["asunto", "texto", "html"].every(k => typeof c[k] === "string" && c[k].trim());
// A design wrapped so that it cannot fail a send: if it throws or returns something that is not an email, the plain one goes out for that person.
export const seguro = (correoRegistro, diseno = "?") => (datos, opciones) => {
  try { const c = correoRegistro(datos, opciones); if (sirve(c)) return c; console.error(`diseño ${diseno}: no devolvió { asunto, texto, html }, sale el de texto`); }
  catch (e) { console.error(`diseño ${diseno}: ${e?.message || e}, sale el de texto`); }
  return correoTexto(datos, opciones);
};

// → { diseno, nombre, correoRegistro, motivo }. Never throws; `motivo` says why the plain one took the place of the design that was asked for.
export async function cargaDiseno(pedido = String(process.env.CORREO_DISENO || "noche").trim()) {
  const plano = motivo => ({ diseno: "texto", nombre: "Texto simple", correoRegistro: correoTexto, motivo });
  if (pedido === "texto") return plano("");
  try {
    if (!/^[a-z0-9_-]+$/.test(pedido)) throw new Error("nombre de diseño inválido");   // it becomes a file name
    const m = await import(new URL(`./correos/${pedido}.mjs`, import.meta.url).href);
    if (typeof m.correoRegistro !== "function") throw new Error("no exporta correoRegistro");
    if (!sirve(m.correoRegistro(MUESTRA, {}))) throw new Error("no devuelve { asunto, texto, html }");   // tried once here, so a half-written design shows when the service starts and not on someone's sign-up
    return { diseno: pedido, nombre: m.nombre || pedido, correoRegistro: seguro(m.correoRegistro, pedido), motivo: "" };
  } catch (e) { return plano(`no se pudo usar "${pedido}": ${String(e?.message || e).split("\n")[0].slice(0, 200)}`); }
}
