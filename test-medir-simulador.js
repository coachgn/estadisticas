/* =====================================================================
   test-medir-simulador.js · la auditoría del Simulador y la forma como
   contexto (punto 185, fase 4)

   1. La recencia parametrizable NO cambia el modelo por defecto.
   2. Las piezas puras de la medición, con casos exactos.
   3. La corrección por forma encogida: con señal plantada aparece sola, con
      ruido se anula sola (James-Stein).
   4. La demo: el script reproduce la medición de la auditoría.
   5. La pantalla: la ficha de forma del Simulador es contexto, no proyección.

     node test-medir-simulador.js
   ===================================================================== */
'use strict';
const fs = require('fs');
const vm = require('vm');
global.SGADD = require('./js/sgadd-core.js');
const F4 = require('./js/sgadd-4factores.js');
const FO = require('./js/sgadd-forma.js');
const M = require('./medir-simulador.js');

let ok = 0, mal = 0;
const titulo = (t) => console.log('\n' + t);
function check(nombre, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}
const cerca = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol);

/* Un generador determinista (mulberry32) y una normal. */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());

/* ===================================================================== */
titulo('1 · la recencia parametrizable no cambia el default');
{
  const P = F4.pesoTemporalPartido;
  check('10 partidos: el más viejo 0,8 y el más nuevo 1,2 × 1,5', cerca(P(0, 10), 0.8) && cerca(P(9, 10), 1.8));
  check('el 5° desde el final entra en el refuerzo, el 6° no', cerca(P(5, 10), (0.8 + 0.4 * 5 / 9) * 1.5) && cerca(P(4, 10), 0.8 + 0.4 * 4 / 9));
  check('con 5 o menos partidos no hay refuerzo', cerca(P(4, 5), 1.2));
  check('sin `recencia` y con {} da lo mismo', [0, 3, 7, 9].every(i => P(i, 10) === P(i, 10, {}) && P(i, 10) === P(i, 10, null)));
  check('plano: todos pesan 1', [0, 4, 9].every(i => cerca(P(i, 10, { min: 1, max: 1, refuerzo: 1 }), 1)));
  check('sin refuerzo: la rampa sola', cerca(P(9, 10, { refuerzo: 1 }), 1.2));
  check('refuerzo ×2,5', cerca(P(9, 10, { refuerzo: 2.5 }), 3));
  check('un solo partido pesa 1 con cualquier variante', P(0, 1, { min: 2, max: 3, refuerzo: 9 }) === 1);
  check('VENTANA_RECIENTE y REFUERZO_RECIENTE siguen en 5 y 1,5', F4.VENTANA_RECIENTE === 5 && F4.REFUERZO_RECIENTE === 1.5);
}

