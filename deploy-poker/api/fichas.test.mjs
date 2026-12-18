import { test } from "node:test";
import assert from "node:assert/strict";
import { inicial, aplicaFichas, cuentas, sano, fichasPor, HISTORIAL } from "./fichas.mjs";

const T0 = Date.parse("2026-12-17T19:00:00-03:00"), QUIEN = "rafa@platan.us";
const INSCRITOS = { i3: "Ana Pérez", i7: "Benjamín Soto", i9: "Carla Ruiz" };
// a list of taps, one after the other: the state at the end (any error stops the test)
const toca = (e, ...cuerpos) => cuerpos.reduce((x, b, k) => { const f = aplicaFichas(x, b, QUIEN, T0 + k * 1000, INSCRITOS); assert.equal(f.error, undefined, JSON.stringify(b)); return f; }, e);
const error = (e, b) => aplicaFichas(e, b, QUIEN, T0, INSCRITOS).error;

test("al empezar: nadie pagó, $25.000, una recompra, sin fichas escritas, se muestra en la pantalla", () => {
  const e = inicial();
  assert.deepEqual(e, { jugadores: {}, siguiente: 1, precio: 25000, maxRecompras: 1, maxAddons: 1, descuento: 0, desglose: [], mostrar: true, reparto: [], historial: [], n: 0 });
  assert.deepEqual(cuentas(e), { entradas: 0, recompras: 0, addons: 0, extra: 0, total: 0, recaudado: 0, pozo: 0, porEntrada: null, enJuego: null, vivos: 0, promedio: null, premios: null });
});

test("cobrar la entrada, recomprar una vez, quedar fuera y volver", () => {
  let e = toca(inicial(), { accion: "entrada", jugador: "i3", valor: true }, { accion: "entrada", jugador: "i7", valor: true });
  assert.deepEqual(e.jugadores.i3, { entrada: true, recompras: 0, fuera: false });
  assert.deepEqual(e.historial.map(h => h.texto), ["Ana Pérez pagó la entrada", "Benjamín Soto pagó la entrada"]);
  assert.equal(e.historial[0].quien, QUIEN); assert.equal(e.historial[1].t, T0 + 1000); assert.equal(e.n, 2);
  assert.equal(toca(e, { accion: "entrada", jugador: "i3", valor: true }), e);   // a second tap (or a second organiser) changes nothing
  e = toca(e, { accion: "fuera", jugador: "i3", valor: true });
  assert.equal(cuentas(e).vivos, 1);
  e = toca(e, { accion: "recompra", jugador: "i3", delta: 1 });             // a rebuy puts them back in
  assert.deepEqual(e.jugadores.i3, { entrada: true, recompras: 1, fuera: false });
  assert.match(error(e, { accion: "recompra", jugador: "i3", delta: 1 }), /ya hizo su recompra/);
  assert.match(error(e, { accion: "recompra", jugador: "i9", delta: 1 }), /todavía no paga/);
  assert.match(error(e, { accion: "fuera", jugador: "i9", valor: true }), /todavía no paga/);
  assert.match(error(e, { accion: "entrada", jugador: "i3", valor: false }), /deshazla primero/);
  e = toca(e, { accion: "fuera", jugador: "i7", valor: true }, { accion: "fuera", jugador: "i7", valor: false });
  assert.equal(e.historial.at(-1).texto, "Benjamín Soto vuelve a jugar");
  const c = cuentas(e);
  assert.deepEqual([c.entradas, c.recompras, c.total, c.pozo, c.vivos], [2, 1, 3, 75000, 2]);
});

test("deshacer: la recompra, después la entrada", () => {
  let e = toca(inicial(), { accion: "entrada", jugador: "i3", valor: true }, { accion: "recompra", jugador: "i3", delta: 1 });
  e = toca(e, { accion: "recompra", jugador: "i3", delta: -1 }, { accion: "entrada", jugador: "i3", valor: false });
  assert.deepEqual(e.jugadores.i3, { entrada: false, recompras: 0, fuera: false });
  assert.match(error(e, { accion: "recompra", jugador: "i3", delta: -1 }), /no tiene recompras/);
  assert.deepEqual(cuentas(e).pozo, 0);
});

test("solo personas de la lista, y acciones con sus datos", () => {
  const e = inicial();
  for (const jugador of ["i4", "m1", "x3", "i0", "", undefined, 7, "i3 "]) assert.equal(error(e, { accion: "entrada", jugador, valor: true }), "Esa persona no está en la lista.", String(jugador));
  assert.match(error(e, { accion: "entrada", jugador: "i3", valor: "si" }), /si pagó/);
  assert.match(error(e, { accion: "entrada", jugador: "i3" }), /si pagó/);
  assert.match(error(toca(e, { accion: "entrada", jugador: "i3", valor: true }), { accion: "recompra", jugador: "i3", delta: 2 }), /de a una/);
  assert.equal(error(e, { accion: "volar" }), "Esa acción no existe.");
  assert.equal(error(e, null), "Esa acción no existe.");
});

