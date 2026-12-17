// Partida mano a mano: motor de la mano, rangos, política de los bots y corrector de decisiones.
// Sin DOM: se usa igual desde la interfaz, el worker y los tests.
import { evaluate, straightHigh } from '../engine/cards.js';
import { classOf, nCombos } from '../engine/preflop.js';

// ---------- Las 1326 manos posibles ----------
export const NK = 1326;
export const K1 = new Uint8Array(NK), K2 = new Uint8Array(NK), KCLASS = new Uint8Array(NK);
const KIDX = new Int16Array(52 * 52);
for (let a = 0, k = 0; a < 52; a++) for (let b = a + 1; b < 52; b++, k++) {
  K1[k] = a; K2[k] = b; KCLASS[k] = classOf(a, b); KIDX[a * 52 + b] = KIDX[b * 52 + a] = k;
}
export const comboIndex = (a, b) => KIDX[a * 52 + b];

// ---------- Rivales ----------
// lambda: cuánto usa el rango que te atribuye (0 = te imagina con cualquier mano).
export const PROFILES = {
  easy: { id: 'easy', lambda: 0, open: 0.5, limp: 0.6, iso: 0.15, defend: 0.75, threeBet: 0.03, threeBetBluff: 0, vs3bet: 0.4, valueThr: 0.68, bluffThr: 0.3, bluffScale: 0.12, callMargin: -0.06, mdf: 0, trap: 0, nash: false, tell: true },
  medium: { id: 'medium', lambda: 0.5, open: 0.7, limp: 0, iso: 0.25, defend: 0.5, threeBet: 0.07, threeBetBluff: 0, vs3bet: 0.22, valueThr: 0.64, bluffThr: 0.33, bluffScale: 0.5, callMargin: 0.04, mdf: 0, trap: 0.1, nash: true, tell: false },
  hard: { id: 'hard', lambda: 1, open: 0.82, limp: 0, iso: 0.3, defend: 0.62, threeBet: 0.09, threeBetBluff: 0.25, vs3bet: 0.28, valueThr: 0.62, bluffThr: 0.33, bluffScale: 1, callMargin: 0, mdf: 0.75, trap: 0.2, nash: true, tell: false },
};

// ---------- Motor ----------
// Asiento 0 = tú, asiento 1 = rival. El botón pone la ciega chica: habla primero preflop y último después.
export const BLINDS = [[10, 20], [15, 30], [20, 40], [30, 60], [40, 80], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600]];
export const HANDS_PER_LEVEL = 10;

