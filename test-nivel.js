/* =====================================================================
   test-nivel.js · el nivel del rival y el próximo tramo (punto 199)

     node test-nivel.js

   El motor contra cuentas hechas aparte, las conclusiones por regla, los
   «?» y las tres cards armadas con los módulos reales sobre la demo.
   ===================================================================== */
'use strict';
const fs = require('fs');
const vm = require('vm');
const N = require('./js/sgadd-nivel.js');

let ok = 0, mal = 0;
function check(n, c, d) {
  if (c) { ok++; console.log('  ✓ ' + n); }
  else { mal++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + JSON.stringify(d) : '')); }
}
const titulo = (t) => console.log('\n' + t);
const cerca = (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol);
const limpio = (h) => !/NaN|undefined|\[object|Infinity|null/.test(h);
const texto = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

/* La normal acumulada por integración: la cuenta «aparte». */
function phi(z) {
  let s = 0;
  const pasos = 4000, a = -8, h = (z - a) / pasos;
  for (let i = 0; i < pasos; i++) { const x = a + (i + 0.5) * h; s += Math.exp(-x * x / 2); }
  return s * h / Math.sqrt(2 * Math.PI);
}

const modeloDe = (lista, extra) => Object.assign({
  equipos: new Map(lista.map(([c, ortg, drtg, n]) => [c, { ortg: ortg, drtg: drtg, n: n === undefined ? 10 : n }])),
  mu: { pos: 80 }, sigma: 10, hca: 3, hcaClub: new Map([['A', { valor: 5 }]]),
}, extra || {});
const LIGA = [['A', 110, 90], ['B', 105, 95], ['C', 100, 100], ['D', 100, 100], ['E', 95, 105], ['F', 90, 110, 3]];

titulo('1 · El motor contra cuentas hechas aparte');
{
  const m = modeloDe(LIGA);
  const niv = N.nivel(m);
  /* 80 posesiones × (110−90)/100 = 16; la media de la liga es 0. */
  check('el nivel en puntos, centrado en la liga', ['A', 'B', 'C', 'D', 'E', 'F'].map(c => Math.round(niv.valor.get(c))).join() === '16,8,0,0,-8,-16');
  check('el puesto, con el empate cortado por clave', niv.orden.join() === 'A,B,C,D,E,F' && niv.puesto.get('C') === 3 && niv.puesto.get('D') === 4 && niv.n === 6);
  const otro = N.nivel(modeloDe(LIGA.slice().reverse()));
  check('el orden de carga no cambia nada', otro.orden.join() === niv.orden.join() && cerca(otro.valor.get('A'), niv.valor.get('A')));
  /* De local contra B: margen esperado del medio = 3 − 8 = −5. σ·√2 como en el Simulador. */
  const p = (margen) => phi(margen / 10);
  check('dificultad de local', cerca(N.dificultad(m, niv, 'B', true), 1 - p(3 - 8), 1e-3), N.dificultad(m, niv, 'B', true));
  check('de visitante pesa la localía del club rival', cerca(N.dificultad(m, niv, 'A', false), 1 - p(-5 - 16), 1e-3));
  check('sin localía propia, la de la liga', cerca(N.dificultad(m, niv, 'B', false), 1 - p(-3 - 8), 1e-3));
  check('rival sin nivel: null', N.dificultad(m, niv, 'Z', true) === null);
  check('sin modelo, sin sigma o liga chica: no hay nivel', N.nivel(null) === null && N.nivel(modeloDe(LIGA, { sigma: 0 })) === null
    && N.nivel(modeloDe(LIGA.slice(0, 5))) === null);

  const juegos = [
    { clave: 'C', rival: 'A', local: true, margen: -10 }, { clave: 'C', rival: 'B', local: false, margen: 3 },
    { clave: 'C', rival: 'E', local: true, margen: 9 }, { clave: 'C', rival: null, local: true, margen: 1 },
    { clave: 'A', rival: 'C', local: false, margen: 10 }, { clave: 'A', rival: 'B', local: true, margen: 2 },
  ];
  const j = N.calendarioJugado(juegos, m, niv);
  const esperado = ((1 - p(3 - 16)) + (1 - p(-3 - 8)) + (1 - p(3 + 8))) / 3;
  check('calendario jugado: la media de lo que tiene rival', cerca(j.get('C').media, esperado, 1e-3) && j.get('C').n === 3 && j.get('C').total === 4);
  const mejor = N.contraMejores(juegos, niv, 'C');
  check('contra el tercio de arriba', mejor.g === 1 && mejor.p === 1 && mejor.texto === 'los 2 de mejor nivel', mejor);
  const propio = N.contraMejores(juegos, niv, 'A');
  check('si está en el tercio, no se cuenta a sí mismo', propio.g === 1 && propio.p === 0 && propio.texto === 'los otros 1 de mejor nivel', propio);

  const partidos = [
    { fecha: '2026-03-20', localClave: 'C', visitanteClave: 'A', jugado: false },
    { fecha: '2026-03-10', localClave: 'B', visitanteClave: 'C', jugado: false },
    { fecha: '2026-03-01', localClave: 'C', visitanteClave: 'D', jugado: true },
    { fecha: '2026-03-27', localClave: 'C', visitanteClave: 'Z', jugado: false },
  ];
  const pend = N.calendarioPendiente(partidos, '2026-03-05', m, niv);
  check('lo pendiente: sin lo jugado, y el rival desconocido no suma', pend.get('C').total === 3 && pend.get('C').n === 2
    && cerca(pend.get('C').media, ((1 - p(3 - 16)) + (1 - p(-3 - 8))) / 2, 1e-3));
  check('el tramo toma los primeros por fecha', cerca(N.calendarioPendiente(partidos, '2026-03-05', m, niv, 1).get('C').media, 1 - p(-3 - 8), 1e-3));
  check('con pocos equipos con calendario no hay puesto', N.ranking(pend, niv.n) === null);
  const mapa = (k, n, total) => new Map(['A', 'B', 'C', 'D', 'E', 'F'].slice(0, k).map((c, i) => [c, { media: i / 10, n: n, total: total }]));
  check('con 6 y cobertura hay puesto: 1.º el más difícil', N.ranking(mapa(6, 3, 4), 6).puesto.get('F') === 1);
  check('un equipo con menos de 3 de cada 4 partidos no entra', N.ranking(mapa(6, 2, 4), 6) === null);
  check('menos de 3 de cada 4 equipos de la liga: sin puesto', N.ranking(mapa(6, 4, 4), 9) === null);
  check('tercios', [1, 6, 7, 11, 12, 17].map(x => N.tercio(x, 17)).join() === '0,0,1,1,1,2');
  check('ordinales desde el extremo más cercano', N.extremo(1, 17).suelto === 'El más difícil' && N.extremo(2, 17).corto === 'el 2.º más difícil'
    && N.extremo(15, 17).largo === 'el 3.º calendario más accesible' && N.extremo(17, 17).corto === 'el más accesible' && N.extremo(9, 17).suelto === 'Intermedio');
  check('rival directo: partidos de distancia', N.distancia({ pg: 6, pp: 6 }, { pg: 7, pp: 5 }) === 1 && N.distancia({ pg: 6, pp: 6 }, { pg: 6, pp: 5 }) === 0.5);
}

titulo('2 · El orden de las sedes, para todas las secuencias');
{
  const todas = [];
  for (let n = 1; n <= 4; n++) for (let b = 0; b < (1 << n); b++) todas.push(Array.from({ length: n }, (_, i) => !!(b & (1 << i))));
  const frases = todas.map(N.fraseOrden);
  check('las 30 secuencias tienen frase, distinta y sin huecos', todas.length === 30 && new Set(frases).size === 28 && frases.every(f => f && limpio(f)), frases);
  const f = (s) => N.fraseOrden(s.split('').map(c => c === 'L'));
  check('los casos que se leen', f('LLVV') === 'Primero dos de local y después dos afuera' && f('LLLL') === 'Los cuatro de local'
    && f('VVVV') === 'Gira: cuatro seguidos afuera' && f('VV') === 'Los dos afuera' && f('LVLV') === 'Vas alternando y arrancás de local'
    && f('LVVL') === 'Primero uno de local, después dos afuera y cerrás con uno de local' && f('V') === 'Es de visitante');
  check('sin partidos, sin frase', N.fraseOrden([]) === '' && N.conclusionProximos({ filas: [] }) === null);
}

titulo('3 · La conclusión de los próximos');
{
  const fila = (rival, local, dif) => ({ rival: rival, local: local, dif: dif });
  const c = N.conclusionProximos({ filas: [fila('A', true, 0.2), fila('B', true, 0.3), fila('C', false, 0.6), fila('D', false, 0.7)], tramo: 1, esperado: { g: 2, p: 2 } });
  check('«los de local» solo si son los accesibles', c.fuerte === 'Tramo intermedio. Primero dos de local y después dos afuera.'
    && c.resto === 'Lo esperable es 2-2: los de local son los que hay que ganar.', c);
  const d = N.conclusionProximos({ filas: [fila('A', true, 0.8), fila('B', false, 0.2), fila('C', true, 0.3), fila('D', false, 0.7)], tramo: 0, esperado: { g: 2, p: 2 } });
  check('si no, se nombran los más accesibles', d.resto === 'Lo esperable es 2-2. Los más accesibles: B y C.', d);
  const e = N.conclusionProximos({ filas: [fila('A', true, 0.8), fila('B', false, 0.6)], tramo: 0, esperado: { g: 0, p: 2 } });
  check('sin ninguno accesible, el menos exigente', e.resto === 'Lo esperable es 0-2. El menos exigente: B.', e);
  const u = N.conclusionProximos({ filas: [fila('A', false, 0.6)], tramo: 0, prob: 0.53 });
  check('un solo partido: en singular y sin récord', u.fuerte === 'Partido difícil. Es de visitante.' && u.resto === 'Ganarías 53 de cada 100.', u);
  check('un solo partido sin Plan Oro: sin probabilidad', N.conclusionProximos({ filas: [fila('A', false, 0.6)], tramo: 0 }).resto === '');
  const pase = N.conclusionProximos({ filas: [fila('A', true, null), fila('B', false, null)], tramo: null });
  check('sin nivel: solo el orden', pase.fuerte === 'Primero uno de local y después uno afuera.' && pase.resto === '', pase);
  check('sin tramo no se dice «tramo»', !/Tramo/.test(N.conclusionProximos({ filas: [fila('A', true, 0.2), fila('B', true, 0.3)], tramo: null, esperado: { g: 2, p: 0 } }).fuerte));
}

titulo('4 · La conclusión del calendario y la del rival');
{
  const c = N.conclusionCalendario({ sos: { puesto: 15, de: 17 }, res: { puesto: 2, de: 17 }, record: '6-6', quedan: 20 });
  check('el ejemplo del boceto', c.fuerte === 'Lo más difícil viene ahora.' && c.resto === 'El 6-6 llegó con el 3.º calendario más accesible de 17; lo que queda es el 2.º más difícil de 17.', c);
  check('al revés', N.conclusionCalendario({ sos: { puesto: 2, de: 17 }, res: { puesto: 15, de: 17 }, record: '6-6', quedan: 3 }).fuerte === 'Lo más difícil ya pasó.');
  check('dos puestos pegados a un corte de tercio no son un cambio', N.conclusionCalendario({ sos: { puesto: 7, de: 17 }, res: { puesto: 6, de: 17 }, quedan: 3 }).fuerte === 'Sigue un calendario exigente.');
  const s = N.conclusionCalendario({ sos: { puesto: 2, de: 17 }, res: null, record: '6-6', quedan: 0 });
  check('sin nada por jugar', s.fuerte === 'No quedan partidos publicados en esta fase.', s);
  check('fixture incompleto: se dice por qué', /faltan partidos/.test(N.conclusionCalendario({ sos: { puesto: 2, de: 17 }, res: null, quedan: 5 }).resto));
  check('sin nada', N.conclusionCalendario({ sos: null, res: null, quedan: 0 }).fuerte === 'Todavía no se puede ordenar el calendario.');

  const r = (tabla, nivel, forma, prov) => N.conclusionRival({ tabla: tabla, nivel: nivel, de: 17, forma: forma, provisorio: !!prov });
  check('mejor de lo que dice la tabla', r(10, 7).posicion === 'Es mejor de lo que dice la tabla.');
  check('la tabla lo infla', r(3, 6).posicion === 'La tabla lo muestra mejor de lo que juega.');
  check('dice la verdad', r(9, 10).posicion === 'La tabla dice la verdad.');
  check('sin tabla, el puesto de nivel', r(null, 4).posicion === 'Por nivel es el 4.º de 17.');
  check('provisorio manda', /pocos partidos/.test(r(10, 2, null, true).posicion));
  check('la forma', r(1, 1, { id: 'estable' }).forma === 'Llega en su nivel habitual.' && r(1, 1, { id: 'alza', fuerte: true }).forma === 'Llega en alza clara.'
    && r(1, 1, { id: 'caida' }).forma === 'Llega en caída.' && r(1, 1, null).forma === '');

  const base = { nombres: { rival: 'EL RIVAL', nuestro: 'LOS OTROS', propio: true }, nivelRival: 0, nivelNuestro: 0.5, nuestroLocal: true,
    prob: { neutral: 0.53, partido: 0.61 }, su: { ganados: 4, perdidos: 1 }, otro: { ganados: 2, perdidos: 5 }, mejores: { g: 3, p: 2, de: 6, texto: 'los 6 de mejor nivel' } };
  const p = N.paraPrepararlo(base);
  check('tres renglones como el boceto', p.length === 3 && p[0].fuerte === 'Es un par tuyo.' && p[0].resto === 'En cancha neutral ganarías 53 de cada 100; de local, 61.'
    && p[1].fuerte === 'Afuera va 4-1' && /^, mejor que en su casa \(2-5\)\. Son pocos partidos/.test(p[1].resto)
    && p[2].fuerte === 'Contra los 6 de mejor nivel va 3-2.' && p[2].resto === 'Les compite a los mejores.', p);
  const ajeno = N.paraPrepararlo(Object.assign({}, base, { nombres: { rival: 'EL RIVAL', nuestro: 'LOS OTROS', propio: false }, nivelRival: 9 }));
  check('sin equipo propio, con los nombres', ajeno[0].fuerte === 'EL RIVAL está un escalón arriba de LOS OTROS.' && /LOS OTROS ganaría 53/.test(ajeno[0].resto)
    && !/tuyo|ganarías/.test(ajeno[0].fuerte + ajeno[0].resto), ajeno[0]);
  const sin = N.paraPrepararlo(Object.assign({}, base, { prob: null, su: { ganados: 0, perdidos: 0 }, mejores: { g: 0, p: 0, de: 6, texto: 'los 6 de mejor nivel' }, nivelRival: -9 }));
  check('sin Plan Oro ni probabilidad; lo que no jugó se dice', sin[0].fuerte === 'Está un escalón abajo tuyo.' && sin[0].resto === ''
    && sin[1].fuerte === 'Todavía no jugó afuera.' && sin[2].fuerte === 'Todavía no jugó contra los 6 de mejor nivel.', sin);
}

titulo('5 · La escalera y los «?»');
{
  const h = N.escaleraHtml([1, 2, 3], [{ v: 2, nombre: '<img src=x onerror=1>', clase: 'yo' }], 'Menor', 'Mayor', 'Nivel: "x" <b>');
  check('escapa nombre y aria', !/<img src=x|<b>"/.test(h) && /&lt;img/.test(h) && /role="img" aria-label="Nivel: &quot;x&quot; &lt;b&gt;"/.test(h));
  check('todos en el mismo lugar no dividen por cero', limpio(N.escaleraHtml([4, 4], [{ v: 4, nombre: 'A' }], 'a', 'b', 'c')));
  check('sin valores no hay escalera', N.escaleraHtml([], [], 'a', 'b', 'c') === '');
  const voz = /modelo|desv[ií]o|muestra|ruido|sigma|percentil|!/i;
  check('los «?»: título corto, explicación y sin jerga', Object.keys(N.AYUDA).every(k => N.AYUDA[k].t.split(' ').length <= 6 && N.AYUDA[k].d.length > 30 && !voz.test(N.AYUDA[k].d)),
    Object.keys(N.AYUDA).filter(k => voz.test(N.AYUDA[k].d)));
  check('el motor no toca el documento', !/\bdocument\./.test(fs.readFileSync('./js/sgadd-nivel.js', 'utf8')));
}

titulo('6 · 300 ligas al azar');
{
  let seed = 7;
  const azar = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let fallas = 0;
  for (let i = 0; i < 300; i++) {
    const k = 6 + Math.floor(azar() * 14);
    const claves = Array.from({ length: k }, (_, j) => 'E' + j);
    const m = modeloDe(claves.map(c => [c, 80 + azar() * 40, 80 + azar() * 40, 1 + Math.floor(azar() * 20)]));
    const niv = N.nivel(m);
    const juegos = [], partidos = [];
    for (let j = 0; j < k * 6; j++) {
      const a = claves[Math.floor(azar() * k)], b = claves[(claves.indexOf(a) + 1 + Math.floor(azar() * (k - 1))) % k];
      if (azar() < 0.5) { juegos.push({ clave: a, rival: b, local: true, margen: azar() < 0.5 ? -4 : 4 }); juegos.push({ clave: b, rival: a, local: false, margen: -4 }); }
      else partidos.push({ fecha: '2026-04-' + String(1 + (j % 28)).padStart(2, '0'), localClave: a, visitanteClave: b, jugado: false });
    }
    const yo = claves[Math.floor(azar() * k)];
    const sos = N.ranking(N.calendarioJugado(juegos, m, niv), niv.n);
    const res = N.ranking(N.calendarioPendiente(partidos, '2026-04-01', m, niv), niv.n);
    const de = (r) => r && r.puesto.has(yo) ? { puesto: r.puesto.get(yo), de: r.n } : null;
    const c = N.conclusionCalendario({ sos: de(sos), res: de(res), record: '3-3', quedan: 5 });
    const t = c.fuerte + ' ' + c.resto;
    const a = de(sos), b = de(res);
    /* La conclusión no puede contradecir los puestos. */
    if (/viene ahora/.test(t) && !(b.puesto / b.de < a.puesto / a.de)) fallas++;
    if (/ya pasó/.test(t) && !(b.puesto / b.de > a.puesto / a.de)) fallas++;
    const rc = N.conclusionRival({ tabla: 1 + Math.floor(azar() * k), nivel: niv.puesto.get(yo), de: niv.n, forma: null });
    const pm = N.contraMejores(juegos, niv, yo);
    if (!limpio(t + rc.posicion + pm.texto + N.extremo(niv.puesto.get(yo), niv.n).largo) || pm.g + pm.p > juegos.length) fallas++;
    if (Array.from(niv.valor.values()).some(v => !isFinite(v))) fallas++;
  }
  check('sin NaN, sin undefined y sin contradecir el puesto', fallas === 0, fallas);
}

/* ===================================================================== */
/* Las cards, con los módulos reales en un contexto sobre la demo. */
const ctx = vm.createContext({ console: console, setTimeout: () => 0, clearTimeout: () => {}, window: { location: { hash: '' } } });
['sgadd-core', 'sgadd-config', 'sgadd-escalones', 'sgadd-auth', 'sgadd-ui', 'sgadd-muestra', 'sgadd-clasificacion', 'sgadd-estados', 'sgadd-fixture', 'sgadd-rendimiento', 'sgadd-conclusiones',
  'sgadd-4factores', 'sgadd-forma', 'sgadd-unidades', 'sgadd-nivel', 'sgadd-scouting', 'sgadd-demo', 'sgadd-resumen', 'sgadd-box', 'sgadd-boxui', 'sgadd-resumenui', 'sgadd-equipos']
  .forEach((n) => vm.runInContext(fs.readFileSync('./js/' + n + '.js', 'utf8'), ctx, { filename: n }));
const en = (codigo) => vm.runInContext(codigo, ctx);
ctx.escapeHtml = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
ctx.escapeAttr = ctx.escapeHtml;
ctx.CRUDO = fs.readFileSync('./demo/datos-demo.json', 'utf8');
en(`
  var H = (function (r) { return r.hojas || r; })(SGADD_DEMO.rehidratar(JSON.parse(CRUDO)));
  var T = SGADD.tramoPorDefecto(SGADD.combinacionesTorneoFase(H));
  var IDX = SGADD.construirIndice(H, { fase: T.fase, torneo: T.torneo });
  var EQ = IDX.lista().slice().sort(function (a, b) { return b.partidos.length - a.partidos.length; })[0];
  var POST = false;
  var SGADD_APP = { estado: { hojas: H, idx: IDX, planillaId: 'x', torneo: T.torneo, fase: T.fase, tramoIndice: T },
    planillaActual: function () { return { id: 'x', label: 'Muestra' }; }, enLlave: function () { return false; },
    enPostemporada: function () { return POST; }, idxTemporada: function () { return { idx: IDX }; } };
  var SGADD_BUZON = { estadoDe: function () { return null; }, enPlan: function () { return true; } };
  var LOGOS = { getUrl: function () { return null; }, iniciales: function () { return ''; } };
  var OTROS = IDX.lista().filter(function (e) { return e.clave !== EQ.clave && e.partidos.length >= 3; });
  var RIVALES = OTROS.slice(0, 4);
  var partido = function (i, a, b) { return { fecha: '2099-0' + (1 + Math.floor(i / 28)) + '-' + String(1 + i % 28).padStart(2, '0'), jugado: false,
    localClave: a.clave, visitanteClave: b.clave, local: a.nombre, visitante: b.nombre }; };
  var TODOS = [], MIOS = [];
  var armar = function () {
    TODOS = []; MIOS = [];
    RIVALES.forEach(function (r, i) {
      var casa = i < 2;
      var p = casa ? partido(i, EQ, r) : partido(i, r, EQ);
      TODOS.push(p);
      MIOS.push(Object.assign({}, p, { esLocal: casa, rival: r.nombre, rivalClave: r.clave }));
    });
    var L = IDX.lista();
    L.forEach(function (a, i) { for (var k = 1; k <= 4; k++) { var b = L[(i + k) % L.length]; if (a !== EQ && b !== EQ) TODOS.push(partido(8 + i + k, a, b)); } });
  };
  armar();
  SGADD_FIXTURE.agendaDeEquipo = function () { return { hoy: '2098-12-30', mios: MIOS, partidos: TODOS }; };
`);
const sesion = (plan) => en(plan
  ? 'SGADD_AUTH.establecerSesion({ email: "dt@club.invalid", plan: "' + plan + '", equipoAsignado: EQ.clave })'
  : 'SGADD_AUTH.establecerSesion(null)');
const vista = () => en('SGADD_RESUMENUI.html(IDX, EQ)');
const card = (h, id) => (h.match(new RegExp('data-rsm="' + id + '"[\\s\\S]*?</section>')) || [''])[0];
const scout = (rivalJs) => en(`(function () { var r = ${rivalJs || 'RIVALES[0]'};
  return scoutBloqueRival(SGADD_SCOUT.informePrePartido(IDX, EQ.clave, r.clave, { claveRival: r.clave })); })()`);

titulo('7 · Resumen: las dos cards');
let puestoResumen;
{
  sesion('ORO');
  const h = vista();
  const prox = card(h, 'proximos'), cal = card(h, 'calendario');
  check('Próximos: conclusión antes que los números', prox.indexOf('nv-concl') !== -1 && prox.indexOf('nv-concl') < prox.indexOf('rsm-rec'), prox.slice(0, 200));
  check('y dice el tramo y el orden de las sedes', /Tramo (difícil|intermedio|accesible)\. Primero dos de local y después dos afuera\./.test(prox), texto(prox).slice(0, 200));
  check('cuatro filas con barra, probabilidad y un solo «más exigente»', (prox.match(/class="nv-barra" role="img"/g) || []).length === 4
    && (prox.match(/<b>\d+%<\/b>/g) || []).length === 4 && (prox.match(/>El más exigente<\/span>/g) || []).length === 1);
  check('Calendario: conclusión, dos escaleras y los datos', /nv-concl/.test(cal) && (cal.match(/nv-esc-l/g) || []).length === 2
    && /Lo que ya jugaste · \d+ partidos/.test(cal) && /Lo que te queda · 4 partidos/.test(cal) && /de mejor nivel/.test(cal) && /en nivel/.test(cal), texto(cal));
  check('las dos con su «?»', /card-ayuda/.test(prox) && /card-ayuda/.test(cal));
  check('sin NaN ni undefined', limpio(texto(prox + cal)), texto(prox + cal));
  puestoResumen = (/<b>(\d+\.º de \d+)<\/b><span>en nivel/.exec(cal) || [])[1];
  check('el puesto en nivel es el del motor', !!puestoResumen && puestoResumen === en('(function () { var d = SGADD_NIVEL.de(IDX); return d.niv.puesto.get(EQ.clave) + ".º de " + d.niv.n; })()'));

  const difs = () => (card(vista(), 'proximos').match(/nv-barra"[^>]*>(<i[^>]*>)?/g) || []).join();
  const antes = difs(), calAntes = card(vista(), 'calendario');
  en('var P = IDX.liga.jugadoresPorEquipo.get(EQ.clave).slice().sort(function (a, b) { return SGADD.num(b["MIN"]) - SGADD.num(a["MIN"]); }); SGADD_RESUMENUI.juega(P[0]["NOMBRES"], false); SGADD_RESUMENUI.juega(P[1]["NOMBRES"], false)');
  check('el escenario de bajas no mueve dificultad ni calendario', en('SGADD_RESUMENUI.estado.overrides.size') === 2 && difs() === antes && card(vista(), 'calendario') === calAntes);
  en('SGADD_RESUMENUI.restablecer()');

  sesion('PLATA');
  const p = card(vista(), 'proximos');
  check('sin Plan Oro: dificultad sí, probabilidad no', /nv-barra/.test(p) && !/<b>\d+%<\/b>|Ganarías|>Ganar</.test(p) && !/\d+ de cada 100/.test(texto(p)));
  check('y el «?» no ofrece «Ganar»', !/&quot;t&quot;:&quot;Ganar&quot;/.test(p));

  sesion('ORO');
  en('var SGADD_CORTESIA = { activa: function () { return true; } }');
  const q = vista();
  check('con pase: el orden, sin nivel, dificultad ni proyección', /Primero dos de local/.test(q) && !/nv-barra|nv-tag|Tramo |de mejor nivel|data-rsm="calendario"/.test(q));
  en('SGADD_CORTESIA = undefined; POST = true');
  const el = vista();
  check('en eliminación no hay calendario de liga ni «tramo»', !/data-rsm="calendario"|Tramo |Rival directo/.test(el) && /data-rsm="proximos"/.test(el));
  en('POST = false');

  en('RIVALES = OTROS.slice(0, 2); armar()');
  check('con dos partidos, el título y el texto lo dicen', />Próximos 2</.test(vista()) && /Primero uno de local|Los dos de local/.test(card(vista(), 'proximos')));
  en('RIVALES = []; armar()');
  const vacio = vista();
  check('sin próximos: se dice, y el calendario no inventa lo que queda', /Sin próximos partidos publicados/.test(vacio) && /No quedan partidos publicados/.test(card(vacio, 'calendario')) && limpio(texto(card(vacio, 'calendario'))));
  en('RIVALES = OTROS.slice(0, 4); armar()');
  const informe = en('SGADD_RESUMENUI.informe(IDX, EQ)');
  check('el informe a elección suma el calendario', /data-subcard="equipo\.resumen\.calendario"/.test(informe));
  check('y el catálogo del modal lo nombra', require('./js/sgadd-informe.js').estructura().some(s => s.subs.some(x => x.id === 'equipo.resumen.calendario')));
  const R = require('./js/sgadd-resumen.js');
  const viejo = R.normalizarTablero(JSON.stringify({ v: 1, orden: [{ id: 'forma', ancho: 5 }], propios: ['forma', 'proximos'] }));
  check('a un tablero propio se le ofrece como nuevo, no se le mete', R.widgetsNuevos(viejo).indexOf('calendario') !== -1 && viejo.orden.length === 1);
}

titulo('8 · Scouting: «A quién te enfrentás»');
{
  en('SGADD.CATALOGO.patronEquipoPropio = new RegExp("^" + EQ.clave.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&") + "$")');
  sesion('ORO');
  const h = scout();
  check('la card con conclusión, cuatro datos, escalera y para prepararlo', /data-bloque="rival"/.test(h) && /nv-concl-g/.test(h) && (h.match(/class="nv-dato"/g) || []).length === 4
    && /nv-dos/.test(h) && /Para prepararlo/.test(h) && /card-ayuda/.test(h), texto(h));
  check('sin NaN ni undefined', limpio(texto(h)), texto(h));
  check('con Plan Oro, la probabilidad', /En cancha neutral ganarías \d+ de cada 100; de local, \d+\./.test(texto(h)), texto(h));
  const nivelScout = (/<span>Nivel<\/span><b>(\d+\.º de \d+)/.exec(h) || [])[1];
  const cal = (() => { en('SGADD_RESUMENUI.estado.ambito = null'); return card(en('SGADD_RESUMENUI.html(IDX, RIVALES[0])'), 'calendario'); })();
  check('Resumen y Scouting dan el mismo nivel al mismo equipo', !!nivelScout && cal.indexOf('<b>' + nivelScout + '</b><span>en nivel') !== -1, [nivelScout, texto(cal)]);
  check('la forma se calcula diferida y ese texto no se imprime', /data-forma-vacia><span>Forma<\/span><b>calculando…/.test(h) || !/calculando/.test(h), texto(h));
  const alReves = en('(function () { var r = RIVALES[0]; return scoutBloqueRival(SGADD_SCOUT.informePrePartido(IDX, EQ.clave, r.clave, { claveRival: EQ.clave })); })()');
  check('con el objetivo puesto en el propio, la card sigue hablando del rival', alReves.indexOf(en('RIVALES[0].nombre')) !== -1 && /tuyo/.test(texto(alReves)), texto(alReves));
  const ajeno = en('scoutBloqueRival(SGADD_SCOUT.informePrePartido(IDX, RIVALES[0].clave, RIVALES[1].clave, {}))');
  check('en un cruce ajeno, con los nombres y sin «vos»', !/tuyo|ganarías|vos/.test(texto(ajeno)) && limpio(texto(ajeno)), texto(ajeno));
  sesion('PLATA');
  const p = scout();
  check('sin Plan Oro, sin probabilidad', /Para prepararlo/.test(p) && !/de cada 100|Cancha neutral/.test(p));
  sesion('ORO');
  const otra = en('(function () { var inf = SGADD_SCOUT.informePrePartido(IDX, EQ.clave, RIVALES[0].clave, {}); var X = { clave: "DE OTRA ZONA", nombre: "<img src=x>" }; inf.visitante = Object.assign({}, inf.visitante, X); inf.claveRival = X.clave; SCOUT_EXT.datos[X.clave] = { estado: "ok" }; var h = scoutBloqueRival(inf); delete SCOUT_EXT.datos[X.clave]; return h; })()');
  check('rival de otra zona: una línea, sin números', /juega en otra zona/.test(otra) && !/nv-dato|nv-esc|\d+\.º/.test(otra), texto(otra));
  check('y el nombre va escapado', !/<img src=x>/.test(otra) && /&lt;img src=x&gt;/.test(otra));
  en('var SGADD_CORTESIA = { activa: function () { return true; } }');
  check('con pase de cortesía no hay card', scout() === '');
  en('SGADD_CORTESIA = undefined');
  const src = fs.readFileSync('./js/sgadd-scouting.js', 'utf8');
  check('va después del encabezado y está en el modal', /scoutBloqueEncabezado\(inf\)\}\s*\$\{scoutBloqueRival\(inf\)\}/.test(src) && /id: 'rival', label: 'A quién te enfrentás'/.test(src) && /rival: true/.test(src));
}

titulo('9 · Cableado');
{
  const html = fs.readFileSync('./index.html', 'utf8');
  check('el motor se carga antes del Scouting y del Resumen', html.indexOf('js/sgadd-nivel.js') > 0 && html.indexOf('js/sgadd-nivel.js') < html.indexOf('js/sgadd-scouting.js'));
  check('el papel del Scouting pinta la card en negro', /html\.modo-scout-print #scoutInforme \.nv-concl b/.test(html));
  check('el Glosario explica nivel y dificultad', /metodologiaNivel\(\)\}/.test(fs.readFileSync('./js/sgadd-glosarioui.js', 'utf8')));
}

console.log('\n' + (mal ? '✗ HAY FALLAS' : '✓ TODO OK') + '   ' + ok + ' pasaron, ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
