/* =====================================================================
   test-forma-scouting.js · la forma contra lo proyectado en el Scouting
   (punto 185, fase 3)

   El pegamento del Scouting no es un módulo de Node: se extraen sus
   funciones del fuente y se corren en un `vm` con `equiposFormaLiga`,
   `SGADD` y `document` stubeados. `SGADD_FORMA` es el real.

     node test-forma-scouting.js
   ===================================================================== */
'use strict';
const fs = require('fs');
const vm = require('vm');
const FO = require('./js/sgadd-forma.js');
const SC = require('./js/sgadd-scouting.js');

let ok = 0, mal = 0;
const titulo = (t) => console.log('\n' + t);
function check(nombre, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}

const SRC = fs.readFileSync('./js/sgadd-scouting.js', 'utf8');
const HTML = fs.readFileSync('./index.html', 'utf8');
const EQ = fs.readFileSync('./js/sgadd-equipos.js', 'utf8');

/* El texto de una función de nivel superior, con sus llaves balanceadas. */
function funcion(nombre) {
  const i = SRC.indexOf('\nfunction ' + nombre + '(');
  if (i < 0) throw new Error('no está ' + nombre);
  let d = 0, j = SRC.indexOf('{', i);
  const ini = i + 1;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') d++; else if (SRC[j] === '}') { d--; if (!d) break; } }
  return SRC.slice(ini, j + 1);
}

/* ---------------------------------------------------------------------
   Fixtures: la forma de dos equipos con nombres de La Plata de verdad.
   --------------------------------------------------------------------- */
const cortes = FO.sigmaDe({ lista: () => [] }, []).cortes;
const fila = (d, cond) => ({ id: 'w' + Math.random(), fecha: 1, rival: 'R', rivalNombre: 'RIVAL', condicion: cond, real: 5, proyectado: 5 - d,
  fuente: 'backtest', desvio: d, error: Math.abs(d), grande: false, etiquetas: [], tercio: null });
const arma = (forma, n) => FO.resumir(Array.from({ length: n }, (_, i) => fila(forma, i < 2 ? 'V' : 'L')), { sigma: 10, sigmaFuente: 'liga', cortes: cortes });
const RES = { alza: arma(6, 4), estable: arma(0.2, 4), caida: arma(-6, 4) };

/* Un mundo con lo que el pegamento espera encontrar. */
function mundo(opc) {
  opc = opc || {};
  const nodos = { forma: [], lectura: [] };
  const estado = { liga: opc.liga === undefined ? { porEquipo: new Map() } : opc.liga, calculando: !!opc.calculando, fallo: !!opc.fallo, llamadas: [] };
  const ctx = {
    escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    SGADD: { esEquipoPropio: (k) => k === 'ATENAS A' },
    SGADD_FORMA: FO,
    SCOUT_EXT: { base: null, datos: opc.ext || {}, idx: null, claves: '' },
    scoutBase: () => ({ idx: 'base' }),
    equiposFormaLiga: (idx, sincrono) => { estado.llamadas.push(!!sincrono); if (sincrono && estado.calculando) { estado.calculando = false; estado.liga = estado.ligaLista || estado.liga; } return estado.calculando ? null : estado.liga; },
    equiposFormaCalculando: () => estado.calculando,
    equiposFormaFecha: (ms) => String(ms),
    scoutNombreConLogo: (n) => n,
    scoutRecord: () => '0-0',
    SGADD_SCOUT: SC,
    scoutNegritas: (t) => t,
    document: {
      querySelectorAll: (sel) => /data-scout-forma\]/.test(sel) ? nodos.forma : /lectura-rival/.test(sel) ? nodos.lectura : [],
    },
  };
  ctx.escapeAttr = (s) => ctx.escapeHtml(s);
  if (opc.sinForma) { delete ctx.equiposFormaLiga; ctx.SGADD_FORMA = undefined; }
  vm.createContext(ctx);
  vm.runInContext('const SCOUT_CICLO_CTX = {};', ctx);
  ['scoutSplitsChips', 'scoutCeldaEscenario', 'scoutMatrizEscenarios', 'scoutAlertasHtml', 'scoutAlertasInterior', 'scoutBajadaHtml', 'scoutAyudaCiclo',
    'scoutFormaLineaVacia', 'scoutFormaDe', 'scoutFormaInterior', 'scoutFormaBloque', 'scoutLecturaRivalInterior', 'scoutFormaRefrescar',
    'scoutNombreRival', 'scoutLecturaRivalBloque', 'scoutBloqueCiclo', 'scoutBloqueResumen'].forEach(n => vm.runInContext(funcion(n), ctx));
  if (opc.sinForma) vm.runInContext('var SGADD_FORMA = undefined;', ctx);
  return { ctx, nodos, estado };
}
const liga = (pares) => ({ porEquipo: new Map(pares) });
const nodo = (attrs) => ({ innerHTML: '', getAttribute: (k) => (attrs[k] === undefined ? null : attrs[k]) });

