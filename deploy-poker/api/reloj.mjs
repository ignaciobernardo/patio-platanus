// The blind clock of the Poker Night: the structure, the level on now and its time. One state kept in the database; the organisers
// change it from /admin/reloj and the big screen (/reloj) reads it from GET /api/reloj every second.
//
// The time is kept as an end time while the clock runs (`fin`, ms since the epoch) and as what is left while it is stopped (`resta`, ms),
// never as a count that someone decrements: a screen that sleeps or a page that reloads computes the same second as everyone else.
// A level that runs out moves on by itself in `avanza`, which is pure, so the server, the screen and the panel agree without a timer.
// Levels: { chica, grande, minutos } or a break { descanso: true, minutos, nota }.

// Calm, for beginners, chips = pesos (2026-12-17; the organizers asked for slower blinds, breaks for pizza and for moving tables, and
// chips worth their price): the $25.000 buy-in is 25.000 in 28 chips of 100, 500, 1.000, 2.000 and 5.000, like Chilean money. 125 big
// blinds at 100/200; 30-minute levels with small steps until the second break, then 20; every blind a multiple of 100. Starting at 19:00
// the closing time lands at 00:00 sharp: it does not finish by itself, so the organizers announce at the start that at 00:00 the prizes
// go by chip count. The last three levels are only a backstop. A break is a string (10 minutes) or [note, minutes].
export const ORIGINAL = Object.freeze([
  [100, 200, 30], [200, 400, 30], [300, 600, 30], ["Pizza · última recompra", 20],
  [400, 800, 30], [500, 1000, 30], [600, 1200, 30], "Se arman las mesas",
  [800, 1600], [1000, 2000], "Mesa final",
  [1200, 2400], [1600, 3200], [2000, 4000], [3000, 6000], [4000, 8000],
].map(n => Object.freeze(typeof n === "string" ? { descanso: true, minutos: 10, nota: n }
  : typeof n[0] === "string" ? { descanso: true, minutos: n[1], nota: n[0] } : { chica: n[0], grande: n[1], minutos: n[2] ?? 20 })));

export const dur = n => n.minutos * 60e3;
const copia = l => l.map(n => ({ ...n }));
// `pago`: the buy-in screen (QR) on the big screen. "auto" shows it before the tournament starts (level 1, stopped, full time); "si" and "no"
// are the organisers' choice from the panel. Starting the clock goes back to "auto", which hides it.
const PAGO = ["auto", "si", "no"];
export const inicial = () => ({ niveles: copia(ORIGINAL), i: 0, corre: false, fin: 0, resta: dur(ORIGINAL[0]), sonido: true, pago: "auto" });

// what the clock says at `ahora`: a running clock past the end of its level is on a later one (or stopped at 0 after the last)
export function avanza(e, ahora) {
  if (!e.corre || ahora < e.fin) return e;
  let { i, fin } = e;
  while (ahora >= fin && i < e.niveles.length - 1) { i++; fin += dur(e.niveles[i]); }
  return ahora >= fin ? { ...e, i, corre: false, fin: 0, resta: 0 } : { ...e, i, fin };
}
export const queda = (e, ahora) => e.corre ? Math.max(0, e.fin - ahora) : e.resta;

const MAX_MIN = 600, MAX_FICHA = 100_000_000;
const entero = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const texto = v => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80) : "";

// one level as the panel sends it → a clean level, or null
export function nivel(b) {
  if (!b || typeof b !== "object") return null;
  const minutos = entero(b.minutos, 1, MAX_MIN); if (minutos === null) return null;
  if (b.descanso) return { descanso: true, minutos, nota: texto(b.nota) };
  const chica = entero(b.chica, 0, MAX_FICHA), grande = entero(b.grande, 1, MAX_FICHA);
  return chica === null || grande === null ? null : { chica, grande, minutos };
}

// a state read back from the database: anything odd falls back to the start rather than breaking the screen
export function sano(e) {
  if (!e || !Array.isArray(e.niveles) || !e.niveles.length) return inicial();
  const niveles = e.niveles.map(nivel); if (niveles.includes(null)) return inicial();
  const i = entero(e.i, 0, niveles.length - 1) ?? 0, corre = e.corre === true;
  const fin = corre && Number.isFinite(e.fin) ? e.fin : 0, resta = Number.isFinite(e.resta) && e.resta >= 0 ? Math.min(e.resta, MAX_MIN * 60e3) : dur(niveles[i]);
  return { niveles, i, corre: corre && fin > 0, fin, resta: corre && fin > 0 ? 0 : resta, sonido: e.sonido !== false, pago: PAGO.includes(e.pago) ? e.pago : "auto" };
}

