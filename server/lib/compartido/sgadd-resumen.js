/* ARCHIVO GENERADO · NO EDITAR ACÁ.
 *
 * Copia mecánica de js/sgadd-resumen.js, que es la fuente de verdad.
 * Existe porque Vercel despliega con raíz en `server/` y no sube el
 * resto del repo. Para regenerar:
 *
 *     node server/bin/sincronizar-compartido.js
 *
 * `test-backend.js` falla si este archivo difiere del original.
 */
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
    'USG%': (f) => nn(f.MIN), 'TC%': (f) => nn(f.TCI),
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

  /* =====================================================================
     5 · % DE ACIERTOS · qué puntos da o cuesta la puntería

     El índice trae los porcentajes como FRACCIÓN (0,48) y los intentos por
     partido: (acierto − mediana) × intentos × valor ya son puntos.
     ===================================================================== */

  /* [métrica, rótulo, valor del tiro, intentados, convertidos] */
  const TIROS = [['T2%', '2P', 2, 'T2I', 'T2C'], ['T3%', '3P', 3, 'T3I', 'T3C'], ['T1%', 'TL', 1, 'T1I', 'T1C']];

  function puntosPorPunteria(pct, liga, intentos, valor) {
    if (!esNum(pct) || !esNum(liga) || !esNum(intentos) || !(intentos > 0) || !esNum(valor)) return null;
    return (pct - liga) * intentos * valor;
  }

  /* Menos de medio punto por partido es ruido: se lee «igual que la liga» y
     no se pinta de verde ni de rojo. */
  const UMBRAL_PUNTOS = 0.5;
  /** 'igual' | 'suma' | 'resta', sobre el número que se muestra (1 decimal). */
  function lecturaPuntos(p) {
    if (!esNum(p)) return null;
    const r = Number(p.toFixed(1));
    return Math.abs(r) < UMBRAL_PUNTOS ? 'igual' : r > 0 ? 'suma' : 'resta';
  }

  /** `lee(métrica)` → lo que devuelve `idx.leer` ({ valor, tipo }) o null.
      `ref` es la misma lectura sobre el índice que da la mediana de la liga
      (con «Últimos 4», la temporada). */
  function aciertos(lee, ref) {
    const una = (k, kI, kC) => {
      const r = lee(k), i = lee(kI), c = lee(kC), m = (ref || lee)(k);
      const intentos = i && esNum(i.valor) ? i.valor : null;
      /* Sin intentos el porcentaje no dice nada: ni 0 % ni marca. */
      return { k: k, intentos: intentos, convertidos: c && esNum(c.valor) ? c.valor : null,
        pct: r && esNum(r.valor) && intentos !== 0 ? r.valor : null, liga: m && esNum(m.tipo) ? m.tipo : null };
    };
    const filas = TIROS.map(([k, label, valor, kI, kC]) => {
      const x = una(k, kI, kC);
      return Object.assign(x, { label: label, valor: valor, puntos: puntosPorPunteria(x.pct, x.liga, x.intentos, valor) });
    });
    /* El resumen de campo SUMA 2P y 3P (un tiro de campo no vale siempre lo
       mismo). Un tiro que no se intentó no sumó ni restó: aporta 0. */
    const tc = una('TC%', 'TCI', 'TCC');
    /* Se suma lo que las filas MUESTRAN (un decimal): la cuenta cierra a ojo. */
    const partes = filas.slice(0, 2).map(f => f.intentos === 0 ? 0 : f.puntos === null ? null : Number(f.puntos.toFixed(1)));
    Object.assign(tc, { label: 'TC', puntos: tc.pct !== null && partes.every(p => p !== null) ? partes[0] + partes[1] : null });
    return { filas: filas, campo: tc };
  }

  /* =====================================================================
     6 · EL TABLERO PERSONALIZADO (vuelta 4)

     Puro: qué widgets hay, en qué orden y de qué ancho. De dónde se lee y
     dónde se guarda lo decide la vista, así que pasar mañana el guardado a
     la cuenta no toca esto.
     ===================================================================== */

  const VERSION_TABLERO = 1;
  const ANCHOS = [4, 6, 8, 12];   // ⅓ · ½ · ⅔ · completo, de 12 columnas
  const COLUMNAS = 12;

  /* En el orden del tablero original de escritorio, con sus anchos. */
  const WIDGETS = [
    { id: 'forma', label: 'Forma', ancho: 8 },
    { id: 'descanso', label: 'Descanso', ancho: 4 },
    { id: 'proximos', label: 'Próximos ' + PROXIMOS, ancho: 6 },
    { id: 'calendario', label: 'Calendario de liga', ancho: 6 },
    { id: 'sostener', label: 'Sostener · Corregir', ancho: 5 },
    { id: 'tiro', label: 'De dónde tira · % de las plays', ancho: 3 },
    { id: 'aciertos', label: '% de aciertos', ancho: 4 },
    { id: 'plantel', label: 'Plantel', ancho: 8 },
    { id: 'cruce', label: 'Próximo partido', ancho: 4 },
  ];
  const propios = () => WIDGETS.map(w => w.id);
  const anchoValido = (a) => Number.isInteger(a) && a >= 3 && a <= COLUMNAS;
  const nuevoTablero = (orden, conocidos) => ({ v: VERSION_TABLERO, orden: orden, propios: conocidos });

  /** El tablero original como lista. En el teléfono el cruce se lee antes que
      el plantel: se personaliza partiendo de lo que se está viendo. */
  function tableroInicial(movil) {
    const l = WIDGETS.map(w => ({ id: w.id, ancho: w.ancho }));
    if (movil) l.splice(l.length - 2, 2, l[l.length - 1], l[l.length - 2]);
    return nuevoTablero(l, propios());
  }

  /* Las cards que se partieron en piezas (punto 195): un tablero guardado con
     el id viejo se convierte en sus piezas, en el mismo lugar. */
  const piezas = (ancho, ids) => ids.map(id => ({ id: id, ancho: ancho }));
  const IDS_VIEJOS = {
    /* La card de Rotación de las cuentas de box score pasó a Plantel (punto 196). */
    'equipo.box.minutos': piezas(12, ['equipo.plantel.minutos']),
    'equipo.ficha.conclusiones': [].concat(piezas(12, ['equipo.diagnostico.encabezado']),
      piezas(4, ['equipo.diagnostico.sostener', 'equipo.diagnostico.ajustes', 'equipo.diagnostico.quiebre']),
      piezas(12, ['equipo.diagnostico.dimensiones', 'equipo.diagnostico.proyeccion', 'equipo.diagnostico.matriz',
        'equipo.diagnostico.momentos', 'equipo.diagnostico.tipos', 'equipo.diagnostico.prescripciones'])),
    'equipo.partidos': piezas(12, ['equipo.partidos.tabla']),
    'equipo.ofensiva.convertidos': piezas(6, ['equipo.ofensiva.convertidos-equipo', 'equipo.ofensiva.convertidos-liga']),
    'equipo.ofensiva.tablas': piezas(6, ['equipo.ofensiva.tablas-eficiencia', 'equipo.ofensiva.tablas-tiro']),
    'equipo.defensiva.tablas': piezas(6, ['equipo.defensiva.tablas-factores', 'equipo.defensiva.tablas-rebote']),
    'equipo.4factores.tablas': piezas(6, ['equipo.4factores.tablas-of', 'equipo.4factores.tablas-def']),
    'equipo.condicion.desvio': piezas(12, ['equipo.condicion.desvio-condicion', 'equipo.condicion.desvio-calendario']),
    'equipo.pbp.quintetos': piezas(12, ['equipo.pbp.quintetos-destacados', 'equipo.pbp.quintetos-todas']),
    'equipo.tiro.mapa': piezas(12, ['equipo.tiro.mapa-zonas', 'equipo.tiro.mapa-diagnostico']),
  };

  /** Lo guardado (texto u objeto) → tablero sano, o null = el original. Los
      ids que no se conocen SE CONSERVAN: pueden volver con otro plan. */
  function normalizarTablero(crudo) {
    let t = crudo;
    if (typeof t === 'string') { try { t = JSON.parse(t); } catch (e) { return null; } }
    if (!t || t.v !== VERSION_TABLERO || !Array.isArray(t.orden)) return null;
    const vistos = new Set();
    const orden = [];
    const poner = (id, ancho) => {
      if (vistos.has(id)) return;
      vistos.add(id);
      orden.push({ id: id, ancho: ancho });
    };
    t.orden.forEach((x) => {
      if (!x || typeof x.id !== 'string' || !x.id) return;
      if (Object.prototype.hasOwnProperty.call(IDS_VIEJOS, x.id)) IDS_VIEJOS[x.id].forEach(p => poner(p.id, p.ancho));
      else poner(x.id, anchoValido(x.ancho) ? x.ancho : 6);
    });
    return nuevoTablero(orden.slice(0, MAX_WIDGETS), Array.isArray(t.propios) ? t.propios.filter(x => typeof x === 'string') : propios());
  }

  /* ---------- lo que se guarda en la cuenta ---------- */

  /* Entra el catálogo entero (52 de Equipos y los propios): un id viejo que hoy
     son varias piezas no puede dejar widgets afuera por el tope. */
  const MAX_WIDGETS = 64;
  const ID_WIDGET = /^[a-z0-9_-]+(\.[a-z0-9_-]+){0,3}$/i;
  const idSano = (id) => typeof id === 'string' && id.length <= 60 && ID_WIDGET.test(id);
  /* Los elegibles más los de fábrica: el tablero original usa 3 y 5. */
  const anchoGuardable = (a) => ANCHOS.indexOf(a) !== -1 || WIDGETS.some(w => w.ancho === a);

  /** Lo que el SERVIDOR acepta: `{ orden, propios }` solo con lo que tiene
      forma de tablero, o null si no llegó un tablero. `orden: null` es
      «volver al original» y es válido. */
  function paraGuardar(crudo) {
    if (!crudo || typeof crudo !== 'object' || !(crudo.orden === null || Array.isArray(crudo.orden))) return null;
    const conocidos = (Array.isArray(crudo.propios) ? crudo.propios : []).filter(idSano).slice(0, MAX_WIDGETS);
    if (crudo.orden === null) return { orden: null, propios: conocidos };
    const vistos = new Set();
    const orden = [];
    crudo.orden.forEach((x) => {
      if (orden.length >= MAX_WIDGETS || !x || !idSano(x.id) || vistos.has(x.id)) return;
      vistos.add(x.id);
      orden.push({ id: x.id, ancho: anchoGuardable(x.ancho) ? x.ancho : 6 });
    });
    return { orden: orden, propios: conocidos };
  }

  /** Pone `id` antes (o después) de `destino`. */
  function moverA(t, id, destino, despues) {
    const item = t.orden.filter(x => x.id === id)[0];
    if (!item || id === destino) return t;
    const resto = t.orden.filter(x => x.id !== id);
    const j = resto.map(x => x.id).indexOf(destino);
    if (j === -1) return t;
    resto.splice(despues ? j + 1 : j, 0, item);
    return nuevoTablero(resto, t.propios);
  }

  /** Un lugar antes (-1) o después (+1) entre los que SE VEN. */
  function mover(t, id, paso, visibles) {
    const l = visibles || t.orden.map(x => x.id);
    const i = l.indexOf(id);
    const destino = i === -1 ? undefined : l[i + paso];
    return destino === undefined ? t : moverA(t, id, destino, paso > 0);
  }

  function agregar(t, id, ancho) {
    if (t.orden.some(x => x.id === id) || t.orden.length >= MAX_WIDGETS) return t;
    /* Lo que la persona ya agregó una vez deja de ser «Nuevo». */
    const conocidos = propios().indexOf(id) !== -1 && t.propios.indexOf(id) === -1 ? t.propios.concat([id]) : t.propios;
    return nuevoTablero(t.orden.concat([{ id: id, ancho: anchoValido(ancho) ? ancho : 6 }]), conocidos);
  }

  const quitar = (t, id) => nuevoTablero(t.orden.filter(x => x.id !== id), t.propios);

  const cambiarAncho = (t, id, ancho) => ANCHOS.indexOf(ancho) === -1 ? t
    : nuevoTablero(t.orden.map(x => x.id === id ? { id: id, ancho: ancho } : x), t.propios);

  /** Widgets propios que no existían cuando se guardó: no se meten solos. */
  const widgetsNuevos = (t) => !t ? [] : propios().filter(id => t.propios.indexOf(id) === -1 && !t.orden.some(x => x.id === id));

  /* ---------- el catálogo de Equipos ---------- */

  const GRUPOS = ['general', 'personalidad', '4factores', 'condicion', 'ofensiva', 'defensiva', 'plantel', 'diagnostico', 'partidos'];
  const PIEZAS_DIAGNOSTICO = ['encabezado', 'sostener', 'ajustes', 'quiebre', 'dimensiones', 'proyeccion', 'matriz',
    'momentos', 'tipos', 'prescripciones'].map(x => 'equipo.diagnostico.' + x);
  /* Sub-cards que se calculan contra la temporada (la forma contra lo
     proyectado, el diagnóstico): con 4 partidos no dicen nada. */
  const DE_TEMPORADA = ['equipo.general.termometro', 'equipo.condicion.desvio-condicion', 'equipo.condicion.desvio-calendario',
    'equipo.partidos.tabla',
    /* Los minutos partido a partido piden muestra (punto 196). */
    'equipo.plantel.minutos'].concat(PIEZAS_DIAGNOSTICO);
  /* Del play-by-play, solo las que se sostienen solas al podar el resto. Las
     rotaciones no: sus controles viven en el bloque de quintetos. */
  const PBP_SUELTAS = ['equipo.pbp.quintetos-destacados', 'equipo.pbp.quintetos-todas', 'equipo.pbp.clutch',
    'equipo.tiro.mapa-zonas', 'equipo.tiro.mapa-diagnostico'];
  const ANCHAS = ['equipo.box.tiradores', 'equipo.general.termometro', 'equipo.plantel.minutos', 'equipo.plantel.tabla', 'equipo.partidos.tabla',
    'equipo.pbp.quintetos-destacados', 'equipo.pbp.quintetos-todas', 'equipo.tiro.mapa-zonas',
    'equipo.diagnostico.encabezado', 'equipo.diagnostico.dimensiones', 'equipo.diagnostico.proyeccion',
    'equipo.diagnostico.matriz', 'equipo.diagnostico.momentos', 'equipo.diagnostico.tipos', 'equipo.diagnostico.prescripciones'];

  /** Los grupos que se ofrecen, a partir de `SGADD_INFORME.estructura()`:
      los nombres salen de ahí y no se repiten acá. `rotulo(tab)` es opcional. */
  function catalogo(estructura, rotulo) {
    const est = estructura || [];
    const sec = (id) => est.filter(s => s.id === id)[0] || { subs: [] };
    const nombre = (tab, respaldo) => (rotulo && rotulo(tab)) || respaldo;
    const item = (id, label, tab, pbp) => ({ id: id, label: label, tab: tab, pbp: !!pbp,
      temporada: !!pbp || DE_TEMPORADA.indexOf(id) !== -1, ancho: ANCHAS.indexOf(id) !== -1 ? 12 : 6 });
    const out = GRUPOS.map(g => ({ grupo: g, label: nombre(g, sec(g).label), items: sec(g).subs.map(x => item(x.id, x.label, g, x.pbp)) }));
    const sueltas = [];
    ['pbp', 'pbp-tiro'].forEach(tab => sec(tab).subs.forEach((x) => {
      if (PBP_SUELTAS.indexOf(x.id) !== -1) sueltas.push(item(x.id, x.label, tab, true));
    }));
    out.push({ grupo: 'pbp', label: 'Play-by-play', items: sueltas });
    /* Sin la capa toman su lugar (punto 196): quién ofrece cada grupo lo decide la vista. */
    const box = [];
    sec('tiro').subs.forEach((x) => {
      box.push(Object.assign(item(x.id, x.label, 'pbp-tiro'), { box: true }));
    });
    out.push({ grupo: 'box', label: 'Tiro', items: box });
    return out.filter(g => g.items.length);
  }

  /* El título propio de una card de Equipos (`equiposPanel`): el widget ya
     lo dice arriba. Solo el primero y solo al principio; su `?`, si tiene,
     se devuelve aparte para que no se pierda. */
  const TITULO_CARD = /^(<div\b[^>]*>(?:\s*<div>)?\s*)(?:<div class="flex justify-between items-center mb-2"[^>]*>\s*<h5\b[^>]*>[\s\S]*?<\/h5>([\s\S]*?)<\/div>(?=\s)|<h5\b[^>]*>[\s\S]*?<\/h5>)/;
  function sinTitulo(html) {
    let ayuda = '';
    const s = String(html || '').replace(TITULO_CARD, (m, antes, a) => { ayuda = (a || '').trim(); return antes; });
    return { html: s, ayuda: ayuda };
  }

  /** El `<div data-subcard="id">` entero de un HTML de pestaña, o ''. */
  function extraerSubcard(html, id) {
    const s = String(html || '');
    const marca = s.indexOf('data-subcard="' + id + '"');
    const desde = marca === -1 ? -1 : s.lastIndexOf('<div', marca);
    if (desde === -1) return '';
    const re = /<div\b|<\/div\s*>/g;
    re.lastIndex = desde;
    let nivel = 0, m;
    while ((m = re.exec(s))) {
      nivel += m[0].charAt(1) === '/' ? -1 : 1;
      if (!nivel) return s.slice(desde, m.index + m[0].length);
    }
    return '';
  }

  /* ---------- a dónde lleva cada widget ---------- */

  /* UN SOLO MAPA. Lo traído de Equipos no está acá: su destino es su pestaña
     y su sub-card (`destinoDe`). `SIN_DESTINO` declara los que a propósito no
     llevan a ningún lado, para que el test distinga eso de un olvido. */
  const DESTINOS = {
    forma: { tab: 'general', sub: 'equipo.general.termometro' },
    sostener: { tab: 'diagnostico', sub: null },
    tiro: { tab: 'ofensiva', sub: 'equipo.ofensiva.lanzamientos' },
    aciertos: { tab: 'ofensiva', sub: 'equipo.ofensiva.tablas-tiro' },
    plantel: { tab: 'plantel', sub: 'equipo.plantel.tabla' },
    proximos: { seccion: 'fixture' },
    calendario: { seccion: 'fixture' },
    descanso: { seccion: 'fixture' },
    cruce: { seccion: 'scouting' },
  };
  const SIN_DESTINO = [];
  function destinoDe(item) {
    if (!item || SIN_DESTINO.indexOf(item.id) !== -1) return null;
    if (DESTINOS[item.id]) return DESTINOS[item.id];
    return item.tab ? { tab: item.tab, sub: item.id } : null;
  }

  /* ---------- arrastrar: a dónde iría ---------- */

  /** Sobre qué widget está el puntero y de qué lado. `cajas` es el LAYOUT (sin
      transformaciones). Null sobre el propio hueco o fuera de todo widget:
      queda el último destino válido. */
  function destinoArrastre(cajas, x, y, id, anchoGrilla) {
    const c = cajas.filter(k => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h)[0];
    if (!c || c.id === id) return null;
    /* A todo el ancho se decide por arriba o abajo; si no, por el costado. */
    const entero = c.w > 0.75 * anchoGrilla;
    return { sobre: c.id, despues: entero ? y > c.y + c.h / 2 : x > c.x + c.w / 2 };
  }

  /** La lista de ids con `id` antes (o después) de `sobre`. */
  function colocar(ids, id, sobre, despues) {
    const resto = ids.filter(x => x !== id);
    const j = resto.indexOf(sobre);
    if (j === -1 || resto.length === ids.length) return ids;
    resto.splice(despues ? j + 1 : j, 0, id);
    return resto;
  }

  /* Histéresis: al reacomodar, el widget de abajo del puntero cambia solo. Sin
     pedir recorrido desde el último cambio, el orden iba y venía. Volver sobre
     el mismo destino pide más. */
  const RECORRIDO_NUEVO = 12, RECORRIDO_MISMO = 32;
  function debeReacomodar(previo, destino, x, y) {
    if (!destino) return false;
    if (!previo) return true;
    return Math.hypot(x - previo.x, y - previo.y) >= (previo.sobre === destino.sobre ? RECORRIDO_MISMO : RECORRIDO_NUEVO);
  }

  return {
    DESTINOS, SIN_DESTINO, destinoDe, destinoArrastre, colocar, debeReacomodar,
    TIROS, puntosPorPunteria, aciertos, UMBRAL_PUNTOS, lecturaPuntos, sinTitulo,
    MAX_WIDGETS, paraGuardar, VERSION_TABLERO, ANCHOS, COLUMNAS, WIDGETS, tableroInicial, normalizarTablero, mover, moverA, agregar, quitar,
    cambiarAncho, widgetsNuevos, DE_TEMPORADA, PBP_SUELTAS, IDS_VIEJOS, catalogo, extraerSubcard,
    PROXIMOS, MASA_NORMAL, MIN_PARTIDOS_VENTANA, normNombre, primerApellido, apellidos, minutosEnteros,
    distribucion, rango, record,
    contextoCalendario, concentracion, historia,
    Z, Z_ALZA, MIN_TIROS_TS, MIN_SERIE, serieEquipo, serieJugador, vaiven, cambio, lejosDeLaLiga, sinRepetidos, enAlzaDe,
    bajasEfectivas, cambiosDeEscenario, simular,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_RESUMEN;