const inf = (extra) => Object.assign({
  local: { clave: 'ATENAS A', nombre: 'ATENAS A', local: { pj: 3, ganados: 2, perdidos: 1 }, visitante: { pj: 2, ganados: 1, perdidos: 1 } },
  visitante: { clave: 'PLATENSE A', nombre: 'PLATENSE A', local: { pj: 3, ganados: 2, perdidos: 1 }, visitante: { pj: 2, ganados: 1, perdidos: 1 } },
  claveRival: 'PLATENSE A', claveNuestro: 'ATENAS A', cicloLocal: null, cicloVisitante: null, resumen: 'Resumen de prueba.',
}, extra || {});

/* ===================================================================== */
titulo('1 · la card «ciclo» lleva la forma de los DOS equipos');
{
  const m = mundo({ liga: liga([['ATENAS A', RES.alza], ['PLATENSE A', RES.caida]]) });
  const h = m.ctx.scoutBloqueCiclo(inf());
  check('hay dos líneas data-forma-cabecera, una por columna', (h.match(/data-forma-cabecera/g) || []).length === 2, (h.match(/data-forma-cabecera/g) || []).length);
  check('cada columna lleva su contenedor con la clave del equipo', /data-scout-forma="ATENAS A"/.test(h) && /data-scout-forma="PLATENSE A"/.test(h));
  check('la forma va ANTES de «Análisis últimos N» y después de los splits', (function () {
    const h2 = m.ctx.scoutBloqueCiclo(inf({ cicloLocal: { pj: 4, ganados: { etiqueta: 'Ganados', pj: 2, fugas: [], identidad: [], lineaTiro: [] }, perdidos: null } }));
    const a = h2.indexOf('esc-chips'), b = h2.indexOf('data-scout-forma'), c = h2.indexOf('Análisis últimos');
    return a > 0 && b > a && (c < 0 || b < c);
  })());
  check('el título de la card dice «forma»', /🔀 Splits local\/visitante, forma y tendencia reciente/.test(h));
  check('la frase de lectura aparece debajo, solo del equipo con semáforo no estable (alza y caída)', (h.match(/data-forma-lectura>/g) || []).length === 2 && /subestima el momento/.test(h) && /sobrestima el momento/.test(h));
  const m2 = mundo({ liga: liga([['ATENAS A', RES.estable], ['PLATENSE A', RES.alza]]) });
  const h2 = m2.ctx.scoutBloqueCiclo(inf());
  check('un semáforo estable no trae lectura', (h2.match(/data-forma-lectura>/g) || []).length === 1);
  check('no se agregó ninguna card al registro ni a la exportación (una sola sección data-bloque="ciclo")', (h.match(/data-bloque=/g) || []).length === 1 && /data-bloque="ciclo"/.test(h));
  check('el nombre con comilla y marcas no se interpreta como HTML', !/<b>/.test(mundo({ liga: liga([]) }).ctx.scoutFormaBloque('<b>X"')));
}

