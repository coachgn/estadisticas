/* Las cuentas de box score (punto 196): motor PURO y vista, contra casos hechos a mano. */
const S = require('./js/sgadd-core.js');
const B = require('./js/sgadd-box.js');
const V = require('./js/sgadd-boxui.js');
const CI = require('./js/sgadd-ciclos.js');
const P = require('./js/sgadd-partido.js');
global.SGADD = S;   // en la app es global: `quien` la usa

let ok = 0, mal = 0;
const check = (n, c, d) => { if (c) ok++; else { mal++; console.log('  ✗', n, d === undefined ? '' : '→ ' + JSON.stringify(d)); } };
const cerca = (a, b) => Math.abs(a - b) < 1e-9;
const sinBasura = (h) => !/NaN|undefined|\[object/.test(h);

/* Una noche: 70-60. Propios 20/40 T2, 8/20 T3, 6/10 T1; rival 18/36, 6/24, 6/8. */
const fila = (t2c, t2i, t3c, t3i, t1c, t1i, mas) => Object.assign({ PTS: 2 * t2c + 3 * t3c + t1c, T2C: t2c, T2I: t2i, T3C: t3c, T3I: t3i, T1C: t1c, T1I: t1i,
  MIN: 200, PP: 10, RO: 12, RD: 20, PLAYS: 74, POS: 62 }, mas);
const NOS = fila(20, 40, 8, 20, 6, 10);
const RIV = fila(18, 36, 6, 24, 6, 8, { PP: 15, RO: 8 });

console.log('1 · de dónde salió la diferencia');
const o = B.origenDelMargen(NOS, RIV);
check('el margen es el de la planilla', o.margen === NOS.PTS - RIV.PTS && o.margen === 10, o.margen);
check('dobles + triples + libres = margen (exacto)', cerca(o.tipos.reduce((a, t) => a + t.dif, 0), o.margen), o.tipos.map(t => t.dif));
check('volumen + acierto = diferencia de cada tipo', o.tipos.every(t => cerca(t.volumen + t.acierto, t.dif)));
check('dobles: 4 pts, todos de volumen (mismo 50 %)', cerca(o.tipos[0].dif, 4) && cerca(o.tipos[0].volumen, 4) && cerca(o.tipos[0].acierto, 0), o.tipos[0]);
const sinInt = B.origenDelMargen(fila(10, 20, 0, 0, 5, 6), fila(9, 20, 3, 10, 5, 6));
check('sin intentos de un lado, todo es volumen', sinInt.tipos[1].acierto === 0 && sinInt.tipos[1].volumen === sinInt.tipos[1].dif);
check('pérdidas a favor como posesiones y puntos, fuera del margen', o.causas.perdidas.posesiones === 5 && cerca(o.causas.perdidas.puntos, 5 * NOS.PTS / 74));
check('datos que no cierran o faltan → null', B.origenDelMargen(Object.assign({}, NOS, { PTS: 99 }), RIV) === null
  && B.origenDelMargen(Object.assign({}, NOS, { T3I: '' }), RIV) === null && B.origenDelMargen(NOS, null) === null);

console.log('2 · filas de prueba');
const jug = (n, min, mm, mas) => Object.assign({ NOMBRES: n, __clave: n, MIN: min, '+/-': mm, PTS: 1, RT: 2, AST: 0, PP: 1, T2C: 0, T2I: 2, T3C: 0, T3I: 0, T1C: 1, T1I: 2 }, mas);
const box = (mms) => mms.map((m, i) => jug('J' + i, i < 5 ? 40 : 0, m));
const BOX = box([10, 10, 10, 10, 10, 0]);
const partido = (i, margen, box_) => ({ id: 'p' + i, margen: margen, fila: { MIN: 200 }, box: box_ });
const rota = (con) => [20, 20, 20, 20, 20, 20, 20, 20, 20, 20].map((m, i) => jug('J' + i, m, i < 5 ? con : 10 - con));
const seis = [0, 1, 2, 3, 4, 5].map(i => partido(i, 10, rota(8)));
console.log('3 · un índice a mano: minutos, tiro, ciclo');
const equipo = { clave: 'A', nombre: 'ATENAS A', partidos: [] }, otro = { clave: 'B', nombre: 'UNIVERSAL', partidos: [] };
const partidos = {};
for (let i = 0; i < 6; i++) {
  const id = 'p' + i, fecha = new Date(2026, 4, 30 - i);
  equipo.partidos.push({ __id: id, __fecha: fecha });
  const miBox = rota(8).map((j, k) => Object.assign(j, { PTS: 0, T2C: k < 2 ? 1 : 0, T2I: 2, T1C: 0, T1I: 0 }));
  partidos[id] = { lados: [{ equipo: equipo, fila: NOS, box: miBox }, { equipo: otro, fila: RIV, box: [] }] };
}
const idx = { get: (k) => (k === 'A' ? equipo : null), partido: (i) => partidos[i],
  leer: (k, m) => (/%$/.test(m) ? { valor: 0.4, tipo: 0.4 } : { valor: 100, tipo: 100 }) };
const rot = B.rotacionTemporada(idx, 'A');
check('minutos en ganados y perdidos, y cuántos juegan 10 o más', rot.ganados === 6 && rot.perdidos === 0 && rot.de10.todos === 10 && cerca(rot.cinco, 0.5) && rot.jugadores[0].perdidos === null);
const tir = B.tiradores(idx, 'A');
check('2P, 3P y libres, con puntos por tiro', tir.map(x => x.id).join() === 'T2,T3,T1' && tir[0].jugadores[0].porTiro === 1 && tir[0].jugadores[0].intentos === 2);
const conc = B.tiroConcedido(idx, 'A');
check('lo concedido resta cuando el rival acierta de más', conc.tipos[0].rival.puntos < 0 && conc.tipos[0].propio.puntos > 0, conc.tipos[0]);
const v = B.ventanasBox(idx, 'A', 4);
const vc = CI.ventanas({ ciclos: { partidos: v.partidos } }, 4);
check('las ventanas son las de SGADD_CICLOS', JSON.stringify(vc) === JSON.stringify(v.ventanas), vc);
const cic = B.cicloBox(idx, 'A', 4);
check('ciclo por defecto: el último cerrado, con récord y margen acumulado', cic.meta.numero === 0 && cic.record.g === 4 && cic.origen.margen === 40 && cic.ratings.length === 3, cic.record);
check('ORTG del ciclo = 100 × puntos / posesiones', cerca(cic.ratings[0].valor, 100 * NOS.PTS / 62));
check('un equipo sin partidos no inventa nada', B.cicloBox(idx, 'Z', 4) === null && B.tiradores(idx, 'Z') === null && B.rotacionTemporada(idx, 'Z') === null);

console.log('4 · la fase que no jugó');
const fe = (eq, rival, fase, fecha) => ({ EQUIPO: eq, PARTIDO: eq + ' vs ' + rival, FASE: fase, TORNEO: 'CLAUSURA', FECHA: fecha, PTS: 70, PTSopp: 60, RESULTADO: 'GANADO' });
const hojas = { 'Base Datos E': { filas: [fe('ATENAS A', 'UNIVERSAL', 'REGULAR', '01/05/2026'), fe('UNIVERSAL', 'ATENAS A', 'REGULAR', '01/05/2026'),
  fe('PLATENSE A', 'NAUTICO ENSENADA', 'FINAL', '01/07/2026'), fe('NAUTICO ENSENADA', 'PLATENSE A', 'FINAL', '01/07/2026')] } };
const tr = B.tramoConPartidos(hojas, S.claveEquipo('ATENAS A'));
check('dice en qué otro tramo jugó, y cuánto', tr && /REGULAR/.test(tr.id) && tr.partidos === 1, tr);
check('si no jugó en ninguno, null', B.tramoConPartidos(hojas, S.claveEquipo('JUVENTUD')) === null && B.tramoConPartidos(null, 'A') === null);
const fase = V.faseNoJugada('ATENAS A', { id: 'x', label: 'Total - Regular', partidos: 22 });
check('la card: «No jugó esta fase» y el botón al otro tramo', /No jugó esta fase/.test(fase) && /Ver Total - Regular · 22 partidos/.test(fase) && /cambiarTramo\('x'\)/.test(fase));

console.log('5 · la vista');
const vistas = V.rotacionEquipo(idx, equipo) + V.tiroEquipo(idx, equipo) + V.ciclo(idx, 'A', undefined, 'ATENAS A');
check('las tres sub-cards, sin basura', ['minutos', 'tiradores', 'tiro-concedido'].every(s => vistas.indexOf('data-subcard="equipo.box.' + s + '"') !== -1) && sinBasura(vistas));
check('no nombra lo que la cuenta no tiene', !/laboratorio|play-by-play/i.test(vistas));
const noche = V.partido(partidos.p0.lados[0], partidos.p0.lados[1]);
check('post-partido: de dónde salió la diferencia', /De dónde salió la diferencia/.test(noche) && sinBasura(noche));
/* El +/- quedó solo como columna del box score (regla 3 bis, punto 196). */
const SIN_MASMENOS = /con él|sin él|con y sin|con quién se ganó|\+\/-|data-subcard="equipo\.box\.con-sin"/i;
check('ninguna vista de box reparte el +/- por jugador', !SIN_MASMENOS.test(vistas + noche));
check('el motor tampoco', ['conYSin', 'conYSinDe', 'conYSinTemporada'].every(k => !(k in B)) && !('conYSin' in B.cicloBox(idx, 'A', 4)));
check('los nombres se escapan', !/<img/.test(V.faseNoJugada('<img>', { id: 'x', label: 'y', partidos: 1 })));
check('cuidado de la pelota: de más contra lo habitual, en puntos', /2,6/.test(V.cuidado({ fila: Object.assign({}, NOS, { PP: 10 }), box: [jug('J1', 20, 0, { PP: 4 })] }, 0.1).texto));

console.log('6 · el plan de ajuste sin la planilla del rival');
const lado = (box_) => ({ fila: NOS, factores: { 'RO%': 0.3 }, box: box_, equipo: equipo });
const idxP = { liga: { jugadoresPorEquipo: 10 }, leer: () => ({ valor: 0.25, tipo: 0.25 }) };
const plan = P.planAjuste(lado([jug('J1', 20, 0)]), lado([]), {}, [], idxP);
const texto = JSON.stringify(plan);
check('sin jugadores del rival, el plan sale de su fila de equipo y no nombra a nadie', !/Ningún rival|Falta la planilla/.test(texto) && plan.sinJugadores
  && ['perimetro', 'interior', 'segundas'].every(k => plan[k] && !plan[k].nombres.length), plan);
check('filas del rival sin minutos cuentan como no tenerlas', P.planAjuste(lado([]), lado([jug('X', 0, 0)]), {}, [], idxP).sinJugadores === true);
check('con jugadores del rival con minutos, el plan de siempre', !P.planAjuste(lado([]), lado([jug('X', 20, 0, { T3C: 4, T3I: 8 })]), {}, [], idxP).sinJugadores);

console.log('7 · ruido, poca muestra y lo que falta');
const mixto = Object.assign({}, idx, { partido: (i) => Object.assign({}, partidos[i], { lados: [Object.assign({}, partidos[i].lados[0],
  { box: rota(8).map(j => jug(j.NOMBRES, 20, j['+/-'], { T2C: 1, T2I: 2, T3I: 0, T1I: 0 })).concat([jug('COLADO', 1, 0, { T2I: 1, T3I: 0, T1I: 0 })]) }), partidos[i].lados[1]] }) });
const tm = V.tiroEquipo(mixto, equipo);
check('tiradores sin 10 tiros de ningún tipo: plegados', /Pocos tiros \(1\)/.test(tm) && tm.indexOf('COLADO') > tm.indexOf('box-pocos') && /data-l="3 puntos"/.test(tm));
const min = V.rotacionEquipo(idx, equipo);
check('con menos de 3 partidos de un lado no hay Diferencia de minutos', /Con menos de 3 partidos perdidos/.test(min) && !/>Diferencia</.test(min));
check('la tabla de minutos trae partidos y promedio por jugador', />PJ<\/th><th scope="col">Min</.test(min), min.slice(-600, -300));
/* Seis ganados y ningún perdido: debajo del piso, la card del jugador no va (sección 11). */
check('el jugador sin perdidos: sin card', V.minutosJugador(idx, { EQUIPO: 'A', __clave: 'J5' }) === '');
check('sin partidos suyos, nada', V.minutosJugador(idx, { EQUIPO: 'A', __clave: 'NADIE' }) === '');
const conTag = Object.assign({}, idx, { partido: (i) => Object.assign({}, partidos[i], { lados: [Object.assign({}, partidos[i].lados[0],
  { box: rota(8).map((j, k) => Object.assign({}, j, { NOMBRES: k ? j.NOMBRES : '<img src=x>', __clave: j.__clave, T2I: 3 })) }), partidos[i].lados[1]] }) });
const esc = V.rotacionEquipo(conTag, equipo) + V.tiroEquipo(conTag, equipo);
check('los nombres de las tablas y listas de jugadores van escapados', !/<img/.test(esc) && /&lt;img/.test(esc));
check('una card con solo el motivo se marca', /data-box-vacio/.test(V.tiroEquipo({ get: () => null, partido: () => null, leer: () => null }, equipo)));
const sinDatoIdx = Object.assign({}, idx, { partido: (i) => ({ lados: [Object.assign({}, partidos[i].lados[0], { fila: Object.assign({}, NOS, { PTS: '', T3C: '' }) }), partidos[i].lados[1]] }),
  get: () => ({ clave: 'A', nombre: 'ATENAS A', partidos: equipo.partidos.map(x => Object.assign({}, x)) }) });
const c5 = B.cicloBox(sinDatoIdx, 'A', 4);
check('ciclo con datos ausentes: null, nunca 0 ni derrota', c5.record.g === 0 && c5.record.p === 0 && c5.partidos[0].gano === null
  && c5.ratings[0].valor === null && c5.factores[0].propio === null, { r: c5.record, g: c5.partidos[0].gano, o: c5.ratings[0].valor, f: c5.factores[0] });
check('y la vista no lo muestra como derrota', !/>P [0-9—]/.test(V.ciclo(sinDatoIdx, 'A', undefined, 'ATENAS A')));
const hojas2 = { 'Base Datos E': { filas: hojas['Base Datos E'].filas.concat([Object.assign(fe('ATENAS A', 'UNIVERSAL', 'REGULAR', '01/03/2026'), { TORNEO: 'APERTURA' })]) } };
check('el total de la regular suma sus torneos', B.tramoConPartidos(hojas2, S.claveEquipo('ATENAS A')).partidos === 2);
check('jugó con partidos a mano: se dice y queda el botón', /Jugó esta fase, sin estadísticas cargadas/.test(V.faseNoJugada('X', { id: 'x', label: 'y', partidos: 2 }, true))
  && /cambiarTramo/.test(V.faseNoJugada('X', { id: 'x', label: 'y', partidos: 2 }, true)));

console.log('8 · el pegamento de la ficha, ejecutado');
const src = require('fs').readFileSync('./js/sgadd-equipos.js', 'utf8').replace(/\r/g, '');
const funcion = (n) => src.match(new RegExp('function ' + n + '\\([\\s\\S]*?\n}\n'))[0];
const hecho = [];
const nodoPlan = { insertAdjacentHTML: (d, h) => hecho.push('plan:' + h) };
const caja = { querySelector: (s) => (s === '#decisionPartido' ? { insertAdjacentHTML: (d, h) => hecho.push('box:' + h) } : nodoPlan), insertAdjacentHTML: () => hecho.push('fin') };
global.document = { getElementById: (id) => (id === 'detallePartido' ? caja : null) };
const amb = { SGADD_BOXUI: V, SGADD_APP: { estado: { idx: { get: () => equipo, partido: () => partidos.p0 } } }, EQUIPOS: { partido: 'p0', equipo: 'a' },
  SGADD_RENDIMIENTO: { vista: { alerta: (x) => x.titulo } }, document: global.document };
const respaldo = new Function(...Object.keys(amb), funcion('equiposAlertaPelota') + funcion('equiposRespaldoBox') + 'return equiposRespaldoBox;')(...Object.values(amb));
respaldo();
check('el respaldo mete los bloques tras la decisión y la tarjeta de pelota en el plan', /boxPartido/.test(hecho[0]) && hecho[1] === 'plan:Cuidado de la pelota', hecho.map(x => x.slice(0, 40)));
let manuales = 0;
const sinJugar = new Function('SGADD_BOX', 'SGADD_BOXUI', 'SGADD_AUTH', 'SGADD', 'EQUIPOS', 'clasifFilaDe', funcion('equiposFaseSinJugar') + 'return equiposFaseSinJugar;')(
  B, V, { puedeVerEquipo: () => true }, S, { equipo: 'ATENAS-A' }, () => ({ manuales: manuales }));
const st = { hojas: hojas, idx: { get: () => null } };
check('fase no jugada: la card con el botón al otro tramo', /No jugó esta fase/.test(sinJugar(st, null, null)) && /cambiarTramo/.test(sinJugar(st, null, null)));
manuales = 1;
check('con partidos a mano de la fase: jugó, sin estadísticas', /Jugó esta fase, sin estadísticas cargadas/.test(sinJugar(st, null, null)));
check('si jugó con estadísticas, no hay card', sinJugar({ hojas: hojas, idx: { get: () => ({ partidos: [1] }) } }, null, null) === null);

console.log('9 · el box del rival: solo en partido(id)');
{
  const hojaDe = (filas) => ({ cols: Object.keys(filas[0]), filas: filas });
  const eq = (equipo, r) => ({ PARTIDO: 'ATENAS A vs UNIVERSAL', EQUIPO: equipo, FECHA: '01/03/2026', FASE: 'REGULAR', CONDICION: r, PTS: 70, MIN: 200 });
  const j = (n, equipo, pts) => ({ PARTIDO: 'ATENAS A vs UNIVERSAL', NOMBRES: n, EQUIPO: equipo, FASE: 'REGULAR', MIN: 30, PTS: pts, RT: 3, AST: 2, T3C: 0, T3I: 0 });
  const base = { 'Base Datos E': hojaDe([eq('ATENAS A', 'LOCAL'), eq('UNIVERSAL', 'VISITANTE')]), 'Base Datos J': hojaDe([j('PROPIO, P', 'ATENAS A', 10)]) };
  const con = Object.assign({}, base, { 'Box del rival': hojaDe([j('RIVAL, R', 'UNIVERSAL', 22)]) });
  const a = S.construirIndice(base, {}), b = S.construirIndice(con, {});
  const plano = (v) => JSON.stringify(v, (k, x) => x instanceof Map ? Array.from(x.entries()) : x instanceof Set ? Array.from(x) : x);
  const k = S.claveEquipo('ATENAS A'), kr = S.claveEquipo('UNIVERSAL');
  check('el índice es idéntico: liga, equipos y jugadores', plano(a.liga) === plano(b.liga) && plano(a.lista()) === plano(b.lista()), null);
  check('el rival no entra a jugadorPartidos ni a statJugador', !b.liga.jugadorPartidos.has(S.clavePersona('RIVAL, R')) && b.statJugador(S.clavePersona('RIVAL, R'), 'PTS') === null);
  const id = a.get(k).partidos[0].__id;
  const pa = a.partido(id), pb = b.partido(id);
  const lado = (p, c) => p.lados.find(l => l.equipo.clave === c);
  check('partido(id) suma el box del rival, con las normalizaciones de J', lado(pa, kr).box.length === 0 && lado(pb, kr).box.length === 1
    && lado(pb, kr).boxDelRival === true && lado(pb, kr).box[0].__id === id && lado(pb, kr).box[0]['T3%'] === lado(pb, k).box[0]['T3%'], lado(pb, kr).box);
  check('y el lado propio no cambia', plano(lado(pa, k).box) === plano(lado(pb, k).box) && lado(pb, k).boxDelRival === false);
  const M = require('./js/sgadd-muestra.js');
  const T = M.recortarTemporada(con, {}, { claveEquipo: S.claveEquipo, fecha: S.fecha, texto: S.texto, limpiar: S.limpiarNombre });
  check('la temporada completa no lo pierde ni lo deduplica por equipo', T.hojas['Box del rival'] && T.hojas['Box del rival'].filas.length === 1, Object.keys(T.hojas));
}

console.log('10 · rotación y pelota con apellidos repetidos');
{
  const e = { clave: 'A', nombre: 'ATENAS A', partidos: equipo.partidos };
  const sinDato = 'planilla';
  check('rotación: PJ de la tabla mayor que los de la planilla lo dice', /1 partido no está contado: su planilla de jugadores falta o tiene otra fecha\./.test(V.rotacionEquipo(idx, e, 7)), V.rotacionEquipo(idx, e, 7).slice(-200));
  check('en plural', /2 partidos no están contados: sus planillas de jugadores faltan o tienen otra fecha\./.test(V.rotacionEquipo(idx, e, 8)));
  check('si coinciden, no dice nada', V.rotacionEquipo(idx, e, 6).indexOf(sinDato) === -1);
  const lado = { fila: Object.assign({}, NOS, { PP: 20 }), box: [{ NOMBRES: 'NATALE, MARTINIANO', PP: 6, MIN: 30 }, { NOMBRES: 'DIAZ, L', PP: 1, MIN: 20 }] };
  const c = V.cuidado(lado, 0.1);
  check('«Cuidado de la pelota» usa el apellido', /Quien más perdió: NATALE \(6\)/.test(c.texto), c.texto);
}

console.log('11 · la card de minutos del jugador');
{
  const armar = (margenes) => {
    const e = { clave: 'A', nombre: 'ATENAS A', partidos: [] }, ps = {};
    margenes.forEach((m, i) => {
      e.partidos.push({ __id: 'm' + i, __fecha: new Date(2026, 3, i + 1) });
      ps['m' + i] = { lados: [{ equipo: e, fila: { PTS: 60 + m, MIN: 200 }, box: rota(8) }, { equipo: otro, fila: { PTS: 60 }, box: [] }] };
    });
    return { get: () => e, partido: (i) => ps[i] };
  };
  const j = (pj) => ({ __clave: 'J0', EQUIPO: 'A', PJ: pj });
  check('con 2 perdidos la card no se muestra', V.minutosJugador(armar([5, 5, 5, 5, -5, -5]), j(6)) === '');
  check('con 2 ganados tampoco', V.minutosJugador(armar([5, 5, -5, -5, -5]), j(5)) === '');
  const h = V.minutosJugador(armar([5, 5, 5, -5, -5, -5]), j(7));
  check('con 3 y 3 se muestra, rotulada «En los partidos contados» y sin aviso aunque el PJ sea mayor', /data-subcard="general\.minutos"/.test(h)
    && /En los partidos contados/.test(h) && !/>Todos</.test(h) && !/planilla/.test(h) && sinBasura(h) && !SIN_MASMENOS.test(h), h);
}

console.log('\n' + (mal ? '✗ HAY FALLAS   ' : '✓ TODO OK   ') + ok + ' pasaron, ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
