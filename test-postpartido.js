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
check('por cantidad y no por puntería', V.porQue({ margen: 5, origen: o, tc: { p: { i: 80, efg: .4 }, r: { i: 65, efg: .5 } } }) === 'Se ganó por cantidad, no por puntería: 15 tiros de campo más, con peor eFG%.');
check('en derrota, espejado', /Se perdió por cantidad.*menos, con mejor eFG%/.test(V.porQue({ margen: -5, origen: V.origenDe(R, P, -15) || o, tc: { p: { i: 60, efg: .55 }, r: { i: 75, efg: .45 } } })));
check('sin origen, sin frase', V.porQue({ margen: 4, origen: null }) === '');

bloque('EL AVISO «CUIDADO»');
const hab = { t3P: 0.3, t3R: 0.3, nP: 10, nR: 10 };
const aviso = V.ojo({ propio: P, riv: R, margen: margen, habituales: hab, factores: [] });
check('triples muy por encima de lo habitual', aviso && aviso.lado === 'p' && aviso.dif === 12 - Math.round(.3 * 24), JSON.stringify(aviso));
check('también cuando entró MENOS', (V.ojo({ propio: equipo('A', { T3C: 2 }), riv: R, margen: -6, habituales: hab, factores: [] }) || {}).dif < 0);
check('sin habitual no hay aviso', V.ojo({ propio: P, riv: R, margen: margen, habituales: {}, factores: [] }) === null);
check('una diferencia chica no avisa', V.ojo({ propio: equipo('A', { T3C: 8 }), riv: R, margen: 4, habituales: hab, factores: [] }) === null);
check('pérdidas del rival 8 puntos sobre lo suyo', (V.ojo({ propio: equipo('A', { T3C: 7 }), riv: R, margen: 4, habituales: hab, factores: factores(P, R, { 'PP%': { rival: .25, habitualRival: .14 } }) }) || {}).tipo === 'perdidas');

check('con menos de 3 partidos previos de esa muestra no hay aviso', V.ojo({ propio: P, riv: R, margen: margen, habituales: { t3P: .3, t3R: .3, nP: 2, nR: 2 }, factores: factores(P, R, { 'PP%': { rival: .3, habitualRival: .14 } }) }) === null
  && V.ojo({ propio: P, riv: R, margen: margen, habituales: { t3P: .3, t3R: .3, nP: 3, nR: 0 }, factores: [] }).lado === 'p');
{
  const m = { margen: 6, ojo: V.ojo({ propio: equipo('A', { T3C: 7 }), riv: R, margen: 6, habituales: hab, factores: factores(P, R, { 'PP%': { rival: .25, habitualRival: .14 } }) }) };
  const h = V.vista({ m: Object.assign(V.modelo({ propio: P, riv: R, habituales: hab, factores: [] }), { ojo: m.ojo }), propio: P, riv: R, conPbp: true, montaje: () => '', sec: {} });
  check('en el aviso de pérdidas no se habla de rebotes', /las pérdidas del rival/.test(h) && !/no descuenta rebotes/.test(h));
}