export function newMatch(diff, rnd = Math.random) {
  return { diff, prof: PROFILES[diff], stack: [1500, 1500], btn: rnd() < 0.5 ? 0 : 1, handNo: 0, hand: null, rnd };
}
export function newHand(M) {
  const rnd = M.rnd;
  M.handNo++; M.btn ^= 1;
  const [sb, bb] = BLINDS[Math.min(BLINDS.length - 1, Math.floor((M.handNo - 1) / HANDS_PER_LEVEL))];
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const H = M.hand = {
    sb, bb, btn: M.btn, cards: [[deck[0], deck[1]], [deck[2], deck[3]]], deck, di: 4, board: [], street: 0,
    pot: 0, bet: [0, 0], acted: [false, false], raises: 0, lastRaise: bb, toAct: M.btn, over: false, result: null, aggr: -1,
    eff: Math.min(M.stack[0], M.stack[1]) / bb, W: [new Float32Array(NK).fill(1), new Float32Array(NK).fill(1)], log: [], cache: { n: -1 },
  };
  for (const [seat, amt] of [[M.btn, sb], [1 - M.btn, bb]]) { const a = Math.min(amt, M.stack[seat]); M.stack[seat] -= a; H.bet[seat] += a; }
  const me = H.toAct, op = 1 - me;
  if (M.stack[me] === 0 || (M.stack[op] === 0 && H.bet[me] >= H.bet[op])) closeStreet(M);
  return H;
}
export function legal(M) {
  const H = M.hand, me = H.toAct, op = 1 - me, hi = Math.max(H.bet[0], H.bet[1]);
  const toCall = Math.min(hi - H.bet[me], M.stack[me]);
  const maxTo = Math.min(H.bet[me] + M.stack[me], H.bet[op] + M.stack[op]); // no sirve subir más de lo que el otro puede pagar
  const minTo = Math.min(maxTo, hi + Math.max(H.lastRaise, H.bb));
  return { toCall, minTo, maxTo, canRaise: maxTo > hi, pot: H.pot + H.bet[0] + H.bet[1] };
}
export function act(M, type, to) {
  const H = M.hand, me = H.toAct, op = 1 - me, L = legal(M);
  if (type === 'fold') { H.log.push({ seat: me, type }); return settle(M, op, false); }
  if (type === 'raise' && !L.canRaise) type = 'call';
  if (type === 'call') {
    const a = L.toCall;
    M.stack[me] -= a; H.bet[me] += a; H.acted[me] = true;
    H.log.push({ seat: me, type: a ? 'call' : 'check', amt: a, allin: a > 0 && M.stack[me] === 0 });
    if (H.acted[op] || M.stack[op] === 0 || M.stack[me] === 0) closeStreet(M); else H.toAct = op;
    return;
  }
  const hi = Math.max(H.bet[0], H.bet[1]);
  to = Math.max(L.minTo, Math.min(L.maxTo, Math.round(to)));
  H.log.push({ seat: me, type: hi === 0 ? 'bet' : 'raise', to, allin: to - H.bet[me] >= M.stack[me] });
  H.lastRaise = Math.max(H.bb, to - hi);
  M.stack[me] -= to - H.bet[me]; H.bet[me] = to;
  H.acted[me] = true; H.raises++; H.aggr = me; H.toAct = op;
}
function closeStreet(M) {
  const H = M.hand, d = H.bet[0] - H.bet[1];
  if (d > 0) { M.stack[0] += d; H.bet[0] -= d; } else if (d < 0) { M.stack[1] -= d; H.bet[1] += d; }
  H.pot += H.bet[0] + H.bet[1]; H.bet = [0, 0]; H.acted = [false, false]; H.raises = 0; H.lastRaise = H.bb;
  if (H.street < 3 && (M.stack[0] === 0 || M.stack[1] === 0)) {
    H.allin = true; H.street = 3;
    while (H.board.length < 5) H.board.push(H.deck[H.di++]);
  } else if (H.street < 3) {
    H.street++;
    for (let n = H.street === 1 ? 3 : 1; n > 0; n--) H.board.push(H.deck[H.di++]);
    const used = new Uint8Array(52);
    for (const c of H.board) used[c] = 1;
    for (let k = 0; k < NK; k++) if (used[K1[k]] || used[K2[k]]) H.W[0][k] = H.W[1][k] = 0;
    H.toAct = 1 - H.btn;
    return;
  }
  H.vals = [evaluate([...H.cards[0], ...H.board]), evaluate([...H.cards[1], ...H.board])];
  settle(M, H.vals[0] > H.vals[1] ? 0 : H.vals[1] > H.vals[0] ? 1 : -1, true);
}
function settle(M, w, showdown) {
  const H = M.hand, total = H.pot + H.bet[0] + H.bet[1];
  if (w >= 0) M.stack[w] += total;
  else { const half = Math.floor(total / 2); M.stack[0] += half; M.stack[1] += half; M.stack[1 - H.btn] += total - 2 * half; }
  H.bet = [0, 0]; H.pot = 0; H.over = true; H.result = { winner: w, pot: total, showdown };
}
const isFirst = (H, me) => me === H.btn && H.raises === 0 && !H.acted[me];

