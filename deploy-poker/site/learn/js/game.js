import { cardLabel } from './engine/cards.js';
import { buildCounts, className, strengthOrder, nCombos, N } from './engine/preflop.js';
import { cardURL, backURL } from './cardart.js';
import { G, FITS, forCard, fmt, pct } from './exercises.js';
import { startMatch, stopMatch, RIVALS } from './match/ui.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const num = (x, d) => (d == null ? String(x) : x.toFixed(d)).replace('.', ',');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('outs.' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('outs.' + k, JSON.stringify(v)); },
};

// ---------- Estilos ----------
const THEMES = [
  { id: 'fieltro', name: 'Fieltro', desc: 'Mesa verde, panel lateral, fichas doradas.', layout: 'side',
    pal: { face: '#f6f1e1', edge: '#1d2b2a', suits: ['#23233b', '#d8433a', '#d8433a', '#23233b'], four: [, , '#2f6fd6', '#2c8a4b'], back: '#d8433a', back2: '#f6f1e1' } },
  { id: 'noche', name: 'Noche', desc: 'Casino de madrugada, violeta y neón rosa.', layout: 'top',
    pal: { face: '#efeaff', edge: '#0f0b22', suits: ['#1a1433', '#ff3f8e', '#ff3f8e', '#1a1433'], four: [, , '#3d7bff', '#12a57e'], back: '#3a2a8a', back2: '#ff5fa2' } },
  { id: 'crt', name: 'Fósforo', desc: 'Monitor viejo: cartas oscuras, verde y líneas de barrido.', layout: 'top',
    pal: { face: '#0b140b', edge: '#7dff8a', suits: ['#7dff8a', '#ff7a5c', '#ff7a5c', '#7dff8a'], four: [, , '#5cc8ff', '#e6e05c'], back: '#0b140b', back2: '#3f9a4b' } },
  { id: 'papel', name: 'Cuaderno', desc: 'Papel rayado y tinta. Se siente más a estudiar que a jugar.', layout: 'top',
    pal: { face: '#fbf7ea', edge: '#26324a', suits: ['#26324a', '#c8452f', '#c8452f', '#26324a'], four: [, , '#2c6fb5', '#2f7d55'], back: '#26324a', back2: '#fbf7ea' } },
  { id: 'gameboy', name: 'Portátil', desc: 'Cuatro tonos de verde oliva, nada más.', layout: 'side',
    pal: { face: '#9bbc0f', edge: '#0f380f', suits: ['#0f380f', '#306230', '#306230', '#0f380f'], four: [], back: '#306230', back2: '#0f380f' } },
  { id: 'madera', name: 'Madera', desc: 'Mesa de casa: tablones, naipes crema, ámbar.', layout: 'side',
    pal: { face: '#f3e3c3', edge: '#2b1a10', suits: ['#2b1a10', '#b8322a', '#b8322a', '#2b1a10'], four: [, , '#2a5fa8', '#3d7a3a'], back: '#7a1f2b', back2: '#e0a03a' } },
  { id: 'tiza', name: 'Pizarra', desc: 'Sala de clases: cartas dibujadas con tiza.', layout: 'top',
    pal: { face: '#2b4037', edge: '#eef0e6', suits: ['#eef0e6', '#ff9a8a', '#ff9a8a', '#eef0e6'], four: [, , '#8ac6ff', '#ffd866'], back: '#2b4037', back2: '#9fb3a7' } },
  { id: 'plata', name: 'Plata', desc: 'Plata sobre carbón, sin un solo color.', layout: 'side',
    pal: { face: '#cfcfcf', edge: '#f2f2f2', suits: ['#121212', '#6b6b6b', '#6b6b6b', '#121212'], four: [], back: '#1c1c1c', back2: '#8a8a8a' } },
];
THEMES.forEach(t => (t.pal.id = t.id));
const cfg = store.get('cfg', { theme: null, sound: true, four: false });
const theme = () => THEMES.find(t => t.id === cfg.theme) || THEMES[0];
function applyTheme() {
  const t = THEMES.find(x => x.id === cfg.theme);
  if (t) { document.documentElement.dataset.theme = t.id; document.documentElement.dataset.layout = t.layout; }
}

// ---------- Conceptos ----------
const ORDER = ['reglas', 'orden', 'crupier', 'blinds', 'nuts', 'outs', 'equity', 'potodds', 'callfold', 'abrir', 'foldeq', 'pushfold', 'eqrange'];
const CONCEPTS = {
  reglas: { name: 'Cómo se juega una mano', time: 20, lesson: 'Cada jugador recibe dos cartas. Hay cuatro rondas de apuestas: antes del flop, flop (tres cartas a la mesa), turn (la cuarta) y river (la quinta). En tu turno pasas, apuestas, pagas, subes o foldeas. Gana quien hace foldear a todos o quien muestra la mejor jugada de cinco cartas.' },
  orden: { name: 'Qué jugada gana', time: 15, lesson: 'De menor a mayor: carta alta, par, doble par, trío, escalera, color, full, póker y escalera de color. Te muestro dos jugadas de cinco cartas y eliges cuál gana.' },
  crupier: { name: 'Crupier', time: 25, lesson: 'Todo lo que hace el crupier en una mano de torneo: mover el botón, pedir las ciegas, barajar, repartir, quemar, dirigir la acción, armar los pozos paralelos, leer el showdown y qué hacer cuando algo sale mal.' },
  abrir: { name: 'Qué manos jugar', time: 15, lesson: 'Antes del flop, si nadie ha entrado, subes o foldeas: no se paga la ciega. Qué tan fuerte tiene que ser tu mano depende de cuántos jugadores quedan por hablar. Desde la primera posición se juega cerca de una de cada ocho manos; desde el botón, casi la mitad.' },
  blinds: { name: 'Stack en ciegas', time: 15, lesson: 'En torneo las fichas no valen por su número: valen por cuántas ciegas son. Divide tu stack por la ciega grande. Ese número decide cómo se juega la mano.' },
  nuts: { name: 'La mejor mano posible', time: 30, lesson: 'Antes de mirar tus cartas, mira la mesa. Tres cartas del mismo palo: hay color posible. Mesa doblada: hay full. Cartas conectadas: hay escalera. La mejor jugada posible se llama nuts.' },
  outs: { name: 'Contar outs', time: 30, lesson: 'Un out es una carta que te hace pasar adelante. Proyecto de color: 9. Escalera abierta: 8. Escalera interna: 4. Cuidado con las que también mejoran al rival: esas no cuentan.' },
  equity: { name: 'Equity', time: 25, lesson: 'La equity es la parte del pozo que te toca en promedio. Atajo: outs × 4 en el flop, con dos cartas por venir, y outs × 2 en el turn. Tienes puntaje completo si quedas a 5 puntos o menos.' },
  potodds: { name: 'Pot odds', time: 20, lesson: 'Las pot odds dicen cuánta equity necesitas para pagar: lo que pones, dividido por el pozo final con tu pago incluido. Te apuestan 50 en un pozo de 100: 50 ÷ 200 = 25%.' },
  foldeq: { name: 'Fold equity', time: 20, lesson: 'Un farol puro solo gana cuando el rival foldea. Tiene que foldear al menos tu apuesta ÷ (pozo + tu apuesta). Medio pozo: una de cada tres veces.' },
  callfold: { name: 'Pagar o foldear', time: 35, lesson: 'La decisión real junta todo: cuenta outs, pásalos a equity y compara con lo que pide el pozo. Si tu equity es mayor, pagas. Después verás la carta que salió, que no cambia nada.' },
  pushfold: { name: 'Push o fold de Nash', time: 15, lesson: 'Con pocas ciegas el póker tiene solución: all-in o fold. El equilibrio de Nash dice con qué manos empujar y con cuáles pagar según el stack, y nadie puede sacarle ventaja. El juego lo resuelve en tu máquina.' },
  eqrange: { name: 'Equity contra un rango', time: 25, lesson: 'Tu rival no tiene una mano: tiene un rango. La misma mano vale muy distinto contra la mitad de las manos que contra el mejor 5%.' },
  tapada: { name: 'Mano tapada', lesson: 'En una mesa real nunca ves las cartas del otro. Lo que sabes es qué manos apostarían así: aquí el rival representa el par más alto de la mesa o algo mejor. Cuentas tus outs a escalera o color, estimas tu equity contra todas esas manos, miras qué pide el pozo y decides. Al final se muestra qué tenía.' },
  mano: { name: 'Mano completa', lesson: 'Una mano y cuatro preguntas seguidas sobre ella: cuántos outs, cuánta equity, qué pide el pozo y qué haces.' },
};
const LEVELS = [
  { name: 'Ciegas y mesa', sb: 25, bb: 50, concepts: ['blinds', 'nuts'] },
  { name: 'Outs', sb: 50, bb: 100, concepts: ['outs'] },
  { name: 'Equity', sb: 75, bb: 150, concepts: ['equity'] },
  { name: 'Lo que pide el pozo', sb: 100, bb: 200, concepts: ['potodds', 'foldeq'] },
  { name: 'Pagar o foldear', sb: 150, bb: 300, concepts: ['callfold'] },
  { name: 'Push o fold', sb: 200, bb: 400, concepts: ['pushfold', 'eqrange'] },
];
const PER = 4;