bloque('«SE ROMPIÓ» SOLO SI NO SE VOLVIÓ A DISCUTIR (1)');
const rota = { margen: 10, cuartos: { p: [30, 10, 20, 20], r: [18, 24, 14, 14] } };
check('parcial grande pero el ganador quedó abajo después: neutra', V.quePaso(rota) === 'Se ganó por 10. El mejor cuarto fue el primero: 30 a 18.', V.quePaso(rota));
check('en derrota es «el peor», nosotros-ellos', V.quePaso({ margen: -6, cuartos: { p: [18, 24, 14, 25], r: [20, 14, 18, 35] } }) === 'Se perdió por 6. El peor cuarto fue el último: 25 a 35.', V.quePaso({ margen: -6, cuartos: { p: [18, 24, 14, 25], r: [20, 14, 18, 35] } }));
check('dos parciales empatados en el máximo: no se elige uno', V.quePaso({ margen: 10, cuartos: { p: [30, 30, 10, 20], r: [20, 20, 20, 20] } }) === 'Se ganó por 10.');
{
  const col = (p, r) => V.cuartosHtml({ margen: p.reduce((a_, v, i) => a_ + v - r[i], 0), nombres: { p: 'A', r: 'B' }, cuartos: { p: p, r: r, rotulos: ['1C', '2C', '3C', '4C'] } }, P, R);
  check('el resaltado marca la columna de la frase, y con empate ninguna', (col([30, 10, 20, 20], [18, 24, 14, 14]).match(/pp-qg/g) || []).length > 0 && !/pp-qg/.test(col([30, 30, 10, 20], [20, 20, 20, 20])));
  check('si la frase es la de la previa, no hay columna resaltada', !/pp-qg/.test(V.cuartosHtml(Object.assign({ previsto: 8, nombres: { p: 'A', r: 'B' } }, rota, { cuartos: Object.assign({ rotulos: ['1C', '2C', '3C', '4C'] }, rota.cuartos) }), P, R)));
}
check('margen menor a 8 nunca «se rompió»', !/rompió/.test(V.quePaso({ margen: 7, cuartos: { p: [30, 20, 20, 20], r: [19, 22, 21, 21] } })));
check('un cuarto de 8 o más que no llega a la mitad del margen no se nombra', V.quePaso({ margen: 30, cuartos: { p: [28, 22, 20, 20], r: [20, 13, 13, 12] } }) === 'Se ganó por 30.'
  && V.quePaso({ margen: 30, previsto: 12, cuartos: { p: [28, 22, 20, 20], r: [20, 13, 13, 12] } }) === 'Se ganó por 30; la previa daba +12.');
check('cerca de la previa gana al mejor cuarto', V.quePaso(Object.assign({ previsto: 8 }, rota)) === 'Se ganó por 10, cerca de lo que daba la previa (+8).', V.quePaso(Object.assign({ previsto: 8 }, rota)));
check('y «se rompió» gana a la previa', /se rompió/.test(V.quePaso({ margen: 14, previsto: 13, cuartos: { p: [20, 30, 18, 18], r: [19, 18, 18, 17] } })));
check('previa lejos: primero el cuarto', /El mejor cuarto fue el primero/.test(V.quePaso(Object.assign({ previsto: -3 }, rota))));
check('sin parcial de 8 del ganador, la previa', V.quePaso({ margen: 10, previsto: 9, cuartos: { p: [20, 20, 20, 20], r: [18, 17, 17, 18] } }) === 'Se ganó por 10, cerca de lo que daba la previa (+9).');
check('con la línea: un empate después del cuarto lo desmiente', V.seDiscutio([[0, 0, 0], [500, 20, 8], [900, 30, 30], [2400, 80, 66]], 0, 14) === true
  && V.seDiscutio([[0, 0, 0], [500, 20, 8], [900, 30, 25], [2400, 80, 66]], 0, 14) === false);
check('y el paquete cambia la frase por la neutra', /data-pp-rompio/.test(V.vista({ m: V.modelo({ propio: conQ(equipo('A', { T3C: 12 }), [30, 21, 20, 19]), riv: conQ(equipo('B', { T3C: 7 }), [15, 20, 20, 20]), factores: [] }), propio: P, riv: R, montaje: () => '', sec: {} })));

bloque('CANTIDAD O PUNTERÍA (2)');
const orig = (t3, t2, t1) => ({ tipos: [{ id: 'T2', dif: t2 }, { id: 'T3', dif: t3 }, { id: 'T1', dif: t1 }] });
const punteria = { margen: -9, origen: orig(-9, -2, 2), tc: { p: { i: 78, efg: .359 }, r: { i: 65, efg: .483 } } };
check('derrota por puntería, con prioridad sobre «en los triples»', V.porQue(punteria) === 'Se perdió por puntería, no por cantidad: 13 tiros de campo más, con 35,9 % de eFG contra 48,3 %.', V.porQue(punteria));
check('si la derrota la explican los libres, no se habla de puntería', !/puntería/.test(V.porQue(Object.assign({}, punteria, { origen: orig(0, -1, -8) }))));
check('«por cantidad» exige que los puntos de campo sean el mayor aporte', !/cantidad/.test(V.porQue({ margen: 9, origen: orig(0, 2, 7), tc: { p: { i: 80, efg: .4 }, r: { i: 65, efg: .5 } } }))
  && !/cantidad/.test(V.porQue({ margen: 9, origen: orig(-3, -1, 13), tc: { p: { i: 80, efg: .4 }, r: { i: 65, efg: .5 } } })));
