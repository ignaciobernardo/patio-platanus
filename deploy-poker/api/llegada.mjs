// The door of the Poker Night: who arrived, and the people added there who never signed up (walk-ins).
// An arrival is two columns of `inscripciones`: `llego` (when) and `llego_por` (which organiser marked it), on an approved row; unmarking empties both.
// A walk-in is a row like any other with `origen` = 'puerta': approved by whoever added it and arrived at once, with `aviso` and `admision` set
// to 'puerta' so no sweep ever writes to them (those only take '' and 'enviado'). The entries and rebuys (fichas.mjs) see them as approved people.
// GET /api/llegada gives other systems only counts, never a name, a RUT or an address.

const texto = (v, max) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

// a Chilean RUT as anyone types it (12.345.678-5, 123456785, 12345678-k) → "12.345.678-5"; "" when empty; null when its check digit is wrong
export function rutLimpio(v) {
  const s = String(v ?? "").toUpperCase().replace(/[^0-9K]/g, "");
  if (!s) return String(v ?? "").trim() ? null : "";
  const cuerpo = s.slice(0, -1), dv = s.slice(-1);
  if (!/^\d{6,8}$/.test(cuerpo)) return null;
  let suma = 0, m = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) { suma += +cuerpo[i] * m; m = m === 7 ? 2 : m + 1; }
  const r = 11 - (suma % 11), esperado = r === 11 ? "0" : r === 10 ? "K" : String(r);
  return esperado === dv ? cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "-" + dv : null;
}

// what the organisers type for a walk-in → { datos: { nombre, rut, correo } } or { error }
export function colado(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "Datos inválidos." };
  const nombre = texto(b.nombre, 120), correo = texto(b.correo, 200).toLowerCase(), rut = rutLimpio(texto(b.rut, 20));
  if (nombre.length < 2) return { error: "Falta el nombre." };
  if (rut === null) return { error: "Ese RUT no es válido: revisa el dígito verificador." };
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { error: "Revisa el correo." };
  return { datos: { nombre, rut, correo } };
}

// the counts for other systems, from every row of `inscripciones`
export function cuentasLlegada(filas) {
  const vivas = filas.filter(f => !f.eliminado), dentro = vivas.filter(f => f.estado === "aprobado");
  const confirmados = dentro.filter(f => f.origen !== "puerta" && f.asistencia === "confirmado");
  return {
    llegaron: dentro.filter(f => f.llego).length,                              // everyone marked at the door, walk-ins included
    confirmados: confirmados.length,                                             // said they would come
    faltan: confirmados.filter(f => !f.llego).length,                            // said they would come and have not arrived yet
    colados: dentro.filter(f => f.origen === "puerta").length,                   // added at the door
  };
}
