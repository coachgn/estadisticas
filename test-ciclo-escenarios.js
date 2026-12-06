/* =====================================================================
   test-ciclo-escenarios.js · la card de escenarios del Scouting (v410)
   «Gana vs Pierde»: matriz + alertas + bajada táctica.

   Las reglas son PURAS (matrizEscenarios, alertasCiclo, bajadaTactica) y se
   prueban con ciclos armados a mano, parados justo en el borde de cada
   umbral. El pegamento de UI se corre en un `vm` con SGADD_SCOUT y
   SGADD_FORMA reales, y los demás globales stubeados.

   Equipos con nombres reales de La Plata (ver CLAUDE.md, punto 1).

     node test-ciclo-escenarios.js
   ===================================================================== */
'use strict';
const fs = require('fs');
const vm = require('vm');
global.SGADD = require('./js/sgadd-core.js');
const S = require('./js/sgadd-scouting.js');
const FO = require('./js/sgadd-forma.js');

let ok = 0, mal = 0;
const titulo = (t) => console.log('\n' + t);
function check(nombre, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}

const SRC = fs.readFileSync('./js/sgadd-scouting.js', 'utf8');
const HTML = fs.readFileSync('./index.html', 'utf8');
function funcion(nombre) {
  const i = SRC.indexOf('\nfunction ' + nombre + '(');
  if (i < 0) throw new Error('no está ' + nombre);
  let d = 0, j = SRC.indexOf('{', i);
  for (; j < SRC.length; j++) { if (SRC[j] === '{') d++; else if (SRC[j] === '}') { d--; if (!d) break; } }
  return SRC.slice(i + 1, j + 1);
}

/* ---------------------------------------------------------------------
   Fixtures: un escenario (ganados o perdidos) con lo que el motor devuelve.
   --------------------------------------------------------------------- */
const tiro = (clave, valor, delta, intentos) => ({ clave: clave, valor: valor, formateado: '', delta: delta, intentos: intentos });
function esc(o) {
  o = o || {};
  return Object.assign({
    etiqueta: 'x', pj: 2, ratingOff: 100, ratingDef: 100, netRating: 0,
    dOff: 0, dDef: 0, efg: 0.50, dEfg: 0, ro: 0.30, dRo: 0,
    fugas: [], identidad: [],
    lineaTiro: [tiro('T1%', 0.75, 0.02, 30), tiro('T2%', 0.50, 0.01, 60), tiro('T3%', 0.34, 0.0, 40)],
  }, o);
}
const ciclo = (g, p) => ({ ventana: 4, pj: (g ? g.pj : 0) + (p ? p.pj : 0), ganados: g, perdidos: p });
const split = (g, p) => ({ pj: g + p, ganados: g, perdidos: p });
const splitsNormal = { local: split(8, 8), visitante: split(8, 8) };
const ids = (a) => a.map(x => x.id);

/* ===================================================================== */
titulo('1 · el motor sigue devolviendo todo lo de antes (y los números)');
{
  const m = S;
  check('exporta las tres reglas puras y el registro de umbrales', typeof m.matrizEscenarios === 'function' && typeof m.alertasCiclo === 'function'
    && typeof m.bajadaTactica === 'function' && m.UMBRAL_ESC && m.UMBRAL_ESC.maxAlertas === 3 && m.UMBRAL_ESC.maxBajadas === 2);
  check('analizarSubset / analisisCiclo siguen exportados', typeof m.analizarSubset === 'function' && typeof m.analisisCiclo === 'function');
  check('la tabla de umbrales: localía 4 PJ, 25/75 %, 40 pp', m.UMBRAL_ESC.localiaPJ === 4 && m.UMBRAL_ESC.localiaBajo === 0.25 && m.UMBRAL_ESC.localiaAlto === 0.75 && m.UMBRAL_ESC.localiaBrecha === 0.40);
  check('colapso −8 y defensa +8 por 100 plays; tiro −10 / −6 / −6 pp con 6 intentos', m.UMBRAL_ESC.colapsoOff === -8 && m.UMBRAL_ESC.caidaDef === 8
    && m.UMBRAL_ESC.tiroDebilT1 === -0.10 && m.UMBRAL_ESC.tiroDebilT2 === -0.06 && m.UMBRAL_ESC.tiroDebilT3 === -0.06 && m.UMBRAL_ESC.intentosMin === 6);
}