check('y dice «peor eFG%»', /con peor eFG%\./.test(V.porQue({ margen: 9, origen: orig(6, 2, 1), tc: { p: { i: 80, efg: .4 }, r: { i: 65, efg: .5 } } })));

bloque('MANTENER NO ELOGIA LO QUE ESTUVO PEOR (3)');
{
  const ids = (f, p, q) => { const x = V.ajustar({ propio: p, riv: q, factores: f, a: {}, habituales: {} }); return x.mantener.concat(x.corregir).map(y => y.id); };
  const peor = factores(P, R, { 'PP%': { propio: .16, rival: .22, habitual: .12, habitualRival: .22 }, 'RO%': { propio: .30, rival: .22, habitual: .40, gano: true } });
  const r_ = ids(peor, P, R);
  check('ni «cuidar la pelota» ni «ir al rebote» si fue peor que lo habitual', r_.indexOf('cuidar') < 0 && r_.indexOf('ro') < 0, r_.join());
  const pocos = equipo('A', { T1I: 12, T1C: 9 }), muchos = equipo('B', { T1I: 25, T1C: 9 });
  const linea = factores(P, R, { 'RTL%': { propio: .3, rival: .2, habitual: .25, gano: true } });
  check('«atacar la línea» exige haber tirado más libres', ids(linea, pocos, muchos).indexOf('atacar') < 0 && ids(linea, muchos, pocos).indexOf('atacar') >= 0);
  const regala = factores(P, R, { 'RTL%': { propio: .1, rival: .35, gano: false } });
  check('«no mandarlos a la línea» exige que ellos hayan tirado más', ids(regala, muchos, pocos).indexOf('linea') < 0 && ids(regala, pocos, muchos).indexOf('linea') >= 0);
}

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
const lim = V.resumenPlan({ ok: true, filas: [duelo('eFG%', false, { contra: .5, real: .5000001, tono: 'aviso' }, { contra: .529, real: .5291, tono: 'neg' })] });
check('lo buscado y lo que salió con los mismos decimales (9)', lim.ellos[0].buscado === '52,90 o menos' && lim.ellos[0].salio === '52,91', JSON.stringify(lim.ellos[0]));
check('y si aun así son iguales, «justo en el límite»', lim.nuestro[0].buscado === 'justo en el límite', JSON.stringify(lim.nuestro[0]));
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

check('pisos de volumen: 2 asistencias no se nombran (4)', !/asistenc/.test(V.fraseBox(P, [{ clave: 'x', nombre: 'Z', id: 'AST', valor: 2, z: 3, fila: {} }])));
{
  const q = equipo('X', {}, [{ NOMBRES: 'UNO, A', PTS: 20, RT: 2 }, { NOMBRES: 'DOS, B', PTS: 5, RT: 9, RO: 6 }, { NOMBRES: 'TRES, C', PTS: 4, RT: 3 }]);
  check('el reboteador único de 7 o más se nombra (5)', V.fraseBox(q, []) === 'Uno hizo 20 puntos. Dos tomó 9 rebotes, 6 ofensivos.', V.fraseBox(q, []));
}

