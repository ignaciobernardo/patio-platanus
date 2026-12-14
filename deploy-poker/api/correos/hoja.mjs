// "La hoja": the email is the paper. Your own copy of the sheet you just signed on the table:
// warm off-white paper, black type set like the printed form (web/ficha/impresa.html: bold label,
// plain line under it), and what you wrote in ballpoint blue, in the landing's handwriting stack.
// One yellow highlighter stroke marks what happens next. The render of the sheet on the felt closes
// the email; it sits last so that nothing is missing, and no hole opens, when images are blocked.
// Pure and dependency-free: data in, { asunto, texto, html } out. Images: deploy-poker/site/correo/hoja/.
export const nombre = "La hoja";

const PAPEL = "#F4F0E6", NEGRO = "#141414", TINTA = "#1a2a78", AMARILLO = "#FFEC40";
const PALO = "Ubuntu,Lato,'Helvetica Neue',Helvetica,Arial,sans-serif";   // the printed form's stack, then system fonts
const MANO = "'Bradley Hand','Segoe Print'," + PALO;                        // the landing's ink; plain sans where there is no handwriting face
const ANCHO = 600, COL = 516;                                              // the sheet, and its text column (86 % of it, at any width)

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const limpio = s => String(s ?? "").replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();   // one line, no control characters
const NIVELES = { "nunca jugué": "Nunca jugué", beginner: "Beginner", medium: "Medium", pro: "Pro" };   // as printed on the sheet
const mayus = s => s ? s[0].toLocaleUpperCase("es") + s.slice(1) : s;

// The facts. In the HTML each one is a bold line and a plain line, the form's own rhythm
// (the &nbsp; keep a last word from wrapping alone on a narrow phone); the plain text keeps the sentences whole.
const HECHOS = [
  ["Jueves 17 de diciembre", "18:30 a 00:00"],
  ["Platanus HQ", "Mejor ven en Uber; también hay estacionamiento en la&nbsp;calle"],
  ["24 jugadores", "3 mesas y 1 mesa final"],
  ["Buy-in $25.000", "Recompra de $25.000"],
  ["Pizza y whisky", "Chelas, sin alcohol, bebidas&nbsp;y&nbsp;música"],
];
const HECHOS_TEXTO = [
  "Jueves 17 de diciembre, 18:30 a 00:00",
  "Platanus HQ. Mejor ven en Uber; también hay estacionamiento en la calle.",
  "24 jugadores: 3 mesas y 1 mesa final",
  "Buy-in $25.000, recompra de $25.000",
  "Pizza y whisky. Chelas, sin alcohol, bebidas y música.",
];

