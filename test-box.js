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
const rot = B.plantelVentana(idx, 'A');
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
check('un equipo sin partidos no inventa nada', B.cicloBox(idx, 'Z', 4) === null && B.tiradores(idx, 'Z') === null && B.plantelVentana(idx, 'Z') === null);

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
const plantel = (i, e, pj, capa) => V.plantelEquipo(i, e, { pj: pj, capa: capa });
const vistas = plantel(idx, equipo) + V.tiroEquipo(idx, equipo) + V.ciclo(idx, 'A', undefined, 'ATENAS A');
check('las sub-cards, sin basura', ['equipo.plantel.minutos', 'equipo.box.tiradores', 'equipo.box.tiro-concedido'].every(s => vistas.indexOf('data-subcard="' + s + '"') !== -1) && sinBasura(vistas));
check('no nombra lo que la cuenta no tiene', !/laboratorio|play-by-play/i.test(vistas));
const noche = V.partido(partidos.p0.lados[0], partidos.p0.lados[1]);
check('post-partido: de dónde salió la diferencia', /De dónde salió la diferencia/.test(noche) && sinBasura(noche));
/* El +/- quedó solo como columna del box score (regla 3 bis, punto 196). */
const SIN_MASMENOS = /con él|sin él|con y sin|con quién se ganó|\+\/-|data-subcard="equipo\.box\.con-sin"/i;
check('ninguna vista de box reparte el +/- por jugador', !SIN_MASMENOS.test(vistas + noche));
check('el motor tampoco', ['rotacionTemporada', 'conYSin', 'conYSinDe', 'conYSinTemporada'].every(k => !(k in B)) && !('conYSin' in B.cicloBox(idx, 'A', 4)));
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
const tabla = tm.slice(tm.indexOf('Tabla completa'));
check('tiradores sin 10 tiros de ningún tipo: plegados', /Pocos tiros \(1\)/.test(tabla) && tabla.indexOf('COLADO') > tabla.indexOf('Pocos tiros') && /data-l="Triples"/.test(tm));
/* Seis ganados y ningún perdido: debajo del piso, la card del jugador no va (sección 11). */
check('el jugador sin perdidos: sin card', V.minutosJugador(idx, { EQUIPO: 'A', __clave: 'J5' }) === '');
check('sin partidos suyos, nada', V.minutosJugador(idx, { EQUIPO: 'A', __clave: 'NADIE' }) === '');
const conTag = Object.assign({}, idx, { partido: (i) => Object.assign({}, partidos[i], { lados: [Object.assign({}, partidos[i].lados[0],
  { box: rota(8).map((j, k) => Object.assign({}, j, { NOMBRES: k ? j.NOMBRES : '<img src=x>', __clave: j.__clave, T2I: 3 })) }), partidos[i].lados[1]] }) });
const esc = plantel(conTag, equipo) + V.tiroEquipo(conTag, equipo);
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
const caja = { marcas: {}, getAttribute: (k) => caja.marcas[k] || null, set outerHTML(h) { hecho.push(h); caja.marcas['data-pp-box'] = '1'; } };
global.document = { getElementById: (id) => (id === 'detallePartido' ? caja : null) };
const amb = { equiposDetallePartido: (i, e, id, opc) => 'BOX:' + id + ':' + JSON.stringify(opc),
  SGADD_APP: { estado: { idx: { get: () => equipo, partido: () => partidos.p0 } } }, EQUIPOS: { partido: 'p0', equipo: 'a' }, document: global.document };
