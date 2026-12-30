/* =====================================================================
   SGADD · UNIDADES · quintetos, tríos y dúos a elección del DT (punto 187)

   La card de Quintetos de Equipos, rediseñada (2026-12-05). Tres preguntas,
   en el orden en que el entrenador las hace:

     1. ¿Cuál es el mejor 5 y cuál el más usado? (y lo mismo en tríos y
        dúos) · dos tarjetas arriba, con el NetRtg grande y sus métricas.
     2. ¿Cómo rinde el equipo con ESTOS jugadores juntos? · las fotos del
        plantel: se tocan, o se eligen con «Mejor 5» / «Más usado», y el
        panel «Juntos» suma todo el tiempo que estuvieron a la vez en cancha.
     3. ¿Qué unidades hay? · la tabla ordenable, con el mínimo de minutos
        a la vista y la casilla para ver todas.

   Y abajo, las rotaciones minuto a minuto como mapa de calor a todo el ancho.

   DE DÓNDE SALE CADA NÚMERO (lo que hay que respetar)
   · La ingesta manda por partido `tramos`: [desde, hasta, cinco propios,
     cinco rivales, dif. al empezar, dif. al terminar, período] (punto 157).
     De ahí sale CUALQUIER combinación y cualquier ventana de partidos:
     minutos exactos, puntos a favor y en contra de la línea del marcador.
   · Las POSESIONES NO VIAJAN POR TRAMO. Se reparten las del CUARTO
     (puntos del cuarto / ORTG del cuarto, que sí viajan en `juego`) en
     proporción a los segundos del tramo. Medido contra los quintetos del
     paquete (2026-12-05, LAB Norte y LNB): ~8 % de error en posesiones.
     Por eso esos valores se marcan ESTIMADOS.
   · En «Temporada» y sin filtros, una unidad que el paquete trae
     calculada (los 15 quintetos, tríos y dúos con más minutos) usa los
     números EXACTOS del motor: posesiones reales, eFG% y eFG% rival.
   · La muestra chica se MARCA, no se borra (punto 4): «~» y atenuada
     debajo del umbral del paquete, escalado a los partidos de la ventana.

   PURO arriba (se testea en Node, test-unidades.js); la interacción, por
   delegación, al pie (`activar`).
   ===================================================================== */
