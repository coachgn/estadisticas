/* =====================================================================
   SGADD · EL POST-PARTIDO EN CUATRO BLOQUES (punto 198)

   Qué pasó · Por qué · Con quién (Quiénes sin play-by-play) · Qué ajustar.

   Cada bloque: una FRASE, un dibujo y, plegadas, las secciones de siempre
   ENTERAS (con sus mismos ids): ningún dato se pierde.

   PURO arriba (test-postpartido.js): `modelo()` y las reglas fijas. La
   vista abajo. Lo que sale del play-by-play llega después de pintar y lo
   completa `completar()`; sin él, la frase de box score ya dice algo.
   Nada se inventa: un dato que falta no se dibuja.
   ===================================================================== */
const SGADD_POSTPARTIDO = (function () {
  'use strict';

  const mod = (g, ruta) => g !== undefined ? g : (typeof require === 'function' ? require(ruta) : null);
  const core = () => (typeof SGADD !== 'undefined') ? SGADD : require('./sgadd-core.js');
  const box = () => mod(typeof SGADD_BOX !== 'undefined' ? SGADD_BOX : undefined, './sgadd-box.js');
  const partidoMod = () => mod(typeof SGADD_PARTIDO !== 'undefined' ? SGADD_PARTIDO : undefined, './sgadd-partido.js');
  const unidades = () => mod(typeof SGADD_UNIDADES !== 'undefined' ? SGADD_UNIDADES : undefined, './sgadd-unidades.js');
  const conquien = () => mod(typeof SGADD_CONQUIEN !== 'undefined' ? SGADD_CONQUIEN : undefined, './sgadd-conquien.js');

  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const fin = (v) => typeof v === 'number' && isFinite(v);
  const n0 = (v) => fin(v) ? String(Math.round(v)) : '';
  const coma = (v, d) => v.toFixed(d === undefined ? 1 : d).replace('.', ',');
  const pl = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
  const n1 = (v) => fin(v) ? coma(Math.round(v * 10) / 10).replace(',0', '') : '';
  const dec1 = (v) => fin(v) ? coma(v) : '';
  const signo = (v, d) => {
    if (!fin(v)) return '';
    const t = d === 0 || Number.isInteger(v) ? String(Math.abs(Math.round(v))) : coma(Math.abs(v), d === undefined ? 1 : d);
    return (v > 0 && Number(t.replace(',', '.')) ? '+' : v < 0 && Number(t.replace(',', '.')) ? '−' : '') + t;
  };
  const pct = (v) => fin(v) ? coma(v * 100) : '';
  const titulo = (s) => String(s || '').trim().toLowerCase().replace(/(^|[\s'.-])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase());

  /* El nombre corto de un equipo: sin división, paréntesis ni «Básquet». */
  function corto(nombre) {
    const t = String(nombre || '').replace(/\s*-\s*[MF]M?\s*$/i, '').replace(/\([^)]*\)/g, ' ')
      .replace(/\b(b[aá]squet|basket(ball)?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    return titulo(t || nombre);
  }

  const claveP = (n) => core().clavePersona(core().texto(n));
  const val = (fila, k) => { const v = fila ? fila[k] : null; return fin(v) ? v : null; };

  /* ================================================================ MOTOR */

  const COLS_Q = [['PTS Q1', '1.º'], ['PTS Q2', '2.º'], ['PTS Q3', '3.º'], ['PTS Q4', '4.º'], ['PTS OT', 'Supl.']];
  const ORDINAL = ['primer', 'segundo', 'tercer', 'último'];

  /** Los parciales de `Base Datos E`. null sin los cuatro cuartos de los dos. PURA. */
  function cuartos(propio, riv) {
    if (!propio || !riv) return null;
    const n = (f, c) => { const v = f && f.fila ? core().num(f.fila[c]) : null; return fin(v) ? v : null; };
    const usadas = COLS_Q.filter(([c]) => [propio, riv].some(l => n(l, c) !== null)
      && (c !== 'PTS OT' || [propio, riv].some(l => n(l, c) > 0)));
    if (usadas.filter(([c]) => c !== 'PTS OT').length < 4) return null;
    return { rotulos: usadas.map(x => x[1]), ot: usadas.some(x => x[0] === 'PTS OT'),
      p: usadas.map(([c]) => n(propio, c)), r: usadas.map(([c]) => n(riv, c)) };
  }

  /** El margen del partido: PTS contra PTS del rival (o PTSopp). PURA. */
  function margenDe(propio, riv) {
    const a = val(propio && propio.fila, 'PTS');
    const b = riv ? val(riv.fila, 'PTS') : val(propio && propio.fila, 'PTSopp');
    return a !== null && b !== null ? a - b : null;
  }

  /**
   * El cuarto de mayor parcial del GANADOR, solo si es único (con empate no se
   * puede decir «el mejor»). `rompio`: además quedó arriba al cierre de ese
   * cuarto y en todos los cortes que siguieron. PURA.
   */
  function cuartoClave(c, d) {
    if (!c || !d) return null;
    const s = Math.sign(d);
    const g = [], acumulado = [];
    let acc = 0;
    for (let i = 0; i < 4 && i < c.p.length; i++) {
      if (c.p[i] === null || c.r[i] === null) return null;
      g.push((c.p[i] - c.r[i]) * s);
      acc += g[i];
      acumulado.push(acc);
    }
    const max = Math.max.apply(null, g);
    if (!(max >= 8) || g.filter(v => v === max).length > 1) return null;
    const i = g.indexOf(max);
    return { i: i, g: max, rompio: Math.abs(d) >= 8 && max >= 0.5 * Math.abs(d) && acumulado.slice(i).every(v => v > 0) };
  }

  const cercaDeLaPrevia = (m) => fin(m.previsto) && Math.abs(m.margen - m.previsto) <= 5 && Math.sign(m.previsto) === Math.sign(m.margen);

  /**
   * El cuarto que la frase NOMBRA (o null): es la única regla de la frase y del
   * resaltado de columna. Orden: suplementario, «se rompió», cerca de la previa
   * y recién ahí el cuarto, si además explica la mitad del margen. PURA.
   */
  function cuartoNombrado(m, sinRotura) {
    const c = m.cuartos;
    if (!fin(m.margen) || !m.margen || (c && c.ot) || m.ot) return null;
    const q_ = cuartoClave(c, m.margen);
    if (!q_) return null;
    if (q_.rompio && !sinRotura) return q_;
    if (cercaDeLaPrevia(m) || q_.g < 0.5 * Math.abs(m.margen)) return null;
    return q_;
  }

  /** La frase del primer bloque: el resultado y UNA razón. `sinRotura` es la neutra. PURA. */
  function quePaso(m, sinRotura) {
    if (!fin(m.margen)) return '';
    const d = m.margen;
    if (!d) return 'Se empató.';
    const cab = (d > 0 ? 'Se ganó por ' : 'Se perdió por ') + Math.abs(d);
    const c = m.cuartos;
    if ((c && c.ot) || m.ot) return cab + ' en el suplementario.';
    const q_ = cuartoNombrado(m, sinRotura);
    if (q_) {
      const parcial = c.p[q_.i] + ' a ' + c.r[q_.i] + '.';
      if (q_.rompio && !sinRotura) return cab + ' y el partido se rompió en el ' + ORDINAL[q_.i] + ' cuarto: ' + parcial;
      return cab + '. El ' + (d > 0 ? 'mejor' : 'peor') + ' cuarto fue el ' + ['primero', 'segundo', 'tercero', 'último'][q_.i] + ': ' + parcial;
    }
    if (cercaDeLaPrevia(m)) return cab + ', cerca de lo que daba la previa (' + signo(m.previsto) + ').';
    if (fin(m.previsto)) return cab + '; la previa daba ' + signo(m.previsto) + '.';
    return cab + '.';
  }

  /** ¿Hubo empate o cambio de líder después del cuarto `i` (0 a 3)? PURA. */
  function seDiscutio(linea, i, margen) {
    const s = Math.sign(margen), corte = (i + 1) * 600;
    let alCorte = 0;
    for (const x of linea || []) {
      const d = (x[1] - x[2]) * s;
      if (x[0] <= corte) alCorte = d;
      else if (d <= 0) return true;
    }
    return alCorte <= 0;
  }

  const TIPO_FRASE = { T3: ['con el triple', 'en los triples', 'los triples'], T2: ['con los dobles', 'en los dobles', 'los dobles'],
    T1: ['en la línea de libres', 'en los libres', 'los libres'] };

  /** La frase del segundo bloque: tipo de tiro y/o volumen del lado ganador. PURA. */
  function porQue(m) {
    const o = m.origen;
    if (!o || !fin(m.margen) || !m.margen) return '';
    const s = Math.sign(m.margen), g = s > 0;
    const tc = m.tc;   // { p: {i, c, efg}, r: {…} } o null
    let vol = 0, peor = false;
    if (tc && fin(tc.p.i) && fin(tc.r.i)) {
      vol = (tc.p.i - tc.r.i) * s;   // del lado ganador
      if (fin(tc.p.efg) && fin(tc.r.efg)) peor = (tc.p.efg - tc.r.efg) * s < 0;
    }
    const veredicto = g ? 'Se ganó' : 'Se perdió';
    /* «Cantidad» o «puntería» solo se dice si los puntos de CAMPO del ganador son el mayor aporte. */
    const aporte = (ids) => o.tipos.filter(t => ids.indexOf(t.id) >= 0).reduce((a, t) => a + t.dif * s, 0);
    const campo = aporte(['T2', 'T3']);
    const porElCampo = campo > 0 && campo > aporte(['T1']);
    if (porElCampo && vol >= 8 && peor) {
      return veredicto + ' por cantidad, no por puntería: ' + vol + ' tiros de campo ' + (g ? 'más, con peor eFG%.' : 'menos, con mejor eFG%.');
    }
    if (porElCampo && !g && vol <= -8 && fin(tc.p.efg) && tc.r.efg - tc.p.efg >= 0.05) {
      return 'Se perdió por puntería, no por cantidad: ' + (-vol) + ' tiros de campo más, con ' + pct(tc.p.efg) + ' % de eFG contra ' + pct(tc.r.efg) + ' %.';
    }
    const orden = o.tipos.map(t => ({ id: t.id, v: t.dif * s })).sort((a, b) => b.v - a.v);
    const favor = orden[0], contra = orden[orden.length - 1];
    let f = '';
    if (favor && favor.v > 0) {
      f = veredicto + ' ' + TIPO_FRASE[favor.id][g ? 0 : 1];
      if (vol >= 8) f += ' y con ' + vol + ' tiros de campo ' + (g ? 'más' : 'menos');
      f += '.';
      if (contra && contra.v <= -6) f += ' En ' + TIPO_FRASE[contra.id][2] + (g ? ' se cedió.' : ' se sacó ventaja.');
    }
    return f;
  }

  /** De dónde salieron los puntos; null si no suma EXACTO al margen. PURA. */
  function origenDe(propio, riv, margen) {
    const B = box();
    if (!B || !propio || !riv || !fin(margen)) return null;
    const o = B.origenDelMargen(propio.fila, riv.fila);
    if (!o || !o.tipos) return null;
    const suma = o.tipos.reduce((a, t) => a + t.dif, 0);
    return suma === margen ? o : null;
  }

  const tiroCampo = (f) => {
    const c2 = val(f, 'T2C'), c3 = val(f, 'T3C'), i2 = val(f, 'T2I'), i3 = val(f, 'T3I');
    const c = val(f, 'TCC') !== null ? val(f, 'TCC') : (c2 !== null && c3 !== null ? c2 + c3 : null);
    const i = val(f, 'TCI') !== null ? val(f, 'TCI') : (i2 !== null && i3 !== null ? i2 + i3 : null);
    return { c: c, i: i, efg: c !== null && i > 0 && c3 !== null ? (c + 0.5 * c3) / i : null };
  };

  const MIN_TRIPLES_OJO = 4, TOV_OJO = 0.08, MIN_PREVIOS_OJO = 3;
  /**
   * A lo sumo UN aviso. PURA. `hab`: { t3P, t3R, efgP } de los partidos
   * PREVIOS; sin habitual no hay aviso.
   */
  function ojo(x) {
    const hab = x.habituales || {}, d = x.margen;
    if (!x.riv || !fin(d)) return null;
    /* Un «habitual» de uno o dos partidos no es habitual. */
    const basta = { p: hab.nP >= MIN_PREVIOS_OJO, r: hab.nR >= MIN_PREVIOS_OJO };
    const cands = [['p', x.propio, hab.t3P], ['r', x.riv, hab.t3R]].map(([lado, l, h]) => {
      const c = val(l && l.fila, 'T3C'), i = val(l && l.fila, 'T3I');
      if (c === null || !i || !fin(h) || !basta[lado]) return null;
      const esp = Math.round(h * i), dif = c - esp;
      if (Math.abs(dif) < MIN_TRIPLES_OJO) return null;
      if (!(3 * Math.abs(dif) >= Math.abs(d) / 3 || Math.abs(d) < 10)) return null;
      return { tipo: 'triples', lado: lado, c: c, i: i, esperado: esp, dif: dif, habitual: h, puntos: 3 * Math.abs(dif), margen: d };
    }).filter(Boolean).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    if (cands.length) return cands[0];
    const f = (x.factores || []).find(k => k.k === 'PP%');
    if (f && basta.r && fin(f.habitualRival) && fin(f.rival) && f.rival - f.habitualRival >= TOV_OJO - 1e-9) {
      const efg = (x.factores || []).find(k => k.k === 'eFG%');
      const tapo = d > 0 && efg && fin(efg.habitual) && efg.habitual - efg.propio >= 0.03 ? efg : null;
      return { tipo: 'perdidas', valor: f.rival, habitual: f.habitualRival, n: val(x.riv.fila, 'PP'),
        efg: tapo ? tapo.propio : null, efgHab: tapo ? tapo.habitual : null };
    }
    return null;
  }

  /* ------------------------------------------------- fuera de lo habitual */

  const UNIDAD = { PTS: ['pts', 'pts'], RT: ['reb', 'reb'], AST: ['ast', 'ast'], PR: ['recupero', 'recuperos'], PP: ['pérdida', 'pérdidas'], PLAYS: ['jugada', 'jugadas'] };
  /* Diferencia mínima con el promedio para estar «fuera de lo habitual». */
  const DIF_MIN = { PTS: 4, RT: 3, AST: 2, PR: 3, PP: 3, PLAYS: 0 };
  const PRINCIPALES = ['PTS', 'RT', 'AST'];
  /* Lo demás (pérdidas, recuperos, jugadas) solo completa hasta esta cantidad. */
  const CON_RELLENO = 3;
  /* Lo que un jugador tiene que hacer para que se lo nombre en una frase. */
  const PISO = { PTS: 8, RT: 7, AST: 4 };
  const rotulos = (lado) => {
    const P = partidoMod();
    const r = P && P.rotulador ? P.rotulador((lado && lado.box) || []) : (j) => core().texto(j['NOMBRES']).split(',')[0];
    return (j) => titulo(r(j));
  };

  /** La marca que se muestra de un jugador: PTS, RT y AST primero; PR/PP antes que PLAYS. PURA. */
  function destacadoDe(x) {
    const lista = [];
    const pasa = (k, valor, media) => Math.abs(valor - media) >= DIF_MIN[k] - 1e-9;
    const sumar = (marcas, ids) => ids.forEach((k) => {
      const m = marcas && marcas[k], v = x.fila[k];
      if (m && m.atipico && fin(v) && pasa(k, v, m.media)) lista.push({ clave: k, z: m.z, media: m.media, valor: v });
    });
    sumar(x.marcas, PRINCIPALES);
    if (!lista.length) sumar(x.otras, ['PR', 'PP']);
    if (!lista.length) sumar(x.marcas, ['PLAYS']);
    if (lista.length) return lista.sort((a, b) => Math.abs(b.z) - Math.abs(a.z))[0];
    const d = x.marcas ? null : x.destacado;
    return d && pasa(d.clave, d.valor, d.media) ? d : null;
  }

  /**
   * Máximo 5 nuestros y 3 de ellos, sin repetir jugador. Sin rivales fuera de
   * lo habitual van sus 3 goleadores contra su promedio previo. PURA.
   */
  function fuera(a, propio, riv) {
    const item = (rot, x, d) => ({ clave: claveP(x.fila['NOMBRES']), nombre: rot(x.fila), completo: core().texto(x.fila['NOMBRES']),
      dorsal: core().texto(x.fila['DORSAL']).trim(), fila: x.fila, id: d.clave, valor: d.valor, media: d.media, z: d.z,
      unidad: UNIDAD[d.clave][d.valor === 1 ? 0 : 1] });
    const de = (lista, lado, tope) => {
      if (!lado) return [];
      const rot = rotulos(lado), vistos = new Set();
      const orden = { PTS: 0, RT: 0, AST: 0, PR: 1, PP: 1, PLAYS: 2 };
      const todos = (lista || []).filter(x => x.fiable).map(x => ({ x: x, d: destacadoDe(x) })).filter(y => y.d && UNIDAD[y.d.clave])
        .sort((p, q) => orden[p.d.clave] - orden[q.d.clave] || Math.abs(q.d.z) - Math.abs(p.d.z))
        .filter((y) => { const k = claveP(y.x.fila['NOMBRES']); if (vistos.has(k)) return false; vistos.add(k); return true; });
      const primeros = todos.filter(y => !orden[y.d.clave]).slice(0, tope);
      const relleno = todos.filter(y => orden[y.d.clave]).slice(0, Math.max(0, CON_RELLENO - primeros.length));
      return primeros.concat(relleno).map(y => item(rot, y.x, y.d));
    };
    const out = { nuestros: de(a && a.propios, propio, 5), ellos: de(a && a.rivales, riv, 3), goleadores: false };
    if (!out.ellos.length && riv) {
      const rot = rotulos(riv);
      const marcas = new Map(((a && a.rivales) || []).map(x => [claveP(x.fila['NOMBRES']), x.marcas && x.marcas.PTS]));
      out.ellos = (riv.box || []).filter(j => val(j, 'PTS') > 0).sort((x, y) => y['PTS'] - x['PTS']).slice(0, 3).map((j) => {
        const m = marcas.get(claveP(j['NOMBRES']));
        return item(rot, { fila: j }, { clave: 'PTS', valor: j['PTS'], media: m ? m.media : null, z: 0 });
      });
      out.goleadores = out.ellos.length > 0;
    }
    return out;
  }

  /** La frase de «Quiénes» con lo que sabe el box score. No dice con quién jugó nadie. PURA. */
  function fraseBox(propio, fueraLista) {
    const filas = ((propio && propio.box) || []).filter(j => val(j, 'PTS') !== null);
    if (!filas.length) return '';
    const rot = rotulos(propio);
    const goleador = filas.slice().sort((a, b) => b['PTS'] - a['PTS'])[0];
    if (!goleador['PTS']) return '';
    const igual = filas.filter(j => j['PTS'] === goleador['PTS']);
    const nombrados = new Set(igual.length > 2 ? [] : igual.map(j => claveP(j['NOMBRES'])));
    let f = igual.length > 2 ? '' : igual.map(rot).join(' y ') + (igual.length > 1 ? ' hicieron ' : ' hizo ') + pl(goleador['PTS'], 'punto', 'puntos') + (igual.length > 1 ? ' cada uno.' : '.');
    const rebotes = (nombre, n, ro) => ' ' + nombre + ' tomó ' + pl(n, 'rebote', 'rebotes') + (ro ? ', ' + pl(ro, 'ofensivo', 'ofensivos') : '') + '.';
    const otro = (fueraLista || []).find(x => x.z > 0 && PISO[x.id] && x.valor >= PISO[x.id] && !nombrados.has(x.clave));
    if (otro) {
      if (otro.id === 'RT') f += rebotes(otro.nombre, otro.valor, val(otro.fila, 'RO'));
      else if (otro.id === 'AST') f += ' ' + otro.nombre + ' repartió ' + pl(otro.valor, 'asistencia', 'asistencias') + '.';
      else f += ' ' + otro.nombre + ' sumó ' + n0(otro.valor) + ', sobre un promedio de ' + dec1(otro.media) + '.';
    } else {
      const max = Math.max(0, ...filas.map(j => val(j, 'RT') || 0));
      const top = filas.filter(j => val(j, 'RT') === max);
      if (max >= PISO.RT && top.length === 1) {
        const mismo = igual.length === 1 && nombrados.has(claveP(top[0]['NOMBRES']));
        f += rebotes(mismo ? 'Además,' : rot(top[0]), max, val(top[0], 'RO'));
      }
    }
    return f.trim();
  }

  /* ------------------------------------------------------ lo del play-by-play */

  /** Minutos arriba y abajo, cambios de líder y empates. PURA. */
  function momentos(pp) {
    const linea = pp && pp.linea;
    if (!linea || linea.length < 2) return null;
    const final = Math.max(2400, linea[linea.length - 1][0]);
    let arriba = 0, abajo = 0, cambios = 0, empates = 0, maxF = 0, maxC = 0, ant = 0;
    for (let i = 0; i < linea.length; i++) {
      const d = linea[i][1] - linea[i][2];
      const dur = (linea[i + 1] ? linea[i + 1][0] : final) - linea[i][0];
      if (d > 0) arriba += dur; else if (d < 0) abajo += dur;
      const s = Math.sign(d);
      if (i && !s && linea[i - 1][1] !== linea[i - 1][2]) empates++;
      if (s && ant && s !== ant) cambios++;
      if (s) ant = s;
      maxF = Math.max(maxF, d); maxC = Math.min(maxC, d);
    }
    return { arriba: Math.round(arriba / 60), abajo: Math.round(abajo / 60), cambios: cambios, empates: empates, maxF: maxF, maxC: maxC, fin: final };
  }

  const gano = (d) => d > 0 ? 'ganó por ' + d : d < 0 ? 'perdió por ' + (-d) : 'empató';

  /** La pareja de mejor parcial, del motor de «Con quién». null sin cancha completa o sin pareja. PURA. */
  function conQuienFrase(paq, pp) {
    const C = conquien();
    if (!C || !C.completo(pp)) return null;
    const p = C.parejas(pp);
    if (!p) return null;
    const r = C.resumen(pp, p.mejor.ids);
    const nombre = (id) => {
      const n = (pp.nombres || {})[id], j = paq && paq.jugadores && paq.jugadores[id];
      return titulo(String(n ? n[0] : (j ? j.n : id)).split(',')[0]);
    };
    const nombres = p.mejor.ids.map(nombre);
    const juntos = nombres.join(' y '), min = Math.round(r.con.seg / 60);
    const marc = r.con.pf + ' a ' + r.con.pc;
    let frase;
    if (r.con.dif > 0) {
      frase = 'Con ' + juntos + ' juntos fue ' + marc + ' en ' + pl(min, 'minuto', 'minutos') + '.';
      if (r.resto.seg) frase += r.resto.dif ? ' El resto se ' + gano(r.resto.dif) + '.' : ' El resto fue parejo.';
    } else {
      frase = 'Ni la mejor pareja, ' + juntos + ', sacó ventaja: ' + marc + ' en ' + pl(min, 'minuto', 'minutos') + '.';
    }
    return { frase: frase, nombres: nombres, dif: r.con.dif, min: min, drtg: r.con.drtg };
  }

  /* ----------------------------------------------------- plan contra realidad */

  const DUELO_ROT = { 'eFG%': 'Tiro (eFG%)', 'PP%': 'Pérdidas (TOV%)', 'RO%': 'Rebote ofensivo (RO%)', 'RTL%': 'Libres (TL/TC)' };
  const VOL_ROT = { tc: 'Tiros de campo', t3: 'Triples tirados', perdidas: 'Pelotas perdidas', ro: 'Rebotes ofensivos', tl: 'Libres tirados' };
  const DE_TONO = { pos: 'ok', aviso: 'me', neg: 'no' };

  /* Redondeo que NUNCA contradice el veredicto: si el número corto cambiaría
     quién gana la comparación, lo buscado y lo que salió ganan un decimal. */
  function comparar(umbral, real, cumple, escala, dec, texto) {
    for (let d = dec; ; d++) {
      const f = Math.pow(10, d), u = Math.round(umbral * escala * f) / f, v = Math.round(real * escala * f) / f;
      if (texto(u, v) === cumple || d === dec + 2) return { u: coma(u, d), v: coma(v, d), limite: u === v && texto(u, v) !== cumple };
    }
  }
  const LIMITE = 'justo en el límite';

  /**
   * Las filas VISIBLES del plan y su cuenta: el titular y la barrita de arriba
   * salen de la misma función. PURA.
   */
  function resumenPlan(planReal) {
    const vacio = { nuestro: [], ellos: [], margen: null, quiebre: null, ok: 0, me: 0, no: 0, total: 0 };
    if (!planReal || !planReal.ok) return vacio;
    const filas = planReal.filas || [];
    const out = Object.assign({}, vacio, { nuestro: [], ellos: [] });
    filas.filter(f => f.bloque === 'duelos' && f.datos).forEach((f) => {
      const d = f.datos;
      [['nuestro', d.nos], ['ellos', d.ellos]].forEach(([lado, x]) => {
        if (!x || !fin(x.real) || !DE_TONO[x.tono]) return;
        /* En el nuestro se busca superar lo que concede su defensa; en el de ellos, que no. */
        const nuestro = lado === 'nuestro';
        const arriba = d.inv ? !nuestro : nuestro;      // ¿conviene un número alto?
        const cumple = DE_TONO[x.tono] === 'ok';
        let buscado = '', salio = dec1(x.real * 100);
        if (fin(x.contra)) {
          const t = comparar(x.contra, x.real, cumple, 100, 1, (u, v) => (arriba ? v >= u : v <= u));
          buscado = t.limite ? LIMITE : t.u + (arriba ? ' o más' : ' o menos');
          salio = t.v;
        }
        const estrella = d.estrella && (d.previstoR === true) === (lado === 'ellos');
        out[lado].push({ estado: DE_TONO[x.tono], que: (DUELO_ROT[d.id] || d.corto) + (estrella ? ' · el duelo que decidía' : ''),
          buscado: buscado, salio: salio, duelo: true });
      });
    });
    filas.filter(f => f.bloque === 'volumen' && f.datos).forEach((f) => {
      const lado = /rival/i.test(f.titulo) ? 'ellos' : 'nuestro';
      (f.datos.items || []).forEach((it) => {
        if (!fin(it.real) || !fin(it.umbral)) return;
        const max = it.dir === 'max';
        const estado = it.cumple ? 'ok' : it.tono === 'neg' ? 'no' : 'me';
        /* Nuestro: quedar DENTRO de la zona. De ellos: dejarlos AFUERA. */
        const nuestro = lado === 'nuestro';
        const t = comparar(it.umbral, it.real, !!it.cumple, 1, 0, nuestro ? (u, v) => (max ? v <= u : v >= u) : (u, v) => (max ? v > u : v < u));
        const buscado = t.limite ? LIMITE : nuestro ? t.u + (max ? ' o menos' : ' o más') : (max ? 'más de ' : 'menos de ') + t.u;
        out[lado].push({ estado: estado, que: VOL_ROT[it.id] || it.label, buscado: buscado, salio: t.v });
      });
    });
    const m = filas.find(f => f.bloque === 'margen' && f.datos);
    if (m && DE_TONO[m.datos.tono]) out.margen = { estado: DE_TONO[m.datos.tono], previsto: m.datos.antes, real: m.datos.real };
    const q = filas.find(f => f.bloque === 'quiebre' && f.datos);
    if (q) {
      const d = q.datos, porc = /%$/.test(d.id), esc_ = porc ? 100 : 1;
      const estado = q.estado === 'ok' ? 'ok' : d.tono === 'aviso' || d.tono === 'pos' ? 'me' : 'no';
      const t = comparar(d.corte, d.real, estado === 'ok', esc_, 1, (u, v) => (d.mejor > 0 ? v < u : v > u));
      out.quiebre = { estado: estado, label: d.label, salio: t.v,
        buscado: t.limite ? LIMITE : (d.mejor > 0 ? 'por debajo de ' : 'por encima de ') + t.u };
    }
    const todas = out.nuestro.concat(out.ellos, out.margen ? [out.margen] : [], out.quiebre ? [out.quiebre] : []);
    todas.forEach((x) => { out[x.estado]++; });
    out.total = todas.length;
    return out;
  }

  const EST = { ok: ['✓', 'Se cumplió'], me: ['~', 'A medias'], no: ['✗', 'No se cumplió'] };
  const marca = (e) => `<span class="pp-pe pp-${e}" role="img" aria-label="${EST[e][1]}" title="${EST[e][1]}">${EST[e][0]}</span>`;
  const GRUPO = { intocable: 'no se suelta', foco: 'foco', fuente: 'fuente de ayuda', cristal: 'box-out' };
  /** El ✓ / ~ / ✗ de un estado del motor (`parcial` incluido); sin veredicto, nada. */
  const veredicto = (e) => (EST[e] || e === 'parcial') ? marca(EST[e] ? e : 'me') : '';
  const tituloPlan = (r) => r.total ? r.ok + ' de ' + r.total + ' cumplidos, ' + r.me + ' a medias y ' + r.no + ' no' : 'Sin puntos del plan para contrastar';

  /** La vista nueva del plan contra la realidad (dos columnas). `extra`: el detalle de siempre. */
  function planHtml(planReal, extra) {
    const r = resumenPlan(planReal);
    const col = (rotulo, clase, filas) => `<div><h4><i class="pp-dot ${clase}"></i>${rotulo}</h4><div class="pp-pf pp-ph"><span></span><span></span><span class="pp-pp">Buscado</span><b>Salió</b></div>${filas.map(x =>
      `<div class="pp-pf" data-pp-fila="${x.estado}">${marca(x.estado)}<span>${esc(x.que)}</span><span class="pp-pp">${esc(x.buscado)}</span><b>${esc(x.salio)}</b></div>`).join('')}</div>`;
    const P = partidoMod();
    const danio = ((planReal && planReal.danio) || []).filter(m => m.real);
    const rot = P && P.rotulador ? P.rotulador(danio.map(m => ({ NOMBRES: m.nombre }))) : null;
    const pie = [];
    if (r.margen) pie.push(`<div data-pp-fila="${r.margen.estado}" data-plan-margen="1"><b>Margen</b> previsto ${signo(r.margen.previsto)} → <b class="pp-t-${r.margen.estado}">${signo(r.margen.real)} ${EST[r.margen.estado][0]}</b></div>`);
    if (r.quiebre) pie.push(`<div data-pp-fila="${r.quiebre.estado}" data-plan-quiebre="1"><b>Dónde se quiebra</b> ${esc(r.quiebre.label)} ${esc(r.quiebre.buscado)} → <b class="pp-t-${r.quiebre.estado}">${esc(r.quiebre.salio)} ${EST[r.quiebre.estado][0]}</b></div>`);
    if (danio.length) pie.push(`<div data-plan-danio="1"><b>Los que más dañaron</b> ${danio.map((m) => {
      /* El tono es por daño contra su promedio previo: acá nunca hay ✓. */
      const e = m.estado === 'no' ? 'no' : m.estado === 'parcial' ? 'me' : null;
      const previo = fin(m.pre && m.pre.pts);
      return `${esc(titulo(rot ? rot(m.nombre) : m.nombre.split(',')[0]))}${GRUPO[m.grupo] ? ' <span class="pp-gru">(' + GRUPO[m.grupo] + ')</span>' : ''} ${previo ? n1(m.pre.pts) + ' → ' : ''}<b${e ? ' class="pp-t-' + e + '"' : ''}>${n0(m.real.pts)}${e ? ' ' + EST[e][0] : ''}</b>`
        + (previo ? '' : ' <span class="pp-gru">sin promedio previo</span>')
        + (m.grupo === 'intocable' && fin(m.real.t3i) ? ` · triples ${m.real.t3c} de ${m.real.t3i}` : '');
    }).join(' · ')}${planReal.danioConTemporada ? ' <span class="pp-gru">· promedio de temporada</span>' : ''}</div>`);
    return `<div class="pp-plan">
      <div class="pp-plan-cab"><h4 data-pp-plan-titulo="1">${tituloPlan(r)}</h4>${planReal && planReal.muestraChica ? '<span class="rend-chip rend-t-aviso" title="Uno de los dos equipos llegó con menos de 3 partidos">⚠ muestra chica</span>' : ''}</div>
      <div class="pp-p2">${col('Lo nuestro', 'pp-n', r.nuestro)}${col('Lo de ellos', 'pp-r', r.ellos)}</div>
      ${r.nuestro.concat(r.ellos).some(x => x.duelo) ? '<small>En los cuatro duelos, lo buscado es lo que venía concediendo la otra defensa.</small>' : ''}
      ${pie.length ? `<div class="pp-pj">${pie.join('')}</div>` : ''}
      ${extra || ''}
    </div>`;
  }

  /* ------------------------------------------------------------ Qué ajustar */

  const MAX_MANTENER = 4, MAX_CORREGIR = 5;
  const PAREJO = { 'eFG%': 0.02, 'PP%': 0.02, 'RO%': 0.03, 'RTL%': 0.03 };
  const esParejo = (f) => f.gano === null || Math.abs(f.propio - f.rival) < PAREJO[f.k];

  /**
   * Las dos listas, con catálogo fijo de textos. PURA.
   * `x`: { propio, riv, factores, a, plan (dec.plan) }.
   */
  function ajustar(x) {
    const mantener = [], corregir = [];
    const f = (k) => (x.factores || []).find(y => y.k === k);
    const p = x.propio && x.propio.fila, r = x.riv && x.riv.fila;
    const lider = (lado, col, min) => {
      const l = ((lado && lado.box) || []).filter(j => val(j, col) !== null && j[col] >= min).sort((a, b) => b[col] - a[col])[0];
      return l ? { nombre: rotulos(lado)(l), fila: l, v: l[col] } : null;
    };
    const habitual = (v) => fin(v) ? 'habitual ' + pct(v) + ' %' : '';
    const item = (id, corto_, tit, valor, ref, linea) => ({ id: id, corto: corto_, titulo: tit, valor: valor, ref: ref, linea: linea });

    /* --- Mantener --- */
    /* Lo que la card de factores marca «Parejo» no se manda a mantener ni corregir contra el rival. */
    const claro = (k) => { const y = f(k); return y && !esParejo(y) ? y : null; };
    const tov = f('PP%'), ro = claro('RO%'), rtl = claro('RTL%'), efg = claro('eFG%');
    if (tov && fin(tov.habitualRival) && tov.rival - tov.habitualRival >= 0.025) {
      const rob = lider(x.propio, 'PR', 3);
      mantener.push(item('robar', 'la presión sobre la pelota', 'Hacerles perder la pelota', pct(tov.rival) + ' %', 'su ' + habitual(tov.habitualRival),
        (val(r, 'PP') !== null ? pl(val(r, 'PP'), 'pérdida', 'pérdidas') + ' de ellos.' : '') + (rob ? ' ' + rob.nombre + ' recuperó ' + rob.v + '.' : '')));
    }
    const noPeor = (y) => !fin(y.habitual) || (y.inv ? y.propio <= y.habitual : y.propio >= y.habitual);
    const libres = val(p, 'T1I') !== null && val(r, 'T1I') !== null ? val(p, 'T1I') - val(r, 'T1I') : null;
    if (ro && ro.gano === true && noPeor(ro)) {
      const t = lider(x.propio, 'RO', 2);
      mantener.push(item('ro', 'el rebote ofensivo', 'Ir al rebote ofensivo', pct(ro.propio) + ' %', habitual(ro.habitual),
        (val(p, 'RO') !== null && val(r, 'RO') !== null ? pl(val(p, 'RO'), 'rebote ofensivo', 'rebotes ofensivos') + ' contra ' + val(r, 'RO') + '.' : '') + (t ? ' ' + t.nombre + ' tomó ' + t.v + '.' : '')));
    }
    if (tov && noPeor(Object.assign({}, tov, { inv: true })) && ((claro('PP%') && tov.gano === true) || (fin(tov.habitual) && tov.habitual - tov.propio >= 0.025))) {
      mantener.push(item('cuidar', 'el cuidado de la pelota', 'Cuidar la pelota', pct(tov.propio) + ' %', habitual(tov.habitual),
        val(p, 'PP') !== null && val(r, 'PP') !== null ? pl(val(p, 'PP'), 'pérdida', 'pérdidas') + ' contra ' + val(r, 'PP') + '.' : ''));
    }
    if (rtl && rtl.gano === true && noPeor(rtl) && libres > 0) {
      mantener.push(item('atacar', 'las idas a la línea', 'Atacar para ir a la línea', pct(rtl.propio) + ' %', habitual(rtl.habitual),
        val(p, 'T1I') !== null && val(r, 'T1I') !== null ? pl(val(p, 'T1I'), 'libre tirado', 'libres tirados') + ' contra ' + val(r, 'T1I') + '.' : ''));
    }
    if (efg && efg.gano === true && fin(efg.habitual) && efg.propio >= efg.habitual) {
      mantener.push(item('tiro', 'la calidad de tiro', 'Sostener la calidad de tiro', pct(efg.propio) + ' %', habitual(efg.habitual),
        'eFG% ' + pct(efg.propio) + ' contra ' + pct(efg.rival) + ' del rival. Mirar en el video cómo se llegó a esos tiros.'));
    }
    if (efg && fin(efg.habitualRival) && efg.habitualRival - efg.rival >= 0.03) {
      mantener.push(item('contener', 'la contención del tiro', 'Sostener la contención del tiro', pct(efg.rival) + ' %', 'su ' + habitual(efg.habitualRival),
        'El rival tiró por debajo de lo suyo (eFG%). Mirar en el video qué se le negó.'));
    }
    const ast = ((x.a && x.a.claves) || []).find(c => c.clave === 'AST%');
    if (ast) mantener.push(item('pase', 'el pase extra', 'Buscar al compañero', pct(ast.partido) + ' %', habitual(ast.habitual), 'Más canastas asistidas que lo habitual.'));

    /* --- Corregir, por prioridad --- */
    if (rtl && rtl.gano === false && libres !== null && libres < 0) {
      const t = lider(x.riv, 'T1I', 4);
      corregir.push(item('linea', 'los libres que se regalan', 'No mandarlos a la línea', val(r, 'T1I') !== null ? String(val(r, 'T1I')) : pct(rtl.rival) + ' %',
        val(r, 'T1I') !== null ? (val(r, 'T1I') === 1 ? 'libre del rival' : 'libres del rival') : 'TL/TC del rival',
        (t ? t.nombre + ' tiró ' + t.v + '. ' : '') + 'Cortarle el camino antes de que llegue a definir.'));
    }
    const interior = x.plan && x.plan.interior;
    if (interior && interior.lectura && val(r, 'T2C') !== null && val(r, 'T2I')) {
      const t = lider(x.riv, 'T2C', 4);
      corregir.push(item('pintura', 'la pintura', 'Cerrar la pintura', val(r, 'T2C') + ' de ' + val(r, 'T2I'), 'dobles del rival',
        'Ayuda temprana desde el lado débil.' + (t && val(t.fila, 'T2I') !== null ? ' ' + t.nombre + ' metió ' + t.v + ' de ' + val(t.fila, 'T2I') + '.' : '')));
    }
    if (ro && ro.gano === false) {
      const t = lider(x.riv, 'RO', 2);
      corregir.push(item('rebote', 'el cierre del rebote', 'Cargar el cierre del rebote', pct(ro.rival) + ' %', 'RO% del rival',
        'Contacto antes de que salte el tiro.' + (t ? ' ' + t.nombre + ' tomó ' + pl(t.v, 'ofensivo', 'ofensivos') + '.' : '')));
    }
    if (claro('PP%') && tov.gano === false && !(fin(tov.habitual) && tov.propio <= tov.habitual)) {
      const t = lider(x.propio, 'PP', 3);
      corregir.push(item('perdidas', 'las pérdidas', 'Cuidar la pelota', pct(tov.propio) + ' %', habitual(tov.habitual),
        (val(p, 'PP') !== null && val(r, 'PP') !== null ? pl(val(p, 'PP'), 'pérdida', 'pérdidas') + ' contra ' + val(r, 'PP') + '.' : '') + (t ? ' ' + t.nombre + ' perdió ' + t.v + '.' : '') + ' Revisar en el video cómo se perdieron.'));
    }
    const tiro = (col, clave, id, corto_, tit, linea) => {
      const c = val(p, col + 'C'), i = val(p, col + 'I'), h = x.habituales && x.habituales[clave];
      if (c === null || !i || !fin(h) || h - c / i < 0.05) return;
      corregir.push(item(id, corto_, tit, pct(c / i) + ' %', habitual(h), c + ' de ' + i + linea));
    };
    tiro('T2', 't2P', 'dobles', 'los dobles', 'Definir los dobles', '. Revisar en el video desde dónde y con qué oposición se tiraron.');
    tiro('T3', 't3P', 'triples', 'los triples', 'Elegir mejor los triples', '. Mirar cuáles salieron con los pies armados.');
    tiro('T1', 't1P', 'libres', 'los libres', 'Meter los libres', ' en libres.');

    return { mantener: mantener.slice(0, MAX_MANTENER), corregir: corregir.slice(0, MAX_CORREGIR) };
  }

  const juntar = (lista) => lista.slice(0, 2).map(x => x.corto).join(' y ');
  /** La frase del cuarto bloque. PURA. */
  function fraseAjustar(l) {
    if (!l.mantener.length && !l.corregir.length) return 'Con un solo partido no queda un punto claro para ajustar: mirarlo en video.';
    return [l.mantener.length ? 'Mantener ' + juntar(l.mantener) + '.' : '', l.corregir.length ? 'Corregir ' + juntar(l.corregir) + '.' : ''].filter(Boolean).join(' ');
  }

  /* ---------------------------------------------------------------- modelo */

  /**
   * Todo lo que dibuja la vista. PURA.
   * x: { propio, riv, a, dec, factores, planReal, habituales, serie, ot }
   */
  function modelo(x) {
    const propio = x.propio, riv = x.riv || null, a = x.a || {};
    const margen = margenDe(propio, riv);
    const factores = x.factores || (x.dec && x.dec.factores) || [];
    const planR = resumenPlan(x.planReal);
    const pr = x.dec && x.dec.proyeccion;
    const previsto = planR.margen && fin(planR.margen.previsto) ? planR.margen.previsto : (pr && fin(pr.margenModelo) ? pr.margenModelo : null);
    let prob = pr && fin(pr.probPropio) ? pr.probPropio : null;
    /* Dos cuentas distintas: si no dicen lo mismo, no se muestra el porcentaje. */
    if (prob !== null && previsto !== null && (prob >= 0.5) !== (previsto >= 0)) prob = null;
    const cq = cuartos(propio, riv);
    const tc = riv ? { p: tiroCampo(propio.fila), r: tiroCampo(riv.fila) } : null;
    const m = {
      margen: margen, previsto: previsto, prob: prob, cuartos: cq, ot: !!x.ot, tc: tc,
      origen: origenDe(propio, riv, margen),
      factores: factores,
      ojo: ojo({ propio: propio, riv: riv, margen: margen, factores: factores, habituales: x.habituales }),
      plan: planR,
      fuera: fuera(a, propio, riv),
      ajustar: ajustar({ propio: propio, riv: riv, factores: factores, a: a, plan: x.dec && x.dec.plan, habituales: x.habituales }),
      serie: (x.serie || []).filter(fin),
      nombres: { p: corto(propio.equipo.nombre), r: riv ? corto(riv.equipo.nombre) : '' },
    };
    const clave = cuartoClave(cq, margen);
    m.rompio = clave && clave.rompio && !(cq.ot || x.ot) ? { q: clave.i, neutra: quePaso(m, true) } : null;
    m.frases = { que: quePaso(m), porque: porQue(m), quien: fraseBox(propio, m.fuera.nuestros), ajustar: fraseAjustar(m.ajustar) };
    return m;
  }

  /* ================================================================ VISTA */

  const card = (titulo_, cuerpo, extra) => `<div class="pp-c${extra && extra.clase ? ' ' + extra.clase : ''}"${extra && extra.attrs ? ' ' + extra.attrs : ''}>${titulo_ ? `<h4 class="pp-t">${titulo_}</h4>` : ''}${cuerpo}</div>`;
  const dos = (cards) => { const l = cards.filter(Boolean); return !l.length ? '' : l.length === 1 ? l[0] : `<div class="pp-2">${l.join('')}</div>`; };
  const dot = (lado) => `<i class="pp-dot ${lado === 'p' ? 'pp-n' : 'pp-r'}" aria-hidden="true"></i>`;

  /** La grilla de cuartos: una fila por equipo, alineada con el eje de la curva. */
  function cuartosHtml(m, propio, riv, logo) {
    const c = m.cuartos;
    if (!c) return '';
    const cols = c.rotulos.map((r, i) => (r === 'Supl.' ? '5fr' : '10fr')).join(' ');
    /* El resaltado es de la COLUMNA del cuarto más importante, o de ninguna. */
    const dif = c.p.map((v, i) => (v === null || c.r[i] === null ? null : v - c.r[i]));
    const q_ = cuartoNombrado(m);
    const clave = q_ ? q_.i : -1;
    const fila = (l, lado, pts) => {
      const url = logo ? logo(l.equipo.nombre) : null;
      return `<div class="pp-qf" role="row"><span class="pp-qe" role="rowheader" title="${esc(l.equipo.nombre)}">${url ? `<img src="${esc(url)}" alt="">` : ''}${dot(lado)}<b>${esc(lado === 'p' ? m.nombres.p : m.nombres.r)}</b></span>${
        pts.map((v, i) => `<span role="cell" class="${i === clave ? 'pp-qg' : ''}">${v === null ? '' : v}</span>`).join('')
      }<span role="cell"><b>${n0(val(l.fila, 'PTS'))}</b></span></div>`;
    };
    const tono = (d) => d > 0 ? 'pp-t-ok' : d < 0 ? 'pp-t-no' : '';
    return `<div id="cuartosPartido" class="pp-qt" role="table" aria-label="Puntos por cuarto" style="--pp-cols:${cols}">
      <div class="pp-qf pp-qh" role="row"><span></span>${c.rotulos.map(r => `<span role="columnheader">${r}</span>`).join('')}<span role="columnheader">Final</span></div>
      ${fila(propio, 'p', c.p)}${fila(riv, 'r', c.r)}
      <div class="pp-qf pp-qd" role="row"><span role="rowheader"><span class="pp-largo">Parcial de ${esc(m.nombres.p)}</span><span class="pp-corto" aria-hidden="true">+/−</span></span>${
        dif.map((d, i) => `<span role="cell" class="${tono(d)}${i === clave ? ' pp-qg' : ''}">${d === null ? '' : signo(d, 0)}</span>`).join('')}<span role="cell" class="${tono(m.margen)}"><b>${signo(m.margen, 0)}</b></span></div>
    </div>`;
  }

  /** La curva de ventaja, minuto a minuto (play-by-play). `parciales`: [{t0,t1,pts,nuestra}]. PURA. */
  function curvaHtml(paq, pp, parciales) {
    const linea = pp && pp.linea;
    const mo = momentos(pp);
    if (!mo) return '';
    const W = 1000, H = 240, final = mo.fin;
    const difs = linea.map(p => p[1] - p[2]);
    const alto = Math.max(5, mo.maxF) * 1.18, bajo = Math.min(-4, mo.maxC * 1.18);
    const x = (t) => t / final * W, y = (d) => (alto - d) / (alto - bajo) * H;
    const px = (t) => (100 * t / final).toFixed(2), py = (d) => (100 * y(d) / H).toFixed(2);
    let d = 'M0 ' + y(0).toFixed(1);
    for (let i = 1; i < linea.length; i++) d += ' H' + x(linea[i][0]).toFixed(1) + ' V' + y(difs[i]).toFixed(1);
    d += ' H' + W;
    const paso = alto - bajo > 60 ? 20 : 10;
    const marcas = [];
    for (let v = Math.ceil(bajo / paso) * paso; v <= alto; v += paso) marcas.push(v);
    const cortes = [];
    for (let t = 600; t < final; t += t < 2400 ? 600 : 300) cortes.push(t);
    const rect = (parciales || []).map(p => `<rect class="pp-banda ${p.nuestra ? 'pp-banda-f' : 'pp-banda-c'}" x="${x(p.t0).toFixed(1)}" y="0" width="${Math.max(6, x(p.t1) - x(p.t0)).toFixed(1)}" height="${H}"/>`).join('');
    /* Rótulos sin pisarse: cada uno en la primera fila libre. */
    const filas = [[], [], [], []], TOPES = [1, 90, 11, 80];
    const rotulo = (cx, texto, preferidas) => {
      const k = preferidas.find(i => filas[i].every(o => Math.abs(o - cx) > 24));
      if (k === undefined) return '';
      filas[k].push(cx);
      const tr = cx < 14 ? '0' : cx > 86 ? '-100%' : '-50%';
      return `<span class="pp-tag" style="left:${cx.toFixed(1)}%;top:${TOPES[k]}%;transform:translateX(${tr})">${esc(texto)}</span>`;
    };
    let tags = '', puntos = '';
    const pico = (dif, texto, fila) => {
      const i = difs.indexOf(dif);
      if (i < 0) return;
      puntos += `<span class="pp-pt" style="left:${px(linea[i][0])}%;top:${py(dif)}%"></span>`;
      tags += rotulo(Number(px(linea[i][0])), texto, fila);
    };
    if (mo.maxF > 0) pico(mo.maxF, 'Máxima: +' + mo.maxF, [0, 2]);
    if (mo.maxC < 0) pico(mo.maxC, 'Mínima: −' + (-mo.maxC), [1, 3]);
    (parciales || []).forEach((p) => {
      /* Del respaldo de quiebres no hay parcial sin respuesta: es la diferencia que se abrió. */
      const texto = p.swing ? (p.nuestra ? '' : 'Rival ') + '+' + p.pts + ' en este tramo' : p.nuestra ? 'Ráfaga ' + p.pts + '-0' : 'Rival 0-' + p.pts;
      tags += rotulo(Number(px((p.t0 + p.t1) / 2)), texto, p.nuestra ? [0, 2, 1, 3] : [1, 3, 0, 2]);
    });
    const desc = 'Diferencia a favor de ' + corto(paq.equipo) + ' durante el partido: máxima ' + signo(mo.maxF, 0) + ', mínima ' + signo(mo.maxC, 0)
      + ', final ' + signo(difs[difs.length - 1], 0);
    const datos = JSON.stringify({ f: final, l: linea.map(p => [p[0], p[1], p[2]]) });
    return `<div class="pp-curva" data-pbp-listo="1" data-pp-fin="${final}">
      <h4 class="pp-t">La ventaja, minuto a minuto</h4>
      <div class="pp-momw"><div class="pp-ejes">${marcas.map(v => `<span class="pp-eje" style="top:${py(v)}%">${v > 0 ? '+' + v : v < 0 ? '−' + (-v) : '0'}</span>`).join('')}</div>
        <div class="pp-mom" data-pp-linea="${esc(datos)}" onpointermove="SGADD_POSTPARTIDO.seguir(event,this)" onpointerleave="SGADD_POSTPARTIDO.seguir(null,this)">
          <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(desc)}">
            ${rect}${marcas.map(v => `<line class="${v ? 'pp-gr' : 'pp-cero'}" x1="0" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`).join('')}
            <path class="pp-area" d="${d} V${y(0).toFixed(1)} H0 Z"/>
            ${cortes.map(t => `<line class="pp-corte" x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="0" y2="${H}"/>`).join('')}
            <path class="pp-linea" d="${d}"/>
          </svg>${puntos}${tags}<span class="pp-cur" hidden></span><span class="pp-tip" hidden></span>
        </div><span></span></div>
    </div>`;
  }

  /** Los tres parciales más grandes para sombrear la curva. */
  function parcialesCurva(paq, pp) {
    const P = (typeof SGADD_PBP !== 'undefined') ? SGADD_PBP : mod(undefined, './sgadd-pbp.js');
    if (!P) return [];
    const b = P.bachesDe(pp);
    let lista = b ? b.lista.map(t => ({ t0: t.t0, t1: t.t1, pts: t.pts, nuestra: t.lado === 'rival' })) : [];
    if (!lista.length) {
      const q = P.quiebres(paq, pp);
      if (q) lista = [q.ventaja, q.desventaja].filter(z => z && z.swing >= 8).map((z, i) => ({ t0: z.t0, t1: z.t, pts: z.swing, nuestra: z.dif > 0, swing: true }));
    }
    return lista.sort((a, c) => c.pts - a.pts).slice(0, 3);
  }

  function reglaHtml(m) {
    if (!fin(m.previsto) || !fin(m.margen)) return '';
    const R = Math.max(5, Math.abs(m.previsto), Math.abs(m.margen)) * 1.15;
    const pos = (v) => 50 + 50 * v / R;
    const tr = (p) => p < 18 ? '-10%' : p > 82 ? '-90%' : '-50%';
    const punto = (v, clase, texto, arriba) => `<i class="${clase}" style="left:${pos(v).toFixed(1)}%"></i><span style="left:${pos(v).toFixed(1)}%;top:${arriba ? 0 : 48}px;transform:translateX(${tr(pos(v))})">${texto}</span>`;
    return card('Lo previsto contra lo real', `<div class="pp-reg" role="img" aria-label="Previsto ${signo(m.previsto)}, real ${signo(m.margen, 0)}">
      <u style="left:50%"></u><span class="pp-empate" style="left:50%">Empate</span>
      ${punto(m.previsto, 'pp-prev', 'Previsto ' + signo(m.previsto), true)}${punto(m.margen, 'pp-real', '<b>Real ' + signo(m.margen, 0) + '</b>', false)}
    </div>${m.prob === null ? '' : `<small>${Math.round(m.prob * 100)} % de probabilidad de victoria antes de jugar.</small>`}`);
  }

  function serieHtml(m) {
    const s = m.serie;
    if (s.length < 2) return '';
    const pos = Math.max(0, ...s), neg = Math.max(0, ...s.map(v => -v)), total = pos + neg || 1;
    const cero = 88 * neg / total;
    return card('Este partido en la temporada', `<div class="pp-serie" role="img" aria-label="Margen de los ${s.length} partidos hasta este; este fue ${signo(s[s.length - 1], 0)}">${
      s.map((v, i) => {
        const h = Math.max(1, 88 * Math.abs(v) / total);
        const ult = i === s.length - 1;
        return `<div class="${ult ? 'pp-on' : ''}" title="Partido ${i + 1}: ${signo(v, 0)}"><i style="bottom:${(v >= 0 ? cero : cero - h).toFixed(1)}%;height:${h.toFixed(1)}%"></i>${
          ult ? `<b style="bottom:${(v >= 0 ? cero + h : cero).toFixed(1)}%">${signo(v, 0)}</b>` : ''}</div>`;
      }).join('')}</div><small>El margen de los ${s.length} partidos, en orden. Los que bajan son derrotas.</small>`);
  }

  function kpisHtml(m, o) {
    const k = (v, t, extra) => `<div${extra || ''}><b>${v}</b><small>${t}</small></div>`;
    const tiles = [];
    const plan = m.plan.total ? `<div data-pp-kpi="plan"><b>${m.plan.ok} de ${m.plan.total}</b><div class="pp-pl" role="img" aria-label="Plan: ${m.plan.ok} cumplidos, ${m.plan.me} a medias, ${m.plan.no} no">${
      ['ok', 'me', 'no'].map(e => m.plan[e] ? `<i class="pp-${e}" style="flex:${m.plan[e]}"></i>` : '').join('')}</div><small>puntos del plan cumplidos, ${m.plan.me} a medias y ${m.plan.no} no</small></div>` : '';
    if (o.conPbp) {
      tiles.push('<div data-pp-kpi="minutos" hidden></div><div data-pp-kpi="lider" hidden></div>');
      if (fin(m.previsto) && fin(m.margen)) {
        const d = m.margen - m.previsto;
        tiles.push(k(`<span class="${d >= 0.5 ? 'pp-t-ok' : d <= -0.5 ? 'pp-t-no' : ''}">${signo(Math.round(d), 0)}</span>`,
          (d >= 0 ? 'sobre' : 'bajo') + ' lo esperado: la previa daba ' + signo(m.previsto) + (m.prob === null ? '' : ' y ' + Math.round(m.prob * 100) + ' % de victoria'), ' data-pp-kpi="previa"'));
      }
    } else {
      const par = (col, t) => { const a = val(o.propio.fila, col), b = o.riv ? val(o.riv.fila, col) : null; return a !== null && b !== null ? k(a + ' – ' + b, t) : ''; };
      tiles.push(par('TCI', 'tiros de campo, nosotros y ellos'), par('PP', 'pelotas perdidas'));
      const pos = [o.avanzadas && o.avanzadas.pos, o.avanzadasRival && o.avanzadasRival.pos].filter(v => fin(v) && v > 0);
      if (pos.length) tiles.push(k(dec1(pos.reduce((a, b) => a + b, 0) / pos.length), 'posesiones por equipo'));
    }
    tiles.push(plan);
    const cuerpo = tiles.filter(Boolean).join('');
    return cuerpo ? `<div class="pp-c pp-kp">${cuerpo}</div>` : '';
  }

  const SIGNO_FILA = { T3: 'Triples', T2: 'Dobles', T1: 'Libres' };
  const PUNTOS = { T3: 3, T2: 2, T1: 1 };
  function origenHtml(m) {
    const o = m.origen;
    if (!o) return '';
    const orden = o.tipos.slice().sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    const maxP = Math.max(0, ...orden.map(t => t.dif)), maxN = Math.max(0, ...orden.map(t => -t.dif));
    const total = maxP + maxN || 1;
    const cero = 16 + 66 * maxN / total;
    const filas = orden.map((t) => {
      const k = t.dif, w = 66 * Math.abs(k) / total;
      return `<div class="pp-dr"><span class="pp-dn">${SIGNO_FILA[t.id] || esc(t.label)}<small>${t.propio.c * PUNTOS[t.id]} pts contra ${t.rival.c * PUNTOS[t.id]}</small></span>
        <span class="pp-dt" style="--pp-cero:${cero.toFixed(1)}%"><i class="${k >= 0 ? 'pp-bn' : 'pp-br'}" style="${k >= 0 ? 'left:' + cero.toFixed(1) + '%' : 'right:' + (100 - cero).toFixed(1) + '%'};width:${w.toFixed(1)}%"></i>
        <b style="${k >= 0 ? 'left:calc(' + (cero + w).toFixed(1) + '% + 6px)' : 'right:calc(' + (100 - cero + w).toFixed(1) + '% + 6px)'}">${signo(k, 0)}</b></span>
        <span class="pp-ds">${dot('p')} ${t.propio.c} de ${t.propio.i}<br>${dot('r')} ${t.rival.c} de ${t.rival.i}</span></div>`;
    }).join('');
    const cuenta = orden.map((t, i) => (i ? (t.dif < 0 ? ' − ' : ' + ') : (t.dif < 0 ? '−' : '')) + Math.abs(t.dif)).join('');
    const n = Math.abs(m.margen);
    return card((n === 1 ? 'De dónde salió el punto' : 'De dónde salieron los ' + n + ' puntos') + (m.margen < 0 ? ' de diferencia' : ''),
      `<div class="pp-div">${filas}<div class="pp-dtot"><span>${cuenta}</span><b class="${m.margen > 0 ? 'pp-t-ok' : m.margen < 0 ? 'pp-t-no' : ''}">= ${signo(m.margen, 0)}</b></div></div>`);
  }

  function oportunidadesHtml(propio, riv) {
    if (!riv) return '';
    const bloques = [['TCI', 'Tiros de campo'], ['RO', 'Rebotes ofensivos'], ['PP', 'Pelotas perdidas · menos es mejor'], ['T1I', 'Libres tirados']]
      .map(([c, t]) => {
        const a = val(propio.fila, c), b = val(riv.fila, c);
        if (a === null || b === null) return '';
        const max = Math.max(1, a, b);
        return `<h5 class="pp-h5">${t}</h5>${[[a, 'pp-bn'], [b, 'pp-br']].map(([v, cl]) =>
          `<div class="pp-op"><span class="pp-opb"><i class="${cl}" style="width:${(100 * v / max).toFixed(1)}%"></i></span><b>${v}</b></div>`).join('')}`;
      }).join('');
    return bloques ? card('Quién tuvo más oportunidades', bloques) : '';
  }

  function ojoHtml(m) {
    const o = m.ojo;
    if (!o) return '';
    let titulo_, cuerpo;
    const rival = m.nombres.r;
    if (o.tipo === 'triples') {
      const nos = o.lado === 'p', mas = o.dif > 0;
      titulo_ = nos ? (mas ? 'Cuidado: el triple no suele entrar así' : 'Cuidado: el triple entró menos que lo habitual')
        : (mas ? 'Cuidado: ' + esc(rival) + ' no suele meterlos así' : 'Cuidado: ' + esc(rival) + ' metió menos que lo habitual');
      const circ = [];
      const llenos = mas ? o.esperado : o.c, extra = Math.abs(o.dif);
      for (let i = 0; i < o.i; i++) circ.push(`<i class="${i < llenos ? 'a' : i < llenos + extra ? (mas ? 'x' : 'f') : ''}${nos ? '' : ' riv'}"></i>`);
      cuerpo = `<p>${nos ? 'Entraron' : esc(rival) + ' metió'} <b>${o.c} de ${o.i}</b>. Con el porcentaje habitual (${pct(o.habitual)} %) entraban <b>${o.esperado}</b>: ${o.puntos} puntos ${mas ? 'menos' : 'más'}${
        o.margen ? ' en un partido ' + (o.margen > 0 ? 'ganado' : 'perdido') + ' por ' + Math.abs(o.margen) : ''}.</p>
        <div class="pp-trs" role="img" aria-label="${o.i} triples: ${o.c} convertidos, ${o.esperado} habituales">${circ.join('')}</div>
        <small>${mas ? 'Lleno: lo habitual · rayado: los ' + extra + ' de más · vacío: errados.' : 'Lleno: convertidos · punteado: los ' + extra + ' que faltaron para lo habitual · vacío: errados.'} Es una cuenta simple, no descuenta rebotes.</small>`;
    } else {
      titulo_ = 'Cuidado: las pérdidas del rival no son lo habitual';
      cuerpo = `<p>${esc(rival)} pierde la pelota en el ${pct(o.habitual)} % de sus jugadas y acá llegó al <b>${pct(o.valor)} %</b>${o.n !== null ? ' (' + pl(o.n, 'pérdida', 'pérdidas') + ')' : ''}.${
        o.efg !== null ? ' Esa diferencia tapó que nosotros tiramos <b>' + pct(o.efg) + ' %</b> de eFG% contra ' + pct(o.efgHab) + ' % habitual.' : ''}</p>
`;
    }
    return card(titulo_, cuerpo, { clase: 'pp-ojo', attrs: 'data-pp-ojo="1"' });
  }

  const NOMBRE_FACTOR = { 'eFG%': ['Tiro de campo', 'eFG%'], 'PP%': ['Pérdidas', 'TOV% · menos es mejor'], 'RO%': ['Rebote ofensivo', 'RO%'], 'RTL%': ['Libres', 'RTL%'] };
  function notaFactor(f, propio, riv) {
    const a = propio.fila, b = riv.fila, v = (x, k) => val(x, k);
    const hay = (l) => l.every(x => x !== null);
    if (f.k === 'PP%') return hay([v(a, 'PP'), v(b, 'PP')]) ? pl(v(a, 'PP'), 'pérdida', 'pérdidas') + ' contra ' + v(b, 'PP') : '';
    if (f.k === 'RO%') return hay([v(a, 'RO'), v(b, 'RO')]) ? pl(v(a, 'RO'), 'rebote ofensivo', 'rebotes ofensivos') + ' contra ' + v(b, 'RO') : '';
    if (f.k === 'RTL%') return hay([v(a, 'T1C'), v(a, 'T1I'), v(b, 'T1C'), v(b, 'T1I')]) ? v(a, 'T1C') + ' de ' + v(a, 'T1I') + ' libres contra ' + v(b, 'T1C') + ' de ' + v(b, 'T1I') : '';
    const p = tiroCampo(a), r = tiroCampo(b);
    return hay([p.c, p.i, r.c, r.i]) ? p.c + ' de ' + p.i + ' de campo contra ' + r.c + ' de ' + r.i : '';
  }

  function factoresHtml(m, propio, riv) {
    if (!m.factores.length || !riv) return '';
    const filas = m.factores.map((f) => {
      const vals = [f.propio, f.rival, f.habitual, f.habitualRival].filter(fin);
      const tope = Math.max.apply(null, vals) * 1.12 || 1;
      const x = (v) => (100 * v / tope).toFixed(1);
      const parejo = esParejo(f);
      const pill = parejo ? ['', 'Parejo'] : f.gano ? ['v', 'Nuestro'] : ['r', 'Del rival'];
      const nota = notaFactor(f, propio, riv);
      const hab = (h) => fin(h) ? `<small>hab. ${pct(h)}</small>` : '';
      const nom = NOMBRE_FACTOR[f.k] || [f.label, f.corto];
      return `<div class="pp-fr" data-pp-factor="${esc(f.k)}"><div class="pp-fn"><b>${nom[0]}</b><small>${nom[1]}</small></div>
        <div class="pp-ft" aria-hidden="true"><i class="pp-ln" style="left:${x(Math.min(f.propio, f.rival))}%;width:${x(Math.abs(f.propio - f.rival))}%"></i>
          ${fin(f.habitual) ? `<i class="pp-hb pp-hbn" style="left:${x(f.habitual)}%"></i>` : ''}${fin(f.habitualRival) ? `<i class="pp-hb pp-hbr" style="left:${x(f.habitualRival)}%"></i>` : ''}
          <i class="pp-pto pp-bn" style="left:${x(f.propio)}%"></i><i class="pp-pto pp-br" style="left:${x(f.rival)}%"></i></div>
        <div class="pp-fv"><span>${dot('p')} <b>${pct(f.propio)}</b> ${hab(f.habitual)}</span><span>${dot('r')} <b>${pct(f.rival)}</b> ${hab(f.habitualRival)}</span></div>
        <div class="pp-fx"><span class="pp-pill ${pill[0]}">${pill[1]}</span>${nota ? `<small>${esc(nota)}</small>` : ''}</div></div>`;
    }).join('');
    return card('Los cuatro factores', `<div class="pp-fac">${filas}</div><p class="pp-ley"><span>${dot('p')} ${esc(m.nombres.p)}</span><span>${dot('r')} ${esc(m.nombres.r)}</span><span><i class="pp-hbl" aria-hidden="true"></i> su habitual</span></p>`);
  }

  /** El perfil de tiro en barras HTML, con la MISMA escala para los dos equipos. PURA. */
  function perfilTiroHtml(lados) {
    const P = lados.filter(x => x && x.perfil);
    if (!P.length) return '';
    const max = Math.max(1, ...P.reduce((a, x) => a.concat(x.perfil.zonas.map(z => z.intentos || 0)), []));
    const zonas = P[0].perfil.zonas;
    const bloques = zonas.map((z0, i) => {
      const filas = P.map((x) => {
        const z = x.perfil.zonas[i];
        if (!z || !z.intentos) return '';
        const delta = z.delta === null ? '' : `<em class="${z.delta >= 0 ? 'pp-t-ok' : 'pp-t-no'}">${z.delta >= 0 ? '+' : '−'}${coma(Math.abs(z.delta * 100))} pp</em>`;
        return `<div class="pp-tf"><span class="pp-tb"><i class="pp-ti" style="width:${(100 * z.intentos / max).toFixed(1)}%"></i><i class="${x.lado === 'p' ? 'pp-bn' : 'pp-br'}" style="width:${(100 * z.convertidos / max).toFixed(1)}%"></i>${
          z.convLiga === null ? '' : `<u style="left:${(100 * z.convLiga / max).toFixed(1)}%"></u>`}</span>
          <span>${dot(x.lado)} <b>${z.convertidos}/${z.intentos}</b>${z.pct === null ? '' : ' · ' + coma(z.pct * 100) + '%'}</span>${delta || '<em></em>'}</div>`;
      }).join('');
      return filas ? `<div class="pp-tt"><h5 class="pp-h5">${esc(z0.label)}</h5>${filas}</div>` : '';
    }).join('');
    return `<div class="mb-6" id="perfilTiro">
      <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Perfil de tiro del partido</h5>
      <p class="pp-ley">${P.map(x => `<span>${dot(x.lado)} ${esc(x.nombre)}</span>`).join('')}</p>
      ${bloques}
      <p class="text-[11px] dato-sec mt-2 leading-snug">Largo de la barra: <b>lanzamientos intentados</b>, con la misma escala para los dos. Lleno: convertidos. Línea: lo que habría metido la <b>mediana de la liga</b> con esos intentos; al costado, los puntos porcentuales contra la liga.</p>
    </div>`;
  }

  /* --------------------------------------------------------------- fotos */

  const fotoNombre = (nombre, equipo) => {
    try { return typeof torneoFotoJugador === 'function' ? torneoFotoJugador(nombre, equipo) : null; } catch (e) { return null; }
  };
  /** El avatar de un jugador del box; `completar` le pone la foto del paquete. */
  function avatarJugador(completo, dorsal, lado, equipo) {
    /* Sin foto ni dorsal, la inicial del APELLIDO. */
    const inicial = String(completo || '').trim().charAt(0).toUpperCase();
    const U = unidades();
    if (!U) return '';
    const d = /^\d{1,3}$/.test(String(dorsal || '')) ? String(Number(dorsal)) : '';
    return `<span class="pp-av" data-pp-foto="${esc(claveP(completo))}" data-pp-lado="${lado}">${U.avatarHtml(completo, d, fotoNombre(completo, equipo), '', inicial)}</span>`;
  }

  /* Una sola escala por dato para TODAS las filas, nuestras y de ellos. */
  function escalas(lista) {
    const max = {};
    lista.forEach((x) => { max[x.id] = Math.max(max[x.id] || 1, x.valor, fin(x.media) ? x.media : 0); });
    return max;
  }
  function fueraHtml(lista, lado, equipo, tit, max) {
    if (!lista.length) return '';
    const ancho = (v, id) => (100 * Math.max(0, v) / (max[id] * 1.12)).toFixed(1);
    return card(tit, lista.map((x) => `<div class="pp-fh" data-pp-fuera="${lado}">${avatarJugador(x.completo, x.dorsal, lado, equipo)}
      <div><b>${esc(x.nombre)}</b><div class="pp-nb"><i class="${lado === 'favor' ? 'pp-bn' : 'pp-br'}" style="width:${ancho(x.valor, x.id)}%"></i>${fin(x.media) ? `<u style="left:${ancho(x.media, x.id)}%"></u>` : ''}</div></div>
      <span class="pp-nv"><b>${n0(x.valor)}</b> ${x.unidad}${fin(x.media) ? `<small>hab. ${dec1(x.media)}</small>` : ''}</span></div>`).join('')
      + (lista.some(x => fin(x.media)) ? '<small>La línea es su promedio de los partidos anteriores.</small>' : ''));
  }

  function minutosHtml(propio, equipo) {
    const rot = rotulos(propio);
    const l = ((propio && propio.box) || []).filter(j => val(j, 'MIN') > 0).sort((a, b) => b['MIN'] - a['MIN']);
    if (!l.length) return '';
    const maxM = Math.max(1, ...l.map(j => j['MIN'])), maxP = Math.max(1, ...l.map(j => val(j, 'PTS') || 0));
    return card('Cómo se repartieron los minutos y los puntos', `<div class="pp-min pp-minh"><span></span><span></span><span>Minutos</span><span></span><span>Puntos</span><span></span></div>${
      l.map(j => `<div class="pp-min">${avatarJugador(core().texto(j['NOMBRES']), core().texto(j['DORSAL']).trim(), 'favor', equipo)}<span class="pp-mn">${esc(rot(j))}</span>
        <span class="pp-mb"><i class="pp-bg" style="width:${(100 * j['MIN'] / maxM).toFixed(1)}%"></i></span><span>${dec1(j['MIN'])}</span>
        <span class="pp-mb"><i class="pp-bn" style="width:${(100 * (val(j, 'PTS') || 0) / maxP).toFixed(1)}%"></i></span><b>${n0(val(j, 'PTS'))}</b></div>`).join('')}`);
  }

  function itemHtml(x) {
    return `<li data-pp-item="${esc(x.id)}" data-pp-corto="${esc(x.corto)}"><div class="pp-ad"><b>${esc(x.valor)}</b><small>${esc(x.ref)}</small></div><div><h5>${esc(x.titulo)}</h5><p>${esc(x.linea.trim())}</p></div></li>`;
  }
  const listaHtml = (clase, titulo_, items, vacio) => card('<span class="' + clase + '">' + titulo_ + '</span>',
    `<ul class="pp-ac" data-pp-lista="${titulo_.toLowerCase()}">${items.map(itemHtml).join('') || `<li class="pp-nada"><p>${vacio}</p></li>`}</ul>`);

  const det = (titulo_, sub, cuerpo) => String(cuerpo || '').trim()
    ? `<details class="pp-det" data-pp-det="${titulo_.split(' ')[0]}"><summary><b>${titulo_}</b><span>${sub}</span></summary><div class="pp-det-c">${cuerpo}</div></details>` : '';
  const detalle = (lista) => { const c = lista.join(''); return c ? `<p class="pp-dt0">Detalle</p>${c}` : ''; };

  /**
   * Los cuatro bloques. `o`: { m, propio, riv, conPbp, logo, avanzadas,
   * avanzadasRival, sec (las secciones ya armadas), montaje(tipo, ctx) }.
   */
  function vista(o) {
    const m = o.m, s = o.sec || {}, propio = o.propio, riv = o.riv;
    const nom = ['Qué pasó', 'Por qué', o.conPbp ? 'Con quién' : 'Quiénes', 'Qué ajustar'];
    const ids = ['que', 'porque', 'quien', 'ajustar'];
    /* `cabeza`: el título, la frase y el primer dibujo, que en el papel no se separan. */
    const bloque = (i, cabeza, resto) => `<section class="pp-bloque" id="pp-${ids[i]}" aria-labelledby="pp-${ids[i]}-t"><div class="pp-cabeza">
      <h3 class="pp-k" id="pp-${ids[i]}-t">${nom[i]}</h3>
      <p class="pp-frase" data-pp-frase="${ids[i]}"${i === 0 && m.rompio ? ` data-pp-rompio="${m.rompio.q}" data-pp-margen="${m.margen}" data-pp-neutra="${esc(m.rompio.neutra)}"` : ''}${m.frases[ids[i]] ? '' : ' hidden'}>${esc(m.frases[ids[i]])}</p>${cabeza}</div>${resto}</section>`;
    const nav = `<nav class="pp-nav" data-no-print aria-label="Bloques del post-partido">${ids.map((id, i) =>
      `<button type="button" data-pp-ir="pp-${id}"${i ? '' : ' aria-current="true"'} onclick="SGADD_POSTPARTIDO.ir('pp-${id}')">${nom[i]}</button>`).join('')}</nav>`;

    const grilla = cuartosHtml(m, propio, riv, o.logo);
    const queCab = (o.conPbp
      ? card('', o.montaje('partido-curva') + grilla, { attrs: 'data-pp-card="curva"' })
      : (grilla ? card('', grilla) : '') + dos([reglaHtml(m), serieHtml(m)]));
    const que = kpisHtml(m, o)
      + detalle([
        det('Momentum, ventajas y ráfagas', 'quién las armó y cómo se cortaron', s.momentum),
        det('Plan contra realidad', 'qué se buscaba y qué salió', s.plan),
      ]);

    const aviso = ojoHtml(m);
    const porqueCab = o.conPbp ? dos([origenHtml(m), aviso]) : dos([origenHtml(m), oportunidadesHtml(propio, riv)]) + aviso;
    const porque = factoresHtml(m, propio, riv)
      + detalle([
        det('Qué decidió el partido', 'claves, grietas y quién repartió el juego', (s.decision || '') + (s.boxPartido || '')),
        det('Factores contra la liga, radar y eficiencia', 'ORTG, DRTG, ritmo y pesos', (s.factores || '') + (s.radar || '') + (s.avanzadas || '')),
        det(o.conPbp ? 'Perfil y mapa de tiro' : 'Perfil de tiro', 'los dos equipos, misma escala', (s.perfil || '') + (s.mapa || '')),
        det('Reloj de posesión y lectura táctica', 'cuándo se tiró y cómo se defendió el cierre', (s.reloj || '') + (s.lectura || '')),
      ]);

    const max = escalas(m.fuera.nuestros.concat(m.fuera.ellos));
    const listas = dos([
      fueraHtml(m.fuera.nuestros, 'favor', propio.equipo.nombre, 'Los nuestros, fuera de lo habitual', max),
      riv ? fueraHtml(m.fuera.ellos, 'contra', riv.equipo.nombre, m.fuera.goleadores ? 'Los de ellos · sus goleadores' : 'Los de ellos, fuera de lo habitual', max) : '',
    ]);
    const quienCab = o.conPbp ? (s.conQuien || '') : minutosHtml(propio, propio.equipo.nombre);
    const quien = listas + detalle([
        det('Rotaciones y minutos', 'quién estuvo cuando se movió el marcador', s.rotaciones),
        det('Quintetos', 'inicial, de cierre y clutch', s.quintetos),
        det('Box score', riv ? 'los dos equipos' : 'el nuestro', s.box),
      ]);

    const ajustarCab = dos([
      listaHtml('pp-t-ok', 'Mantener', m.ajustar.mantener, 'Nada claro para mantener en este partido.'),
      listaHtml('pp-t-no', 'Corregir', m.ajustar.corregir, 'Nada claro para corregir en este partido.'),
    ]);
    const ajustarB = detalle([
      det('Focos a sostener', 'ataque y defensa', s.focos),
      det('Plan de ajuste para el próximo cruce', 'las consignas completas y las notas', s.proximo),
    ]);

    return nav + bloque(0, queCab, que) + bloque(1, porqueCab, porque) + bloque(2, quienCab, quien) + bloque(3, ajustarCab, ajustarB);
  }

  /* ========================================================== EN LA PÁGINA */

  const q = (raiz, s) => (raiz && raiz.querySelector ? raiz.querySelector(s) : null);
  const qa = (raiz, s) => (raiz && raiz.querySelectorAll ? Array.from(raiz.querySelectorAll(s)) : []);
  const poner = (nodo, html) => { if (nodo) nodo.innerHTML = html; };

  function frase(raiz, bloque, texto) {
    const p = q(raiz, '[data-pp-frase="' + bloque + '"]');
    if (!p || !texto) return;
    p.textContent = texto;
    p.removeAttribute('hidden');
  }

  /** Suma un ítem que llega con el play-by-play; con la lista llena, entra por el último. */
  function sumarItem(raiz, lista, item, tope) {
    const ul = q(raiz, '[data-pp-lista="' + lista + '"]');
    if (!ul) return;
    qa(ul, '.pp-nada').forEach(n => n.remove());
    const hay = qa(ul, '[data-pp-item]');
    if (hay.length >= tope) hay[hay.length - 1].remove();
    ul.insertAdjacentHTML('beforeend', itemHtml(item));
    const l = (n) => qa(q(raiz, '[data-pp-lista="' + n + '"]'), '[data-pp-item]').map(li => ({ corto: li.getAttribute('data-pp-corto') }));
    frase(raiz, 'ajustar', fraseAjustar({ mantener: l('mantener'), corregir: l('corregir') }));
  }

  /** Las fotos del paquete: por nombre, sin adivinar ante homónimos. PURA. */
  function fotosDelPaquete(paq, pp) {
    const U = unidades(), out = new Map();
    if (!U || !pp) return out;
    const cancha = { favor: new Set(), contra: new Set() };
    (pp.tramos || []).forEach((x) => {
      (x[2] || []).forEach(k => cancha.favor.add(String((pp.ids || [])[k])));
      (x[3] || []).forEach(k => cancha.contra.add(String((pp.ids || [])[k])));
    });
    const nombres = pp.nombres || {};
    const todos = new Set(Object.keys(nombres));
    cancha.favor.forEach(i => todos.add(i)); cancha.contra.forEach(i => todos.add(i));
    const vistos = new Map();
    todos.forEach((id) => {
      const n = nombres[id], j = paq.jugadores && paq.jugadores[id];
      const nombre = n ? n[0] : (j ? j.n : null);
      if (!nombre) return;
      const lado = cancha.contra.has(id) ? 'contra' : cancha.favor.has(id) || j ? 'favor' : 'contra';
      const k = lado + '|' + claveP(nombre);
      vistos.set(k, vistos.has(k) ? null : { id: id, nombre: nombre, dorsal: n && n[1] != null ? String(n[1]) : '' });
    });
    vistos.forEach((v, k) => {
      if (!v) return;
      const foto = U.fotoDe(paq, v.id, k.indexOf('favor|') === 0 ? paq.equipo : pp.rival);
      if (foto) out.set(k, Object.assign({ foto: foto }, v));
    });
    return out;
  }

  /**
   * Lo que solo el play-by-play sabe, sobre la vista ya pintada. Lo llama
   * `SGADD_PBP.montarPendientes` con el partido del paquete. Una sola vez.
   */
  function completar(raiz, paq, pp) {
    if (!raiz || !raiz.getAttribute || !paq || !pp || raiz.getAttribute('data-pp-completo')) return;
    raiz.setAttribute('data-pp-completo', '1');
    const U = unidades();

    const fotos = fotosDelPaquete(paq, pp);
    qa(raiz, '[data-pp-foto]').forEach((n) => {
      if (q(n, 'img')) return;
      const f = fotos.get(n.getAttribute('data-pp-lado') + '|' + n.getAttribute('data-pp-foto'));
      if (f) poner(n, U.avatarHtml(f.nombre, f.dorsal, f.foto, '', f.nombre.trim().charAt(0).toUpperCase()));
    });

    const mo = momentos(pp);
    if (mo) {
      const kpi = (k, v, t) => { const n = q(raiz, '[data-pp-kpi="' + k + '"]'); if (!n) return; poner(n, '<b>' + v + '</b><small>' + t + '</small>'); n.removeAttribute('hidden'); };
      kpi('minutos', mo.arriba + ' min', 'arriba en el marcador, ' + mo.abajo + ' abajo');
      kpi('lider', mo.cambios + ' y ' + mo.empates, 'cambios de líder y empates');
      const t = q(raiz, '#cuartosPartido');
      if (t && t.style && mo.fin > 2400) t.style.setProperty('--pp-cols', '10fr 10fr 10fr 10fr ' + Math.round((mo.fin - 2400) / 60) + 'fr');
    }

    /* «Se rompió» se cae si después de ese cuarto hubo empate o cambio de líder. */
    const rota = q(raiz, '[data-pp-rompio]');
    if (rota && pp.linea && seDiscutio(pp.linea, +rota.getAttribute('data-pp-rompio'), +rota.getAttribute('data-pp-margen'))) {
      const neutra = rota.getAttribute('data-pp-neutra');
      rota.textContent = neutra;
      if (neutra.indexOf('cuarto') < 0) qa(raiz, '#cuartosPartido .pp-qg').forEach(n => n.classList.remove('pp-qg'));
    }

    const cq = conQuienFrase(paq, pp);
    if (cq) {
      frase(raiz, 'quien', cq.frase);
      if (cq.dif >= 8) {
        sumarItem(raiz, 'mantener', { id: 'pareja', corto: 'a ' + cq.nombres.join(' y ') + ' juntos', titulo: 'Volver a probar a ' + cq.nombres.join(' y '),
          valor: signo(cq.dif, 0), ref: 'en ' + pl(cq.min, 'minuto', 'minutos'),
          linea: (fin(cq.drtg) ? 'Con ellos se recibieron ' + Math.round(cq.drtg) + ' puntos cada 100 posesiones. ' : '') + 'Es un solo partido: mirarlo en video.' }, MAX_MANTENER);
      }
    }

    const P = (typeof SGADD_PBP !== 'undefined') ? SGADD_PBP : null;
    const c = P && P.cierreDelSet ? P.cierreDelSet(paq, pp) : null;
    if (c && c.alertaDefensa === 'castigo' && fin(c.final.ppt)) {
      sumarItem(raiz, 'corregir', { id: 'reloj', corto: 'los últimos segundos', titulo: 'Defender los últimos segundos', valor: coma(c.final.ppt, 2),
        ref: fin(c.final.liga) ? 'contra ' + coma(c.final.liga, 2) + ' de la liga' : 'puntos por tiro',
        linea: 'Con el reloj encima hicieron ' + c.final.conv + ' de ' + c.final.tiros + ': quién sale a la bola y quién ayuda.' }, MAX_CORREGIR);
    }
  }

  /** Saca los «Detalle» y las cards que quedaron vacíos (un bloque sin datos se quita solo). */
  function podar(raiz) {
    qa(raiz, 'details.pp-det').forEach((d) => { const c = q(d, '.pp-det-c'); if (c && !c.children.length) d.remove(); });
    qa(raiz, '.pp-dt0').forEach((p) => { const s = p.nextElementSibling; if (!s || !s.classList.contains('pp-det')) p.remove(); });
    qa(raiz, '[data-pp-card]').forEach((c) => { if (!c.children.length) c.remove(); });
  }

  /* --- navegación --- */
  const alto = () => {
    const h = typeof document !== 'undefined' ? document.querySelector('header.sticky') : null;
    return h ? Math.round(h.getBoundingClientRect().height) : 0;
  };
  function marcarActivo() {
    const raiz = typeof document !== 'undefined' ? document.getElementById('detallePartido') : null;
    if (!raiz) return;
    const nav = q(raiz, '.pp-nav');
    if (!nav) return;
    const top = alto();
    raiz.style.setProperty('--pp-top', top + 'px');
    const bloques = qa(raiz, '.pp-bloque');
    let k = 0;
    bloques.forEach((b, i) => { if (b.getBoundingClientRect().top < top + nav.offsetHeight + 40) k = i; });
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4 && window.scrollY > 0) k = bloques.length - 1;
    qa(nav, 'button').forEach((b, i) => { if (i === k) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  }
  /* Con `scrollIntoView` y sin tocar `location.hash`: la app lo usa de ruta. */
  function ir(id) {
    const b = document.getElementById(id);
    if (!b) return;
    const raiz = document.getElementById('detallePartido');
    if (raiz) raiz.style.setProperty('--pp-top', alto() + 'px');
    const quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    b.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
  }

  /* El cursor sobre la curva: cuarto, reloj y marcador. */
  function seguir(ev, nodo) {
    const cur = q(nodo, '.pp-cur'), tip = q(nodo, '.pp-tip');
    if (!cur || !tip) return;
    if (!ev) { cur.hidden = tip.hidden = true; return; }
    let d;
    try { d = JSON.parse(nodo.getAttribute('data-pp-linea')); } catch (e) { return; }
    const r = nodo.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), s = f * d.f;
    let a = d.l[0];
    for (const p of d.l) { if (p[0] > s) break; a = p; }
    const cuarto = s < 2400 ? Math.min(3, Math.floor(s / 600)) : 4 + Math.floor((s - 2400) / 300);
    const fin_ = cuarto < 4 ? (cuarto + 1) * 600 : 2400 + (cuarto - 3) * 300;
    const resta = Math.max(0, Math.round(fin_ - s));
    cur.hidden = tip.hidden = false;
    cur.style.left = f * 100 + '%';
    tip.style.left = f > 0.6 ? 'auto' : 'calc(' + f * 100 + '% + 8px)';
    tip.style.right = f > 0.6 ? 'calc(' + (1 - f) * 100 + '% + 8px)' : 'auto';
    tip.textContent = (cuarto < 4 ? (cuarto + 1) + '.º ' : 'S' + (cuarto - 3) + ' ') + Math.floor(resta / 60) + ':' + String(resta % 60).padStart(2, '0')
      + ' · ' + a[1] + '-' + a[2] + ' (' + signo(a[1] - a[2], 0) + ')';
  }

  /* --- repintar el mismo partido (la campana sincroniza) --- */
  const MARCAS_DET = ['data-pp-det', 'data-bache', 'data-bache-lado', 'data-pbp-seccion', 'data-reloj-jugador-mapa', 'data-reloj-mapa-franja'];
  /* Quién es un desplegable: él y sus ancestros con nombre (ids y otros <details>). */
  function claveDet(d, tope) {
    const camino = [];
    for (let n = d; n && n !== tope; n = n.parentElement) {
      if (n.id) camino.push('#' + n.id);
      if (n.tagName !== 'DETAILS') continue;
      const s = n.querySelector('summary');
      camino.push(MARCAS_DET.map(a => n.getAttribute(a) || '').join(',') + ((s && s.textContent) || '').replace(/\s+/g, ' ').trim());
    }
    return camino.join('>');
  }
  /* [clave, nodo] de todos, con ordinal para los que se llaman igual. */
  function desplegables(det) {
    const vistos = new Map();
    return qa(det, 'details').map((d) => {
      const k = claveDet(d, det), n = vistos.get(k) || 0;
      vistos.set(k, n + 1);
      return [k + '|' + n, d];
    });
  }
  /** Qué estaba abierto y dónde se leía. `raiz` es lo que se va a rearmar. */
  function foto(raiz) {
    const det = q(raiz, '#detallePartido');
    if (!det) return null;
    return { id: det.getAttribute('data-pp-id'), abiertos: new Map(desplegables(det).map(x => [x[0], !!x[1].open])),
      y: window.scrollY, alto: det.offsetHeight };
  }
  /** Lo devuelve si es el MISMO partido. `promesa`: la del montaje del play-by-play, que cambia el alto. */
  function restaurar(raiz, f, promesa) {
    const det = f && q(raiz, '#detallePartido');
    if (!det || det.getAttribute('data-pp-id') !== f.id) return false;
    const hechos = new Set();
    /* Cada nodo una sola vez: lo que se toque mientras carga, se respeta. */
    const abrir = () => desplegables(det).forEach((x) => {
      if (hechos.has(x[1]) || !f.abiertos.has(x[0])) return;
      hechos.add(x[1]);
      x[1].open = f.abiertos.get(x[0]);
    });
    abrir();
    /* Mientras cargan las cards el alto se sostiene, para que el scroll no salte. */
    det.style.minHeight = f.alto + 'px';
    window.scrollTo(0, f.y);
    const puesto = window.scrollY;
    const fin_ = () => {
      abrir();
      const quieto = Math.abs(window.scrollY - puesto) < 2;
      det.style.minHeight = '';
      if (quieto) window.scrollTo(0, f.y);
    };
    Promise.resolve(promesa).then(fin_, fin_);
    return true;
  }

  /* --- papel --- */
  let cerrados = null;
  /** Abre todo lo plegado del post-partido (guardando cómo estaba). */
  function desplegar() {
    const raiz = typeof document !== 'undefined' ? document.getElementById('detallePartido') : null;
    if (!raiz || cerrados) return;
    cerrados = qa(raiz, 'details').filter(d => !d.open);
    cerrados.forEach((d) => { d.open = true; });
  }
  function replegar() {
    if (!cerrados) return;
    cerrados.forEach((d) => { d.open = false; });
    cerrados = null;
  }
  /** Espera las imágenes (las fotos) con tope de tiempo; nunca rechaza. */
  function esperarImagenes(raiz, tope) {
    const faltan = qa(raiz, 'img').filter(i => !i.complete);
    if (!faltan.length) return Promise.resolve();
    return new Promise((ok) => {
      let n = faltan.length;
      const una = () => { if (--n <= 0) ok(); };
      faltan.forEach((i) => { i.loading = 'eager'; i.addEventListener('load', una); i.addEventListener('error', una); });
      setTimeout(ok, tope || 2500);
    });
  }

  if (typeof window !== 'undefined' && window.addEventListener && typeof document !== 'undefined') {
    let pendiente = false;
    window.addEventListener('scroll', () => {
      if (pendiente) return;
      pendiente = true;
      (window.requestAnimationFrame || setTimeout)(() => { pendiente = false; marcarActivo(); });
    }, { passive: true });
    window.addEventListener('beforeprint', desplegar);
    window.addEventListener('afterprint', replegar);
  }

  return {
    corto, cuartos, margenDe, cuartoClave, cuartoNombrado, seDiscutio, destacadoDe, veredicto, quePaso, porQue, origenDe, ojo, fuera, fraseBox, momentos, conQuienFrase,
    resumenPlan, tituloPlan, planHtml, ajustar, fraseAjustar, modelo, vista,
    cuartosHtml, curvaHtml, parcialesCurva, perfilTiroHtml, itemHtml, fotosDelPaquete,
    completar, podar, foto, restaurar, ir, seguir, desplegar, replegar, esperarImagenes,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_POSTPARTIDO;
