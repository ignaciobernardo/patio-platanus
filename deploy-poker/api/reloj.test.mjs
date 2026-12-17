import { test } from "node:test";
import assert from "node:assert/strict";
import { ORIGINAL, inicial, avanza, queda, aplica, sano, dur } from "./reloj.mjs";

const MIN = 60e3, T0 = Date.parse("2026-12-17T19:00:00-03:00");
const corre = (e, ms) => avanza(e, T0 + ms);

test("la estructura original: 13 niveles y un descanso de 10 minutos después del 150/300", () => {
  assert.equal(ORIGINAL.length, 14);
  assert.deepEqual(ORIGINAL[5], { descanso: true, minutos: 10, nota: "Se sacan las fichas de 25" });
  assert.deepEqual(ORIGINAL[4], { chica: 150, grande: 300, minutos: 20 });
  assert.deepEqual(ORIGINAL.at(-1), { chica: 2000, grande: 4000, minutos: 20 });
  const e = inicial(); assert.equal(e.i, 0); assert.equal(e.corre, false); assert.equal(e.resta, 20 * MIN);
});

test("iniciar, pausar y seguir con la hora de término", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  assert.equal(e.corre, true); assert.equal(e.fin, T0 + 20 * MIN);
  assert.equal(queda(e, T0 + 5 * MIN), 15 * MIN);
  e = aplica(e, { accion: "pausar" }, T0 + 5 * MIN);
  assert.equal(e.corre, false); assert.equal(e.resta, 15 * MIN);
  e = aplica(e, { accion: "iniciar" }, T0 + 60 * MIN);          // stopped for 55 minutes: nothing moved
  assert.equal(e.i, 0); assert.equal(e.fin, T0 + 75 * MIN);
});

test("pasa solo de nivel, cruza el descanso y se detiene en 0 después del último", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  assert.equal(corre(e, 20 * MIN - 1).i, 0);
  assert.equal(corre(e, 20 * MIN).i, 1);
  assert.equal(queda(corre(e, 20 * MIN), T0 + 20 * MIN), 20 * MIN);
  const enDescanso = corre(e, 100 * MIN + 30e3);                 // 5 levels of 20, then the break
  assert.equal(enDescanso.i, 5); assert.equal(queda(enDescanso, T0 + 100 * MIN + 30e3), 9.5 * MIN);
  assert.equal(corre(e, 110 * MIN).i, 6);
  const total = ORIGINAL.reduce((s, n) => s + dur(n), 0), fin = corre(e, total + 5 * MIN);
  assert.equal(fin.i, 13); assert.equal(fin.corre, false); assert.equal(fin.resta, 0);
  assert.deepEqual(aplica(fin, { accion: "iniciar" }, T0 + total + 6 * MIN), fin);   // nothing after the last level
});

test("siguiente, anterior, ir y reiniciar empiezan el nivel desde su tiempo completo", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  e = aplica(e, { accion: "siguiente" }, T0 + 3 * MIN);
  assert.equal(e.i, 1); assert.equal(e.fin, T0 + 23 * MIN);
  e = aplica(e, { accion: "ir", n: 5 }, T0 + 4 * MIN);
  assert.equal(e.i, 5); assert.equal(e.fin, T0 + 14 * MIN);     // the break is 10 minutes
  e = aplica(e, { accion: "anterior" }, T0 + 5 * MIN);
  assert.equal(e.i, 4); assert.equal(e.fin, T0 + 25 * MIN);
  e = aplica(e, { accion: "pausar" }, T0 + 6 * MIN);
  e = aplica(e, { accion: "reiniciar" }, T0 + 7 * MIN);
  assert.equal(e.corre, false); assert.equal(e.resta, 20 * MIN);
  assert.equal(aplica(aplica(inicial(), { accion: "anterior" }, T0), { accion: "anterior" }, T0).i, 0);
  assert.equal(aplica(e, { accion: "ir", n: 99 }, T0).error, "Ese nivel no existe.");
});

test("más y menos un minuto; con menos de un minuto, −1 min pasa al siguiente", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  e = aplica(e, { accion: "tiempo", segundos: 60 }, T0);
  assert.equal(queda(e, T0), 21 * MIN);
  e = aplica(e, { accion: "tiempo", segundos: -60 }, T0 + 20.5 * MIN);
  assert.equal(e.i, 1); assert.equal(queda(e, T0 + 20.5 * MIN), 20 * MIN);
  let p = aplica(inicial(), { accion: "tiempo", segundos: -60 * 25 }, T0);
  assert.equal(p.resta, 0); assert.equal(p.corre, false);
  p = aplica(p, { accion: "iniciar" }, T0);                    // stopped at 0: starting moves on at once
  assert.equal(p.i, 1); assert.equal(queda(p, T0), 20 * MIN);
});

test("editar el nivel que corre mueve su tiempo por la diferencia; editar otro no lo toca", () => {
  let e = aplica(inicial(), { accion: "iniciar" }, T0);
  e = aplica(e, { accion: "nivel", n: 0, nivel: { chica: 25, grande: 50, minutos: 25 } }, T0 + 2 * MIN);
  assert.equal(queda(e, T0 + 2 * MIN), 23 * MIN);
  e = aplica(e, { accion: "nivel", n: 3, nivel: { chica: 125, grande: 250, minutos: 15 } }, T0 + 2 * MIN);
  assert.deepEqual(e.niveles[3], { chica: 125, grande: 250, minutos: 15 }); assert.equal(queda(e, T0 + 2 * MIN), 23 * MIN);
  e = aplica(e, { accion: "nivel", n: 0, nivel: { chica: 25, grande: 50, minutos: 1 } }, T0 + 2 * MIN);   // already past its new length
  assert.equal(e.i, 1);
  assert.match(aplica(e, { accion: "nivel", n: 2, nivel: { chica: 75, grande: "x", minutos: 20 } }, T0).error, /Revisa/);
  assert.match(aplica(e, { accion: "nivel", n: 2, nivel: { chica: 75, grande: 150, minutos: 0 } }, T0).error, /Revisa/);
  assert.deepEqual(aplica(e, { accion: "nivel", n: 2, nivel: { descanso: true, minutos: 5, nota: " Café\n " } }, T0).niveles[2], { descanso: true, minutos: 5, nota: "Café" });
});

test("agregar, quitar y volver a la estructura original", () => {
  let e = aplica(inicial(), { accion: "agregar" }, T0);
  assert.deepEqual(e.niveles.at(-1), { chica: 4000, grande: 8000, minutos: 20 });
  e = aplica(e, { accion: "agregar", descanso: true, n: 6 }, T0);   // a break after the first level after the break
  assert.equal(e.niveles[7].descanso, true); assert.equal(e.niveles.length, 16);
  e = aplica(e, { accion: "ir", n: 9 }, T0);
  e = aplica(e, { accion: "agregar", n: 0 }, T0);                // above the level on now: it keeps being the same level
  assert.equal(e.i, 10); assert.deepEqual(e.niveles[1], { chica: 50, grande: 100, minutos: 20 });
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
