// The sign-up confirmation, "la noche": the landing's patio at night on top, white type on near-black, one yellow accent.
// Pure and dependency-free: data in, { asunto, texto, html } out. Nothing here sends anything.
//   correoRegistro({ nombre, correo, linkedin, x, nivel, rol, alimentacion }, { sitio, responder })
// Its two images live in site/correo/noche/ and are addressed from `sitio`. It is an application, not a seat: no line may read as "you are in".
export const nombre = "La noche";

export const FONDO = "#050504", BLANCO = "#ffffff", TENUE = "#a8a8a0", AMARILLO = "#FFEC40";   // the landing's black, white (and a quiet white), and the Platanus yellow
export const FUENTE = "Ubuntu,Lato,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const ENLACE = "https://poker.platan.us", ASUNTO = "Recibimos tu inscripción al Poker Night", PREVIA = "Revisaremos las postulaciones on a rolling basis.";
// each fact as the email shows it (a strong line and a quiet one, like the cards on the table) and as plain text
export const HECHOS = [
  ["Jueves 17 de diciembre", "18:30 a 00:00", "Jueves 17 de diciembre, 18:30 a 00:00"],
  ["Platanus HQ", "Mejor ven en Uber; también hay estacionamiento en la calle", "Platanus HQ. Mejor ven en Uber; también hay estacionamiento en la calle."],
  ["24 jugadores", "3 mesas y 1 mesa final", "24 jugadores: 3 mesas y 1 mesa final"],
  ["Buy-in $25.000", "Recompra de $25.000", "Buy-in $25.000, recompra de $25.000"],
  ["Pizza y whisky", "Chelas, sin alcohol, bebidas y música", "Pizza y whisky. Chelas, sin alcohol, bebidas y música."],
];
const NIVELES = { "nunca jugué": "Nunca jugué", beginner: "Beginner", medium: "Medium", pro: "Pro" };   // as printed on the sign-up sheet

export const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const limpio = v => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
const mayus = s => s.charAt(0).toLocaleUpperCase("es") + s.slice(1);
const CLASE = { [BLANCO]: "cw", [TENUE]: "ct", [AMARILLO]: "ca" };   // classes only back up what is already inline (see <style>)

// One block of text = one row. Spacing is the cell's padding (margins are not dependable in mail clients); background and colour
// are on every cell, as attributes and inline. Inline sizes are the phone's; wide windows get theirs from <style> (classes px, h, h2),
// so a client that drops <style> still shows the phone layout. `tag` (h1, h2) wraps the text in a real heading for screen readers.
const celda = (dentro, arriba, estilo = "", clase = "") => `<tr><td class="bg px${clase ? " " + clase : ""}" bgcolor="${FONDO}" style="padding:${arriba}px 24px 0;background-color:${FONDO};${estilo}">${dentro}</td></tr>`;
export const fila = (contenido, { arriba = 0, tam = 17, alto = 26, color = BLANCO, peso = 400, clase = "", extra = "", tag = "" } = {}) => {
  const tipo = `font-family:${FUENTE};font-size:${tam}px;line-height:${alto}px;font-weight:${peso};color:${color};mso-line-height-rule:exactly;word-break:break-word;overflow-wrap:anywhere;${extra}`;
  const cls = CLASE[color] + (clase ? " " + clase : "");
  return celda(tag ? `<${tag} class="${cls}" style="margin:0;padding:0;${tipo}">${contenido}</${tag}>` : contenido, arriba, tipo, cls);
};
const ANCHO = ".px{padding-left:40px!important;padding-right:40px!important}.pl{padding-left:30px!important}.h{font-size:28px!important;line-height:35px!important}.h2{font-size:22px!important;line-height:28px!important}";

// The close of the page: `img` is the address of site/correo/noche/.
export const cierre = img => [
    // The sign-off is the logo: solid white on the email's own black, opaque and with 10 px of that black around it (so the cell is
    // padded 10 px less and the logo still lines up with the text). Where a client repaints the page, or on paper, it stays a
    // readable lockup; with images off its alt reads "Platanus".
    `<tr><td class="bg pl" bgcolor="${FONDO}" style="padding:46px 14px 0;background-color:${FONDO}"><img src="${img}platanus.png" width="133" height="42" alt="Platanus" class="cw" style="display:block;border:0;font-family:${FUENTE};font-size:17px;line-height:42px;font-weight:700;color:${BLANCO};background-color:${FONDO}"></td></tr>`,
    fila(`<a href="${ENLACE}" class="ca" style="color:${AMARILLO};text-decoration:underline">poker.platan.us</a>`, { arriba: 2, tam: 15, alto: 22, color: AMARILLO }),
    `<tr><td class="bg" bgcolor="${FONDO}" height="56" style="height:56px;font-size:0;line-height:0;background-color:${FONDO};color:${FONDO}">&nbsp;</td></tr>`,
];

