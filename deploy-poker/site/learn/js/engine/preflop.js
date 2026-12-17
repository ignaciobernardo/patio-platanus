// Las 169 manos iniciales en la grilla clásica: fila/columna A..2,
// sobre la diagonal suited, bajo la diagonal offsuit.
const G = 'AKQJT98765432';
export const N = 169;

export function className(id) {
  const a = Math.floor(id / 13), b = id % 13;
  return a === b ? G[a] + G[a] : a < b ? G[a] + G[b] + 's' : G[b] + G[a] + 'o';
}
export function classOf(c1, c2) {
  const r1 = c1 >> 2, r2 = c2 >> 2;
  const a = 12 - Math.max(r1, r2), b = 12 - Math.min(r1, r2);
  if (a === b) return a * 14;
  return (c1 & 3) === (c2 & 3) ? a * 13 + b : b * 13 + a;
}
export const nCombos = id => { const a = Math.floor(id / 13), b = id % 13; return a === b ? 6 : a < b ? 4 : 12; };

export function classCombos(id) {
  const a = Math.floor(id / 13), b = id % 13, out = [];
  if (a === b) {
    const r = 12 - a;
    for (let s = 0; s < 4; s++) for (let t = s + 1; t < 4; t++) out.push([(r << 2) | s, (r << 2) | t]);
  } else {
    const hi = 12 - Math.min(a, b), lo = 12 - Math.max(a, b);
    for (let s = 0; s < 4; s++) for (let t = 0; t < 4; t++)
      if ((a < b) === (s === t)) out.push([(hi << 2) | s, (lo << 2) | t]);
  }
  return out;
}

// cnt[i][j]: combos de la clase j que quedan libres cuando tienes una mano de la clase i.
export function buildCounts() {
  const cnt = new Float32Array(N * N);
  const all = Array.from({ length: N }, (_, i) => classCombos(i));
  for (let i = 0; i < N; i++) {
    const [x, y] = all[i][0];
    for (let j = 0; j < N; j++) {
      let n = 0;
      for (const [p, q] of all[j]) if (p !== x && p !== y && q !== x && q !== y) n++;
      cnt[i * N + j] = n;
    }
  }
  return cnt;
}

// Equilibrio de Nash push/fold mano a mano por juego ficticio.
// S = stack efectivo en ciegas grandes. SB pone 0,5 y empuja o foldea; BB pone 1 y paga o foldea.
export function solvePushFold(S, eq, cnt, iters = 300) {
  const push = new Float32Array(N).fill(1), call = new Float32Array(N);
  const evP = new Float32Array(N), evC = new Float32Array(N);
  for (let it = 0; it < iters; it++) {
    for (let j = 0; j < N; j++) {
      let w = 0, e = 0;
      for (let i = 0; i < N; i++) {
        const x = cnt[j * N + i] * push[i];
        w += x; e += x * (2 * eq[j * N + i] - 1);
      }
      evC[j] = w > 0 ? S * e / w : 0;
    }
    for (let i = 0; i < N; i++) {
      let e = 0;
      for (let j = 0; j < N; j++) {
        const c = call[j];
        e += cnt[i * N + j] * (c * S * (2 * eq[i * N + j] - 1) + (1 - c));
      }
      evP[i] = e / 1225;
    }
    const a = 1 / (it + 1);
    for (let k = 0; k < N; k++) {
      push[k] += ((evP[k] > -0.5 ? 1 : 0) - push[k]) * a;
      call[k] += ((evC[k] > -1 ? 1 : 0) - call[k]) * a;
    }
  }
  // Ganancia en ciegas de empujar/pagar frente a foldear.
  return { push, call, evPush: evP.map(x => x + 0.5), evCall: evC.map(x => x + 1) };
}

export function eqVsRange(i, mask, eq, cnt) {
  let w = 0, e = 0;
  for (let j = 0; j < N; j++) if (mask[j]) { const x = cnt[i * N + j]; w += x; e += x * eq[i * N + j]; }
  return w ? e / w : 0.5;
}
export function strengthOrder(eq, cnt) {
  const ones = new Uint8Array(N).fill(1);
  const s = Array.from({ length: N }, (_, i) => eqVsRange(i, ones, eq, cnt));
  return Array.from({ length: N }, (_, i) => i).sort((a, b) => s[b] - s[a]);
}
export function topRange(order, pct) {
  const mask = new Uint8Array(N);
  let c = 0;
  for (const id of order) { if (c >= pct / 100 * 1326) break; mask[id] = 1; c += nCombos(id); }
  return mask;
}

// "66+,ATs+,A5s-A4s,KQo" → máscara de las 169 manos.
export function parseRange(str) {
  const m = new Uint8Array(N), id = (a, b, t) => (t === 's' ? Math.min(a, b) * 13 + Math.max(a, b) : Math.max(a, b) * 13 + Math.min(a, b));
  for (const raw of str.split(',')) {
    const t = raw.trim(), a = G.indexOf(t[0]), b = G.indexOf(t[1]), end = t.split('-')[1];
    if (a === b) {
      const to = end ? G.indexOf(end[0]) : t.endsWith('+') ? 0 : a;
      for (let x = Math.min(a, to); x <= Math.max(a, to); x++) m[x * 14] = 1;
    } else {
      const to = end ? G.indexOf(end[1]) : t.endsWith('+') ? a + 1 : b;
      for (let x = Math.min(b, to); x <= Math.max(b, to); x++) m[id(a, x, t[2])] = 1;
    }
  }
  return m;
}