/* ===================================================================== */
titulo('2 · los estados sin forma');
{
  const mo = mundo({ liga: liga([['ATENAS A', RES.alza]]), ext: { 'RIVAL OTRA ZONA': { estado: 'ok' } } });
  const h = mo.ctx.scoutFormaBloque('RIVAL OTRA ZONA');
  check('rival de otra zona: línea gris con su motivo', /Forma: sin proyección \(equipo de otra zona: no está en el libro de esta zona\)/.test(h) && !/data-forma-cabecera/.test(h), h);
  check('y esa línea SÍ va al papel (no lleva data-forma-vacia): dice el alcance del número', !/data-forma-vacia/.test(h));
  const sin = mundo({ liga: liga([['ATENAS A', RES.alza]]) }).ctx.scoutFormaBloque('NAUTICO ENSENADA');
  check('un equipo de esta zona que no está en la forma: sin proyección, pero NO «otra zona»', /sin proyección \(el equipo no tiene partidos/.test(sin) && !/otra zona/.test(sin) && /data-forma-vacia/.test(sin));
  const calc = mundo({ calculando: true, liga: null });
  const hc = calc.ctx.scoutFormaBloque('ATENAS A');
  check('calculando: «Forma: calculando…» en pantalla', /Forma: calculando…/.test(hc) && !/data-forma-cabecera/.test(hc));
  check('y marcada data-forma-vacia, que el papel descarta', /data-forma-vacia/.test(hc));
  const fa = mundo({ liga: null });
  check('si falló, lo dice y no queda en «calculando»', /no se pudo calcular/.test(fa.ctx.scoutFormaBloque('ATENAS A')) && !/calculando…/.test(fa.ctx.scoutFormaBloque('ATENAS A')));
  const nd = mundo({ sinForma: true });
  check('sin el módulo de forma no deja ni el contenedor (el informe sale como antes)', nd.ctx.scoutFormaBloque('ATENAS A') === '' && nd.ctx.scoutLecturaRivalBloque(inf()) === '');
  check('la card ciclo sin forma tiene los mismos splits que siempre', /title="De local: 3 PJ/.test(nd.ctx.scoutBloqueCiclo(inf())) && !/data-scout-forma/.test(nd.ctx.scoutBloqueCiclo(inf())));
}

/* ===================================================================== */
titulo('3 · el repintado al terminar y el papel');
{
  const m = mundo({ calculando: true, liga: null });
  m.estado.ligaLista = liga([['ATENAS A', RES.alza], ['PLATENSE A', RES.caida]]);
  const nF = nodo({ 'data-scout-forma': 'ATENAS A' }), nL = nodo({ 'data-scout-lectura-rival': 'PLATENSE A', 'data-scout-nombre': 'PLATENSE A' });
  m.nodos.forma.push(nF); m.nodos.lectura.push(nL);
  m.ctx.scoutFormaRefrescar();
  check('mientras calcula, el refresco deja «calculando…»', /calculando…/.test(nF.innerHTML) && nL.innerHTML === '');
  /* el PDF: scoutImprimir pide el cálculo sincrónico y refresca */
  m.ctx.equiposFormaLiga('x', true);
  m.ctx.scoutFormaRefrescar();
  check('tras el cálculo sincrónico del PDF, el HTML no tiene «calculando» y trae la cabecera', !/calculando/.test(nF.innerHTML) && /data-forma-cabecera/.test(nF.innerHTML));
  check('y la lectura del rival aparece en su nodo del resumen', /PLATENSE A: el número de temporada sobrestima el momento/.test(nL.innerHTML));
  const imp = funcion('scoutImprimir');
  check('scoutImprimir calcula sincrónico ANTES de embeber escudos y refresca solo los nodos de la forma', /equiposFormaLiga\(scoutBase\(\), true\)/.test(imp) && /scoutFormaRefrescar\(\)/.test(imp)
    && imp.indexOf('equiposFormaLiga(scoutBase(), true)') < imp.indexOf('scoutEmbeberEscudos()') && imp.indexOf('scoutFormaRefrescar()') < imp.indexOf('scoutEmbeberEscudos()'));
  check('el cálculo diferido de Equipos refresca el Scouting si está a la vista, con la guarda de afterprint también para el modo scout',
    /scoutFormaRefrescar\(\)/.test(EQ) && /getElementById\('scoutInforme'\)/.test(EQ) && /modo-scout-print/.test(EQ));
}

/* ===================================================================== */
titulo('4 · la lectura del RIVAL en el resumen');
{
  const m = mundo({ liga: liga([['ATENAS A', RES.alza], ['PLATENSE A', RES.caida]]) });
  const h = m.ctx.scoutBloqueResumen(inf());
  check('con equipo propio y semáforo no estable: «<Rival>: el número de temporada …» como oración aparte', /data-forma-lectura-rival>PLATENSE A: el número de temporada sobrestima el momento/.test(h), h);
  check('es la del RIVAL, no la nuestra', !/subestima/.test(h));
  const e = mundo({ liga: liga([['ATENAS A', RES.alza], ['PLATENSE A', RES.estable]]) });
  check('si el rival está estable no se agrega nada', !/data-forma-lectura-rival>/.test(e.ctx.scoutBloqueResumen(inf())));
  const ning = inf({ local: { clave: 'NAUTICO ENSENADA', nombre: 'NAUTICO ENSENADA' }, visitante: { clave: 'UNIVERSAL', nombre: 'UNIVERSAL' }, claveRival: 'UNIVERSAL', claveNuestro: 'NAUTICO ENSENADA' });
  const m3 = mundo({ liga: liga([['NAUTICO ENSENADA', RES.alza], ['UNIVERSAL', RES.caida]]) });
  check('si ninguno de los dos es propio, el resumen queda como estaba', !/data-scout-lectura-rival/.test(m3.ctx.scoutBloqueResumen(ning)));
  const alReves = inf({ claveRival: 'ATENAS A', claveNuestro: 'PLATENSE A' });
  check('si el DT scoutea a nuestro propio equipo, tampoco se agrega', !/data-scout-lectura-rival/.test(m.ctx.scoutBloqueResumen(alReves)));
  check('sin resumen no hay card', m.ctx.scoutBloqueResumen(inf({ resumen: '' })) === '');
}

/* ===================================================================== */
titulo('5 · el motor puro no depende de la forma, y el papel tiene sus reglas');
{
  const motor = SRC.slice(0, SRC.indexOf('if (typeof module !== \'undefined\' && module.exports) module.exports = SGADD_SCOUT;'));
  check('informePrePartido (todo el motor, hasta el export) no nombra SGADD_FORMA ni equiposForma', !/SGADD_FORMA|equiposForma/.test(motor));
  check('el fuente de la forma está en la capa de UI (después del export)', /SGADD_FORMA/.test(SRC) && SRC.indexOf('SGADD_FORMA') > motor.length);
  const regla = (re) => re.test(HTML);
  check('CSS: print-color-adjust exact para [data-forma-cabecera] dentro del scouting', regla(/html\.modo-scout-print #scoutInforme \[data-forma-cabecera\] \*\s*\{[^}]*print-color-adjust: exact/));
  check('CSS: texto oscuro y sin partirse', regla(/html\.modo-scout-print #scoutInforme \[data-forma-cabecera\]\s*\{\s*color: #111 !important; break-inside: avoid/));
  check('CSS: .text-muted legible y .forma-trigger sin subrayado', regla(/html\.modo-scout-print #scoutInforme \[data-forma-cabecera\] \.text-muted \{ color: #475569/) && regla(/html\.modo-scout-print #scoutInforme \[data-forma-cabecera\] \.forma-trigger \{ text-decoration: none/));
  check('CSS: la forma vacía no se imprime', regla(/html\.modo-scout-print #scoutInforme \[data-forma-vacia\] \{ display: none !important/));
  check('CSS: las reglas del informe de Equipos (v409) siguen', regla(/body\.modo-impresion #informeSalida \[data-forma-cabecera\] \.forma-trigger/));
  check('el registro de cards no cambió de estructura (misma cantidad, mismo id) y el título nuevo está en el modal', /id: 'ciclo', label: '🔀 Splits local\/visitante, forma y tendencia reciente'/.test(SRC)
    && (SRC.slice(SRC.indexOf('const SCOUT_CARDS = ['), SRC.indexOf('];', SRC.indexOf('const SCOUT_CARDS = [')) ).match(/\{ id: '/g) || []).length === 17);
}

console.log('\n' + (mal === 0 ? '✅' : '❌') + ' ' + ok + ' ok · ' + mal + ' mal');
process.exit(mal === 0 ? 0 : 1);