/* ===================================================================== */
titulo('2 · las piezas puras de la medición');
{
  const e = M.errores([{ real: 10, pred: 4 }, { real: -6, pred: 2 }, { real: 3, pred: 5 }]);
  check('MAE, RMSE y sesgo exactos', cerca(e.mae, 16 / 3) && cerca(e.rmse, Math.sqrt(104 / 3)) && cerca(e.sesgo, -4 / 3), e);
  check('acierto del ganador: 2 de 3', cerca(e.acierto, 2 / 3));
  check('una lista vacía no rompe', M.errores([]).n === 0);
  check('Pearson exacto: recta perfecta = 1, inversa = −1, con <3 puntos null',
    cerca(M.pearson([1, 2, 3, 4], [2, 4, 6, 8]), 1) && cerca(M.pearson([1, 2, 3], [3, 2, 1]), -1) && M.pearson([1, 2], [1, 2]) === null);
  const C = M.calibracion([
    { real: 5, pred: 0.1, sigma: 10 },          // dentro, favorito ~50 %
    { real: 30, pred: 0, sigma: 10 },           // fuera (|30| > 12,8)
    { real: -4, pred: 6, sigma: 10 },           // dentro; el favorito (local, ~73 %) perdió
    { real: 20, pred: 12, sigma: 10 },          // dentro; favorito ~88 % ganó
  ]);
  check('cobertura P10–P90: 3 de 4 dentro de ±1,2816σ', cerca(C.cobertura, 0.75), C.cobertura);
  check('bandas: el 73 % cae en 70–80 y perdió, el 88 % en 80–100 y ganó',
    C.bandas[2].n === 1 && C.bandas[2].gano === 0 && cerca(C.bandas[2].dijo, F4.probabilidadLocal(6, 10)) && C.bandas[3].n === 1 && C.bandas[3].gano === 1, C.bandas);
  check('Brier entre 0 y 1', C.brier > 0 && C.brier < 1);
  check('Z90 es el cuantil 90 de la normal', cerca(F4.probabilidadLocal(M.Z90, 1), 0.9, 1e-6));
  check('el ee de cada banda es el binomial de lo que DIJO (no da 0 con 1 de 1)', C.bandas[3].n === 1 && C.bandas[3].ee > 0.2, C.bandas[3]);

  /* ¿Recalibrar? Dos ligas sintéticas donde la de hoy está MAL a propósito. */
  check('cuantil conformal: el (n+1)·p-ésimo', M.cuantil([1, 2, 3, 4, 5, 6, 7, 8, 9], 0.8) === 8 && M.cuantil([5], 0.8) === 5);
  const pl0 = M.ajustarPlatt([], 20);
  check('Platt sin partidos devuelve el previo (a 0, c 1,702): la normal de hoy', cerca(pl0.a, 0) && cerca(pl0.c, 1.702));
  const r = rng(7), filasAncho = [], filasConf = [];
  for (let i = 0; i < 300; i++) {
    const pred = 8 * normal(r);
    /* σ declarado 6 con dispersión real 12: el rango de hoy se queda corto. */
    filasAncho.push({ fecha: i + 1, pred: pred, real: pred + 12 * normal(r), sigma: 6 });
    /* el % se cree el doble de seguro: margen real = la mitad del proyectado. */
    filasConf.push({ fecha: i + 1, pred: pred, real: pred / 2 + 3 * normal(r), sigma: 3 });
  }
  const VA = M.variantesCalibracion(filasAncho);
  const rg = (V, id) => V.rango.find(x => x.id === id);
  check('σ corto: el conformal se acerca al 80 % y le gana a la de hoy fuera del ruido',
    rg(VA, 'hoy').cobertura < 0.55 && Math.abs(rg(VA, 'conformal').cobertura - 0.8) < 0.08 && rg(VA, 'conformal').contraHoy.t < -2,
    { hoy: rg(VA, 'hoy').cobertura, conf: rg(VA, 'conformal').cobertura, t: rg(VA, 'conformal').contraHoy.t });
  const VC = M.variantesCalibracion(filasConf);
  const pp = VC.probabilidad.find(x => x.id === 'platt');
  check('% que confía de más: Platt baja el log loss fuera del ruido y achica la pendiente', pp.contraHoy.t < -2 && pp.platt.c < 1.702, pp);
  check('sin fechas ni σ no rompe', M.variantesCalibracion([{ real: 1, pred: 1 }]).probabilidad.length === 0);
}

/* ===================================================================== */
/* Una liga de forma sintética: 10 equipos, cada noche juegan todos; el
   desvío real − proyectado = (formaL − formaV)·señal + ruido, con la forma
   de cada equipo como un paseo aleatorio lento. Se arma el objeto que
   devuelve SGADD_FORMA.deLiga (solo lo que lee la medición). */
