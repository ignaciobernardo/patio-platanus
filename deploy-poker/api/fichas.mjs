// Entries, rebuys and chips of the Poker Night: who paid the buy-in at the door, who bought back in, who is out, and what one entry's stack is
// made of. One state kept in the database (the table `fichas`); the organisers change it from the section "Entradas y recompras" of /admin/reloj
// through POST /admin/api/fichas { accion, … }, and the big screen only ever gets counts from GET /api/reloj, never a name.
//
// Players are keyed `i<id>` for an approved row of `inscripciones` (the name stays in that table and is read when the view is built, so a name
// corrected there shows here too) and `m<n>` for someone added at the door, whose name is kept here. `siguiente` only grows, so a walk-in taken
// off the list never hands their key to the next one. An approved person without a record simply has not paid: the first tap makes the record.
// A record: { nombre (walk-ins only), entrada, recompras, addons, fuera, extra }. An add-on is bought at the break: the same price and stack as an entry. The money is counted from the records alone, so someone who paid and was later
// taken off the sign-ups still counts in the pot.
// Settings: `precio` of an entry, a rebuy and an add-on (the same), `maxRecompras` and `maxAddons` per person, `desglose`: one entry's stack as rows { valor, cantidad, color },
// empty until the organisers write their own chips; `descuento`: pesos that come out of what was collected before the prizes (the dealer), so `pozo` is what is left; `mostrar` the counts on the big screen; `reparto` of the pot in percentages for 1° to at most 5°.
// Every change leaves a line in `historial` ({ t, quien, texto }, newest last, at most HISTORIAL) and counts one more in `n`, which only grows:
// a panel that gets two answers out of order keeps the newer one.

export const PRECIO = 25_000, HISTORIAL = 200, MAX_JUGADORES = 300, MAX_FICHAS = 20, MAX_RECOMPRAS = 10, MAX_ADDONS = 10, MAX_PRECIO = 10_000_000;
export const inicial = () => ({ jugadores: {}, siguiente: 1, precio: PRECIO, maxRecompras: 1, maxAddons: 1, descuento: 0, desglose: [], mostrar: true, reparto: [], historial: [], n: 0 });

