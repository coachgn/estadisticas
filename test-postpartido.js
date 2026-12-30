/* El post-partido en cuatro bloques (punto 198): el motor puro y la vista. */
global.SGADD = require('./js/sgadd-core.js');
global.SGADD_PARTIDO = require('./js/sgadd-partido.js');
global.SGADD_BOX = require('./js/sgadd-box.js');
global.SGADD_UNIDADES = require('./js/sgadd-unidades.js');
global.SGADD_CONQUIEN = require('./js/sgadd-conquien.js');
const V = require('./js/sgadd-postpartido.js');
const fs = require('fs');
let ok = 0, fail = 0;
const check = (n, c, d) => { if (c) { ok++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + d : '')); } };
const bloque = (t) => console.log('\n' + t + '\n' + '═'.repeat(70));

/* ------------------------------------------------------------ fixtures */
function equipo(nombre, t, jugadores) {
  const fila = Object.assign({ T2C: 20, T2I: 40, T3C: 8, T3I: 24, T1C: 12, T1I: 18, RO: 9, PP: 12 }, t);
  fila.TCC = fila.T2C + fila.T3C; fila.TCI = fila.T2I + fila.T3I;
  fila.PTS = 2 * fila.T2C + 3 * fila.T3C + fila.T1C;
  const box = jugadores || [1, 2, 3, 4, 5, 6].map(i => ({ NOMBRES: nombre.split(' ')[0] + i + ', JUGADOR', DORSAL: String(i + 3), MIN: 30 - i, PTS: 20 - 2 * i, RT: 3, AST: 2, T1I: i, T2C: i, T2I: i + 3, RO: i % 3, PP: i % 4, PR: i % 4 }));
  return { equipo: { nombre: nombre, clave: nombre }, fila: fila, box: box };
}
const dev = (lado, i, clave, valor, media, z) => ({ fila: lado.box[i], fiable: true, destacado: { clave: clave, valor: valor, media: media, z: z, delta: valor - media } });
function factores(propio, rival, extra) {
  const f = (k, hab, a, b, gano) => ({ k: k, hab: hab, label: k, corto: k, inv: k === 'PP%', propio: a, rival: b, habitual: a, habitualRival: b, gano: gano });
  return [f('eFG%', 'eFG%', .52, .48, true), f('PP%', 'PePP%', .12, .18, true), f('RO%', 'RO%', .35, .24, true), f('RTL%', 'RTL%', .18, .30, false)]
    .map(x => Object.assign(x, (extra || {})[x.k]));
}
const P = equipo('TIRADOR ELITE', { T3C: 12 });
const R = equipo('PIVOT INTERNO', { T3C: 7 });
const PQ = (p, r) => ({ PTS: p, RIV: r });
const conQ = (lado, q) => { lado.fila = Object.assign({}, lado.fila); q.forEach((v, i) => { lado.fila[i < 4 ? 'PTS Q' + (i + 1) : 'PTS OT'] = v; }); return lado; };

bloque('LA FRASE DE «QUÉ PASÓ»');
const base = { margen: 12, previsto: null, cuartos: null };
check('victoria sin más datos', V.quePaso(base) === 'Se ganó por 12.');
check('derrota', V.quePaso({ margen: -7 }) === 'Se perdió por 7.');
check('empate', V.quePaso({ margen: 0 }) === 'Se empató.');
check('sin margen no dice nada', V.quePaso({ margen: null }) === '');
check('suplementario por sobre todo', V.quePaso({ margen: 3, previsto: 2, cuartos: { ot: true, p: [1, 1, 1, 1, 9], r: [1, 1, 1, 1, 6] } }) === 'Se ganó por 3 en el suplementario.');
check('el cuarto que rompió el partido', V.quePaso({ margen: 14, cuartos: { p: [20, 30, 18, 18], r: [19, 18, 18, 17] } }) === 'Se ganó por 14 y el partido se rompió en el segundo cuarto: 30 a 18.');
check('en derrota, los puntos van nosotros-ellos', /tercer cuarto: 10 a 22/.test(V.quePaso({ margen: -15, cuartos: { p: [20, 20, 10, 18], r: [21, 20, 22, 20] } })));
check('un cuarto de 8 que no llega a la mitad del margen no cuenta', !/rompió/.test(V.quePaso({ margen: 30, cuartos: { p: [28, 20, 20, 20], r: [20, 13, 13, 12] } })));
check('cerca de la previa, con el mismo signo', V.quePaso({ margen: 12, previsto: 11.1 }) === 'Se ganó por 12, cerca de lo que daba la previa (+11,1).');
check('lejos de la previa', V.quePaso({ margen: 1, previsto: -6.8 }) === 'Se ganó por 1; la previa daba −6,8.');
check('cerca pero con signo cambiado no es «cerca»', !/cerca/.test(V.quePaso({ margen: -2, previsto: 2 })));

