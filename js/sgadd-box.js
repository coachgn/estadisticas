/* =====================================================================
   SGADD · LAS CUENTAS DE BOX SCORE (punto 196) · motor PURO

   Una categoría sin la capa de play-by-play no sabe cuándo pasó cada cosa,
   pero sí cuántos minutos jugó cada uno, de qué tiro salieron los
   puntos y con qué acierto. Acá se hace solo esa aritmética: nada de reloj,
   zonas, tramos ni quintetos.

   Regla: sin dato se devuelve `null` (o `ok: false` con el motivo). Nunca un
   cero que parezca una medición.
   ===================================================================== */
const SGADD_BOX = (function () {
  'use strict';

  const resumen = () => (typeof SGADD_RESUMEN !== 'undefined') ? SGADD_RESUMEN : require('./sgadd-resumen.js');
  const core = () => (typeof SGADD !== 'undefined') ? SGADD : require('./sgadd-core.js');

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const n0 = (v) => (esNum(v) ? v : 0);
  const div = (a, b) => (esNum(a) && esNum(b) && b > 0) ? a / b : null;
  const prom = (l) => l.length ? l.reduce((a, v) => a + v, 0) / l.length : null;

  /* [columna de convertidos, de intentos, rótulo, puntos que vale] */
  const TIPOS = [['T2', 'Dobles', 2], ['T3', 'Triples', 3], ['T1', 'Libres', 1]];
  /* ===================================================== DE DÓNDE SALIÓ */

  /** ¿Los tres tipos reconstruyen los puntos? Sin eso, partir el margen
      sería inventar de dónde salió lo que no cierra. */
  function filaTiro(f) {
    if (!f || !esNum(f.PTS)) return null;
    const t = {};
    for (const [k] of TIPOS) {
      const c = f[k + 'C'], i = f[k + 'I'];
      if (!esNum(c) || !esNum(i) || i < c || c < 0) return null;
      t[k] = { c: c, i: i };
    }
    return Math.abs(2 * t.T2.c + 3 * t.T3.c + t.T1.c - f.PTS) <= 0.5 ? t : null;
  }

  const playsDe = (f) => esNum(f.PLAYS) && f.PLAYS > 0 ? f.PLAYS
    : (esNum(f.T2I) && esNum(f.T3I) && esNum(f.PP) ? f.T2I + f.T3I + 0.44 * n0(f.T1I) + f.PP : null);

  /**
   * La diferencia de puntos partida en dobles, triples y libres (suma exacta),
   * cada una en volumen y acierto por punto medio. Las `causas` (pérdidas,
   * rebote ofensivo) explican el volumen y NO se suman al margen.
   */
  function origenDelMargen(filaPropia, filaRival) {
    const p = filaTiro(filaPropia), r = filaTiro(filaRival);
    if (!p || !r) return null;
    const tipos = TIPOS.map(([k, label, valor]) => {
      const a = p[k], b = r[k];
      const dif = valor * (a.c - b.c);
      let volumen = dif, acierto = 0;
      /* Sin intentos de un lado no hay porcentaje que comparar: todo volumen. */
      if (a.i > 0 && b.i > 0) {
        const ma = a.c / a.i, mb = b.c / b.i;
        volumen = valor * (a.i - b.i) * (ma + mb) / 2;
        acierto = valor * (ma - mb) * (a.i + b.i) / 2;
      }
      return { id: k, label: label, valor: valor, propio: a, rival: b, dif: dif, volumen: volumen, acierto: acierto };
    });
    const margen = filaPropia.PTS - filaRival.PTS;
    const ppp = div(filaPropia.PTS, playsDe(filaPropia)), pppR = div(filaRival.PTS, playsDe(filaRival));
    /* `signo`: +1 si tener más nos conviene (rebote), -1 si no (pérdidas). El
       costo va al valor por play del que se quedó con la posesión de más. */
    const causa = (col, signo) => {
      const a = filaPropia[col], b = filaRival[col];
      if (!esNum(a) || !esNum(b)) return null;
      const posesiones = (a - b) * signo;          // > 0: a favor nuestro
      const valor = posesiones >= 0 ? ppp : pppR;
      return { propias: a, rival: b, posesiones: posesiones, puntos: valor === null ? null : posesiones * valor };
    };
    return { margen: margen, tipos: tipos, causas: { perdidas: causa('PP', -1), rebote: causa('RO', 1) } };
  }

  /* Tres casos que no son lo mismo: sin MIN cargado pero con datos, 0 minutos
     y ausente de la planilla. */
  const SIN_MIN = 'sd';
  const conDatos = (j) => [j.PTS, j.T2I, j.T3I, j.T1I, j.PP].some(v => esNum(v) && v > 0);
  const jugo = (j) => (esNum(j.MIN) && j.MIN > 0) || conDatos(j);
  const conMinutos = (box) => (box || []).filter(j => esNum(j.MIN) && j.MIN > 0);

  /* Una planilla con el mismo jugador en dos filas: se suman, no se pisan. */
  function sinRepetidos(box) {
    const por = new Map(), out = [];
    (box || []).forEach((j) => {
      const antes = j.__clave ? por.get(j.__clave) : null;
      if (antes === undefined || antes === null) {
        const fila_ = Object.assign({}, j);
        if (j.__clave) por.set(j.__clave, fila_);
        out.push(fila_);
        return;
      }
      ['MIN', 'PTS', 'T2C', 'T2I', 'T3C', 'T3I', 'T1C', 'T1I', 'PP'].forEach((k) => { if (esNum(j[k])) antes[k] = n0(antes[k]) + j[k]; });
    });
    return out;
  }

  /* ===================================================== LOS PARTIDOS DEL EQUIPO */

  /** Los partidos del índice abierto con el lado nuestro y el del rival. Una
      muestra «en condición» descarta el lado del rival: ahí se lee del índice
      `completo`, para los mismos partidos. */
  function partidosDe(idx, clave, ids, completo) {
    const e = idx && idx.get ? idx.get(clave) : null;
    if (!e || !idx.partido) return [];
    return (e.partidos || []).filter(p => p.__id && (!ids || ids.indexOf(String(p.__id)) !== -1)).map((p) => {
      const part = idx.partido(p.__id);
      const lado = part && part.lados.find(l => l.equipo.clave === e.clave);
      if (!lado) return null;
      let riv = part.lados.find(l => l !== lado) || null;
      if (!riv && completo && completo.partido) {
        const entero = completo.partido(p.__id);
        riv = (entero && entero.lados.find(l => l.equipo.clave !== e.clave)) || null;
      }
      const ptsR = riv && esNum(riv.fila.PTS) ? riv.fila.PTS : p.PTSopp;
      return { id: String(p.__id), fecha: p.__fecha || null, lado: lado, rival: riv, fila: lado.fila, box: sinRepetidos(lado.box),
        margen: esNum(lado.fila.PTS) && esNum(ptsR) ? lado.fila.PTS - ptsR : null,
        pts: lado.fila.PTS, ptsRival: ptsR, nombreRival: riv ? riv.equipo.nombre : '' };
    }).filter(Boolean);
  }

  /* ===================================================== LOS MINUTOS */

  const VENTANAS = [0, 4, 6, 10];
  const gano = (p) => (p.margen === null ? null : p.margen > 0);
  const porFecha = (a, b) => ((a.fecha ? +a.fecha : 0) - (b.fecha ? +b.fecha : 0)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /**
   * Los minutos del plantel sobre los partidos del equipo, en orden
   * cronológico. `n` (0 · 4 · 6 · 10) son los últimos N partidos DEL EQUIPO,
   * no los de cada jugador; `res` ('' · 'G' · 'P') filtra dentro de esa
   * ventana. `plantel` (filas del índice) suma a quien no aparece en ninguna
   * planilla. Sin box en ningún partido, `null`.
   *
   * `celdas[id]`: `null` si no figura en la planilla, `'sd'` si figura con
   * datos y sin MIN cargado, o sus minutos (0 incluido). El promedio es el de
   * la plataforma: cada partido en que figura, incluido el 0 (`fig` es el
   * divisor); `pj` cuenta solo los de más de 0.
   */
  function plantelVentana(idx, clave, o) {
    const op = o || {};
    const todos = partidosDe(idx, clave, null, op.completo).sort(porFecha);
    const conBox = todos.filter(p => conMinutos(p.box).length);
    if (!conBox.length) return null;
    const n = VENTANAS.indexOf(Number(op.n)) > 0 ? Number(op.n) : 0;
    const res = op.res === 'G' || op.res === 'P' ? op.res : '';
    const ventana = n ? todos.slice(-n) : todos;
    const contados = ventana.filter(p => conMinutos(p.box).length);
    const lados = { ganados: contados.filter(p => gano(p) === true).length, perdidos: contados.filter(p => gano(p) === false).length };
    const elegidos = contados.filter(p => !res || gano(p) === (res === 'G'));
    const ultimos4 = todos.slice(-4).filter(p => conMinutos(p.box).length);

    const por = new Map();
    const alta = (c, nombre) => {
      if (!por.has(c)) por.set(c, { clave: c, nombre: core().texto(nombre), filas: new Map() });
      return por.get(c);
    };
    todos.forEach(p => (p.box || []).forEach((j) => { if (j.__clave) alta(j.__clave, j.NOMBRES).filas.set(p.id, j); }));
    (op.plantel || []).forEach((j) => { if (j.__clave) alta(j.__clave, j.NOMBRES); });

    const minDe = (x, p) => { const f = x.filas.get(p.id); return !f ? null : esNum(f.MIN) ? f.MIN : conDatos(f) ? SIN_MIN : null; };
    const figuras = (x, lista) => lista.map(p => minDe(x, p)).filter(esNum);
    const jugados = (l) => l.filter(m => m > 0).length;
    const sumaCol = (filas, col) => { const l = filas.map(f => f[col]).filter(esNum); return l.length ? l.reduce((a, v) => a + v, 0) : null; };

    const jugadores = Array.from(por.values()).map((x) => {
      const filas = elegidos.map(p => x.filas.get(p.id)).filter(f => f && jugo(f));
      const min = figuras(x, elegidos);
      const g = figuras(x, contados.filter(p => gano(p) === true)), pe = figuras(x, contados.filter(p => gano(p) === false));
      const u4 = figuras(x, ultimos4), temp = figuras(x, conBox);
      const celdas = {};
      elegidos.forEach((p) => { celdas[p.id] = minDe(x, p); });
      const tiro = {};
      TIPOS.forEach(([k]) => {
        const l = filas.filter(f => esNum(f[k + 'C']) && esNum(f[k + 'I']));
        tiro[k] = l.length ? { c: sumaCol(l, k + 'C'), i: sumaCol(l, k + 'I') } : null;
      });
      return {
        clave: x.clave, nombre: x.nombre, pj: jugados(min), fig: min.length, total: min.reduce((a, v) => a + v, 0), min: prom(min), celdas: celdas,
        ganados: prom(g), perdidos: prom(pe), pjGanados: g.length, pjPerdidos: pe.length,
        ult4: { min: prom(u4), pj: jugados(u4) }, temporada: { min: prom(temp), pj: jugados(temp) },
        pts: sumaCol(filas, 'PTS'), T2: tiro.T2, T3: tiro.T3, T1: tiro.T1,
      };
    }).sort((a, b) => ((b.min === null ? -1 : b.min) - (a.min === null ? -1 : a.min)) || b.total - a.total
      || (b.temporada.min || 0) - (a.temporada.min || 0) || a.nombre.localeCompare(b.nombre));

    const de10 = { todos: [], ganados: [], perdidos: [] };
    elegidos.forEach((p) => {
      const c = conMinutos(p.box).filter(j => j.MIN >= 10).length;
      de10.todos.push(c);
      if (gano(p) !== null) de10[gano(p) ? 'ganados' : 'perdidos'].push(c);
    });
    const total = jugadores.reduce((a, x) => a + x.total, 0);
    return {
      n: n, res: res,
      partidos: elegidos.map(p => ({ id: p.id, fecha: iso(p.fecha), rival: p.nombreRival, gano: gano(p), favor: p.pts, contra: p.ptsRival })),
      disponibles: todos.length, enVentana: ventana.length, contados: contados.length, ganados: lados.ganados, perdidos: lados.perdidos,
      ultimos4: ultimos4.length, temporada: conBox.length,
      jugadores: jugadores,
      cinco: total > 0 ? jugadores.map(x => x.total).sort((a, b) => b - a).slice(0, 5).reduce((a, v) => a + v, 0) / total : null,
      de10: { todos: prom(de10.todos), ganados: prom(de10.ganados), perdidos: prom(de10.perdidos) },
    };
  }

  /**
   * Qué parte de los minutos, puntos y tiros intentados del plantel suman los
   * elegidos. Suma lo de cada uno: no dice si estuvieron juntos. El 100 % son
   * las filas de jugadores de los partidos contados.
   */
  function sumaPlantel(datos, claves) {
    if (!datos) return null;
    const elegidos = datos.jugadores.filter(j => (claves || []).indexOf(j.clave) !== -1);
    const parte = (valor) => {
      const equipo = datos.jugadores.reduce((a, j) => a + n0(valor(j)), 0);
      const suyo = elegidos.reduce((a, j) => a + n0(valor(j)), 0);
      return { suyo: suyo, equipo: equipo, pct: div(suyo, equipo) };
    };
    return { n: elegidos.length, min: parte(j => j.total), pts: parte(j => j.pts),
      T2: parte(j => j.T2 && j.T2.i), T3: parte(j => j.T3 && j.T3.i) };
  }

  /* ===================================================== EL TIRO */

  /** La mediana de la liga de cada porcentaje, la misma que usa «% de aciertos» del Resumen. */
  function ligaPct(idx, clave, k) {
    const r = idx.leer(clave, k + '%');
    return r && esNum(r.tipo) ? r.tipo : null;
  }

  function tiradores(idx, clave) {
    const ps = partidosDe(idx, clave);
    const por = new Map();
    ps.forEach(p => (p.box || []).filter(jugo).forEach((j) => {
      const x = por.get(j.__clave) || { clave: j.__clave, nombre: core().texto(j.NOMBRES), pj: 0, t: { T2: [0, 0], T3: [0, 0], T1: [0, 0] } };
      x.pj++;
      TIPOS.forEach(([k]) => {
        const c = j[k + 'C'], i = j[k + 'I'];
        if (esNum(c) && esNum(i)) { x.t[k][0] += c; x.t[k][1] += i; }
      });
      por.set(j.__clave, x);
    }));
    if (!por.size) return null;
    const lista = Array.from(por.values());
    return TIPOS.map(([k, label, valor]) => {
      const liga = ligaPct(idx, clave, k);
      return { id: k, label: label, valor: valor, liga: liga,
        jugadores: lista.filter(x => x.t[k][1] > 0).map((x) => {
          const [c, i] = x.t[k];
          const ipp = i / x.pj, pct = c / i;
          return { clave: x.clave, nombre: x.nombre, pj: x.pj, c: c, i: i, intentos: ipp, pct: pct,
            porTiro: valor * pct, puntos: resumen().puntosPorPunteria(pct, liga, ipp, valor) };
        }).sort((a, b) => b.intentos - a.intentos) };
    });
  }

  /** Lo nuestro contra lo que nos tiran, por tipo, en puntos contra acertar como la liga. */
  function tiroConcedido(idx, clave, completo) {
    const ps = partidosDe(idx, clave, null, completo).filter(p => p.rival && filaTiro(p.fila) && filaTiro(p.rival.fila));
    if (!ps.length) return null;
    return { partidos: ps.length, tipos: TIPOS.map(([k, label, valor]) => {
      const liga = ligaPct(idx, clave, k);
      const lado = (f, signo) => {
        const c = ps.reduce((a, p) => a + f(p)[k + 'C'], 0), i = ps.reduce((a, p) => a + f(p)[k + 'I'], 0);
        const pct = div(c, i), puntos = resumen().puntosPorPunteria(pct, liga, i / ps.length, valor);
        return { c: c, i: i, intentos: i / ps.length, pct: pct, puntos: puntos === null ? null : signo * puntos };
      };
      /* En lo concedido el signo se invierte: que el rival acierte de más resta. */
      return { id: k, label: label, valor: valor, liga: liga, propio: lado(p => p.fila, 1), rival: lado(p => p.rival.fila, -1) };
    }) };
  }

  /* ===================================================== LA PELOTA */

  /** Las pérdidas de la noche contra las habituales y lo que costaron. */
  function cuidadoPelota(lado, habitualPct) {
    const f = lado && lado.fila;
    if (!f || !esNum(f.PP)) return null;
    const plays = playsDe(f), valor = div(f.PTS, plays);
    const esperadas = esNum(habitualPct) && plays !== null ? habitualPct * plays : null;
    const demas = esperadas === null ? null : f.PP - esperadas;
    const l = (lado.box || []).filter(j => esNum(j.PP) && j.PP > 0).sort((a, b) => b.PP - a.PP)[0] || null;
    return { pp: f.PP, plays: plays, esperadas: esperadas, demas: demas,
      puntos: demas === null || valor === null ? null : demas * valor, lider: l };
  }

  /* ===================================================== EL CICLO */

  const iso = (d) => {
    if (!d) return '';
    const x = d instanceof Date ? d : new Date(d);
    const p = (v) => String(v).padStart(2, '0');
    return isNaN(x) ? '' : x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate());
  };
  const sumarFilas = (filas) => filas.reduce((a, f) => {
    ['PTS', 'T2C', 'T2I', 'T3C', 'T3I', 'T1C', 'T1I', 'PP', 'RO', 'RD', 'PLAYS', 'POS'].forEach((k) => {
      /* Una columna que falta en un partido deja la suma sin dato. */
      if (a[k] !== null) a[k] = esNum(f[k]) ? n0(a[k]) + f[k] : null;
    });
    return a;
  }, {});
  const posesiones = (f) => esNum(f.POS) && f.POS > 0 ? f.POS : (esNum(f.PLAYS) && esNum(f.RO) ? f.PLAYS - f.RO : null);
  /* Con una columna ausente no hay tasa: un 0 en su lugar sería inventarla. */
  const suma = (...v) => v.every(esNum) ? v.reduce((a, x) => a + x, 0) : null;
  const factores = (f, o) => ({
    'eFG%': esNum(f.T3C) ? div(suma(f.T2C, 1.5 * f.T3C), suma(f.T2I, f.T3I)) : null,
    'PP%': div(f.PP, f.PLAYS),
    'RO%': esNum(f.RO) && esNum(o.RD) ? div(f.RO, f.RO + o.RD) : null,
    'RTL%': div(f.T1C, suma(f.T2I, f.T3I)),
  });
  const rating = (pts, pos) => esNum(pts) ? div(100 * pts, pos) : null;
  const FACTORES = [['eFG%', 'eFG%', false], ['PP%', 'Pérdidas', true], ['RO%', 'Rebote ofensivo', false], ['RTL%', 'Libres por tiro', false]];

  /** Los ciclos del equipo: mismas reglas que `SGADD_CICLOS.ventanas` (fecha, id). */
  function ventanasBox(idx, clave, n) {
    const N = Math.max(1, Math.floor(Number(n) || 4));
    const ps = partidosDe(idx, clave).map(p => ({ id: p.id, fecha: iso(p.fecha) }))
      .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : (a.id < b.id ? -1 : 1)));
    const out = [];
    for (let i = 0; i < ps.length; i += N) {
      const parte = ps.slice(i, i + N);
      out.push({ numero: i / N, n: N, cerrado: parte.length === N, partidos: parte.length,
        desde: parte[0].fecha, hasta: parte[parte.length - 1].fecha, ids: parte.map(p => p.id) });
    }
    return { partidos: ps, ventanas: out };
  }

  function cicloBox(idx, clave, n, numero) {
    const v = ventanasBox(idx, clave, n);
    if (!v.ventanas.length) return null;
    const cerrados = v.ventanas.filter(x => x.cerrado);
    const w = v.ventanas.find(x => x.numero === numero) || (cerrados.length ? cerrados[cerrados.length - 1] : v.ventanas[v.ventanas.length - 1]);
    const ps = partidosDe(idx, clave, w.ids).sort((a, b) => w.ids.indexOf(a.id) - w.ids.indexOf(b.id));
    const conRival = ps.filter(p => p.rival);
    const f = sumarFilas(conRival.map(p => p.fila)), o = sumarFilas(conRival.map(p => p.rival.fila));
    const ortg = rating(f.PTS, posesiones(f)), drtg = rating(o.PTS, posesiones(o));
    const leer = (k) => { const r = idx.leer(clave, k); return r && esNum(r.valor) ? r.valor : null; };
    /* Las pérdidas del equipo pueden venir solo como PePP% (la misma tasa). */
    const temp = (k) => (k === 'PP%' && leer(k) === null ? leer('PePP%') : leer(k));
    const mios = factores(f, o), suyos = factores(o, f);
    return {
      meta: w,
      partidos: ps.map(p => ({ id: p.id, fecha: iso(p.fecha), rival: p.nombreRival, favor: p.pts, contra: p.ptsRival, gano: p.margen === null ? null : p.margen > 0 })),
      record: { g: ps.filter(p => p.margen > 0).length, p: ps.filter(p => p.margen !== null && p.margen <= 0).length },
      ratings: conRival.length ? [['ORTG', ortg, temp('RTNG OFF'), false], ['DRTG', drtg, temp('RTNG DEF'), true],
        ['NET', ortg !== null && drtg !== null ? ortg - drtg : null, temp('NET RTNG'), false]]
        .map(([label, valor, temporada, invertida]) => ({ label: label, valor: valor, temporada: temporada, invertida: invertida })) : [],
      factores: conRival.length ? FACTORES.map(([k, label, invertida]) => ({ id: k, label: label, invertida: invertida,
        propio: mios[k], rival: suyos[k], temporada: temp(k), temporadaRival: temp(k.replace('%', ' Opp%')) })) : [],
      origen: conRival.length ? origenDelMargen(f, o) : null,
    };
  }

  /* ===================================================== LA FASE QUE NO JUGÓ */

  const _tramos = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  /** En qué otro tramo del libro SÍ jugó: el total de la regular si está, si no
      el de más partidos. null si no jugó en ninguno. */
  function tramoConPartidos(hojas, clave) {
    if (!hojas) return null;
    const S = core();
    let memo = _tramos && _tramos.get(hojas);
    if (!memo) { memo = new Map(); if (_tramos) _tramos.set(hojas, memo); }
    if (!memo.has(clave)) {
      /* Se cuenta en `Base Datos E`, la maestra: armar un índice por tramo
         para saber cuántos partidos tiene costaba cientos de ms. */
      const idTipo = S.ESQUEMA['Base Datos E'].filaTipo;
      const suyas = ((hojas['Base Datos E'] || {}).filas || []).filter(f => !S.esFilaTipo(f, idTipo) && S.claveEquipo(f['EQUIPO']) === clave);
      const l = S.combinacionesTorneoFase(hojas).filter(t => t.conPartidos).map((t) => {
        const total = S.esTotal(t.torneo);
        const pj = suyas.filter(f => S.texto(f['FASE']).toUpperCase() === t.fase && (total || S.torneoDeFila(f) === t.torneo)).length;
        return { id: t.id, label: t.label, partidos: pj, total: total && /REGULAR/i.test(t.fase) };
      }).filter(t => t.partidos > 0).sort((a, b) => (b.total - a.total) || (b.partidos - a.partidos));
      memo.set(clave, l[0] || null);
    }
    return memo.get(clave);
  }

  return {
    TIPOS, origenDelMargen, partidosDe,
    VENTANAS, plantelVentana, sumaPlantel, tiradores, tiroConcedido, cuidadoPelota, ventanasBox, cicloBox, tramoConPartidos,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_BOX;