test("agregar a alguien en la puerta y quitarlo mientras no haya pagado", () => {
  let e = toca(inicial(), { accion: "agregar", nombre: "  Diego\n Lagos " });
  assert.deepEqual(e.jugadores.m1, { nombre: "Diego Lagos", entrada: false, recompras: 0, fuera: false });
  assert.equal(e.siguiente, 2); assert.equal(e.historial.at(-1).texto, "Diego Lagos se agregó en la puerta");
  assert.match(error(e, { accion: "agregar", nombre: "diego lagos" }), /ya está en la lista/);
  assert.match(error(e, { accion: "agregar", nombre: "ANA PEREZ" }), /ya está en la lista/);   // a registered name, without accents
  assert.match(error(e, { accion: "agregar", nombre: " x " }), /Escribe el nombre/);
  assert.match(error(e, { accion: "quitar", jugador: "i3" }), /agregado en la puerta/);
  e = toca(e, { accion: "entrada", jugador: "m1", valor: true });
  assert.match(error(e, { accion: "quitar", jugador: "m1" }), /ya pagó/);
  e = toca(e, { accion: "entrada", jugador: "m1", valor: false }, { accion: "quitar", jugador: "m1" });
  assert.equal(e.jugadores.m1, undefined);
  e = toca(e, { accion: "agregar", nombre: "Eva Díaz" });
  assert.ok(e.jugadores.m2); assert.equal(e.jugadores.m1, undefined);                 // a key is never given twice
});

test("ajustes: precio, recompras, fichas por entrada, pantalla y reparto", () => {
  let e = toca(inicial(), { accion: "ajustes", desglose: [{ valor: 25, cantidad: 8, color: "blanca" }, { valor: "100", cantidad: "9", color: "" }, { valor: 500, cantidad: 2 }] });
  assert.deepEqual(e.desglose, [{ valor: 25, cantidad: 8, color: "blanca" }, { valor: 100, cantidad: 9, color: "" }, { valor: 500, cantidad: 2, color: "" }]);
  assert.equal(e.historial.at(-1).texto, "Ajustes: fichas por entrada: 2.100");
  e = toca(e, { accion: "entrada", jugador: "i3", valor: true }, { accion: "entrada", jugador: "i7", valor: true }, { accion: "entrada", jugador: "i9", valor: true },
    { accion: "recompra", jugador: "i3", delta: 1 }, { accion: "fuera", jugador: "i9", valor: true });
  let c = cuentas(e);
  assert.deepEqual([c.porEntrada, c.enJuego, c.vivos, c.promedio], [2100, 8400, 2, 4200]);
  e = toca(e, { accion: "ajustes", reparto: [50, 30, 20] });
  assert.deepEqual(cuentas(e).premios, [50000, 30000, 20000]);
  e = toca(e, { accion: "ajustes", precio: 10001, reparto: [34, 33, 33] });
  c = cuentas(e); assert.equal(c.pozo, 40004); assert.deepEqual(c.premios, [13602, 13201, 13201]);   // what rounding leaves goes to 1°
  assert.equal(c.premios.reduce((s, x) => s + x, 0), c.pozo);
  assert.equal(e.historial.at(-1).texto, "Ajustes: entrada a $10.001, reparto 34 / 33 / 33");
  assert.match(error(e, { accion: "ajustes", reparto: [50, 30] }), /suman 100/);
  assert.match(error(e, { accion: "ajustes", reparto: [50, 30, 30] }), /suman 100/);
  assert.match(error(e, { accion: "ajustes", maxRecompras: 0 }), /más recompras/);
  assert.match(error(e, { accion: "ajustes", precio: -1 }), /precio/);
  assert.match(error(e, { accion: "ajustes", precio: true }), /precio/);
  assert.match(error(e, { accion: "ajustes", desglose: [{ valor: 0, cantidad: 3 }] }), /números de las fichas/);
  assert.match(error(e, { accion: "ajustes", desglose: [{ valor: 25, cantidad: "" }] }), /números de las fichas/);
  assert.match(error(e, { accion: "ajustes", desglose: "25x8" }), /fichas/);
  assert.match(error(e, { accion: "ajustes", mostrar: "no" }), /pantalla/);
  assert.equal(error(e, { accion: "ajustes", precio: 10001, mostrar: "no" }) !== undefined, true);   // one bad field: nothing saved
  assert.equal(toca(e, { accion: "ajustes", precio: 10001 }), e);                   // nothing new: no line
  e = toca(e, { accion: "ajustes", mostrar: false, reparto: [], desglose: [] });
  assert.equal(e.mostrar, false); assert.deepEqual(e.reparto, []);
  c = cuentas(e); assert.equal(c.promedio, null); assert.equal(c.premios, null);
  e = toca(e, { accion: "ajustes", maxRecompras: 2 }, { accion: "recompra", jugador: "i3", delta: 1 });
  assert.equal(e.jugadores.i3.recompras, 2);
});