bloque('FUERA DE LO HABITUAL (14 y 15)');
{
  const marca_ = (media, z) => ({ media: media, z: z, atipico: Math.abs(z) >= 1.5 });
  const x = (marcas, otras, fila) => ({ fila: fila, fiable: true, marcas: marcas, otras: otras || {}, destacado: null });
  const r12 = x({ PTS: marca_(5, 1.6) }, {}, { NOMBRES: 'DOCE, A', PTS: 12 });
  const rec = (n) => x({}, { PR: marca_(1.3, 4) }, { NOMBRES: n + ', B', PR: 5 });
  const f2 = V.fuera({ propios: [], rivales: [rec('UNO'), rec('DOS'), rec('TRES'), r12] }, P, R);
  check('12 puntos (promedio 5) no pierde su lugar ante recuperos con más z', f2.ellos[0].id === 'PTS' && f2.ellos.length === 3, f2.ellos.map(y => y.id).join());
  const tres = V.fuera({ propios: [], rivales: [r12, x({ PTS: marca_(5, 2) }, {}, { NOMBRES: 'A, A', PTS: 12 }), x({ AST: marca_(1, 2) }, {}, { NOMBRES: 'C, C', AST: 4 }), rec('UNO')] }, P, R);
  check('con 3 principales, pérdidas y recuperos no entran', tres.ellos.length === 3 && !tres.ellos.some(y => y.id === 'PR'));
  check('mínimos de diferencia: PTS 4, RT 3, AST 2, PR/PP 3', V.destacadoDe(x({ PTS: marca_(5, 3) }, null, { PTS: 8 })) === null
    && V.destacadoDe(x({ RT: marca_(2, 3) }, null, { RT: 4 })) === null && V.destacadoDe(x({ AST: marca_(1, 3) }, null, { AST: 2 })) === null
    && V.destacadoDe(x({}, { PP: marca_(1, 3) }, { PP: 3 })) === null && V.destacadoDe(x({ PTS: marca_(5, 3) }, null, { PTS: 9 })).clave === 'PTS');
  check('PLAYS solo si no hay otra', V.destacadoDe(x({ PLAYS: marca_(5, 4), PTS: marca_(8, 1.6) }, null, { PTS: 20, PLAYS: 18 })).clave === 'PTS'
    && V.destacadoDe(x({ PLAYS: marca_(5, 4) }, null, { PLAYS: 18 })).clave === 'PLAYS');
  check('pérdidas y recuperos cuentan antes que PLAYS', V.destacadoDe(x({ PLAYS: marca_(5, 4) }, { PP: marca_(1, 2) }, { PLAYS: 18, PP: 6 })).clave === 'PP');
  const vacio_ = V.fuera({ propios: [], rivales: [x({ PTS: marca_(9.5, .2) }, {}, R.box[0])] }, P, R);
  check('sin rivales atípicos van sus 3 goleadores', vacio_.goleadores && vacio_.ellos.length === 3 && vacio_.ellos[0].valor === 18 && vacio_.ellos[0].media === 9.5 && vacio_.ellos[1].media === null);
  const m = V.modelo({ propio: P, riv: R, a: { propios: [dev(P, 0, 'PTS', 19, 5, 3), dev(P, 1, 'AST', 5, 1, 3)], rivales: [dev(R, 0, 'PTS', 38, 10, 3)] }, factores: [] });
  const h = V.vista({ m: m, propio: P, riv: R, montaje: () => '', sec: {} });
  const anchos = (h.match(/data-pp-fuera[\s\S]*?pp-b[nr]" style="width:[\d.]+/g) || []).map(t => +t.split('width:')[1]);
  check('misma escala por dato entre nuestros y ellos', anchos.length === 3 && Math.abs(anchos[0] - anchos[2] / 2) < .2 && anchos[1] !== anchos[0], anchos.join());
  const sinAt = V.vista({ m: V.modelo({ propio: P, riv: R, a: { propios: [], rivales: [] }, factores: [] }), propio: P, riv: R, montaje: () => '', sec: {} });
  check('con su título', /Los de ellos · sus goleadores/.test(sinAt) && !/undefined|NaN/.test(sinAt));
}

