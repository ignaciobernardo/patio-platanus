// El solver local: equity exacta preflop y equilibrio de Nash push/fold, fuera del hilo de la UI.
import { equityVsHand } from './engine/equity.js';
import { buildCounts, solvePushFold } from './engine/preflop.js';
import { eqVec } from './match/core.js';

let eq, cnt, chart;
const ready = fetch('../data/preflop.json').then(r => r.json()).then(d => {
  eq = Float32Array.from(d.eq, x => x / 10000);
  cnt = buildCounts();
});

function buildChart() {
  const stacks = [];
  for (let s = 1; s <= 20; s += 0.5) stacks.push(s);
  const sols = stacks.map(S => solvePushFold(S, eq, cnt));
  return {
    stacks,
    push: sols.map(s => s.push), call: sols.map(s => s.call),
    evPush: sols.map(s => s.evPush), evCall: sols.map(s => s.evCall),
  };
}

onmessage = async e => {
  const { id, op, args } = e.data;
  await ready;
  let res;
  if (op === 'equity') res = equityVsHand(args.hero, args.vill, args.board);
  else if (op === 'eqvec') res = eqVec(args.hero, args.board);
  else if (op === 'chart') res = chart || (chart = buildChart());
  postMessage({ id, res });
};
