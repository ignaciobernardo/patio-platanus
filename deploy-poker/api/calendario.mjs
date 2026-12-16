// The calendar invitation, so a confirmed seat lands in the person's calendar (fewer no-shows): an .ics file (RFC 5545) that Gmail, Apple
// Calendar and Outlook open, a Google Calendar link, and the short email that carries both once the person presses "Confirmo que voy".
// Pure: data in, text out. Nothing here sends anything.
//   ics({ id, url })                       the event; its UID is the same for one person, so importing it twice updates it instead of doubling it
//   google(url)                            a link that opens the event in Google Calendar, ready to save
//   correoConfirmado({ nombre }, { url, id, responder, sitio })   → { asunto, texto, html, adjuntos: [the .ics] }
//     url   the person's own page (/asistencia/<clave>): "No podré ir" is the same page with ?r=no
import { pagina, fila, cierre, esc, limpio, HECHOS, AMARILLO, TENUE, FUENTE, FONDO } from "./correos/noche.mjs";
import { BUYIN } from "./aprobado.mjs";

// The address is the one Platanus's own events (AI Native) use for Platanus HQ.
export const DIRECCION = "Soria 667, Las Condes";
export const EVENTO = { titulo: "Platanus Poker Night 2026", inicio: "20261217T213000Z", fin: "20261218T030000Z",   // jueves 17, 18:30 a 00:00 en Santiago (UTC−3)
  lugar: `Platanus HQ, ${DIRECCION}, Santiago` };
export const ARCHIVO = "platanus-poker-night.ics";
const LLEGAR = "Mejor ven en Uber; también hay estacionamiento en la calle.";

const escapa = s => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");   // TEXT values
function dobla(linea) {                                        // lines of at most 75 bytes; the next one starts with a space (cut between characters)
  const partes = []; let t = "";
  for (const c of linea) { if (Buffer.byteLength(t + c) > 75) { partes.push(t); t = " "; } t += c; }
  partes.push(t); return partes.join("\r\n");
}
const sello = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");   // 20261216T181000Z
const detalle = url => [BUYIN, LLEGAR, url ? `Si al final no puedes ir, avísanos para darle tu puesto a otra persona: ${url}?r=no` : ""].filter(Boolean).join("\n");

export function ics({ id, url = "", ahora = new Date() } = {}) {
  const l = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Platanus//Poker Night 2026//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:poker-night-2026-${Number(id) || 0}@poker.platan.us`, `DTSTAMP:${sello(ahora)}`, `DTSTART:${EVENTO.inicio}`, `DTEND:${EVENTO.fin}`,
    `SUMMARY:${escapa(EVENTO.titulo)}`, `LOCATION:${escapa(EVENTO.lugar)}`, `DESCRIPTION:${escapa(detalle(url))}`, ...(url ? [`URL:${url}`] : []),
    "STATUS:CONFIRMED", "TRANSP:OPAQUE",
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT2H", `DESCRIPTION:${escapa("Platanus Poker Night en 2 horas")}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"];
  return l.map(dobla).join("\r\n") + "\r\n";
}

export const google = (url = "") => "https://calendar.google.com/calendar/render?" +
  new URLSearchParams({ action: "TEMPLATE", text: EVENTO.titulo, dates: `${EVENTO.inicio}/${EVENTO.fin}`, location: EVENTO.lugar, details: detalle(url) }).toString().replace(/\+/g, "%20");

export function correoConfirmado(datos, { sitio = "https://poker.platan.us", url = "", id = 0, responder = false } = {}) {
  const raiz = esc(String(sitio || "").replace(/\/+$/, "")), primer = limpio(datos?.nombre).split(" ")[0], saludo = primer ? `Hola ${primer}:` : "Hola:";
  const asunto = "Confirmado: Poker Night, jueves 17 a las 18:30";
  const titulo = "Listo, te esperamos el jueves.";
  const intro = "Confirmaste tu puesto en el Platanus Poker Night 2026. Va adjunta la invitación para tu calendario.";
  const ceder = url ? "Si al final no puedes venir, avísanos para darle tu puesto a otra persona." : "Si al final no puedes venir, responde a este correo para darle tu puesto a otra persona.";
  const hechos = HECHOS.map(h => h[0] === "Platanus HQ" ? ["Platanus HQ", `${DIRECCION}. ${LLEGAR.slice(0, -1)}`, `Platanus HQ, ${DIRECCION}. ${LLEGAR}`] : h);
  const g = google(url);
  const texto = [saludo, titulo, intro, `Agregar a Google Calendar: ${g}`, BUYIN, hechos.map(h => h[2]).join("\n"),
    ceder + (url ? `\nNo podré ir: ${url}?r=no` : ""), "Platanus\nhttps://poker.platan.us"].join("\n\n");
  const boton = `<a href="${esc(g)}" style="display:inline-block;background-color:${AMARILLO};color:${FONDO};font-family:${FUENTE};font-size:17px;line-height:22px;font-weight:700;text-decoration:none;padding:14px 24px;border-radius:8px;margin:0 0 10px 0">Agregar a Google Calendar</a>`;
  const filas = [
    fila(esc(saludo), { arriba: 20 }),
    fila(esc(titulo), { arriba: 10, tam: 24, alto: 30, peso: 700, clase: "h", extra: "letter-spacing:-0.3px;", tag: "h1" }),
    fila(esc(intro), { arriba: 18, alto: 27 }),
    fila(boton, { arriba: 24, alto: 22 }),
    fila(esc(BUYIN), { arriba: 14, alto: 27, peso: 700 }),
    ...hechos.flatMap(([fuerte, det], i) => i
      ? [fila(esc(fuerte), { arriba: 20, alto: 24, peso: 700 }), fila(esc(det), { arriba: 2, tam: 15, alto: 22, color: TENUE })]
      : [fila(esc(fuerte), { arriba: 40, tam: 20, alto: 26, peso: 700, color: AMARILLO, clase: "h2" }), fila(esc(det), { arriba: 4, alto: 24 })]),
    fila(esc(ceder) + (url ? ` <a href="${esc(url)}?r=no" class="ct" style="color:${TENUE};text-decoration:underline;white-space:nowrap">No podré ir</a>` : ""), { arriba: 40, alto: 25 }),
    ...cierre(raiz + "/correo/noche/"),
  ];
  return {
    asunto, texto,
    html: pagina({ asunto, previa: "Va adjunta la invitación para tu calendario.", foto: raiz + "/correo/aprobado/cartas.jpg", alt: "Cinco cartas sobre la mesa de poker con los datos de la noche", filas }),
    adjuntos: [{ nombre: ARCHIVO, tipo: "text/calendar; charset=utf-8; method=PUBLISH", contenido: ics({ id, url }) }],
  };
}
