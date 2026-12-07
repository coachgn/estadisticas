/* =====================================================================
   medir-simulador.js · la auditoría del Simulador, reutilizable

   PURO sobre un índice: no escribe nada, no toca el modelo que usa la app
   (cada ajuste va sobre copias). La regla del Simulador es que nada entra
   si no mejora la predicción, su honestidad o su lectura: este script es
   la vara. Se corre ANTES y DESPUÉS de cada cambio y se comparan números.

     node medir-simulador.js                 la demo (17 equipos, 272 partidos)
     node medir-simulador.js libro.json      un snapshot como el de la demo
                                             (o las hojas ya armadas)
     node medir-simulador.js --libro jujuy/jujuy-primera
                                             un libro REAL del catálogo (solo lectura;
                                             necesita las credenciales de server/.env)
     node medir-simulador.js --rapido        sin las variantes de recencia
     node medir-simulador.js --json          el resultado crudo

   Desde código: `require('./medir-simulador.js').medir(idx, opciones)`.

   Qué mide:
     1. Backtest por partido (`SGADD_4F.backtest`) y walk-forward por jornada
        (`SGADD_FORMA.deLiga`): MAE, RMSE, sesgo y acierto del ganador contra
        dos bases tontas, «siempre gana el local» y «el local por la localía
        media» (la de los partidos ANTERIORES; la de toda la temporada se
        informa aparte porque mira el futuro).
     2. Cobertura del rango P10–P90 con el σ que declaraba el modelo de ESE
        día, y la calibración de la probabilidad por bandas del favorito.
     3. La señal de forma: ¿la media de los últimos k desvíos predice el
        desvío siguiente? ¿La volatilidad previa predice el tamaño del error?
        ¿El desvío depende del tercio del rival?
     4. Corregir por forma walk-forward: margen + β·(formaL − formaV), con β
        estimado SOLO con partidos anteriores, crudo y encogido.
     5. Variantes de la recencia del modelo (rampa y refuerzo de los últimos 5).
   ===================================================================== */
'use strict';