test("el historial guarda los últimos cambios", () => {
  let e = inicial();
  for (let k = 0; k < HISTORIAL + 20; k++) e = aplicaFichas(e, { accion: "entrada", jugador: "i3", valor: k % 2 === 0 }, QUIEN, T0 + k, INSCRITOS);
  assert.equal(e.historial.length, HISTORIAL); assert.equal(e.historial.at(-1).t, T0 + HISTORIAL + 19); assert.equal(e.n, HISTORIAL + 20);
});

test("un estado raro en la base se limpia en vez de romper el panel", () => {
  assert.deepEqual(sano(null), inicial()); assert.deepEqual(sano([]), inicial()); assert.deepEqual(sano("x"), inicial());
  const e = toca(inicial(), { accion: "agregar", nombre: "Diego Lagos" }, { accion: "entrada", jugador: "m1", valor: true }, { accion: "ajustes", desglose: [{ valor: 25, cantidad: 4, color: "roja" }], reparto: [60, 30, 10] });
  assert.deepEqual(sano(JSON.parse(JSON.stringify(e))), e);
  const raro = sano({ jugadores: { i3: { entrada: true, recompras: 99, fuera: "si" }, i7: { entrada: false, recompras: 1, fuera: true }, m4: { entrada: true }, m2: { nombre: "Eva", entrada: 1 }, "__proto__": {}, zz: {} },
    siguiente: 1, precio: "mucho", maxRecompras: -1, desglose: [{ valor: 25, cantidad: 2 }, { valor: "x" }], mostrar: 0, reparto: [90, 20, 10], historial: [{ t: 1, texto: "ok" }, { texto: "sin hora" }], n: -3 });
  assert.deepEqual(raro.jugadores, { i3: { entrada: true, recompras: 0, fuera: false }, i7: { entrada: false, recompras: 0, fuera: false }, m2: { nombre: "Eva", entrada: false, recompras: 0, fuera: false } });
  assert.equal(raro.siguiente, 3);                                                     // past the walk-ins that are there
  assert.deepEqual([raro.precio, raro.maxRecompras, raro.mostrar, raro.reparto, raro.n], [25000, 1, true, [], 0]);
  assert.deepEqual(raro.desglose, [{ valor: 25, cantidad: 2, color: "" }]);
  assert.deepEqual(raro.historial, [{ t: 1, quien: "", texto: "ok" }]);
});

test("comprar fichas por un monto: a la tasa de la entrada, suma al pozo y a las fichas, y se deshace", () => {
  let e = toca(inicial(), { accion: "ajustes", desglose: [{ valor: 100, cantidad: 10, color: "azul" }, { valor: 500, cantidad: 6, color: "blanca" }, { valor: 1000, cantidad: 6, color: "verde" }, { valor: 5000, cantidad: 2, color: "roja" }] });
  assert.equal(fichasPor(e, 5000), 4000);                      // 20.000 in chips for $25.000
  assert.match(error(e, { accion: "monto", jugador: "i3", monto: 5000 }), /todavía no paga/);
  e = toca(e, { accion: "entrada", jugador: "i3", valor: true }, { accion: "fuera", jugador: "i3", valor: true }, { accion: "monto", jugador: "i3", monto: "5000" });
  assert.deepEqual(e.jugadores.i3, { entrada: true, recompras: 0, fuera: false, extra: 5000 });   // buying chips brings you back
  assert.equal(e.historial.at(-1).texto, "Ana Pérez compró $5.000 en fichas (4.000)");
  let c = cuentas(e); assert.equal(c.pozo, 30000); assert.equal(c.extra, 5000); assert.equal(c.enJuego, 24000);
  assert.equal(sano(JSON.parse(JSON.stringify(e))).jugadores.i3.extra, 5000);
  assert.match(error(e, { accion: "entrada", jugador: "i3", valor: false }), /compró fichas aparte/);
  assert.match(error(e, { accion: "monto", jugador: "i3", monto: -6000 }), /no tiene tanto/);
  assert.match(error(e, { accion: "monto", jugador: "i3", monto: 0 }), /Escribe/);
  e = toca(e, { accion: "monto", jugador: "i3", monto: -5000 });
  assert.deepEqual(e.jugadores.i3, { entrada: true, recompras: 0, fuera: false }); assert.equal(cuentas(e).pozo, 25000);
});