const respaldo = new Function(...Object.keys(amb), funcion('equiposRespaldoBox') + 'return equiposRespaldoBox;')(...Object.values(amb));
respaldo(); respaldo();
check('el respaldo repinta el post-partido en modo box score, una sola vez', hecho.length === 1 && hecho[0] === 'BOX:p0:{"sinPbp":true}', hecho);
check('y ese modo trae los bloques de box y la tarjeta de pelota', /const conPbp = !\(opciones && opciones\.sinPbp\)/.test(src) && /SGADD_BOXUI\.partido\(propio, riv\)/.test(src) && /equiposAlertaPelota\(V, ?propio, ?previo\)/.test(src));
/* La función REAL, sin paquete: el respaldo repinta con `equiposDetallePartido` sobre la demo. */
{
  const fs = require('fs'), vm = require('vm');
  const DEMO = require('./js/sgadd-demo.js'), PP = require('./js/sgadd-postpartido.js');
  const crudo = DEMO.rehidratar(JSON.parse(fs.readFileSync('./demo/datos-demo.json', 'utf8')));
  const H = crudo.hojas || crudo, T = S.tramoPorDefecto(S.combinacionesTorneoFase(H));
  const full = S.construirIndice(H, { fase: T.fase, torneo: T.torneo });
  const e1 = full.get('EQUIPO 1'), id = e1.partidos[e1.partidos.length - 1].__id;
  let pintado = '';
  const caja2 = { getAttribute: () => null, set outerHTML(h) { pintado = h; } };
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ctx = { console, require, module: { exports: {} }, SGADD: S, SGADD_PARTIDO: P, SGADD_BOXUI: V, SGADD_BOX: B, SGADD_POSTPARTIDO: PP,
    SGADD_PBP: { activa: () => true, espacioPartido: (e, r, t) => '<div class="pbp-montaje" data-pbp-tipo="' + t + '"></div>' },
    SGADD_APP: { estado: { idx: full }, idxPrevio: () => null, idxRegular: () => null },
    SGADD_UI: Object.assign({}, require('./js/sgadd-ui.js'), { pieInforme: () => '' }), SGADD_RENDIMIENTO: require('./js/sgadd-rendimiento.js'),
    escapeHtml: esc, escapeAttr: esc, document: { getElementById: (i) => (i === 'detallePartido' ? caja2 : null), querySelector: () => null, querySelectorAll: () => [] } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('./js/sgadd-equipos.js', 'utf8'), ctx);
  vm.runInContext('EQUIPOS.equipo = "EQUIPO-1"; EQUIPOS.partido = ' + JSON.stringify(id) + '; equiposRespaldoBox();', ctx);
  check('sin paquete, la función real repinta en modo box: sin montajes y con sus bloques', /data-pp-box="1"/.test(pintado) && !/pbp-montaje/.test(pintado)
    && /id="boxPartido"/.test(pintado) && /id="boxScores"/.test(pintado) && />Quiénes</.test(pintado), pintado.slice(0, 200));
  check('y sin nada roto', pintado && !/undefined|NaN|\[object/.test(pintado));
  /* No hay nada que dibujar después: el radar es SVG y no queda ningún canvas en cola. */
  check('el respaldo no deja gráficos sin dibujar: radar en SVG y sin canvas', !/<canvas/.test(pintado) && /<svg/.test(pintado));
}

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
  check('minutos: PJ de la tabla mayor que los de la planilla lo dice', /1 partido no está contado: su planilla de jugadores falta o tiene otra fecha\./.test(plantel(idx, e, 7)), plantel(idx, e, 7).slice(-200));
  check('en plural', /2 partidos no están contados: sus planillas de jugadores faltan o tienen otra fecha\./.test(plantel(idx, e, 8)));
  check('si coinciden, no dice nada', plantel(idx, e, 6).indexOf(sinDato) === -1);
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

console.log('12 · la pestaña Plantel: ventana, grilla y sumas a mano');
{
  /* Seis partidos en orden (marzo 1..6), ganados el 1, 3, 4 y 6. */
  const e = { clave: 'A', nombre: 'ATENAS A', partidos: [] }, ps = {};
  const margenes = [10, -5, 8, 3, -2, 12];
  const f = (n, min, pts, t2i, t3i) => Object.assign(jug(n, min, 0), { PTS: pts, T2C: 1, T2I: t2i, T3C: 0, T3I: t3i, T1C: 1, T1I: 2 });
  margenes.forEach((m, i) => {
    const box = [f('UNO, A', 30, 10, 6, 4), f('DOS, B', 20, 6, 2, 1)];
    if (i >= 3) box.push(f('TRES, C', i === 3 ? 0 : 10, 4, 3, 0));
    e.partidos.unshift({ __id: 'v' + i, __fecha: new Date(2026, 2, i + 1) });   // desordenados a propósito
    ps['v' + i] = { lados: [{ equipo: e, fila: { PTS: 60 + m }, box: box }, { equipo: otro, fila: { PTS: 60 }, box: [] }] };
  });
  const i6 = { get: (k) => (k === 'A' ? e : null), partido: (i) => ps[i], leer: () => null, liga: { jugadoresPorEquipo: new Map(), jugadores: [] } };
  const t = B.plantelVentana(i6, 'A');
  const de = (d, n) => d.jugadores.find(j => j.clave === n);
  check('columnas en orden cronológico y ordenados por minutos', t.partidos.map(p => p.id).join() === 'v0,v1,v2,v3,v4,v5' && t.jugadores.map(j => j.clave).join() === 'UNO, A,DOS, B,TRES, C', t.jugadores.map(j => j.clave));
  const c = de(t, 'TRES, C');
  check('ausente no es cero: null si no figura, 0 si figura sin minutos', c.celdas.v0 === null && c.celdas.v3 === 0 && c.celdas.v4 === 10 && c.pj === 2 && c.fig === 3 && cerca(c.min, 20 / 3), c);
  check('ganados y perdidos con su cantidad', t.ganados === 4 && t.perdidos === 2 && de(t, 'UNO, A').pjGanados === 4 && de(t, 'UNO, A').pjPerdidos === 2);
  const u4 = B.plantelVentana(i6, 'A', { n: 4 });
  check('últimos 4 son los del EQUIPO', u4.partidos.map(p => p.id).join() === 'v2,v3,v4,v5' && de(u4, 'TRES, C').pj === 2 && u4.enVentana === 4);
  check('y cada jugador trae sus últimos 4 contra la temporada', c.ult4.pj === 2 && c.temporada.pj === 2 && de(t, 'UNO, A').ult4.pj === 4 && de(t, 'UNO, A').temporada.pj === 6);
  const perd = B.plantelVentana(i6, 'A', { res: 'P' });
  check('el filtro de resultado recorta las columnas y conserva los conteos', perd.partidos.map(p => p.id).join() === 'v1,v4' && perd.ganados === 4 && perd.contados === 6);
  check('una ventana que no existe es la temporada', B.plantelVentana(i6, 'A', { n: 7 }).n === 0);
  /* A mano: minutos 6×30 + 6×20 + (10+10) = 320; puntos 60 + 36 + 12 = 108; T2I 36 + 12 + 9 = 57; T3I 24 + 6 = 30.
     La noche en que TRES figura con 0 minutos y con puntos, suman. */
  const s = B.sumaPlantel(t, ['UNO, A', 'TRES, C']);
  check('la suma de partes contra los totales a mano', s.min.suyo === 200 && s.min.equipo === 320 && cerca(s.min.pct, 200 / 320)
    && s.pts.suyo === 72 && s.pts.equipo === 108 && s.T2.suyo === 45 && s.T2.equipo === 57 && s.T3.suyo === 24 && s.T3.equipo === 30, s);
  check('alguien del plantel sin planilla aparece sin minutos', de(B.plantelVentana(i6, 'A', { plantel: [{ __clave: 'N', NOMBRES: 'NUEVO, N' }] }), 'N').min === null);
  check('sin ningún box, null', B.plantelVentana({ get: () => e, partido: (i) => ({ lados: [Object.assign({}, ps[i].lados[0], { box: [] })] }) }, 'A') === null);

  global.EQUIPOS = { tab: 'plantel', equipo: 'atenas-a' };
  const vista = () => V.plantelEquipo(i6, e, { capa: false });
  const h0 = vista();
  check('sin elegidos: los cinco que más juegan, «10 min o más» y jugadores como botones', /Los 5 que más juegan/.test(h0) && /Con 10 min o más/.test(h0)
    && (h0.match(/data-pl="jug:/g) || []).length === 3 && /aria-pressed="false"/.test(h0) && sinBasura(h0));
  check('la grilla distingue ausente de cero, y el nombre elige', /pl-nj/.test(h0) && /pl-cero">0</.test(h0) && /equiposVerPartido\('v3'\)/.test(h0) && /Perdido 55-60 contra UNIVERSAL/.test(h0));
  /* `elegir` sin DOM repinta con `equiposPintar`, que acá no existe. */
  V.elegir('UNO, A');
  const h1 = vista();
  check('con uno: sus números y sin diferencia con menos de 3 perdidos', /Últimos 4 del equipo/.test(h1) && /sale con 3 partidos de cada lado/.test(h1) && /pl-elegida/.test(h1) && /Dobles/.test(h1));
  V.elegir('DOS, B');
  const h2 = vista();
  check('con varios: la parte del equipo y la advertencia', /no dice si estuvieron juntos en cancha/.test(h2) && /Triples/.test(h2) && !/Eso está en Quintetos/.test(h2) && !SIN_MASMENOS.test(h2));
  check('con la capa agrega dónde se ve', /Eso está en Quintetos/.test(V.plantelEquipo(i6, e, { capa: true })));
  check('la elección se comparte con Tiro', /class="uni-jug uni-jug-on[^"]*" data-pl="jug:UNO, A"/.test(V.tiroEquipo(i6, e)) && /marca: liga/.test(V.tiroEquipo(i6, e)));
  check('no se filtra a otro equipo ni a otra categoría', V.estadoDe({ clave: 'B' }).sel.length === 0 && V.estadoDe(e).sel.length === 2);
  global.SGADD_APP = { estado: { planillaId: 'u23' } };
  check('otra categoría, otra elección', V.estadoDe(e).sel.length === 0);
  delete global.SGADD_APP;
  V.ventana(4); V.resultado('P');
  const h3 = vista();
  check('ventana y resultado se ven en la grilla', /Últimos 4 del equipo · perdidos · 1 partido ·/.test(h3), h3.match(/<p class="rend-mini">[^<]*partido[^<]*/g));
  const hoja = V.conPapel(() => V.plantelEquipo(i6, e, {}));
  check('el PDF no depende de lo tocado: solo la grilla de la temporada', /Temporada · 6 partidos/.test(hoja) && !/uni-jug|pl-elegida|uni-barra|plantelVivo/.test(hoja)
    && /Los 5 que más juegan/.test(hoja) && V.conPapel(() => V.elegidos()).length === 0);
  const tiroHoja = V.conPapel(() => V.tiroEquipo(i6, e));
  check('y Tiro va como tabla, abierta', /box-tiradores/.test(tiroHoja) && !/uni-jug|tiroVivo|<details class="pl-tabla/.test(tiroHoja));
  check('sin planillas no hay puntos 1 a 3', V.plantelEquipo({ get: () => null, partido: () => null }, e, {}) === '');
  V.limpiar(); V.ventana(0); V.resultado('');

  /* El acceso a la ficha: solo con el jugador en el índice, con la ruta de Jugadores. */
  i6.liga.jugadores = [{ __clave: 'UNO, A', EQUIPO: e.clave, NOMBRES: 'UNO, A' }];
  global.jugadoresSlug = () => 'uno-a';
  const idas = [];
  Object.assign(global, { history: { pushState: (a, b, h) => idas.push(h) }, navigate: (x) => idas.push(x), window: { scrollTo: () => {} },
    SGADD_APP: { estado: { planillaId: 'p', torneo: '', fase: '' } } });
  V.plantelEquipo(i6, e, {}); V.elegir('UNO, A');
  check('con uno elegido y en el índice, «Ver su ficha»', /data-pl="ficha"/.test(V.plantelEquipo(i6, e, {})));
  V.verFicha('UNO, A'); V.verFicha('DOS, B');
  check('lleva a su ficha en Jugadores, y sin ficha no hace nada', idas.length === 2 && /jugadores\/uno-a/.test(idas[0]) && idas[1] === 'jugadores', idas);
  ['jugadoresSlug', 'history', 'navigate', 'window', 'SGADD_APP', 'EQUIPOS'].forEach(k => delete global[k]);
}

console.log('14 · la segunda vuelta: muestra real, escape, fantasmas y pantallas');
{
  const fs = require('fs');
  const M = require('./js/sgadd-muestra.js');
  const D = require('./js/sgadd-demo.js');
  const CH = require('./js/sgadd-charts.js');
  let H = D.rehidratar(JSON.parse(fs.readFileSync('./demo/datos-demo.json', 'utf8'))); H = H.hojas || H;
  const T = S.tramoPorDefecto(S.combinacionesTorneoFase(H));
  const base = S.construirIndice(H, { fase: T.fase, torneo: T.torneo });
  const eq = base.lista().slice().sort((a, b) => b.partidos.length - a.partidos.length)[0];
  const rec = M.recortarPorCondicion(H, T, { tipo: 'condicion', valor: 'LOCAL' });
  const vista = S.construirIndice(rec.hojas, { fase: T.fase, torneo: S.TORNEO_TOTAL, conservar: rec.conservar });
  vista.__muestra = {};
  const ev = vista.get(eq.clave);
  global.SGADD_APP = { estado: { planillaId: 'demo', idx: base } };
  global.EQUIPOS = { tab: 'plantel' };
  V.limpiar(); V.ventana(0); V.resultado('');

  const d = B.plantelVentana(vista, eq.clave, { completo: base });
  check('muestra «solo de local»: cada columna conoce a su rival y el marcador', d.partidos.length > 0 && d.partidos.every(p => p.rival && typeof p.contra === 'number'), d.partidos[0]);
  const hm = V.plantelEquipo(vista, ev, {});
  check('sin «contra ,», sin ventanas y sin «Últimos 4 del equipo»', !/contra ,/.test(hm) && !/data-selector-ventana/.test(hm)
    && (() => { V.elegir(d.jugadores[0].clave); return !/Últimos 4 del equipo/.test(V.plantelEquipo(vista, ev, {})); })());
  const tc = B.tiroConcedido(vista, eq.clave, base);
  check('y «lo que nos tiran» sale de los partidos de la muestra', tc && tc.partidos > 0 && tc.partidos <= ev.partidos.length, tc && tc.partidos);
  check('en pantalla tampoco dice que faltan planillas', !/No hay planillas de los dos equipos/.test(V.tiroEquipo(vista, ev)));
  const sinNombre = B.plantelVentana({ get: (k) => vista.get(k), partido: (i) => vista.partido(i) }, eq.clave);
  check('sin índice completo y sin nombre, se omite «contra»', sinNombre.partidos.some(p => !p.rival)
    && !/contra ,|contra "/.test(V.plantelEquipo({ get: (k) => vista.get(k), partido: (i) => vista.partido(i), liga: vista.liga, leer: vista.leer }, ev, {})));
  delete global.SGADD_APP;

  /* El onclick, decodificado y ejecutado con el SGADD_UI de verdad. */
  global.SGADD_UI = require('./js/sgadd-ui.js');
  const nom = "O'BRIEN, SEAN";
  const e = { clave: 'A', nombre: 'ATENAS A', partidos: [{ __id: "v'1", __fecha: new Date(2026, 2, 1) }] };
  const lado = (box) => ({ lados: [{ equipo: e, fila: { PTS: 70 }, box: box }, { equipo: otro, fila: { PTS: 60 }, box: [] }] });
  const idxDe = (box) => ({ get: () => e, partido: () => lado(box), leer: () => null, liga: { jugadoresPorEquipo: new Map(), jugadores: [] } });
  const uno = (n, min, mas) => Object.assign({ NOMBRES: n, __clave: n, MIN: min, PTS: 2, T2C: 1, T2I: 2, T3C: 0, T3I: 0, T1C: 0, T1I: 0 }, mas);
  const iB = idxDe([uno(nom, 30), uno('DOS, B', 20)]);
  V.plantelEquipo(iB, e, {}); V.limpiar();
  const decodificar = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const ataque = V.plantelEquipo(iB, e, {}).match(/onclick="(SGADD_BOXUI\.elegir\([^"]*BRIEN[^"]*)"/);
  new Function('SGADD_BOXUI', decodificar(ataque[1]))(V);
  check('un apellido con apóstrofo se elige y su chip queda encendido', V.estadoDe(e).sel[0] === nom && /uni-jug uni-jug-on/.test(V.plantelEquipo(iB, e, {})), V.estadoDe(e).sel);
  let abierto = null; global.equiposVerPartido = (i) => { abierto = i; };
  new Function(decodificar(V.plantelEquipo(iB, e, {}).match(/onclick="(equiposVerPartido\([^"]*)"/)[1]))();
  check('y la columna abre el partido con comilla en el id', abierto === "v'1", abierto);
  delete global.SGADD_UI; delete global.equiposVerPartido;

  /* Elegidos de otra fase: no ocupan lugar. */
  const seisJ = ['J1', 'J2', 'J3', 'J4', 'J5', 'J6'].map((n, i) => uno(n, 30 - i));
  const i7 = idxDe(seisJ);
  V.plantelEquipo(i7, e, {}); V.estadoDe(e).sel = ['F1', 'F2', 'F3', 'F4', 'F5'];
  V.elegir('J1');
  check('los elegidos que no están en los datos vigentes se descartan antes de contar', V.estadoDe(e).sel.join() === 'J1', V.estadoDe(e).sel);
  ['J2', 'J3', 'J4', 'J5', 'J6'].forEach(c => V.elegir(c));
  check('hasta 5 elegidos', V.estadoDe(e).sel.length === 5);

  /* El widget de Resumen: sin los filtros de Plantel, y el sexto avisa ahí mismo. */
  V.ventana(4); V.resultado('P');
  global.EQUIPOS = { tab: 'resumen' };
  const w = V.plantelEquipo(i7, e, {});
  check('el widget es la temporada entera, sin filtros, con los elegidos', /Temporada · 1 partido/.test(w) && !/uni-barra/.test(w) && /pl-elegida/.test(w), w.match(/<p class="rend-mini">[^<]*/));
  const nodo = { textContent: '' };
  let salto = 0;
  global.equiposSaltar = () => { salto++; };
  global.document = { querySelectorAll: () => [nodo], getElementById: () => null };
  V.elegir('J6');
  check('un sexto desde el widget se avisa ahí, sin saltar', salto === 0 && /Ya hay 5/.test(nodo.textContent) && /data-pl-widget/.test(w), [salto, nodo.textContent]);
  delete global.document; delete global.equiposSaltar;
  global.EQUIPOS = { tab: 'plantel' };
  V.limpiar(); V.ventana(0); V.resultado('');

  const h = V.plantelEquipo(i7, e, {});
  check('el aviso para lectores va fuera del bloque que se reemplaza', h.indexOf('id="plantelAviso"') !== -1 && h.indexOf('id="plantelAviso"') < h.indexOf('id="plantelVivo"')
    && !/aria-live|role="status"/.test(h.slice(h.indexOf('id="plantelVivo"'))), h.slice(0, 200));
  check('en la hoja del informe la tabla no lleva ontoggle', /\$\{enHoja \? '' : ` ontoggle=/.test(src));

  /* Fila repetida y minutos sin cargar. */
  const rep = B.plantelVentana(idxDe([uno('G', 30, { PTS: 8 }), uno('G', 10, { PTS: 2 })]), 'A').jugadores;
  check('una fila repetida del mismo jugador se suma', rep.length === 1 && rep[0].min === 40 && rep[0].pts === 10 && rep[0].T2.i === 4, rep[0]);
  const sm = B.plantelVentana(idxDe([uno('G', 30, { PTS: 8 }), uno('K', '', { PTS: 2 }), uno('Z', 0, { PTS: 0, T2C: 0, T2I: 0 })]), 'A');
  const k = sm.jugadores.find(j => j.clave === 'K');
  check('MIN en blanco con datos: «sin minutos cargados», ni ausente ni 0', k.celdas["v'1"] === 'sd' && k.min === null && k.pj === 0 && B.sumaPlantel(sm, ['K']).pts.suyo === 2
    && B.sumaPlantel(sm, ['K']).pts.equipo === 10 && sm.jugadores.find(j => j.clave === 'Z').min === 0, k);
  check('y se lee así en la grilla', /sin minutos cargados/.test(V.plantelEquipo(idxDe([uno('G', 30), uno('K', '', { PTS: 2 })]), e, {})));

  /* Pantallas. */
  const html = V.plantelEquipo(idxDe([uno('PEREZ, ANA', 36), uno('PAZ, LUIS', 4)]), e, {});
  check('sin foto ni dorsal, dos iniciales como en el gráfico', html.indexOf('>' + CH.inicialesJugador('PEREZ, ANA') + '</span>') !== -1 && CH.inicialesJugador('PEREZ, ANA') === 'AP');
  const pasos = [1, 9, 17, 25, 40].map((m) => V.plantelEquipo(idxDe([uno('G', m)]), e, {}).match(/class="pl-c( pl-claro)?" style="--i:(\d+)"/));
  check('la escala va de casi fondo a bien claro, sin el medio que no contrasta', pasos.every(Boolean) && pasos[0][2] <= 12 && pasos[4][2] >= 90
    && pasos.every(p => (p[2] <= 38 && !p[1]) || (p[2] >= 66 && !!p[1])), pasos.map(p => p && p[2]));
  const clubes = { get: () => e, leer: () => null, liga: { jugadoresPorEquipo: new Map(), jugadores: [] },
    partido: (i) => ({ lados: [{ equipo: e, fila: { PTS: 70 }, box: [uno('G', 30)] },
      { equipo: { clave: i, nombre: i === "v'1" ? 'UNIVERSAL LA PLATA' : 'UNIVERSAL BERISSO' }, fila: { PTS: 60 }, box: [] }] }) };
  e.partidos.push({ __id: 'v2', __fecha: new Date(2026, 2, 8) });
  global.LOGOS = { getUrl: () => null };
  const sinEscudo = V.plantelEquipo(clubes, e, {});
  check('sin escudo: palabras enteras y distintas para los que empiezan igual', />01\/03 UNIVERSAL LA</.test(sinEscudo) && />08\/03 UNIVERSAL BERISSO</.test(sinEscudo), sinEscudo.match(/class="pl-f">[^<]*/g));
  global.LOGOS = { getUrl: (n) => 'logos/' + n.length + '.webp' };
  const conEscudo = V.plantelEquipo(clubes, e, {});
  check('con escudo: escudo y fecha, nombre completo en el título', /<img class="pl-escudo" src="logos\/18\.webp"/.test(conEscudo) && />01\/03</.test(conEscudo) && /contra UNIVERSAL LA PLATA/.test(conEscudo));
  delete global.LOGOS; delete global.EQUIPOS;
  const css = fs.readFileSync('index.html', 'utf8');
  check('la grilla abre por los partidos recientes y ocupa todo el ancho', /\.pl-scroll \{[^}]*direction: rtl/.test(css) && /\.pl-grid \{ direction: ltr; margin-right: auto; width: 100%/.test(css));
  check('Dobles, Triples y Libres en todos lados', B.tiradores(idxDe([uno('G', 30)]), 'A').map(t => t.label).join() === 'Dobles,Triples,Libres');
}

console.log('15 · la tercera vuelta: tramo, ventanas y casos sin minutos');
{
  const e = { clave: 'A', nombre: 'ATENAS A', partidos: [] };
  const uno = (n, min, mas) => Object.assign({ NOMBRES: n, __clave: n, MIN: min, PTS: 2, T2C: 1, T2I: 2, T3C: 0, T3I: 0, T1C: 0, T1I: 0 }, mas);
  const con = (n, box) => {
    e.partidos = Array.from({ length: n }, (x, i) => ({ __id: 'w' + i, __fecha: new Date(2026, 4, i + 1) }));
    return { get: () => e, leer: () => null, liga: { jugadoresPorEquipo: new Map(), jugadores: [] },
      partido: (i) => ({ lados: [{ equipo: e, fila: { PTS: 70 }, box: box(Number(i.slice(1))) }, { equipo: otro, fila: { PTS: 60 }, box: [] }] }) };
  };
  global.EQUIPOS = { tab: 'plantel' };
  const fresco = () => { V.limpiar(); V.ventana(0); V.resultado(''); };

  const nada = con(3, () => [uno('G', null)]);
  let h = null;
  try { h = V.tiroEquipo(nada, e); } catch (err) { h = err.message; }
  check('con MIN en blanco en todas las filas, Tiro no se cae', /box-tiradores/.test(h) && !/tiroVivo/.test(h), h.slice(0, 200));

  const mixto = con(3, (i) => [uno('G', 30), uno('K', i ? 20 : '')]);
  V.plantelEquipo(mixto, e, {}); fresco(); V.elegir('K');
  check('el panel suma «N sin minutos cargados»', /jugó 2 de 3 partidos · 1 sin minutos cargados/.test(V.plantelEquipo(mixto, e, {})));
  const soloSd = con(3, () => [uno('G', 30), uno('K', '')]);
  V.plantelEquipo(soloSd, e, {}); fresco(); V.elegir('K');
  h = V.plantelEquipo(soloSd, e, {});
  check('y si nunca tiene minutos no dice «no jugó»', /3 sin minutos cargados/.test(h) && !/no jugó en estos partidos/.test(h));

  const enCero = con(3, () => [uno('G', 30), uno('K', 0)]);
  V.plantelEquipo(enCero, e, {}); fresco(); V.elegir('K');
  h = V.plantelEquipo(enCero, e, {});
  check('con 0 minutos y tiros dice «figura con 0 minutos»', /figura con 0 minutos/.test(h) && !/no jugó en estos partidos/.test(h));

  const cero = B.plantelVentana(con(1, () => [uno('G', 30), uno('K', 0, { PTS: 3 })]), 'A');
  check('0 minutos con puntos suma al jugador y al equipo', B.sumaPlantel(cero, ['K']).pts.suyo === 3 && B.sumaPlantel(cero, ['K']).pts.equipo === 5);

  fresco();
  const n5 = con(5, () => [uno('G', 30)]);
  h = V.plantelEquipo(n5, e, {});
  check('solo se ofrecen ventanas más chicas que los partidos', /data-pl="v:4"/.test(h) && !/data-pl="v:6"|data-pl="v:10"/.test(h));
  const n4 = con(4, () => [uno('G', 30)]);
  V.plantelEquipo(n4, e, {}); V.elegir('G');
  h = V.plantelEquipo(n4, e, {});
  check('sin ninguna, no hay grupo; y «Últimos 4 del equipo» pide más de 4', !/data-selector-ventana/.test(h) && !/Últimos 4/.test(h));
  V.ventana(4);
  check('una ventana guardada que ya no se ofrece vuelve a la temporada', /Temporada · 3 partidos/.test(V.plantelEquipo(con(3, () => [uno('G', 30)]), e, {})));

  fresco();
  const fila = (torneo, fase) => ({ EQUIPO: 'ATENAS A', TORNEO: torneo, FASE: fase, PARTIDO: 'ATENAS A VS UNIVERSAL', FECHA: '01/03/2026' });
  const hojas = { 'Base Datos E': { cols: [], filas: [fila('Ida', 'Regular'), fila('Vuelta', 'Regular'), fila('Playoffs', 'Final')] } };
  const combos = S.combinacionesTorneoFase(hojas);
  const poner = (torneo, fase) => { global.SGADD_APP = { estado: { planillaId: 't', hojas: hojas, torneo: torneo, fase: fase } }; };
  const de = (f) => combos.find(f);
  const total = de(c => c.fase === 'REGULAR' && c.torneo === S.TORNEO_TOTAL), ida = de(c => c.torneo === 'IDA'), fin = de(c => c.fase === 'FINAL');
  const vista = () => V.plantelEquipo(con(6, () => [uno('G', 30)]), e, {});
  poner(total.torneo, total.fase); V.plantelEquipo(n5, e, {}); fresco();
  check('en el total de la regular se llama Temporada', />Temporada</.test(vista()) && !/Esta fase/.test(vista()));
  for (const c of [fin, ida]) {
    poner(c.torneo, c.fase); vista(); fresco(); V.elegir('G');
    h = vista();
    check('en ' + c.id + ' dice «Esta fase» en botón, grilla, panel y PDF', />Esta fase</.test(h) && /Esta fase · 6 partidos/.test(h) && /en esta fase 30,0/.test(h)
      && !/Temporada|la temporada/.test(h) && /Esta fase · 6 partidos/.test(V.conPapel(vista)), h.match(/(Temporada|la temporada)[^<]*/g));
    fresco();
  }
  delete global.SGADD_APP;

  const css = require('fs').readFileSync('index.html', 'utf8');
  check('con pocos partidos la grilla no se estira', /class="pl-grid" style="max-width:\d+px"/.test(V.plantelEquipo(con(1, () => [uno('G', 30)]), e, {}))
    && !/class="pl-grid" style=/.test(V.plantelEquipo(con(12, () => [uno('G', 30)]), e, {})) && /\.pl-grid \{[^}]*margin-right: auto/.test(css));
  check('en el PDF «MIN/PJ» entra en su columna', /#informeSalida \.pl-grid thead :is\(\.pl-prom, \.pl-nom\)[^{]*\{ font-size: 5pt !important/.test(css));
  delete global.EQUIPOS;
}

console.log('13 · las solapas, con capa y sin capa');
{
  const ambito = (capa) => new Function('SGADD_PBP', 'SGADD', 'EQUIPOS', src.match(/const EQUIPOS_TABS = \[[\s\S]*?\n\]\n/)[0]
    + src.match(/const EQUIPOS_TABS_BOX = \{[\s\S]*?\n\};\n/)[0] + 'const equiposConCapa = () => SGADD_PBP.activa();\n'
    + src.match(/function equiposTabReal[^\n]*\n/)[0] + funcion('equiposTabsOfrecidas') + funcion('equiposResolverTab')
    + 'return { tabs: equiposTabsOfrecidas, real: equiposTabReal, resolver: equiposResolverTab };')({ activa: () => capa }, S, { tab: 'pbp' });
  const sin = ambito(false), con = ambito(true);
  check('sin capa no hay solapa de Rotación y queda Tiro', !sin.tabs().some(t => t.id === 'pbp') && sin.tabs().find(t => t.id === 'pbp-tiro').label === 'Tiro');
  check('un link viejo a `pbp` abre Plantel', sin.real('pbp') === 'plantel' && sin.resolver(null) === 'plantel');
  check('con capa: Quintetos y Mapa de tiro como están', con.tabs().find(t => t.id === 'pbp').label === 'Quintetos' && con.tabs().find(t => t.id === 'pbp-tiro').label === 'Mapa de tiro' && con.real('pbp') === 'pbp');
  const R = require('./js/sgadd-resumen.js');
  const t = R.normalizarTablero({ v: R.VERSION_TABLERO, orden: [{ id: 'equipo.box.minutos', ancho: 6 }, { id: 'equipo.plantel.minutos', ancho: 6 }] });
  check('el widget viejo de Rotación es el de Plantel, una vez', t.orden.length === 1 && t.orden[0].id === 'equipo.plantel.minutos', t.orden);
  const I = require('./js/sgadd-informe.js');
  const ids = [].concat(...I.estructura().map(x => x.subs.map(y => y.id)));
  check('en el PDF la grilla está una sola vez, en Plantel, y sin sección Rotación', ids.filter(i => i === 'equipo.plantel.minutos').length === 1
    && ids.indexOf('equipo.box.minutos') === -1 && !I.estructura().some(x => x.id === 'rotacion') && I.estructura().find(x => x.id === 'plantel').subs[0].id === 'equipo.plantel.minutos');
}

console.log('\n' + (mal ? '✗ HAY FALLAS   ' : '✓ TODO OK   ') + ok + ' pasaron, ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