bloque('DE DÓNDE SALIERON LOS PUNTOS Y LA FRASE DE «POR QUÉ»');
const margen = V.margenDe(P, R);
const o = V.origenDe(P, R, margen);
check('la suma por tipo de tiro es el margen exacto', o && o.tipos.reduce((a, t) => a + t.dif, 0) === margen, margen);
check('si no suma, no hay card', V.origenDe(P, R, margen + 1) === null);
check('gana con el triple', /^Se ganó con el triple\./.test(V.porQue({ margen: margen, origen: o, tc: { p: { i: 64, efg: .5 }, r: { i: 64, efg: .4 } } })), V.porQue({ margen: margen, origen: o }));
check('por cantidad y no por puntería', V.porQue({ margen: 5, origen: o, tc: { p: { i: 80, efg: .4 }, r: { i: 65, efg: .5 } } }) === 'Se ganó por cantidad, no por puntería: 15 tiros de campo más, con peor porcentaje.');
check('en derrota, espejado', /Se perdió por cantidad.*menos, con mejor porcentaje/.test(V.porQue({ margen: -5, origen: V.origenDe(R, P, -15) || o, tc: { p: { i: 60, efg: .55 }, r: { i: 75, efg: .45 } } })));
check('sin origen, sin frase', V.porQue({ margen: 4, origen: null }) === '');

bloque('EL AVISO «CUIDADO»');
const hab = { t3P: 0.3, t3R: 0.3 };
const aviso = V.ojo({ propio: P, riv: R, margen: margen, habituales: hab, factores: [] });
check('triples muy por encima de lo habitual', aviso && aviso.lado === 'p' && aviso.dif === 12 - Math.round(.3 * 24), JSON.stringify(aviso));
check('también cuando entró MENOS', (V.ojo({ propio: equipo('A', { T3C: 2 }), riv: R, margen: -6, habituales: hab, factores: [] }) || {}).dif < 0);
check('sin habitual no hay aviso', V.ojo({ propio: P, riv: R, margen: margen, habituales: {}, factores: [] }) === null);
check('una diferencia chica no avisa', V.ojo({ propio: equipo('A', { T3C: 8 }), riv: R, margen: 4, habituales: hab, factores: [] }) === null);
check('pérdidas del rival 8 puntos sobre lo suyo', (V.ojo({ propio: equipo('A', { T3C: 7 }), riv: R, margen: 4, habituales: hab, factores: factores(P, R, { 'PP%': { rival: .25, habitualRival: .14 } }) }) || {}).tipo === 'perdidas');