// ---------- Camino de aprendizaje: teoría corta y ejercicios solo de eso, paso a paso ----------
const NEED = 4;
const STEPS = {
  reglas: [
    { title: 'Las cuatro rondas', opts: { kinds: ['ronda'] }, theory: [
      'En Texas Hold’em cada jugador recibe dos cartas tapadas, que solo ve él. Después salen cinco cartas a la mesa, que son de todos.',
      'Las cartas de la mesa salen en tres tiempos, con una ronda de apuestas antes de cada uno y otra al final:<br>Preflop: solo tienes tus dos cartas.<br>Flop: salen tres cartas juntas.<br>Turn: sale la cuarta.<br>River: sale la quinta y última.',
      'Si después del river queda más de un jugador, se muestran las cartas. Eso se llama showdown.'] },
    { title: 'Las acciones', opts: { kinds: ['accion'] }, theory: [
      'Cuando te toca y nadie ha apostado en esa ronda, puedes pasar (seguir sin poner fichas) o apostar.',
      'Cuando alguien ya apostó, puedes foldear (retirarte y perder lo que pusiste), pagar (igualar la apuesta) o subir (apostar más encima).',
      'La ronda se cierra cuando todos los que siguen pusieron lo mismo. Si todos foldean menos uno, ese gana el pozo sin mostrar sus cartas.',
      'All-in es apostar todas tus fichas.'] },
    { title: 'Las posiciones', opts: { kinds: ['posicion'] }, theory: [
      'Un disco llamado botón marca al repartidor y avanza un puesto en cada mano. A su izquierda van la ciega chica y la ciega grande, que ponen fichas antes de ver sus cartas.',
      'Antes del flop habla primero el jugador que sigue a la ciega grande (se llama UTG) y las ciegas hablan al final. Después del flop se parte desde la ciega chica y el botón habla último.',
      'Hablar último es una ventaja: ya viste lo que hicieron los demás. Por eso el botón es la mejor posición.',
      'En una mesa de 6 los puestos se llaman UTG, HJ, CO (cutoff), botón, ciega chica y ciega grande.'] },
    { title: 'Quién gana', opts: { kinds: ['showdown'] }, theory: [
      'En el showdown cada jugador arma su mejor jugada de cinco cartas, usando cualquier combinación de sus dos cartas y las cinco de la mesa.',
      'El orden, de menor a mayor: carta alta, par, doble par, trío, escalera, color, full, póker y escalera de color.',
      'Con la misma jugada gana la de cartas más altas. Si las cinco cartas son iguales, se reparte el pozo.'] },
  ],
  orden: [
    { title: 'De carta alta a trío', opts: { cats: [0, 1, 2, 3], names: true }, theory: [
      'Una jugada son cinco cartas. Las cuatro más bajas, de menor a mayor:<br>Carta alta: nada combina.<br>Par: dos cartas del mismo número.<br>Doble par: dos pares distintos.<br>Trío: tres cartas del mismo número.',
      'Cada jugada le gana a todas las que están más abajo en la lista, sin importar los números: un trío de doses le gana a un doble par de ases.',
      'En este paso cada mano trae su nombre escrito abajo.'] },
    { title: 'De trío a escalera de color', opts: { cats: [3, 4, 5, 6, 7, 8] }, theory: [
      'Las de arriba de la lista, de menor a mayor:<br>Trío: tres del mismo número.<br>Escalera: cinco números seguidos, de cualquier palo.<br>Color: cinco cartas del mismo palo, en cualquier orden.<br>Full: un trío y un par juntos.<br>Póker: cuatro del mismo número.<br>Escalera de color: cinco seguidas y del mismo palo.',
      'Mientras más difícil de conseguir, más arriba está. El color le gana a la escalera y el full le gana al color.',
      'Desde aquí las manos ya no traen el nombre: tienes que reconocerlas.'] },
    { title: 'Toda la lista', opts: { cats: [0, 1, 2, 3, 4, 5, 6, 7, 8] }, theory: [
      'De menor a mayor: carta alta, par, doble par, trío, escalera, color, full, póker y escalera de color.',
      'Las que más se confunden: el trío va debajo de la escalera, la escalera debajo del color, y el full, que es trío más par, le gana al color.'] },
    { title: 'La misma jugada', opts: { same: true }, theory: [
      'Si los dos tienen la misma jugada, gana la de números más altos: un par de reyes le gana a un par de nueves.',
      'Si el par es el mismo, decide la carta más alta de las que sobran. Esa carta se llama kicker.',
      'En el full manda el trío: un full de ochos con doses le gana a uno de sietes con ases.'] },
  ],
  crupier: [
    { title: 'Antes de repartir', opts: { kinds: ['antes'] }, theory: [
      'El crupier reparte las cartas, dirige el orden de las apuestas y cuida el pozo, que son las fichas apostadas en la mano. No juega: su trabajo es que la mano avance en orden y nadie tenga que discutir.',
      'El botón es un disco que marca la posición del repartidor. Avanza un puesto a la izquierda, en el sentido del reloj, en cada mano. A su izquierda va la ciega chica y después la ciega grande: dos apuestas obligadas que se ponen antes de ver las cartas. La grande vale el doble.',
      'Antes de cada mano:<br>1. Mueve el botón un puesto.<br>2. Pide las dos ciegas y revisa que estén en la mesa.<br>3. Baraja: unas cuatro mezclas en abanico (riffle) y un corte. Cartas bajas, que nadie vea ninguna.',
      'Cuando el reloj de la pantalla sube de nivel, las ciegas nuevas valen desde la mano siguiente. La mano empieza con la primera mezcla: si ya estabas barajando, esa mano va con las ciegas de antes.'] },
    { title: 'Repartir', opts: { kinds: ['repartir'] }, theory: [
      'Se reparte de a una carta, en el sentido del reloj. La primera va al jugador a la izquierda del botón, que es la ciega chica. Das una vuelta completa y después otra: el botón recibe la última carta de cada vuelta.',
      'Las cartas van boca abajo, bajas y deslizadas por la mesa. Nunca por el aire.',
      'Quemar es sacar la carta de arriba del mazo y dejarla boca abajo a un lado, sin mostrarla. Se quema una antes del flop, otra antes del turn y otra antes del river. Así nadie alcanza a ver la carta que viene.',
      'El flop son tres cartas que das vuelta juntas. El turn y el river, una cada uno. Resumen: quemar y tres, quemar y una, quemar y una. Nunca abras una carta mientras alguien todavía tiene que hablar.',
      'Mano a mano, cuando quedan dos en la mesa, cambia una cosa: el botón pone la ciega chica y la primera carta va a la ciega grande.'] },
    { title: 'Dirigir la acción', opts: { kinds: ['accion', 'accion', 'minraise'] }, theory: [
      'Antes del flop habla primero el jugador a la izquierda de la ciega grande. Ese puesto se llama UTG. La ciega grande habla última y, si nadie subió, igual tiene su turno: se llama la opción.',
      'Del flop en adelante habla primero el primer jugador que sigue en la mano a la izquierda del botón. El botón habla último.',
      'Anuncia en voz alta lo que pasa: «sube a 1.000», «all-in». Lo que un jugador dice en su turno lo compromete. Las fichas de cada ronda quedan frente a cada jugador hasta que termina la ronda; recién ahí las juntas al pozo.',
      'La subida mínima es del mismo tamaño que la última apuesta o subida de la ronda. Ciegas 100/200 y alguien sube a 600: subió 400, así que el siguiente tiene que subir al menos otros 400, a 1.000.',
      'Una sola ficha grande frente a una apuesta, sin decir nada, es un pago. Si alguien habla antes de su turno, la acción vuelve al que le tocaba. Un all-in que no alcanza a ser una subida completa no reabre la apuesta: quien ya habló solo puede pagar o foldear.'] },
    { title: 'El pozo y los all-in', opts: { kinds: ['pozo', 'sidepot'] }, theory: [
      'Un jugador all-in solo puede ganar, de cada rival, lo mismo que puso él. Si los que siguen apuestan más, esas fichas van a un pozo aparte.',
      'El pozo principal es el que puede ganar el jugador all-in. El pozo paralelo (en inglés, side pot) es lo que los demás ponen por encima, y solo lo pelean ellos.',
      'Ejemplo: Ana va all-in con 1.000. Beto y Carla ponen 3.000 cada uno.<br>Pozo principal: 1.000 × 3 = 3.000, entre los tres.<br>Pozo paralelo: (3.000 − 1.000) × 2 = 4.000, solo entre Beto y Carla.',
      'Deja las fichas del pozo paralelo separadas. En el showdown repartes primero el paralelo y al final el principal. Si alguien apuesta más de lo que cualquier rival puede pagar, el sobrante se le devuelve.'] },
    { title: 'Showdown', opts: { kinds: ['showdown'] }, theory: [
      'El showdown es cuando se muestran las cartas, después del river. Si hubo apuesta en el river, muestra primero el último que apostó o subió. Si todos pasaron, muestra primero el primer jugador activo a la izquierda del botón.',
      'Las cartas hablan: gana la mejor mano que está a la vista, diga lo que diga el jugador. Léela tú en voz alta: «color al as». Una mano que se tira al descarte, el montón de cartas ya jugadas, queda muerta y no se recupera.',
      'Si hay un all-in y ya nadie puede apostar más, todos dan vuelta sus cartas en ese momento, antes de las cartas que faltan.',
      'Empate: el pozo se divide en partes iguales. Si sobra una ficha que no se puede partir, va al primer ganador a la izquierda del botón.',
      'Para cerrar la mano: tiras al descarte las manos perdedoras, empujas el pozo al ganador, juntas las cartas y mueves el botón.'] },
    { title: 'Errores comunes y torneo', opts: { kinds: ['errores', 'torneo'] }, theory: [
      'Si se da vuelta una carta mientras repartes, depende de cuál. Una de las dos primeras, dos cartas o más, o la primera carta al puesto equivocado: es un error de reparto (misdeal). Juntas todo, barajas y repartes de nuevo, con el mismo botón.',
      'Si se expone una sola carta más adelante, sigues repartiendo. Al final la cambias por la de arriba del mazo y la expuesta pasa a ser la primera carta quemada. Una carta que aparece boca arriba dentro del mazo no cuenta: la apartas y usas la siguiente.',
      'En el descanso se retiran las fichas más chicas y se cambian por otras de más valor (color-up). Quien se queda sin fichas puede hacer su única recompra o queda eliminado. El director mueve jugadores para que las mesas queden parejas, y al final todos se juntan en la mesa final.',
      'Si algo no calza, detén la mano y llama al director del torneo. Mejor un minuto de pausa que una mano mal jugada.'] },
  ],
  abrir: [
    { title: 'La posición manda', opts: { pos: ['utg'], clear: true }, theory: [
      'Si nadie ha entrado antes que tú, hay dos jugadas: subir o foldear. Pagar solo la ciega deja que otros entren barato y no te da la opción de ganar ahí mismo.',
      'Qué tan fuerte tiene que ser la mano depende de cuántos jugadores quedan por hablar. En UTG quedan cinco: alguno puede tener algo mejor, y además vas a jugar el resto de la mano hablando antes que casi todos.',
      'Desde UTG se abre cerca del 12% de las manos: parejas desde 66, ases con buen kicker, y figuras del mismo palo.'] },
    { title: 'Desde el botón', opts: { pos: ['btn'], clear: true }, theory: [
      'En el botón solo quedan las dos ciegas y vas a hablar último en todas las rondas que siguen. Se abre casi la mitad de las manos.',
      'Entran todas las parejas, todos los ases, casi todos los reyes, y las cartas conectadas o del mismo palo.',
      'Lo que sigue quedando fuera: cartas bajas, de distinto palo y sin conexión, como 83o o J4o.'] },
    { title: 'Las posiciones del medio', opts: { pos: ['hj', 'co', 'sb'], clear: true }, theory: [
      'Entre UTG y el botón el rango se abre de a poco: HJ cerca de 18%, CO cerca de 27%.',
      'La ciega chica es un caso aparte: solo queda un jugador, así que se abre ancho, cerca del 40%, pero vas a jugar toda la mano hablando primero.',
      'Truco para ubicarse: cada puesto más cerca del botón agrega una fila de manos un poco peores.'] },
  ],
  blinds: [
    { title: 'Qué es una ciega', opts: { easy: true }, theory: [
      'Antes de repartir, dos jugadores ponen fichas obligadas: la ciega chica y la ciega grande, que vale el doble. Si las ciegas son 100/200, la grande es 200.',
      'La ciega grande es la unidad de medida del póker. Se abrevia bb, de big blind. Tu stack en ciegas es tu stack dividido por la ciega grande: 3.000 fichas con ciegas 100/200 son 15 bb.',
      'En torneo las ciegas suben cada cierto tiempo, así que las mismas fichas valen cada vez menos ciegas.'] },
    { title: 'Las zonas', opts: {}, theory: [
      'El número de ciegas dice cómo se juega. Más de 40: hay espacio para jugar después del flop. Entre 20 y 40: cada subida ya compromete una parte seria del stack. Entre 10 y 20: se resube all-in. Menos de 10: all-in o fold antes del flop.',
      'Para dividir rápido, quita los ceros primero: 14.400 con ciega de 800 es 144 ÷ 8 = 18.'] },
  ],
  nuts: [
    { title: 'El orden de las manos', opts: { easy: true, sizes: [5] }, theory: [
      'De menor a mayor: carta alta, par, doble par, trío, escalera (cinco seguidas), color (cinco del mismo palo), full (trío más par), póker (cuatro iguales) y escalera de color.',
      'Tu jugada son las mejores cinco cartas entre tus dos y las cinco de la mesa. Puedes usar las dos tuyas, una o ninguna.',
      'Si dos jugadores tienen la misma jugada, gana la de cartas más altas. La carta que desempata se llama kicker.'] },
    { title: 'Leer la mesa', opts: { sizes: [5] }, theory: [
      'La mesa dice qué jugadas existen. Sin tres cartas del mismo palo no hay color. Sin una pareja en la mesa no hay full ni póker. Sin tres cartas que quepan en cinco seguidas no hay escalera.',
      'Busca de arriba hacia abajo: ¿hay escalera de color? ¿La mesa está doblada, o sea hay full o póker? ¿Color? ¿Escalera? Si nada de eso existe, lo mejor es un trío con la carta más alta de la mesa.',
      'Aquí las opciones se parecen mucho entre sí: fíjate en el kicker.'] },
    { title: 'Antes del river', opts: { sizes: [3, 4] }, theory: [
      'En el flop y en el turn la pregunta es la misma con menos cartas: cuál es la mejor jugada posible ahora mismo.',
      'Puede cambiar con la carta siguiente. Lo que hoy es la mejor mano mañana puede perder contra un color.'] },
  ],
  outs: [
    { title: 'Qué es un out', opts: { kind: 'flush', streets: [4] }, theory: [
      'Un out es una carta que queda en el mazo y que te hace pasar de ir perdiendo a ir ganando.',
      'El caso más común es el proyecto de color: tienes cuatro cartas del mismo palo y te falta una. Un palo tiene 13 cartas y ya ves 4, así que quedan 9 outs.',
      'Si el rival tiene en la mano una carta de ese palo, esa ya no está en el mazo: descuéntala.'] },
    { title: 'Proyectos de escalera', opts: { kind: 'straight' }, theory: [
      'Cuatro cartas seguidas y abiertas por los dos lados, como 5-6-7-8: te sirve un 4 o un 9. Son 8 outs.',
      'Con un hueco al medio, como 5-6-8-9, solo sirve el 7: 4 outs. Se llama escalera interna.',
      'El as juega por arriba (10-J-Q-K-A) y por abajo (A-2-3-4-5).'] },
    { title: 'Ligar un par', opts: { kind: 'pair' }, theory: [
      'Si el rival tiene un par y tus dos cartas son más altas que ese par, cada una tiene 3 gemelas en el mazo: 6 outs.',
      'Si solo una de tus cartas es más alta, son 3. Si tienes una pareja en la mano que va perdiendo, quedan 2 cartas para hacer trío.',
      'A veces ligar tu par no basta: si el rival ya tiene doble par, necesitas algo mejor.'] },
    { title: 'Outs combinados y outs sucios', opts: { kind: 'mixed' }, theory: [
      'Los proyectos se suman. Color más escalera abierta son 9 + 8, menos las 2 cartas que se repiten en ambos: 15 outs.',
      'No todo lo que te mejora es un out. Si la carta que te da doble par le da color al rival, no cuenta. Revisa siempre qué hace esa carta con la mano del otro.'] },
  ],
  equity: [
    { title: 'La regla del 2', opts: { streets: [4], side: 'behind' }, theory: [
      'La equity es el porcentaje de veces que ganas la mano si se reparten todas las cartas que faltan. También es la parte del pozo que te toca en promedio.',
      'En el turn falta una sola carta. Cada out vale cerca de 2%, porque es 1 carta entre unas 46 que no ves. Outs × 2: con 9 outs, 18%.',
      'Tienes puntaje completo si quedas a 5 puntos o menos del valor exacto.'] },
    { title: 'La regla del 4', opts: { streets: [3], side: 'behind' }, theory: [
      'En el flop faltan dos cartas: dos intentos. Outs × 4: con 9 outs, 36%.',
      'Con muchos outs la regla exagera, porque no puedes ligar dos veces. Sobre 8 outs usa outs × 3 + 9: con 15 outs, 54%.'] },
    { title: 'Cuando vas adelante', opts: { streets: [3, 4], side: 'ahead' }, theory: [
      'Si vas ganando, el que necesita outs es el rival. Cuenta los suyos, aplica la regla y resta de 100.',
      'Rival con 6 outs en el flop: 24% para él, 76% para ti.'] },
    { title: 'Antes del flop', opts: { streets: [0] }, theory: [
      'Sin mesa no hay outs que contar. Se aprenden de memoria unos pocos cruces:',
      'Par contra dos cartas más altas (77 contra AK): 55/45 para el par.<br>Par contra una más alta y una más baja (99 contra A5): 70/30.<br>Par contra dos más bajas (QQ contra 87): 85/15.<br>Par alto contra par bajo (KK contra 77): 80/20.',
      'Dos altas contra dos bajas (KJ contra 76): 63/37.<br>Intercaladas (A7 contra KQ): 57/43.<br>Misma carta alta y distinto kicker (AK contra AQ): 70/30.',
      'Que tus cartas sean del mismo palo o estén conectadas suma unos 3 puntos.'] },
  ],
  potodds: [
    { title: 'Lo que pide el pozo', opts: { fr: [1 / 2, 1] }, theory: [
      'Cuando te apuestan, pagar tiene un precio. Las pot odds dicen qué porcentaje mínimo de veces tienes que ganar para que pagar no pierda fichas.',
      'La cuenta: lo que pones ÷ el pozo final, con tu pago incluido. Pozo de 100 y te apuestan 50: pones 50 y el pozo final es 100 + 50 + 50 = 200. 50 ÷ 200 = 25%.',
      'No depende de tus cartas, solo de las fichas.'] },
    { title: 'Los tamaños típicos', opts: {}, theory: [
      'Casi todas las apuestas son una fracción conocida del pozo, así que conviene saberlas de memoria:',
      'Un cuarto del pozo pide 17%.<br>Un tercio, 20%.<br>Medio pozo, 25%.<br>Dos tercios, 29%.<br>Tres cuartos, 30%.<br>El pozo entero, 33%.<br>Pozo y medio, 38%.<br>El doble, 40%.',
      'Mientras más grande la apuesta, más equity te pide.'] },
  ],
  foldeq: [
    { title: 'Cuánto tiene que foldear', opts: { fr: [1 / 2, 1] }, theory: [
      'Un farol puro nunca gana mostrando las cartas: solo gana cuando el rival foldea.',
      'La cuenta: tu apuesta ÷ (pozo + tu apuesta). Pozo de 100 y faroleas 50: 50 ÷ 150 = 33%. Si el rival foldea más seguido que eso, el farol gana fichas.'] },
    { title: 'Los tamaños típicos', opts: {}, theory: [
      'Un cuarto del pozo necesita 20% de folds.<br>Un tercio, 25%.<br>Medio pozo, 33%.<br>Dos tercios, 40%.<br>Tres cuartos, 43%.<br>El pozo entero, 50%.<br>Pozo y medio, 60%.<br>El doble, 67%.',
      'Los faroles chicos necesitan pocos folds. Por eso funcionan seguido aunque el rival pague la mayoría de las veces.'] },
  ],
  callfold: [
    { title: 'Una carta por venir', opts: { streets: [4] }, theory: [
      'La decisión junta todo lo anterior en tres pasos. Uno: cuenta tus outs. Dos: pásalos a equity, que en el turn es outs × 2. Tres: calcula lo que pide el pozo.',
      'Si tienes más equity de la que pide el pozo, pagas. Si tienes menos, foldeas.',
      'Ejemplo: 9 outs en el turn son 18%. Te apuestan medio pozo, que pide 25%. Fold.'] },
    { title: 'Dos cartas por venir', opts: { streets: [3] }, theory: [
      'Si el rival va all-in en el flop, vas a ver el turn y el river sin pagar más: outs × 4.',
      'Ejemplo: 9 outs en el flop son 36%. Un all-in del tamaño del pozo pide 33%. Pagas.',
      'Después de responder verás las cartas que salieron. Una buena decisión puede perder y una mala puede ganar: lo que se entrena es la decisión.'] },
  ],
  pushfold: [
    { title: 'La notación y la idea', opts: { role: 'sb', min: 3, max: 6, flat: true }, theory: [
      'Las manos iniciales se escriben con sus dos cartas y una letra. AKs es as y rey del mismo palo (suited). 97o es nueve y siete de palos distintos (offsuit). 88 es pareja de ochos.',
      'Mano a mano, la ciega chica habla primero. Con pocas ciegas solo tiene dos jugadas sensatas: all-in o fold.',
      'Con muy pocas ciegas, lo que hay en el pozo vale mucho comparado con tu stack, y foldear regala la media ciega que ya pusiste. Por eso con 5 ciegas o menos se va all-in con casi todo.'] },
    { title: 'Empujar con más stack', opts: { role: 'sb', min: 7, max: 15 }, theory: [
      'Mientras más ciegas tienes, más arriesgas para ganar el mismo pozo y menos manos sirven. Con 10 ciegas se empuja cerca del 58% de las manos; con 15, cerca del 46%.',
      'Lo que sobrevive: cualquier as, cualquier pareja, los reyes y las cartas conectadas del mismo palo. Lo primero que se bota son las cartas bajas y desconectadas, como 72o o 83o.',
      'El equilibrio de Nash es la estrategia que nadie puede explotar: si los dos la siguen, ninguno gana cambiándola. La Tabla de Nash del menú la muestra completa.'] },
    { title: 'Pagar un all-in', opts: { role: 'bb' }, theory: [
      'En la ciega grande respondes al all-in. Pagar exige más que empujar: quien empuja también gana cuando el otro foldea; quien paga solo gana si su mano aguanta.',
      'Por eso se paga con menos manos: con 10 ciegas, cerca del 37%. Sirven los ases, las parejas, y reyes o damas con buena compañía.'] },
  ],
  eqrange: [
    { title: 'Qué es un rango', opts: { X: [30, 50] }, theory: [
      'Casi nunca sabes la mano exacta del rival. Sabes qué manos jugaría de esa forma: eso es su rango.',
      'Top 50% significa la mejor mitad de las manos iniciales. La grilla las muestra todas: parejas en la diagonal, mismo palo arriba, distinto palo abajo.',
      'Contra un rango ancho, casi cualquier mano decente anda cerca de la mitad.'] },
    { title: 'Rangos cerrados', opts: { X: [5, 10, 15, 20] }, theory: [
      'Un rango cerrado, como el top 5 o 10%, son parejas altas y ases fuertes. Contra eso, una mano como KJ ya no domina a nada y suele estar dominada: baja de 60% a cerca de 35%.',
      'Las parejas medias aguantan mejor que dos cartas altas sueltas.'] },
  ],
};
const learned = c => Math.min(store.get('learn', {})[c] || 0, STEPS[c].length);
const theoryHTML = () => {
  const st = STEPS[run.concept][run.step];
  return `<h1>${st.title}</h1><p>${CONCEPTS[run.concept].name}, paso ${run.step + 1} de ${STEPS[run.concept].length}.</p>${st.theory.map(p => `<p>${p}</p>`).join('')}`;
};
const mastery = c => { const a = store.get('m', {})[c] || []; return a.length ? Math.round(100 * a.reduce((x, y) => x + y, 0) / a.length) : 0; };

