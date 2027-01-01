/* =====================================================================
   SGADD · LA FORMA CONTRA LO PROYECTADO (punto 185)

   Cada partido de un equipo se mide contra lo que el modelo del Simulador
   proyectaba ANTES de jugarlo:

       desvío = margen REAL − margen PROYECTADO, desde el lado del equipo
       (+ = rindió por encima de lo esperado)

   Sirve para separar «el número de temporada» del MOMENTO: un equipo con
   un rating mediocre puede venir rindiendo +6 sobre lo que el modelo
   esperaba, y eso no se ve en el acumulado.

   LA REGLA QUE NO SE NEGOCIA: SIN TRAMPA (walk-forward). La proyección de
   un partido sale del modelo ajustado SOLO con los partidos de fechas
   anteriores. Es lo que hace `SGADD_4F.backtest`, pero ese reajusta por
   PARTIDO; acá se ajusta UNA vez por FECHA distinta y se cachea (los
   partidos del mismo día comparten modelo). Si el partido tiene una
   predicción CONGELADA (punto 171), gana sobre el backtest: es lo que el
   modelo dijo de verdad ese día, no lo que diría hoy.

   Las alarmas son RELATIVAS a la competencia: los cortes salen del error
   típico (σ, el RMSE fuera de muestra) de ESTA liga. En una liga donde el
   modelo se equivoca 14 puntos de media, +6 es ruido; en una de 8 es señal.

   Motor PURO arriba (entra un índice, salen filas y números) y los
   armadores de HTML abajo (strings, sin tocar `document`). El pegamento
   con la app —de dónde salen las congeladas, los manuales y el puesto
   de la tabla— vive en sgadd-equipos.js.

   No toca el modelo del Simulador: `SGADD_4F` solo se USA.
   ===================================================================== */