// level `i` from its full time, keeping the clock as it was (running or not)
const desde = (e, i, ahora) => e.corre ? { ...e, i, fin: ahora + dur(e.niveles[i]) } : { ...e, i, resta: dur(e.niveles[i]) };
// the time of the level on now moved by `ms` (never below 0: at 0 a running clock moves on, a stopped one waits at 0)
function mueve(e, ms, ahora) {
  const tope = MAX_MIN * 60e3;
  if (e.corre) return avanza({ ...e, fin: ahora + Math.min(tope, Math.max(0, e.fin - ahora + ms)) }, ahora);
  return { ...e, resta: Math.min(tope, Math.max(0, e.resta + ms)) };
}

// an organiser's button → the new state, or { error }. `ahora` is a parameter so the tests can move the clock.
export function aplica(e0, b, ahora) {
  const e = avanza(e0, ahora), n = e.niveles.length, k = b?.n === undefined ? null : entero(b.n, 0, n - 1);
  switch (b?.accion) {
    case "iniciar":
      if (e.corre || (e.resta <= 0 && e.i === n - 1)) return e;
      return avanza({ ...e, corre: true, fin: ahora + e.resta, resta: 0, pago: "auto" }, ahora);
    case "pausar":
      return e.corre ? { ...e, corre: false, fin: 0, resta: Math.max(0, e.fin - ahora) } : e;
    case "siguiente": return e.i < n - 1 ? desde(e, e.i + 1, ahora) : e;
    case "anterior": return desde(e, Math.max(0, e.i - 1), ahora);
    case "reiniciar": return desde(e, e.i, ahora);
    case "ir": return k === null ? { error: "Ese nivel no existe." } : desde(e, k, ahora);
    case "tiempo": {
      const s = entero(b.segundos, -MAX_MIN * 60, MAX_MIN * 60);
      return s === null ? { error: "Tiempo inválido." } : mueve(e, s * 1000, ahora);
    }
    case "sonido": return { ...e, sonido: !!b.valor };
    case "pago": return PAGO.includes(b.valor) ? { ...e, pago: b.valor } : { error: "Esa opción no existe." };
    case "nivel": {                                            // one row edited; a new length for the level on now moves its time by the difference
      const nuevo = nivel(b.nivel); if (k === null || !nuevo) return { error: "Revisa los números de ese nivel." };
      const niveles = copia(e.niveles); const antes = niveles[k]; niveles[k] = nuevo;
      const f = { ...e, niveles };
      return k === e.i ? mueve(f, dur(nuevo) - dur(antes), ahora) : f;
    }
    case "agregar": {                                          // after row `n` (default: at the end). A level doubles the blinds of the one above it
      if (n >= 100) return { error: "Son demasiados niveles." };
      const tras = k ?? n - 1, arriba = e.niveles.slice(0, tras + 1).reverse().find(x => !x.descanso);
      const nuevo = b.descanso ? { descanso: true, minutos: 10, nota: "" }
        : arriba ? { chica: arriba.chica * 2, grande: arriba.grande * 2, minutos: arriba.minutos } : { chica: 25, grande: 50, minutos: 20 };
      const niveles = copia(e.niveles); niveles.splice(tras + 1, 0, nuevo);
      return { ...e, niveles, i: tras + 1 <= e.i ? e.i + 1 : e.i };
    }
    case "quitar": {                                           // the level on now taken away: the one that takes its place starts from its full time
      if (k === null) return { error: "Ese nivel no existe." };
      if (n === 1) return { error: "Tiene que quedar al menos un nivel." };
      const niveles = copia(e.niveles); niveles.splice(k, 1);
      const f = { ...e, niveles };
      if (k < e.i) return { ...f, i: e.i - 1 };
      if (k === e.i) return desde(f, Math.min(e.i, niveles.length - 1), ahora);
      return f;
    }
    case "original": {                                         // the structure only: the level number and its time stay
      const niveles = copia(ORIGINAL), i = Math.min(e.i, niveles.length - 1);
      return i === e.i ? { ...e, niveles } : desde({ ...e, niveles }, i, ahora);
    }
    default: return { error: "Esa acción no existe." };
  }
}
