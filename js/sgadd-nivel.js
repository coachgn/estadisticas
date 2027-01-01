/* =====================================================================
   SGADD · NIVEL Y PRÓXIMO TRAMO · el motor (punto 199)

   «¿Qué tengo por delante?» y «¿a quién me enfrento?». No es un modelo
   nuevo: el nivel sale de los ratings del Simulador (`SGADD_4F.modeloDe`) y
   la dificultad, de la misma normal del error que usa para el porcentaje.
   Por eso Resumen y Scouting dicen lo mismo de un mismo equipo.

   Nada de índices de 0 a 100: siempre un puesto entre N equipos. Sin dato,
   `null` y un texto; nunca un número inventado.

   Puro (sin `document`): los textos y la escalera salen de acá para que las
   dos pantallas no puedan contradecirse.
   ===================================================================== */
const SGADD_NIVEL = (function () {
  'use strict';

  const U = {
    PROXIMOS: 4,
    MIN_PARTIDOS: 5,        // con menos, el nivel de un equipo se mueve mucho: «Provisorio»
    MIN_EQUIPOS: 6,         // menos equipos con nivel o con calendario no ordenan nada
    COBERTURA: 0.75,        // 3 de cada 4: equipos de la liga y partidos de cada uno
    PAR_PUNTOS: 1.5,        // diferencia de nivel que todavía es «un par»
    PUESTOS_TABLA: 3,       // tabla y nivel que se contradicen
    DIRECTO_PARTIDOS: 1,    // «rival directo»: a un partido o menos en la tabla
    CONDICION_MARCADA: 0.3, // local contra visitante que vale la pena decir
    POCOS_CONDICION: 8,
  };

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const f4 = () => (typeof SGADD_4F !== 'undefined') ? SGADD_4F : require('./sgadd-4factores.js');

  /* ===================== NIVEL Y DIFICULTAD ===================== */

  /* Los empates de redondeo se cortan por clave: el orden no puede cambiar
     entre dos pintados. */
  function ordenar(valor) {
    return Array.from(valor.keys()).sort((a, b) =>
      (Math.round(valor.get(b) * 1000) - Math.round(valor.get(a) * 1000)) || (a < b ? -1 : a > b ? 1 : 0));
  }
  const puestosDe = (orden) => new Map(orden.map((c, i) => [c, i + 1]));

  /** Nivel de cada equipo en puntos por partido contra el equipo medio, o null. */
  function nivel(modelo) {
    if (!modelo || !modelo.equipos || !esNum(modelo.sigma) || !(modelo.sigma > 0) || !modelo.mu) return null;
    const crudo = new Map(), pj = new Map();
    modelo.equipos.forEach((e, c) => {
      const v = modelo.mu.pos * (e.ortg - e.drtg) / 100;
      if (esNum(v)) { crudo.set(c, v); pj.set(c, e.n); }
    });
    if (crudo.size < U.MIN_EQUIPOS) return null;
    const m = media(Array.from(crudo.values()));
    const valor = new Map();
    crudo.forEach((v, c) => valor.set(c, v - m));
    const orden = ordenar(valor);
    return { valor: valor, orden: orden, puesto: puestosDe(orden), n: orden.length, pj: pj };
  }

  /** Probabilidad de que un equipo MEDIO de la liga pierda ese partido. De
      visitante pesa la localía propia del club rival. */
  function dificultad(modelo, niv, rival, esLocal) {
    if (!modelo || !niv || !niv.valor.has(rival)) return null;
    const club = modelo.hcaClub && modelo.hcaClub.get(rival);
    const localia = esLocal ? modelo.hca : (club ? club.valor : modelo.hca);
    return 1 - f4().probabilidadLocal((esLocal ? localia : -localia) - niv.valor.get(rival), modelo.sigma);
  }

  /* 0 = tercio difícil, 1 = intermedio, 2 = accesible (puesto 1 = lo más difícil). */
  const tercio = (p, n) => p <= Math.ceil(n / 3) ? 0 : p <= Math.ceil(2 * n / 3) ? 1 : 2;
  const NOMBRE_TERCIO = ['difícil', 'intermedio', 'accesible'];

  /** «el 2.º más difícil», «el más accesible», «intermedio»: el extremo más cercano. */
  function extremo(puesto, de) {
    const t = tercio(puesto, de);
    if (t === 1) return { tercio: 1, corto: 'intermedio', largo: 'un calendario intermedio', suelto: 'Intermedio' };
    const dificil = t === 0;
    const k = dificil ? puesto : de + 1 - puesto;
    const adj = dificil ? 'difícil' : 'accesible';
    const o = k === 1 ? '' : k + '.º ';
    return { tercio: t, corto: 'el ' + o + 'más ' + adj, largo: 'el ' + o + 'calendario más ' + adj,
      suelto: k === 1 ? 'El más ' + adj : k + '.º más ' + adj };
  }

  /* Map(clave → { media, n, total }) → puestos entre los que tienen bastante
     calendario conocido, o null: con pocos equipos o pocos partidos publicados
     el puesto sería otra cosa. */
  function ranking(mapa, equiposLiga) {
    const valor = new Map();
    mapa.forEach((x, c) => { if (x.n > 0 && x.n >= U.COBERTURA * x.total) valor.set(c, x.media); });
    if (valor.size < U.MIN_EQUIPOS || valor.size < U.COBERTURA * equiposLiga) return null;
    const orden = ordenar(valor);
    return { valor: valor, orden: orden, puesto: puestosDe(orden), n: orden.length };
  }

  /** La dificultad media de lo YA JUGADO por cada equipo. */
  function calendarioJugado(juegos, modelo, niv) {
    const por = new Map();
    (juegos || []).forEach((g) => {
      if (!niv.valor.has(g.clave)) return;
      let x = por.get(g.clave);
      if (!x) por.set(g.clave, x = { difs: [], total: 0 });
      x.total++;
      const d = g.rival ? dificultad(modelo, niv, g.rival, g.local) : null;
      if (d !== null) x.difs.push(d);
    });
    por.forEach((x) => { x.n = x.difs.length; x.media = x.n ? media(x.difs) : null; });
    return por;
  }

  const pendientes = (partidos, desde) => (partidos || [])
    .filter(p => p && !p.jugado && p.fecha && (!desde || p.fecha >= desde))
    .slice().sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);

  /** La dificultad media de lo que le QUEDA a cada equipo; con `k`, solo de sus
      próximos k. `partidos`: los de la agenda del Fixture. */
  function calendarioPendiente(partidos, desde, modelo, niv, k) {
    const lista = pendientes(partidos, desde);
    const por = new Map();
    niv.orden.forEach((c) => {
      let mios = lista.filter(p => p.localClave === c || p.visitanteClave === c);
      if (k) mios = mios.slice(0, k);
      if (!mios.length) return;
      const difs = mios.map((p) => {
        const local = p.localClave === c;
        return dificultad(modelo, niv, local ? p.visitanteClave : p.localClave, local);
      }).filter(d => d !== null);
      por.set(c, { total: mios.length, n: difs.length, media: difs.length ? media(difs) : null });
    });
    return por;
  }

  /** El récord contra el tercio de arriba por nivel, sin contarse a sí mismo. */
  function contraMejores(juegos, niv, clave) {
    const arriba = niv.orden.slice(0, Math.ceil(niv.n / 3));
    const otros = new Set(arriba.filter(c => c !== clave));
    let g = 0, p = 0;
    (juegos || []).forEach((x) => {
      if (x.clave !== clave || !otros.has(x.rival)) return;
      if (x.margen > 0) g++; else p++;
    });
    const texto = (arriba.length !== otros.size ? 'los otros ' : 'los ') + otros.size + ' de mejor nivel';
    return { g: g, p: p, de: otros.size, texto: texto };
  }

  /** Partidos de distancia entre dos filas de la tabla. */
  const distancia = (a, b) => Math.abs((a.pg - b.pg) + (b.pp - a.pp)) / 2;

  /* ===================== LOS TEXTOS ===================== */

  const EN_LETRAS = ['', 'uno', 'dos', 'tres', 'cuatro'];
  const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const unir = (l) => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1];

  /** Cómo vienen las sedes, para cualquier secuencia de hasta cuatro. */
  function fraseOrden(locales) {
    const l = (locales || []).map(Boolean);
    const n = l.length;
    if (!n) return '';
    if (n === 1) return l[0] ? 'Es de local' : 'Es de visitante';
    if (l.every(x => x)) return mayus('los ' + EN_LETRAS[n] + ' de local');
    if (l.every(x => !x)) return n >= 3 ? 'Gira: ' + EN_LETRAS[n] + ' seguidos afuera' : mayus('los ' + EN_LETRAS[n] + ' afuera');
    const grupos = [];
    l.forEach((x) => {
      const u = grupos[grupos.length - 1];
      if (u && u.local === x) u.k++; else grupos.push({ local: x, k: 1 });
    });
    if (n >= 3 && grupos.length === n) return 'Vas alternando y arrancás ' + (l[0] ? 'de local' : 'afuera');
    const t = grupos.map(g => EN_LETRAS[g.k] + (g.local ? ' de local' : ' afuera'));
    return t.length === 2 ? 'Primero ' + t[0] + ' y después ' + t[1]
      : 'Primero ' + t[0] + ', después ' + t[1] + ' y cerrás con ' + t[2];
  }

  /**
   * La conclusión de «Próximos N».
   * `filas`: [{ rival, local, dif }] · `tramo`: 0|1|2|null · `esperado`:
   * { g, p } o null · `prob`: la del único partido (Plan Oro) o null.
   * Los partidos se nombran por DIFICULTAD, nunca por probabilidad: sin Plan
   * Oro el texto no puede delatar el porcentaje de un partido.
   */
  function conclusionProximos(o) {
    const filas = (o && o.filas) || [];
    const n = filas.length;
    if (!n) return null;
    const conTramo = o.tramo === 0 || o.tramo === 1 || o.tramo === 2;
    const fuerte = (conTramo ? (n === 1 ? 'Partido ' : 'Tramo ') + NOMBRE_TERCIO[o.tramo] + '. ' : '')
      + fraseOrden(filas.map(f => f.local)) + '.';
    if (n === 1) return { fuerte: fuerte, resto: esNum(o.prob) ? 'Ganarías ' + Math.round(100 * o.prob) + ' de cada 100.' : '' };

    const esperado = o.esperado ? 'Lo esperable es ' + o.esperado.g + '-' + o.esperado.p : '';
    const conDif = filas.filter(f => esNum(f.dif));
    const casa = conDif.filter(f => f.local), fuera = conDif.filter(f => !f.local);
    /* «Los de local son los que hay que ganar» solo si es verdad: todos los de
       local son más accesibles que todos los de afuera y que la mitad. */
    if (esperado && conDif.length === n && casa.length && fuera.length
      && Math.max.apply(null, casa.map(f => f.dif)) < Math.min(0.5, Math.min.apply(null, fuera.map(f => f.dif)))) {
      return { fuerte: fuerte, resto: esperado + ': ' + (casa.length > 1 ? 'los de local son los que hay que ganar.' : 'el de local es el que hay que ganar.') };
    }
    const porDif = conDif.slice().sort((a, b) => a.dif - b.dif);
    const accesibles = porDif.filter(f => f.dif < 0.5).slice(0, Math.min(2, n - 1));
    const cola = accesibles.length
      ? (accesibles.length > 1 ? 'Los más accesibles: ' : 'El más accesible: ') + unir(accesibles.map(f => f.rival)) + '.'
      : porDif.length > 1 ? 'El menos exigente: ' + porDif[0].rival + '.' : '';
    return { fuerte: fuerte, resto: [esperado ? esperado + '.' : '', cola].filter(Boolean).join(' ') };
  }

  /**
   * La conclusión del calendario.
   * `sos` y `res`: { puesto, de } o null · `record`: «6-6» o null ·
   * `quedan`: partidos propios publicados por jugar.
   */
  function conclusionCalendario(o) {
    const sos = o.sos ? extremo(o.sos.puesto, o.sos.de) : null;
    const res = o.res ? extremo(o.res.puesto, o.res.de) : null;
    const conDe = sos ? sos.largo + (sos.tercio === 1 ? '' : ' de ' + o.sos.de) : '';
    const llego = sos && o.record ? 'El ' + o.record + ' llegó con ' + conDe : '';
    const queda = res ? (res.tercio === 1 ? 'un calendario intermedio' : res.corto + ' de ' + o.res.de) : '';
    if (sos && res) {
      const a = sos.tercio, b = res.tercio;
      /* Dos puestos pegados a los dos lados de un corte de tercio no son un cambio. */
      const salto = Math.abs(o.sos.puesto / o.sos.de - o.res.puesto / o.res.de) >= 0.25;
      const fuerte = b < a && salto ? 'Lo más difícil viene ahora.'
        : b > a && salto ? 'Lo más difícil ya pasó.'
          : ['Sigue un calendario exigente.', 'El calendario sigue parejo.', 'Sigue un calendario accesible.'][b];
      /* Los dos intermedios: no se dice lo mismo dos veces. */
      return { fuerte: fuerte, resto: !llego ? 'Lo que te queda es ' + queda + '.'
        : a === 1 && b === 1 ? llego + ' y lo que queda también lo es.' : llego + '; lo que queda es ' + queda + '.' };
    }
    if (res) return { fuerte: 'Así viene lo que te queda.', resto: 'Es ' + queda + '.' };
    if (sos) {
      return { fuerte: o.quedan ? 'Así fue lo que ya jugaste.' : 'No quedan partidos publicados en esta fase.',
        resto: (llego ? llego + '.' : 'Fue ' + conDe + '.')
          + (o.quedan ? ' Lo que queda todavía no se puede ordenar: al fixture le faltan partidos.' : '') };
    }
    return { fuerte: 'Todavía no se puede ordenar el calendario.', resto: 'Faltan partidos publicados o jugados en la liga.' };
  }

  /** Tabla contra nivel y forma, en una frase cada una. */
  function conclusionRival(o) {
    let posicion;
    if (o.provisorio) posicion = 'Son pocos partidos: el nivel todavía se mueve.';
    else if (!esNum(o.tabla)) posicion = 'Por nivel es el ' + o.nivel + '.º de ' + o.de + '.';
    else {
      const d = o.tabla - o.nivel;
      posicion = d >= U.PUESTOS_TABLA ? 'Es mejor de lo que dice la tabla.'
        : d <= -U.PUESTOS_TABLA ? 'La tabla lo muestra mejor de lo que juega.' : 'La tabla dice la verdad.';
    }
    const s = o.forma;
    const forma = !s ? '' : s.id === 'estable' ? 'Llega en su nivel habitual.'
      : 'Llega en ' + (s.id === 'alza' ? 'alza' : 'caída') + (s.fuerte ? ' clara' : '') + '.';
    return { posicion: posicion, forma: forma };
  }

  /**
   * «Para prepararlo»: dos o tres renglones { fuerte, resto }.
   * `nombres`: { rival, nuestro, propio } (propio: el nuestro es el equipo del
   * club y se le habla de «vos»). `prob`: { neutral, partido } o null.
   * `su`/`otro`: récord del rival donde se juega y en la otra condición.
   */
  function paraPrepararlo(o) {
    const out = [];
    const vos = !!o.nombres.propio;
    const d = o.nivelRival - o.nivelNuestro;
    const par = Math.abs(d) < U.PAR_PUNTOS;
    const quien = vos
      ? (par ? 'Es un par tuyo.' : 'Está un escalón ' + (d > 0 ? 'arriba' : 'abajo') + ' tuyo.')
      : (par ? o.nombres.rival + ' y ' + o.nombres.nuestro + ' están parejos.'
        : o.nombres.rival + ' está un escalón ' + (d > 0 ? 'arriba' : 'abajo') + ' de ' + o.nombres.nuestro + '.');
    let prob = '';
    if (o.prob && esNum(o.prob.neutral)) {
      prob = 'En cancha neutral ' + (vos ? 'ganarías ' : o.nombres.nuestro + ' ganaría ') + Math.round(100 * o.prob.neutral) + ' de cada 100'
        + (esNum(o.prob.partido) ? '; ' + (o.nuestroLocal ? 'de local' : 'de visitante') + ', ' + Math.round(100 * o.prob.partido) : '') + '.';
    }
    out.push({ fuerte: quien, resto: prob });

    const rivalAfuera = o.nuestroLocal;
    const donde = rivalAfuera ? 'afuera' : 'en su casa';
    const otra = rivalAfuera ? 'en su casa' : 'afuera';
    const pj = (r) => r ? r.ganados + r.perdidos : 0;
    if (!pj(o.su)) out.push({ fuerte: 'Todavía no jugó ' + (rivalAfuera ? 'afuera.' : 'en su cancha.'), resto: '' });
    else if (pj(o.otro)) {
      const dif = o.su.ganados / pj(o.su) - o.otro.ganados / pj(o.otro);
      if (Math.abs(dif) > U.CONDICION_MARCADA) {
        out.push({ fuerte: (rivalAfuera ? 'Afuera va ' : 'En su cancha va ') + o.su.ganados + '-' + o.su.perdidos,
          resto: ', ' + (dif > 0 ? 'mejor' : 'peor') + ' que ' + otra + ' (' + o.otro.ganados + '-' + o.otro.perdidos + ').'
            + (Math.min(pj(o.su), pj(o.otro)) < U.POCOS_CONDICION ? ' Son pocos partidos: tenelo en cuenta, no lo des por hecho.' : ''),
          pegado: true });
      } else out.push({ fuerte: mayus(donde) + ' rinde parecido a como rinde ' + otra + '.', resto: '' });
    }

    const m = o.mejores;
    if (m && m.de > 0) {
      const j = m.g + m.p;
      if (!j) out.push({ fuerte: 'Todavía no jugó contra ' + m.texto + '.', resto: '' });
      else out.push({ fuerte: 'Contra ' + m.texto + ' va ' + m.g + '-' + m.p + '.',
        resto: j >= 2 && m.g / j >= 0.5 ? 'Les compite a los mejores.' : '' });
    }
    return out;
  }

  /* ===================== LOS «?» ===================== */

  const AYUDA = {
    dificultad: { t: 'Dificultad', d: 'Qué tan bravo es ese partido para un equipo cualquiera de la liga: pesa el nivel del rival y dónde se juega. La barra más larga es el partido más duro; no mira tus bajas.' },
    ganar: { t: 'Ganar', d: 'De cada 100 veces que se jugara, cuántas ganarías. Lo estima el Simulador con los dos equipos y las bajas cargadas: es una estimación, no un resultado.' },
    esperable: { t: 'Lo esperable y lo normal', d: 'Lo esperable es el récord que más se repite al sumar los partidos. «Lo normal» es el rango donde cae 3 de cada 4 veces o más.' },
    directo: { t: 'Rival directo', d: 'Está a un partido o menos tuyo en la tabla: ese resultado te mueve a vos y a él. Se marca desde los ' + U.MIN_PARTIDOS + ' partidos jugados.' },
    exigente: { t: 'El más exigente', d: 'El de mayor dificultad de esta lista. Sirve para saber cuál pide más preparación; no dice que esté perdido.' },
    tramo: { t: 'Tramo', d: 'Tus próximos partidos contra los próximos de los demás equipos: difícil, intermedio o accesible.' },
    calendario: { t: 'Dificultad del calendario', d: 'El promedio de dificultad de tus partidos, ordenado entre los equipos de la liga: 1.º es el calendario más difícil.' },
    nivel: { t: 'Nivel', d: 'Por cuántos puntos gana o pierde un equipo, teniendo en cuenta contra quién jugó. La tabla cuenta victorias; el nivel, cómo se juega.' },
    mejores: { t: 'Contra los mejores', d: 'El récord contra el tercio de arriba por nivel, sin contarse a sí mismo. Con pocos cruces es apenas un indicio.' },
    jugado: { t: 'Lo jugado y lo que queda', d: 'Cada punto es un equipo y el escudo marca dónde está. Lo que queda es lo publicado de esta fase, sin suspendidos ni fechas mal cargadas.' },
    tablaNivel: { t: 'Tabla contra Nivel', d: 'Si difieren en ' + U.PUESTOS_TABLA + ' puestos o más se dice. Es para saber con quién te cruzás, no adelanta cuánto va a ganar.' },
    tuvo: { t: 'Calendario que tuvo', d: 'Qué tan difíciles fueron los partidos que ya jugó, comparado con los demás. Un récord bueno con calendario accesible se lee distinto.' },
    forma: { t: 'Forma', d: 'Puntos por partido por encima o por debajo de lo que se esperaba en sus últimos 4. Cuenta cómo llega; no cambia el pronóstico.' },
    neutral: { t: 'Cancha neutral', d: 'La comparación de nivel sin ventaja para nadie. La otra cifra suma la localía y las bajas cargadas.' },
    provisorio: { t: 'Provisorio', d: 'Con menos de ' + U.MIN_PARTIDOS + ' partidos jugados el nivel todavía se mueve mucho. Tenelo en cuenta, no lo des por hecho.' },
  };

  /* ===================== LA ESCALERA ===================== */

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /** Todos los equipos en una línea y los que importan con su escudo.
      `marcas`: [{ v, nombre, url, clase: 'yo'|'el' }]. Lleva su texto para
      quien no ve el dibujo: nunca solo posición y color. */
  function escaleraHtml(valores, marcas, izq, der, aria) {
    const vals = (valores || []).filter(esNum);
    if (!vals.length) return '';
    const mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    const x = (v) => (mx > mn ? 6 + 88 * (v - mn) / (mx - mn) : 50).toFixed(1);
    const dos = (marcas || []).length > 1;
    return '<div class="nv-esc' + (dos ? ' nv-dos' : '') + '" role="img" aria-label="' + esc(aria) + '"><div class="nv-esc-l">'
      + vals.map(v => '<i style="left:' + x(v) + '%"></i>').join('')
      + (marcas || []).filter(m => esNum(m.v)).map(m => '<span class="nv-esc-m ' + (m.clase === 'el' ? 'nv-el' : 'nv-yo') + '" style="left:' + x(m.v) + '%" title="' + esc(m.nombre) + '">'
        + (m.url ? '<img src="' + esc(m.url) + '" alt="">' : '<b>' + esc(String(m.nombre || '?').charAt(0)) + '</b>') + '</span>').join('')
      + '</div><div class="nv-esc-t"><span>' + esc(izq) + '</span><span>' + esc(der) + '</span></div></div>';
  }

  /* ===================== CON UN ÍNDICE ===================== */

  const cache = new WeakMap();

  /** El modelo, el nivel y el calendario jugado de un índice, o null. */
  function de(idx) {
    if (!idx || typeof idx.lista !== 'function') return null;
    if (cache.has(idx)) return cache.get(idx);
    let out = null;
    try {
      const F = f4();
      const modelo = F.modeloDe(idx);
      const niv = nivel(modelo);
      if (niv) {
        const juegos = F.extraerJuegos(idx);
        const jugado = calendarioJugado(juegos, modelo, niv);
        out = { modelo: modelo, niv: niv, juegos: juegos, jugado: jugado, sos: ranking(jugado, niv.n) };
      }
    } catch (e) {
      if (typeof console !== 'undefined') console.warn('[nivel]', e);
    }
    cache.set(idx, out);
    return out;
  }

  /** La tabla de posiciones del índice, con las reglas del tramo abierto. */
  function tabla(idx) {
    if (typeof SGADD_CLASIF === 'undefined' || !idx) return null;
    try {
      const reglas = (typeof clasifReglasDeTramo === 'function') ? clasifReglasDeTramo() : null;
      return SGADD_CLASIF.tabla(idx, {
        orden: reglas && reglas.orden,
        manuales: (typeof clasifManualesVigentes === 'function') ? clasifManualesVigentes() : [],
        arrastre: reglas && reglas.arrastre && reglas.arrastre.porClave ? reglas.arrastre : null });
    } catch (e) {
      if (typeof console !== 'undefined') console.warn('[nivel] tabla', e);
      return null;
    }
  }

  return {
    U, nivel, dificultad, tercio, NOMBRE_TERCIO, extremo, ranking, calendarioJugado, calendarioPendiente,
    contraMejores, distancia, fraseOrden, conclusionProximos, conclusionCalendario, conclusionRival,
    paraPrepararlo, AYUDA, escaleraHtml, de, tabla,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_NIVEL;