// ---------- Fuerza de cada mano contra un rango ----------
function straightRanks(m) {
  if (straightHigh(m) >= 0) return 0;
  let n = 0;
  for (let x = 0; x < 13; x++) if (!(m & (1 << x)) && straightHigh(m | (1 << x)) >= 0) n++;
  return n;
}
function streetCache(H) {
  if (H.cache.n === H.board.length) return H.cache;
  const val = new Int32Array(NK).fill(-1), draw = new Float32Array(NK), used = new Uint8Array(52), buf = [0, 0, ...H.board];
  let mb = 0;
  const sb = [0, 0, 0, 0];
  for (const c of H.board) { used[c] = 1; mb |= 1 << (c >> 2); sb[c & 3]++; }
  const boardSR = straightRanks(mb), flop = H.board.length === 3;
  for (let k = 0; k < NK; k++) {
    const a = K1[k], b = K2[k];
    if (used[a] || used[b]) continue;
    buf[0] = a; buf[1] = b;
    const v = val[k] = evaluate(buf);
    if (H.board.length === 5 || (v >> 20) >= 4) continue;
    const sa = sb[a & 3] + 1 + ((b & 3) === (a & 3) ? 1 : 0), sbb = sb[b & 3] + 1 + ((b & 3) === (a & 3) ? 1 : 0);
    const fd = sa === 4 || sbb === 4;
    const sr = Math.max(0, straightRanks(mb | (1 << (a >> 2)) | (1 << (b >> 2))) - boardSR);
    const o = Math.min(15, (fd ? 9 : 0) + 4 * sr - (fd && sr ? 2 : 0));
    draw[k] = flop ? 1 - ((47 - o) / 47) * ((46 - o) / 46) : o / 46;
  }
  return (H.cache = { n: H.board.length, val, draw });
}
// Después del flop: probabilidad de ir adelante ahora, más lo que aportan los proyectos.
function strengthPost(H, Wo) {
  const { val, draw } = streetCache(H), s = new Float32Array(NK), idx = [];
  for (let d = 0; d < NK; d++) if (Wo[d] > 0 && val[d] >= 0) idx.push(d);
  for (let k = 0; k < NK; k++) {
    const v = val[k];
    if (v < 0) continue;
    const a = K1[k], b = K2[k];
    let w = 0, e = 0;
    for (let i = 0; i < idx.length; i++) {
      const d = idx[i];
      if (K1[d] === a || K1[d] === b || K2[d] === a || K2[d] === b) continue;
      const x = Wo[d], u = val[d];
      w += x;
      if (v > u) e += x; else if (v === u) e += x / 2;
    }
    const hs = w > 0 ? e / w : 0.5;
    s[k] = hs + (1 - hs) * draw[k];
  }
  return s;
}
// Antes del flop: equity de cada mano contra el rango, con la tabla de 169×169.
function strengthPre(Wo, ctx) {
  const wc = new Float32Array(169), sc = new Float32Array(169), s = new Float32Array(NK);
  for (let d = 0; d < NK; d++) wc[KCLASS[d]] += Wo[d];
  for (let j = 0; j < 169; j++) wc[j] /= nCombos(j);
  for (let i = 0; i < 169; i++) {
    let w = 0, e = 0;
    for (let j = 0; j < 169; j++) { const x = ctx.cnt[i * 169 + j] * wc[j]; w += x; e += x * ctx.eq[i * 169 + j]; }
    sc[i] = w ? e / w : 0.5;
  }
  for (let k = 0; k < NK; k++) s[k] = sc[KCLASS[k]];
  return s;
}
function blend(W, lam) {
  if (lam >= 1) return W;
  const o = new Float32Array(NK);
  let sum = 0, n = 0;
  for (let k = 0; k < NK; k++) if (W[k] > 0) { sum += W[k]; n++; }
  const f = sum ? n / sum : 1;
  for (let k = 0; k < NK; k++) if (W[k] > 0) o[k] = lam * W[k] * f + (1 - lam);
  return o;
}

// ---------- Política: probabilidad de foldear, pagar/pasar y apostar/subir para cada mano posible ----------
const sig = x => 1 / (1 + Math.exp(-x));
const below = (x, t, w = 0.03) => sig((t - x) / w), above = (x, t, w = 0.04) => sig((x - t) / w);