// a whole number between min and max, from a number or a string of digits (never from true, null or ""), or null
const entero = (v, min, max) => {
  if (typeof v !== "number" && !(typeof v === "string" && v.trim())) return null;
  const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const texto = (v, max) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
export const miles = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");                     // 25.000, as written in Chile
export const esClave = k => typeof k === "string" && /^[im][1-9]\d{0,8}$/.test(k);
export const normal = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();   // "is that name already there"

// one row of the stack as the panel sends it → a clean row, or null
export function ficha(b) {
  if (!b || typeof b !== "object") return null;
  const valor = entero(b.valor, 1, MAX_PRECIO), cantidad = entero(b.cantidad, 0, 10_000);
  return valor === null || cantidad === null ? null : { valor, cantidad, color: texto(b.color, 24) };
}
// the split of the pot: nothing, or one to five whole percentages (1°, 2°, …) that add up to 100
export const MAX_LUGARES = 5;
export function reparto(v) {
  if (!Array.isArray(v)) return null;
  if (!v.length) return [];
  const p = v.map(x => entero(x, 0, 100));
  return p.length <= MAX_LUGARES && !p.includes(null) && p.reduce((s, x) => s + x, 0) === 100 ? p : null;
}
// a record read back from the database. Rebuys and "out" only exist on top of a paid entry
function registro(r, manual) {
  if (!r || typeof r !== "object") return null;
  const nombre = texto(r.nombre, 60); if (manual && !nombre) return null;
  const entrada = r.entrada === true;
  const extra = entrada ? entero(r.extra, 0, MAX_PRECIO) ?? 0 : 0;   // pesos paid for chips apart from entries and rebuys ("+ $" in the panel)
  const addons = entrada ? entero(r.addons, 0, MAX_ADDONS) ?? 0 : 0;
  return { ...(manual ? { nombre } : {}), entrada, recompras: entrada ? entero(r.recompras, 0, MAX_RECOMPRAS) ?? 0 : 0, ...(addons ? { addons } : {}), fuera: entrada && r.fuera === true, ...(extra ? { extra } : {}) };
}

// a state read back from the database: a record or a row that does not make sense is dropped, an odd setting goes back to its default
export function sano(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return inicial();
  const base = inicial(), jugadores = {};
  const lista = e.jugadores && typeof e.jugadores === "object" && !Array.isArray(e.jugadores) ? Object.entries(e.jugadores) : [];
  for (const [k, r] of lista.slice(0, MAX_JUGADORES)) { if (!esClave(k)) continue; const x = registro(r, k[0] === "m"); if (x) jugadores[k] = x; }
  const mayor = Math.max(0, ...Object.keys(jugadores).filter(k => k[0] === "m").map(k => +k.slice(1)));
  const historial = (Array.isArray(e.historial) ? e.historial : []).filter(h => h && Number.isFinite(h.t) && typeof h.texto === "string")
    .slice(-HISTORIAL).map(h => ({ t: h.t, quien: texto(h.quien, 200), texto: texto(h.texto, 200) }));
  return {
    jugadores, siguiente: Math.max(entero(e.siguiente, 1, 1e9) ?? 1, mayor + 1),
    precio: entero(e.precio, 0, MAX_PRECIO) ?? base.precio, maxRecompras: entero(e.maxRecompras, 0, MAX_RECOMPRAS) ?? base.maxRecompras,
    maxAddons: entero(e.maxAddons, 0, MAX_ADDONS) ?? base.maxAddons, descuento: entero(e.descuento, 0, MAX_PRECIO) ?? 0,
    desglose: (Array.isArray(e.desglose) ? e.desglose : []).slice(0, MAX_FICHAS).map(ficha).filter(Boolean),
    mostrar: e.mostrar !== false, reparto: reparto(e.reparto) ?? [], historial, n: entero(e.n, 0, Number.MAX_SAFE_INTEGER) ?? 0,
  };
}

// the numbers of the night, from the records alone. A rebuy brings the same stack as an entry; without a stack written down there are no chips
// to count, so the chips and the average are null rather than a made-up number
// the chips for an amount of money: the same rate as an entry (its stack for its price); with no stack or no price, one chip per peso
export function fichasPor(e, monto) {
  const porEntrada = e.desglose.reduce((s, f) => s + f.valor * f.cantidad, 0);
  return porEntrada && e.precio ? Math.round(monto * porEntrada / e.precio) : monto;
}
export function cuentas(e) {
  const r = Object.values(e.jugadores);
  const entradas = r.filter(x => x.entrada).length, recompras = r.reduce((s, x) => s + (x.entrada ? x.recompras : 0), 0);
  const addons = r.reduce((s, x) => s + (x.entrada ? x.addons || 0 : 0), 0), total = entradas + recompras + addons;   // each one: a price paid, a stack handed
  const extra = r.reduce((s, x) => s + (x.entrada ? x.extra || 0 : 0), 0);
  const recaudado = total * e.precio + extra, pozo = Math.max(0, recaudado - e.descuento), vivos = r.filter(x => x.entrada && !x.fuera).length;
  const porEntrada = e.desglose.length ? e.desglose.reduce((s, f) => s + f.valor * f.cantidad, 0) : null;
  const enJuego = porEntrada === null ? null : total * porEntrada + fichasPor(e, extra);
  let premios = null;
  if (e.reparto.length) { premios = e.reparto.map(p => Math.floor(pozo * p / 100)); premios[0] += pozo - premios.reduce((s, x) => s + x, 0); }   // what rounding leaves goes to 1°
  return { entradas, recompras, addons, extra, total, recaudado, pozo, porEntrada, enJuego, vivos, promedio: enJuego === null || !vivos ? null : Math.round(enJuego / vivos), premios };
}

// an organiser's tap → the new state, or { error }. `quien` is who did it (for the history), `ahora` the time (ms) so the tests can choose it,
// `inscritos` the approved people the server read from the database, { i<id>: nombre }: a registered key outside it (and without a record) is refused.
// Tapping what is already so (paying a paid entry, "out" on someone out) changes nothing and leaves no line: two organisers tapping at once agree.
export function aplicaFichas(e, b, quien, ahora, inscritos = {}) {
  const anota = (f, linea) => ({ ...f, n: e.n + 1, historial: [...e.historial, { t: ahora, quien: texto(quien, 200) || "?", texto: texto(linea, 200) }].slice(-HISTORIAL) });
  const j = b?.jugador, r0 = esClave(j) ? e.jugadores[j] : undefined;
  const existe = !!r0 || (esClave(j) && j[0] === "i" && Object.hasOwn(inscritos, j));
  const r = r0 || { entrada: false, recompras: 0, fuera: false }, nombre = r.nombre || (esClave(j) && inscritos[j]) || "Alguien";
  const pon = (nuevo, linea) => anota({ ...e, jugadores: { ...e.jugadores, [j]: nuevo } }, `${nombre} ${linea}`);
  const accion = b?.accion;
  if (["entrada", "recompra", "addon", "monto", "fuera", "quitar"].includes(accion) && !existe) return { error: "Esa persona no está en la lista." };
  switch (accion) {
    case "entrada": {
      if (typeof b.valor !== "boolean") return { error: "Falta decir si pagó." };
      if (r.entrada === b.valor) return e;
      if (!b.valor && r.recompras) return { error: `${nombre} tiene una recompra: deshazla primero.` };
      if (!b.valor && r.addons) return { error: `${nombre} tiene un add-on: deshazlo primero.` };
      if (!b.valor && r.extra) return { error: `${nombre} compró fichas aparte: deshaz eso primero.` };
      return pon({ ...r, entrada: b.valor, recompras: 0, fuera: false }, b.valor ? "pagó la entrada" : "ya no tiene la entrada pagada");
    }
    case "recompra": {
      if (b.delta !== 1 && b.delta !== -1) return { error: "Una recompra se suma o se resta de a una." };
      if (b.delta === 1) {
        if (!r.entrada) return { error: `${nombre} todavía no paga la entrada.` };
        if (r.recompras >= e.maxRecompras) return { error: e.maxRecompras ? `${nombre} ya hizo ${e.maxRecompras === 1 ? "su recompra" : `sus ${e.maxRecompras} recompras`}.` : "Esta noche no hay recompras." };
        return pon({ ...r, recompras: r.recompras + 1, fuera: false }, "recompró");      // whoever buys back in is playing again
      }
      if (!r.recompras) return { error: `${nombre} no tiene recompras.` };
      return pon({ ...r, recompras: r.recompras - 1 }, "ya no tiene esa recompra");
    }
    case "addon": {                                            // the stack bought at the break; whoever has one is playing
      if (b.delta !== 1 && b.delta !== -1) return { error: "Un add-on se suma o se resta de a uno." };
      const n = r.addons || 0, { addons: _, ...resto } = r;
      if (b.delta === 1) {
        if (!r.entrada) return { error: `${nombre} todavía no paga la entrada.` };
        if (n >= e.maxAddons) return { error: e.maxAddons ? `${nombre} ya hizo ${e.maxAddons === 1 ? "su add-on" : `sus ${e.maxAddons} add-ons`}.` : "Esta noche no hay add-on." };
        return pon({ ...resto, addons: n + 1, fuera: false }, "hizo el add-on");
      }
      if (!n) return { error: `${nombre} no tiene add-on.` };
      return pon({ ...resto, ...(n > 1 ? { addons: n - 1 } : {}) }, "ya no tiene ese add-on");
    }
    case "monto": {                                            // chips bought for an amount that is not a whole entry: counted in the pot and the chips
      const m = entero(b.monto, -MAX_PRECIO, MAX_PRECIO); if (!m) return { error: "Escribe cuánto pagó, en pesos." };
      if (!r.entrada) return { error: `${nombre} todavía no paga la entrada.` };
      const extra = (r.extra || 0) + m; if (extra < 0) return { error: `${nombre} no tiene tanto comprado aparte.` }; if (extra > MAX_PRECIO) return { error: "Revisa el monto." };
      const { extra: _, ...resto } = r;
      return pon({ ...resto, ...(extra ? { extra } : {}), fuera: m > 0 ? false : r.fuera },
        m > 0 ? `compró $${miles(m)} en fichas (${miles(fichasPor(e, m))})` : `ya no tiene los $${miles(-m)} en fichas`);
    }
    case "fuera": {
      if (typeof b.valor !== "boolean") return { error: "Falta decir si quedó fuera." };
      if (!r.entrada) return { error: `${nombre} todavía no paga la entrada.` };
      return r.fuera === b.valor ? e : pon({ ...r, fuera: b.valor }, b.valor ? "quedó fuera" : "vuelve a jugar");
    }
    case "agregar": {                                          // someone at the door who is not on the list: never twice the same name
      const nuevo = texto(b?.nombre, 60);
      if (nuevo.length < 2) return { error: "Escribe el nombre." };
      if (Object.keys(e.jugadores).length >= MAX_JUGADORES) return { error: "Son demasiadas personas." };
      const igual = normal(nuevo), nombres = [...Object.values(e.jugadores).map(x => x.nombre).filter(Boolean), ...Object.values(inscritos)];
      if (nombres.some(x => normal(x) === igual)) return { error: `${nuevo} ya está en la lista.` };
      const k = "m" + e.siguiente;
      return anota({ ...e, siguiente: e.siguiente + 1, jugadores: { ...e.jugadores, [k]: { nombre: nuevo, entrada: false, recompras: 0, fuera: false } } }, `${nuevo} se agregó en la puerta`);
    }
    case "quitar": {                                           // only a walk-in, and only before any money: what was paid stays counted
      if (j[0] !== "m") return { error: "Solo se quita a alguien agregado en la puerta." };
      if (r.entrada) return { error: `${nombre} ya pagó: primero deshaz la entrada.` };
      const jugadores = { ...e.jugadores }; delete jugadores[j];
      return anota({ ...e, jugadores }, `${nombre} salió de la lista`);
    }
    case "ajustes": {                                          // only the fields that come; one bad field and nothing is saved
      const f = { ...e }, cambios = [];
      if (b.precio !== undefined) {
        const v = entero(b.precio, 0, MAX_PRECIO); if (v === null) return { error: "Revisa el precio." };
        if (v !== e.precio) { f.precio = v; cambios.push(`entrada a $${miles(v)}`); }
      }
      if (b.maxRecompras !== undefined) {
        const v = entero(b.maxRecompras, 0, MAX_RECOMPRAS); if (v === null) return { error: "Revisa las recompras por persona." };
        if (Object.values(e.jugadores).some(x => x.recompras > v)) return { error: "Alguien ya tiene más recompras que eso." };
        if (v !== e.maxRecompras) { f.maxRecompras = v; cambios.push(`${v} ${v === 1 ? "recompra" : "recompras"} por persona`); }
      }
      if (b.maxAddons !== undefined) {
        const v = entero(b.maxAddons, 0, MAX_ADDONS); if (v === null) return { error: "Revisa los add-ons por persona." };
        if (Object.values(e.jugadores).some(x => (x.addons || 0) > v)) return { error: "Alguien ya tiene más add-ons que eso." };
        if (v !== e.maxAddons) { f.maxAddons = v; cambios.push(`${v} ${v === 1 ? "add-on" : "add-ons"} por persona`); }
      }
      if (b.descuento !== undefined) {
        const v = entero(b.descuento, 0, MAX_PRECIO); if (v === null) return { error: "Revisa lo que sale del pozo." };
        if (v !== e.descuento) { f.descuento = v; cambios.push(v ? `salen $${miles(v)} del pozo` : "no sale nada del pozo"); }
      }
      if (b.desglose !== undefined) {
        if (!Array.isArray(b.desglose) || b.desglose.length > MAX_FICHAS) return { error: "Revisa las fichas." };
        const d = b.desglose.map(ficha); if (d.includes(null)) return { error: "Revisa los números de las fichas." };
        if (JSON.stringify(d) !== JSON.stringify(e.desglose)) { f.desglose = d; cambios.push(d.length ? `fichas por entrada: ${miles(cuentas(f).porEntrada)}` : "fichas por entrada borradas"); }
      }
      if (b.mostrar !== undefined) {
        if (typeof b.mostrar !== "boolean") return { error: "Revisa si se muestra en la pantalla." };
        if (b.mostrar !== e.mostrar) { f.mostrar = b.mostrar; cambios.push(b.mostrar ? "se muestra en la pantalla" : "no se muestra en la pantalla"); }
      }
      if (b.reparto !== undefined) {
        const v = reparto(b.reparto); if (v === null) return { error: "El reparto son hasta cinco porcentajes que suman 100." };
        if (JSON.stringify(v) !== JSON.stringify(e.reparto)) { f.reparto = v; cambios.push(v.length ? `reparto ${v.join(" / ")}` : "sin reparto"); }
      }
      return cambios.length ? anota(f, "Ajustes: " + cambios.join(", ")) : e;
    }
    default: return { error: "Esa acción no existe." };
  }
}
