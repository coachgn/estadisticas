/* =====================================================================
   test-resumen.js · la pestaña Resumen del equipo (punto 195)

     node test-resumen.js

   El motor con casos exactos, y la vista armada con los módulos REALES en
   un contexto de Node sobre el snapshot de la demo: un solo selector, los
   mismos números que General y Plantel, DRTG invertido, el escenario de
   bajas, los permisos por plan, los estados vacíos y el sello del PDF.
   ===================================================================== */
'use strict';
const fs = require('fs');
const vm = require('vm');
const R = require('./js/sgadd-resumen.js');

let ok = 0, mal = 0;
function check(n, c, d) {
  if (c) { ok++; console.log('  ✓ ' + n); }
  else { mal++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + JSON.stringify(d) : '')); }
}
const titulo = (t) => console.log('\n' + t);
const cerca = (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= (tol || 1e-9);
const limpio = (h) => !/NaN|undefined|\[object|Infinity/.test(h);

titulo('1 · La distribución y «lo normal»');
{
  const d = R.distribucion([0.5, 0.5, 0.5, 0.5]);
  check('cuatro monedas: 1-4-6-4-1 sobre 16', d.dist.map(x => Math.round(x * 16)).join() === '1,4,6,4,1' && cerca(d.esperadas, 2));
  const r = R.rango(d);
  check('lo más probable 2-2, lo normal entre 1 y 3', r.moda === 2 && r.desde === 1 && r.hasta === 3 && r.masa >= 0.75, r);
  check('el récord se escribe ganados-perdidos', R.record(r.moda, r.n) === '2-2');
  check('dos partidos: se arma igual', R.distribucion([1, 0]).dist.join() === '0,1,0');
  check('sin probabilidades válidas no hay distribución', R.distribucion([]) === null && R.distribucion([0.5, NaN]) === null && R.rango(null) === null);
}

titulo('2 · Descanso, gira y concentración');
{
  const mios = [
    { fecha: '2026-03-01', jugado: true, esLocal: true },
    { fecha: '2026-03-08', jugado: true, esLocal: false },
    { fecha: '2026-03-15', jugado: true, esLocal: false },
    { fecha: '2026-03-24', jugado: false, esLocal: false },
  ];
  const c = R.contextoCalendario(mios, '2026-03-20');
  check('5 días desde el último y 4 hasta el próximo', c.diasDesde === 5 && c.diasHasta === 4, c);
  check('3.ª visita seguida', c.visitasSeguidas === 3);
  check('si el próximo es de local, no hay gira', R.contextoCalendario([{ fecha: '2026-03-30', jugado: false, esLocal: true }], '2026-03-20').visitasSeguidas === 0);
  const v = R.contextoCalendario([], '2026-03-20');
  check('sin partidos: null, nunca 0 falso', v.diasDesde === null && v.diasHasta === null && v.proximo === null);
  const j = (min) => ({ MIN: min, PJ: 2 });
  check('concentración: los 5 de más minutos sobre el total', cerca(R.concentracion([30, 30, 30, 30, 30, 25, 25].map(j)).pct, 75));
  check('con menos de 5 jugadores no hay dato', R.concentracion([j(30), j(20)]) === null);
}

titulo('3 · El vaivén partido a partido');
{
  const serie = (l) => l.map(v => ({ n: v, d: 1 }));
  const v = R.vaiven(serie([10, 12, 8, 14, 6, 10, 12, 8]));
  check('media y desvío de la serie', cerca(v.valor, 10) && cerca(v.s, Math.sqrt(48 / 7), 1e-9) && v.n === 8, v);
  const banda = 1.5 * v.s * Math.sqrt(1 / 4 - 1 / 8);
  check('hay cambio solo si supera 1,5·s·√(1/4 − 1/n)', R.cambio(10 + banda * 0.99, 10, false, v, 4).estado === 'estable'
    && R.cambio(10 + banda * 1.01, 10, false, v, 4).estado === 'mejora');
  check('invertida: bajar es mejorar', R.cambio(5, 10, true, v, 4).estado === 'mejora');
  check('con menos de 8 partidos no hay respuesta', R.cambio(30, 10, false, R.vaiven(serie([1, 2, 3, 4, 5, 6, 7])), 4) === null);
  check('sin vaivén o sin dato, sin cambio', R.cambio(30, 10, false, null, 4) === null && R.cambio(null, 10, false, v, 4) === null);
  check('contra la liga: la distancia tiene que superar s/√n', R.lejosDeLaLiga(10, 10 + v.s / Math.sqrt(8) * 1.1, v)
    && !R.lejosDeLaLiga(10, 10 + v.s / Math.sqrt(8) * 0.9, v));
  const items = [{ clave: 'RD%' }, { clave: 'T1%' }, { clave: 'RO Opp%' }];
  check('RD% y RO% del rival son el mismo dato: queda uno', R.sinRepetidos(items, new Set()).map(x => x.clave).join() === 'RD%,T1%');
}

titulo('4 · El escenario y el adaptador del simulador');
{
  const base = [{ nombre: 'PEREZ, ANA' }];
  const ov = new Map([['GOMEZ, LU', { nombre: 'GOMEZ, LU', juega: false }], ['PEREZ, ANA', { nombre: 'PEREZ, ANA', juega: true }]]);
  check('los interruptores van encima del buzón', R.bajasEfectivas(base, ov).map(b => b.nombre).join() === 'GOMEZ, LU');
  const c = R.cambiosDeEscenario(base, ov);
  check('sin X · con Y', c.activo && c.sin.join() === 'GOMEZ, LU' && c.con.join() === 'PEREZ, ANA');
  check('volver al estado de la base no es un escenario', !R.cambiosDeEscenario(base, new Map([['PEREZ, ANA', { nombre: 'PEREZ, ANA', juega: false }]])).activo);
  const idx = { get: (k) => k === 'FUERA' ? null : { clave: k } };
  const s = R.simular({ idx: idx, clave: 'A', partidos: [{ rivalClave: 'FUERA', esLocal: true }], bajas: [] });
  check('rival sin muestra: no se proyecta y no hay distribución', !s.completo && s.faltan === 1 && s.distribucion === null && s.margenMedio === null);
  const h = R.historia([{ fecha: '2026-03-01', gano: true, a: 80, b: 70, rival: 'X' }, { fecha: '2026-03-15', gano: true, a: 90, b: 70, rival: 'Y' }],
    [{ fecha: '2026-03-08', gano: false, puntosPropios: 60, puntosRival: 61, rival: 'Z' }]);
  check('lo cargado a mano entra en su fecha', h.map(p => p.rival).join() === 'X,Z,Y' && h[1].manual && !h[1].gano && h[1].a === 60);
}

/* ===================================================================== */
/* La vista, con los módulos reales en un contexto. */
const ctx = vm.createContext({ console: console, setTimeout: () => 0, clearTimeout: () => {}, window: { location: { hash: '' } } });
['sgadd-core', 'sgadd-config', 'sgadd-escalones', 'sgadd-auth', 'sgadd-ui', 'sgadd-muestra', 'sgadd-clasificacion', 'sgadd-estados', 'sgadd-fixture', 'sgadd-rendimiento', 'sgadd-conclusiones',
  'sgadd-4factores', 'sgadd-forma', 'sgadd-unidades', 'sgadd-nivel', 'sgadd-scouting', 'sgadd-demo', 'sgadd-resumen', 'sgadd-box', 'sgadd-boxui', 'sgadd-resumenui', 'sgadd-equipos']
  .forEach((n) => vm.runInContext(fs.readFileSync('./js/' + n + '.js', 'utf8'), ctx, { filename: n }));
const en = (codigo) => vm.runInContext(codigo, ctx);
/* En la app son del `index.html`. */
ctx.escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>]/g, '');
ctx.escapeAttr = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, '');
ctx.CRUDO = fs.readFileSync('./demo/datos-demo.json', 'utf8');

en(`
  var H = (function (r) { return r.hojas || r; })(SGADD_DEMO.rehidratar(JSON.parse(CRUDO)));
  var T = SGADD.tramoPorDefecto(SGADD.combinacionesTorneoFase(H));
  var IDX = SGADD.construirIndice(H, { fase: T.fase, torneo: T.torneo });
  var EQ = IDX.lista().slice().sort(function (a, b) { return b.partidos.length - a.partidos.length; })[0];
  var SGADD_APP = { estado: { hojas: H, idx: IDX, planillaId: 'x', torneo: T.torneo, fase: T.fase, tramoIndice: T },
    planillaActual: function () { return { id: 'x', label: 'Muestra' }; }, enLlave: function () { return false; },
    enPostemporada: function () { return false; }, idxTemporada: function () { return null; } };
  var BUZON = {};
  var SGADD_BUZON = { estadoDe: function (n) { return BUZON[n] || null; } };
  var LOGOS = { getUrl: function () { return null; }, iniciales: function () { return ''; } };
`);
const sesion = (plan) => en(plan
  ? 'SGADD_AUTH.establecerSesion({ email: "dt@club.invalid", plan: "' + plan + '", equipoAsignado: EQ.clave })'
  : 'SGADD_AUTH.establecerSesion(null)');
/* El calendario se le da armado: cuatro rivales de la liga en los próximos días. */
en(`
  var RIVALES = IDX.lista().filter(function (e) { return e.clave !== EQ.clave && e.partidos.length >= 3; }).slice(0, 4);
  var MIOS = RIVALES.map(function (r, i) {
    return { fecha: '2099-01-0' + (i + 1), jugado: false, esLocal: i === 0, rival: r.nombre, rivalClave: r.clave };
  });
  SGADD_FIXTURE.agendaDeEquipo = function () { return { hoy: '2098-12-30', mios: MIOS }; };
`);
const vista = () => en('SGADD_RESUMENUI.html(IDX, EQ)');

titulo('5 · La pestaña de entrada');
{
  check('Resumen es la primera pestaña', en('EQUIPOS_TABS[0].id') === 'resumen' && en('EQUIPOS_TABS[1].id') === 'general');
  en('SGADD.CATALOGO.patronEquipoPropio = new RegExp("^" + EQ.clave.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&") + "$")');
  check('el equipo propio sin pestaña en la ruta abre Resumen', en('EQUIPOS.tab = null; equiposResolverTab(EQ)') === 'resumen');
  check('cualquier otro abre General', en('EQUIPOS.tab = null; equiposResolverTab(RIVALES[0])') === 'general');
  check('una pestaña explícita no cambia', en('EQUIPOS.tab = "general"; equiposResolverTab(EQ)') === 'general');
  en('window.location.hash = "#/x/REGULAR/equipos/abc/general"; SGADD_APP.aplicarTorneoRuta = function () {}; equiposLeerRuta()');
  check('los links viejos a /general siguen igual', en('EQUIPOS.tab') === 'general');
  en('window.location.hash = "#/x/REGULAR/equipos/abc"; equiposLeerRuta()');
  check('sin pestaña queda por resolver', en('EQUIPOS.tab') === null);
}

