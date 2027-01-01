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
  /* La vara de C: cada uno de los otros cinco, de local y de visitante. */
  const varaC = [['A', 16], ['B', 8], ['D', 0], ['E', -8], ['F', -16]].reduce((a, x) => a + (1 - p(3 - x[1])) + (1 - p((x[0] === 'A' ? -5 : -3) - x[1])), 0) / 10;
  check('la vara propia: una vez contra cada otro, en cada cancha', cerca(N.basePropia(m, niv, 'C'), varaC, 1e-3));
  check('calendario jugado: lo que se aparta de la vara', cerca(j.get('C').media, esperado - varaC, 1e-3) && j.get('C').n === 3 && j.get('C').total === 4);
  const mejor = N.contraMejores(juegos, niv, 'C');
  check('contra el tercio de arriba', mejor.g === 1 && mejor.p === 1 && mejor.texto === 'los 2 de mejor nivel', mejor);
  const propio = N.contraMejores(juegos, niv, 'A');
  check('si está en el tercio, no se cuenta a sí mismo', propio.g === 1 && propio.p === 0 && propio.texto === 'el otro de mejor nivel', propio);

  const partidos = [
    { fecha: '2026-03-20', localClave: 'C', visitanteClave: 'A', jugado: false },
    { fecha: '2026-03-10', localClave: 'B', visitanteClave: 'C', jugado: false },
    { fecha: '2026-03-01', localClave: 'C', visitanteClave: 'D', jugado: true },
    { fecha: '2026-03-27', localClave: 'C', visitanteClave: 'Z', jugado: false },
  ];
  const pend = N.calendarioPendiente(partidos, '2026-03-05', m, niv);
  check('lo pendiente: sin lo jugado, y el rival desconocido no suma', pend.get('C').total === 3 && pend.get('C').n === 2
    && cerca(pend.get('C').media, ((1 - p(3 - 16)) + (1 - p(-3 - 8))) / 2 - varaC, 1e-3));
  check('el tramo toma los primeros por fecha', cerca(N.calendarioPendiente(partidos, '2026-03-05', m, niv, 1).get('C').media, 1 - p(-3 - 8) - varaC, 1e-3));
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
    && c.resto === 'Los de local son los que hay que ganar.', c);
  const d = N.conclusionProximos({ filas: [fila('A', true, 0.8), fila('B', false, 0.2), fila('C', true, 0.3), fila('D', false, 0.7)], tramo: 0, esperado: { g: 2, p: 2 } });
  check('si no, se nombran los más accesibles', d.resto === 'Los más accesibles: B y C.', d);
  const e = N.conclusionProximos({ filas: [fila('A', true, 0.8), fila('B', false, 0.6)], tramo: 0, esperado: { g: 0, p: 2 } });
  check('sin ninguno accesible, el menos exigente', e.resto === 'El menos exigente: B.', e);
  const u = N.conclusionProximos({ filas: [fila('A', false, 0.6)], tramo: 0, prob: 0.53 });
  check('un solo partido: en singular y sin récord', u.fuerte === 'Es de visitante.' && u.resto === 'Ganarías 53 de cada 100.', u);
  check('un solo partido sin Plan Oro: sin probabilidad', N.conclusionProximos({ filas: [fila('A', false, 0.6)], tramo: 0 }).resto === '');
  const pase = N.conclusionProximos({ filas: [fila('A', true, null), fila('B', false, null)], tramo: null });
  check('sin nivel: solo el orden', pase.fuerte === 'Primero uno de local y después uno afuera.' && pase.resto === '', pase);
  check('sin tramo no se dice «tramo»', !/Tramo/.test(N.conclusionProximos({ filas: [fila('A', true, 0.2), fila('B', true, 0.3)], tramo: null, esperado: { g: 2, p: 0 } }).fuerte));
}

