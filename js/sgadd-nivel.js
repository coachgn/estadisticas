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
    TABLA_RATIO: 3 / 17,    // tabla y nivel que se contradicen: 3 puestos en una liga de 17
    TABLA_MIN: 2,
    MIN_PENDIENTES: 4,      // con menos publicados no se compara lo que queda
    PENDIENTES_MEDIANA: 0.5, // ni con menos de la mitad de lo que tiene la mayoría
    DIF_CALENDARIO: 0.02,   // la dificultad media tiene que acompañar al puesto
    BAJA_PJ_MINIMO: 0.5,    // jugó menos de la mitad: sus minutos no son los que hoy deja libres
    PAREJO: 0.02,           // menos que esto entre el más y el menos exigido: no hay orden
    MIN_CONDICION: 3,       // con 1 o 2 partidos afuera (o en casa) no se dice nada
    MIN_CRUCES_MEJORES: 4,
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
    const v = Array.from(valor.values());
    /* Con todos a la par, un puesto sería ordenar decimales: no hay orden. */
    const parejo = Math.max.apply(null, v) - Math.min.apply(null, v) < U.PAREJO;
    const orden = parejo ? [] : ordenar(valor);
    return { valor: valor, orden: orden, puesto: puestosDe(orden), n: valor.size, parejo: parejo };
  }

  /* NADIE SE ENFRENTA A SÍ MISMO: el mejor de la liga no tiene al mejor en su
     calendario y el peor no tiene al peor. Con la dificultad media a secas, en
     una liga que jugó todos contra todos el 1.º sale con «el calendario más
     accesible» y el último con «el más difícil» solo por eso. La vara de cada
     equipo es jugar una vez de local y una de visitante contra cada otro; el
     calendario se mide como lo que se aparta de esa vara. */
  function basePropia(modelo, niv, clave) {
    const l = [];
    niv.orden.forEach((r) => {
      if (r !== clave) l.push(dificultad(modelo, niv, r, true), dificultad(modelo, niv, r, false));
    });
    return l.length ? media(l) : 0;
  }

  /** La dificultad media de lo YA JUGADO por cada equipo. `pj` (clave → PJ de
      la tabla): lo cargado a mano cuenta como jugado aunque no tenga dificultad. */
  function calendarioJugado(juegos, modelo, niv, pj) {
    const por = new Map();
    (juegos || []).forEach((g) => {
      if (!niv.valor.has(g.clave)) return;
      let x = por.get(g.clave);
      if (!x) por.set(g.clave, x = { difs: [], total: 0 });
      x.total++;
      const d = g.rival ? dificultad(modelo, niv, g.rival, g.local) : null;
      if (d !== null) x.difs.push(d);
    });
    por.forEach((x, c) => {
      x.total = Math.max(x.total, (pj && pj.get(c)) || 0);
      x.n = x.difs.length;
      x.media = x.n ? media(x.difs) - basePropia(modelo, niv, c) : null;
    });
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
      por.set(c, { total: mios.length, n: difs.length, media: difs.length ? media(difs) - basePropia(modelo, niv, c) : null });
    });
    return por;
  }

  /** Cuántos pendientes hace falta tener para entrar a la comparación. */
  function minimoPendientes(mapa, niv) {
    const l = niv.orden.map(c => (mapa.get(c) || { total: 0 }).total).sort((a, b) => a - b);
    const mediana = l.length % 2 ? l[(l.length - 1) / 2] : (l[l.length / 2 - 1] + l[l.length / 2]) / 2;
    return Math.max(U.MIN_PENDIENTES, Math.ceil(U.PENDIENTES_MEDIANA * mediana));
  }

  /** El orden de lo que queda, sin comparar calendarios a medio publicar:
      { rank, min, total }. `total` son los pendientes propios. */
  function rankingPendiente(partidos, desde, modelo, niv, clave) {
    const mapa = calendarioPendiente(partidos, desde, modelo, niv);
    const min = minimoPendientes(mapa, niv);
    const bastan = new Map();
    mapa.forEach((x, c) => { if (x.total >= min) bastan.set(c, x); });
    return { rank: ranking(bastan, niv.n), min: min, total: (mapa.get(clave) || { total: 0 }).total };
  }

  /** El tercio del tramo propio contra el MISMO número de partidos de los demás, o null. */
  function tramo(partidos, desde, modelo, niv, clave) {
    const p = rankingPendiente(partidos, desde, modelo, niv, clave);
    if (p.total < p.min) return null;
    const k = Math.min(U.PROXIMOS, p.total);
    const iguales = new Map();
    calendarioPendiente(partidos, desde, modelo, niv, k).forEach((x, c) => { if (x.total === k) iguales.set(c, x); });
    const r = ranking(iguales, niv.n);
    if (r && r.parejo && r.valor.has(clave)) return 'parejo';
    return r && r.puesto.has(clave) ? tercio(r.puesto.get(clave), r.n) : null;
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
    const ajeno = arriba.length !== otros.size;
    const texto = otros.size === 1 ? (ajeno ? 'el otro' : 'el') + ' de mejor nivel'
      : (ajeno ? 'los otros ' : 'los ') + otros.size + ' de mejor nivel';
    return { g: g, p: p, de: otros.size, texto: texto };
  }

  /** Partidos de distancia entre dos filas de la tabla. */
  const distancia = (a, b) => Math.abs((a.pg - b.pg) + (b.pp - a.pp)) / 2;

  /* ===================== LOS TEXTOS ===================== */

  const EN_LETRAS = ['', 'uno', 'dos', 'tres', 'cuatro'];
  const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const unir = (l) => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1];

  /** Cómo vienen las sedes, para cualquier secuencia de hasta cuatro. Con
      `ajeno` (no es el equipo del club) no se le habla de «vos». */
  function fraseOrden(locales, ajeno) {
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
    if (n >= 3 && grupos.length === n) return (ajeno ? 'Va alternando y arranca ' : 'Vas alternando y arrancás ') + (l[0] ? 'de local' : 'afuera');
    const t = grupos.map(g => EN_LETRAS[g.k] + (g.local ? ' de local' : ' afuera'));
    return t.length === 2 ? 'Primero ' + t[0] + ' y después ' + t[1]
      : 'Primero ' + t[0] + ', después ' + t[1] + (ajeno ? ' y cierra con ' : ' y cerrás con ') + t[2];
  }

  /**
   * La conclusión de «Próximos N».
   * `filas`: [{ rival, local, dif }] · `tramo`: 0|1|2|null · `esperado`:
   * { g, p } o null · `prob`: la del único partido (Plan Oro) o null.
   * El récord esperado no se escribe: va grande abajo. Los partidos se nombran
   * por DIFICULTAD, nunca por probabilidad: sin Plan Oro el texto no puede
   * delatar el porcentaje de un partido.
   */
  function conclusionProximos(o) {
    const filas = (o && o.filas) || [];
    const n = filas.length;
    if (!n) return null;
    /* Un partido solo no es un tramo: no se compara contra nada. */
    const conTramo = n > 1 && (o.tramo === 0 || o.tramo === 1 || o.tramo === 2);
    const fuerte = (conTramo ? 'Tramo ' + NOMBRE_TERCIO[o.tramo] + '. ' : '') + fraseOrden(filas.map(f => f.local), o.ajeno) + '.';
    if (n === 1) {
      return { fuerte: fuerte, resto: esNum(o.prob) ? (o.ajeno ? 'Ganaría ' : 'Ganarías ') + Math.round(100 * o.prob) + ' de cada 100.' : '' };
    }

    const conDif = filas.filter(f => esNum(f.dif));
    const casa = conDif.filter(f => f.local), fuera = conDif.filter(f => !f.local);
    /* «Los de local son los que hay que ganar» solo si es verdad: lo esperable
       son justo esas victorias y todos son más accesibles que los de afuera. */
    if (o.esperado && conDif.length === n && casa.length && fuera.length && o.esperado.g === casa.length
      && Math.max.apply(null, casa.map(f => f.dif)) < Math.min(0.5, Math.min.apply(null, fuera.map(f => f.dif)))) {
      return { fuerte: fuerte, resto: casa.length > 1 ? 'Los de local son los que hay que ganar.' : 'El de local es el que hay que ganar.' };
    }
    /* Contra un solo rival (una serie) nombrarlo no dice nada. */
    if (new Set(filas.map(f => f.rival)).size < 2) return { fuerte: fuerte, resto: '' };
    const porDif = conDif.slice().sort((a, b) => a.dif - b.dif);
    const accesibles = Array.from(new Set(porDif.filter(f => f.dif < 0.5).map(f => f.rival))).slice(0, Math.min(2, n - 1));
    const resto = accesibles.length
      ? (accesibles.length > 1 ? 'Los más accesibles: ' : 'El más accesible: ') + unir(accesibles) + '.'
      : porDif.length > 1 ? 'El menos exigente: ' + porDif[0].rival + '.' : '';
    return { fuerte: fuerte, resto: resto };
  }

  /**
   * La conclusión del calendario.
   * `sos` y `res`: { puesto, de, media } o null · `record`: «6-6» o null (no se
   * pasa si el calendario jugado no cubre todo el récord) · `quedan`:
   * partidos propios publicados por jugar.
   */
  function conclusionCalendario(o) {
    const parejoJ = !!(o.sos && o.sos.parejo), parejoQ = !!(o.res && o.res.parejo);
    const sos = o.sos && !parejoJ ? extremo(o.sos.puesto, o.sos.de) : null;
    const res = o.res && !parejoQ ? extremo(o.res.puesto, o.res.de) : null;
    const conDe = sos ? sos.largo + (sos.tercio === 1 ? '' : ' de ' + o.sos.de) : '';
    const llego = sos && o.record ? 'El ' + o.record + ' llegó con ' + conDe : '';
    const queda = res ? (res.tercio === 1 ? 'un calendario intermedio' : res.corto + ' de ' + o.res.de) : '';
    const leQueda = 'Lo que ' + (o.ajeno ? 'le' : 'te') + ' queda';
    const quedaParejo = 'Lo que queda es parejo para todos.';
    /* Sin orden de lo jugado no se compara: se dice y, aparte, lo que queda. */
    if (parejoJ) {
      const partes = [];
      if (o.record) partes.push('El ' + o.record + ' no se explica por el calendario.');
      if (parejoQ) partes.push(quedaParejo);
      else if (res) partes.push(leQueda + ' es ' + queda + '.');
      return { fuerte: 'Calendario parejo: todos jugaron contra rivales parecidos.', resto: partes.join(' ') };
    }
    if (parejoQ) {
      return { fuerte: quedaParejo, resto: llego ? llego + '.' : sos ? 'Lo que ya ' + (o.ajeno ? 'jugó' : 'jugaste') + ' fue ' + conDe + '.' : '' };
    }
    if (sos && res) {
      const a = sos.tercio, b = res.tercio;
      /* Dos puestos pegados a los dos lados de un corte de tercio no son un
         cambio, y el puesto solo no alcanza: la dificultad acompaña, medida
         igual que el puesto (contra la vara propia). */
      const salto = Math.abs(o.sos.puesto / o.sos.de - o.res.puesto / o.res.de) >= 0.25;
      const dif = (esNum(o.res.media) && esNum(o.sos.media)) ? o.res.media - o.sos.media : null;
      const acompana = (signo) => dif === null || signo * dif >= U.DIF_CALENDARIO;
      const fuerte = b < a && salto && acompana(1) ? 'Lo más difícil viene ahora.'
        : b > a && salto && acompana(-1) ? 'Lo más difícil ya pasó.'
          : ['Sigue un calendario exigente.', 'El calendario sigue parejo.', 'Sigue un calendario accesible.'][b];
      let resto;
      if (!llego) resto = leQueda + ' es ' + queda + '.';
      /* Los dos intermedios: no se dice lo mismo dos veces. */
      else if (a === 1 && b === 1) resto = llego + ' y lo que queda también lo es.';
      /* El «de N» una sola vez, al final. */
      else if (a !== 1 && b !== 1 && o.sos.de === o.res.de) resto = 'El ' + o.record + ' llegó con ' + sos.largo + '; lo que queda es ' + res.corto + ', de ' + o.res.de + '.';
      else resto = llego + '; lo que queda es ' + queda + '.';
      return { fuerte: fuerte, resto: resto };
    }
    if (res) return { fuerte: 'Así viene ' + leQueda.charAt(0).toLowerCase() + leQueda.slice(1) + '.', resto: 'Es ' + queda + '.' };
    if (sos) {
      return { fuerte: o.quedan ? 'Así fue lo que ya ' + (o.ajeno ? 'jugó.' : 'jugaste.') : 'No quedan partidos publicados en esta fase.',
        resto: (llego ? llego + '.' : 'Fue ' + conDe + '.') };
    }
    return { fuerte: 'Todavía no se puede ordenar el calendario.', resto: 'Faltan partidos publicados o jugados en la liga.' };
  }

  /** Cuántos puestos de diferencia hacen falta para decir que la tabla engaña. */
  const umbralPuestos = (de) => Math.max(U.TABLA_MIN, Math.round(U.TABLA_RATIO * de));

  /** Tabla contra nivel y forma, en una frase cada una. `tabla` y `nivel` son
      puestos entre los MISMOS equipos. */
  function conclusionRival(o) {
    /* La diferencia entre tabla y nivel es una pista, no un pronóstico. Medido
       en 307 tramos de 4 partidos: a igual récord, esos equipos ganaron
       +0,22 ±0,32 y −0,24 ±0,30 de 4. Dirección correcta, sin certeza. */
    let posicion, aviso = '';
    if (o.provisorio) posicion = 'Son pocos partidos: el nivel todavía se mueve.';
    else if (!esNum(o.tabla)) posicion = 'Por nivel es el ' + o.nivel + '.º de ' + o.de + '.';
    else {
      const d = o.tabla - o.nivel, corte = umbralPuestos(o.de);
      posicion = d >= corte ? 'Juega mejor de lo que muestra su puesto.'
        : d <= -corte ? 'Juega peor de lo que muestra su puesto.' : 'Su puesto coincide con su nivel.';
      if (Math.abs(d) >= corte) aviso = 'Es una señal, no una garantía.';
    }
    const s = o.forma;
    const forma = !s ? '' : s.id === 'estable' ? 'Llega en su nivel habitual.'
      : 'Llega en ' + (s.id === 'alza' ? 'alza' : 'caída') + (s.fuerte ? ' clara' : '') + '.';
    return { posicion: posicion, aviso: aviso, forma: forma };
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
        + (esNum(o.prob.partido) ? '; ' + (o.nuestroLocal ? 'de local' : 'de visitante')
          + (o.prob.conBajas ? ' y con las bajas cargadas' : '') + ', ' + Math.round(100 * o.prob.partido) : '') + '.';
    }
    out.push({ fuerte: quien, resto: prob });

    /* Dónde juega él: se muestran los dos récords y solo se marca la
       diferencia cuando es grande. Nunca se afirma que rinde igual. */
    const rivalAfuera = o.nuestroLocal;
    const pj = (r) => r ? r.ganados + r.perdidos : 0;
    const rec = (r) => r.ganados + '-' + r.perdidos;
    if (!pj(o.su)) out.push({ fuerte: 'Todavía no jugó ' + (rivalAfuera ? 'afuera.' : 'en su cancha.'), resto: '' });
    else {
      const aca = (rivalAfuera ? 'Afuera va ' : 'En su cancha va ') + rec(o.su);
      const alla = pj(o.otro) ? (rivalAfuera ? 'en su casa, ' : 'afuera, ') + rec(o.otro) : '';
      const pocos = pj(o.su) < U.MIN_CONDICION || (pj(o.otro) > 0 && pj(o.otro) < U.MIN_CONDICION);
      const dif = pj(o.otro) ? o.su.ganados / pj(o.su) - o.otro.ganados / pj(o.otro) : 0;
      if (!pocos && Math.abs(dif) > U.CONDICION_MARCADA) {
        out.push({ fuerte: aca, pegado: true,
          resto: ', ' + (dif > 0 ? 'mejor' : 'peor') + ' que ' + (rivalAfuera ? 'en su casa' : 'afuera') + ' (' + rec(o.otro) + ').'
            + (Math.min(pj(o.su), pj(o.otro)) < U.POCOS_CONDICION ? ' Son pocos partidos: tenelo en cuenta, no lo des por hecho.' : '') });
      } else {
        out.push({ fuerte: aca + (alla ? '; ' + alla : '') + '.', resto: pocos ? 'Con tan pocos partidos todavía no se puede decir si le cambia.' : '' });
      }
    }

    const m = o.mejores;
    if (m && m.de > 0) {
      const j = m.g + m.p;
      if (!j) out.push({ fuerte: 'Todavía no jugó contra ' + m.texto + '.', resto: '' });
      else out.push({ fuerte: 'Contra ' + m.texto + ' va ' + m.g + '-' + m.p + '.',
        resto: j >= U.MIN_CRUCES_MEJORES && m.g / j >= 0.5 ? 'Les compite a los mejores.' : '' });
    }
    return out;
  }

  /**
   * Quién le falta al rival, en una línea. `lista`: [{ nombre, min, pj,
   * pjEquipo }] con los minutos por partido que juega cada uno (null si no
   * están). Solo describe. Sin bajas no dice nada: que nadie las haya cargado
   * no prueba que no falte nadie.
   *
   * Quien promedia menos de lo que pide el Simulador para entrar a la rotación
   * no se nombra. Con alguno que jugó pocos partidos no se da total: sus
   * minutos son de los días que jugó, no lo que el equipo perdió en el torneo
   * (la probabilidad ya lo descuenta con `pj/pjEquipo`).
   */
  function lineaBajas(lista) {
    const piso = f4().BAJAS.MIN_JUGADOR;
    const l = (lista || []).filter(x => !(esNum(x.min) && x.min < piso)).map(x => ({
      nombre: x.nombre, min: esNum(x.min) ? Math.round(x.min) : null,
      jugo: (esNum(x.pj) && x.pjEquipo > 0 && x.pj < U.BAJA_PJ_MINIMO * x.pjEquipo) ? 'jugó ' + x.pj + ' de ' + x.pjEquipo : '',
    })).sort((a, b) => (b.min === null ? -1 : b.min) - (a.min === null ? -1 : a.min));
    if (!l.length) return null;
    const conTotal = l.every(x => x.min !== null && !x.jugo);
    /* La unidad va en el total; sin total, en el primero que tiene número. */
    let unidad = !conTotal;
    const decir = (x) => {
      if (x.jugo) return x.nombre + ' (' + (x.min === null ? '' : x.min + ' min, ') + x.jugo + ')';
      if (x.min === null) return x.nombre;
      const n = x.nombre + ' (' + (unidad || l.length === 1 ? x.min + ' min por partido' : x.min) + ')';
      unidad = false;
      return n;
    };
    if (l.length === 1) return { fuerte: 'Le falta:', resto: decir(l[0]) + '.' };
    const ve = l.slice(0, 3).map(decir);
    if (l.length > 3) ve.push((l.length - 3) + ' más');
    const total = conTotal ? l.reduce((a, x) => a + x.min, 0) : 0;
    return { fuerte: 'Le faltan:', resto: unir(ve) + (conTotal ? ': sumaban ' + total + ' minutos por partido' : '') + '.' };
  }

  /* ===================== LOS «?» ===================== */

  const AYUDA = {
    dificultad: { t: 'Dificultad', d: 'Qué tan bravo es ese partido para un equipo cualquiera de la liga: pesa el nivel del rival y dónde se juega. La barra más larga es el partido más duro; no mira tus bajas.' },
    ganar: { t: 'Ganar', d: 'De cada 100 veces que se jugara, cuántas ganarías. Lo estima el Simulador con los dos equipos y las bajas cargadas: es una estimación, no un resultado.' },
    esperable: { t: 'Lo esperable', d: 'El número grande es el récord que más se repite al sumar los partidos. El «entre» marca el rango donde cae 3 de cada 4 veces o más.' },
    directo: { t: 'Rival directo', d: 'Está a un partido o menos tuyo en la tabla: ese resultado te mueve a vos y a él. Se marca desde los ' + U.MIN_PARTIDOS + ' partidos jugados.' },
    exigente: { t: 'El más exigente', d: 'El de mayor dificultad de esta lista. Sirve para saber cuál pide más preparación; no dice que esté perdido.' },
    tramo: { t: 'Tramo', d: 'Tus próximos partidos contra los próximos de los demás equipos: difícil, intermedio o accesible.' },
    calendario: { t: 'Dificultad del calendario', d: 'Tus partidos comparados con jugar una vez contra cada rival en cada cancha: así el mejor no queda favorecido por no enfrentarse a sí mismo. 1.º es el calendario más difícil.' },
    nivel: { t: 'Nivel', d: 'Por cuántos puntos gana o pierde un equipo según contra quién jugó: la tabla cuenta victorias, esto mide cómo juega. Por eso puede no coincidir con el puesto en NET RTNG de la cabecera.' },
    mejores: { t: 'Contra los mejores', d: 'El récord contra el tercio de arriba por nivel, sin contarse a sí mismo. Con pocos cruces es apenas un indicio.' },
    jugado: { t: 'Jugado y pendiente', d: 'Cada punto es un equipo y el escudo marca dónde está. Lo que queda es lo publicado de esta fase, sin suspendidos ni fechas mal cargadas.' },
    tablaNivel: { t: 'Tabla contra Nivel', d: 'Avisa cuando su puesto en la tabla y en nivel difieren bastante (3 puestos en una liga de 17). Es un indicio: después ganaron apenas más, o apenas menos, que otros con su mismo récord.' },
    tuvo: { t: 'Calendario que tuvo', d: 'Qué tan difíciles fueron sus partidos contra jugar una vez con cada rival en cada cancha. Un récord bueno con calendario accesible se lee distinto.' },
    forma: { t: 'Forma', d: 'Puntos por partido por encima o por debajo de lo que se esperaba en sus últimos 4. Cuenta cómo llega; no cambia el pronóstico.' },
    neutral: { t: 'Cancha neutral', d: 'La comparación de nivel sin ventaja para nadie y sin contar bajas. La otra cifra suma la localía y, cuando se pueden calcular, las bajas cargadas.' },
    bajas: { t: 'Bajas cargadas', d: 'Jugadores del rival marcados como suspendidos o dados de baja, con los minutos que jugaban por partido. Depende de lo que se cargó en la campana.' },
    provisorio: { t: 'Provisorio', d: 'Con menos de ' + U.MIN_PARTIDOS + ' partidos jugados el nivel todavía se mueve mucho. Tenelo en cuenta, no lo des por hecho.' },
  };

  /* Los mismos «?» cuando se mira un equipo que no es el del club. */
  const AYUDA_AJENO = {
    dificultad: { t: 'Dificultad', d: 'Qué tan bravo es ese partido para un equipo cualquiera de la liga: pesa el nivel del rival y dónde se juega. La barra más larga es el partido más duro; no mira las bajas.' },
    ganar: { t: 'Ganar', d: 'De cada 100 veces que se jugara, cuántas ganaría. Lo estima el Simulador con los dos equipos y las bajas cargadas: es una estimación, no un resultado.' },
    directo: { t: 'Rival directo', d: 'Está a un partido o menos en la tabla: ese resultado los mueve a los dos. Se marca desde los ' + U.MIN_PARTIDOS + ' partidos jugados.' },
    tramo: { t: 'Tramo', d: 'Sus próximos partidos contra los próximos de los demás equipos: difícil, intermedio o accesible.' },
    calendario: { t: 'Dificultad del calendario', d: 'Sus partidos comparados con jugar una vez contra cada rival en cada cancha: así el mejor no queda favorecido por no enfrentarse a sí mismo. 1.º es el calendario más difícil.' },
  };
  const ayudaDe = (k, ajeno) => (ajeno && AYUDA_AJENO[k]) || AYUDA[k];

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
    let base = cache.get(idx);
    if (base === undefined) {
      base = null;
      try {
        const F = f4();
        const modelo = F.modeloDe(idx);
        const niv = nivel(modelo);
        if (niv) base = { modelo: modelo, niv: niv, juegos: F.extraerJuegos(idx) };
      } catch (e) {
        if (typeof console !== 'undefined') console.warn('[nivel]', e);
      }
      cache.set(idx, base);
    }
    if (!base) return null;
    /* Los PJ salen de la tabla en cada llamada: lo cargado a mano cambia sin
       cambiar el índice. */
    const pj = new Map((tabla(idx) || []).map(f => [f.clave, f.pg + f.pp]));
    const jugado = calendarioJugado(base.juegos, base.modelo, base.niv, pj);
    return { modelo: base.modelo, niv: base.niv, juegos: base.juegos, jugado: jugado, sos: ranking(jugado, base.niv.n) };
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
    U, nivel, dificultad, basePropia, tercio, NOMBRE_TERCIO, extremo, ranking, calendarioJugado, calendarioPendiente,
    minimoPendientes, rankingPendiente, tramo, umbralPuestos,
    contraMejores, distancia, fraseOrden, conclusionProximos, conclusionCalendario, conclusionRival,
    paraPrepararlo, lineaBajas, AYUDA, ayudaDe, escaleraHtml, de, tabla,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_NIVEL;