// ---------- Solver ----------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const pend = new Map();
let rid = 0;
worker.onmessage = e => { pend.get(e.data.id)(e.data.res); pend.delete(e.data.id); };
const rpc = (op, args) => new Promise(r => { pend.set(++rid, r); worker.postMessage({ id: rid, op, args }); });
let chartP;
const getChart = () => chartP || (chartP = rpc('chart').then(ch => {
  const thr = k => Float32Array.from({ length: N }, (_, i) => Math.max(0, ...ch.stacks.filter((_, x) => ch[k][x][i] >= 0.5)));
  ch.thrPush = thr('push'); ch.thrCall = thr('call');
  return ch;
}));
const ctx = { rpc, chart: getChart };

// ---------- Repaso espaciado ----------
// Cada pregunta es una tarjeta con su clave. Si fallas, vuelve después de dos preguntas. Si aciertas, vuelve
// cada vez más tarde. Con MASTER aciertos seguidos queda dominada y pasa al final de la fila: solo sale
// cuando no queda nada más. El reloj es la cantidad de preguntas respondidas, no el tiempo.
const MASTER = 4, GAP = [2, 3, 6, 12];
const srs = store.get('srs', { n: 0, c: {} });
const recent = []; // las dos últimas tarjetas: ninguna se repite antes de que pasen otras dos
let lastReview = false;
const SRS_MODES = ['aprender', 'practica', 'torneo'];
const poolOf = (c, o = {}) => Object.entries(srs.c).filter(([k]) => k.startsWith(c + ':') && FITS[c](k.split(':').slice(1), o));
async function nextQuestion(c, o = {}) {
  const pool = poolOf(c, o), fresh = ([k]) => !recent.includes(k);
  const force = async key => { const q = await forCard(ctx, key, o); return q.card === key ? q : null; };
  let q;
  // 1. Repasos que ya tocan: primero las que fallaste, después la más atrasada. Las acertadas se alternan
  //    con preguntas nuevas, para que la fila no se vuelva un loop de las mismas pocas.
  const due = pool.filter(e => fresh(e) && e[1].b < MASTER && e[1].d <= srs.n).sort((x, y) => (x[1].b > 0) - (y[1].b > 0) || x[1].d - y[1].d);
  if (due.length && (due[0][1].b === 0 || !lastReview) && (q = await force(due[0][0]))) { lastReview = true; return q; }
  // 2. Una nueva. Si sale una ya vista, se prueba otra.
  const rank = k => (recent.includes(k) ? 3 : !srs.c[k] ? 0 : srs.c[k].b < MASTER ? 1 : 2);
  let best, br = 9;
  for (let t = 0; t < 8 && br > 0; t++) {
    const g = await G[c](ctx, undefined, undefined, { ...o, skip: k => rank(k) > 0 }), r = rank(g.card);
    if (r < br) { best = g; br = r; }
  }
  lastReview = br !== 0;
  if (br === 0) return best;
  if (due.length && (q = await force(due[0][0]))) return q;
  // 3. No quedan nuevas: se adelanta la que está más cerca de tocar.
  const soon = pool.filter(e => fresh(e) && e[1].b < MASTER).sort((x, y) => x[1].d - y[1].d)[0];
  if (soon && (q = await force(soon[0]))) return q;
  // 4. Solo quedan dominadas: la que lleva más tiempo sin salir.
  const old = pool.filter(fresh).sort((x, y) => x[1].v - y[1].v)[0];
  if (old && (q = await force(old[0]))) return q;
  // 5. El paso tiene muy pocas tarjetas: al menos que no sea la misma de recién.
  for (let t = 0; t < 20 && best.card === recent[recent.length - 1]; t++) best = await G[c](ctx, undefined, undefined, o);
  return best;
}
function review(card, s) {
  const st = srs.c[card] || { b: 0, d: 0, v: 0 };
  srs.n++;
  st.b = s === 1 ? Math.min(MASTER, st.b + 1) : s ? Math.max(0, st.b - 1) : 0;
  st.d = srs.n + (s === 1 ? GAP[Math.min(st.b, GAP.length - 1)] : GAP[0]);
  st.v = srs.n;
  srs.c[card] = st; store.set('srs', srs);
  recent.push(card); if (recent.length > 2) recent.shift();
  return st.b >= MASTER ? 'Dominada: pasa al final de la fila.' : s === 1 ? `Vuelve más adelante. Aciertos seguidos: ${st.b} de ${MASTER}.` : 'Esta vuelve en dos preguntas.';
}
const dominadas = (c, o) => poolOf(c, o).filter(e => e[1].b >= MASTER).length;

