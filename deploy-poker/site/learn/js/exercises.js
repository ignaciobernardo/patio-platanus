// Generadores de ejercicios. Cada uno devuelve { concept, prompt, table, input, grade(respuesta) }.
import { evaluate, describe, cardLabel, CATS, R_MANY } from './engine/cards.js';
import { equityVsHand, findOuts, remaining } from './engine/equity.js';
import { className, classCombos, nCombos, topRange, eqVsRange, parseRange, N } from './engine/preflop.js';

const ri = n => Math.floor(Math.random() * n);
const pick = a => a[ri(a.length)];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const deal = (n, ex = []) => shuffle(remaining(ex)).slice(0, n);
export const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const pct = (x, d = 1) => (x * 100).toFixed(d).replace('.', ',') + '%';
const num = x => String(x).replace('.', ',');
const cl = c => `<b class="s${c & 3}">${cardLabel(c)}</b>`;
const cls = a => a.map(cl).join(' ');
const near = (full, half) => (a, t) => { const d = Math.abs(a - t); return d <= full ? 1 : d <= half ? 0.5 : 0; };
const ONES = new Uint8Array(N).fill(1);
import { K1, K2, NK } from './match/core.js';
const ID = {};
for (let id = 0; id < N; id++) ID[className(id)] = id;

const POTS = [60, 120, 180, 240, 300, 360, 480, 600, 900, 1200];
const FR = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 3 / 2, 2];