bloque('PLAN CONTRA REALIDAD');
const duelo = (id, inv, nos, ellos, extra) => ({ bloque: 'duelos', datos: Object.assign({ id: id, inv: inv, corto: id, estrella: false, nos: nos, ellos: ellos }, extra) });
const plan = { ok: true, filas: [
  duelo('eFG%', false, { contra: .511, real: .55, tono: 'pos' }, { contra: .529, real: .60, tono: 'neg' }),
  duelo('PP%', true, { contra: .139, real: .125, tono: 'pos' }, { contra: .151, real: .149, tono: 'aviso' }),
  { bloque: 'volumen', titulo: 'Volumen del rival', datos: { items: [{ id: 'tc', dir: 'max', umbral: 62.8, real: 55, cumple: false, tono: 'pos' }] } },
  { bloque: 'volumen', titulo: 'Nuestro volumen', datos: { items: [{ id: 'tc', dir: 'min', umbral: 68.8, real: 65, cumple: false, tono: 'aviso' }] } },
  { bloque: 'margen', datos: { antes: -6.8, real: -16, tono: 'neg' } },
  { bloque: 'quiebre', estado: 'no', datos: { id: 'eFG%', label: 'eFG% de sus rivales', corte: .531, real: .4, mejor: -1, tono: 'neg' } },
  { bloque: 'foda', estado: 'info', datos: {} },
], danio: [{ nombre: 'VISITA, UNO', grupo: 'intocable', estado: 'no', pre: { pts: 11.2 }, real: { pts: 17, t3c: 2, t3i: 3 } }] };
const r = V.resumenPlan(plan);
const html = V.planHtml(plan);
const cuenta = (e) => (html.match(new RegExp('data-pp-fila="' + e + '"', 'g')) || []).length;
check('el titular cuenta exactamente las filas visibles', cuenta('ok') === r.ok && cuenta('me') === r.me && cuenta('no') === r.no, [r.ok, r.me, r.no, cuenta('ok'), cuenta('me'), cuenta('no')].join());
check('dos columnas, margen y quiebre; la foda informativa no cuenta', r.total === r.nuestro.length + r.ellos.length + 2 && r.total === 8, r.total);
check('el titular usa la misma función', html.indexOf(r.ok + ' de ' + r.total + ' cumplidos, ' + r.me + ' a medias y ' + r.no + ' no') > 0);
const fila = (lado, q) => r[lado].find(x => x.que.indexOf(q) === 0);
check('«o más» en el tiro nuestro y «o menos» en el de ellos', /o más$/.test(fila('nuestro', 'Tiro (').buscado) && /o menos$/.test(fila('ellos', 'Tiro (').buscado));
check('en pérdidas al revés', /o menos$/.test(fila('nuestro', 'Pérdidas').buscado) && /o más$/.test(fila('ellos', 'Pérdidas').buscado));
check('del rival se busca dejarlo afuera', fila('ellos', 'Tiros de campo').buscado === 'más de 63' || /más de/.test(fila('ellos', 'Tiros de campo').buscado));
const redondeo = V.resumenPlan({ ok: true, filas: [{ bloque: 'volumen', titulo: 'Nuestro volumen', datos: { items: [{ id: 'tc', dir: 'min', umbral: 73.4, real: 73, cumple: false, tono: 'aviso' }] } }] });
check('el número redondeado no contradice el veredicto', redondeo.nuestro[0].buscado === '73,4 o más', redondeo.nuestro[0].buscado);
check('sin plan, vacío', V.resumenPlan(null).total === 0 && V.resumenPlan({ ok: false }).total === 0);

bloque('QUÉ AJUSTAR');
const l = V.ajustar({ propio: P, riv: R, factores: factores(P, R), a: {}, plan: { interior: { lectura: 'x' } }, habituales: { t2P: .6, t3P: .3, t1P: .8 } });
check('tope de 4 y 5', l.mantener.length <= 4 && l.corregir.length <= 5 && l.mantener.length && l.corregir.length);
check('cada ítem trae número, referencia, título y dato', l.mantener.concat(l.corregir).every(x => x.valor && x.ref && x.titulo && x.linea && x.corto));
check('un factor parejo no se manda a corregir', !V.ajustar({ propio: P, riv: R, factores: factores(P, R, { 'RO%': { propio: .18, rival: .185, gano: false } }), a: {}, habituales: {} }).corregir.some(x => x.id === 'rebote'));
check('sin nada, se dice en una línea', /no queda un punto claro/.test(V.fraseAjustar({ mantener: [], corregir: [] })));
check('la frase nombra hasta dos de cada lista', /^Mantener .+\. Corregir .+\.$/.test(V.fraseAjustar(l)), V.fraseAjustar(l));

bloque('FUERA DE LO HABITUAL Y «QUIÉNES»');
const a = { propios: [dev(P, 0, 'PTS', 30, 10, 3), dev(P, 0, 'RT', 9, 3, 2.5), dev(P, 1, 'RT', 9, 3, 2), dev(P, 2, 'AST', 7, 2, 2), dev(P, 3, 'PTS', 1, 9, -2), dev(P, 4, 'PTS', 20, 8, 2), dev(P, 5, 'PTS', 18, 8, 1.6)],
  rivales: [dev(R, 0, 'PTS', 25, 10, 3), dev(R, 1, 'PTS', 22, 10, 2), dev(R, 2, 'AST', 6, 1, 2), dev(R, 3, 'RT', 12, 4, 2)] };