bloque('LO DEL PLAY-BY-PLAY');
{
  const h = V.curvaHtml({ equipo: 'A' }, { linea: [[0, 0, 0], [600, 20, 9], [2400, 60, 50]] }, [{ t0: 0, t1: 600, pts: 11, nuestra: true, swing: true }]);
  check('el respaldo de quiebres no dice «Ráfaga N-0» (7)', /\+11 en este tramo/.test(h) && !/Ráfaga 11-0/.test(h));
}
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
  const m = V.modelo({ propio: propio, riv: riv, a: o_.a || a, factores: o_.factores || (riv ? factores(propio, riv) : []), planReal: o_.plan, habituales: hab, serie: o_.serie || [3, -4, 8], dec: o_.dec });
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
const fallas = { suma: 0, signo: 0, plan: 0, roto: 0, topes: 0, rompio: 0, parcial: 0, causa: 0, tonos: 0, elogio: 0 };
let dichas = 0;
for (let n = 0; n < 3000; n++) {
  const lado = (nombre) => equipo(nombre, { T2C: azar(5, 30), T2I: azar(30, 50), T3C: azar(0, 16), T3I: azar(16, 35), T1C: azar(0, 20), T1I: azar(20, 30), RO: azar(0, 20), PP: azar(3, 25) });
  const p = lado('TIRADOR ELITE'), q = lado('PIVOT INTERNO');
  const d = V.margenDe(p, q);
  if (azar(0, 1)) { const partir = (t) => { const x = Math.floor(t / 4); return [x + azar(-6, 6), x, x, 0].map((v, i, l_) => i === 3 ? t - l_[0] - 2 * x : v); }; conQ(p, partir(p.fila.PTS)); conQ(q, partir(q.fila.PTS)); }
  /* El tono sale de los NÚMEROS, como en el motor: contra lo que concede el otro y contra el habitual. */
  const par = (arriba) => {
    const contra = azar(1000, 6000) / 10000, antes = azar(1000, 6000) / 10000, real = azar(0, 1) ? contra + azar(-12, 12) / 10000 : azar(1000, 6000) / 10000;
    const le = (v) => (arriba ? real >= v : real <= v);
    return { contra: contra, real: real, tono: le(contra) ? 'pos' : le(antes) ? 'aviso' : 'neg' };
  };
  const vol = (dir, nuestro) => {
    const umbral = azar(100, 800) / 10, real = azar(0, 1) ? Math.round(umbral) : azar(5, 85);
    const dentro = dir === 'max' ? real <= umbral : real >= umbral, cumple = nuestro ? dentro : !dentro;
    return { id: 'tc', dir: dir, umbral: umbral, real: real, cumple: cumple, tono: cumple ? 'pos' : 'neg' };
  };
  const inv = !!azar(0, 1);
  const pl = { ok: true, filas: [duelo(inv ? 'PP%' : 'eFG%', inv, par(!inv), par(inv)), { bloque: 'volumen', titulo: 'Nuestro volumen', datos: { items: [vol(azar(0, 1) ? 'max' : 'min', true)] } }, { bloque: 'volumen', titulo: 'Volumen del rival', datos: { items: [vol(azar(0, 1) ? 'max' : 'min', false)] } }, { bloque: 'margen', datos: { antes: azar(-20, 20) + .3, real: d, tono: d > 0 ? 'pos' : 'neg' } }] };
  const tasa = () => azar(10, 45) / 100;
  const fx = factores(p, q).map((f) => Object.assign(f, { propio: tasa(), rival: tasa(), habitual: tasa(), habitualRival: tasa() }));
  fx.forEach((f) => { f.gano = f.inv ? f.propio < f.rival : f.propio > f.rival; });
  const t = armar({ propio: p, riv: q, factores: fx, plan: azar(0, 1) ? pl : null, pbp: azar(0, 1) });
  const m = t.m;
  if (m.origen && m.origen.tipos.reduce((s_, x) => s_ + x.dif, 0) !== d) fallas.suma++;
  const frases = m.frases.que + ' ' + m.frases.porque;
  if ((d > 0 && /Se perdió/.test(m.frases.que + m.frases.porque.slice(0, 9))) || (d < 0 && /Se ganó/.test(m.frases.que + m.frases.porque.slice(0, 9))) || (!d && /Se (ganó|perdió) por/.test(frases))) fallas.signo++;
  const vis = (V.planHtml(pl).match(/data-pp-fila=/g) || []).length;
  if (vis !== V.resumenPlan(pl).total) fallas.plan++;
  if (!limpio(t.html)) fallas.roto++;
  /* Lo que se ve no contradice el ✓/✗. */
  const rp = V.resumenPlan(pl);
  rp.nuestro.concat(rp.ellos).forEach((x) => {
    if (x.buscado === 'justo en el límite') return;
    const num = (v) => Number(String(v).replace(/[^\d,]/g, '').replace(',', '.'));
    const b = num(x.buscado), sv = num(x.salio);
    const cumple = /o más/.test(x.buscado) ? sv >= b : /o menos/.test(x.buscado) ? sv <= b : /más de/.test(x.buscado) ? sv > b : sv < b;
    if (cumple !== (x.estado === 'ok')) fallas.tonos++;
  });
  if (/se rompió/.test(m.frases.que)) {
    const c = m.cuartos; let acc = 0, desde = m.rompio.q;
    for (let i = 0; i < 4; i++) { acc += (c.p[i] - c.r[i]) * Math.sign(d); if (i >= desde && acc <= 0) fallas.rompio++; }
    if (Math.abs(d) < 8) fallas.rompio++;
  }
  const dicho = /(se rompió en el|cuarto fue el) (\S+?)(?: cuarto)?:/.exec(m.frases.que);
  if (dicho) {
    const i = { primer: 0, primero: 0, segundo: 1, tercer: 2, tercero: 2, 'último': 3 }[dicho[2]];
    const g = m.cuartos.p.slice(0, 4).map((v, k) => (v - m.cuartos.r[k]) * Math.sign(d));
    if (!g.every((v, k) => k === i || v < g[i])) fallas.parcial++;
    dichas++;
  }
  const o_ = m.origen;
  if (o_ && /cantidad|puntería/.test(m.frases.porque)) {
    const ap = (ids) => o_.tipos.filter(x => ids.indexOf(x.id) >= 0).reduce((s_, x) => s_ + x.dif * Math.sign(d), 0);
    if (!(ap(['T2', 'T3']) > 0 && ap(['T2', 'T3']) > ap(['T1']))) fallas.causa++;
  }
  m.ajustar.mantener.forEach((x) => {
    const f = (k) => m.factores.find(y => y.k === k);
    if (x.id === 'atacar' && !(p.fila.T1I > q.fila.T1I)) fallas.elogio++;
    if (x.id === 'ro' && f('RO%').propio < f('RO%').habitual) fallas.elogio++;
    if (x.id === 'cuidar' && f('PP%').propio > f('PP%').habitual) fallas.elogio++;
  });
  if (m.ajustar.corregir.some(x => x.id === 'linea') && !(q.fila.T1I > p.fila.T1I)) fallas.elogio++;
  if (m.ajustar.mantener.length > 4 || m.ajustar.corregir.length > 5 || m.fuera.nuestros.length > 5 || m.fuera.ellos.length > 3) fallas.topes++;
}
check('la suma por tipo es siempre el margen', !fallas.suma, fallas.suma);
check('ninguna frase contradice el signo', !fallas.signo, fallas.signo);
check('el titular del plan es igual a las filas visibles', !fallas.plan, fallas.plan);
check('nunca undefined, NaN ni null en el HTML', !fallas.roto, fallas.roto);
check('las listas respetan su tope', !fallas.topes, fallas.topes);
check('lo buscado, lo que salió y el ✓/✗ no se contradicen', !fallas.tonos, fallas.tonos);
check('«se rompió» nunca con el marcador discutido después', !fallas.rompio, fallas.rompio);
check('el cuarto que se nombra es el mayor parcial, sin empate', !fallas.parcial && dichas > 60, fallas.parcial + ' de ' + dichas);
check('«cantidad» o «puntería» solo cuando el campo explica el margen', !fallas.causa, fallas.causa);
check('no se elogia ni se corrige al revés de los números', !fallas.elogio, fallas.elogio);

