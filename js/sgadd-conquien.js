/* =====================================================================
   SGADD · CON QUIÉN SE GANÓ Y CON QUIÉN SE PERDIÓ (punto 197)

   La card del post-partido de las categorías con play-by-play. Contesta
   qué grupo construyó (o perdió) la diferencia, por qué lado (ataque o
   defensa) y cuándo. Es UN partido: compara el tiempo con los elegidos en
   cancha contra el resto, sin ranking ni +/- individual.

   DE DÓNDE SALE CADA NÚMERO
   · Minutos, puntos y posesiones: los tramos de `partidosPbp[]` (puntos 157
     y 188), columnas [7..10]. Sin ellas no hay card: la diferencia [4]/[5]
     no cierra por los libres tras un cambio y hasta cambia de signo.
   · Dobles y triples: los saltos de `linea`, repartidos EN ORDEN (cada
     tramo consume hasta sumar sus puntos), no por el reloj: en el segundo de
     un cambio la canasta puede ser del quinteto que sale.

   PURO arriba (test-conquien.js); la vista y `manejar` al pie. Los
   listeners son los de `SGADD_PBP.activar`.
   ===================================================================== */
const SGADD_CONQUIEN = (function () {
  'use strict';

  const PAR_MIN_SEG = 8 * 60;     // minutos juntos para destacar una pareja
  const PAR_MIN_POS = 10;         // y posesiones en cada lado
  const POS_MINIMAS = 10;         // debajo de esto no se muestra el cada 100
  const PORQUE_SEG = 5 * 60;      // debajo de esto no se dice el porqué
  const PORQUE_DIF = 15;          // puntos cada 100 para señalar un lado
  const PORQUE_CONTRA = 8;        // y desde acá el otro lado «va en contra»
  const TOPE = 5;

  const unidadesMod = () => (typeof SGADD_UNIDADES !== 'undefined') ? SGADD_UNIDADES : require('./sgadd-unidades.js');
  const formaMod = () => (typeof SGADD_FORMA !== 'undefined') ? SGADD_FORMA : require('./sgadd-forma.js');

  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const fin = (v) => typeof v === 'number' && isFinite(v);
  const norm = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
  function apellido(nombre) {
    const a = String(nombre || '').split(',')[0].trim().toLowerCase();
    return a.replace(/(^|[\s'-])([a-záéíóúñü])/g, (m, s, l) => s + l.toUpperCase());
  }

  /* ================================================================ MOTOR */

  const periodoDe = (t) => (t < 2400 ? Math.floor(t / 600) + 1 : 5 + Math.floor((t - 2400) / 300));
  const limitesPeriodo = (q) => (q <= 4 ? [(q - 1) * 600, q * 600] : [2400 + (q - 5) * 300, 2400 + (q - 4) * 300]);
  const periodoTramo = (x) => (fin(x[6]) ? x[6] : periodoDe(x[0]));
  const conProduccion = (pp) => pp.tramos.every(x => x.length >= 11 && [7, 8, 9, 10].every(k => fin(x[k])));

  /**
   * ¿La cancha de este partido está entera? PURA. Cinco propios en cada
   * tramo con sus puntos y posesiones, sin huecos desde el salto hasta el
   * final, y los puntos cierran con el resultado.
   */
  function completo(pp) {
    if (!pp || pp.quintetos === null || !Array.isArray(pp.tramos) || !pp.tramos.length
      || !Array.isArray(pp.ids) || !Array.isArray(pp.linea)) return false;
    let antes = 0;
    for (const x of pp.tramos) {
      if (!Array.isArray(x[2]) || x[2].length !== 5 || x[2].some(k => pp.ids[k] == null)) return false;
      if (!(x[1] >= x[0]) || Math.abs(x[0] - antes) > 0.5) return false;
      antes = x[1];
    }
    if (antes < 2400 - 0.5 || !conProduccion(pp)) return false;
    if (Array.isArray(pp.final) && pp.final.length === 2) {
      const t = pp.tramos.reduce((s, x) => [s[0] + x[7], s[1] + x[8]], [0, 0]);
      if (t[0] !== pp.final[0] || t[1] !== pp.final[1]) return false;
    }
    return true;
  }

  /**
   * Las anotaciones de un lado (1 = propio, 2 = rival) repartidas por tramo:
   * por cada uno, cuántas de 1, 2 y 3. PURA. null si no cierran exactas con
   * los puntos de cada tramo: antes un «—» que un número dudoso.
   */
  function anotaciones(pp, col) {
    const saltos = [];
    for (let i = 1; i < pp.linea.length; i++) {
      const s = pp.linea[i][col] - pp.linea[i - 1][col];
      if (s) saltos.push(s);
    }
    let n = 0;
    const out = [];
    for (const x of pp.tramos) {
      const meta = x[6 + col], c = [0, 0, 0];
      let suma = 0;
      while (suma < meta) {
        const s = saltos[n++];
        if (s !== 1 && s !== 2 && s !== 3) return null;
        suma += s; c[s - 1]++;
      }
      if (suma !== meta) return null;
      out.push(c);
    }
    return n === saltos.length ? out : null;
  }

  const idsDe = (pp, x) => x[2].map(k => String(pp.ids[k]));
  const todosEn = (ids, sel) => sel.every(id => ids.indexOf(id) !== -1);

  const lado = () => ({ seg: 0, pf: 0, pc: 0, posF: 0, posC: 0, libresF: 0, doblesF: 0, triplesF: 0, libresC: 0, doblesC: 0, triplesC: 0 });
  function cerrar(e) {
    e.dif = e.pf - e.pc;
    e.ortg = e.posF >= POS_MINIMAS ? 100 * e.pf / e.posF : null;
    e.drtg = e.posC >= POS_MINIMAS ? 100 * e.pc / e.posC : null;
    return e;
  }

  /**
   * El partido partido en dos: con TODOS los elegidos en cancha y el resto.
   * PURA. `franjas`: los ratos seguidos con ellos, cortados en cada período.
   * Los tiros de un lado quedan en null si la línea no cierra con los tramos.
   */
  function resumen(pp, seleccion) {
    const sel = (seleccion || []).map(String);
    const con = lado(), resto = lado();
    const franjas = [];
    const favor = anotaciones(pp, 1), contra = anotaciones(pp, 2);
    pp.tramos.forEach((x, i) => {
      const juntos = sel.length > 0 && todosEn(idsDe(pp, x), sel);
      const e = juntos ? con : resto;
      e.seg += x[1] - x[0]; e.pf += x[7]; e.pc += x[8]; e.posF += x[9]; e.posC += x[10];
      if (favor) { e.libresF += favor[i][0]; e.doblesF += favor[i][1]; e.triplesF += favor[i][2]; }
      if (contra) { e.libresC += contra[i][0]; e.doblesC += contra[i][1]; e.triplesC += contra[i][2]; }
      if (!juntos) return;
      const q = periodoTramo(x), u = franjas[franjas.length - 1];
      if (u && u.periodo === q && Math.abs(u.hasta - x[0]) < 0.5) { u.hasta = x[1]; u.pf += x[7]; u.pc += x[8]; }
      else if (x[1] > x[0]) franjas.push({ desde: x[0], hasta: x[1], periodo: q, pf: x[7], pc: x[8] });
    });
    franjas.forEach((f) => { f.dif = f.pf - f.pc; });
    [con, resto].forEach((e) => {
      if (!favor) e.libresF = e.doblesF = e.triplesF = null;
      if (!contra) e.libresC = e.doblesC = e.triplesC = null;
      cerrar(e);
    });
    return { seleccion: sel, con: con, resto: resto, franjas: franjas, fin: pp.tramos[pp.tramos.length - 1][1] };
  }

  /** Los propios del partido, del que más jugó al que menos. PURA. */
  function plantel(pp) {
    const seg = new Map();
    pp.tramos.forEach((x) => idsDe(pp, x).forEach((id) => seg.set(id, (seg.get(id) || 0) + x[1] - x[0])));
    return Array.from(seg.entries()).map(([id, s]) => ({ id: id, seg: s }))
      .sort((a, b) => b.seg - a.seg || a.id.localeCompare(b.id));
  }

  /**
   * La pareja de mejor y la de peor parcial entre las que tienen muestra
   * (8 minutos juntos y 10 posesiones por lado); empate: la de más minutos.
   * PURA. null si ninguna llega.
   */
  function parejas(pp) {
    const ids = plantel(pp).map(j => j.id);
    const lista = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const c = resumen(pp, [ids[i], ids[j]]).con;
        if (c.seg >= PAR_MIN_SEG && c.posF >= PAR_MIN_POS && c.posC >= PAR_MIN_POS) {
          lista.push({ ids: [ids[i], ids[j]], seg: c.seg, dif: c.dif });
        }
      }
    }
    if (!lista.length) return null;
    const mejor = lista.slice().sort((a, b) => b.dif - a.dif || b.seg - a.seg)[0];
    const peor = lista.slice().sort((a, b) => a.dif - b.dif || b.seg - a.seg)[0];
    return { mejor: mejor, peor: peor };
  }

  const gano = (d) => (d > 0 ? 'ganó por ' + d : d < 0 ? 'perdió por ' + (-d) : 'empató');

  /**
   * El porqué, comparando cada 100 posesiones. PURA.
   * `ataque` y `defensa` son la MEJORA con ellos: positivo es mejor. Ningún
   * lado se señala si va contra el parcial por minuto: con otro ritmo, cada
   * 100 posesiones y el marcador pueden decir cosas opuestas.
   */
  function porque(c, o, varios) {
    const ataque = c.ortg - o.ortg, defensa = o.drtg - c.drtg, neto = ataque + defensa;
    const marcaA = Math.abs(ataque) >= PORQUE_DIF, marcaD = Math.abs(defensa) >= PORQUE_DIF;
    const n = (v) => String(Math.round(v));
    const con = varios ? 'Con ellos' : 'Con su presencia';
    const hizo = n(c.ortg) + ' cada 100 posesiones, contra ' + n(o.ortg);
    const recibio = n(c.drtg) + ' cada 100 posesiones, contra ' + n(o.drtg);
    /* En sentidos opuestos: un lado marca y el otro va en contra. Nombra los dos. */
    if ((marcaA || marcaD) && ataque * defensa < 0 && Math.min(Math.abs(ataque), Math.abs(defensa)) >= PORQUE_CONTRA) {
      return defensa < 0
        ? con + ' la defensa fue peor (recibió ' + recibio + ') y el ataque, mejor (hizo ' + n(c.ortg) + ', contra ' + n(o.ortg) + ').'
        : con + ' el ataque fue peor (hizo ' + hizo + ') y la defensa, mejor (recibió ' + n(c.drtg) + ', contra ' + n(o.drtg) + ').';
    }
    /* Los dos se movieron, para lados contrarios, sin llegar a marcar: la suma es parecida, cada lado no. */
    if (ataque * defensa < 0 && Math.min(Math.abs(ataque), Math.abs(defensa)) >= PORQUE_CONTRA) {
      return 'Un lado mejoró y el otro empeoró, pero poco: no alcanza para señalar uno.';
    }
    if (!marcaA && !marcaD && Math.abs(neto) < PORQUE_DIF) {
      return 'El ataque y la defensa rindieron parecido con ' + (varios ? 'y sin ellos.' : 'o sin su presencia.');
    }
    if (neto * (c.dif / c.seg - o.dif / o.seg) <= 0) {
      return 'El parcial por minuto y el rendimiento por posesión no coinciden: no alcanza para señalar un lado.';
    }
    const puntos = 'puntos cada 100 posesiones, contra ';
    if (!marcaA && !marcaD) {
      return 'Ningún lado solo lo explica: sumando ataque y defensa, el equipo rindió ' + n(Math.abs(neto))
        + ' puntos cada 100 posesiones ' + (neto > 0 ? 'mejor' : 'peor') + ' que en el resto.';
    }
    if (!marcaA) return 'La diferencia estuvo en la defensa: recibió ' + n(c.drtg) + ' ' + puntos + n(o.drtg) + ' en el resto.';
    if (!marcaD) return 'La diferencia estuvo en el ataque: hizo ' + n(c.ortg) + ' ' + puntos + n(o.ortg) + ' en el resto.';
    return 'La diferencia estuvo en los dos lados: hizo ' + n(c.ortg) + ' ' + puntos + n(o.ortg)
      + ' en el resto, y recibió ' + n(c.drtg) + ', contra ' + n(o.drtg) + '.';
  }

  const corto = (x) => x.seg < PORQUE_SEG || !(x.posF >= POS_MINIMAS) || !(x.posC >= POS_MINIMAS);

  /**
   * La lectura, por regla fija. PURA, devuelve texto sin escapar.
   * @param {object} r  la salida de `resumen`
   * @param {string[]} nombres  apellidos de los elegidos
   */
  function lectura(r, nombres, equipo) {
    if (!nombres || !nombres.length) return '';
    const varios = nombres.length > 1;
    const quienes = nombres.join(' + ');
    if (!r.con.seg) return quienes + (varios ? ' no coincidieron en la cancha.' : ' no jugó.');
    const total = Math.round((r.con.seg + r.resto.seg) / 60);
    const min = Math.round(r.con.seg / 60);
    const enMin = min < 1 ? 'menos de 1 minuto' : min === 1 ? '1 minuto' : min + ' minutos';
    let t = 'Con ' + quienes + (varios ? ' juntos' : ' en cancha') + ', ' + equipo + ' ' + gano(r.con.dif) + ' en ' + enMin + '.';
    if (!r.resto.seg) {
      return t + ' ' + (varios ? 'Estuvieron' : 'Estuvo') + ' en cancha todo el partido: no hay resto con qué comparar.';
    }
    const otros = total - min;
    t += ' ' + (otros < 1 ? 'En el resto' : otros === 1 ? 'En el otro minuto' : 'En los otros ' + otros) + ', ' + gano(r.resto.dif) + '.';
    if (corto(r.con)) return t + ' Son pocos minutos: alcanza para ver qué pasó, no por qué.';
    if (corto(r.resto)) return t + ' El resto del partido son pocos minutos: no alcanza para comparar.';
    return t + ' ' + porque(r.con, r.resto, varios);
  }

  /* ================================================================ VISTA */

  const AYUDA = [
    { t: 'Qué lado y con qué tiros', d: 'Dice qué lado marcó la diferencia y con qué tiros anotó el rival. No dice si fue por una ayuda, una rotación o un tiro abierto errado: eso se ve en el video.' },
    { t: 'Es un partido', d: 'Es un partido. Sirve para saber qué revisar y volver a probar, no para concluir que esa pareja siempre defiende así.' },
    { t: 'Pocos minutos', d: 'Con pocos minutos, la card muestra el parcial y avisa que no alcanza para decir el porqué.' },
    { t: 'Cómo se usa', d: 'Tocá la pareja destacada o elegí hasta 5 jugadores: la card compara el tiempo con todos ellos en cancha contra el resto del partido.' },
  ];

  const TITULO = 'Con quién se ganó y con quién se perdió';

  const estados = new Map();   // equipo|partido -> ids elegidos
  const clavePartido = (pp) => String(pp.id || (pp.fecha || '') + '|' + (pp.rival || ''));
  const clave = (equipo, pp) => norm(equipo) + '|' + clavePartido(pp);

  /** La selección de este partido; sin tocar, la mejor pareja. */
  function seleccionDe(equipo, pp) {
    const g = estados.get(clave(equipo, pp));
    if (g) {
      const hay = plantel(pp).map(j => j.id);
      return g.filter(id => hay.indexOf(id) !== -1);
    }
    const p = parejas(pp);
    return p ? p.mejor.ids.slice() : [];
  }

  const nombreDe = (paq, pp, id) => {
    const n = (pp.nombres || {})[id];
    const j = paq.jugadores && paq.jugadores[id];
    return n ? n[0] : (j ? j.n : String(id));
  };
  const dorsalDe = (paq, pp, id) => {
    const n = (pp.nombres || {})[id];
    const d = n && n[1] != null && n[1] !== '' ? n[1] : ((paq.jugadores && paq.jugadores[id]) || {}).d;
    return d == null ? '' : String(d);
  };
  /** Apellido; con la inicial si hay dos iguales en el partido. */
  function cortos(paq, pp) {
    const ids = plantel(pp).map(j => j.id);
    const ap = ids.map(id => apellido(nombreDe(paq, pp, id)));
    const m = {};
    ids.forEach((id, i) => {
      m[id] = ap.filter(a => a === ap[i]).length > 1 ? unidadesMod().nombreCorto(nombreDe(paq, pp, id)) : ap[i];
    });
    return m;
  }

  const signo = (v) => (v > 0 ? '+' + v : v < 0 ? '−' + (-v) : '0');
  const tono = (v) => (v > 0 ? 'uni-pos' : v < 0 ? 'uni-neg' : '');
  const cuantos = (n, uno) => (n === null ? '— ' + uno + 's' : n + ' ' + uno + (n === 1 ? '' : 's'));
  const mismos = (a, b) => a.length === b.length && a.every(x => b.indexOf(x) !== -1);

  function controles(paq, pp, sel, equipo, nom) {
    const U = unidadesMod();
    const p = parejas(pp);
    const par = (cual, x, rotulo) => {
      const on = mismos(sel, x.ids);
      return `<button type="button" class="cq-par${on ? ' cq-par-on' : ''}" data-cq-par="${cual}" aria-pressed="${on}">
        <span class="cq-par-k">${rotulo}</span>
        <span class="cq-par-n">${x.ids.map(id => esc(nom[id])).join(' + ')}</span>
        <span class="cq-par-v"><b class="${tono(x.dif)}">${signo(x.dif)}</b> · ${Math.round(x.seg / 60)} min</span></button>`;
    };
    const pares = !p ? '' : `<div class="cq-pares">${par('mejor', p.mejor, 'Mejor parcial')}${mismos(p.mejor.ids, p.peor.ids) ? '' : par('peor', p.peor, 'Peor parcial')}</div>`;
    const chips = plantel(pp).map((j) => {
      const on = sel.indexOf(j.id) !== -1;
      const nombre = nombreDe(paq, pp, j.id);
      /* Con el tope lleno los demás siguen enfocables, pero apagados. */
      const lleno = !on && sel.length >= TOPE;
      return `<button type="button" class="uni-jug${on ? ' uni-jug-on' : ''}${lleno ? ' pl-poco' : ''}" data-cq-jug="${esc(j.id)}" aria-pressed="${on}"${lleno ? ' aria-disabled="true"' : ''}
          title="${esc(nombre)} · ${Math.round(j.seg / 60)} min">
          ${U.avatarHtml(nombre, dorsalDe(paq, pp, j.id), U.fotoDe(paq, j.id, equipo), '')}
          <span class="uni-jug-n">${esc(nom[j.id])}</span></button>`;
    }).join('');
    return `${pares}
      <div class="uni-plantel" role="group" aria-label="Jugadores: tocá para elegir hasta ${TOPE}">${chips}</div>
      <div class="uni-acciones">
        <button type="button" class="uni-btn" data-cq-limpiar="1"${sel.length ? '' : ' disabled'}>Limpiar</button>
        <span class="text-[11px] dato-sec">${sel.length} de ${TOPE} elegidos${sel.length >= TOPE ? ' · soltá uno para cambiar' : ''}</span>
      </div>`;
  }

  function panel(titulo, sub, x, escala, clavePanel) {
    if (!x.seg) {
      return `<section class="cq-panel" data-cq-panel="${clavePanel}"><div><p class="cq-k">${titulo}</p><p class="cq-n">${esc(sub)}</p></div>
        <div><p class="text-xs dato-sec">Sin minutos.</p></div></section>`;
    }
    const barra = (rotulo, v, clase) => `<div class="cq-barra-fila"><span>${rotulo}</span><b>${v === null ? '—' : Math.round(v)}</b>
        <span class="cq-barra" aria-hidden="true">${v === null ? '' : `<i class="${clase}" style="width:${(100 * v / escala).toFixed(1)}%"></i>`}</span></div>`;
    return `<section class="cq-panel" data-cq-panel="${clavePanel}">
      <div><p class="cq-k">${titulo}</p><p class="cq-n">${esc(sub)}</p></div>
      <div><p class="cq-parcial ${tono(x.dif)}">${signo(x.dif)}</p>
      <p class="cq-marc">${x.pf} – ${x.pc} · ${Math.round(x.seg / 60)} min</p>
      <p class="cq-k">Cada 100 posesiones</p>
      ${barra('Hicimos', x.ortg, 'cq-b-nos')}
      ${barra('Recibimos', x.drtg, 'cq-b-riv')}
      <p class="cq-tiros">Nos metieron: ${cuantos(x.triplesC, 'triple')} · ${cuantos(x.doblesC, 'doble')}</p>
      <p class="cq-tiros">Metimos: ${cuantos(x.triplesF, 'triple')} · ${cuantos(x.doblesF, 'doble')}</p></div>
    </section>`;
  }

  const reloj = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  const cuarto = (q) => (q <= 4 ? q + '.º' : 'S' + (q - 4));

  /** La línea del partido: la pista y el eje comparten la misma escala (% del total). */
  function linea(r) {
    const total = Math.max(2400, r.fin);
    const pos = (t) => (100 * t / total).toFixed(2);
    const periodos = [];
    for (let q = 1; limitesPeriodo(q)[0] < total; q++) periodos.push(q);
    const cls = (d) => (d > 0 ? 'cq-f-pos' : d < 0 ? 'cq-f-neg' : 'cq-f-cero');
    const rotulo = (f) => {
      const b = limitesPeriodo(f.periodo)[1];
      return cuarto(f.periodo) + ' ' + reloj(b - f.desde) + '–' + reloj(b - f.hasta);
    };
    return `<div class="cq-linea" data-cq-linea="1">
      <p class="cq-k">Cuándo estuvieron en cancha</p>
      <div class="cq-pista" aria-hidden="true">
        ${r.franjas.map(f => `<span class="cq-franja ${cls(f.dif)}" style="left:${pos(f.desde)}%;width:${pos(f.hasta - f.desde)}%" title="${rotulo(f)} · ${signo(f.dif)}">${100 * (f.hasta - f.desde) / total >= 6 ? signo(f.dif) : ''}</span>`).join('')}
        ${periodos.slice(1).map(q => `<i class="cq-corte" style="left:${pos(limitesPeriodo(q)[0])}%"></i>`).join('')}
      </div>
      <div class="cq-eje" aria-hidden="true">${periodos.map((q) => {
        const [a, b] = limitesPeriodo(q);
        return `<span style="left:${pos(a)}%;width:${pos(Math.min(b, total) - a)}%">${cuarto(q)}</span>`;
      }).join('')}</div>
      <ul class="cq-franjas">${r.franjas.map(f => `<li><span>${rotulo(f)}</span> <b class="${tono(f.dif)}">${signo(f.dif)}</b></li>`).join('')}</ul>
    </div>`;
  }

  function datos(paq, pp, r, nom) {
    const sel = r.seleccion;
    if (!sel.length) return '';
    const uno = sel.length === 1;
    const nombres = sel.map(id => nom[id]);
    const escala = Math.max(1, ...[r.con.ortg, r.con.drtg, r.resto.ortg, r.resto.drtg].filter(fin));
    return `<div class="cq-paneles">
        ${panel(uno ? 'Con ' + esc(nombres[0]) : 'Juntos en cancha', uno ? '' : nombres.join(' + '), r.con, escala, 'con')}
        ${panel(uno ? 'Sin ' + esc(nombres[0]) : 'El resto del partido', '', r.resto, escala, 'resto')}
      </div>
      ${r.franjas.length ? linea(r) : ''}`;
  }

  /** Las tres partes que cambian al tocar. */
  function partes(paq, pp, sel, equipo) {
    const nom = cortos(paq, pp);
    const r = resumen(pp, sel);
    const texto = sel.length ? lectura(r, r.seleccion.map(id => nom[id]), paq.equipo || equipo)
      : 'Tocá a los jugadores para comparar el tiempo que estuvieron juntos contra el resto del partido.';
    return { controles: controles(paq, pp, sel, equipo, nom), lectura: esc(texto), datos: datos(paq, pp, r, nom) };
  }

  /** La card entera, o null si la cancha del partido no está completa. */
  function html(paq, pp, opciones) {
    if (!paq || !completo(pp)) return null;
    const equipo = (opciones && opciones.equipo) || paq.equipo || '';
    const sel = seleccionDe(equipo, pp);
    const x = partes(paq, pp, sel, equipo);
    return `<div class="uni-raiz pl-raiz cq-raiz" data-conquien="1" data-cq-equipo="${esc(equipo)}" data-cq-partido="${esc(clavePartido(pp))}"${sel.length ? '' : ' data-no-print'}>
      <div class="cq-cab"><h5 class="font-display uppercase tracking-wide text-xs text-accent">${TITULO}</h5>${formaMod().botonAyudaHtml(TITULO, AYUDA)}</div>
      <div data-cq-controles="1" data-no-print>${x.controles}</div>
      <p class="cq-lectura" data-cq-lectura="1" aria-live="polite">${x.lectura}</p>
      <div data-cq-datos="1">${x.datos}</div>
    </div>`;
  }

  /* ========================================================== INTERACCIÓN */

  /** Aplica un toque a la selección. PURA. */
  function aplicar(pp, sel, accion) {
    if (accion.tipo === 'limpiar') return [];
    if (accion.tipo === 'par') {
      const p = parejas(pp);
      return p && p[accion.valor] ? p[accion.valor].ids.slice() : sel;
    }
    const s = sel.slice(), i = s.indexOf(accion.valor);
    if (i !== -1) s.splice(i, 1);
    else if (s.length < TOPE) s.push(accion.valor);
    return s;
  }

  const SELECTOR = '[data-cq-jug],[data-cq-par],[data-cq-limpiar]';

  /**
   * Atiende un clic dentro de la card. Lo llaman los handlers de
   * `SGADD_PBP.activar`. Solo cambia lo de adentro: la región `aria-live`
   * queda en su lugar para que el lector la anuncie.
   */
  function manejar(ev, nodo, paqueteDe) {
    const el = ev && ev.type !== 'change' && ev.target && ev.target.closest ? ev.target.closest(SELECTOR) : null;
    if (!el || !nodo || !nodo.contains || !nodo.contains(el)) return false;
    const raiz = nodo.querySelector('[data-conquien]');
    const paq = paqueteDe ? paqueteDe() : null;
    if (!raiz || !paq) return true;
    const equipo = raiz.getAttribute('data-cq-equipo') || '';
    const id = raiz.getAttribute('data-cq-partido');
    const pp = (paq.partidosPbp || []).find(p => clavePartido(p) === id);
    if (!completo(pp)) return true;
    const attr = ['data-cq-jug', 'data-cq-par', 'data-cq-limpiar'].find(k => el.getAttribute(k) !== null);
    const valor = el.getAttribute(attr);
    const accion = attr === 'data-cq-jug' ? { tipo: 'jug', valor: valor }
      : attr === 'data-cq-par' ? { tipo: 'par', valor: valor } : { tipo: 'limpiar' };
    const sel = aplicar(pp, seleccionDe(equipo, pp), accion);
    estados.set(clave(equipo, pp), sel);
    const x = partes(paq, pp, sel, equipo);
    raiz.querySelector('[data-cq-controles]').innerHTML = x.controles;
    raiz.querySelector('[data-cq-lectura]').innerHTML = x.lectura;
    raiz.querySelector('[data-cq-datos]').innerHTML = x.datos;
    if (sel.length) raiz.removeAttribute('data-no-print'); else raiz.setAttribute('data-no-print', '');
    /* El foco vuelve al control tocado; «Limpiar» queda apagado, así que va al primer jugador. */
    const nuevo = attr === 'data-cq-limpiar' ? raiz.querySelector('[data-cq-jug]')
      : raiz.querySelector('[' + attr + '="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(valor) : valor) + '"]');
    if (nuevo && nuevo.focus) nuevo.focus();
    return true;
  }

  return {
    TITULO, AYUDA, TOPE, completo, resumen, plantel, parejas, anotaciones, porque, lectura,
    seleccionDe, aplicar, html, manejar,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_CONQUIEN;