export function correoRegistro(datos, { sitio = "https://poker.platan.us", responder = false } = {}) {
  const d = datos || {};
  const pila = limpio(d.nombre).split(" ")[0].replace(/[,.;:]+$/, "");       // first name, as it was written
  const nivel = limpio(d.nivel), clave = nivel.toLowerCase();
  const rol = limpio(d.rol).split(",").map(r => mayus(r.trim())).filter(Boolean).join(", ");
  const escrito = [                                                        // only what has a value
    ["Nivel de poker", Object.hasOwn(NIVELES, clave) ? NIVELES[clave] : nivel],
    ["Soy", rol],
    ["Restricción alimentaria", limpio(d.alimentacion)],
  ].filter(([, v]) => v);
  const base = String(sitio || "").replace(/\/+$/, "") + "/correo/hoja/";

  const asunto = "Recibimos tu inscripción al Poker Night";
  const previo = "Revisaremos las postulaciones on a rolling basis.";
  const saludo = pila ? `Hola ${pila}:` : "Hola:";

  const texto = [
    saludo,
    "Recibimos tu inscripción al Platanus Poker Night 2026.",
    "Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y te avisaremos por este correo.",
    HECHOS_TEXTO.join("\n"),
    escrito.length ? ["En tu hoja escribiste:", ...escrito.map(([k, v]) => `${k}: ${v}`)].join("\n") : "",
    responder ? "¿Algo que corregir? Responde a este correo." : "",
    "Platanus\nhttps://poker.platan.us",
  ].filter(Boolean).join("\n\n") + "\n";

  // Every block is one row of the column table, and its bottom padding is the only spacing there is.
  const t = `font-family:${PALO};font-size:16px;line-height:25px;color:${NEGRO};text-align:left;word-break:break-word;overflow-wrap:anywhere;word-wrap:break-word;`;
  const fila = (html, abajo) => `<tr><td align="left" style="padding:0 0 ${abajo}px 0;${t}">${html}</td></tr>`;
  const b = s => `<span style="font-weight:700;">${s}</span>`;
  const img = (archivo, w, h, alt, estilo) => `<img src="${esc(base + archivo)}" width="${w}" height="${h}" alt="${esc(alt)}" style="display:block;border:0;outline:none;text-decoration:none;font-family:${PALO};color:${NEGRO};${estilo}">`;
  const filas = [
    fila(img("platanus.png", 144, 30, "Platanus", "width:144px;height:30px;font-size:22px;line-height:30px;font-weight:700;"), 30),
    fila(`<h1 style="margin:0;font-family:${PALO};font-size:32px;line-height:38px;font-weight:700;color:${NEGRO};">Inscripción Poker&nbsp;Night&nbsp;2026</h1>`, 28),
    fila(esc(saludo), 14),
    fila("Recibimos tu inscripción al Platanus Poker Night&nbsp;2026.", 14),
    fila(`Hay 24 puestos. Revisaremos las postulaciones on a rolling basis y <span style="background-color:${AMARILLO};color:${NEGRO};">te&nbsp;avisaremos&nbsp;por&nbsp;este&nbsp;correo</span>.`, 40),
    ...HECHOS.map(([a, z], i) => fila(`${b(a)}<br>${z}`, i < HECHOS.length - 1 ? 16 : 40)),
    ...(escrito.length ? [
      fila("En tu hoja escribiste:", 16),
      ...escrito.map(([k, v], i) => fila(`${b(k)}<br><span class="tinta" style="font-family:${MANO};font-size:21px;line-height:30px;color:${TINTA};">${esc(v)}</span>`, i < escrito.length - 1 ? 12 : responder ? 24 : 40)),
    ] : []),
    ...(responder ? [fila("¿Algo que corregir? Responde&nbsp;a&nbsp;este&nbsp;correo.", 40)] : []),
    fila(`${b("Platanus")}<br><a href="https://poker.platan.us" target="_blank" style="color:${NEGRO};text-decoration:underline;">poker.platan.us</a>`, 0),
  ];

  const tabla = (ancho, estilo = "") => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${ancho}"${estilo ? ` bgcolor="${PAPEL}"` : ""} style="border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;${estilo}">`;
  const html = `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(asunto)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<style>table,td,h1,span,a{font-family:Arial,sans-serif !important;} .tinta{font-family:'Segoe Print',Arial,sans-serif !important;}</style><![endif]-->
<style>
:root{color-scheme:light;supported-color-schemes:light;}
body{margin:0;padding:0;}
a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;}
u + .cuerpo a{color:inherit;text-decoration:none;}
</style>
</head>
<body class="cuerpo" bgcolor="${PAPEL}" style="margin:0;padding:0;width:100%;background-color:${PAPEL};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${PAPEL};">${previo}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
<div role="article" aria-roledescription="email" aria-label="${esc(asunto)}" lang="es">
${tabla("100%", `width:100%;background-color:${PAPEL};`)}
<tr><td align="center" bgcolor="${PAPEL}" style="padding:0;background-color:${PAPEL};">
<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${ANCHO}" align="center"><tr><td><![endif]-->
${tabla("100%", `width:100%;max-width:${ANCHO}px;margin:0 auto;background-color:${PAPEL};`)}
<tr><td align="center" bgcolor="${PAPEL}" style="padding:48px 0 60px 0;background-color:${PAPEL};">
${tabla("86%").replace('style="', 'style="width:86%;')}
${filas.join("\n")}
</table>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</div>
</body>
</html>`;
  return { asunto, texto, html };
}