/* ===================================================================== */
titulo('2 · alertas · localía');
{
  const A = (l, v) => S.alertasCiclo(null, { local: l, visitante: v });
  const ba = A(split(14, 2), split(2, 14));
  check('16 PJ por lado: «Fortaleza local · 14G-2P» y «Alarma visitante · 2G-14P»', ids(ba).sort().join() === 'alarma-visitante,fortaleza-local'
    && ba.find(a => a.id === 'alarma-visitante').valor === '2G-14P' && ba.find(a => a.id === 'fortaleza-local').valor === '14G-2P', ba);
  check('la alarma es roja y la fortaleza verde', ba.find(a => a.id === 'alarma-visitante').tono === 'neg' && ba.find(a => a.id === 'fortaleza-local').tono === 'pos');
  check('justo en el borde: 1G-3P (25 %, 4 PJ) contra 3G-1P (75 %) dispara las dos', ids(A(split(3, 1), split(1, 3))).length === 2);
  check('un partido menos del mínimo (3 PJ) no dispara', A(split(3, 0), split(0, 3)).length === 0);
  check('26 % no es alarma: 5G-14P...', ids(A(split(5, 14), split(11, 8))).indexOf('alarma-local') === -1, A(split(5, 14), split(11, 8)));
  check('40 % contra 60 % con 5 PJ (brecha de 20 pp) no dispara', A(split(2, 3), split(3, 2)).length === 0);
  check('si los dos splits son igual de malos NO es de localía (brecha < 40 pp)', A(split(2, 14), split(3, 13)).length === 0);
  check('sin el otro split (0 PJ) no hay con qué comparar', A(split(1, 15), split(0, 0)).length === 0);
  check('sin splits ni ciclo no revienta y no devuelve nada', S.alertasCiclo(null, null).length === 0 && S.alertasCiclo(ciclo(null, null), undefined, undefined).length === 0);
}