function ligaSintetica(senal, seed) {
  const r = rng(seed), N = 10, NOCHES = 30, DIA = 86400000;
  const forma = Array.from({ length: N }, () => 0);
  const porEquipo = new Map(Array.from({ length: N }, (_, i) => ['E' + i, { filas: [] }]));
  for (let d = 0; d < NOCHES; d++) {
    forma.forEach((_, i) => { forma[i] = 0.95 * forma[i] + 1.5 * normal(r); });
    const orden = Array.from({ length: N }, (_, i) => i).sort(() => r() - 0.5);
    for (let k = 0; k < N; k += 2) {
      const l = orden[k], v = orden[k + 1];
      const pred = 3 + 4 * normal(r);
      const desvio = senal * (forma[l] - forma[v]) + 4 * normal(r);
      const fecha = Date.UTC(2026, 0, 1) + d * DIA;
      porEquipo.get('E' + l).filas.push({ fecha, rival: 'E' + v, condicion: 'L', real: pred + desvio, proyectado: pred, desvio: desvio, tercio: null });
      porEquipo.get('E' + v).filas.push({ fecha, rival: 'E' + l, condicion: 'V', real: -(pred + desvio), proyectado: -pred, desvio: -desvio, tercio: null });
    }
  }
  return { porEquipo: porEquipo };
}

titulo('3 · la corrección por forma: aparece con señal y se anula sola sin ella');
{
  const conSenal = M.correccionForma(ligaSintetica(1, 7));
  check('150 partidos, con forma desde el 5° de cada equipo', conSenal.n === 150 && conSenal.conForma > 100, { n: conSenal.n, conForma: conSenal.conForma });
  check('con señal: β encogido positivo y significativo', conSenal.betaEncogidoFinal > 0.2 && conSenal.tFinal > 2, { b: conSenal.betaEncogidoFinal, t: conSenal.tFinal });
  check('con señal: corregir baja el error', conSenal.encogido.mae < conSenal.base.mae && conSenal.crudo.mae < conSenal.base.mae, { base: conSenal.base.mae, enc: conSenal.encogido.mae });
  const sinSenal = M.correccionForma(ligaSintetica(0, 7));
  check('sin señal: el β encogido está en cero en la mayoría de los partidos', sinSenal.encogidoEnCero / sinSenal.nCorregidos > 0.5, { cero: sinSenal.encogidoEnCero, de: sinSenal.nCorregidos });
  check('sin señal: el encogido no empeora más que el crudo', Math.abs(sinSenal.encogido.mae - sinSenal.base.mae) <= Math.abs(sinSenal.crudo.mae - sinSenal.base.mae) + 1e-9,
    { base: sinSenal.base.mae, crudo: sinSenal.crudo.mae, enc: sinSenal.encogido.mae });
  const s = M.senalForma([{ clave: 'X', filas: ligaSintetica(1, 7).porEquipo.get('E0').filas }]);
  check('la señal por k devuelve los seis k pedidos', s.porK.map(x => x.k).join() === M.KS.join());
  const ruido = M.senalForma(Array.from(ligaSintetica(0, 3).porEquipo.entries()).map(([clave, r]) => ({ clave, filas: r.filas })));
  const senal = M.senalForma(Array.from(ligaSintetica(1, 3).porEquipo.entries()).map(([clave, r]) => ({ clave, filas: r.filas })));
  check('la autocorrelación detecta la señal plantada (k = 4) y no la inventa sin ella', senal.porK[3].r > 0.15 && Math.abs(ruido.porK[3].r) < 0.15,
    { senal: senal.porK[3].r, ruido: ruido.porK[3].r });
}