bloque('LOS QUE MÁS DAÑARON (por daño, no por consigna)');
{
  const D = global.SGADD_PARTIDO.danioDeLaNoche;
  const j = (nombre, pre, pts, grupo, extra) => ({ nombre: nombre, grupo: grupo || null, pre: { pts: pre }, real: Object.assign({ pts: pts }, extra) });
  const de = (l, n) => D(l).find(m => m.nombre === n);
  check('el de box-out sin rebotes con 26 (previo 10,3) entra con ✗', (de([j('A', 10.3, 26, 'cristal', { ro: 0 }), j('B', 8, 15)], 'A') || {}).estado === 'no');
  check('el que no se suelta con 40 y 0 triples, también', (de([j('A', 12, 40, 'intocable', { t3c: 0 })], 'A') || {}).estado === 'no');
  const deb = de([j('DEB', undefined, 20), j('B', 8, 15)], 'DEB');
  check('el debutante goleador entra sin marca', deb && deb.estado === 'info' && deb.delta === null);
  check('el goleador por debajo de su promedio entra sin marca', (de([j('A', 25, 18), j('B', 8, 15)], 'A') || {}).estado === 'info');
  const emp = D([j('A', 20, 22), j('B', 25, 22), j('C', 2, 15), j('E', 2, 12)]);
  check('empate de goleadores: los dos, y un lugar más por delta', emp.map(m => m.nombre).join() === 'A,B,C', emp.map(m => m.nombre).join());
  check('el resto pide 4 puntos sobre lo suyo, con consigna o sin ella', D([j('TOP', 10, 30), j('B', 8, 11, 'intocable'), j('C', 8, 8)]).length === 1
    && D([j('TOP', 10, 30), j('B', 8, 12)]).length === 2);
  check('la marca sale solo de los puntos: ✗ desde previo+6 y 10, ~ por encima, nada si no', (de([j('A', 20, 25, 'intocable')], 'A') || {}).estado === 'parcial'
    && (de([j('A', 4, 10)], 'A') || {}).estado === 'no' && (de([j('A', 3, 9), j('B', 0, 20)], 'A') || {}).estado === 'parcial' && (de([j('A', 25, 25, 'intocable')], 'A') || {}).estado === 'info');
  check('ordenados por puntos de la noche', D([j('A', 1, 9), j('B', 25, 28), j('C', 1, 14)]).map(m => m.nombre).join() === 'B,C,A');
  check('con menos de 10 el goleador no entra solo por serlo', D([j('A', 9, 9)]).length === 0);
  let falla = 0;
  for (let n = 0; n < 3000; n++) {
    const l = [];
    for (let i = 0, t = azar(1, 12); i < t; i++) l.push(j('J' + i, azar(0, 3) ? azar(0, 250) / 10 : undefined, azar(0, 35)));
    const max = Math.max.apply(null, l.map(m => m.real.pts)), r_ = D(l), tops = l.filter(m => m.real.pts === max).length;
    if (max >= 10 && !l.filter(m => m.real.pts === max).every(m => r_.some(x => x.nombre === m.nombre))) falla++;
    if (r_.length > Math.max(3, tops) || r_.some(m => m.estado === 'ok')) falla++;
  }
  check('3000 noches al azar: el máximo goleador con 10 o más está siempre', !falla, falla);
  const h = V.planHtml({ ok: true, filas: [], danio: [j('VISITA, UNO', 10, 26), j('DEB, DOS', undefined, 20), j('TRES, C', 30, 18)].map((m) => Object.assign(m, { estado: m.nombre.startsWith('VISITA') ? 'no' : 'info' })) });
  const pie = h.slice(h.indexOf('data-plan-danio'));
  check('el promedio de temporada se dice una sola vez', (V.planHtml({ ok: true, filas: [], danioConTemporada: true, danio: [j('A, A', 10, 26), j('B, B', 10, 22)].map((m) => Object.assign(m, { estado: 'no' })) }).match(/promedio de temporada/g) || []).length === 1
    && !/promedio de temporada/.test(pie));
  check('sin marca no se pinta ni ✓ ni ~, y sin previo se dice', /sin promedio previo/.test(pie) && !/✓|~/.test(pie) && (pie.match(/✗/g) || []).length === 1);
}