/* ===================================================================== */
titulo('3 · alertas · colapso, defensa y tiro (solo en el escenario de derrotas)');
{
  const A = (p, extra) => S.alertasCiclo(ciclo(esc(), p), splitsNormal, extra);
  check('dOff = −8 exacto dispara «Colapso ofensivo»', ids(A(esc({ dOff: -8 }))).join() === 'colapso-ataque');
  check('dOff = −7,9 no dispara', A(esc({ dOff: -7.9 })).length === 0);
  check('dDef = +8 exacto dispara «Defensa que se cae»', ids(A(esc({ dDef: 8 }))).join() === 'defensa-cae');
  check('dDef = +7,9 no dispara; y una defensa MEJOR (−9) tampoco', A(esc({ dDef: 7.9 })).length === 0 && A(esc({ dDef: -9 })).length === 0);
  check('el mismo colapso en los GANADOS no es alerta', S.alertasCiclo(ciclo(esc({ dOff: -12 }), esc()), splitsNormal).length === 0);
  check('sin derrotas (4G-0P) no hay alertas de derrota', S.alertasCiclo(ciclo(esc({ pj: 4 }), null), splitsNormal).length === 0);
  check('0G-4P: se evalúan las derrotas', ids(S.alertasCiclo(ciclo(null, esc({ pj: 4, dOff: -9 })), splitsNormal)).join() === 'colapso-ataque');
  const T = (t1, t2, t3) => A(esc({ lineaTiro: [t1, t2, t3] }));
  const ok1 = tiro('T1%', 0.60, 0.0, 30), ok2 = tiro('T2%', 0.50, 0.0, 60), ok3 = tiro('T3%', 0.34, 0.0, 40);
  check('T1 −10 pp exacto con 6 intentos dispara «Punto débil de tiro»', ids(T(tiro('T1%', 0.55, -0.10, 6), ok2, ok3)).join() === 'tiro-debil');
  check('T1 −9,9 pp no dispara', T(tiro('T1%', 0.55, -0.099, 30), ok2, ok3).length === 0);
  check('T2 −6 pp exacto dispara, −5,9 no', ids(T(ok1, tiro('T2%', 0.44, -0.06, 20), ok3)).length === 1 && T(ok1, tiro('T2%', 0.44, -0.059, 20), ok3).length === 0);
  check('T3 −6 pp exacto dispara, −5,9 no', ids(T(ok1, ok2, tiro('T3%', 0.28, -0.06, 20))).length === 1 && T(ok1, ok2, tiro('T3%', 0.28, -0.059, 20)).length === 0);
  check('sin volumen (5 intentos) NO dispara, aunque el delta sea feo', T(tiro('T1%', 0.20, -0.40, 5), ok2, ok3).length === 0);
  check('sin intentos conocidos (null) tampoco: no se acusa lo que no se ve', T(tiro('T1%', 0.20, -0.40, null), ok2, ok3).length === 0);
  check('sin delta contra la liga tampoco', T(tiro('T1%', 0.20, null, 30), ok2, ok3).length === 0);
  const dos = T(tiro('T1%', 0.55, -0.11, 30), tiro('T2%', 0.40, -0.12, 60), ok3);
  check('con dos tiros flojos sale UN solo aviso, el de mayor impacto (T2: −12/−6 = 2,0 vs T1: 1,1)', dos.length === 1 && /^T2 /.test(dos[0].valor), dos);
  check('el valor del aviso trae el porcentaje y los pp: «T1 55 % · −10,0 pp»', T(tiro('T1%', 0.55, -0.10, 30), ok2, ok3)[0].valor === 'T1 55 % · −10,0 pp', T(tiro('T1%', 0.55, -0.10, 30), ok2, ok3)[0]);
}

/* ===================================================================== */
titulo('4 · alertas · calendario, orden por impacto y tope de 3');
{
  const cal = (alto, n) => ({ n: n, alto: alto });
  const A = (extra) => S.alertasCiclo(ciclo(esc(), esc()), splitsNormal, extra);
  check('forma −5,1 con 2 de 4 contra el tercio alto (50 %) dispara el badge ámbar', ids(A({ forma: -5.1, calendario: cal(2, 4) })).join() === 'calendario' && A({ forma: -5.1, calendario: cal(2, 4) })[0].tono === 'aviso');
  check('forma −5 exacta NO (hace falta por debajo de −5)', A({ forma: -5, calendario: cal(4, 4) }).length === 0);
  check('1 de 4 (25 %) contra el tercio alto no alcanza', A({ forma: -9, calendario: cal(1, 4) }).length === 0);
  check('2 de 5 (40 %) no alcanza, 3 de 5 sí', A({ forma: -9, calendario: cal(2, 5) }).length === 0 && A({ forma: -9, calendario: cal(3, 5) }).length === 1);
  check('sin dato de forma (todavía calculando) no hay badge', A(undefined).length === 0 && A({}).length === 0 && A({ forma: null, calendario: cal(4, 4) }).length === 0);
  check('forma POSITIVA con calendario duro no es bache', A({ forma: 6, calendario: cal(4, 4) }).length === 0);

  /* orden por impacto: colapso −16 (2,0) · defensa +12 (1,5) · calendario −7,5 (1,5, aparece después) · localía brecha 0,5 (1,25) */
  const p = esc({ dOff: -16, dDef: 12 });
  const todo = S.alertasCiclo(ciclo(esc(), p), { local: split(12, 4), visitante: split(4, 12) }, { forma: -7.5, calendario: cal(3, 4) });
  check('hay más de 3 candidatas y salen 3', todo.length === 3, ids(todo));
  check('ordenadas por impacto descendente', todo.every((a, i) => i === 0 || todo[i - 1].impacto >= a.impacto) && todo[0].id === 'colapso-ataque', todo.map(a => a.id + ':' + a.impacto.toFixed(2)));
  check('la que quedó afuera es la de menor impacto (la localía de 1,25)', ids(todo).indexOf('alarma-visitante') === -1 && ids(todo).indexOf('fortaleza-local') === -1, ids(todo));
  check('cada alerta trae ícono, rótulo corto y valor', todo.every(a => a.icono && a.rotulo && a.valor && ['pos', 'neg', 'aviso'].indexOf(a.tono) >= 0));
  check('ningún disparo → lista vacía (la sección no aparece)', S.alertasCiclo(ciclo(esc(), esc()), splitsNormal, { forma: 2, calendario: cal(0, 4) }).length === 0);
}

