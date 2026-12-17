// Interfaz de la partida: reparte, mueve al rival, pregunta los pasos previos y corrige cada decisión.
import { newMatch, newHand, act, legal, decide, observe, policyAll, coach, sizes, eqVecPre, PROFILES, HANDS_PER_LEVEL } from './core.js';
import { describe, cardLabel } from '../engine/cards.js';

export const RIVALS = {
  easy: { name: 'Pez', level: 'Fácil', desc: 'Paga demasiado, casi no farolea y el tamaño de su apuesta delata su mano. No piensa en lo que tienes tú.' },
  medium: { name: 'Roca', level: 'Medio', desc: 'Juega menos manos y respeta las apuestas. Farolea poco. Se le puede robar el pozo.' },
  hard: { name: 'Tiburón', level: 'Difícil', desc: 'Lee tu rango según lo que haces, farolea en la proporción correcta, no se deja robar y con pocas ciegas juega el equilibrio de Nash.' },
};
const TAGS = { abrir: 'Antes del flop', pushfold: 'Push o fold', callfold: 'Pagar o foldear', apostar: 'Apostar o pasar' };
const STUDY = { abrir: 'abrir', pushfold: 'pushfold', callfold: 'callfold' };
const CLOCK = 20000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cl = c => `<b class="s${c & 3}">${cardLabel(c)}</b>`;
let S = null;

export function startMatch(env, { diff, timed, guided }) {
  S = { env, M: newMatch(diff), diff, timed, guided, pts: 0, dec: [], est: [0, 0], lines: [], seen: new Set(), resolve: null, q: null, raf: 0 };
  nextHand();
}
export function stopMatch() { if (S) cancelAnimationFrame(S.raf); S = null; }

function nextHand() {
  const { M } = S, H = newHand(M);
  S.seen = new Set(); S.asked = false;
  S.lines = [`Mano ${M.handNo}. Ciegas ${H.sb}/${H.bb}. ${H.btn === 0 ? 'Tienes el botón: pones la ciega chica, hablas primero ahora y último después del flop.' : 'El rival tiene el botón: pones la ciega grande, hablas último ahora y primero después del flop.'}`];
  loop();
}
const say = (seat, e) => {
  const { fmt } = S.env, who = seat === 0;
  const t = e.type === 'fold' ? (who ? 'Foldeas' : 'El rival foldea')
    : e.type === 'check' ? (who ? 'Pasas' : 'El rival pasa')
      : e.type === 'call' ? `${who ? 'Pagas' : 'El rival paga'} ${fmt(e.amt)}`
        : e.allin ? `${who ? 'Vas' : 'El rival va'} all-in por ${fmt(e.to)}`
          : e.type === 'bet' ? `${who ? 'Apuestas' : 'El rival apuesta'} ${fmt(e.to)}` : `${who ? 'Subes' : 'El rival sube'} a ${fmt(e.to)}`;
  S.lines.push(t + '.');
};

async function loop() {
  const me = S, { M, env } = S, H = M.hand;
  for (;;) {
    if (S !== me) return;
    if (H.over) return finishHand();
    const before = H.board.length;
    if (H.toAct === 1) {
      render();
      await sleep(550 + Math.random() * 650);
      if (S !== me) return;
      const d = decide(M, env.ctx, M.prof);
      observe(M, d.pol, d.a);
      act(M, d.type, d.to);
      say(1, H.log.at(-1));
    } else {
      render();
      const eqv = H.street ? await env.rpc('eqvec', { hero: H.cards[0], board: H.board }) : eqVecPre(H.cards[0], env.ctx);
      if (S !== me) return;
      const res = coach(M, env.ctx, eqv);
      if (S.guided) for (const q of guideSteps(res)) {
        const a = await ask(q);
        if (S !== me) return;
        scoreStep(q, a);
      }
      const ch = await ask(null);
      if (S !== me) return;
      judge(res, ch);
      const a = ch.type === 'fold' ? 0 : ch.type === 'call' ? 1 : 2;
      const big = a === 2 && H.street === 0 && H.eff > 10 && ch.to >= 0.4 * H.eff * H.bb;
      observe(M, policyAll(M, env.ctx, PROFILES.hard), a, big, env.ctx);
      act(M, ch.type, ch.to);
      say(0, H.log.at(-1));
    }
    if (H.board.length > before) {
      const fresh = H.board.slice(before);
      S.lines.push(H.allin ? `Ya no quedan apuestas. Salen ${fresh.map(cl).join(' ')}.` : `${['', 'Flop', 'Turn', 'River'][H.street]}: ${fresh.map(cl).join(' ')}.`);
      env.sfx.deal();
    }
  }
}