export function policyAll(M, ctx, prof) {
  const H = M.hand, me = H.toAct, op = 1 - me, L = legal(M), Wm = H.W[me], Wo = blend(H.W[op], prof.lambda);
  const P = new Float32Array(NK * 3);
  const need = L.toCall > 0 ? L.toCall / (L.pot + L.toCall) : 0;
  const allinFaced = L.toCall > 0 && (!L.canRaise || L.toCall >= 0.4 * M.stack[me]);
  let s;
  if (H.street === 0) {
    s = strengthPre(Wo, ctx);
    const first = isFirst(H, me), nash = ctx.nash;
    const ki = nash ? Math.max(0, Math.min(nash.stacks.length - 1, Math.round((H.eff - 1) * 2))) : 0;
    const short = prof.nash && nash && H.eff <= 10;
    for (let k = 0; k < NK; k++) {
      if (Wm[k] <= 0) continue;
      const cls = KCLASS[k], pr = ctx.pr[cls];
      let f, c, r;
      if (short && first) { r = nash.push[ki][cls]; c = 0; f = 1 - r; } // con pocas ciegas, equilibrio de Nash
      else if (short && allinFaced && H.raises === 1 && me !== H.btn) { c = nash.call[ki][cls]; r = 0; f = 1 - c; }
      else if (allinFaced) { c = sig((s[k] - need - prof.callMargin) / 0.03); r = 0; f = 1 - c; }
      else if (first) { r = below(pr, prof.open); c = prof.limp * (1 - r) * below(pr, 0.92); f = 1 - r - c; }
      else if (L.toCall === 0) { r = below(pr, prof.iso); c = 1 - r; f = 0; }
      else if (H.raises === 1) {
        r = Math.min(1, below(pr, prof.threeBet) + prof.threeBetBluff * Math.exp(-(((pr - 0.55) / 0.05) ** 2)));
        c = below(pr, prof.defend) * (1 - r); f = 1 - r - c;
      } else { r = below(pr, 0.04); c = below(pr, prof.vs3bet) * (1 - r); f = 1 - r - c; }
      if (!L.canRaise) { c += r; r = 0; }
      P[k * 3] = f; P[k * 3 + 1] = c; P[k * 3 + 2] = r;
    }
  } else {
    s = strengthPost(H, Wo);
    const { draw } = H.cache;
    let rank = null, bl = 0;
    if (L.toCall > 0 && prof.mdf) { // posición de cada mano dentro del rango propio, para no foldear de más
      const ids = [];
      let tot = 0, acc = 0;
      for (let k = 0; k < NK; k++) if (Wm[k] > 0) { ids.push(k); tot += Wm[k]; }
      ids.sort((x, y) => s[y] - s[x]);
      rank = new Float32Array(NK);
      for (const id of ids) { rank[id] = acc / tot; acc += Wm[id]; }
    }
    if (L.toCall === 0) { // cuántos faroles caben por cada apuesta de valor
      let v = 0, cand = 0;
      for (let k = 0; k < NK; k++) if (Wm[k] > 0) { v += Wm[k] * above(s[k], prof.valueThr); if (s[k] < prof.bluffThr) cand += Wm[k]; }
      bl = cand ? Math.min(0.9, prof.bluffScale * v * 0.4 * [1.6, 1.3, 1][H.street - 1] / cand) : 0;
    }
    const mdf = L.toCall > 0 ? (L.pot - L.toCall) / L.pot : 0;
    for (let k = 0; k < NK; k++) {
      if (Wm[k] <= 0) continue;
      const x = s[k], pp = draw[k];
      let f, c, r;
      if (L.toCall === 0) {
        let v = above(x, prof.valueThr), b = 0;
        if (x > 0.9) v *= 1 - prof.trap;
        if (x < prof.bluffThr) { b = pp > 0.15 ? Math.min(1, 2.2 * bl) : 0.7 * bl; if (H.aggr === me && H.street === 1) b = Math.min(1, b * 1.5); }
        const semi = pp > 0.2 && x >= prof.bluffThr && x < prof.valueThr ? 0.35 * prof.bluffScale : 0;
        r = L.canRaise ? Math.min(1, v + b + semi) : 0; c = 1 - r; f = 0;
      } else {
        r = L.canRaise ? Math.min(1, above(x, 0.86 + 0.04 * H.raises, 0.03) * 0.55 + (pp > 0.25 ? 0.12 * prof.bluffScale : 0)) : 0;
        let cont = sig((x - need - prof.callMargin) / 0.035);
        if (rank && rank[k] < mdf * prof.mdf) cont = Math.max(cont, 0.85);
        c = (1 - r) * cont; f = 1 - r - c;
      }
      P[k * 3] = f; P[k * 3 + 1] = c; P[k * 3 + 2] = r;
    }
  }
  return { P, s, L, need };
}
function sizeFor(M, pol, k, prof, rnd) {
  const H = M.hand, me = H.toAct, L = pol.L, hi = Math.max(H.bet[0], H.bet[1]);
  let to;
  if (H.street === 0) {
    if (isFirst(H, me)) to = prof.nash && H.eff <= 10 ? L.maxTo : (H.eff < 25 ? 2 : 2.5) * H.bb;
    else if (L.toCall === 0) to = 3.5 * H.bb;
    else if (H.raises === 1) to = 3.2 * hi;
    else to = L.maxTo;
  } else if (L.toCall === 0) {
    const set = H.street === 3 ? [0.5, 0.66, 1] : [0.33, 0.66, 0.66, 1];
    to = (prof.tell ? 0.3 + 0.7 * pol.s[k] : set[Math.floor(rnd() * set.length)]) * L.pot;
  } else to = 3 * hi;
  to = Math.round(to / 5) * 5;
  if (to - H.bet[me] >= 0.45 * M.stack[me]) to = L.maxTo;
  return Math.max(L.minTo, Math.min(L.maxTo, to));
}
// El jugador en turno elige: sortea una acción según la política para sus cartas reales.
export function decide(M, ctx, prof, rnd = Math.random) {
  const pol = policyAll(M, ctx, prof), H = M.hand, k = comboIndex(...H.cards[H.toAct]);
  const u = rnd(), f = pol.P[k * 3], c = pol.P[k * 3 + 1];
  const a = u < f ? 0 : u < f + c ? 1 : 2;
  return { a, type: ['fold', 'call', 'raise'][a], to: a === 2 ? sizeFor(M, pol, k, prof, rnd) : 0, pol };
}
// Actualiza lo que se sabe del rango del jugador en turno tras verlo actuar (regla de Bayes).
export function observe(M, pol, a, big, ctx) {
  const H = M.hand, W = H.W[H.toAct];
  let max = 0;
  for (let k = 0; k < NK; k++) {
    if (W[k] <= 0) continue;
    const p = big ? below(ctx.pr[KCLASS[k]], [0.3, 0.15, 0.06][Math.min(2, H.raises)]) : pol.P[k * 3 + a];
    W[k] *= Math.max(0.04, p);
    if (W[k] > max) max = W[k];
  }
  if (max > 0) for (let k = 0; k < NK; k++) W[k] /= max;
}