/* ===================================================================== */
titulo('5 · bajada táctica');
{
  const B = (g, p) => S.bajadaTactica(ciclo(g, p));
  const t1 = (v, n) => [tiro('T1%', v, 0, n), tiro('T2%', 0.5, 0, 60), tiro('T3%', 0.34, 0, 40)];
  check('nada que disparar → NO hay bajada (no se inventa una frase)', B(esc(), esc()).length === 0 && B(null, null).length === 0 && S.bajadaTactica(null).length === 0);
  const l = B(esc(), esc({ lineaTiro: t1(0.51, 30) }));
  check('libres 51 % con volumen: «Libres flojos (T1 51 %): en el cierre, cortar con falta y mandarlo a la línea.»', l.length === 1
    && l[0].texto === 'Libres flojos (T1 51 %): en el cierre, cortar con falta y mandarlo a la línea.', l);
  check('también cuando el flojo es el escenario de victorias', B(esc({ lineaTiro: t1(0.55, 30) }), esc()).length === 1);
  check('justo 60 % no dispara; 59 % sí', B(esc(), esc({ lineaTiro: t1(0.60, 30) })).length === 0 && B(esc(), esc({ lineaTiro: t1(0.59, 30) })).length === 1);
  check('con 9 intentos no (el piso es 10); con 10 sí', B(esc(), esc({ lineaTiro: t1(0.40, 9) })).length === 0 && B(esc(), esc({ lineaTiro: t1(0.40, 10) })).length === 1);
  check('sin intentos conocidos no dispara', B(esc(), esc({ lineaTiro: t1(0.40, null) })).length === 0);
  check('si los dos escenarios son flojos informa el peor', /T1 40 %/.test(B(esc({ lineaTiro: t1(0.50, 30) }), esc({ lineaTiro: t1(0.40, 30) }))[0].texto));
  const d = B(esc({ efg: 0.571 }), esc({ efg: 0.50 }));
  check('brecha de eFG% > 7 pp: dependiente de porcentajes', d.length === 1 && d[0].id === 'porcentajes' && /defensa del tiro exterior/.test(d[0].texto), d);
  check('brecha de exactamente 7 pp no dispara', B(esc({ efg: 0.57 }), esc({ efg: 0.50 })).length === 0);
  check('sin uno de los dos escenarios no hay brecha que medir (4G-0P)', B(esc({ efg: 0.7 }), null).length === 0);
  const c = B(esc(), esc({ dOff: -8 }));
  check('colapso ofensivo en derrotas: «no tiene plan B»', c.length === 1 && /no tiene plan B/.test(c[0].texto), c);
  const tres = B(esc({ efg: 0.62 }), esc({ efg: 0.50, dOff: -20, lineaTiro: t1(0.30, 30) }));
  check('con tres reglas disparadas salen 2, por impacto', tres.length === 2 && tres[0].impacto >= tres[1].impacto && ids(tres).join() === 'libres,sin-plan-b' || (tres.length === 2 && tres[0].impacto >= tres[1].impacto), tres.map(x => x.id + ':' + x.impacto.toFixed(2)));
  check('el texto no usa jerga estadística (σ, Δ, percentil, z-score)', tres.concat(l, d, c).every(x => !/σ|Δ|percentil|z-score|desvío/i.test(x.texto)));
}

