import { test } from "node:test";
import assert from "node:assert/strict";
import { ORIGINAL, inicial, avanza, queda, aplica, sano, dur } from "./reloj.mjs";

const MIN = 60e3, T0 = Date.parse("2026-12-17T19:00:00-03:00");
const corre = (e, ms) => avanza(e, T0 + ms);

test("la estructura original: 13 niveles en múltiplos de 100, descanso de pizza, mesas y mesa final; cierra a las 00:00 si parte a las 19:00", () => {
  assert.equal(ORIGINAL.length, 16);
  assert.deepEqual(ORIGINAL[0], { chica: 100, grande: 200, minutos: 30 });
  assert.deepEqual(ORIGINAL[2], { chica: 300, grande: 600, minutos: 30 });
  assert.deepEqual(ORIGINAL[3], { descanso: true, minutos: 20, nota: "Pizza · última recompra" });
  assert.deepEqual(ORIGINAL[7], { descanso: true, minutos: 10, nota: "Se arman las mesas" });
  assert.deepEqual(ORIGINAL[10], { descanso: true, minutos: 10, nota: "Mesa final" });
  assert.deepEqual(ORIGINAL[5], { chica: 500, grande: 1000, minutos: 30 });
  assert.deepEqual(ORIGINAL[8], { chica: 800, grande: 1600, minutos: 20 });
  assert.equal(ORIGINAL.slice(0, 13).reduce((s, n) => s + n.minutos, 0), 5 * 60);   // 19:00 → the 1000/2000 level starts at 00:00
  assert.deepEqual(ORIGINAL.at(-1), { chica: 4000, grande: 8000, minutos: 20 });
  assert.ok(ORIGINAL.every(n => n.descanso || (n.chica % 100 === 0 && n.grande === 2 * n.chica)));
  const e = inicial(); assert.equal(e.i, 0); assert.equal(e.corre, false); assert.equal(e.resta, 30 * MIN);
});

test("iniciar, pausar y seguir con la hora de término", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  assert.equal(e.corre, true); assert.equal(e.fin, T0 + 30 * MIN);
  assert.equal(queda(e, T0 + 5 * MIN), 25 * MIN);
  e = aplica(e, { accion: "pausar" }, T0 + 5 * MIN);
  assert.equal(e.corre, false); assert.equal(e.resta, 25 * MIN);
  e = aplica(e, { accion: "iniciar" }, T0 + 60 * MIN);          // stopped for 55 minutes: nothing moved
  assert.equal(e.i, 0); assert.equal(e.fin, T0 + 85 * MIN);
});

test("pasa solo de nivel, cruza el descanso y se detiene en 0 después del último", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  assert.equal(corre(e, 30 * MIN - 1).i, 0);
  assert.equal(corre(e, 30 * MIN).i, 1);
  assert.equal(queda(corre(e, 30 * MIN), T0 + 30 * MIN), 30 * MIN);
  const enDescanso = corre(e, 90 * MIN + 30e3);                  // 3 levels of 30, then the 20-minute pizza break
  assert.equal(enDescanso.i, 3); assert.equal(queda(enDescanso, T0 + 90 * MIN + 30e3), 19.5 * MIN);
  assert.equal(corre(e, 110 * MIN).i, 4);
  const total = ORIGINAL.reduce((s, n) => s + dur(n), 0), fin = corre(e, total + 5 * MIN);
  assert.equal(fin.i, 15); assert.equal(fin.corre, false); assert.equal(fin.resta, 0);
  assert.deepEqual(aplica(fin, { accion: "iniciar" }, T0 + total + 6 * MIN), fin);   // nothing after the last level
});

test("siguiente, anterior, ir y reiniciar empiezan el nivel desde su tiempo completo", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  e = aplica(e, { accion: "siguiente" }, T0 + 3 * MIN);
  assert.equal(e.i, 1); assert.equal(e.fin, T0 + 33 * MIN);
  e = aplica(e, { accion: "ir", n: 3 }, T0 + 4 * MIN);
  assert.equal(e.i, 3); assert.equal(e.fin, T0 + 24 * MIN);     // the pizza break is 20 minutes
  e = aplica(e, { accion: "anterior" }, T0 + 5 * MIN);
  assert.equal(e.i, 2); assert.equal(e.fin, T0 + 35 * MIN);
  e = aplica(e, { accion: "pausar" }, T0 + 6 * MIN);
  e = aplica(e, { accion: "reiniciar" }, T0 + 7 * MIN);
  assert.equal(e.corre, false); assert.equal(e.resta, 30 * MIN);
  assert.equal(aplica(aplica(inicial(), { accion: "anterior" }, T0), { accion: "anterior" }, T0).i, 0);
  assert.equal(aplica(e, { accion: "ir", n: 99 }, T0).error, "Ese nivel no existe.");
});