titulo('4 · La conclusión del calendario y la del rival');
{
  const c = N.conclusionCalendario({ sos: { puesto: 15, de: 17 }, res: { puesto: 2, de: 17 }, record: '6-6', quedan: 20 });
  check('el ejemplo del boceto', c.fuerte === 'Lo más difícil viene ahora.' && c.resto === 'El 6-6 llegó con el 3.º calendario más accesible; lo que queda es el 2.º más difícil, de 17.', c);
  check('al revés', N.conclusionCalendario({ sos: { puesto: 2, de: 17 }, res: { puesto: 15, de: 17 }, record: '6-6', quedan: 3 }).fuerte === 'Lo más difícil ya pasó.');
  check('dos puestos pegados a un corte de tercio no son un cambio', N.conclusionCalendario({ sos: { puesto: 7, de: 17 }, res: { puesto: 6, de: 17 }, quedan: 3 }).fuerte === 'Sigue un calendario exigente.');
  const s = N.conclusionCalendario({ sos: { puesto: 2, de: 17 }, res: null, record: '6-6', quedan: 0 });
  check('sin nada por jugar', s.fuerte === 'No quedan partidos publicados en esta fase.', s);
  /* El motivo de no ordenar lo que queda lo dice la card, que lo conoce. */
  const inc = N.conclusionCalendario({ sos: { puesto: 2, de: 17 }, res: null, quedan: 5 });
  check('fixture incompleto: solo habla de lo jugado', inc.fuerte === 'Así fue lo que ya jugaste.' && inc.resto === 'Fue el 2.º calendario más difícil de 17.', inc);
  check('sin nada', N.conclusionCalendario({ sos: null, res: null, quedan: 0 }).fuerte === 'Todavía no se puede ordenar el calendario.');

  const r = (tabla, nivel, forma, prov) => N.conclusionRival({ tabla: tabla, nivel: nivel, de: 17, forma: forma, provisorio: !!prov });
  check('mejor de lo que dice la tabla', r(10, 7).posicion === 'Juega mejor de lo que muestra su puesto.' && r(10, 7).aviso === 'Es una señal, no una garantía.');
  check('la tabla lo infla', r(3, 6).posicion === 'Juega peor de lo que muestra su puesto.' && r(3, 6).aviso === 'Es una señal, no una garantía.');
  check('si coincide, o son pocos partidos, o no hay tabla: sin «señal»', [r(9, 10), r(10, 2, null, true), r(null, 4)].every(x => x.aviso === '' && !/señal/.test(x.posicion + x.forma)));
  check('la forma no repite la señal', !/señal/.test(r(10, 7, { id: 'alza' }).forma));
  check('el puesto coincide', r(9, 10).posicion === 'Su puesto coincide con su nivel.');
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
  check('los «?»: título de una a tres palabras, explicación y sin jerga', Object.keys(N.AYUDA).every(k => N.AYUDA[k].t.split(' ').length <= 3 && N.AYUDA[k].d.length > 30 && !voz.test(N.AYUDA[k].d)),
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
    /* Los próximos contra sus números. */
    const nf = 1 + Math.floor(azar() * 4);
    const filas = Array.from({ length: nf }, () => ({ rival: claves[Math.floor(azar() * k)], local: azar() < 0.5, dif: azar() < 0.1 ? null : azar() }));
    const g = Math.floor(azar() * (nf + 1));
    const cp = N.conclusionProximos({ filas: filas, tramo: Math.floor(azar() * 3), esperado: { g: g, p: nf - g } });
    const casa = filas.filter(f => f.local), fuera = filas.filter(f => !f.local);
    if (/Lo esperable|\d-\d/.test(cp.fuerte + cp.resto) || (nf === 1 && /Tramo|Partido /.test(cp.fuerte))) fallas++;
    if (/los que hay que ganar|el que hay que ganar/.test(cp.resto) && !(g === casa.length && filas.every(f => f.dif !== null)
      && casa.every(a => a.dif < 0.5 && fuera.every(b => a.dif < b.dif)))) fallas++;
    const nombrados = /accesibles?: (.+)\.$/.exec(cp.resto);
    if (nombrados) {
      const l = nombrados[1].split(' y ');
      if (new Set(l).size !== l.length || l.some(x => !filas.some(f => f.rival === x && f.dif !== null && f.dif < 0.5))) fallas++;
    }
    /* El rival contra sus puestos. */
    const tp = 1 + Math.floor(azar() * k), np = 1 + Math.floor(azar() * k), corte = Math.max(2, Math.round(3 / 17 * k));
    const cr = N.conclusionRival({ tabla: tp, nivel: np, de: k, forma: null }).posicion;
    if (/Juega mejor/.test(cr) !== (tp - np >= corte) || /Juega peor/.test(cr) !== (np - tp >= corte)
      || /coincide/.test(cr) !== (Math.abs(tp - np) < corte)) fallas++;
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
  en('SGADD.CATALOGO.patronEquipoPropio = new RegExp("^" + EQ.clave.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&") + "$")');
  sesion('ORO');
  const h = vista();
  const prox = card(h, 'proximos'), cal = card(h, 'calendario');
  check('Próximos: conclusión antes que los números', prox.indexOf('nv-concl') !== -1 && prox.indexOf('nv-concl') < prox.indexOf('rsm-rec'), prox.slice(0, 200));
  check('y dice el tramo y el orden de las sedes', /Tramo (difícil|intermedio|accesible)\. Primero dos de local y después dos afuera\./.test(prox), texto(prox).slice(0, 200));
  check('cuatro filas con barra, probabilidad y un solo «más exigente»', (prox.match(/class="nv-barra" role="img"/g) || []).length === 4
    && (prox.match(/<b>\d+%<\/b>/g) || []).length === 4 && (prox.match(/>El más exigente<\/span>/g) || []).length === 1);
  /* La muestra jugó todos contra todos: lo jugado es parejo y no lleva escalera. */
  check('Calendario: conclusión, la escalera de lo que queda y los datos', /nv-concl/.test(cal) && (cal.match(/nv-esc-l/g) || []).length === 1
    && /Calendario parejo/.test(cal) && /Parejo para todos: no hay un orden/.test(cal)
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

titulo('10 · Lo que marcó la segunda vuelta · el motor');
{
  const fila = (rival, local, dif) => ({ rival: rival, local: local, dif: dif });
  const cuatro = [fila('A', true, 0.2), fila('B', true, 0.3), fila('C', false, 0.6), fila('D', false, 0.7)];
  const menos = N.conclusionProximos({ filas: cuatro, tramo: 1, esperado: { g: 1, p: 3 } });
  check('si lo esperable no son las de local, no se dice que hay que ganarlas', menos.resto === 'Los más accesibles: A y B.', menos);
  check('la frase no repite el récord esperado', !/esperable|\d-\d/.test(menos.fuerte + menos.resto));
  const rep = N.conclusionProximos({ filas: [fila('A', true, 0.2), fila('A', false, 0.3), fila('B', true, 0.8)], tramo: 1 });
  check('un rival repetido se nombra una vez', rep.resto === 'El más accesible: A.', rep);
  const serie = N.conclusionProximos({ filas: [fila('A', true, 0.2), fila('A', false, 0.3), fila('A', true, 0.2)], tramo: 1 });
  check('contra un solo rival no se lo nombra', serie.resto === '', serie);
  check('un solo partido: sin tramo', N.conclusionProximos({ filas: [fila('A', true, 0.2)], tramo: 2 }).fuerte === 'Es de local.');

  const m = modeloDe(LIGA), niv = N.nivel(m);
  const manual = N.calendarioJugado([{ clave: 'C', rival: 'A', local: true, margen: 1 }], m, niv, new Map([['C', 5]]));
  check('lo cargado a mano cuenta en el total (cobertura sobre los PJ de la tabla)', manual.get('C').total === 5 && manual.get('C').n === 1
    && N.ranking(manual, 1) === null);

  /* Fixture desparejo: 2 pendientes C contra 8 los demás. */
  const cl = ['A', 'B', 'C', 'D', 'E', 'F'];
  const p = (dia, a, b) => ({ fecha: '2026-05-' + String(dia).padStart(2, '0'), localClave: a, visitanteClave: b, jugado: false });
  const completo = [], flaco = [];
  for (let v = 0; v < 8; v++) cl.forEach((a, i) => { if (i % 2 === 0) { const b = cl[(i + 1) % 6]; completo.push(p(v + 1, v % 2 ? a : b, v % 2 ? b : a)); } });
  for (let v = 0; v < 8; v++) { flaco.push(p(v + 1, 'A', 'B'), p(v + 1, 'D', 'E'), p(v + 1, 'F', 'A')); if (v < 2) flaco.push(p(v + 1, 'C', 'B')); }
  const r1 = N.rankingPendiente(flaco, '2026-05-01', m, niv, 'C');
  check('con 2 pendientes no se ordena lo que queda ni se rotula el tramo', r1.total === 2 && r1.min === 4 && !(r1.rank && r1.rank.puesto.has('C'))
    && N.tramo(flaco, '2026-05-01', m, niv, 'C') === null, r1);
  const r2 = N.rankingPendiente(completo, '2026-05-01', m, niv, 'A');
  check('con fixture parejo, sí', r2.rank.puesto.has('A') && r2.min === 4 && N.tramo(completo, '2026-05-01', m, niv, 'A') !== null);
  check('menos de la mitad de la mediana tampoco entra', N.minimoPendientes(new Map(cl.map(c => [c, { total: 20 }])), niv) === 10);
  const parcial = completo.filter(x => (x.localClave !== 'B' && x.visitanteClave !== 'B') || x.fecha <= '2026-05-03');
  const m2 = N.calendarioPendiente(parcial, '2026-05-01', m, niv, 4);
  check('el tramo compara el mismo k de todos', m2.get('B').total === 3 && m2.get('D').total === 4);

  const base = (su, otro, mejores) => N.paraPrepararlo({ nombres: { rival: 'R', nuestro: 'N', propio: true }, nivelRival: 0, nivelNuestro: 0,
    nuestroLocal: true, su: su, otro: otro, mejores: mejores });
  const igual = base({ ganados: 3, perdidos: 3 }, { ganados: 3, perdidos: 3 })[1];
  check('afuera y en casa: los dos récords, sin afirmar igualdad', igual.fuerte === 'Afuera va 3-3; en su casa, 3-3.' && igual.resto === '', igual);
  const dos = base({ ganados: 2, perdidos: 0 }, { ganados: 1, perdidos: 6 })[1];
  check('con 2 partidos no se marca diferencia', dos.fuerte === 'Afuera va 2-0; en su casa, 1-6.' && dos.resto === 'Con tan pocos partidos todavía no se puede decir si le cambia.', dos);
  const tres = base({ ganados: 1, perdidos: 1 }, null, { g: 2, p: 1, de: 5, texto: 'los 5 de mejor nivel' });
  const cuatroC = base({ ganados: 1, perdidos: 1 }, null, { g: 2, p: 2, de: 5, texto: 'los 5 de mejor nivel' });
  check('«les compite» recién con 4 cruces', tres[2].resto === '' && cuatroC[2].resto === 'Les compite a los mejores.');
  const bajas = N.paraPrepararlo({ nombres: { rival: 'R', nuestro: 'N', propio: true }, nivelRival: 0, nivelNuestro: 0, nuestroLocal: false,
    prob: { neutral: 0.5, partido: 0.4, conBajas: true } })[0].resto;
  check('con bajas, se dice', bajas === 'En cancha neutral ganarías 50 de cada 100; de visitante y con las bajas cargadas, 40.', bajas);

  const rv = (tabla, nivel, de) => N.conclusionRival({ tabla: tabla, nivel: nivel, de: de }).posicion;
  check('el umbral de puestos se achica con la liga', N.umbralPuestos(17) === 3 && N.umbralPuestos(6) === 2
    && rv(4, 2, 6) === 'Juega mejor de lo que muestra su puesto.' && rv(4, 2, 17) === 'Su puesto coincide con su nivel.');
  const cc = (ms, mr) => N.conclusionCalendario({ sos: { puesto: 15, de: 17, media: ms }, res: { puesto: 2, de: 17, media: mr }, record: '6-6', quedan: 9 }).fuerte;
  check('«lo más difícil viene ahora» exige que la dificultad acompañe', cc(0.5, 0.505) === 'Sigue un calendario exigente.' && cc(0.4, 0.55) === 'Lo más difícil viene ahora.');
  const aj = N.conclusionCalendario({ sos: null, res: { puesto: 2, de: 17 }, quedan: 4, ajeno: true });
  check('equipo ajeno: sin «vos»', !/\bte\b|jugaste|tuyo/.test(aj.fuerte + aj.resto) && !/\b(vos|Tus?|Ganarías)\b/.test(Object.keys(N.AYUDA).map(k => N.ayudaDe(k, true).d).join(' ')));
  check('el «?» de Nivel avisa que puede no coincidir con NET RTNG', /NET RTNG/.test(N.AYUDA.nivel.d));
}

titulo('11 · La segunda vuelta en la app');
{
  en('RIVALES = OTROS.slice(0, 4); armar()');
  sesion('ORO');
  const propio = () => en('SGADD_RESUMENUI.html(IDX, EQ)');
  const h = propio();
  const prox = card(h, 'proximos');
  check('abajo, el número con su rótulo', /class="rsm-num">\d-\d<\/span><span class="rsm-nota">lo esperable · entre \d y \d victorias</.test(prox), texto(prox));
  check('el récord esperado no se repite en la frase', !/Lo esperable es/.test(prox));

  /* Cargados a mano: el récord no se ata al calendario. */
  en(`var MANUALES = []; for (var i = 0; i < 4; i++) MANUALES.push({ fecha: '2026-01-0' + (i + 1), local: EQ.nombre, visitante: OTROS[i].nombre,
    localClave: EQ.clave, visitanteClave: OTROS[i].clave, pl: 80, pv: 70, ptsLocal: 80, ptsVisitante: 70, fase: T.fase, torneo: T.torneo });
    var tablaReal = SGADD_NIVEL.tabla; var clasifManualesVigentes = function () { return MANUALES; };`);
  const pjT = en('(function () { var f = SGADD_NIVEL.tabla(IDX).filter(function (x) { return x.clave === EQ.clave; })[0]; return [f.pg + f.pp, SGADD_NIVEL.de(IDX).jugado.get(EQ.clave)]; })()');
  const cm = texto(card(propio(), 'calendario'));
  check('a mano: «N de M partidos, los que tienen estadísticas»', pjT[0] === pjT[1].total && pjT[1].total > pjT[1].n
    && cm.indexOf('Lo que ya jugaste · ' + pjT[1].n + ' de ' + pjT[1].total + ' partidos, los que tienen estadísticas') !== -1, [pjT[0], pjT[1].n, pjT[1].total, cm]);
  check('y la conclusión no ata el récord al calendario', !/llegó con/.test(cm), cm);
  en('clasifManualesVigentes = undefined');

  /* Suspendidos: no entran ni a los próximos ni a la comparación. */
  en('TODOS[0].estado = "SUSPENDIDO"; MIOS[0].estado = "SUSPENDIDO"');
  const sus = propio();
  check('un suspendido sale de la lista y de lo que queda, y se dice', />Próximos 3</.test(sus) && /1 partido suspendido/.test(sus) && /Lo que te queda · 3 partidos/.test(card(sus, 'calendario')));
  en('armar()');

  /* Rival repetido y de otra zona, y el nombre hostil. */
  en('MIOS = [MIOS[0], Object.assign({}, MIOS[0], { fecha: "2099-02-01" })]');
  const dup = card(propio(), 'proximos');
  check('rival repetido: no se lo nombra dos veces', !/accesibles?:/.test((/nv-concl">[\s\S]*?<\/p>/.exec(dup) || [''])[0]), texto(dup));
  en(`armar(); [1, 2].forEach(function (i) { MIOS[i] = Object.assign({}, MIOS[i], { rival: i === 1 ? '<img src=x onerror=alert(1)>' : 'OTRO DE AFUERA', rivalClave: 'DE OTRA ZONA ' + i, naturaleza: 'interzonal' });
    TODOS[i] = Object.assign({ naturaleza: 'interzonal' }, TODOS[i], i < 2 ? { visitanteClave: 'DE OTRA ZONA ' + i } : { localClave: 'DE OTRA ZONA ' + i }); })`);
  const oz = card(propio(), 'proximos');
  check('rival de otra zona: el motivo a la vista, sin barra vacía con aria', />Es de otra zona<\/span>/.test(oz) && (oz.match(/class="nv-barra" role="img"/g) || []).length === 2
    && !/nv-barra[^>]*aria-label="Sin/.test(oz), texto(oz));
  check('el nombre hostil va escapado en Próximos', !/<img src=x/.test(oz) && /&lt;img src=x onerror=alert\(1\)&gt;/.test(oz));
  const ozCal = texto(card(propio(), 'calendario'));
  check('y la nota del calendario da el mismo motivo', /2 de 4 partidos que quedan son contra equipos de otra zona, sin nivel en esta liga\./.test(ozCal), ozCal);
  check('y se dice por qué no hay tramo', !/Tramo /.test(oz) && /hay rivales de otra zona, sin nivel en esta liga/.test(oz), texto(oz));
  en('armar()');

  /* Rival directo de verdad: con y sin pase. */
  en(`var DIR = (function () { var t = SGADD_NIVEL.tabla(IDX); var yo = t.filter(function (x) { return x.clave === EQ.clave; })[0];
    var d = t.filter(function (x) { return x.clave !== EQ.clave && x.pg + x.pp >= 5 && SGADD_NIVEL.distancia(yo, x) <= 1; })[0];
    return d ? IDX.get(d.clave) : null; })();`);
  check('la demo tiene un rival directo de verdad', en('!!DIR'));
  en('RIVALES = [DIR, OTROS.filter(function (e) { return e !== DIR; })[0]]; armar()');
  check('sin pase, «Rival directo»', />Rival directo</.test(card(propio(), 'proximos')));
  en('var SGADD_CORTESIA = { activa: function () { return true; } }');
  check('con pase, no', !/Rival directo/.test(propio()));
  check('y la card rival no se ofrece en el modal de exportación', en('scoutCardsVisibles().every(function (c) { return c.id !== "rival"; })'));
  en('SGADD_CORTESIA = undefined');
  check('sin pase, sí', en('scoutCardsVisibles().some(function (c) { return c.id === "rival"; })'));
  en('RIVALES = OTROS.slice(0, 4); armar()');

  /* Administración mirando otro equipo. */
  const ajeno = en('SGADD_RESUMENUI.html(IDX, RIVALES[0])');
  const ca = card(ajeno, 'calendario');
  check('equipo ajeno: «Su calendario» y sin «vos»', /Su calendario en la liga/.test(ca) && !/Tu calendario|jugaste|te queda|tuyo/.test(ca), texto(ca));

  /* «En la zona» solo si todos los comparados son de la zona. */
  const zonaDe = (equiposJs) => en(`(function () {
    var p = SGADD_APP.planillaActual;
    SGADD_APP.planillaActual = function () { return { id: 'z' + Math.random(), label: 'M', torneoId: 't', zonaId: 'n' }; };
    SGADD_FIXTURE.cargarTorneo = function () { return { then: function (ok) { ok({ zonas: { n: { equipos: ${equiposJs} }, s: { equipos: [{ nombre: 'OTRO SUR' }] } } }); } }; };
    SGADD_FIXTURE.cargarVivo = function () { return { then: function (ok) { ok(null); } }; };
    var h = SGADD_RESUMENUI.html(IDX, EQ); SGADD_APP.planillaActual = p; return h; })()`);
  check('toda la liga es de la zona: «en la zona»', /calendario en la zona/.test(zonaDe('IDX.lista().map(function (e) { return { nombre: e.nombre }; })')));
  check('si se compara con equipos de fuera: «en la liga»', /calendario en la liga/.test(zonaDe('[{ nombre: EQ.nombre }]')));

  /* Resumen y Scouting: la misma base, la misma probabilidad y el mismo nivel. */
  const mismo = (nombre) => {
    const s = scout();
    const r = en('SGADD_RESUMENUI.html(VISTA, EQ)');
    const pR = (/<span class="nv-pct"><b>(\d+)%/.exec(card(r, 'proximos')) || [])[1];
    const pS = (/ganarías \d+ de cada 100; de local(?: y con las bajas cargadas)?, (\d+)\./.exec(texto(s)) || [])[1];
    const nS = (/<span>Nivel<\/span><b>(\d+\.º de \d+)/.exec(s) || [])[1];
    check(nombre + ': la misma probabilidad', !!pR && pR === pS, [pR, pS]);
    check(nombre + ': el mismo índice', en('SGADD_RESUMENUI.estado.modelo.idxSim === scoutBase()'));
    /* La card rival muestra el nivel DEL RIVAL; en eliminación el Resumen no
       tiene calendario, así que se compara con el motor sobre su índice. */
    const motor = en('(function () { var d = SGADD_NIVEL.de(SGADD_RESUMENUI.estado.modelo.idxSim); return d.niv.puesto.get(RIVALES[0].clave) + ".º de " + d.niv.n; })()');
    check(nombre + ': el mismo nivel', !!nS && motor === nS, [nS, motor]);
    return { s: texto(s), p: pR };
  };
  en('var VISTA = SGADD.construirIndice(H, { fase: T.fase, torneo: T.torneo }); var REG = null; SGADD_APP.idxRegular = function () { return REG; }');
  en('REG = IDX; VISTA = IDX');
  const sinBajas = mismo('fase regular');
  en('var TOP = IDX.liga.jugadoresPorEquipo.get(EQ.clave).filter(function (j) { return !/TIPO/i.test(j["NOMBRES"]); }).sort(function (a, b) { return SGADD.num(b["MIN"]) - SGADD.num(a["MIN"]); }).slice(0, 3).map(function (j) { return j["NOMBRES"]; });'
    + 'SGADD_BUZON.estadoDe = function (n) { return TOP.indexOf(n) !== -1 ? { id: "BAJA", label: "Baja", emoji: "" } : null; }');
  /* Dos fases: la vista abierta es otro índice, la proyección usa la temporada. */
  en('VISTA = SGADD.construirIndice(H, { fase: T.fase, torneo: T.torneo }); POST = true; REG = IDX; SGADD_APP.estado.idx = VISTA');
  const elim = mismo('eliminación con bajas');
  check('y las bajas pesan y se dicen', elim.p !== sinBajas.p && /con las bajas cargadas/.test(elim.s), [sinBajas.p, elim.p, elim.s]);
  en('SGADD_APP.estado.alcance = { hojasRecortadas: ["Base Datos J"] }; REG = null');
  const rec = mismo('eliminación con el libro recortado');
  check('sin plantel de la liga no se simulan bajas, en ninguno de los dos', !/con las bajas cargadas/.test(rec.s) && rec.p === sinBajas.p, [rec.p, sinBajas.p]);
  en('SGADD_APP.estado.alcance = null; POST = false; SGADD_APP.estado.idx = IDX; SGADD_APP.idxRegular = undefined; SGADD_BUZON.estadoDe = function () { return null; }');

  /* La forma en la card rival. */
  const conForma = (id, v) => en(`(function () { var f = scoutFormaDe; scoutFormaDe = function () { return { estado: 'ok', res: { semaforo: { id: '${id}' }, ventana: { forma: ${v}, n: 5 } } }; };
    var h = scout0(); scoutFormaDe = f; return h; })()`);
  en('var scout0 = function () { return scoutBloqueRival(SGADD_SCOUT.informePrePartido(IDX, EQ.clave, RIVALES[0].clave, { claveRival: RIVALES[0].clave })); }');
  const est = conForma('estable', 1), alza = conForma('alza', 6);
  check('forma estable: arriba dicho, sin pie', /= En lo esperado/.test(est) && !/Forma: /.test(est) && /Llega en su nivel habitual/.test(est), texto(est));
  check('en alza: valor con clase propia y pie con los puntos', /<b><span class="nv-alza">▲ \+6<\/span><\/b>/.test(alza) && /Forma: 6 puntos por partido por encima/.test(alza), texto(alza));

  const html = fs.readFileSync('./index.html', 'utf8');
  const ui = fs.readFileSync('./js/sgadd-resumenui.js', 'utf8');
  check('el valor de Forma no hereda el tamaño del rótulo', /\.nv-dato > span \{/.test(html) && !/\.nv-dato span/.test(html));
  check('PDF del Resumen: piso 0,73 para los dos tableros y filas que no se cortan', /const PISO = 0\.73;/.test(ui) && /#resumenSalida \.rsm-fila-delante \{ break-inside: avoid/.test(html.replace(/#resumenSalida \.rsm-fila1, [^{]*?(?=#resumenSalida \.rsm-fila-delante \{)/, ''))
    && /querySelectorAll\('\.rsm-renglon, \.rsm-fila1, \.rsm-fila2, \.rsm-fila3, \.rsm-fila-delante'\)/.test(ui));
  check('el globo no arrastra la página al deslizarlo', /\.forma-pop \{[^}]*overflow-y: auto; overscroll-behavior: contain;/.test(html));
  check('?v= parejo en la encuesta', !/\?v=436/.test(fs.readFileSync('./encuesta.html', 'utf8')));
}

titulo('12 · El calendario contra la vara propia');
{
  let seed = 11;
  const azar = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const liga = (k) => {
    const claves = Array.from({ length: k }, (_, j) => 'E' + j);
    const m = modeloDe(claves.map(c => [c, 85 + azar() * 30, 85 + azar() * 30]), { hcaClub: new Map([['E0', { valor: 7 }], ['E1', { valor: 0 }]]) });
    return { claves: claves, m: m, niv: N.nivel(m) };
  };
  let fallas = 0;
  for (let i = 0; i < 100; i++) {
    const L = liga(6 + Math.floor(azar() * 12)), juegos = [], partidos = [];
    L.claves.forEach(a => L.claves.forEach((b) => {
      if (a === b) return;
      juegos.push({ clave: a, rival: b, local: true, margen: 1 }, { clave: b, rival: a, local: false, margen: -1 });
      partidos.push({ fecha: '2026-05-01', localClave: a, visitanteClave: b, jugado: false });
    }));
    const sos = N.ranking(N.calendarioJugado(juegos, L.m, L.niv), L.niv.n);
    const res = N.rankingPendiente(partidos, '2026-04-01', L.m, L.niv, 'E0').rank;
    const t = N.conclusionCalendario({ sos: { parejo: sos.parejo }, res: { parejo: res.parejo }, record: '20-2', quedan: 9 });
    if (!sos.parejo || sos.puesto.size || !res.parejo || res.puesto.size) fallas++;
    if (/accesible|difícil|exigente/.test(t.fuerte + t.resto)) fallas++;
    if (Array.from(sos.valor.values()).some(v => Math.abs(v) > 1e-9)) fallas++;
  }
  check('doble rueda completa: parejo para todos y nunca «más accesible»', fallas === 0, fallas);

  /* Incompleta, con el puesto calculado aparte: A solo jugó contra los dos
     peores, F solo contra los dos mejores, el resto contra sus vecinos. */
  const m = modeloDe(LIGA), niv = N.nivel(m);
  const cruces = { A: ['E', 'F'], B: ['A', 'C'], C: ['B', 'D'], D: ['C', 'E'], E: ['D', 'F'], F: ['A', 'B'] };
  const juegos = [];
  Object.keys(cruces).forEach(c => juegos.push({ clave: c, rival: cruces[c][0], local: true, margen: 1 }, { clave: c, rival: cruces[c][1], local: false, margen: 1 }));
  const nivelDe = { A: 16, B: 8, C: 0, D: 0, E: -8, F: -16 };
  const casa = (c) => (c === 'A' ? 5 : 3);
  const dif = (rival, local) => 1 - phi((local ? 3 - nivelDe[rival] : -casa(rival) - nivelDe[rival]) / 10);
  const aparte = Object.keys(cruces).map((c) => {
    const otros = Object.keys(cruces).filter(x => x !== c);
    const vara = otros.reduce((a, r) => a + dif(r, true) + dif(r, false), 0) / (2 * otros.length);
    return [c, (dif(cruces[c][0], true) + dif(cruces[c][1], false)) / 2 - vara];
  }).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const sos = N.ranking(N.calendarioJugado(juegos, m, niv), niv.n);
  const crudo = Object.keys(cruces).map(c => [c, (dif(cruces[c][0], true) + dif(cruces[c][1], false)) / 2]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  check('incompleta: el orden es el de la cuenta aparte, no el crudo', !sos.parejo && sos.orden.join() === aparte.join() && aparte.join() !== crudo.join(), [sos.orden, aparte, crudo]);

  /* Fixtures sorteados: el puesto no puede venir del nivel propio. */
  const corr = (a, b) => {
    const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length;
    let s = 0, sa = 0, sb = 0;
    a.forEach((v, i) => { s += (v - ma) * (b[i] - mb); sa += (v - ma) * (v - ma); sb += (b[i] - mb) * (b[i] - mb); });
    return s / Math.sqrt(sa * sb);
  };
  let conVara = 0, cruda = 0, hay = 0, frases = 0;
  for (let i = 0; i < 300; i++) {
    const L = liga(10), js = [];
    L.claves.forEach((a) => {
      for (let j = 0; j < 18; j++) {
        const otros = L.claves.filter(c => c !== a);
        js.push({ clave: a, rival: otros[Math.floor(azar() * otros.length)], local: j % 2 === 0, margen: 1 });
      }
    });
    const mapa = N.calendarioJugado(js, L.m, L.niv);
    const r = N.ranking(mapa, L.niv.n);
    if (r.parejo) continue;
    hay++;
    const nv = L.claves.map(c => L.niv.valor.get(c));
    conVara += corr(nv, L.claves.map(c => r.valor.get(c)));
    cruda += corr(nv, L.claves.map(c => r.valor.get(c) + N.basePropia(L.m, L.niv, c)));
    const de = { puesto: r.puesto.get('E0'), de: r.n, media: r.valor.get('E0') };
    const t = N.conclusionCalendario({ sos: de, res: null, record: '9-9', quedan: 0 }).resto;
    const alta = N.tercio(de.puesto, de.de) === 0, baja = N.tercio(de.puesto, de.de) === 2;
    if ((/más difícil/.test(t) && !alta) || (/accesible/.test(t) && !baja) || (/intermedio/.test(t) && (alta || baja))) frases++;
  }
  check('sorteados: el puesto no sigue al nivel propio (y sin la vara sí)', hay > 250 && Math.abs(conVara / hay) < 0.08 && cruda / hay < -0.25, [hay, conVara / hay, cruda / hay]);
  check('y las frases siguen a los puestos', frases === 0, frases);
  check('menos de 0,02 entre extremos: sin puesto; con 0,02 o más, con puesto', (() => {
    const mp = (d) => new Map(['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => [c, { media: i * d / 5, n: 4, total: 4 }]));
    return N.ranking(mp(0.019), 6).parejo && N.ranking(mp(0.019), 6).puesto.size === 0 && !N.ranking(mp(0.021), 6).parejo;
  })());

  const cc = (sos, res, extra) => N.conclusionCalendario(Object.assign({ sos: sos, res: res, record: '20-2', quedan: 9 }, extra));
  const par = { parejo: true }, uno = { puesto: 2, de: 17, media: 0.1 };
  const a = cc(par, par), b = cc(par, uno), c = cc(uno, par);
  check('los dos parejos', a.fuerte === 'Calendario parejo: todos jugaron contra rivales parecidos.' && a.resto === 'El 20-2 no se explica por el calendario. Lo que queda es parejo para todos.', a);
  check('solo lo jugado parejo', b.resto === 'El 20-2 no se explica por el calendario. Lo que te queda es el 2.º más difícil de 17.', b);
  check('solo lo que queda parejo', c.fuerte === 'Lo que queda es parejo para todos.' && c.resto === 'El 20-2 llegó con el 2.º calendario más difícil de 17.', c);
  check('equipo ajeno, igual', cc(par, null, { ajeno: true }).resto === 'El 20-2 no se explica por el calendario.');

  /* En la app: con la vara puesta enorme, todos los calendarios son parejos. */
  sesion('ORO');
  en('SGADD_NIVEL.U.PAREJO = 1');
  const h = card(en('SGADD_RESUMENUI.html(IDX, EQ)'), 'calendario');
  check('Resumen parejo: conclusión, sin escalera', /Calendario parejo: todos jugaron contra rivales parecidos\./.test(h) && /Lo que queda es parejo para todos\./.test(h) && !/nv-esc-l/.test(h), texto(h));
  check('Próximos parejo: sin «tramo difícil» y se dice', (() => {
    const p = card(en('SGADD_RESUMENUI.html(IDX, EQ)'), 'proximos');
    return !/Tramo (difícil|intermedio|accesible)/.test(p) && /El tramo es parejo/.test(p);
  })());
  check('Scouting: «Calendario que tuvo: Parejo»', /<span>Calendario que tuvo<\/span><b>Parejo<\/b>/.test(scout()));
  en('SGADD_NIVEL.U.PAREJO = 0.02');

  en('var deReal = SGADD_NIVEL.de; SGADD_NIVEL.de = function (i) { var d = deReal(i); d.sos = null; return d; }');
  en('var scoutFormaReal = scoutFormaDe; scoutFormaDe = function () { return { estado: "sin-proyeccion" }; }');
  const sd = scout();
  check('«Sin dato» con su motivo', /<b>Sin dato<\/b><span>faltan partidos de la liga<\/span>/.test(sd) && /<b>Sin dato<\/b><span>sin partidos en la temporada<\/span>/.test(sd), texto(sd));
  en('SGADD_NIVEL.de = function (i) { var d = deReal(i); d.jugado.set(EQ.clave, { total: 5, n: 1, difs: [0.5], media: 0 }); d.sos = null; return d; }; scoutFormaDe = scoutFormaReal');
  check('concordancia: «Solo 1 de 5 partidos tiene»', /Solo 1 de 5 partidos tiene estadísticas/.test(card(en('SGADD_RESUMENUI.html(IDX, EQ)'), 'calendario')));
  en('SGADD_NIVEL.de = deReal');
  en('RIVALES = OTROS.slice(0, 1); armar(); TODOS = [Object.assign({ naturaleza: "interzonal" }, TODOS[0], { visitanteClave: "DE OTRA ZONA" })]');
  const s1 = card(en('SGADD_RESUMENUI.html(IDX, EQ)'), 'calendario');
  check('singular: el único partido que queda', /El único partido que queda es contra un equipo de otra zona, sin nivel en esta liga\./.test(s1), texto(s1));
  en('RIVALES = OTROS.slice(0, 4); armar()');
}

titulo('13 · Las bajas del rival');
{
  const j = (nombre, min) => ({ nombre: nombre, min: min });
  const t = (l) => { const x = N.lineaBajas(l); return x ? x.fuerte + ' ' + x.resto : null; };
  check('sin bajas, nada (no se dice «sin bajas»)', t([]) === null && t(null) === null);
  check('una', t([j('BASE', 27.6)]) === 'Le falta: BASE (28 min por partido).', t([j('BASE', 27.6)]));
  check('dos, de más a menos minutos', t([j('ALERO', 19), j('BASE', 28)]) === 'Le faltan: BASE (28) y ALERO (19): sumaban 47 minutos por partido.', t([j('ALERO', 19), j('BASE', 28)]));
  check('tres', t([j('BASE', 28), j('ALERO', 19), j('PIVOT', 5)]) === 'Le faltan: BASE (28), ALERO (19) y PIVOT (5): sumaban 52 minutos por partido.');
  const cinco = t([j('SUPLENTE', 4), j('BASE', 28), j('JUVENIL', 6), j('ALERO', 19), j('PIVOT', 12)]);
  check('cinco: los tres de más minutos, «y 2 más» y el total de todos', cinco === 'Le faltan: BASE (28), ALERO (19), PIVOT (12) y 2 más: sumaban 69 minutos por partido.', cinco);
  check('falta un minuto: sin número y sin total', t([j('SIN DATO', null), j('BASE', 28)]) === 'Le faltan: BASE (28 min por partido) y SIN DATO.'
    && t([j('SIN DATO', null)]) === 'Le falta: SIN DATO.', t([j('SIN DATO', null), j('BASE', 28)]));
  const pj = (nombre, min, jugo) => ({ nombre: nombre, min: min, pj: jugo, pjEquipo: 32 });
  check('jugó pocos: se aclara en él y no hay total', t([pj('BASE', 28, 30), pj('REFUERZO', 30, 2)]) === 'Le faltan: REFUERZO (30 min, jugó 2 de 32) y BASE (28 min por partido).'
    && t([pj('REFUERZO', 30, 2)]) === 'Le falta: REFUERZO (30 min, jugó 2 de 32).', t([pj('BASE', 28, 30), pj('REFUERZO', 30, 2)]));
  check('con la mitad justa sí hay total', N.U.BAJA_PJ_MINIMO === 0.5 && /sumaban 58/.test(t([pj('BASE', 28, 16), pj('ALERO', 30, 32)])));
  check('también quita el total si el de pocos partidos no se nombra', !/sumaban/.test(t([j('A', 20), j('B', 18), j('C', 16), pj('D', 10, 1)])));
  check('menos de un minuto: no se nombra, y solo no hay línea', t([j('BASE', 28), j('JUVENIL', 0.4)]) === 'Le falta: BASE (28 min por partido).' && t([j('JUVENIL', 0.9)]) === null);
  check('también si el dato falta en uno de los que no se nombran', !/sumaban/.test(t([j('A', 20), j('B', 18), j('C', 16), j('D', null)])));

  /* En la card, con los estados del buzón y la demo. */
  sesion('ORO');
  en('RIVALES = OTROS.slice(0, 4); armar()');
  en(`var PLANTEL = IDX.liga.jugadoresPorEquipo.get(RIVALES[0].clave).filter(function (j) { return !/TIPO/i.test(j['NOMBRES']); })
      .sort(function (a, b) { return SGADD.num(b['MIN']) - SGADD.num(a['MIN']); });
    var MARCAS = {}; var estadoAntes = SGADD_BUZON.estadoDe;
    SGADD_BUZON.estadoDe = function (n) { return MARCAS[n] ? { id: MARCAS[n], label: 'Estado', emoji: '', nota: 'NOTA PRIVADA DEL CUERPO TECNICO' } : null; };`);
  const nada = scout();
  check('sin bajas cargadas: ni línea ni ítem en el «?»', !/nv-bajas|Le falta|sin bajas/i.test(nada) && !/Bajas cargadas/.test(nada));
  en('MARCAS[PLANTEL[1]["NOMBRES"]] = "SUSPENSO"; MARCAS[PLANTEL[0]["NOMBRES"]] = "BAJA"; MARCAS[PLANTEL[2]["NOMBRES"]] = "ALTA"');
  const h = scout();
  const min = en('[0, 1].map(function (i) { return Math.round(SGADD.num(PLANTEL[i]["MIN"])); })');
  const linea = texto((/<p class="nv-bajas"[\s\S]*?<\/p>/.exec(h) || [''])[0]).trim();
  check('suspendido y baja sí, alta no; en orden y con el total', linea.indexOf('Le faltan: ') === 0 && linea.indexOf('(' + min[0] + ') y ') !== -1
    && linea.indexOf('(' + min[1] + '): sumaban ' + (min[0] + min[1]) + ' minutos') !== -1, [linea, min]);
  check('cuando el % las cuenta, no se aclara nada', !/no las cuenta/.test(linea), linea);
  check('va entre los cuatro datos y la escalera', h.indexOf('nv-cuatro') < h.indexOf('nv-bajas') && h.indexOf('nv-bajas') < h.indexOf('nv-esc'));
  check('el ítem del «?» aparece con la línea', /Bajas cargadas/.test(h));
  check('la nota del buzón no sale', !/NOTA PRIVADA/.test(h));
  sesion('PLATA');
  check('se ve sin Plan Oro, como en el «Próximo partido» del Resumen', /nv-bajas/.test(scout()));
  en('var SGADD_CORTESIA = { activa: function () { return true; } }');
  check('con pase no hay card', scout() === '');
  en('SGADD_CORTESIA = undefined');
  sesion('ORO');
  en('var NOMBRE_REAL = PLANTEL[0]["NOMBRES"]; PLANTEL[0]["NOMBRES"] = "<img src=x onerror=alert(1)>, X"; MARCAS = { "<img src=x onerror=alert(1)>, X": "BAJA" }');
  const xss = (/<p class="nv-bajas"[\s\S]*?<\/p>/.exec(scout()) || [''])[0];
  check('un nombre malicioso va escapado', /&lt;img/.test(xss) && !/<img/.test(xss), xss);
  en('PLANTEL[0]["NOMBRES"] = NOMBRE_REAL; SGADD_BUZON.estadoDe = estadoAntes');

  /* Eliminación del cliente: la temporada llega sin el plantel ajeno. */
  en(`var SIN = (function () { var v = SGADD.construirIndice(H, { fase: T.fase, torneo: T.torneo }); v.liga.jugadoresPorEquipo.delete(RIVALES[0].clave); return v; })();
    MARCAS = {}; MARCAS[PLANTEL[0]['NOMBRES']] = 'BAJA'; var REG2 = IDX; var temporadaAntes = SGADD_APP.idxTemporada;
    SGADD_BUZON.estadoDe = function (n) { return MARCAS[n] ? { id: MARCAS[n], label: 'Estado', emoji: '' } : null; };
    SGADD_APP.idxTemporada = function () { return { idx: SIN }; }; SGADD_APP.idxRegular = function () { return REG2; };
    POST = true; SGADD_APP.estado.alcance = { hojasRecortadas: ['Base Datos J'] };`);
  const parrafo = (h) => texto((/<p class="nv-bajas[\s\S]*?<\/p>/.exec(h) || [''])[0]).trim();
  const conReg = parrafo(scout());
  check('recortada: el plantel y los minutos salen de la regular', conReg.indexOf('Le falta: ') === 0 && /\(\d+ min/.test(conReg), conReg);
  check('y si la probabilidad no las cuenta, se dice', / La probabilidad de ganar no las cuenta\.$/.test(conReg), conReg);
  sesion('PLATA');
  check('sin probabilidad en pantalla no se aclara', !/no las cuenta/.test(parrafo(scout())));
  sesion('ORO');
  en('MARCAS = {}');
  check('con plantel y sin bajas: nada', !/nv-bajas|no está en esta vista/.test(scout()));
  en('REG2 = null');
  const sinReg = scout();
  check('sin la regular tampoco: se dice que no se pueden ver', parrafo(sinReg) === 'No se pueden ver sus bajas: su plantel no está en esta vista.' && /nv-bajas nv-bajas-sin/.test(sinReg) && !/Bajas cargadas/.test(sinReg), parrafo(sinReg));
  en('POST = false; SGADD_APP.estado.alcance = null; SGADD_APP.idxTemporada = temporadaAntes; SGADD_APP.idxRegular = undefined; SGADD_BUZON.estadoDe = estadoAntes');
  check('el «?» de Cancha neutral no promete contar las bajas', /cuando se pueden calcular, las bajas/.test(N.AYUDA.neutral.d));

  const html = fs.readFileSync('./index.html', 'utf8');
  /* El color con el que sale en el papel: la regla de impresión que gana. */
  const colorDe = (selector) => {
    const reglas = html.match(/html\.modo-scout-print #scoutInforme [^{}]*\{[^}]*\}/g) || [];
    const suyas = reglas.filter(r => r.split('{')[0].split(',').map(x => x.trim()).indexOf('html.modo-scout-print #scoutInforme ' + selector) !== -1 && /(^|[{;\s])color:/.test(r));
    return suyas.length ? (/[{;\s]color: (#[0-9a-f]+) !important/.exec(suyas[suyas.length - 1]) || [])[1] : null;
  };
  check('en papel la línea sale en negro y el aviso en gris legible', colorDe('.nv-bajas') === '#111' && colorDe('.nv-bajas b') === '#111' && colorDe('.nv-bajas.nv-bajas-sin') === '#475569',
    [colorDe('.nv-bajas'), colorDe('.nv-bajas b'), colorDe('.nv-bajas.nv-bajas-sin')]);
  check('sin cortarse, y en pantalla no desborda', /\.nv-bajas \{ break-inside: avoid; \}/.test(html) && /\.nv-bajas \{[^}]*overflow-wrap: anywhere/.test(html));
  check('el buzón ya repinta el Scouting al cambiar un estado', /currentSection === 'scouting' && typeof scoutPintar === 'function'/.test(fs.readFileSync('./js/sgadd-buzon.js', 'utf8')));
}

console.log('\n' + (mal ? '✗ HAY FALLAS' : '✓ TODO OK') + '   ' + ok + ' pasaron, ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