test("add-on: uno por persona, al precio y con las fichas de una entrada, y se deshace", () => {
  let e = toca(inicial(), { accion: "ajustes", desglose: [{ valor: 1000, cantidad: 20 }] });
  assert.match(error(e, { accion: "addon", jugador: "i3", delta: 1 }), /todavía no paga/);
  e = toca(e, { accion: "entrada", jugador: "i3", valor: true }, { accion: "recompra", jugador: "i3", delta: 1 }, { accion: "addon", jugador: "i3", delta: 1 });
  assert.deepEqual(e.jugadores.i3, { entrada: true, recompras: 1, addons: 1, fuera: false });
  assert.equal(e.historial.at(-1).texto, "Ana Pérez hizo el add-on");
  let c = cuentas(e); assert.deepEqual([c.entradas, c.recompras, c.addons, c.total, c.pozo, c.enJuego], [1, 1, 1, 3, 75000, 60000]);
  assert.match(error(e, { accion: "addon", jugador: "i3", delta: 1 }), /ya hizo su add-on/);
  assert.match(error(e, { accion: "addon", jugador: "i3", delta: 2 }), /de a uno/);
  assert.match(error(e, { accion: "entrada", jugador: "i3", valor: false }), /tiene una recompra|tiene un add-on/);
  assert.match(error(e, { accion: "ajustes", maxAddons: 0 }), /más add-ons/);
  assert.equal(sano(JSON.parse(JSON.stringify(e))).jugadores.i3.addons, 1);
  e = toca(e, { accion: "addon", jugador: "i3", delta: -1 }, { accion: "recompra", jugador: "i3", delta: -1 });
  assert.deepEqual(e.jugadores.i3, { entrada: true, recompras: 0, fuera: false }); assert.equal(cuentas(e).pozo, 25000);
  assert.match(error(e, { accion: "addon", jugador: "i3", delta: -1 }), /no tiene add-on/);
  e = toca(e, { accion: "ajustes", maxAddons: 0 }); assert.equal(e.maxAddons, 0);
  assert.match(error(e, { accion: "addon", jugador: "i3", delta: 1 }), /no hay add-on/);
});

test("lo que sale del pozo (el crupier): el pozo y los premios son lo que queda", () => {
  let e = toca(inicial(), { accion: "entrada", jugador: "i3", valor: true }, { accion: "recompra", jugador: "i3", delta: 1 }, { accion: "ajustes", descuento: "20000", reparto: [50, 30, 20] });
  let c = cuentas(e); assert.deepEqual([c.recaudado, c.pozo, c.premios], [50000, 30000, [15000, 9000, 6000]]);
  assert.equal(e.historial.at(-1).texto, "Ajustes: salen $20.000 del pozo, reparto 50 / 30 / 20");
  assert.match(error(e, { accion: "ajustes", descuento: -1 }), /sale del pozo/);
  assert.equal(sano(JSON.parse(JSON.stringify(e))).descuento, 20000);
  e = toca(e, { accion: "ajustes", descuento: 90000 }); assert.equal(cuentas(e).pozo, 0);
});

test("reparto de hasta cinco lugares: 45 / 25 / 15 / 10 / 5 de lo que queda después del crupier", () => {
  let e = toca(inicial(), ...Array.from({ length: 38 }, (_, k) => ({ accion: "agregar", nombre: `Persona ${k}` })));
  e = toca(e, ...Array.from({ length: 38 }, (_, k) => ({ accion: "entrada", jugador: "m" + (k + 1), valor: true })), { accion: "ajustes", descuento: 100000, reparto: [45, 25, 15, 10, 5] });
  assert.deepEqual(cuentas(e).premios, [382500, 212500, 127500, 85000, 42500]);   // 38 × $25.000 = $950.000, $850.000 after the dealer
  assert.match(error(e, { accion: "ajustes", reparto: [40, 20, 15, 10, 10, 5] }), /hasta cinco/);
  assert.match(error(e, { accion: "ajustes", reparto: [45, 25, 15, 10] }), /suman 100/);
  e = toca(e, { accion: "ajustes", reparto: [100] }); assert.deepEqual(cuentas(e).premios, [850000]);
});