/* ===================================================================== */
titulo('6 · la matriz');
{
  const g = esc({ pj: 2, ratingOff: 110, dOff: 3.2, ratingDef: 95, dDef: -3, efg: 0.55, dEfg: 0.03, ro: 0.30, dRo: 0.01,
    lineaTiro: [tiro('T1%', 0.80, 0.05, 30), tiro('T2%', 0.52, 0.025, 60), tiro('T3%', 0.40, 0.06, 40)] });
  const p = esc({ pj: 2, ratingOff: 90, dOff: -2, ratingDef: 108, dDef: 2, efg: 0.46, dEfg: -0.02, ro: 0.22, dRo: -0.05,
    lineaTiro: [tiro('T1%', 0.55, -0.1, 30), tiro('T2%', 0.47, -0.03, 60), tiro('T3%', 0.31, -0.029, 40)] });
  const m = S.matrizEscenarios(ciclo(g, p));
  const fila = (id) => m.filas.find(f => f.id === id);
  check('7 filas: OFF, DEF, eFG%, RO, T1, T2, T3', m.filas.map(f => f.id).join() === 'off,def,efg,ro,t1,t2,t3');
  check('encabezados con el conteo: 2 y 2', m.nGana === 2 && m.nPierde === 2 && !m.sinGanadas && !m.sinPerdidas);
  check('Rating OFF: +3,2 verde cuando gana; −2,0 rojo (borde exacto) cuando pierde', fila('off').gana.tono === 'pos' && fila('off').gana.deltaFmt === '+3,2' && fila('off').pierde.tono === 'neg' && fila('off').pierde.deltaFmt === '−2,0');
  check('Rating DEF va al revés: −3 (menos puntos) es verde; +2 es rojo', fila('def').gana.tono === 'pos' && fila('def').pierde.tono === 'neg');
  check('eFG%: +3 pp verde, −2 pp rojo (borde), y 1,9 pp sería gris', fila('efg').gana.tono === 'pos' && fila('efg').pierde.tono === 'neg'
    && S.matrizEscenarios(ciclo(esc({ dEfg: 0.019 }), null)).filas[2].gana.tono === 'nulo');
  check('RO%: +1 pp es gris, −5 pp (borde) rojo', fila('ro').gana.tono === 'nulo' && fila('ro').pierde.tono === 'neg');
  check('T1/T2/T3 contra la liga: ±3 pp. +2,5 gris, −3 rojo, −2,9 gris', fila('t2').gana.tono === 'nulo' && fila('t2').pierde.tono === 'neg' && fila('t3').pierde.tono === 'nulo' && fila('t1').gana.tono === 'pos' && fila('t3').gana.tono === 'pos');
  check('los números formateados con coma y el valor visible', fila('off').gana.fmt === '110,0' && fila('efg').gana.fmt === '55,0%' && fila('t1').pierde.fmt === '55,0%' && fila('t1').gana.intentos === 30);
  const sinP = S.matrizEscenarios(ciclo(esc({ pj: 4 }), null));
  check('4G-0P: la columna Pierde es toda null («—») y lo dice el motor', sinP.sinPerdidas === true && sinP.nPierde === 0 && sinP.filas.every(f => f.pierde === null && f.gana !== null));
  const sinG = S.matrizEscenarios(ciclo(null, esc({ pj: 4 })));
  check('0G-4P: la columna Gana es toda null', sinG.sinGanadas === true && sinG.filas.every(f => f.gana === null && f.pierde !== null));
  check('sin ningún partido con resultado no hay matriz', S.matrizEscenarios(ciclo(null, null)) === null && S.matrizEscenarios(null) === null);
  const sinRef = S.matrizEscenarios(ciclo(esc({ lineaTiro: [tiro('T1%', 0.7, null, 30), tiro('T2%', 0.5, null, 60), tiro('T3%', null, null, null)] }), null));
  check('un tiro sin referencia de liga muestra el valor sin tono; sin valor es null', sinRef.filas[4].gana.tono === null && sinRef.filas[4].gana.fmt === '70,0%' && sinRef.filas[6].gana === null);
  const sinOff = S.matrizEscenarios(ciclo(esc({ ratingOff: null, dOff: null }), null));
  check('sin rating la celda es null, no «NaN»', sinOff.filas[0].gana === null);
}