/* ===================================================================== */
titulo('4 · la demo: el script reproduce la auditoría');
let IDX = null, R = null;
{
  IDX = M.indiceDeSnapshot(JSON.parse(fs.readFileSync('./demo/datos-demo.json', 'utf8')));
  const firma = (m) => JSON.stringify({ s: m.sigma, h: m.hca, eq: Array.from(m.equipos.entries()).map(([k, e]) => [k, e.ortg, e.drtg]) });
  const antes = firma(F4.modeloDe(IDX));
  const juegosAntes = JSON.stringify(F4.extraerJuegos(IDX));
  R = M.medir(IDX, { variantes: M.VARIANTES.filter(v => v.id === 'actual' || v.id === 'plano') });
  console.log('    (' + (R.ms / 1000).toFixed(1) + ' s)');
  check('17 equipos', R.equipos === 17);
  check('el modelo del Simulador no cambió al medir', antes === firma(F4.modeloDe(IDX)));
  check('ni lo que el índice le da al modelo (los juegos, sin mutar)', juegosAntes === JSON.stringify(F4.extraerJuegos(IDX)));
  const P = R.porPartido, J = R.porJornada;
  check('por partido: MAE 9,13 · RMSE 11,51 · acierto 62,8 % (n 231, piso 40)',
    P.n === 231 && cerca(P.mae, 9.13, 0.005) && cerca(P.rmse, 11.51, 0.005) && cerca(P.acierto, 0.628, 0.0005), { n: P.n, mae: P.mae, rmse: P.rmse, ac: P.acierto });
  check('por jornada: MAE 9,36 · RMSE 11,77 · acierto 60,8 % contra 61,6 % de «siempre el local»',
    J.n === 237 && cerca(J.mae, 9.36, 0.005) && cerca(J.rmse, 11.77, 0.005) && cerca(J.acierto, 0.608, 0.0005) && cerca(J.bases.siempreLocal.acierto, 0.616, 0.0005),
    { n: J.n, mae: J.mae, rmse: J.rmse, ac: J.acierto, loc: J.bases.siempreLocal.acierto });
  check('el modelo le gana en error a la localía media (la previa y la de la temporada)',
    P.mae < P.bases.localiaMedia.mae && J.mae < J.bases.localiaMedia.mae && J.mae < J.bases.localiaTemporada.mae);
  check('la localía de la temporada es ≈ +4,4', cerca(J.bases.localiaTemporada.hca, 4.37, 0.01), J.bases.localiaTemporada.hca);
  check('sin sesgo: |real − proyectado| medio < 0,5 pts', Math.abs(P.sesgo) < 0.5 && Math.abs(J.sesgo) < 0.5);
  const C = R.calibracion;
  check('cobertura P10–P90 entre 80 y 90 % (el rango no es optimista)', C.cobertura >= 0.8 && C.cobertura <= 0.9, C.cobertura);
  check('la banda 60–70 % del favorito es la más poblada', C.bandas[1].n === Math.max.apply(null, C.bandas.map(b => b.n)));
  const F = R.forma;
  check('la forma no predice el desvío siguiente: |r| < 0,1 para todo k', F.porK.every(k => Math.abs(k.r) < 0.1), F.porK.map(k => +k.r.toFixed(3)));
  check('la volatilidad previa tampoco predice el tamaño del error: |r| < 0,1', Math.abs(F.volatilidad.r) < 0.1, F.volatilidad.r);
  check('tercios del rival: alto −0,62 · medio −0,12 · bajo +1,03',
    cerca(F.tercios.alto.media, -0.62, 0.005) && cerca(F.tercios.medio.media, -0.12, 0.005) && cerca(F.tercios.bajo.media, 1.03, 0.005),
    { a: F.tercios.alto.media, m: F.tercios.medio.media, b: F.tercios.bajo.media });
  const K = R.correccionForma;
  check('corregir por forma con β crudo empeora (≈ 9,43)', K.crudo.mae > K.base.mae && cerca(K.crudo.mae, 9.43, 0.01), K.crudo.mae);
  check('con β encogido queda en la base (≤ 0,02 pts): no hay señal que sumar', Math.abs(K.encogido.mae - K.base.mae) <= 0.02 && K.encogidoEnCero / K.nCorregidos > 0.9,
    { base: K.base.mae, enc: K.encogido.mae, cero: K.encogidoEnCero, de: K.nCorregidos });
  const rec = (id) => R.recencia.find(v => v.id === id);
  check('recencia: la de hoy 9,13, plano 9,10 (la diferencia es ruido: 0,03 pts)',
    cerca(rec('actual').mae, 9.13, 0.005) && cerca(rec('plano').mae, 9.10, 0.005), R.recencia.map(v => [v.id, v.mae]));
  check('la variante «actual» es el mismo backtest que el por partido', rec('actual').mae === P.mae);
  const ch = rec('plano').contraHoy;
  check('plano contra la de hoy, pareado: −0,035 ± 0,028, t ≈ −1,2 → ruido',
    ch && ch.n === 231 && cerca(ch.dMae, -0.035, 0.001) && cerca(ch.ee, 0.028, 0.001) && Math.abs(ch.t) < 2 && !rec('actual').contraHoy, ch);
  const txt = M.informe(R);
  check('el informe marca la diferencia como ruido', /contra la de hoy −0,035 ± 0,028 \(t −1,2\d, ruido\)/.test(txt) || /contra la de hoy -0,035 ± 0,028 \(t -1,2\d, ruido\)/.test(txt), txt.split('\n').filter(l => /plano/.test(l)));
  check('el informe trae las cinco secciones', ['1 · Error', '2 · Incertidumbre', '3 · ¿La forma', '4 · Corregir por forma', '5 · Recencia'].every(s => txt.indexOf(s) !== -1));
  /* Recalibrar en la demo (= Jujuy 2025-26): ninguna variante le gana a la
     de hoy. Si un día alguna lo hace fuera del ruido, este check avisa que
     hay algo para implementar. */
  const V = R.variantesCalibracion;
  const vp = (id) => V.probabilidad.find(x => x.id === id), vr = (id) => V.rango.find(x => x.id === id);
  check('el 64 % → 57 % de la banda 60–70 está dentro del ruido (1,5 ee)',
    C.bandas[1].n === 105 && cerca(C.bandas[1].dijo, 0.64, 0.005) && cerca(C.bandas[1].gano, 0.57, 0.005) && Math.abs(C.bandas[1].gano - C.bandas[1].dijo) < 2 * C.bandas[1].ee, C.bandas[1]);
  check('Platt con los previos EMPEORA el %: log loss +0,0031, t +2,10',
    cerca(vp('platt').contraHoy.d, 0.0031, 0.0001) && cerca(vp('platt').contraHoy.t, 2.10, 0.01), vp('platt').contraHoy);
  check('el rango conformal: −0,10 ± 0,18 de puntaje, t −0,54 → ruido',
    cerca(vr('conformal').contraHoy.d, -0.10, 0.005) && Math.abs(vr('conformal').contraHoy.t) < 2, vr('conformal').contraHoy);
  check('el rango por RMSE previo empeora (t > 2)', vr('rms').contraHoy.t > 2, vr('rms').contraHoy);
  check('el informe dice «¿Recalibrar?» con las dos familias', /¿Recalibrar\?/.test(txt) && /% · Platt/.test(txt) && /rango · cuantil 80/.test(txt));
  check('el backtest expone el σ del modelo de cada día', F4.backtest(F4.extraerJuegos(IDX), { minPrevios: 250 }).filas.every(f => f.sigma > 5 && f.sigma < 20 && f.fecha > 0 && IDX.get(f.local) && IDX.get(f.visitante) && f.local !== f.visitante));
}

