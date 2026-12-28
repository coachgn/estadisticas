/* =====================================================================
   SGADD · RESUMEN DEL EQUIPO · el motor (punto 195)

   «¿Cómo llega hoy el equipo y qué se le viene?». Puro: entra un índice,
   partidos y listas, salen números. No toca `document` ni decide qué se ve
   (eso es `sgadd-resumenui.js`).

   No es un modelo nuevo: las proyecciones salen de
   `SGADD_4F.simularEnfrentamiento` y acá solo se ADAPTAN a los próximos
   partidos del equipo (`simular`).
   ===================================================================== */
const SGADD_RESUMEN = (function () {
  'use strict';

  const PROXIMOS = 4;                 // cuántos partidos se proyectan
  const MASA_NORMAL = 0.75;           // «lo normal»: al menos el 75 % de la probabilidad
  const MIN_PARTIDOS_VENTANA = 8;     // con menos, «Últimos 4» no se compara contra la temporada
  
  const esNum = (v) => typeof v === 'number' && isFinite(v);

  function f4() { return (typeof SGADD_4F !== 'undefined') ? SGADD_4F : require('./sgadd-4factores.js'); }

  const normNombre = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

  /* El primer apellido entero: «TAMBUCCI YABEN, LUCIANO» es TAMBUCCI, pero
     «DI MUCCIO» y «DE LA CRUZ» no se parten en la partícula. */
  const PARTICULAS = ['DE', 'DEL', 'DA', 'DI', 'DOS', 'LA', 'LAS', 'LOS', 'LE', 'VAN', 'VON', 'DER', 'SAN', 'SANTA', 'MC', 'MAC'];
  function primerApellido(nombre) {
    const p = String(nombre || '').split(',')[0].trim().split(/\s+/);
    let i = 0;
    while (i < p.length - 1 && PARTICULAS.indexOf(normNombre(p[i])) !== -1) i++;
    return p.slice(0, i + 1).join(' ');
  }

  /** Map(nombre → cómo se lo nombra). Con dos iguales va el apellido entero,
      y si aun así coinciden, la inicial. */
  function apellidos(nombres) {
    const out = new Map();
    const repetidos = (f) => {
      const n = new Map();
      (nombres || []).forEach(x => n.set(normNombre(f(x)), (n.get(normNombre(f(x))) || 0) + 1));
      return (x) => n.get(normNombre(f(x))) > 1;
    };
    const entero = (x) => String(x || '').split(',')[0].trim();
    const dobleCorto = repetidos(primerApellido), dobleEntero = repetidos(entero);
    (nombres || []).forEach((x) => {
      const inicial = String(x || '').split(',')[1];
      out.set(x, !dobleCorto(x) ? primerApellido(x) : !dobleEntero(x) || !inicial || !inicial.trim() ? entero(x)
        : entero(x) + ' ' + inicial.trim().charAt(0) + '.');
    });
    return out;
  }

  /** Los minutos que libera una baja, en enteros que CIERRAN con su total
      (restos mayores). Devuelve solo a quien suma 1 o más. */
  function minutosEnteros(reparto) {
    const l = (reparto || []).filter(x => esNum(x.minExtra) && x.minExtra > 0)
      .map(x => ({ nombre: x.nombre, v: Math.floor(x.minExtra), resto: x.minExtra - Math.floor(x.minExtra) }));
    let faltan = Math.round((reparto || []).reduce((a, x) => a + (esNum(x.minExtra) ? x.minExtra : 0), 0)) - l.reduce((a, x) => a + x.v, 0);
    l.slice().sort((a, b) => b.resto - a.resto).forEach((x) => { if (faltan > 0) { x.v++; faltan--; } });
    return l.filter(x => x.v >= 1).map(x => ({ nombre: x.nombre, min: x.v }));
  }

  /* =====================================================================
     1 · LA DISTRIBUCIÓN DE VICTORIAS
     ===================================================================== */

  /** P(ganar k de n) con probabilidades distintas por partido (Poisson binomial). */
  function distribucion(ps) {
    if (!Array.isArray(ps) || !ps.length || !ps.every(p => esNum(p) && p >= 0 && p <= 1)) return null;
    let d = [1];
    ps.forEach((p) => {
      const s = new Array(d.length + 1).fill(0);
      d.forEach((v, k) => { s[k] += v * (1 - p); s[k + 1] += v * p; });
      d = s;
    });
    return { dist: d, n: ps.length, esperadas: ps.reduce((a, p) => a + p, 0) };
  }

  /** El tramo contiguo más chico alrededor del resultado más probable que
      junta `umbral` de probabilidad. Acepta el objeto de `distribucion` o
      el array. */
  function rango(dist, umbral) {
    const d = dist && dist.dist ? dist.dist : dist;
    if (!Array.isArray(d) || !d.length) return null;
    const n = d.length - 1;
    const u = esNum(umbral) ? umbral : MASA_NORMAL;
    const esperado = d.reduce((a, p, k) => a + p * k, 0);
    let moda = 0;
    d.forEach((p, k) => {
      if (p > d[moda] + 1e-12 || (Math.abs(p - d[moda]) <= 1e-12 && Math.abs(k - esperado) < Math.abs(moda - esperado))) moda = k;
    });
    let desde = moda, hasta = moda, masa = d[moda];
    while (masa < u - 1e-9 && (desde > 0 || hasta < n)) {
      const izq = desde > 0 ? d[desde - 1] : -1, der = hasta < n ? d[hasta + 1] : -1;
      if (der > izq) { hasta++; masa += der; } else { desde--; masa += izq; }
    }
    return { moda: moda, desde: desde, hasta: hasta, masa: masa, n: n };
  }

  const record = (k, n) => k + '-' + (n - k);

  /* =====================================================================
     2 · DESCANSO, GIRA Y CONCENTRACIÓN DE MINUTOS · contexto, no predicción
     ===================================================================== */

  const DIA = 86400000;
  const msDe = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
  };
  const diasEntre = (a, b) => (a === null || b === null) ? null : Math.round((b - a) / DIA);

  /** `mios`: los partidos del equipo en orden, como los da la agenda del
      Fixture ({ fecha ISO, jugado, esLocal }). */
  function contextoCalendario(mios, hoy) {
    const lista = (mios || []).filter(p => msDe(p.fecha) !== null).slice().sort((a, b) => msDe(a.fecha) - msDe(b.fecha));
    const h = msDe(hoy);
    const jugadoYa = (p) => !!p.jugado || msDe(p.fecha) < h;
    const previos = lista.filter(jugadoYa);
    const anterior = previos.length ? previos[previos.length - 1] : null;
    const proximo = lista.find(p => !p.jugado && msDe(p.fecha) >= h) || null;
    let visitas = 0;
    if (proximo && proximo.esLocal === false) {
      for (let i = lista.indexOf(proximo); i >= 0 && lista[i].esLocal === false; i--) visitas++;
    }
    return {
      anterior: anterior, proximo: proximo,
      diasDesde: anterior ? diasEntre(msDe(anterior.fecha), h) : null,
      diasHasta: proximo ? diasEntre(h, msDe(proximo.fecha)) : null,
      visitasSeguidas: visitas,
    };
  }

  /** % de los minutos de la ventana que juegan los 5 de más minutos.
      `jugadores`: filas con MIN (por partido) y PJ. */
  function concentracion(jugadores) {
    const tot = (jugadores || []).map(j => (esNum(j['MIN']) && esNum(Number(j['PJ']))) ? j['MIN'] * Number(j['PJ']) : 0)
      .filter(v => v > 0).sort((a, b) => b - a);
    if (tot.length < 5) return null;
    const todo = tot.reduce((a, v) => a + v, 0);
    return { pct: 100 * tot.slice(0, 5).reduce((a, v) => a + v, 0) / todo, jugadores: tot.length };
  }

  /* =====================================================================
     3 · QUÉ CAMBIÓ, CON EL RUIDO DE VERDAD

     La banda fija de la muestra (12 %/√n) daba entre 38 y 76 % de falsos
     cambios sorteando 4 partidos al azar: cada métrica tiene su propio vaivén.
     Acá se mide el de ESA métrica en ESE equipo o jugador, partido a partido.

     Cada métrica es un cociente de sumas (así la arma el índice), así que la
     serie son pares { n, d } y el desvío es el del estimador de razón:
     s² = Σ(n − X·d)² / (k − 1) / d̄². Con d = 1 es el desvío de siempre. Se
     eligió esto y no un remuestreo: no tiene semilla que fijar y con la misma
     entrada da siempre lo mismo. `test-resumen.js` sortea 4 partidos en toda
     la demo y exige ≤ 15 % de falsos.
     ===================================================================== */

  const Z = 1.5;          // dos colas: ~13 % de falsos con el vaivén normal
  /* «En alza» mira tres métricas a la vez: con 1,5 la unión daba 15,6 % de
     falsos en la demo, así que cada una pide un poco más. */
  const Z_ALZA = 1.65;
  const MIN_SERIE = MIN_PARTIDOS_VENTANA;

  const nn = (v) => {
    if (typeof SGADD !== 'undefined' && SGADD.num) return SGADD.num(v);
    return esNum(v) ? v : null;
  };
  const suma = (a, b) => (a === null || b === null) ? null : a + b;

  /* [columna, denominador de esa tasa en la fila]. Sin columna de
     denominador, cada partido pesa igual. */
  const DEN = {
    'eFG%': (f) => nn(f.TCI), 'T3%': (f) => nn(f.T3I), 'T2%': (f) => nn(f.T2I), 'T1%': (f) => nn(f.T1I),
    'PPP': (f) => nn(f.PLAYS), 'PePP%': (f) => nn(f.PLAYS), 'RTL%': (f) => nn(f.TCI),
    'RO%': (f) => suma(nn(f.RO), nn(f.RDopp)), 'RD%': (f) => suma(nn(f.RD), nn(f.ROopp)),
    'TS%': (f) => { const a = nn(f.TCI), b = nn(f.T1I); return a === null || b === null ? null : 2 * (a + 0.44 * b); },
    'USG%': (f) => nn(f.MIN),
  };
  /* Las métricas «del rival» son la métrica propia leída en la otra fila. */
  const DEL_RIVAL = { 'eFG Opp%': 'eFG%', 'PP Opp%': 'PePP%', 'RTL Opp%': 'RTL%', 'RO Opp%': 'RO%' };
  const RATINGS = ['RTNG OFF', 'RTNG DEF', 'NET RTNG'];

  /** Un partido como { n, d }, o null sin dato. */
  function punto(k, f) {
    if (!f) return null;
    if (k === 'AST-PP') {
      const a = nn(f.AST), pp = nn(f.PP);
      return a === null || pp === null ? null : { n: a, d: pp };
    }
    const v = nn(f[k]);
    if (v === null) return null;
    if (!DEN[k]) return { n: v, d: 1 };
    const d = DEN[k](f);
    return d === null || !(d > 0) ? null : { n: v * d, d: d };
  }

  /** La serie de una métrica de equipo, partido a partido. */
  function serieEquipo(idx, e, k) {
    const out = [];
    (e && e.partidos || []).forEach((p) => {
      let x = null;
      if (RATINGS.indexOf(k) !== -1) {
        const f = p.__id && e.factoresPorId ? e.factoresPorId.get(p.__id) : null;
        const pos = nn(p.POS) || (nn(p.PLAYS) !== null ? nn(p.PLAYS) - (nn(p.RO) || 0) : null);
        const v = f ? nn(f[k]) : null;
        if (v !== null && pos > 0) x = { n: v * pos, d: pos };
      } else if (DEL_RIVAL[k]) {
        const partido = p.__id && idx.partido ? idx.partido(p.__id) : null;
        const otro = partido ? partido.lados.filter(l => l.equipo.clave !== e.clave)[0] : null;
        if (otro) x = punto(DEL_RIVAL[k], otro.fila);
      } else x = punto(k, p);
      if (x) out.push(x);
    });
    return out;
  }

  /** La serie de una métrica de jugador a partir de sus filas de partido. */
  const serieJugador = (filas, k) => (filas || []).map(f => punto(k, f)).filter(Boolean);

  /** { valor, s, n } de una serie, o null sin con qué medir el vaivén. */
  function vaiven(serie) {
    const l = serie || [];
    const n = l.length;
    if (n < 2) return null;
    const sn = l.reduce((a, x) => a + x.n, 0), sd = l.reduce((a, x) => a + x.d, 0);
    if (!(sd > 0)) return null;
    const X = sn / sd, dm = sd / n;
    const s2 = l.reduce((a, x) => a + (x.n - X * x.d) * (x.n - X * x.d), 0) / (n - 1) / (dm * dm);
    return { valor: X, s: Math.sqrt(s2), n: n };
  }

  /** Una métrica en una ventana de `m` partidos contra los `v.n` de la serie.
      Con menos de 8 partidos no hay respuesta: ni flecha ni «estable». */
  function cambio(u4, temporada, invertida, v, m, z) {
    const k = esNum(m) ? m : 4;
    if (!esNum(u4) || !esNum(temporada) || !v || !esNum(v.s) || v.n < MIN_SERIE || k < 1 || k >= v.n) return null;
    const delta = u4 - temporada;
    const banda = (z || Z) * v.s * Math.sqrt(1 / k - 1 / v.n);
    if (Math.abs(delta) <= banda + 1e-12) return { estado: 'estable', delta: delta };
    return { estado: (invertida ? delta < 0 : delta > 0) ? 'mejora' : 'empeora', delta: delta };
  }

  /** ¿La distancia con la liga supera el error de la temporada (s/√n)? */
  function lejosDeLaLiga(valor, liga, v) {
    return !!(esNum(valor) && esNum(liga) && v && esNum(v.s) && v.n >= 2
      && Math.abs(valor - liga) > v.s / Math.sqrt(v.n) + 1e-12);
  }

  /* El mismo dato visto desde los dos lados: se muestra uno solo. */
  const COMPLEMENTOS = [['RD%', 'RO Opp%']];
  const sinRepetidos = (lista, vistos) => (lista || []).filter((it) => {
    const par = COMPLEMENTOS.filter(p => p.indexOf(it.clave) !== -1)[0] || [it.clave];
    if (par.some(k => vistos.has(k))) return false;
    vistos.add(it.clave);
    return true;
  });

  /* «En alza»: sube TS%, USG% o minutos por encima de su propio vaivén y
     ninguna de las otras dos cae por encima de él. El TS% pide volumen: con
     pocos tiros en la ventana no dice nada ni para un lado ni para el otro. */
  const PICOS = [['MIN', 'minutos'], ['TS%', 'TS%'], ['USG%', 'USG%']];
  const MIN_TIROS_TS = 20;   // tiros de campo + libres en la ventana

  function enAlzaDe(filas, ventana) {
    const m = (ventana || []).length;
    if (m < 3) return null;
    const subas = [];
    let cae = false;
    PICOS.forEach(([k, label]) => {
      if (k === 'TS%' && ventana.reduce((a, f) => a + (nn(f.TCI) || 0) + (nn(f.T1I) || 0), 0) < MIN_TIROS_TS) return;
      const v = vaiven(serieJugador(filas, k)), u = vaiven(serieJugador(ventana, k));
      if (!v || !u) return;
      const c = cambio(u.valor, v.valor, false, v, m, Z_ALZA);
      if (!c) return;
      if (c.estado === 'empeora') cae = true;
      if (c.estado === 'mejora') subas.push({ k: k, label: label, antes: v.valor, ahora: u.valor, peso: v.valor ? c.delta / Math.abs(v.valor) : 0 });
    });
    return (!cae && subas.length) ? subas : null;
  }

  /* Los partidos con y sin estadísticas en su orden, con la misma regla que
     la racha (`rachaConManuales`): por fecha, sin fecha al final, y en el
     mismo día primero el que tiene box score. */
  function aTiempo(f) {
    if (f instanceof Date) return isFinite(f.getTime()) ? f.getTime() : null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '').trim());
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
    const t = Date.parse(f);
    return isFinite(t) ? t : null;
  }

  /** `partidos`: [{ fecha, gano, a, b, rival }] con box score; `manuales`: la
      `detalleManual` de la tabla. */
  function historia(partidos, manuales) {
    const uno = (p, k, i) => ({ t: aTiempo(p.fecha), k: k, i: i, gano: !!p.gano, a: p.a, b: p.b, rival: p.rival || '', manual: k === 1 });
    const l = (partidos || []).map((p, i) => uno(p, 0, i)).concat((manuales || []).filter(Boolean).map((d, j) => uno(
      { fecha: d.fecha, gano: d.gano, a: d.puntosPropios, b: d.puntosRival, rival: d.rival }, 1, j)));
    return l.sort((x, y) => {
      if (x.t !== null && y.t !== null) return (x.t - y.t) || (x.k - y.k) || (x.i - y.i);
      if (x.t !== null) return -1;
      if (y.t !== null) return 1;
      return (x.k - y.k) || (x.i - y.i);
    });
  }

  /* =====================================================================
     4 · EL ESCENARIO · bajas y proyección de los próximos partidos
     ===================================================================== */

  /** La base del buzón con los interruptores de la tabla encima.
      `overrides`: Map(nombre normalizado → { nombre, juega }). */
  function bajasEfectivas(base, overrides) {
    const ov = overrides || new Map();
    const out = (base || []).filter(b => { const o = ov.get(normNombre(b.nombre)); return !(o && o.juega); });
    ov.forEach((o, k) => {
      if (!o.juega && !out.some(b => normNombre(b.nombre) === k)) out.push({ nombre: o.nombre });
    });
    return out;
  }

  /** En qué se aparta el escenario de la base: { sin: [], con: [], activo }. */
  function cambiosDeEscenario(base, overrides) {
    const enBase = new Set((base || []).map(b => normNombre(b.nombre)));
    const sin = [], con = [];
    (overrides || new Map()).forEach((o, k) => {
      if (!o.juega && !enBase.has(k)) sin.push(o.nombre);
      if (o.juega && enBase.has(k)) con.push(o.nombre);
    });
    return { sin: sin, con: con, activo: !!(sin.length || con.length) };
  }

  const cache = new WeakMap();   // idx → Map(cruce + bajas → resultado)
  const firma = (bajas) => (bajas || []).map(b => normNombre(b.nombre)
    + (b.onOff && esNum(b.onOff.dif) ? '@' + b.onOff.dif : '')).sort().join(',');

  function cruce(idx, local, visitante, bajasL, bajasV, n, reemplazo) {
    let m = cache.get(idx);
    if (!m) { m = new Map(); cache.set(idx, m); }
    const k = [local, visitante, firma(bajasL), firma(bajasV), n || '', reemplazo ? JSON.stringify(reemplazo) : ''].join('|');
    if (!m.has(k)) {
      m.set(k, f4().simularEnfrentamiento(idx, local, visitante,
        { bajasLocal: bajasL, bajasVisitante: bajasV, n: n, reemplazo: reemplazo || undefined }));
    }
    return m.get(k);
  }

  /**
   * Los próximos partidos del equipo `clave` pasados por el Simulador.
   * `partidos`: [{ rivalClave, esLocal, ... }]; `bajas`: las propias;
   * `bajasDe(rivalClave)`: las del rival. La distribución sale SOLO si todos
   * se pueden proyectar: con uno sin proyección, «2-2» sería otra cosa.
   */
  function simular(o) {
    const idx = o && o.idx;
    const partidos = ((o && o.partidos) || []).slice(0, PROXIMOS);
    const filas = partidos.map((p) => {
      if (!idx || !idx.get(p.rivalClave)) return { partido: p, ok: false, motivo: 'El rival no está en esta zona o no tiene partidos cargados.' };
      const rival = o.bajasDe ? o.bajasDe(p.rivalClave) : [];
      const r = p.esLocal ? cruce(idx, o.clave, p.rivalClave, o.bajas, rival, o.n, o.reemplazo)
        : cruce(idx, p.rivalClave, o.clave, rival, o.bajas, o.n, o.reemplazo);
      if (!r || !r.ok) return { partido: p, ok: false, motivo: (r && r.motivo) || 'Sin muestra para proyectar el cruce.' };
      /* El margen del MODELO y no `r.margen`: el desempate del marcador puede
         darle vuelta el signo y el Δ dejaría de ser el de las bajas. */
      const margen = r.bajas ? r.bajas.margenConBajas : r.margen;
      return { partido: p, ok: true, p: p.esLocal ? r.confianza : 1 - r.confianza, margen: p.esLocal ? margen : -margen,
        impacto: r.bajas ? (p.esLocal ? r.bajas.local : r.bajas.visitante) : null };
    });
    const ok = filas.filter(f => f.ok);
    const completo = !!filas.length && ok.length === filas.length;
    const d = completo ? distribucion(ok.map(f => f.p)) : null;
    return {
      filas: filas, n: filas.length, faltan: filas.length - ok.length, completo: completo,
      distribucion: d, rango: d ? rango(d) : null,
      margenMedio: ok.length ? ok.reduce((a, f) => a + f.margen, 0) / ok.length : null,
      /* Lo que las bajas propias le cuestan al equipo: es del equipo, igual en
         todos los cruces. */
      propias: (ok.filter(f => f.impacto)[0] || {}).impacto || null,
    };
  }

  return {
    PROXIMOS, MASA_NORMAL, MIN_PARTIDOS_VENTANA, normNombre, primerApellido, apellidos, minutosEnteros,
    distribucion, rango, record,
    contextoCalendario, concentracion, historia,
    Z, Z_ALZA, MIN_TIROS_TS, MIN_SERIE, serieEquipo, serieJugador, vaiven, cambio, lejosDeLaLiga, sinRepetidos, enAlzaDe,
    bajasEfectivas, cambiosDeEscenario, simular,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_RESUMEN;
