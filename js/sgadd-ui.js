/* =====================================================================
   SGADD · Componentes de UI

   Funciones puras: reciben datos, devuelven HTML. Sin estado, sin efectos.
   Así el diagnóstico y las secciones futuras pintan lo mismo sin duplicar.

   Todas toman el objeto que devuelve idx.leer() / idx.leerJugador().
   ===================================================================== */

const SGADD_UI = (function () {
  'use strict';

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ¿El delta es bueno o malo? Respeta métricas invertidas. */
  function signoDelta(r) {
    if (r.delta === null || r.descriptiva) return null;
    if (Math.abs(r.delta) < 1e-9) return 0;
    const bueno = r.invertida ? r.delta < 0 : r.delta > 0;
    return bueno ? 1 : -1;
  }

  function colorDelta(r) {
    const s = signoDelta(r);
    if (s === null) return 'text-muted';
    if (s === 0) return 'text-muted';
    return s > 0 ? 'text-green-400' : 'text-red-400';
  }

  /* ---------------------------------------------------------------------
     PercentileBar

     Barra 0-100 con marca en la mediana. Cuando la muestra es pobre pierde
     el color y gana un tilde: el dato sigue ahí, la confianza no.
     --------------------------------------------------------------------- */
  function percentileBar(r, opciones) {
    const o = opciones || {};
    if (r.descriptiva) return '';
    const pct = (r.percentil === null) ? null : Math.max(0, Math.min(100, r.percentil));
    if (pct === null) {
      return `<div class="h-1 bg-hairline rounded-full mt-2"></div>
              <p class="text-[10px] text-muted mt-1 font-mono">sin percentil</p>`;
    }
    const flojo = (r.muestraSuficiente === false);
    const color = flojo ? 'bg-muted' : (pct >= 66 ? 'bg-green-400' : pct >= 34 ? 'bg-accent' : 'bg-red-400');
    const nota = [
      (flojo ? '~' : '') + 'pctil ' + pct.toFixed(0),
      o.ranking ? o.ranking.puesto + '°/' + o.ranking.de : null,
      flojo && r.pj ? 'PJ ' + r.pj : null,
    ].filter(Boolean).join(' · ');

    return `
      <div class="relative h-1 bg-hairline rounded-full mt-2 overflow-hidden">
        <div class="h-full ${color} rounded-full transition-all" style="width:${pct.toFixed(0)}%"></div>
        <div class="absolute inset-y-0 left-1/2 w-px bg-ink/40" title="mediana"></div>
      </div>
      <p class="text-[10px] ${flojo ? 'text-yellow-400' : 'text-muted'} mt-1 font-mono">${esc(nota)}</p>`;
  }

  /* ---------------------------------------------------------------------
     LA COMPARACIÓN CONTRA LA TEMPORADA PROPIA (punto 139)

     Con una muestra activa, cada lectura trae `propio`: el mismo dato en
     la temporada del equipo o jugador. Va CON flecha y con palabra además
     del color —ningún estado solo con color, punto 14— y en una métrica
     descriptiva la flecha sale neutra: el ritmo o el reparto de plays no
     tienen lado bueno (punto 4).
     --------------------------------------------------------------------- */
  function textoPropio(r) {
    const pr = r && r.propio;
    if (!pr) return null;
    const flecha = pr.direccion > 0 ? '▲' : pr.direccion < 0 ? '▼' : '=';
    const color = pr.estado === 'arriba' ? 'text-green-400' : pr.estado === 'abajo' ? 'text-red-400' : 'text-muted';
    const cuanto = pr.direccion === 0 ? 'en su media'
      : (pr.delta > 0 ? '+' : '') + SGADD.formatear(r.clave, pr.delta) + ' vs ' + (pr.rotulo ? pr.rotulo : 'su temporada');
    return { flecha: flecha, color: color, cuanto: cuanto, temporada: pr.formateado, rotulo: pr.rotulo || null };
  }

  /* ---------------------------------------------------------------------
     EL DELTA CONTRA LA REGULAR EN TABLAS Y GRÁFICOS (Corte 3)

     Un solo chip para las tres superficies (tabla, strip bajo el gráfico y
     fichas de tiro): `chipDeLectura` lo arma con `SGADD_MUESTRA.chipDelta`, o
     sea con la misma banda de ruido y el mismo tono. Las tasas se dicen en
     puntos porcentuales: «+3,0 pp» y no «+3,0%», que se lee como relativo.
     --------------------------------------------------------------------- */
  function fmtDelta(clave) {
    return (d) => {
      const m = (typeof SGADD !== 'undefined' && SGADD.METRICAS && SGADD.METRICAS[clave]) || null;
      if (m && m.formato === 'pct') return (Math.round(d * 1000) / 10).toFixed(1).replace('.', ',') + ' pp';
      return SGADD.formatear(clave, d);
    };
  }

  function chipDeLectura(r) {
    if (typeof SGADD_MUESTRA === 'undefined' || !r || !r.propio || !r.propio.rotulo) return null;
    return SGADD_MUESTRA.chipDelta(r.propio, fmtDelta(r.clave));
  }

  function chipDeltaHtml(cd) {
    if (!cd) return '';
    return `<span class="delta-chip delta-${cd.tono}${cd.ruido ? ' delta-ruido' : ''}" title="${esc(cd.titulo)}">${esc(cd.texto)}</span>`;
  }

  /** La franja de chips bajo un gráfico de barras: una celda por categoría
      con su nombre y su variación contra la Regular. Va como franja con
      rótulos propios y no alineada con el eje: el ancho del eje Y cambia con
      los números y desalinearía cada chip de su barra. Sin ninguna
      comparación contra la Regular devuelve ''. */
  function deltasRegular(etiquetas, lecturas) {
    const celdas = etiquetas.map((et, i) => {
      const cd = chipDeLectura(lecturas && lecturas[i]);
      if (!cd) return '';
      return `<span class="chart-delta-i"><b>${esc(et)}</b>${chipDeltaHtml(cd)}${cd.nota ? `<em class="delta-nota">≈ ${esc(cd.nota)}</em>` : ''}</span>`;
    }).join('');
    return celdas ? `<div class="chart-deltas" data-deltas-regular="1" role="note" aria-label="Variación contra la Regular">${celdas}</div>` : '';
  }

  /* ---------------------------------------------------------------------
     StatCard

     La tarjeta de una métrica: valor grande, delta contra la mediana con
     su signo interpretado, y barra de percentil.
     --------------------------------------------------------------------- */
  function statCard(r, opciones) {
    if (!r) return '';
    const o = opciones || {};
    const s = signoDelta(r);
    const flecha = s === null || s === 0 ? '' : (r.delta > 0 ? '▲' : '▼');
    const deltaTxt = (r.delta === null)
      ? ''
      : `<p class="text-[11px] ${colorDelta(r)} font-mono">
           ${flecha} ${esc((r.delta > 0 ? '+' : '') + SGADD.formatear(r.clave, r.delta))} vs mediana
         </p>`;

    /* CONTRA LA REGULAR el widget cambia de jerarquía: el valor y, pegado,
       el badge del delta; abajo el baseline y la liga. Dentro de la banda
       de ruido el badge va neutro y lo dice (punto 148 del Corte 2). */
    const cd = chipDeLectura(r);
    if (cd) {
      return `
      <div class="bg-surface2/50 rounded-lg p-3 ${o.clase || ''}" data-vs-regular="1">
        <p class="text-[10px] uppercase tracking-wider text-muted font-display truncate" title="${esc(r.label)}">${esc(r.label)}</p>
        <p class="font-display text-2xl text-ink leading-tight">${esc(r.formateado)}
          <span class="delta-chip delta-${cd.tono}" title="${esc(cd.titulo)}">${esc(cd.texto)}</span></p>
        ${cd.nota ? `<p class="text-[10px] text-muted font-mono">≈ ${esc(cd.nota)}: no se lee como cambio</p>` : ''}
        <p class="text-[10px] text-muted font-mono">Baseline Reg: ${esc(cd.base || '—')}${r.tipoFormateado && r.tipo !== null ? ' · Liga: ' + esc(r.tipoFormateado) + (r.percentil != null && !r.descriptiva ? ' (p' + Math.round(r.percentil) + ')' : '') : ''}</p>
        ${percentileBar(r, o)}
      </div>`;
    }
    const tp = textoPropio(r);
    const propioTxt = !tp ? '' : `<p class="text-[11px] ${tp.color} font-mono" title="${esc((tp.rotulo ? 'Su ' + tp.rotulo + ': ' : 'Su temporada: ') + (tp.temporada || '—'))}">
           ${tp.flecha} ${esc(tp.cuanto)}</p>`;

    return `
      <div class="bg-surface2/50 rounded-lg p-3 ${o.clase || ''}">
        <p class="text-[10px] uppercase tracking-wider text-muted font-display truncate" title="${esc(r.label)}">${esc(r.label)}</p>
        <p class="font-display text-2xl text-ink leading-tight">${esc(r.formateado)}</p>
        ${deltaTxt}
        ${propioTxt}
        ${percentileBar(r, o)}
      </div>`;
  }

  /* ---------------------------------------------------------------------
     MetricTable — una vista completa (los 4 factores, el tiro, etc.)
     --------------------------------------------------------------------- */
  function metricTable(vista, opciones) {
    if (!vista) return '';
    const o = opciones || {};
    /* La columna «Temporada» aparece solo con una muestra activa: es la
       única vez que las filas traen `propio`. */
    const conPropio = vista.filas.some(r => r && r.propio !== undefined);
    const rotuloPropio = (vista.filas.filter(r => r && r.propio && r.propio.rotulo)[0] || { propio: {} }).propio.rotulo || null;
    const filas = vista.filas.map(r => {
      const tp = conPropio ? textoPropio(r) : null;
      /* CONTRA LA REGULAR (Corte 3) el valor lleva su badge pegado y, dentro
         del ruido, la viñeta que lo dice; la columna Regular muestra solo el
         baseline (la flecha ya está en el badge). */
      const cd = (conPropio && rotuloPropio) ? chipDeLectura(r) : null;
      const celdaPropio = !conPropio ? ''
        : cd ? `<td class="py-1.5 pr-3 font-mono text-xs text-muted" title="${esc(cd.titulo)}">${esc(cd.base || '—')}</td>`
        : `<td class="py-1.5 pr-3 font-mono text-xs ${tp ? tp.color : 'text-muted'}" title="${tp ? esc(tp.cuanto) : ''}">${tp ? esc(tp.flecha + ' ' + (tp.temporada || '—')) : '—'}</td>`;
      const celdaValor = cd
        ? `<td class="py-1.5 pr-3 font-mono text-xs text-ink" data-vs-regular="1"><span class="text-sm font-semibold">${esc(r.formateado)}</span>${chipDeltaHtml(cd)}${cd.nota ? `<span class="delta-nota">≈ ${esc(cd.nota)}</span>` : ''}</td>`
        : `<td class="py-1.5 pr-3 font-mono text-xs text-ink">${esc(r.formateado)}</td>`;
      const pct = (vista.descriptiva || r.percentil === null) ? '—' : r.percentil.toFixed(0);
      const colorPct = vista.descriptiva ? 'text-muted'
        : (r.percentil >= 66 ? 'text-green-400' : r.percentil >= 34 ? 'text-accent' : 'text-red-400');
      return `
        <tr class="border-b border-hairline/40 last:border-0">
          <td class="py-1.5 pr-3 text-xs">${esc(r.label)}${r.invertida && !vista.descriptiva ? ' <span class="text-muted" title="menos es mejor">↓</span>' : ''}</td>
          ${celdaValor}
          <td class="py-1.5 pr-3 font-mono text-xs text-muted">${esc(r.tipoFormateado)}</td>
          ${celdaPropio}
          <td class="py-1.5 font-mono text-xs ${colorPct}">${esc(pct)}</td>
        </tr>`;
    }).join('');

    const pie = [
      vista.nota ? `<p class="text-[10px] text-muted mt-2 leading-snug">${esc(vista.nota)}</p>` : '',
      vista.suma !== undefined
        ? `<p class="text-[10px] mt-1 font-mono ${vista.sumaOk ? 'text-green-400' : 'text-red-400'}">suma ${(vista.suma * 100).toFixed(2)}%</p>`
        : '',
    ].join('');

    return `
      <div class="${o.clase || ''}">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">${esc(vista.label)}</h5>
        <table class="w-full text-left">
          <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
            <th class="pb-1 pr-3">Métrica</th>
            <th class="pb-1 pr-3">Valor</th>
            <th class="pb-1 pr-3">Mediana</th>
            ${conPropio ? '<th class="pb-1 pr-3" title="' + esc(rotuloPropio ? 'El mismo dato en su ' + rotuloPropio + '; la flecha dice si esta fase está por encima o por debajo' : 'El mismo dato en su temporada; la flecha dice si el período estuvo por encima o por debajo') + '">' + esc(rotuloPropio || 'Temporada') + '</th>' : ''}
            <th class="pb-1">Pctil</th>
          </tr></thead>
          <tbody>${filas}</tbody>
        </table>
        ${pie}
      </div>`;
  }

  /* ---------------------------------------------------------------------
     TeamPicker — grilla de escudos. Reusa el módulo LOGOS del index.
     --------------------------------------------------------------------- */
  function teamPicker(equipos, opciones) {
    const o = opciones || {};
    const hayLogos = (typeof LOGOS !== 'undefined');

    const tiles = equipos.map(e => {
      const url = hayLogos ? LOGOS.getUrl(e.nombre) : null;
      const activo = o.seleccionado && SGADD.claveEquipo(o.seleccionado) === e.clave;
      const propio = SGADD.esEquipoPropio(e.clave);
      /* EL PJ DE LA TABLA si viene (`pjTabla`, ver SGADD_CLASIF.conPjDeTabla),
         que incluye los partidos sin estadísticas; si no, el del índice. */
      const pj = (e.pjTabla !== undefined) ? e.pjTabla : e.pj;
      const nMan = e.manuales || 0;
      /* El escudo va SIEMPRE dentro del mismo disco, con o sin imagen:
         asi la grilla no se desarma cuando a un club le falta el archivo
         y las iniciales ocupan exactamente el mismo lugar. */
      const escudo = url
        ? `<span class="escudo-aro w-10 h-10"><img src="${esc(url)}" alt="" class="w-full h-full object-contain"></span>`
        : `<span class="escudo-aro w-10 h-10 text-xs font-semibold text-ink">
             ${esc(hayLogos ? LOGOS.iniciales(e.nombre) : e.nombre.slice(0, 2))}
           </span>`;
      return `
        <button type="button" onclick="${esc(o.onClick || 'void 0')}('${escJs(e.clave)}')"
          class="card-equipo flex flex-col items-center gap-2 p-3 rounded-lg border
                 ${activo ? 'border-accent bg-surface2' : 'border-hairline hover:bg-surface2'}">
          ${escudo}
          <span class="text-[11px] text-center leading-tight ${propio ? 'text-accent font-semibold' : 'text-white'}">
            ${esc(e.nombre)}
          </span>
          ${pj ? `<span class="text-[10px] text-muted font-mono">PJ ${pj}${nMan
            ? ` <span class="badge-manual" title="${esc(nMan + (nMan === 1 ? ' partido' : ' partidos')
              + ' sin estadísticas: cuentan para la tabla, no para las métricas')}">⚠ ${nMan}</span>` : ''}</span>` : ''}
          ${e.sinDatos ? `<span class="text-[10px] text-muted uppercase tracking-wider"
            title="Inscripto en el torneo, todavía sin partidos cargados">Sin partidos</span>` : ''}
        </button>`;
    }).join('');

    return `<div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">${tiles}</div>`;
  }

  /* ---------------------------------------------------------------------
     FILAS Y CELDAS QUE SE COMPORTAN COMO BOTÓN

     Media app se navega haciendo clic en una fila: un partido abre su
     detalle, un jugador abre su ficha, un equipo abre la suya. Con `onclick`
     sobre un `<tr>` eso funciona con el mouse y **no existe para el
     teclado**: la fila no se enfoca, no se activa con Enter y un lector de
     pantalla la lee como texto suelto.

     `atributosFila()` emite las tres cosas que faltan —foco, rol y una
     etiqueta que diga qué pasa al activarla— y `teclaActiva()` reusa el
     `onclick` que la fila ya tiene, así no hay dos caminos que mantener
     sincronizados. Es la parte de "keyboard navigation patterns" y "ARIA
     pattern library" de la checklist de accesibilidad.
     --------------------------------------------------------------------- */
  function atributosFila(etiqueta) {
    return 'tabindex="0" role="button" onkeydown="SGADD_UI.teclaActiva(event)"' +
      (etiqueta ? ' aria-label="' + esc(etiqueta) + '"' : '');
  }

  function teclaActiva(ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
    /* Sin esto, la barra espaciadora scrollea la página además de activar. */
    ev.preventDefault();
    ev.currentTarget.click();
  }

  /* ---------------------------------------------------------------------
     TabbedPanel — tabs con el id en el hash, para que el link sea compartible.

     Van con la semántica de tabs (`tablist`/`tab`/`aria-selected`) y con
     tabindex rodante: el tabulador entra UNA vez al grupo —a la pestaña
     activa— y adentro se navega con las flechas. Es el patrón estándar y es
     lo que evita que el DT tenga que tabular ocho veces para pasar de largo
     un grupo de pestañas.
     --------------------------------------------------------------------- */
  function tabs(lista, activo, onClick) {
    const items = lista.map(t => `
      <button type="button" role="tab" data-tab="${esc(t.id)}"
        aria-selected="${t.id === activo ? 'true' : 'false'}"
        tabindex="${t.id === activo ? '0' : '-1'}"
        onclick="${esc(onClick)}('${escJs(t.id)}')"
        onkeydown="SGADD_UI.teclaTabs(event)"
        class="px-3 py-2 text-xs font-display uppercase tracking-wider rounded-md transition-colors
               ${t.id === activo ? 'bg-accent text-base' : 'text-muted hover:text-ink hover:bg-surface2'}"
        ${t.disponible === false ? 'disabled title="Sin datos suficientes"' : ''}>
        ${esc(t.label)}
      </button>`).join('');
    return `<div role="tablist" class="flex flex-wrap gap-1 border-b border-hairline pb-2 mb-4">${items}</div>`;
  }

  /* ---------------------------------------------------------------------
     SELECTOR DE VENTANA DE UNA CARD · Temporada · Últimos 4 · 6 · 10 (v391)

     Va ADENTRO de la card que cambia (el mapa ORTG/DRTG, las tablas de
     rankings), no en la barra: cada card elige su ventana y las demás no se
     mueven. `onClick` recibe el número (0 = temporada). Una opción
     deshabilitada lleva su motivo en el `title`.
     --------------------------------------------------------------------- */
  function selectorVentana(actual, onClick, opciones) {
    const o = opciones || {};
    const lista = o.ventanas || [0, 4, 6, 10];
    const btns = lista.map(n => {
      const activa = Number(actual || 0) === n;
      const motivo = (n && o.deshabilitar) ? o.deshabilitar(n) : null;
      const txt = n ? 'Últimos ' + n : 'Temporada';
      return `<button type="button" onclick="${esc(onClick)}(${n})" aria-pressed="${activa}"
        ${motivo ? 'disabled title="' + esc(motivo) + '"' : 'title="' + (n ? 'Los últimos ' + n + ' partidos de cada equipo' : 'Todo el tramo de la barra') + '"'}
        class="px-3 py-2 text-[11px] font-display uppercase tracking-wider transition-colors duration-150
               focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset
               disabled:opacity-40 disabled:cursor-not-allowed
               ${activa ? 'bg-accent' : 'text-muted hover:text-ink hover:bg-surface2'}"${activa ? ' style="color:#0B1121"' : ''}>${txt}</button>`;
    }).join('');
    return `<div class="inline-flex flex-wrap rounded-md border border-hairline overflow-hidden" role="group"
      aria-label="Ventana de partidos" data-selector-ventana>${btns}</div>`;
  }

  function teclaTabs(ev) {
    const k = ev.key;
    if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
    const grupo = ev.currentTarget.closest('[role="tablist"]');
    if (!grupo) return;
    const tabs = Array.prototype.slice.call(grupo.querySelectorAll('[role="tab"]:not([disabled])'));
    const i = tabs.indexOf(ev.currentTarget);
    if (i < 0) return;
    ev.preventDefault();
    const j = k === 'Home' ? 0
      : k === 'End' ? tabs.length - 1
        : (i + (k === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    /* Activar repinta la sección entera y destruye este nodo, así que el
       foco se devuelve buscando la pestaña por su id después del repintado.
       Sin esto el teclado queda en el <body> y hay que empezar de nuevo. */
    const destino = tabs[j].getAttribute('data-tab');
    tabs[j].click();
    setTimeout(function () {
      const n = document.querySelector('[role="tab"][data-tab="' + (window.CSS && CSS.escape ? CSS.escape(destino) : destino) + '"]');
      if (n) n.focus();
    }, 0);
  }

  /* ---------------------------------------------------------------------
     Avisos
     --------------------------------------------------------------------- */
  function aviso(titulo, texto, tono) {
    const c = tono === 'error' ? 'red-400' : tono === 'ok' ? 'green-400' : 'yellow-400';
    return `
      <div class="rounded-lg border border-${c}/40 bg-${c}/5 p-3">
        <p class="text-xs text-${c} font-display uppercase tracking-wide mb-1">${esc(titulo)}</p>
        <p class="text-[11px] text-muted leading-snug">${esc(texto)}</p>
      </div>`;
  }

  /**
   * EMPTY STATE DE PRE-TEMPORADA · el libro existe y todavía no tiene nada.
   *
   * Es un vacío DISTINTO de «muestra insuficiente» y hay que decirlo con
   * otras palabras. Medido el 2026-09-25 con un libro de 9 hojas y cero
   * filas: ninguna sección explotaba ni quedaba en blanco —eso ya estaba
   * bien— pero Equipos y Jugadores saludaban con «PJ mediano 0. Con tan
   * pocos partidos los percentiles no distinguen una debilidad estructural
   * de un mal día», que describe una muestra chica y no un torneo que no
   * empezó. El DT que entra en pretemporada concluye que el panel falla.
   *
   * Manda al FIXTURE, que es lo único que sí tiene algo que mostrar antes
   * del primer partido (punto 68).
   */
  function sinDatosTodavia(opciones) {
    const o = opciones || {};
    const hayFixture = o.fixture !== false;
    return `
      <div class="rounded-lg border border-dashed border-hairline p-5 text-center">
        <p class="font-display uppercase tracking-wide text-xs text-ink">Todavía no hay partidos jugados</p>
        <p class="text-[11px] text-muted leading-snug mt-1.5 max-w-lg mx-auto">
          ${esc(o.detalle || 'La categoría está conectada pero su libro no tiene ningún partido cargado: '
            + 'la competencia no empezó, o todavía no se publicó el primer box score.')}
          ${hayFixture ? ' El calendario sí se puede mirar desde ahora.' : ''}
        </p>
        ${hayFixture ? `<div class="mt-3">
          <button type="button" onclick="navigate('fixture')"
            class="px-3 py-1.5 rounded-md text-[11px] font-display uppercase tracking-wider
                   border border-hairline text-ink hover:opacity-90">Ver el fixture →</button>
        </div>` : ''}
      </div>`;
  }

  /* Color del +/-. Deliberadamente TENUE, y con clases propias definidas a
     mano en el <style> del index.html en vez de utilidades de Tailwind: son
     nodos inyectados dinámicamente y el JIT del CDN no las genera (misma
     razón que los respaldos de text-accent / text-ink). El verde y el rojo
     plenos ya los usa el marcado de rendimientos atípicos del box score; si
     el +/- compitiera con eso, la tabla tendría dos semáforos y no se leería
     ninguno. El 0 va neutro: ni bueno ni malo. */
  function claseMasMenos(v) {
    if (typeof v !== 'number' || !isFinite(v) || v === 0) return 'mm-cero';
    return v > 0 ? 'mm-pos' : 'mm-neg';
  }

  /**
   * Un valor que va DENTRO de un string de JavaScript, DENTRO de un atributo
   * HTML: `onclick="f('${escJs(x)}')"`. Son dos capas de escape y hay que
   * hacerlas en este orden.
   *
   * El bug que cierra: los equipos de La Plata se llaman `RECONQUISTA 'A' - MM`.
   * Con solo `esc()` el atributo queda `f(&#39;RECONQUISTA &#39;A&#39;...&#39;)`,
   * el parser HTML decodifica las entidades ANTES de que exista el JS, y el
   * handler pasa a ser `f('RECONQUISTA 'A' - MM')` → SyntaxError. El clic no
   * hacía nada y no había error visible en pantalla.
   *
   * Primero se cierra el literal de JS (barra invertida y comilla simple) y
   * recién después se escapa el HTML: al revés, `esc()` convertiría la barra
   * que acabamos de agregar en parte del texto.
   */
  function escJs(v) {
    return esc(String(v === null || v === undefined ? '' : v)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'"));
  }

  /* ===================================================================
     EL PIE POR HOJA · un <tfoot> REAL, no `position: fixed`

     EL FIJO NO ALCANZA, y el PDF del club lo probó tres veces. Decodificando
     su archivo con el ToUnicode de cada fuente, las ocho hojas terminan
     exactamente en «AR» y en ninguna aparece «MotorStats» ni «Generado el».
     Comparados bloque a bloque contra el PDF de acá, los dos emiten el pie
     con LA MISMA transformación y en LAS MISMAS coordenadas —`3.125 0 0
     3.125 118.75 140.625 cm`, el «AR» en x≈200 y=997— pero el de acá emite
     además el logo, la marca, la fecha y el arroba, y el suyo no.

     O sea: mismo código, misma versión, misma posición, y su motor pinta
     una sola corrida. El `<sup>` es la única del pie que lleva
     `vertical-align: super` con `line-height: 0` — se dibuja por encima de
     la línea de base y su caja no empuja la línea.

     MEDIDO: un `<tfoot>` de verdad se repite en las 6 hojas de una prueba
     de 220 filas. Y es el MISMO mecanismo que ya repite los `<thead>` de
     las tablas del ranking, que en el PDF del club SÍ salen en las ocho
     hojas. O sea que está probado en su navegador, que es lo que el
     `fixed` no estaba.

     OJO: `display: table-footer-group` sobre un `<div>` NO se repite —se
     midió, sale solo en la última hoja—. Tiene que ser un `<tfoot>` de
     verdad dentro de un `<table>`. La diferencia es el ELEMENTO, no la
     propiedad.
     =================================================================== */
  const CLASE_TABLA = 'hoja-firmada';

  function hijoPorClase(padre, clase) {
    for (let i = 0; i < padre.children.length; i++) {
      if (padre.children[i].classList.contains(clase)) return padre.children[i];
    }
    return null;
  }

  /**
   * Envuelve el contenido del contenedor en una tabla de una sola celda y
   * le cuelga el `<tfoot>` que Chromium repite al pie de cada hoja.
   * Idempotente: llamarla dos veces no envuelve dos veces.
   *
   * LA FECHA SE CALCULA ACÁ, en el momento de imprimir: entre que se abre
   * el modal y se toca Generar puede pasar la medianoche.
   */
  function inyectarPieDeHoja(contenedorId, fecha, equipo) {
    if (typeof document === 'undefined') return null;
    const c = document.getElementById(contenedorId);
    if (!c) return null;
    let tabla = hijoPorClase(c, CLASE_TABLA);
    if (!tabla) {
      tabla = document.createElement('table');
      tabla.className = CLASE_TABLA;
      /* EL ENCABEZADO DE CADA HOJA (punto 97): un `<thead>`, la misma
         maquinaria que el pie y que los encabezados de tabla del ranking,
         que en el PDF del club SÍ se repiten. No un `position: fixed`:
         ese falló en su Chrome (ver el CSS de `.pie-motorstats`). */
      const th = document.createElement('thead');
      th.innerHTML = '<tr><td class="cabecera-hoja-celda"></td></tr>';
      /* El `<tfoot>` va ANTES del `<tbody>`: es la forma clásica y la que
         se midió. Chromium lo dibuja abajo igual, y repetido. */
      const tf = document.createElement('tfoot');
      tf.innerHTML = '<tr><td class="pie-hoja-celda"></td></tr>';
      const tb = document.createElement('tbody');
      /* SIN MARCA DE AGUA (2026-10-19, pedido del club): la celda del
         cuerpo va limpia. Estuvo desde el punto 97 como fondo diagonal. */
      tb.innerHTML = '<tr><td class="hoja-cuerpo-celda"></td></tr>';
      tabla.appendChild(th);
      tabla.appendChild(tf);
      tabla.appendChild(tb);
      const celda = tb.querySelector('.hoja-cuerpo-celda');
      while (c.firstChild) celda.appendChild(c.firstChild);
      c.appendChild(tabla);
    }
    const celdaCab = tabla.querySelector('.cabecera-hoja-celda');
    if (celdaCab) celdaCab.innerHTML = encabezadoInforme(contextoEncabezado(c, equipo));
    const celdaPie = tabla.querySelector('.pie-hoja-celda');
    if (celdaPie) celdaPie.innerHTML = pieInforme(fecha);
    return tabla;
  }

  /**
   * El encabezado de cada hoja de un PDF: SOLO EL LOGO, chico y a la
   * derecha (2026-10-19, pedido del club: sin «MotorStats · Análisis de
   * datos deportivos»). El `alt` lleva la marca para quien no ve la imagen.
   */
  /* LA TERNA DEL ENCABEZADO (punto 141): de izquierda a derecha, la LIGA,
     el EQUIPO y MotorStats. Sin contexto (Node, una exportación sin liga
     ni equipo) queda solo el logo de MotorStats, como antes. La liga sale
     del manifiesto de escudos (`_liga` en logos/<liga>/index.json); si no
     hay archivo va su nombre, chico. El equipo, su escudo o sus iniciales. */
  function encabezadoInforme(ctx) {
    const c = ctx || {};
    /* LA FIRMA DE LA MUESTRA (Fase 2): mientras dura un pase de cortesía,
       cada hoja dice que es una muestra y cuándo vence. Va pegada al logo,
       en la misma fila que se repite en cada hoja. */
    const firma = c.cortesia ? '<span class="cabecera-cortesia">' + esc(c.cortesia) + '</span>' : '';
    const motor = '<span class="cabecera-motor">' + firma + '<img src="' + LOGO + '" alt="' + esc(MARCA) + '" width="16" height="16" class="pie-logo cabecera-logo"></span>';
    if (!c.liga && !c.equipo) return '<span class="cabecera-bloque">' + motor + '</span>';
    /* Un logo que no carga NO deja el `alt` cortado en la hoja (pasó con la
       liga: «CONFERENCIA NOR»): se esconde y aparece su nombre, que ya va
       en el markup oculto al lado. */
    const marca = (x, clase) => {
      if (!x) return '';
      const nombre = '<span class="cabecera-nombre"' + (x.url ? ' hidden' : '') + '>' + esc(x.nombre || '') + '</span>';
      if (x.url) return '<span class="' + clase + '"><img src="' + esc(x.url) + '" alt="" class="cabecera-escudo"'
        + ' onerror="this.hidden=true;if(this.nextElementSibling)this.nextElementSibling.hidden=false">' + nombre + '</span>';
      const ini = clase === 'cabecera-equipo' && typeof LOGOS !== 'undefined' && LOGOS.iniciales ? LOGOS.iniciales(x.nombre || '') : '';
      return '<span class="' + clase + '">' + (ini ? '<span class="escudo-iniciales cabecera-iniciales">' + esc(ini) + '</span> ' : '') + nombre + '</span>';
    };
    /* Liga y equipo, juntos a la izquierda; MotorStats a la derecha. */
    return '<span class="cabecera-bloque cabecera-terna"><span class="cabecera-origen">' + marca(c.liga, 'cabecera-liga') + marca(c.equipo, 'cabecera-equipo')
      + '</span>' + motor + '</span>';
  }

  /** El contexto de la terna: la liga de la categoría abierta y el equipo
      pedido (si no, el que el contenedor declara en `data-equipo-pdf`, y si
      tampoco, el equipo propio del club). */
  function contextoEncabezado(contenedor, equipo) {
    if (typeof document === 'undefined') return null;
    let nombreLiga = null;
    try {
      const pl = typeof SGADD_APP !== 'undefined' && SGADD_APP.planillaActual ? SGADD_APP.planillaActual() : null;
      nombreLiga = (pl && (pl.torneoNombre || pl.torneo)) || (typeof CLUB !== 'undefined' && CLUB.cfg && (CLUB.cfg.ligaNombre || CLUB.cfg.liga)) || null;
    } catch (e) { nombreLiga = null; }
    const urlLiga = typeof LOGOS !== 'undefined' && LOGOS.urlLiga ? LOGOS.urlLiga() : null;
    let eq = equipo || null;
    if (!eq && contenedor && contenedor.querySelector) {
      const m = contenedor.querySelector('[data-equipo-pdf]');
      if (m) eq = m.getAttribute('data-equipo-pdf');
    }
    if (!eq && typeof CLUB !== 'undefined' && CLUB.cfg) eq = CLUB.cfg.equipoEscudo || null;
    const urlEq = eq && typeof LOGOS !== 'undefined' && LOGOS.getUrl ? LOGOS.getUrl(eq) : null;
    const nombreEq = eq && typeof SGADD !== 'undefined' && SGADD.limpiarNombre ? SGADD.limpiarNombre(eq) : eq;
    let cortesia = '';
    try { cortesia = typeof SGADD_CORTESIA !== 'undefined' && SGADD_CORTESIA.firmaPdf ? SGADD_CORTESIA.firmaPdf() : ''; } catch (e) { cortesia = ''; }
    return {
      liga: (urlLiga || nombreLiga) ? { url: urlLiga, nombre: nombreLiga ? String(nombreLiga) : '' } : null,
      equipo: eq ? { url: urlEq, nombre: nombreEq } : null,
      cortesia: cortesia,
    };
  }

  /** Deshace el envoltorio. El contenedor suele recrearse entero, pero las
   *  cinco exportaciones limpian y ésta tiene que poder limpiar. */
  function quitarPieDeHoja(contenedorId) {
    if (typeof document === 'undefined') return;
    const c = document.getElementById(contenedorId);
    if (!c) return;
    const tabla = hijoPorClase(c, CLASE_TABLA);
    if (!tabla) return;
    const celda = tabla.querySelector('.hoja-cuerpo-celda');
    if (celda) while (celda.firstChild) c.insertBefore(celda.firstChild, tabla);
    tabla.remove();
  }

  /* =====================================================================
     ESCUDOS EN EL PAPEL

     Al imprimir, el navegador vuelve a resolver el `src` de cada <img>, y
     cualquier cosa que falle en ese momento —la ruta relativa, el caché, el
     origen del documento— deja la imagen afuera del PDF sin ningún aviso.
     Medido: un informe con 9 escudos en pantalla salía con CERO imágenes.

     Con la imagen dibujada en un canvas y serializada, el `src` no depende
     de nada externo. Vive acá y no en un módulo de sección porque lo
     necesitan las TRES exportaciones (scouting, informe de equipo y
     post-partido) y `sgadd-ui.js` carga antes que todas.
     ===================================================================== */

  /** Pasa a `data:` URI las imágenes de `raiz` (selector o nodo).
   *  Sincrónico a propósito: las que ya están en pantalla no esperan nada.
   *  Una que no esté lista se deja como está — mejor su `src` original que
   *  una imagen en blanco. */
  function embeberImagenes(raiz) {
    const cont = typeof raiz === 'string' ? document.querySelector(raiz) : raiz;
    if (!cont) return 0;
    let n = 0;
    Array.prototype.forEach.call(cont.querySelectorAll('img'), (img) => {
      if (!img.complete || !img.naturalWidth) return;
      if (String(img.getAttribute('src') || '').indexOf('data:') === 0) return;
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        img.setAttribute('data-src', img.getAttribute('src'));
        img.setAttribute('src', c.toDataURL('image/png'));
        n++;
      } catch (e) { /* lienzo contaminado: se deja el src original */ }
    });
    return n;
  }

  /* =====================================================================
     EL PIE DE LOS TRES PDF

     "MotorStats^AR · Generado el <fecha>". Es la firma del PRODUCTO, no la
     del club: no sale del JSON de cliente, porque el motor es el mismo para
     todos y el pie tiene que decir quién generó el informe. El nombre del
     club ya viaja en el encabezado de cada exportación.

     El `AR` va en <sup>: es parte de la marca, no una sigla suelta.
     ===================================================================== */
  const MARCA = 'MotorStats';

  /** Fecha de emisión en dd/mm/aaaa, que es la convención del proyecto. */
  function fechaHoy() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return dd + '/' + mm + '/' + d.getFullYear();
  }

  /**
   * El cartel de ESPERA de una sección, con el mismo disco que el arranque.
   *
   * Las cuatro secciones tenían su propio `<div>` con un texto plano y
   * nada más. Un bloque de texto quieto no distingue *"está bajando"* de
   * *"se colgó"*, que es justo la pregunta del DT cuando la planilla tarda:
   * un libro como el de DEPORTIVO son 157.596 celdas y con red lenta la
   * espera es de segundos. El disco que gira es la única señal de que el
   * panel sigue trabajando.
   *
   * `role="status"` + `aria-live="polite"` para que se anuncie sin robar el
   * foco: el DT puede estar tabulando el selector mientras baja.
   *
   * El `detalle` es opcional y va abajo, más chico: sirve para decir QUÉ se
   * está esperando sin ensuciar la línea principal.
   */
  function cargando(texto, detalle) {
    return '<div class="card rounded-xl p-8 border border-hairline flex flex-col items-center ' +
      'justify-center gap-4 text-center" role="status" aria-live="polite">' +
      /* EL LOGO ARRIBA DEL DISCO, no en lugar del disco: el disco es lo
         que distingue "está bajando" de "se colgó" (punto 5 bis), que es
         la pregunta del DT cuando la planilla tarda. El logo agrega marca
         a ese momento; reemplazarlo devolvería el bloque quieto que no
         dice nada. Va con `loading="eager"` porque es lo único en
         pantalla, y con medidas fijas para que no salte al cargar. */
      '<img src="' + LOGO + '" alt="" width="48" height="48" ' +
        'class="cargando-logo" loading="eager">' +
      '<div class="cargando-disco"></div>' +
      '<p class="text-sm text-muted">' + esc(texto || 'Cargando…') + '</p>' +
      (detalle ? '<p class="text-[11px] text-muted/70 font-mono">' + esc(detalle) + '</p>' : '') +
      '</div>';
  }

  /** Pie compartido por las tres exportaciones a PDF. */
  /* EL PIE INSTITUCIONAL · logo, marca, fecha y contacto.

   Es la firma del PRODUCTO, no la del club: el nombre del cliente ya
   viaja en el encabezado, y el pie tiene que decir quién generó el
   informe. Lo usan las cinco exportaciones y el pie de la app.

   EL LOGO VA COMO `<img>` Y NO COMO FONDO CSS: los fondos se descartan al
   imprimir salvo que se pida `print-color-adjust: exact`, y un pie que se
   ve en pantalla y desaparece en el PDF es peor que ninguno.

   Y SE USA LA VERSIÓN DE 64 px. El original pesa 1,3 MB y acá se muestra
   a 14: cargarlo entero en cada informe es el error que `generar-logo.js`
   existe para evitar.
*/
  const MAIL = 'motorstats.ar@gmail.com';
  const INSTAGRAM = 'https://www.instagram.com/motorstats.ar/';
  const ARROBA = '@motorstats.ar';
  const LOGO = 'logos/motorlogo-64.png';

  /* El icono de Instagram va en SVG y no como imagen: son 300 bytes
     inline, escala sin pixelarse y se imprime con el color del texto en
     vez de quedar como un recuadro. */
  const ICONO_IG = '<svg class="pie-ig" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
    '<rect x="3" y="3" width="18" height="18" rx="5"/>' +
    '<circle cx="12" cy="12" r="4"/>' +
    '<circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>';

  /* EL ÍCONO VA DELANTE DEL ARROBA, no detrás: se lee «Instagram
     @motorstats.ar», que es el orden en que se dice. Detrás parecía un
     botón suelto al final de la línea. */
  const IG_CON_ICONO = ICONO_IG + ' ' + esc(ARROBA);
  /* El sobre, con el mismo trazo que el de Instagram: los dos íconos del
     pie se leen como un par. */
  const ICONO_MAIL = '<svg class="pie-ig" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
    '<rect x="3" y="5" width="18" height="14" rx="2"/>' +
    '<path d="M3.5 6.5 12 13l8.5-6.5"/></svg>';

  /**
   * El pie del PDF. LLEVA LA FECHA y el de pantalla no.
   *
   * Un informe se comparte, se archiva y se mira semanas después: sin
   * fecha no se sabe de qué corte habla, y ese es justamente el dato que
   * lo vuelve auditable. En la web no: ahí la fecha es SIEMPRE hoy, así
   * que no informa nada y ocupa la línea del pie.
   */
  /* DISCRETO (2026-10-19, pedido del club): el logo, la fecha y los dos
     íconos oficiales —correo e Instagram— sin el texto del mail ni el
     arroba. Siguen SIN enlace, como antes: en papel un `mailto:` no se
     toca. El dato completo va en su title y su aria-label. */
  function pieInforme(fecha) {
    return '<span class="pie-bloque">' +
      '<img src="' + LOGO + '" alt="' + esc(MARCA) + '" width="14" height="14" class="pie-logo">' +
      '<span class="pie-fecha">· Generado el ' + esc(fecha || fechaHoy()) + '</span>' +
      '<span class="pie-icono" title="' + esc(MAIL) + '" aria-label="Correo ' + esc(MAIL) + '">' + ICONO_MAIL + '</span>' +
      '<span class="pie-icono" title="' + esc(ARROBA) + '" aria-label="Instagram ' + esc(ARROBA) + '">' + ICONO_IG + '</span>' +
      '</span>';
  }

  /* ===================================================================
     EL PIE INSTITUCIONAL, EN TODAS LAS HOJAS

     `pieInforme()` arma el contenido y va EN EL FLUJO: sale una vez, al
     final, o sea en la última hoja. Con informes de ocho páginas eso
     deja siete sin firmar, y una hoja suelta de un PDF compartido no
     dice de dónde salió.

     Éste es el mismo contenido montado en un nodo APARTE, hijo directo
     del `<body>`, que en `@media print` va `position: fixed; bottom: 0`.
     En medios paginados un elemento fijo se repite en CADA hoja: es el
     mecanismo estándar y no hace falta contar páginas a mano.

     VA COLGADO DEL BODY Y NO DENTRO DEL CONTENEDOR DE SALIDA, y esto no
     es cosmético: `position: fixed` se ancla al primer ancestro con
     `transform`, `filter` o `contain`, y adentro de una card con
     `backdrop-filter` dejaría de repetirse sin ningún síntoma.

     El `.informe-pie` del flujo se esconde al imprimir (ver el CSS): si
     no, la última hoja saldría con dos.
     =================================================================== */
  const ID_PIE = 'pieMotorStats';

  /**
   * Deja el pie institucional listo para imprimir. Idempotente: llamarla
   * dos veces no apila dos pies.
   *
   * LA FECHA SE CALCULA ACÁ, en el momento de imprimir, y no al armar el
   * documento: entre que se abre el modal y se toca Generar puede pasar
   * la medianoche, y un informe fechado ayer no se puede auditar.
   */
  function inyectarPieMotorStats(fecha) {
    if (typeof document === 'undefined') return null;
    let n = document.getElementById(ID_PIE);
    if (!n) {
      n = document.createElement('div');
      n.id = ID_PIE;
      n.className = 'pie-motorstats';
      n.setAttribute('aria-hidden', 'true');   // es una firma, no contenido
      document.body.appendChild(n);
    }
    /* LA FIRMA VA EN UNA BARRA INTERIOR, y el elemento fijo cubre la
       hoja entera. Ver el comentario del CSS: es lo que saca la
       posicion de la firma de la resolucion de `bottom: 0`. */
    n.innerHTML = '<div class="pie-motorstats-barra">'
      + pieInforme(fecha) + '</div>';
    /* Al final del body a propósito: si otro nodo se agrega después, el
       pie tiene que seguir siendo el último para que el z-index no
       dependa del orden de inserción. */
    if (n.parentNode === document.body && document.body.lastChild !== n) {
      document.body.appendChild(n);
    }
    return n;
  }

  /**
   * El pie, para MIRARLO en pantalla antes de generar.
   *
   * Existe porque el pie solo se ve al imprimir, asi que «¿quedo
   * aplicado?» no se podia contestar sin generar un PDF y auditarlo — y
   * eso convirtio una entrega en tres idas y vueltas. Con la vista
   * previa la respuesta se lee en el modal.
   *
   * Usa el MISMO `pieInforme()` que se imprime: una maqueta aparte
   * mentiria en cuanto una de las dos cambie, que es el bug del rol
   * funcional (punto 8).
   *
   * Trae ademas la VERSION de assets, que es el diagnostico de treinta
   * segundos de la trampa del cache (punto 2): si dice una vieja, lo que
   * se va a imprimir es codigo viejo.
   */
  function pieVistaPrevia() {
    let v = '';
    try {
      const n = (typeof document !== 'undefined') && document.getElementById('asset-version');
      v = (n && n.textContent) ? n.textContent.trim() : '';
    } catch (e) { /* sin DOM, se muestra sin version */ }
    return '<div class="pie-previa">'
      + '<span class="pie-previa-rotulo" id="pieVersionRotulo">'
      + 'Asi se firma cada hoja del PDF'
      + (v ? ' \u00b7 ' + esc(v) : '') + '</span>'
      + '<span class="pie-previa-caja">' + pieInforme() + '</span>'
      + '</div>';
  }

  /**
   * ¿EL NAVEGADOR TIENE LA ULTIMA VERSION?
   *
   * `index.html` NO lleva `?v=` —es el archivo que trae el CSS y el mapa
   * de versiones— asi que cuando queda cacheado, en el navegador o en el
   * CDN de Pages (`max-age=600`), la app entera se queda en la entrega
   * anterior SIN NINGUN SINTOMA. El pie institucional costo tres vueltas
   * justo por esto: el club imprimia con codigo viejo y el PDF salia
   * distinto del que se habia medido, sin nada que lo dijera.
   *
   * Se comprueba AL ABRIR EL MODAL DE EXPORTACION y no en el arranque:
   * es el momento en que la version importa —de ahi sale el PDF— y es un
   * gesto del usuario, asi que la peticion de mas no esta en el camino
   * critico del primer pintado (punto 5 bis).
   *
   * FALLA EN SILENCIO. Sin red, en `file://` o con un `index.html` que no
   * se pueda leer, no se dice nada: un aviso de version que aparece
   * porque fallo una peticion es peor que no tener aviso.
   */
  function versionCargada() {
    try {
      const n = (typeof document !== 'undefined') && document.getElementById('asset-version');
      const m = n && n.textContent && n.textContent.match(/v(\d+)/);
      return m ? parseInt(m[1], 10) : null;
    } catch (e) { return null; }
  }

  function comprobarVersionPublicada(alSaber) {
    const local = versionCargada();
    if (local == null || typeof fetch === 'undefined') return;
    /* El cache-buster va en la URL Y en el modo de fetch: el CDN responde
       por URL y el navegador por su propia politica, y hacen falta los dos
       para no volver a leer la copia vieja que justamente se esta
       tratando de detectar. */
    fetch('index.html?cb=' + Date.now(), { cache: 'no-store' })
      .then(r => (r && r.ok) ? r.text() : null)
      .then(txt => {
        if (!txt) return;
        let remota = null;
        const re = /\?v=(\d+)/g;
        let m;
        while ((m = re.exec(txt))) {
          const n = parseInt(m[1], 10);
          if (remota == null || n > remota) remota = n;
        }
        if (remota == null) return;
        const dato = { local: local, remota: remota, atrasada: remota > local };
        if (typeof alSaber === 'function') alSaber(dato);
        else avisarVersion(dato);
      })
      .catch(() => { /* sin red no se opina sobre la version */ });
  }

  /** Reescribe el rotulo de la vista previa cuando el navegador quedo atras. */
  function avisarVersion(dato) {
    if (!dato || !dato.atrasada || typeof document === 'undefined') return;
    const n = document.getElementById('pieVersionRotulo');
    if (!n) return;
    n.classList.add('pie-previa-atrasada');
    n.textContent = '\u26a0 Hay una version mas nueva (v' + dato.remota + ') y este'
      + ' navegador tiene la v' + dato.local + '. Recarga con Ctrl+F5 antes de'
      + ' generar: el PDF sale con el codigo que esta cargado.';
  }

  /* ===================================================================
     EL DIAGNOSTICO DEL PIE · lo que no se puede medir desde acá

     El pie se repite hoja por hoja porque es `position: fixed` colgado
     del `body`. Eso se rompe de exactamente tres maneras, y ninguna deja
     un error en consola:

       1. el nodo no llega a inyectarse;
       2. la REGLA de `@media print` no está en el CSS que el navegador
          tiene cargado —`index.html` no lleva `?v=`, así que su `<style>`
          es justo lo que se queda viejo cuando el CDN cachea (punto 2);
       3. un ancestro del pie declara `transform`, `filter`, `perspective`,
          `contain`, `will-change` o `backdrop-filter`, y entonces el
          `fixed` se ancla A ESE ELEMENTO en vez de a la hoja: el pie deja
          de repetirse y aparece una sola vez, o en ninguna.

     Las tres se pueden preguntar EN VIVO, en el navegador de quien
     imprime. Existe porque el defecto se reportó cuatro veces sin poder
     reproducirse de este lado: cuando no se puede medir el caso, hay que
     darle al otro lado la forma de medirlo.
     =================================================================== */

  /** Los ancestros del pie son SIEMPRE `body` y `html`: cuelga del body. */
  function ancestrosQueRompenElPie() {
    const rompen = [];
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return rompen;
    const props = ['transform', 'filter', 'perspective', 'contain',
                   'willChange', 'backdropFilter'];
    [document.body, document.documentElement].forEach(e => {
      if (!e) return;
      let c;
      try { c = getComputedStyle(e); } catch (x) { return; }
      props.forEach(k => {
        const v = c[k];
        if (v && v !== 'none' && v !== 'auto' && v !== 'normal') {
          rompen.push(e.tagName.toLowerCase() + ' ' + k + ': ' + v);
        }
      });
    });
    return rompen;
  }

  /**
   * Busca la regla de `.pie-motorstats` DENTRO de un `@media print` en el
   * CSS que el navegador tiene cargado de verdad. Es la unica forma de
   * saber, desde la pagina, si el `<style>` que llego es el de esta
   * entrega o el que quedo cacheado.
   */
  function reglaPieImpresion() {
    if (typeof document === 'undefined' || !document.styleSheets) return null;
    const mirar = (reglas, enPrint) => {
      for (let i = 0; i < reglas.length; i++) {
        const r = reglas[i];
        if (r.media && r.cssRules) {
          const esPrint = enPrint || /print/i.test(r.conditionText || r.media.mediaText || '');
          const hallado = mirar(r.cssRules, esPrint);
          if (hallado) return hallado;
          continue;
        }
        if (r.cssRules && !r.selectorText) {
          const hallado = mirar(r.cssRules, enPrint);
          if (hallado) return hallado;
          continue;
        }
        if (!enPrint || !r.selectorText) continue;
        if (!/\.pie-motorstats(\s|,|$|\{)/.test(r.selectorText + ' ')) continue;
        if (!r.style || !r.style.getPropertyValue('position')) continue;
        return { selector: r.selectorText,
                 position: r.style.getPropertyValue('position'),
                 bottom: r.style.getPropertyValue('bottom'),
                 display: r.style.getPropertyValue('display'),
                 fontSize: r.style.getPropertyValue('font-size') };
      }
      return null;
    };
    for (let h = 0; h < document.styleSheets.length; h++) {
      let reglas;
      /* Una hoja de otro origen —la de las tipografias— lanza al leer
         `cssRules`. Se saltea: no es la nuestra. */
      try { reglas = document.styleSheets[h].cssRules; } catch (e) { continue; }
      if (!reglas) continue;
      const hallado = mirar(reglas, false);
      if (hallado) return hallado;
    }
    return null;
  }

  /** Las tres reglas de ocultado tienen que exceptuar al pie. */
  function excepcionesDelPie() {
    const modos = ['modo-impresion', 'modo-ficha-print', 'modo-ranking-print'];
    const falta = [];
    if (typeof document === 'undefined' || !document.styleSheets) return falta;
    let texto = '';
    const juntar = (reglas) => {
      for (let i = 0; i < reglas.length; i++) {
        const r = reglas[i];
        if (r.selectorText) texto += r.selectorText + '|';
        if (r.cssRules) juntar(r.cssRules);
      }
    };
    for (let h = 0; h < document.styleSheets.length; h++) {
      try { if (document.styleSheets[h].cssRules) juntar(document.styleSheets[h].cssRules); }
      catch (e) { /* otro origen */ }
    }
    modos.forEach(m => {
      /* OJO: el CSSOM de Chrome serializa `> *:not(...)` SIN el universal,
         o sea `> :not(...)`. Exigir el `*` da un falso positivo que
         denunciaria las tres reglas estando bien. Medido en el navegador. */
      const re = new RegExp('body\\.' + m + ' > [^|]*pie-motorstats');
      if (!re.test(texto)) falta.push(m);
    });
    return falta;
  }

  /**
   * La foto completa. `ok` es falso si algo de lo que hace que el pie se
   * repita no esta en su lugar EN ESTE NAVEGADOR.
   */
  function diagnosticarPie() {
    const regla = reglaPieImpresion();
    const rompen = ancestrosQueRompenElPie();
    const falta = excepcionesDelPie();
    const motivos = [];
    if (!regla) motivos.push('el CSS cargado no trae la regla de impresion del pie');
    else if (regla.position !== 'fixed') motivos.push('la regla del pie no es position: fixed');
    if (rompen.length) motivos.push('un ancestro rompe el fixed (' + rompen.join(', ') + ')');
    if (falta.length) motivos.push('sin excepcion en ' + falta.join(', '));
    return { ok: motivos.length === 0, version: versionCargada(),
             regla: regla, ancestros: rompen, sinExcepcion: falta, motivos: motivos };
  }

  /** Lo saca. Va en la misma limpieza que el resto de la exportación. */
  function quitarPieMotorStats() {
    if (typeof document === 'undefined') return;
    const n = document.getElementById(ID_PIE);
    if (n) n.remove();
  }

  /**
   * El mismo pie, con los enlaces vivos. Para la pantalla, no para el PDF.
   *
   * En papel un `mailto:` no se puede tocar y el subrayado solo ensucia,
   * así que la versión impresa deja el texto pelado. Acá sí se puede
   * escribir o abrir el perfil de un click.
   */
  /**
   * El pie de PANTALLA. SIN fecha, con los enlaces vivos.
   *
   * La fecha de generación en la web es siempre la de hoy: no dice nada
   * de lo que se está mirando y confundía con la actualización de los
   * datos, que es otra cosa y vive en el pie del menú. En el PDF sí va,
   * porque ese archivo se comparte y se mira semanas después.
   *
   * En papel un `mailto:` no se puede tocar y el subrayado solo ensucia;
   * acá sí se puede escribir o abrir el perfil de un clic.
   */
  function pieWeb() {
    return '<span class="pie-bloque">' +
      '<img src="' + LOGO + '" alt="" width="14" height="14" class="pie-logo">' +
      '<span class="pie-marca">' + esc(MARCA) +
      '<sup class="pie-marca-sup">AR</sup></span> · ' +
      '<a href="mailto:' + MAIL + '" class="pie-enlace">' + esc(MAIL) + '</a> | ' +
      '<a href="' + INSTAGRAM + '" target="_blank" rel="noopener noreferrer" ' +
        'class="pie-enlace">' + IG_CON_ICONO + '</a>' +
      '</span>';
  }

  /** Devuelve las imágenes a su ruta original después de imprimir. */
  /* =====================================================================
     NOMBRE DEL ARCHIVO PDF

     Las cuatro exportaciones usan `window.print()`, así que el nombre que
     Chrome propone en "Guardar como PDF" es el `document.title` — que
     hasta acá decía siempre lo mismo ("Deportivo La Plata · Panel de
     Scouting"). El DT terminaba con una carpeta de archivos homónimos y
     tenía que abrirlos para saber cuál era cuál.

     El nombre se arma acá, en un solo lugar, y no en cada exportación:
     cinco copias de la misma sanitización terminan divergiendo, que es el
     bug que ya tuvo el rol funcional (punto 8).
     ===================================================================== */

  /* Los prohibidos son la UNIÓN de lo que rechaza cada sistema, no la
     intersección: un informe se comparte por WhatsApp y termina abierto en
     Windows, en Mac y en Android. Alcanza con que UNO lo rechace para que
     el archivo no se pueda guardar.

       · `/` lo rechazan los tres,
       · `\ : * ? " < > |` los rechaza Windows,
       · los de control (0x00-0x1F) rompen en cualquier lado. */
  const PDF_PROHIBIDOS = /[\/\\:*?"<>|\u0000-\u001F]/g;

  /* Nombres de dispositivo de MS-DOS que Windows SIGUE reservando: un
     archivo llamado `CON.pdf` o `AUX.pdf` no se puede crear, y el error que
     tira el navegador no explica por qué. Es rebuscado hasta que un equipo
     se llama así. */
  const PDF_RESERVADOS = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

  /* Techo de largo. No es el límite real del sistema (255 bytes en la
     mayoría) sino uno cómodo: un nombre de 200 caracteres se corta en la
     lista de archivos y deja de servir para lo único que sirve, que es
     reconocerlo de un vistazo. */
  const PDF_LARGO_MAX = 120;

  /**
   * Limpia un nombre para que sirva de nombre de archivo en cualquier
   * sistema. Pura: no toca el documento ni depende de él.
   *
   * @param {string} nombre    el candidato
   * @param {string} respaldo  qué usar si no queda nada utilizable
   */
  function sanearNombreArchivo(nombre, respaldo) {
    const fallback = String(respaldo === undefined || respaldo === null || respaldo === ''
      ? 'Informe' : respaldo);

    let t = String(nombre === undefined || nombre === null ? '' : nombre);

    /* Los prohibidos se reemplazan por un ESPACIO y no por vacío: sin eso
       "ATENAS/PLATENSE" quedaba "ATENASPLATENSE", que es un equipo que no
       existe. Un espacio conserva que eran dos cosas. */
    t = t.replace(PDF_PROHIBIDOS, ' ');

    /* Separadores flotantes: al sacar un prohibido queda " -  - " en el
       medio. Se colapsan a uno solo, y los de las puntas se van. */
    t = t.replace(/\s+/g, ' ')
      .replace(/\s*([-–·])\s*(?:[-–·]\s*)+/g, ' $1 ')
      .replace(/^[\s\-–·.]+/, '')
      /* Los puntos del final van con los espacios: Windows los descarta en
         silencio, así que "Ficha Atenas ." se guardaría como otro archivo
         del que el usuario escribió. */
      .replace(/[\s\-–·.]+$/, '');

    if (!t) return fallback;
    if (PDF_RESERVADOS.test(t)) t = t + ' (informe)';

    if (t.length > PDF_LARGO_MAX) {
      const corte = t.slice(0, PDF_LARGO_MAX);
      const esp = corte.lastIndexOf(' ');
      /* Se corta por palabra si hay una cerca; si no, duro. Cortar siempre
         por palabra dejaría un nombre de 3 letras cuando alguien pega un
         párrafo sin espacios. */
      t = (esp > PDF_LARGO_MAX * 0.6 ? corte.slice(0, esp) : corte)
        .replace(/[\s\-–·.]+$/, '');
    }
    return t || fallback;
  }

  /**
   * "RUSSO NOWOSIELSKI, JUAN CRUZ" → "Juan Cruz Russo Nowosielski".
   *
   * La planilla escribe APELLIDO, NOMBRE y todo en mayúsculas; un archivo
   * se busca por el nombre como se dice en voz alta. Es el mismo giro que
   * ya hace `inicialesJugador()` para la insignia del scatter.
   *
   * NO se inventan acentos: si la planilla escribe "PEREZ" el archivo dice
   * "Perez". Un dato que no está no se completa a ojo — misma regla que el
   * resto del proyecto.
   */
  function nombrePersona(crudo) {
    const t = String(crudo === undefined || crudo === null ? '' : crudo).trim();
    if (!t) return '';
    const partes = t.indexOf(',') !== -1
      ? (() => {
        const p = t.split(',');
        return [p.slice(1).join(' ').trim(), p[0].trim()].filter(Boolean);
      })()
      : [t];
    return partes.join(' ')
      .replace(/\s+/g, ' ')
      .toLowerCase()
      /* Se capitaliza después de espacio, guión o apóstrofe: "O'CONNOR" y
         "SAINT-JEAN" son una palabra sola con dos mayúsculas. */
      .replace(/(^|[\s\-'’])([a-záéíóúüñ])/g, (m, sep, c) => sep + c.toUpperCase());
  }

  /* Las cuatro convenciones, en un solo lugar. Cada una devuelve el nombre
     YA saneado y con su respaldo: una vista a medio cargar no puede dejar
     el archivo sin nombre, y un genérico limpio es mejor que el título de
     la app repetido diez veces. */
  const PDF_NOMBRES = {
    /* Ficha de jugador → "Juan Pérez" */
    jugador: (d) => sanearNombreArchivo(nombrePersona(d && d.jugador), 'Ficha_Jugador'),

    /* Ficha de fichaje (punto 87) → "Fichaje Juan Pérez". Distinta de la
       ficha del jugador: se manda afuera del club y el nombre lo dice. */
    fichaje: (d) => {
      const n = nombrePersona(d && d.jugador);
      return sanearNombreArchivo(n ? 'Fichaje ' + n : '', 'Ficha_Fichaje');
    },

    /* Informe pre-partido → "Scouting vs Atenas" */
    scouting: (d) => {
      const r = d && d.rival ? nombreEquipoPdf(d.rival) : '';
      return sanearNombreArchivo(r ? 'Scouting vs ' + r : '', 'Informe_Scouting');
    },

    /* Pack PLANTEL (2026-10-18) → "Plantel Reconquista" */
    plantel: (d) => {
      const e = d && d.equipo ? nombreEquipoPdf(d.equipo) : '';
      return sanearNombreArchivo(e ? 'Plantel ' + e : '', 'Pack_Plantel');
    },

    /* Ficha de equipo → "Ficha Reconquista" */
    equipo: (d) => {
      const e = d && d.equipo ? nombreEquipoPdf(d.equipo) : '';
      return sanearNombreArchivo(e ? 'Ficha ' + e : '', 'Ficha_Equipo');
    },

    /* Post-partido. NO estaba en la convención pedida y se agrega por la
       misma razón que las otras: es la cuarta exportación y dejarla con el
       nombre del navegador la volvía la única sin identificar. El marcador
       NO entra en el nombre —el archivo se busca por el cruce, no por el
       resultado— pero sí la fecha, que es lo que separa la ida de la
       vuelta contra el mismo rival. */
    partido: (d) => {
      const l = d && d.local ? nombreEquipoPdf(d.local) : '';
      const v = d && d.visitante ? nombreEquipoPdf(d.visitante) : '';
      if (!l || !v) return sanearNombreArchivo('', 'Informe_Partido');
      const f = d.fecha ? ' - ' + String(d.fecha).replace(/\//g, '-') : '';
      return sanearNombreArchivo(l + ' vs ' + v + f, 'Informe_Partido');
    },

    /* Dashboard y tabla de posiciones → "Deportivo La Plata - Primera - Resumen" */
    resumen: (d) => {
      const partes = [d && d.club, d && d.categoria, 'Resumen']
        .map(x => String(x === undefined || x === null ? '' : x).trim())
        .filter(Boolean);
      /* Con el club solo, "Club - Resumen" ya identifica; sin ninguno de
         los dos el genérico dice más que un guión suelto. */
      return sanearNombreArchivo(partes.length > 1 ? partes.join(' - ') : '', 'Resumen');
    },
  };

  /* Los equipos vienen como `ATENAS 'A' - MM` o ya limpios según de dónde
     salgan. Para el archivo se saca la comilla decorativa y se deja el
     nombre como se lo nombra. El sufijo de categoría ya lo recortó
     `limpiarNombre()` río arriba; acá no se vuelve a adivinar. */
  function nombreEquipoPdf(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/['’]/g, '').replace(/\s+/g, ' ').trim();
  }

  /**
   * El nombre de archivo para una exportación. Puro.
   * @param {string} tipo  jugador | scouting | equipo | partido | resumen
   */
  function nombrePdf(tipo, datos) {
    const f = PDF_NOMBRES[tipo];
    return f ? f(datos || {}) : sanearNombreArchivo('', 'Informe');
  }

  /* El título que había antes de la exportación. Vive acá y no en una
     variable local porque las llamadas se pueden pisar: si `tituloPdf()`
     corriera dos veces sin un `afterprint` en el medio, la segunda tomaría
     como "original" el nombre que puso la primera y la pestaña del
     navegador quedaría con el nombre de un informe para siempre. */
  let pdfTituloPrevio = null;

  /**
   * Deja el `document.title` con el nombre del informe justo antes de
   * imprimir, y lo devuelve a su lugar al terminar.
   *
   * La restauración cuelga de `afterprint` y NO de un `setTimeout` ciego,
   * por el mismo motivo que la limpieza de las otras exportaciones: si el
   * diálogo tarda en abrir, el título ya volvió atrás y el archivo sale con
   * el nombre genérico. El timeout queda de respaldo porque `afterprint` no
   * llega siempre (pasa al cancelar en algunos navegadores).
   *
   * @returns {Function} restaurar — para llamarla a mano si hace falta.
   */
  function tituloPdf(nombre) {
    if (typeof document === 'undefined') return function () {};
    const limpio = sanearNombreArchivo(nombre, 'Informe');
    if (pdfTituloPrevio === null) pdfTituloPrevio = document.title;
    document.title = limpio;
    /* La telemetría del pase de cortesía (Fase 2): todas las exportaciones
       pasan por acá, así que es el único lugar donde contarlas. */
    if (typeof SGADD_CORTESIA !== 'undefined') { try { SGADD_CORTESIA.registrar('export', limpio); } catch (e) {} }

    const restaurar = () => {
      if (pdfTituloPrevio === null) return;
      document.title = pdfTituloPrevio;
      pdfTituloPrevio = null;
      if (typeof window !== 'undefined') window.removeEventListener('afterprint', restaurar);
      clearTimeout(respaldo);
    };
    if (typeof window !== 'undefined') window.addEventListener('afterprint', restaurar);
    const respaldo = setTimeout(restaurar, 60000);
    return restaurar;
  }

  /* BOTÓN «VOLVER ARRIBA» (2026-10-26). Flecha flotante que aparece al bajar
     y sube suave al tope de la página. Idempotente (un solo nodo), con
     `prefers-reduced-motion` salta sin animar y no se imprime. El CSS
     (.subir-arriba) va a mano en el <style> del index.html. */
  function montarSubir() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function' || typeof document.getElementById !== 'function'
      || !document.body || document.getElementById('subirArriba')) return null;
    const b = document.createElement('button');
    b.id = 'subirArriba'; b.type = 'button'; b.className = 'subir-arriba no-imprimir';
    b.setAttribute('aria-label', 'Volver al inicio de la página'); b.title = 'Volver arriba';
    b.textContent = '↑';
    b.addEventListener('click', () => {
      const quieta = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: quieta ? 'auto' : 'smooth' });
    });
    document.body.appendChild(b);
    const ver = () => b.classList.toggle('subir-visible', (window.pageYOffset || document.documentElement.scrollTop || 0) > 400);
    window.addEventListener('scroll', ver, { passive: true });
    ver();
    return b;
  }
  /* Un `document` de mentira (los tests) no trae lo necesario: no se monta y no rompe. */
  try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarSubir);
      else montarSubir();
    }
  } catch (e) { /* sin botón: la página sigue igual */ }

  /** ¿Hay una exportación que ya nombró el archivo? La usa el respaldo de
      Ctrl+P para no pisar un nombre que una exportación puso a propósito. */
  function tituloPdfActivo() { return pdfTituloPrevio !== null; }

  /* =====================================================================
     PANTALLA DE ACCESO · lo que ve quien no llega

     Un solo componente para los dos casos, porque son el mismo gesto —
     decir por qué no y qué hacer al respecto— y con dos se desincronizan.
     Lo que cambia es el MOTIVO, y de eso depende el texto: "no tenés
     permiso" cuando en realidad falta el plan manda al DT a pedirle acceso
     a alguien en vez de mejorar el plan.

     Es un empty state, no un error (punto 14): tiene su acción y no deja
     al usuario en una pantalla en blanco.
     ===================================================================== */
  const SIN_ACCESO_MAIL = 'motorstats.ar@gmail.com';

  /* EL CLIENTE QUE NO SE ENCUENTRA A SÍ MISMO.

     Si `equipoAsignado` no matchea con ningún equipo del libro, el picker
     queda vacío y la sección se ve rota. Pasa por una razón concreta: la
     comilla de `RECONQUISTA 'A'` NO es decorativa —distingue el A del B— y
     `claveEquipo()` la conserva, así que un cliente dado de alta como
     `RECONQUISTA` a secas no reconoce a `RECONQUISTA 'A'`.

     Es un error de CONFIGURACIÓN y hay que decirlo con esas palabras: una
     grilla vacía manda al DT a reportar que el panel no anda. */
  function avisoSinEquipo(lista) {
    if (typeof SGADD_AUTH === 'undefined') return '';
    const propio = SGADD_AUTH.equipoPropio();
    if (!propio) return '';
    if (SGADD_AUTH.equiposVisibles(lista || []).length) return '';
    return aviso('Tu equipo no está en esta categoría',
      /* `aviso()` ya escapa su texto: escapar acá lo haría dos veces y el
         nombre saldría con entidades a la vista. */
      'La sesión está asignada a «' + propio + '» y este libro no trae ningún equipo con ese '
      + 'nombre. Puede ser que la categoría abierta no sea la tuya, o que el nombre asignado no '
      + 'coincida con el de la planilla (ojo con la letra del equipo: A y B son distintos). '
      + 'Escribile a motorstats.ar@gmail.com.', 'aviso');
  }

  /**
   * El botón que convierte un "no" en un pedido.
   *
   * El asunto va armado: un `mailto:` vacío deja al DT escribiendo el
   * pedido desde cero y la mitad no lo manda. Y vive acá porque lo usan
   * la pantalla entera (`sinAcceso`) y los bloques bloqueados adentro de
   * una pantalla que sí se abre — con dos copias, el día que cambie el
   * mail una se queda vieja y ese pedido no llega a ninguna parte.
   */
  function pedirPlan(plan, etiqueta) {
    const nombre = esc(plan || 'Pro');
    const asunto = encodeURIComponent('SGADD · Quiero el Plan ' + (plan || 'Pro'));
    return `<a href="mailto:${SIN_ACCESO_MAIL}?subject=${asunto}"
      class="inline-block text-xs font-semibold uppercase tracking-wider rounded px-4 py-2 bg-accent text-base hover:opacity-90">
      ${etiqueta ? esc(etiqueta) : 'Pedir el Plan ' + nombre}</a>`;
  }

  function sinAcceso(o) {
    const op = o || {};
    const seccion = op.seccion || 'esta sección';
    const esPlan = op.motivo === 'REQUIERE_PLAN';
    /* Un SERVICIO por invitación (Fichajes, punto 87): no es interno ni se
       compra subiendo de plan. Decir cualquiera de las dos cosas mandaría
       al usuario a pedir lo que no corresponde. */
    const esServicio = op.motivo === 'REQUIERE_SERVICIO';
    const plan = op.plan === 'PRO' ? 'Pro' : op.plan || 'Pro';

    const titulo = esPlan
      ? seccion + ' está en el Plan ' + plan
      : esServicio ? seccion + ' es un servicio por invitación'
      : seccion + ' es de uso interno';
    /* Cada sección de pago describe LO SUYO: con un texto único, Ciclos ofrecía
       el informe pre-partido. El de por defecto es el de Scouting. */
    const PITCH = {
      Ciclos: 'Cada cuatro partidos, un informe de qué cambió en el equipo: resultados, ORTG, DRTG, '
        + 'los 4 factores y de dónde salió la diferencia. Tu plan actual no lo incluye.',
    };
    const cuerpo = esServicio
      ? 'Se habilita por mail, torneo por torneo, desde la administración de MotorStats. '
        + 'Si lo contrataste y no lo ves, escribí a motorstats.ar@gmail.com con el mail con el que entrás.'
      : esPlan
      ? PITCH[seccion] || 'El informe pre-partido arma el plan defensivo del cruce: marcas por jugador, '
        + 'perfil de defensor sugerido, claves estratégicas y el PDF listo para la charla. '
        + 'Tu plan actual no lo incluye.'
      : 'Esta pantalla es de administración del sistema y no forma parte de los planes. '
        + 'Todo lo que necesitás para el análisis está en Principal, Clasificación, Equipos y Jugadores.';

    const accion = esPlan
      ? pedirPlan(plan)
      : `<button onclick="navigate('principal')"
           class="text-xs font-semibold uppercase tracking-wider rounded px-4 py-2 border border-hairline hover:bg-surface2 transition-colors">
           Volver a Principal</button>`;

    return `
      <div class="card rounded-xl p-6 sm:p-8 border border-hairline text-center">
        <div class="text-3xl mb-2" aria-hidden="true">${esPlan ? '⭐' : '🔒'}</div>
        <h3 class="font-display uppercase tracking-wide text-sm text-ink mb-2">${esc(titulo)}</h3>
        <p class="text-xs text-muted max-w-lg mx-auto mb-5">${esc(cuerpo)}</p>
        ${accion}
      </div>`;
  }

  function restaurarImagenes(raiz) {
    const cont = typeof raiz === 'string' ? document.querySelector(raiz) : raiz;
    if (!cont) return;
    Array.prototype.forEach.call(cont.querySelectorAll('img[data-src]'), (img) => {
      img.setAttribute('src', img.getAttribute('data-src'));
      img.removeAttribute('data-src');
    });
  }

  /**
   * Corre un repintado CONSERVANDO EL FOCO Y EL CURSOR.
   *
   * Hay repintados que no dispara el usuario: los escudos que llegan tarde
   * repintan la sección actual (punto 6) y el catálogo que llega después
   * del primer pintado repinta el Panel Master. Los dos reconstruyen los
   * inputs con `innerHTML`, así que el campo que se estaba escribiendo se
   * destruye y la letra siguiente va al vacío — sin ningún error.
   *
   * Medido en Chrome real con el alta de clientes (2026-09-11): el foco se
   * perdió en la 8.ª letra de un nombre, justo cuando entraron los
   * escudos. El test sobre un DOM de mentira no lo podía ver: no hay
   * escudos que lleguen tarde.
   *
   * Se reenfoca el nodo NUEVO que tenga el mismo `id`, con el cursor en la
   * misma posición. Sirve para los campos que guardan su valor en el
   * estado de un módulo (el nodo nuevo nace con ese valor), que es la
   * regla de todos los formularios del panel: el valor nunca vive solo en
   * el DOM (punto 17).
   */
  function conservarFoco(repintar) {
    if (typeof document === 'undefined' || !document.activeElement) return repintar();
    const a = document.activeElement;
    const id = (a.id && /^(INPUT|TEXTAREA|SELECT)$/.test(String(a.tagName || ''))) ? a.id : null;
    let ini = null, fin = null;
    if (id) { try { ini = a.selectionStart; fin = a.selectionEnd; } catch (e) { /* un select no tiene cursor */ } }
    const r = repintar();
    if (id) {
      const n = document.getElementById(id);
      if (n && n !== a && document.activeElement !== n && typeof n.focus === 'function') {
        n.focus();
        try {
          if (ini != null && typeof n.setSelectionRange === 'function') n.setSelectionRange(ini, fin);
        } catch (e) { /* hay tipos de input sin selección */ }
      }
    }
    return r;
  }

  /* =====================================================================
     EL FONDO DE CADA ESCUDO SALE DE SU PROPIO DIBUJO (punto 89)

     Los escudos llegan de fuentes distintas: unos traen fondo propio, otros
     son un trazo OSCURO sobre transparente —sobre la card negra
     desaparecían— y otros un trazo BLANCO sobre transparente, que en el
     papel blanco del PDF desaparecen igual. Un fondo único no sirve: el
     blanco que salva al oscuro borra al blanco, y al revés.

     Así que se MIDE: al cargar, el escudo se dibuja en un canvas de 48 px
     y se lee la luminancia de sus píxeles visibles. Queda marcado en
     `data-tono` y el CSS hace el resto, en TODAS las vistas —grillas,
     tablas, Fichajes, scouting, los PDF— sin que cada módulo tenga que
     acordarse (son quince lugares que pintan escudos).

       opaco   casi sin transparencia: el escudo trae su fondo, no se toca
       oscuro  trazo oscuro sobre transparente → disco claro en pantalla
       claro   trazo claro sobre transparente  → disco oscuro en el papel
       medio   colores de luminancia media: se leen sobre los dos fondos

     Un escudo de OTRO origen ensucia el canvas y `getImageData` lanza: se
     queda sin marca y se ve como hasta ahora. Nunca rompe la carga.
     ===================================================================== */

  /** Luminancia relativa (WCAG) de un color sRGB 0-255. */
  function luminancia(r, g, b) {
    const c = [r, g, b].map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  /**
   * El tono de un escudo a partir de sus píxeles RGBA. PURA: la usa el
   * navegador con un canvas y el test con un arreglo armado a mano.
   * Devuelve 'opaco' | 'oscuro' | 'claro' | 'medio', o null si no hay nada
   * visible que medir.
   */
  function tonoDePixeles(data) {
    if (!data || !data.length) return null;
    let total = 0, transparentes = 0, visibles = 0, sumaLum = 0, oscuros = 0, claros = 0;
    for (let i = 0; i + 3 < data.length; i += 4) {
      total++;
      const a = data[i + 3];
      if (a < 32) { transparentes++; continue; }
      if (a < 128) continue;
      visibles++;
      const l = luminancia(data[i], data[i + 1], data[i + 2]);
      sumaLum += l;
      if (l < 0.12) oscuros++;
      else if (l > 0.6) claros++;
    }
    if (!visibles) return null;
    /* Menos del 4 % transparente: el escudo trae su propio fondo, y ese
       fondo ya le da el contraste. */
    if (transparentes / total < 0.04) return 'opaco';
    const media = sumaLum / visibles;
    /* 45 % y no 50 %: medido con los 36 escudos del repo, Villa Elisa
       (gris oscuro sobre transparente, ilegible en la card) da 53 % y
       quedaba del lado equivocado según cómo se muestreara la imagen. */
    if (oscuros / visibles > 0.45 || media < 0.15) return 'oscuro';
    if (claros / visibles > 0.6 || media > 0.6) return 'claro';
    return 'medio';
  }

  const TONOS = new Map();   // src -> tono, para no medir dos veces el mismo archivo

  /** ¿Esta imagen es un escudo? Los del pozo `logos/` y los que viven en
      un contenedor de escudo. El logo de MotorStats del pie, no. */
  function esEscudo(img) {
    if (!img || img.tagName !== 'IMG') return false;
    const src = img.currentSrc || img.src || '';
    if (/motorlogo/i.test(src)) return false;
    if (/\/logos\//.test(src)) return true;
    const p = img.parentElement;
    return !!(img.classList.contains('escudo-hub') || img.classList.contains('ficha-escudo')
      || (p && p.classList && p.classList.contains('escudo-aro')));
  }

  /** Mide un escudo ya cargado y lo marca con `data-tono`. */
  function tonoEscudo(img) {
    if (!esEscudo(img) || !img.naturalWidth) return null;
    const src = img.currentSrc || img.src;
    if (TONOS.has(src)) { const t = TONOS.get(src); if (t) img.dataset.tono = t; return t; }
    let tono = null;
    /* 48 px CON SUAVIZADO y SIN `willReadFrequently`. Con esa opción
       Chrome dibuja por software y reduce la imagen de otra forma: medido,
       el mismo escudo daba «medio» con ella y «oscuro» sin ella. La
       reducción suavizada promedia el dibujo en vez de quedarse con
       píxeles sueltos. */
    try {
      const L = 48;
      const c = document.createElement('canvas');
      c.width = L; c.height = L;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, L, L);
      tono = tonoDePixeles(ctx.getImageData(0, 0, L, L).data);
    } catch (e) { tono = null; }   // otro origen: canvas sucio, se queda como estaba
    TONOS.set(src, tono);
    if (tono) img.dataset.tono = tono;
    return tono;
  }

  /* UN listener en CAPTURA para todo el documento: `load` no burbujea, pero
     se puede capturar. Así alcanza a los escudos que cualquier módulo pinte
     después, sin engancharse a cada render (punto 20, la misma idea). */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('load', (ev) => {
      const t = ev.target;
      if (t && t.tagName === 'IMG') tonoEscudo(t);
    }, true);
  }

  return { esc, escJs, statCard, percentileBar, metricTable, textoPropio, fmtDelta, chipDeLectura, chipDeltaHtml, deltasRegular, teamPicker, tabs, selectorVentana, aviso, sinDatosTodavia, signoDelta, colorDelta, claseMasMenos,
    tonoDePixeles, tonoEscudo, esEscudo, luminancia,
    atributosFila, teclaActiva, teclaTabs, cargando, conservarFoco,
    embeberImagenes, restaurarImagenes, pieInforme, encabezadoInforme, contextoEncabezado, pieWeb, MAIL, INSTAGRAM, ARROBA, LOGO, fechaHoy, MARCA,
    inyectarPieMotorStats, quitarPieMotorStats, pieVistaPrevia, ID_PIE,
    versionCargada, comprobarVersionPublicada, avisarVersion,
    inyectarPieDeHoja, quitarPieDeHoja, CLASE_TABLA,
    diagnosticarPie, reglaPieImpresion, excepcionesDelPie,
    ancestrosQueRompenElPie,
    sanearNombreArchivo, nombrePersona, nombrePdf, tituloPdf, tituloPdfActivo, montarSubir,
    sinAcceso, pedirPlan, avisoSinEquipo };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_UI;
