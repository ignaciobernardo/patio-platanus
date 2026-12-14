// The email for people who did not get a seat. The same page as "la noche" (correos/noche.mjs) with the patio on top, and short:
// no event facts, they are not coming. Pure: data in, { asunto, texto, html } out. Nothing here sends anything.
//   correoRechazado({ nombre }, { sitio, responder })
import { pagina, fila, cierre, esc, limpio } from "./correos/noche.mjs";
export const nombre = "No quedó";
const ASUNTO = "Sobre tu inscripción al Poker Night", PREVIA = "Gracias por inscribirte.";

export function correoRechazado(datos, { sitio = "https://poker.platan.us", responder = false } = {}) {
  const raiz = esc(String(sitio || "").replace(/\/+$/, "")), primer = limpio(datos?.nombre).split(" ")[0], saludo = primer ? `Hola ${primer}:` : "Hola:";
  const decir = "Si quieres decirnos algo, responde a este correo.";
  const texto = [saludo, "Esta vez no tenemos un puesto para ti en el Platanus Poker Night 2026.", "Gracias por inscribirte. Los puestos eran 24 y no alcanzaron para todas las personas que postularon.",
    responder ? decir : "", "Platanus\nhttps://poker.platan.us"].filter(Boolean).join("\n\n");
  const filas = [
    fila(esc(saludo), { arriba: 20 }),
    fila("Esta vez no tenemos un puesto para ti en el Platanus Poker Night&nbsp;2026.", { arriba: 10, tam: 24, alto: 30, peso: 700, clase: "h", extra: "letter-spacing:-0.3px;", tag: "h1" }),
    fila("Gracias por inscribirte. Los puestos eran 24 y no alcanzaron para todas las personas que postularon.", { arriba: 18, alto: 27 }),
    ...(responder ? [fila(decir.replace("este correo", "este&nbsp;correo"), { arriba: 24, alto: 25 })] : []),
    ...cierre(raiz + "/correo/noche/"),
  ];
  return { asunto: ASUNTO, texto, html: pagina({ asunto: ASUNTO, previa: PREVIA, foto: raiz + "/correo/noche/patio.jpg", alt: "El patio de Platanus de noche", filas }) };
}