// ---------- Opciones del jugador y corrector ----------
export function sizes(M) {
  const H = M.hand, L = legal(M), me = H.toAct, hi = Math.max(H.bet[0], H.bet[1]);
  if (!L.canRaise) return [];
  let c;
  if (H.street === 0) c = isFirst(H, me) ? [[(H.eff < 25 ? 2 : 2.5) * H.bb, H.eff < 25 ? '2 bb' : '2,5 bb']] : L.toCall === 0 ? [[3.5 * H.bb, '3,5 bb']] : [[3 * hi, '3×']];
  else c = L.toCall === 0 ? [[L.pot / 3, '⅓'], [L.pot * 2 / 3, '⅔'], [L.pot, 'pozo']] : [[3 * hi, '3×']];
  const out = [];
  for (const [t, label] of c) {
    const to = Math.round(t / 5) * 5;
    if (to >= L.minTo && to < L.maxTo && !out.some(o => o.to === to)) out.push({ to, label });
  }
  out.push({ to: L.maxTo, label: 'all-in', allin: true });
  return out;
}
// Equity de hero contra cada mano posible del rival, repartiendo todas las cartas que faltan.
export function eqVec(hero, board) {
  const out = new Float32Array(NK), win = new Float32Array(NK), cnt = new Uint32Array(NK), used = new Uint8Array(52);
  for (const c of [...hero, ...board]) used[c] = 1;
  const deck = [], ks = [], n = 5 - board.length, hb = [...hero, ...board, 0, 0].slice(0, 7), vb = [0, 0, ...board, 0, 0].slice(0, 7);
  for (let c = 0; c < 52; c++) if (!used[c]) deck.push(c);
  for (let k = 0; k < NK; k++) if (!used[K1[k]] && !used[K2[k]]) ks.push(k);
  const run = (x, y) => {
    const hv = evaluate(hb);
    for (const k of ks) {
      const a = K1[k], b = K2[k];
      if (a === x || a === y || b === x || b === y) continue;
      vb[0] = a; vb[1] = b;
      const v = evaluate(vb);
      win[k] += hv > v ? 1 : hv === v ? 0.5 : 0; cnt[k]++;
    }
  };
  const p = 2 + board.length;
  if (n === 0) run(-1, -1);
  else if (n === 1) for (const x of deck) { hb[p] = vb[p] = x; run(x, -1); }
  else for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) { hb[p] = vb[p] = deck[i]; hb[p + 1] = vb[p + 1] = deck[j]; run(deck[i], deck[j]); }
  for (const k of ks) out[k] = cnt[k] ? win[k] / cnt[k] : 0.5;
  return out;
}
export function eqVecPre(hero, ctx) {
  const out = new Float32Array(NK), row = classOf(...hero) * 169;
  for (let k = 0; k < NK; k++) out[k] = ctx.eq[row + KCLASS[k]];
  return out;
}
// Valor esperado, en fichas, de cada opción del asiento 0 contra el rango y la estrategia reales del rival.
// Es una aproximación: trata lo que queda de la mano como si se llegara al showdown, con un descuento
// cuando faltan calles y cuando se juega fuera de posición.
export function coach(M, ctx, eqv) {
  const H = M.hand, L = legal(M), [h1, h2] = H.cards[0], Wb = H.W[1], live = new Uint8Array(NK);
  let w = 0, e = 0;
  for (let d = 0; d < NK; d++) if (Wb[d] > 0 && K1[d] !== h1 && K1[d] !== h2 && K2[d] !== h1 && K2[d] !== h2) { live[d] = 1; w += Wb[d]; e += Wb[d] * eqv[d]; }
  const E = w ? e / w : 0.5, oop = H.btn !== 0;
  const real = (x, allin) => allin || H.street === 3 ? x : Math.max(0, x - [0.06, 0.03, 0.015][H.street] - (oop ? 0.02 : 0));
  const opts = [];
  if (L.toCall > 0) opts.push({ type: 'fold', to: 0, ev: 0 });
  const callAllin = L.toCall > 0 && (L.toCall >= M.stack[0] || M.stack[1] === 0);
  opts.push({ type: 'call', to: 0, ev: L.toCall > 0 ? real(E, callAllin) * (L.pot + L.toCall) - L.toCall : real(E, false) * L.pot });
  const sz = sizes(M);
  if (sz.length) {
    const ph = policyAll(M, ctx, PROFILES.hard);
    for (const z of sz) {
      const big = H.street === 0 && H.eff > 10 && z.to >= 0.4 * H.eff * H.bb, Wh = new Float32Array(NK);
      for (let k = 0; k < NK; k++) if (H.W[0][k] > 0) Wh[k] = H.W[0][k] * Math.max(0.04, big ? below(ctx.pr[KCLASS[k]], [0.3, 0.15, 0.06][Math.min(2, H.raises)]) : ph.P[k * 3 + 2]);
      const C = { ...M, stack: [...M.stack], hand: { ...H, bet: [...H.bet], acted: [...H.acted], log: [], W: [Wh, Wb] } };
      act(C, 'raise', z.to);
      const pb = policyAll(C, ctx, M.prof);
      let wf = 0, wc = 0, ec = 0;
      for (let d = 0; d < NK; d++) if (live[d]) { const pf = pb.P[d * 3]; wf += Wb[d] * pf; wc += Wb[d] * (1 - pf); ec += Wb[d] * (1 - pf) * eqv[d]; }
      const F = w ? wf / w : 0, Ec = wc ? ec / wc : 0, to = C.hand.bet[0], x = to - H.bet[0], r = to - H.bet[1];
      opts.push({ type: 'raise', to: z.to, label: z.label, allin: !!z.allin, F, Ec, ev: F * L.pot + (1 - F) * (real(Ec, !!z.allin) * (L.pot + x + r) - x) });
    }
  }
  return { E, need: L.toCall > 0 ? L.toCall / (L.pot + L.toCall) : 0, opts, pot: L.pot, toCall: L.toCall };
}
