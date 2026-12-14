// The email a person gets when an organiser approves them: they have a seat. The same page as "la noche" (correos/noche.mjs),
// with the five cards on the table on top instead of the patio. Pure: data in, { asunto, texto, html } out. Nothing here sends anything.
//   correoAprobado({ nombre }, { sitio, responder })      its picture lives in site/correo/aprobado/
import { pagina, fila, cierre, esc, limpio, HECHOS, AMARILLO, TENUE } from "./correos/noche.mjs";
export const nombre = "Las cartas";
const ASUNTO = "Tienes un puesto en el Poker Night", PREVIA = "Te esperamos el jueves 17 de diciembre a las 18:30.";

export function correoAprobado(datos, { sitio = "https://poker.platan.us", responder = false } = {}) {
  const raiz = esc(String(sitio || "").replace(/\/+$/, "")), primer = limpio(datos?.nombre).split(" ")[0], saludo = primer ? `Hola ${primer}:` : "Hola:";
  const ceder = "Si no puedes venir, responde a este correo para poder darle tu puesto a otra persona.";
  const texto = [saludo, "Tienes un puesto en el Platanus Poker Night 2026.", "Revisamos tu postulación y te guardamos un lugar en una de las mesas. Te esperamos.",
    HECHOS.map(h => h[2]).join("\n"), responder ? ceder : "", "Platanus\nhttps://poker.platan.us"].filter(Boolean).join("\n\n");
  const filas = [
    fila(esc(saludo), { arriba: 20 }),
    fila("Tienes un puesto en el Platanus Poker Night&nbsp;2026.", { arriba: 10, tam: 24, alto: 30, peso: 700, clase: "h", extra: "letter-spacing:-0.3px;", tag: "h1" }),
    fila("Revisamos tu postulación y te guardamos un lugar en una de las mesas. Te&nbsp;esperamos.", { arriba: 18, alto: 27 }),
    ...HECHOS.flatMap(([fuerte, detalle], i) => i
      ? [fila(esc(fuerte), { arriba: 20, alto: 24, peso: 700 }), fila(esc(detalle), { arriba: 2, tam: 15, alto: 22, color: TENUE })]
      : [fila(esc(fuerte), { arriba: 52, tam: 20, alto: 26, peso: 700, color: AMARILLO, clase: "h2" }), fila(esc(detalle), { arriba: 4, alto: 24 })]),
    ...(responder ? [fila(ceder.replace("este correo", "este&nbsp;correo"), { arriba: 40, alto: 25 })] : []),
    ...cierre(raiz + "/correo/noche/"),
  ];
  return { asunto: ASUNTO, texto, html: pagina({ asunto: ASUNTO, previa: PREVIA, foto: raiz + "/correo/aprobado/cartas.jpg", alt: "Cinco cartas sobre la mesa de poker con los datos de la noche", filas }) };
}
