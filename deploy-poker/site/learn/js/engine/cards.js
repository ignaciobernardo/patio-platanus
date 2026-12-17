// Cartas como enteros 0..51: rank = c>>2 (0 = 2 … 12 = A), palo = c&3 (♠♥♦♣).
export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';
export const SYM = ['♠', '♥', '♦', '♣'];
export const R_ONE = ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'jota', 'dama', 'rey', 'as'];
export const R_MANY = ['doses', 'treses', 'cuatros', 'cincos', 'seises', 'sietes', 'ochos', 'nueves', 'dieces', 'jotas', 'damas', 'reyes', 'ases'];
export const CATS = ['Carta alta', 'Par', 'Doble par', 'Trío', 'Escalera', 'Color', 'Full', 'Póker', 'Escalera de color'];

export const parseCards = s => (s.replace(/\s+/g, '').match(/../g) || [])
  .map(x => (RANKS.indexOf(x[0].toUpperCase()) << 2) | SUITS.indexOf(x[1].toLowerCase()));
export const cardStr = c => RANKS[c >> 2] + SUITS[c & 3];
export const cardLabel = c => (RANKS[c >> 2] === 'T' ? '10' : RANKS[c >> 2]) + SYM[c & 3];

export function straightHigh(m) {
  for (let t = 12; t >= 4; t--) if (((m >> (t - 4)) & 31) === 31) return t;
  return (m & 0x100f) === 0x100f ? 3 : -1;
}
// Empaqueta las n cartas más altas de la máscara, 4 bits cada una.
function packTop(m, n) {
  let v = 0;
  for (let r = 12; n > 0; n--) {
    while (r >= 0 && !(m & (1 << r))) r--;
    v = (v << 4) | (r >= 0 ? r : 0);
    r--;
  }
  return v;
}

const cnt = new Uint8Array(13);
// Valor comparable de la mejor jugada de 5 entre las cartas dadas: categoría<<20 | desempates.
export function evaluate(cs) {
  cnt.fill(0);
  let m = 0, s0 = 0, s1 = 0, s2 = 0, s3 = 0, n0 = 0, n1 = 0, n2 = 0, n3 = 0;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], r = c >> 2, b = 1 << r;
    cnt[r]++; m |= b;
    switch (c & 3) {
      case 0: s0 |= b; n0++; break;
      case 1: s1 |= b; n1++; break;
      case 2: s2 |= b; n2++; break;
      default: s3 |= b; n3++;
    }
  }
  const fm = n0 >= 5 ? s0 : n1 >= 5 ? s1 : n2 >= 5 ? s2 : n3 >= 5 ? s3 : 0;
  if (fm) { const sh = straightHigh(fm); if (sh >= 0) return (8 << 20) | sh; }
  let quad = -1, t1 = -1, t2 = -1, p1 = -1, p2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = cnt[r];
    if (n === 4) quad = r;
    else if (n === 3) { if (t1 < 0) t1 = r; else if (t2 < 0) t2 = r; }
    else if (n === 2) { if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; }
  }
  if (quad >= 0) return (7 << 20) | (quad << 4) | packTop(m & ~(1 << quad), 1);
  if (t1 >= 0 && (t2 >= 0 || p1 >= 0)) return (6 << 20) | (t1 << 4) | Math.max(t2, p1);
  if (fm) return (5 << 20) | packTop(fm, 5);
  const sh = straightHigh(m);
  if (sh >= 0) return (4 << 20) | sh;
  if (t1 >= 0) return (3 << 20) | (t1 << 8) | packTop(m & ~(1 << t1), 2);
  if (p2 >= 0) return (2 << 20) | (p1 << 8) | (p2 << 4) | packTop(m & ~(1 << p1) & ~(1 << p2), 1);
  if (p1 >= 0) return (1 << 20) | (p1 << 12) | packTop(m & ~(1 << p1), 3);
  return packTop(m, 5);
}

const al = r => (r === 9 || r === 10 ? 'a la ' : 'al ') + R_ONE[r];
export function describe(v) {
  const n = k => (v >> (4 * k)) & 15;
  switch (v >> 20) {
    case 8: return n(0) === 12 ? 'Escalera real' : 'Escalera de color ' + al(n(0));
    case 7: return 'Póker de ' + R_MANY[n(1)];
    case 6: return `Full de ${R_MANY[n(1)]} y ${R_MANY[n(0)]}`;
    case 5: return 'Color ' + al(n(4));
    case 4: return 'Escalera ' + al(n(0));
    case 3: return 'Trío de ' + R_MANY[n(2)];
    case 2: return `Doble par de ${R_MANY[n(2)]} y ${R_MANY[n(1)]}`;
    case 1: return 'Par de ' + R_MANY[n(3)];
    default: return 'Carta alta, ' + R_ONE[n(4)];
  }
}