// Hero va atrás contra una mano hecha y tiene entre lo y hi outs.
export function drawScenario(street, lo = 3, hi = 15, kind) {
  for (;;) {
    const d = deal(4 + street);
    const hero = d.slice(0, 2), vill = d.slice(2, 4), board = d.slice(4);
    const hv = evaluate([...hero, ...board]), vv = evaluate([...vill, ...board]);
    if (hv >= vv || (vv >> 20) < 1 || (vv >> 20) <= (evaluate(board) >> 20)) continue;
    const outs = findOuts(hero, vill, board);
    if (outs.length < lo || outs.length > hi) continue;
    const sc = { hero, vill, board, outs }, cats = new Set(outs.map(o => o.value >> 20));
    if (kind === 'flush' && !(cats.size === 1 && cats.has(5))) continue;
    if (kind === 'straight' && !(cats.size === 1 && cats.has(4))) continue;
    if (kind === 'pair' && ![...cats].every(c => c >= 1 && c <= 3)) continue;
    if (kind === 'mixed' && cats.size < 2 && !dirtyLines(sc).length) continue;
    return sc;
  }
}
function outsLines(outs) {
  const m = new Map();
  for (const o of outs) { const k = CATS[o.value >> 20]; if (!m.has(k)) m.set(k, []); m.get(k).push(o.card); }
  return [...m].map(([k, v]) => `${k}: ${cls(v)}`);
}
// Cartas que mejoran a hero pero no alcanzan, porque el rival queda igual o mejor.
function dirtyLines({ hero, vill, board, outs }) {
  const before = evaluate([...hero, ...board]) >> 20, clean = new Set(outs.map(o => o.card)), m = new Map();
  for (const c of remaining([...hero, ...vill, ...board])) {
    if (clean.has(c)) continue;
    const a = evaluate([...hero, ...board, c]) >> 20;
    if (a <= before || a <= (evaluate([...board, c]) >> 20)) continue;
    const k = CATS[evaluate([...vill, ...board, c]) >> 20];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return [...m].map(([k, v]) => `No ${v.length > 1 ? 'cuentan' : 'cuenta'} ${cls(v)}: te ${v.length > 1 ? 'mejoran' : 'mejora'}, pero el rival queda con ${k.toLowerCase()}.`);
}
function pickBet(eq) {
  const ok = FR.filter(f => Math.abs(f / (1 + 2 * f) - eq) >= 0.04);
  return { P: pick(POTS), f: pick(ok.length ? ok : FR) };
}
// Tipo de cruce antes del flop y la nota que lo explica.
function matchup(h, v) {
  const [a, b] = [h[0] >> 2, h[1] >> 2].sort((x, y) => y - x), [c, d] = [v[0] >> 2, v[1] >> 2].sort((x, y) => y - x);
  const hp = a === b, vp = c === d;
  if (hp && vp) return ['parpar', 'Par contra par: el más alto gana cerca del 80% de las veces.'];
  if (hp || vp) {
    const p = hp ? a : c, [x, y] = hp ? [c, d] : [a, b];
    if (x === p || y === p) return ['bloqueo', 'El par bloquea una carta del rival: cerca de 70/30 si la otra es más alta, 90/10 si es más baja.'];
    if (y > p) return ['paraltas', 'Par contra dos cartas más altas: la clásica moneda al aire, cerca de 55/45 para el par.'];
    if (x > p) return ['parmedio', 'Par contra una carta más alta y una más baja: cerca de 70/30 para el par.'];
    return ['parbajas', 'Par contra dos cartas más bajas: cerca de 85/15 para el par.'];
  }
  if (a === c || a === d || b === c || b === d) return ['dominada', 'Comparten una carta y decide el kicker: la mano dominada gana solo entre 25 y 30%.'];
  if (b > c || d > a) return ['altasbajas', 'Dos cartas altas contra dos bajas: cerca de 63/37.'];
  return ['intercaladas', 'Cartas intercaladas: cerca de 57/43 para quien tiene la más alta.'];
}
// Tipo de proyecto para la clave de la tarjeta, en el mismo orden en que drawScenario filtra.
// Los tipos se pisan (un color puede tener outs sucios), así que un paso con tipo fijo usa el suyo.
function outsKind(sc) {
  const cats = new Set(sc.outs.map(o => o.value >> 20));
  if (cats.size === 1 && cats.has(5)) return 'flush';
  if (cats.size === 1 && cats.has(4)) return 'straight';
  if ([...cats].every(c => c >= 1 && c <= 3)) return 'pair';
  if (cats.size >= 2 || dirtyLines(sc).length) return 'mixed';
  return 'otro';
}

// Cinco cartas que forman exactamente la jugada pedida, sin usar las de `used`.
const PATTERN = { 0: [1, 1, 1, 1, 1], 1: [2, 1, 1, 1], 2: [2, 2, 1], 3: [3, 1, 1], 6: [3, 2], 7: [4, 1] };
function handOf(cat, used = []) {
  const free = new Uint8Array(52).fill(1);
  for (const c of used) free[c] = 0;
  const ofRank = r => shuffle([0, 1, 2, 3].map(s => r * 4 + s).filter(c => free[c]));
  for (;;) {
    let cards = [];
    if (cat === 4 || cat === 8) {
      const hi = 3 + ri(10), ranks = [0, 1, 2, 3, 4].map(k => (hi - k < 0 ? 12 : hi - k));
      const s = ri(4);
      cards = ranks.map(r => (cat === 8 ? r * 4 + s : ofRank(r)[0]));
    } else if (cat === 5) {
      const s = ri(4);
      cards = shuffle([...Array(13).keys()]).slice(0, 5).map(r => r * 4 + s);
    } else {
      const ranks = shuffle([...Array(13).keys()]);
      PATTERN[cat].forEach((n, k) => cards.push(...ofRank(ranks[k]).slice(0, n)));
    }
    if (cards.length === 5 && cards.every(c => c >= 0 && free[c]) && evaluate(cards) >> 20 === cat) return cards;
  }
}
// Ordena para leer de un vistazo: primero los grupos (trío, par), después de mayor a menor; la escalera al cinco con el as al final.
function sortHand(cards) {
  const n = r => cards.filter(c => c >> 2 === r).length, v = evaluate(cards), low = (v >> 20 === 4 || v >> 20 === 8) && (v & 15) === 3;
  const rk = c => (low && c >> 2 === 12 ? -1 : c >> 2);
  return [...cards].sort((a, b) => n(b >> 2) - n(a >> 2) || rk(b) - rk(a));
}
const SAME = [
  'Con carta alta se compara la carta más alta. Si es igual, la siguiente, y así hasta la quinta.',
  'Gana el par más alto. Si el par es el mismo, decide la carta más alta de las que sobran: el kicker.',
  'Se compara primero el par más alto, después el segundo, y al final la quinta carta.',
  'Gana el trío más alto.',
  'Gana la escalera que termina más arriba. A-2-3-4-5 es la más baja de todas.',
  'Se compara la carta más alta del color. Si es igual, la siguiente.',
  'Manda el trío del full: si es igual, decide el par.',
  'Gana el póker más alto.',
  'Gana la que termina más arriba. La más alta de todas, del 10 al as, es la escalera real.',
];

// Rangos de apertura de referencia, simplificados: mesa de 6, 100 ciegas, nadie ha entrado antes.
const POS = {
  utg: { name: 'UTG', long: 'primera posición', left: 5, r: '66+,ATs+,A5s-A4s,KTs+,QTs+,JTs,T9s,AJo+,KQo' },
  hj: { name: 'HJ', long: 'posición media', left: 4, r: '55+,A9s+,A5s-A2s,K9s+,Q9s+,J9s+,T9s,98s,ATo+,KJo+,QJo' },
  co: { name: 'CO', long: 'justo antes del botón', left: 3, r: '22+,A2s+,K8s+,Q9s+,J9s+,T8s+,97s+,87s,76s,65s,ATo+,KTo+,QTo+,JTo' },
  btn: { name: 'Botón', long: 'la mejor posición', left: 2, r: '22+,A2s+,K2s+,Q5s+,J7s+,T7s+,96s+,85s+,75s+,64s+,54s,A2o+,K8o+,Q9o+,J9o+,T9o,98o' },
  sb: { name: 'Ciega chica', long: 'solo queda la ciega grande', left: 1, r: '22+,A2s+,K4s+,Q6s+,J7s+,T7s+,97s+,86s+,75s+,65s,54s,A5o+,K9o+,Q9o+,J9o+,T9o' },
};
for (const p of Object.values(POS)) {
  p.mask = parseRange(p.r);
  p.pct = p.mask.reduce((a, v, i) => a + v * nCombos(i), 0) / 1326;
  p.edge = id => [-13, 13, -1, 1].some(d => { const j = id + d; return j >= 0 && j < N && (Math.abs(d) === 13 || Math.floor(j / 13) === Math.floor(id / 13)) && p.mask[j] !== p.mask[id]; });
}
const bank = (q, a, wrong, why) => ({ q, a, wrong, why });
const ACCION = [
  bank('Nadie ha apostado en esta ronda y te toca. ¿Qué puedes hacer?', 'Pasar o apostar', ['Pagar o foldear', 'Solo foldear', 'Subir o pagar'], 'Sin una apuesta delante no hay nada que pagar: pasas, que es seguir sin poner fichas, o apuestas.'),
  bank('Tu rival apostó 100. ¿Qué puedes hacer?', 'Foldear, pagar o subir', ['Pasar o apostar', 'Solo pagar', 'Pasar o foldear'], 'Con una apuesta delante ya no se puede pasar: igualas, subes o te retiras.'),
  bank('Tu rival apostó 100 y decides pagar. ¿Cuántas fichas pones?', '100', ['50', '200', 'Las que quieras'], 'Pagar es igualar la apuesta exacta.'),
  bank('Tu rival apostó 100 y quieres subir. ¿Cuál es el mínimo al que puedes subir?', '200', ['101', '150', '300'], 'La subida mínima tiene el tamaño de la apuesta anterior: sus 100 más otros 100.'),
  bank('Apuestas y tu rival foldea. ¿Qué pasa?', 'Ganas el pozo sin mostrar tus cartas', ['Sale otra carta', 'Tienes que mostrar tus cartas', 'Se devuelven las fichas'], 'Si nadie paga, la mano termina ahí. Por eso existen los faroles.'),
  bank('En el flop pasas y tu rival también pasa. ¿Qué pasa?', 'Sale el turn', ['Se muestran las cartas', 'Gana el que pasó primero', 'Se repite la ronda'], 'Cuando todos pasan o igualan, la ronda se cierra y sale la carta siguiente.'),
  bank('¿Qué significa ir all-in?', 'Apostar todas tus fichas', ['Pagar la ciega', 'Apostar el tamaño del pozo', 'Mostrar tus cartas'], 'No se puede apostar más de lo que tienes en la mesa, y tampoco te pueden sacar de una mano por no tener más.'),
  bank('En el river tu rival apuesta y pagas. ¿Qué pasa?', 'Se muestran las cartas y gana la mejor jugada', ['Sale otra carta', 'Gana el que apostó', 'Se reparte el pozo'], 'Después del river no hay más cartas: si alguien paga la última apuesta, se comparan las manos.'),
];
const POSICION = [
  bank('Mesa de 6, antes del flop. ¿Quién habla primero?', 'El que está a la izquierda de la ciega grande', ['La ciega chica', 'El botón', 'La ciega grande'], 'Las ciegas ya pusieron fichas, así que antes del flop hablan al final. Parte el jugador que las sigue, que se llama UTG.'),
  bank('Después del flop, ¿quién habla último?', 'El botón', ['La ciega grande', 'La ciega chica', 'El que apostó antes'], 'El botón habla último en el flop, el turn y el river. Ve lo que hacen todos antes de decidir: por eso es la mejor posición.'),
  bank('¿Quién pone la ciega chica?', 'El jugador a la izquierda del botón', ['El botón', 'El jugador a la derecha del botón', 'El que ganó la mano anterior'], 'A la izquierda del botón va la ciega chica y después la ciega grande. El botón avanza un puesto en cada mano.'),
  bank('Mesa de 6, después del flop. ¿Quién habla primero?', 'La ciega chica', ['El botón', 'La ciega grande', 'El primero que habló antes del flop'], 'Después del flop se habla desde la izquierda del botón: primero la ciega chica, si sigue en la mano.'),
  bank('¿Por qué conviene hablar último?', 'Porque ya viste lo que hicieron los demás', ['Porque pagas menos ciegas', 'Porque recibes mejores cartas', 'Porque puedes cambiar una carta'], 'La información vale fichas: si todos pasaron, puedes apostar barato; si alguien apostó fuerte, foldeas sin perder nada.'),
  bank('Con solo dos jugadores, ¿quién pone la ciega chica?', 'El botón', ['El que no tiene el botón', 'Ninguno', 'Se sortea cada mano'], 'Mano a mano el botón pone la ciega chica: habla primero antes del flop y último después.'),
  bank('Mesa de 6. ¿Cuál es la peor posición para abrir una mano?', 'UTG, la primera en hablar', ['El botón', 'El cutoff', 'La que está antes del botón'], 'En UTG quedan cinco jugadores por hablar: es más probable que alguno tenga una mano fuerte.'),
];

// ---------- Crupier: reglas de torneo (TDA y práctica común), simplificadas ----------
const CRUPIER = {
  antes: [
    bank('¿Hacia dónde avanza el botón después de cada mano?', 'Un puesto a la izquierda', ['Un puesto a la derecha', 'Al que ganó la mano', 'Se queda donde está'], 'Todo gira en el sentido del reloj: el botón, las ciegas y el reparto avanzan siempre hacia la izquierda.'),
    bank('¿Quién pone la ciega chica?', 'El jugador a la izquierda del botón', ['El botón', 'El jugador a la derecha del botón', 'El que perdió la mano anterior'], 'Primero el botón, a su izquierda la ciega chica y a la izquierda de esa, la ciega grande.'),
    bank('¿Cuándo se ponen las ciegas?', 'Antes de repartir la primera carta', ['Después de ver las cartas', 'Cuando sale el flop', 'Solo si alguien apuesta'], 'Por eso se llaman ciegas: se ponen sin ver las cartas. Revisa que estén en la mesa antes de repartir.'),
    bank('¿Cómo se baraja antes de cada mano?', 'Unas cuatro mezclas en abanico y un corte', ['Una mezcla rápida, sin cortar', 'Solo cortar el mazo', 'No hace falta si la mano anterior fue corta'], 'Cuatro mezclas en abanico (riffle) y un corte dejan el mazo bien revuelto sin perder tiempo. Cartas bajas, que nadie vea ninguna.'),
    bank('Mientras barajas, en la pantalla sube el nivel. ¿Con qué ciegas se juega esa mano?', 'Con las ciegas de antes', ['Con las ciegas nuevas', 'Con un promedio de las dos', 'Lo vota la mesa'], 'La mano empieza con la primera mezcla. Las ciegas nuevas valen desde la mano siguiente.'),
    bank('Termina una mano y en la pantalla sube el nivel antes de que empieces a barajar. ¿Qué haces?', 'Anuncias las ciegas nuevas y las pides en esta mano', ['Sigues con las de antes hasta el descanso', 'Esperas a que el botón dé la vuelta', 'Pides la mitad de la subida'], 'El nivel nuevo vale desde la primera mano que no ha empezado. Dilo en voz alta para que nadie ponga la ciega vieja.'),
    bank('¿Por qué el botón avanza en cada mano?', 'Para que las ciegas y la mejor posición roten entre todos', ['Para saber quién baraja', 'Para marcar quién va ganando', 'Para contar los niveles'], 'Así todos pagan ciegas por turno y todos hablan último por turno.'),
    bank('A un jugador no le alcanzan las fichas para la ciega grande completa. ¿Qué pasa?', 'Pone lo que tiene y queda all-in', ['Se salta la ciega', 'Queda eliminado', 'Le prestan fichas'], 'Nadie queda fuera de una mano por tener pocas fichas. Juega por lo que puso y solo puede ganar esa parte del pozo.'),
    bank('Antes de repartir, ¿qué revisas en la mesa?', 'Que el botón esté en su lugar y las dos ciegas puestas', ['Que todos tengan las mismas fichas', 'Quién va ganando el torneo', 'Que el mazo esté ordenado por palo'], 'Botón, ciega chica y ciega grande: si falta algo, se arregla antes de repartir, no después.'),
  ],
  repartir: [
    bank('¿A quién le das la primera carta?', 'Al jugador a la izquierda del botón', ['Al botón', 'A la ciega grande', 'Al primero que habla antes del flop'], 'Se parte por la ciega chica, que está a la izquierda del botón. El botón recibe la última carta de cada vuelta.'),
    bank('¿Cómo se reparten las dos cartas de cada jugador?', 'De a una, en dos vueltas', ['Las dos juntas a cada jugador', 'En dos vueltas, al revés del reloj', 'La primera tapada y la segunda abierta'], 'Una carta a cada jugador en el sentido del reloj, y después otra vuelta igual.'),
    bank('¿Quién recibe la última carta del reparto?', 'El botón', ['La ciega grande', 'La ciega chica', 'El jugador a la izquierda del botón'], 'Si partes por la izquierda del botón, el botón cierra cada vuelta.'),
    bank('Quedan dos jugadores en la mesa. ¿Quién pone la ciega chica?', 'El botón', ['El que no tiene el botón', 'Se turnan cada nivel', 'Nadie, solo hay ciega grande'], 'Mano a mano el botón es la ciega chica. Habla primero antes del flop y último después.'),
    bank('Mano a mano, ¿quién recibe la primera carta?', 'La ciega grande', ['El botón', 'El que tiene más fichas', 'El que ganó la mano anterior'], 'La primera carta va siempre a la izquierda del botón. Mano a mano ese jugador es la ciega grande.'),
    bank('¿Cuántas cartas quemas en una mano que llega al river?', 'Tres', ['Una, antes del flop', 'Ninguna', 'Cinco, una por carta de la mesa'], 'Quemas una antes del flop, otra antes del turn y otra antes del river.'),
    bank('¿Qué significa quemar una carta?', 'Dejar la de arriba boca abajo a un lado, sin mostrarla', ['Mostrarla a todos y descartarla', 'Devolverla al medio del mazo', 'Dársela al botón'], 'Si alguien alcanzó a ver la carta de arriba del mazo, quemarla la saca del juego.'),
    bank('¿Cómo abres el flop?', 'Quemas una y das vuelta tres juntas', ['Das vuelta tres, de a una', 'Das vuelta tres sin quemar', 'Quemas tres y das vuelta una'], 'El flop son tres cartas a la vez. El turn y el river salen de a una, siempre con una quemada antes.'),
    bank('¿Cuándo quemas y abres el turn?', 'Cuando terminó la ronda de apuestas del flop', ['Apenas alguien apuesta', 'Cuando el botón te lo pide', 'Después de un minuto'], 'Nunca abras una carta mientras alguien tiene que hablar. Si dudas, pregunta: ¿hablaron todos?'),
  ],
  accion: [
    bank('Antes del flop, ¿quién habla primero?', 'El jugador a la izquierda de la ciega grande', ['La ciega chica', 'El botón', 'La ciega grande'], 'Las ciegas ya pusieron fichas, así que antes del flop hablan al final. Parte el que sigue a la ciega grande, llamado UTG.'),
    bank('En el flop, ¿quién habla primero?', 'El primer jugador activo a la izquierda del botón', ['El que subió antes del flop', 'El jugador a la izquierda de la ciega grande', 'El botón'], 'Del flop en adelante se parte desde la izquierda del botón, saltando a los que foldearon.'),
    bank('Antes del flop todos pagan la ciega grande. ¿Ya sale el flop?', 'No: la ciega grande todavía puede pasar o subir', ['Sí, todos pusieron lo mismo', 'Solo si la ciega chica está de acuerdo', 'Sí, la ciega grande no puede subir'], 'La ciega grande puso fichas sin decidir nada. Si nadie subió, igual tiene su turno: se llama la opción.'),
    bank('Te apuestan 500 y el jugador pone una sola ficha de 1.000 sin decir nada. ¿Qué es?', 'Un pago de 500', ['Una subida a 1.000', 'Una subida mínima', 'Una jugada inválida'], 'Frente a una apuesta, una sola ficha más grande sin anunciar es un pago. Le das el vuelto. Para subir hay que decirlo antes.'),
    bank('Nadie ha apostado en el flop y un jugador pone una sola ficha de 1.000 sin decir nada. ¿Qué es?', 'Una apuesta de 1.000', ['Un pase', 'Una apuesta del tamaño de la ciega grande', 'Nada: tiene que anunciarla'], 'Sin apuesta delante, una ficha sola cuenta como apuesta por todo su valor.'),
    bank('Un jugador dice «subo» pero pone fichas solo para pagar. ¿Qué vale?', 'Lo que dijo: tiene que subir al menos el mínimo', ['Las fichas: es un pago', 'Se anula la jugada', 'Lo que decida la mesa'], 'Lo que un jugador dice en su turno lo compromete. Si dice «subo» sin decir cuánto, completa la subida mínima.'),
    bank('¿Cuándo juntas al pozo las fichas apostadas en una ronda?', 'Cuando termina la ronda de apuestas', ['Apenas cada jugador apuesta', 'Al final de la mano', 'Cuando alguien te lo pide'], 'Mientras la ronda sigue, las fichas quedan frente a cada jugador para que se vea cuánto puso cada uno.'),
    bank('Un jugador apuesta antes de que le toque. ¿Qué haces?', 'Detienes la acción y le das el turno al que corresponde', ['Sigues desde el que se adelantó', 'Anulas la mano', 'Le quitas la apuesta como castigo'], 'Si los que estaban antes pasan, pagan o foldean, la apuesta adelantada vale. Si alguno apuesta o sube, el que se adelantó recupera sus fichas y vuelve a decidir.'),
    bank('Ciegas 100/200. Ana sube a 600 y Beto va all-in por 800 en total. Todos los demás foldean. ¿Qué puede hacer Ana?', 'Pagar los 200 que faltan o foldear', ['Volver a subir', 'Nada: ya habló', 'Solo foldear'], 'Beto subió solo 200, menos que una subida completa de 400. Un all-in corto no reabre la apuesta para quien ya habló.'),
    bank('Un jugador va all-in. ¿Qué haces?', 'Lo dices en voz alta y cuentas sus fichas si alguien lo pide', ['Nada: todos lo vieron', 'Juntas sus fichas al pozo de inmediato', 'Le pides que muestre sus cartas'], 'Anunciar evita discusiones: «all-in, 3.250». Si un rival pide el monto, cuentas sin mover las fichas al pozo.'),
  ],
  pozo: [
    bank('Ana va all-in con 1.000. Beto, que tiene 5.000, paga. ¿Cuánto puede ganarle Ana a Beto?', '1.000', ['5.000', 'Todo lo que hay en la mesa', '500'], 'Un jugador all-in gana de cada rival, como máximo, lo mismo que puso él.'),
    bank('¿Quién puede ganar el pozo paralelo?', 'Solo los que pusieron fichas en él', ['Cualquiera que llegue al showdown', 'El que quedó all-in primero', 'El que tenga menos fichas'], 'El jugador all-in no puso nada en el pozo paralelo, así que no lo gana aunque tenga la mejor mano.'),
    bank('Hay un pozo principal y uno paralelo. ¿Cuál repartes primero?', 'El paralelo', ['El principal', 'Los juntas y repartes todo de una vez', 'El que tenga más fichas'], 'Se reparte de atrás para adelante: primero el paralelo, que tiene menos jugadores, y al final el principal.'),
    bank('Ana va all-in con 800. Beto apuesta 3.000 y nadie más paga. ¿Qué pasa con los 2.200 de más?', 'Vuelven a Beto', ['Van al pozo principal', 'Forman un pozo paralelo', 'Se los lleva Ana si gana'], 'Nadie igualó esa parte, así que no hay contra quién jugarla: se devuelve antes de mostrar las cartas.'),
    bank('¿Dónde dejas las fichas de un pozo paralelo?', 'Separadas del pozo principal', ['Mezcladas con el principal', 'Frente al jugador all-in', 'En la caja de fichas'], 'Separarlas evita errores al repartir. Cuéntalas y di cuánto hay en cada pozo.'),
    bank('Ana gana el pozo principal y Beto el paralelo. ¿Puede ser?', 'Sí: cada pozo puede tener un ganador distinto', ['No: el que gana el principal se lleva todo', 'No: hay que repetir la mano', 'Solo si Ana tiene más fichas'], 'Cada pozo se compara solo entre los que juegan por él. Ana tiene la mejor mano de todas; Beto, la mejor entre los que pusieron en el paralelo.'),
    bank('Ana va all-in con 500, Beto all-in con 1.500 y Carla, que tiene 6.000, paga. ¿Cuántos pozos hay?', 'Dos', ['Uno', 'Tres', 'Cuatro'], 'Principal: 500 de cada uno, 1.500. Paralelo: 1.000 de Beto y 1.000 de Carla, 2.000. Carla solo tiene que igualar el all-in más grande.'),
  ],
  showdown: [
    bank('En el river Beto apuesta y Carla paga. ¿Quién muestra primero?', 'Beto, el que apostó', ['Carla, la que pagó', 'El que está más cerca del botón', 'Los dos al mismo tiempo'], 'Muestra primero el último que apostó o subió en el river.'),
    bank('En el river todos pasan. ¿Quién muestra primero?', 'El primer jugador activo a la izquierda del botón', ['El botón', 'El que subió antes del flop', 'El que cree tener la mejor mano'], 'Sin apuesta en el river, se muestra en el mismo orden en que se habla.'),
    bank('Un jugador muestra un color pero dice «no tengo nada». ¿Qué pasa?', 'Las cartas hablan: gana si su color es la mejor mano', ['Pierde por lo que dijo', 'Se divide el pozo', 'Gana el otro jugador'], 'Valen las cartas a la vista, no lo que dice el jugador. Lee tú la mano en voz alta.'),
    bank('Dos jugadores tienen la misma escalera. ¿Qué haces?', 'Divides el pozo en partes iguales', ['Gana el de la carta más alta en la mano', 'Gana el que apostó último', 'Se juega otra mano'], 'Si las mejores cinco cartas son iguales, es empate. Los palos no desempatan.'),
    bank('Al dividir un empate sobra una ficha que no se puede partir. ¿Para quién es?', 'Para el primer ganador a la izquierda del botón', ['Para el que apostó último', 'Para el organizador', 'Para el que tenga menos fichas'], 'Es la regla más común. Si hay fichas más chicas, primero cámbiala y divide lo que se pueda.'),
    bank('En el flop un jugador va all-in, otro paga y nadie más sigue. ¿Qué pasa con las cartas?', 'Los dos las dan vuelta antes del turn', ['Siguen tapadas hasta el river', 'Solo muestra el que quedó all-in', 'Solo muestra el que pagó'], 'Cuando hay un all-in y ya nadie puede apostar más, todas las manos se muestran. Después sale el turn y el river.'),
    bank('En el showdown un jugador tira sus cartas al descarte sin mostrarlas. ¿Qué pasa con su mano?', 'Queda muerta: ya no puede ganar', ['Puede recuperarla si la reconoce', 'Se divide el pozo', 'Gana si nadie la vio'], 'El descarte son las cartas ya jugadas, boca abajo. Una mano que se tira ahí no se recupera.'),
    bank('Ya leíste la mano ganadora. ¿Qué haces primero?', 'Tiras al descarte las manos perdedoras y empujas el pozo al ganador', ['Mueves el botón', 'Pides las ciegas', 'Barajas con las cartas a la vista'], 'Así ninguna mano perdedora puede volver a la mesa. Después juntas las cartas y mueves el botón.'),
  ],
  errores: [
    bank('Al repartir, la primera carta queda boca arriba. ¿Qué haces?', 'Error de reparto: juntas, barajas y repartes de nuevo', ['Se la das igual al jugador', 'La quemas y sigues', 'La cambias por la siguiente'], 'En la mayoría de los torneos, si queda a la vista una de las dos primeras cartas del reparto, es misdeal (error de reparto): se reparte de nuevo con el mismo botón.'),
    bank('A la mitad del reparto se te da vuelta una carta. ¿Qué haces?', 'Sigues; al final la cambias por la de arriba y la expuesta se quema', ['El jugador se queda con ella', 'La devuelves al medio del mazo', 'Se la das al botón'], 'Esa carta ya la vieron todos. La reemplaza la de arriba del mazo y la expuesta pasa a ser la primera carta quemada.'),
    bank('Se te dan vuelta dos cartas mientras repartes. ¿Qué haces?', 'Error de reparto: juntas, barajas y repartes de nuevo', ['Cambias las dos y sigues', 'Sigues como si nada', 'Quemas las dos y sigues'], 'Dos cartas expuestas por el crupier son misdeal en la mayoría de los torneos.'),
    bank('Le diste la primera carta al jugador equivocado y lo notas al instante. ¿Qué haces?', 'Error de reparto: se reparte de nuevo', ['Sigues, da lo mismo', 'Le quitas la carta y se la das al correcto', 'Le das una carta extra al correcto'], 'Primera carta al puesto equivocado es misdeal. Se puede declarar mientras no haya habido acción importante en la mano.'),
    bank('Aparece una carta boca arriba dentro del mazo mientras repartes. ¿Qué haces?', 'La apartas y usas la siguiente', ['Se la das al jugador que le tocaba', 'La pones en la mesa', 'La devuelves al mazo boca abajo'], 'Una carta dada vuelta dentro del mazo no cuenta. Si aparecen dos o más en el reparto, es misdeal.'),
    bank('Un jugador da vuelta una de sus cartas por error. ¿Qué pasa?', 'Juega con ella: el error es suyo', ['Error de reparto', 'Le das otra carta', 'Queda fuera de la mano'], 'Solo los errores del crupier anulan un reparto. Si el jugador muestra su carta, la mano sigue.'),
    bank('Hubo un error de reparto. ¿Qué pasa con el botón?', 'Se queda donde estaba', ['Avanza un puesto', 'Retrocede un puesto', 'Pasa al que tenía la carta expuesta'], 'La mano se repite: mismo botón y mismas ciegas.'),
    bank('Pasa algo raro y no sabes qué regla aplica. ¿Qué haces?', 'Detienes la mano y llamas al director del torneo', ['Decides tú, lo más rápido posible', 'Lo vota la mesa', 'Sigues y lo ves después'], 'El director tiene la última palabra. Mejor un minuto de pausa que una mano mal jugada.'),
  ],
  torneo: [
    bank('En el descanso se retiran las fichas de 25. Un jugador tiene cuatro. ¿Qué recibe?', 'Una ficha de 100', ['Nada', 'Cuatro fichas de 100', 'Una ficha de 50'], 'Se cambian por su valor exacto: 4 × 25 = 100. Lo que sobra sin completar una ficha nueva se redondea o se sortea, según diga el director.'),
    bank('¿Por qué se retiran las fichas más chicas?', 'Porque con ciegas altas ya no se usan', ['Para castigar a los que tienen pocas', 'Porque se gastan', 'Para cambiar el valor de todas'], 'Con ciegas altas las fichas chicas solo estorban. Se cambian por otras de más valor (color-up) sin cambiar lo que tiene cada uno.'),
    bank('En este torneo hay una recompra. Un jugador que ya la usó pierde todas sus fichas. ¿Qué pasa?', 'Queda eliminado', ['Recompra de nuevo', 'Recibe medio stack', 'Sigue con fichas prestadas'], 'La recompra (rebuy) es pagar otra vez para recibir un stack nuevo. Hay una por jugador: la segunda vez que se queda sin fichas, sale del torneo.'),
    bank('Un jugador se quedó sin fichas y va a recomprar. ¿Le repartes la próxima mano?', 'Solo si sus fichas nuevas ya están en la mesa', ['Sí, y las paga después', 'Sí, con fichas prestadas', 'No, hasta el próximo nivel'], 'En la mayoría de los torneos se juega con fichas a la vista. Si todavía no llegan, se le reparte cuando estén.'),
    bank('Durante el torneo, ¿qué avanza siempre al siguiente jugador, aunque alguien quede eliminado?', 'La ciega grande', ['La ciega chica', 'El botón', 'Ninguna, se sortea'], 'En la mayoría de los torneos se usa botón muerto: nadie se salta la ciega grande. A veces eso deja el botón en un asiento vacío o una mano sin ciega chica.'),
    bank('Hay tres mesas: una de 8 jugadores, otra de 7 y otra de 5. ¿Qué se hace?', 'Pasar un jugador de la de 8 a la de 5', ['Nada, se juega así hasta el descanso', 'Pasar uno de la de 7 a la de 5', 'Juntar todo en dos mesas'], 'Se equilibra de la mesa más llena a la más corta. El director dice quién se mueve; en la mayoría de los torneos es el que iba a ser la próxima ciega grande.'),
    bank('Quedan 16 jugadores en tres mesas de 8 asientos. ¿Qué se hace?', 'Se rompe una mesa y sus jugadores pasan a las otras dos', ['Se sigue en tres mesas', 'Se juega una mano extra', 'Se juntan todos en una mesa'], 'Con 16 caben justo en dos mesas. Los que llegan de la mesa rota sacan asiento al azar.'),
    bank('Quedan 8 jugadores. ¿Qué se hace?', 'Se juntan todos en la mesa final', ['Se sigue en dos mesas de 4', 'Se reparte el premio', 'Se suben las ciegas al doble'], 'La mesa final junta a los que quedan. Los asientos se sortean.'),
    bank('¿Puede un jugador guardarse fichas en el bolsillo durante el torneo?', 'No: todas sus fichas quedan en la mesa, a la vista', ['Sí, si son pocas', 'Sí, durante el descanso', 'Solo las más grandes'], 'Los rivales tienen derecho a ver cuántas fichas tiene cada uno. Las más grandes, adelante y a la vista.'),
  ],
};
const CKINDS = ['antes', 'repartir', 'accion', 'minraise', 'pozo', 'sidepot', 'showdown', 'errores', 'torneo'];
const choiceQ = (card, prompt, table, labels, right, lines) => {
  const opts = shuffle(labels.slice()), i = opts.indexOf(right);
  return { concept: 'crupier', card, prompt, table, input: { kind: 'choice', options: opts.map(label => ({ label })) },
    grade: a => ({ score: a === i ? 1 : 0, correct: i, answer: right, lines }) };
};
// Cuatro montos distintos: el correcto, los errores típicos y, si se repiten, montos cercanos.
function amounts(right, cands, step) {
  const s = [right];
  for (const c of cands) if (c >= 0 && !s.includes(c)) s.push(c);
  for (let k = 1; s.length < 4; k++) if (!s.includes(right + k * step)) s.push(right + k * step);
  return s.slice(0, 4).map(fmt);
}
// Subida mínima: tiene que subir al menos lo mismo que la última apuesta o subida de la ronda.
function minraise(o) {
  const v = o.idx ?? ri(4), [sb, bb] = pick([[100, 200], [200, 400], [500, 1000], [1000, 2000]]), cb = `${fmt(sb)}/${fmt(bb)}`;
  let prompt, info, right, cands, lines;
  if (v === 0) {
    right = 2 * bb; cands = [bb + sb, 3 * bb, 2.5 * bb];
    prompt = `Ciegas ${cb}. Antes del flop nadie ha subido. ¿A cuánto es la subida mínima?`; info = [['Ciegas', cb]];
    lines = [`La ciega grande cuenta como la primera apuesta: ${fmt(bb)}. Subir es poner al menos otros ${fmt(bb)} encima: ${fmt(bb)} + ${fmt(bb)} = ${fmt(right)}.`];
  } else if (v === 1) {
    const open = bb * pick([2.5, 3, 4]), up = open - bb;
    right = open + up; cands = [2 * open, open + bb, 1.5 * open];
    prompt = `Ciegas ${cb}. Un jugador sube a ${fmt(open)}. ¿A cuánto puede resubir como mínimo el siguiente?`; info = [['Ciegas', cb], ['Sube a', fmt(open)]];
    lines = [`La subida fue de ${fmt(open)} − ${fmt(bb)} = ${fmt(up)}. La siguiente tiene que subir al menos eso mismo: ${fmt(open)} + ${fmt(up)} = ${fmt(right)}.`, 'No es el doble de la apuesta: es la apuesta más la última subida.'];
  } else if (v === 2) {
    const B = bb * pick([2, 3, 4, 5, 6]);
    right = 2 * B; cands = [B + bb, 1.5 * B, 3 * B];
    prompt = `Ciegas ${cb}. En el flop un jugador apuesta ${fmt(B)}. ¿A cuánto puede subir como mínimo el siguiente?`; info = [['Ciegas', cb], ['Apuesta', fmt(B)]];
    lines = [`La apuesta fue de ${fmt(B)}. La subida tiene que ser al menos de otros ${fmt(B)}: ${fmt(B)} + ${fmt(B)} = ${fmt(right)}.`];
  } else {
    const B = bb * pick([2, 3, 4]), R = B * pick([2.5, 3, 4]), up = R - B;
    right = R + up; cands = [2 * R, R + B, R + bb];
    prompt = `Ciegas ${cb}. En el flop un jugador apuesta ${fmt(B)} y otro sube a ${fmt(R)}. ¿A cuánto puede resubir como mínimo el tercero?`; info = [['Apuesta', fmt(B)], ['Sube a', fmt(R)]];
    lines = [`La última subida fue de ${fmt(R)} − ${fmt(B)} = ${fmt(up)}. La resubida tiene que subir al menos eso: ${fmt(R)} + ${fmt(up)} = ${fmt(right)}.`, 'Cuenta siempre la última subida, no la apuesta total ni la ciega.'];
  }
  return choiceQ(`crupier:minraise:${v}`, prompt, { info }, amounts(right, cands, bb), fmt(right), lines);
}
// Pozo principal y paralelo con tres jugadores: uno corto all-in y dos que lo cubren.
function sidepot(o) {
  const v = o.idx ?? ri(3), s = pick([500, 800, 1000, 1200, 1500, 2000, 2500]), c = s + pick([1000, 1500, 2000, 2500, 3000, 4000]);
  const main = 3 * s, side = 2 * (c - s);
  const Q = [
    ['¿Cuánto hay en el pozo principal?', main, [s, 2 * s, s + 2 * c]],
    ['¿Cuánto hay en el pozo paralelo?', side, [2 * c, c - s, 3 * (c - s)]],
    ['Ana tiene la mejor mano, Beto la segunda y Carla la tercera. ¿Cuánto se lleva Beto?', side, [0, c, c - s]],
  ][v];
  const lines = [`Pozo principal: lo que Ana puede ganar, ${fmt(s)} de cada uno. ${fmt(s)} × 3 = ${fmt(main)}.`,
    `Pozo paralelo: lo que Beto y Carla pusieron por encima. (${fmt(c)} − ${fmt(s)}) × 2 = ${fmt(side)}. Ana no juega por ese.`,
    v === 2 ? 'Ana se lleva el principal. El paralelo se juega solo entre Beto y Carla, y ahí gana Beto.' : `Total en la mesa: ${fmt(s + 2 * c)} = ${fmt(main)} + ${fmt(side)}.`];
  return choiceQ(`crupier:sidepot:${v}`, `Ana va all-in con ${fmt(s)}. Beto y Carla la pagan y siguen apostando entre ellos: al final cada uno puso ${fmt(c)}. ${Q[0]}`,
    { info: [['Ana, all-in', fmt(s)], ['Beto', fmt(c)], ['Carla', fmt(c)]] }, amounts(Q[1], Q[2], 500), fmt(Q[1]), lines);
}

export const G = {
  async reglas(ctx, sc, bet, o = {}) {
    const kind = pick(o.kinds || ['ronda', 'accion', 'posicion', 'showdown']);
    if (kind === 'ronda') {
      const i = o.ronda ? o.ronda[0] : ri(4), n = [0, 3, 4, 5][i], d = deal(2 + n), cuantas = o.ronda ? o.ronda[1] === 1 : Math.random() < 0.5;
      return {
        concept: 'reglas', card: `reglas:ronda:${i}:${+cuantas}`, prompt: cuantas ? '¿Cuántas cartas faltan por salir en la mesa?' : '¿En qué ronda de apuestas estamos?',
        table: { hero: d.slice(0, 2), board: d.slice(2) }, input: { kind: 'choice', options: (cuantas ? ['Cinco', 'Dos', 'Una', 'Ninguna'] : ['Preflop', 'Flop', 'Turn', 'River']).map(label => ({ label })) },
        grade: a => ({ score: a === i ? 1 : 0, correct: i, answer: cuantas ? ['Cinco', 'Dos', 'Una', 'Ninguna'][i] : ['Preflop', 'Flop', 'Turn', 'River'][i],
          lines: ['Preflop: solo tus dos cartas. Flop: salen tres a la mesa. Turn: la cuarta. River: la quinta y última.', 'Hay una ronda de apuestas en cada una de esas cuatro etapas.'] }),
      };
    }
    if (kind === 'showdown') {
      const d = deal(9), hero = d.slice(0, 2), vill = d.slice(2, 4), board = d.slice(4);
      const hv = evaluate([...hero, ...board]), vv = evaluate([...vill, ...board]), i = hv > vv ? 0 : vv > hv ? 1 : 2;
      const t = i === 2 ? 'empate' : (hv >> 20) === (vv >> 20) ? 'desempate' : 'distinta';
      return {
        concept: 'reglas', card: `reglas:showdown:${t}`, prompt: 'Se muestran las cartas. ¿Quién gana?', table: { hero, vill, board },
        input: { kind: 'choice', options: ['Tú', 'El rival', 'Empate'].map(label => ({ label })) },
        grade: a => ({ score: a === i ? 1 : 0, correct: i, answer: ['Ganas tú', 'Gana el rival', 'Empate'][i],
          lines: [`Tú: ${describe(hv).toLowerCase()}. Rival: ${describe(vv).toLowerCase()}.`, (hv >> 20) === (vv >> 20) && i < 2 ? 'Es la misma jugada: decide la carta más alta.' : 'Cada uno arma sus mejores cinco cartas entre las dos suyas y las cinco de la mesa.'] }),
      };
    }
    const B = kind === 'accion' ? ACCION : POSICION, k = o.idx ?? ri(B.length), b = B[k], opts = shuffle([b.a, ...b.wrong]), i = opts.indexOf(b.a);
    return {
      concept: 'reglas', card: `reglas:${kind}:${k}`, prompt: b.q, table: {}, input: { kind: 'choice', options: opts.map(label => ({ label })) },
      grade: a => ({ score: a === i ? 1 : 0, correct: i, answer: b.a, lines: [b.why] }),
    };
  },

  // Crash course de crupier: bancos de preguntas fijas más dos generadores con montos (subida mínima y pozo paralelo).
  async crupier(ctx, sc, bet, o = {}) {
    const kind = pick(o.kinds || CKINDS);
    if (kind === 'minraise') return minraise(o);
    if (kind === 'sidepot') return sidepot(o);
    const B = CRUPIER[kind], k = o.idx ?? ri(B.length), b = B[k];
    return choiceQ(`crupier:${kind}:${k}`, b.q, {}, [b.a, ...b.wrong], b.a, [b.why]);
  },

  async abrir(ctx, sc, bet, o = {}) {
    const key = pick(o.pos || Object.keys(POS)), p = POS[key];
    let id = o.id, want = id == null ? (Math.random() < 0.5 ? 1 : 0) : p.mask[id];
    if (id == null) {
      let ids = ctx.order.slice(0, 120).filter(id => p.mask[id] === want && (!o.clear || !p.edge(id)));
      if (!ids.length) ids = ctx.order.filter(id => p.mask[id] === want);
      id = pick(ids);
    }
    const name = className(id), i = want ? 0 : 1;
    return {
      concept: 'abrir', card: `abrir:${key}:${name}`, prompt: `Mesa de 6. Estás en ${p.name} y todos foldearon antes de ti. ¿Subes o foldeas con ${name}?`,
      table: { hero: pick(classCombos(id)), info: [['Posición', p.name], ['Quedan por hablar', p.left]] },
      input: { kind: 'choice', options: [{ label: 'Subir' }, { label: 'Fold' }] },
      grade: a => ({
        score: a === i ? 1 : 0, correct: i, answer: want ? 'Subir' : 'Fold',
        lines: [`Desde ${p.name} (${p.long}) se abre cerca del ${pct(p.pct, 0)} de las manos, y ${name} ${want ? 'está dentro' : 'queda fuera'}.`,
          p.left > 2 ? `Quedan ${p.left} jugadores por hablar: mientras más quedan, más fuerte tiene que ser la mano.` : 'Con pocos jugadores por hablar se puede abrir mucho más ancho.',
          'Tabla de referencia simplificada para 100 ciegas. No es la salida de un solver.'],
        grid: { freq: p.mask, hero: id },
      }),
    };
  },

  async blinds(ctx, sc, bet, o = {}) {
    const [sb, bb] = pick(o.easy ? [[50, 100], [100, 200], [500, 1000]] : [[100, 200], [150, 300], [200, 400], [300, 600], [400, 800], [500, 1000], [600, 1200], [1000, 2000]]);
    const n = o.easy ? 5 + ri(36) : (8 + ri(100)) / 2, stack = n * bb;
    const opts = shuffle([...new Set([n, 2 * n, n + (n > 10 ? 5 : 2), Math.max(1, n - (n > 10 ? 4 : 1.5))])]);
    const ci = opts.indexOf(n);
    const z = n >= 40 ? 'profundo' : n >= 20 ? 'media' : n >= 10 ? 'resubir' : 'push';
    const zone = n >= 40 ? 'Stack profundo: hay espacio para jugar después del flop.'
      : n >= 20 ? 'Zona media: cada subida ya compromete una parte seria del stack.'
        : n >= 10 ? 'Zona de resubir all-in: ya no alcanza para pagar y ver flops.'
          : 'Zona de push/fold: all-in o fold antes del flop.';
    return {
      concept: 'blinds', card: `blinds:${z}`, prompt: '¿Cuántas ciegas grandes tienes?',
      table: { info: [['Tu stack', fmt(stack)], ['Ciegas', `${fmt(sb)}/${fmt(bb)}`]] },
      input: { kind: 'choice', options: opts.map(o => ({ label: num(o) + ' bb' })) },
      grade: a => ({ score: a === ci ? 1 : 0, correct: ci, answer: num(n) + ' bb', lines: [`${fmt(stack)} ÷ ${fmt(bb)} = ${num(n)} ciegas.`, zone] }),
    };
  },

  async nuts(ctx, sc, bet, o = {}) {
    for (;;) {
      const n = pick(o.sizes || [3, 4, 5, 5, 5]), board = deal(n), deck = remaining(board), vals = new Map();
      for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) {
        const v = evaluate([deck[i], deck[j], ...board]);
        if (!vals.has(v)) vals.set(v, []);
        vals.get(v).push([deck[i], deck[j]]);
      }
      const keys = [...vals.keys()].sort((a, b) => b - a);
      if (keys.length < 6 || (n === 5 && keys[0] === evaluate(board))) continue;
      let ch = [keys[0], keys[1], keys[2], keys[3 + ri(Math.min(5, keys.length - 3))]];
      if (o.easy) { // una opción por categoría: se entrena el orden de las manos
        ch = [];
        for (const k of keys) if (!ch.length || (k >> 20) < (ch[ch.length - 1] >> 20)) ch.push(k);
        if (ch.length < 4) continue;
        ch = ch.slice(0, 4);
      }
      const opts = shuffle(ch.map(v => ({ v, cards: pick(vals.get(v)) })));
      const ci = opts.findIndex(o => o.v === keys[0]);
      return {
        concept: 'nuts', card: `nuts:${o.easy ? 'orden' : n}:${keys[0] >> 20}`, prompt: '¿Con cuál de estas manos tienes la mejor jugada posible en esta mesa?',
        table: { board }, input: { kind: 'choice', options: opts.map(o => ({ cards: o.cards })) },
        grade(a) {
          const lines = [`La mejor jugada posible es ${describe(keys[0]).toLowerCase()}, con ${cls(opts[ci].cards)}.`];
          if (a !== ci && opts[a]) lines.push(`Tu elección hace ${describe(opts[a].v).toLowerCase()}.`);
          return { score: a === ci ? 1 : 0, correct: ci, answer: describe(keys[0]), lines };
        },
      };
    }
  },

  async outs(ctx, sc, bet, o = {}) {
    sc = sc || drawScenario(pick(o.streets || [3, 4, 4]), 3, 15, o.kind);
    const n = sc.outs.length, st = sc.board.length;
    return {
      concept: 'outs', card: `outs:${o.kind || outsKind(sc)}:${st}`, prompt: `Vas atrás. ¿Cuántas cartas del mazo te ponen adelante en el ${st === 3 ? 'turn' : 'river'}?`,
      table: { hero: sc.hero, vill: sc.vill, board: sc.board }, input: { kind: 'number', max: 20 },
      grade(a) {
        const lines = [...outsLines(sc.outs), ...dirtyLines(sc)];
        if (st === 4) lines.push(`Regla del 2: ${n} × 2 ≈ ${n * 2}% de ligar en el river. Real: ${pct(n / 44)}.`);
        else lines.push(`Regla del 4: ${n} × 4 ≈ ${n * 4}% con dos cartas por venir. Real: ${pct(equityVsHand(sc.hero, sc.vill, sc.board).eq)}.`);
        return { score: a === n ? 1 : Math.abs(a - n) === 1 ? 0.5 : 0, answer: `${n} outs`, lines };
      },
    };
  },

  async equity(ctx, sc, bet, o = {}) {
    let hero, vill, board, r;
    if (sc) { ({ hero, vill, board } = sc); r = equityVsHand(hero, vill, board); }
    else if (o.side) {
      const d = drawScenario(pick(o.streets), 3, 15);
      [hero, vill] = o.side === 'behind' ? [d.hero, d.vill] : [d.vill, d.hero];
      board = d.board; r = equityVsHand(hero, vill, board);
    } else for (let t = 0; ; t++) {
      const st = pick(o.streets || [0, 3, 3, 4, 4]), d = deal(4 + st);
      hero = d.slice(0, 2); vill = d.slice(2, 4); board = d.slice(4);
      if (st === 0) { // la equity exacta antes del flop es cara: se elige el cruce antes de calcularla
        const tipo = matchup(hero, vill)[0];
        if (o.tipo && tipo !== o.tipo && t < 5000) continue;
        if (!o.tipo && o.skip && t < 40 && o.skip('equity:0:' + tipo)) continue;
      }
      r = st === 0 ? await ctx.rpc('equity', { hero, vill, board }) : equityVsHand(hero, vill, board);
      if (r.eq > 0.04 && r.eq < 0.96) break;
    }
    let card;
    if (board.length) { const hv = evaluate([...hero, ...board]), vv = evaluate([...vill, ...board]); card = `equity:${board.length}:${hv > vv ? 'adelante' : hv < vv ? 'atras' : 'empate'}`; }
    else card = 'equity:0:' + matchup(hero, vill)[0];
    return {
      concept: 'equity', card,
      prompt: board.length ? 'Las cartas están a la vista. ¿Qué probabilidad tienes de ganar la mano?' : 'All-in antes del flop, cartas a la vista. ¿Qué probabilidad tienes de ganar?',
      table: { hero, vill, board }, input: { kind: 'percent' },
      grade(a) {
        const lines = [];
        if (board.length) {
          const hv = evaluate([...hero, ...board]), vv = evaluate([...vill, ...board]), m = board.length === 3 ? 4 : 2;
          const mineL = findOuts(hero, vill, board), mine = mineL.length, theirs = findOuts(vill, hero, board).length;
          if (hv < vv) lines.push(`Vas atrás, pero ${mine} cartas te ponen adelante: ${mine} outs × ${m} ≈ ${mine * m}%.`, ...outsLines(mineL));
          else if (hv > vv) lines.push(`Vas adelante. Tu rival tiene ${theirs} outs: ${theirs} × ${m} ≈ ${theirs * m}% para él. A ti te queda cerca de ${100 - theirs * m}%.`);
          else lines.push('Por ahora van empatados.');
        } else lines.push(matchup(hero, vill)[1]);
        if (r.tie > 0.03) lines.push(`Empatan el ${pct(r.tie)} de las veces; la equity cuenta la mitad de eso.`);
        return { score: near(5, 10)(a, r.eq * 100), answer: pct(r.eq), lines };
      },
    };
  },

  async potodds(ctx, sc, bet, o = {}) {
    const { P, f } = bet || { P: pick(POTS), f: o.fi != null ? FR[o.fi] : pick(o.fr || FR) };
    const B = Math.round(P * f), need = B / (P + 2 * B);
    return {
      concept: 'potodds', card: bet ? undefined : `potodds:${FR.indexOf(f)}`,
      prompt: sc ? `Hay ${fmt(P)} en el pozo y tu rival va all-in por ${fmt(B)}. ¿Qué equity mínima necesitas para pagar?` : '¿Qué equity mínima necesitas para pagar esta apuesta?',
      table: sc ? { hero: sc.hero, vill: sc.vill, villHidden: sc.hidden, board: sc.board, pot: P, bet: B, info: sc.info } : { info: [['Pozo', fmt(P)], ['Te apuestan', fmt(B)]] },
      input: { kind: 'percent' },
      grade: a => ({
        score: near(3, 6)(a, need * 100), answer: pct(need),
        lines: [`Pagas ${fmt(B)} para llevarte un pozo final de ${fmt(P + 2 * B)}: ${fmt(B)} ÷ ${fmt(P + 2 * B)} = ${pct(need)}.`,
          'Atajos: medio pozo pide 25%, dos tercios 29%, el pozo entero 33%, el doble 40%.'],
      }),
    };
  },

  async foldeq(ctx, sc, bet, o = {}) {
    const f = o.fi != null ? FR[o.fi] : pick(o.fr || FR), P = pick(POTS), B = Math.round(P * f), need = B / (P + B);
    return {
      concept: 'foldeq', card: `foldeq:${FR.indexOf(f)}`, prompt: 'Faroleas sin ninguna equity. ¿Qué porcentaje de las veces debe foldear tu rival para que no pierdas fichas?',
      table: { info: [['Pozo', fmt(P)], ['Tu farol', fmt(B)]] }, input: { kind: 'percent' },
      grade: a => ({
        score: near(3, 6)(a, need * 100), answer: pct(need),
        lines: [`Arriesgas ${fmt(B)} para ganar ${fmt(P)}: ${fmt(B)} ÷ ${fmt(P + B)} = ${pct(need)}.`,
          'Atajos: un tercio del pozo necesita 25% de folds, medio pozo 33%, dos tercios 40%, el pozo entero 50%.'],
      }),
    };
  },

  async callfold(ctx, sc, bet, o = {}) {
    sc = sc || drawScenario(pick(o.streets || [3, 4]), 4, 15);
    const { hero, vill, board } = sc, eq = equityVsHand(hero, vill, board).eq;
    const { P, f } = bet || pickBet(eq);
    const B = Math.round(P * f), need = B / (P + 2 * B), good = eq > need, ev = eq * (P + B) - (1 - eq) * B;
    return {
      concept: 'callfold', card: `callfold:${board.length}:${good ? 'pagar' : 'fold'}`, prompt: `Tu rival va all-in por ${fmt(B)} en un pozo de ${fmt(P)}, con las cartas a la vista. ¿Pagas o foldeas?`,
      table: { hero, vill, board, pot: P, bet: B }, input: { kind: 'choice', options: [{ label: 'Pagar' }, { label: 'Fold' }] },
      grade(a) {
        const rest = deal(5 - board.length, [...hero, ...vill, ...board]), fb = [...board, ...rest];
        const d = evaluate([...hero, ...fb]) - evaluate([...vill, ...fb]);
        return {
          score: a === (good ? 0 : 1) ? 1 : 0, correct: good ? 0 : 1, answer: good ? 'Pagar' : 'Fold',
          lines: [`Necesitas ${pct(need)}: ${fmt(B)} ÷ ${fmt(P + 2 * B)}.`,
            `Tienes ${sc.outs.length} outs, ${pct(eq)} de equity.`,
            `Pagar ${ev >= 0 ? 'gana' : 'pierde'} ${fmt(Math.abs(ev))} fichas en promedio.`,
            `Sale ${cls(rest)}: esta vez ${d > 0 ? 'ganabas' : d < 0 ? 'perdías' : 'empataban'}. La decisión se mide con los números, no con la carta que salió.`],
          runout: fb,
        };
      },
    };
  },

  async pushfold(ctx, sc, bet, o = {}) {
    const ch = await ctx.chart();
    const lo = o.min || 3, hi = o.max || 15, S = o.S ?? lo + ri(hi - lo + 1), k = ch.stacks.indexOf(S), sb = o.role ? o.role === 'sb' : Math.random() < 0.65;
    const fr = sb ? ch.push[k] : ch.call[k], thr = sb ? ch.thrPush : ch.thrCall, ev = sb ? ch.evPush[k] : ch.evCall[k];
    const ids = [], acc = [];
    let tot = 0, range = 0;
    for (let id = 0; id < N; id++) {
      range += fr[id] * nCombos(id);
      if (fr[id] > 0.1 && fr[id] < 0.9) continue;
      ids.push(id); acc.push(tot += nCombos(id) * (o.flat ? 1 : Math.exp(-Math.abs(thr[id] - S) / 3)));
    }
    const r = Math.random() * tot, id = o.id ?? ids[acc.findIndex(x => x >= r)], go = fr[id] >= 0.5, name = className(id);
    const verb = sb ? 'all-in' : 'pago';
    return {
      concept: 'pushfold', card: `pushfold:${sb ? 'sb' : 'bb'}:${S}:${name}`,
      prompt: sb ? `Mano a mano, ${S} ciegas efectivas. Hablas primero desde la ciega chica. ¿All-in o fold?` : `Mano a mano. Tu rival va all-in por ${S} ciegas y estás en la ciega grande. ¿Pagas o foldeas?`,
      table: { hero: pick(classCombos(id)), villHidden: true, info: [['Stack', S + ' ciegas'], ['Estás en', sb ? 'Ciega chica' : 'Ciega grande']] },
      input: { kind: 'choice', options: [{ label: sb ? 'All-in' : 'Pagar' }, { label: 'Fold' }] },
      grade(a) {
        const lines = [`Con ${S} ciegas, el equilibrio de Nash ${go ? (sb ? 'va all-in' : 'paga') : 'foldea'} con ${name}.`];
        if (go === (S <= thr[id])) lines.push(thr[id] >= 20 ? `${name} es ${verb} con 20 ciegas o más.` : `${name} es ${verb} hasta ${num(thr[id])} ciegas.`);
        lines.push(`A esta profundidad ${sb ? 'se empuja' : 'se paga'} con el ${pct(range / 1326, 0)} de las manos. Equivocarte aquí cuesta ${num(Math.abs(ev[id]).toFixed(2))} ciegas.`);
        return { score: a === (go ? 0 : 1) ? 1 : 0, correct: go ? 0 : 1, answer: go ? (sb ? 'All-in' : 'Pagar') : 'Fold', lines, grid: { freq: fr, hero: id } };
      },
    };
  },

  async eqrange(ctx, sc, bet, o = {}) {
    const X = pick(o.X || [5, 10, 15, 20, 30, 50]), mask = topRange(ctx.order, X), id = o.id ?? ctx.order[ri(100)];
    const e = eqVsRange(id, mask, ctx.eq, ctx.cnt), all = eqVsRange(id, ONES, ctx.eq, ctx.cnt), name = className(id);
    return {
      concept: 'eqrange', card: `eqrange:${X}:${name}`, prompt: `Antes del flop. ¿Cuánta equity tiene ${name} contra el ${X}% de las mejores manos?`,
      table: { hero: pick(classCombos(id)), villHidden: true, info: [['Rango rival', `Top ${X}%`]] }, input: { kind: 'percent' },
      grade: a => ({
        score: near(5, 10)(a, e * 100), answer: pct(e),
        lines: [`${name} tiene ${pct(e)} contra ese rango. Contra una mano al azar tendría ${pct(all)}.`,
          'Mientras más cerrado el rango del rival, menos vale una mano que solo le gana a las manos malas.'],
        grid: { freq: mask, hero: id },
      }),
    };
  },

  // Dos jugadas de cinco cartas: ¿cuál gana? Entre categorías distintas o dentro de la misma.
  async orden(ctx, sc, bet, o = {}) {
    let a, b;
    if (o.pair) [a, b] = o.pair;
    else if (o.cat != null) a = b = o.cat;
    else if (o.same || (!o.cats && Math.random() < 0.2)) a = b = ri(9);
    else { const cs = o.cats || [...Array(9).keys()]; do { a = pick(cs); b = pick(cs); } while (a === b); }
    let h1, h2, v1, v2;
    do { h1 = handOf(a); h2 = handOf(b, h1); v1 = evaluate(h1); v2 = evaluate(h2); } while (v1 === v2);
    if (Math.random() < 0.5) [h1, h2, v1, v2] = [h2, h1, v2, v1];
    const ci = v1 > v2 ? 0 : 1, [win, lose] = ci ? [v2, v1] : [v1, v2], same = a === b;
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    return {
      concept: 'orden', card: same ? `orden:igual:${a}` : `orden:${lo}:${hi}`, prompt: '¿Cuál de estas dos jugadas gana?',
      table: { hands: [h1, h2].map((h, k) => [o.names ? CATS[evaluate(h) >> 20] : `Mano ${k + 1}`, sortHand(h)]) },
      input: { kind: 'choice', options: [h1, h2].map((h, k) => ({ label: o.names ? CATS[evaluate(h) >> 20] : `Mano ${k + 1}` })) },
      grade: x => ({
        score: x === ci ? 1 : 0, correct: ci, answer: describe(win),
        lines: same ? [`${describe(win)} le gana a ${describe(lose).toLowerCase()}.`, SAME[a]]
          : [`${CATS[win >> 20]} le gana a ${CATS[lose >> 20].toLowerCase()}.`,
            `De menor a mayor: ${CATS.map((c, k) => (k === a || k === b ? `<b>${c.toLowerCase()}</b>` : c.toLowerCase())).join(', ')}.`],
      }),
    };
  },

  // Una mano, cuatro preguntas: outs, equity, pot odds y la decisión.
  async mano(ctx) {
    const sc = drawScenario(3, 6, 14), bet = pickBet(equityVsHand(sc.hero, sc.vill, sc.board).eq);
    return [await G.outs(ctx, sc), await G.equity(ctx, sc), await G.potodds(ctx, sc, bet), await G.callfold(ctx, sc, bet)];
  },
  // Igual que la mano completa, pero sin ver al rival: se juega contra lo que su apuesta representa.
  async tapada(ctx) {
    let hero, board, outs, top;
    for (;;) {
      const d = deal(5); hero = d.slice(0, 2); board = d.slice(2);
      top = Math.max(...board.map(c => c >> 2));
      if ((evaluate(board) >> 20) >= 1 || evaluate([...hero, ...board]) >= ((1 << 20) | (top << 12))) continue;
      outs = remaining([...hero, ...board]).map(c => ({ card: c, value: evaluate([...hero, ...board, c]) })).filter(o => (o.value >> 20) >= 4);
      if (outs.length >= 4 && outs.length <= 15 && (outs.length >= 8 || Math.random() < 0.25)) break;
    }
    const eqv = await ctx.rpc('eqvec', { hero, board }), used = new Set([...hero, ...board]), range = [];
    for (let k = 0; k < NK; k++) if (!used.has(K1[k]) && !used.has(K2[k]) && evaluate([K1[k], K2[k], ...board]) >= ((1 << 20) | (top << 12))) range.push(k);
    const eq = range.reduce((s, k) => s + eqv[k], 0) / range.length, n = outs.length;
    const rname = `Par de ${R_MANY[top]} o mejor`, info = [['El rival representa', rname]];
    const sc = { hero, board, hidden: true, info }, bet = pickBet(eq), { P, f } = bet;
    const B = Math.round(P * f), need = B / (P + 2 * B), good = eq > need, ev = eq * (P + B) - (1 - eq) * B;
    const table = { hero, villHidden: true, board, info };
    return [{
      concept: 'outs', prompt: 'No ves las cartas del rival. ¿Cuántas cartas del mazo te dan escalera o color?',
      table, input: { kind: 'number', max: 20 },
      grade: a => ({
        score: a === n ? 1 : Math.abs(a - n) === 1 ? 0.5 : 0, answer: `${n} outs`,
        lines: [...outsLines(outs), 'Sin ver al rival cuentas solo las cartas que te dan una mano fuerte. Ligar un par también te mejora, pero no sabes si alcanza: esas no se cuentan enteras.'],
      }),
    }, {
      concept: 'equity', prompt: `Tu rival apuesta fuerte: supón que tiene ${rname.toLowerCase()}. ¿Qué probabilidad tienes de ganar si se reparten las dos cartas que faltan?`,
      table, input: { kind: 'percent' },
      grade: a => ({
        score: near(6, 12)(a, eq * 100), answer: pct(eq),
        lines: [`Regla del 4: ${n} outs × 4 ≈ ${n * 4}%.`,
          `Contra las ${range.length} manos posibles que son ${rname.toLowerCase()}, la equity real es ${pct(eq)}.`,
          eq * 100 < n * 4 - 3 ? 'Es menos que la regla porque algunas de esas manos son trío o doble par y pueden hacer full aunque ligues, o tienen un proyecto mejor que el tuyo.'
            : eq * 100 > n * 4 + 3 ? 'Es más que la regla porque a veces también ganas ligando un par más alto o dos cartas seguidas que te ayudan.'
              : 'La regla queda cerca: lo que pierdes cuando el rival tiene algo más fuerte se compensa con las veces que ganas de otra forma.'],
      }),
    }, await G.potodds(ctx, sc, bet), {
      concept: 'callfold', prompt: `Tu rival va all-in por ${fmt(B)} en un pozo de ${fmt(P)}. No ves sus cartas. ¿Pagas o foldeas?`,
      table: { ...table, pot: P, bet: B }, input: { kind: 'choice', options: [{ label: 'Pagar' }, { label: 'Fold' }] },
      grade(a) {
        const k = pick(range), vill = [K1[k], K2[k]], rest = deal(2, [...hero, ...vill, ...board]), fb = [...board, ...rest];
        const d = evaluate([...hero, ...fb]) - evaluate([...vill, ...fb]);
        return {
          score: a === (good ? 0 : 1) ? 1 : 0, correct: good ? 0 : 1, answer: good ? 'Pagar' : 'Fold',
          lines: [`Necesitas ${pct(need)}: ${fmt(B)} ÷ ${fmt(P + 2 * B)}.`,
            `Contra ${rname.toLowerCase()} tienes ${pct(eq)} de equity.`,
            `Pagar ${ev >= 0 ? 'gana' : 'pierde'} ${fmt(Math.abs(ev))} fichas en promedio.`,
            `Esta vez tenía ${cls(vill)} y sale ${cls(rest)}: ${d > 0 ? 'ganabas' : d < 0 ? 'perdías' : 'empataban'}. La decisión se mide contra todo lo que podía tener, no contra la mano que mostró.`],
          runout: fb, reveal: vill,
        };
      },
    }];
  },
};