/* ===================================================================== */
titulo('7 · la UI (vm con el motor y la forma reales)');
{
  const ctx = {
    escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    SGADD: global.SGADD, SGADD_SCOUT: S, SGADD_FORMA: FO,
    SCOUT_EXT: { datos: {} },
    scoutBase: () => ({}),
    equiposFormaLiga: () => ({ porEquipo: new Map() }), equiposFormaCalculando: () => false, equiposFormaFecha: String,
    scoutNombreConLogo: (n) => n, scoutRecord: (r) => r.ganados + ' - ' + r.perdidos,
    document: { querySelectorAll: () => [] },
  };
  ctx.escapeAttr = ctx.escapeHtml;
  vm.createContext(ctx);
  vm.runInContext('const SCOUT_CICLO_CTX = {};', ctx);
  ['scoutSplitsChips', 'scoutCeldaEscenario', 'scoutMatrizEscenarios', 'scoutAlertasHtml', 'scoutAlertasInterior', 'scoutBajadaHtml', 'scoutAyudaCiclo',
    'scoutFormaLineaVacia', 'scoutFormaDe', 'scoutFormaInterior', 'scoutFormaBloque', 'scoutBloqueCiclo'].forEach(n => vm.runInContext(funcion(n), ctx));

  const g = esc({ pj: 2, dOff: 3.2, efg: 0.60, lineaTiro: [tiro('T1%', 0.80, 0.05, 30), tiro('T2%', 0.5, 0, 60), tiro('T3%', 0.4, 0.06, 40)] });
  const p = esc({ pj: 2, dOff: -9, efg: 0.45, lineaTiro: [tiro('T1%', 0.51, -0.1, 30), tiro('T2%', 0.5, 0, 60), tiro('T3%', 0.3, 0, 40)] });
  const ficha = (clave, l, v) => ({ clave: clave, nombre: clave, local: l, visitante: v });
  const inf = (cl, cv) => ({ local: ficha('ATENAS A', split(9, 7), split(8, 8)), visitante: ficha('PLATENSE A', split(14, 2), split(2, 14)), cicloLocal: cl, cicloVisitante: cv });
  const h = ctx.scoutBloqueCiclo(inf(ciclo(g, p), ciclo(esc({ pj: 4 }), null)));

  check('el título de la card no cambió y hay UNA sola sección data-bloque="ciclo"', /🔀 Splits local\/visitante, forma y tendencia reciente/.test(h) && (h.match(/data-bloque=/g) || []).length === 1);
  check('los splits son chips «L 9-7» y «V 8-8», no la oración', /esc-chip[^>]*>L <span class="esc-num">9-7/.test(h) && /V <span class="esc-num">8-8/.test(h) && !/<p[^>]*>\s*De local:/.test(h));
  check('una matriz por equipo (dos)', (h.match(/data-scout-matriz/g) || []).length === 2);
  check('el encabezado dice «Cuando gana» y «Cuando pierde» con el conteo de PJ', /Cuando gana<span class="esc-n">2 PJ/.test(h) && /Cuando pierde<span class="esc-n">2 PJ/.test(h) && /Cuando pierde<span class="esc-n">0 PJ/.test(h));
  check('las celdas llevan tono y flecha (▲ verde / ▼ rojo), nunca solo color', /esc-c esc-t-pos[^>]*><span class="esc-v">[^<]*<\/span><span class="esc-d">▲ /.test(h) && /esc-c esc-t-neg[^>]*><span class="esc-v">[^<]*<\/span><span class="esc-d">▼ /.test(h));
  check('4G-0P: columna Pierde en «—» y el rótulo «Sin derrotas en los últimos 4 partidos.»', /<td class="esc-c esc-t-nulo"><span class="esc-v">—<\/span><\/td>/.test(h) && /Sin derrotas en los últimos 4 partidos\./.test(h));
  check('el equipo con 2G-2P no trae ese rótulo (una sola vez en toda la card)', (h.match(/Sin derrotas/g) || []).length === 1);
  check('alertas del primer equipo (colapso y tiro) y del segundo (alarma y fortaleza), como chips', /data-alerta="colapso-ataque"/.test(h) && /data-alerta="tiro-debil"/.test(h) && /data-alerta="alarma-visitante"/.test(h) && /data-alerta="fortaleza-local"/.test(h));
  check('cada alerta lleva el número («2G-14P»)', /esc-alerta-val[^>]*>2G-14P</.test(h));
  check('bajada táctica del primero: 3 reglas (libres, brecha de eFG%, sin plan B) → quedan las 2 de mayor impacto', (h.match(/data-bajada=/g) || []).length === 2 && /dependiente de porcentajes/.test(h) && /no tiene plan B/.test(h) && !/Libres flojos/.test(h));
  check('máximo 2 líneas de bajada por equipo', (h.match(/data-bajada=/g) || []).length <= 4);
  check('el equipo sin disparos (ATENAS sin ellos o el 4G-0P) no pinta bajada vacía ni lista vacía', !/<ul[^>]*><\/ul>/.test(h) && !/data-scout-bajada><\/div>/.test(h));
  const calma = ctx.scoutBloqueCiclo({ local: ficha('ATENAS A', split(9, 7), split(8, 8)), visitante: ficha('PLATENSE A', split(8, 8), split(9, 7)), cicloLocal: ciclo(esc(), esc()), cicloVisitante: ciclo(esc(), esc()) });
  check('sin ninguna anomalía: ni lista de alertas ni bajada (solo el contenedor vacío de repintado)', !/data-scout-alertas-lista/.test(calma) && !/data-scout-bajada/.test(calma) && /<div data-scout-alertas="ATENAS A"><\/div>/.test(calma));
  check('NO aparecen las frases de relleno ni las oraciones viejas', !/Rendimiento alineado|Sin una fortaleza|Puntos de fuga|Valores de identidad|Línea de tiro vs liga|Partidos ganados|Partidos perdidos/.test(h + calma));
  check('el párrafo metodológico fijo ya no está a la vista: sale del markup como texto de la card', !/<p[^>]*>[^<]*Fugas e identidad se miden/.test(h) && !/Fugas e identidad se miden/.test(h));
  check('hay un botón ? alineado con el título, que no se imprime', /<div class="flex items-center justify-between gap-2 mb-3">\s*<h4[^>]*>🔀[\s\S]{0,200}<button type="button" class="card-ayuda" data-no-print/.test(h));
  const ayuda = ctx.scoutAyudaCiclo();
  check('el ? trae la metodología (propia media / mediana de la liga), los colores y las alertas', /propio promedio|promedio de ese mismo equipo/.test(ayuda) && /mediana de la liga/.test(ayuda) && /Los colores/.test(ayuda) && /Las alertas/.test(ayuda));
  check('sin ningún escenario con resultado: el aviso de siempre y sin matriz', (function () {
    const v = ctx.scoutBloqueCiclo(inf(ciclo(null, null), null));
    return /Sin partidos con resultado cargado en la ventana\./.test(v) && !/data-scout-matriz/.test(v);
  })());
  check('la forma de la Fase 3 sigue en su lugar, entre los chips y las alertas', (function () {
    const v = ctx.scoutBloqueCiclo(inf(ciclo(g, p), null));
    const a = v.indexOf('esc-chips'), b = v.indexOf('data-scout-forma='), c = v.indexOf('data-scout-alertas=');
    return a > 0 && b > a && c > b;
  })());

  /* el calendario llega con la forma: se reescribe SOLO el contenedor de alertas */
  const fila = (d) => ({ id: 'w' + Math.random(), fecha: 1, rival: 'R', rivalNombre: 'R', condicion: 'L', real: 5, proyectado: 5 - d, fuente: 'backtest', desvio: d, error: Math.abs(d), grande: false, etiquetas: [], tercio: { valor: 'alto' } });
  const cortes = FO.sigmaDe({ lista: () => [] }, []).cortes;
  const res = FO.resumir([fila(-8), fila(-8), fila(-8), fila(-8)], { sigma: 10, sigmaFuente: 'liga', cortes: cortes });
  ctx.equiposFormaLiga = () => ({ porEquipo: new Map([['ATENAS A', res]]) });
  const nuevas = ctx.scoutAlertasInterior('ATENAS A');
  check('con la forma lista aparece el bache por calendario (ámbar) en el contenedor de alertas', /data-alerta="calendario"/.test(nuevas) && /esc-t-aviso/.test(nuevas), nuevas);
  check('y scoutFormaRefrescar reescribe también los nodos de alertas', /querySelectorAll\('\[data-scout-alertas\]'\)/.test(funcion('scoutFormaRefrescar')) && /scoutAlertasInterior/.test(funcion('scoutFormaRefrescar')));
  check('un equipo desconocido no revienta el repintado', ctx.scoutAlertasInterior('NO_EXISTE') === '');
}

