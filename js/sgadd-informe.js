/* =====================================================================
   SGADD · Informe del equipo (PDF) · exportación MODULAR

   Usa window.print() + @media print en vez de html2pdf/jsPDF. Razón: los
   canvas de Chart.js no se rasterizan bien con esas librerías, los cortes
   de página quedan en el medio de las tablas y los colores del tema oscuro
   salen mal. El navegador ya tiene un motor de PDF que resuelve todo eso;
   solo hay que decirle qué ocultar y dónde puede cortar.

   Flujo:
     1. Botón en el header de Equipos
     2. Modal: árbol de cards y sub-cards + atajos por bloque + rival opcional
     3. Se renderizan los tabs elegidos en un contenedor oculto y se PODA
        lo destildado (lo que el play-by-play monta después, también)
     4. body.modo-impresion → el CSS de print hace el resto
     5. window.print() → el usuario elige "Guardar como PDF"
     6. Se limpia todo al volver

   ---------------------------------------------------------------------
   LA LISTA DE CARDS SALE DEL CÓDIGO DE LA VISTA, NO DE MEMORIA
   (2026-10-19, el mismo modelo que la ficha del jugador · punto 129)

   Cada bloque de las pestañas del equipo lleva
   `data-subcard` con la forma equipo.PESTAÑA.ID en su render real
   (sgadd-equipos.js; Quintetos y Mapa de tiro en sgadd-pbp.js; la ficha
   general acá abajo). `estructura()` declara esos ids con sus nombres y
   test-equipo-pdf.js exige que las marcas del fuente y la estructura
   coincidan en los dos sentidos. El prefijo `equipo.` las separa de las
   de la ficha del jugador, que viven en los mismos archivos.

   Los bloques NO se reescriben: se pide el mismo `equiposTab()` que pinta
   la pantalla y se poda con `SGADD_FICHA.podarHtml` / `podarDom` (una sola
   poda para las dos exportaciones). Se quita el nodo —no se esconde—, así
   que lo destildado no deja un hueco en la hoja.
   ===================================================================== */

