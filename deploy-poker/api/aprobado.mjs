// The email a person gets when an organiser approves them: they have a seat, and they confirm it (adapted from Platanus AI Native's
// attendance request: a deadline, a "Confirmo" button and a "No podré ir" one; reminders reuse it). It says plainly that the buy-in is
// paid on arrival, so nobody finds out at the door. The same page as "la noche" (correos/noche.mjs), with the five cards on top.
// Pure: data in, { asunto, texto, html } out. Nothing here sends anything.
//   correoAprobado({ nombre }, { sitio, responder, confirmar: { url, hasta }, recordatorio })
//     confirmar.url    the person's own page (/asistencia/<clave>); "No podré ir" is the same page with ?r=no. Without it, the old email.
//     confirmar.hasta  the deadline as people read it: "martes 15 de diciembre a las 17:40"
//     recordatorio     true for the reminders: the same email, headed as a reminder
import { pagina, fila, cierre, esc, limpio, HECHOS, AMARILLO, TENUE, FUENTE, FONDO } from "./correos/noche.mjs";
export const nombre = "Las cartas";
// The subject says what to do: with the attendance link it asks to confirm (the user found "Tienes un puesto" alone confusing).
const ASUNTO = "Confirma tu puesto en el Poker Night", ASUNTO_RECUERDO = "Recordatorio: confirma tu puesto en el Poker Night", ASUNTO_SIN_ENLACE = "Tienes un puesto en el Poker Night";
export const BUYIN = "El buy-in es de $25.000 y se paga al llegar. Durante la noche puedes hacer una recompra de $25.000 si quieres.";

export function correoAprobado(datos, { sitio = "https://poker.platan.us", responder = false, confirmar = null, recordatorio = false } = {}) {
  const raiz = esc(String(sitio || "").replace(/\/+$/, "")), primer = limpio(datos?.nombre).split(" ")[0], saludo = primer ? `Hola ${primer}:` : "Hola:";
  const asunto = recordatorio ? ASUNTO_RECUERDO : confirmar ? ASUNTO : ASUNTO_SIN_ENLACE;
  const titulo = recordatorio ? "Todavía no confirmas tu puesto en el Platanus Poker Night 2026." : "Tienes un puesto en el Platanus Poker Night 2026.";
  const intro = recordatorio ? "Te guardamos un lugar en una de las mesas, pero necesitamos saber si vienes." : "Revisamos tu postulación y te guardamos un lugar en una de las mesas.";
  const plazo = confirmar ? `Para guardar tu puesto, confírmanos que vienes antes del ${confirmar.hasta}. Si no confirmas, se lo daremos a otra persona.` : "";
  const ceder = confirmar ? "Si no puedes venir, avísanos con el botón de arriba para poder darle tu puesto a otra persona." : "Si no puedes venir, responde a este correo para poder darle tu puesto a otra persona.";
  const enlaces = confirmar ? `Confirmo que voy: ${confirmar.url}\nNo podré ir: ${confirmar.url}?r=no` : "";
  const texto = [saludo, titulo, intro, BUYIN, plazo, enlaces, HECHOS.map(h => h[2]).join("\n"), confirmar || responder ? ceder : "", "Platanus\nhttps://poker.platan.us"].filter(Boolean).join("\n\n");
  const url = confirmar ? esc(confirmar.url) : "";
  const botones = confirmar ? `<a href="${url}" style="display:inline-block;background-color:${AMARILLO};color:${FONDO};font-family:${FUENTE};font-size:17px;line-height:22px;font-weight:700;text-decoration:none;padding:14px 24px;border-radius:8px;margin:0 18px 10px 0">Confirmo que voy</a><a href="${url}?r=no" class="ct" style="display:inline-block;color:${TENUE};font-family:${FUENTE};font-size:16px;line-height:22px;text-decoration:underline;padding:14px 0;margin:0 0 10px 0">No podré ir</a>` : "";
  const filas = [
    fila(esc(saludo), { arriba: 20 }),
    fila(esc(titulo).replace(/ 2026\.$/, "&nbsp;2026."), { arriba: 10, tam: 24, alto: 30, peso: 700, clase: "h", extra: "letter-spacing:-0.3px;", tag: "h1" }),
    fila(esc(intro), { arriba: 18, alto: 27 }),
    fila(esc(BUYIN), { arriba: 14, alto: 27, peso: 700 }),
    ...(confirmar ? [fila(esc(plazo), { arriba: 14, alto: 27 }), fila(botones, { arriba: 24, alto: 22 })] : []),
    ...HECHOS.flatMap(([fuerte, detalle], i) => i
      ? [fila(esc(fuerte), { arriba: 20, alto: 24, peso: 700 }), fila(esc(detalle), { arriba: 2, tam: 15, alto: 22, color: TENUE })]
      : [fila(esc(fuerte), { arriba: confirmar ? 40 : 52, tam: 20, alto: 26, peso: 700, color: AMARILLO, clase: "h2" }), fila(esc(detalle), { arriba: 4, alto: 24 })]),
    ...(confirmar || responder ? [fila(esc(ceder).replace("este correo", "este&nbsp;correo"), { arriba: 40, alto: 25 })] : []),
    ...cierre(raiz + "/correo/noche/"),
  ];
  return { asunto, texto, html: pagina({ asunto, previa: confirmar ? `Confirma antes del ${confirmar.hasta}.` : "Te esperamos el jueves 17 de diciembre a las 18:30.", foto: raiz + "/correo/aprobado/cartas.jpg", alt: "Cinco cartas sobre la mesa de poker con los datos de la noche", filas }) };
}