const fz = V.fuera(a, P, R);
check('5 nuestros y 3 de ellos como mucho, sin repetir', fz.nuestros.length === 5 && fz.ellos.length === 3 && new Set(fz.nuestros.map(x => x.clave)).size === 5);
check('la frase de box no dice quién jugó con quién', /hizo 18 puntos\./.test(V.fraseBox(P, fz.nuestros)) && !/juntos|Con /.test(V.fraseBox(P, fz.nuestros)));
const empate = equipo('X', {}, [{ NOMBRES: 'UNO, A', PTS: 13 }, { NOMBRES: 'DOS, B', PTS: 13 }]);
check('dos goleadores empatados se nombran juntos', V.fraseBox(empate, []) === 'Uno y Dos hicieron 13 puntos cada uno.', V.fraseBox(empate, []));

bloque('LO DEL PLAY-BY-PLAY');
const pp = { rival: 'PIVOT INTERNO', linea: [[0, 0, 0], [60, 2, 0], [600, 2, 5], [900, 8, 5], [1200, 8, 8], [1800, 8, 12]],
  nombres: { 1: ['UNO, A', '4'], 2: ['DOS, B', '7'], 9: ['RIVAL, C', '0'], 10: ['GEMELO, D', '1'], 11: ['GEMELO, D', '2'] }, ids: [1, 2, 9, 10, 11], tramos: [[0, 2400, [0, 1], [2, 3, 4]]] };
const mo = V.momentos(pp);
check('minutos arriba y abajo', mo.arriba === Math.round((600 - 60 + 1200 - 900) / 60) && mo.abajo === Math.round((900 - 600 + 2400 - 1800) / 60), JSON.stringify(mo));
check('cambios de líder y empates', mo.cambios === 3 && mo.empates === 1, mo.cambios + ' ' + mo.empates);
check('sin línea, nada', V.momentos({}) === null && V.conQuienFrase({}, null) === null);
const paq = { equipo: 'TIRADOR ELITE', fuente: 'gesdeportiva', jugadores: {}, partidosPbp: [] };
const curva = V.curvaHtml(paq, pp, [{ t0: 600, t1: 900, pts: 8, nuestra: true }]);
check('la curva trae máxima, mínima y la ráfaga', /Máxima: \+3/.test(curva) && /Mínima: −4/.test(curva) && /Ráfaga 8-0/.test(curva));
check('y nada roto', !/undefined|NaN|\bnull\b/.test(curva.replace('seguir(null,this)', '')));
const fotos = V.fotosDelPaquete(paq, Object.assign({}, pp, { nombres: pp.nombres }));
check('fotos de los dos equipos', Array.from(fotos.keys()).some(k => k.startsWith('favor|')) && Array.from(fotos.keys()).some(k => k.startsWith('contra|')), Array.from(fotos.keys()).join());
check('con homónimos no se adivina', !fotos.has('contra|' + SGADD.clavePersona('GEMELO, D')));

bloque('LA VISTA');
const SEC = { momentum: '<div id="momentumPartido">m</div>', plan: '<div id="planRealidad">p</div>', decision: '<div id="decisionPartido">d</div>', boxPartido: '<div id="boxPartido">b</div>',
  factores: '<div id="factoresBento">f</div>', radar: '', avanzadas: '<div id="avanzadasPartido">a</div>', perfil: '<div id="perfilTiro">t</div>', mapa: '<div id="mapaTiroPartido">m</div>',
  reloj: '<div id="relojPartido">r</div>', lectura: '<div id="lecturaPartido">l</div>', conQuien: '<div id="conQuienPartido">c</div>', rotaciones: '<div id="rotacionesPartido">r</div>',
  quintetos: '<div id="quintetosPartido">q</div>', box: '<div id="boxScores">b</div>', focos: '<div id="focosPartido">f</div>', proximo: '<div id="proximoCruce">x</div>' };