// ---------- Tarjetas para el repaso ----------
// Cada pregunta trae una clave `card`. FITS dice si una tarjeta guardada cabe en las opciones de un paso;
// HINT traduce la clave a opciones que vuelven a generar esa misma tarjeta.
const inc = (list, x) => !list || list.includes(x);
export const FITS = {
  reglas: ([k], o) => inc(o.kinds, k),
  crupier: ([k], o) => inc(o.kinds, k),
  orden: ([x, y], o) => (x === 'igual' ? !o.cats : !o.same && inc(o.cats, +x) && inc(o.cats, +y)),
  abrir: ([pos, name], o) => inc(o.pos, pos) && ID[name] != null && (!o.clear || !POS[pos].edge(ID[name])),
  blinds: () => true,
  nuts: ([n], o) => (o.easy ? n === 'orden' : n !== 'orden' && inc(o.sizes || [3, 4, 5], +n)),
  outs: ([kind, st], o) => (!o.kind || o.kind === kind) && inc(o.streets || [3, 4], +st),
  equity: ([st, side], o) => inc(o.streets || [0, 3, 4], +st) && (!o.side || (o.side === 'behind' ? 'atras' : 'adelante') === side),
  potodds: ([i], o) => inc(o.fr || FR, FR[+i]),
  foldeq: ([i], o) => inc(o.fr || FR, FR[+i]),
  callfold: ([st], o) => inc(o.streets || [3, 4], +st),
  pushfold: ([role, S], o) => (!o.role || o.role === role) && +S >= (o.min || 3) && +S <= (o.max || 15),
  eqrange: ([X], o) => inc(o.X || [5, 10, 15, 20, 30, 50], +X),
};
const HINT = {
  reglas: ([k, a, b]) => (k === 'ronda' ? { kinds: [k], ronda: [+a, +b] } : k === 'showdown' ? { kinds: [k] } : { kinds: [k], idx: +a }),
  crupier: ([k, a]) => ({ kinds: [k], idx: +a }), // en minraise y sidepot, idx es la variante
  orden: ([x, y]) => (x === 'igual' ? { cat: +y } : { pair: [+x, +y] }),
  abrir: ([pos, name]) => ({ pos: [pos], id: ID[name] }),
  blinds: () => ({}),
  nuts: ([n]) => (n === 'orden' ? { easy: true, sizes: [5] } : { easy: false, sizes: [+n] }),
  outs: ([kind, st]) => ({ streets: [+st], kind: kind === 'otro' ? undefined : kind }),
  equity: ([st, x]) => (+st === 0 ? { streets: [0], side: undefined, tipo: x } : { streets: [+st], side: x === 'atras' ? 'behind' : x === 'adelante' ? 'ahead' : undefined }),
  potodds: ([i]) => ({ fi: +i }),
  foldeq: ([i]) => ({ fi: +i }),
  callfold: ([st]) => ({ streets: [+st] }),
  pushfold: ([role, S, name]) => ({ role, S: +S, id: ID[name] }),
  eqrange: ([X, name]) => ({ X: [+X], id: ID[name] }),
};
// Vuelve a generar una tarjeta concreta. Las finas quedan fijas al primer intento; las gruesas se reintentan.
export async function forCard(ctx, key, o = {}) {
  const [c, ...rest] = key.split(':'), h = { ...o, ...HINT[c](rest) };
  let q;
  for (let t = 0; t < 300; t++) { q = await G[c](ctx, undefined, undefined, h); if (q.card === key) break; }
  return q;
}