const SGADD_MEDIR = (function () {
  const nodo = typeof module !== 'undefined' && module.exports;
  if (nodo && typeof SGADD === 'undefined') global.SGADD = require('./js/sgadd-core.js');
  const F4 = (typeof SGADD_4F !== 'undefined') ? SGADD_4F : require('./js/sgadd-4factores.js');
  const FO = (typeof SGADD_FORMA !== 'undefined') ? SGADD_FORMA : require('./js/sgadd-forma.js');

  const Z90 = 1.2815515655446004;   // P10–P90 de una normal: ±1,2816σ
  const KS = [1, 2, 3, 4, 6, 8];
  const MIN_PARES_BETA = 20;        // partidos previos con forma para estimar β
  const BANDAS = [[50, 60], [60, 70], [70, 80], [80, 101]];
  /* Las variantes de recencia que se comparan (ver pesoTemporalPartido). */
  const VARIANTES = [
    { id: 'actual', texto: 'rampa 0,8→1,2 + ×1,5 a los últimos 5 (la de hoy)', recencia: null },
    { id: 'sin-refuerzo', texto: 'rampa 0,8→1,2 sin refuerzo', recencia: { refuerzo: 1 } },
    { id: 'plano', texto: 'plano (todos los partidos pesan igual)', recencia: { min: 1, max: 1, refuerzo: 1 } },
    { id: 'refuerzo-2.5', texto: 'rampa 0,8→1,2 + ×2,5 a los últimos 5', recencia: { refuerzo: 2.5 } },
  ];

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const media = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

  function pearson(x, y) {
    const n = x.length;
    if (n < 3) return null;
    const mx = media(x), my = media(y);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  function pendiente(x, y) {
    const mx = media(x), my = media(y);
    let sxy = 0, sxx = 0;
    for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); }
    return sxx > 0 ? sxy / sxx : null;
  }

  /** MAE, RMSE, sesgo (real − proyectado: + = el modelo se quedó corto con
      el local) y acierto del ganador de una lista { real, pred }. */
  function errores(filas) {
    if (!filas.length) return { n: 0 };
    const e = filas.map(f => f.real - f.pred);
    const conGanador = filas.filter(f => f.real !== 0 && f.pred !== 0);
    return { n: filas.length, mae: media(e.map(Math.abs)), rmse: Math.sqrt(media(e.map(x => x * x))), sesgo: media(e),
      acierto: conGanador.length ? media(conGanador.map(f => ((f.real > 0) === (f.pred > 0) ? 1 : 0))) : null };
  }

  /** Las dos bases tontas sobre los MISMOS partidos. `historial` = todos los
      partidos de la liga { fecha, real } desde el local. */
  function bases(filas, historial) {
    const local = errores(filas.map(f => ({ real: f.real, pred: 1 })));
    const wf = filas.map((f) => {
      const prev = historial.filter(h => esNum(h.fecha) && h.fecha < f.fecha);
      return { real: f.real, pred: prev.length ? media(prev.map(h => h.real)) : 0 };
    });
    const hcaTemporada = media(historial.map(h => h.real));
    return {
      siempreLocal: { acierto: local.acierto, mae: null },
      localiaMedia: errores(wf),
      localiaTemporada: Object.assign(errores(filas.map(f => ({ real: f.real, pred: hcaTemporada }))), { hca: hcaTemporada }),
    };
  }

  /** Cobertura P10–P90 y calibración por bandas del favorito. */
  function calibracion(filas) {
    const con = filas.filter(f => esNum(f.sigma) && f.sigma > 0);
    if (!con.length) return { n: 0 };
    const dentro = con.filter(f => Math.abs(f.real - f.pred) <= Z90 * f.sigma).length;
    const porBanda = BANDAS.map(([a, b]) => ({ desde: a, hasta: Math.min(b, 100), n: 0, dijo: [], gano: [] }));
    let brier = 0, nb = 0;
    con.forEach((f) => {
      if (f.real === 0) return;
      const p = F4.probabilidadLocal(f.pred, f.sigma);
      brier += (p - (f.real > 0 ? 1 : 0)) * (p - (f.real > 0 ? 1 : 0)); nb++;
      const pf = Math.max(p, 1 - p), favLocal = p >= 0.5;
      const ganoFav = favLocal ? f.real > 0 : f.real < 0;
      const banda = porBanda.find(x => 100 * pf >= x.desde && 100 * pf < (x.hasta === 100 ? 101 : x.hasta));
      if (!banda) return;
      banda.n++; banda.dijo.push(pf); banda.gano.push(ganoFav ? 1 : 0);
    });
    return {
      n: con.length, cobertura: dentro / con.length, sigmaMedio: media(con.map(f => f.sigma)),
      brier: nb ? brier / nb : null,
      /* `ee`: el error estándar binomial de lo que ganaría la banda SI el
         modelo estuviera calibrado (con lo que dijo, no con lo que ganó:
         con n 2 y 2 de 2 el ee observado da 0 y todo parece «fuera»), para
         no leer ruido como descalibración: 64 % → 57 % con n 105 es 1,5 ee. */
      bandas: porBanda.map(x => { const d = x.n ? media(x.dijo) : null;
        return { desde: x.desde, hasta: x.hasta, n: x.n, dijo: d, gano: x.n ? media(x.gano) : null, ee: x.n ? Math.sqrt(d * (1 - d) / x.n) : null }; }),
    };
  }

  /** Media, error estándar y t de una lista de diferencias pareadas. */
  function mediaT(d) {
    if (d.length < 3) return { n: d.length, d: null, ee: null, t: null };
    const m = media(d);
    const sd = Math.sqrt(d.reduce((s, x) => s + (x - m) * (x - m), 0) / (d.length - 1));
    const ee = sd / Math.sqrt(d.length);
    return { n: d.length, d: m, ee: ee, t: ee > 0 ? m / ee : null };
  }

  function cuantil(a, p) {
    const s = a.slice().sort((x, y) => x - y);
    const k = Math.ceil(p * (s.length + 1)) - 1;   // el del conformal: (n+1)·p
    return s[Math.min(s.length - 1, Math.max(0, k))];
  }

  /** Platt sobre z = pred/σ con un previo (a = 0, c = 1,702: la normal de
      hoy en escala logística) de peso `lam`. Newton, pocos pasos. */
  function ajustarPlatt(filas, lam) {
    const c0 = 1.702;
    let a = 0, c = c0;
    for (let it = 0; it < 50; it++) {
      let ga = -lam * a, gc = -lam * (c - c0), haa = lam, hcc = lam, hac = 0;
      filas.forEach((g) => {
        const z = g.pred / g.sigma, y = g.real > 0 ? 1 : 0;
        const p = 1 / (1 + Math.exp(-(a + c * z))), w = p * (1 - p);
        ga += y - p; gc += (y - p) * z; haa += w; hcc += w * z * z; hac += w * z;
      });
      const det = haa * hcc - hac * hac;
      if (!(det > 0)) break;
      const da = (hcc * ga - hac * gc) / det, dc = (haa * gc - hac * ga) / det;
      a += da; c += dc;
      if (Math.abs(da) + Math.abs(dc) < 1e-9) break;
    }
    return { a: a, c: c };
  }

  /**
   * ¿CONVIENE RECALIBRAR EL % O EL RANGO? Cada variante se arma, para cada
   * partido, SOLO con los partidos anteriores del backtest (sin mirar el
   * futuro), y se compara contra la de hoy partido a partido:
   *  · el %: log loss (lo que castiga confiar de más) contra Platt;
   *  · el rango P10–P90: puntaje de intervalo de Winkler (ancho + 10 × lo que
   *    queda afuera; premia cubrir sin inflar) contra el cuantil 80 de los
   *    |errores| previos (conformal) y contra el RMSE previo, los dos
   *    mezclados con el 1,28σ del modelo con N0 partidos de peso.
   * Negativo = la variante mejora. Con |t| < 2 es ruido.
   */
  const N0_CAL = 30, LAMBDA_PLATT = 20, ALFA_RANGO = 0.2;
  function variantesCalibracion(filasEnt) {
    const filas = filasEnt.filter(f => esNum(f.sigma) && f.sigma > 0 && esNum(f.fecha)).slice().sort((a, b) => a.fecha - b.fecha);
    if (filas.length < 3) return { n: filas.length, probabilidad: [], rango: [] };
    const recorte = (p) => Math.min(Math.max(p, 1e-4), 1 - 1e-4);
    const ll = (p, y) => -(y * Math.log(recorte(p)) + (1 - y) * Math.log(1 - recorte(p)));
    const prob = { hoy: [], platt: [] }, br = { hoy: [], platt: [] };
    const rangos = { hoy: [], conformal: [], rms: [] }, dentro = { hoy: 0, conformal: 0, rms: 0 }, anchos = { hoy: [], conformal: [], rms: [] };
    let ultimoPlatt = null;
    filas.forEach((f) => {
      const prev = filas.filter(g => g.fecha < f.fecha);
      const e = Math.abs(f.real - f.pred);
      const w0 = Z90 * f.sigma, n = prev.length;
      const w = {
        hoy: w0,
        conformal: n ? (n * cuantil(prev.map(g => Math.abs(g.real - g.pred)), 0.8) + N0_CAL * w0) / (n + N0_CAL) : w0,
        rms: Z90 * Math.sqrt((prev.reduce((s, g) => s + (g.real - g.pred) * (g.real - g.pred), 0) + N0_CAL * f.sigma * f.sigma) / (n + N0_CAL)),
      };
      Object.keys(w).forEach((k) => {
        rangos[k].push(2 * w[k] + (2 / ALFA_RANGO) * Math.max(0, e - w[k]));
        if (e <= w[k]) dentro[k]++;
        anchos[k].push(w[k]);
      });
      if (f.real === 0) return;
      const y = f.real > 0 ? 1 : 0;
      const pHoy = F4.probabilidadLocal(f.pred, f.sigma);
      const pl = ajustarPlatt(prev.filter(g => g.real !== 0), LAMBDA_PLATT);
      ultimoPlatt = pl;
      const pPl = 1 / (1 + Math.exp(-(pl.a + pl.c * f.pred / f.sigma)));
      prob.hoy.push(ll(pHoy, y)); prob.platt.push(ll(pPl, y));
      br.hoy.push((pHoy - y) * (pHoy - y)); br.platt.push((pPl - y) * (pPl - y));
    });
    const textos = { hoy: 'el de hoy', platt: 'Platt con los partidos previos', conformal: 'cuantil 80 de los |errores| previos (conformal)', rms: 'RMSE de los errores previos' };
    return {
      n: filas.length, n0: N0_CAL,
      probabilidad: Object.keys(prob).map(k => Object.assign({ id: k, texto: textos[k], logloss: media(prob[k]), brier: media(br[k]) },
        k === 'hoy' ? {} : { contraHoy: mediaT(prob[k].map((x, i) => x - prob.hoy[i])) }, k === 'platt' && ultimoPlatt ? { platt: ultimoPlatt } : {})),
      rango: Object.keys(rangos).map(k => Object.assign({ id: k, texto: textos[k], cobertura: dentro[k] / filas.length, ancho: media(anchos[k]), puntaje: media(rangos[k]) },
        k === 'hoy' ? {} : { contraHoy: mediaT(rangos[k].map((x, i) => x - rangos.hoy[i])) })),
    };
  }

  /** ¿La variante le gana a la de hoy por más que el ruido? Diferencia
      PAREADA partido a partido de |error| (variante − hoy): media, su error
      estándar y t. Negativo = la variante erra menos. Con |t| < 2 es ruido. */
  function pareada(filasHoy, filasVar) {
    const porId = new Map(filasVar.map(f => [f.id, f]));
    const d = filasHoy.filter(f => porId.has(f.id)).map(f => Math.abs(f.real - porId.get(f.id).pred) - Math.abs(f.real - f.pred));
    if (d.length < 3) return { n: d.length, dMae: null, ee: null, t: null };
    const m = media(d);
    const sd = Math.sqrt(d.reduce((s, x) => s + (x - m) * (x - m), 0) / (d.length - 1));
    const ee = sd / Math.sqrt(d.length);
    return { n: d.length, dMae: m, ee: ee, t: ee > 0 ? m / ee : null };
  }

  /** Las filas de cada equipo con desvío, en orden. */
  function seriesDeForma(liga) {
    const series = [];
    liga.porEquipo.forEach((r, clave) => {
      const filas = r.filas.filter(f => esNum(f.desvio) && esNum(f.fecha)).slice().sort((a, b) => a.fecha - b.fecha);
      series.push({ clave: clave, filas: filas });
    });
    return series;
  }

  /** ¿La forma predice el desvío siguiente? Pares (media de los k previos,
      desvío siguiente), juntando todos los equipos. */
  function senalForma(series) {
    const porK = KS.map((k) => {
      const x = [], y = [];
      series.forEach(s => s.filas.forEach((f, i) => {
        if (i < k) return;
        x.push(media(s.filas.slice(i - k, i).map(g => g.desvio))); y.push(f.desvio);
      }));
      return { k: k, n: x.length, r: pearson(x, y), pendiente: x.length >= 3 ? pendiente(x, y) : null };
    });
    const vx = [], vy = [];
    const V = FO.VENTANA || 4;
    series.forEach(s => s.filas.forEach((f, i) => {
      if (i < V) return;
      vx.push(media(s.filas.slice(i - V, i).map(g => Math.abs(g.desvio)))); vy.push(Math.abs(f.desvio));
    }));
    const tercios = {};
    ['alto', 'medio', 'bajo'].forEach((t) => {
      const d = [];
      series.forEach(s => s.filas.forEach((f) => { const tt = f.tercio; if (tt && tt.valor === t) d.push(f.desvio); }));
      tercios[t] = { n: d.length, media: media(d) };
    });
    return { porK: porK, volatilidad: { ventana: V, n: vx.length, r: pearson(vx, vy) }, tercios: tercios };
  }

  /**
   * Corregir por forma, sin mirar el futuro. Para cada partido (desde el
   * local): x = formaL − formaV con los últimos `ventana` desvíos de cada uno
   * ANTERIORES a la fecha; e = real − proyectado. β = Σxe/Σx² con los partidos
   * de fechas anteriores (sin intercepto: el sesgo es otra cosa). Encogido:
   * β·max(0, 1 − 1/t²), t = β/ee(β): encogimiento de parte positiva (al
   * estilo James-Stein, que con UN coeficiente no domina: es una heurística).
   * Sin señal (|t| ≤ 1) la corrección vale 0 sola, sin una constante escrita
   * a mano. OJO: ee(β) supone errores independientes y las ventanas de forma
   * se solapan, así que t sale algo optimista: el encogido es una cota floja.
   */
  function correccionForma(liga, ventana) {
    const V = ventana || FO.VENTANA || 4;
    const series = new Map(seriesDeForma(liga).map(s => [s.clave, s.filas]));
    const formaAntes = (clave, fecha) => {
      const fs = (series.get(clave) || []).filter(f => f.fecha < fecha);
      return fs.length >= V ? media(fs.slice(-V).map(f => f.desvio)) : null;
    };
    const partidos = [];
    liga.porEquipo.forEach((r, clave) => r.filas.forEach((f) => {
      if (f.condicion !== 'L' || !esNum(f.real) || !esNum(f.proyectado) || !esNum(f.fecha)) return;
      const fl = formaAntes(clave, f.fecha), fv = formaAntes(f.rival, f.fecha);
      partidos.push({ fecha: f.fecha, real: f.real, pred: f.proyectado, x: (fl !== null && fv !== null) ? fl - fv : null });
    }));
    partidos.sort((a, b) => a.fecha - b.fecha);
    const crudo = [], encogido = [], betas = [];
    partidos.forEach((p) => {
      const prev = partidos.filter(q => q.fecha < p.fecha && q.x !== null);
      let b = 0, bs = 0;
      if (p.x !== null && prev.length >= MIN_PARES_BETA) {
        const sxx = prev.reduce((s, q) => s + q.x * q.x, 0);
        if (sxx > 0) {
          b = prev.reduce((s, q) => s + q.x * (q.real - q.pred), 0) / sxx;
          const s2 = prev.reduce((s, q) => s + Math.pow((q.real - q.pred) - b * q.x, 2), 0) / Math.max(prev.length - 1, 1);
          const t2 = s2 > 0 ? b * b * sxx / s2 : 0;
          bs = b * Math.max(0, 1 - 1 / Math.max(t2, 1e-12));
          betas.push({ beta: b, betaEncogido: bs, t: Math.sqrt(t2) * Math.sign(b) });
        }
      }
      crudo.push({ real: p.real, pred: p.pred + b * (p.x || 0) });
      encogido.push({ real: p.real, pred: p.pred + bs * (p.x || 0) });
    });
    const ult = betas[betas.length - 1] || null;
    return { ventana: V, n: partidos.length, conForma: partidos.filter(p => p.x !== null).length, nCorregidos: betas.length,
      base: errores(partidos), crudo: errores(crudo), encogido: errores(encogido),
      betaFinal: ult ? ult.beta : null, betaEncogidoFinal: ult ? ult.betaEncogido : null, tFinal: ult ? ult.t : null,
      encogidoEnCero: betas.filter(x => x.betaEncogido === 0).length };
  }

  /**
   * `medir(idx, opciones)`:
   *   minPrevios  piso del backtest por partido (default el del motor, 40)
   *   variantes   false → no corre las de recencia; un array → esas
   *   forma       opciones para SGADD_FORMA.deLiga (manuales, puestoAntes…)
   *   ventanaForma  partidos de la forma para la corrección (default 4)
   */
  function medir(idx, opciones) {
    const o = opciones || {};
    const t0 = Date.now();
    const juegos = F4.extraerJuegos(idx);
    const copia = () => juegos.map(g => Object.assign({}, g, { f: g.f }));
    const historial = juegos.filter(g => g.local && esNum(g.fecha)).map(g => ({ fecha: g.fecha, real: g.margen }));

    const bt = F4.backtest(copia(), o.minPrevios ? { minPrevios: o.minPrevios } : undefined);
    const filasBt = (bt.filas || []).map(f => ({ fecha: f.fecha, real: f.real, pred: f.pred, sigma: f.sigma }));

    /* La forma con una firma propia: no pisa ni reusa el caché de la app. */
    const liga = FO.deLiga(idx, Object.assign({ firma: 'medir-simulador:' + t0 }, o.forma || {}));
    const filasJor = [];
    liga.porEquipo.forEach(r => r.filas.forEach((f) => {
      if (f.condicion === 'L' && esNum(f.real) && esNum(f.proyectado)) filasJor.push({ fecha: f.fecha, real: f.real, pred: f.proyectado });
    }));
    const series = seriesDeForma(liga);

    const variantes = o.variantes === false ? [] : (Array.isArray(o.variantes) ? o.variantes : VARIANTES);
    const recencia = variantes.map((v) => {
      const r = v.recencia ? F4.backtest(copia(), Object.assign({ recencia: v.recencia }, o.minPrevios ? { minPrevios: o.minPrevios } : {})) : bt;
      /* El acierto con `errores` (excluye proyección 0), igual que el «Por partido». */
      const e = errores((r.filas || []).map(f => ({ real: f.real, pred: f.pred })));
      return Object.assign({ id: v.id, texto: v.texto, recencia: v.recencia, n: r.n, mae: r.mae, rmse: r.rmse, acierto: e.acierto },
        v.recencia ? { contraHoy: pareada(bt.filas || [], r.filas || []) } : {});
    });

    return {
      equipos: idx.lista().length, partidos: new Set(juegos.map(g => g.id)).size,
      porPartido: Object.assign(errores(filasBt), { minPrevios: o.minPrevios || 40, bases: bases(filasBt, historial) }),
      porJornada: Object.assign(errores(filasJor), { minPrevios: liga.minPrevios, modelos: liga.modelosAjustados, bases: bases(filasJor, historial) }),
      calibracion: calibracion(filasBt),
      variantesCalibracion: variantesCalibracion(filasBt),
      forma: senalForma(series),
      correccionForma: correccionForma(liga, o.ventanaForma),
      recencia: recencia,
      ms: Date.now() - t0,
    };
  }

  /* ---------- el informe en texto ---------- */
  const n2 = (v, d) => (esNum(v) ? v.toFixed(d === undefined ? 2 : d).replace('.', ',') : '—');
  const pc = (v, d) => (esNum(v) ? (100 * v).toFixed(d === undefined ? 1 : d).replace('.', ',') + ' %' : '—');
  const sg = (v, d) => (esNum(v) ? (v >= 0 ? '+' : '') + n2(v, d) : '—');

  function lineaErrores(t, e) {
    return '  ' + t + ': n ' + e.n + ' · MAE ' + n2(e.mae) + ' · RMSE ' + n2(e.rmse) + ' · sesgo ' + sg(e.sesgo) + ' · acierto ' + pc(e.acierto);
  }

  function informe(R) {
    const L = [];
    L.push('MEDICIÓN DEL SIMULADOR · ' + R.equipos + ' equipos, ' + R.partidos + ' partidos (' + n2(R.ms / 1000, 1) + ' s)');
    L.push('');
    L.push('1 · Error de la proyección (fuera de muestra)');
    [['Por partido (backtest, piso ' + R.porPartido.minPrevios + ')', R.porPartido], ['Por jornada (forma, piso ' + R.porJornada.minPrevios + ', ' + R.porJornada.modelos + ' modelos)', R.porJornada]].forEach(([t, e]) => {
      L.push(lineaErrores(t, e));
      L.push('    siempre gana el local: acierto ' + pc(e.bases.siempreLocal.acierto)
        + ' · localía media previa: MAE ' + n2(e.bases.localiaMedia.mae) + ', acierto ' + pc(e.bases.localiaMedia.acierto)
        + ' · localía de la temporada (' + sg(e.bases.localiaTemporada.hca, 1) + ', mira el futuro): MAE ' + n2(e.bases.localiaTemporada.mae));
    });
    L.push('');
    const C = R.calibracion;
    L.push('2 · Incertidumbre');
    L.push('  Cobertura P10–P90 con el σ del modelo de ese día: ' + pc(C.cobertura) + ' (lo honesto es 80 %) · σ medio ' + n2(C.sigmaMedio) + ' · Brier ' + n2(C.brier, 3));
    C.bandas.forEach(b => L.push('    favorito ' + b.desde + '–' + b.hasta + ' %: n ' + b.n + ' · dijo ' + pc(b.dijo, 0) + ' → ganó ' + pc(b.gano, 0)
      + (esNum(b.ee) && b.n ? ' ± ' + n2(100 * b.ee, 0) + (Math.abs(b.gano - b.dijo) < 2 * b.ee ? ' (dentro del ruido)' : ' (fuera del ruido)') : '')));
    const V = R.variantesCalibracion;
    if (V && V.probabilidad.length) {
      const dif = (c, d) => (c && esNum(c.t) ? ' · contra el de hoy ' + sg(c.d, d) + ' ± ' + n2(c.ee, d) + ' (t ' + sg(c.t) + (Math.abs(c.t) < 2 ? ', ruido)' : c.d < 0 ? ', mejora)' : ', empeora)') : '');
      L.push('  ¿Recalibrar? Cada variante con los partidos anteriores solamente (previo de ' + V.n0 + ' partidos):');
      V.probabilidad.forEach(p => L.push('    % · ' + p.texto + ': log loss ' + n2(p.logloss, 4) + ' · Brier ' + n2(p.brier, 4) + dif(p.contraHoy, 4)
        + (p.platt ? ' · último a ' + sg(p.platt.a, 3) + ', c ' + n2(p.platt.c, 3) + ' (sin recalibrar: 0 y 1,702)' : '')));
      V.rango.forEach(r => L.push('    rango · ' + r.texto + ': cobertura ' + pc(r.cobertura) + ' · ± ' + n2(r.ancho) + ' · puntaje ' + n2(r.puntaje) + dif(r.contraHoy, 2)));
    }
    L.push('');
    const F = R.forma;
    L.push('3 · ¿La forma predice el desvío siguiente? (cada partido cuenta desde los dos lados: n ≈ 2 × partidos)');
    F.porK.forEach(k => L.push('    últimos ' + k.k + ': n ' + k.n + ' · r ' + sg(k.r) + ' · pendiente ' + sg(k.pendiente)));
    L.push('  Volatilidad (|desvío| medio de los ' + F.volatilidad.ventana + ' previos) → |desvío| siguiente: r ' + sg(F.volatilidad.r) + ' (n ' + F.volatilidad.n + ')');
    L.push('  Desvío medio por tercio del rival: alto ' + sg(F.tercios.alto.media) + ' (n ' + F.tercios.alto.n + ') · medio ' + sg(F.tercios.medio.media)
      + ' (n ' + F.tercios.medio.n + ') · bajo ' + sg(F.tercios.bajo.media) + ' (n ' + F.tercios.bajo.n + ')');
    L.push('');
    const K = R.correccionForma;
    L.push('4 · Corregir por forma (β solo con partidos anteriores, ventana ' + K.ventana + ')');
    L.push(lineaErrores('base     ', K.base));
    L.push(lineaErrores('β crudo  ', K.crudo));
    L.push(lineaErrores('β encogido', K.encogido));
    L.push('    β final ' + sg(K.betaFinal, 3) + ' (t ' + sg(K.tFinal) + ') → encogido ' + sg(K.betaEncogidoFinal, 3) + ' · en cero ' + K.encogidoEnCero + ' de ' + K.nCorregidos + ' partidos');
    if (R.recencia.length) {
      L.push('');
      L.push('5 · Recencia del modelo (backtest por partido)');
      R.recencia.forEach(v => L.push('    ' + v.texto + ': MAE ' + n2(v.mae) + ' · RMSE ' + n2(v.rmse) + ' · acierto ' + pc(v.acierto)
        + (v.contraHoy && v.contraHoy.t !== null ? ' · contra la de hoy ' + sg(v.contraHoy.dMae, 3) + ' ± ' + n2(v.contraHoy.ee, 3) + ' (t ' + sg(v.contraHoy.t) + (Math.abs(v.contraHoy.t) < 2 ? ', ruido)' : ')') : '')));
    }
    return L.join('\n');
  }

  /** El índice de la demo, igual que la sección 13 de test-forma.js. */
  function indiceDeSnapshot(datos) {
    const DEMO = require('./js/sgadd-demo.js');
    /* Un snapshot como el de la demo trae cada fila como array (va por
       `rehidratar`); unas hojas ya armadas, como objetos, se usan tal cual. */
    const hs = (datos && datos.hojas) || datos || {};
    const comprimido = Object.keys(hs).some(k => hs[k] && Array.isArray(hs[k].filas) && Array.isArray(hs[k].filas[0]));
    const hojas = comprimido ? (r => r.hojas || r)(DEMO.rehidratar(datos.hojas ? datos : { hojas: hs })) : hs;
    const tramo = SGADD.tramoPorDefecto(SGADD.combinacionesTorneoFase(hojas));
    return SGADD.construirIndice(hojas, { fase: tramo.fase, torneo: tramo.torneo });
  }

  /**
   * Un libro REAL, por la misma vía que `generar-contenido.js`: el catálogo
   * resuelve club/categoría → sheetId (que nunca se imprime) y la API de
   * Sheets lo baja. SOLO LECTURA: no escribe planillas, KV ni Drive.
   * `deps` = { cargarCatalogo, resolver, obtenerLibro, matrizAFilas } para
   * testear sin red. `tramo` opcional ({ torneo, fase }); si no, el de
   * siempre (`tramoPorDefecto`).
   */
  async function indiceDeLibro(club, categoria, deps, tramo) {
    let d = deps;
    if (!d) {
      require('./server/lib/env.js').cargar();
      const CAT = require('./server/lib/catalogo.js');
      const SHEETS = require('./server/lib/google-sheets.js');
      const DATOS = require('./js/sgadd-data.js');
      d = { cargarCatalogo: async () => (await CAT.cargar()).catalogo, resolver: CAT.resolver,
        obtenerLibro: SHEETS.obtenerLibro, matrizAFilas: DATOS.matrizAFilas };
    }
    const cat = await d.cargarCatalogo();
    const r = d.resolver(cat, club, categoria);
    if (!r || !r.sheetId) throw new Error('El catálogo no tiene libro para ' + club + '/' + categoria);
    const libro = await d.obtenerLibro(r.sheetId);
    const hojas = {};
    Object.keys(libro.hojas || {}).forEach((h) => { hojas[h] = d.matrizAFilas(libro.hojas[h]); });
    const t = tramo || SGADD.tramoPorDefecto(SGADD.combinacionesTorneoFase(hojas));
    if (!t) throw new Error('El libro ' + club + '/' + categoria + ' no tiene ningún tramo con datos.');
    return SGADD.construirIndice(hojas, { fase: t.fase, torneo: t.torneo });
  }

  /** `--libro club/categoria` → { club, categoria }, o null. */
  function libroDeArgs(args) {
    const i = args.indexOf('--libro');
    if (i === -1) return null;
    const v = String(args[i + 1] || '');
    const partes = v.split('/');
    if (partes.length !== 2 || !partes[0] || !partes[1]) throw new Error('`--libro` va como club/categoria (por ejemplo jujuy/jujuy-primera).');
    return { club: partes[0], categoria: partes[1] };
  }

  return { medir, informe, indiceDeSnapshot, indiceDeLibro, libroDeArgs, pareada, errores, calibracion, variantesCalibracion, ajustarPlatt, cuantil, senalForma, correccionForma, pearson, VARIANTES, KS, Z90, MIN_PARES_BETA };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SGADD_MEDIR;
  if (require.main === module) {
    const fs = require('fs');
    const args = process.argv.slice(2);
    (async () => {
      const libro = SGADD_MEDIR.libroDeArgs(args);
      let idx;
      if (libro) idx = await SGADD_MEDIR.indiceDeLibro(libro.club, libro.categoria);
      else {
        const archivo = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--libro') || './demo/datos-demo.json';
        idx = SGADD_MEDIR.indiceDeSnapshot(JSON.parse(fs.readFileSync(archivo, 'utf8')));
      }
      const R = SGADD_MEDIR.medir(idx, { variantes: args.indexOf('--rapido') === -1 ? undefined : false });
      if (libro) R.libro = libro.club + '/' + libro.categoria;
      console.log(args.indexOf('--json') !== -1 ? JSON.stringify(R, null, 2) : (libro ? 'Libro ' + R.libro + String.fromCharCode(10) : '') + SGADD_MEDIR.informe(R));
    })().catch((e) => { console.error(e.message); process.exitCode = 1; });
  }
}