titulo('6 · El tablero: un selector, números iguales y sin párrafos');
{
  sesion(null);
  const h = vista();
  check('arma los bloques', ['forma', 'proximos', 'descanso', 'sostener', 'tiro', 'plantel', 'cruce'].every(w => h.indexOf('data-rsm="' + w + '"') !== -1));
  check('sin lo que se eliminó', !/data-rsm="(conclusion|metricas|bajas|momento)"|<table|<details|rsm-insignia/.test(h));
  check('sin NaN, undefined ni [object', limpio(h), (h.match(/.{40}(NaN|undefined|\[object|Infinity).{40}/) || [])[0]);
  check('fase regular: dos períodos, sin «Año completo»', (h.match(/SGADD_RESUMENUI\.ventana\(/g) || []).length === 2 && !/<select/.test(h) && !/rsmVent_anio/.test(h));
  check('terminología del Glosario', ['ORTG', 'DRTG', 'NET RTNG', 'eFG%', 'TS%', 'PPP', 'USG%'].every(t => h.indexOf(t) !== -1)
    && !/por 100 posesiones/i.test(h));
  check('el plantel usa el formato de la tabla de Plantel', en(`(function () {
    var j = SGADD_4F.plantelDe(IDX, EQ.clave)[0];
    var f = IDX.liga.jugadoresPorEquipo.get(EQ.clave).filter(function (x) { return x['NOMBRES'] === j.nombre; })[0];
    return ['MIN','PTS','USG%','TS%','+/-'].every(function (c) { return SGADD_RESUMENUI.cuerpo().indexOf('data-l="' + c + '">' + plantelTexto(f, c, 'promedio') + '</dd>') !== -1; }); })()`));
  check('el +/- promedio lleva un decimal y nunca «+0,0» ni «−0,0»', en("plantelTexto({ '+/-': 4 }, '+/-', 'promedio')") === '+4,0'
    && en("plantelTexto({ '+/-': 0.04 }, '+/-', 'promedio')") === '0,0' && en("plantelTexto({ '+/-': -0.04 }, '+/-', 'promedio')") === '0,0');
  check('dos barras de reparto: equipo y liga, con las cuatro partes', (h.match(/class="rsm-reparto"/g) || []).length === 2 && /Pérdidas <b>/.test(h));
  check('tiro con su diferencia contra la liga', (h.match(/class="rsm-badge"/g) || []).length === 3 && /vs liga|= liga/.test(h));
  check('los últimos 4 son los de la muestra «sus últimos 4»', en(`(function () {
    var rec = SGADD_MUESTRA.recortarPorCondicion(H, T, { tipo: 'ultimos', n: 4 });
    var v = SGADD.construirIndice(rec.hojas, { fase: T.fase, torneo: SGADD.TORNEO_TOTAL, conservar: rec.conservar });
    var m = SGADD_RESUMENUI.estado.modelo;
    return !!m.idx4 && m.idx4.leer(EQ.clave, 'RTNG DEF').valor === v.leer(EQ.clave, 'RTNG DEF').valor && m.idx4.get(EQ.clave).partidos.length === 4; })()`));
  check('DRTG va invertido y la flecha sigue el rendimiento', en(`SGADD_RESUMENUI.estado.modelo.ratings.every(function (m) { return !m.cambio || m.cambio.estado === 'estable' || (m.cambio.estado === 'mejora') === (m.invertida ? m.cambio.delta < 0 : m.cambio.delta > 0); })`));
  check('lo más probable con el rango', /class="rsm-num">\d-\d<\/span><span class="rsm-nota">lo esperable · (entre )?\d/.test(h));
  check('el descanso aclara que no es carga física', /Minutos de partido, no carga física/.test(h));
  check('las bajas dicen que son de carga manual', /Carga manual del buzón/.test(h));
  en('SGADD_RESUMENUI.ventana("u4")');
  const h4 = vista();
  check('con Últimos 4 cambian Plantel y Tiro', /Plantel · Últimos 4/.test(h4) && /data-rsm="tiro"><div class="rsm-cab"><h4 class="rsm-titulo">(?:(?!<\/h4>)[\s\S])*?De dónde tira · % de las plays(?:(?!<\/h4>)[\s\S])*?<\/h4><span class="bento-chip">Últimos 4</.test(h4) && limpio(h4));
  en('SGADD_RESUMENUI.ventana("temporada")');
}

titulo('7 · El escenario: feedback siempre, antes y después y restablecer');
{
  sesion('ORO');
  let h = vista();
  check('con ORO: porcentaje e interruptores accesibles', /data-barra-victoria/.test(h) && /role="switch" aria-label="Juega [^"]+"[^>]*aria-checked="true"/.test(h) && !/rsm-escenario/.test(h) && limpio(h));
  en(`var FIG = SGADD_4F.plantelDe(IDX, EQ.clave).slice().sort(function (a, b) { return b.min * b.ppp - a.min * a.ppp; })[0];
    var ANTES = SGADD_RESUMENUI.estado.modelo.sim.margenMedio;
    SGADD_RESUMENUI.juega(FIG.nombre, false)`);
  h = vista();
  check('antes, badge, margen y Restablecer en la misma línea', /<p class="rsm-cambio"><span>antes \d+ %<\/span>[\s\S]{0,200}margen [+−]?[\d,]+ → [+−]?[\d,]+<\/span><button [^>]*id="rsmReset"[^>]*>Restablecer<\/button><\/p>/.test(h));
  const barra = (h.match(/<div class="barra-victoria-n">([\s\S]*?)<\/div>/) || [])[1] || '';
  const nums = (barra.replace(/<[^>]*title="[^"]*"/g, '<').match(/\d+(,\d+)? %/g) || []);
  check('un solo juego de números enteros que suman 100', nums.length === 2 && nums.every(n => n.indexOf(',') === -1) && parseInt(nums[0], 10) + parseInt(nums[1], 10) === 100
    && (h.match(/data-barra-victoria/g) || []).length === 1, nums);
  check('la card dice «No juega»', /rsm-fuera[\s\S]{0,900}>No juega</.test(h));
  check('y las de quienes absorben, sus minutos', /\+\d+ min/.test(h) && en('SGADD_RESUMENUI.estado.modelo.absorben.size') > 0);
  check('los minutos salen de `reemplazo` del motor', en(`(function () { var M = SGADD_RESUMENUI.estado.modelo;
    var i = SGADD_4F.impactoBajas(M.idxSim, EQ.clave, M.bajasEf);
    var m = SGADD_RESUMEN.minutosEnteros(i.reparto);
    return m.length === M.absorben.size && m.every(function (x) { return M.absorben.get(SGADD_RESUMEN.normNombre(x.nombre)) === x.min; }); })()`));
  check('el reparto entero cierra con su total y trae a todos los que absorben, no solo tres', en(`(function () { var M = SGADD_RESUMENUI.estado.modelo;
    var i = SGADD_4F.impactoBajas(M.idxSim, EQ.clave, M.bajasEf);
    var total = i.reparto.reduce(function (a, x) { return a + x.minExtra; }, 0);
    var suma = SGADD_RESUMEN.minutosEnteros(i.reparto).reduce(function (a, x) { return a + x.min; }, 0);
    return i.reparto.length >= i.reemplazo.length && total > 0 && Math.abs(suma - total) <= 0.5; })()`));
  check('la base no se toca y la baja no mejora el margen', en('SGADD_RESUMENUI.estado.modelo.sim.margenMedio === ANTES && SGADD_RESUMENUI.estado.modelo.simEsc.margenMedio <= ANTES + 0.5'));
  check('no escribe en el buzón', en('Object.keys(BUZON).length') === 0);
  check('el PDF lleva el sello con los nombres', /ESCENARIO SIMULADO · sin /.test(en('SGADD_RESUMENUI.selloPdf(SGADD_RESUMENUI.estado.modelo)')));
  en('SGADD_RESUMENUI.restablecer()');
  vista();
  check('restablecer: sin escenario y sin sello', en('SGADD_RESUMENUI.selloPdf(SGADD_RESUMENUI.estado.modelo)') === '' && !/rsm-escenario/.test(vista()));
  en('SGADD_RESUMENUI.juega(FIG.nombre, false); SGADD_APP.estado.fase = "OTRA"');
  check('cambiar de tramo borra el escenario', !/rsm-escenario/.test(vista()));
  en('SGADD_APP.estado.fase = T.fase');
  en('BUZON[FIG.nombre] = { id: "SUSPENSO", emoji: "x", label: "Suspenso" }');
  h = vista();
  check('la base sale del buzón: «No juega», sin escenario', /No juega/.test(h) && !/rsm-escenario/.test(h) && en('SGADD_RESUMENUI.estado.modelo.bajasBase.length') === 1);
  en('delete BUZON[FIG.nombre]');
}

titulo('8 · Comparar de 2 a 4');
{
  vista();
  en(`var J = SGADD_4F.plantelDe(IDX, EQ.clave).map(function (j) { return IDX.liga.jugadoresPorEquipo.get(EQ.clave).filter(function (x) { return x['NOMBRES'] === j.nombre; })[0]; });
      J.slice(0, 5).forEach(function (j) { SGADD_RESUMENUI.comparar(j.__clave, true); })`);
  const h = vista();
  check('tope de 4, fijados arriba y el resto atenuado', (h.match(/class="rsm-jcard rsm-fijada/g) || []).length === 4 && /rsm-atenuada/.test(h));
  en('J.slice(0, 5).forEach(function (j) { SGADD_RESUMENUI.comparar(j.__clave, false); })');
}

titulo('9 · Permisos por plan');
{
  const A = require('./js/sgadd-auth.js');
  check('declarados como bloques de Equipos', A.BLOQUES['equipos.resumen-escenario'].plan === 'ORO' && A.BLOQUES['equipos.resumen-cruce'].plan === 'PLATA'
    && A.BLOQUES['equipos.resumen-cruce'].seccion === 'equipos');
  sesion('BRONCE');
  let h = vista();
  check('Bronce: récord probable, sin %, interruptor ni cruces', /lo esperable/.test(h) && !/data-barra-victoria|role="switch"|rsm-cruces|rsm-pill/.test(h) && /Plan Plata/.test(h));
  sesion('PLATA');
  h = vista();
  check('Plata: cruces del partido, sin escenario', /rsm-cruces/.test(h) && !/data-barra-victoria|role="switch"|rsm-pill/.test(h));
  sesion('ORO');
  h = vista();
  check('Oro: todo', /data-barra-victoria/.test(h) && /role="switch"/.test(h) && /rsm-cruces/.test(h));
}

titulo('10 · Estados vacíos');
{
  en('var MIOS0 = MIOS; MIOS = []');
  let h = vista();
  check('sin próximo partido: se dice', /Sin próximos partidos publicados/.test(h) && /Sin próximo partido publicado/.test(h) && limpio(h));
  en('MIOS = [Object.assign({}, MIOS0[0], { rival: "DE OTRA ZONA", rivalClave: "DE OTRA ZONA" }), MIOS0[1]]');
  h = vista();
  check('rival sin muestra: no se proyecta y se dice cuántos faltan', /el cruce no se proyecta/.test(h) && /falta 1 partido sin proyección/.test(h) && limpio(h));
  en('MIOS = MIOS0');
  check('equipo sin partidos', /todavía no tiene partidos/.test(en('SGADD_RESUMENUI.html(IDX, { clave: "NADIE", nombre: "Nadie", partidos: [] })')));
  en('SGADD_APP.enLlave = function () { return true; }');
  check('modo llave', /llave entre zonas/.test(vista()));
  en('SGADD_APP.enLlave = function () { return false; }; var B = SGADD_BUZON; SGADD_BUZON = undefined');
  h = vista();
  check('sin buzón: se dice', /Buzón de estados no disponible/.test(h) && limpio(h));
  en('SGADD_BUZON = B');
  en(`var CORTO = IDX.lista().filter(function (e) { return e.clave !== EQ.clave; })[0];
    var EC = Object.assign({}, CORTO, { partidos: CORTO.partidos.slice(0, 5) })`);
  h = en('SGADD_RESUMENUI.html(IDX, EC)');
  check('con menos de 8 partidos «Últimos 4» queda deshabilitado con motivo', /id="rsmVent_u4"[^>]*disabled/.test(h) && /Con menos de 8 partidos/.test(h) && limpio(h));
}

titulo('11 · Sostener y corregir: KPI sin repetir la cabecera');
{
  sesion('PLATA');
  const h = vista();
  const P = () => en('SGADD_RESUMENUI.estado.modelo.puntos');
  const claves = () => P().sostener.concat(P().corregir).map(x => x.clave);
  check('hasta 3 y 3', P().sostener.length <= 3 && P().corregir.length <= 3 && claves().length > 0);
  check('ninguna de las cuatro de la cabecera', claves().every(k => ['NET RTNG', 'RTNG OFF', 'RTNG DEF', 'eFG%'].indexOf(k) === -1), claves());
  check('nunca los dos lados del mismo dato', !(claves().indexOf('RD%') !== -1 && claves().indexOf('RO Opp%') !== -1));
  check('solo lo que se separa de la liga más que s/√n, o alerta del motor', en(`(function () { var M = SGADD_RESUMENUI.estado.modelo;
    var al = SGADD_CONCLUSIONES.equipo(IDX, EQ, { sinTope: true }).alertas.map(function (x) { return x.clave; });
    var ok = function (x) { return SGADD_RESUMEN.lejosDeLaLiga(x.num, x.ligaNum, M.ruido(x.clave)); };
    return M.puntos.sostener.every(ok) && M.puntos.corregir.every(function (x) { return al.indexOf(x.clave) !== -1 || ok(x); }); })()`));
  check('a corregir es lo que está peor que la liga', en(`SGADD_RESUMENUI.estado.modelo.puntos.corregir.every(function (x) { var r = IDX.leer(EQ.clave, x.clave); return r.invertida ? r.valor > r.tipo : r.valor < r.tipo; })`));
  check('cada KPI: puesto, micro-barra contra la liga y su pestaña', (h.match(/data-kpi="/g) || []).length === claves().length
    && P().sostener.concat(P().corregir).every(x => x.valor && x.puesto) && /vbar-meta/.test(h) && /equiposVerTab\('(ofensiva|defensiva)'\)/.test(h) && limpio(h));
}

titulo('12 · Escenario sin costo: se dice antes de tocar, y el feedback igual');
{
  sesion('ORO');
  en('SGADD_RESUMENUI.restablecer()'); let h = vista();
  en(`var SIN = SGADD_4F.plantelDe(IDX, EQ.clave).filter(function (j) { var i = SGADD_4F.impactoBajas(IDX, EQ.clave, [{ nombre: j.nombre }]); return i.ok && i.jugadores[0].sinCosto; })[0];
      var CON = SGADD_4F.plantelDe(IDX, EQ.clave).filter(function (j) { var i = SGADD_4F.impactoBajas(IDX, EQ.clave, [{ nombre: j.nombre }]); return i.ok && i.net < -0.5; })[0];`);
  check('la demo tiene de los dos casos', en('!!SIN && !!CON'));
  check('la píldora está ANTES de tocar, con sus partidos', /class="rsm-pill[^>]*>Sin costo<span class="rsm-largo"> medible<\/span><span class="rsm-largo"> · \d+ PJ<\/span></.test(h) && en('SGADD_RESUMENUI.estado.modelo.neutros.has(SGADD_RESUMEN.normNombre(SIN.nombre))')
    && !en('SGADD_RESUMENUI.estado.modelo.neutros.has(SGADD_RESUMEN.normNombre(CON.nombre))'));
  en('SGADD_RESUMENUI.juega(SIN.nombre, false)');
  h = vista();
  check('con impacto cero igual hay feedback: «No juega», sin cambio y el motivo', /No juega/.test(h) && />sin cambio</.test(h) && /no le mide un costo a su ausencia: no se ajusta/.test(h) && !/Δ/.test(h));
  en('SGADD_RESUMENUI.restablecer(); SGADD_RESUMENUI.juega(CON.nombre, false)'); h = vista();
  check('el Δ de margen es exactamente el de las bajas del modelo', en(`(function () { var M = SGADD_RESUMENUI.estado.modelo;
    var d = M.proximos.map(function (p) { var bajas = [{ nombre: CON.nombre }];
      var r = SGADD_4F.simularEnfrentamiento(M.idxSim, p.esLocal ? EQ.clave : p.rivalClave, p.esLocal ? p.rivalClave : EQ.clave, p.esLocal ? { bajasLocal: bajas } : { bajasVisitante: bajas });
      return (p.esLocal ? 1 : -1) * r.bajas.delta; });
    return Math.abs((M.simEsc.margenMedio - M.sim.margenMedio) - d.reduce(function (a, b) { return a + b; }, 0) / d.length) < 1e-9; })()`));
  check('sin play-by-play no se pide On/Off', en('SGADD_RESUMENUI.estado.onOffPedidos.size') === 0);
  en(`var PEDIDOS = 0; var SGADD_PBP = { activa: function () { return true; } };
      var PEDIR0 = simuladorPedirOnOff; simuladorPedirOnOff = function (n) { PEDIDOS++; return null; };
      SGADD_RESUMENUI.restablecer(); vista0 = SGADD_RESUMENUI.html(IDX, EQ); SGADD_RESUMENUI.juega(CON.nombre, false)`);
  check('con la capa activa, el On/Off se pide al montar y una sola vez', en('PEDIDOS') === 1);
  vista(); en('var SIN_OO = SGADD_RESUMENUI.estado.modelo.simEsc.margenMedio');
  en('SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)] = new Map([[CON.nombre.toUpperCase(), { dif: 12, minOn: 500, minOff: 500 }]])'); vista();
  check('el On/Off que llega no cambia la proyección', en('SIN_OO !== null && SGADD_RESUMENUI.estado.modelo.simEsc.margenMedio === SIN_OO'));
  [12, -3, -20].forEach((dif) => {
    en('SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)] = new Map([[SIN.nombre.toUpperCase(), { dif: ' + dif + ', minOn: 500, minOff: 500 }]]); SGADD_RESUMENUI.restablecer()');
    const v = vista();
    check('con On/Off ' + dif + ', la píldora dice «Sin costo medible» y el emergente lo muestra como dato aparte',
      />Sin costo<span class="rsm-largo"> medible<\/span><span class="rsm-largo"> · \d+ PJ<\/span></.test(v) && !/On\/Off neutro/.test(v)
      && new RegExp('On/Off ' + (dif > 0 ? '\\+' : '[−-]') + Math.abs(dif) + '[^"]*Es un dato aparte, depende de con quién juega y no entra en la cuenta\\.').test(v));
  });
  en(`var PAQ = { jugadores: { 1: { n: CON.nombre } }, quintetos: [{ ids: ['1', '2', '3', '4', '5'], min: 111, pf: 200, pc: 190, ortg: 100, drtg: 95 }] };
      SGADD_RESUMENUI.estado.paqs.set(simuladorClaveOnOff(EQ.nombre), PAQ); SGADD_RESUMENUI.juega(CON.nombre, false)`);
  check('si se apaga a uno del quinteto más usado, se dice', /Se rompe el quinteto más usado \(111 min juntos\)/.test(vista()));
  en('SGADD_PBP = undefined; delete SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)]; simuladorPedirOnOff = PEDIR0; SGADD_RESUMENUI.restablecer()');
  check('sin la capa, ni On/Off ni quinteto', !/On\/Off neutro|Se rompe el quinteto/.test(vista()));
}

titulo('13 · Pase de cortesía');
{
  sesion('ORO');
  en('var SGADD_CORTESIA = { activa: function () { return true; } }');
  const h = vista();
  check('queda calendario, sede e historial', /data-rsm="proximos"/.test(h) && /rsm-rivchip/.test(h) && /en la temporada|Sin cruces previos/.test(h));
  check('sin proyección, récord probable, cruces, escenario ni Scouting', !/lo esperable|data-barra-victoria|role="switch"|rsm-cruces|rsm-pill|Ir a Scouting|Plan Oro|Plan Plata/.test(h)
    && en('SGADD_RESUMENUI.estado.modelo.sim') === null);
  en('SGADD_CORTESIA = undefined');
}

titulo('14 · Eliminación: año completo, reemplazo y rótulo');
{
  sesion('ORO');
  en(`var R14 = SGADD_4F.reemplazoLiga(IDX); var OTRO = Object.assign({}, R14, { ppp: R14.ppp + 0.3 });
      var B = [{ nombre: CON.nombre }];`);
  check('sin mandarlo, el modelo no cambia; mandándolo, usa ese', en(`(function () {
    var a = SGADD_4F.simularEnfrentamiento(IDX, EQ.clave, RIVALES[0].clave, { bajasLocal: B });
    var b = SGADD_4F.simularEnfrentamiento(IDX, EQ.clave, RIVALES[0].clave, { bajasLocal: B, reemplazo: undefined });
    var c = SGADD_4F.simularEnfrentamiento(IDX, EQ.clave, RIVALES[0].clave, { bajasLocal: B, reemplazo: OTRO });
    return a.bajas.delta === b.bajas.delta && a.bajas.delta !== c.bajas.delta; })()`));
  en(`SGADD_APP.enPostemporada = function () { return true; }; SGADD_APP.idxTemporada = function () { return { idx: IDX }; };
      SGADD_APP.estado.tramoIndice = { torneo: T.torneo, fase: T.fase, label: 'CUARTOS' };
      SGADD_APP.idxRegular = function () { return IDX; }; SGADD_RESUMENUI.restablecer()`);
  let h = vista();
  check('aparece el tercer período', /id="rsmVent_anio"/.test(h) && />Año completo</.test(h) && />Cuartos</.test(h));
  check('también el administrador toma el reemplazo de la regular', en('!!SGADD_RESUMENUI.estado.modelo.reemplazo'));
  en('SGADD_RESUMENUI.ventana("anio")');
  check('y responde Plantel y Tiro', /Plantel · Año completo/.test(vista()) && /De dónde tira · % de las plays(?:(?!<\/h4>)[\s\S])*?<\/h4><span class="bento-chip">Año completo</.test(vista()));
  en(`SGADD_RESUMENUI.ventana("temporada"); SGADD_APP.estado.alcance = { hojasRecortadas: ['Base Datos J'] }; SGADD_APP.idxRegular = function () { return null; }`);
  h = vista();
  check('recortado y sin índice regular: sin interruptores y diciéndolo', !/role="switch"/.test(h) && /no se simulan bajas/.test(h) && limpio(h));
  en(`SGADD_APP.enPostemporada = function () { return false; }; SGADD_APP.idxTemporada = function () { return null; }; SGADD_APP.estado.tramoIndice = T;
      SGADD_APP.estado.alcance = null`);
  check('al volver a la regular, sin tercer período', !/rsmVent_anio/.test(vista()));
}

titulo('15 · Manuales, suspendidos y textos');
{
  sesion('PLATA');
  en(`var clasifFilaDe = function () { return { pg: 1, pp: 1, detalleManual: [{ fecha: '2099-12-01', gano: false, puntosPropios: 50, puntosRival: 90, rival: MIOS[0].rival }] }; };
      var clasifRachaDe = function () { return { tipo: 'PERDIDO', n: 2 }; };`);
  let h = vista();
  check('márgenes e historial con lo cargado a mano', />−40</.test(h) && /P 50-90/.test(h) && /▼ 2 perdidos/.test(h));
  en('clasifFilaDe = undefined; clasifRachaDe = undefined');
  en(`var MIOS0 = MIOS; MIOS = [Object.assign({}, MIOS0[0], { estado: "SUSPENDIDO" }), MIOS0[1]]`);
  h = vista();
  check('un suspendido de hoy en adelante queda afuera y se avisa', en('SGADD_RESUMENUI.estado.modelo.proximos.length') === 1 && /1 partido suspendido/.test(h));
  en(`MIOS = [Object.assign({}, MIOS0[0], { estado: "SUSPENDIDO", fecha: '2098-01-01' }), MIOS0[1]]`);
  vista();
  check('uno suspendido ya pasado no se avisa', en('SGADD_RESUMENUI.estado.modelo.sacados') === 0);
  en(`MIOS = MIOS0; var MALO = Object.assign({}, MIOS0[0], { fecha: '2029-01-01', localClave: 'X' });
      SGADD_FIXTURE.agendaDeEquipo = function () { return { hoy: '2098-12-30', mios: [MALO, MIOS0[1]], atipicos: [MALO] }; };`);
  vista();
  check('un año atípico tampoco cuenta y se avisa', en('SGADD_RESUMENUI.estado.modelo.proximos.length') === 1 && en('SGADD_RESUMENUI.estado.modelo.sacados') === 1);
  en(`SGADD_FIXTURE.agendaDeEquipo = function () { return { hoy: '2098-12-30', mios: MIOS }; };`);
  en('window.location.hash = ""; var equiposEscribirRuta2 = equiposEscribirRuta; equiposEscribirRuta = function () {}; var P0 = equiposPintar; equiposPintar = function () {}; EQUIPOS.partido = "viejo"; equiposIrA(EQ.clave)');
  check('cambiar de equipo suelta el partido abierto', en('EQUIPOS.partido') === null);
}

titulo('18 · El vaivén contra la demo: pocos falsos cambios');
{
  /* Sorteando 4 partidos al azar no hay nada que haya cambiado: lo que se
     marque es un falso. La semilla es fija para que el test dé siempre igual. */
  let semilla = 12345;
  const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
  const cuatro = (l) => { const c = l.slice(); for (let i = 0; i < 4; i++) { const k = i + Math.floor(azar() * (c.length - i)); const t = c[i]; c[i] = c[k]; c[k] = t; } return c.slice(0, 4); };
  const IDX = en('IDX');
  const metricas = ['RTNG OFF', 'RTNG DEF', 'NET RTNG', 'eFG%', 'PePP%', 'RO%', 'RD%', 'RTL%', 'T1%', 'AST-PP', 'eFG Opp%', 'PP Opp%', 'RO Opp%', 'RTL Opp%'];
  const equipos = IDX.lista().filter(e => e.partidos.length >= 8);
  const tasas = {};
  const desvios = [];
  metricas.forEach((k) => {
    let falsos = 0, total = 0;
    equipos.forEach((e) => {
      const serie = R.serieEquipo(IDX, e, k);
      const v = R.vaiven(serie);
      if (!v || v.n < 8) return;
      const r = IDX.leer(e.clave, k);
      if (r && typeof r.valor === 'number' && k !== 'AST-PP') desvios.push({ k: k, d: Math.abs(v.valor - r.valor) / Math.max(1e-9, Math.abs(r.valor || 1)) });
      for (let i = 0; i < 150; i++) {
        const u = R.vaiven(cuatro(serie));
        const c = u && R.cambio(u.valor, v.valor, false, v, 4);
        if (!c) continue;
        total++; if (c.estado !== 'estable') falsos++;
      }
    });
    tasas[k] = total ? falsos / total : null;
  });
  check('hay equipos y partidos para medir', equipos.length >= 4 && Object.values(tasas).every(t => t !== null), tasas);
  check('la serie reconstruye el número del índice (ORTG, DRTG y eFG%)', desvios.filter(x => ['RTNG OFF', 'RTNG DEF', 'eFG%'].indexOf(x.k) !== -1).every(x => x.d < 0.03),
    desvios.filter(x => x.d >= 0.03).slice(0, 4));
  check('≤ 15 % de falsos cambios por métrica, a dos lados', Object.values(tasas).every(t => t <= 0.15), tasas);
  let alza = 0, n = 0;
  IDX.liga.jugadorPartidos.forEach((filas) => {
    if (filas.length < 8) return;
    for (let i = 0; i < 60; i++) { n++; if (R.enAlzaDe(filas, cuatro(filas))) alza++; }
  });
  check('≤ 15 % de falsos «En alza» por jugador', n > 500 && alza / n <= 0.15, { n: n, tasa: alza / n });
  const fila = (min, pts, tci, t1i) => ({ MIN: min, PTS: pts, TCI: tci, T1I: t1i, 'TS%': pts / (2 * (tci + 0.44 * t1i)), 'USG%': 0.2 });
  const base = [20, 21, 19, 20, 21, 19, 20, 20].map(m => fila(m, 10, 8, 2));
  check('subir los minutos fuera del vaivén es «En alza»', (R.enAlzaDe(base.concat([30, 31, 30, 31].map(m => fila(m, 10, 8, 2))), [30, 31, 30, 31].map(m => fila(m, 10, 8, 2))) || []).some(x => x.k === 'MIN'));
  const cae = [30, 31, 30, 31].map(m => fila(m, 2, 8, 2));
  check('si otra de las tres cae fuera del vaivén, no', R.enAlzaDe(base.concat(cae), cae) === null);
  const pocos = [20, 20, 20, 20].map(m => fila(m, 4, 1, 0));
  check('el TS% con menos de 20 tiros en la ventana no cuenta', !(R.enAlzaDe(base.concat(pocos), pocos) || []).some(x => x.k === 'TS%'));
}

titulo('19 · El On/Off es de cada categoría');
{
  sesion('ORO');
  en(`var SGADD_PBP = { activa: function () { return true; }, pedir: function () { PEDIDAS++; return new Promise(function (ok) { SOLTAR = ok; }); },
        onOffDe: function () { return { dif: 7, minOn: 100, minOff: 100 }; } };
      var PEDIDAS = 0, SOLTAR = null; SIMULADOR.onOff = {}; SGADD_APP.estado.planillaId = 'p1'; simuladorPintar = function () {};
      var P1 = simuladorPedirOnOff(EQ.nombre); var P2 = simuladorPedirOnOff(EQ.nombre);`);
  check('si ya estaba pidiendo, devuelve el mismo pedido', en('P1 === P2 && PEDIDAS === 1 && !!P1.then'));
  en("SGADD_APP.estado.planillaId = 'p2'");
  check('otra planilla pide lo suyo', en('simuladorPedirOnOff(EQ.nombre) !== P1 && PEDIDAS === 2'));
  en('SIMULADOR.onOff = {}; SIMULADOR.onOffEnCurso = {}; SGADD_APP.estado.planillaId = "p1"; simuladorPedirOnOff(EQ.nombre); SGADD_APP.estado.planillaId = "p2"');
  en('var J0 = IDX.liga.jugadoresPorEquipo.get(EQ.clave)[0]; SOLTAR({ jugadores: { 1: { n: J0.NOMBRES } } })');
}

titulo('16 · El fixture que falla se vuelve a pedir');
(async () => {
  await new Promise(o => setTimeout(o, 5));
  check('la respuesta queda en la planilla desde la que se pidió', en('SIMULADOR.onOff["p1|" + EQ.nombre] instanceof Map && !SIMULADOR.onOff["p2|" + EQ.nombre]'));
  en('BUZON[J0.NOMBRES] = { id: "BAJA", emoji: "x", label: "Baja" }');
  check('y no se cruza a la otra categoría', en('SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)]') === undefined);
  en('SGADD_APP.estado.planillaId = "p1"');
  check('en la suya, sí', en('[...SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)].values()][0].dif') === 7);
  check('las bajas que van a la cuenta no llevan On/Off', en('simuladorBajasDe(IDX, EQ.clave).length === 1 && !("onOff" in simuladorBajasDe(IDX, EQ.clave)[0])'));
  en('delete BUZON[J0.NOMBRES]; SIMULADOR.onOff = {}; SGADD_PBP = undefined; SGADD_APP.estado.planillaId = "x"');
  en(`var N = 0, CAE = true; var SGADD_DATA = { fixtureDeTorneo: function (t, z) { N++; return CAE ? Promise.reject(new Error('x')) : Promise.resolve({ zonas: { a: { partidos: [{ t: t }] } } }); } };`);
  await en("SGADD_FIXTURE.cargarVivo('t1', 'a')");
  en('CAE = false');
  const v = await en("SGADD_FIXTURE.cargarVivo('t1', 'a')");
  check('después de un fallo pregunta de nuevo', en('N') === 2 && v && v.length === 1);
  const viejo = en("SGADD_FIXTURE.cargarVivo('t2', 'a')");
  const nuevo = en("SGADD_FIXTURE.cargarVivo('t3', 'a')");
  await viejo; await nuevo;
  check('una respuesta de otra categoría no pisa la abierta', en('SGADD_FIXTURE.estado.vivo[0].t') === 't3');
  en('SGADD_RESUMENUI.olvidarFixture()');
  check('«Actualizar» olvida el pedido', en('SGADD_FIXTURE.estado.vivoPidiendo') === null
    && /SGADD_RESUMENUI\.olvidarFixture\(\)/.test(fs.readFileSync('./index.html', 'utf8')));
  await pulido();
  await filosofiaDelResumen();
  cableado();
})();

/* La filosofía suelta (sin ranura al lado) se refina con el paquete del equipo. */
async function filosofiaDelResumen() {
  titulo('La filosofía del Resumen se refina con el play-by-play');
  en('var REF = []; var GUARDA_PBP = typeof SGADD_PBP === "undefined" ? undefined : SGADD_PBP; var GUARDA_REF = SGADD_CONCLUSIONES.refinarFilosofia; '
    + 'var SGADD_PBP = { activa: function () { return true; }, espacio: function () { return ""; }, pedir: function (e) { return Promise.resolve({ de: e }); } }; '
    + 'SGADD_CONCLUSIONES.refinarFilosofia = function (n, paq) { REF.push([n.id, paq.de]); }; ');
  vista();
  await en('SGADD_RESUMENUI.montarPbp({ querySelectorAll: function (s) { return s === "[data-filosofia]" ? [{ id: "f1" }] : []; } })');
  const ref = JSON.parse(en('JSON.stringify(REF)'));
  check('refina la card con el paquete del equipo que se está viendo', ref.length === 1 && ref[0][0] === 'f1' && !!ref[0][1], ref);
  en('SGADD_CONCLUSIONES.refinarFilosofia = GUARDA_REF; SGADD_PBP = GUARDA_PBP;');
}

/* El pulido: carga del calendario, apellidos, minutos, «=», comparar y puntos. */
async function pulido() {
titulo('20 · El calendario mientras carga, falla y vuelve');
{
  sesion('ORO');
  en(`var PLAN0 = SGADD_APP.planillaActual, MIOSX = MIOS, SOLTAR_DOC, SOLTAR_VIVO, PIDE = 0;
    var CT0 = SGADD_FIXTURE.cargarTorneo, CV0 = SGADD_FIXTURE.cargarVivo;
    SGADD_APP.planillaActual = function () { return { id: 'y', label: 'Muestra', torneoId: 't9', zonaId: 'z' }; };
    SGADD_FIXTURE.cargarTorneo = function () { PIDE++; return new Promise(function (ok) { SOLTAR_DOC = ok; }); };
    SGADD_FIXTURE.cargarVivo = function () { return new Promise(function (ok, no) { SOLTAR_VIVO = [ok, no]; }); };
    SGADD_FIXTURE.estado.vivoPidiendo = null; SGADD_FIXTURE.estado.vivoFallo = false; SGADD_FIXTURE.estado.vivoEstado = null;
    SGADD_RESUMENUI.olvidarFixture(); MIOS = [];`);
  let h = vista();
  const cargando = (x) => (x.match(/Cargando el calendario…/g) || []).length;
  check('en los cuatro bloques dice que está cargando, sin «Sin próximos»', cargando(h) === 4 && !/Sin próximo/.test(h) && limpio(h), cargando(h));
  check('y reserva el alto', /rsm-espera/.test(h) && /rsm-panel rsm-espera/.test(h));
  en('SOLTAR_DOC({})'); await new Promise(o => setTimeout(o, 5));
  check('con el archivo leído y la fuente en vivo en vuelo, sigue cargando', cargando(vista()) === 4 && !/Sin próximo/.test(vista()));
  en('SOLTAR_VIVO[1](new Error("x"))'); await new Promise(o => setTimeout(o, 5));
  h = vista();
  check('si la fuente falla: se dice y hay botón Reintentar', (h.match(/No se pudo leer el calendario · <button[^>]*reintentar\(\)[^>]*>Reintentar<\/button>/g) || []).length === 4 && !/Sin próximo/.test(h));
  en('SGADD_RESUMENUI.reintentar()'); h = vista();
  check('Reintentar vuelve a pedir', en('PIDE') === 2 && cargando(h) === 4);
  en('SOLTAR_DOC({}); SOLTAR_VIVO[0](null)'); await new Promise(o => setTimeout(o, 5));
  h = vista();
  check('«Sin próximos» solo con todo leído', /Sin próximos partidos publicados/.test(h) && cargando(h) === 0 && !/No se pudo leer/.test(h));
  en('SGADD_APP.planillaActual = PLAN0; SGADD_FIXTURE.cargarTorneo = CT0; SGADD_FIXTURE.cargarVivo = CV0; MIOS = MIOSX; SGADD_RESUMENUI.olvidarFixture()');
}

titulo('21 · Apellidos y minutos enteros');
{
  check('el primer apellido entero', R.primerApellido('TAMBUCCI YABEN, LUCIANO') === 'TAMBUCCI' && R.primerApellido('DI MUCCIO, ANA') === 'DI MUCCIO'
    && R.primerApellido('DE LA CRUZ PEREZ, JUAN') === 'DE LA CRUZ');
  const m = R.apellidos(['LOPEZ GARCIA, ANA', 'LOPEZ RUIZ, LU', 'CAICEDO MORA, J']);
  check('el segundo solo si hay dos iguales', m.get('LOPEZ GARCIA, ANA') === 'LOPEZ GARCIA' && m.get('LOPEZ RUIZ, LU') === 'LOPEZ RUIZ' && m.get('CAICEDO MORA, J') === 'CAICEDO');
  const d = R.apellidos(['SOSA, ANA', 'SOSA, LU']);
  check('mismo apellido completo: la inicial', d.get('SOSA, ANA') === 'SOSA A.' && d.get('SOSA, LU') === 'SOSA L.');
  const l = R.minutosEnteros([{ nombre: 'A', minExtra: 10.4 }, { nombre: 'B', minExtra: 10.4 }, { nombre: 'C', minExtra: 8.8 }, { nombre: 'D', minExtra: 0.4 }]);
  check('restos mayores: el total repartido cierra y quien no llega a 1 no se lista', l.reduce((a, x) => a + x.min, 0) === 30 && l.every(x => x.min >= 1), l);
  check('sin reparto, nada', R.minutosEnteros([]).length === 0 && R.minutosEnteros(undefined).length === 0);
}

titulo('22 · «=», comparar, plantel y diferencias en puntos');
{
  sesion('ORO');
  en('SGADD_RESUMENUI.restablecer()');
  let h = vista();
  const iguales = h.match(/<span class="rsm-igual" title="[^"]*"/g) || [];
  check('sin chip «= igual»: un «=» con su motivo en el emergente', !/= igual/.test(h) && iguales.length > 0 && iguales.every(x => /Últimos 4: .+, sin un cambio que valga marcar/.test(x)), iguales.slice(0, 2));
  check('comparar es un botón ⇄ con title y aria-pressed', /<button type="button" class="rsm-comp" id="rsmC_[^"]+" aria-pressed="false" title="Comparar a [^"]+"[^>]*>⇄<\/button>/.test(h) && !/type="checkbox" class="rsm-comp"/.test(h));
  check('el nombre corto es el apellido y el completo va en title', (h.match(/<p class="rsm-jnom" title="([^"]+)">([^<]+)<\/p>/g) || []).length > 0
    && en(`(function () { var p = IDX.liga.jugadoresPorEquipo.get(EQ.clave)[0]; var a = SGADD_RESUMEN.apellidos(IDX.liga.jugadoresPorEquipo.get(EQ.clave).map(function (x) { return x['NOMBRES']; }));
      return SGADD_RESUMENUI.cuerpo().indexOf(a.get(p['NOMBRES']) + '</p>') !== -1; })()`));
  check('la sede va en una línea con title', /class="rsm-nota rsm-linea1" title="[^"]+ · (Local|Visitante)/.test(h));
  check('las diferencias contra la liga, en puntos', /[▲▼] [+−]\d+,\d pts vs liga/.test(h) && !/[▲▼] [+−]\d+,\d ?% vs liga/.test(h));
  en(`var J0C = IDX.liga.jugadoresPorEquipo.get(EQ.clave)[0]; SGADD_RESUMENUI.comparar(J0C.__clave, true)`);
  h = vista();
  check('con uno marcado el encabezado pide otro', /class="rsm-elegi">Elegí otro para comparar</.test(h) && /aria-pressed="true" title="Quitar de la comparación/.test(h));
  en('SGADD_RESUMENUI.comparar(J0C.__clave, false)');
  check('y desaparece al quitarlo', !/Elegí otro para comparar/.test(vista()));
}

titulo('23 · Dos bajas en el panel, y la distribución de un solo partido');
{
  sesion('ORO');
  en('SGADD_RESUMENUI.restablecer()');
  const prob = (nombres) => en('(function (l) { SGADD_RESUMENUI.restablecer(); l.forEach(function (n) { SGADD_RESUMENUI.juega(n, false); }); SGADD_RESUMENUI.html(IDX, EQ); var M = SGADD_RESUMENUI.estado.modelo; return (M.simEsc || M.sim).filas.map(function (f) { return f.p; }); })(' + JSON.stringify(nombres) + ')');
  const pl = en('SGADD_4F.plantelDe(IDX, EQ.clave).map(function (j) { return j.nombre; })');
  const solo = pl.map(n => prob([n]));
  let pares = 0, mejoran = 0;
  for (let a = 0; a < pl.length; a++) for (let b = a + 1; b < pl.length; b += 2) {
    const d = prob([pl[a], pl[b]]); pares++;
    /* La probabilidad sale de 10.000 simulaciones: se tolera su ruido. */
    if (d.some((v, i) => v > Math.min(solo[a][i], solo[b][i]) + 0.015)) mejoran++;
  }
  check('con dos switches apagados ningún partido mejora (más allá del ruido del Monte Carlo): ' + pares, pares > 10 && mejoran === 0, mejoran);
  en('SGADD_RESUMENUI.restablecer(); var MIOS0 = MIOS; MIOS = [MIOS0[0]]');
  for (const plan of ['BRONCE', 'PLATA']) {
    sesion(plan);
    const h = vista();
    const prox = (h.match(/data-rsm="proximos"[\s\S]*?<\/section>/) || [''])[0];
    check(plan + ' con un solo próximo: sin distribución (es la probabilidad), ni en aria-label ni en title', prox && !/rsm-dist|victoria|\d+ ?%[^<]*"/.test(prox) && !/rsm-num/.test(prox), prox.slice(0, 120));
  }
  sesion('ORO');
  const h = vista();
  check('ORO con un solo próximo la muestra, en singular', /rsm-dist/.test(h) && /title="1 victoria: /.test(h) && !/1 victorias/.test(h));
  en('MIOS = MIOS0');
}

titulo('24 · Lo que dicen los «?»');
{
  sesion('ORO');
  const h = vista();
  check('el margen es el del modelo', /puede diferir algo del marcador del Simulador o del Scouting/.test(h));
  check('+N min: todos los que suman 1 o más y el total cierra', /todos los que suman 1 o más, y el total cierra/.test(h));
  check('En alza puede ser una racha', /Puede ser una racha: miralo en su ficha/.test(h));
  en('SGADD_APP.enPostemporada = function () { return true; }; SGADD_APP.idxTemporada = function () { return { idx: IDX }; }');
  check('en eliminación, temporada completa como Scouting', /temporada completa, igual que Scouting/.test(vista()));
  en('SGADD_APP.enPostemporada = function () { return false; }; SGADD_APP.idxTemporada = function () { return null; }');
}

titulo('25 · Foco, anuncios y el On/Off solo del equipo de la ficha');
{
  sesion('ORO');
  en('SGADD_RESUMENUI.restablecer()');
  en(`var FOCOS = [], NODO = { innerHTML: '', querySelectorAll: function () { return []; }, contains: function (x) { return !!x.dentro; } };
    var VIVO = { textContent: '' };
    var BODY = { id: '', dentro: false };
    var document = { activeElement: BODY, getElementById: function (id) {
      if (id === 'resumenRoot') return NODO; if (id === 'rsmVivo') return VIVO;
      return /^rsmJ_|^rsmReset|^rsmVent/.test(id) ? { focus: function () { FOCOS.push(id); } } : null; } };`);
  const h = vista();
  check('la región aria-live es fija, fuera de lo que se repinta, y lo de adentro no anuncia', /<\/div><div id="rsmVivo" class="rsm-oculto" aria-live="polite"><\/div>$/.test(h) && !/role="status"/.test(h));
  en('document.activeElement = { id: "busqueda", dentro: false }; SGADD_RESUMENUI.repintar()');
  check('un repintado asíncrono no toca el foco de afuera', en('FOCOS.length') === 0);
  en('document.activeElement = { id: "rsmVent_u4", dentro: true }; SGADD_RESUMENUI.repintar()');
  check('si estaba adentro, vuelve a su control', en('FOCOS.join()') === 'rsmVent_u4');
  en('FOCOS = []; document.activeElement = BODY; SGADD_RESUMENUI.juega(FIG.nombre, false)');
  check('el escenario se anuncia cambiando el texto', /^Escenario simulado: sin /.test(en('VIVO.textContent')), en('VIVO.textContent'));
  en('FOCOS = []; document.activeElement = BODY; SGADD_RESUMENUI.restablecer()');
  check('Restablecer lleva el foco al último interruptor', en('FOCOS.length') === 1 && /^rsmJ_/.test(en('FOCOS[0]')));
  check('y se anuncia', en('VIVO.textContent') === 'Escenario restablecido');
  check('el botón de la barra del teléfono tiene id', /id="rsmResetMovil"/.test(fs.readFileSync('./js/sgadd-resumenui.js', 'utf8')));
  en('document = undefined');

  en(`var RIV = IDX.liga.jugadoresPorEquipo.get(RIVALES[0].clave)[0]; BUZON[RIV.NOMBRES] = { id: 'SUSPENSO', emoji: 'x', label: 'Suspenso' };
    var PIDE = [], PBP0 = typeof SGADD_PBP === 'undefined' ? undefined : SGADD_PBP, PEDIR1 = simuladorPedirOnOff;
    var SGADD_PBP = { activa: function () { return true; } };
    simuladorPedirOnOff = function (n) { PIDE.push(n); return null; };
    SIMULADOR.onOff = {}; SGADD_RESUMENUI.olvidarFixture();`);
  vista(); vista();
  check('con un rival con bajas, pide el del equipo de la ficha y nunca el del rival', en('PIDE.length > 0 && PIDE.every(function (n) { return n === EQ.nombre; })'), en('PIDE'));
  en('PIDE = []; SIMULADOR.onOff = {}; SGADD_RESUMENUI.olvidarFixture(); simuladorPedirOnOff = function (n) { PIDE.push(n); return Promise.resolve(); }; SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)] = new Map()');
  vista(); en('SGADD_RESUMENUI.repintar()');
  check('y una sola vez, aunque se repinte', en('PIDE.length') === 1, en('PIDE'));
  en('PIDE = []; var SGADD_CORTESIA = { activa: function () { return true; } }; SGADD_RESUMENUI.olvidarFixture()');
  vista();
  check('con pase de cortesía no pide nada', en('PIDE.length') === 0);
  en('SGADD_CORTESIA = undefined; SGADD_PBP = undefined; simuladorPedirOnOff = PEDIR1; delete BUZON[RIV.NOMBRES]; SGADD_RESUMENUI.olvidarFixture()');
}

titulo('26 · Un error de red del play-by-play no queda fijo');
{
  en(`var SGADD_PBP = { activa: function () { return true; }, pedir: function () { return Promise.reject(new Error('red')); }, onOffDe: function () { return null; } };
    SIMULADOR.onOff = {}; SIMULADOR.onOffEnCurso = {}; var P9 = simuladorPedirOnOff('UNO');`);
  await en('P9');
  check('la clave se borra y se puede volver a pedir', en('SIMULADOR.onOff[simuladorClaveOnOff("UNO")] === undefined && !!simuladorPedirOnOff("UNO")'));
  en('SGADD_RESUMENUI.olvidarFixture(); SGADD_PBP.pedir = function () { return Promise.reject(new Error("red")); }; SIMULADOR.onOff = {}');
  vista();
  await new Promise(o => setTimeout(o, 5));
  check('el Resumen lo marca fallido y al volver a entrar lo pide otra vez', en('SGADD_RESUMENUI.estado.onOffFallidos.size') > 0);
  en('var N9 = 0; SGADD_PBP.pedir = function () { N9++; return Promise.reject(new Error("red")); }');
  vista();
  check('reintento', en('N9') > 0);
  en('SGADD_PBP = undefined; SIMULADOR.onOff = {}; SGADD_RESUMENUI.olvidarFixture()');
}

titulo('26 bis · El PDF espera el On/Off y el paquete en viaje');
{
  const reloj = ctx.setTimeout;
  ctx.setTimeout = setTimeout;
  const pausa = (ms) => new Promise(o => setTimeout(o, ms));
  await pausa(10);   // que terminen de caer los pedidos rechazados de la sección 26
  en(`var SUELTA = []; var SGADD_PBP = { activa: function () { return true; }, onOffDe: function () { return null; },
      pedir: function () { return new Promise(function (ok) { SUELTA.push(ok); }); } };
    var LISTO = 0; SIMULADOR.onOff = {}; SIMULADOR.onOffEnCurso = {}; SGADD_RESUMENUI.olvidarFixture();
    SGADD_RESUMENUI.listo(IDX, EQ).then(function () { LISTO++; });`);
  await pausa(250);
  check('con el On/Off pidiéndose, espera', en('SUELTA.length === 2 && LISTO === 0 && SIMULADOR.onOff[simuladorClaveOnOff(EQ.nombre)] === "pidiendo"'));
  en('SUELTA[0]({ jugadores: {} })');
  await pausa(250);
  check('llegado el On/Off, sigue esperando el paquete del equipo', en('LISTO === 0'));
  en('SUELTA[1]({ jugadores: {} })');
  await pausa(250);
  check('con los dos, sigue', en('LISTO === 1'));
  en('SUELTA = []; LISTO = 0; SIMULADOR.onOff = {}; SGADD_RESUMENUI.olvidarFixture(); SGADD_RESUMENUI.listo(IDX, EQ).then(function () { LISTO++; })');
  await pausa(7500);
  check('si nunca llegan, corta en el tope', en('LISTO === 1'));
  ctx.setTimeout = reloj;
  en('SGADD_PBP = undefined; SIMULADOR.onOff = {}; SIMULADOR.onOffEnCurso = {}; SGADD_RESUMENUI.estado.paqsEnCurso.clear(); SGADD_RESUMENUI.olvidarFixture()');
}
}

function cableado() {
titulo('17 · Cableado');
{
  const html = fs.readFileSync('./index.html', 'utf8');
  const i = (n) => html.indexOf('js/sgadd-' + n + '.js?v=');
  check('se cargan motor y vista, en ese orden', i('resumen') > i('scouting') && i('resumenui') > i('resumen') && i('resumen') > 0);
  check('el PDF tiene su clase de body y su contenedor', /body\.modo-resumen-print > \*:not\(#resumenSalida\)/.test(html));
  const ui = fs.readFileSync('./js/sgadd-resumenui.js', 'utf8');
  check('y usa el mecanismo de papel del sitio', /inyectarPieDeHoja\('resumenSalida'/.test(ui) && /tituloPdf\(/.test(ui) && /window\.print\(\)/.test(ui));
  check('al informe a elección solo le suma sus propias sub-cards', !/data-subcard="equipo\.(?!resumen\.)/.test(ui) && /data-subcard="equipo\.resumen\.forma"/.test(ui));
  check('las tarjetas-botón llegan al papel como texto y sin controles', /querySelectorAll\('button'\)[\s\S]{0,200}replaceWith/.test(ui) && /\.rsm-noprint, \.card-ayuda/.test(ui));
  check('grilla por el ancho del contenedor, panel fijo y barra del teléfono', /container: rsm \/ inline-size/.test(html) && /\.rsm-panel \{[^}]*position: sticky/.test(html)
    && /\.rsm-movil \{ position: sticky/.test(html) && /prefers-reduced-motion: reduce\) \{ \.rsm-panel/.test(html));
  check('y el botón de la cabecera del equipo baja en el teléfono', /\.equipo-cab > button \{ width: 100%/.test(html) && /class="equipo-cab /.test(fs.readFileSync('./js/sgadd-equipos.js', 'utf8')));
  const movil = html.slice(html.indexOf('@media screen and (max-width: 480px)'));
  check('en el teléfono, una card por fila con los cinco números en una línea', movil.length > 0 && /\.rsm-jgrid > \.rsm-jcard \{ flex: 0 0 100%;/.test(movil)
    && /grid-template-areas: "cab pie" "marcas pie" "nums nums"/.test(movil) && /\.rsm-largo \{ display: none/.test(movil) && /\.rsm-avatar \{ width: 32px; height: 32px/.test(movil));
  check('las cards que quedan ocupan el ancho', /\.rsm-sinmin \{ flex: 1 1 8rem/.test(html) && /\.rsm-kpis \{ display: flex; flex-wrap: wrap/.test(html) && /\.rsm-kpi \{ flex: 1 1 calc\(50%/.test(html));
  check('alto reservado mientras carga y rival que se parte por palabra', /\.rsm-espera \{ min-height: 162px/.test(html) && /\.rsm-panel\.rsm-espera \{ min-height: 420px/.test(html)
    && /\.rsm-rivchip \{ display: flex; flex-wrap: wrap/.test(html));
  check('sin restos de la vista vieja', !/rsm-grid|rsm-metricas|rsm-insignia|rsm-viene|rsm-punto\b/.test(html + ui));
}
titulo('28 · % de aciertos: los puntos que da o cuesta la puntería');
{
  check('(40 % − 50 %) con 20 dobles son −4 puntos', cerca(R.puntosPorPunteria(0.4, 0.5, 20, 2), -4));
  check('el acierto va en FRACCIÓN, y por el valor del tiro', cerca(R.puntosPorPunteria(0.35, 0.3, 24, 3), 3.6));
  check('sin intentos o sin dato: null, nunca 0', R.puntosPorPunteria(0.4, 0.5, 0, 2) === null && R.puntosPorPunteria(null, 0.5, 10, 2) === null
    && R.puntosPorPunteria(0.4, null, 10, 2) === null && R.puntosPorPunteria(0.4, 0.5, NaN, 2) === null);
  const D = { 'T2%': [0.4, 0.5], 'T3%': [0.3, 0.3], 'T1%': [0.8, 0.7], 'TC%': [0.36, 0.42], T2I: [30], T2C: [12], T3I: [20], T3C: [6], T1I: [10], T1C: [8], TCI: [50], TCC: [18] };
  const lee = (m) => (k) => m[k] ? { valor: m[k][0], tipo: m[k][1] } : null;
  const a = R.aciertos(lee(D));
  check('tres tiros con sus puntos', a.filas.map(f => f.label).join() === '2P,3P,TL' && cerca(a.filas[0].puntos, -6) && cerca(a.filas[1].puntos, 0) && cerca(a.filas[2].puntos, 1));
  check('el de campo suma 2P y 3P', cerca(a.campo.puntos, -6) && a.campo.convertidos === 18 && a.campo.intentos === 50);
  const v = R.aciertos(lee(Object.assign({}, D, { T3I: [0] })));
  check('sin triples intentados: la fila no dice nada y al de campo le aporta 0', v.filas[1].pct === null && v.filas[1].puntos === null && cerca(v.campo.puntos, -6));
  const r2 = R.aciertos(lee({ 'T2%': [0.4, 0.9], T2I: [30] }), lee({ 'T2%': [0.9, 0.5] }));
  check('la mediana de referencia es la que se le pasa', r2.filas[0].liga === 0.5 && cerca(r2.filas[0].puntos, -6));
  check('menos de medio punto es «igual», en los dos sentidos', R.UMBRAL_PUNTOS === 0.5 && R.lecturaPuntos(-0.1) === 'igual' && R.lecturaPuntos(0.44) === 'igual'
    && R.lecturaPuntos(0.5) === 'suma' && R.lecturaPuntos(-0.5) === 'resta' && R.lecturaPuntos(null) === null);
  const card = '<div data-subcard="x">\n <div>\n <div class="flex justify-between items-center mb-2" style="gap:.5rem"><h5 class="t">Título</h5><button class="card-ayuda">?</button></div>\n cuerpo</div></div>';
  const st = R.sinTitulo(card);
  check('el título propio de la card se saca y su «?» se conserva', !/Título|<h5/.test(st.html) && /cuerpo/.test(st.html) && /card-ayuda/.test(st.ayuda));
  const st2 = R.sinTitulo('<div data-subcard="x">\n <div>\n <h5 class="t">Título</h5>\n cuerpo <h5>Otro</h5></div></div>');
  check('solo el primer título', !/Título/.test(st2.html) && /<h5>Otro/.test(st2.html) && st2.ayuda === '');
  const agregado = R.agregar(R.normalizarTablero({ v: 1, orden: [], propios: [] }), 'aciertos', 4);
  check('«Nuevo» se apaga cuando ya se agregó una vez, aunque después se quite', R.widgetsNuevos(R.quitar(agregado, 'aciertos')).indexOf('aciertos') === -1);
  check('sin nada, todo null', R.aciertos(() => null).filas.every(f => f.pct === null && f.puntos === null));
}

titulo('29 · El tablero: lógica pura');
{
  const ids = (t) => t.orden.map(x => x.id).join();
  const base = R.tableroInicial(false);
  check('orden y anchos del tablero original', ids(base) === 'forma,descanso,proximos,calendario,sostener,tiro,aciertos,plantel,cruce'
    && base.orden.map(x => x.ancho).join() === '8,4,6,6,5,3,4,8,4' && base.v === 1);
  check('en el teléfono el cruce va antes que el plantel', ids(R.tableroInicial(true)) === 'forma,descanso,proximos,calendario,sostener,tiro,aciertos,cruce,plantel');
  check('mover un lugar', ids(R.mover(base, 'descanso', -1)).indexOf('descanso,forma') === 0 && R.mover(base, 'forma', -1) === base && R.mover(base, 'cruce', 1) === base);
  check('se mueve entre los VISIBLES, saltando lo que no se muestra', ids(R.mover(base, 'tiro', -1, ['forma', 'tiro'])).indexOf('tiro,forma,') === 0);
  check('arrastrar antes o después de otro', ids(R.moverA(base, 'cruce', 'forma', false)).indexOf('cruce,forma') === 0
    && ids(R.moverA(base, 'forma', 'cruce', true)).split(',').pop() === 'forma' && R.moverA(base, 'forma', 'nadie', true) === base);
  const sin = R.quitar(base, 'tiro');
  check('quitar y agregar al final, sin duplicar', ids(sin).indexOf('tiro') === -1 && ids(R.agregar(sin, 'tiro', 6)).split(',').pop() === 'tiro' && R.agregar(base, 'tiro', 6) === base);
  check('solo los cuatro anchos', R.cambiarAncho(base, 'forma', 12).orden[0].ancho === 12 && R.cambiarAncho(base, 'forma', 7) === base);
  check('la base no se toca', ids(base) === 'forma,descanso,proximos,calendario,sostener,tiro,aciertos,plantel,cruce');
  const n = R.normalizarTablero(JSON.stringify({ v: 1, orden: [{ id: 'tiro', ancho: 99 }, { id: 'viejo', ancho: 4 }, { id: 'tiro' }, null] }));
  check('lo guardado se sanea y CONSERVA los ids desconocidos', ids(n) === 'tiro,viejo' && n.orden[0].ancho === 6);
  check('JSON roto, vacío o versión rara: original', ['{roto', null, '', '{"v":2,"orden":[]}', '{"v":1}', '[]'].every(x => R.normalizarTablero(x) === null));
  check('un tablero vacío es válido', R.normalizarTablero('{"v":1,"orden":[]}').orden.length === 0);
  const viejo = R.normalizarTablero({ v: 1, orden: [{ id: 'forma', ancho: 6 }], propios: R.WIDGETS.map(w => w.id).filter(x => x !== 'aciertos') });
  check('un widget propio posterior no se mete solo: es «Nuevo»', R.widgetsNuevos(viejo).join() === 'aciertos' && ids(viejo) === 'forma' && R.widgetsNuevos(base).length === 0);
}

titulo('30 · El catálogo sale de la estructura del informe');
{
  const I = require('./js/sgadd-informe.js');
  const est = I.estructura();
  const g = R.catalogo(est);
  const todos = g.reduce((a, x) => a.concat(x.items), []);
  const subs = est.reduce((a, s) => a.concat(s.subs), []);
  check('grupos por pestaña, más Diagnóstico, Partidos y play-by-play', g.map(x => x.grupo).join() === 'general,personalidad,4factores,condicion,ofensiva,defensiva,plantel,diagnostico,partidos,pbp,box', g.map(x => x.grupo));
  check('cada nombre es el de la estructura', todos.every(x => subs.some(s => s.id === x.id && s.label === x.label)));
  check('todas las sub-cards de las pestañas están', est.filter(s => s.tab && s.tab !== 'resumen' && !s.pbp && s.subs.length).every(s => s.subs.every(y => todos.some(x => x.id === y.id))));
  check('sin la cabecera', !todos.some(x => x.id === 'equipo.ficha.arquetipo' || x.id === 'equipo.ficha.kpis'));
  check('del play-by-play, solo lo que se sostiene solo', g.find(x => x.grupo === 'pbp').items.map(x => x.id).join()
    === 'equipo.pbp.quintetos-destacados,equipo.pbp.quintetos-todas,equipo.pbp.clutch,equipo.tiro.mapa-zonas,equipo.tiro.mapa-diagnostico');
  /* Un tablero guardado con un id que ahora son varias piezas no se pierde. */
  const t = R.normalizarTablero({ v: 1, orden: [{ id: 'equipo.ofensiva.tablas', ancho: 12 }, { id: 'equipo.ofensiva.tablas-tiro', ancho: 4 }, { id: 'equipo.partidos', ancho: 6 }], propios: [] });
  check('un id viejo partido se convierte en sus piezas, sin repetir',
    t.orden.map(x => x.id).join() === 'equipo.ofensiva.tablas-eficiencia,equipo.ofensiva.tablas-tiro,equipo.partidos.tabla', t.orden);
  check('y cada pieza de un id viejo existe en la estructura',
    Object.values(R.IDS_VIEJOS).every(l => l.every(x => subs.some(y => y.id === x.id))));
  const h = '<div data-subcard="a"><div><div>1</div></div></div><div data-subcard="b">2</div>';
  check('extraer una sub-card se lleva su div entero', R.extraerSubcard(h, 'a') === '<div data-subcard="a"><div><div>1</div></div></div>' && R.extraerSubcard(h, 'b') === '<div data-subcard="b">2</div>' && R.extraerSubcard(h, 'c') === '');
}

titulo('31 · El tablero en la vista');
{
  /* Las filas de «% de aciertos» tal como se ven, con «Últimos 4». */
  en('SGADD_RESUMENUI.ventana("u4")');
  const vu = vista();
  const puntos = (l) => { const li = new RegExp('data-acierto="' + l + '"[\\s\\S]*?</li>').exec(vu); const m = li && /([+−]?\d+,\d) pts por partido/.exec(li[0]); return m ? Number(m[1].replace('−', '-').replace(',', '.')) : null; };
  check('TC en «Últimos 4» es la suma de las filas 2P y 3P que se ven', /aria-pressed="true"[^>]*>Últimos 4</.test(vu) && puntos('TC') !== null && cerca(puntos('TC'), puntos('2P') + puntos('3P')), [puntos('2P'), puntos('3P'), puntos('TC')]);
  en('SGADD_RESUMENUI.ventana("temporada")');
}
{
  ['sgadd-charts', 'sgadd-personalidad', 'sgadd-informe'].forEach((n) => vm.runInContext(fs.readFileSync('./js/' + n + '.js', 'utf8'), ctx, { filename: n }));
  en('var GUARDADO = {}; var localStorage = { getItem: function (k) { return k in GUARDADO ? GUARDADO[k] : null; }, setItem: function (k, v) { GUARDADO[k] = String(v); }, removeItem: function (k) { delete GUARDADO[k]; } }; var CLUB = { estado: { id: "muestra" }, cfg: {}, TEMA: { acento: "#f7941e" } }');
  en('MIOS = MIOS0');
  sesion('ORO');
  en('SGADD_RESUMENUI.restablecer()');
  let h = vista();
  check('sin personalizar: la composición de siempre, con «% de aciertos» al lado del tiro', /class="rsm-fila2">/.test(h) && !/rsm-tablero|data-w=/.test(h)
    && h.indexOf('data-rsm="tiro"') < h.indexOf('data-rsm="aciertos"') && />Personalizar</.test(h));
  check('cuatro filas de aciertos, con puntos contra la liga y sin NaN', (h.match(/data-acierto="/g) || []).length === 4 && /pts por partido vs acertar como la liga|Igual que acertar/.test(h) && limpio(h));
  check('la clave va por club, sin mail ni nombre', en('SGADD_RESUMENUI.almacen.clave()') === 'sgadd.resumen.tablero.v1.muestra');
  en('var TODOS = SGADD_RESUMENUI.catalogo().reduce(function (a, g) { return a.concat(g.items); }, [])');
  en('SGADD_RESUMENUI.almacen.escribir({ v: 1, orden: TODOS.map(function (x) { return { id: x.id, ancho: x.ancho }; }).concat([{ id: "equipo.que.no.existe", ancho: 6 }]), propios: [] })');
  h = vista();
  const puestos = (h.match(/data-w="([^"]+)"/g) || []).map(x => x.slice(8, -1));
  check('todo lo ofrecido se pinta, en el orden guardado', puestos.length > 25 && puestos.join() === en('TODOS.filter(function (x) { return !x.pbp; }).map(function (x) { return x.id; }).join()'), puestos);
  check('sin la capa de play-by-play no hay widgets de play-by-play', !puestos.some(x => /pbp|tiro\./.test(x)));
  check('un id que no existe se saltea sin borrarse', puestos.indexOf('equipo.que.no.existe') === -1 && /que\.no\.existe/.test(en('GUARDADO[SGADD_RESUMENUI.almacen.clave()]')));
  const vacios = puestos.filter(id => new RegExp('data-w="' + id.replace(/\./g, '\\.') + '"(?:(?!data-w=)[\\s\\S])*?Sin dato para este equipo').test(h));
  check('cada card de Equipos encontró su bloque (salvo las que el equipo no tiene)', vacios.every(id => /insight|armas/.test(id)), vacios);
  check('las sub-cards son las de la ficha, sin NaN ni undefined', /data-subcard="equipo\.general\.ranking"/.test(h) && /data-subcard="equipo\.plantel\.tabla"/.test(h) && limpio(h),
    (h.match(/.{60}(NaN|undefined|\[object|Infinity).{60}/) || [])[0]);
  check('sin herramientas fuera de la edición', !/rsm-herr|inert/.test(h));
  en('SGADD_RESUMENUI.almacen.escribir({ v: 1, orden: [{ id: "cruce", ancho: 12 }, { id: "equipo.general.termometro", ancho: 6 }, { id: "equipo.ofensiva.kpis", ancho: 4 }] }); SGADD_RESUMENUI.ventana("u4")');
  h = vista();
  check('el selector manda; lo que se calcula contra la temporada lo dice', /Evolución de forma(?:(?!<\/h4>)[\s\S])*?<\/h4><span class="bento-chip">Temporada</.test(h) && /Indicadores · PPP(?:(?!<\/h4>)[\s\S])*?<\/h4><span class="bento-chip">Últimos 4</.test(h) && /style="--w:12"/.test(h));
  check('sin plantel en el tablero no hay barra del teléfono', !/rsmMovil/.test(h));
  en('SGADD_RESUMENUI.ventana("temporada"); SGADD_RESUMENUI.personalizar()');
  h = vista();
  check('en edición: manija, mover, ancho, quitar, y el contenido inerte', (h.match(/rsm-manija/g) || []).length === 3 && /aria-label="Mover Próximo partido antes"[^>]*aria-disabled="true"/.test(h)
    && /aria-pressed="true">Todo</.test(h) && /aria-label="Quitar Próximo partido"/.test(h) && /class="rsm-wcont" inert/.test(h) && />Listo</.test(h) && !/rsmPdf/.test(h));
  en('SGADD_RESUMENUI.mover("cruce", 1); SGADD_RESUMENUI.abrirCatalogo()'); vista();
  h = vista();
  check('mover guarda el orden', en('SGADD_RESUMENUI.almacen.leer().orden[1].id') === 'cruce');
  check('el catálogo agrupa y marca lo que ya está', /id="rsmCatalogo"/.test(h) && /<h5>Ofensiva<\/h5>/.test(h) && /<h5>Local\/Vis\.<\/h5>/.test(h) && /En el tablero/.test(h));
  check('los widgets propios que faltaban al guardar no se marcan «Nuevo» si ya se conocían', !/>Nuevo</.test(h));
  en('SGADD_RESUMENUI.original(false)');
  check('volver al original pide confirmación en línea', /¿Volver al tablero original\?/.test(vista()) && !/window\.confirm/.test(fs.readFileSync('./js/sgadd-resumenui.js', 'utf8')));
  en('SGADD_RESUMENUI.original(true); SGADD_RESUMENUI.personalizar()');
  h = vista();
  check('y vuelve a la composición de siempre', /rsm-fila2/.test(h) && !/rsm-tablero/.test(h) && en('Object.keys(GUARDADO).length') === 0);
  en('GUARDADO[SGADD_RESUMENUI.almacen.clave()] = "{roto"');
  check('JSON roto: el original', /rsm-fila2/.test(vista()));
  en('GUARDADO[SGADD_RESUMENUI.almacen.clave()] = JSON.stringify({ v: 1, orden: [] })');
  check('tablero vacío: se dice y se ofrece agregar', /El tablero está vacío/.test(vista()) && />Agregar widget</.test(vista()));
  en('localStorage = { getItem: function () { throw new Error("sin"); }, setItem: function () { throw new Error("sin"); }, removeItem: function () { throw new Error("sin"); } }');
  h = vista();
  check('sin almacenamiento: el original, sin romper', /rsm-fila2/.test(h));
  en('SGADD_RESUMENUI.quitar("tiro")');
  check('y lo elegido dura la visita', en('SGADD_RESUMENUI.almacen.leer().orden.length') === 8 && !/data-w="tiro"/.test(vista()));
  en('SGADD_RESUMENUI.agregar("tiro")');
  check('agregar lo pone al final', en('SGADD_RESUMENUI.almacen.leer().orden[8].id') === 'tiro');
  en('var SGADD_CORTESIA = { activa: function () { return true; } }; SGADD_RESUMENUI.almacen.escribir({ v: 1, orden: [{ id: "equipo.general.termometro", ancho: 6 }, { id: "equipo.general.kpis", ancho: 6 }] })');
  h = vista();
  check('con pase de cortesía no se ofrece nada proyectado', !/data-w="equipo\.general\.termometro"/.test(h) && /data-w="equipo\.general\.kpis"/.test(h));
  en('SGADD_CORTESIA = undefined; SGADD_RESUMENUI.original(true)');

  /* Punto 196 · el tablero guardado sobrevive a tener la capa, perderla y recuperarla. */
  const PUESTOS = () => (vista().match(/data-w="([^"]+)"/g) || []).map(x => x.slice(8, -1)).join();
  const GUARDADOS = () => en('SGADD_RESUMENUI.almacen.leer().orden.map(function (x) { return x.id; }).join()');
  en('var CAPA196 = true; var SGADD_PBP = { activa: function () { return CAPA196; }, espacio: function () { return ""; }, pedir: function () { return new Promise(function () {}); }, montarPendientes: function () {}, onOffDe: function () { return null; } }; var PEDIR196 = simuladorPedirOnOff; simuladorPedirOnOff = function () { return null; }');
  en('SGADD_RESUMENUI.almacen.escribir({ v: 1, orden: [{ id: "equipo.pbp.clutch", ancho: 12 }, { id: "equipo.box.tiradores", ancho: 12 }, { id: "cruce", ancho: 12 }] })');
  const antes196 = GUARDADOS(), conCapa = PUESTOS();
  en('CAPA196 = false; SGADD_RESUMENUI.restablecer()');
  const sinCapa = PUESTOS();
  en('SGADD_RESUMENUI.mover("cruce", -1)');
  en('CAPA196 = true; SGADD_RESUMENUI.restablecer()');
  check('tablero guardado con capa, sin capa y con capa: cada modo ve lo suyo', conCapa === 'equipo.pbp.clutch,cruce' && sinCapa === 'equipo.box.tiradores,cruce', [conCapa, sinCapa]);
  check('y lo que un modo no muestra no se pierde, ni reordenando sin la capa', GUARDADOS().split(',').sort().join() === antes196.split(',').sort().join() && /equipo\.pbp\.clutch/.test(PUESTOS()), GUARDADOS());
  en('SGADD_PBP = undefined; simuladorPedirOnOff = PEDIR196; SGADD_RESUMENUI.original(true); SGADD_RESUMENUI.restablecer()');
}

titulo('31 bis · Cobertura del informe · ningún bloque con título fuera de una sub-card');
{
  /* Todo bloque con título propio tiene su tilde en el informe (punto 195): se
     recorren los contenedores y se anota cada h3/h4/h5/summary/table que no quede
     dentro de una sub-card. */
  function titulosSueltos(html) {
    const re = /<(\/?)(div|section|details|article|h3|h4|h5|summary|table)\b([^>]*)>/g;
    const pila = [], out = [];
    let m;
    while ((m = re.exec(html))) {
      const [, cierra, tag, attrs] = m;
      if (/^(div|section|details|article)$/.test(tag)) { if (cierra) pila.pop(); else pila.push(/data-subcard="/.test(attrs)); }
      else if (!cierra && !pila.some(Boolean) && !/data-subcard="/.test(attrs)) {
        const fin = html.indexOf('</' + tag, re.lastIndex);
        out.push(html.slice(re.lastIndex, fin).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
      }
    }
    return out;
  }
  /* Lista explícita: encabezados de un grupo de sub-cards y notas de método. */
  const PERMITIDOS = /^(Desvío contra lo proyectado|Lectura detallada|Cómo se arma)/;
  const sueltos = [];
  ['general', 'personalidad', '4factores', 'condicion', 'ofensiva', 'defensiva', 'plantel', 'partidos', 'diagnostico'].forEach((tab) => {
    const html = en('(function () { var i = SGADD_APP.estado.idx; return String(equiposTab(i, i.get("EQUIPO 1"), "' + tab + '")); })()');
    titulosSueltos(html).filter(t => !PERMITIDOS.test(t)).forEach(t => sueltos.push(tab + ': ' + t));
  });
  check('las pestañas del equipo no tienen títulos sin tilde', sueltos.length === 0, sueltos);
}

/* ===================================================================== */
titulo('31 ter · El Resumen en el informe a elección');
{
  const h = en('(function () { var i = SGADD_APP.estado.idx; return SGADD_RESUMENUI.informe(i, i.get("EQUIPO 1")); })()');
  const marcas = (h.match(/data-subcard="equipo\.resumen\.[a-z]+"/g) || []).map(m => m.slice(29, -1));
  check('cada widget propio sale con su tilde y el período escrito', ['forma', 'sostener', 'tiro', 'aciertos', 'plantel'].every(id => marcas.indexOf(id) !== -1)
    && /rsm-inf-periodo">Período: /.test(h) && limpio(h), marcas);
  check('los div quedan balanceados', (h.match(/<div\b/g) || []).length === (h.match(/<\/div>/g) || []).length);
}

/* ===================================================================== */
titulo('31 quater · Cada tilde, solo, deja únicamente su card (pestañas del equipo)');
{
  const D = require('./test-fixtures/dom-minimo.js');
  const F = require('./js/sgadd-ficha.js');
  const I = require('./js/sgadd-informe.js');
  const est = I.estructura();
  const ids = est.reduce((a, s) => a.concat(s.subs.map(x => x.id)), []);
  const tab = t => en('(function () { var i = SGADD_APP.estado.idx; return String(equiposTab(i, i.get("EQUIPO 1"), "' + t + '")); })()');
  const html = ['general', 'personalidad', '4factores', 'condicion', 'ofensiva', 'defensiva', 'plantel', 'partidos', 'diagnostico', 'pbp', 'pbp-tiro'].map(tab).join('')
    + en('(function () { var i = SGADD_APP.estado.idx; return SGADD_RESUMENUI.informe(i, i.get("EQUIPO 1")); })()');
  const r = D.marcasSolas(html, ids, F.podarDom);
  check('cada una, sola, queda ella y nada más', r.fallan.length === 0, r.fallan.slice(0, 3));
  /* Lo que este recorrido no puede pintar: la ficha (la arma el informe), el
     play-by-play (test-pbp.js) y lo que depende del calendario de la demo. */
  const sinRender = ids.filter(id => r.todas.indexOf(id) === -1 && !/^equipo\.(ficha|pbp|tiro)\./.test(id)
    && !/^equipo\.(diagnostico\.(momentos|tipos|prescripciones)|resumen\.(proximos|calendario|descanso|cruce))$/.test(id));
  check('el recorrido cubre toda la estructura de las pestañas', sinRender.length === 0, sinRender);
}

/* ===================================================================== */
titulo('31 quinquies · El diagnóstico en el Resumen: colores, filosofía y tope de la cuenta');
{
  const h = en('(function () { var H = SGADD_RESUMENUI.catalogo(); return JSON.stringify(H.length); })()');
  const ui = fs.readFileSync('./js/sgadd-resumenui.js', 'utf8');
  check('los widgets del diagnóstico van dentro de .rend-raiz, donde existen los tonos',
    /\/\^equipo\\\.diagnostico\\\.\/\.test\(item\.id\) \? '<div class="rend-raiz">' \+ c\.html/.test(ui) && !!h);
}
titulo('32 · Cada widget tiene a dónde llevar');
{
  const I = require('./js/sgadd-informe.js');
  const todos = R.catalogo(I.estructura()).reduce((a, g) => a.concat(g.items), []).concat(R.WIDGETS);
  const sin = todos.filter(x => !R.destinoDe(x) && R.SIN_DESTINO.indexOf(x.id) === -1).map(x => x.id);
  check('toda entrada del catálogo tiene destino o está declarada sin destino', todos.length > 20 && sin.length === 0, sin);
  check('los propios, cada uno al suyo', R.destinoDe({ id: 'forma' }).sub === 'equipo.general.termometro' && R.destinoDe({ id: 'sostener' }).tab === 'diagnostico'
    && R.destinoDe({ id: 'tiro' }).sub === 'equipo.ofensiva.lanzamientos' && R.destinoDe({ id: 'aciertos' }).sub === 'equipo.ofensiva.tablas-tiro'
    && R.destinoDe({ id: 'plantel' }).sub === 'equipo.plantel.tabla' && R.destinoDe({ id: 'proximos' }).seccion === 'fixture'
    && R.destinoDe({ id: 'descanso' }).seccion === 'fixture' && R.destinoDe({ id: 'cruce' }).seccion === 'scouting');
  check('lo traído de Equipos va a su sub-card', R.destinoDe({ id: 'equipo.ofensiva.ppt', tab: 'ofensiva' }).sub === 'equipo.ofensiva.ppt'
    && R.destinoDe({ id: 'equipo.partidos.tabla', tab: 'partidos' }).sub === 'equipo.partidos.tabla' && R.destinoDe({ id: 'viejo' }) === null);
}

titulo('33 · El arrastre: a dónde iría');
{
  const cajas = [{ id: 'a', x: 0, y: 0, w: 400, h: 100 }, { id: 'b', x: 410, y: 0, w: 400, h: 60 }, { id: 'c', x: 0, y: 110, w: 1000, h: 100 }];
  const d = (x, y) => R.destinoArrastre(cajas, x, y, 'a', 1000);
  check('por el costado en los angostos', d(450, 30).sobre === 'b' && !d(450, 30).despues && d(700, 30).despues);
  check('por arriba o abajo en el de todo el ancho', !d(900, 130).despues && d(100, 200).despues);
  check('sobre el hueco, en el hueco de fila o afuera: nada', d(50, 50) === null && d(500, 90) === null && d(1200, 30) === null);
  check('colocar antes y después', R.colocar(['a', 'b', 'c'], 'a', 'c', true).join() === 'b,c,a' && R.colocar(['a', 'b', 'c'], 'c', 'a', false).join() === 'c,a,b'
    && R.colocar(['a', 'b'], 'x', 'a', true).join() === 'a,b' && R.colocar(['a', 'b'], 'a', 'x', true).join() === 'a,b');
  const previo = { sobre: 'b', x: 500, y: 30 };
  check('histéresis: sin recorrido no vuelve atrás', R.debeReacomodar(null, { sobre: 'b' }, 0, 0) && !R.debeReacomodar(previo, null, 900, 900)
    && !R.debeReacomodar(previo, { sobre: 'b' }, 520, 30) && R.debeReacomodar(previo, { sobre: 'b' }, 540, 30)
    && !R.debeReacomodar(previo, { sobre: 'c' }, 505, 30) && R.debeReacomodar(previo, { sobre: 'c' }, 515, 30));
}

titulo('34 · La barra y los títulos que llevan');
{
  const titulos = (h) => (h.match(/SGADD_RESUMENUI\.ir\('[^']+'\)/g) || []).map(x => x.split("'")[1]).join();
  sesion('ORO');
  en('SGADD_RESUMENUI.original(true)');
  let h = vista();
  check('«Exportar PDF», después de Personalizar y contra la derecha', /class="rsm-acciones"><button[^>]*id="rsmPersonalizar"[\s\S]*?<button[^>]*id="rsmPdf"[^>]*>Exportar PDF<\/button><\/div><\/div>/.test(h)
    && !/PDF de una hoja/.test(h) && /\.rsm-acciones \{[^}]*margin-left: auto/.test(fs.readFileSync('./index.html', 'utf8')));
  check('cada título lleva a su subsección, con «›» y a dónde dice', ['forma', 'sostener', 'tiro', 'aciertos', 'plantel'].every(w => titulos(h).split(',').indexOf(w) !== -1)
    && /title="Ver en Ofensiva" aria-label="[^"]*Ver en Ofensiva"/.test(h) && /class="rsm-ir-f rsm-noprint"[^>]*>›</.test(h), titulos(h));
  check('el cruce va a Scouting con su rival, y el calendario a Fixture', ['cruce', 'proximos', 'descanso'].every(w => titulos(h).split(',').indexOf(w) !== -1) && /Ver en Scouting/.test(h) && /Ver en Fixture/.test(h), titulos(h));
  sesion('BRONCE');
  h = vista();
  check('sin permiso de Scouting el título es texto', titulos(h).split(',').indexOf('cruce') === -1 && /<h4 class="rsm-titulo">Próximo partido<\/h4>/.test(h), titulos(h));
  sesion('ORO');
  en('var SGADD_CORTESIA = { activa: function () { return true; } }');
  h = vista();
  check('con pase de cortesía no se enlaza lo proyectado ni el Scouting', !/(forma|sostener|cruce)/.test(titulos(h)), titulos(h));
  en('SGADD_CORTESIA = undefined; SGADD_RESUMENUI.personalizar()');
  h = vista();
  check('editando no hay enlaces y «Listo» queda en el lugar de Personalizar', titulos(h) === '' && />Listo<\/button><\/div>/.test(h));
  en('SGADD_RESUMENUI.personalizar(); SGADD_RESUMENUI.original(true)');
}

titulo('35 · El arrastre, contra un DOM de mentira');
{
  /* Grilla de dos columnas: la caja de cada widget sale de su posición. */
  const clases = () => { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  const escuchas = {};
  const cuerpoDoc = [];
  let repintados = 0;
  const grilla = { isConnected: true, children: [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 810 }),
    insertBefore(n, ref) { if (n === ref) return; this.children.splice(this.children.indexOf(n), 1); const j = ref ? this.children.indexOf(ref) : this.children.length; this.children.splice(j, 0, n); },
    appendChild(n) { this.insertBefore(n, null); } };
  const widget = (id) => {
    const n = { classList: clases(), parentNode: grilla, offsetWidth: 400, offsetHeight: 100,
      getAttribute: () => id, querySelectorAll: () => [], closest: () => n,
      cloneNode: () => ({ removeAttribute: () => {}, querySelectorAll: () => [] }),
      getBoundingClientRect: () => ({ left: n.offsetLeft, top: n.offsetTop, width: 400, height: 100 }),
      get offsetLeft() { return (grilla.children.indexOf(n) % 2) * 410; },
      get offsetTop() { return Math.floor(grilla.children.indexOf(n) / 2) * 110; },
      get nextSibling() { return grilla.children[grilla.children.indexOf(n) + 1] || null; } };
    return n;
  };
  const foco = [];
  const raiz = { querySelectorAll: () => [], contains: () => false, set innerHTML(v) { repintados++; } };
  const antes = { window: ctx.window, document: ctx.document, setTimeout: ctx.setTimeout, clearTimeout: ctx.clearTimeout };
  /* Temporizadores a mano: «quieto» es dejarlos correr antes de soltar. */
  const cola = new Map(); let turno = 0;
  ctx.setTimeout = (f, ms) => { cola.set(++turno, { f: f, ms: ms }); return turno; };
  ctx.clearTimeout = (id) => { cola.delete(id); };
  const quietar = () => { const l = Array.from(cola.values()).filter(t => t.ms > 0 && t.ms < 200); cola.clear(); l.forEach(t => t.f()); };
  ctx.window = { location: { hash: '' }, scrollX: 0, scrollY: 0, innerHeight: 900, scrollTo: () => {}, scrollBy: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    addEventListener: (t, f) => { (escuchas[t] = escuchas[t] || new Set()).add(f); },
    removeEventListener: (t, f) => { if (escuchas[t]) escuchas[t].delete(f); } };
  ctx.document = { activeElement: null,
    body: { classList: clases(), appendChild: (n) => cuerpoDoc.push(n) },
    createElement: () => { const f = { style: {}, classList: clases(), setAttribute: () => {}, appendChild: () => {}, remove: () => cuerpoDoc.splice(cuerpoDoc.indexOf(f), 1) }; return f; },
    querySelector: () => null, querySelectorAll: () => [],
    getElementById: (id) => id === 'resumenRoot' ? raiz : /_manija$/.test(id) ? { focus: () => foco.push(id) } : null };
  const oyentes = () => Object.keys(escuchas).reduce((a, k) => a + escuchas[k].size, 0);
  const disparar = (t, ev) => Array.from(escuchas[t] || []).forEach(f => f(ev));
  const punto = (x, y) => ({ pointerId: 1, clientX: x, clientY: y, key: 'Escape', preventDefault: () => {} });
  const orden = () => grilla.children.map(n => n.getAttribute()).join();
  const armar = () => { grilla.children = ['forma', 'proximos', 'descanso', 'sostener'].map(widget); };
  const tomar = () => { ctx.EV = { pointerId: 1, clientX: 20, clientY: 20, preventDefault: () => {}, target: grilla.children[0] }; en('SGADD_RESUMENUI.tomar(EV, "forma")'); };

  sesion('ORO');
  en('SGADD_RESUMENUI.original(true)');
  vista();
  en('var ESCRITOS = []; var ESCRIBIR0 = SGADD_RESUMENUI.almacen.escribir; SGADD_RESUMENUI.almacen.escribir = function (t) { ESCRITOS.push(t.orden.map(function (x) { return x.id; }).join()); }');

  armar(); tomar();
  check('al tomar hay un fantasma, un hueco y oyentes', cuerpoDoc.length === 1 && grilla.children[0].classList.contains('rsm-hueco') && oyentes() > 0);
  disparar('pointermove', punto(700, 20));
  check('sin detenerse sobre el destino, todavía no reacomoda', orden() === 'forma,proximos,descanso,sostener', orden());
  quietar();
  check('y detenido, el orden se ve en vivo', orden() === 'proximos,forma,descanso,sostener', orden());
  disparar('keydown', punto(0, 0));
  check('Esc vuelve al orden original y no escribe', orden() === 'forma,proximos,descanso,sostener' && en('ESCRITOS.length') === 0, orden());
  check('sin fantasma, sin hueco y sin oyentes', cuerpoDoc.length === 0 && !grilla.children.some(n => n.classList.contains('rsm-hueco')) && oyentes() === 0);

  armar(); tomar();
  foco.length = 0;
  disparar('pointermove', punto(700, 20));
  disparar('pointerup', punto(700, 20));
  check('soltar escribe UNA vez y deja el foco en la manija', en('ESCRITOS.length') === 1 && foco.join() === 'rsmW_forma_manija' && oyentes() === 0 && cuerpoDoc.length === 0, [en('ESCRITOS'), foco]);

  /* Dos puntos seguidos: soltar enseguida contra quedarse quieto. */
  const gesto = (quieto) => {
    armar(); tomar(); en('ESCRITOS = []');
    disparar('pointermove', punto(700, 20)); quietar();
    disparar('pointermove', punto(300, 180));
    if (quieto) quietar();
    disparar('pointerup', punto(300, 180));
    return orden() + '|' + en('ESCRITOS.length');
  };
  const rapido = gesto(false), lento = gesto(true);
  check('soltar rápido evalúa el último punto, igual que quieto', rapido === lento && rapido === 'proximos,descanso,forma,sostener|1', [rapido, lento]);

  repintados = 0;
  armar(); tomar();
  en('SGADD_RESUMENUI.repintar()');
  check('un repintado en el medio queda pendiente', repintados === 0);
  disparar('pointercancel', punto(20, 20));
  check('y se hace al soltar', repintados === 1 && cuerpoDoc.length === 0 && oyentes() === 0, repintados);

  repintados = 0;
  armar(); tomar();
  en('SGADD_RESUMENUI.repintar()');
  vista();
  check('pintar la sección entera limpia sin repintar adentro', repintados === 0 && cuerpoDoc.length === 0 && oyentes() === 0, repintados);

  en('SGADD_RESUMENUI.almacen.escribir = ESCRIBIR0');
  ctx.window = antes.window; ctx.document = antes.document; ctx.setTimeout = antes.setTimeout; ctx.clearTimeout = antes.clearTimeout;
  const css = fs.readFileSync('./index.html', 'utf8');
  check('el hueco se oculta sin sacarle el foco a la manija', /\.rsm-hueco > \* \{ opacity: 0;/.test(css));
  check('con movimiento reducido no hay transiciones en el fantasma ni en el hueco', /prefers-reduced-motion: reduce\) \{\s*\.rsm-hueco::before \{ animation: none; \}/.test(css));
  check('en el PDF el título no arrastra el alto táctil', /#resumenSalida \.rsm-ir \{ min-height: 0/.test(css));
}

titulo('36 · Saltar a una pestaña deja vuelta');
{
  const pasos = [];
  const antes = { window: ctx.window, document: ctx.document };
  ctx.window = { location: { hash: '' }, scrollY: 0, scrollTo: () => {} };
  ctx.document = { getElementById: () => null };
  ctx.history = { replaceState: (s, t, h) => pasos.push('replace ' + h), pushState: (s, t, h) => pasos.push('push ' + h) };
  en('equiposEscribirRuta = equiposEscribirRuta2');   // una sección de arriba la apagó
  en('EQUIPOS.equipo = "uno"; EQUIPOS.tab = "resumen"; EQUIPOS.partido = null; equiposSaltar("ofensiva", null)');
  check('primero se escribe la actual y después se apila el destino', pasos.length === 2 && /^replace .*uno\/resumen/.test(pasos[0]) && /^push .*uno\/ofensiva/.test(pasos[1]), pasos);
  ctx.window = antes.window; ctx.document = antes.document; ctx.history = undefined;
  en('EQUIPOS.equipo = null; EQUIPOS.tab = null');
}

{
  const llama = [...fs.readFileSync('./js/sgadd-resumenui.js', 'utf8').matchAll(/typeof (equipos\w+) === 'function'/g)].map(m => m[1]);
  const eq = fs.readFileSync('./js/sgadd-equipos.js', 'utf8');
  check('las funciones de Equipos que llama el Resumen existen (si no, se pierden en silencio)', llama.indexOf('equiposColoresCruce') >= 0
    && llama.every(n => new RegExp('function ' + n + '\\(').test(eq)), llama.join());
}

console.log('\n' + '═'.repeat(70));
if (!mal) console.log('✓ TODO OK   ' + ok + ' pasaron, 0 fallaron');
else { console.log('✗ HAY FALLAS   ' + ok + ' pasaron, ' + mal + ' fallaron'); process.exit(1); }
}