bloque('REPINTAR EL MISMO PARTIDO (la campana sincroniza)');
{
  const nodo = (tag, attrs, padre, titulo, open) => ({ tagName: tag, id: attrs.id || '', open: open, parentElement: padre, getAttribute: (a_) => attrs[a_] || null, querySelector: () => (titulo ? { textContent: titulo } : null) });
  const arbol = (id, abiertos, conTarde) => {
    const raizDet = { style: {}, offsetHeight: 3000, getAttribute: () => id };
    const bl = nodo('SECTION', { id: 'pp-que' }, raizDet);
    const plan = nodo('DETAILS', { 'data-pp-det': 'Plan' }, bl, 'Plan', abiertos[0]);
    const ver = nodo('DETAILS', {}, plan, 'Ver el detalle', abiertos[1]);
    const otroVer = nodo('DETAILS', {}, bl, 'Ver el detalle', abiertos[2]);
    const tarde = nodo('DETAILS', { 'data-bache': '1' }, plan, 'Ráfaga', abiertos[3]);
    const lista = [plan, ver, otroVer];
    if (conTarde) lista.push(tarde);
    raizDet.querySelectorAll = () => lista;
    return { lista: lista, tarde: tarde, querySelector: (s_) => (s_ === '#detallePartido' ? raizDet : null) };
  };
  const ventana = () => { global.window = { scrollY: 900, scrollTo: (a_, b_) => { global.window.scrollY = b_; global.window.saltos++; }, saltos: 0 }; };
  ventana();
  const f = V.foto(arbol('p1', [true, true, false, true], true));
  const nuevo = arbol('p1', [false, false, false, false], false);
  global.window.scrollY = 0;
  let listo;
  const p = { then: (ok_) => { listo = ok_; } };
  const real = global.Promise;
  global.Promise = { resolve: () => p };
  const okr = V.restaurar(nuevo, f, p);
  global.Promise = real;
  check('vuelve lo abierto, sin confundir los dos «Ver el detalle», y el scroll', okr === true && nuevo.lista[0].open && nuevo.lista[1].open && !nuevo.lista[2].open && global.window.scrollY === 900);
  nuevo.lista.push(nuevo.tarde);
  nuevo.lista[1].open = false;
  global.window.scrollY = 1400;
  listo();
  check('lo que llega después también se abre, y no pisa lo que el usuario cerró', nuevo.tarde.open === true && nuevo.lista[1].open === false);
  check('si el usuario ya se movió, no se lo vuelve a mover', global.window.scrollY === 1400 && global.window.saltos === 1);
  const otro = arbol('p2', [false, false, false, false], false);
  check('si es OTRO partido no toca nada', V.restaurar(otro, f) === false && !otro.lista[0].open);
  check('sin post-partido en pantalla no hay foto', V.foto({ querySelector: () => null }) === null);
  delete global.window;
  check('Equipos saca la foto antes de rearmar y la devuelve', /SGADD_POSTPARTIDO\.foto\(root\)[\s\S]*root\.innerHTML[\s\S]*SGADD_POSTPARTIDO\.restaurar\(root, lectura, montaje\)/.test(fs.readFileSync('./js/sgadd-equipos.js', 'utf8')));
}