// ---------- Sonido ----------
let ac;
function beep(f, d = 0.06, type = 'square') {
  if (!cfg.sound) return;
  try {
    ac = ac || new AudioContext();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = f; g.gain.value = 0.04;
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
  } catch { /* sin audio */ }
}
const sfx = { ok() { beep(660); setTimeout(() => beep(880, 0.1), 70); }, half() { beep(520, 0.1); }, bad() { beep(150, 0.2, 'sawtooth'); }, deal() { beep(320, 0.03); } };

// ---------- Piezas ----------
const cardImg = (c, i = 0, still, pal = theme().pal) => `<img class="card${still ? ' still' : ''}" style="--i:${i}" src="${cardURL(c, pal, cfg.four)}" alt="${cardLabel(c)}">`;
const backImg = (i = 0, pal = theme().pal, still) => `<img class="card${still ? ' still' : ''}" style="--i:${i}" src="${backURL(pal)}" alt="carta tapada">`;

function tableHTML(t, board = t.board, still) {
  let i = 0;
  if (t.hands) return t.hands.map(([name, cs]) => `<div class="seat"><span>${name}</span><div class="cards">${cs.map(c => cardImg(c, i++, still)).join('')}</div></div>`).join('<div class="mid"></div>');
  const vill = t.vill ? t.vill.map(c => cardImg(c, i++, still)).join('') : t.villHidden ? backImg(i++) + backImg(i++) : '';
  const old = (t.board || []).length;
  const mid = (board || []).map((c, k) => cardImg(c, still ? k - old : i++, still && k < old)).join('');
  const hero = (t.hero || []).map(c => cardImg(c, i++, still)).join('');
  const info = [...(t.info || []), ...(t.pot ? [['Pozo', fmt(t.pot)], ['All-in del rival', fmt(t.bet)]] : [])]
    .map(([k, v]) => `<div class="read"><span>${k}</span><b>${v}</b></div>`).join('');
  return (vill ? `<div class="seat"><span>Rival</span><div class="cards">${vill}</div></div>` : '')
    + `<div class="mid">${mid ? `<div class="cards">${mid}</div>` : ''}${info ? `<div class="reads">${info}</div>` : ''}</div>`
    + (hero ? `<div class="seat"><span>Tú</span><div class="cards">${hero}</div></div>` : '');
}
function inputHTML(inp) {
  if (inp.kind === 'percent') return `<div class="pct"><output id="pv">50%</output><input type="range" id="pr" min="0" max="100" value="50" aria-label="Porcentaje">
    ${[-5, -1, 1, 5].map(d => `<button class="btn" data-act="step" data-d="${d}">${d > 0 ? '+' : '−'}${Math.abs(d)}</button>`).join('')}
    <button class="btn go" data-act="submit">Responder</button></div>`;
  if (inp.kind === 'number') return `<div class="nums">${Array.from({ length: inp.max + 1 }, (_, n) => `<button class="btn" data-act="pick" data-v="${n}">${n}</button>`).join('')}</div>`;
  return `<div class="choices">${inp.options.map((o, i) => `<button class="btn" data-act="pick" data-v="${i}">${o.cards ? o.cards.map(c => cardImg(c)).join('') : o.label}</button>`).join('')}</div>`;
}
function gridHTML({ freq, hero }, big, thr) {
  let h = '';
  for (let id = 0; id < N; id++) {
    const f = freq[id];
    h += `<i class="${f >= 0.5 ? 'on' : ''}${id === hero ? ' me' : ''}" style="--f:${(+f).toFixed(2)}">${big ? `<b>${className(id)}</b><small>${thr[id] >= 20 ? '20+' : num(thr[id])}</small>` : ''}</i>`;
  }
  return `<div class="grid ${big ? 'big' : 'mini'}">${h}</div>`;
}
function hudHTML() {
  let b;
  if (run.mode === 'torneo') {
    const L = LEVELS[run.level];
    b = [['Nivel', `${run.level + 1}/${LEVELS.length}`, L.name], ['Stack', fmt(run.stack), num(run.stack / L.bb, 1) + ' bb'], ['Ciegas', `${L.sb}/${L.bb}`], ['Mano', `${run.n % PER + 1}/${PER}`]];
  } else if (run.mode === 'mano' || run.mode === 'tapada') b = [['Modo', run.mode === 'mano' ? 'Mano completa' : 'Mano tapada'], ['Pregunta', `${run.n % 4 + 1}/4`], ['Racha', run.streak]];
  else if (run.mode === 'aprender') b = [['Concepto', CONCEPTS[run.concept].name], ['Paso', `${run.step + 1}/${STEPS[run.concept].length}`, STEPS[run.concept][run.step].title], ['Aciertos', `${run.hits}/${NEED}`], ['Dominadas', dominadas(run.concept, STEPS[run.concept][run.step].opts)]];
  else b = [['Concepto', CONCEPTS[run.concept].name], ['Dominio', mastery(run.concept) + '%'], ['Racha', run.streak], ['Dominadas', dominadas(run.concept)]];
  return `<aside class="hud"><div class="logo">OUTS</div>${b.map(([k, v, s]) => `<div class="stat"><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('')}<div class="hb">${run.mode === 'aprender' ? '<button class="btn" data-act="theory">Teoría</button>' : ''}<button class="btn" data-act="menu">Salir</button></div></aside>`;
}

// ---------- Pantallas ----------
let setup = { diff: null, timed: null, guided: null };
let screen = 'menu', run = null, tmr = 0, busy = false, chartUI = { role: 'push', k: 18 };

function picker() {
  screen = 'picker';
  app.innerHTML = `<div class="page"><h1>Elige una mesa</h1><p>Ocho direcciones para la interfaz. El juego es el mismo en todas y puedes cambiarla cuando quieras.</p>
    <div class="tiles">${THEMES.map(t => `<button class="tile" data-theme="${t.id}" data-act="theme" data-id="${t.id}">
      <span class="cards">${cardImg(48, 0, 1, t.pal)}${cardImg(45, 0, 1, t.pal)}${cardImg(34, 0, 1, t.pal)}${backImg(0, t.pal)}</span>
      <b>${t.name}</b><span>${t.desc}</span><span class="tp"><i>All-in</i><u>Fold</u></span></button>`).join('')}</div></div>`;
}
function menu() {
  if (!cfg.theme) return picker();
  screen = 'menu'; cancelAnimationFrame(tmr);
  const best = store.get('best', 0);
  app.innerHTML = `<div class="page"><div class="title">OUTS</div><p>Aprende a pensar una mano de póker: contar, estimar, decidir.</p>
    <div class="modes">
      <button class="mode" data-act="partida"><b>Partida</b><span>Mano a mano contra un rival que piensa. Cada decisión tuya se corrige y suma puntos.</span></button>
      <button class="mode" data-act="start" data-mode="torneo"><b>Torneo</b><span>Seis niveles con reloj. Si aciertas, tu stack crece. Si fallas, las ciegas te comen.</span>${best ? `<small>Mejor stack: ${fmt(best)}</small>` : ''}</button>
      <button class="mode" data-act="start" data-mode="mano"><b>Mano completa</b><span>Una mano, cuatro preguntas: outs, equity, pot odds y la decisión.</span></button>
      <button class="mode" data-act="start" data-mode="tapada"><b>Mano tapada</b><span>Las mismas cuatro preguntas sin ver las cartas del rival: juegas contra lo que su apuesta representa.</span></button>
      <button class="mode" data-act="chart"><b>Tabla de Nash</b><span>Quién empuja y quién paga con cada stack, resuelto en tu máquina.</span></button>
      <button class="mode" data-act="start" data-mode="aprender" data-concept="crupier"><b>Crash course de crupier</b><span>Para repartir en un torneo: seis pasos cortos, de barajar a pagar el pozo, con preguntas de cada uno.</span>${learned('crupier') ? `<small>${learned('crupier') >= STEPS.crupier.length ? 'Terminaste los seis pasos: ahora repasa' : `Vas en el paso ${learned('crupier') + 1} de ${STEPS.crupier.length}`}</small>` : ''}</button>
      <button class="mode" data-act="chuleta"><b>Chuleta del crupier</b><span>Los pasos de cada mano y las reglas clave en una sola hoja. Se imprime en una página.</span></button>
    </div>
    <h2>Categorías</h2><p>Aprender va paso a paso, con teoría y ejercicios solo de ese paso. Completo mezcla todos los casos.</p>
    <div class="concepts">${ORDER.map(k => {
      const d = learned(k), n = STEPS[k].length, fin = d >= n;
      return `<div class="ccard"><b>${CONCEPTS[k].name}</b><span>${fin ? 'Teoría completa' : `Paso ${d + 1} de ${n}: ${STEPS[k][d].title}`}</span><span class="bar"><i style="width:${100 * d / n}%"></i></span>
        <span class="row"><button class="btn${fin ? '' : ' go'}" data-act="start" data-mode="aprender" data-concept="${k}">${fin ? 'Repasar' : 'Aprender'}</button><button class="btn${fin ? ' go' : ''}" data-act="start" data-mode="practica" data-concept="${k}">Completo</button></span></div>`;
    }).join('')}</div>
    <div class="row"><button class="btn" data-act="picker">Cambiar estilo</button>
      <button class="btn" data-act="toggle" data-k="four">Baraja de 4 colores: ${cfg.four ? 'sí' : 'no'}</button>
      <button class="btn" data-act="toggle" data-k="sound">Sonido: ${cfg.sound ? 'sí' : 'no'}</button></div></div>`;
}
// ---------- Chuleta del crupier: una hoja para tener en la mesa ----------
const HAND = [
  ['Botón', 'Revisa que esté en su lugar.'],
  ['Ciegas', 'Chica a la izquierda del botón, grande a la izquierda de esa. Que estén puestas.'],
  ['Barajar', 'Unas cuatro mezclas en abanico y un corte. Cartas bajas.'],
  ['Repartir', 'De a una, desde la ciega chica, en dos vueltas. El botón recibe la última.'],
  ['Preflop', 'Habla primero el de la izquierda de la ciega grande (UTG). La grande habla última y tiene la opción.'],
  ['Quemar y flop', 'Quema una, abre tres juntas. Desde aquí empieza el primero activo a la izquierda del botón.'],
  ['Quemar y turn', 'Quema una, abre una. Otra ronda.'],
  ['Quemar y river', 'Quema una, abre una. Última ronda.'],
  ['Showdown', 'Muestra primero el último que apostó. Si nadie apostó, el primero a la izquierda del botón.'],
  ['Pozo', 'Perdedoras al descarte. Empuja el pozo al ganador.'],
  ['Mover el botón', 'Un puesto a la izquierda. Vuelve al 1.'],
];
const RULES = [
  ['Subida mínima', 'Lo mismo que la última apuesta o subida. Ciegas 100/200, sube a 600: mínimo a 1.000.'],
  ['Ficha grande', 'Una sola, frente a una apuesta y sin decir nada: es pago.'],
  ['Lo dicho vale', 'Lo que un jugador dice en su turno lo compromete.'],
  ['Fichas de la ronda', 'Al pozo cuando termina la ronda, no antes.'],
  ['All-in corto', 'Si no es una subida completa, no reabre la apuesta a quien ya habló.'],
  ['Pozo paralelo', 'El all-in gana de cada rival lo mismo que puso. Sepáralo y repártelo primero.'],
  ['All-in sin más apuestas', 'Todas las manos boca arriba, después las cartas que faltan.'],
  ['Las cartas hablan', 'Gana la mejor mano a la vista. Empate: se divide; la ficha impar va al primer ganador a la izquierda del botón.'],
  ['Nivel nuevo', 'Vale desde la mano siguiente. Si ya barajabas, esta va con las ciegas de antes.'],
  ['Mano a mano', 'El botón pone la ciega chica. La primera carta va a la ciega grande.'],
  ['Misdeal', 'Expuesta una de las dos primeras cartas, dos expuestas o primera carta mal dada: se reparte de nuevo, mismo botón.'],
  ['Carta expuesta después', 'Sigue. Al final cámbiala por la de arriba; la expuesta es la primera quemada.'],
  ['Duda', 'Detén la mano y llama al director del torneo.'],
];
function chuleta() {
  screen = 'chuleta'; cancelAnimationFrame(tmr);
  app.innerHTML = `<div class="page wide"><div class="row"><h1>Chuleta del crupier</h1><span class="dim">Texas Hold’em sin límite, torneo.</span>
      <span class="row noprint"><button class="btn go" data-act="print">Imprimir</button><button class="btn" data-act="start" data-mode="aprender" data-concept="crupier">Practicar</button><button class="btn" data-act="menu">Menú</button></span></div>
    <div class="sheet"><section><h2>Cada mano</h2><ol class="steps">${HAND.map(([k, v]) => `<li><span><b>${k}.</b> ${v}</span></li>`).join('')}</ol></section>
      <section><h2>Reglas clave</h2><dl class="rules">${RULES.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section></div></div>`;
}
function partida() {
  screen = 'setup'; stopMatch();
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button class="btn${setup[k] === v ? ' on' : ''}" data-act="mset" data-k="${k}" data-v="${v}">${t}</button>`).join('')}</div>`;
  const ready = setup.diff && setup.timed != null && setup.guided != null;
  app.innerHTML = `<div class="page"><h1>Partida</h1>
    <p>Mano a mano con 1.500 fichas cada uno. Las ciegas suben cada 10 manos y se juega hasta que uno se queda sin fichas. Cada decisión tuya se corrige al momento: 10 puntos si es buena, 5 si es aceptable.</p>
    <h2>Rival</h2><div class="modes three">${Object.entries(RIVALS).map(([k, r]) => `<button class="mode${setup.diff === k ? ' on' : ''}" data-act="mset" data-k="diff" data-v="${k}"><b>${r.name}</b><small>${r.level}</small><span>${r.desc}</span></button>`).join('')}</div>
    <h2>Pasos antes de decidir</h2><p>Antes de cada jugada estimas cuántas ciegas tienes, qué pide el pozo y cuánta equity tienes. Suma hasta 5 puntos por estimación según qué tan cerca quedes.</p>${seg('guided', [[1, 'Con pasos'], [0, 'Solo decidir']])}
    <h2>Reloj</h2>${seg('timed', [[0, 'Sin tiempo'], [1, '20 segundos por respuesta']])}
    <div class="row">${ready ? '<button class="btn go" data-act="mgo">Jugar</button>' : ''}<button class="btn" data-act="menu">Volver</button></div></div>`;
}
const env = { app, fmt, num, pct, cardImg, backImg, store, sfx, ctx, rpc };
async function mgo() {
  screen = 'match';
  ctx.nash = await getChart();
  startMatch(env, { diff: setup.diff, timed: !!setup.timed, guided: !!setup.guided });
}
function lesson() {
  screen = 'lesson';
  if (run.mode === 'aprender') {
    app.innerHTML = `<div class="page narrow">${theoryHTML()}<p>Pasas al siguiente paso con ${NEED} aciertos. Cada error descuenta uno. La teoría queda a mano durante los ejercicios.</p>
      <div class="row"><button class="btn go" data-act="deal">Practicar</button><button class="btn" data-act="menu">Volver</button></div></div>`;
    return;
  }
  const L = LEVELS[run.level], keys = run.mode === 'torneo' ? L.concepts : [run.mode === 'mano' || run.mode === 'tapada' ? run.mode : run.concept];
  app.innerHTML = `<div class="page narrow">${run.mode === 'torneo' ? `<h1>${L.name}</h1><p>Nivel ${run.level + 1} de ${LEVELS.length}. Ciegas ${L.sb}/${L.bb}. Tienes ${fmt(run.stack)} fichas, ${num(run.stack / L.bb, 1)} ciegas.</p>` : ''}
    ${keys.map(k => `<h2>${CONCEPTS[k].name}</h2><p>${CONCEPTS[k].lesson}</p>`).join('')}
    <div class="row"><button class="btn go" data-act="deal">Repartir</button><button class="btn" data-act="menu">Volver</button></div></div>`;
}
async function deal() {
  if (busy) return;
  busy = true;
  try {
    if (!run.queue.length) {
      if (run.mode === 'mano' || run.mode === 'tapada') run.queue = await G[run.mode](ctx);
      else {
        const cs = run.mode === 'torneo' ? LEVELS[run.level].concepts : [run.concept];
        run.queue = [await nextQuestion(cs[run.n % cs.length], run.mode === 'aprender' ? STEPS[run.concept][run.step].opts : undefined)];
      }
    }
    if (!run) return;
    run.q = run.queue.shift(); run.answered = false;
    play();
  } finally { busy = false; }
}
function play() {
  const q = run.q, timed = run.mode === 'torneo';
  screen = 'play';
  const tb = tableHTML(q.table), empty = tb === '<div class="mid"></div>'; // preguntas sin mesa: en el teléfono la mesa vacía no ocupa espacio
  app.innerHTML = `<div class="play">${hudHTML()}<main class="felt${empty ? ' empty' : ''}"><div class="timer"${timed ? '' : ' hidden'}><i id="tf"></i></div><div class="tbl" id="tbl">${tb}</div></main>
    <section class="panel" id="panel"><p class="prompt">${q.prompt}</p>${inputHTML(q.input)}</section></div>`;
  const pr = $('#pr');
  if (pr) pr.oninput = () => ($('#pv').textContent = pr.value + '%');
  sfx.deal();
  run.t0 = performance.now(); run.T = (CONCEPTS[q.concept].time || 30) * 1000;
  cancelAnimationFrame(tmr);
  if (timed) {
    const tick = () => {
      const p = 1 - (performance.now() - run.t0) / run.T, el = $('#tf');
      if (!el) return;
      el.style.width = Math.max(0, p * 100) + '%';
      if (p <= 0) return answer(undefined, true);
      tmr = requestAnimationFrame(tick);
    };
    tmr = requestAnimationFrame(tick);
  }
}
function answer(a, timeout) {
  if (!run || run.answered) return;
  run.answered = true; cancelAnimationFrame(tmr);
  const q = run.q, res = q.grade(a), s = res.score;
  const m = store.get('m', {});
  m[q.concept] = [...(m[q.concept] || []), s].slice(-20); store.set('m', m);
  run.log.push([q.concept, s]); run.streak = s === 1 ? run.streak + 1 : 0;
  const nota = q.card && SRS_MODES.includes(run.mode) ? review(q.card, s) : '';
  if (run.mode === 'aprender') run.hits = s === 1 ? run.hits + 1 : s ? run.hits : Math.max(0, run.hits - 1);
  let delta = 0, fast = false;
  if (run.mode === 'torneo') {
    const bb = LEVELS[run.level].bb;
    fast = s === 1 && performance.now() - run.t0 < run.T / 3;
    delta = s === 1 ? (fast ? 4 : 3) * bb : s ? bb : -4 * bb;
    run.stack = Math.max(0, run.stack + delta);
  }
  (s === 1 ? sfx.ok : s ? sfx.half : sfx.bad)();
  if (res.runout) $('#tbl').innerHTML = tableHTML(res.reveal ? { ...q.table, vill: res.reveal } : q.table, res.runout, true);
  const mine = a === undefined ? '' : q.input.kind === 'percent' ? a + '%' : q.input.kind === 'number' ? a : q.input.options[a].label || q.input.options[a].cards.map(cardLabel).join(' ');
  const last = run.mode === 'torneo' && (run.stack <= 0 || run.n + 1 >= LEVELS.length * PER);
  $('#panel').innerHTML = `<div class="fb ${s === 1 ? 'ok' : s ? 'half' : 'bad'}">
    <div class="fbhead"><b class="verdict">${timeout ? 'Se acabó el tiempo' : s === 1 ? 'Correcto' : s ? 'Cerca' : 'Incorrecto'}</b>
      <span class="ans">${res.answer}${mine !== '' && s < 1 ? `. Dijiste ${mine}` : ''}</span>
      ${delta ? `<span class="delta">${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))} fichas${fast ? ', con bono por rapidez' : ''}</span>` : ''}
      <button class="btn go" data-act="next">${last ? 'Ver resultado' : run.hits >= NEED ? 'Paso superado' : 'Siguiente'}</button></div>
    <div class="why">${res.lines.map(l => `<p>${l}</p>`).join('')}${nota ? `<p class="srs">${nota}</p>` : ''}</div>${res.grid ? gridHTML(res.grid) : '<span></span>'}</div>`;
  $('.hud').outerHTML = hudHTML();
}
function advance() {
  if (!run || !run.answered) return;
  run.n++;
  if (run.mode === 'aprender' && run.hits >= NEED) {
    const L = store.get('learn', {}), c = run.concept;
    L[c] = Math.max(L[c] || 0, run.step + 1); store.set('learn', L);
    if (run.step + 1 < STEPS[c].length) { run.step++; run.hits = 0; return lesson(); }
    screen = 'end';
    app.innerHTML = `<div class="page narrow"><h1>Terminaste ${CONCEPTS[c].name}</h1><p>Ya pasaste por toda la teoría de esta categoría. En el modo completo salen todos los casos mezclados.</p>
      <div class="row"><button class="btn go" data-act="start" data-mode="practica" data-concept="${c}">Jugar completo</button>${c === 'crupier' ? '<button class="btn" data-act="chuleta">Ver la chuleta</button>' : ''}<button class="btn" data-act="menu">Menú</button></div></div>`;
    return;
  }
  if (run.mode === 'torneo') {
    if (run.stack <= 0) return end(false);
    if (run.n >= LEVELS.length * PER) return end(true);
    const lvl = Math.floor(run.n / PER);
    if (lvl !== run.level) { run.level = lvl; return lesson(); }
  }
  deal();
}
function end(win) {
  screen = 'end';
  if (run.stack > store.get('best', 0)) store.set('best', run.stack);
  const by = {};
  for (const [c, s] of run.log) { by[c] = by[c] || [0, 0]; by[c][0] += s; by[c][1]++; }
  app.innerHTML = `<div class="page narrow"><h1>${win ? 'Ganaste el torneo' : 'Te quedaste sin fichas'}</h1>
    <p>${win ? `Terminaste con ${fmt(run.stack)} fichas, ${num(run.stack / 400, 1)} ciegas.` : `Caíste en el nivel ${run.level + 1} de ${LEVELS.length}, ${LEVELS[run.level].name}.`}</p>
    <h2>Tu precisión en esta partida</h2>
    <div class="rows">${Object.entries(by).map(([c, [a, n]]) => `<span>${CONCEPTS[c].name}</span><span class="bar"><i style="width:${100 * a / n}%"></i></span><span>${Math.round(100 * a / n)}%</span>`).join('')}</div>
    <div class="row"><button class="btn go" data-act="start" data-mode="torneo">Otra vez</button><button class="btn" data-act="menu">Menú</button></div></div>`;
}
async function chart() {
  screen = 'chart';
  app.innerHTML = `<div class="page"><h1>Tabla de Nash</h1><p>Resolviendo el equilibrio en tu máquina…</p></div>`;
  const ch = await getChart();
  if (screen !== 'chart') return;
  const body = () => {
    const { role, k } = chartUI, fr = ch[role][k];
    let r = 0;
    for (let i = 0; i < N; i++) r += fr[i] * nCombos(i);
    $('#cs').textContent = num(ch.stacks[k]) + ' bb';
    $('#ct').textContent = `Con ${num(ch.stacks[k])} ciegas ${role === 'push' ? 'se va all-in' : 'se paga el all-in'} con el ${pct(r / 1326, 0)} de las manos.`;
    $('#cg').innerHTML = gridHTML({ freq: fr }, true, role === 'push' ? ch.thrPush : ch.thrCall);
    document.querySelectorAll('.seg .btn').forEach(b => b.classList.toggle('on', b.dataset.role === role));
  };
  app.innerHTML = `<div class="page"><h1>Tabla de Nash</h1>
    <div class="ctl"><div class="seg"><button class="btn" data-act="role" data-role="push">Quien empuja</button><button class="btn" data-act="role" data-role="call">Quien paga</button></div>
      <span>Stack efectivo</span><output id="cs"></output><input type="range" id="ck" min="0" max="${ch.stacks.length - 1}" value="${chartUI.k}" aria-label="Stack efectivo"></div>
    <p id="ct"></p><div id="cg"></div>
    <p>El número de cada casilla es el stack más alto, en ciegas, con el que esa mano sigue siendo all-in o pago. Mano a mano y sin ante. Suited arriba de la diagonal, offsuit abajo.</p>
    <div class="row"><button class="btn" data-act="menu">Menú</button></div></div>`;
  $('#ck').oninput = e => { chartUI.k = +e.target.value; body(); };
  chartUI.redraw = body;
  body();
}

// ---------- Entrada ----------
const ACT = {
  theme(b) { cfg.theme = b.dataset.id; store.set('cfg', cfg); applyTheme(); menu(); },
  picker, chart, chuleta,
  print() { window.print(); },
  menu() { run = null; stopMatch(); menu(); },
  partida, mgo,
  mset(b) { const k = b.dataset.k; setup[k] = k === 'diff' ? b.dataset.v : +b.dataset.v; partida(); },
  toggle(b) { cfg[b.dataset.k] = !cfg[b.dataset.k]; store.set('cfg', cfg); menu(); },
  start(b) {
    const c = b.dataset.concept, d = STEPS[c] ? learned(c) : 0;
    run = { mode: b.dataset.mode, concept: c, level: 0, n: 0, stack: 1500, queue: [], log: [], streak: 0, hits: 0, step: STEPS[c] && d < STEPS[c].length ? d : 0 };
    lesson();
  },
  theory() { if (!$('.overlay')) app.insertAdjacentHTML('beforeend', `<div class="overlay"><div class="panel">${theoryHTML()}<button class="btn go" data-act="closeTheory">Volver a la mano</button></div></div>`); },
  closeTheory() { $('.overlay')?.remove(); },
  deal, next: advance,
  pick(b) { answer(+b.dataset.v); },
  step(b) { const pr = $('#pr'); pr.value = +pr.value + +b.dataset.d; pr.oninput(); },
  submit() { answer(+$('#pr').value); },
  role(b) { chartUI.role = b.dataset.role; chartUI.redraw(); },
};
app.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act](b); });
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if ($('.overlay')) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); ACT.closeTheory(); } return; }
  if (screen !== 'play') { if (e.key === 'Enter' && screen !== 'picker') { e.preventDefault(); $('.go')?.click(); } return; }
  if (run.answered) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); advance(); } return; }
  const inp = run.q.input;
  if (inp.kind === 'choice' && /^[1-9]$/.test(e.key) && +e.key <= inp.options.length) answer(+e.key - 1);
  if (inp.kind === 'percent') {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -5, ArrowUp: 5 }[e.key];
    if (d) { e.preventDefault(); const pr = $('#pr'); pr.value = +pr.value + d * (e.shiftKey ? 5 : 1); pr.oninput(); }
    if (e.key === 'Enter') { e.preventDefault(); ACT.submit(); }
  }
});

// ---------- Arranque ----------
const qs = new URLSearchParams(location.search);
if (qs.get('t')) cfg.theme = qs.get('t');
applyTheme();
const data = await (await fetch('data/preflop.json')).json();
ctx.eq = Float32Array.from(data.eq, x => x / 10000);
ctx.cnt = buildCounts();
ctx.order = strengthOrder(ctx.eq, ctx.cnt);
ctx.pr = new Float32Array(N);
{ let c = 0; for (const id of ctx.order) { ctx.pr[id] = (c + nCombos(id) / 2) / 1326; c += nCombos(id); } }
getChart();
if (qs.has('debug')) window.outs = { srs, nextQuestion, review, recent, MASTER };
const go = qs.get('go');
if (go === 'picker') picker();
else if (go === 'chart') chart();
else if (go === 'chuleta') chuleta();
else if (go && go.startsWith('partida')) { setup = { diff: go.split(':')[1] || 'medium', timed: +qs.has('timed'), guided: +qs.has('guided') }; mgo(); }
else if (go) {
  const [mode, concept] = go.split(':');
  run = { mode, concept, level: +(qs.get('l') || 0), n: 0, stack: 1500, queue: [], log: [], streak: 0, hits: 0, step: +(qs.get('s') || 0) };
  await deal();
  if (qs.has('a')) answer(qs.get('a') === '' ? undefined : +qs.get('a'));
} else menu();
