/* =====================================================================
   SGADD · LAS CUENTAS DE BOX SCORE (punto 196) · motor PURO

   Una categoría sin la capa de play-by-play no sabe cuándo pasó cada cosa,
   pero sí quién estaba cuando se ganó (el +/-), de qué tiro salieron los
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
  const MIN_VALIDOS = 3;                      // partidos con +/- usable para decir algo
  const FIABLE = { pj: 5, con: 100, sin: 60 }; // por debajo, sin color
  const TOL_MASMENOS = 5;                      // Σ(+/-) contra 5 × margen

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

  /* ===================================================== CON ÉL Y SIN ÉL */

  const conMinutos = (box) => (box || []).filter(j => esNum(j.MIN) && j.MIN > 0);

  /** Minutos de partido (un jugador): la fila de equipo trae 200. */
  function duracion(filaEquipo, box) {
    const m = filaEquipo && filaEquipo.MIN;
    const total = esNum(m) && m >= 100 ? m : conMinutos(box).reduce((a, j) => a + j.MIN, 0);
    return total > 0 ? total / 5 : null;
  }

  /**
   * `con` es el +/- del jugador; `sin`, lo que quedó del margen. null si la
   * columna está vacía o no cierra (Σ +/- = 5 × margen): en varios libros
   * viene en cero y «con él, empate» sería falso.
   */
  function conYSin(box, margen, minEquipo) {
    const l = conMinutos(box);
    if (!l.length || !esNum(margen) || !esNum(minEquipo)) return null;
    if (l.some(j => !esNum(j['+/-']))) return null;
    if (l.every(j => j['+/-'] === 0)) return null;
    const suma = l.reduce((a, j) => a + j['+/-'], 0);
    if (Math.abs(suma - 5 * margen) > TOL_MASMENOS) return null;
    return l.map(j => ({
      clave: j.__clave || core().clavePersona(j.NOMBRES), nombre: core().texto(j.NOMBRES), fila: j,
      min: j.MIN, minSin: Math.max(0, minEquipo - j.MIN), con: j['+/-'], sin: margen - j['+/-'],
    }));
  }

  /* ===================================================== LOS PARTIDOS DEL EQUIPO */

  /** Los partidos del índice abierto con el lado nuestro y el del rival. */
  function partidosDe(idx, clave, ids) {
    const e = idx && idx.get ? idx.get(clave) : null;
    if (!e || !idx.partido) return [];
    return (e.partidos || []).filter(p => p.__id && (!ids || ids.indexOf(String(p.__id)) !== -1)).map((p) => {
      const part = idx.partido(p.__id);
      const lado = part && part.lados.find(l => l.equipo.clave === e.clave);
      if (!lado) return null;
      const riv = part.lados.find(l => l !== lado) || null;
      const ptsR = riv && esNum(riv.fila.PTS) ? riv.fila.PTS : p.PTSopp;
      return { id: String(p.__id), fecha: p.__fecha || null, lado: lado, rival: riv, fila: lado.fila, box: lado.box,
        margen: esNum(lado.fila.PTS) && esNum(ptsR) ? lado.fila.PTS - ptsR : null,
        pts: lado.fila.PTS, ptsRival: ptsR, nombreRival: riv ? riv.equipo.nombre : '' };
    }).filter(Boolean);
  }

  function conYSinDe(partidos) {
    const por = new Map();
    let validos = 0, conColumna = 0;
    const conBox = partidos.filter(p => conMinutos(p.box).length);
    conBox.forEach((p) => {
      const l = conYSin(p.box, p.margen, duracion(p.fila, p.box));
      if (!l) {
        if (conMinutos(p.box).some(j => esNum(j['+/-']) && j['+/-'] !== 0)) conColumna++;
        return;
      }
      validos++;
      l.forEach((j) => {
        const x = por.get(j.clave) || { clave: j.clave, nombre: j.nombre, pj: 0, minCon: 0, minSin: 0, con: 0, sin: 0 };
        x.pj++; x.minCon += j.min; x.minSin += j.minSin; x.con += j.con; x.sin += j.sin;
        por.set(j.clave, x);
      });
    });
    const jugadores = Array.from(por.values()).map((x) => {
      const netCon = div(x.con * 40, x.minCon), netSin = div(x.sin * 40, x.minSin);
      return Object.assign(x, { netCon: netCon, netSin: netSin,
        dif: netCon !== null && netSin !== null ? netCon - netSin : null,
        fiable: x.pj >= FIABLE.pj && x.minCon >= FIABLE.con && x.minSin >= FIABLE.sin });
    }).sort((a, b) => b.minCon - a.minCon);
    const cobertura = { validos: validos, total: partidos.length };
    if (validos < MIN_VALIDOS) {
      return { ok: false, cobertura: cobertura, jugadores: [],
        motivo: validos ? 'Solo ' + validos + ' de ' + partidos.length + ' partidos traen un +/- que cierra con el resultado: hacen falta ' + MIN_VALIDOS + '.'
          : conColumna ? 'La planilla no trae un +/- que cierre con el resultado.'
            : 'La planilla no trae el +/- de estos partidos.' };
    }
    return { ok: true, jugadores: jugadores, cobertura: cobertura };
  }

  const conYSinTemporada = (idx, clave) => conYSinDe(partidosDe(idx, clave));

  /* ===================================================== LOS MINUTOS */

  function rotacionTemporada(idx, clave) {
    const ps = partidosDe(idx, clave).filter(p => conMinutos(p.box).length && p.margen !== null);
    if (!ps.length) return null;
    const por = new Map();
    const de10 = { ganados: [], perdidos: [], todos: [] };
    ps.forEach((p) => {
      const k = p.margen > 0 ? 'ganados' : 'perdidos';
      const l = conMinutos(p.box);
      const n = l.filter(j => j.MIN >= 10).length;
      de10[k].push(n); de10.todos.push(n);
      l.forEach((j) => {
        const c = j.__clave;
        const x = por.get(c) || { clave: c, nombre: core().texto(j.NOMBRES), total: 0, pj: 0, ganados: [], perdidos: [] };
        x.total += j.MIN; x.pj++; x[k].push(j.MIN);
        por.set(c, x);
      });
    });
    const jugadores = Array.from(por.values()).sort((a, b) => b.total - a.total).map(x => ({
      clave: x.clave, nombre: x.nombre, pj: x.pj, total: x.total, min: x.total / x.pj,
      ganados: prom(x.ganados), perdidos: prom(x.perdidos), pjGanados: x.ganados.length, pjPerdidos: x.perdidos.length,
    }));
    const total = jugadores.reduce((a, x) => a + x.total, 0);
    return { partidos: ps.length, jugadores: jugadores,
      ganados: ps.filter(p => p.margen > 0).length, perdidos: ps.filter(p => p.margen <= 0).length,
      de10: { todos: prom(de10.todos), ganados: prom(de10.ganados), perdidos: prom(de10.perdidos) },
      cinco: total > 0 ? jugadores.slice(0, 5).reduce((a, x) => a + x.total, 0) / total : null };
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
    ps.forEach(p => conMinutos(p.box).forEach((j) => {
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
    return TIPOS.map(([k, , valor]) => {
      const liga = ligaPct(idx, clave, k);
      return { id: k, label: k === 'T1' ? 'Libres' : k === 'T2' ? '2 puntos' : '3 puntos', valor: valor, liga: liga,
        jugadores: lista.filter(x => x.t[k][1] > 0).map((x) => {
          const [c, i] = x.t[k];
          const ipp = i / x.pj, pct = c / i;
          return { clave: x.clave, nombre: x.nombre, pj: x.pj, c: c, i: i, intentos: ipp, pct: pct,
            porTiro: valor * pct, puntos: resumen().puntosPorPunteria(pct, liga, ipp, valor) };
        }).sort((a, b) => b.intentos - a.intentos) };
    });
  }

  /** Lo nuestro contra lo que nos tiran, por tipo, en puntos contra acertar como la liga. */
  function tiroConcedido(idx, clave) {
    const ps = partidosDe(idx, clave).filter(p => p.rival && filaTiro(p.fila) && filaTiro(p.rival.fila));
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
      conYSin: conYSinDe(ps),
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
    TIPOS, MIN_VALIDOS, FIABLE, origenDelMargen, conYSin, duracion, partidosDe, conYSinDe, conYSinTemporada,
    rotacionTemporada, tiradores, tiroConcedido, cuidadoPelota, ventanasBox, cicloBox, tramoConPartidos,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_BOX;
