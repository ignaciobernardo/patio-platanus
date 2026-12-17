import { evaluate } from './cards.js';

export function remaining(used = []) {
  const u = new Uint8Array(52);
  for (const c of used) u[c] = 1;
  const d = [];
  for (let c = 0; c < 52; c++) if (!u[c]) d.push(c);
  return d;
}

// Equity exacta mano contra mano: enumera todas las cartas que faltan en la mesa.
export function equityVsHand(hero, vill, board = []) {
  const deck = remaining([...hero, ...vill, ...board]);
  const k = 5 - board.length, b0 = 2 + board.length;
  const h = [hero[0], hero[1], ...board], v = [vill[0], vill[1], ...board];
  while (h.length < 7) { h.push(0); v.push(0); }
  let win = 0, tie = 0, n = 0;
  const rec = (start, depth) => {
    if (depth === k) {
      const a = evaluate(h), b = evaluate(v);
      if (a > b) win++; else if (a === b) tie++;
      n++;
      return;
    }
    for (let i = start; i <= deck.length - (k - depth); i++) {
      h[b0 + depth] = v[b0 + depth] = deck[i];
      rec(i + 1, depth + 1);
    }
  };
  rec(0, 0);
  return { win: win / n, tie: tie / n, eq: (win + tie / 2) / n, n };
}

// Cartas que dejan a hero adelante en la siguiente calle.
export function findOuts(hero, vill, board) {
  const res = [];
  for (const c of remaining([...hero, ...vill, ...board])) {
    const a = evaluate([...hero, ...board, c]), d = evaluate([...vill, ...board, c]);
    if (a > d) res.push({ card: c, value: a });
  }
  return res;
}