function armar(o_) {
  const propio = o_.propio, riv = o_.riv;
  const m = V.modelo({ propio: propio, riv: riv, a: o_.a || a, factores: riv ? factores(propio, riv) : [], planReal: o_.plan, habituales: hab, serie: o_.serie || [3, -4, 8], dec: o_.dec });
  return { m: m, html: V.vista({ m: m, propio: propio, riv: riv, conPbp: !!o_.pbp, logo: () => null, avanzadas: { pos: 74 }, montaje: (t) => '<div class="pbp-montaje" data-pbp-tipo="' + t + '"></div>', sec: o_.sec || SEC }) };
}
const limpio = (h) => !/undefined|NaN|\bnull\b|>\s*—\s*</.test(h);
const conTodo = armar({ propio: conQ(equipo('TIRADOR ELITE', { T3C: 12 }), [25, 20, 19, 24]), riv: conQ(equipo('PIVOT INTERNO', { T3C: 7 }), [18, 20, 18, 21]), plan: plan });
check('cuatro bloques y la navegación', (conTodo.html.match(/<section class="pp-bloque"/g) || []).length === 4 && /data-pp-ir="pp-ajustar"/.test(conTodo.html) && !/href="#/.test(conTodo.html));
const unaVez = (h, sin) => Object.keys(SEC).filter(k => sin.indexOf(k) < 0).every((k) => { const id = (SEC[k].match(/id="(\w+)"/) || [])[1]; return !id || h.split('id="' + id + '"').length === 2; });
check('cada sección queda UNA vez, con su id (sin pbp)', unaVez(conTodo.html, ['conQuien']));
check('los cuartos con su id y el parcial', /id="cuartosPartido"/.test(conTodo.html) && /Parcial de Tirador Elite/.test(conTodo.html));
check('sin pbp: previsto contra real y la temporada', /Lo previsto contra lo real/.test(conTodo.html) && /Este partido en la temporada/.test(conTodo.html) && />Quiénes</.test(conTodo.html));
check('avatares de los DOS equipos', /data-pp-lado="favor"/.test(conTodo.html) && /data-pp-lado="contra"/.test(conTodo.html) && /uni-avatar/.test(conTodo.html));
check('sin nada roto', limpio(conTodo.html));
const conCurva = armar({ propio: P, riv: R, pbp: true });
check('con pbp: la curva, «Con quién» y los KPI escondidos hasta que lleguen', /data-pbp-tipo="partido-curva"/.test(conCurva.html) && />Con quién</.test(conCurva.html) && /data-pp-kpi="minutos" hidden/.test(conCurva.html) && !/Cómo se repartieron/.test(conCurva.html));
check('cada sección queda UNA vez, con su id (con pbp; el box de la card de box es del modo sin pbp)', unaVez(conCurva.html, []));
check('sin cuartos no hay grilla', !/cuartosPartido/.test(conCurva.html));
const solo = armar({ propio: P, riv: null, a: { propios: [], rivales: [] }, serie: [], sec: {} });
check('sin rival cargado: nada de rival y nada roto', limpio(solo.html) && !/Los de ellos|Quién tuvo más|Los cuatro factores|De dónde salieron/.test(solo.html));
check('sin contenido no queda un «Detalle» vacío', !/pp-det|pp-dt0/.test(solo.html));
const malo = equipo('<img src=x onerror=1>', {}, [{ NOMBRES: '"><script>, X', PTS: 30, MIN: 30 }]);
const xss = armar({ propio: malo, riv: equipo("O'BRIEN", {}), a: { propios: [dev(malo, 0, 'PTS', 30, 5, 3)], rivales: [] } });
check('los nombres se escapan', !/<script>|<img src=x/.test(xss.html) && /&lt;img/.test(xss.html));
const perfil = V.perfilTiroHtml([{ lado: 'p', nombre: 'A', perfil: { zonas: [{ label: '2 puntos', intentos: 40, convertidos: 20, pct: .5, delta: .02, convLiga: 19 }] } }, { lado: 'r', nombre: 'B', perfil: { zonas: [{ label: '2 puntos', intentos: 20, convertidos: 10, pct: .5, delta: null, convLiga: null }] } }]);
check('perfil de tiro con la misma escala y su id', /id="perfilTiro"/.test(perfil) && /pp-ti" style="width:100\.0%/.test(perfil) && /pp-ti" style="width:50\.0%/.test(perfil) && limpio(perfil));

bloque('A FUERZA BRUTA (3000 partidos al azar)');
let semilla = 7;
const azar = (a_, b) => { semilla = (semilla * 48271) % 2147483647; return a_ + semilla % (b - a_ + 1); };
const fallas = { suma: 0, signo: 0, plan: 0, roto: 0, topes: 0 };
for (let n = 0; n < 3000; n++) {
  const lado = (nombre) => equipo(nombre, { T2C: azar(5, 30), T2I: azar(30, 50), T3C: azar(0, 16), T3I: azar(16, 35), T1C: azar(0, 20), T1I: azar(20, 30), RO: azar(0, 20), PP: azar(3, 25) });
  const p = lado('TIRADOR ELITE'), q = lado('PIVOT INTERNO');
  const d = V.margenDe(p, q);
  if (azar(0, 1)) { const partir = (t) => { const x = Math.floor(t / 4); return [x + azar(-6, 6), x, x, 0].map((v, i, l_) => i === 3 ? t - l_[0] - 2 * x : v); }; conQ(p, partir(p.fila.PTS)); conQ(q, partir(q.fila.PTS)); }
  const tono = () => ['pos', 'aviso', 'neg'][azar(0, 2)];
  const pl = { ok: true, filas: [duelo('eFG%', false, { contra: azar(40, 60) / 100, real: azar(40, 60) / 100, tono: tono() }, { contra: .5, real: .5, tono: tono() }), { bloque: 'margen', datos: { antes: azar(-20, 20) + .3, real: d, tono: tono() } }] };
  const t = armar({ propio: p, riv: q, plan: azar(0, 1) ? pl : null, pbp: azar(0, 1) });
  const m = t.m;
  if (m.origen && m.origen.tipos.reduce((s_, x) => s_ + x.dif, 0) !== d) fallas.suma++;
  const frases = m.frases.que + ' ' + m.frases.porque;
  if ((d > 0 && /Se perdió/.test(m.frases.que + m.frases.porque.slice(0, 9))) || (d < 0 && /Se ganó/.test(m.frases.que + m.frases.porque.slice(0, 9))) || (!d && /Se (ganó|perdió) por/.test(frases))) fallas.signo++;
  const vis = (V.planHtml(pl).match(/data-pp-fila=/g) || []).length;
  if (vis !== V.resumenPlan(pl).total) fallas.plan++;
  if (!limpio(t.html)) fallas.roto++;
  if (m.ajustar.mantener.length > 4 || m.ajustar.corregir.length > 5 || m.fuera.nuestros.length > 5 || m.fuera.ellos.length > 3) fallas.topes++;
}
check('la suma por tipo es siempre el margen', !fallas.suma, fallas.suma);
check('ninguna frase contradice el signo', !fallas.signo, fallas.signo);
check('el titular del plan es igual a las filas visibles', !fallas.plan, fallas.plan);
check('nunca undefined, NaN ni null en el HTML', !fallas.roto, fallas.roto);
check('las listas respetan su tope', !fallas.topes, fallas.topes);

bloque('EL CABLEADO');
const index = fs.readFileSync('./index.html', 'utf8'), eq = fs.readFileSync('./js/sgadd-equipos.js', 'utf8'), pbpJs = fs.readFileSync('./js/sgadd-pbp.js', 'utf8');
check('el módulo carga antes que Equipos', index.indexOf('js/sgadd-postpartido.js') > 0 && index.indexOf('js/sgadd-postpartido.js') < index.indexOf('js/sgadd-equipos.js'));
check('la curva es un montaje más y el momentum no la repite', /'partido-curva'/.test(pbpJs) && /sinGrafico: true/.test(pbpJs));
check('el paquete completa la vista y lo vacío se poda', /SGADD_POSTPARTIDO\.completar\(/.test(pbpJs) && /SGADD_POSTPARTIDO\.podar\(/.test(pbpJs));
check('el respaldo repinta en modo box score', /equiposDetallePartido\(idx, e, EQUIPOS\.partido, \{ sinPbp: true \}\)/.test(eq));
check('el papel abre todo, espera las fotos y vuelve como estaba', /SGADD_POSTPARTIDO\.desplegar\(\)/.test(eq) && /esperarImagenes\(/.test(eq) && /SGADD_POSTPARTIDO\.replegar\(\)/.test(eq));
check('en el papel los bloques se pueden partir y las cards no', /\.pp-det \{ break-inside: auto !important/.test(index) && /\.pp-cabeza \{ display: inline-block/.test(index));
check('la navegación no va al papel y no toca el hash', /class="pp-nav" data-no-print/.test(conTodo.html) && !/location\.hash\s*=/.test(fs.readFileSync('./js/sgadd-postpartido.js', 'utf8')));

console.log('\n' + '─'.repeat(70));
console.log(ok + ' ok · ' + fail + ' fallas');
process.exit(fail ? 1 : 0);