const SGADD_UNIDADES = (function () {
  'use strict';

  const TAMANOS = [5, 3, 2];
  const NOMBRE = { 5: 'Quinteto', 3: 'Trío', 2: 'Dúo' };
  const CORTO = { 5: '5', 3: 'trío', 2: 'dúo' };
  const VENTANAS = [0, 4, 6, 10];
  const MINIMO_MIN = 5;          // minutos juntos por defecto
  const MINIMO_POS = 10;         // posesiones en cada lado por defecto
  const UMBRAL_DEF = { 5: 15, 3: 40, 2: 60 };   // muestra «suficiente» del motor (paquete.umbrales)

  /* ------------------------------------------------------------ formato */

  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const fin = (v) => v !== null && v !== undefined && isFinite(v);
  const num = (v, dec) => (!fin(v) ? '—' : Number(v).toFixed(dec === undefined ? 1 : dec).replace('.', ','));
  const signo = (v, dec) => (!fin(v) ? '—'
    : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), dec === undefined ? 1 : dec));
  const tono = (v) => (!fin(v) ? '' : v > 0 ? 'uni-pos' : v < 0 ? 'uni-neg' : '');
  const norm = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
  function apellido(nombre) {
    const a = String(nombre || '').split(',')[0].trim().toLowerCase();
    return a.replace(/(^|[\s'-])([a-záéíóúñü])/g, (m, s, l) => s + l.toUpperCase());
  }
  /* «PERALTA, FABRICIO NICOLAS» → «F. Peralta», como la página de referencia. */
  function nombreCorto(nombre) {
    const partes = String(nombre || '').split(',');
    const ap = apellido(partes[0]);
    const ini = (partes[1] || '').trim().charAt(0);
    return ini ? ini.toUpperCase() + '. ' + ap : ap;
  }
  const jug = (paq, id) => (paq && paq.jugadores && paq.jugadores[id]) || null;
  const nombreDe = (paq, id) => { const j = jug(paq, id); return j ? (j.n || j.nombre || String(id)) : String(id); };
  const dorsalDe = (paq, id) => { const j = jug(paq, id); const d = j ? (j.d != null ? j.d : j.dorsal) : ''; return d == null ? '' : String(d); };

  /* ---------------------------------------------------------- partidos */

  const hayTramos = (pp) => !!(pp && Array.isArray(pp.tramos) && pp.tramos.length && Array.isArray(pp.ids) && Array.isArray(pp.linea));

  /** Los partidos con la cancha tramo a tramo, del más nuevo al más viejo. PURA. */
  function partidosConTramos(paq) {
    return ((paq && paq.partidosPbp) || []).filter(hayTramos)
      .slice().sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
  }

  /** El recorte de la muestra, normalizado: el mismo de la card del mapa de tiro del jugador. */
  function filtro(f) {
    const o = f || {};
    return {
      n: VENTANAS.indexOf(Number(o.n)) > 0 ? Number(o.n) : 0,
      cond: o.cond === 'LOCAL' || o.cond === 'VISITANTE' ? o.cond : '',
      res: o.res === 'G' || o.res === 'P' ? o.res : '',
      rival: o.rival ? String(o.rival) : '',
    };
  }
  const filtroActivo = (f) => !!(f && (f.n || f.cond || f.res || f.rival));
  const resultadoDe = (pp) => (Array.isArray(pp.final) && pp.final.length === 2 && pp.final[0] !== pp.final[1]
    ? (pp.final[0] > pp.final[1] ? 'G' : 'P') : '');

  /** Los partidos que deja pasar el recorte. PURA. */
  function partidosDelFiltro(paq, f0) {
    const f = filtro(f0);
    let l = partidosConTramos(paq);
    if (f.cond) l = l.filter(pp => String(pp.condicion || '').toUpperCase() === f.cond);
    if (f.res) l = l.filter(pp => resultadoDe(pp) === f.res);
    if (f.rival) l = l.filter(pp => norm(pp.rival) === norm(f.rival));
    if (f.n) l = l.slice(0, f.n);
    return l;
  }

  /* ----------------------------------------------------- tramo a tramo */

  /** El marcador [propio, rival] después de todo lo que pasó hasta el segundo t. */
  function marcadorEn(linea, t) {
    let a = 0, b = 0;
    for (let i = 0; i < linea.length; i++) { if (linea[i][0] > t) break; a = linea[i][1]; b = linea[i][2]; }
    return [a, b];
  }
  const periodoDe = (t) => (t < 2400 ? Math.min(4, Math.floor(t / 600) + 1) : 5 + Math.floor((t - 2400) / 300));
  const limitesPeriodo = (q) => (q <= 4 ? [(q - 1) * 600, q * 600] : [2400 + (q - 5) * 300, 2400 + (q - 4) * 300]);

  /**
   * Las posesiones por segundo de cada período, de los dos lados. PURA.
   * Puntos del cuarto (de la línea) / ORTG del cuarto (de `juego`) × 100.
   * Un cuarto sin puntos de un lado toma las del otro (en un cuarto los
   * dos equipos atacan casi las mismas veces); sin `juego`, el ritmo; sin
   * nada, el promedio de los cuartos conocidos o 80 por 40 minutos.
   */
  function ritmoPorPeriodo(pp) {
    const ultimo = pp.tramos[pp.tramos.length - 1][1];
    const nPer = Math.max(4, periodoDe(Math.max(0, ultimo - 1)));
    const out = {};
    const conocidos = [];
    for (let q = 1; q <= nPer; q++) {
      const [a, b] = limitesPeriodo(q);
      const m0 = marcadorEn(pp.linea, a), m1 = marcadorEn(pp.linea, b);
      const pf = m1[0] - m0[0], pc = m1[1] - m0[1];
      const j = pp.juego && pp.juego[String(q)];
      let pF = j && j.ortg > 0 && pf > 0 ? pf * 100 / j.ortg : null;
      let pC = j && j.drtg > 0 && pc > 0 ? pc * 100 / j.drtg : null;
      const r = j && j.ritmo > 0 ? j.ritmo * (b - a) / 2400 : null;
      if (pF === null) pF = pC !== null ? pC : r;
      if (pC === null) pC = pF !== null ? pF : r;
      out[q] = pF === null ? null : { f: pF / (b - a), c: pC / (b - a) };
      if (out[q]) conocidos.push(out[q]);
    }
    const prom = conocidos.length
      ? { f: conocidos.reduce((s, x) => s + x.f, 0) / conocidos.length, c: conocidos.reduce((s, x) => s + x.c, 0) / conocidos.length }
      : { f: 80 / 2400, c: 80 / 2400 };
    Object.keys(out).forEach((q) => { if (!out[q]) out[q] = prom; });
    out.prom = prom;
    return out;
  }

  /**
   * La muestra: cada tramo de cada partido con sus cinco (ids del paquete),
   * segundos, puntos a favor y en contra, y posesiones. PURA.
   * Memo por paquete y recorte: la interacción repinta seguido.
   *
   * POSESIONES EXACTAS CUANDO VIAJAN (2026-12-05). Desde esa fecha la
   * ingesta manda en cada tramo [7] puntos a favor, [8] en contra, [9]
   * posesiones a favor y [10] en contra, con la misma cuenta que sus
   * quintetos (POS = T2I + T3I + 0,44·T1I + PP − RO). Con eso cualquier
   * ventana es una suma exacta. Un paquete anterior no los trae: ahí las
   * posesiones se ESTIMAN repartiendo las del cuarto por los segundos del
   * tramo (~8 % de error medido contra el motor) y la vista lo marca con ≈.
   */
  const memo = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function muestra(paq, f0) {
    const f = filtro(f0);
    const k = [f.n, f.cond, f.res, f.rival].join('|');
    const m = memo && paq ? (memo.get(paq) || {}) : {};
    if (m[k]) return m[k];
    const partidos = partidosDelFiltro(paq, f);
    const tramos = [];
    partidos.forEach((pp) => {
      const rit = ritmoPorPeriodo(pp);
      pp.tramos.forEach((x) => {
        const seg = x[1] - x[0];
        if (!(seg > 0) || !Array.isArray(x[2]) || x[2].length !== 5) return;
        const ids = x[2].map(i => String(pp.ids[i])).sort();
        const m0 = marcadorEn(pp.linea, x[0]), m1 = marcadorEn(pp.linea, x[1]);
        if (tramoExacto(x)) {
          tramos.push({ ids: ids, pp: String(pp.id), seg: seg, desde: x[0], hasta: x[1],
            pf: x[7], pc: x[8], posF: x[9], posC: x[10], exacta: true });
          return;
        }
        const r = rit[x[6]] || rit[periodoDe(x[0])] || rit.prom;
        tramos.push({ ids: ids, pp: String(pp.id), seg: seg, desde: x[0], hasta: x[1],
          pf: m1[0] - m0[0], pc: m1[1] - m0[1], posF: r.f * seg, posC: r.c * seg, exacta: false });
      });
    });
    /* `exactos`: TODOS los tramos de la muestra traen su producción. Con un
       solo tramo estimado, la suma ya es una estimación. */
    const out = { filtro: f, partidos: partidos, total: partidosConTramos(paq).length, tramos: tramos, porTam: {},
      exactos: tramos.length > 0 && tramos.every(t => t.exacta) };
    m[k] = out;
    if (memo && paq) memo.set(paq, m);
    return out;
  }

  /** ¿El tramo trae sus puntos y posesiones (ingesta del 2026-12-05 en adelante)? */
  const tramoExacto = (x) => x.length >= 11 && [7, 8, 9, 10].every(k => fin(x[k]));

  function combinaciones(lista, k) {
    const out = [];
    const rec = (desde, acc) => {
      if (acc.length === k) { out.push(acc.slice()); return; }
      for (let i = desde; i < lista.length; i++) { acc.push(lista[i]); rec(i + 1, acc); acc.pop(); }
    };
    rec(0, []);
    return out;
  }

  /** Cierra los números de una suma: minutos, ORTG, DRTG, NetRtg. */
  function cerrar(e) {
    const min = e.seg / 60;
    const ortg = e.posF > 0 ? 100 * e.pf / e.posF : null;
    const drtg = e.posC > 0 ? 100 * e.pc / e.posC : null;
    return Object.assign(e, {
      min: Math.round(min * 10) / 10, pj: e.pjs ? e.pjs.size : e.pj,
      mm: e.pf - e.pc, ortg: ortg, drtg: drtg, net: fin(ortg) && fin(drtg) ? ortg - drtg : null,
    });
  }

  /* Las unidades del paquete (exactas): POS = puntos × 100 / rating. */
  const LISTA = { 5: 'quintetos', 3: 'trios', 2: 'duos' };
  function exactas(paq, tam) {
    const mapa = new Map();
    ((paq && paq[LISTA[tam]]) || []).forEach((q) => {
      if (!q || !Array.isArray(q.ids) || q.ids.length !== tam) return;
      const ids = q.ids.map(String).sort();
      const posF = q.ortg > 0 && fin(q.pf) ? q.pf * 100 / q.ortg : null;
      const posC = q.drtg > 0 && fin(q.pc) ? q.pc * 100 / q.drtg : null;
      mapa.set(ids.join('-'), {
        ids: ids, exacta: true, min: q.min, seg: q.min * 60, pj: q.pj, pf: q.pf, pc: q.pc, mm: fin(q.mm) ? q.mm : q.pf - q.pc,
        posF: posF, posC: posC, ortg: q.ortg, drtg: q.drtg, net: fin(q.netPos) ? q.netPos : (fin(q.ortg) && fin(q.drtg) ? q.ortg - q.drtg : null),
        efg: q.efg, efgC: q.efgC,
      });
    });
    return mapa;
  }

  /**
   * Todas las unidades de un tamaño en la muestra. PURA.
   * En «Temporada» sin filtros, la que el paquete trae calculada se pisa
   * con los números exactos del motor.
   */
  function unidades(paq, mu, tam) {
    if (mu.porTam[tam]) return mu.porTam[tam];
    const acc = new Map();
    mu.tramos.forEach((t) => {
      (tam === 5 ? [t.ids] : combinaciones(t.ids, tam)).forEach((ids) => {
        const key = ids.join('-');
        const e = acc.get(key) || { ids: ids, seg: 0, pf: 0, pc: 0, posF: 0, posC: 0, pjs: new Set(), exacta: mu.exactos };
        e.seg += t.seg; e.pf += t.pf; e.pc += t.pc; e.posF += t.posF; e.posC += t.posC; e.pjs.add(t.pp);
        acc.set(key, e);
      });
    });
    acc.forEach(cerrar);
    if (!filtroActivo(mu.filtro)) exactas(paq, tam).forEach((x, key) => acc.set(key, x));
    const lista = Array.from(acc.values()).map((e) => { delete e.pjs; return e; });
    mu.porTam[tam] = lista;
    return lista;
  }

  /**
   * Lo que rinde el equipo con TODOS estos jugadores a la vez en cancha,
   * en cualquier quinteto. PURA. `unidades` = cuántos quintetos distintos.
   * Si la elección es justo una unidad que el paquete trae exacta (Temporada,
   * sin filtros), van sus números.
   */
  function juntos(paq, mu, ids) {
    const sel = (ids || []).map(String);
    if (!sel.length) return null;
    if ([5, 3, 2].indexOf(sel.length) !== -1 && !filtroActivo(mu.filtro)) {
      const x = exactas(paq, sel.length).get(sel.slice().sort().join('-'));
      if (x) {
        const cinco = new Set(mu.tramos.filter(t => sel.every(id => t.ids.indexOf(id) !== -1)).map(t => t.ids.join('-')));
        return Object.assign({}, x, { unidades: cinco.size || null });
      }
    }
    const e = { seg: 0, pf: 0, pc: 0, posF: 0, posC: 0, pjs: new Set(), cinco: new Set(), exacta: mu.exactos };
    mu.tramos.forEach((t) => {
      if (!sel.every(id => t.ids.indexOf(id) !== -1)) return;
      e.seg += t.seg; e.pf += t.pf; e.pc += t.pc; e.posF += t.posF; e.posC += t.posC; e.pjs.add(t.pp); e.cinco.add(t.ids.join('-'));
    });
    if (!e.seg) return { seg: 0, min: 0, pj: 0, unidades: 0, vacio: true };
    cerrar(e);
    e.unidades = e.cinco.size;
    delete e.pjs; delete e.cinco;
    return e;
  }

  /** ¿Pasa el mínimo visible? Minutos juntos y posesiones en cada lado. */
  const pasa = (u, minimo) => u.min >= minimo && (u.posF || 0) >= MINIMO_POS && (u.posC || 0) >= MINIMO_POS;
  /** ¿Va al renglón final de «todas»? Menos de 1 minuto o sin posesión en un lado. */
  const residual = (u) => u.min < 1 || !((u.posF || 0) >= 0.5) || !((u.posC || 0) >= 0.5);

  /** El umbral de muestra del motor, escalado a los partidos de la ventana. */
  function umbral(paq, mu, tam) {
    const u = (paq && paq.umbrales) || {};
    const base = Number(u[tam]) || UMBRAL_DEF[tam];
    const total = Math.max(1, mu.total);
    return base * Math.min(1, mu.partidos.length / total);
  }

  /**
   * El mejor por NetRtg y el más usado. PURA.
   * El mejor tiene que pasar el mínimo visible Y el umbral de muestra del
   * motor (escalado a la ventana): con solo 5 minutos el «mejor 5» salía un
   * +78 de seis minutos, que no le sirve a nadie. Si ninguno llega, el mejor
   * con al menos 1 minuto, y la tarjeta lo dice.
   */
  function destacadas(lista, minimo, piso) {
    const corte = Math.max(minimo, piso || 0);
    const conMuestra = lista.filter(u => fin(u.net) && pasa(u, corte));
    const pool = conMuestra.length ? conMuestra : lista.filter(u => fin(u.net) && u.min >= 1);
    const mejor = pool.slice().sort((a, b) => b.net - a.net || b.min - a.min)[0] || null;
    const masUsada = lista.slice().sort((a, b) => b.min - a.min)[0] || null;
    return { mejor: mejor, masUsada: masUsada, mejorSinMinimo: !conMuestra.length && !!mejor };
  }

  /** Los jugadores de la muestra, del que más jugó al que menos, con sus minutos. PURA. */
  function plantel(mu) {
    const seg = new Map(), pjs = new Map();
    mu.tramos.forEach((t) => t.ids.forEach((id) => {
      seg.set(id, (seg.get(id) || 0) + t.seg);
      if (!pjs.has(id)) pjs.set(id, new Set());
      pjs.get(id).add(t.pp);
    }));
    return Array.from(seg.entries()).map(([id, s]) => ({ id: id, min: s / 60, pj: pjs.get(id).size }))
      .sort((a, b) => b.min - a.min);
  }

  /** El NetRtg de la elección MÁS cada otro jugador («Mostrar NetRtg del compañero»). PURA. */
  function socios(paq, mu, sel, ids) {
    const out = {};
    (ids || []).forEach((id) => {
      if (sel.indexOf(id) !== -1 || sel.length >= 5) return;
      const j = juntos(paq, mu, sel.concat([id]));
      if (j && !j.vacio && j.min >= 1 && fin(j.net)) out[id] = j.net;
    });
    return out;
  }

  /** Las unidades de la vista: con un jugador fijo, solo las que lo incluyen. PURA. */
  function listaDe(paq, mu, est) {
    const l = unidades(paq, mu, est.tam);
    return est.fijo ? l.filter(u => u.ids.indexOf(est.fijo) !== -1) : l;
  }

  /**
   * El equipo SIN este jugador en la muestra: todos los tramos en que no
   * estuvo. PURA. Es el «Off» del On/Off, pero de la ventana elegida (el
   * del motor es de la temporada).
   */
  function sinJugador(mu, id) {
    const e = { seg: 0, pf: 0, pc: 0, posF: 0, posC: 0, pjs: new Set(), exacta: mu.exactos };
    mu.tramos.forEach((t) => {
      if (t.ids.indexOf(String(id)) !== -1) return;
      e.seg += t.seg; e.pf += t.pf; e.pc += t.pc; e.posF += t.posF; e.posC += t.posC; e.pjs.add(t.pp);
    });
    if (!e.seg) return { seg: 0, min: 0, pj: 0, vacio: true };
    cerrar(e);
    delete e.pjs;
    return e;
  }

  /* ------------------------------------------------------- rotaciones */

  /**
   * El minuto a minuto de la muestra. PURA. Para cada jugador y cada minuto
   * de los 40 de juego: qué parte de los partidos de la muestra estuvo en
   * cancha (presencia, 0-1) y el +/- de su equipo mientras estuvo.
   * El suplementario no entra: son minutos que la mayoría de los partidos
   * no tienen, y estiraría el eje.
   */
  function rotaciones(paq, mu) {
    const n = mu.partidos.length;
    if (!n) return null;
    const por = new Map();
    const fila = (id) => {
      if (!por.has(id)) por.set(id, { id: id, seg: 0, pjs: new Set(), pres: new Array(40).fill(0), mm: new Array(40).fill(0) });
      return por.get(id);
    };
    mu.partidos.forEach((pp) => {
      const dif = (t) => { const m = marcadorEn(pp.linea, t); return m[0] - m[1]; };
      pp.tramos.forEach((x) => {
        if (!Array.isArray(x[2]) || x[2].length !== 5) return;
        const ids = x[2].map(i => String(pp.ids[i]));
        ids.forEach((id) => { const f = fila(id); f.seg += x[1] - x[0]; f.pjs.add(String(pp.id)); });
        for (let m = Math.floor(x[0] / 60); m < 40 && m * 60 < x[1]; m++) {
          const a = Math.max(x[0], m * 60), b = Math.min(x[1], m * 60 + 60);
          if (b <= a) continue;
          const d = dif(b) - dif(a);
          ids.forEach((id) => { const f = fila(id); f.pres[m] += (b - a) / 60; f.mm[m] += d; });
        }
      });
    });
    const jugadores = Array.from(por.values()).map(f => ({
      id: f.id, pj: f.pjs.size, minProm: f.seg / 60 / Math.max(1, f.pjs.size),
      pres: f.pres.map(v => Math.min(1, v / n)), mm: f.mm,
    })).sort((a, b) => b.pres.reduce((s, v) => s + v, 0) - a.pres.reduce((s, v) => s + v, 0));
    return { partidos: n, jugadores: jugadores };
  }

  /* ============================================================ VISTA */

  /*
   * `fijo` (2026-12-05): la MISMA card en la ficha del jugador. El jugador
   * va siempre en la elección (no se puede sacar), las tarjetas y la tabla
   * son las unidades que lo incluyen, y se suma el «sin él» de la muestra.
   * Así el entrenador lee Equipos y Jugadores con la misma lógica.
   */
  const ESTADO_DEF = { n: 0, cond: '', res: '', rival: '', tam: 5, sel: [], minimo: MINIMO_MIN, todas: false, orden: 'min', dir: -1, socios: false, rotModo: 'pres', fijo: '' };
  function estadoNormal(e) {
    const o = Object.assign({}, ESTADO_DEF, e || {});
    o.tam = TAMANOS.indexOf(Number(o.tam)) !== -1 ? Number(o.tam) : 5;
    o.fijo = o.fijo ? String(o.fijo) : '';
    o.sel = Array.isArray(o.sel) ? o.sel.map(String) : [];
    if (o.fijo) o.sel = [o.fijo].concat(o.sel.filter(id => id !== o.fijo));
    o.sel = o.sel.slice(0, 5);
    o.minimo = fin(Number(o.minimo)) && Number(o.minimo) >= 0 ? Number(o.minimo) : MINIMO_MIN;
    o.dir = o.dir === 1 ? 1 : -1;
    o.rotModo = o.rotModo === 'mm' ? 'mm' : 'pres';
    return o;
  }

  /*
   * LA FOTO (2026-12-05). En la revisión del club salían solo dorsales:
   * `torneoFotoJugador` arma la URL con la base del ARCHIVO DEL TORNEO, que
   * se pide recién la primera vez que alguien busca una foto y llega
   * después; la card de Quintetos ya estaba pintada y nadie la repintaba.
   * Y en una categoría sin torneo enganchado no hay `fotos` del padrón.
   * El play-by-play sale de Gesdeportiva y sus ids de jugador SON los de la
   * liga: la foto publicada es `<sitio>/fotos/<id>` (el padrón trae
   * exactamente esa ruta, 234 de 234 en LAB Norte). LNB y Liga Argentina
   * publican en el mismo sitio. Un id sin foto devuelve una silueta, y si
   * la imagen no carga queda el dorsal: nunca una imagen rota.
   */
  const BASE_GESDEPORTIVA = 'https://www.laliganacional.com.ar';
  function fotoDe(paq, id, equipo) {
    const nombre = nombreDe(paq, id);
    try {
      const f = typeof torneoFotoJugador === 'function' && equipo ? torneoFotoJugador(nombre, equipo) : null;
      if (f) return f;
    } catch (e) { /* sigue con la del id */ }
    if (/^\d{1,9}$/.test(String(id)) && /gesdeportiva/i.test(String((paq && paq.fuente) || ''))) return BASE_GESDEPORTIVA + '/fotos/' + id;
    return null;
  }

  /** El círculo de un jugador con lo que ya se sabe: foto, o dorsal, o inicial
      (`iniciales` la reemplaza).
      Lo comparte con las cuentas de box score (`sgadd-boxui.js`, punto 196). */
  function avatarHtml(nombre, dorsal, foto, clase, iniciales) {
    const respaldo = `<span class="uni-avatar-txt" aria-hidden="true">${dorsal ? '#' + esc(dorsal) : esc(iniciales || nombreCorto(nombre).charAt(0))}</span>`;
    if (!foto) return `<span class="uni-avatar ${clase || ''}">${respaldo}</span>`;
    return `<span class="uni-avatar ${clase || ''}"><img src="${esc(foto)}" alt="" referrerpolicy="no-referrer" class="foto-jugador"
      onerror="this.remove()">${respaldo}</span>`;
  }

  /** La foto del jugador si la liga la publicó; si no, un círculo con el dorsal. */
  function avatar(paq, id, equipo, clase) {
    return avatarHtml(nombreDe(paq, id), dorsalDe(paq, id), fotoDe(paq, id, equipo), clase);
  }

  const boton = (attrs, texto, activo, extra) => `<button type="button" ${attrs} aria-pressed="${activo ? 'true' : 'false'}"
    class="uni-btn${activo ? ' uni-btn-on' : ''}${extra ? ' ' + extra : ''}">${texto}</button>`;

  /** La barra de muestra: Temporada · Últimos 4 · 6 · 10, condición, resultado y rival. */
  function barraMuestra(paq, est) {
    const todos = partidosConTramos(paq);
    const rivales = [];
    todos.forEach((pp) => { if (pp.rival && !rivales.some(r => norm(r) === norm(pp.rival))) rivales.push(pp.rival); });
    rivales.sort((a, b) => String(a).localeCompare(String(b)));
    const sel = (campo, rotulo, opciones, valor) => `<label class="uni-sel">${rotulo}
      <select data-uni-filtro="${campo}">${opciones.map(o => `<option value="${esc(o[0])}"${o[0] === valor ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
    return `<div class="uni-barra no-imprimir" data-uni-muestra="1">
      <div class="uni-grupo" role="group" aria-label="Ventana de partidos" data-selector-ventana>${VENTANAS.map(n => boton(`data-uni-ventana="${n}"`, n ? 'Últimos ' + n : 'Temporada', est.n === n)).join('')}</div>
      ${sel('cond', 'Condición', [['', 'Todas'], ['LOCAL', 'Local'], ['VISITANTE', 'Visitante']], est.cond)}
      ${sel('res', 'Resultado', [['', 'Todos'], ['G', 'Ganado'], ['P', 'Perdido']], est.res)}
      ${sel('rival', 'Rival', [['', 'Todos']].concat(rivales.map(r => [r, r])), est.rival)}
    </div>`;
  }

  function rotuloMuestra(mu) {
    const f = mu.filtro, p = [];
    if (f.n) p.push('Últimos ' + f.n);
    else p.push('Temporada');
    if (f.cond) p.push(f.cond === 'LOCAL' ? 'de local' : 'de visitante');
    if (f.res) p.push(f.res === 'G' ? 'ganados' : 'perdidos');
    if (f.rival) p.push('contra ' + f.rival);
    return p.join(' · ') + ' · ' + mu.partidos.length + ' partido' + (mu.partidos.length === 1 ? '' : 's');
  }

  /** Una de las dos tarjetas de arriba (mejor y más usado). */
  function tarjeta(paq, u, tipo, tam, mu, marca, fijo) {
    const titulo = (tipo === 'mejor' ? 'Mejor ' : 'Más usado · ') + (tam === 5 ? '5' : CORTO[tam]) + (fijo ? ' con él' : '');
    if (!u) return `<section class="uni-card uni-card-${tipo}"><p class="uni-card-k">${titulo}</p><p class="text-xs text-muted">Sin unidades en esta muestra.</p></section>`;
    const metrica = (k, v) => `<div><p class="uni-met-k">${k}</p><p class="uni-met-v">${v}</p></div>`;
    return `<section class="uni-card uni-card-${tipo}" data-uni-destacada="${tipo}">
      <p class="uni-card-k">${titulo}</p>
      <p class="uni-card-net ${tono(u.net)}">${u.exacta ? '' : '<span class="uni-aprox" title="Posesiones estimadas">≈</span>'}${signo(u.net)}</p>
      <p class="uni-card-k2">NetRtg · por 100 posesiones</p>
      <ul class="uni-card-lista">${u.ids.map(id => `<li title="${esc(nombreDe(paq, id))}"${id === fijo ? ' class="uni-li-fijo"' : ''}><span class="uni-punto" aria-hidden="true"></span>${esc(nombreCorto(nombreDe(paq, id)))}</li>`).join('')}</ul>
      <div class="uni-card-mets">
        ${metrica('ORTG', num(u.ortg))}${metrica('DRTG', num(u.drtg))}${metrica('MIN TOT', num(u.min))}
        ${metrica('MIN/PJ', num(u.pj ? u.min / u.pj : null))}${metrica('PJ', u.pj)}
      </div>
      ${marca ? `<p class="text-[10px] dato-sec mt-2">${marca}</p>` : ''}
    </section>`;
  }

  /** La tabla de todas las unidades: ordenable, con el mínimo visible. */
  function tabla(paq, lista, est, mu, tam) {
    const sel = est.sel;
    const conSel = sel.length ? lista.filter(u => sel.every(id => u.ids.indexOf(id) !== -1)) : lista;
    if (sel.length > tam) {
      return `<p class="text-xs text-muted" data-uni-vacio="1">Elegiste ${sel.length} jugadores: ningún ${NOMBRE[tam].toLowerCase()} los tiene a todos. Mirá el panel «Juntos» o pasá a quintetos.</p>`;
    }
    const visibles = est.todas ? conSel.filter(u => !residual(u)) : conSel.filter(u => pasa(u, est.minimo));
    const resto = est.todas ? conSel.filter(residual) : [];
    const COLS = [
      ['pj', 'PJ', 'Partidos en que la unidad jugó junta'], ['min', 'MIN', 'Minutos juntos'],
      ['posF', 'POS OF', 'Posesiones en ataque'], ['posC', 'POS DEF', 'Posesiones en defensa'],
      ['ortg', 'ORTG', 'Puntos a favor cada 100 posesiones'], ['drtg', 'DRTG', 'Puntos en contra cada 100 posesiones'],
      ['net', 'NETRTG', 'ORTG menos DRTG'], ['mm', '+/-', 'Puntos a favor menos en contra'],
      ['efg', 'eFG%', 'Solo Temporada: lo calcula el motor'], ['efgC', 'eFG% riv.', 'Solo Temporada: lo calcula el motor'],
    ];
    const valor = (u, k) => (fin(u[k]) ? u[k] : -Infinity);
    const orden = visibles.slice().sort((a, b) => est.dir * (valor(a, est.orden) - valor(b, est.orden)) || b.min - a.min);
    const umb = umbral(paq, mu, tam);
    const mixta = !filtroActivo(mu.filtro);
    const th = (c) => {
      const act = est.orden === c[0];
      return `<th class="uni-th" aria-sort="${act ? (est.dir === 1 ? 'ascending' : 'descending') : 'none'}">
        <button type="button" data-uni-orden="${c[0]}" title="${esc(c[2])}">${c[1]}${act ? (est.dir === 1 ? ' ▲' : ' ▼') : ''}</button></th>`;
    };
    const fila = (u) => {
      const tenue = u.min < umb;
      return `<tr class="${tenue ? 'uni-tenue' : ''}" data-uni-fila="${esc(u.ids.join('-'))}">
        <td class="uni-td-nom">${u.ids.map((id) => {
          const on = sel.indexOf(id) !== -1;
          return `<span class="${on ? 'uni-nom-on' : ''}" title="${esc(nombreDe(paq, id))}">${esc(nombreCorto(nombreDe(paq, id)))}</span>`;
        }).join('<span class="uni-coma">, </span>')}</td>
        <td>${u.pj}</td><td>${tenue ? '~' : ''}${num(u.min)}</td>
        <td>${num(u.posF, 0)}</td><td>${num(u.posC, 0)}</td>
        <td>${num(u.ortg)}</td><td>${num(u.drtg)}</td>
        <td class="uni-td-net ${tono(u.net)}">${mixta && !u.exacta ? '<span class="uni-aprox" title="Posesiones estimadas">≈</span>' : ''}${signo(u.net)}</td>
        <td class="${tono(u.mm)}">${signo(u.mm, 0)}</td>
        <td class="dato-sec">${num(u.efg)}</td><td class="dato-sec">${num(u.efgC)}</td>
      </tr>`;
    };
    const ultima = resto.length ? `<tr class="uni-resto" data-uni-resto="1"><td class="uni-td-nom">${resto.length} unidad${resto.length === 1 ? '' : 'es'} con menos de 1 minuto juntas o sin posesión en un lado</td>
      <td></td><td>${num(resto.reduce((s, u) => s + u.min, 0))}</td><td colspan="8"></td></tr>` : '';
    if (!orden.length && !ultima) {
      return `<p class="text-xs text-muted" data-uni-vacio="1">Ninguna unidad ${sel.length ? 'con esos jugadores ' : ''}llega a ${num(est.minimo, 0)} minutos y ${MINIMO_POS} posesiones en cada lado en esta muestra. Bajá el mínimo o marcá «Mostrar todas».</p>`;
    }
    return `<div class="scrollbox"><table class="uni-tabla" data-uni-tabla="${tam}">
      <thead><tr><th class="uni-th uni-th-nom">Jugadores</th>${COLS.map(th).join('')}</tr></thead>
      <tbody>${orden.map(fila).join('')}${ultima}</tbody></table></div>`;
  }

  /** Las fotos del plantel, para tocar, y los botones de selección. */
  function plantelHtml(paq, mu, est, equipo, lista, tam) {
    let jugadores = plantel(mu);
    if (est.fijo) {
      const f = jugadores.find(j => j.id === est.fijo);
      jugadores = (f ? [f] : []).concat(jugadores.filter(j => j.id !== est.fijo));
    }
    const bad = est.socios ? socios(paq, mu, est.sel, jugadores.map(j => j.id)) : {};
    const sinSel = est.socios && !est.sel.length;
    const individual = sinSel ? (() => { const o = {}; jugadores.forEach((j) => { const x = juntos(paq, mu, [j.id]); if (x && fin(x.net)) o[j.id] = x.net; }); return o; })() : {};
    const d = destacadas(lista, est.minimo, umbral(paq, mu, est.tam));
    const tarjetaJ = (j) => {
      const on = est.sel.indexOf(j.id) !== -1;
      const v = sinSel ? individual[j.id] : bad[j.id];
      const nombre = nombreDe(paq, j.id);
      /* El jugador de la ficha no se toca: es el eje de la card. */
      if (j.id === est.fijo) {
        return `<span class="uni-jug uni-jug-on uni-jug-fijo" data-uni-fijo-jug="${esc(j.id)}" title="${esc(nombre)} · ${num(j.min)} min en ${j.pj} PJ · siempre en la elección">
          ${avatar(paq, j.id, equipo, '')}
          <span class="uni-jug-n">${esc(nombreCorto(nombre))}</span></span>`;
      }
      return `<button type="button" class="uni-jug${on ? ' uni-jug-on' : ''}" data-uni-jug="${esc(j.id)}" aria-pressed="${on}"
          title="${esc(nombre)} · ${num(j.min)} min en ${j.pj} PJ">
          ${avatar(paq, j.id, equipo, '')}
          ${fin(v) ? `<span class="uni-badge ${v >= 0 ? 'uni-badge-pos' : 'uni-badge-neg'}">${signo(v)}</span>` : ''}
          <span class="uni-jug-n">${esc(nombreCorto(nombre))}</span></button>`;
    };
    const conEl = est.fijo ? ' con él' : '';
    const nota = sinSel ? 'Sin nadie elegido, cada foto dice el NetRtg del equipo con ese jugador en cancha.'
      : est.fijo && est.sel.length === 1 ? 'Cada foto dice el NetRtg del equipo con él y ese compañero juntos en cancha (con al menos 1 minuto): sus mejores y peores socios.'
      : 'Cada foto dice el NetRtg del equipo con los elegidos MÁS ese jugador juntos (con al menos 1 minuto).';
    return `<div class="uni-plantel" role="group" aria-label="Jugadores: tocá para elegir">${jugadores.map(tarjetaJ).join('')}</div>
      <div class="uni-acciones no-imprimir">
        ${boton('data-uni-accion="mejor"', 'Mejor ' + (tam === 5 ? '5' : CORTO[tam]) + conEl, !!(d.mejor && mismos(est.sel, d.mejor.ids)), '')}
        ${boton('data-uni-accion="masusada"', 'Más usado ' + (tam === 5 ? '5' : CORTO[tam]) + conEl, !!(d.masUsada && mismos(est.sel, d.masUsada.ids)), '')}
        ${boton('data-uni-accion="socios"', 'Mostrar NetRtg del compañero', est.socios, '')}
        ${boton('data-uni-accion="limpiar"', est.fijo ? 'Solo él' : 'Limpiar', false, '')}
      </div>
      ${est.socios ? `<p class="text-[10px] dato-sec mt-1">${nota}</p>` : ''}`;
  }
  const mismos = (a, b) => a.length === b.length && a.every(x => b.indexOf(x) !== -1);

  /** El panel «Juntos»: lo que rinde la elección, en cualquier unidad. */
  function juntosHtml(paq, mu, est) {
    if (est.fijo) return conSinHtml(paq, mu, est);
    if (!est.sel.length) {
      return `<div class="uni-juntos uni-juntos-vacio" data-uni-juntos="0"><p class="text-xs text-muted">Tocá a los jugadores para ver cómo rinde el equipo cuando están juntos en la cancha, o elegí «Mejor» / «Más usado».</p></div>`;
    }
    const j = juntos(paq, mu, est.sel);
    const nombres = est.sel.map(id => nombreCorto(nombreDe(paq, id))).join(', ');
    if (!j || j.vacio) {
      return `<div class="uni-juntos" data-uni-juntos="1"><p class="uni-card-k">Juntos</p><p class="text-xs text-ink">${esc(nombres)}: no coincidieron en cancha en esta muestra.</p></div>`;
    }
    const m = (k, v) => `<div><p class="uni-met-k">${k}</p><p class="uni-met-v">${v}</p></div>`;
    return `<div class="uni-juntos" data-uni-juntos="1">
      <p class="uni-card-k">Juntos · NetRtg</p>
      <p class="uni-card-net ${tono(j.net)}">${j.exacta ? '' : '<span class="uni-aprox" title="Posesiones estimadas">≈</span>'}${signo(j.net)}</p>
      <div class="uni-card-mets uni-mets-6">
        ${m('ORTG', num(j.ortg))}${m('DRTG', num(j.drtg))}${m('MIN', num(j.min))}${m('POS', num(j.posF, 0))}${m('PJ', j.pj)}${m('UNIDADES', j.unidades == null ? '—' : j.unidades)}
      </div>
      <p class="text-xs text-ink mt-2">${esc(nombres)}. Cuenta todo el tiempo que estuvieron juntos, en cualquier quinteto y sin el mínimo de la tabla.</p>
    </div>`;
  }

  /**
   * En la ficha del jugador, el panel «Juntos» se parte en dos: el equipo
   * con la elección en cancha (él, o él y los compañeros que se toquen) y
   * el equipo SIN él en la misma muestra. La diferencia es su On/Off de la
   * ventana: la misma lectura que las fichas de arriba, pero con el recorte.
   */
  function conSinHtml(paq, mu, est) {
    const con = juntos(paq, mu, est.sel);
    const sin = sinJugador(mu, est.fijo);
    const nombreFijo = nombreCorto(nombreDe(paq, est.fijo));
    const otros = est.sel.filter(id => id !== est.fijo).map(id => nombreCorto(nombreDe(paq, id)));
    const m = (k, v) => `<div><p class="uni-met-k">${k}</p><p class="uni-met-v">${v}</p></div>`;
    const aprox = (x) => (x && x.exacta ? '' : '<span class="uni-aprox" title="Posesiones estimadas">≈</span>');
    const lado = (x, titulo, clave) => (!x || x.vacio
      ? `<div class="uni-juntos" data-uni-juntos="${clave}"><p class="uni-card-k">${titulo}</p><p class="text-xs text-ink">Sin minutos en esta muestra.</p></div>`
      : `<div class="uni-juntos" data-uni-juntos="${clave}">
          <p class="uni-card-k">${titulo}</p>
          <p class="uni-card-net ${tono(x.net)}">${aprox(x)}${signo(x.net)}</p>
          <div class="uni-card-mets uni-mets-6">
            ${m('ORTG', num(x.ortg))}${m('DRTG', num(x.drtg))}${m('MIN', num(x.min))}${m('POS', num(x.posF, 0))}${m('PJ', x.pj)}${clave === 'con' ? m('UNIDADES', x.unidades == null ? '—' : x.unidades) : m('+/-', signo(x.mm, 0))}
          </div></div>`);
    const dif = con && !con.vacio && sin && !sin.vacio && fin(con.net) && fin(sin.net) ? con.net - sin.net : null;
    const tituloCon = otros.length ? 'Con ' + nombreFijo + ' y ' + otros.join(', ') : 'Con ' + nombreFijo + ' en cancha';
    return `<div class="uni-consin" data-uni-consin="1">
      ${lado(con, tituloCon + ' · NetRtg', 'con')}
      ${lado(sin, 'Sin ' + nombreFijo + ' · NetRtg', 'sin')}
      <p class="text-xs text-ink uni-consin-dif" data-uni-dif="1">Diferencia en esta muestra:
        <b class="${tono(dif)}">${dif == null ? '—' : signo(dif)}</b> por 100 posesiones${otros.length ? ' (con los elegidos, contra el equipo sin él)' : ' (su On/Off de la ventana)'}.
        Cuenta todo el tiempo juntos, en cualquier quinteto y sin el mínimo de la tabla.</p>
    </div>`;
  }

  /** El mapa de calor de las rotaciones, a todo el ancho. */
  function rotacionesHtml(paq, mu, est) {
    const r = rotaciones(paq, mu);
    if (!r) return '';
    let jugs = r.jugadores.filter(j => j.minProm >= 1).slice(0, 15);
    /* En la ficha del jugador, su fila va arriba: es la que vino a mirar. */
    if (est.fijo) {
      const f = r.jugadores.find(j => j.id === est.fijo);
      jugs = (f ? [f] : []).concat(jugs.filter(j => j.id !== est.fijo));
    }
    if (!jugs.length) return '';
    const modo = est.rotModo;
    const maxMm = Math.max(1, ...jugs.map(j => Math.max(...j.mm.map(Math.abs))));
    const celda = (j, m) => {
      const p = j.pres[m], d = j.mm[m];
      let fondo;
      if (modo === 'mm') {
        if (p <= 0) fondo = 'transparent';
        else {
          const a = (0.18 + 0.72 * Math.min(1, Math.abs(d) / maxMm)).toFixed(2);
          fondo = d > 0 ? 'rgba(74,222,128,' + a + ')' : d < 0 ? 'rgba(248,113,113,' + a + ')' : 'rgba(148,163,184,.3)';
        }
      } else fondo = p > 0 ? 'rgba(var(--uni-acento-rgb, 247,148,30),' + (0.08 + 0.92 * p).toFixed(2) + ')' : 'transparent';
      return `<span class="uni-rc${m % 10 === 0 && m ? ' uni-rc-q' : ''}" style="background:${fondo}" data-pbp-tip="min ${m + 1} · ${Math.round(100 * p)} %${p > 0 ? ' · ' + signo(d, 0) : ''}"></span>`;
    };
    const sel = est.sel;
    const filas = jugs.map(j => `<div class="uni-rf${sel.indexOf(j.id) !== -1 ? ' uni-rf-on' : ''}" data-pbp-fila="${esc(nombreCorto(nombreDe(paq, j.id)))}">
        <span class="uni-rn" title="${esc(nombreDe(paq, j.id))}">${dorsalDe(paq, j.id) ? '<span class="dato-sec">#' + esc(dorsalDe(paq, j.id)) + '</span> ' : ''}${esc(nombreCorto(nombreDe(paq, j.id)))}</span>
        ${j.pres.map((p, m) => celda(j, m)).join('')}
        <span class="uni-rmin">${num(j.minProm)}'</span></div>`).join('');
    const cab = `<div class="uni-rf uni-rf-cab"><span class="uni-rn"></span>${['1.º', '2.º', '3.º', '4.º'].map(c => `<span class="uni-rq">${c} cuarto</span>`).join('')}<span class="uni-rmin">MIN</span></div>`;
    const eje = `<div class="uni-rf uni-rf-eje"><span class="uni-rn"></span>${Array.from({ length: 40 }, (x, m) => `<span class="uni-rt">${(m + 1) % 5 === 0 ? m + 1 : ''}</span>`).join('')}<span class="uni-rmin"></span></div>`;
    const ley = modo === 'mm'
      ? 'Color: el <b>+/- de su equipo</b> en ese minuto mientras estuvo en cancha, sumado en la muestra (verde suma, rojo resta; más intenso, más grande). Vacío: no jugó ese minuto.'
      : 'Intensidad: en qué parte de los partidos de la muestra estuvo en cancha en ese minuto (lleno = siempre). A la derecha, minutos por partido jugado.';
    return `<div class="uni-rot" data-uni-rotmodo="${modo}">
      <div class="uni-barra no-imprimir"><div class="uni-grupo" role="group" aria-label="Qué pinta el mapa">
        ${boton('data-uni-rot="pres"', 'Presencia', modo === 'pres')}${boton('data-uni-rot="mm"', '+/- en cancha', modo === 'mm')}</div>
        <span class="text-[10px] dato-sec">${esc(rotuloMuestra(mu))}</span></div>
      <div class="scrollbox"><div class="uni-rgrid" role="img" aria-label="Rotaciones minuto a minuto">${cab}${filas}${eje}</div></div>
      <p class="text-[11px] dato-sec mt-1 leading-snug">${ley} Del play-by-play oficial; el suplementario no entra en el eje.</p>
    </div>`;
  }

  /**
   * El bloque de unidades de un equipo. PURA.
   * Devuelve null si el paquete no trae la cancha tramo a tramo: entonces
   * la card sigue con las tablas del paquete, como antes.
   * @returns {{unidades: string, rotaciones: string} | null}
   */
  function html(paq, estado, opciones) {
    if (!partidosConTramos(paq).length) return null;
    const fijo = opciones && opciones.fijo ? String(opciones.fijo) : '';
    const est = estadoNormal(Object.assign({}, estado, fijo ? { fijo: fijo } : {}));
    const equipo = (opciones && opciones.equipo) || '';
    const mu = muestra(paq, est);
    const attrFijo = est.fijo ? ` data-uni-fijo="${esc(est.fijo)}"` : '';
    const pie = `<p class="text-[11px] dato-sec mt-2 leading-snug" data-uni-nota="1">Tocá un encabezado para ordenar. NetRtg es ORTG menos DRTG, por cada 100 posesiones.
      Por defecto: al menos ${num(est.minimo, 0)} minutos juntos y ${MINIMO_POS} posesiones en cada lado. Las muestras chicas varían mucho: leelas con cuidado (con <b>~</b> y atenuadas, debajo del umbral del motor).
      Con la casilla marcada, las unidades con menos de 1 minuto juntas o sin posesión en un lado se agrupan en la última línea, con sus minutos totales.
      ${mu.exactos
        ? 'Los puntos y las posesiones salen tramo a tramo del play-by-play, con la cuenta del motor: los números son exactos en cualquier muestra.' + (filtroActivo(mu.filtro) ? ' eFG% solo en Temporada.' : '')
        : filtroActivo(mu.filtro)
        ? 'En esta muestra las posesiones son <b>estimadas</b>: las del cuarto, repartidas por los segundos de cada tramo (los minutos y los puntos son exactos). eFG% solo en Temporada.'
        : 'Temporada: las unidades que el motor calcula (las 15 con más minutos de cada tamaño) van con sus números exactos; las marcadas con <b>≈</b> tienen las posesiones estimadas por el ritmo del cuarto.'}
      ${mu.total < ((paq.partidos || {}).validados || 0) ? ' La cancha tramo a tramo llega en ' + mu.total + ' de los ' + paq.partidos.validados + ' partidos validados.' : ''}</p>`;
    if (!mu.partidos.length) {
      return {
        unidades: `<div class="uni-raiz" data-unidades="1" data-uni-equipo="${esc(equipo)}"${attrFijo}>${barraMuestra(paq, est)}
          <p class="text-xs text-muted" data-uni-vacio="1">Ningún partido cumple el recorte (${esc(rotuloMuestra(mu))}).</p></div>`,
        rotaciones: '',
      };
    }
    const lista = listaDe(paq, mu, est);
    const d = destacadas(lista, est.minimo, umbral(paq, mu, est.tam));
    const tabs = `<div class="uni-grupo uni-tams" role="group" aria-label="Tamaño de la unidad">${TAMANOS.map(t => boton(`data-uni-tam="${t}"`, t === 5 ? '5 en cancha' : t === 3 ? 'Tríos' : 'Dúos', est.tam === t, 'uni-btn-tam')).join('')}</div>`;
    const marcaMejor = d.mejorSinMinimo ? 'Ninguna llega a la muestra mínima: es la mejor con al menos 1 minuto. Muestra chica.'
      : 'Entre las que tienen al menos ' + num(Math.max(est.minimo, umbral(paq, mu, est.tam)), 0) + ' minutos juntos y ' + MINIMO_POS + ' posesiones por lado.';
    const unidadesHtml = `<div class="uni-raiz" data-unidades="1" data-uni-equipo="${esc(equipo)}"${attrFijo}>
      <div data-subcard="equipo.pbp.quintetos-destacados">${barraMuestra(paq, est)}
      <p class="text-[11px] text-muted mb-2">${est.fijo ? 'Las unidades en las que está él: la mejor por NetRtg y la más usada.' : 'El mejor por NetRtg y el más usado.'} PJ: partidos que la unidad jugó junta. <span class="dato-sec">${esc(rotuloMuestra(mu))}</span></p>
      ${tabs}
      <div class="uni-cards">${tarjeta(paq, d.mejor, 'mejor', est.tam, mu, marcaMejor, est.fijo)}${tarjeta(paq, d.masUsada, 'usada', est.tam, mu, '', est.fijo)}</div></div>
      <div data-subcard="equipo.pbp.quintetos-todas">
      <h5 class="uni-h">${est.fijo ? 'Sus unidades' : 'Todas las unidades'} · ${est.tam === 5 ? 'quintetos' : est.tam === 3 ? 'tríos' : 'dúos'}</h5>
      <p class="text-[11px] text-muted mb-2">${est.fijo ? 'Él va siempre. Tocá a sus compañeros para ver cómo rinde el equipo con ellos juntos en la cancha.' : 'Tocá a los jugadores para ver cómo rinde el equipo cuando están juntos en la cancha.'}</p>
      ${plantelHtml(paq, mu, est, equipo, lista, est.tam)}
      ${juntosHtml(paq, mu, est)}
      <div class="uni-minimo no-imprimir">
        <label class="uni-sel">Mínimo de minutos juntos
          <input type="number" min="0" step="1" inputmode="numeric" value="${esc(est.minimo)}" data-uni-minimo="1"></label>
        <label class="uni-check"><input type="checkbox" data-uni-todas="1"${est.todas ? ' checked' : ''}> Mostrar todas (sin mínimo)</label>
      </div>
      ${tabla(paq, lista, est, mu, est.tam)}
      ${pie}
      </div>
    </div>`;
    return { unidades: unidadesHtml, rotaciones: `<div class="uni-raiz" data-unidades-rot="1">${rotacionesHtml(paq, mu, est)}</div>` };
  }

  /* ======================================================= INTERACCIÓN */

  /* El estado de cada equipo sobrevive a cambiar de pestaña y de categoría. */
  const estados = new Map();
  /* Con jugador fijo, su propia clave: la ficha no pisa la card del equipo. */
  const claveEstado = (equipo, fijo) => norm(equipo) + (fijo ? '|' + fijo : '');
  function estadoDe(equipo, fijo) {
    return estadoNormal(Object.assign({}, estados.get(claveEstado(equipo, fijo)), fijo ? { fijo: String(fijo) } : {}));
  }
  function guardar(equipo, cambio, fijo) {
    const e = estadoNormal(Object.assign({}, estadoDe(equipo, fijo), cambio));
    estados.set(claveEstado(equipo, fijo), e);
    return e;
  }

  /** Aplica una acción al estado. PURA salvo por `guardar` (el Map de arriba). */
  function aplicar(paq, est, accion) {
    const mu = muestra(paq, est);
    const lista = listaDe(paq, mu, est);
    const d = destacadas(lista, est.minimo, umbral(paq, mu, est.tam));
    const c = {};
    switch (accion.tipo) {
      case 'ventana': c.n = accion.valor; break;
      case 'filtro': c[accion.campo] = accion.valor; break;
      case 'tam': c.tam = accion.valor; break;
      case 'jug': {
        if (accion.valor === est.fijo) break;
        const s = est.sel.slice(), i = s.indexOf(accion.valor);
        if (i !== -1) s.splice(i, 1); else if (s.length < 5) s.push(accion.valor);
        c.sel = s; break;
      }
      case 'mejor': c.sel = d.mejor ? d.mejor.ids.slice() : []; break;
      case 'masusada': c.sel = d.masUsada ? d.masUsada.ids.slice() : []; break;
      case 'socios': c.socios = !est.socios; break;
      case 'limpiar': c.sel = []; break;
      case 'orden': if (est.orden === accion.valor) c.dir = -est.dir; else { c.orden = accion.valor; c.dir = -1; } break;
      case 'minimo': c.minimo = accion.valor; break;
      case 'todas': c.todas = !!accion.valor; break;
      case 'rot': c.rotModo = accion.valor; break;
      default: break;
    }
    return estadoNormal(Object.assign({}, est, c));
  }

  /** Lee del evento qué tocó el DT. PURA sobre el elemento. */
  function accionDe(el) {
    if (!el || !el.getAttribute) return null;
    const a = (k) => el.getAttribute(k);
    if (a('data-uni-ventana') !== null) return { tipo: 'ventana', valor: Number(a('data-uni-ventana')) };
    if (a('data-uni-tam') !== null) return { tipo: 'tam', valor: Number(a('data-uni-tam')) };
    if (a('data-uni-jug') !== null) return { tipo: 'jug', valor: a('data-uni-jug') };
    if (a('data-uni-accion') !== null) return { tipo: a('data-uni-accion') };
    if (a('data-uni-orden') !== null) return { tipo: 'orden', valor: a('data-uni-orden') };
    if (a('data-uni-rot') !== null && el.tagName === 'BUTTON') return { tipo: 'rot', valor: a('data-uni-rot') };
    if (a('data-uni-filtro') !== null) return { tipo: 'filtro', campo: a('data-uni-filtro'), valor: el.value };
    if (a('data-uni-minimo') !== null) return { tipo: 'minimo', valor: Number(el.value) };
    if (a('data-uni-todas') !== null) return { tipo: 'todas', valor: el.checked };
    return null;
  }

  /**
   * Atiende un clic o un cambio dentro de la card montada. No engancha
   * listeners propios: lo llaman los MISMOS handlers de `SGADD_PBP.activar`
   * (un solo listener por tipo en el nodo, por delegación).
   * @param {Event} ev
   * @param {Element} nodo  el `.pbp-montaje` de la card
   * @param {function} paqueteDe  devuelve el paquete pintado en ese nodo
   * @returns {boolean} true si el evento era de las unidades
   */
  const SEL_CLIC = '[data-uni-ventana],[data-uni-tam],[data-uni-jug],[data-uni-accion],[data-uni-orden],button[data-uni-rot]';
  const SEL_CAMBIO = '[data-uni-filtro],[data-uni-minimo],[data-uni-todas]';
  function manejar(ev, nodo, paqueteDe) {
    const sel = ev && ev.type === 'change' ? SEL_CAMBIO : SEL_CLIC;
    const el = ev && ev.target && ev.target.closest ? ev.target.closest(sel) : null;
    if (!el || !nodo || !nodo.contains || !nodo.contains(el)) return false;
    const accion = accionDe(el);
    if (!accion) return false;
    const raiz = nodo.querySelector('[data-unidades]');
    const paq = paqueteDe ? paqueteDe() : null;
    if (!raiz || !paq) return true;
    const equipo = raiz.getAttribute('data-uni-equipo') || '';
    const fijo = raiz.getAttribute('data-uni-fijo') || '';
    const est = aplicar(paq, estadoDe(equipo, fijo), accion);
    guardar(equipo, est, fijo);
    const r = html(paq, est, { equipo: equipo, fijo: fijo });
    if (!r) return true;
    /* Se reemplazan los dos bloques (unidades y rotaciones), y el foco
       vuelve al control que se tocó: con teclado no se pierde el lugar. */
    const tmp = document.createElement('div');
    tmp.innerHTML = r.unidades;
    raiz.replaceWith(tmp.firstElementChild);
    const rot = nodo.querySelector('[data-unidades-rot]');
    if (rot) { tmp.innerHTML = r.rotaciones; rot.replaceWith(tmp.firstElementChild); }
    const attr = ['data-uni-ventana', 'data-uni-tam', 'data-uni-jug', 'data-uni-accion', 'data-uni-orden', 'data-uni-rot', 'data-uni-filtro', 'data-uni-minimo', 'data-uni-todas']
      .find(k => el.getAttribute(k) !== null);
    if (attr) {
      const v = el.getAttribute(attr);
      const nuevo = nodo.querySelector('[' + attr + '="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v) + '"]');
      if (nuevo && nuevo.focus) nuevo.focus();
    }
    return true;
  }

  return {
    TAMANOS, VENTANAS, MINIMO_MIN, MINIMO_POS,
    partidosConTramos, partidosDelFiltro, filtro, marcadorEn, ritmoPorPeriodo, muestra, unidades, exactas, juntos, listaDe, sinJugador,
    destacadas, plantel, socios, rotaciones, fotoDe, avatarHtml, pasa, residual, umbral, estadoNormal, aplicar, accionDe, nombreCorto,
    html, manejar, estadoDe, guardar,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_UNIDADES;