// The whole page around its rows: `foto` is the address of the 600 x 315 picture on top, `previa` the line a mail list shows after the subject.
export function pagina({ asunto, previa, foto, alt, filas }) {
  // Two <style> blocks on purpose: if a client throws away the second (it has the selectors some of them reject), the first survives.
  // Nothing in either is needed to read the email. The dark background is bgcolor + inline on every table and cell, never an image.
  return `<!DOCTYPE html>
<html lang="es" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${esc(asunto)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>td,h1,h2,a{font-family:'Segoe UI',Arial,sans-serif!important}${ANCHO}</style><![endif]-->
<style>
body{margin:0;padding:0}
table{border-collapse:collapse}
img{border:0;outline:none;text-decoration:none}
.bg{background-color:${FONDO}!important}
.cw{color:${BLANCO}!important}
.ct{color:${TENUE}!important}
.ca{color:${AMARILLO}!important}
@media (min-width:481px){${ANCHO}}
@media print{.bg{background-color:#ffffff!important}.cw,.ct,.ca{color:#000000!important}}
</style>
<style>
:root{color-scheme:dark;supported-color-schemes:dark}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
u+#body a{color:inherit;text-decoration:none}
[data-ogsb] .bg{background-color:${FONDO}!important}
[data-ogsc] .cw{color:${BLANCO}!important}
[data-ogsc] .ct{color:${TENUE}!important}
[data-ogsc] .ca{color:${AMARILLO}!important}
</style>
</head>
<body id="body" class="bg" bgcolor="${FONDO}" style="margin:0;padding:0;width:100%;background-color:${FONDO};color:${BLANCO};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${FONDO};mso-hide:all">${esc(previa)}${"&#847;&zwnj;&nbsp;".repeat(70)}</div>
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="width:100%;background-color:${FONDO}">
<tr><td class="bg" align="center" bgcolor="${FONDO}" style="padding:0;background-color:${FONDO}">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="background-color:${FONDO}"><tr><td bgcolor="${FONDO}" style="background-color:${FONDO}"><![endif]-->
<table role="presentation" class="bg" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="width:100%;max-width:600px;margin:0 auto;background-color:${FONDO}">
<tr><td class="bg" bgcolor="${FONDO}" style="padding:0;background-color:${FONDO}"><img src="${foto}" width="600" height="315" alt="${esc(alt)}" class="ct" style="display:block;width:100%;max-width:600px;height:auto;max-height:315px;aspect-ratio:600/315;border:0;font-family:${FUENTE};font-size:14px;line-height:160px;text-align:center;color:${TENUE};background-color:${FONDO}"></td></tr>
${filas.join("\n")}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

export function correoRegistro(datos, { sitio = "https://poker.platan.us", responder = false } = {}) {
  const d = datos || {}, img = esc(String(sitio || "").replace(/\/+$/, "")) + "/correo/noche/";
  const primer = limpio(d.nombre).split(" ")[0], nivel = limpio(d.nivel), rol = limpio(d.rol), alimentacion = limpio(d.alimentacion);
  const saludo = primer ? `Hola ${primer}:` : "Hola:";
  // what they wrote, only the fields that have a value
  const escrito = [["Nivel de poker", NIVELES[nivel.toLowerCase()] || mayus(nivel)], ["Soy", rol.split(",").map(r => mayus(r.trim())).filter(Boolean).join(", ")], ["Restricción alimentaria", mayus(alimentacion)]].filter(([, v]) => v);
  const corregir = "¿Algo que corregir? Responde a este correo.";

  const texto = [
    saludo,
    "Recibimos tu inscripción al Platanus Poker Night 2026.",
    "Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y te avisaremos por este correo.",
    HECHOS.map(h => h[2]).join("\n"),
    escrito.length ? ["Tu inscripción", ...escrito.map(([k, v]) => `${k}: ${v}`)].join("\n") : "",
    responder ? corregir : "",
    `Platanus\n${ENLACE}`,
  ].filter(Boolean).join("\n\n");

  const filas = [
    fila(esc(saludo), { arriba: 20 }),
    fila("Recibimos tu inscripción al Platanus Poker Night&nbsp;2026.", { arriba: 10, tam: 24, alto: 30, peso: 700, clase: "h", extra: "letter-spacing:-0.3px;", tag: "h1" }),
    fila("Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y te avisaremos por este correo.", { arriba: 18, alto: 27 }),
    // the date leads, in the one accent colour; the other four follow as a strong line and a quiet one
    ...HECHOS.flatMap(([fuerte, detalle], i) => i
      ? [fila(esc(fuerte), { arriba: 20, alto: 24, peso: 700 }), fila(esc(detalle), { arriba: 2, tam: 15, alto: 22, color: TENUE })]
      : [fila(esc(fuerte), { arriba: 52, tam: 20, alto: 26, peso: 700, color: AMARILLO, clase: "h2" }), fila(esc(detalle), { arriba: 4, alto: 24 })]),
    ...(escrito.length ? [fila("Tu inscripción", { arriba: 56, tam: 20, alto: 26, peso: 700, clase: "h2", tag: "h2" })] : []),
    ...escrito.flatMap(([k, v], i) => [
      fila(esc(k), { arriba: i ? 16 : 14, tam: 15, alto: 22, color: TENUE }),
      fila(esc(v), { arriba: 2, alto: 25 }),
    ]),
    ...(responder ? [fila(corregir.replace("este correo", "este&nbsp;correo"), { arriba: 28, alto: 25 })] : []),
    ...cierre(img),
  ];

  const html = pagina({ asunto: ASUNTO, previa: PREVIA, foto: img + "patio.jpg", alt: "El patio de Platanus de noche", filas });

  return { asunto: ASUNTO, texto, html };
}