bloque('EL CABLEADO');
const index = fs.readFileSync('./index.html', 'utf8'), eq = fs.readFileSync('./js/sgadd-equipos.js', 'utf8'), pbpJs = fs.readFileSync('./js/sgadd-pbp.js', 'utf8');
check('el módulo carga antes que Equipos', index.indexOf('js/sgadd-postpartido.js') > 0 && index.indexOf('js/sgadd-postpartido.js') < index.indexOf('js/sgadd-equipos.js'));
check('la curva es un montaje más y el momentum no la repite', /'partido-curva'/.test(pbpJs) && /sinGrafico: true/.test(pbpJs));
check('el paquete completa la vista y lo vacío se poda', /SGADD_POSTPARTIDO\.completar\(/.test(pbpJs) && /SGADD_POSTPARTIDO\.podar\(/.test(pbpJs));
check('el respaldo repinta en modo box score', /equiposDetallePartido\(idx, e, EQUIPOS\.partido, \{ sinPbp: true \}\)/.test(eq));
check('el papel abre todo, espera las fotos y vuelve como estaba', /SGADD_POSTPARTIDO\.desplegar\(\)/.test(eq) && /esperarImagenes\(/.test(eq) && /SGADD_POSTPARTIDO\.replegar\(\)/.test(eq));
check('en el papel los bloques se pueden partir y las cards no', /\.pp-det \{ break-inside: auto !important/.test(index) && /\.pp-cabeza \{ display: inline-block/.test(index));
{
  const reglas = index.match(/^\s*\.pp-nav\b[^{]*\{[^}]*\}/gm) || [];
  const barra = reglas.filter(x => /^\s*\.pp-nav\s*\{/.test(x));
  const card = (/^\s*\.card \{ background: (#[0-9a-f]+)/m.exec(index) || [])[1];
  check('la barra de navegación tiene el mismo fondo que .card: no se distingue un contenedor', !!card && barra.length >= 1
    && barra.every(x => !/background/.test(x) || x.indexOf('background: ' + card + ';') > 0) && barra[0].indexOf('background: ' + card + ';') > 0, barra.join(' '));
  check('tapa la franja de arriba y no deja pasar clics', /padding: 10px 0/.test(barra[0]) && !reglas.some(x => /pointer-events/.test(x)));
}
check('en el papel, título y contenido juntos: box score, «Qué decidió» y «Dónde se tiró»',
  /\.pp-det\[data-pp-det="Box"\] \{ break-before: page/.test(index) && /\.pp-det #boxScores \{ break-before: auto/.test(index)
  && /\.pp-det\[data-pp-det="Qué"\],\s*body\.modo-partido-print #detallePartido \.bache-mas \{ break-inside: avoid/.test(index));
check('la navegación no va al papel y no toca el hash', /class="pp-nav" data-no-print/.test(conTodo.html) && !/location\.hash\s*=/.test(fs.readFileSync('./js/sgadd-postpartido.js', 'utf8')));

console.log('\n' + '─'.repeat(70));
console.log(ok + ' ok · ' + fail + ' fallas');
process.exit(fail ? 1 : 0);