// ---------- Pasos previos a la decisión ----------
function guideSteps(res) {
  const { M, env } = S, H = M.hand, { fmt, num } = env, out = [];
  if (!S.asked) {
    S.asked = true;
    const n = Math.round(M.stack[0] / H.bb * 2) / 2, set = [...new Set([n, n * 2, Math.max(1, Math.round(n / 2)), n + (n > 10 ? 6 : 2)])].sort(() => Math.random() - 0.5);
    out.push({ kind: 'choice', prompt: `Tienes ${fmt(M.stack[0])} fichas y la ciega grande es ${H.bb}. ¿Cuántas ciegas tienes?`, options: set.map(x => num(x) + ' bb'), truth: set.indexOf(n), show: num(n) + ' ciegas' });
  }
  if (res.toCall > 0) out.push({ kind: 'pct', prompt: `Hay ${fmt(res.pot)} en el pozo y pagar cuesta ${fmt(res.toCall)}. ¿Qué equity mínima pide el pozo?`, truth: res.need * 100, tol: [3, 6], name: 'El pozo pide' });
  if (H.street > 0) out.push({ kind: 'pct', prompt: '¿Cuánta equity crees que tienes contra las manos que puede tener el rival?', truth: res.E * 100, tol: [7, 14], name: 'Tu equity contra su rango es' });
  return out;
}
function scoreStep(q, a) {
  const { env } = S;
  let g, text;
  if (q.kind === 'choice') { g = a === q.truth ? 2 : 0; text = `Son ${q.show}.`; }
  else {
    const d = Math.abs(a - q.truth);
    g = d <= q.tol[0] ? 2 : d <= q.tol[1] ? 1 : 0;
    text = `${q.name} ${env.num(q.truth, 1)}%.${a == null ? '' : ` Dijiste ${a}%.`}`;
  }
  const pts = [0, 2, 5][g];
  S.pts += pts; S.est[0] += g === 2 ? 1 : 0; S.est[1]++;
  S.lines.push(`<span class="${['bad', 'half', 'ok'][g]}"><b>${['Lejos', 'Cerca', 'Preciso'][g]}</b></span> ${text}${pts ? ` +${pts}` : ''}`);
  (g === 2 ? env.sfx.ok : g ? env.sfx.half : env.sfx.bad)();
}
// Muestra una pregunta (o los botones de acción si q es null) y espera la respuesta.
function ask(q) {
  return new Promise(r => { S.q = q; S.resolve = r; render(true); });
}
function answer(v) {
  if (!S || !S.resolve) return;
  const r = S.resolve;
  S.resolve = null; cancelAnimationFrame(S.raf);
  r(v);
}

// ---------- Corrección de la decisión ----------
function judge(res, ch) {
  const { M, env } = S, H = M.hand, { fmt, num, pct } = env;
  const o = res.opts.find(x => x.type === ch.type && (ch.type !== 'raise' || x.to === ch.to)) || res.opts.find(x => x.type === ch.type);
  const best = res.opts.reduce((p, x) => (x.ev > p.ev ? x : p)), loss = (best.ev - o.ev) / H.bb, pot = res.pot / H.bb;
  const g = loss <= Math.max(0.3, 0.04 * pot) ? 2 : loss <= Math.max(1.2, 0.12 * pot) ? 1 : 0;
  const name = x => x.type === 'fold' ? 'foldear' : x.type === 'call' ? (res.toCall ? 'pagar' : 'pasar') : x.allin ? 'ir all-in' : res.toCall || H.street === 0 ? `subir a ${fmt(x.to)}` : `apostar ${fmt(x.to)}`;
  const parts = [res.toCall ? `Tenías ${pct(res.E, 0)} contra su rango y el pozo pedía ${pct(res.need, 0)}.` : `Tenías ${pct(res.E, 0)} contra su rango.`];
  if (o.type === 'raise') parts.push(o.F > 0.97 ? 'Con ese tamaño foldea casi siempre.' : `Con ese tamaño foldea el ${pct(o.F, 0)} de las veces, y cuando sigue te queda ${pct(o.Ec, 0)}.`);
  if (g < 2) parts.push(`Mejor era ${name(best)}: vale ${num(loss, 1)} ciegas más.`);
  const tag = H.street === 0 ? (H.eff <= 10 ? 'pushfold' : 'abrir') : res.toCall ? 'callfold' : 'apostar';
  const pts = [0, 5, 10][g];
  S.pts += pts;
  S.dec.push({ hand: M.handNo, street: H.street, tag, g, loss, text: parts.join(' ') });
  S.lines.push(`<span class="${['bad', 'half', 'ok'][g]}"><b>${ch.timeout ? 'Se acabó el tiempo' : ['Error', 'Aceptable', 'Buena'][g]}</b></span> ${parts.join(' ')}${pts ? ` +${pts}` : ''}`);
  (g === 2 ? env.sfx.ok : g ? env.sfx.half : env.sfx.bad)();
}

