// Cartas pixel-art dibujadas por código a 46×64 y escaladas con nearest-neighbor en CSS.
import { RANKS } from './engine/cards.js';

export const W = 46, H = 64;
const g = s => s.trim().split(/\s+/);
const GLY = {
  A: g('.###. #...# #...# ##### #...# #...# #...#'),
  K: g('#...# #..#. #.#.. ##... #.#.. #..#. #...#'),
  Q: g('.###. #...# #...# #...# #.#.# #..#. .##.#'),
  J: g('..### ...#. ...#. ...#. ...#. #..#. .##..'),
  T: g('.#..##. ##.#..# .#.#..# .#.#..# .#.#..# .#.#..# .#..##.'),
  9: g('.###. #...# #...# .#### ....# ....# .###.'),
  8: g('.###. #...# #...# .###. #...# #...# .###.'),
  7: g('##### ....# ...#. ..#.. ..#.. ..#.. ..#..'),
  6: g('.###. #.... #.... ####. #...# #...# .###.'),
  5: g('##### #.... ####. ....# ....# #...# .###.'),
  4: g('...#. ..##. .#.#. #..#. ##### ...#. ...#.'),
  3: g('####. ....# ....# .###. ....# ....# ####.'),
  2: g('.###. #...# ....# ...#. ..#.. .#... #####'),
};
const SUIT = [
  g('...#... ..###.. .#####. ####### ##.#.## ...#... ..###..'),
  g('.##.##. ####### ####### ####### .#####. ..###.. ...#...'),
  g('...#... ..###.. .#####. ####### .#####. ..###.. ...#...'),
  g('..###.. ..###.. ##.#.## ####### ##.#.## ...#... ..###..'),
];
const L = 11, C = 20, R = 28;
const SIDES = [[L, 9], [R, 9], [L, 22], [R, 22], [L, 35], [R, 35], [L, 48], [R, 48]];
const SIX = [[L, 9], [R, 9], [L, 28], [R, 28], [L, 48], [R, 48]];
const PIPS = {
  2: [[C, 9], [C, 48]], 3: [[C, 9], [C, 28], [C, 48]],
  4: [[L, 9], [R, 9], [L, 48], [R, 48]], 5: [[L, 9], [R, 9], [L, 48], [R, 48], [C, 28]],
  6: SIX, 7: [...SIX, [C, 18]], 8: [...SIX, [C, 18], [C, 39]],
  9: [...SIDES, [C, 28]], T: [...SIDES, [C, 15], [C, 42]],
};

function bits(ctx, rows, x, y, color, scale = 1, rot = false) {
  ctx.fillStyle = color;
  const n = rows.length, w = rows[0].length;
  for (let r = 0; r < n; r++) for (let c = 0; c < w; c++) {
    if (rows[rot ? n - 1 - r : r][rot ? w - 1 - c : c] === '#') ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
  }
}
function body(ctx, edge, face) {
  ctx.fillStyle = edge;
  ctx.fillRect(2, 0, W - 4, H); ctx.fillRect(0, 2, W, H - 4); ctx.fillRect(1, 1, W - 2, H - 2);
  ctx.fillStyle = face;
  ctx.fillRect(3, 1, W - 6, H - 2); ctx.fillRect(1, 3, W - 2, H - 6); ctx.fillRect(2, 2, W - 4, H - 4);
}
function canvas() {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  return [cv, cv.getContext('2d')];
}

const cache = new Map();
export function cardURL(c, pal, four) {
  const key = c + pal.id + (four ? 4 : 2);
  if (cache.has(key)) return cache.get(key);
  const [cv, ctx] = canvas();
  const r = RANKS[c >> 2], s = c & 3;
  const col = (four && pal.four[s]) || pal.suits[s];
  body(ctx, pal.edge, pal.face);
  const gl = GLY[r], gw = gl[0].length, gx = gw === 7 ? 3 : 4;
  bits(ctx, gl, gx, 4, col); bits(ctx, SUIT[s], 3, 13, col);
  bits(ctx, gl, W - gx - gw, H - 11, col, 1, true); bits(ctx, SUIT[s], W - 10, H - 20, col, 1, true);
  if (r === 'A') bits(ctx, SUIT[s], 12, 21, col, 3);
  else if (PIPS[r]) for (const [x, y] of PIPS[r]) bits(ctx, SUIT[s], x, y, col, 1, y > 28);
  else {
    ctx.fillStyle = col; ctx.fillRect(11, 9, 24, 46);
    bits(ctx, gl, 15, 21, pal.face, 3);
    bits(ctx, SUIT[s], 13, 11, pal.face); bits(ctx, SUIT[s], 26, 46, pal.face, 1, true);
  }
  const url = cv.toDataURL();
  cache.set(key, url);
  return url;
}
export function backURL(pal) {
  const key = 'back' + pal.id;
  if (cache.has(key)) return cache.get(key);
  const [cv, ctx] = canvas();
  body(ctx, pal.edge, pal.face);
  ctx.fillStyle = pal.back; ctx.fillRect(4, 4, W - 8, H - 8);
  ctx.fillStyle = pal.back2;
  for (let y = 6; y < H - 6; y += 2) for (let x = 6; x < W - 6; x += 2) if (((x + y) / 2) % 4 === 0 || ((x - y) / 2 + 64) % 4 === 0) ctx.fillRect(x, y, 2, 2);
  const url = cv.toDataURL();
  cache.set(key, url);
  return url;
}