const SGADD_INFORME = (function () {
  'use strict';

  const esc = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.esc ? SGADD_UI.esc(v)
    : String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));

  /* ---------------------------------------------------------------------
     LA ESTRUCTURA · secciones y sus sub-cards
     --------------------------------------------------------------------- */
  const preguntaDe = (tab, box) => {
    /* Las de box score (punto 196) traen su pregunta: la de la capa habla de la cancha. */
    if (box && typeof EQUIPOS_TABS_BOX !== 'undefined' && EQUIPOS_TABS_BOX[tab]) return EQUIPOS_TABS_BOX[tab].pregunta;
    const t = (typeof EQUIPOS_TABS !== 'undefined' ? EQUIPOS_TABS : []).find(x => x.id === tab);
    return t ? t.pregunta : '';
  };

  /**
   * Las cards y sub-cards del informe, en el orden del PDF. PURA.
   * `tab` mapea al id de EQUIPOS_TABS; `virtual` son bloques que no son un
   * tab entero (la ficha general, el insight). Las de play-by-play llevan
   * `pbp: true`: solo existen con la capa de laboratorio. Una sub-card con
   * `pre: false` arranca destildada.
   */
  function estructura() {
    const sec = (id, label, extra) => Object.assign({ id: id, label: label, tab: null, pre: false, subs: [] }, extra,
      { pregunta: extra && extra.tab ? preguntaDe(extra.tab, extra.box) : '' });
    const sub = (id, label, extra) => Object.assign({ id: id, label: label }, extra);
    /* El orden es el de las pestañas en pantalla (EQUIPOS_TABS), con la ficha
       general y el insight de portada. */
    return [
      sec('ficha', 'Ficha general y arquetipo', { virtual: 'ficha', pre: true, subs: [
        sub('equipo.ficha.arquetipo', 'Arquetipo · su identidad en una frase'),
        sub('equipo.ficha.kpis', 'Indicadores · NET, ORTG, DRTG y eFG%'),
      ] }),
      sec('insight', 'Insight clave · patrón de victorias', { virtual: 'insight', pre: true }),
      sec('resumen', 'Resumen', { tab: 'resumen', subs: [
        sub('equipo.resumen.forma', 'Cómo viene'),
        sub('equipo.resumen.proximos', 'Próximos partidos'),
        sub('equipo.resumen.descanso', 'Descanso'),
        sub('equipo.resumen.sostener', 'Qué sostener y qué ajustar'),
        sub('equipo.resumen.tiro', 'De dónde salen los puntos'),
        sub('equipo.resumen.aciertos', 'Aciertos y errores'),
        sub('equipo.resumen.plantel', 'Plantel'),
        sub('equipo.resumen.calendario', 'Calendario de liga'),
        sub('equipo.resumen.cruce', 'El próximo cruce'),
      ] }),
      sec('general', 'General · cómo viene', { tab: 'general', subs: [
        sub('equipo.general.kpis', 'Indicadores · AST-PP, PePP%, RO% y PACE'),
        sub('equipo.general.ranking', 'Métricas clave contra la liga'),
        sub('equipo.general.evolucion', 'Evolución · puntos a favor y en contra'),
        sub('equipo.general.termometro', 'Evolución de forma · rendimiento vs. pronóstico'),
        sub('equipo.general.ultimos5', 'Últimos 5 partidos'),
        sub('equipo.general.distribucion', 'Distribución de las jugadas'),
      ] }),
      sec('ofensiva', 'Ofensiva', { tab: 'ofensiva', subs: [
        sub('equipo.ofensiva.kpis', 'Indicadores · PPP, TS%, PT3% y TC%'),
        sub('equipo.ofensiva.lanzamientos', 'Distribución de lanzamientos'),
        sub('equipo.ofensiva.ppt', 'Efectividad por zona · PPP'),
        sub('equipo.ofensiva.convertidos-equipo', 'Convertidos contra errados · equipo'),
        sub('equipo.ofensiva.convertidos-liga', 'Convertidos contra errados · liga'),
        sub('equipo.ofensiva.tablas-eficiencia', 'Tabla de eficiencia'),
        sub('equipo.ofensiva.tablas-tiro', 'Tabla de tiro'),
      ] }),
      sec('defensiva', 'Defensiva', { tab: 'defensiva', subs: [
        sub('equipo.defensiva.kpis', 'Indicadores · DRTG, PTS en contra, RD% y PR'),
        sub('equipo.defensiva.perdidas', 'Pérdidas · propias y provocadas'),
        sub('equipo.defensiva.rebotes', 'Rebotes contra la liga'),
        sub('equipo.defensiva.tablas-factores', 'Tabla de factores defensivos'),
        sub('equipo.defensiva.tablas-rebote', 'Tabla de rebote'),
      ] }),
      sec('4factores', '4 Factores', { tab: '4factores', pre: true, subs: [
        sub('equipo.4factores.radar-of', 'Perfil ofensivo · radar'),
        sub('equipo.4factores.radar-def', 'Perfil defensivo · radar'),
        sub('equipo.4factores.tablas-of', 'Tabla de factores ofensivos'),
        sub('equipo.4factores.tablas-def', 'Tabla de factores defensivos'),
      ] }),
      sec('condicion', 'Local / Visitante', { tab: 'condicion', pre: true, subs: [
        sub('equipo.condicion.record', 'Récord de local y de visitante'),
        sub('equipo.condicion.radar', 'Radar local contra visitante'),
        sub('equipo.condicion.tabla', 'Tabla de factores por condición'),
        sub('equipo.condicion.desvio-condicion', 'Desvío contra lo proyectado · local y visitante'),
        sub('equipo.condicion.desvio-calendario', 'Calendario reciente'),
      ] }),
      sec('personalidad', '8 ejes de personalidad', { tab: 'personalidad', pre: true, subs: [
        sub('equipo.personalidad.identidad', 'Identidad de juego'),
        sub('equipo.personalidad.rasgos', 'Rasgos definitorios'),
        sub('equipo.personalidad.radar', 'Perfil completo · radar de los 8 ejes'),
        sub('equipo.personalidad.ataque', 'Cómo ataca'),
        sub('equipo.personalidad.defensa', 'Cómo defiende'),
        sub('equipo.personalidad.armas', 'Dónde gana y dónde pierde · armas y grietas'),
        /* El insight ya abre el informe (sección de arriba): acá arranca
           destildado para no imprimirlo dos veces. */
        sub('equipo.personalidad.insight', 'Insight al pie de la pestaña', { pre: false }),
      ] }),
      sec('plantel', 'Plantel y minutaje', { tab: 'plantel', pre: true, subs: [
        sub('equipo.plantel.minutos', 'Minutos partido a partido'),
        sub('equipo.plantel.scatter', 'Uso contra eficiencia · gráfico'),
        sub('equipo.plantel.tabla', 'Tabla del plantel'),
      ] }),
      sec('partidos', 'Partidos y racha', { tab: 'partidos', subs: [
        sub('equipo.partidos.tabla', 'Tabla de partidos'),
      ] }),
      sec('pbp', 'Quintetos y rotación', { tab: 'pbp', pbp: true, subs: [
        sub('equipo.pbp.clave-inicial-cierre', 'Quinteto inicial y de cierre'),
        sub('equipo.pbp.clave-ultimos5', 'Últimos 5 partidos · inicial contra cierre'),
        sub('equipo.pbp.quintetos-destacados', 'Mejor y más usado'),
        sub('equipo.pbp.quintetos-todas', 'Todas las unidades'),
        sub('equipo.pbp.rotaciones', 'Rotaciones · minuto a minuto'),
        sub('equipo.pbp.cuartos-tabla', 'Cuartos'),
        sub('equipo.pbp.cuartos-momentum', 'Momentum y mayores parciales'),
        sub('equipo.pbp.clutch', 'Clutch · quién decide los finales'),
        sub('equipo.pbp.tactico-fuga', 'Motor táctico · puntos de fuga'),
        sub('equipo.pbp.tactico-combinaciones', 'Motor táctico · combinaciones que rinden'),
        sub('equipo.pbp.lideres', 'Líderes del último partido'),
        sub('equipo.pbp.tabla-posiciones', 'Tabla de posiciones del sitio'),
      ] }),
      sec('pbp-tiro', 'Mapa de tiro y reloj por franja', { tab: 'pbp-tiro', pbp: true, subs: [
        sub('equipo.tiro.mapa-zonas', 'Mapa de tiro y tabla de zonas'),
        sub('equipo.tiro.mapa-diagnostico', 'Diagnóstico de zonas'),
        sub('equipo.tiro.reloj-perfil', 'Reloj de posesión · perfil'),
        sub('equipo.tiro.reloj-barras', 'Reloj · barras a favor y en contra'),
        sub('equipo.tiro.reloj-tablas', 'Reloj · tablas por franja'),
        sub('equipo.tiro.reloj-origen', 'Reloj · cómo nace la posesión'),
        sub('equipo.tiro.reloj-temprana', 'Mapa de la franja 0-7 segundos'),
        sub('equipo.tiro.reloj-media', 'Mapa de la franja 8-17 segundos'),
        sub('equipo.tiro.reloj-tardia', 'Mapa de la franja 18-24 segundos'),
        sub('equipo.tiro.reloj-insight', 'Reloj · insight'),
        sub('equipo.tiro.reloj-armas', 'Reloj · armas y grietas'),
        sub('equipo.tiro.reloj-recomendaciones', 'Reloj · recomendaciones'),
        sub('equipo.tiro.tendencias-alto', 'Tendencias · puntos altos'),
        sub('equipo.tiro.tendencias-fuga', 'Tendencias · puntos de fuga'),
        sub('equipo.tiro.tendencias-top', 'Tendencias · top 3 por zona y franja'),
      ] }),
      /* Sin la capa, esta ocupa el lugar de Mapa de tiro (punto 196). */
      sec('tiro', 'Tiro', { tab: 'pbp-tiro', box: true, subs: [
        sub('equipo.box.tiro-concedido', 'Lo nuestro contra lo que nos tiran'),
        sub('equipo.box.tiradores', 'Quién tira y cuánto rinde'),
      ] }),
      sec('diagnostico', 'Diagnóstico para el cuerpo técnico', { tab: 'diagnostico', pre: true, subs: [
        sub('equipo.diagnostico.encabezado', 'Encabezado y filosofía'),
        sub('equipo.diagnostico.sostener', 'Qué sostener'),
        sub('equipo.diagnostico.ajustes', 'Qué ajustar'),
        sub('equipo.diagnostico.quiebre', 'Puntos de quiebre'),
        sub('equipo.diagnostico.dimensiones', 'Las cuatro dimensiones'),
        sub('equipo.diagnostico.proyeccion', 'Proyección de umbrales de mejora'),
        /* La más larga y la menos accionable: se pide a propósito. */
        sub('equipo.diagnostico.matriz', 'Matriz de trade-offs', { pre: false }),
        sub('equipo.diagnostico.momentos', 'Micro-momentos del play-by-play', { pbp: true }),
        sub('equipo.diagnostico.tipos', 'Tipos de posesión', { pbp: true }),
        sub('equipo.diagnostico.prescripciones', 'Prescripciones desde el mapa y el reloj', { pbp: true }),
      ] }),
    ];
  }

  /** Lo que ESTA categoría puede imprimir: con la capa, sin las de box score;
      sin ella, ni las del play-by-play ni sus sub-cards. Sin filas muertas. */
  function estructuraVisible(est) {
    const conCapa = hayPbp();
    return (est || estructura()).filter(x => (conCapa ? !x.box : !x.pbp))
      .map(x => (conCapa ? x : Object.assign({}, x, { subs: x.subs.filter(y => !y.pbp) })));
  }

  /* ---------------------------------------------------------------------
     LA SELECCIÓN · { secciones, subs }. Se recuerda entre aperturas.
     --------------------------------------------------------------------- */
  /* La sección con sub-cards está tildada si tiene alguna tildada: así la
     casilla de tres estados del modal nunca miente. */
  const conSeccion = (s, x, incluida) => {
    s.secciones[x.id] = x.subs.length ? x.subs.some(y => s.subs[y.id]) : !!incluida;
  };
  function seleccionPorDefecto(est) {
    const s = { secciones: {}, subs: {} };
    (est || estructura()).forEach((x) => {
      x.subs.forEach((y) => { s.subs[y.id] = !!x.pre && y.pre !== false; });
      conSeccion(s, x, x.pre);
    });
    return s;
  }

  /**
   * Los atajos por bloque. PUROS: devuelven una selección entera.
   *   completo    · todo (menos el insight repetido de Personalidad)
   *   tiro        · Ofensiva y Mapa de tiro con su reloj
   *   quintetos   · Quintetos y rotación, y el plantel con su minutaje
   *   diagnostico · solo el diagnóstico, entero
   *   resumen     · solo los ocho bloques del Resumen
   */
  const ATAJOS = [
    { id: 'completo', label: 'Informe completo', secciones: null },
    { id: 'tiro', label: 'Solo Tiro / Mapa', secciones: ['ofensiva', 'pbp-tiro'] },
    { id: 'quintetos', label: 'Solo Quintetos / Rotación', secciones: ['pbp', 'plantel'] },
    { id: 'diagnostico', label: 'Diagnóstico', secciones: ['diagnostico'] },
    { id: 'resumen', label: 'Resumen', secciones: ['resumen'] },
  ];
  /* Sin la capa, los dos atajos por bloque apuntan a lo que hay. */
  const ATAJOS_BOX = {
    tiro: { id: 'tiro', label: 'Solo Tiro', secciones: ['ofensiva', 'tiro'] },
    quintetos: { id: 'quintetos', label: 'Solo Plantel', secciones: ['plantel'] },
  };
  const atajosVisibles = () => (hayPbp() ? ATAJOS : ATAJOS.map(a => ATAJOS_BOX[a.id] || a));
  function seleccionAtajo(id, est) {
    const e = est || estructura();
    /* Con las secciones de box score a la vista manda su juego de atajos. */
    const box = e.some(x => x.box) && !e.some(x => x.pbp);
    const a = (box && ATAJOS_BOX[id]) || ATAJOS.find(x => x.id === id);
    if (!a) return seleccionPorDefecto(e);
    const s = { secciones: {}, subs: {} };
    e.forEach((x) => {
      const va = !a.secciones || a.secciones.indexOf(x.id) !== -1;
      x.subs.forEach((y) => { s.subs[y.id] = va && (!!a.secciones || y.id !== 'equipo.personalidad.insight'); });
      conSeccion(s, x, va);
    });
    return s;
  }

  let seleccion = null;
  function elegidas() {
    if (!seleccion) seleccion = seleccionPorDefecto();
    return seleccion;
  }

  /** Las sub-cards activas: tildadas y de una sección tildada. PURA. */
  function activos(sel, est) {
    const out = {};
    (est || estructura()).forEach((x) => {
      x.subs.forEach((y) => { out[y.id] = !!(sel.secciones[x.id] && sel.subs[y.id]); });
    });
    return out;
  }
  /** ¿La sección entra? Tildada y con algo adentro. PURA. */
  function seccionEntra(x, sel) {
    if (!sel.secciones[x.id]) return false;
    return !x.subs.length || x.subs.some(y => sel.subs[y.id]);
  }

  /* La poda es UNA para las dos exportaciones: vive en sgadd-ficha.js. */
  const podarHtml = (html, act) => (typeof SGADD_FICHA !== 'undefined' && SGADD_FICHA.podarHtml ? SGADD_FICHA.podarHtml(html, act) : html);
  const podarDom = (raiz, act) => { if (typeof SGADD_FICHA !== 'undefined' && SGADD_FICHA.podarDom) SGADD_FICHA.podarDom(raiz, act); };

  /** ¿La sección tiene con qué llenarse para este equipo? */
  function disponible(idx, e, x) {
    if (!x.tab) return true;
    return typeof equiposTabDisponible === 'function' ? !!equiposTabDisponible(idx, e, x.tab) : true;
  }

  /* ---------------------------------------------------------------------
     MODAL
     --------------------------------------------------------------------- */
  function equipoActual() {
    /* El informe es el de la pantalla: con una muestra activa, el recorte. */
    const idx = typeof SGADD_APP !== 'undefined'
      ? (typeof SGADD_APP.idxVista === 'function' ? SGADD_APP.idxVista() : SGADD_APP.estado.idx) : null;
    const e = (idx && typeof EQUIPOS !== 'undefined' && EQUIPOS.equipo) ? idx.get(EQUIPOS.equipo.replace(/-/g, ' ')) : null;
    return idx && e ? { idx: idx, e: e } : null;
  }

  /* ---------------------------------------------------------------------
     EL ÁRBOL · sección con casilla de tres estados, plegada con «3 de 6»
     --------------------------------------------------------------------- */
  const TECHO_SONDA = 12000;
  const MOTIVO_SIN_PBP = 'sin la capa de play-by-play';
  const MOTIVO_SIN_DATOS = 'sin datos de este equipo';
  const hayPbp = () => typeof SGADD_PBP !== 'undefined' && !!SGADD_PBP.activa && !!SGADD_PBP.activa();

  /** El HTML del árbol. `motivos` = { id de sección o sub-card: por qué no se puede }. PURA. */
  function arbolInforme(sel, est, motivos) {
    const m = motivos || {};
    const marca = (on) => (on ? ' checked' : '');
    const porQue = (id) => `<span class="inf-motivo" data-motivo="${esc(id)}">${m[id] ? esc(m[id]) : ''}</span>`;
    return est.map((x) => {
      const subs = x.subs.map((y) => `<label class="inf-sub">
          <input type="checkbox" data-sub="${esc(y.id)}" data-de="${esc(x.id)}" onchange="SGADD_INFORME.tocar(this)"${marca(sel.subs[y.id] && !m[y.id] && !m[x.id])}${m[y.id] || m[x.id] ? ' disabled' : ''}>
          <span>${esc(y.label)}</span>${porQue(y.id)}</label>`).join('');
      return `<div class="inf-sec" data-inf-sec="${esc(x.id)}">
        <div class="inf-fila">
          <label class="inf-titulo">
            <input type="checkbox" data-sec="${esc(x.id)}" onchange="SGADD_INFORME.tocar(this)"${marca(sel.secciones[x.id] && !m[x.id])}${m[x.id] ? ' disabled' : ''}>
            <span>${esc(x.label)}</span>${porQue(x.id)}</label>
          ${x.subs.length ? `<button type="button" class="inf-abrir" aria-expanded="false" onclick="SGADD_INFORME.plegar(this)"
              aria-label="Abrir ${esc(x.label)}"><span data-cuenta></span> <span aria-hidden="true">▸</span></button>` : ''}
        </div>
        ${x.subs.length ? `<div class="inf-hijos" hidden>${subs}</div>` : ''}
      </div>`;
    }).join('');
  }

  /** Cuántas cards van (el insight, que no tiene sub-cards, cuenta como una). */
  const cuantas = (raiz) => Array.from(raiz.querySelectorAll('.inf-sec')).reduce((n, sec) => {
    const subs = sec.querySelectorAll('input[data-sub]');
    if (subs.length) return n + Array.from(subs).filter(i => i.checked && !i.disabled).length;
    const s = sec.querySelector('input[data-sec]');
    return n + (s && s.checked && !s.disabled ? 1 : 0);
  }, 0);

  /** Pone al día las casillas de sección, los «3 de 6», el total y el botón. */
  function sincronizarArbol(m) {
    if (!m) return;
    m.querySelectorAll('.inf-sec').forEach((sec) => {
      const todo = sec.querySelector('input[data-sec]');
      const subs = Array.from(sec.querySelectorAll('input[data-sub]'));
      if (!subs.length) return;
      const vivas = subs.filter(i => !i.disabled);
      const van = vivas.filter(i => i.checked).length;
      todo.disabled = !vivas.length;
      todo.checked = van > 0 && van === vivas.length;
      todo.indeterminate = van > 0 && van < vivas.length;
      const c = sec.querySelector('[data-cuenta]');
      if (c) c.textContent = van + ' de ' + vivas.length;
    });
    const n = cuantas(m);
    const linea = m.querySelector('[data-inf-total]');
    if (linea) linea.textContent = n ? n + (n === 1 ? ' card elegida.' : ' cards elegidas.') : 'Elegí al menos una card.';
    const b = m.querySelector('[data-inf-generar]');
    if (!b) return;
    /* Mientras la sonda arma todo, todavía no se sabe qué está vacío. */
    const preparando = !!(m.dataset && m.dataset.preparando);
    b.disabled = !n || preparando;
    b.textContent = preparando ? 'Preparando…' : 'Generar';
  }

  function tocar(input) {
    const m = document.getElementById('modalInforme');
    if (!m || !input) return;
    const id = input.getAttribute('data-sec');
    if (id) m.querySelectorAll('input[data-de="' + id + '"]').forEach((i) => { if (!i.disabled) i.checked = input.checked; });
    sincronizarArbol(m);
  }

  function plegar(boton) {
    const hijos = boton.closest('.inf-sec').querySelector('.inf-hijos');
    hijos.hidden = !hijos.hidden;
    boton.setAttribute('aria-expanded', String(!hijos.hidden));
  }

  /* ---------------------------------------------------------------------
     QUÉ TIENE CONTENIDO · se arma el informe ENTERO fuera de la vista y se
     mira qué marcas salieron: nunca un tilde que no imprime nada, sin
     duplicar en el modal las condiciones de cada card.
     --------------------------------------------------------------------- */
  const sinDatos = (nodo) => !String(nodo.textContent || '').trim() && !nodo.querySelector('canvas,svg,img')
    || (!!nodo.querySelector('[data-pbp-vacio]') && !nodo.querySelector('table,svg,canvas,li'))
    || (!!nodo.querySelector('[data-box-vacio]') && !nodo.querySelector('table,li,.rend-ficha'));

  /** Los ids que NO salen. PURA sobre un DOM. */
  function vaciosDe(raiz, est) {
    const hay = {};
    raiz.querySelectorAll('[data-subcard]').forEach((n) => { if (!sinDatos(n)) hay[n.getAttribute('data-subcard')] = true; });
    const out = {};
    est.forEach((x) => x.subs.forEach((y) => { if (!hay[y.id]) out[y.id] = MOTIVO_SIN_DATOS; }));
    return out;
  }

  const conTecho = (promesa, ms) => Promise.race([Promise.resolve(promesa).catch(() => null), new Promise(r => setTimeout(r, ms))]);
  /** Lo que el Resumen pide aparte (fixture, On/Off) y el play-by-play que se monta después. */
  const resumenListo = (idx, e) => (typeof SGADD_RESUMENUI !== 'undefined' && SGADD_RESUMENUI.listo
    ? conTecho(SGADD_RESUMENUI.listo(idx, e), 5000) : Promise.resolve());
  const montar = (nodo) => (typeof SGADD_PBP !== 'undefined' ? conTecho(SGADD_PBP.montarPendientes(nodo), 5000) : Promise.resolve());

  function sondear(ctx) {
    const est = estructuraVisible();
    return resumenListo(ctx.idx, ctx.e).then(() => {
      const sonda = document.createElement('div');
      sonda.id = 'informeSonda';
      sonda.hidden = true;
      sonda.setAttribute('aria-hidden', 'true');
      /* Con todo tildado. El prefijo de canvas es propio: nada se dibuja. */
      const todo = seleccionAtajo('completo', est);
      todo.subs['equipo.personalidad.insight'] = true;
      sonda.innerHTML = armar(ctx.idx, ctx.e, '', todo).replace(/(\sid=")inf-/g, '$1sonda-');
      document.body.appendChild(sonda);
      return montar(sonda).then(() => {
        const v = vaciosDe(sonda, est);
        sonda.remove();
        return v;
      });
    });
  }

  const MOTIVO_SIN_PATRON = 'sin patrón: faltan victorias o derrotas para comparar';
  const hayPatron = (p) => !!(p && p.insight && p.insight.suficiente);

  /** Los motivos que se saben sin armar nada: capa apagada, pestaña sin datos. */
  function motivosBase(ctx, est) {
    const m = {};
    if (ctx && typeof SGADD_PERSONALIDAD !== 'undefined' && !hayPatron(SGADD_PERSONALIDAD.perfil(ctx.idx, ctx.e))) {
      m.insight = m['equipo.personalidad.insight'] = MOTIVO_SIN_PATRON;
    }
    est.forEach((x) => {
      if (x.pbp && !hayPbp()) m[x.id] = MOTIVO_SIN_PBP;
      else if (ctx && !m[x.id] && !disponible(ctx.idx, ctx.e, x)) m[x.id] = x.pbp ? MOTIVO_SIN_PBP : 'sin datos suficientes';
      x.subs.forEach((y) => { if (y.pbp && !hayPbp()) m[y.id] = MOTIVO_SIN_PBP; });
    });
    return m;
  }

  /** Deshabilita en el modal abierto lo que la sonda encontró vacío. */
  function aplicarVacios(m, vacios) {
    Object.keys(vacios).forEach((id) => {
      const i = m.querySelector('input[data-sub="' + id + '"]');
      if (!i || i.disabled) return;
      i.disabled = true;
      i.checked = false;
      const s = m.querySelector('[data-motivo="' + id + '"]');
      if (s) s.textContent = vacios[id];
    });
    sincronizarArbol(m);
  }

  function abrir() {
    const ctx = equipoActual();
    /* Mismo guard redundante que la ficha del jugador, por el mismo
       motivo: el PDF sale del panel. */
    const eq = ctx && ctx.e;
    if (eq && !SGADD_AUTH.puedeVerEquipo(eq.clave)) return;
    const est = estructuraVisible();
    const arbol = arbolInforme(elegidas(), est, motivosBase(ctx, est));
    const atajos = atajosVisibles().map(a => `<button type="button" class="inf-atajo" onclick="SGADD_INFORME.atajo('${a.id}')">${esc(a.label)}</button>`).join('');

    const cont = document.createElement('div');
    cont.id = 'modalInforme';
    cont.className = 'fixed inset-0 z-50 flex items-center justify-center p-4';
    cont.innerHTML = `
      <div class="absolute inset-0 bg-black/70" onclick="SGADD_INFORME.cerrar()"></div>
      <div class="relative card rounded-xl border border-hairline w-full max-w-lg inf-modal" role="dialog" aria-modal="true" aria-label="Generar informe PDF">
        <div class="inf-cuerpo">
          <h3 class="font-display uppercase tracking-wide text-base mb-1" style="color:#fff">Generar informe PDF</h3>
          <p class="text-[11px] dato-sec mb-4">Elegí las cards y después «Guardar como PDF».</p>

          <label class="block text-[11px] uppercase tracking-wider text-muted font-display mb-1">Rival (opcional)</label>
          <input id="informeRival" type="text" placeholder="Ej: Atenas 'A'"
                 class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm mb-4
                        focus:border-accent outline-none" style="color:#fff">

          <p class="text-[11px] uppercase tracking-wider text-muted font-display mb-1">Atajos</p>
          <div class="flex flex-wrap gap-2 mb-3" data-informe-atajos="1">${atajos}</div>

          <div class="flex items-center justify-between gap-2 mb-1">
            <p class="text-[11px] uppercase tracking-wider text-muted font-display">Cards y sub-cards</p>
            <span class="flex gap-2">
              <button type="button" class="inf-atajo" onclick="SGADD_INFORME.marcarTodas()">Todo</button>
              <button type="button" class="inf-atajo" onclick="SGADD_INFORME.nada()">Nada</button>
            </span>
          </div>
          <div data-informe-arbol="1">${arbol}</div>
        </div>

        <div class="modal-acciones inf-pie">
          <p class="text-[11px] dato-sec" data-inf-total aria-live="polite"></p>
          <button onclick="SGADD_INFORME.cerrar()"
            class="text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-4 py-2
                   hover:bg-surface2 transition-all duration-200" style="color:#fff">Cancelar</button>
          <button onclick="SGADD_INFORME.generar()" data-inf-generar
            class="text-xs font-semibold uppercase tracking-wider bg-accent text-base rounded px-4 py-2
                   hover:bg-accentdeep transition-all duration-200">Generar</button>
        </div>
      </div>`;
    document.body.appendChild(cont);
    if (ctx) cont.dataset.preparando = '1';
    sincronizarArbol(cont);
    const inp = document.getElementById('informeRival');
    if (inp) inp.focus();
    document.addEventListener('keydown', escapar);
    if (!ctx) return;
    const sonda = sondear(ctx).then((v) => { if (cont.isConnected) aplicarVacios(cont, v); },
      (err) => console.error('[informe]', err));
    /* Con techo: si la sonda tarda más, se deja generar y lo que salga vacío
       se quita al armar (`imprimir`). */
    conTecho(sonda, TECHO_SONDA).then(() => {
      delete cont.dataset.preparando;
      if (cont.isConnected) sincronizarArbol(cont);
    });
  }

  function escapar(e) { if (e.key === 'Escape') cerrar(); }

  function cerrar() {
    const m = document.getElementById('modalInforme');
    if (m) m.remove();
    document.removeEventListener('keydown', escapar);
  }

  /** Un atajo vuelca su selección en el árbol del modal (lo deshabilitado no se toca). */
  function volcar(s) {
    const m = document.getElementById('modalInforme');
    if (!m) return;
    m.querySelectorAll('input[data-sub]').forEach((i) => { if (!i.disabled) i.checked = !!s.subs[i.dataset.sub]; });
    m.querySelectorAll('.inf-sec').forEach((sec) => {
      const i = sec.querySelector('input[data-sec]');
      if (!sec.querySelector('input[data-sub]') && !i.disabled) i.checked = !!s.secciones[i.dataset.sec];
    });
    sincronizarArbol(m);
  }
  const atajo = (id) => volcar(seleccionAtajo(id, estructuraVisible()));
  const marcarTodas = () => atajo('completo');
  const nada = () => volcar({ secciones: {}, subs: {} });

  function leerArbol(raiz) {
    const sel = elegidas();
    raiz.querySelectorAll('input[data-sub]').forEach((i) => { if (!i.disabled) sel.subs[i.dataset.sub] = i.checked; });
    raiz.querySelectorAll('.inf-sec').forEach((sec) => {
      const i = sec.querySelector('input[data-sec]');
      const subs = Array.from(sec.querySelectorAll('input[data-sub]'));
      /* Con todo deshabilitado no se toca lo recordado. */
      if (subs.length) { if (subs.some(x => !x.disabled)) sel.secciones[i.dataset.sec] = subs.some(x => x.checked && !x.disabled); }
      else if (!i.disabled) sel.secciones[i.dataset.sec] = i.checked;
    });
    return sel;
  }

  /** COPIA de la selección con lo deshabilitado afuera: la recordada conserva
      su valor para el equipo que sí lo tenga, pero al papel no va. PURA. */
  function paraImprimir(sel, fuera) {
    const s = { secciones: Object.assign({}, sel.secciones), subs: Object.assign({}, sel.subs) };
    (fuera || []).forEach((id) => {
      if (id in s.secciones) s.secciones[id] = false;
      if (id in s.subs) s.subs[id] = false;
    });
    return s;
  }
  const deshabilitados = (raiz) => Array.from(raiz.querySelectorAll('input[data-sec], input[data-sub]'))
    .filter(i => i.disabled).map(i => i.getAttribute('data-sub') || i.getAttribute('data-sec'));

  /** El cartel que se ve desde «Generar» hasta que abre el diálogo de impresión. */
  function aviso(ver) {
    const previo = document.getElementById('informeAviso');
    if (previo) previo.remove();
    if (!ver) return;
    const a = document.createElement('div');
    a.id = 'informeAviso';
    a.className = 'inf-aviso';
    a.setAttribute('role', 'status');
    a.textContent = 'Preparando el informe… en unos segundos se abre la impresión.';
    document.body.appendChild(a);
  }

  /* ---------------------------------------------------------------------
     GENERACIÓN
     --------------------------------------------------------------------- */
  function generar() {
    const ctx = equipoActual();
    const m = document.getElementById('modalInforme');
    if (!ctx || !SGADD_AUTH.puedeVerEquipo(ctx.e.clave)) { cerrar(); return; }
    const { idx, e } = ctx;
    if (m && m.dataset && m.dataset.preparando) return;
    const sel = paraImprimir(m ? leerArbol(m) : elegidas(), m ? deshabilitados(m) : []);
    const rival = (document.getElementById('informeRival') || {}).value || '';
    cerrar();
    aviso(true);

    /* El Resumen pide el fixture y el On/Off aparte: se los espera para que no
       salga «Cargando…» en el papel. */
    const espera = sel.secciones.resumen ? resumenListo(idx, e) : null;
    const seguir = () => { try { imprimir(idx, e, rival, sel); } catch (err) { aviso(false); throw err; } };
    if (espera) espera.then(seguir); else seguir();
  }

  function imprimir(idx, e, rival, sel) {
    const previo = document.getElementById('informeSalida');
    if (previo) previo.remove();

    const salida = document.createElement('div');
    salida.id = 'informeSalida';
    salida.innerHTML = armar(idx, e, rival, sel);
    document.body.appendChild(salida);

    document.body.classList.add('modo-impresion');
    /* EL PIE INSTITUCIONAL, EN TODAS LAS HOJAS: la tabla firmada del punto
       51 (encabezado con el logo y pie con logo, fecha e íconos, punto 130). */
    SGADD_UI.inyectarPieDeHoja('informeSalida', null, e.nombre);

    /* Los canvas se dibujan recién después del innerHTML, y para que no
       salgan borrosos en papel hay que forzar más resolución. */
    if (typeof SGADD_CHARTS !== 'undefined') SGADD_CHARTS.dibujarPendientes();

    /* Ficha <equipo>: el nombre del archivo sale del equipo abierto, no
       del título de la app. Se restaura solo en `afterprint`. */
    SGADD_UI.tituloPdf(SGADD_UI.nombrePdf('equipo', { equipo: e && e.nombre }));

    /* Quintetos y Mapa de tiro llegan por play-by-play: se ESPERAN —con
       techo de 5 s, como la ficha del jugador— y se PODAN con la misma
       selección, así lo destildado de esas cards tampoco deja hueco.

       La limpieza cuelga de `afterprint`, NO de un setTimeout ciego: con
       `setTimeout(limpiar, 400)` el informe se borraba a sí mismo antes de
       imprimirse si el diálogo tardaba. El timeout de 60 s queda solo como
       red de seguridad por si `afterprint` no llega. */
    const est = estructuraVisible();
    const act = activos(sel, est);
    montar(salida).then(() => setTimeout(() => {
      /* Lo que no llegó a tener contenido se poda como lo destildado, con su
         encabezado; y un montaje del play-by-play sin ninguna card se va
         entero: ni «Cargando…» ni títulos sueltos. */
      Object.keys(vaciosDe(salida, est)).forEach((id) => { act[id] = false; });
      podarDom(salida, act);
      salida.querySelectorAll('.pbp-montaje').forEach((n) => { if (!n.querySelector('[data-subcard]')) n.remove(); });
      paraPapel(salida);
      /* Los escudos se serializan a `data:` URI DESPUÉS de montar y podar:
         al imprimir, el navegador vuelve a resolver el `src` de cada <img>
         y cualquier fallo ahí los deja afuera del PDF sin avisar. */
      SGADD_UI.embeberImagenes('#informeSalida');
      const alTerminar = () => {
        window.removeEventListener('afterprint', alTerminar);
        clearTimeout(respaldo);
        limpiar();
      };
      window.addEventListener('afterprint', alTerminar);
      const respaldo = setTimeout(alTerminar, 60000);
      aviso(false);
      window.print();
    }, 700)).catch((err) => { aviso(false); limpiar(); console.error('[informe]', err); });
  }

  /* ---------------------------------------------------------------------
     LO QUE EN EL PAPEL SOBRA · controles y ayudas de pantalla (punto 195)
     --------------------------------------------------------------------- */
  /** Saca las frases que piden tocar o pasar el mouse y deja la lectura. PURA. */
  function sinAyudas(texto) {
    return String(texto || '')
      .replace(/(^\s*|[.!?]\s+)(Tocá|Clic en|Pasá el|pasá el|Tocar fija)[^.!?]*[.!?]?/g, '$1')
      .replace(/:?\s*pasá el cursor[^.]*\./g, '.')
      .replace(/,? ?(y,? )?al (pasar o )?tocar una zona(, cada tiro \([^)]*\))?/g, '');
  }

  function paraPapel(raiz) {
    /* EN PAPEL LA MATRIZ VA AL FINAL del Diagnóstico: es la más larga, y así
       umbrales, micro-momentos y tipos de posesión entran juntos. */
    const matriz = raiz.querySelector('[data-bloque="diagnostico"] [data-subcard$=".diagnostico.matriz"]');
    if (matriz) {
      const card = matriz.parentNode;
      card.insertBefore(matriz, card.querySelector(':scope > details'));
    }
    /* Los encabezados ordenables son <button> y el papel esconde los botones:
       sin esto, la tabla de unidades salía con los nombres de columna vacíos. */
    raiz.querySelectorAll('th button').forEach((b) => {
      const s = document.createElement('span');
      s.innerHTML = b.innerHTML;
      b.replaceWith(s);
    });
    /* Los conmutadores del mapa se van; qué vista es, se queda escrito. */
    raiz.querySelectorAll('.pbp-controles').forEach((c) => {
      const vista = Array.from(c.querySelectorAll('[aria-pressed="true"]')).map(b => b.textContent.trim()).filter(Boolean);
      const p = document.createElement('p');
      p.className = 'inf-vista';
      p.textContent = vista.join(' · ');
      c.replaceWith(p);
    });
    if (typeof SGADD_RESUMENUI !== 'undefined') {
      if (SGADD_RESUMENUI.sinControlesDeUnidades) SGADD_RESUMENUI.sinControlesDeUnidades(raiz);
      const r = raiz.querySelector('[data-bloque="resumen"]');
      if (r && SGADD_RESUMENUI.limpiarParaPapel) SGADD_RESUMENUI.limpiarParaPapel(r);
    }
    /* Por nodo de texto: la ayuda puede venir en un párrafo con negritas. */
    const paseo = document.createTreeWalker(raiz, 4);
    const textos = [];
    while (paseo.nextNode()) textos.push(paseo.currentNode);
    textos.forEach((t) => {
      const antes = t.nodeValue, despues = sinAyudas(antes);
      if (despues === antes) return;
      t.nodeValue = despues;
      const caja = t.parentNode;
      if (/^(P|SPAN)$/.test(caja.tagName) && !caja.textContent.trim()) caja.remove();
    });
    /* TODOS abiertos, también «Cómo se calcula»: cerrado, el papel pintaba su
       texto con el <details> midiendo cero, y desbordaba a una hoja en blanco. */
    raiz.querySelectorAll('details').forEach((d) => { d.open = true; });
    /* Una sección que se quedó en el título (todo podado o sin datos) no va. */
    raiz.querySelectorAll('.informe-bloque').forEach((b) => {
      const resto = Array.from(b.children).filter(n => n.tagName !== 'H2' && !n.classList.contains('informe-pregunta'));
      if (!resto.some(n => String(n.textContent || '').trim() || n.querySelector('canvas,svg,img'))) b.remove();
    });
  }

  function limpiar() {
    document.body.classList.remove('modo-impresion');
    SGADD_UI.quitarPieDeHoja('informeSalida');
    SGADD_UI.restaurarImagenes('#informeSalida');
    const s = document.getElementById('informeSalida');
    if (s) s.remove();
    if (typeof equiposPintar === 'function') equiposPintar();
  }

  /** La ficha general (sección virtual), con sus dos sub-cards marcadas. */
  function fichaGeneral(idx, e, p) {
    const claves = ['NET RTNG', 'RTNG OFF', 'RTNG DEF', 'eFG%'];
    const kpis = (typeof equiposFichas === 'function') ? equiposFichas(idx, e, claves)
      : `<div class="grid grid-cols-4 gap-3">${claves.map(k => SGADD_UI.statCard(idx.leer(e.clave, k), { ranking: idx.ranking(e.clave, k) })).join('')}</div>`;
    /* LA RACHA TAMBIÉN VA EN EL PAPEL (v409): la línea «Últimos 4 partidos» de la
       cabecera de Equipos va dentro de la sub-card de los indicadores (así la poda y
       la estructura no cambian). Si la forma no se pudo calcular, `cabeceraVacia`
       trae «Calculando…» o «Sin proyección»: en papel eso es ruido sin valor (no se
       va a actualizar), así que no se imprime. */
    let forma = (typeof equiposFormaCabecera === 'function') ? equiposFormaCabecera(idx, e) : '';
    if (/data-forma-vacia/.test(forma)) forma = '';
    return `${p ? `<div class="informe-arquetipo" data-subcard="equipo.ficha.arquetipo">
            <p class="informe-arquetipo-titulo">${esc(p.arquetipo.titulo)}</p>
            <p>${esc(p.arquetipo.frase)}</p>
          </div>` : ''}
          <div data-subcard="equipo.ficha.kpis">${kpis}${forma}</div>`;
  }

  /* LOS IDS DE CANVAS DEL INFORME NO SON LOS DE LA PANTALLA (2026-12-05).
     `SGADD_CHARTS.crear(id)` usa getElementById: si la pantalla ya tiene
     `chTermometro` / `chEvolucion` (pestaña General abierta al exportar), el
     gráfico se dibujaba ahí —oculto en el papel— y el canvas del informe
     quedaba en blanco. Mismo patrón que la ficha: se encola con prefijo y se
     renombran los <canvas> con el mismo. Réplica de `SGADD_FICHA.prefijarCanvas`
     (sgadd-ficha.js): ficha no se carga en los tests de Node de este módulo. */
  const PREFIJO_CANVAS = 'inf-';
  const prefijarCanvas = (html, p) => String(html || '').replace(/(<canvas\b[^>]*?\sid=")([^"]+)"/g, (m, a, id) => a + p + id + '"');
  const conCharts = (fn) => (typeof SGADD_CHARTS !== 'undefined' && SGADD_CHARTS.conPrefijo ? SGADD_CHARTS.conPrefijo(PREFIJO_CANVAS, fn) : fn());

  /* Plantel y Tiro se arman sin lo que se haya tocado en pantalla (punto 196). */
  const comoHoja = (fn) => (typeof SGADD_BOXUI !== 'undefined' && SGADD_BOXUI.conPapel ? SGADD_BOXUI.conPapel(fn) : fn());

  /* La pestaña Partidos muestra el DETALLE si hay uno abierto en pantalla:
     al informe va la tabla. */
  function sinPartidoAbierto(fn) {
    if (typeof EQUIPOS === 'undefined' || !EQUIPOS.partido) return fn();
    const abierto = EQUIPOS.partido;
    EQUIPOS.partido = null;
    try { return fn(); } finally { EQUIPOS.partido = abierto; }
  }

  function armar(idx, e, rival, selArg) {
    /* El PDF no puede salir con «calculando la forma…»: se calcula acá, sincrónico. */
    if (typeof equiposFormaLiga === 'function') equiposFormaLiga(idx, true);
    const sel = selArg || elegidas();
    const est = estructuraVisible();
    const act = activos(sel, est);
    const p = (typeof SGADD_PERSONALIDAD !== 'undefined') ? SGADD_PERSONALIDAD.perfil(idx, e) : null;
    const pl = SGADD_APP.planillaActual();
    const club = (typeof CLUB !== 'undefined' && CLUB.cfg) ? CLUB.cfg : {};
    const fecha = SGADD_UI.fechaHoy();
    const rec = e.record || { ganados: 0, perdidos: 0 };

    const bloques = [];

    /* --- Portada: va siempre --- */
    bloques.push(`
      <header class="informe-cabecera">
        <h1>Informe pre-partido · ${esc(e.nombre)}${rival ? ' vs ' + esc(rival) : ''}</h1>
        <p>Fecha de emisión: ${fecha} · Competición: ${esc(pl ? pl.label : '—')}
           · ${esc(club.nombre || '')}</p>
        <p>Récord ${rec.ganados}-${rec.perdidos} · ${idx.liga.n} equipos en la liga · PJ ${e.pj || 0}</p>
        ${(SGADD_APP.textoMuestra && SGADD_APP.textoMuestra()) ? `<p>${esc(SGADD_APP.textoMuestra())}</p>` : ''}
      </header>`);

    est.filter(x => seccionEntra(x, sel) && disponible(idx, e, x)).forEach((x) => {
      let cuerpo = '';
      if (x.virtual === 'ficha') cuerpo = podarHtml(conCharts(() => fichaGeneral(idx, e, p)), act);
      else if (x.virtual === 'insight') cuerpo = hayPatron(p) ? equiposInsight(p.insight) : '';
      else if (x.id === 'resumen') cuerpo = typeof SGADD_RESUMENUI !== 'undefined' && SGADD_RESUMENUI.informe
        ? podarHtml(conCharts(() => SGADD_RESUMENUI.informe(idx, e)), act) : '';
      else cuerpo = podarHtml(conCharts(() => sinPartidoAbierto(() => comoHoja(() => equiposTab(idx, e, x.tab)))), act);
      if (!cuerpo || !String(cuerpo).trim()) return;
      const titulo = x.virtual === 'insight' ? 'Patrón de las victorias' : x.virtual === 'ficha' ? 'Ficha general' : x.label;
      bloques.push(`
        <section class="informe-bloque" data-bloque="${esc(x.id)}">
          <h2>${esc(titulo)}</h2>
          ${x.pregunta ? `<p class="informe-pregunta">${esc(x.pregunta)}</p>` : ''}
          ${cuerpo}
        </section>`);
    });

    /* El pie es la firma del PRODUCTO y no la del club: lo arma
       `SGADD_UI.pieInforme()`, compartido por las exportaciones a PDF. */
    bloques.push(`<footer class="informe-pie">${SGADD_UI.pieInforme(fecha)}</footer>`);

    return prefijarCanvas(bloques.join(''), PREFIJO_CANVAS);
  }

  /* `SECCIONES` queda por compatibilidad: las secciones de la estructura. */
  return {
    get SECCIONES() { return estructura(); },
    ATAJOS, atajosVisibles, estructura, estructuraVisible, seleccionPorDefecto, seleccionAtajo, elegidas, activos, seccionEntra, disponible,
    armar, abrir, cerrar, generar, atajo, marcarTodas, nada, tocar, plegar, arbolInforme, vaciosDe, sinAyudas, paraImprimir, sincronizarArbol,
    prefijarCanvas, PREFIJO_CANVAS,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_INFORME;