function finishHand() {
  const { M, env } = S, H = M.hand, r = H.result;
  if (r.showdown) S.lines.push(`Tú: ${describe(H.vals[0]).toLowerCase()}. Rival: ${describe(H.vals[1]).toLowerCase()}.`);
  S.lines.push(r.winner === 0 ? `Ganas el pozo de ${env.fmt(r.pot)}.` : r.winner === 1 ? `El rival gana el pozo de ${env.fmt(r.pot)}.` : 'Empate: se reparte el pozo.');
  render();
}

// ---------- Dibujo ----------
function render(turn) {
  const { M, env } = S, H = M.hand, { fmt, num } = env, R = RIVALS[S.diff];
  let i = 0;
  const img = (key, c) => { const still = S.seen.has(key); S.seen.add(key); return c == null ? env.backImg(still ? 0 : i++, undefined, still) : env.cardImg(c, still ? 0 : i++, still); };
  const show = H.over && H.result.showdown;
  const vill = show ? H.cards[1].map((c, j) => img('s' + j, c)).join('') : img('v0') + img('v1');
  const board = H.board.map((c, j) => img('b' + j, c)).join('');
  const hero = H.cards[0].map((c, j) => img('h' + j, c)).join('');
  const seat = (s, name, cards) => `<div class="seat"><div class="who"><span>${name}${H.btn === s ? ', botón' : ''}</span><b>${fmt(M.stack[s])}</b><small>${num(M.stack[s] / H.bb, 1)} bb</small></div><div class="cards">${cards}</div><div class="put">${H.bet[s] ? `<span>Puso</span><b>${fmt(H.bet[s])}</b>` : ''}</div></div>`;
  const good = S.dec.filter(d => d.g === 2).length;
  const stats = [['Rival', R.name, R.level], ['Ciegas', `${H.sb}/${H.bb}`, `Mano ${M.handNo}`], ['Puntos', S.pts], ['Decisiones buenas', S.dec.length ? Math.round(100 * good / S.dec.length) + '%' : '0%']];
  let acts;
  if (H.over) acts = `<button class="btn go" data-m="next">${M.stack[0] === 0 || M.stack[1] === 0 ? 'Ver resultado' : 'Siguiente mano'}</button>`;
  else if (turn && S.q) {
    const q = S.q;
    acts = `<p class="prompt">${q.prompt}</p>` + (q.kind === 'choice'
      ? `<div class="choices">${q.options.map((o, j) => `<button class="btn" data-m="ans" data-v="${j}">${o}</button>`).join('')}</div>`
      : `<div class="pct"><output id="pv">50%</output><input type="range" id="pr" min="0" max="100" value="50" aria-label="Porcentaje"><button class="btn go" data-m="ans">Responder</button></div>`);
  } else if (turn) {
    const L = legal(M);
    acts = `<div class="choices">${L.toCall ? '<button class="btn" data-m="fold">Fold</button>' : ''}<button class="btn" data-m="call">${L.toCall ? `Pagar ${fmt(L.toCall)}` : 'Pasar'}</button>${sizes(M).map(z => `<button class="btn" data-m="raise" data-to="${z.to}">${z.allin ? `All-in ${fmt(z.to)}` : L.toCall || H.street === 0 ? `Subir a ${fmt(z.to)}` : `Apostar ${z.label} (${fmt(z.to)})`}</button>`).join('')}</div>`;
  } else acts = `<p class="dim">${H.toAct === 1 ? 'El rival piensa…' : 'Calculando…'}</p>`;
  env.app.innerHTML = `<div class="play match"><aside class="hud"><div class="logo">OUTS</div>${stats.map(([k, v, s]) => `<div class="stat"><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('')}<div class="hb"><button class="btn" data-m="quit">Terminar</button></div></aside>
    <main class="felt"><div class="timer"${S.timed ? '' : ' hidden'}><i id="tf"></i></div><div class="tbl">${seat(1, 'Rival', vill)}
      <div class="mid"><div class="cards board">${board}</div><div class="reads"><div class="read"><span>Pozo</span><b>${fmt(H.over ? H.result.pot : H.pot + H.bet[0] + H.bet[1])}</b></div></div></div>
      ${seat(0, 'Tú', hero)}</div></main>
    <section class="panel"><div class="mlog">${S.lines.slice(-4).map(l => `<p>${l}</p>`).join('')}</div>${acts}</section></div>`;
  const pr = document.getElementById('pr');
  if (pr) { pr.oninput = () => (document.getElementById('pv').textContent = pr.value + '%'); pr.focus(); }
  cancelAnimationFrame(S.raf);
  if (turn && S.timed) {
    const t0 = performance.now(), me = S;
    const tick = () => {
      if (S !== me || !S.resolve) return;
      const p = 1 - (performance.now() - t0) / CLOCK, el = document.getElementById('tf');
      if (el) el.style.width = Math.max(0, p * 100) + '%';
      if (p <= 0) return answer(S.q ? undefined : { type: legal(M).toCall ? 'fold' : 'call', to: 0, timeout: true });
      S.raf = requestAnimationFrame(tick);
    };
    S.raf = requestAnimationFrame(tick);
  }
}

function summary() {
  const s = S, { M, env } = s, n = s.dec.length;
  stopMatch();
  const won = M.stack[1] === 0, lost = M.stack[0] === 0, good = s.dec.filter(d => d.g === 2).length, by = {};
  for (const d of s.dec) { by[d.tag] = by[d.tag] || [0, 0]; by[d.tag][0] += d.g / 2; by[d.tag][1]++; }
  const worst = Object.entries(by).filter(([k, v]) => STUDY[k] && v[1] >= 3).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1])[0];
  const costly = s.dec.filter(d => d.g < 2).sort((a, b) => b.loss - a.loss).slice(0, 3);
  const best = env.store.get('mbest', {});
  if (s.pts > (best[s.diff] || 0)) { best[s.diff] = s.pts; env.store.set('mbest', best); }
  env.app.innerHTML = `<div class="page narrow"><h1>${won ? 'Ganaste la partida' : lost ? 'Perdiste la partida' : 'Partida terminada'}</h1>
    <p>${s.pts} puntos en ${M.handNo} manos contra ${RIVALS[s.diff].name}. ${n ? `${good} de ${n} decisiones buenas.` : ''}${s.est[1] ? ` ${s.est[0]} de ${s.est[1]} estimaciones precisas.` : ''}</p>
    ${n ? `<h2>Por tipo de decisión</h2><div class="rows">${Object.entries(by).map(([k, [a, c]]) => `<span>${TAGS[k]}</span><span class="bar"><i style="width:${100 * a / c}%"></i></span><span>${Math.round(100 * a / c)}%</span>`).join('')}</div>` : ''}
    ${costly.length ? `<h2>Lo que más te costó</h2>${costly.map(d => `<p>Mano ${d.hand}, ${['antes del flop', 'flop', 'turn', 'river'][d.street]}. ${d.text}</p>`).join('')}` : ''}
    <div class="row"><button class="btn go" data-act="partida">Otra partida</button>${worst && worst[1][0] / worst[1][1] < 0.8 ? `<button class="btn" data-act="start" data-mode="aprender" data-concept="${STUDY[worst[0]]}">Repasar ${TAGS[worst[0]].toLowerCase()}</button>` : ''}<button class="btn" data-act="menu">Menú</button></div></div>`;
}

document.addEventListener('click', e => {
  if (!S) return;
  const b = e.target.closest('[data-m]');
  if (!b) return;
  const m = b.dataset.m;
  if (m === 'quit') summary();
  else if (m === 'next') { if (S.M.stack[0] === 0 || S.M.stack[1] === 0) summary(); else nextHand(); }
  else if (m === 'ans') answer(b.dataset.v != null ? +b.dataset.v : +document.getElementById('pr').value);
  else if (!S.q) answer({ type: m, to: +b.dataset.to || 0 });
});
document.addEventListener('keydown', e => {
  if (!S || !S.resolve || e.metaKey || e.ctrlKey || e.altKey) return;
  const bs = [...document.querySelectorAll('.panel .choices .btn')];
  if (/^[1-9]$/.test(e.key) && bs[+e.key - 1]) { e.preventDefault(); bs[+e.key - 1].click(); }
});