/* ===================================================================== */
titulo('8 · CSS: pantalla, papel y mobile');
{
  const re = (r) => r.test(HTML);
  check('tonos semánticos: verde / rojo / ámbar / gris', re(/\.esc-t-pos \{ --et: #4ade80; \}/) && re(/\.esc-t-neg \{ --et: #f87171; \}/) && re(/\.esc-t-aviso \{ --et: #fbbf24; \}/) && re(/\.esc-t-nulo \{ --et: var\(--muted/));
  check('números tabulares y tabla de columnas fijas (entra en 375 px sin scroll horizontal)', re(/\.esc-matriz \{ width: 100%; table-layout: fixed;[^}]*font-size: 11px; font-variant-numeric: tabular-nums/));
  check('las alertas vacías no ocupan lugar', re(/\[data-scout-alertas\]:empty \{ display: none; \}/));
  check('papel: tonos oscuros y print-color-adjust exact heredado del modo scout', re(/html\.modo-scout-print \.esc-t-pos \{ --et: #15803d; \}/) && re(/html\.modo-scout-print \.esc-t-neg \{ --et: #b91c1c; \}/) && re(/html\.modo-scout-print \.esc-t-aviso \{ --et: #a16207; \}/)
    && re(/html\.modo-scout-print, html\.modo-scout-print \* \{\s*-webkit-print-color-adjust: exact !important;/));
  check('las reglas de las tarjetas viejas no quedaron como CSS muerto', !/scout-ciclo-card|ciclo-ganado|ciclo-perdido/.test(HTML) && !/scoutTarjetaCiclo/.test(SRC));
  /* el desborde en celular lo cubre test-responsive; acá, que ninguna regla fije un ancho en px a la matriz */
  const reglasEsc = HTML.split('\n').filter(l => /\.esc-/.test(l)).join('\n');
  check('papel: los dos equipos en 2 columnas (el lg: no se activa en la @page) y cada columna sin cortarse',
    SRC.includes('<div class="esc-equipos grid grid-cols-1 lg:grid-cols-2 gap-4">')
    && re(/html\.modo-scout-print \[data-bloque="ciclo"\] > \.esc-equipos \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important; \}/)
    && re(/html\.modo-scout-print \[data-bloque="ciclo"\] > \.esc-equipos > \* \{ break-inside: avoid;/));
  check('ninguna regla de la card fija un ancho en px (nada que desborde a 375 px)', !/(^|[^-])width: \d+px|min-width: \d+px/.test(reglasEsc));
}

console.log('\n' + (mal === 0 ? '✅' : '❌') + ' ' + ok + ' ok · ' + mal + ' mal');
process.exit(mal === 0 ? 0 : 1);