const SGADD_FORMA = (function () {
  'use strict';

  /* ---------- constantes (exportadas: el test y la doc las citan) ---------- */
  const VENTANA = 4;               // últimos partidos CON proyección
  const UMBRAL_GRANDE = 10;        // |desvío| > 10 puntos se marca ⚑
  const MIN_PREVIOS_BASE = 20;     // piso de partidos previos de la liga
  const MIN_FILAS_SIGMA = 10;      // filas para que σ salga de la liga
  const SIGMA_RESPALDO = 10;       // si ni el modelo da σ
  const K_PREVISIBLE = 0.6;        // MAE < 0,6σ → previsible
  const K_MONTANA = 1.1;           // MAE > 1,1σ → montaña rusa (lo normal ≈ 0,8σ)
  const DIAS_CONGELADA = 3;        // el libro corrido (punto 171)
  const TRIPLES_Z = 2;
  const TRIPLES_MIN_PARTIDOS = 5;
  const TRIPLES_MIN_INTENTOS = 5;  // con 2 triples tirados, 100 % no es una noche anormal
  const ROT_MIN = 8;               // minutos para contar como rotación
  const ROT_DIF = 2;               // jugadores menos que la mediana
  const DIA = 86400000;
  /* La jornada de la tabla (SGADD_CLASIF.DIAS_JORNADA): el modelo se reajusta
     una vez por bloque de esa cantidad de días. */
  const DIAS_JORNADA = (typeof SGADD_CLASIF !== 'undefined' && SGADD_CLASIF.DIAS_JORNADA) || 6;
  const BAJA_MIN_PARTIDOS = 4;     // partidos previos del equipo para saber quién es de los 5 que más juegan
  /* Y haber jugado los últimos 2: el que viene faltando seguido (o ya se fue)
     no es una novedad de esa noche; el que juega siempre y falta, sí. */
  const BAJA_RACHA = 2;
  const ETIQ_SIGMA_FRAC = 0.5;     // una etiqueta solo se muestra si |desvío| ≥ σ/2
  const BAJA_PRESENCIA = 0.75;     // y haber jugado al menos el 75 % de ellos

  /** Partidos previos que la liga necesita para proyectar: 2 por equipo, con piso. */
  function minPreviosDe(nEquipos) { return Math.max(MIN_PREVIOS_BASE, 2 * (nEquipos || 0)); }

  /* ---------- dependencias, resueltas al usarlas (orden de carga) ---------- */
  function f4() { return (typeof SGADD_4F !== 'undefined') ? SGADD_4F : require('./sgadd-4factores.js'); }
  function nucleo() { return (typeof SGADD !== 'undefined') ? SGADD : require('./sgadd-core.js'); }

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  function mediana(a) {
    const s = a.slice().sort((x, y) => x - y), n = s.length;
    if (!n) return null;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function ms(v) {
    if (v instanceof Date) { const t = v.getTime(); return isFinite(t) ? t : null; }
    if (esNum(v)) return v;
    if (v === null || v === undefined || v === '') return null;
    const f = nucleo().fecha(v);
    return f ? f.getTime() : null;
  }
  const dias = (a, b) => Math.round(Math.abs(a - b) / DIA);

  /* =====================================================================
     1 · EL TERCIO DEL RIVAL AL MOMENTO DEL CRUCE
     ===================================================================== */

  /** alto / medio / bajo por la posición en la tabla de ESE día. */
  function tercioDe(puesto, de) {
    if (!esNum(puesto) || !esNum(de) || de < 1) return null;
    if (puesto <= Math.ceil(de / 3)) return 'alto';
    if (puesto <= Math.ceil(2 * de / 3)) return 'medio';
    return 'bajo';
  }

  /** `{ valor, puesto, de, provisorio }` a partir de lo que devuelve `puestoAntes`. */
  function tercioDeInfo(info) {
    if (!info || !esNum(info.puesto) || !esNum(info.de)) return null;
    const valor = tercioDe(info.puesto, info.de);
    if (!valor) return null;
    /* Con menos de 3 partidos jugados (el rival o la mediana de la liga) el
       puesto todavía no separa a nadie: se muestra, pero dicho. */
    const provisorio = !(esNum(info.pjRival) && info.pjRival >= 3 && esNum(info.pjMediana) && info.pjMediana >= 3);
    return { valor: valor, puesto: info.puesto, de: info.de, provisorio: provisorio };
  }

  const esRegular = (v) => /REGULAR/i.test(String(v || ''));

  /** El respaldo PURO: la tabla por % de victorias con los partidos previos.
      En la app se inyecta la tabla real (con sus reglas y desempates).
      Con `ctx = { fase }` cuenta TODA la fase regular, sumando todos sus
      torneos (IDA + VUELTA son ruedas de la misma regular: filtrar por torneo
      dejaba la primera fecha de la vuelta sin tabla). Punto 176 sigue: la
      postemporada no se mezcla. Sin `ctx` cuenta todo (los tests puros). */
  function puestoPorVictorias(partidos) {
    const cache = new Map();
    return function (fecha, claveRival, ctx) {
      if (!esNum(fecha)) return null;
      if (ctx && !String(ctx.fase || '').trim()) return { motivo: 'no se pudo determinar la fase del partido' };
      const k = fecha + '|' + (ctx ? 'regular' : '*');
      let t = cache.get(k);
      if (!t) {
        const reg = new Map();
        const suma = (c, gano) => {
          if (!c) return;
          if (!reg.has(c)) reg.set(c, { pj: 0, pg: 0 });
          const r = reg.get(c); r.pj++; if (gano) r.pg++;
        };
        partidos.forEach((g) => {
          if (!esNum(g.fecha) || g.fecha >= fecha || !esNum(g.margenLocal) || g.margenLocal === 0) return;
          if (ctx && !esRegular(g.fase)) return;
          suma(g.local, g.margenLocal > 0); suma(g.visitante, g.margenLocal < 0);
        });
        const lista = Array.from(reg.entries()).map(([c, r]) => ({ c: c, pj: r.pj, pct: r.pg / r.pj }));
        t = { reg: reg, lista: lista, pjMediana: mediana(lista.map(x => x.pj)) };
        cache.set(k, t);
      }
      const r = t.reg.get(claveRival);
      if (!r || !t.lista.length) return ctx ? { motivo: 'el rival todavía no había jugado en la fase regular' } : null;
      const pct = r.pg / r.pj;
      return { puesto: 1 + t.lista.filter(x => x.pct > pct).length, de: t.lista.length, pjRival: r.pj, pjMediana: t.pjMediana };
    };
  }

  /* =====================================================================
     2 · LA PROYECCIÓN SIN TRAMPA (walk-forward) POR PARTIDO
     ===================================================================== */

  /**
   * Todos los partidos de la liga con su proyección. Devuelve
   * `{ partidos, juegos, nEquipos, minPrevios, modelosAjustados }`.
   * Cada partido: `{ id, fecha, local, visitante, margenLocal, manual,
   * proy: { margen, fuente }|null, motivo }`, en orden cronológico.
   */
  function proyectarLiga(idx, opciones) {
    const o = opciones || {};
    const F = f4();
    const juegos = F.extraerJuegos(idx);
    const nEquipos = idx.lista().length;
    const minPrevios = minPreviosDe(nEquipos);

    /* Un partido por id: sus dos filas de equipo. */
    juegos.forEach((g) => { g.idOrig = g.id; });
    const porId = new Map();
    juegos.forEach((g) => {
      if (!porId.has(g.id)) porId.set(g.id, { L: null, V: null, fecha: g.fecha });
      const p = porId.get(g.id);
      if (g.local) p.L = g; else p.V = g;
    });

    /* UN PARTIDO CON UNA FECHA DISTINTA EN CADA LADO (el libro corrido, punto
       71) llega como dos «partidos» de una sola fila. Se reúnen: mismo id,
       FECHA = la MÁXIMA de las dos (el partido no pudo jugarse antes de la
       más tardía) y cada fila conoce a su rival. Así el entrenamiento los
       incluye o los excluye POR ID, enteros: nunca entra «medio partido», y
       con la fecha máxima nunca entra uno cuyo otro lado es posterior. */
    const filaDe = (g) => {
      const e = idx.get(g.clave);
      /* Si el libro trae una fecha en la hoja de partidos y otra en la de factores, la fila solo existe en la segunda. */
      return e && ((e.partidosPorId && e.partidosPorId.get(g.idOrig)) || (e.partidos || []).find(p => p.__id === g.idOrig)
        || (e.factoresPartido || []).find(p => p.__id === g.idOrig)) || null;
    };
    const rivalDeTexto = (g) => {
      const f = filaDe(g);
      const partes = String((f && (f.__partido || f.PARTIDO)) || '').split(/\s+vs\s+/i);
      if (partes.length !== 2) return null;
      const otros = partes.map(t => nucleo().claveEquipo(t)).filter(c => c && c !== g.clave);
      return otros.length === 1 ? otros[0] : null;
    };
    const sueltos = Array.from(porId.values()).filter(p => !(p.L && p.V) && esNum(p.fecha));
    const sueltosV = sueltos.filter(p => p.V && !p.L);
    sueltos.filter(p => p.L && !p.V).forEach((pl) => {
      const rb = rivalDeTexto(pl.L);
      if (!rb) return;
      let mejor = null, mejorD = Infinity;
      sueltosV.forEach((pv) => {
        if (pv.usado || pv.V.clave !== rb || rivalDeTexto(pv.V) !== pl.L.clave) return;
        const d = dias(pl.fecha, pv.fecha);
        if (d <= DIAS_CONGELADA && d < mejorD) { mejor = pv; mejorD = d; }
      });
      if (!mejor) return;
      mejor.usado = true;
      const fMax = Math.max(pl.fecha, mejor.fecha);
      pl.L.rival = mejor.V.clave; mejor.V.rival = pl.L.clave;
      pl.L.fecha = fMax; mejor.V.fecha = fMax;
      porId.delete(mejor.V.id);
      mejor.V.id = pl.L.id;
      pl.V = mejor.V; pl.fecha = fMax;
    });
    const partidos = [];
    const faseDe = (g) => { const f = g ? filaDe(g) : null; return f && f.FASE !== undefined ? { fase: String(f.FASE || ''), torneo: String(f.TORNEO || '') } : null; };
    porId.forEach((p, id) => {
      const L = p.L, V = p.V;
      const ft = faseDe(L) || faseDe(V);
      partidos.push({
        id: id, idL: L ? L.idOrig : null, idV: V ? V.idOrig : null, alt: [L ? L.idOrig : null, V ? V.idOrig : null].filter(Boolean), fecha: esNum(p.fecha) ? p.fecha : null,
        local: L ? L.clave : (V ? V.rival : null),
        visitante: V ? V.clave : (L ? L.rival : null),
        margenLocal: L ? L.margen : (V ? -V.margen : null),
        fase: ft ? ft.fase : null, torneo: ft ? ft.torneo : null,
        manual: false, proy: null, motivo: null,
      });
    });

    /* Los partidos sin estadísticas (punto 44): el modelo de esa fecha igual
       sabe proyectarlos, porque proyecta con los de box score previos. */
    const claveEq = (n) => nucleo().claveEquipo(n);
    (o.manuales || []).forEach((m, i) => {
      if (!m) return;
      const pl = Number(m.puntosLocal), pv = Number(m.puntosVisitante);
      if (!isFinite(pl) || !isFinite(pv) || pl === pv || !m.local || !m.visitante) return;
      partidos.push({
        id: 'manual:' + i, idL: 'manual:' + i, idV: 'manual:' + i, fase: null, torneo: null, fecha: ms(m.fecha), local: claveEq(m.local), visitante: claveEq(m.visitante),
        margenLocal: pl - pv, manual: true, proy: null, motivo: null,
      });
    });
    partidos.sort((a, b) => (a.fecha === null ? Infinity : a.fecha) - (b.fecha === null ? Infinity : b.fecha));

    /* Un modelo por JORNADA (bloque de DIAS_JORNADA días, anclado en el primer
       partido de la liga): todo lo jugado ESTRICTAMENTE ANTES del primer día
       del bloque. Sigue sin mirar el futuro —usa un poco menos de datos que
       «un modelo por fecha»: los partidos del mismo bloque que ya se jugaron
       no cuentan— y a cambio se ajustan ~3 veces menos modelos (el ajuste
       es lo caro). Se ajusta sobre COPIAS de las filas porque el ajuste las
       muta (`peso`, `adj`, `resid`) y las del Simulador no se tocan. */
    const modelos = new Map();
    let ajustados = 0;
    const fechasValidas = partidos.map(p => p.fecha).filter(f => f !== null);
    const ancla = fechasValidas.length ? Math.min.apply(null, fechasValidas) : 0;
    const inicioDeBloque = (fecha) => ancla + Math.floor((fecha - ancla) / (DIAS_JORNADA * DIA)) * DIAS_JORNADA * DIA;
    function modeloAl(fechaPartido) {
      const fecha = inicioDeBloque(fechaPartido);
      if (modelos.has(fecha)) return modelos.get(fecha);
      const previos = juegos.filter(g => g.fecha !== null && g.fecha < fecha);
      const nPrev = new Set(previos.map(g => g.id)).size;
      let modelo = null;
      if (nPrev >= minPrevios) { modelo = F.ajustarModelo(previos.map(g => Object.assign({}, g))); ajustados++; }
      const r = { modelo: modelo, nPrev: nPrev };
      modelos.set(fecha, r);
      return r;
    }

    /* LAS CONGELADAS SE EMPAREJAN DESDE LA CONGELADA, como
       `SGADD_PREDICCIONES.resultadoDe`: a cada una, el partido más cercano
       con el mismo cruce y la misma localía, a ≤ 3 días; con dos a la misma
       distancia no se elige. Y nunca para un partido ANTERIOR al día en que
       se congeló (`congeladaEl`): esa predicción no existía todavía. Emparejar
       desde el partido hacía que la congelada del partido siguiente de la
       misma serie se la quedara el anterior. */
    const inicioDia = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    const congeladas = (o.congeladas || []).map(c => c && ({ fecha: ms(c.fecha), local: c.local, visitante: c.visitante,
      margen: Number(c.margen), el: ms(c.congeladaEl) })).filter(c => c && esNum(c.fecha) && esNum(c.margen) && c.local && c.visitante);
    const asignada = new Map();
    congeladas.forEach((c) => {
      const desde = esNum(c.el) ? inicioDia(c.el) : null;
      const cand = partidos.filter(p => p.fecha !== null && p.local === c.local && p.visitante === c.visitante
        && dias(c.fecha, p.fecha) <= DIAS_CONGELADA && (desde === null || p.fecha + DIA / 2 >= desde))
        .map(p => ({ p: p, d: dias(c.fecha, p.fecha) })).sort((x, y) => x.d - y.d);
      if (!cand.length || (cand.length > 1 && cand[0].d === cand[1].d)) return;
      const x = cand[0], previa = asignada.get(x.p);
      if (!previa || x.d < previa.d) asignada.set(x.p, { c: c, d: x.d });
      else if (x.d === previa.d) asignada.set(x.p, { c: null, d: x.d });   // dos congeladas igual de cerca: ninguna
    });
    const congeladaDe = (p) => (asignada.get(p) || {}).c || null;

    partidos.forEach((p) => {
      const cong = congeladaDe(p);
      if (cong) { p.proy = { margen: cong.margen, fuente: 'congelada' }; return; }
      if (p.fecha === null) { p.motivo = 'el partido no tiene fecha: no se puede proyectar sin mirar el futuro'; return; }
      if (!p.local || !p.visitante) { p.motivo = 'no se encontró la fila del rival para este partido (o el rival no está en el libro)'; return; }
      const m = modeloAl(p.fecha);
      if (!m.modelo) {
        p.motivo = 'la liga tenía ' + m.nPrev + ' partidos previos (hacen falta ' + minPrevios + ')';
        return;
      }
      const pred = F.predecirCruce(m.modelo, p.local, p.visitante);
      if (!pred || !esNum(pred.margen)) { p.motivo = 'alguno de los dos equipos todavía no estaba en el modelo'; return; }
      p.proy = { margen: pred.margen, fuente: 'backtest' };
    });
    return { partidos: partidos, juegos: juegos, nEquipos: nEquipos, minPrevios: minPrevios, modelosAjustados: ajustados };
  }

  /* =====================================================================
     3 · σ Y LOS CORTES, RELATIVOS A LA COMPETENCIA
     ===================================================================== */

  /**
   * σ = RMSE de TODAS las filas con proyección (fuera de muestra, un partido
   * cuenta una vez). Con menos de 10, el σ del modelo del Simulador; y si
   * tampoco hay, 10. Los cortes se exportan para mostrarlos en el tooltip.
   */
  function sigmaDe(idx, partidos) {
    const ds = partidos.filter(p => p.proy && esNum(p.margenLocal)).map(p => p.margenLocal - p.proy.margen);
    let sigma, fuente, n = ds.length;
    if (ds.length >= MIN_FILAS_SIGMA) {
      sigma = Math.sqrt(media(ds.map(d => d * d))); fuente = 'liga';
    } else {
      let sm = null;
      try { const m = f4().modeloDe(idx); sm = m && esNum(m.sigma) && m.sigma > 0 ? m.sigma : null; } catch (e) { sm = null; }
      if (sm) { sigma = sm; fuente = 'modelo'; } else { sigma = SIGMA_RESPALDO; fuente = 'respaldo'; }
    }
    return { sigma: sigma, sigmaFuente: fuente, nSigma: n,
      cortes: { sigma: sigma, previsible: K_PREVISIBLE * sigma, montana: K_MONTANA * sigma,
        esperado: 0.8 * sigma, grande: UMBRAL_GRANDE, ventana: VENTANA } };
  }

  /** 🟢 alza / 🟡 estable / 🔴 caída por la forma de la ventana. null con n < 2. */
  function semaforoDe(forma, n, sigma) {
    if (!esNum(forma) || n < 2) return null;
    const ee = sigma / Math.sqrt(n);
    const id = forma >= ee ? 'alza' : forma <= -ee ? 'caida' : 'estable';
    return { id: id, fuerte: id !== 'estable' && Math.abs(forma) >= 2 * ee, ee: ee, forma: forma };
  }

  /** Volatilidad por el MAE de la ventana contra σ. null con n < 2. */
  function volatilidadDe(mae, n, sigma) {
    if (!esNum(mae) || n < 2) return null;
    const id = mae < K_PREVISIBLE * sigma ? 'previsible' : mae > K_MONTANA * sigma ? 'montana' : 'normal';
    return { id: id, mae: mae, bajo: K_PREVISIBLE * sigma, alto: K_MONTANA * sigma };
  }

  /* =====================================================================
     4 · LAS ETIQUETAS · «probable ruido», una alerta y no una sentencia
     ===================================================================== */

  /* El título corto de cada etiqueta, en negrita en el emergente. */
  const TITULO_ETIQUETA = {
    'triples': '⚠️ Noche anormal de 3P', 'baja': '⚠️ Baja sensible',
    'rotacion': '⚠️ Rotación corta', 'sin-estadisticas': '⚠️ Sin estadísticas',
  };
  const NOMBRE_ETIQUETA = {
    'triples': 'noche anormal de triples', 'baja': 'una baja en la rotación',
    'rotacion': 'rotación corta', 'sin-estadisticas': 'cargado sin estadísticas',
  };
  /* El T3% llega en dos escalas: fracción (0–1) en La Plata y porcentaje (0–100) en Jujuy / liga-argentina.
     El umbral 1 es seguro: con el mínimo de intentos de triples exigido, un % real entre 0 y 1 en escala
     0–100 es imposible (salvo el 0, que da igual en las dos). Un solo decimal y coma: «50,0 %». */
  const pct0 = (v) => ((Math.abs(v) <= 1 ? v * 100 : v).toFixed(1).replace('.', ',')) + ' %';

  function sdMuestral(a) {
    if (a.length < 2) return 0;
    const m = media(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
  }

  /**
   * Las etiquetas de cada partido de UN equipo, por id. Ninguna descarta el
   * partido: se muestran junto al desvío y el DT decide cuánto pesarlo.
   * `lados(id)` → la fila del equipo, la del rival y el box del equipo.
   *
   * TODAS son walk-forward: lo «normal» del equipo (la distribución de sus
   * triples, sus 5 de más minutos, su rotación) sale de los partidos
   * ANTERIORES a ese. Con la temporada entera, una noche de octubre se
   * medía contra lo que el equipo hizo en marzo.
   *
   * Y una etiqueta solo se muestra si EXPLICA algo: con `desvioDe` y `sigma`,
   * hace falta |desvío| ≥ σ/2 (un +0,7 no necesita explicación), y las de
   * baja y rotación corta además solo si el desvío fue NEGATIVO (una baja
   * con +6 no es la causa de nada). Sin `desvioDe` no se filtra (tests).
   */
  function etiquetasDe(clave, ids, lados, desvioDe, sigma) {
    const out = new Map();
    const ponder = (id, tag, texto, detalle) => {
      if (!out.has(id)) out.set(id, []);
      const l = out.get(id), ya = l.find(t => t.id === tag);
      if (ya) { ya.texto += '; ' + texto; ya.detalle += '\n' + detalle; }
      else l.push({ id: tag, texto: texto, titulo: TITULO_ETIQUETA[tag] || tag, detalle: detalle });
    };
    const datos = ids.map(id => ({ id: id, d: lados(id) })).filter(x => x.d);
    const filtra = typeof desvioDe === 'function';
    /* El desvío del partido, o null si no pasa el piso de σ/2 (o no hay). */
    const desvioQueExplica = (id) => {
      if (!filtra) return undefined;
      const dv = desvioDe(id);
      if (!esNum(dv)) return null;
      if (esNum(sigma) && Math.abs(dv) < ETIQ_SIGMA_FRAC * sigma) return null;
      return dv;
    };

    /* TRIPLES: el T3% propio o el que le tiraron, contra la distribución POR
       PARTIDO de los partidos ANTERIORES del equipo (mínimo 5, |z| ≥ 2, 5
       intentos en la noche). La marca tiene que EXPLICAR el desvío: un triple
       alto propio o uno bajo del rival solo marcan si el equipo rindió por
       encima de lo proyectado, y al revés. */
    const evaluar = (v, serie, intentos) => {
      if (!esNum(v) || serie.length < TRIPLES_MIN_PARTIDOS || !(intentos >= TRIPLES_MIN_INTENTOS)) return null;
      const sd = sdMuestral(serie);
      if (!(sd > 0)) return null;
      const m = media(serie), z = (v - m) / sd;
      return Math.abs(z) >= TRIPLES_Z ? { z: z, media: m } : null;
    };
    const propios = [], rivales = [];
    datos.forEach((x) => {
      const dv = desvioQueExplica(x.id);
      if (dv !== null) {
        const coincide = (efectoPositivo) => dv === undefined || (efectoPositivo ? dv > 0 : dv < 0);
        const tp = evaluar(x.d.propio['T3%'], propios, x.d.propio['T3I']);
        const tr = x.d.rival ? evaluar(x.d.rival['T3%'], rivales, x.d.rival['T3I']) : null;
        const partes = [], cortas = [];
        if (tp && coincide(tp.z > 0)) { partes.push('propio ' + pct0(x.d.propio['T3%']) + ', su media ' + pct0(tp.media)); cortas.push('Propio ' + pct0(x.d.propio['T3%']) + ', su media ' + pct0(tp.media)); }
        if (tr && coincide(tr.z < 0)) { partes.push('rival ' + pct0(x.d.rival['T3%']) + ', contra este equipo suele meter ' + pct0(tr.media)); cortas.push('Rival ' + pct0(x.d.rival['T3%']) + ', su media ' + pct0(tr.media)); }
        if (partes.length) ponder(x.id, 'triples', 'noche anormal de triples (' + partes.join('; ') + ')', cortas.join('\n'));
      }
      if (esNum(x.d.propio['T3%'])) propios.push(x.d.propio['T3%']);
      if (x.d.rival && esNum(x.d.rival['T3%'])) rivales.push(x.d.rival['T3%']);
    });

    /* BAJA Y ROTACIÓN: del box de cada partido del equipo. La baja: quiénes
       eran los 5 de más minutos y quiénes jugaban casi siempre, con los
       partidos anteriores. */
    const conBox = datos.filter(x => x.d.box && x.d.box.length);
    if (conBox.length) {
      const clavePers = (b) => b.__clave || b.NOMBRES;
      const acum = new Map();
      const ultimos = [];   // quiénes jugaron cada partido anterior, en orden
      const cuentas = conBox.map(x => x.d.box.filter(b => esNum(b['MIN']) && b['MIN'] >= ROT_MIN).length);
      conBox.forEach((x, i) => {
        const jugaron = new Set(x.d.box.filter(b => esNum(b['MIN']) && b['MIN'] > 0).map(clavePers));
        const dv = desvioQueExplica(x.id);
        const negativo = dv === undefined || (dv !== null && dv < 0);
        if (negativo && i >= BAJA_MIN_PARTIDOS) {
          const top5 = Array.from(acum.entries()).filter(([, a]) => a.pj >= BAJA_PRESENCIA * i)
            .map(([k, a]) => ({ clave: k, nombre: a.nombre, prom: a.min / a.pj })).sort((a, b) => b.prom - a.prom).slice(0, 5)
            .filter(t => ultimos.slice(-BAJA_RACHA).every(u => u.has(t.clave)));
          const ausentes = top5.filter(t => !jugaron.has(t.clave)).map(t => t.nombre + ' (promedia ' + Math.round(t.prom) + ' min)');
          if (ausentes.length) ponder(x.id, 'baja', 'ausente del box: ' + ausentes.join(', '), 'Ausente: ' + ausentes.join(', ').replace(/promedia/g, 'prom.'));
        }
        if (negativo && i >= TRIPLES_MIN_PARTIDOS) {
          const med = mediana(cuentas.slice(0, i));
          if (cuentas[i] <= med - ROT_DIF) ponder(x.id, 'rotacion', 'rotación corta (' + cuentas[i] + ' jugadores con ' + ROT_MIN + ' min o más)', cuentas[i] + ' jugadores con ' + ROT_MIN + ' min o más');
        }
        ultimos.push(jugaron);
        x.d.box.forEach((b) => {
          const m = b['MIN'];
          if (!esNum(m) || m <= 0) return;
          const k = clavePers(b);
          if (!acum.has(k)) acum.set(k, { nombre: b.NOMBRES || k, pj: 0, min: 0 });
          const a = acum.get(k); a.pj++; a.min += m;
        });
      });
    }
    return out;
  }

  /* =====================================================================
     5 · LA LIGA ENTERA Y EL RESUMEN DE CADA EQUIPO
     ===================================================================== */

  const cacheLiga = new WeakMap();

  /**
   * `deLiga(idx, opciones)` → { sigma, sigmaFuente, nSigma, cortes, minPrevios,
   *   nEquipos, nPartidos, nProyectados, porEquipo: Map(clave → resumen) }.
   *
   * opciones (todas opcionales):
   *   congeladas   [{ fecha, local, visitante, margen }] margen desde el local
   *   manuales     partidos sin box score, como los de la tabla de posiciones
   *   puestoAntes  (fechaMs, claveRival) → { puesto, de, pjRival, pjMediana }|null
   *   firma        string: si cambia, se recalcula (el caché es por índice)
   */
  /** Lo ya calculado para esas opciones, o null (no calcula nada). */
  function deLigaCacheada(idx, opciones) {
    if (!idx || typeof idx.lista !== 'function') return null;
    const o = opciones || {};
    const g = cacheLiga.get(idx);
    return g && ((o.firma !== undefined && g.firma === o.firma) || (o.firma === undefined && g.opciones === opciones)) ? g.res : null;
  }

  function deLiga(idx, opciones) {
    if (!idx || typeof idx.lista !== 'function') return null;
    const hit = deLigaCacheada(idx, opciones);
    if (hit) return hit;
    const o = opciones || {};
    const res = calcularLiga(idx, o);
    cacheLiga.set(idx, { firma: o.firma, opciones: opciones, res: res });
    return res;
  }

  function calcularLiga(idx, o) {
    const base = proyectarLiga(idx, o);
    const s = sigmaDe(idx, base.partidos);
    const puestoAntes = typeof o.puestoAntes === 'function' ? o.puestoAntes : puestoPorVictorias(base.partidos);
    const partidoDe = new Map();
    const lados = (equipoClave) => (id) => {
      if (!partidoDe.has(id)) partidoDe.set(id, typeof idx.partido === 'function' ? idx.partido(id) : null);
      const p = partidoDe.get(id);
      if (!p || !p.lados) return null;
      const mio = p.lados.find(l => l.equipo && l.equipo.clave === equipoClave);
      const otro = p.lados.find(l => l !== mio);
      if (!mio) return null;
      /* El box del rival de un cliente solo existe en los cruces con él: la
         baja y la rotación de ese equipo saldrían de una muestra partida. */
      return { propio: mio.fila || {}, rival: otro ? otro.fila : null, box: mio.boxDelRival ? [] : mio.box || [] };
    };

    /* Las filas de cada equipo. */
    const porEquipo = new Map();
    const claves = idx.lista().map(e => e.clave);
    const nombreDe = (c) => { const e = idx.get(c); return e ? e.nombre : (c || ''); };
    claves.forEach((clave) => {
      const mios = base.partidos.filter(p => p.local === clave || p.visitante === clave);
      if (!mios.length) return;
      /* Cada equipo conoce el partido por SU id (el de su fila: con la fecha
         corrida entre los lados, los ids de los dos equipos difieren). */
      const idDe = (p) => (p.local === clave ? p.idL : p.idV) || p.id;
      const desvioPorId = new Map(mios.map(p => [idDe(p), (p.proy && esNum(p.margenLocal))
        ? (p.local === clave ? 1 : -1) * (p.margenLocal - p.proy.margen) : null]));
      const etiq = etiquetasDe(clave, mios.filter(p => !p.manual).map(idDe), lados(clave), (id) => desvioPorId.get(id), s.sigma);
      const filas = mios.map((p) => {
        const local = p.local === clave;
        const rival = local ? p.visitante : p.local;
        const real = esNum(p.margenLocal) ? (local ? p.margenLocal : -p.margenLocal) : null;
        const proyectado = p.proy ? (local ? p.proy.margen : -p.proy.margen) : null;
        const desvio = (real !== null && proyectado !== null) ? real - proyectado : null;
        const etiquetas = (etiq.get(idDe(p)) || []).slice();
        if (p.manual) etiquetas.push({ id: 'sin-estadisticas', texto: 'partido sin estadísticas: cargado a mano, sin box score', titulo: TITULO_ETIQUETA['sin-estadisticas'], detalle: 'Cargado a mano, sin box score' });
        const fila = {
          id: idDe(p), ids: (p.alt || [idDe(p)]), fecha: p.fecha, rival: rival, rivalNombre: nombreDe(rival), condicion: local ? 'L' : 'V',
          real: real, proyectado: proyectado, fuente: p.proy ? p.proy.fuente : null,
          desvio: desvio, error: desvio === null ? null : Math.abs(desvio),
          grande: desvio !== null && Math.abs(desvio) > UMBRAL_GRANDE,
          etiquetas: etiquetas,
          motivo: p.proy ? null : p.motivo, manual: p.manual,
        };
        /* El tercio se calcula LA PRIMERA VEZ que se lee: pedirlo exige la
           tabla de ese día (una por fecha distinta) y la ventana y las filas
           que se muestran son una fracción de las 500 de la liga. Va con la
           FASE y el TORNEO del partido: el puesto sale de TODA la regular
           (IDA + VUELTA suman; punto 176 no mezcla postemporada). Si no se puede determinar, null y su motivo. */
        let tercio, tercioMotivo = null, calculado = false;
        const calcular = () => {
          if (calculado) return;
          calculado = true;
          if (p.fecha === null) { tercio = null; tercioMotivo = 'el partido no tiene fecha'; return; }
          if (!rival) { tercio = null; tercioMotivo = 'no se conoce al rival'; return; }
          if (p.fase === null || p.fase === undefined || !String(p.fase).trim()) {
            tercio = null; tercioMotivo = p.manual ? 'partido sin estadísticas: no declara su fase' : 'no se pudo determinar la fase del partido';
            return;
          }
          const info = puestoAntes(p.fecha, rival, { fase: p.fase, torneo: p.torneo || '' });
          tercio = tercioDeInfo(info);
          if (!tercio) tercioMotivo = (info && info.motivo) || 'el rival todavía no había jugado en la fase regular';
        };
        Object.defineProperty(fila, 'tercio', { enumerable: true, configurable: true, get: function () { calcular(); return tercio; } });
        Object.defineProperty(fila, 'tercioMotivo', { enumerable: true, configurable: true, get: function () { calcular(); return tercioMotivo; } });
        return fila;
      });
      porEquipo.set(clave, resumir(filas, s));
    });

    return { sigma: s.sigma, sigmaFuente: s.sigmaFuente, nSigma: s.nSigma, cortes: s.cortes,
      minPrevios: base.minPrevios, nEquipos: base.nEquipos, nPartidos: base.partidos.length,
      nProyectados: base.partidos.filter(p => p.proy).length, modelosAjustados: base.modelosAjustados,
      porEquipo: porEquipo };
  }

  /** El resumen de un equipo a partir de sus filas (ya en orden cronológico). */
  function resumir(filas, s) {
    const con = filas.filter(f => f.desvio !== null);
    const vent = con.slice(-VENTANA);
    const n = vent.length;
    const forma = n ? media(vent.map(f => f.desvio)) : null;
    const mae = n ? media(vent.map(f => f.error)) : null;
    const cal = { n: n, local: 0, visitante: 0, alto: 0, medio: 0, bajo: 0, sinTercio: 0, ganados: 0, perdidos: 0, filas: vent };
    vent.forEach((f) => {
      if (f.condicion === 'L') cal.local++; else cal.visitante++;
      if (f.tercio) cal[f.tercio.valor]++; else cal.sinTercio++;
      if (f.real > 0) cal.ganados++; else if (f.real < 0) cal.perdidos++;
    });
    const cond = (c) => { const x = con.filter(f => f.condicion === c); return { media: x.length ? media(x.map(f => f.desvio)) : null, n: x.length }; };
    return {
      filas: filas,
      ventana: { forma: forma, mae: mae, n: n, incompleta: n < VENTANA, calendario: cal },
      semaforo: semaforoDe(forma, n, s.sigma),
      volatilidad: volatilidadDe(mae, n, s.sigma),
      condicion: { L: cond('L'), V: cond('V') },
      sigma: s.sigma, sigmaFuente: s.sigmaFuente, cortes: s.cortes,
    };
  }

  /** El resumen de UN equipo (o null si no tiene partidos). */
  function deEquipo(idx, clave, opciones) {
    const l = deLiga(idx, opciones);
    return l ? (l.porEquipo.get(clave) || null) : null;
  }

  /* =====================================================================
     6 · LOS TEXTOS (puros, en español rioplatense)
     ===================================================================== */

  function num(v, d) {
    if (!esNum(v)) return '—';
    return Math.abs(v).toFixed(d === undefined ? 1 : d).replace('.', ',');
  }
  /** Con signo, y con el menos de verdad (U+2212). */
  function conSigno(v, d) {
    if (!esNum(v)) return '—';
    const t = num(v, d);
    return (v > 0 && t !== '0,0' ? '+' : v < 0 && t !== '0,0' ? '−' : '') + t;
  }

  const SEMAFORO = {
    alza: { icono: '🟢', texto: 'En alza' }, estable: { icono: '🟡', texto: 'Estable' }, caida: { icono: '🔴', texto: 'En caída' } };
  const VOLATILIDAD = {
    previsible: { icono: '🎯', texto: 'Previsible' }, normal: { icono: '〰', texto: 'Normal' }, montana: { icono: '🎢', texto: 'Montaña rusa' } };

  /** «un triunfo por 1,3 pts» / «una derrota por 4,0 pts» / «un partido parejo»: lo que se esperaba, en palabras. */
  function esperadoTxt(p) {
    if (!esNum(p)) return '';
    if (Math.abs(p) < 0.5) return 'un partido parejo';
    return (p > 0 ? 'un triunfo por ' : 'una derrota por ') + num(p) + ' pts';
  }

  /** El `title` de UN partido, en lenguaje de cuerpo técnico: qué pasó, qué se esperaba y cuánto se apartó. */
  function tituloFila(f, fmtFecha) {
    const fec = f.fecha !== null && f.fecha !== undefined ? (fmtFecha ? fmtFecha(f.fecha) : new Date(f.fecha).toLocaleDateString('es-AR')) : 'sin fecha';
    const partes = [fec + ' · ' + (f.condicion === 'L' ? 'Local' : 'Visitante') + ' vs ' + (f.rivalNombre || f.rival || '—')];
    if (f.tercio) partes.push('Rival: ' + f.tercio.puesto + '° de ' + f.tercio.de + ', zona ' + ({ alto: 'alta', medio: 'media', bajo: 'baja' }[f.tercio.valor] || f.tercio.valor) + ' de la tabla' + (f.tercio.provisorio ? ' (tabla todavía provisoria)' : ''));
    else if (f.tercioMotivo) partes.push('Puesto del rival: sin dato (' + f.tercioMotivo + ')');
    const res = [];
    if (esNum(f.real)) res.push(f.real > 0 ? 'Ganó por ' + num(Math.abs(f.real), 0) + ' pts' : f.real < 0 ? 'Perdió por ' + num(Math.abs(f.real), 0) + ' pts' : 'Empató');
    const proy = f.proyectado !== null && f.proyectado !== undefined && esNum(f.proyectado);
    if (proy) res.push('se esperaba ' + esperadoTxt(f.proyectado));
    if (res.length) partes.push(res.join('; ') + '.');
    if (proy && esNum(f.desvio)) {
      partes.push(Math.abs(f.desvio) < 0.5 ? 'Rindió justo lo esperado.'
        : 'Rindió ' + num(f.desvio) + ' pts ' + (f.desvio > 0 ? 'por encima' : 'por debajo') + ' de lo esperado.');
    } else if (!proy) partes.push('Sin pronóstico para este partido: ' + motivoCorto(f.motivo));
    (f.etiquetas || []).forEach(t => partes.push('⚑ ' + t.texto));
    return partes.join('\n');
  }

  /** Qué dice el semáforo, para el cuerpo técnico. Siempre cierra con la salvedad. */
  function explicaSemaforo(res) {
    const sem = res && res.semaforo;
    if (!sem) return '';
    const v = res.ventana, cal = v.calendario, mitad = Math.ceil(v.n / 2);
    let t;
    if (sem.id === 'alza') {
      t = 'Llega en levantada: en sus últimos ' + v.n + ' partidos sacó más diferencia de la que se esperaba contra esos rivales. Suele ser un equipo con confianza. Antes de prepararlo con los números de toda la temporada, buscá qué cambió: una rotación nueva, un regreso, un ajuste de sistema.';
      if (sem.fuerte) t += ' La subida es clara: no es casualidad de una noche.';
      if (cal.bajo >= mitad) t += ' Ojo: varios fueron contra rivales de la parte baja de la tabla.';
    } else if (sem.id === 'caida') {
      t = 'Atraviesa un bajón: en sus últimos ' + v.n + ' partidos sacó menos diferencia de la que se esperaba contra esos rivales. Revisá si hay bajas, cansancio o un calendario pesado. Un equipo golpeado puede reaccionar, pero hoy rinde por debajo de su nivel.';
      if (sem.fuerte) t += ' La caída es clara: no es una mala noche aislada.';
      if (cal.visitante >= mitad || cal.alto >= mitad) t += ' Parte del bajón puede ser el calendario: ' + fraseCalendario(cal) + '.';
    } else {
      t = 'Está jugando al nivel que se espera de él: ni sorprende ni decepciona. Los números de toda la temporada sirven para prepararlo tal cual.';
    }
    return t + '\nEs una lectura del momento, no un veredicto.';
  }

  /** Qué dice el ritmo (la consistencia), para el cuerpo técnico. */
  function explicaRitmo(res) {
    const vol = res && res.volatilidad;
    if (!vol) return '';
    const t = vol.id === 'previsible'
      ? 'Rival previsible: casi siempre juega a lo que se espera de él. Acá manda el plan táctico: si preparás bien lo que hace, es difícil que te sorprenda.'
      : vol.id === 'montana'
        ? 'Equipo montaña rusa: puede ganarle a cualquiera y perder con cualquiera. Es capaz de cualquier golpe: no te podés relajar ni con ventaja, y conviene llevar ajustes para sus dos versiones.'
        : 'Ritmo parejo: tiene las subidas y bajadas de cualquier equipo. Prepará su versión habitual y tené a mano un plan B para una noche distinta.';
    return t + '\nEn esta liga, un equipo normal termina a unos ' + num(res.cortes.esperado) + ' pts de lo esperado.';
  }

  /** Una frase de calendario: «3 de visitante, 2 contra el tercio alto». */
  function fraseCalendario(cal) {
    const p = [];
    if (cal.visitante) p.push(cal.visitante + ' de visitante');
    if (cal.alto) p.push(cal.alto + ' contra el tercio alto');
    return p.join(' y ');
  }

  /**
   * La línea de lectura de Conclusiones. Solo cuando el semáforo NO es
   * estable y hay 3 partidos o más; si no, null. De entrenador a entrenador:
   * dice qué pasó con el número y qué matices pesan, sin juzgar al equipo.
   */
  function lectura(res) {
    if (!res || !res.semaforo || res.semaforo.id === 'estable' || res.ventana.n < 3) return null;
    const v = res.ventana, cal = v.calendario, sem = res.semaforo;
    const alza = sem.id === 'alza';
    const mitad = Math.ceil(v.n / 2);
    const cont = fraseCalendario(cal);
    let t = alza
      ? 'El número de temporada subestima el momento: ' + conSigno(v.forma) + ' sobre lo proyectado en los últimos ' + v.n
      : 'El número de temporada sobrestima el momento: ' + conSigno(v.forma) + ' contra lo proyectado en los últimos ' + v.n;
    t += cont ? ', con ' + cont + '.' : '.';
    if (!alza && (cal.visitante >= mitad || cal.alto >= mitad)) t += ' Parte del bache puede ser un calendario exigente.';
    if (alza && cal.bajo >= mitad) t += ' El calendario fue liviano: conviene confirmarlo contra rivales de arriba.';
    if (sem.fuerte) t += ' La diferencia es clara: no es casualidad.';
    const marcados = cal.filas.filter(f => f.etiquetas && f.etiquetas.length);
    if (marcados.length) {
      const ids = []; marcados.forEach(f => f.etiquetas.forEach(e => { if (ids.indexOf(e.id) === -1) ids.push(e.id); }));
      const que = ids.map(i => NOMBRE_ETIQUETA[i] || i).join(', ');
      t += ' ' + (marcados.length === 1 ? 'Uno lleva' : marcados.length + ' llevan') + ' ⚑ (' + que + '): '
        + (marcados.length === 1 ? 'leelo' : 'leelos') + ' con cuidado.';
    }
    return t;
  }

  /* =====================================================================
     7 · EL TERMÓMETRO (datos para el gráfico) · puro
     ===================================================================== */

  /** Desvío por partido, media móvil de 4 y banda ±MAE móvil. */
  function termometroDatos(filas, fmtFecha) {
    const con = (filas || []).filter(f => f.desvio !== null);
    const labels = con.map(f => (fmtFecha ? fmtFecha(f.fecha) : String(f.fecha)));
    const desvios = con.map(f => f.desvio);
    const movil = con.map((f, i) => { const w = desvios.slice(Math.max(0, i - VENTANA + 1), i + 1); return media(w); });
    const maeMovil = con.map((f, i) => { const w = con.slice(Math.max(0, i - VENTANA + 1), i + 1).map(x => x.error); return media(w); });
    return {
      n: con.length, labels: labels, desvios: desvios, movil: movil,
      arriba: movil.map((m, i) => m + maeMovil[i]), abajo: movil.map((m, i) => m - maeMovil[i]),
      titulos: con.map(f => tituloFila(f, fmtFecha)), grandes: con.map(f => f.grande), ids: con.map(f => f.id),
      /* Los escudos del eje X: el rival de cada partido (y el signo del desvío grande, para el anillo). */
      rivales: con.map(f => f.rivalNombre || null), anillos: con.map(f => (f.grande ? (f.desvio > 0 ? 1 : -1) : 0)),
    };
  }

  /* =====================================================================
     8 · HTML · strings puros, con estilos en línea (los colores custom de
     Tailwind fallan en nodos inyectados, punto 12)
     ===================================================================== */

  /**
   * Por qué un equipo no tiene forma, con la razón REAL de sus partidos: la
   * liga todavía no junta los partidos previos, el partido no tiene fecha, el
   * rival no está en el libro, el equipo no está. Un texto fijo («la liga
   * necesita N partidos») mentía cuando el motivo era otro.
   */
  function motivoVacio(res, resLiga) {
    if (!res) return 'este equipo no tiene partidos en la temporada proyectada';
    const filas = (res.filas || []).filter(f => f.desvio === null);
    if (!filas.length) return 'todavía no hay partidos jugados';
    const m = filas[filas.length - 1].motivo || 'sin proyección';
    if (/^la liga tenía/.test(m)) {
      return 'la liga todavía no junta los ' + (resLiga ? resLiga.minPrevios : 'necesarios') + ' partidos previos para proyectar sin mirar el futuro';
    }
    return m;
  }

  /** Un hash corto y estable de un texto (para la firma del caché: detecta cambios de CONTENIDO, no solo de cantidad). */
  function hashDe(txt) {
    let h = 5381;
    const t = String(txt === null || txt === undefined ? '' : txt);
    for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + ':' + t.length;
  }

  const ENT = { '&': '&amp;'
, '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ENT[c]);
  const VERDE = '#22c55e', ROJO = '#ef4444';
  const tonoDe = (d) => (d >= 0 ? VERDE : ROJO);

  /* =====================================================================
     EL EMERGENTE · uno solo, reutilizable (data-forma-pop)

     El `title` nativo no sirve con el dedo, y el del Glosario es solo hover y
     foco. Los disparadores llevan sus textos en `data-forma-pop`: un JSON
     [{ t: título en negrita, d: detalle (líneas con \n) }] ya escapado. El
     nodo se arma con `textContent`: lo que venga del libro (un nombre con
     comilla o con «<») no se interpreta nunca como HTML.
     ===================================================================== */

  /** Los atributos de un disparador. `aria` es lo que lee un lector de pantalla. */
  function popAttr(items, aria) {
    return ' data-forma-pop="' + esc(JSON.stringify(items)) + '" tabindex="0" role="button" aria-label="' + esc(aria || (items[0] && items[0].t) || 'Más información') + '"';
  }

  /** Los atributos del disparador SIN tabindex ni role: para un <button>, que ya es foco y botón. */
  function popAttrBoton(items, aria) {
    return ' data-forma-pop="' + esc(JSON.stringify(items)) + '" aria-label="' + esc(aria || (items[0] && items[0].t) || 'Más información') + '"';
  }

  /** La muestra visual opcional de un ítem del emergente: { k, c, c2 }. Lista blanca de `k` y colores #hex;
      cualquier otra cosa devuelve null (nada que venga del JSON se interpreta como HTML ni como CSS libre). */
  const MUESTRAS = ['linea', 'barra', 'borde', 'banda', 'punteada'];
  const HEX = /^#[0-9a-f]{3,8}$/i;
  function muestraDe(m) {
    if (!m || typeof m !== 'object' || MUESTRAS.indexOf(m.k) === -1 || typeof m.c !== 'string' || !HEX.test(m.c)) return null;
    const c2 = typeof m.c2 === 'string' && HEX.test(m.c2) ? m.c2 : null;
    let estilo;
    if (m.k === 'barra') estilo = 'background:linear-gradient(90deg,' + m.c + ' 50%,' + (c2 || m.c) + ' 50%)';
    else if (m.k === 'linea') estilo = 'background:' + m.c;
    else if (m.k === 'borde') estilo = 'border-color:' + m.c;
    else if (m.k === 'punteada') estilo = 'border-top-color:' + m.c;
    else estilo = 'background:' + m.c + ';opacity:.55';
    return { clase: 'forma-pop-m forma-pop-m-' + m.k, estilo: estilo };
  }

  /** BOTÓN `?` DE AYUDA · el patrón para CUALQUIER card de gráfico: va en el vértice superior
      derecho, alineado con el título (ver `equiposPanel`). Abre el emergente único con la guía;
      cada ítem es { t, d, m? } y `m` pinta la muestra visual (ver `muestraDe`). */
  function botonAyudaHtml(titulo, items) {
    const lista = [{ t: 'Guía rápida del gráfico' }].concat(items || []);
    return '<button type="button" class="card-ayuda" data-no-print' + popAttrBoton(lista, 'Guía rápida: ' + titulo) + '>?</button>';
  }

  /** El emergente de un partido: su primera línea de título y el resto de detalle. */
  function popFila(f, fmtFecha) {
    const l = tituloFila(f, fmtFecha).split('\n');
    return [{ t: l[0], d: l.slice(1).join('\n') }];
  }

  /** Las etiquetas (o el desvío grande a secas) como ítems del emergente del ⚑. */
  function popEtiquetas(f) {
    const it = (f.etiquetas || []).map(e => ({ t: e.titulo || TITULO_ETIQUETA[e.id] || e.id, d: e.detalle || e.texto || '' }));
    if (!it.length && f.grande) it.push({ t: '⚠️ Desvío grande', d: 'Más de ' + UMBRAL_GRANDE + ' puntos contra lo proyectado' });
    return it;
  }

  /** «la liga tenía 23 partidos previos (hacen falta 34)» → «Faltan partidos previos de la liga: 23 de 34». */
  function motivoCorto(m) {
    const t = String(m || 'sin proyección');
    const r = /^la liga tenía (\d+) partidos previos \(hacen falta (\d+)\)/.exec(t);
    if (r) return 'Faltan partidos previos de la liga: ' + r[1] + ' de ' + r[2];
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  /** El nodo flotante: se arma una vez, en el navegador. Abre con mouseover, foco y toque;
      cierra con ESC, scroll, mouseleave, toque afuera y resize. */
  let popIniciado = false;
  function iniciarPop() {
    if (popIniciado || typeof document === 'undefined' || !document.addEventListener) return;
    popIniciado = true;
    let nodo = null, actual = null, abiertoEn = 0, cierre = null;
    const lanzador = (t) => (t && t.closest ? t.closest('[data-forma-pop]') : null);
    /* El globo es parte de la ayuda: se puede pasar el puntero y deslizarlo. */
    const enNodo = (t) => !!(nodo && t && (t === nodo || (nodo.contains && nodo.contains(t))));
    const seQueda = () => { if (cierre) { clearTimeout(cierre); cierre = null; } };
    function cerrar() { seQueda(); if (nodo) nodo.style.display = 'none'; actual = null; }
    function abrir(el) {
      let items;
      try { items = JSON.parse(el.getAttribute('data-forma-pop')); } catch (e) { return; }
      if (!Array.isArray(items) || !items.length) return;
      if (!nodo) {
        nodo = document.createElement('div');
        nodo.className = 'forma-pop'; nodo.setAttribute('role', 'tooltip'); nodo.setAttribute('data-no-print', '');
        document.body.appendChild(nodo);
      }
      nodo.textContent = '';
      items.forEach((it, i) => {
        const b = document.createElement('div'); b.className = 'forma-pop-t';
        const mu = muestraDe(it.m);
        if (mu) {
          const sp = document.createElement('span'); sp.className = mu.clase; sp.setAttribute('style', mu.estilo); b.appendChild(sp);
          const tx = document.createElement('span'); tx.textContent = String(it.t || ''); b.appendChild(tx);
        } else b.textContent = String(it.t || '');
        if (i) b.style.marginTop = '6px';
        nodo.appendChild(b);
        if (it.d) { const d = document.createElement('div'); d.className = 'forma-pop-d'; d.textContent = String(it.d); nodo.appendChild(d); }
      });
      nodo.style.display = 'block'; nodo.style.visibility = 'hidden'; nodo.style.left = '0px'; nodo.style.top = '0px';
      const r = el.getBoundingClientRect();
      const vw = document.documentElement.clientWidth || 375, vh = document.documentElement.clientHeight || 600;
      nodo.className = 'forma-pop';
      if (nodo.offsetHeight > vh - 12) nodo.className = 'forma-pop forma-pop-larga';
      const w = nodo.offsetWidth, h = nodo.offsetHeight;
      /* Arriba si cabe, si no abajo; y nunca fuera del ancho de la pantalla. */
      let top = r.top - h - 8;
      if (top < 6) top = Math.min(r.bottom + 8, Math.max(6, vh - h - 6));
      const left = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, vw - w - 6));
      nodo.style.left = left + 'px'; nodo.style.top = top + 'px'; nodo.style.visibility = 'visible';
      actual = el; abiertoEn = Date.now();
    }
    document.addEventListener('mouseover', (e) => {
      if (enNodo(e.target)) { seQueda(); return; }
      const el = lanzador(e.target);
      if (el) { seQueda(); if (el !== actual) abrir(el); }
    });
    document.addEventListener('mouseout', (e) => {
      const a = e.relatedTarget;
      if (!actual || (a && (enNodo(a) || (actual.contains && actual.contains(a))))) return;
      if (lanzador(e.target) !== actual && !enNodo(e.target)) return;
      /* Un respiro para cruzar el hueco entre el botón y el globo. */
      /* Afuera de la ventana no hay globo al que ir: cierra ya. */
      if (!a) { cerrar(); return; }
      seQueda(); cierre = setTimeout(cerrar, 250);
    });
    document.addEventListener('focusin', (e) => { const el = lanzador(e.target); if (el) abrir(el); });
    document.addEventListener('focusout', (e) => { if (lanzador(e.target) === actual) cerrar(); });
    document.addEventListener('click', (e) => {
      if (enNodo(e.target)) return;
      const el = lanzador(e.target);
      if (!el) { cerrar(); return; }
      /* En el celular el toque dispara mouseover y después click: sin esta guarda el click lo cerraba al instante. */
      if (el === actual && Date.now() - abiertoEn > 400) cerrar(); else if (el !== actual) abrir(el);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });
    /* Deslizar el propio globo no lo cierra. */
    document.addEventListener('scroll', (e) => { if (!enNodo(e.target)) cerrar(); }, true);
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', cerrar);
  }

  /** Un mini-badge por partido de la ventana, del más viejo al más nuevo: el COLOR es el
      resultado (verde G, rojo P), la FLECHA el nivel del rival en ese momento (▲ alto,
      ▬ medio, ▼ bajo, · sin tercio) y el borde amarillo el desvío grande. */
  function badgesHtml(filas, fmtFecha) {
    const FLECHA = { alto: '▲', medio: '▬', bajo: '▼' };
    return '<span class="forma-badges">' + (filas || []).map((f) => {
      const gano = f.real > 0;
      const flecha = f.tercio ? (FLECHA[f.tercio.valor] || '·') : '·';
      const it = popFila(f, fmtFecha);
      return '<span class="forma-badge" data-forma-badge data-res="' + (gano ? 'G' : 'P') + '" data-tercio="' + (f.tercio ? f.tercio.valor : '') + '" style="background:'
        + (gano ? VERDE : ROJO) + (f.grande ? ';box-shadow:0 0 0 2px #fbbf24' : '') + '"' + popAttr(it, it[0].t + (gano ? ' · ganado' : ' · perdido')) + '>' + flecha + '</span>';
    }).join('') + '</span>';
  }

  /** El rótulo de la cabecera, en la misma línea que el semáforo. «Últimos 4 partidos:» o, con la ventana corta, «Últimos 4 partidos (3 de 4):». */
  function rotuloVentana(incompleta) { return 'Últimos ' + VENTANA + ' partidos' + (incompleta || '') + ':'; }

  /** La ficha de forma sin datos (calculando, falló, sin proyección): mismo marco que las demás. */
  function cabeceraVacia(texto) {
    return '<div class="rend-raiz" style="margin-top:.6rem"><div class="rend-ficha rend-t-nulo" data-forma-cabecera data-forma-vacia>'
      + '<div class="forma-linea" style="display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .55rem;font-size:13px;line-height:1.4">'
      + '<span class="rend-ficha-l" style="white-space:nowrap">' + rotuloVentana('') + '</span><span class="text-muted">' + esc(texto) + '</span></div></div></div>';
  }

  /** La ficha de forma de la cabecera: el mismo lenguaje que las cuatro cards de arriba. */
  function cabeceraHtml(res, resLiga, fmtFecha) {
    if (!res || !res.ventana.n) return cabeceraVacia('Sin proyección todavía (' + motivoVacio(res, resLiga) + ').');
    const v = res.ventana, cal = v.calendario;
    const incompleta = v.incompleta ? ' (' + v.n + ' de ' + VENTANA + ')' : '';
    const sep = '<span class="text-muted" aria-hidden="true">·</span>';
    const pedazos = [];
    let tono = 'nulo';
    if (res.semaforo) {
      const id = res.semaforo.id, fuerte = res.semaforo.fuerte;
      const etiqueta = id === 'alza' ? (fuerte ? 'Claramente por encima de lo esperado' : 'Por encima de lo esperado')
        : id === 'caida' ? (fuerte ? 'Claramente por debajo de lo esperado' : 'Por debajo de lo esperado') : 'En lo esperado';
      tono = id === 'alza' ? 'pos' : id === 'caida' ? 'neg' : 'aviso';
      pedazos.push('<span class="forma-trigger"' + popAttr([{ t: SEMAFORO[id].icono + ' ' + etiqueta + ' · ' + conSigno(v.forma) + ' pts por partido contra lo esperado (últimos ' + v.n + ')', d: explicaSemaforo(res) }], 'Forma: ' + etiqueta) + '>'
        + SEMAFORO[id].icono + ' <strong>' + etiqueta + '</strong> (' + conSigno(v.forma) + ')</span>');
    } else {
      pedazos.push('<span class="text-muted forma-trigger"' + popAttr([{ t: 'Todavía no hay lectura del momento', d: 'Con un solo partido no alcanza para hablar de momento. Desde el segundo partido aparece la lectura.' }], 'Forma sin semáforo') + '>Sin semáforo todavía</span>');
    }
    if (res.volatilidad) {
      const id = res.volatilidad.id;
      const txt = id === 'previsible' ? 'Ritmo previsible' : id === 'montana' ? '🎢 Montaña rusa' : 'Ritmo parejo';
            pedazos.push('<span class="forma-trigger"' + popAttr([{ t: txt.replace('🎢 ', '') + ' · en promedio termina a ' + num(v.mae) + ' pts de lo esperado', d: explicaRitmo(res) }], 'Ritmo: ' + (id === 'previsible' ? 'previsible' : id === 'montana' ? 'montaña rusa' : 'parejo')) + '>' + txt + '</span>');
    }
    /* L/V es la CONDICIÓN y G-P el resultado: «2V-2D» se leía como visitante. */
    pedazos.push('<span class="font-mono" style="white-space:nowrap" title="L: de local · V: de visitante · G-P: ganados y perdidos">' + cal.local + 'L · ' + cal.visitante + 'V · ' + cal.ganados + 'G-' + cal.perdidos + 'P</span>');
    /* El «·» va solo entre semáforo, volatilidad y calendario: el rótulo y los badges se separan por el gap del flex. */
    const textos = pedazos.join(' ' + sep + ' ');
    return '<div class="rend-raiz" style="margin-top:.6rem"><div class="rend-ficha rend-t-' + tono + '" data-forma-cabecera>'
      + '<div class="forma-linea" style="display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .55rem;font-size:13px;line-height:1.4">'
      + '<span class="rend-ficha-l" style="white-space:nowrap">' + rotuloVentana(incompleta) + '</span>'
      + '<span>' + textos + '</span>' + badgesHtml(cal.filas, fmtFecha) + '</div></div></div>';
  }

  /** Las tres celdas (Proy., Real, Desvío) de la pestaña Partidos. Todas del mismo alto: una sola línea. */
  function celdasPartidoHtml(f, motivoSinFila) {
    const td = 'class="py-1.5 pr-3 font-mono text-xs whitespace-nowrap"';
    const raya = (motivo) => '<span class="forma-raya forma-trigger"' + popAttr([{ t: 'Sin proyección', d: motivoCorto(motivo) }], 'Sin proyección: ' + motivoCorto(motivo)) + '>—</span>';
    if (!f || f.desvio === null) {
      const motivo = f ? f.motivo : (motivoSinFila || 'el partido no está en el modelo (le faltan factores o el rival)');
      return '<td ' + td + '>' + raya(motivo) + '</td>'
        + '<td ' + td + '>' + (f ? conSigno(f.real, 0) : '—') + '</td>'
        + '<td ' + td + '>' + raya(motivo) + '</td>';
    }
    const fuente = [{ t: 'Se esperaba ' + esperadoTxt(f.proyectado), d: 'Es lo que pronosticaba el sistema antes del partido, con lo jugado hasta ese momento.' }];
    const items = popEtiquetas(f);
    const bandera = items.length
      ? ' <span class="forma-bandera"' + popAttr(items, items.map(i => i.t).join(' · ')) + ' style="color:#fbbf24">⚑</span>' : '';
    return '<td ' + td + '><span class="forma-trigger"' + popAttr(fuente, 'Se esperaba ' + esperadoTxt(f.proyectado)) + '>' + conSigno(f.proyectado) + '</span></td>'
      + '<td ' + td + '>' + conSigno(f.real, 0) + '</td>'
      + '<td ' + td + ' style="color:' + tonoDe(f.desvio) + '">' + conSigno(f.desvio) + bandera + '</td>';
  }

  /** El bloque de Local / Visitante: el desvío medio de cada condición y el calendario reciente. */
  function condicionHtml(res, resLiga, fmtFecha) {
    if (!res || !res.ventana.n) {
      return '<p class="text-xs text-muted" data-forma-vacia>Sin proyección todavía (' + esc(motivoVacio(res, resLiga)) + ').</p>';
    }
    /* Dentro de ±σ/√n el promedio no se distingue de cero: gris. Verde o rojo
       solo fuera de ese rango (un −1,2 con 15 partidos no es un problema). */
    const sigmaRes = res.sigma || SIGMA_RESPALDO;
    const tonoMedia = (c) => (c.media === null || !c.n || Math.abs(c.media) < sigmaRes / Math.sqrt(c.n) ? '#9ca3af' : tonoDe(c.media));
    const caja = (t, c) => '<div class="bg-surface2/50 rounded-lg p-3" title="' + esc('En verde o rojo solo cuando la diferencia es clara para esa cantidad de partidos; en gris, no se distingue de lo esperado.') + '"><p class="text-[10px] uppercase tracking-wider text-muted font-display">' + t + '</p>'
      + '<p class="font-display text-2xl leading-tight" style="color:' + tonoMedia(c) + '">' + conSigno(c.media) + '</p>'
      + '<p class="text-[11px] text-muted font-mono">' + c.n + ' partido' + (c.n === 1 ? '' : 's') + ' con proyección</p></div>';
    const cal = res.ventana.calendario;
    const filas = cal.filas.slice().reverse().map((f) => {
      const t = f.tercio ? f.tercio.valor + (f.tercio.provisorio ? ' <span class="text-muted" title="Con menos de 3 partidos jugados el puesto todavía no separa a nadie">(provisorio)</span>' : '') : '<span class="text-muted" title="' + esc(f.tercioMotivo || 'sin tercio') + '">—</span>';
      const it = popEtiquetas(f);
      const notas = it.length ? '<span class="forma-bandera"' + popAttr(it, it.map(i => i.t).join(' · ')) + ' style="color:#fbbf24">⚑ ' + it.length + '</span>' : '';
      return '<tr class="border-b border-hairline/40 last:border-0">'
        + '<td class="py-1.5 pr-3 text-xs font-mono whitespace-nowrap">' + esc(fmtFecha ? fmtFecha(f.fecha) : f.fecha) + '</td>'
        + '<td class="py-1.5 pr-3 text-xs">' + esc(f.rivalNombre) + '</td>'
        + '<td class="py-1.5 pr-3 text-xs text-muted">' + f.condicion + '</td>'
        + '<td class="py-1.5 pr-3 text-xs">' + t + '</td>'
        + '<td class="py-1.5 pr-3 font-mono text-xs">' + conSigno(f.real, 0) + '</td>'
        + '<td class="py-1.5 pr-3 font-mono text-xs whitespace-nowrap" style="color:' + tonoDe(f.desvio) + '"><span class="forma-trigger"' + popAttr(popFila(f, fmtFecha), 'Desvío ' + conSigno(f.desvio)) + '>' + conSigno(f.desvio) + '</span></td>'
        + '<td class="py-1.5 text-[11px]">' + notas + '</td></tr>';
    }).join('');
    /* Dos sub-cards del informe (punto 195): los desvíos y el calendario. */
    return '<div data-subcard="equipo.condicion.desvio-condicion"><div class="grid grid-cols-2 gap-3 mb-4">' + caja('Desvío medio de local', res.condicion.L) + caja('Desvío medio de visitante', res.condicion.V) + '</div></div>'
      + '<div data-subcard="equipo.condicion.desvio-calendario">'
      + '<h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Calendario reciente · últimos ' + cal.n + ' con proyección</h5>'
      + '<div class="scrollbox"><table class="w-full text-left"><thead><tr class="text-[10px] uppercase tracking-wider text-muted">'
      + '<th class="pb-1 pr-3">Fecha</th><th class="pb-1 pr-3">Rival</th><th class="pb-1 pr-3">Cond.</th><th class="pb-1 pr-3">Tercio</th>'
      + '<th class="pb-1 pr-3">Result.</th><th class="pb-1 pr-3">Desvío</th><th class="pb-1">Notas</th></tr></thead><tbody>' + filas + '</tbody></table></div>'
      + '<p class="text-[11px] text-muted mt-3 leading-snug">Desvío = margen real − margen proyectado por el modelo con lo jugado hasta la jornada anterior, desde el lado del equipo. '
      + 'El tercio es el del rival en la tabla de ESE día. Tocá un desvío o un ⚑ para ver el detalle.</p></div>';
  }

  iniciarPop();

  return {
    VENTANA, UMBRAL_GRANDE, MIN_PREVIOS_BASE, MIN_FILAS_SIGMA, SIGMA_RESPALDO, K_PREVISIBLE, K_MONTANA, DIAS_CONGELADA,
    DIAS_JORNADA, BAJA_PRESENCIA, TRIPLES_Z, minPreviosDe, tercioDe, tercioDeInfo, puestoPorVictorias, proyectarLiga, sigmaDe, semaforoDe, volatilidadDe,
    etiquetasDe, resumir, deLiga, deLigaCacheada, deEquipo, lectura, tituloFila, explicaSemaforo, explicaRitmo, esperadoTxt, termometroDatos, conSigno,
    cabeceraHtml, cabeceraVacia, rotuloVentana, botonAyudaHtml, popAttrBoton, muestraDe, badgesHtml, celdasPartidoHtml, condicionHtml, motivoVacio, motivoCorto, hashDe, popAttr, popFila, popEtiquetas, iniciarPop,
    NOMBRE_ETIQUETA, TITULO_ETIQUETA,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_FORMA;