/* ===================================================================== */
titulo('4 bis · un libro real (--libro), sin red: dependencias inyectadas');
{
  const pd = M.pareada([{ id: 'a', real: 10, pred: 5 }, { id: 'b', real: 0, pred: 4 }, { id: 'c', real: -3, pred: 1 }, { id: 'x', real: 1, pred: 1 }],
    [{ id: 'a', real: 10, pred: 7 }, { id: 'b', real: 0, pred: 4 }, { id: 'c', real: -3, pred: -1 }]);
  check('pareada: solo los partidos de los dos, media y t exactos', pd.n === 3 && cerca(pd.dMae, -4 / 3) && cerca(pd.t, (-4 / 3) / (Math.sqrt(4 / 3) / Math.sqrt(3))), pd);
  check('pareada con menos de 3 partidos: sin t', M.pareada([{ id: 'a', real: 1, pred: 0 }], [{ id: 'a', real: 1, pred: 1 }]).t === null);
  check('--libro club/categoria', JSON.stringify(M.libroDeArgs(['--rapido', '--libro', 'jujuy/jujuy-primera'])) === JSON.stringify({ club: 'jujuy', categoria: 'jujuy-primera' }));
  check('sin --libro: null', M.libroDeArgs(['--rapido']) === null);
  let tiro = null; try { M.libroDeArgs(['--libro', 'jujuy']); } catch (e) { tiro = e.message; }
  check('--libro mal escrito lo dice', /club\/categoria/.test(tiro || ''), tiro);

  /* El libro: las hojas de la demo en forma de matriz, como las devuelve la API. */
  const DEMO = JSON.parse(fs.readFileSync('./demo/datos-demo.json', 'utf8'));
  const pedidos = [];
  const deps = {
    cargarCatalogo: async () => ({ clubes: 'catalogo' }),
    resolver: (cat, club, categoria) => { pedidos.push([cat.clubes, club, categoria]); return club === 'jujuy' ? { sheetId: 'ID-SECRETO' } : null; },
    obtenerLibro: async (id) => { pedidos.push(['libro', id]); return { hojas: Object.fromEntries(Object.entries(DEMO.hojas).map(([h, v]) => [h, [v.cols].concat(v.filas)])) }; },
    matrizAFilas: require('./js/sgadd-data.js').matrizAFilas,
  };
  (async () => {
    const idx = await M.indiceDeLibro('jujuy', 'jujuy-primera', deps);
    check('resuelve por el catálogo y baja el libro por su sheetId', JSON.stringify(pedidos) === JSON.stringify([['catalogo', 'jujuy', 'jujuy-primera'], ['libro', 'ID-SECRETO']]));
    check('arma el mismo índice que el snapshot (17 equipos, mismos partidos)', idx.lista().length === 17
      && F4.extraerJuegos(idx).length === F4.extraerJuegos(IDX).length);
    let msg = null; try { await M.indiceDeLibro('otro', 'x', deps); } catch (e) { msg = e.message; }
    check('sin libro en el catálogo lo dice, sin mostrar ningún sheetId', /no tiene libro para otro\/x/.test(msg || '') && !/ID-SECRETO/.test(msg || ''), msg);
    const src = fs.readFileSync('./medir-simulador.js', 'utf8');
    check('solo lectura: el script no escribe planillas, KV ni Drive', !/cargarParaEscribir|escribir\w*\(|guardar\w*\(|\.set\(\s*['"]|drive/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    fin();
  })().catch((e) => { check('indiceDeLibro no lanza', false, e.message); fin(); });
}

function fin() {
/* ===================================================================== */
titulo('5 · la pantalla: la forma en el Simulador es contexto');
{
  const src = fs.readFileSync('./js/sgadd-4factores.js', 'utf8');
  const motor = src.slice(0, src.indexOf('const SIMULADOR'));
  const usaForma = ['SGADD_FORMA', 'equiposFormaLiga', 'deLiga('].filter(t => motor.indexOf(t) !== -1);
  check('el motor no conoce a SGADD_FORMA: la forma no entra en la proyección', usaForma.length === 0, usaForma);
  check('simuladorResultado pinta la ficha de forma después del Monte Carlo', /\$\{fichaMonteCarlo\}\s*\$\{simuladorFormaFicha\(idx, r\.claveLocal, r\.claveVisitante\)\}/.test(src));
  check('Equipos repinta SOLO la ficha del Simulador al terminar el cálculo diferido',
    /simuladorFormaRefrescar === 'function' && document\.getElementById\('simuladorRoot'\)\) simuladorFormaRefrescar\(\)/.test(fs.readFileSync('./js/sgadd-equipos.js', 'utf8')));

  const liga = FO.deLiga(IDX);
  let llamadas = 0;
  const ctx = { SGADD: global.SGADD, SGADD_FORMA: FO, console, module: undefined,
    escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), escapeAttr: (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'),
    equiposFormaLiga: () => { llamadas++; return liga; }, equiposFormaAusente: () => 'Calculando la forma…', equiposFormaFecha: (ms) => new Date(ms).toISOString().slice(0, 10) };
  vm.createContext(ctx);
  vm.runInContext(src + '\n;this.ficha = simuladorFormaFicha; this.NOTA = SIMULADOR_FORMA_NOTA;', ctx);
  const eqs = IDX.lista().map(e => e.clave);
  const html = ctx.ficha(IDX, eqs[0], eqs[1]);
  check('una línea de forma por equipo, la misma de Equipos (cabeceraHtml)', (html.match(/data-forma-cabecera/g) || []).length === 2
    && html.indexOf(FO.cabeceraHtml(liga.porEquipo.get(eqs[0]), liga, ctx.equiposFormaFecha)) !== -1);
  check('con los dos nombres', html.indexOf(IDX.get(eqs[0]).nombre) !== -1 && html.indexOf(IDX.get(eqs[1]).nombre) !== -1);
  check('dice que no mueve la proyección y por qué (la medición)', /No mueve la proyección/.test(html) && /no en esta liga/.test(html) && /9,36 → 9,37/.test(html));
  check('la nota cita los números que mide el script', ctx.NOTA.indexOf(String(R.porJornada.n)) !== -1
    && ctx.NOTA.indexOf(R.porJornada.mae.toFixed(2).replace('.', ',')) !== -1 && ctx.NOTA.indexOf(R.correccionForma.encogido.mae.toFixed(2).replace('.', ',')) !== -1);
  check('el nodo que se refresca lleva los dos equipos', html.indexOf('data-sim-forma="' + eqs[0] + '|' + eqs[1] + '"') !== -1);
  ctx.equiposFormaLiga = () => null;
  const calc = ctx.ficha(IDX, eqs[0], eqs[1]);
  check('mientras se calcula: «calculando» en los dos lados, sin romper', (calc.match(/Calculando la forma/g) || []).length === 2);
  ctx.equiposFormaLiga = () => liga;
  check('un equipo sin partidos en la temporada lo dice', /Sin proyección \(el equipo no tiene partidos/.test(ctx.ficha(IDX, eqs[0], 'NO EXISTE')));
  check('una clave con comillas no rompe el atributo del nodo que se refresca', ctx.ficha(IDX, eqs[0], 'A"B').indexOf('data-sim-forma="' + eqs[0] + '|A&quot;B"') !== -1);
  delete ctx.equiposFormaLiga;
  check('sin la sección Equipos no deja ni el nodo', ctx.ficha(IDX, eqs[0], eqs[1]) === '');
  check('pidió la forma (dispara el cálculo diferido)', llamadas > 0);

  const html2 = fs.readFileSync('./index.html', 'utf8');
  const v = (html2.match(/sgadd-4factores\.js\?v=(\d+)/) || [])[1];
  check('index.html sube el ?v= (411 o más) y lo comparte con sgadd-equipos', Number(v) >= 411 && new RegExp('sgadd-equipos\\.js\\?v=' + v + '"').test(html2), v);
  check('la copia del servidor está al día', fs.readFileSync('./server/lib/compartido/sgadd-4factores.js', 'utf8').indexOf(src) !== -1);
}

  console.log('\n' + ok + ' ok · ' + mal + ' mal');
  if (mal) process.exitCode = 1;
}