test("más y menos un minuto; con menos de un minuto, −1 min pasa al siguiente", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  e = aplica(e, { accion: "tiempo", segundos: 60 }, T0);
  assert.equal(queda(e, T0), 31 * MIN);
  e = aplica(e, { accion: "tiempo", segundos: -60 }, T0 + 30.5 * MIN);
  assert.equal(e.i, 1); assert.equal(queda(e, T0 + 30.5 * MIN), 30 * MIN);
  let p = aplica(inicial(), { accion: "tiempo", segundos: -60 * 35 }, T0);
  assert.equal(p.resta, 0); assert.equal(p.corre, false);
  p = aplica(p, { accion: "iniciar" }, T0);                    // stopped at 0: starting moves on at once
  assert.equal(p.i, 1); assert.equal(queda(p, T0), 30 * MIN);
});

test("editar el nivel que corre mueve su tiempo por la diferencia; editar otro no lo toca", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  e = aplica(e, { accion: "nivel", n: 0, nivel: { chica: 25, grande: 50, minutos: 35 } }, T0 + 2 * MIN);
  assert.equal(queda(e, T0 + 2 * MIN), 33 * MIN);
  e = aplica(e, { accion: "nivel", n: 3, nivel: { chica: 125, grande: 250, minutos: 15 } }, T0 + 2 * MIN);
  assert.deepEqual(e.niveles[3], { chica: 125, grande: 250, minutos: 15 }); assert.equal(queda(e, T0 + 2 * MIN), 33 * MIN);
  e = aplica(e, { accion: "nivel", n: 0, nivel: { chica: 25, grande: 50, minutos: 1 } }, T0 + 2 * MIN);   // already past its new length
  assert.equal(e.i, 1);
  assert.match(aplica(e, { accion: "nivel", n: 2, nivel: { chica: 75, grande: "x", minutos: 20 } }, T0).error, /Revisa/);
  assert.match(aplica(e, { accion: "nivel", n: 2, nivel: { chica: 75, grande: 150, minutos: 0 } }, T0).error, /Revisa/);
  assert.deepEqual(aplica(e, { accion: "nivel", n: 2, nivel: { descanso: true, minutos: 5, nota: " Café\n " } }, T0).niveles[2], { descanso: true, minutos: 5, nota: "Café" });
});

test("agregar, quitar y volver a la estructura original", () => {
  let e = aplica(inicial(), { accion: "agregar" }, T0);
  assert.deepEqual(e.niveles.at(-1), { chica: 8000, grande: 16000, minutos: 20 });
  e = aplica(e, { accion: "agregar", descanso: true, n: 6 }, T0);   // a break after the first level after the break
  assert.equal(e.niveles[7].descanso, true); assert.equal(e.niveles.length, 18);
  e = aplica(e, { accion: "ir", n: 9 }, T0);
  e = aplica(e, { accion: "agregar", n: 0 }, T0);                // above the level on now: it keeps being the same level
  assert.equal(e.i, 10); assert.deepEqual(e.niveles[1], { chica: 200, grande: 400, minutos: 30 });
  e = aplica(e, { accion: "quitar", n: 1 }, T0); assert.equal(e.i, 9);
  const antes = e.niveles[10];
  e = aplica(e, { accion: "quitar", n: 9 }, T0); assert.equal(e.i, 9); assert.deepEqual(e.niveles[9], antes);
  e = aplica(e, { accion: "original" }, T0);
  assert.deepEqual(e.niveles, ORIGINAL.map(n => ({ ...n }))); assert.equal(e.i, 9);
  let uno = { ...inicial(), niveles: [{ chica: 1, grande: 2, minutos: 5 }] };
  assert.match(aplica(uno, { accion: "quitar", n: 0 }, T0).error, /al menos/);
  assert.equal(aplica(e, { accion: "volar" }, T0).error, "Esa acción no existe.");
});

test("un estado raro en la base vuelve al inicio en vez de romper la pantalla", () => {
  assert.deepEqual(sano(null), inicial());
  assert.deepEqual(sano({ niveles: [{ chica: "a" }] }), inicial());
  const e = aplica(inicial(), { accion: "iniciar" }, T0);
  assert.deepEqual(sano(JSON.parse(JSON.stringify(e))), e);
  assert.equal(sano({ ...e, i: 99 }).i, 0);
});

test("la pantalla de pago: automática al principio, el panel la muestra u oculta, e iniciar vuelve a automática", () => {
  let e = inicial(); assert.equal(e.pago, "auto");
  e = aplica(e, { accion: "pago", valor: "no" }, T0); assert.equal(e.pago, "no");
  e = aplica(e, { accion: "pago", valor: "si" }, T0); assert.equal(e.pago, "si");
  assert.equal(aplica(e, { accion: "pago", valor: "tal vez" }, T0).error, "Esa opción no existe.");
  assert.equal(sano(JSON.parse(JSON.stringify(e))).pago, "si"); assert.equal(sano({ ...e, pago: "x" }).pago, "auto");
  e = aplica(e, { accion: "iniciar" }, T0); assert.equal(e.pago, "auto"); assert.equal(e.corre, true);
});
