/* =====================================================================
   SGADD · Play-by-play · quintetos, mapa de tiro, rotaciones, momentum y
   clutch (LABORATORIO)

   Punto 62 de CLAUDE.md. Los datos NO salen del libro: los arma
   `motorstats-ingestion` desde el play-by-play oficial de cada partido y
   los sirve `/api/v1/pbp`, que es donde vive el guard de la capa.

   Tres partes, como el resto del proyecto:

     html · mapaCard · jugador · mapa · diagnosticoZonas · diagnosticoJugador
     · cruceZonas · lecturaTactica · capaTiros · geometriaZonas
                           PURAS: se testean en Node sin DOM.
     montarPendientes(raiz) busca los `.pbp-montaje` que dejó una sección,
                           pide el paquete y lo pinta.
     activar(nodo, paq)    la interactividad: fila de zona <-> polígono,
                           tiros individuales de la zona, tooltip y
                           conmutadores. Por delegación en el bloque, así
                           sobrevive a repintar el mapa entero.

   LO QUE HAY QUE RESPETAR
   · La capa es de LABORATORIO: pestañas, cards y mapa del jugador se
     ofrecen solo si el servidor declara `pbp` en `alcance.capas`.
   · NET POR POSESIÓN PRIMERO en quintetos: PLAYS castiga al que gana el
     rebote ofensivo.
   · El «vs liga» es PUNTOS POR TIRO contra la liga EN ESE LUGAR, no el %:
     un hexágono al borde del arco mezcla dobles y triples.
   · LAS ZONAS SON GEOMETRÍA MEDIDA, no los polígonos de la plataforma:
     círculos y rayos desde el aro que reproducen la etiqueta de la
     plataforma en el 97,9 % de los tiros. Los parámetros viajan en el
     paquete (`liga.geometria`) y acá solo hay el respaldo.
   · Todo diagnóstico por zona se AJUSTA POR MUESTRA antes de comparar: la
     zona se acerca a la liga en proporción a los pocos tiros que tiene, así
     un 0/3 no pesa como un 1/8.
   · La muestra corta se MARCA (atenuado y ~), no se borra (punto 4).
   · Se escapa TODO lo que viene del paquete: son nombres de terceros.
   · La derecha del ATACANTE queda a la derecha del dibujo, con el aro
     arriba: «ala derecha» dice lo mismo en la tabla y en la cancha.
   ===================================================================== */
const SGADD_PBP = (function () {
  'use strict';

  const CAPA = 'pbp';
  const cache = new Map();
  const MIN_LIGA_HEX = 15;
  const HEX_R = 0.8;

  /* Respaldo de la geometría medida en motorstats-ingestion/src/pbp/avanzado.js.
     Manda la del paquete: son los MISMOS números, y si un día se recalibran
     ahí, el dibujo acompaña sin tocar este archivo. */
  const GEOMETRIA = {
    aro: [1.575, 7.5], r1: 2.35, r2: 4.8, triple: 6.75, esquina: 6.6, finEsquina: 2.99,
    anguloCorta: 31, anguloFrontal: 18, anguloFondo: 53, anguloEsquina: 71,
  };
  const ZONAS = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7', 'Z8', 'Z9', 'Z10', 'Z11', 'Z12', 'Z13', 'Z14'];

  const NOMBRES_ZONA = {
    Z1: 'Bajo el aro', Z2: 'Corta izquierda', Z3: 'Corta frontal', Z4: 'Corta derecha',
    Z5: 'Media fondo izquierdo', Z6: 'Media ala izquierda', Z7: 'Media frontal', Z8: 'Media ala derecha',
    Z9: 'Media fondo derecho', Z10: 'Triple esquina izquierda', Z11: 'Triple ala izquierda', Z12: 'Triple frontal',
    Z13: 'Triple ala derecha', Z14: 'Triple esquina derecha',
    'FRANJA-SUPERIOR': 'Fuera de las líneas', 'FRANJA-INFERIOR': 'Fuera de las líneas',
  };
  const FAMILIAS = [
    { id: 'aro', label: 'Bajo el aro' }, { id: 'corta', label: 'Media corta' },
    { id: 'mediaLateral', label: 'Media lateral' }, { id: 'mediaFrontal', label: 'Media frontal' },
    { id: 'tripleEsquina', label: 'Triple esquina' }, { id: 'tripleLateral', label: 'Triple lateral' },
    { id: 'tripleFrontal', label: 'Triple frontal' },
  ];

  /* ------------------------------------------------------------ formato */

  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v, dec) => (v === null || v === undefined || !isFinite(v) ? '—'
    : Number(v).toFixed(dec === undefined ? 1 : dec).replace('.', ','));
  const signo = (v, dec) => (v === null || v === undefined || !isFinite(v) ? '—'
    : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), dec === undefined ? (Number.isInteger(v) ? 0 : 1) : dec));
  const tonoMM = (v) => (v > 0 ? 'mm-pos' : v < 0 ? 'mm-neg' : '');
  /* Toda celda numérica en una línea: con la tabla angosta, «8-7» partido
     en «8-/7» es exactamente la superposición que se reportó. */
  const TD = 'px-2 py-1 font-mono text-xs whitespace-nowrap';
  const TH = 'text-[10px] uppercase tracking-wider text-muted whitespace-nowrap';

  /* «STEHLI, RAMIRO GERMAN» → «Stehli». El nombre completo va en el title. */
  function apellido(nombre) {
    const a = String(nombre || '').split(',')[0].trim().toLowerCase();
    return a.replace(/(^|[\s'-])([a-záéíóúñü])/g, (m, s, l) => s + l.toUpperCase());
  }
  const norm = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();

  function nombresDe(paq, ids) {
    return (ids || []).map((id) => { const j = paq.jugadores && paq.jugadores[id]; return j ? j.n : id; });
  }
  const nombreCorto = (paq, id) => apellido(paq.jugadores && paq.jugadores[id] ? paq.jugadores[id].n : id);
  function celdaCombo(paq, ids) {
    return `<td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap" title="${esc(nombresDe(paq, ids).join(' · '))}">`
      + esc((ids || []).map(id => nombreCorto(paq, id)).join(' · ')) + '</td>';
  }
  const subtitulo = (t) => `<h5 class="text-[11px] uppercase tracking-wider text-muted mb-1">${t}</h5>`;
  const vacio = (t) => `<p class="text-[11px] text-muted" data-pbp-vacio="1">${t}</p>`;

  /* Una sección colapsable. Al imprimir se abren todas (`beforeprint`, al pie). */
  function seccion(id, titulo, cuerpo, opciones) {
    const o = opciones || {};
    return `<details class="pbp-detalle mt-3" data-pbp-seccion="${esc(id)}"${o.subcard ? ` data-subcard="${esc(o.subcard)}"` : ''}${o.de ? ` data-subcard-de="${esc(o.de)}"` : ''}${o.abierta ? ' open' : ''}>
      <summary class="pbp-resumen font-display uppercase tracking-wide text-xs text-accent cursor-pointer select-none">${titulo}</summary>
      <div class="pbp-cuerpo">
      ${o.nota ? `<p class="text-[11px] text-muted mb-2">${o.nota}</p>` : ''}
      ${cuerpo}
      </div>
    </details>`;
  }

  function notaLaboratorio(paq) {
    const p = paq.partidos || {};
    const excl = (p.excluidos || []).length
      ? ' Quedaron afuera ' + p.excluidos.length + ': ' + p.excluidos.map(x => esc(x.fecha) + ' vs ' + esc(x.rival) + ' (' + esc(x.motivo) + ')').join('; ') + '.'
      : '';
    /* Validación en DOS niveles (ingesta, 2026-10-16): un partido con el
       marcador idéntico y un hueco corto de quinteto entra a tiros, mapa,
       reloj, momentum y cuartos, pero no a quintetos ni rotaciones. Se dice
       cuáles son: si no, «0/1 validados» con un mapa lleno se lee como error. */
    const parc = (p.parciales || []).length
      ? ' Solo para tiros, reloj, momentum y cuartos (sin quintetos) ' + p.parciales.length + ': '
        + p.parciales.map(x => esc(x.fecha) + ' vs ' + esc(x.rival) + ' (' + esc(x.motivo) + ')').join('; ') + '.'
      : '';
    return `<p class="text-[11px] text-muted">
        <b class="text-ink">Laboratorio</b> · ${esc(paq.competencia || '')} · play-by-play oficial,
        <b class="text-ink">${p.validados}/${p.jugados}</b> partidos validados (cinco en cancha siempre y minutos
        contra el box score).${parc}${excl}
      </p>`;
  }

  /** Cuántos partidos sostienen el mapa, el reloj y el momentum: los validados
      más los parciales. Un paquete anterior a los dos niveles no trae `conTiros`. */
  function partidosConTiros(paq) {
    const p = (paq && paq.partidos) || {};
    return p.conTiros != null ? p.conTiros : (p.validados != null ? p.validados : '—');
  }

  /* --------------------------------------------------------- quintetos */

  function tablaClave(paq, filas) {
    if (!filas || !filas.length) return vacio('Sin datos.');
    return `<div class="scrollbox"><table class="w-full">
      <thead><tr class="${TH}">
        <th class="px-2 pb-1 text-left">Quinteto</th><th class="px-2 pb-1">Veces</th><th class="px-2 pb-1">G-P</th><th class="px-2 pb-1">MIN</th>
      </tr></thead><tbody>${filas.slice(0, 3).map(f => `<tr class="border-b border-hairline/40 last:border-0">
        ${celdaCombo(paq, f.ids)}
        <td class="${TD}">${f.veces}</td>
        <td class="${TD}">${f.g}-${f.p}</td>
        <td class="${TD} dato-sec">${f.min ? num(f.min) : '—'}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function tablaCombos(paq, filas, etiqueta) {
    if (!filas || !filas.length) return vacio('Sin datos.');
    return `<div class="scrollbox"><table class="w-full">
      <thead><tr class="${TH}">
        <th class="px-2 pb-1 text-left">${etiqueta}</th>
        <th class="px-2 pb-1">MIN</th><th class="px-2 pb-1">PJ</th><th class="px-2 pb-1">+/-</th>
        <th class="px-2 pb-1" title="Puntos a favor menos en contra, cada 100 posesiones (POS = PLAYS − RO): la misma vara que el resto del panel">NET</th>
        <th class="px-2 pb-1">ORTG</th><th class="px-2 pb-1">DRTG</th>
        <th class="px-2 pb-1">eFG%</th><th class="px-2 pb-1">eFG% rival</th>
      </tr></thead><tbody>${filas.map(f => `<tr class="border-b border-hairline/40 last:border-0${f.ok ? '' : ' opacity-50 fila-tenue'}">
        ${celdaCombo(paq, f.ids)}
        <td class="${TD}">${f.ok ? '' : '~'}${num(f.min)}</td>
        <td class="${TD} dato-sec">${f.pj}</td>
        <td class="${TD} ${tonoMM(f.mm)}">${signo(f.mm)}</td>
        <td class="${TD} font-semibold ${tonoMM(f.netPos)}">${signo(f.netPos)}</td>
        <td class="${TD}">${num(f.ortg)}</td>
        <td class="${TD}">${num(f.drtg)}</td>
        <td class="${TD}">${num(f.efg)}</td>
        <td class="${TD} dato-sec">${num(f.efgC)}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function tablaUltimos5(paq) {
    const u = paq.ultimos5 || [];
    if (!u.length) return vacio('Sin datos.');
    const celda = (q) => (q ? `<span class="text-white" title="${esc(nombresDe(paq, q.ids).join(' · '))}">${esc(q.ids.map(id => nombreCorto(paq, id)).join(' · '))}</span>
      <span class="font-mono ${tonoMM(q.mm)}">${signo(q.mm)}</span> <span class="dato-sec font-mono">${num(q.min)}'</span>` : '—');
    return `<div class="scrollbox"><table class="w-full">
      <thead><tr class="${TH}">
        <th class="px-2 pb-1 text-left">Partido</th><th class="px-2 pb-1 text-left">Quinteto inicial · +/- · min juntos</th>
        <th class="px-2 pb-1 text-left">Cierre (últimos 5') · +/- · min</th></tr></thead>
      <tbody>${u.slice().reverse().map(p => `<tr class="border-b border-hairline/40 last:border-0">
        <td class="px-2 py-1 text-left text-xs whitespace-nowrap"><b class="${p.resultado === 'G' ? 'mm-pos' : 'mm-neg'}">${esc(p.resultado)}</b> ${esc(p.marcador)} <span class="dato-sec">vs ${esc(p.rival)} · ${esc(p.fecha)}</span></td>
        <td class="px-2 py-1 text-left text-xs whitespace-nowrap">${celda(p.inicial)}</td>
        <td class="px-2 py-1 text-left text-xs whitespace-nowrap">${celda(p.cierre)}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  /* ------------------------------------------------------ táctico (PURO) */

  /**
   * Lectura táctica de las combinaciones. PURA.
   * El «dónde está el problema» de un quinteto crítico se decide contra el
   * promedio de los quintetos CON MUESTRA del propio equipo, ponderado por
   * minutos: un DRTG de 110 es malo o bueno según defienda el resto.
   */
  function lecturaTactica(paq) {
    const t = paq.tacticas || {};
    const base = (paq.quintetos || []).filter(q => q.ok && isFinite(q.ortg) && isFinite(q.drtg));
    const min = base.reduce((a, q) => a + q.min, 0);
    const ortgEquipo = min ? base.reduce((a, q) => a + q.ortg * q.min, 0) / min : null;
    const drtgEquipo = min ? base.reduce((a, q) => a + q.drtg * q.min, 0) / min : null;
    const criticos = (t.quintetosCriticos || []).map((q) => {
      if (ortgEquipo === null) return Object.assign({}, q, { problema: null });
      const caeAtaque = ortgEquipo - q.ortg;
      const caeDefensa = q.drtg - drtgEquipo;
      return Object.assign({}, q, { problema: caeDefensa >= caeAtaque ? 'defensa' : 'ataque' });
    });
    const probar = (t.triosMejores || []).concat(t.duosMejores || []).filter(x => x.netPos > 0)
      .sort((a, b) => b.netPos - a.netPos).slice(0, 4);
    return { criticos, probar, mejores: t.quintetosMejores || [], ortgEquipo, drtgEquipo };
  }

  function bloqueTactico(paq) {
    const l = lecturaTactica(paq);
    const fila = (x, extra) => `<li class="text-xs text-ink leading-snug mb-1.5">
      <b class="text-white" title="${esc(nombresDe(paq, x.ids).join(' · '))}">${esc(x.ids.map(id => nombreCorto(paq, id)).join(' · '))}</b>
      <span class="font-mono whitespace-nowrap ${tonoMM(x.netPos)}">${signo(x.netPos)}</span>
      <span class="dato-sec whitespace-nowrap">por 100 pos · ${num(x.min)} min en ${x.pj} PJ</span>${extra || ''}</li>`;
    const crit = l.criticos.length ? l.criticos.map(q => fila(q, q.problema
      ? ` <span class="dato-sec">· falla la <b class="text-ink">${q.problema}</b>: ${q.problema === 'defensa'
        ? 'recibe ' + num(q.drtg) + ' por 100 pos (sus quintetos, ' + num(l.drtgEquipo) + ')'
        : 'anota ' + num(q.ortg) + ' por 100 pos (sus quintetos, ' + num(l.ortgEquipo) + ')'}</span>` : '')).join('')
      : '<li class="text-xs text-muted">Ningún quinteto con muestra suficiente pierde por posesión.</li>';
    const probar = l.probar.length ? l.probar.map(x => fila(x)).join('')
      : '<li class="text-xs text-muted">Sin combinaciones con muestra y diferencial positivo.</li>';
    const mejores = l.mejores.length ? l.mejores.slice(0, 3).map(x => fila(x)).join('')
      : '<li class="text-xs text-muted">Sin quintetos con muestra suficiente.</li>';
    return `<div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <div data-subcard="equipo.pbp.tactico-fuga">${subtitulo('Puntos de fuga · quintetos que pierden')}<ul>${crit}</ul></div>
      <div data-subcard="equipo.pbp.tactico-combinaciones">${subtitulo('Quintetos que más ganan')}<ul>${mejores}</ul>
        <div class="mt-2">${subtitulo('Dar más minutos juntos · dúos y tríos que rinden')}<ul>${probar}</ul></div></div>
    </div>`;
  }

  /* --------------------------------------------------------- rotaciones */

  function heatmapRotaciones(paq) {
    const r = paq.rotaciones;
    if (!r || !r.jugadores || !r.jugadores.length) return vacio('Sin datos.');
    const jug = r.jugadores.filter(j => j.minutos >= 2).slice(0, 12);
    const W = 12, H = 16, X0 = 88, Y0 = 16;
    const ancho = X0 + 40 * W + 30;
    /* 480 celdas: sin <title> y con el color en el <svg>, o esto solo pesa
       más que el resto del bloque junto. El detalle lo da el tooltip. */
    const filas = jug.map((j, fi) => `<g data-pbp-fila="${esc(nombreCorto(paq, j.id))}">` + j.minuto.map((v, m) =>
      `<rect x="${X0 + m * W}" y="${Y0 + fi * H}" width="${W - 1}" height="${H - 2}" fill-opacity="${(0.06 + 0.94 * v / 100).toFixed(2)}" data-pbp-tip="min ${m + 1} · ${v} %"/>`).join('') + '</g>'
      + `<text x="${X0 - 6}" y="${Y0 + fi * H + 10}" text-anchor="end" font-size="9" fill="#cbd5e1">${esc(nombreCorto(paq, j.id))}</text>
         <text x="${X0 + 40 * W + 4}" y="${Y0 + fi * H + 10}" font-size="8" fill="#94a3b8">${num(j.minutos)}'</text>`).join('');
    const cortes = [10, 20, 30].map(m => `<line x1="${X0 + m * W - 0.5}" y1="${Y0 - 4}" x2="${X0 + m * W - 0.5}" y2="${Y0 + jug.length * H}" stroke="#475569" stroke-width="1"/>`).join('');
    const cab = ['1.º', '2.º', '3.º', '4.º'].map((c, i) => `<text x="${X0 + i * 10 * W + 5 * W}" y="10" text-anchor="middle" font-size="9" fill="#94a3b8">${c} cuarto</text>`).join('');
    return `<div class="scrollbox"><svg class="pbp-rotaciones" viewBox="0 0 ${ancho} ${Y0 + jug.length * H + 4}" width="${ancho}" style="fill:var(--acento, #f7941e)" role="img"
        aria-label="Porcentaje de partidos en cancha, minuto a minuto">${cab}${filas}${cortes}</svg></div>
      <p class="text-[11px] text-muted mt-1">Intensidad: en qué porción de los ${r.partidos} partidos validados estuvo en cancha en ese minuto de juego. A la derecha, minutos promedio.</p>`;
  }

  /* --------------------------------------------------- cuartos y momentum */

  function bloqueCuartos(paq) {
    const c = paq.cuartos || [];
    const m = paq.momentum;
    if (!c.length) return vacio('Sin datos.');
    const max = Math.max.apply(null, c.map(x => Math.abs(x.dif)).concat([1]));
    const barra = (v) => `<span class="pbp-barra-dif" aria-hidden="true"><span style="${v >= 0 ? 'left:50%' : 'right:50%'};width:${Math.round(50 * Math.abs(v) / max)}%;background:${v >= 0 ? '#16a34a' : '#dc2626'}"></span></span>`;
    const tabla = `<div class="scrollbox"><table class="w-full">
      <thead><tr class="${TH}">
        <th class="px-2 pb-1 text-left">Cuarto</th><th class="px-2 pb-1">A favor</th><th class="px-2 pb-1">En contra</th>
        <th class="px-2 pb-1">Dif.</th><th class="px-2 pb-1"></th><th class="px-2 pb-1">G-E-P</th>
        <th class="px-2 pb-1" title="Diferencia promedio de ese cuarto en los últimos 5 partidos">Últimos 5</th></tr></thead>
      <tbody>${c.map(x => `<tr class="border-b border-hairline/40 last:border-0">
        <td class="px-2 py-1 text-left text-xs whitespace-nowrap">${x.periodo === 'OT' ? 'Supl.' : esc(x.periodo) + '.º'} <span class="dato-sec">(${x.partidos} PJ)</span></td>
        <td class="${TD}">${num(x.favor)}</td><td class="${TD}">${num(x.contra)}</td>
        <td class="${TD} font-semibold ${tonoMM(x.dif)}">${signo(x.dif, 1)}</td><td class="px-2 py-1">${barra(x.dif)}</td>
        <td class="${TD} dato-sec">${x.ganados}-${x.empatados}-${x.perdidos}</td>
        <td class="${TD} ${tonoMM(x.difUltimos5)}">${signo(x.difUltimos5, 1)}</td></tr>`).join('')}</tbody></table></div>`;
    const pieza = `<div data-subcard="equipo.pbp.cuartos-tabla">${tabla}</div>`;
    if (!m) return pieza;
    const corrida = (x) => `<li class="text-xs leading-snug"><b class="font-mono whitespace-nowrap">${x.pts}-0</b>
      <span class="dato-sec">vs ${esc(x.rival)} · ${esc(x.fecha)} · ${x.periodo}.º ${esc(x.desde)} → ${x.periodoFin && x.periodoFin !== x.periodo ? x.periodoFin + '.º ' : ''}${esc(x.hasta)}</span></li>`;
    return pieza + `<div data-subcard="equipo.pbp.cuartos-momentum"><div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
      <div>
        ${subtitulo('Momentum · promedio por partido')}
        <p class="text-xs text-ink leading-relaxed">Corrida sin respuesta más larga:
          <b class="mm-pos font-mono">${num(m.corridaMaxFavor)}</b> a favor · <b class="mm-neg font-mono">${num(m.corridaMaxContra)}</b> en contra.<br>
          Parciales de 8 o más sin respuesta en la temporada: <b class="font-mono">${m.corridas8Favor}</b> a favor · <b class="font-mono">${m.corridas8Contra}</b> en contra.<br>
          Mejor ventana de 3 minutos: <b class="mm-pos font-mono">${signo(m.ventana3Mejor, 1)}</b> · peor: <b class="mm-neg font-mono">${signo(m.ventana3Peor, 1)}</b>.</p>
      </div>
      <div>
        ${subtitulo('Mayores parciales a favor')}<ul>${(m.topFavor || []).slice(0, 3).map(corrida).join('')}</ul>
        <div class="mt-2">${subtitulo('Mayores parciales en contra')}<ul>${(m.topContra || []).slice(0, 3).map(corrida).join('')}</ul></div>
      </div>
    </div></div>`;
  }

  /* --------------------------------------------------------------- clutch */

  /* El clutch son dos preguntas: cómo le fue al EQUIPO en los finales
     apretados (resumen) y quién toma las decisiones (tabla). En Scouting van
     como dos sub-cards separadas; en Equipos, juntas. */
  function resumenClutch(paq) {
    const e = (paq.clutch || {}).equipo || {};
    if (!e.partidos) return vacio('No jugó ningún final apretado en esta muestra.');
    return `<p class="text-xs text-ink mb-2">
        <b>${e.partidos}</b> partidos llegaron al final apretado (<b>${e.ganados}-${e.perdidos}</b>) ·
        ${num(e.minutos)} min · <span class="${tonoMM(e.masMenos)}">${signo(e.masMenos)}</span> ·
        eFG% ${num(e.efgPct)} · ${e.perdidas} pérdidas</p>`;
  }

  function bloqueClutch(paq) {
    const e = (paq.clutch || {}).equipo || {};
    if (!e.partidos) return vacio('No jugó ningún final apretado en esta muestra.');
    return resumenClutch(paq) + tablaClutch(paq);
  }

  function tablaClutch(paq) {
    const c = paq.clutch || {};
    const e = c.equipo || {};
    if (!e.partidos) return vacio('No jugó ningún final apretado en esta muestra.');
    const jugs = (c.jugadores || []).filter(j => j.usos > 0 || j.min >= 1);
    const maxPorc = Math.max.apply(null, jugs.map(j => j.porc || 0).concat([1]));
    const filas = jugs.map((j) => {
      const nombre = paq.jugadores && paq.jugadores[j.id] ? paq.jugadores[j.id].n : j.id;
      const d = j.def || {};
      return `<tr class="border-b border-hairline/40 last:border-0">
        <td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap" title="${esc(nombre)}">${esc(apellido(nombre))}</td>
        <td class="${TD}">${num(j.min)}</td>
        <td class="${TD} ${tonoMM(j.mm)}">${signo(j.mm)}</td>
        <td class="${TD}">${j.pts}</td>
        <td class="${TD}">${esc(j.tc)}</td>
        <td class="${TD} dato-sec">${esc(j.t3)}</td>
        <td class="${TD} dato-sec">${esc(j.tl)}</td>
        <td class="${TD}">${num(j.efg)}</td>
        <td class="${TD} font-semibold">${num(j.usos)} <span class="dato-sec">(${num(j.porc)} %)</span><span class="pbp-barra-uso" style="width:${Math.round(40 * (j.porc || 0) / maxPorc)}px" aria-hidden="true"></span></td>
        <td class="${TD}">${j.pp}</td>
        <td class="${TD}" title="Tiros con 60 s o menos y el partido a 3 o menos">${d.tiros ? d.convertidos + '/' + d.tiros : '—'}</td>
      </tr>`;
    }).join('');
    return `<div class="scrollbox"><table class="w-full">
      <thead><tr class="${TH}">
        <th class="px-2 pb-1 text-left">Jugador</th><th class="px-2 pb-1">MIN</th><th class="px-2 pb-1">+/-</th>
        <th class="px-2 pb-1">PTS</th><th class="px-2 pb-1" data-glosa="Tiros de Campo (Convertidos / Intentados)">TC</th><th class="px-2 pb-1" data-glosa="Triples (Convertidos / Intentados)">T3</th><th class="px-2 pb-1" data-glosa="Tiros libres (Convertidos / Intentados)">TL</th>
        <th class="px-2 pb-1">eFG%</th><th class="px-2 pb-1" title="PLAYS del motor: T2I + T3I + 0,44·T1I + PP">Usos · quién decide</th>
        <th class="px-2 pb-1">PP</th><th class="px-2 pb-1">Último min</th>
      </tr></thead><tbody>${filas}</tbody></table></div>`;
  }

  /* ===================================================== GEOMETRÍA (PURO) */

  const rad = (g) => g * Math.PI / 180;

  function geometria(paq) {
    return Object.assign({}, GEOMETRIA, (paq && paq.liga && paq.liga.geometria) || {});
  }

  /** ¿Triple por posición? Arco de 6,75 m y rectas de 6,60 m hasta 2,99 m del fondo. */
  function esTriple(fondo, lateral, G) {
    if (fondo < G.finEsquina) return Math.abs(lateral - G.aro[1]) > G.esquina;
    return Math.hypot(fondo - G.aro[0], lateral - G.aro[1]) > G.triple;
  }

  /** La zona de una posición. «Izquierda» del atacante = lateral mayor que el aro. */
  function zonaGeometrica(fondo, lateral, g) {
    const G = g || GEOMETRIA;
    const dx = fondo - G.aro[0], dy = lateral - G.aro[1];
    const d = Math.hypot(dx, dy);
    const a = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI);
    const izq = dy > 0;
    if (esTriple(fondo, lateral, G)) {
      if (a >= G.anguloEsquina) return izq ? 'Z10' : 'Z14';
      if (a < G.anguloFrontal) return 'Z12';
      return izq ? 'Z11' : 'Z13';
    }
    if (d < G.r1) return 'Z1';
    if (d < G.r2) return a < G.anguloCorta ? 'Z3' : (izq ? 'Z2' : 'Z4');
    if (a < G.anguloFrontal) return 'Z7';
    if (a < G.anguloFondo) return izq ? 'Z6' : 'Z8';
    return izq ? 'Z5' : 'Z9';
  }

  /** Distancia del aro a la línea de triple sobre un rayo (grados; 0 = hacia el medio de la cancha). */
  function lineaTriple(angulo, G) {
    const a = Math.abs(angulo);
    if (G.aro[0] + G.triple * Math.cos(rad(a)) >= G.finEsquina) return G.triple;
    const s = Math.sin(rad(a));
    return s > 0 ? Math.min(40, G.esquina / s) : 40;
  }

  const geoCache = new Map();
  /**
   * Los 14 polígonos en metros [fondo, lateral] y el punto donde va la
   * etiqueta de cada zona. PURA y con caché por geometría.
   * Cada zona es un sector entre dos rayos y dos radios; lo que se sale de
   * la media cancha lo recorta el `clipPath` del dibujo, no el polígono.
   */
  function geometriaZonas(g) {
    const G = Object.assign({}, GEOMETRIA, g || {});
    const clave = JSON.stringify(G);
    if (geoCache.has(clave)) return geoCache.get(clave);
    const C = G.anguloCorta, F = G.anguloFrontal, B = G.anguloFondo, E = G.anguloEsquina;
    const k = (v) => () => v;
    const L = (a) => lineaTriple(a, G);
    const def = {
      Z1: [-180, 180, k(0), k(G.r1)],
      Z2: [C, 180, k(G.r1), k(G.r2)], Z3: [-C, C, k(G.r1), k(G.r2)], Z4: [-180, -C, k(G.r1), k(G.r2)],
      Z5: [B, 180, k(G.r2), L], Z6: [F, B, k(G.r2), L], Z7: [-F, F, k(G.r2), L], Z8: [-B, -F, k(G.r2), L], Z9: [-180, -B, k(G.r2), L],
      Z10: [E, 180, L, k(40)], Z11: [F, E, L, k(40)], Z12: [-F, F, L, k(40)], Z13: [-E, -F, L, k(40)], Z14: [-180, -E, L, k(40)],
    };
    const punto = (a, t) => [G.aro[0] + t * Math.cos(rad(a)), G.aro[1] + t * Math.sin(rad(a))];
    const out = {};
    ZONAS.forEach((z) => {
      const [a0, a1, rin, rout] = def[z];
      const pasos = Math.max(2, Math.round(a1 - a0));
      const adentro = [], afuera = [];
      for (let i = 0; i <= pasos; i++) {
        const a = a0 + (a1 - a0) * i / pasos;
        adentro.push(punto(a, rin(a)));
        afuera.push(punto(a, rout(a)));
      }
      out[z] = { poligono: z === 'Z1' ? afuera : adentro.concat(afuera.reverse()), etiqueta: null };
    });
    /* La etiqueta va en el punto de la zona más cercano a su centro de masa,
       medido solo sobre la parte que se VE. Los triples, hasta 2,5 m detrás
       de la línea: la cancha sigue hasta la mitad y su centro caería lejos
       de donde se tira. */
    const muestras = {};
    ZONAS.forEach((z) => { muestras[z] = []; });
    for (let f = 0.1; f < 14; f += 0.2) {
      for (let l = 0.1; l < 15; l += 0.2) {
        const z = zonaGeometrica(f, l, G);
        const d = Math.hypot(f - G.aro[0], l - G.aro[1]);
        if (/^Z1[0-4]$/.test(z) && d > G.triple + 2.5) continue;
        muestras[z].push([f, l]);
      }
    }
    /* Las esquinas: la media de fondo y la esquina de triple quedan pegadas
       y sus C/I se pisan. Se separan a mano —la media contra el fondo, la
       esquina abajo de la recta— y solo si el punto sigue en su zona. */
    const aMano = {
      Z1: [G.aro[0] + 1.25, G.aro[1]],
      Z5: [1.5, G.aro[1] + 5.1], Z9: [1.5, G.aro[1] - 5.1],
      Z10: [G.finEsquina + 0.7, G.aro[1] + 6.5], Z14: [G.finEsquina + 0.7, G.aro[1] - 6.5],
    };
    ZONAS.forEach((z) => {
      const m = muestras[z];
      if (!m.length) return;
      if (aMano[z] && zonaGeometrica(aMano[z][0], aMano[z][1], G) === z) { out[z].etiqueta = aMano[z]; return; }
      const mf = m.reduce((a, p) => a + p[0], 0) / m.length, ml = m.reduce((a, p) => a + p[1], 0) / m.length;
      let mejor = m[0], dm = Infinity;
      m.forEach((p) => { const d = (p[0] - mf) ** 2 + (p[1] - ml) ** 2; if (d < dm) { dm = d; mejor = p; } });
      out[z].etiqueta = mejor;
    });
    geoCache.set(clave, out);
    return out;
  }

  /* 10 unidades = 1 m. X espejada: la derecha del atacante, a la derecha. */
  const X = (lateral) => ((15 - lateral) * 10).toFixed(1);
  const Y = (fondo) => (fondo * 10).toFixed(1);

  function lineasCancha(G) {
    const union = G.finEsquina;
    return `<g class="pbp-lineas" fill="none" stroke="#6b7280" stroke-width="0.8" pointer-events="none">
      <rect x="0" y="0" width="150" height="140"/>
      <rect x="${X(7.5 + 2.45)}" y="0" width="49" height="58"/>
      <circle cx="${X(G.aro[1])}" cy="${Y(G.aro[0])}" r="2.25"/>
      <line x1="${X(G.aro[1] - G.esquina)}" y1="0" x2="${X(G.aro[1] - G.esquina)}" y2="${Y(union)}"/>
      <line x1="${X(G.aro[1] + G.esquina)}" y1="0" x2="${X(G.aro[1] + G.esquina)}" y2="${Y(union)}"/>
      <path d="M ${X(G.aro[1] - G.esquina)} ${Y(union)} A ${G.triple * 10} ${G.triple * 10} 0 0 1 ${X(G.aro[1] + G.esquina)} ${Y(union)}"/>
    </g>`;
  }

  /** Color divergente contra la liga: rojo abajo, gris igual, verde arriba. ±0,3 pts/tiro satura. */
  function colorDelta(delta) {
    if (delta === null || delta === undefined || !isFinite(delta)) return '#6b7280';
    const t = Math.max(-1, Math.min(1, delta / 0.3));
    const gris = [107, 114, 128];
    const dst = t >= 0 ? [22, 163, 74] : [220, 38, 38];
    const k = Math.abs(t);
    return '#' + [0, 1, 2].map(i => Math.round(gris[i] + (dst[i] - gris[i]) * k).toString(16).padStart(2, '0')).join('');
  }

  /** La vara de la liga de un hexágono: el propio si la liga tiró 15+, si no su familia. */
  function varaHex(paq, q, r, indice) {
    const liga = paq.liga || {};
    const h = indice ? indice.get(q + ',' + r) : (liga.hex || []).find(x => x[0] === q && x[1] === r);
    if (h && h[2] >= MIN_LIGA_HEX) return { ppt: h[4], fuente: 'liga en ese lugar, ' + h[2] + ' tiros' };
    const fam = h && h[5] && liga.familias ? liga.familias[h[5]] : null;
    if (fam) return { ppt: fam.ppt, fuente: 'liga en ' + ((FAMILIAS.find(f => f.id === h[5]) || {}).label || h[5]).toLowerCase() };
    return { ppt: liga.total ? liga.total.ppt : null, fuente: 'liga total' };
  }
  function varaZona(paq, zona) {
    const z = ((paq.liga || {}).zonas || []).find(x => x.zona === zona);
    return z || null;
  }

  /** Qué conjunto de tiros: el equipo, lo que le tiran, o un jugador (por id). */
  function sujetoTiros(paq, sujeto) {
    const d = paq.tiros && paq.tiros.detalle;
    if (!d) return null;
    if (sujeto === 'contra') return d.contra;
    if (sujeto && sujeto !== 'equipo') return (d.jugadores || []).find(j => String(j.id) === String(sujeto)) || null;
    return d.favor;
  }

  /* ================================================== DIAGNÓSTICO (PURO) */

  /* AJUSTE POR MUESTRA. Antes de comparar una zona contra la liga se la
     acerca a la liga con K tiros «de liga»: (puntos + K·liga) / (tiros + K).
     Un 0/3 queda cerca de la liga y un 1/8 bastante más abajo, que es lo que
     dice la evidencia. K es la mitad de una zona con muestra razonable. */
  const K_EQUIPO = 20, K_JUGADOR = 10;
  /* Desde cuántos tiros de campo un jugador tiene diagnóstico. Debajo, el
     mapa se dibuja igual (2026-10-08) y el diagnóstico se calla. */
  const MIN_TIROS_DIAGNOSTICO = 15;
  const ajustar = (valor, n, vara, k) => (valor * n + k * vara) / (n + k);

  /** Filas por zona de un sujeto, con su vara de liga y el ajuste por muestra. */
  function filasZonas(paq, sujeto, k) {
    const s = sujetoTiros(paq, sujeto);
    if (!s) return null;
    const zonas = (s.zonas || []).filter(z => ZONAS.indexOf(z.zona) !== -1 && z.i > 0);
    const total = zonas.reduce((a, z) => a + z.i, 0);
    if (!total) return null;
    const ppt = zonas.reduce((a, z) => a + z.ppt * z.i, 0) / total;
    const filas = zonas.map((z) => {
      const liga = varaZona(paq, z.zona);
      if (!liga || !isFinite(liga.ppt)) return null;
      const post = ajustar(z.ppt, z.i, liga.ppt, k);
      return Object.assign({}, z, {
        nombre: NOMBRES_ZONA[z.zona], liga, share: z.i / total,
        post, delta: post - liga.ppt,
        perdidos: z.i * (liga.ppt - post),     // puntos por debajo de lo esperado
        deMas: z.i * (post - liga.ppt),        // puntos por encima (lo que concede una defensa)
        ganancia: post - ppt,                  // lo que suma redirigir un tiro ahí
      });
    }).filter(Boolean);
    return { total, ppt, filas };
  }

  /**
   * El diagnóstico sobre la cancha. PURA.
   *   equipo  → la zona a EXPLOTAR (mayor ventaja ajustada contra la liga),
   *             2 zonas de MEJORA (las que más elevan la eficiencia del equipo
   *             si se les da volumen) y hasta 3 zonas a EVITAR o CORREGIR
   *             (las que más puntos cuestan contra lo esperado).
   *   contra  → las 3 zonas CRÍTICAS que libera la defensa.
   */
  function diagnosticoZonas(paq, sujeto) {
    const st = filasZonas(paq, sujeto || 'equipo', K_EQUIPO);
    if (!st) return null;
    if (sujeto === 'contra') {
      return { tipo: 'contra', ppt: st.ppt, criticas: st.filas.filter(f => f.i >= 20 && f.delta >= 0.03).sort((a, b) => b.deMas - a.deMas).slice(0, 3) };
    }
    const explotar = st.filas.filter(f => f.i >= 20 && f.delta >= 0.02).sort((a, b) => b.delta - a.delta)[0] || null;
    const mejora = st.filas.filter(f => f !== explotar && f.i >= 10 && f.ganancia >= 0.02).sort((a, b) => b.ganancia - a.ganancia).slice(0, 2);
    const usadas = new Set([explotar].concat(mejora).filter(Boolean).map(f => f.zona));
    const evitar = st.filas.filter(f => !usadas.has(f.zona) && f.i >= 5 && f.delta <= -0.05)
      .sort((a, b) => b.perdidos - a.perdidos).slice(0, 3)
      .map(f => Object.assign({}, f, { accion: f.share < 0.05 ? 'evitar' : 'corregir' }));
    return { tipo: 'favor', ppt: st.ppt, total: st.total, explotar, mejora, evitar };
  }

  /**
   * El diagnóstico de UN tirador sobre volumen por zona (intentos por PJ) y
   * acierto por zona (CONV %) contra la liga en esa zona. PURA.
   *   picos      acierto claramente por encima de la liga con muestra
   *   explotar   rinde por encima de la liga con poco volumen: sumarle tiros
   *   ajuste     mucho volumen con acierto de liga: seleccionar mejor
   *   fuga       acierto claramente por debajo de la liga con muestra
   */
  function diagnosticoJugador(paq, id) {
    const det = paq && paq.tiros && paq.tiros.detalle;
    const j = det && (det.jugadores || []).find(x => String(x.id) === String(id));
    if (!j) return null;
    if (j.i < MIN_TIROS_DIAGNOSTICO) return null;   // muestra chica: mapa sí, diagnóstico no
    const pj = j.pj || null;
    const filas = (j.zonas || []).filter(z => ZONAS.indexOf(z.zona) !== -1 && z.i > 0).map((z) => {
      const liga = varaZona(paq, z.zona);
      if (!liga || !isFinite(liga.pct)) return null;
      const lc = liga.pct / 100;
      const post = (z.c + K_JUGADOR * lc) / (z.i + K_JUGADOR);
      return Object.assign({}, z, {
        nombre: NOMBRES_ZONA[z.zona], liga, conv: z.c / z.i, ligaConv: lc,
        dConv: post - lc, dCrudo: z.c / z.i - lc,
        vol: pj ? z.i / pj : null, share: z.i / j.i,
        perdidos: z.i * (liga.ppt - ajustar(z.ppt, z.i, liga.ppt, K_JUGADOR)),
      });
    }).filter(Boolean);
    const volumenes = filas.map(f => f.i).sort((a, b) => a - b);
    const mediana = volumenes.length ? volumenes[Math.floor(volumenes.length / 2)] : 0;
    const picos = filas.filter(f => f.i >= 8 && f.dConv >= 0.05).sort((a, b) => b.dConv - a.dConv).slice(0, 2);
    const usadas = new Set(picos.map(f => f.zona));
    const explotar = filas.filter(f => !usadas.has(f.zona) && f.i >= 3 && f.i <= mediana && f.dConv >= 0.02)
      .sort((a, b) => b.dConv - a.dConv).slice(0, 2);
    explotar.forEach(f => usadas.add(f.zona));
    const ajuste = filas.filter(f => !usadas.has(f.zona) && f.share >= 0.15 && f.dConv > -0.05 && f.dConv < 0.02)
      .sort((a, b) => b.i - a.i).slice(0, 2);
    ajuste.forEach(f => usadas.add(f.zona));
    const fuga = filas.filter(f => !usadas.has(f.zona) && f.i >= 6 && f.dConv <= -0.05)
      .sort((a, b) => b.perdidos - a.perdidos).slice(0, 2);
    return { pj, i: j.i, c: j.c, picos, explotar, ajuste, fuga };
  }

  /**
   * El cruce de scouting, por zona. PURA.
   * atacar: zonas donde el equipo PROPIO rinde por encima de la liga y el
   *         rival concede por encima de la liga (las dos cosas ajustadas).
   * cerrar: zonas donde el RIVAL rinde por encima y el propio concede.
   */
  function cruceZonas(paqRival, paqPropio) {
    const mapa = (paq, sujeto) => {
      const st = filasZonas(paq, sujeto, K_EQUIPO);
      const m = {};
      if (st) st.filas.filter(f => f.i >= 20).forEach((f) => { m[f.zona] = f; });
      return st ? m : null;
    };
    const rF = mapa(paqRival, 'equipo'), rC = mapa(paqRival, 'contra'), pF = mapa(paqPropio, 'equipo'), pC = mapa(paqPropio, 'contra');
    if (!rF || !rC || !pF || !pC) return null;
    const atacar = [], cerrar = [];
    ZONAS.forEach((z) => {
      if (pF[z] && rC[z] && pF[z].delta >= 0.02 && rC[z].delta >= 0.02) atacar.push({ zona: z, nombre: NOMBRES_ZONA[z], propio: pF[z].delta, rival: rC[z].delta, indice: pF[z].delta + rC[z].delta });
      if (rF[z] && pC[z] && rF[z].delta >= 0.02 && pC[z].delta >= 0.02) cerrar.push({ zona: z, nombre: NOMBRES_ZONA[z], rival: rF[z].delta, propio: pC[z].delta, indice: rF[z].delta + pC[z].delta });
    });
    return { atacar: atacar.sort((a, b) => b.indice - a.indice), cerrar: cerrar.sort((a, b) => b.indice - a.indice) };
  }

  /**
   * LO QUE EL MAPA DEL RIVAL APORTA AL SOPORTE DE DECISIÓN (v313). PURA.
   *   frias         zonas donde tira peor que la liga, ajustado por muestra
   *   concesiones   las zonas que menos cuesta cederle (nunca el aro: Z1-Z4)
   * Ceder una zona no es una orden: es dónde la defensa puede dejarlo tirar
   * pagando menos.
   */
  function diagnosticoRival(paq) {
    if (!paq) return null;
    const st = filasZonas(paq, 'equipo', K_EQUIPO);
    if (!st) return null;
    const base = st.filas.filter(f => f.i >= 20);
    const fila = (f) => ({ zona: f.zona, nombre: f.nombre, i: f.i, share: f.share, ppt: f.post, liga: f.liga.ppt, delta: f.delta });
    const frias = base.filter(f => f.delta <= -0.03).sort((a, b) => b.perdidos - a.perdidos).slice(0, 3).map(fila);
    return { frias };
  }
  const n2 = (v) => (isFinite(v) ? v.toFixed(2).replace('.', ',') : '—');

  /** «Zonas frías» del Diagnóstico del rival. Sin datos, vacío. */
  function rivalFriasHtml(paq) {
    const d = paq ? diagnosticoRival(paq) : null;
    if (!d || !d.frias.length) return '';
    return `<div class="rend-alerta" data-diag-pbp="frias"><div class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">❄ Zonas frías del mapa</div>
      <ul class="text-[11px] space-y-1">${d.frias.map(f => `<li><span class="tono-bajo" style="color:#f87171">▼</span> <strong>${esc(f.zona)} · ${esc(f.nombre)}</strong>: ${n2(f.ppt)} pts por tiro (liga ${n2(f.liga)}) sobre el ${Math.round(f.share * 100)}% de sus tiros.</li>`).join('')}</ul></div>`;
  }
  /** El lugar donde el montaje del paquete pinta esas piezas. */
  function espacioRival(equipo, tipo) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-tipo="${tipo === 'foda' ? 'rival-foda' : 'rival-frias'}"></div>`;
  }

  /* ----------------------------------------- FODA del partido (PBP) · PURO */

  /**
   * Lo que el play-by-play del rival suma a cada casilla del FODA:
   *   F  tipos de posesión excelentes, media distancia como arma, cierres, arquetipos de ataque que rinden
   *   D  tipos muy pobres, trampa de media distancia, pérdidas vivas, arquetipos de ataque o defensa que no rinden
   *   A  la defensa de resistencia (muralla) del final del reloj
   *   O  las zonas donde su defensa concede de más
   * Cada línea sale de un criterio que ya existe en el panel: ninguno nuevo.
   */
  function fodaPbp(paq) {
    const out = { F: [], O: [], D: [], A: [] };
    if (!paq) return out;
    const C = typeof SGADD_CONCLUSIONES !== 'undefined' ? SGADD_CONCLUSIONES : null;
    if (C && C.pbpEquipo) {
      const b = C.pbpEquipo(paq);
      (b.fortalezas || []).forEach(i => out.F.push(i.titulo + ' ' + i.valor + (i.sub ? ' · ' + i.sub : '') + '. A neutralizar.'));
      (b.alertas || []).forEach(i => out.D.push(i.titulo + ' ' + i.valor + (i.sub ? ' · ' + i.sub : '') + '. Su mayor grieta.'));
    }
    const a = relojArquetipos(paq);
    if (a) {
      a.ofensivos.forEach(x => (x.ef > 0 ? out.F : out.D).push(x.emoji + ' ' + x.label + ': ' + x.detalle));
      a.defensivos.forEach(x => (x.ef > 0 ? out.A : out.D).push(x.emoji + ' ' + x.label + ': ' + x.detalle));
    }
    const z = diagnosticoZonas(paq, 'contra');
    if (z && z.criticas) z.criticas.slice(0, 2).forEach(f => out.O.push(f.zona + ' · ' + f.nombre + ': su defensa concede ' + n2(f.ppt) + ' pts por tiro contra ' + n2(f.liga.ppt) + ' de la liga. Atacar ahí.'));
    return out;
  }

  /* --------------------------------------- rendimiento por cuarto (PURO) */

  const CUARTO_MIN_PJ = 5;
  const CUARTO_UMBRAL = 1.5;     // puntos de diferencia por partido en un cuarto
  /**
   * Los patrones temporales de un equipo, de su diferencia por cuarto
   * (puntos a favor − en contra, promedio por partido): arranca fuerte y
   * se cae, cierra fuerte, o tiene un cuarto débil. Con menos de 5
   * partidos no se afirma nada.
   */
  function cuartosPatrones(cuartos) {
    const q = {};
    (cuartos || []).forEach((c) => { q[String(c.periodo)] = c; });
    const ok = (p) => q[p] && esNum(q[p].dif) && q[p].partidos >= CUARTO_MIN_PJ;
    const out = [];
    const d = (p) => q[p].dif;
    if (ok('1') && ok('4')) {
      if (d('1') >= CUARTO_UMBRAL && d('4') <= -CUARTO_UMBRAL) out.push({ id: 'colapsa', tono: 'bajo', texto: 'Arranca arrollador (' + signo(d('1'), 1) + ' en el 1.º) y se cae al final (' + signo(d('4'), 1) + ' en el 4.º): el desgaste físico o de rotación aparece tarde.' });
      else if (d('1') <= -CUARTO_UMBRAL && d('4') >= CUARTO_UMBRAL) out.push({ id: 'remonta', tono: 'alto', texto: 'Arranca lento (' + signo(d('1'), 1) + ' en el 1.º) pero cierra fuerte (' + signo(d('4'), 1) + ' en el 4.º): hay que llegar al último cuarto con ventaja.' });
      else if (d('4') <= -CUARTO_UMBRAL) out.push({ id: 'se-apaga', tono: 'bajo', texto: 'Se apaga en el último cuarto (' + signo(d('4'), 1) + ' por partido).' });
      else if (d('4') >= CUARTO_UMBRAL) out.push({ id: 'cierra', tono: 'alto', texto: 'Domina el último cuarto (' + signo(d('4'), 1) + ' por partido).' });
    }
    const todos = ['1', '2', '3', '4'].filter(ok);
    if (todos.length >= 3) {
      const ord = todos.slice().sort((x, y) => d(x) - d(y));
      const peor = ord[0];
      if (d(peor) <= -CUARTO_UMBRAL && !(out.some(o => o.id === 'colapsa' || o.id === 'se-apaga' || o.id === 'remonta'))) {
        out.push({ id: 'cuarto-debil', tono: 'bajo', texto: 'Su cuarto débil es el ' + peor + '.º (' + signo(d(peor), 1) + ' por partido): ahí se puede quebrar el partido.' });
      }
    }
    return out.concat(juegoPatrones(q));
  }

  /* El juego del último cuarto contra los tres primeros (2026-10-27). Se mide
     SIEMPRE NETO DEL RIVAL (lo que el equipo hace menos lo que le hacen): todos
     los equipos tiran peor y cometen más faltas al final, y medir el valor
     crudo marcaría a media liga. Los cortes salen de los 17 equipos de la
     Conferencia Norte 25/26 (son ≈ el p10 y el p90 del neto): .04 de eFG%, 0,5
     pérdidas y 0,6 faltas por partido. Requiere `juego` en los cuatro cuartos
     y 5 partidos; un paquete viejo no lo trae y no se afirma nada. */
  const JUEGO_CORTE = { efg: 0.04, pp: 0.5, fc: 0.6 };
  function juegoPatrones(q) {
    const j = (p) => (q[p] && q[p].juego && q[p].partidos >= CUARTO_MIN_PJ ? q[p].juego : null);
    const J = ['1', '2', '3', '4'].map(j);
    if (J.some(x => !x)) return [];
    const neto = (x, f, c) => x[f] - x[c];
    const delta = (f, c) => {
      const antes = (neto(J[0], f, c) + neto(J[1], f, c) + neto(J[2], f, c)) / 3;
      return neto(J[3], f, c) - antes;
    };
    const dE = delta('efgF', 'efgC'), dP = delta('ppF', 'ppC'), dF = delta('fcF', 'fcC');
    const out = [];
    if (dE <= -JUEGO_CORTE.efg) out.push({ id: 'tiro-cae', tono: 'bajo', texto: 'Su tiro se cae en el último cuarto: el eFG% neto del rival baja ' + num(Math.abs(dE) * 100, 1) + ' puntos frente a los tres primeros (' + num(J[3].efgF * 100, 1) + ' % contra ' + num(J[3].efgC * 100, 1) + ' % que le hacen).' });
    else if (dE >= JUEGO_CORTE.efg) out.push({ id: 'tiro-sube', tono: 'alto', texto: 'Tira mejor al final: el eFG% neto del rival sube ' + num(dE * 100, 1) + ' puntos en el último cuarto frente a los tres primeros (' + num(J[3].efgF * 100, 1) + ' % contra ' + num(J[3].efgC * 100, 1) + ' % que le hacen).' });
    if (dP >= JUEGO_CORTE.pp) out.push({ id: 'pierde-tarde', tono: 'bajo', texto: 'Regala pelotas al final: pierde ' + num(J[3].ppF, 1) + ' por partido en el último cuarto contra ' + num(J[3].ppC, 1) + ' que le sacan, ' + num(dP, 1) + ' más que en los tres primeros, neto del rival.' });
    else if (dP <= -JUEGO_CORTE.pp) out.push({ id: 'cuida-tarde', tono: 'alto', texto: 'Cuida la pelota al final: pierde ' + num(J[3].ppF, 1) + ' por partido en el último cuarto contra ' + num(J[3].ppC, 1) + ' que le sacan, ' + num(Math.abs(dP), 1) + ' menos que en los tres primeros, neto del rival.' });
    if (dF >= JUEGO_CORTE.fc) out.push({ id: 'faltas-tarde', tono: 'bajo', texto: 'Carga faltas al final: comete ' + num(J[3].fcF, 1) + ' por partido en el último cuarto contra ' + num(J[3].fcC, 1) + ' del rival, ' + num(dF, 1) + ' más que en los tres primeros, neto del rival. El bonus lo mira el cuerpo técnico en el partido.' });
    return out;
  }

  /** La tabla del juego de cada cuarto de UN equipo (null si el paquete no lo trae). */
  function juegoPorCuartoHtml(nombre, cuartos) {
    const filas = (cuartos || []).filter(c => c.juego);
    if (!filas.length) return '';
    const orden = { '1': 1, '2': 2, '3': 3, '4': 4, OT: 5 };
    filas.sort((a, b) => orden[a.periodo] - orden[b.periodo]);
    const pct = (v) => (esNum(v) ? num(v * 100, 1) : '—');
    const fila = (c) => {
      const j = c.juego;
      return `<tr class="border-b border-hairline/40 last:border-0"><td class="px-2 py-1 text-left text-xs whitespace-nowrap">${c.periodo === 'OT' ? 'Supl.' : c.periodo + '.º'}</td>
        <td class="${TD}">${pct(j.efgF)}</td><td class="${TD}">${pct(j.efgC)}</td>
        <td class="${TD}">${num(j.ortg)}</td><td class="${TD}">${num(j.drtg)}</td><td class="${TD} font-semibold ${tonoMM(esNum(j.ortg) && esNum(j.drtg) ? j.ortg - j.drtg : 0)}">${signo(esNum(j.ortg) && esNum(j.drtg) ? j.ortg - j.drtg : null, 1)}</td>
        <td class="${TD}">${num(j.ppF)}</td><td class="${TD}">${num(j.ppC)}</td>
        <td class="${TD}">${num(j.ritmo)}</td>
        <td class="${TD}">${num(j.fcF)}</td><td class="${TD}">${num(j.fcC)}</td></tr>`;
    };
    return `<div class="mt-3"><p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">${esc(nombre)} · el juego de cada cuarto</p>
      <div class="scrollbox"><table class="w-full">
        <thead><tr class="${TH}"><th class="px-2 pb-1 text-left" rowspan="2">Cuarto</th><th class="px-2 pb-1" colspan="2">eFG %</th><th class="px-2 pb-1" colspan="3">Rating</th><th class="px-2 pb-1" colspan="2">Pérdidas</th><th class="px-2 pb-1">Ritmo</th><th class="px-2 pb-1" colspan="2">Faltas</th></tr>
        <tr class="${TH}"><th class="px-2 pb-1">Hace</th><th class="px-2 pb-1">Cede</th><th class="px-2 pb-1">ORTG</th><th class="px-2 pb-1">DRTG</th><th class="px-2 pb-1">Net</th><th class="px-2 pb-1">Hace</th><th class="px-2 pb-1">Cede</th><th class="px-2 pb-1">Pos./40'</th><th class="px-2 pb-1">Hace</th><th class="px-2 pb-1">Cede</th></tr></thead>
        <tbody>${filas.map(fila).join('')}</tbody></table></div></div>`;
  }

  /** La matriz por cuarto de los dos equipos, con sus patrones. */
  function cuartosCruzadoHtml(paq, paqPropio, nombreRival, nombreNuestro) {
    const cr = (paq && paq.cuartos) || [];
    const cn = (paqPropio && paqPropio.cuartos) || [];
    if (!cr.length) return vacio('Sin datos por cuarto de este equipo.');
    /* BENTO (punto 150): una tarjeta por cuarto, con el Net rating (o, sin el
       detalle del paquete, la diferencia de puntos) como barra centrada en
       cero y los números escritos al lado. */
    const valorDe = (c) => (c && c.juego && esNum(c.juego.ortg) && esNum(c.juego.drtg) ? { v: c.juego.ortg - c.juego.drtg, u: 'Net' } : (c && esNum(c.dif) ? { v: c.dif, u: 'Dif.' } : null));
    const todos = cr.concat(cn).map(valorDe).filter(Boolean).map(x => Math.abs(x.v));
    const maxV = Math.max(1, ...todos);
    const fila = (nombre, c) => {
      const x = valorDe(c);
      if (!x) return `<div class="py-1"><p class="text-[11px] text-muted">${esc(nombre)} · sin datos de este cuarto</p></div>`;
      const j = c.juego;
      return `<div class="py-1" data-cuarto-equipo="1">
        <div class="flex items-center justify-between gap-2"><p class="text-[11px] text-white truncate">${esc(nombre)}</p>
          <span class="bento-chip ${x.v >= 0 ? 'tono-alto' : 'tono-bajo'}" style="color:${x.v >= 0 ? '#4ade80' : '#f87171'}">${x.v >= 0 ? '▲' : '▼'} ${x.u} ${signo(x.v, 1)}</span></div>
        <div class="dbar mt-1" aria-hidden="true"><div class="dbar-r ${x.v >= 0 ? 'dbar-pos' : 'dbar-neg'}" style="width:${Math.min(50, 50 * Math.abs(x.v) / maxV).toFixed(1)}%"></div></div>
        <p class="text-[10px] font-mono dato-sec mt-0.5">hace ${num(c.favor)} · cede ${num(c.contra)} · dif. ${signo(c.dif, 1)}${j ? ` · ORTG ${num(j.ortg)} · DRTG ${num(j.drtg)}` : ''}</p>
      </div>`;
    };
    const periodos = ['1', '2', '3', '4', 'OT'].filter(p => cr.some(c => String(c.periodo) === p) || cn.some(c => String(c.periodo) === p));
    const de = (l, p) => l.filter(c => String(c.periodo) === p)[0];
    const cab = (n) => `<th class="px-2 pb-1" colspan="3">${esc(n)}</th>`;
    const lista = (n, c) => {
      const pat = cuartosPatrones(c);
      return `<div class="rend-card rounded-lg border border-hairline p-3"><p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">${esc(n)}</p>${pat.length
        ? `<ul class="text-[11px] space-y-1">${pat.map(x => `<li>${x.tono === 'alto' ? '<span class="tono-alto" style="color:#4ade80">▲</span>' : '<span class="tono-bajo" style="color:#f87171">▼</span>'} ${esc(x.texto)}</li>`).join('')}</ul>`
        : '<p class="text-[11px] text-muted">◆ Sin un patrón temporal que se despegue de ±1,5 puntos por cuarto.</p>'}</div>`;
    };
    return `<div class="grid gap-3" style="grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))" data-cuartos-bento="1">${periodos.map(p => `
        <div class="rend-card rounded-lg border border-hairline p-3" data-cuarto="${p}">
          <p class="text-[10px] uppercase tracking-wider text-accent font-display mb-1">${p === 'OT' ? 'Suplementario' : p + '.º cuarto'}</p>
          ${fila(nombreRival, de(cr, p))}${cn.length ? fila(nombreNuestro, de(cn, p)) : ''}
        </div>`).join('')}</div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">${lista(nombreRival, cr)}${cn.length ? lista(nombreNuestro, cn) : ''}</div>
      <p class="text-[10px] text-muted mt-2">Net = ORTG − DRTG del cuarto (por 100 posesiones, de los totales de todos los partidos); sin ese detalle, la diferencia de puntos por partido. Los patrones del último cuarto se miden neto del rival.${cr.some(c => c.juego) ? '' : ' El detalle por cuarto llega con la próxima subida de los paquetes.'}</p>`;
  }

  /** El lugar de la matriz por cuarto: rival y, si hay, nuestro paquete. */
  function espacioCuartos(rival, nuestro) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(rival)}"${nuestro ? ` data-pbp-propio="${esc(nuestro)}"` : ''} data-pbp-nombre-propio="${esc(nuestro || '')}" data-pbp-tipo="rival-cuartos"></div>`;
  }

  /** Las marcas del diagnóstico por zona, con la misma clase para el SVG, la tabla y la lista. */
  function marcasDiagnostico(paq, sujeto) {
    const m = {};
    const poner = (f, clase, insignia, titulo) => { if (f && !m[f.zona]) m[f.zona] = { clase, insignia, titulo, fila: f }; };
    if (sujeto && sujeto !== 'equipo' && sujeto !== 'contra') {
      const d = diagnosticoJugador(paq, sujeto);
      if (!d) return m;
      d.picos.forEach(f => poner(f, 'explotar', '★', 'Pico de rendimiento'));
      d.explotar.forEach(f => poner(f, 'mejora', '↑', 'Punto a explotar'));
      d.ajuste.forEach(f => poner(f, 'ajuste', '≈', 'Criterio de ajuste'));
      d.fuga.forEach(f => poner(f, 'evitar', '✕', 'Punto de fuga'));
      return m;
    }
    const d = diagnosticoZonas(paq, sujeto);
    if (!d) return m;
    if (d.tipo === 'contra') {
      d.criticas.forEach((f, i) => poner(f, 'critica', String(i + 1), 'Zona crítica que libera la defensa'));
      return m;
    }
    poner(d.explotar, 'explotar', '★', 'Zona a explotar');
    d.mejora.forEach(f => poner(f, 'mejora', '↑', 'Zona de mejora'));
    d.evitar.forEach(f => poner(f, 'evitar', '✕', f.accion === 'evitar' ? 'Zona a evitar' : 'Zona a corregir'));
    return m;
  }

  /* ===================================================== MAPA (PURO) */

  let serial = 0;

  /** Los tiros de UNA zona del sujeto, como círculos (convertidos) y cruces (errados). PURA. */
  function capaTiros(paq, sujeto, zona) {
    const pts = paq && paq.tiros && paq.tiros.detalle && paq.tiros.detalle.puntos;
    const zi = pts ? (pts.zonas || ZONAS).indexOf(zona) : -1;
    if (!pts || zi === -1) return { svg: '', convertidos: 0, errados: 0, disponible: false };
    let lista;
    if (sujeto === 'contra') lista = pts.contra || [];
    else if (sujeto && sujeto !== 'equipo') {
      const ji = (pts.ids || []).indexOf(String(sujeto));
      lista = ji === -1 ? [] : (pts.favor || []).filter(p => p[4] === ji);
    } else lista = pts.favor || [];
    const deZona = lista.filter(p => p[3] === zi);
    let convertidos = 0, errados = 0;
    const svg = deZona.map((p) => {
      const x = 150 - p[0], y = p[1];   // lateral×10 espejado; fondo×10
      if (p[2]) { convertidos++; return `<circle class="pbp-tiro-c" cx="${x}" cy="${y}" r="1.35"/>`; }
      errados++;
      return `<path class="pbp-tiro-e" d="M${x - 1.1} ${y - 1.1}L${x + 1.1} ${y + 1.1}M${x + 1.1} ${y - 1.1}L${x - 1.1} ${y + 1.1}"/>`;
    }).join('');
    return { svg, convertidos, errados, disponible: true };
  }

  /**
   * El mapa de tiro. PURO: conmutadores, SVG, tabla de zonas enlazada y el
   * diagnóstico sobre la cancha.
   * @param {{sujeto?: string, vista?: 'zonas'|'hex', metrica?: 'eficiencia'|'frecuencia', diag?: boolean, perspectiva?: boolean}} opciones
   */
  function mapa(paq, opciones) {
    const o = Object.assign({ sujeto: 'equipo', vista: 'zonas', metrica: 'eficiencia', diag: true, perspectiva: false, fijo: false, franja: null }, opciones);
    /* Fijo (Scouting): una sola vista, la que se lee para preparar el
       partido. Se fuerza acá para que ningún llamador la mezcle. */
    if (o.fijo) Object.assign(o, { sujeto: 'equipo', vista: 'zonas', metrica: 'eficiencia', diag: true, perspectiva: false });
    /* UN MAPA DE UNA FRANJA DEL RELOJ (2026-10-18): el llamador pasa el
       paquete ya recortado (`paqFranja`); acá solo se marca la caja, para
       que los conmutadores y la capa de tiros sigan en esa franja. */
    const franja = (o.franja !== null && o.franja !== undefined && o.franja !== '' && isFinite(o.franja)) ? Number(o.franja) : null;
    const s = sujetoTiros(paq, o.sujeto);
    if (!s) return vacio('Sin tiros suficientes para dibujar el mapa.');
    const G = geometria(paq);
    const geo = geometriaZonas(G);
    const hexes = s.hex || [];
    const zonas = (s.zonas || []).filter(z => z.i > 0);
    const totalI = zonas.reduce((a, z) => a + z.i, 0) || 1;
    const zonaPorId = {};
    zonas.forEach((z) => { zonaPorId[z.zona] = z; });
    const indiceLiga = new Map(((paq.liga || {}).hex || []).map(h => [h[0] + ',' + h[1], h]));
    const frecuencia = o.metrica === 'frecuencia';
    const marcas = o.diag ? marcasDiagnostico(paq, o.sujeto) : {};
    const clip = 'pbp-cancha-' + (++serial);
    const hayPuntos = !!(paq.tiros.detalle.puntos);

    let capaHex = '';
    if (o.vista === 'hex') {
      const maxI = Math.max.apply(null, hexes.map(h => h[2]).concat([1]));
      capaHex = hexes.map(([q, r, i, c, p]) => {
        const lateral = HEX_R * Math.sqrt(3) * (q + r / 2);
        const fondo = HEX_R * 1.5 * r;
        /* Solo hexágonos con centro DENTRO de la media cancha; el borde lo
           recorta el clipPath. */
        if (fondo < 0 || fondo > 14 || lateral < 0 || lateral > 15) return '';
        const vara = varaHex(paq, q, r, indiceLiga);
        const ppt = i ? p / i : null;
        const delta = ppt !== null && vara.ppt !== null ? ppt - vara.ppt : null;
        /* Tamaño por volumen con piso de medio hexágono: más chico no se lee y
           la grilla parece desfasada. Con 0,97 queda una junta fina. */
        const escala = frecuencia ? 1 : (0.5 + 0.5 * Math.sqrt(i / maxI));
        const radio = HEX_R * 10 * escala * 0.97;
        const cx = (15 - lateral) * 10, cy = fondo * 10;
        const pts = [0, 1, 2, 3, 4, 5].map((k) => {
          const a = Math.PI / 180 * (60 * k - 30);
          return (cx + radio * Math.cos(a)).toFixed(1) + ',' + (cy + radio * Math.sin(a)).toFixed(1);
        }).join(' ');
        const fill = frecuencia ? 'var(--acento, #f7941e)' : colorDelta(delta);
        const opac = frecuencia ? (0.12 + 0.88 * Math.sqrt(i / maxI)).toFixed(2) : (i >= 3 ? '0.92' : '0.45');
        const tip = c + '/' + i + ' (' + num(100 * c / i) + ' %) · ' + num(ppt, 2) + ' pts por tiro · '
          + (vara.ppt !== null ? 'vara ' + num(vara.ppt, 2) + ' (' + vara.fuente + ')' : 'sin vara') + ' · '
          + num(100 * i / totalI) + ' % de los tiros';
        return `<polygon class="pbp-hex" points="${pts}" style="fill:${fill}" fill-opacity="${opac}" data-pbp-tip="${esc(tip)}"/>`;
      }).join('');
    }

    const maxZona = Math.max.apply(null, zonas.map(x => x.i).concat([1]));
    const puntosSvg = (lista) => lista.map(([f, l]) => X(l) + ',' + Y(f)).join(' ');
    const poligonos = ZONAS.map((zona) => {
      const z = zonaPorId[zona];
      const liga = varaZona(paq, zona);
      let fill = 'transparent', fop = '0';
      let tip = zona + ' · ' + NOMBRES_ZONA[zona] + ' · sin tiros';
      if (z) {
        const delta = z.ppt !== null && liga ? z.ppt - liga.ppt : null;
        tip = zona + ' · ' + NOMBRES_ZONA[zona] + ' · ' + z.c + '/' + z.i + ' (' + num(z.pct) + ' %) · ' + num(z.ppt, 2)
          + ' pts por tiro · liga ' + num(liga && liga.ppt, 2) + ' · ' + num(100 * z.i / totalI) + ' % de los tiros';
        if (marcas[zona]) tip += ' · ' + marcas[zona].titulo;
        if (o.vista === 'zonas') {
          fill = frecuencia ? 'var(--acento, #f7941e)' : colorDelta(delta);
          fop = frecuencia ? (0.1 + 0.9 * Math.sqrt(z.i / maxZona)).toFixed(2) : (z.i >= 5 ? '0.8' : '0.35');
        }
      }
      return `<polygon class="pbp-zona" points="${puntosSvg(geo[zona].poligono)}" data-pbp-zona="${zona}" style="fill:${fill};fill-opacity:${fop}" data-pbp-tip="${esc(tip)}"><title>${esc(tip)}</title></polygon>`;
    }).join('');

    /* C/I en cada zona. En hexágonos se ve solo la zona activa (CSS). */
    const etiquetas = ZONAS.map((zona) => {
      const z = zonaPorId[zona];
      const e = geo[zona].etiqueta;
      if (!z || !e) return '';
      /* El texto se acota a la cancha: una esquina tiene su centro a medio
         metro de la lateral y «24/68» se saldría del dibujo. La insignia va
         ARRIBA del C/I y no al costado, que tapaba el primer dígito. */
      const cx = Math.max(10, Math.min(140, (15 - e[1]) * 10));
      const cy = Math.max(9, Math.min(134, e[0] * 10));
      const m = marcas[zona];
      return `<g class="pbp-etiqueta" data-pbp-zona="${zona}" pointer-events="none">
        ${m ? `<circle class="pbp-insignia pbp-diag-${m.clase}" cx="${cx.toFixed(1)}" cy="${(cy - 6.6).toFixed(1)}" r="2.7"/><text class="pbp-insignia-txt" x="${cx.toFixed(1)}" y="${(cy - 5.3).toFixed(1)}" text-anchor="middle">${m.insignia}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" class="pbp-etiqueta-ci">${z.c}/${z.i}</text>
        <text x="${cx.toFixed(1)}" y="${(cy + 4.4).toFixed(1)}" text-anchor="middle" class="pbp-etiqueta-pct">${num(z.pct, 0)} %</text>
      </g>`;
    }).join('');

    const contornos = Object.keys(marcas).map(zona => `<polygon class="pbp-contorno pbp-diag-${marcas[zona].clase}" points="${puntosSvg(geo[zona].poligono)}" pointer-events="none"/>`).join('');

    const boton = (clave, valor, texto) => `<button type="button" class="pbp-toggle" data-pbp-accion="${clave}:${valor}" aria-pressed="${String(o[clave]) === String(valor) ? 'true' : 'false'}">${texto}</button>`;
    const grupo = (rotulo, botones) => `<div class="pbp-grupo" role="group" aria-label="${rotulo}"><span class="pbp-grupo-rotulo">${rotulo}</span>${botones}</div>`;
    const muestra = (d) => `<span class="pbp-muestra" style="background:${colorDelta(d)}"></span>`;
    const leyenda = (frecuencia
      ? '<span class="dato-sec">Intensidad = porción de los tiros que salen de ahí.</span>'
      : `<span class="whitespace-nowrap">${muestra(-0.3)} peor que la liga</span>
         <span class="whitespace-nowrap">${muestra(0)} igual</span>
         <span class="whitespace-nowrap">${muestra(0.3)} mejor</span>
         <span class="dato-sec">${o.vista === 'hex' ? 'Tamaño = volumen. ' : ''}Color = puntos por tiro contra la liga en ese lugar.</span>`)
      + (hayPuntos ? '<span class="whitespace-nowrap"><span class="pbp-ley-c"></span> convertido · <span class="pbp-ley-e">✕</span> errado, al pasar o tocar una zona</span>' : '');

    const filas = zonas.slice().sort((a, b) => b.i - a.i).map((z) => {
      const liga = varaZona(paq, z.zona);
      const delta = z.ppt !== null && liga ? Math.round((z.ppt - liga.ppt) * 100) / 100 : null;
      const m = marcas[z.zona];
      return `<tr class="pbp-fila-zona border-b border-hairline/40 last:border-0" data-pbp-zona="${esc(z.zona)}" tabindex="0"
          aria-label="${esc(z.zona + ' ' + (NOMBRES_ZONA[z.zona] || ''))}: resaltar en la cancha y ver sus tiros">
        <td class="px-2 py-1 text-left text-xs whitespace-nowrap">${m ? `<span class="pbp-chip pbp-diag-${m.clase}" title="${esc(m.titulo)}">${m.insignia}</span> ` : ''}${esc(z.zona)} <span class="dato-sec">· ${esc(NOMBRES_ZONA[z.zona] || '')}</span></td>
        <td class="${TD}">${z.c}/${z.i}</td>
        <td class="${TD}">${num(z.pct)}</td>
        <td class="${TD}">${num(z.ppt, 2)}</td>
        <td class="${TD} font-semibold" style="color:${colorDelta(delta)}">${signo(delta, 2)}</td>
        <td class="${TD} dato-sec">${num(100 * z.i / totalI)}</td>
      </tr>`;
    }).join('');

    /* Scouting (punto 150): la tabla de zonas pasa a chips compactos con la
       barra de desvío del PPT contra la liga. Mismo data-pbp-zona: el
       enlace con la cancha y los tiros no cambia. */
    const maxDz = 0.5;
    const chips = zonas.slice().sort((a, b) => b.i - a.i).map((z) => {
      const liga = varaZona(paq, z.zona);
      const delta = z.ppt !== null && liga ? Math.round((z.ppt - liga.ppt) * 100) / 100 : null;
      const m = marcas[z.zona];
      const cls = delta === null || Math.abs(delta) < 0.02 ? 'dbar-neu' : delta > 0 ? 'dbar-pos' : 'dbar-neg';
      const glifo = delta === null || Math.abs(delta) < 0.02 ? '●' : delta > 0 ? '▲' : '▼';
      return `<div class="pbp-zona-chip rounded-lg border border-hairline p-2" data-pbp-zona="${esc(z.zona)}" tabindex="0" role="button"
          aria-label="${esc(z.zona + ' ' + (NOMBRES_ZONA[z.zona] || ''))}: resaltar en la cancha y ver sus tiros">
        <div class="flex items-center justify-between gap-1">
          <p class="text-[11px] text-white">${m ? `<span class="pbp-chip pbp-diag-${m.clase}" title="${esc(m.titulo)}">${m.insignia}</span> ` : ''}${esc(z.zona)} <span class="dato-sec">· ${esc(NOMBRES_ZONA[z.zona] || '')}</span></p>
          <span class="bento-chip" style="color:${colorDelta(delta)}">${glifo} ${signo(delta, 2)}</span>
        </div>
        <p class="text-[10px] font-mono dato-sec mt-0.5">${z.c}/${z.i} · ${num(z.pct)} % · ${num(z.ppt, 2)} PPT${liga ? ` (liga ${num(liga.ppt, 2)})` : ''} · ${num(100 * z.i / totalI)} % de sus tiros</p>
        <div class="dbar mt-1" aria-hidden="true"><div class="dbar-r ${cls}" style="width:${delta === null ? 0 : Math.min(50, 50 * Math.abs(delta) / maxDz).toFixed(1)}%"></div></div>
      </div>`;
    }).join('');
    const esJugador = o.sujeto !== 'equipo' && o.sujeto !== 'contra';
    /* Sub-cards del informe: solo el mapa principal del equipo (no el del
       jugador ni los de cada franja, que tienen la suya). */
    const piezaMapa = !esJugador && franja === null && !o.fijo;
    return `<div class="pbp-mapa-caja" data-pbp-sujeto="${esc(o.sujeto)}" data-pbp-vista="${o.vista}" data-pbp-metrica="${o.metrica}" data-pbp-diag="${o.diag ? '1' : '0'}" data-pbp-perspectiva="${o.perspectiva ? '1' : '0'}"${o.fijo ? ' data-pbp-fijo="1"' : ''}${franja !== null ? ` data-pbp-franja="${franja}"` : ''}>
      ${o.fijo ? `<p class="pbp-vista-fija text-[11px] text-muted mb-2">Lo que tira${franja !== null ? ' en ' + FRANJAS_RELOJ[franja] : ''} · Zonas · Color: eficiencia contra la liga</p>` : `<div class="pbp-controles">
        ${o.perspectiva && !esJugador ? grupo('Perspectiva', boton('sujeto', 'equipo', 'Lo que tira') + boton('sujeto', 'contra', 'Lo que le tiran')) : ''}
        ${grupo('Vista', boton('vista', 'zonas', 'Zonas') + boton('vista', 'hex', 'Hexágonos'))}
        ${grupo('Color', boton('metrica', 'eficiencia', 'Eficiencia vs liga') + boton('metrica', 'frecuencia', 'Frecuencia'))}
        ${grupo('Diagnóstico', boton('diag', o.diag ? '0' : '1', o.diag ? 'Ocultar' : 'Mostrar'))}
      </div>`}
      ${piezaMapa ? '<div data-subcard="equipo.tiro.mapa-zonas">' : ''}<div class="pbp-mapa-grid grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div>
          <svg class="pbp-mapa w-full max-w-md" viewBox="-4 -4 158 148" role="img" aria-label="Mapa de tiros de campo por zona">
            <defs><clipPath id="${clip}"><rect x="0" y="0" width="150" height="140"/></clipPath></defs>
            <g clip-path="url(#${clip})">${capaHex}${poligonos}${contornos}<g class="pbp-capa-tiros" pointer-events="none"></g></g>
            ${lineasCancha(G)}${etiquetas}
          </svg>
          <div class="pbp-leyenda text-[10px] mt-1">${leyenda}</div>
          <p class="pbp-capa-leyenda text-[11px] text-ink mt-1" aria-live="polite"></p>
        </div>
        <div>
          ${o.fijo ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2" data-pbp-zonas-bento="1">${chips}</div>` : `<div class="scrollbox"><table class="w-full">
            <thead><tr class="${TH}">
              <th class="px-2 pb-1 text-left">Zona</th><th class="px-2 pb-1">C/I</th><th class="px-2 pb-1">%</th>
              <th class="px-2 pb-1" title="Puntos por tiro de campo">PPT</th><th class="px-2 pb-1" title="PPT menos el de la liga en esa zona">vs liga</th>
              <th class="px-2 pb-1">% tiros</th></tr></thead>
            <tbody>${filas}</tbody></table></div>`}
          <p class="text-[11px] text-muted mt-2 no-imprimir">Pasá el mouse o tocá una fila o una zona: se ilumina en los dos lados${hayPuntos ? ' y aparecen sus tiros' : ''}. Tocar fija la zona.</p>
        </div>
      </div>${piezaMapa ? '</div>' : ''}
      ${o.diag ? (piezaMapa ? '<div data-subcard="equipo.tiro.mapa-diagnostico">' + listaDiagnostico(paq, o.sujeto, o.fijo) + '</div>' : listaDiagnostico(paq, o.sujeto, o.fijo)) : ''}
    </div>`;
  }

  const insigniaHtml = (clase, texto) => `<span class="pbp-chip pbp-diag-${clase}">${texto}</span>`;
  const ci = (f) => `${f.c}/${f.i} (${num(100 * f.c / f.i)} %)`;

  /** La lectura escrita del diagnóstico que marca la cancha. PURA. */
  /* Cómo lee el DT cada lista cuando el mapa es del RIVAL (Scouting): lo que
     el rival hace bien es lo que nuestra defensa tiene que cerrar. */
  const LECTURA_SCOUTING = {
    explotar: 'Áreas de máxima eficiencia ofensiva del rival. Lectura para el DT: zonas donde nuestra defensa debe priorizar ajustes, cerrar espacios y ajustar ayudas para negar el tiro.',
    evitar: 'Áreas de bajo rendimiento del rival. Lectura para el DT: zonas que nuestra defensa puede flotar o liberar para incentivar que el rival tome tiros de baja efectividad.',
  };

  function listaDiagnostico(paq, sujeto, scouting) {
    const item = (clase, insignia, texto) => `<li class="text-xs text-ink leading-snug mb-1.5">${insigniaHtml(clase, insignia)} ${texto}</li>`;
    const nota = '<p class="text-[11px] text-muted mt-1" data-pbp-ajuste="1">Ajustado por muestra: antes de compararla con la liga, una zona con pocos tiros se acerca a la liga (un 0/3 pesa menos que un 1/8).</p>';
    if (sujeto && sujeto !== 'equipo' && sujeto !== 'contra') {
      const d = diagnosticoJugador(paq, sujeto);
      if (!d) return '';
      const pp = (v) => signo(Math.round(v * 100), 0) + ' pp';
      const vol = (f) => (f.vol !== null ? num(f.vol, 1) + ' intentos x PJ' : f.i + ' intentos');
      /* Bento (2026-10-26): cada lista es una tarjeta de ALERTA TÁCTICA con su
         icono (★ ↑ ≈ ✕) y su tono (verde, azul, ámbar, rojo): nunca solo
         color. Las clases .rend-* son las de la card de Rendimiento. */
      const alertaT = (tono, icono, f, texto) => `<div class="rend-alerta rend-t-${tono}" role="note">
        <b><span aria-hidden="true">${icono}</span> ${esc(f.zona)} · ${esc(f.nombre)}</b><span>${texto}</span></div>`;
      const bloque = (titulo, tono, lista, fn, vacioTxt) => `<section class="rend-card" data-diag="${tono}">
        <h5 class="rend-card-t">${titulo}</h5>
        ${lista.length ? `<div class="rend-alertas">${lista.map(fn).join('')}</div>` : `<p class="rend-mini">${vacioTxt}</p>`}</section>`;
      return `<div class="pbp-diagnostico rend-raiz mt-3">
        <p class="rend-pie-t"><b>Diagnóstico táctico individual</b> · volumen por zona (intentos por partido${d.pj ? ', ' + d.pj + ' PJ con minutos' : ''}) y acierto contra la liga en esa zona.</p>
        <div class="rend-grid">
          ${bloque('★ Picos de rendimiento', 'pos', d.picos, f => alertaT('pos', '★', f, `${ci(f)}, ${vol(f)} · ${pp(f.dCrudo)} sobre la liga (${num(100 * f.ligaConv, 0)} %).`), 'Ninguna zona con muestra rinde claramente por encima de la liga.')}
          ${bloque('↑ Puntos a explotar', 'info', d.explotar, f => alertaT('info', '↑', f, `${ci(f)} con solo ${vol(f)} · ${pp(f.dCrudo)} sobre la liga: sumarle volumen.`), 'Sin zonas eficientes y poco usadas.')}
          ${bloque('≈ Criterios de ajuste', 'aviso', d.ajuste, f => alertaT('aviso', '≈', f, `${num(100 * f.share, 0)} % de sus tiros (${vol(f)}) con acierto de liga, ${num(100 * f.conv, 0)} % contra ${num(100 * f.ligaConv, 0)} %: seleccionar mejor el tiro.`), 'Sin zonas de mucho volumen con acierto apenas de liga.')}
          ${bloque('✕ Puntos de fuga', 'neg', d.fuga, f => alertaT('neg', '✕', f, `${ci(f)}, ${vol(f)} · ${pp(f.dCrudo)} bajo la liga: ≈ ${num(Math.max(0, f.perdidos), 0)} puntos por debajo de lo esperado.`), 'Ninguna zona con muestra cae claramente por debajo de la liga.')}
        </div>
        <details class="rend-detalle mt-2"><summary>Lectura detallada</summary><ul><li class="text-muted">${nota.replace(/<[^>]+>/g, '')}</li></ul></details>
      </div>`;
    }
    const d = diagnosticoZonas(paq, sujeto);
    if (!d) return '';
    if (d.tipo === 'contra') {
      return `<div class="pbp-diagnostico mt-3">${subtitulo('Radar defensivo · las 3 zonas críticas que libera')}
        <ul>${d.criticas.length ? d.criticas.map((f, i) => item('critica', String(i + 1), `<b class="text-white">${esc(f.zona)} · ${esc(f.nombre)}</b>: le convierten ${ci(f)}, ${num(f.ppt, 2)} pts por tiro contra ${num(f.liga.ppt, 2)} de la liga: ≈ ${num(f.deMas, 0)} puntos de más concedidos.`)).join('')
          : '<li class="text-xs text-muted">Ninguna zona con muestra concede por encima de la liga.</li>'}</ul>${nota}</div>`;
    }
    const expl = d.explotar
      ? item('explotar', '★', `<b class="text-white">Zona a explotar · ${esc(d.explotar.zona)} ${esc(d.explotar.nombre)}</b>: ${ci(d.explotar)}, ${num(d.explotar.ppt, 2)} pts por tiro contra ${num(d.explotar.liga.ppt, 2)} de la liga.`)
      : '<li class="text-xs text-muted">Ninguna zona con muestra rinde por encima de la liga.</li>';
    const mej = d.mejora.map(f => item('mejora', '↑', `<b class="text-white">Zona de mejora · ${esc(f.zona)} ${esc(f.nombre)}</b>: ${num(f.ppt, 2)} pts por tiro, ${signo(Math.round(f.ganancia * 100) / 100, 2)} sobre el promedio del equipo (${num(d.ppt, 2)}): cada tiro redirigido ahí suma.`)).join('');
    const evi = d.evitar.map(f => item('evitar', '✕', `<b class="text-white">${f.accion === 'evitar' ? 'Evitar' : 'Corregir la selección'} · ${esc(f.zona)} ${esc(f.nombre)}</b>: ${ci(f)}, ${num(f.ppt, 2)} contra ${num(f.liga.ppt, 2)} de la liga: ≈ ${num(f.perdidos, 0)} puntos por debajo de lo esperado en la temporada.`)).join('');
    if (scouting) {
      /* Bento (punto 150): tarjetas de alerta con el delta de PPT contra la liga. */
      const dz = (f) => signo(Math.round((f.ppt - f.liga.ppt) * 100) / 100, 2) + ' PPT vs liga';
      const alertaZ = (tono, icono, f, texto) => `<div class="rend-alerta rend-t-${tono}" role="note" data-pbp-zona="${esc(f.zona)}">
        <b><span aria-hidden="true">${icono}</span> ${esc(f.zona)} · ${esc(f.nombre)}</b><span>${texto}</span></div>`;
      const explotar = (d.explotar ? [d.explotar] : []).map(f => alertaZ('neg', '★', f, `${ci(f)} · ${num(f.ppt, 2)} PPT (liga ${num(f.liga.ppt, 2)}) · ${dz(f)}.`))
        .concat(d.mejora.map(f => alertaZ('info', '↑', f, `${num(f.ppt, 2)} PPT, ${signo(Math.round(f.ganancia * 100) / 100, 2)} sobre su promedio (${num(d.ppt, 2)}).`)));
      const evitar = d.evitar.map(f => alertaZ('pos', '✕', f, `${ci(f)} · ${num(f.ppt, 2)} PPT (liga ${num(f.liga.ppt, 2)}) · ${dz(f)}: ≈ ${num(f.perdidos, 0)} puntos por debajo de lo esperado.`));
      const caja = (titulo, tono, lista, vacioTxt, lec) => `<section class="rend-card" data-diag="${tono}">
        <h5 class="rend-card-t" title="${esc(lec)}">${titulo}</h5>
        ${lista.length ? `<div class="rend-alertas">${lista.join('')}</div>` : `<p class="rend-mini">${vacioTxt}</p>`}</section>`;
      return `<div class="pbp-diagnostico rend-raiz mt-3" data-pbp-diag-bento="1">
        <div class="rend-grid">
          ${caja('★ Zonas a explotar · cerrarlas', 'neg', explotar, 'Ninguna zona con muestra rinde por encima de la liga.', LECTURA_SCOUTING.explotar)}
          ${caja('✕ Zonas ineficientes · flotarlas', 'pos', evitar, 'Ninguna zona con muestra cuesta puntos claros contra la liga.', LECTURA_SCOUTING.evitar)}
        </div>
        <p class="rend-mini" data-pbp-lectura="explotar">Lo que el rival hace bien es lo que nuestra defensa debe cerrar; lo que hace mal, lo que puede liberar. Ajustado por muestra (un 0/3 pesa menos que un 1/8).</p>
      </div>`;
    }
    const lectura = (clave) => (scouting
      ? `<p class="pbp-lectura text-[11px] text-ink mb-2" data-pbp-lectura="${clave}">${esc(LECTURA_SCOUTING[clave])}</p>` : '');
    const titulo = (texto, clave) => (scouting
      ? `<h5 class="text-[11px] uppercase tracking-wider text-muted mb-1" title="${esc(LECTURA_SCOUTING[clave])}">${texto} <span aria-hidden="true">ⓘ</span></h5>`
      : subtitulo(texto));
    return `<div class="pbp-diagnostico mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>${titulo('Zonas a explotar', 'explotar')}${lectura('explotar')}<ul>${expl}${mej}</ul></div>
      <div>${titulo('Zonas ineficientes · evitar o corregir', 'evitar')}${lectura('evitar')}<ul>${evi || '<li class="text-xs text-muted">Ninguna zona con muestra cuesta puntos claros contra la liga.</li>'}</ul></div>
      <div class="sm:col-span-2">${nota}</div>
    </div>`;
  }

  /* El mapa del paquete @1 (celdas de 1 m), para no romper un paquete viejo. */
  function mapaViejo(paq) {
    const celdas = (paq.tiros && paq.tiros.celdas) || [];
    if (!celdas.length) return vacio('Sin tiros registrados.');
    const max = Math.max.apply(null, celdas.map(c => c.i));
    return `<svg class="pbp-mapa w-full max-w-md" viewBox="-4 -4 158 148" role="img" aria-label="Mapa de tiros">${celdas.map((c) => {
      const pct = c.i ? c.c / c.i : 0;
      const color = pct >= 0.55 ? '#16a34a' : pct >= 0.4 ? '#d97706' : '#dc2626';
      return `<rect x="${(14 - c.y) * 10}" y="${c.x * 10}" width="10" height="10" style="fill:${color}" fill-opacity="${(0.15 + 0.85 * Math.sqrt(c.i / max)).toFixed(2)}"><title>${c.c}/${c.i}</title></rect>`;
    }).join('')}${lineasCancha(GEOMETRIA)}</svg>`;
  }

  /* --------------------------------------------- secciones (opcional) */

  /* El bloque `secciones` (motorstats-ingestion, `secciones-web@1`) es un
     campo OPCIONAL del paquete @3: lo suma la ingesta cuando bajó la ficha
     del equipo en el sitio de la competencia (estadísticas del equipo, de
     cada jugador, líderes y tabla), más el último partido del play-by-play
     validado.

     LA REGLA ES LA RETROCOMPATIBILIDAD: un paquete sin el bloque —todos los
     publicados antes del 2026-10-02— se pinta exactamente igual que antes,
     y uno con el bloque roto o a medias tampoco se cae. Cada pieza se pinta
     solo si su dato tiene la forma esperada, y el bloque entero va adentro
     de un try: un error acá NO puede tumbar los quintetos. */

  const esObjeto = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const lista = (x) => (Array.isArray(x) ? x : []);
  const esNum = (x) => typeof x === 'number' && isFinite(x);

  /** ¿El paquete trae el bloque? Sin él, ninguna card de secciones se dibuja. */
  const tieneSecciones = (paq) => !!(paq && esObjeto(paq.secciones));

  /** Líderes del plantel (top 3 por estadística) y destacados del último partido. */
  function bloqueLideres(sec) {
    const lid = lista(sec.lideres).filter(L => esObjeto(L) && lista(L.top).filter(esObjeto).length);
    const u = esObjeto(sec.ultimo) ? sec.ultimo : null;
    const dest = u ? lista(u.destacados).filter(d => esObjeto(d) && esNum(d.v)) : [];
    if (!lid.length && !dest.length) return '';
    const tarjetas = lid.map(L => `<div class="pbp-sec-lider">${subtitulo(esc(L.t || L.tipo))}
        <ol class="text-xs">${lista(L.top).filter(esObjeto).map((x, i) => `<li class="flex justify-between gap-2 ${i === 0 ? 'text-white font-bold' : 'text-ink'}">
          <span title="${esc(x.n)}">${i + 1}. ${esc(apellido(x.n))}</span><span class="font-mono">${num(x.v)}</span></li>`).join('')}</ol>
      </div>`).join('');
    const titUltimo = 'Último partido · ' + esc(u && u.fecha ? u.fecha : '') + ' · ' + (u && u.condicion === 'V' ? 'en ' : 'vs ') + esc(u && u.rival ? u.rival : '')
      + (u && esNum(u.propios) && esNum(u.rivales) ? ' · ' + esc(u.propios) + '-' + esc(u.rivales) : '');
    const ultimo = dest.length ? `<div class="pbp-sec-ultimo mt-3">${subtitulo(titUltimo)}
        <ul class="flex flex-wrap gap-2">${dest.map(d => `<li class="pbp-chip text-xs"><span class="dato-sec">${esc(d.t)}</span>
          <b class="text-white">${esc(apellido(d.n))}</b> <span class="font-mono">${esc(d.v)}</span></li>`).join('')}</ul>
      </div>` : '';
    return (lid.length ? `<div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">${tarjetas}</div>` : '') + ultimo;
  }

  /** La tabla de posiciones del grupo, con el equipo marcado con texto (◀), no solo color. */
  function tablaPosicionesSec(sec, idEquipo) {
    const c = esObjeto(sec.clasificacion) ? sec.clasificacion : null;
    const filas = c ? lista(c.filas).filter(f => esObjeto(f) && f.n) : [];
    if (!filas.length) return '';
    return `<p class="text-[11px] text-muted mb-2">${esc([c.fase, c.zona].filter(Boolean).join(' · '))}</p>
      <div class="scrollbox"><table class="w-full">
      <thead><tr><th class="${TH}">#</th><th class="${TH} text-left">Equipo</th><th class="${TH}">PJ</th><th class="${TH}">G</th>
        <th class="${TH}">P</th><th class="${TH}">PF</th><th class="${TH}">PC</th><th class="${TH}">PTS</th></tr></thead>
      <tbody>${filas.map((f) => {
        const propio = idEquipo != null && String(f.id) === String(idEquipo);
        return `<tr class="${propio ? 'fila-destacada' : ''}"><td class="${TD}">${esc(f.pos)}</td>
          <td class="px-2 py-1 text-left text-xs ${propio ? 'text-white font-bold' : 'text-ink'} whitespace-nowrap">${esc(f.n)}${propio ? ' ◀' : ''}</td>
          <td class="${TD}">${esc(f.pj)}</td><td class="${TD}">${esc(f.g)}</td><td class="${TD}">${esc(f.p)}</td>
          <td class="${TD}">${esc(f.pf)}</td><td class="${TD}">${esc(f.pc)}</td><td class="${TD}">${esc(f.pts)}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  /**
   * Las cards de `secciones`. PURO. '' si el paquete no trae el bloque, y ''
   * —no una excepción— si lo trae roto.
   * @param {string} contexto 'scouting': tablero, líderes y jugadores; la
   *   ficha del equipo suma la tabla de posiciones.
   */
  function bloqueSecciones(paq, contexto) {
    if (!tieneSecciones(paq)) return '';
    try {
      const sec = paq.secciones;
      const avisos = lista(sec.avisos).filter(esObjeto);
      /* «Estadísticas del equipo» y «Estadísticas de jugadores» se sacaron a
         pedido del club (2026-10-02): son redundantes con la pestaña Plantel
         de Equipos y con la sección Jugadores. Quedan los líderes y, en
         Equipos, la tabla de posiciones. */
      const piezas = [
        ['sec-lideres', 'Líderes y destacados del último partido', bloqueLideres(sec), 'equipo.pbp.lideres'],
      ];
      if (contexto !== 'scouting') piezas.push(['sec-tabla', 'Tabla de posiciones', tablaPosicionesSec(sec, paq.idEquipo), 'equipo.pbp.tabla-posiciones']);
      const cuerpo = piezas.filter(p => p[2]).map(p => seccion(p[0], p[1], p[2], { subcard: p[3] })).join('');
      if (!cuerpo) return '';
      return `<div class="pbp-secciones" data-pbp-secciones="1">${cuerpo}${avisos.length ? `
        <p class="text-[11px] text-muted mt-2" title="${esc(avisos.map(a => a.d).join(' · '))}">${avisos.length} control${avisos.length === 1 ? '' : 'es'} de la ficha no cerraron contra el sitio: el dato del sitio es así (pasá el mouse para verlos).</p>` : ''}
      </div>`;
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[pbp] el bloque secciones no se pudo pintar:', e && e.message);
      return '';
    }
  }

  /* ------------------------------------------------------------- todo */

  /* sgadd-unidades.js se carga antes que este archivo; en Node se pide. */
  function moduloUnidades() {
    if (typeof SGADD_UNIDADES !== 'undefined') return SGADD_UNIDADES;
    try { return require('./sgadd-unidades.js'); } catch (e) { return null; }
  }

  /* La card «Con quién se ganó y con quién se perdió» (punto 197). */
  function moduloConQuien() {
    if (typeof SGADD_CONQUIEN !== 'undefined') return SGADD_CONQUIEN;
    try { return require('./sgadd-conquien.js'); } catch (e) { return null; }
  }
  /** Sin la cancha entera de ese partido, el aviso que hace que la sección no se muestre. */
  function conQuienPartido(paq, pp, equipo) {
    const C = moduloConQuien();
    return (C && C.html(paq, pp, { equipo: equipo })) || vacio('Sin la cancha completa de este partido.');
  }

  /**
   * La card de QUINTETOS de un equipo. PURO. El mapa de tiro es otra card
   * (`mapaCard`) y el motor táctico va al final, a pedido del club.
   * Todas las sub-cards arrancan CERRADAS (pedido del club, 2026-09-18): el
   * DT abre la que quiere analizar y la página no se hace eterna.
   * En Scouting la card se acota a lo que sirve para preparar el partido:
   * últimos 5 (inicial contra cierre), el clutch y quién decide los finales.
   * @param {object} paq  `analitica-pbp-web@1`, `@2` o `@3`
   * @param {{contexto?: string}} opciones
   */
  function html(paq, opciones) {
    if (!paq || !paq.esquema) return vacio('Sin análisis de play-by-play.');
    const o = opciones || {};
    const u = paq.umbrales || {};
    const v2 = !!(paq.tiros && paq.tiros.detalle);
    const notaClutch = 'Últimos 5 minutos del 4.º cuarto o del suplementario con el partido a 5 o menos, medido antes de cada acción.';
    if ((opciones || {}).contexto === 'scouting') {
      return `<div class="pbp-bloque" data-pbp-listo="1" data-pbp-contexto="scouting">
        ${notaLaboratorio(paq)}
        ${v2 ? seccion('ultimos5', 'Últimos 5 partidos · inicial contra cierre', tablaUltimos5(paq)) : ''}
        ${v2 && paq.rotaciones ? seccion('rotaciones', 'Rotaciones · minuto a minuto', heatmapRotaciones(paq) + '<p class="text-[10px] dato-sec mt-1">Parte de los partidos en que cada jugador estuvo en cancha, minuto a minuto.</p>') : ''}
        ${seccion('decide', 'Quién decide los finales', tablaClutch(paq), { nota: 'Usos = PLAYS del motor, en los finales apretados.' })}
        ${bloqueSecciones(paq, 'scouting')}
      </div>`;
    }
    const trios = `<details class="pbp-detalle pbp-sub mt-3"><summary class="pbp-resumen text-[11px] uppercase tracking-wider text-muted cursor-pointer select-none">Tríos con más minutos</summary>${tablaCombos(paq, paq.trios, 'Trío')}</details>
      <details class="pbp-detalle pbp-sub mt-2"><summary class="pbp-resumen text-[11px] uppercase tracking-wider text-muted cursor-pointer select-none">Dúos con más minutos</summary>${tablaCombos(paq, paq.duos, 'Dúo')}</details>`;
    /* LAS UNIDADES A ELECCIÓN (punto 187, 2026-12-05): con la cancha tramo a
       tramo en el paquete, la card arranca con el mejor y el más usado, las
       fotos para tocar, la tabla ordenable y las rotaciones a todo el ancho
       (sgadd-unidades.js). Sin tramos —paquete viejo— siguen las tablas del
       paquete y el minuto a minuto de siempre. Las dos van ABIERTAS: son lo
       primero que el DT viene a ver. */
    const U = moduloUnidades();
    let uni = null;
    try { uni = U ? U.html(paq, U.estadoDe(o.equipo || paq.equipo), { equipo: o.equipo || '' }) : null; } catch (e) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[pbp] las unidades no se pudieron pintar:', e && e.message);
      uni = null;
    }
    const notaUmbral = 'NET/pos: puntos a favor menos en contra cada 100 posesiones. Con ~ y atenuados, menos de '
      + (u[5] || 15) + ' minutos juntos: se muestran, pero todavía no dicen mucho.';
    const bloqueUnidades = uni
      ? seccion('quintetos', 'Quintetos, tríos y dúos · mejor, más usado y a elección', uni.unidades, { de: 'equipo.pbp.quintetos-destacados equipo.pbp.quintetos-todas', abierta: true })
        + (v2 ? seccion('rotaciones', 'Rotaciones · minuto a minuto', uni.rotaciones || heatmapRotaciones(paq), { subcard: 'equipo.pbp.rotaciones', abierta: true }) : '')
      : seccion('quintetos', 'Quintetos con más minutos', `<div data-subcard="equipo.pbp.quintetos-todas">${tablaCombos(paq, paq.quintetos, 'Quinteto') + trios}</div>`, { de: 'equipo.pbp.quintetos-todas', nota: notaUmbral })
        + (v2 ? seccion('rotaciones', 'Rotaciones · minuto a minuto', heatmapRotaciones(paq), { subcard: 'equipo.pbp.rotaciones' }) : '');
    return `<div class="pbp-bloque" data-pbp-listo="1">
      ${notaLaboratorio(paq)}
      ${uni ? bloqueUnidades : ''}
      ${seccion('clave', 'Quinteto inicial y de cierre', `<div data-subcard="equipo.pbp.clave-inicial-cierre"><div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div>${subtitulo('Quinteto inicial')}${tablaClave(paq, paq.iniciales)}</div>
          <div>${subtitulo('Cierre · más minutos en los últimos 5\'')}${tablaClave(paq, paq.cierre && paq.cierre.ultimos5)}</div>
          <div>${subtitulo('Cierre · en cancha al final')}${tablaClave(paq, paq.cierre && paq.cierre.alFinal)}</div>
        </div></div>${v2 ? `<div class="mt-3" data-subcard="equipo.pbp.clave-ultimos5">${subtitulo('Últimos 5 partidos · inicial contra cierre')}${tablaUltimos5(paq)}</div>` : ''}`, { de: 'equipo.pbp.clave-inicial-cierre equipo.pbp.clave-ultimos5' })}
      ${uni ? '' : bloqueUnidades}
      ${v2 ? seccion('cuartos', 'Cuartos y momentum', bloqueCuartos(paq), { de: 'equipo.pbp.cuartos-tabla equipo.pbp.cuartos-momentum' }) : ''}
      ${seccion('clutch', 'Clutch · quién decide los finales', bloqueClutch(paq),
        { subcard: 'equipo.pbp.clutch', nota: notaClutch + ' Usos = PLAYS del motor.' })}
      ${v2 ? seccion('tactico', 'Motor táctico · puntos de fuga y combinaciones', bloqueTactico(paq),
        { de: 'equipo.pbp.tactico-fuga equipo.pbp.tactico-combinaciones', nota: 'Solo combinaciones con muestra suficiente. Es una lectura de los números, no una orden: decide el cuerpo técnico.' }) : ''}
      ${bloqueSecciones(paq, 'equipo')}
    </div>`;
  }

  /** La card de ROTACIONES (punto 150): el minuto a minuto, que en Scouting va
   *  entre la card de Quintetos y la del Mapa de tiro. PURA. */
  function rotacionesCard(paq) {
    if (!paq || !paq.esquema || !(paq.tiros && paq.tiros.detalle) || !paq.rotaciones) return vacio('Sin rotaciones de este equipo en el laboratorio.');
    return `<div class="pbp-bloque" data-pbp-listo="1" data-pbp-contexto="scouting">${heatmapRotaciones(paq)}
      <p class="text-[10px] dato-sec mt-1">Parte de los partidos en que cada jugador estuvo en cancha, minuto a minuto.</p></div>`;
  }

  /**
   * La card MAPA DE TIRO de un equipo. PURO.
   * @param {{propio?: object, fijo?: boolean, identidad?: object}} opciones  en Scouting, el paquete del otro lado del
   *   cruce, y `fijo`: la vista queda en «Lo que tira · Zonas · Eficiencia vs liga», sin conmutadores.
   *   Abajo va el reloj de posesión (`relojMapaTiro`, 2026-10-18).
   */
  function mapaCard(paq, opciones) {
    const o = opciones || {};
    paq = normalizarReloj(paq);
    if (!paq || !paq.esquema) return vacio('Sin análisis de play-by-play.');
    if (!(paq.tiros && paq.tiros.detalle)) {
      return `<div class="pbp-bloque" data-pbp-listo="1">${notaLaboratorio(paq)}${mapaViejo(paq)}</div>`;
    }
    let cruce = '';
    const c = o.propio && o.propio !== paq ? cruceZonas(paq, o.propio) : null;
    if (c) {
      const li = (x, ta, va, tb, vb) => `<li class="text-xs leading-snug mb-1"><b class="text-white">${esc(x.zona)} · ${esc(x.nombre)}</b>
        <span class="dato-sec">· ${ta} ${signo(Math.round(va * 100) / 100, 2)} · ${tb} ${signo(Math.round(vb * 100) / 100, 2)} pts por tiro contra la liga</span></li>`;
      const nada = '<li class="text-xs text-muted">Ninguna zona donde coincidan las dos cosas.</li>';
      cruce = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
        <div>${subtitulo('Atacar ahí · ' + esc(o.propio.equipo) + ' rinde y ' + esc(paq.equipo) + ' concede')}
          <ul>${c.atacar.length ? c.atacar.map(x => li(x, 'nuestro ataque', x.propio, 'lo que concede', x.rival)).join('') : nada}</ul></div>
        <div>${subtitulo('Cerrar ahí · ' + esc(paq.equipo) + ' rinde y ' + esc(o.propio.equipo) + ' concede')}
          <ul>${c.cerrar.length ? c.cerrar.map(x => li(x, 'su ataque', x.rival, 'lo que concedemos', x.propio)).join('') : nada}</ul></div>
      </div>`;
    }
    return `<div class="pbp-bloque" data-pbp-listo="1">
      ${notaLaboratorio(paq)}
      <div data-subcard-de="equipo.tiro.mapa-zonas equipo.tiro.mapa-diagnostico">${o.fijo ? mapa(paq, { fijo: true }) : mapa(paq, { sujeto: 'equipo', perspectiva: true })}</div>
      ${cruce}
      ${relojMapaTiro(paq, { fijo: !!o.fijo, identidad: o.identidad })}
    </div>`;
  }

  /**
   * El mapa y el diagnóstico de UN jugador, para la pestaña Tiro de su ficha. PURO.
   * El jugador se busca por nombre normalizado en el paquete de su equipo.
   */
  function jugador(paq, nombre) {
    paq = normalizarReloj(paq);
    if (!paq || !paq.tiros || !paq.tiros.detalle) return vacio('El análisis de tiro por jugador todavía no está cargado para este equipo.');
    const id = Object.keys(paq.jugadores || {}).find(k => norm(paq.jugadores[k].n) === norm(nombre));
    const det = id ? (paq.tiros.detalle.jugadores || []).find(j => String(j.id) === String(id)) : null;
    /* EL MAPA SE DIBUJA SIEMPRE (2026-10-08): con 3, 7 o 12 tiros se ve
       dónde tiró. Lo que se calla con poca muestra es el diagnóstico.
       Un paquete anterior al cambio no trae al jugador en el detalle (solo
       viajaban los de 15 tiros o más): se dibujan sus tiros sueltos. */
    if (!det) {
      const pts = paq.tiros.detalle.puntos;
      const ji = pts && id ? (pts.ids || []).indexOf(String(id)) : -1;
      const suyos = ji === -1 ? [] : (pts.favor || []).filter(p => p[4] === ji);
      if (!suyos.length) return vacio('Sin tiros de campo ubicados en los partidos con play-by-play de ' + esc(paq.equipo) + '.');
      return `<div class="pbp-bloque" data-pbp-listo="1">
        <p class="text-xs text-ink mb-2"><b>Laboratorio</b> · muestra chica: sin diagnóstico. <span class="dato-sec">Play-by-play oficial, ${partidosConTiros(paq)} partidos de ${esc(paq.equipo)}.</span></p>
        ${canchaConTiros(suyos, 'Tiros de ' + nombre)}</div>`;
    }
    const chica = det.i < MIN_TIROS_DIAGNOSTICO;
    const vara = paq.liga && paq.liga.total ? paq.liga.total.ppt : null;
    return `<div class="pbp-bloque" data-pbp-listo="1">
      <p class="text-xs text-ink mb-2"><b>Laboratorio</b> · ${det.c}/${det.i} tiros de campo (${num(100 * det.c / det.i)} %) ·
        <b>${num(det.ppt, 2)}</b> puntos por tiro <span class="dato-sec">(liga ${num(vara, 2)})</span> · distancia mediana ${num(det.dist)} m
        ${det.pj ? '· ' + det.pj + ' PJ con minutos' : ''} ·
        <span class="dato-sec">play-by-play oficial, ${partidosConTiros(paq)} partidos de ${esc(paq.equipo)}</span></p>
      <div data-subcard="mapa.zonas">
      ${chica ? `<div class="rend-raiz"><div class="rend-alerta rend-t-aviso" role="note"><b><span aria-hidden="true">●</span> Muestra chica</b><span>Menos de ${MIN_TIROS_DIAGNOSTICO} tiros de campo: el mapa muestra dónde tiró, sin diagnóstico.</span></div></div>` : ''}
      ${mapa(paq, { sujeto: String(id), diag: !chica })}
      </div>
      ${relojJugador(paq, String(id))}
    </div>`;
  }

  /* ========================================= EL MAPA DEL JUGADOR POR VENTANA (2026-11-27)

     La card Mapa de tiro del jugador suma un selector: Temporada · Últimos
     4 · 6 · 10, y Condición (local / visitante), Resultado (ganado /
     perdido) y Rival. Sale de `partidosPbp`, que trae los tiros de cada
     partido con su tirador (punto 165) y su condición, rival y marcador.
     El paquete guarda los últimos 10 partidos con play-by-play del equipo
     (TOPE_PARTIDOS de la ingesta): cualquier filtro mira esos, y la card lo
     dice. «Temporada» sin otro filtro es el detalle de toda la temporada.
     Las ventanas cuentan partidos del EQUIPO; la card dice en cuántos tiró. */
  const VENTANAS_JUGADOR = [0, 4, 6, 10];
  const filtrosJugador = new Map();
  function filtroJugador(f) {
    const o = f || {};
    return {
      n: VENTANAS_JUGADOR.indexOf(Number(o.n)) > 0 ? Number(o.n) : 0,
      cond: o.cond === 'LOCAL' || o.cond === 'VISITANTE' ? o.cond : '',
      res: o.res === 'G' || o.res === 'P' ? o.res : '',
      rival: o.rival ? String(o.rival) : '',
    };
  }
  const filtroJugadorActivo = f => !!(f && (f.n || f.cond || f.res || f.rival));
  /** Los partidos del paquete con el tirador en cada tiro, del más nuevo al más viejo. */
  function partidosConTirador(paq) {
    return ((paq && paq.partidosPbp) || [])
      .filter(pp => pp && pp.tiros && Array.isArray(pp.tiros.favor) && Array.isArray(pp.ids)
        && pp.tiros.favor.every(p => Array.isArray(p) && p.length >= 5))
      .slice().sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
  }
  const resultadoDe = pp => (Array.isArray(pp.final) && pp.final.length === 2 && pp.final[0] !== pp.final[1]
    ? (pp.final[0] > pp.final[1] ? 'G' : 'P') : '');
  /** Los partidos que deja pasar el filtro. PURA. */
  function partidosDelFiltro(paq, filtro) {
    const f = filtroJugador(filtro);
    let l = partidosConTirador(paq);
    if (f.cond) l = l.filter(pp => String(pp.condicion || '').toUpperCase() === f.cond);
    if (f.res) l = l.filter(pp => resultadoDe(pp) === f.res);
    if (f.rival) l = l.filter(pp => norm(pp.rival) === norm(f.rival));
    if (f.n) l = l.slice(0, f.n);
    return l;
  }
  const cacheFiltro = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /**
   * El paquete con el detalle de tiros armado SOLO con los partidos del
   * filtro, con la misma forma que `paq.tiros.detalle` (así el mismo `mapa()`,
   * la capa de tiros y los mapas por franja lo leen igual). PURA.
   */
  function paqFiltrado(paq, filtro) {
    const f = filtroJugador(filtro);
    const k = [f.n, f.cond, f.res, f.rival].join('|');
    const memo = cacheFiltro ? (cacheFiltro.get(paq) || {}) : {};
    if (memo[k]) return memo[k];
    const partidos = partidosDelFiltro(paq, f);
    const det0 = (paq.tiros && paq.tiros.detalle) || {};
    const orden = (det0.puntos && det0.puntos.zonas) || ZONAS;
    const ids = [], ix = new Map(), fav = [], con = [], porJ = {}, pj = {};
    const global = (id) => { if (!ix.has(id)) { ix.set(id, ids.length); ids.push(id); } return ix.get(id); };
    partidos.forEach((pp) => {
      const vio = new Set();
      pp.tiros.favor.forEach((p) => {
        const id = p[4] >= 0 && pp.ids[p[4]] != null ? String(pp.ids[p[4]]) : null;
        const g = id === null ? -1 : global(id);
        const t = [p[0], p[1], p[2], p[3], g, p.length >= 6 ? p[5] : -1];
        fav.push(t);
        if (g >= 0) { (porJ[g] || (porJ[g] = [])).push(t); vio.add(id); }
      });
      (pp.tiros.contra || []).forEach((p) => { con.push([p[0], p[1], p[2], p[3], -1, p.length >= 6 ? p[5] : -1]); });
      vio.forEach((id) => { pj[id] = (pj[id] || 0) + 1; });
    });
    const ARO = [1.575, 7.5];
    const jugadores = Object.keys(porJ).map((g) => {
      const lista = porJ[g], id = ids[Number(g)];
      const a = agregarPuntos(lista, orden);
      const c = lista.filter(p => p[2]).length;
      const pt = lista.reduce((s2, p) => s2 + (p[2] ? valorDeZona(orden[p[3]]) : 0), 0);
      const dist = lista.map(p => Math.hypot(p[1] / 10 - ARO[0], p[0] / 10 - ARO[1])).sort((x, y) => x - y);
      return { id: id, pj: pj[id] || 0, i: lista.length, c: c, ppt: Math.round(1000 * pt / lista.length) / 1000,
        dist: dist.length ? Math.round(10 * dist[Math.floor(dist.length / 2)]) / 10 : null, familias: {}, zonas: a.zonas, hex: a.hex };
    }).sort((x, y) => y.i - x.i);
    const out = Object.assign({}, paq, {
      tiros: Object.assign({}, paq.tiros, {
        detalle: Object.assign({}, det0, {
          favor: agregarPuntos(fav, orden), contra: agregarPuntos(con, orden), jugadores: jugadores,
          puntos: { zonas: orden, ids: ids, favor: fav, contra: con, sinUbicar: 0 },
        }),
      }),
      filtroJugador: { filtro: f, partidos: partidos.length },
    });
    memo[k] = out;
    if (cacheFiltro) cacheFiltro.set(paq, memo);
    return out;
  }

  /** La barra de filtros de la card (botones y desplegables; los engancha `activar`). PURA. */
  function barraFiltroJugador(paq, filtro) {
    const f = filtroJugador(filtro);
    const todos = partidosConTirador(paq);
    if (!todos.length) return '';
    const boton = (n) => {
      const act = f.n === n;
      return `<button type="button" data-pbp-jventana="${n}" aria-pressed="${act}"
        class="px-3 py-2 text-[11px] font-display uppercase tracking-wider transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset ${act ? 'bg-accent' : 'text-muted hover:text-ink hover:bg-surface2'}"${act ? ' style="color:#0B1121"' : ''}>${n ? 'Últimos ' + n : 'Temporada'}</button>`;
    };
    const sel = (campo, rotulo, opciones, valor) => `<label class="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted font-display">${rotulo}
      <select data-pbp-jfiltro="${campo}" class="bg-surface2 border border-hairline rounded-md px-2 py-1.5 text-xs normal-case tracking-normal text-ink focus:border-accent outline-none">
        ${opciones.map(o => `<option value="${esc(o[0])}"${o[0] === valor ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}
      </select></label>`;
    const rivales = [];
    todos.forEach((pp) => { if (pp.rival && !rivales.some(r => norm(r) === norm(pp.rival))) rivales.push(pp.rival); });
    rivales.sort((a, b) => String(a).localeCompare(String(b)));
    return `<div class="flex flex-wrap items-center gap-2 mb-3 no-imprimir" data-pbp-jfiltros="1">
      <div class="inline-flex flex-wrap rounded-md border border-hairline overflow-hidden" role="group" aria-label="Ventana de partidos" data-selector-ventana>${VENTANAS_JUGADOR.map(boton).join('')}</div>
      ${sel('cond', 'Condición', [['', 'Todas'], ['LOCAL', 'Local'], ['VISITANTE', 'Visitante']], f.cond)}
      ${sel('res', 'Resultado', [['', 'Todos'], ['G', 'Ganado'], ['P', 'Perdido']], f.res)}
      ${sel('rival', 'Rival', [['', 'Todos']].concat(rivales.map(r => [r, r])), f.rival)}
    </div>`;
  }
  /** El texto del recorte activo. */
  function rotuloFiltroJugador(f, n) {
    const p = [];
    if (f.n) p.push('últimos ' + f.n + ' partidos');
    if (f.cond) p.push(f.cond === 'LOCAL' ? 'de local' : 'de visitante');
    if (f.res) p.push(f.res === 'G' ? 'ganados' : 'perdidos');
    if (f.rival) p.push('contra ' + f.rival);
    const soloN = f.n && !f.cond && !f.res && !f.rival && n === f.n;
    return p.join(' · ') + (soloN ? '' : ' · ' + n + ' partido' + (n === 1 ? '' : 's'));
  }

  /**
   * La card del jugador con su filtro: el HTML y el paquete con que quedó
   * dibujada (los conmutadores y la capa de tiros lo usan). PURA.
   */
  function jugadorVista(paq, nombre, filtro, opciones) {
    const o = opciones || {};
    paq = normalizarReloj(paq);
    const f = filtroJugador(filtro);
    const barra = o.filtros && paq ? barraFiltroJugador(paq, f) : '';
    if (!barra || !filtroJugadorActivo(f)) return { html: barra + jugador(paq, nombre), paq: paq };
    const fp = paqFiltrado(paq, f);
    const n = fp.filtroJugador.partidos;
    const id = Object.keys(paq.jugadores || {}).find(k => norm(paq.jugadores[k].n) === norm(nombre));
    const det = id ? (fp.tiros.detalle.jugadores || []).find(j => String(j.id) === String(id)) : null;
    const total = partidosConTirador(paq).length;
    const nota = `<p class="text-[10px] dato-sec mt-1">Sale de los partidos con play-by-play por partido del paquete (los últimos ${total} del equipo). El reloj de posesión y el perfil por tramo son de la temporada: se ven con «Temporada» y sin filtros.</p>`;
    if (!n) return { html: barra + `<div class="pbp-bloque" data-pbp-listo="1">${vacio('Ningún partido cumple el filtro (' + esc(rotuloFiltroJugador(f, 0)) + ').')}${nota}</div>`, paq: fp };
    if (!det) return { html: barra + `<div class="pbp-bloque" data-pbp-listo="1">${vacio('Sin tiros de campo ubicados de ' + esc(nombre) + ' en ' + esc(rotuloFiltroJugador(f, n)) + '.')}${nota}</div>`, paq: fp };
    const chica = det.i < MIN_TIROS_DIAGNOSTICO;
    const vara = paq.liga && paq.liga.total ? paq.liga.total.ppt : null;
    let franjas = '';
    if (conCodigoReloj(fp)) {
      franjas = FRANJAS_RELOJ.map((rotulo, k) => {
        const pf = paqFranja(fp, k);
        const j = (pf.tiros.detalle.jugadores || []).find(x => x.id === String(id));
        return `<details class="pbp-detalle pbp-sub mt-2" data-reloj-jugador-mapa="${k}">
          <summary class="pbp-resumen text-[11px] uppercase tracking-wider text-accent cursor-pointer select-none">Desde dónde tira en ${rotulo} <span class="normal-case tracking-normal dato-sec">· ${j ? j.c + '/' + j.i + ' · ' + num(j.ppt, 2) + ' por tiro' : 'sin tiros'}</span></summary>
          ${j ? mapa(pf, { sujeto: String(id), franja: k, diag: j.i >= MIN_TIROS_DIAGNOSTICO }) : vacio('Sin tiros en esta franja.')}
        </details>`;
      }).join('');
      franjas = `<div class="mt-3" data-subcard="mapa.reloj-franjas">${subtitulo('Desde dónde tira · por franja del reloj')}${franjas}</div>`;
    }
    return {
      paq: fp,
      html: barra + `<div class="pbp-bloque" data-pbp-listo="1" data-pbp-filtrado="1">
        <p class="text-xs text-ink mb-2"><b>${esc(rotuloFiltroJugador(f, n))}</b> · tiró en ${det.pj} · ${det.c}/${det.i} tiros de campo (${num(100 * det.c / det.i)} %) ·
          <b>${num(det.ppt, 2)}</b> puntos por tiro <span class="dato-sec">(liga ${num(vara, 2)})</span>${det.dist != null ? ' · distancia mediana ' + num(det.dist) + ' m' : ''}</p>
        <div data-subcard="mapa.zonas">
        ${chica ? `<div class="rend-raiz"><div class="rend-alerta rend-t-aviso" role="note"><b><span aria-hidden="true">●</span> Muestra chica</b><span>Menos de ${MIN_TIROS_DIAGNOSTICO} tiros de campo: el mapa muestra dónde tiró, sin diagnóstico.</span></div></div>` : ''}
        ${mapa(fp, { sujeto: String(id), diag: !chica })}
        </div>
        ${franjas}${nota}
      </div>`,
    };
  }
  const basesJugador = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  const claveFiltroJugador = (nodo) => norm(nodo.getAttribute('data-pbp-equipo')) + '|' + norm(nodo.getAttribute('data-pbp-jugador'));
  /** Pinta la card del jugador con su filtro guardado (sobrevive a cambiar de pestaña). */
  function pintarJugador(nodo, base) {
    if (basesJugador) basesJugador.set(nodo, base);
    const r = jugadorVista(base, nodo.getAttribute('data-pbp-jugador'), filtrosJugador.get(claveFiltroJugador(nodo)), { filtros: true });
    nodo.innerHTML = r.html;
    activar(nodo, r.paq);
  }
  /** Un cambio en la barra: guarda el filtro y vuelve a pintar desde el paquete base. */
  function cambiarFiltroJugador(nodo, cambio) {
    const base = basesJugador ? basesJugador.get(nodo) : null;
    if (!base) return;
    const k = claveFiltroJugador(nodo);
    filtrosJugador.set(k, filtroJugador(Object.assign({}, filtrosJugador.get(k), cambio)));
    const campo = Object.keys(cambio || {})[0];
    pintarJugador(nodo, base);
    const t = campo === 'n' ? nodo.querySelector('[data-pbp-jventana="' + cambio.n + '"]') : nodo.querySelector('[data-pbp-jfiltro="' + campo + '"]');
    if (t && t.focus) t.focus();
  }

  /* ========================================= PARTIDO A PARTIDO (PURO)

     El informe post-partido (2026-10-08). La ingesta manda `partidosPbp`:
     por partido validado, la línea del marcador [t, propio, rival] y los
     tiros ubicados de cada lado [lateral×10, fondo×10, convertido, zona].
     Un paquete viejo no lo trae y un partido que no validó tampoco: el
     informe lo dice en una línea y sigue. */

  /** El partido del paquete: por el id de la fuente y, si no, por fecha + rival. */
  function partidoDe(paq, id, fecha, rival) {
    const lista = (paq && paq.partidosPbp) || [];
    if (id) {
      const p = lista.find(x => String(x.id) === String(id));
      if (p) return p;
    }
    if (!fecha) return null;
    const r = norm(rival || '');
    return lista.find(x => x.fecha === fecha && (!r || norm(x.rival) === r)) || null;
  }

  /** Una media cancha con los tiros como círculos (convertidos) y cruces (errados). */
  function marcasTiros(lista) {
    let c = 0;
    const marcas = (lista || []).map((p) => {
      const x = 150 - p[0], y = p[1];
      if (p[2]) { c++; return `<circle class="pbp-tiro-c" cx="${x}" cy="${y}" r="1.6"/>`; }
      return `<path class="pbp-tiro-e" d="M${x - 1.3} ${y - 1.3}L${x + 1.3} ${y + 1.3}M${x + 1.3} ${y - 1.3}L${x - 1.3} ${y + 1.3}"/>`;
    }).join('');
    return { marcas: marcas, c: c, n: (lista || []).length };
  }
  function canchaConTiros(lista, rotulo) {
    const { marcas, c, n } = marcasTiros(lista);
    return `<svg class="pbp-mapa w-full max-w-md" viewBox="-4 -4 158 148" role="img" aria-label="${esc(rotulo)}: ${c} de ${n} tiros de campo convertidos">
      <g pointer-events="none">${marcas}</g>${lineasCancha(GEOMETRIA)}</svg>
      <p class="text-[11px] font-mono text-ink mt-1">${c}/${n} tiros de campo ubicados${n ? ' · ' + num(100 * c / n) + ' %' : ''}</p>`;
  }

  /** El mapa de tiro de UN partido, los dos equipos lado a lado. */
  function mapaPartido(paq, pp) {
    if (!pp) return vacio('Sin play-by-play validado de este partido: no hay mapa de tiro.');
    const t = pp.tiros || {};
    return `<div class="pbp-bloque" data-pbp-listo="1">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>${subtitulo(esc(paq.equipo))}${canchaConTiros(t.favor, 'Tiros de ' + paq.equipo)}</div>
        <div>${subtitulo(esc(pp.rival))}${canchaConTiros(t.contra, 'Tiros de ' + pp.rival)}</div>
      </div>
      <p class="pbp-leyenda text-[10px] mt-1"><span class="whitespace-nowrap"><span class="pbp-ley-c"></span> convertido</span>
        <span class="whitespace-nowrap"><span class="pbp-ley-e">✕</span> errado</span>
        <span class="dato-sec">Play-by-play oficial. Se dibujan los tiros cuya ubicación coincide con la zona que cargó la planilla.</span></p>
    </div>`;
  }

  /**
   * La evolución del marcador: diferencia (propio − rival) en cada gol,
   * verde arriba de cero (ganaba el propio) y rojo abajo. SVG puro: sale
   * igual en pantalla y en el PDF, sin esperar a Chart.js.
   */
  /* `opciones.sinGrafico`: en el post-partido la curva va arriba (punto 198)
     y acá queda el resto, sin repetir el dibujo ni la línea de resumen. */
  function momentumPartido(paq, pp, ctx, opciones) {
    if (!pp || !pp.linea || pp.linea.length < 2) return vacio('Sin play-by-play validado de este partido: no hay evolución del marcador.');
    const linea = pp.linea;
    const fin = Math.max(2400, linea[linea.length - 1][0]);
    const W = 300, H = 120, M = 16, base = (H - 12) / 2;
    const difs = linea.map(p => p[1] - p[2]);
    const tope = Math.max(5, Math.ceil(Math.max.apply(null, difs.map(Math.abs)) / 5) * 5);
    const x = (t) => (M + (W - M - 2) * t / fin).toFixed(1);
    const y = (d) => (base - (base - 6) * d / tope).toFixed(1);
    /* Escalones: el marcador no cambia entre gol y gol. */
    let tramo = `M${x(0)} ${y(0)}`;
    for (let i = 1; i < linea.length; i++) tramo += ` H${x(linea[i][0])} V${y(difs[i])}`;
    tramo += ` H${x(fin)}`;
    const area = `${tramo} V${y(0)} H${x(0)} Z`;
    const id = 'mo-' + (++serial);
    /* Cuartos de 10 minutos y suplementarios de 5 (FIBA). */
    const cortes = [];
    for (let t = 600; t < fin; t += t < 2400 ? 600 : 300) cortes.push(t);
    const etiquetas = [0].concat(cortes).map((t, i) => {
      const r = i < 4 ? (i + 1) + '.º' : 'S' + (i - 3);
      const hasta = cortes[i] || fin;
      return `<text x="${x((t + hasta) / 2)}" y="${H - 2}" text-anchor="middle">${r}</text>`;
    }).join('');
    /* Quién lideró y cuánto: segundos arriba y abajo, cambios de líder y empates. */
    let arriba = 0, abajo = 0, cambios = 0, empates = 0, maxF = 0, maxC = 0, signoAnt = 0;
    for (let i = 0; i < linea.length; i++) {
      const d = difs[i];
      const dur = (linea[i + 1] ? linea[i + 1][0] : fin) - linea[i][0];
      if (d > 0) arriba += dur; else if (d < 0) abajo += dur;
      const s = Math.sign(d);
      if (i && s === 0 && difs[i - 1] !== 0) empates++;
      if (s && signoAnt && s !== signoAnt) cambios++;
      if (s) signoAnt = s;
      maxF = Math.max(maxF, d); maxC = Math.min(maxC, d);
    }
    const min = (sg) => Math.round(sg / 60);
    const carril = carrilBaches(pp, x, W, M);
    if (opciones && opciones.sinGrafico) {
      const resto = quiebresHtml(paq, pp, ctx) + bachesHtml(paq, pp, ctx, { pasos: true });
      return resto ? `<div class="pbp-bloque" data-pbp-listo="1">${resto}</div>` : '';
    }
    return `<div class="pbp-bloque" data-pbp-listo="1">
      <svg class="momentum-svg" viewBox="0 0 ${W} ${H}" role="img"
        aria-label="Diferencia de puntos de ${esc(paq.equipo)} contra ${esc(pp.rival)} a lo largo del partido">
        <defs>
          <clipPath id="${id}-a"><rect x="0" y="0" width="${W}" height="${y(0)}"/></clipPath>
          <clipPath id="${id}-b"><rect x="0" y="${y(0)}" width="${W}" height="${H}"/></clipPath>
        </defs>
        ${cortes.map(t => `<line class="mo-cuarto" x1="${x(t)}" y1="2" x2="${x(t)}" y2="${H - 11}"/>`).join('')}
        ${(() => {
          /* LA BRECHA DE CADA CORRIDA (v333): sombreada desde donde arrancó
             hasta el pico, con su parcial arriba. */
          const qb = quiebres(paq, pp);
          const banda = (p, cls) => !p || !(p.swing > 0) ? '' : `<rect class="mo-banda ${cls}" x="${x(p.t0)}" y="2" width="${Math.max(1, +x(p.t) - +x(p.t0)).toFixed(1)}" height="${H - 13}"/>
            <text class="mo-banda-t" x="${((+x(p.t0) + +x(p.t)) / 2).toFixed(1)}" y="8" text-anchor="middle">${p.dif > 0 ? '+' : '−'}${p.swing}</text>`;
          return qb ? banda(qb.ventaja, 'mo-banda-f') + banda(qb.desventaja, 'mo-banda-c') : '';
        })()}
        <path class="mo-favor" d="${area}" clip-path="url(#${id}-a)"/>
        <path class="mo-contra" d="${area}" clip-path="url(#${id}-b)"/>
        <line class="mo-eje" x1="${M}" y1="${y(0)}" x2="${W - 2}" y2="${y(0)}"/>
        <path class="mo-linea" d="${tramo}"/>
        ${(() => {
          /* Los picos, marcados en el gráfico con su valor (punto 156). */
          const qb = quiebres(paq, pp);
          const marca = (p, cls, arriba) => !p ? '' : `<circle class="${cls}" cx="${x(p.t)}" cy="${y(p.dif)}" r="2.6"/>
            <text class="mo-pico" x="${x(p.t)}" y="${(+y(p.dif) + (arriba ? -4.5 : 8)).toFixed(1)}" text-anchor="${+x(p.t) > W - 16 ? 'end' : +x(p.t) < M + 8 ? 'start' : 'middle'}">${signo(p.dif, 0)}</text>`;
          return qb ? marca(qb.ventaja, 'mo-pico-f', true) + marca(qb.desventaja, 'mo-pico-c', false) : '';
        })()}
        <text x="1" y="${(+y(tope) + 3).toFixed(1)}">+${tope}</text>
        <text x="1" y="${(+y(0) + 2.5).toFixed(1)}">0</text>
        <text x="1" y="${(+y(-tope) + 3).toFixed(1)}">−${tope}</text>
        ${etiquetas}${carril}
      </svg>
      <p class="text-[11px] text-ink mt-1 leading-snug">
        <span class="mm-pos">▲ ${esc(paq.equipo)} arriba</span> ${min(arriba)}' ·
        <span class="mm-neg">▼ ${esc(pp.rival)} arriba</span> ${min(abajo)}' ·
        máxima ventaja <b class="font-mono mm-pos">${signo(maxF, 0)}</b> · máxima desventaja <b class="font-mono mm-neg">${signo(maxC, 0)}</b> ·
        cambios de líder <b class="font-mono">${cambios}</b> · empates <b class="font-mono">${empates}</b></p>
      ${quiebresHtml(paq, pp, ctx)}${bachesHtml(paq, pp, ctx)}
    </div>`;
  }

  /** La curva de ventaja del post-partido (punto 198); el dibujo es de `sgadd-postpartido.js`. */
  function curvaPartido(paq, pp) {
    const V = typeof SGADD_POSTPARTIDO !== 'undefined' ? SGADD_POSTPARTIDO : null;
    if (!V || !pp || !pp.linea || pp.linea.length < 2) return vacio('Sin play-by-play validado de este partido: no hay curva.');
    return V.curvaHtml(paq, pp, V.parcialesCurva(paq, pp));
  }

  /**
   * Los quintetos del partido (punto 97): inicial, de cierre y clutch, de
   * los dos equipos. Salen del PBP (`partidosPbp[].quintetos`): el inicial
   * es el que arrancó, el de cierre el que estaba en cancha al final, y el
   * clutch —últimos 5' del 4.º o de un suplementario con diferencia ≤ 5—
   * solo existe si el partido llegó a ese tramo. Cada quinteto con su +/-
   * y sus minutos juntos en el partido. PURA.
   */
  function quintetosPartido(paq, pp) {
    /* Un partido PARCIAL viaja con `quintetos: null` (ingesta, 2026-10-16): el
       play-by-play pierde un cambio y no se sabe quién era el quinto. */
    if (pp && pp.quintetos === null) return vacio('El play-by-play oficial de este partido pierde un cambio: hay un tramo con cuatro en cancha y no se puede saber quién era el quinto, así que no hay quintetos. El momentum, el mapa y el reloj sí salen.');
    if (!pp || !pp.quintetos) return vacio('Sin play-by-play validado de este partido (o paquete anterior al punto 97): no hay quintetos.');
    const nombres = pp.nombres || {};
    const jug = (id) => {
      const n = nombres[id];
      const nombre = n ? n[0] : (paq.jugadores && paq.jugadores[id] ? paq.jugadores[id].n : id);
      const d = n && n[1] !== '' && n[1] != null ? '#' + n[1] + ' ' : '';
      return `<li class="text-xs text-white leading-snug whitespace-nowrap" title="${esc(nombre)}">${esc(d + apellido(nombre))}</li>`;
    };
    /* Las fotos de los dos equipos (punto 198): foto de la liga o dorsal. */
    const U = moduloUnidades();
    const cara = (equipo) => (id) => {
      const n = nombres[id];
      const nombre = n ? n[0] : (paq.jugadores && paq.jugadores[id] ? paq.jugadores[id].n : id);
      const d = n && n[1] !== '' && n[1] != null ? String(n[1]) : '';
      return `<figure title="${esc(nombre)}">${U.avatarHtml(nombre, d, U.fotoDe(paq, id, equipo), '', String(nombre).trim().charAt(0).toUpperCase())}<figcaption>${esc((d ? '#' + d + ' ' : '') + apellido(nombre))}</figcaption></figure>`;
    };
    const lista = (ids, equipo) => U ? `<div class="pp-cinco">${ids.map(cara(equipo)).join('')}</div>` : `<ul class="mb-1">${ids.map(jug).join('')}</ul>`;
    const cinco = (titulo, q, nota, equipo) => `<div>
        ${subtitulo(titulo)}
        ${q ? `${lista(q.ids, equipo)}
          <p class="text-[10px] font-mono dato-sec">+/- <span class="${tonoMM(q.mm)}">${signo(q.mm, 0)}</span> · ${num(q.min)}' juntos${nota ? ' · ' + nota : ''}</p>`
          : '<p class="text-[11px] text-muted">Sin dato.</p>'}
      </div>`;
    const lado = (rotulo, q, equipo) => {
      const mismo = q.inicial && q.cierre && q.inicial.ids.slice().sort().join() === q.cierre.ids.slice().sort().join();
      const c = q.clutch;
      const clutch = c ? `<div>
          ${subtitulo('Clutch · ' + num(c.min) + "'")}
          <p class="text-xs text-ink mb-1">Parcial <b class="font-mono ${tonoMM(c.favor - c.contra)}">${c.favor}-${c.contra}</b></p>
          ${c.quinteto ? `<p class="text-[10px] uppercase tracking-wider text-muted mt-1">Quinteto con más minutos</p>
            ${lista(c.quinteto.ids, equipo)}
            <p class="text-[10px] font-mono dato-sec">+/- <span class="${tonoMM(c.quinteto.mm)}">${signo(c.quinteto.mm, 0)}</span> · ${num(c.quinteto.min)}'</p>` : ''}
          ${(c.jugadores || []).length ? `<p class="text-[10px] uppercase tracking-wider text-muted mt-2">Quién decidió</p>
            <ul>${c.jugadores.map(x => `<li class="text-[11px] text-ink leading-snug">${esc(apellido((nombres[x.id] || [x.id])[0]))}
              <span class="font-mono dato-sec">${x.pts} pts · TC ${esc(x.tc)} · TL ${esc(x.tl)}${x.pp ? ' · ' + x.pp + ' PP' : ''}</span></li>`).join('')}</ul>` : ''}
        </div>`
        : `<div>${subtitulo('Clutch')}<p class="text-[11px] text-muted">No hubo: el partido no llegó a los últimos 5' con 5 puntos o menos.</p></div>`;
      return `<div class="pbp-quintetos-lado">
        <p class="text-[11px] uppercase tracking-wider font-display text-accent mb-2">${esc(rotulo)}</p>
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
          ${cinco('Quinteto inicial', q.inicial, '', equipo)}
          ${cinco('Quinteto de cierre', q.cierre, mismo ? 'el mismo que arrancó' : '', equipo)}
          ${clutch}
        </div>
      </div>`;
    };
    return `<div class="pbp-bloque grid grid-cols-1 gap-5" data-pbp-listo="1">
      ${lado(paq.equipo, pp.quintetos.favor, paq.equipo)}
      ${lado(pp.rival, pp.quintetos.contra, pp.rival)}
    </div>
    <p class="text-[11px] dato-sec mt-2 leading-snug">Del play-by-play oficial. <b>+/-</b>: diferencia de puntos con esos cinco juntos en
      cancha en todo el partido. Cierre: los cinco en cancha al final. Clutch: últimos 5 minutos del 4.º cuarto o de un suplementario con
      diferencia de 5 o menos (antes de cada acción).</p>`;
  }

  /* ========================================= EL PARTIDO TRAMO A TRAMO (PURO)

     Punto 157 (v330). El paquete suma por partido `tramos`: la cancha
     tramo a tramo [desde, hasta, cinco propios, cinco rivales, diferencia al
     empezar, al terminar, período], con índices a `ids`. De ahí salen tres
     cosas que el box score no puede decir:

       · qué quinteto estaba cuando el marcador tocó su máximo o su mínimo
       · cuánto tiempo estuvo cada uno en cancha y con qué +/-
       · si el generador rival jugó justo en el bache

     LO QUE HAY QUE RESPETAR
     · Sin `tramos` (paquete anterior o partido parcial) NADA se inventa: el
       gráfico se dibuja igual y el bloque dice que los quintetos tramo a
       tramo llegan con la próxima subida.
     · El +/- de un jugador del RIVAL es el de SU equipo: el signo del
       marcador propio, dado vuelta.
     · «Generador rival» lo decide el box score (quien repartió o anotó),
       y llega en `ctx.foco`: el paquete no trae posiciones. */
  const VENTANA_QUIEBRE = 360, MIN_TIROS_CIERRE = 5, DELTA_CIERRE = 0.2;
  function periodoDeT(t) {
    if (t < 2400) { const q = Math.min(3, Math.floor(t / 600)); return { n: q + 1, rot: (q + 1) + '.º cuarto', resta: 600 - (t - q * 600) }; }
    const o = Math.floor((t - 2400) / 300);
    return { n: 5 + o, rot: o ? 'suplementario ' + (o + 1) : 'suplementario', resta: 300 - (t - 2400 - o * 300) };
  }
  const mmss = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function difEn(linea, t) {
    let d = 0;
    for (let i = 0; i < linea.length; i++) { if (linea[i][0] > t) break; d = linea[i][1] - linea[i][2]; }
    return d;
  }
  function jugadorDe(paq, pp, k) {
    const id = (pp.ids || [])[k];
    const n = id != null ? (pp.nombres || {})[id] : null;
    const pj = id != null && paq.jugadores ? paq.jugadores[id] : null;
    return { id: id, nombre: n ? n[0] : (pj ? pj.n : String(id)), dorsal: n && n[1] !== '' && n[1] != null ? String(n[1]) : '' };
  }
  const etiquetaJ = (paq, pp, k) => { const j = jugadorDe(paq, pp, k); return (j.dorsal ? '#' + j.dorsal + ' ' : '') + apellido(j.nombre); };
  const hayTramos = (pp) => !!(pp && Array.isArray(pp.tramos) && pp.tramos.length && Array.isArray(pp.ids));

  /** La ventana de la corrida que llevó al pico: el mínimo (o máximo) de los seis minutos anteriores. */
  function ventanaDe(linea, tPico, sg) {
    let t0 = Math.max(0, tPico - VENTANA_QUIEBRE), d0 = difEn(linea, t0);
    linea.forEach((p) => {
      if (p[0] >= t0 && p[0] <= tPico && sg * (p[1] - p[2]) < sg * d0) { t0 = p[0]; d0 = p[1] - p[2]; }
    });
    return { t0: t0, swing: sg * (difEn(linea, tPico) - difEn(linea, t0)) };
  }

  /** Los diez en cancha en una ventana: el quinteto de cada lado con más segundos, y los segundos de cada uno. */
  function canchaEnVentana(pp, t0, t1) {
    if (!hayTramos(pp)) return null;
    const acc = new Map(), segF = {}, segC = {};
    let total = 0;
    pp.tramos.forEach((x) => {
      const a = Math.max(x[0], t0), b = Math.min(x[1], t1);
      if (b - a <= 0) return;
      total += b - a;
      x[2].forEach((k) => { segF[k] = (segF[k] || 0) + b - a; });
      x[3].forEach((k) => { segC[k] = (segC[k] || 0) + b - a; });
      const key = x[2].join(',') + '|' + x[3].join(',');
      const e = acc.get(key) || { favor: x[2], contra: x[3], seg: 0, mm: 0 };
      e.seg += b - a; e.mm += difEn(pp.linea, b) - difEn(pp.linea, a);
      acc.set(key, e);
    });
    let mejor = null;
    acc.forEach((e) => { if (!mejor || e.seg > mejor.seg) mejor = e; });
    return mejor ? { total: total, mejor: mejor, segF: segF, segC: segC } : null;
  }

  /**
   * QUIÉN ARMÓ LA CORRIDA (v333): los puntos de cada jugador del lado que la
   * hizo (sg > 0 propio, < 0 rival) entre t0 y t1. Sale del cuarto elemento
   * de `linea` (índice en `ids`); un paquete sin él devuelve null y el panel
   * no inventa nombres. PURA.
   */
  function anotadoresEn(pp, t0, t1, sg) {
    const linea = pp && pp.linea;
    if (!linea || !linea.some((p, i) => i && p.length > 3)) return null;
    const por = new Map();
    for (let i = 1; i < linea.length; i++) {
      const p = linea[i], ant = linea[i - 1];
      if (p[0] <= t0 || p[0] > t1) continue;
      const pts = sg > 0 ? p[1] - ant[1] : p[2] - ant[2];
      if (!(pts > 0) || p[3] == null || p[3] < 0) continue;
      por.set(p[3], (por.get(p[3]) || 0) + pts);
    }
    return Array.from(por, ([k, pts]) => ({ k, pts })).sort((a, b) => b.pts - a.pts).slice(0, 3);
  }

  /** El pico de ventaja y el de desventaja, con la corrida que los armó y quién jugaba. PURA. */
  function quiebres(paq, pp) {
    const linea = pp && pp.linea;
    if (!linea || linea.length < 2) return null;
    let mx = null, mn = null;
    linea.forEach((p) => {
      const d = p[1] - p[2];
      if (!mx || d > mx.d) mx = { t: p[0], d: d };
      if (!mn || d < mn.d) mn = { t: p[0], d: d };
    });
    const armar = (pico, sg) => {
      const w = ventanaDe(linea, pico.t, sg);
      return { t: pico.t, dif: pico.d, periodo: periodoDeT(pico.t), t0: w.t0, swing: w.swing, cancha: canchaEnVentana(pp, w.t0, pico.t),
        anotadores: anotadoresEn(pp, w.t0, pico.t, sg) };
    };
    return { ventaja: mx.d > 0 ? armar(mx, 1) : null, desventaja: mn.d < 0 ? armar(mn, -1) : null, conTramos: hayTramos(pp) };
  }

  const nombresFoco = (ctx) => ((ctx && ctx.foco) || []).map(norm);
  const esFoco = (paq, pp, k, foco) => foco.indexOf(norm(jugadorDe(paq, pp, k).nombre)) !== -1;

  function quiebresHtml(paq, pp, ctx) {
    const q = quiebres(paq, pp);
    if (!q || (!q.ventaja && !q.desventaja)) return '';
    const V = vistaRend(), foco = nombresFoco(ctx);
    const tarjeta = (x, esVentaja) => {
      if (!x) return '';
      const reloj = x.periodo.rot + ', ' + mmss(x.periodo.resta) + ' para el final';
      const corrida = x.swing > 0 ? ' Se armó con una corrida de ' + (esVentaja ? '+' : '−') + x.swing + ' en ' + mmss(x.t - x.t0) + ' (desde el ' + periodoDeT(x.t0).rot + ', ' + mmss(periodoDeT(x.t0).resta) + ').' : '';
      let cancha = '';
      if (x.cancha) {
        const c = x.cancha.mejor, pct = Math.round(100 * c.seg / Math.max(1, x.cancha.total));
        const fila = (ids, segs, rival) => ids.map((k) => {
          const f = rival && esFoco(paq, pp, k, foco);
          return `<li class="text-xs ${f ? 'text-white font-semibold' : 'text-white'}" title="${esc(jugadorDe(paq, pp, k).nombre)} · ${mmss(segs[k] || 0)} en este tramo">${f ? '<span aria-hidden="true">★ </span>' : ''}${esc(etiquetaJ(paq, pp, k))}<span class="font-mono dato-sec"> ${mmss(segs[k] || 0)}</span></li>`;
        }).join('');
        const focoEn = foco.length ? Object.keys(x.cancha.segC).filter(k => esFoco(paq, pp, +k, foco)).map(k => ({ k: +k, s: x.cancha.segC[k] })) : [];
        cancha = `<div class="grid grid-cols-2 gap-3 mt-2">
            <div><p class="text-[10px] uppercase tracking-wider text-muted mb-1">Propio · quinteto con más tiempo</p><ul>${fila(c.favor, x.cancha.segF, false)}</ul></div>
            <div><p class="text-[10px] uppercase tracking-wider text-muted mb-1">Rival · quinteto con más tiempo</p><ul>${fila(c.contra, x.cancha.segC, true)}</ul></div>
          </div>
          <p class="text-[11px] dato-sec mt-1">Ese quinteto jugó ${mmss(c.seg)} de los ${mmss(x.cancha.total)} del tramo (${pct} %) con <b class="font-mono ${tonoMM(c.mm)}">${signo(c.mm, 0)}</b>.</p>
          ${focoEn.length ? `<p class="text-[11px] text-ink mt-1"><b>★ Generador rival:</b> ${focoEn.map(f => esc(etiquetaJ(paq, pp, f.k)) + ' estuvo ' + mmss(f.s) + ' de ' + mmss(x.cancha.total)).join(' · ')} en cancha durante el tramo.</p>`
            : foco.length ? '<p class="text-[11px] dato-sec mt-1">★ Los generadores rivales de la noche no jugaron en este tramo.</p>' : ''}`;
      }
      const lideres = (x.anotadores || []).length
        ? `<p class="text-xs text-ink mt-1" data-anotadores="1"><b>La armaron:</b> ${x.anotadores.map(a => esc(etiquetaJ(paq, pp, a.k)) + ' <b class="font-mono ' + (esVentaja ? 'mm-pos' : 'mm-neg') + '">' + a.pts + ' pts</b>').join(' · ')}</p>`
        : '';
      return `<section class="rend-card" data-quiebre="${esVentaja ? 'ventaja' : 'desventaja'}">
        <h5 class="rend-card-t"><span aria-hidden="true">${esVentaja ? '▲' : '▼'}</span> ${esVentaja ? 'Mayor ventaja' : 'Mayor desventaja'} · <span class="font-mono ${esVentaja ? 'mm-pos' : 'mm-neg'}">${signo(x.dif, 0)}</span></h5>
        <p class="rend-titular">${esc(reloj)}.${esc(corrida)}</p>${lideres}${cancha}
      </section>`;
    };
    const sinTramos = q.conTramos ? '' : '<p class="text-[11px] dato-sec mt-2" data-sin-tramos="1">Los quintetos tramo a tramo de este partido llegan con la próxima subida de los paquetes: hoy el gráfico marca el momento, no quién estaba en cancha.</p>';
    return `<div class="rend-raiz mt-3" data-quiebres="1"><div class="rend-grid">${tarjeta(q.ventaja, true)}${tarjeta(q.desventaja, false)}</div>${sinTramos}</div>`;
  }
  const vistaRend = () => {
    if (typeof SGADD_RENDIMIENTO !== 'undefined') return SGADD_RENDIMIENTO.vista;
    try { return require('./sgadd-rendimiento.js').vista; } catch (e) { return null; }
  };

  /* ========================================= BACHES Y RÁFAGAS (PURO)

     Punto 194. La ingesta detecta los tramos sin anotar y arma cómo fueron
     (`partidosPbp[].baches`, ver motorstats-ingestion/src/pbp/baches.js);
     acá solo se dibuja. Se DESCRIBE: cuentas, nunca porcentajes ni causas.
     Sin el campo, o con el campo roto, no aparece nada. */
  const ORIGEN_BACHE = { ROBO: 'Tras robo', RO: 'Tras rebote ofensivo', RD: 'Tras rebote defensivo', TL: 'En libres', OTRO: 'Resto' };
  /* Paquete con `largo` y consecuencia directa: el origen es el del reloj y null es «sin dato». */
  const ORIGEN_REAL = { ROBO: 'Tras robo', RD: 'Tras rebote defensivo', RO: '2.ª oportunidad', SAQUE: 'Tras sacar del fondo',
    MUERTA: 'Desde pelota muerta', FALTA: 'Después de una falta', PERIODO: 'En el arranque del cuarto', TL: 'En libres' };
  const SIG_BACHE = ['PTS', 'RO', 'SIN', 'FIN'];
  const MOTIVOS_SUELTO = ['CANASTA', 'LIBRE', 'TECNICA', 'CUARTO', 'ARRANQUE', 'SEGUIDA', 'SIN'];
  /** `cons: 1` = trae el parcial corto y la consecuencia de cada acción; sin eso, la pantalla de antes. */
  const bachesNuevo = (b) => b.cons === 1;
  const FIN_BACHE = [['PP', 'pp', 'pérdida', 'pérdidas'], ['T3', 't3', 'triple errado', 'triples errados'],
    ['T2', 't2', 'doble errado', 'dobles errados'], ['TT', 'tt', 'tiro tapado', 'tiros tapados'],
    ['TL', 'tl', 'viaje de libres errado', 'viajes de libres errados']];

  /** El campo `baches` del partido, validado entero; roto o ausente → null. PURA. */
  function bachesDe(pp) {
    const b = pp && pp.baches;
    if (!b || typeof b !== 'object' || b.v !== 1) return null;
    const num_ = (v) => typeof v === 'number' && isFinite(v);
    const ent = (v) => Number.isInteger(v) && v >= -1;
    const nat = (v) => Number.isInteger(v) && v >= 0;
    const lista = (v) => Array.isArray(v);
    const C = b.corte, P = b.partido;
    if (!C || ![C.seg, C.pts, C.ptsFuerte].every(num_)) return null;
    const conCons = bachesNuevo(b);
    const cuentas = (c) => !!c && ['pp', 't3', 't2', 'tl'].concat(conCons ? ['tt'] : []).every((k) => nat(c[k]));
    if (!P || !cuentas(P.favor) || !cuentas(P.contra) || !lista(b.lista)) return null;
    const origenSano = (o) => o === null || Object.prototype.hasOwnProperty.call(ORIGEN_REAL, o);
    const puntoSano = (q) => lista(q) && ent(q[0]) && nat(q[1]) && ent(q[3]) && (conCons
      ? origenSano(q[2]) && (q[4] === undefined || q[4] === null || (num_(q[4]) && q[4] >= 0)) && (q[5] === undefined || origenSano(q[5]))
      : Object.prototype.hasOwnProperty.call(ORIGEN_BACHE, q[2]));
    const consSana = (c) => !!c && lista(c.p) && (c.sig === null || SIG_BACHE.indexOf(c.sig) !== -1) && ent(c.r) && (c.tap === 0 || c.tap === 1)
      && (c.tap === 0 || ent(c.r2)) && (c.s === null || (num_(c.s) && c.s >= 0));
    /* Cada punto, una sola vez: en la consecuencia de un final o en `suelto`. */
    const repartidos = (x) => {
      if (!lista(x.suelto) || !x.fin.every((f) => consSana(f[3]))) return false;
      const sueltoSano = (v) => lista(v) && nat(v[0]) && MOTIVOS_SUELTO.indexOf(v[1]) !== -1 && nat(v[2]) && v[2] <= x.fin.length
        && (v[1] !== 'CANASTA' || (ent(v[3]) && ['1P', '2P', '3P'].indexOf(v[4]) !== -1 && (v[5] === undefined || v[5] === 0 || v[5] === 1)))
        && (v[1] !== 'LIBRE' || ent(v[3]));
      if (!x.suelto.every(sueltoSano)) return false;
      const todos = x.fin.reduce((a, f) => a.concat(f[3].p), []).concat(x.suelto.map((v) => v[0]));
      return todos.length === x.puntos.length && new Set(todos).size === todos.length && todos.every((i) => nat(i) && i < x.puntos.length);
    };
    const sano = (x) => !!x && (x.lado === 'propio' || x.lado === 'rival') && num_(x.t0) && num_(x.t1) && x.t0 >= 0 && x.t1 >= x.t0
      && num_(x.pts) && x.pts > 0 && typeof x.fuerte === 'boolean'
      && lista(x.fin) && x.fin.every((f) => lista(f) && FIN_BACHE.some((t) => t[0] === f[0]) && ent(f[1]) && ent(f[2]) && f[2] <= 2)
      && lista(x.puntos) && x.puntos.every(puntoSano)
      && x.puntos.reduce((s, q) => s + q[1], 0) === x.pts
      && (!conCons || ((x.largo === 0 || x.largo === 1) && repartidos(x)))
      && (x.tiros === null || (!!x.tiros && lista(x.tiros.favor) && lista(x.tiros.contra) && x.tiros.favor.every(nat) && x.tiros.contra.every(nat)))
      && lista(x.tm) && x.tm.every(minutoSano) && (x.corte === null || corteSano(x.corte));
    const seg_ = (v) => v === null || (num_(v) && v >= 0);
    const txt = (v) => v === null || typeof v === 'string';
    const salidaSana = (s) => s === null || (!!s && ((s.tipo === 'PTS' && (s.dir === undefined || s.dir === 0 || s.dir === 1)) || (FIN_BACHE.some((t) => t[0] === s.tipo) && ent(s.k) && seg_(s.s) && (s.dir === undefined || s.dir === 0 || s.dir === 1))));
    const minutoSano = (m) => !!m && num_(m.t) && (m.propio === 0 || m.propio === 1) && nat(m.pts) && nat(m.sin) && nat(m.ptsDesp) && salidaSana(m.salida);
    const corteSano = (c) => !!c && ent(c.k) && nat(c.pts) && num_(c.t) && ['1P', '2P', '3P'].indexOf(c.tipo) !== -1 && txt(c.origen) && seg_(c.s) && txt(c.fam) && ent(c.kAst);
    return b.lista.every(sano) ? b : null;
  }

  /** Primero los baches, después los fuertes, después por puntos (paquete con `cons`). */
  const ordenTramos = (a, c) => (c.largo - a.largo) || (c.fuerte - a.fuerte) || (c.pts - a.pts);

  /** El orden de las tarjetas y sus números. Con `cons`: primero las ráfagas nuestras y
      después lo que nos frenó (los baches antes); sin él, baches antes que ráfagas. */
  function bachesOrdenados(b) {
    const nuevo = bachesNuevo(b);
    const orden = (a, c) => (nuevo ? ordenTramos(a, c) : (c.fuerte - a.fuerte) || (c.pts - a.pts)) || (a.t0 - c.t0);
    const de = (lado) => b.lista.filter((x) => x.lado === lado).sort(orden);
    return nuevo ? de('rival').concat(de('propio')) : de('propio').concat(de('rival'));
  }
  /* Cómo se destrabó: las palabras de cada origen del reloj y de cada zona. */
  const ORIGEN_CORTE = { RD: 'tras rebote defensivo', RO: 'tras rebote ofensivo propio', ROBO: 'tras un robo', SAQUE: 'tras saque de fondo',
    MUERTA: 'desde pelota muerta', FALTA: 'después de una falta recibida', PERIODO: 'en el arranque del cuarto', TL: 'en la línea de libres' };
  const ZONA_DOBLE = { aro: 'en el aro', corta: 'de media corta', mediaLateral: 'de media lateral', mediaFrontal: 'de media frontal' };
  const ZONA_TRIPLE = { tripleEsquina: 'de esquina', tripleLateral: 'lateral', tripleFrontal: 'frontal' };
  const SALIDA_MINUTO = { PP: 'Pérdida de', T3: 'Triple errado de', T2: 'Doble errado de', TT: 'Tiro tapado de', TL: 'Libres errados de' };

  const nombreTramo = (x) => {
    if (x.largo === undefined) return (x.lado === 'propio' ? 'Bache' : 'Ráfaga') + (x.fuerte ? ' fuerte' : '');
    const base = x.lado === 'rival' ? 'Ráfaga nuestra' : (x.largo ? 'Bache' : 'Ráfaga del rival');
    return base + (x.fuerte ? ' fuerte' : '');
  };

  /** La tira numerada bajo el gráfico del momentum. Sin tramos devuelve ''. */
  function carrilBaches(pp, x, W, M) {
    const b = bachesDe(pp);
    if (!b || !b.lista.length) return '';
    const lista = bachesOrdenados(b);
    const rotulo = lista.map((t, i) => (i + 1) + ': ' + nombreTramo(t).toLowerCase() + ' de ' + mmss(t.t1 - t.t0)).join('; ');
    const marcas = lista.map((t, i) => {
      const a = Math.min(+x(t.t0), W - 2), z = Math.min(+x(t.t1), W - 2);
      return `<rect class="mo-carril ${t.lado === 'propio' ? 'mo-carril-b' : 'mo-carril-r'}" x="${a.toFixed(1)}" y="103" width="${Math.max(4, z - a).toFixed(1)}" height="7" rx="1"><title>${i + 1}. ${nombreTramo(t)} · ${mmss(t.t1 - t.t0)}</title></rect>
        <text class="mo-carril-t" x="${((a + z) / 2).toFixed(1)}" y="108.4" text-anchor="middle">${i + 1}</text>`;
    }).join('');
    return `<g class="mo-carril-g" aria-label="${esc((bachesNuevo(b) ? 'Ráfagas y baches. ' : 'Tramos sin anotar. ') + rotulo)}">${marcas}</g>`;
  }

  /** «2.º cuarto 6:40» de un instante; el final de un tramo que cae en el corte pertenece al cuarto que termina. */
  function instante(t, esFin) {
    const q = periodoDeT(esFin ? Math.max(0, t - 0.001) : t);
    return { rot: q.rot, reloj: mmss(esFin ? q.resta - 0.001 : q.resta) };
  }

  /* ---- LOS NÚMEROS DE LOS PARCIALES · una sola cuenta para el post-partido y
     para la card del informe de ciclo (SGADD_CICLOINFORME). Todo lo de acá
     pide un paquete con `cons`. */
  const nPts = (n) => n + (n === 1 ? ' punto' : ' puntos');
  const unidos = (x) => (x.length > 1 ? x.slice(0, -1).join(', ') + ' y ' + x[x.length - 1] : x.join(''));
  const puntosDe = (t, indices) => indices.reduce((a, x) => a + t.puntos[x][1], 0);
  /* Por dónde llegó lo que hicimos en una ráfaga nuestra. */
  const VIAS = [
    ['robo', 'robo', 'robos', (f) => f[0] === 'PP' && f[3].vivo],
    ['rebote', 'rebote defensivo', 'rebotes defensivos', (f) => f[0] !== 'PP' && f[3].r >= 0],
    ['muerta', 'pérdida suya sin robo', 'pérdidas suyas sin robo', (f) => f[0] === 'PP' && !f[3].vivo],
    ['ro', 'rebote ofensivo de ellos', 'rebotes ofensivos de ellos', (f) => f[0] !== 'PP' && f[3].r < 0 && f[3].sig === 'RO'],
    ['otro', 'error suyo sin rebote cargado', 'errores suyos sin rebote cargado', (f) => f[0] !== 'PP' && f[3].r < 0 && f[3].sig !== 'RO'],
  ];

  /** Cómo terminó el lado seco del tramo: por tipo de final (bache o ráfaga del rival) o por vía
      (ráfaga nuestra), en el orden de la tabla, con cuántos fueron y los puntos que siguieron. PURA. */
  function causasDe(t) {
    const grupos = t.lado === 'rival' ? VIAS.map(([, uno, varios, sirve]) => [uno, varios, sirve])
      : FIN_BACHE.map(([tipo, , uno, varios]) => [uno, varios, (f) => f[0] === tipo]);
    return grupos.map(([uno, varios, sirve]) => {
      const de = t.fin.filter(sirve);
      return { uno, varios, n: de.length, pts: de.reduce((a, f) => a + puntosDe(t, f[3].p), 0) };
    }).filter((x) => x.n);
  }

  /** Las dos frases por regla fija sobre una lista de tramos (de un partido o de varios): el error
      que más nos costó y lo que hicimos bien que más nos dio. De dos empatados se nombran los dos;
      tres o más empatados, o sin puntos, no se dice nada. PURA. */
  function clavesDeParciales(tramos) {
    const nuestras = tramos.filter((t) => t.lado === 'rival');
    const baches = tramos.filter((t) => t.lado === 'propio' && t.largo);
    const cortas = tramos.filter((t) => t.lado === 'propio' && !t.largo);
    const frenos = baches.concat(cortas);
    const elMayor = (de, opciones) => {
      const v = opciones.map(([nombre, sirve]) => ({ nombre, pts: de.reduce((a, t) => a + t.fin.filter(sirve).reduce((s, f) => s + puntosDe(t, f[3].p), 0), 0) }))
        .sort((x, y) => y.pts - x.pts);
      const arriba = v.length && v[0].pts > 0 ? v.filter((x) => x.pts === v[0].pts) : [];
      return arriba.length === 1 || arriba.length === 2 ? { nombre: unidos(arriba.map((x) => x.nombre)), pts: arriba[0].pts, dos: arriba.length === 2 } : null;
    };
    const cuanto = (x, de, rival) => {
      const total = de.reduce((a, t) => a + t.pts, 0);
      return x.dos ? `${nPts(x.pts)} cada uno de los ${total}${rival}` : `${x.pts} de los ${total} ${total === 1 ? 'punto' : 'puntos'}${rival}`;
    };
    const en = (n, uno, varios) => (n === 1 ? 'en ' + uno : 'en ' + varios.replace('#', n));
    const costo = elMayor(frenos, FIN_BACHE.map(([tipo, , , varios]) => [varios, (f) => f[0] === tipo]));
    const dio = elMayor(nuestras, VIAS.map(([, , varios, sirve]) => [varios, sirve]));
    const donde = !cortas.length ? en(baches.length, 'el bache', 'los # baches')
      : (!baches.length ? en(cortas.length, 'la ráfaga del rival', 'las # ráfagas del rival') : en(frenos.length, '', 'los # parciales del rival'));
    return [costo ? `De nuestros errores, los que más nos costaron: ${costo.nombre}, ${cuanto(costo, frenos, ' del rival')} ${donde}.` : '',
      dio ? `De lo que hicimos bien, lo que más nos dio: ${dio.nombre}, ${cuanto(dio, nuestras, '')}${dio.dos ? ',' : ''} ${en(nuestras.length, 'la ráfaga', 'las # ráfagas')}.` : ''].filter(Boolean);
  }

  /** NUESTRO quinteto con más tiempo dentro de la ventana (el rival puede haber cambiado). PURA. */
  function quintetoNuestro(pp, t0, t1) {
    if (!hayTramos(pp)) return null;
    const acc = new Map();
    pp.tramos.forEach((x) => {
      const seg = Math.min(x[1], t1) - Math.max(x[0], t0);
      if (seg <= 0 || !Array.isArray(x[2]) || x[2].length !== 5) return;
      const ks = x[2].slice().sort((a, b) => a - b), key = ks.join(',');
      const q = acc.get(key) || { ks, seg: 0 };
      q.seg += seg; acc.set(key, q);
    });
    let mejor = null;
    acc.forEach((q) => { if (!mejor || q.seg > mejor.seg) mejor = q; });
    return mejor;
  }

  /** Los parciales de un partido ya armados, con nombres, en el orden de las tarjetas. Sin el campo,
      roto o de un paquete viejo → null (sin dato, que no es lo mismo que cero). PURA. */
  function parcialesDeBaches(paq, pp) {
    const b = bachesDe(pp);
    if (!b || !bachesNuevo(b)) return null;
    const quien = (k) => (k >= 0 && (pp.ids || [])[k] != null ? etiquetaJ(paq, pp, k) : 'sin jugador');
    const lista = bachesOrdenados(b).map((t) => {
      const porMotivo = new Map();
      t.suelto.forEach((v) => porMotivo.set(v[1], (porMotivo.get(v[1]) || 0) + t.puntos[v[0]][1]));
      const q = quintetoNuestro(pp, t.t0, t.t1);
      return {
        tramo: t,
        tipo: t.lado === 'rival' ? 'nuestra' : (t.largo ? 'bache' : 'rival'),
        nombre: nombreTramo(t),
        fuerte: t.fuerte, pts: t.pts, t0: t.t0, t1: t.t1,
        parcial: t.lado === 'rival' ? t.pts + '-0' : '0-' + t.pts,
        inicio: instante(t.t0, false), fin: instante(t.t1, true), dura: mmss(t.t1 - t.t0),
        causas: causasDe(t).sort((x, y) => y.pts - x.pts),
        sueltos: Array.from(porMotivo, ([motivo, pts]) => ({ motivo, pts })).sort((x, y) => y.pts - x.pts),
        quinteto: q ? { nombres: q.ks.map(quien), tiempo: mmss(q.seg) } : null,
        /* `quien` null = la fuente no dice quién; lo redacta quien lo muestra. */
        corte: t.corte ? { quien: t.corte.k >= 0 && (pp.ids || [])[t.corte.k] != null ? quien(t.corte.k) : null, tipo: t.corte.tipo } : null,
      };
    });
    return { corte: b.corte, lista };
  }

  function canchaTramo(pp, indices, clave, rotulo) {
    const todos = pp.tiros && pp.tiros[clave];
    if (!indices || !Array.isArray(todos)) return '';
    const lista = indices.map((i) => todos[i]).filter(Boolean);
    if (!lista.length) return '';
    const { marcas, c, n } = marcasTiros(lista);
    return `<svg class="pbp-mapa bache-cancha" viewBox="-4 -4 158 148" role="img" aria-label="${esc(rotulo)}: ${c} de ${n} ${n === 1 ? 'tiro de campo convertido' : 'tiros de campo convertidos'}">
      <g pointer-events="none">${marcas}</g>${lineasCancha(GEOMETRIA)}</svg>
      <p class="text-[10px] font-mono dato-sec">${n} ${n === 1 ? 'tiro ubicado' : 'tiros ubicados'} · ○ ${c} · ✕ ${n - c}</p>`;
  }

  /* `opciones.pasos` (post-partido, punto 198): cada jugada es una tarjetita con
     los puntos que dejó en grande. Sin la opción (Ciclos) se ve como siempre. */
  function bachesHtml(paq, pp, ctx, opciones) {
    const pasos = !!(opciones && opciones.pasos);
    const b = bachesDe(pp);
    if (!b) return '';
    const quien = (k) => (k >= 0 && (pp.ids || [])[k] != null ? esc(etiquetaJ(paq, pp, k)) : 'sin jugador');
    const lista = bachesOrdenados(b);
    const minutos = num(b.corte.seg / 60, b.corte.seg % 60 ? 1 : 0);

    const terminaron = (t) => FIN_BACHE.map(([tipo, , uno, varios]) => {
      const de = t.fin.filter((f) => f[0] === tipo);
      if (!de.length) return '';
      const por = new Map();
      de.forEach((f) => por.set(f[1], (por.get(f[1]) || 0) + 1));
      const nombres = Array.from(por, ([k, n]) => quien(k) + (n > 1 ? ' ×' + n : '')).join(', ');
      return `<li class="text-xs text-white"><b class="font-mono">${de.length}</b> ${de.length === 1 ? uno : varios} <span class="dato-sec">· ${nombres}</span></li>`;
    }).join('');

    const anotaron = (t) => {
      const chips = Object.keys(ORIGEN_BACHE).map((o) => {
        const s = t.puntos.filter((q) => q[2] === o).reduce((a, q) => a + q[1], 0);
        return s ? `<span class="bache-chip">${ORIGEN_BACHE[o]} <b class="font-mono">${s}</b></span>` : '';
      }).join('');
      const prf = new Map();
      const de = (k) => { if (!prf.has(k)) prf.set(k, { k: k, pts: 0, ast: 0 }); return prf.get(k); };
      t.puntos.forEach((q) => { if (q[0] >= 0) de(q[0]).pts += q[1]; if (q[3] >= 0) de(q[3]).ast += q[1]; });
      const top = Array.from(prf.values()).sort((a, c) => (c.pts + c.ast) - (a.pts + a.ast) || c.pts - a.pts)[0];
      return `<div class="bache-chips">${chips}</div>
        ${top ? `<p class="text-xs text-ink mt-1">Generó más: <b>${quien(top.k)}</b> · <span class="font-mono">${top.pts} pts${top.ast ? ' + ' + top.ast + (top.ast === 1 ? ' asistido' : ' asistidos') : ''}</span></p>` : ''}`;
    };

    const relojBarra = (t) => {
      const n = [0, 1, 2].map((i) => t.fin.filter((f) => f[2] === i).length);
      const sin = t.fin.filter((f) => f[2] < 0).length;
      if (!t.fin.length) return '';
      return `<p class="text-[10px] uppercase tracking-wider text-muted mt-2 mb-1">Reloj de posesión de esos finales</p>
        <div class="bache-reloj">${n.map((c, i) => `<span class="bache-seg${c ? ' bache-seg-on' : ''}">${['0-7', '8-17', '18-24'][i]} s <b class="font-mono">${c}</b></span>`).join('')}${sin ? `<span class="bache-seg bache-seg-sin">sin dato <b class="font-mono">${sin}</b></span>` : ''}</div>`;
    };

    const enCancha = (t) => {
      const c = canchaEnVentana(pp, t.t0, t.t1);
      if (!c) return '';
      const fila = (rot, segs) => `<p class="text-[11px] text-ink"><span class="dato-sec">${rot}:</span> ${Object.keys(segs).sort((x, y) => segs[y] - segs[x])
        .map((k) => quien(+k) + ' <span class="font-mono dato-sec">' + mmss(segs[k]) + '</span>').join(' · ')}</p>`;
      return `<div class="mt-2" data-bache-cancha="1"><p class="text-[10px] uppercase tracking-wider text-muted">En cancha</p>${fila(esc(paq.equipo), c.segF)}${fila(esc(pp.rival), c.segC)}</div>`;
    };

    const comoSeDestrabo = (t) => {
      /* Una secuencia: cada minuto pedido, con qué salió y qué siguió, y lo que destrabó. */
      const bache = t.lado === 'propio';
      const paso = (hora, texto, extra) => `<li class="bache-paso"${extra || ''}><span class="bache-hora font-mono">${hora}</span><span class="bache-paso-t">${texto}</span></li>`;
      const quienFue = (tipo) => (tipo === '1P' ? 'libre' : (tipo === '3P' ? 'triple' : 'doble'));
      /* El texto de cada dato suelto: propio de la tabla, nunca heredado de Object. */
      const de = (tabla, clave) => (Object.prototype.hasOwnProperty.call(tabla, clave) ? tabla[clave] : null);
      /* Segundos de posesión: 0 se omite y 1 va en singular. */
      const alSegundo = (s, sufijo) => {
        const n = s != null ? Math.round(s) : 0;
        return n > 1 ? 'a los ' + n + ' s' + sufijo : (n === 1 ? (sufijo ? 'al segundo' + sufijo : 'a 1 s') : null);
      };
      const frase = (c) => {
        if (c.tipo === '1P') return ['de libre', alSegundo(c.s, ''), c.kAst >= 0 ? 'con pase de ' + quien(c.kAst) : null].filter(Boolean).join(', ') + '.';
        const zona = de(c.tipo === '2P' ? ZONA_DOBLE : ZONA_TRIPLE, c.fam);
        return [quienFue(c.tipo) + (zona ? ' ' + zona : ''), de(ORIGEN_CORTE, c.origen), alSegundo(c.s, ''),
          c.kAst >= 0 ? 'con pase de ' + quien(c.kAst) : null].filter(Boolean).join(', ') + '.';
      };
      /* Si el tramo cruza de cuarto, cada reloj dice de cuál. */
      const cruza = periodoDeT(t.t0).n !== periodoDeT(Math.max(0, t.t1 - 0.001)).n;
      const hora = (seg, esFin) => {
        const x = instante(seg, esFin), n = periodoDeT(esFin ? Math.max(0, seg - 0.001) : seg).n;
        return !cruza ? x.reloj : (n <= 4 ? n + '.º ' : 'supl.' + (n > 5 ? ' ' + (n - 4) : '') + ' ') + x.reloj;
      };
      const ultimo = t.tm[t.tm.length - 1];
      /* «En la salida del minuto» solo si nada pasó en el medio (`dir` 1; sin el dato, no). */
      const enLaSalida = !!(t.corte && ultimo && ultimo.salida && ultimo.salida.tipo === 'PTS' && ultimo.salida.dir === 1);
      const pasos = t.tm.map((m) => {
        const minuto = paso(hora(m.t, false), `<b>${m.propio ? 'Minuto nuestro' : 'Minuto del rival'}.</b> Iban ${bache ? '0-' + m.pts : m.pts + '-0'} en el tramo.`, ' data-paso="minuto"');
        const s = m.salida;
        const salida = s && s.tipo !== 'PTS'
          ? paso('', `${s.dir === 1 ? 'Salida del minuto' : 'Primer final después del minuto'} · ${SALIDA_MINUTO[s.tipo]} ${quien(s.k)}${alSegundo(s.s, ' de posesión') ? ' ' + alSegundo(s.s, ' de posesión') : ''}.`, ' data-paso="salida"') : '';
        return minuto + salida;
      });
      if (ultimo && !enLaSalida) {
        const mas = Math.max(0, ultimo.sin - (ultimo.salida && ultimo.salida.tipo !== 'PTS' ? 1 : 0));
        const partes = [];
        if (mas) partes.push(mas + (mas === 1 ? ' final más sin puntos' : ' finales más sin puntos'));
        if (ultimo.ptsDesp) partes.push(ultimo.ptsDesp + (ultimo.ptsDesp === 1 ? ' punto ' : ' puntos ') + (bache ? 'del rival' : (ultimo.ptsDesp === 1 ? 'nuestro' : 'nuestros')));
        if (partes.length) pasos.push(paso('', 'Después · ' + partes.join(' y ') + '.', ' data-paso="despues"'));
      }
      const sinMinuto = t.tm.length ? '' : ' Sin minuto pedido en el tramo.';
      if (t.corte) {
        const verbo = bache ? 'Lo destrabó' : 'Lo cortó';
        const despues = ultimo ? ' ' + mmss(t.corte.t - ultimo.t) + ' después del minuto.' : '';
        const cabeza = enLaSalida ? verbo + ' en la salida del minuto: ' + quien(t.corte.k) + ', ' : verbo + ' ' + quien(t.corte.k) + ': ';
        pasos.push(paso(hora(t.corte.t, true), `<b>${cabeza}</b>${frase(t.corte)}${despues}${sinMinuto}`, ' data-paso="corte"'));
      } else {
        pasos.push(paso(hora(t.t1, true), `<b>Terminó el partido sin ${bache ? 'destrabarlo' : 'cortarlo'}.</b>${sinMinuto}`, ' data-paso="corte"'));
      }
      return `<div class="mt-2" data-bache-secuencia="1"><p class="text-[10px] uppercase tracking-wider text-muted mb-1">${bache ? 'Cómo se destrabó' : 'Cómo se cortó'}</p>
        <ol class="bache-pasos${cruza ? ' bache-pasos-cruza' : ''} text-[11px] text-ink">${pasos.join('')}</ol></div>`;
    };

    const contraPartido = (t) => {
      const entero = b.partido[t.lado === 'propio' ? 'favor' : 'contra'];
      const total = entero.pp + entero.t3 + entero.t2 + (entero.tt || 0) + entero.tl;
      const n = t.fin.length;
      const filas = FIN_BACHE.map(([tipo, k, uno, varios]) => {
        const c = t.fin.filter((f) => f[0] === tipo).length;
        return c ? `<li class="text-[11px] text-ink"><span class="font-mono">${c}</span> ${c === 1 ? uno : varios} entre <span class="font-mono">${n}</span> ${n === 1 ? 'final' : 'finales'} sin puntos; en todo el partido, <span class="font-mono">${entero[k]}</span> de <span class="font-mono">${total}</span>.</li>` : '';
      }).join('');
      return filas ? `<div class="mt-2"><p class="text-[10px] uppercase tracking-wider text-muted">Contra el partido${t.lado === 'rival' ? ' del rival' : ''}</p><ul>${filas}</ul></div>` : '';
    };

    /* ---- La consecuencia directa de cada acción (paquete con `largo`) ---- */
    /* «doble de X, con pase de Y y 1 libre de X». */
    const loAnotado = (t, indices) => {
      const partes = [], libres = new Map();
      indices.forEach((x) => {
        const q = t.puntos[x];
        if (q[2] === 'TL') { libres.set(q[0], (libres.get(q[0]) || 0) + q[1]); return; }
        partes.push((q[1] === 3 ? 'triple' : 'doble') + ' de ' + quien(q[0]) + (q[3] >= 0 ? ', con pase de ' + quien(q[3]) : ''));
      });
      libres.forEach((n, k) => partes.push(n + (n === 1 ? ' libre de ' : ' libres de ') + quien(k)));
      return partes.join(' y ');
    };
    const ERRADO = { T3: 'triple errado', T2: 'doble errado', TL: 'libres errados' };
    const mayuscula = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    const loQueSiguio = (t, c, sinPuntos) => {
      if (c.p.length) return loAnotado(t, c.p) + (c.s > 1 ? ', a los ' + c.s + ' s' : (c.s === 1 ? ', al segundo' : ''));
      return c.sig === 'SIN' ? sinPuntos : (c.sig === 'RO' ? (t.lado === 'propio' ? 'seguimos atacando' : 'siguieron atacando')
        : (c.sig === 'FIN' ? 'terminó el cuarto o el partido' : 'sin dato'));
    };
    /* La tapa puede venir sin el jugador que tiró. */
    const tirador = (k) => (k >= 0 ? quien(k) : 'Sin dato del jugador');
    /* Bache o ráfaga del rival: qué hicimos nosotros y qué nos costó. */
    const accionNuestra = (t, f) => {
      const c = f[3];
      let que;
      if (f[0] === 'PP') que = 'pérdida, ' + (c.vivo ? (c.r >= 0 ? 'robo de ' + quien(c.r) : 'con robo del rival') : 'pelota muerta');
      else {
        const tapa = f[0] === 'TT' ? 'tiro tapado' + (c.tap && c.r2 >= 0 ? ' por ' + quien(c.r2) : '') : ERRADO[f[0]];
        que = [tapa, c.tap && f[0] !== 'TT' ? 'tapa de ' + quien(c.r2) : null,
          c.r >= 0 ? 'rebote de ' + quien(c.r) : (c.sig === 'RO' ? 'rebote ofensivo nuestro' : null)].filter(Boolean).join(', ');
      }
      return [tirador(f[1]) + ' · ' + que, loQueSiguio(t, c, 'sin puntos')];
    };
    /* Ráfaga nuestra, el espejo: qué hicimos sobre cada ataque suyo y qué dio. */
    const accionSuya = (t, f) => {
      const c = f[3];
      let que;
      if (f[0] === 'PP') que = c.vivo ? (c.r >= 0 ? 'Robo de ' + quien(c.r) : 'Robo nuestro') : 'Pérdida de ' + quien(f[1]) + ' (pelota muerta)';
      else if (f[0] === 'TT') {
        que = 'Tapón' + (c.tap && c.r2 >= 0 ? ' de ' + quien(c.r2) : '') + (f[1] >= 0 ? ' a ' + quien(f[1]) : '')
          + (c.r >= 0 ? ' y rebote de ' + quien(c.r) : (c.sig === 'RO' ? ', rebote ofensivo de ellos' : ''));
      } else {
        const suyo = ERRADO[f[0]] + ' de ' + quien(f[1]);
        if (c.r >= 0) que = (c.tap ? 'Tapa de ' + quien(c.r2) + ' y rebote' : 'Rebote') + ' de ' + quien(c.r) + ' tras ' + suyo;
        else que = (c.tap ? 'Tapa de ' + quien(c.r2) + ' · ' : '') + mayuscula(suyo) + (c.sig === 'RO' ? ', rebote ofensivo de ellos' : '');
      }
      return [que, loQueSiguio(t, c, 'no convertimos')];
    };
    const renglon = (x, extra) => `<li class="bache-accion text-[11px] text-ink"${extra || ''}>${x}</li>`;
    /* Lo que no es consecuencia de ningún error, con su porqué. */
    const porQue = (t, v) => {
      const rival = t.lado === 'rival';
      const [, motivo, , k, tipo, conRebote] = v;
      const conQuien = k >= 0 ? ' (' + quien(k) + ')' : '';
      if (motivo === 'CANASTA') {
        const que = { '1P': 'libre', '2P': 'doble', '3P': 'triple' }[tipo];
        return (rival ? 'Después de un ' + que + ' de ellos' : 'Después de nuestro ' + que) + conQuien
          + (conRebote ? ', con rebote ofensivo ' + (rival ? 'nuestro' : 'de ellos') : '');
      }
      if (motivo === 'LIBRE') return (rival ? 'Después de errar ellos el último libre' : 'Después de errar el último libre') + conQuien;
      if (motivo === 'SEGUIDA') return rival ? 'Otra anotación seguida nuestra' : 'Otra anotación seguida de ellos';
      return { TECNICA: 'Libre de técnica', CUARTO: 'Arranque del cuarto', ARRANQUE: 'Arranque del partido', SIN: 'Sin una acción atribuible' }[motivo];
    };
    /* Verde lo que sumamos nosotros, rojo lo del rival, gris lo que no dejó puntos. */
    const fila = (t, que, como, pts, extra) => (pasos
      ? `<li class="bache-accion pp-paso ${pts ? (t.lado === 'rival' ? 'pp-fav' : 'pp-con') : 'pp-cero'}"${extra}><b>${pts ? '+' + pts : '0'}</b><span>${que}</span><em>${como}</em></li>`
      : renglon(que + ' → ' + como, extra));
    /* Las filas en el orden en que pasaron: cada suelto, antes del final que le sigue. */
    const enOrden = (t, accion) => {
      const filas = [];
      for (let n = 0; n <= t.fin.length; n++) {
        const juntos = new Map();
        t.suelto.filter((v) => v[2] === n).forEach((v) => {
          const clave = v.slice(1).join('|');
          if (!juntos.has(clave)) juntos.set(clave, { v, p: [] });
          juntos.get(clave).p.push(v[0]);
        });
        juntos.forEach(({ v, p }) => filas.push(fila(t, porQue(t, v), loAnotado(t, p), puntosDe(t, p), ' data-suelto="' + v[1] + '"')));
        if (n < t.fin.length) { const [que, como] = accion(t, t.fin[n]); filas.push(fila(t, que, como, puntosDe(t, t.fin[n][3].p), '')); }
      }
      return pasos ? `<ol class="bache-acciones pp-pasos mt-1">${filas.join('')}</ol>` : `<ul class="bache-acciones mt-1">${filas.join('')}</ul>`;
    };
    const laSuma = (t) => {
      const suma = t.fin.reduce((a, f) => a + puntosDe(t, f[3].p), 0) + puntosDe(t, t.suelto.map((v) => v[0]));
      return `<p class="text-[11px] dato-sec mt-1" data-suma="1">Suma: <span class="font-mono">${suma}</span> de <span class="font-mono">${t.pts}</span> puntos.</p>`;
    };
    const subtitulo = (x) => `<p class="bache-titulo text-[10px] uppercase tracking-wider text-muted mt-2">${x}</p>`;
    const total = (de, uno, varios, pts, sufijo) => `<li class="text-xs text-white"><b>${de} ${de === 1 ? uno : varios} → ${nPts(pts)}${sufijo}</b></li>`;

    const porTotales = (t, sufijo) => causasDe(t).map((c) => total(c.n, c.uno, c.varios, c.pts, sufijo)).join('');
    const queNosCosto = (t) => `<div data-bache-costo="1">${subtitulo('Qué hicimos y qué nos costó')}<ul>${porTotales(t, ' del rival')}</ul>${enOrden(t, accionNuestra)}${laSuma(t)}</div>`;
    const comoLaConstruimos = (t) => `<div data-bache-construccion="1">${subtitulo('Cómo la construimos')}<ul>${porTotales(t, '')}</ul>${enOrden(t, accionSuya)}${laSuma(t)}</div>`;

    const deDonde = (t, nuestros, conGenero) => {
      const suma = (de) => de.reduce((a, q) => a + q[1], 0);
      const chips = Object.keys(ORIGEN_REAL).concat([null]).map((o) => {
        const de = t.puntos.filter((q) => q[2] === o);
        if (!de.length) return '';
        /* Los libres dicen además de qué posesión salieron, si se sabe. */
        const via = o === 'TL' ? Object.keys(ORIGEN_REAL).map((v) => {
          const n = suma(de.filter((q) => q[5] === v));
          return n ? ORIGEN_REAL[v].toLowerCase() + ': ' + n : '';
        }).filter(Boolean).join(' · ') : '';
        return `<span class="bache-chip${o === null ? ' bache-seg-sin' : ''}">${o === null ? 'Sin dato' : ORIGEN_REAL[o]} <b class="font-mono">${suma(de)}</b>${via ? ' <span class="dato-sec">(' + via + ')</span>' : ''}</span>`;
      }).join('');
      let genero = '';
      if (conGenero) {
        const prf = new Map();
        const de = (k) => { if (!prf.has(k)) prf.set(k, { k: k, pts: 0, ast: 0 }); return prf.get(k); };
        t.puntos.forEach((q) => { if (q[0] >= 0) de(q[0]).pts += q[1]; if (q[3] >= 0) de(q[3]).ast += q[1]; });
        const top = Array.from(prf.values()).sort((a, c) => (c.pts + c.ast) - (a.pts + a.ast) || c.pts - a.pts)[0];
        if (top) genero = `<p class="text-xs text-ink mt-1">Generó más: <b>${quien(top.k)}</b> · <span class="font-mono">${top.pts} pts${top.ast ? ' + ' + top.ast + (top.ast === 1 ? ' asistido' : ' asistidos') : ''}</span></p>`;
      }
      return `<div class="bache-sub" data-bache-origen="1">${subtitulo(nuestros ? 'De dónde salieron nuestros puntos' : 'De dónde salieron sus puntos')}<div class="bache-chips mt-1">${chips}</div>${genero}</div>`;
    };

    const porJugador = (t) => {
      if (t.fin.length < 2) return '';
      const m = new Map();
      t.fin.forEach((f) => {
        const x = m.get(f[1]) || { k: f[1], n: 0, pts: 0 };
        x.n++; x.pts += puntosDe(t, f[3].p); m.set(f[1], x);
      });
      const filas = Array.from(m.values()).sort((a, c) => (c.n - a.n) || (c.pts - a.pts))
        .map((x) => renglon(`<b>${quien(x.k)}</b>: ${x.n} ${x.n === 1 ? 'final' : 'finales'} · ${nPts(x.pts)} del rival después`)).join('');
      return `<div class="bache-sub" data-bache-jugador="1">${subtitulo('Por jugador')}<ul class="bache-acciones mt-1">${filas}</ul>
        <p class="text-[11px] dato-sec leading-snug">Los puntos son los de la posesión siguiente del rival: también dependen de cómo defendimos.</p></div>`;
    };

    const quienesLaHicieron = (t) => {
      const m = new Map();
      const de = (k) => { if (!m.has(k)) m.set(k, { k: k, pts: 0, ast: 0, robos: 0, rebotes: 0, tapas: 0 }); return m.get(k); };
      t.puntos.forEach((q) => { if (q[0] >= 0) de(q[0]).pts += q[1]; if (q[3] >= 0) de(q[3]).ast += q[1]; });
      t.fin.forEach((f) => {
        const c = f[3];
        if (!c.p.length) return;
        if (c.r >= 0) de(c.r)[f[0] === 'PP' ? 'robos' : 'rebotes']++;
        if (c.tap && c.r2 >= 0) de(c.r2).tapas++;
      });
      const uno = (n, a, b) => (n ? n + ' ' + (n === 1 ? a : b) : '');
      const filas = Array.from(m.values()).sort((a, c) => (c.pts + c.ast) - (a.pts + a.ast) || (c.robos + c.rebotes + c.tapas) - (a.robos + a.rebotes + a.tapas))
        .map((x) => {
          const acciones = [uno(x.robos, 'robo', 'robos'), uno(x.rebotes, 'rebote', 'rebotes'), uno(x.tapas, 'tapón', 'tapones')].filter(Boolean);
          const total = x.robos + x.rebotes + x.tapas;
          const partes = [x.pts ? nPts(x.pts) : '', uno(x.ast, 'asistido', 'asistidos'),
            total ? acciones.join(', ') + (total === 1 ? ' que terminó en puntos' : ' que terminaron en puntos') : ''].filter(Boolean);
          return renglon(`<b>${quien(x.k)}</b>: ${partes.join(' · ')}`);
        }).join('');
      return filas ? `<div class="bache-sub" data-bache-quienes="1">${subtitulo('Quiénes la hicieron')}<ul class="bache-acciones mt-1">${filas}</ul></div>` : '';
    };

    const resumenTramo = (t, i, abierta, cuerpo) => {
      const rival = t.lado === 'rival';
      const ini = instante(t.t0, false), fin = instante(t.t1, true);
      return `<details class="pbp-detalle pbp-sub bache-card mt-2" data-bache="${i + 1}" data-bache-lado="${t.lado}"${abierta ? ' open' : ''}>
        <summary class="cursor-pointer select-none text-xs text-white">
          <span class="bache-num ${rival ? 'bache-num-r' : 'bache-num-b'}">${i + 1}</span>
          <span class="min-w-0"><b>${nombreTramo(t)}</b> · parcial <b class="font-mono ${rival ? 'mm-pos' : 'mm-neg'}">${rival ? t.pts + '-0' : '0-' + t.pts}</b> · ${mmss(t.t1 - t.t0)} sin anotar${rival ? ' el rival' : ''} · <span class="dato-sec">${ini.rot} ${ini.reloj} → ${fin.rot === ini.rot ? '' : fin.rot + ' '}${fin.reloj}</span></span>
        </summary>${cuerpo}
      </details>`;
    };

    const tarjetaNueva = (t, i, abierta) => {
      const rival = t.lado === 'rival';
      const seco = rival ? 'contra' : 'favor', anota = rival ? 'favor' : 'contra';
      const cancha = (clave, rotulo) => {
        const svg = canchaTramo(pp, t.tiros && t.tiros[clave], clave, rotulo);
        return svg ? `<div class="min-w-0"><p class="text-[10px] uppercase tracking-wider text-muted">${rotulo}</p>${svg}</div>` : '';
      };
      const canchas = cancha(seco, 'Tiros errados de ' + esc(rival ? pp.rival : paq.equipo)) + cancha(anota, 'Tiros de ' + esc(rival ? paq.equipo : pp.rival) + ' en el tramo');
      const contra = contraPartido(t);
      const titulo = canchas ? (contra ? 'Dónde se tiró y cuánto pesa en todo el partido' : 'Dónde se tiró en el tramo') : 'Cuánto pesa en todo el partido';
      const mas = canchas || contra ? `<details class="pbp-detalle pbp-sub bache-mas mt-2"><summary class="cursor-pointer select-none text-xs text-white">${titulo}</summary>
          <div class="bache-mas-grid grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">${canchas}${contra ? `<div class="min-w-0">${contra}</div>` : ''}</div></details>` : '';
      /* La acción por acción a un lado y el resumen al otro: en papel van en dos columnas. */
      const principal = rival ? comoLaConstruimos(t) : queNosCosto(t);
      const resumen = rival ? quienesLaHicieron(t) + deDonde(t, true, false) : deDonde(t, false, true) + porJugador(t);
      const bloque = (x) => (x ? `<div class="bache-sub">${x}</div>` : '');
      return resumenTramo(t, i, abierta, `<div class="bache-cuerpo"><div class="min-w-0">${principal}</div>
        <div class="min-w-0">${resumen}${bloque(relojBarra(t))}${bloque(enCancha(t))}${bloque(comoSeDestrabo(t))}</div></div>${mas}`);
    };

    const pantallaNueva = () => {
      const c = b.corte;
      const nuestras = lista.filter((t) => t.lado === 'rival');
      const baches = lista.filter((t) => t.lado === 'propio' && t.largo);
      const cortas = lista.filter((t) => t.lado === 'propio' && !t.largo);
      const parcial = (de, propio) => de.length + (de.length ? ' (' + unidos(de.map((t) => (propio ? t.pts + '-0' : '0-' + t.pts))) + ')' : '');
      const frenos = baches.concat(cortas);
      /* Lo accionable, por regla fija. */
      const accionable = clavesDeParciales(lista)
        .map((x) => `<p class="text-xs text-white" data-bache-clave="1">${x}</p>`).join('');
      const grupo = (clave, titulo, lados, vacio) => `<div class="mt-3" data-bache-grupo="${clave}">
        <h6 class="text-xs font-bold text-white">${titulo}</h6>
        ${lados.length ? lados.map((t, n) => tarjetaNueva(t, lista.indexOf(t), n === 0)).join('') : `<p class="text-[11px] text-ink mt-1">${vacio}</p>`}</div>`;
      return `<div class="mt-3" data-baches="1">
      <h5 class="text-[11px] uppercase tracking-wider text-muted">Baches y ráfagas</h5>
      <p class="text-xs text-ink mt-1" data-bache-resumen="1">Ráfagas nuestras: <b class="font-mono">${parcial(nuestras, true)}</b> · Baches: <b class="font-mono">${parcial(baches)}</b> · Ráfagas del rival: <b class="font-mono">${parcial(cortas)}</b></p>
      ${accionable}
      ${grupo('nuestras', 'Lo que nos hizo despegar · ráfagas nuestras', nuestras, `No hubo parciales de ${c.pts}-0 nuestros.`)}
      ${grupo('frenos', 'Lo que nos frenó · baches y ráfagas del rival', frenos, `No hubo parciales de 0-${c.pts} del rival.`)}
      <p class="text-[11px] dato-sec mt-2 leading-snug">Ráfaga: ${c.pts} puntos o más sin respuesta, dure lo que dure; fuerte, ${c.ptsFuerte} o más. Bache: el parcial del rival que además dura ${minutos} minutos o más. Es lo que pasó en este partido, no un rasgo del equipo.</p>
      <p class="text-[11px] dato-sec leading-snug">Consecuencia directa: lo que hizo el otro equipo en la primera posesión que siguió a cada pérdida, tiro errado o tapado, o viaje a la línea sin puntos.</p>
    </div>`;
    };
    if (bachesNuevo(b)) return pantallaNueva();

    const primerBache = lista.findIndex((t) => t.lado === 'propio');
    const tarjeta = (t, i) => {
      const bache = t.lado === 'propio';
      const ini = instante(t.t0, false), fin = instante(t.t1, true);
      const parcial = bache ? '0-' + t.pts : t.pts + '-0';
      const seco = bache ? 'favor' : 'contra', anota = bache ? 'contra' : 'favor';
      return `<details class="pbp-detalle pbp-sub bache-card mt-2" data-bache="${i + 1}" data-bache-lado="${t.lado}"${i === primerBache ? ' open' : ''}>
        <summary class="cursor-pointer select-none text-xs text-white">
          <span class="bache-num ${bache ? 'bache-num-b' : 'bache-num-r'}">${i + 1}</span>
          <span class="min-w-0"><b>${nombreTramo(t)}</b> · ${mmss(t.t1 - t.t0)} sin anotar${bache ? '' : ' el rival'} · parcial <b class="font-mono ${bache ? 'mm-neg' : 'mm-pos'}">${parcial}</b> · <span class="dato-sec">${ini.rot} ${ini.reloj} → ${fin.rot === ini.rot ? '' : fin.rot + ' '}${fin.reloj}</span></span>
        </summary>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
          <div class="min-w-0">
            <p class="text-[10px] uppercase tracking-wider text-muted mb-1">${bache ? 'Cómo terminamos' : 'Cómo terminaron ellos'} · pérdidas y tiros errados: ${t.fin.length} ${t.fin.length === 1 ? 'final' : 'finales'}</p>
            <ul>${terminaron(t)}</ul>${relojBarra(t)}
            ${canchaTramo(pp, t.tiros && t.tiros[seco], seco, 'Tiros errados de ' + (bache ? paq.equipo : pp.rival) + ' en el tramo')}
          </div>
          <div class="min-w-0">
            <p class="text-[10px] uppercase tracking-wider text-muted mb-1">${bache ? 'Cómo anotaron' : 'Cómo anotamos'} · ${t.pts} puntos</p>
            ${anotaron(t)}
            ${canchaTramo(pp, t.tiros && t.tiros[anota], anota, 'Tiros de ' + (bache ? pp.rival : paq.equipo) + ' en el tramo')}
          </div>
        </div>
        ${enCancha(t)}${comoSeDestrabo(t)}${contraPartido(t)}
      </details>`;
    };

    const sinBaches = primerBache === -1
      ? `<p class="text-[11px] text-ink mt-1" data-sin-baches="1">No hubo tramos de ${minutos} minutos sin anotar con ${b.corte.pts} puntos o más del rival.</p>` : '';
    return `<div class="mt-3" data-baches="1">
      <h5 class="text-[11px] uppercase tracking-wider text-muted">Baches y ráfagas</h5>
      ${sinBaches}${lista.map(tarjeta).join('')}
      <p class="text-[11px] dato-sec mt-2 leading-snug">Bache: ${minutos} minutos o más sin anotar y ${b.corte.pts} puntos o más del rival; fuerte, ${b.corte.ptsFuerte} o más. Es lo que pasó en este partido, no un rasgo del equipo.</p>
      <p class="text-[11px] dato-sec leading-snug">Final: cada pérdida, tiro o viaje a la línea sin puntos; un rebote ofensivo suma otro final.</p>
    </div>`;
  }

  /** Cada jugador, tramo continuo en cancha con su +/- (el de SU equipo). PURA. */
  function rotacionesDe(pp) {
    if (!hayTramos(pp)) return null;
    const fin = pp.tramos[pp.tramos.length - 1][1];
    const lado = (c, sg) => {
      const por = new Map();
      pp.tramos.forEach((x) => {
        x[c].forEach((k) => {
          const l = por.get(k) || [];
          const u = l[l.length - 1], d = sg * (x[5] - x[4]);
          if (u && Math.abs(u.hasta - x[0]) < 0.5) { u.hasta = x[1]; u.mm += d; } else l.push({ desde: x[0], hasta: x[1], mm: d });
          por.set(k, l);
        });
      });
      return Array.from(por.entries()).map(([k, tramos]) => ({ k: k, tramos: tramos, seg: tramos.reduce((s, y) => s + y.hasta - y.desde, 0), mm: tramos.reduce((s, y) => s + y.mm, 0) }))
        .sort((a, b) => b.seg - a.seg);
    };
    return { fin: fin, favor: lado(2, 1), contra: lado(3, -1) };
  }

  /** El mapa de calor de las rotaciones: una barra por tramo continuo, con el +/- adentro. */
  function rotacionesPartido(paq, pp, ctx) {
    if (!pp) return vacio('Sin play-by-play validado de este partido: no hay rotaciones.');
    const r = rotacionesDe(pp);
    if (!r) return vacio('Las rotaciones de este partido llegan con la próxima subida de los paquetes (o el play-by-play pierde un cambio y no se sabe quién estaba).');
    const foco = nombresFoco(ctx);
    const color = (mm) => {
      const a = (0.25 + 0.6 * Math.min(1, Math.abs(mm) / 10)).toFixed(2);
      return mm > 0 ? 'rgba(74,222,128,' + a + ')' : mm < 0 ? 'rgba(248,113,113,' + a + ')' : 'rgba(148,163,184,.35)';
    };
    const cortes = [];
    for (let t = 600; t < r.fin; t += t < 2400 ? 600 : 300) cortes.push(t);
    const pos = (t) => (100 * t / r.fin).toFixed(2);
    const eje = `<div class="rot-fila rot-eje"><span class="rot-nombre"></span><div class="rot-pista">${[0].concat(cortes).map((t, i) => {
      const hasta = cortes[i] || r.fin;
      return `<span class="rot-q" style="left:${pos((t + hasta) / 2)}%">${i < 4 ? (i + 1) + '.º' : 'S' + (i - 3)}</span>`;
    }).join('')}</div><span class="rot-min"></span></div>`;
    const lado = (rotulo, lista, esRival) => `<div class="rot-lado min-w-0">
        <p class="text-[11px] uppercase tracking-wider font-display text-accent mb-1">${esc(rotulo)}</p>
        ${lista.map((j) => {
          const f = esRival && esFoco(paq, pp, j.k, foco);
          return `<div class="rot-fila${f ? ' rot-foco' : ''}"><span class="rot-nombre" title="${esc(jugadorDe(paq, pp, j.k).nombre)} · ${mmss(j.seg)} · +/- ${signo(j.mm, 0)}">${f ? '★ ' : ''}${esc(etiquetaJ(paq, pp, j.k))}</span>
            <div class="rot-pista">${cortes.map(t => `<i class="rot-corte" style="left:${pos(t)}%"></i>`).join('')}${j.tramos.map(y => {
              const w = 100 * (y.hasta - y.desde) / r.fin;
              return `<span class="rot-barra" style="left:${pos(y.desde)}%;width:${w.toFixed(2)}%;background:${color(y.mm)}" title="${mmss(y.desde)}–${mmss(y.hasta)} · +/- ${signo(y.mm, 0)}">${w >= 4.5 ? signo(y.mm, 0) : ''}</span>`;
            }).join('')}</div>
            <span class="rot-min font-mono">${mmss(j.seg)}</span></div>`;
        }).join('')}
        ${eje}
      </div>`;
    return `<div class="pbp-bloque" data-pbp-listo="1" data-rotaciones="1">
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-5">${lado(paq.equipo, r.favor, false)}${lado(pp.rival, r.contra, true)}</div>
      <p class="text-[11px] dato-sec mt-2 leading-snug">Cada barra es un tramo continuo en cancha; el color y el número son el <b>+/- de su equipo</b> mientras estuvo (verde suma, rojo resta; la intensidad crece hasta ±10).
        ${foco.length ? '<b>★</b> marca a los generadores del rival según el box score (quien más repartió o anotó). ' : ''}Del play-by-play oficial.</p>
    </div>`;
  }

  /* ---- Lectura táctica del partido: el cierre de cada posesión y la pintura rival ---- */

  /** Cada franja del reloj, de los dos lados, contra la liga. PURA. */
  function franjasDelPartido(paq, pp) {
    paq = normalizarReloj(paq);
    if (pp && pp.reloj && es4(pp.reloj.favor)) pp = Object.assign({}, pp, { reloj: Object.assign({}, pp.reloj, { favor: franjas4a3(pp.reloj.favor), contra: franjas4a3(pp.reloj.contra) }) });
    const rp = pp && pp.reloj;
    if (!rp || !relojValido(rp.favor) || !relojValido(rp.contra)) return null;
    const L = relojLiga(paq);
    const de = (acc) => acc.f.map((c, i) => {
      const ppt = c[0] ? c[2] / c[0] : null;
      const liga = L && L.f[i][0] ? L.f[i][2] / L.f[i][0] : null;
      return { i: i, franja: FRANJAS_RELOJ[i], tiros: c[0], conv: c[1], pts: c[2], ppt: ppt, liga: liga, delta: ppt != null && liga != null ? ppt - liga : null };
    });
    return { favor: de(rp.favor), contra: de(rp.contra), conLiga: !!L };
  }
  /** `alto` / `bajo` si la franja se separó de la liga con muestra; si no, null. */
  const signoFranja = (x) => (x.tiros >= MIN_TIROS_CIERRE && x.delta != null && Math.abs(x.delta) >= DELTA_CIERRE ? (x.delta > 0 ? 'alto' : 'bajo') : null);

  /** Lo que concedió el equipo en el cierre del set (18-24 s), y lo que consiguió. */
  function cierreDelSet(paq, pp) {
    const f = franjasDelPartido(paq, pp);
    if (!f) return null;
    const fin = f.contra[2], suyo = f.favor[2];
    return { final: fin, propio: suyo, conLiga: f.conLiga, franjas: f,
      alertaDefensa: signoFranja(fin) === 'alto' ? 'castigo' : signoFranja(fin) === 'bajo' ? 'contuvo' : null,
      alertaAtaque: signoFranja(suyo) };
  }
  const textoFranja = (x) => x.conv + '/' + x.tiros + ' · ' + num(x.ppt, 2) + ' pts por tiro' + (x.liga != null ? ' contra ' + num(x.liga, 2) + ' de la liga' : '');

  function cierreHtml(paq, pp) {
    const c = cierreDelSet(paq, pp);
    if (!c) return '<p class="text-[11px] text-muted">Sin reloj de posesión de este partido: no se puede leer el cierre del set.</p>';
    const V = vistaRend();
    const items = [];
    const rival = c.franjas.contra;
    const t18 = rival[2], t0 = rival[0], t8 = rival[1];
    if (c.alertaDefensa === 'castigo') items.push({ tono: 'neg', icono: '⏱', titulo: 'Cierre del set castigado', texto: 'El rival convirtió ' + textoFranja(t18) + ' en el tramo final de la posesión (18-24 s). Es una señal de pérdida de concentración defensiva al final del set, o de una buena resolución con el reloj en contra: el dato de un partido no los separa. Para revisar en el video.' });
    else if (c.alertaDefensa === 'contuvo') items.push({ tono: 'pos', icono: '⏱', titulo: 'Cierre del set bien defendido', texto: 'Con el reloj encima el rival hizo ' + textoFranja(t18) + ' (18-24 s): la defensa sostuvo la concentración hasta el final de la posesión. Para sostener.' });
    else if (t18.tiros) items.push({ tono: 'info', icono: '⏱', titulo: 'Cierre del set en rango', texto: 'Rival con el reloj encima (18-24 s): ' + textoFranja(t18) + '. Sin separarse de la liga con esta muestra.' });
    if (signoFranja(t0) === 'alto') items.push({ tono: 'neg', icono: '🏃', titulo: 'Transición concedida', texto: 'El rival convirtió ' + textoFranja(t0) + ' en los primeros 7 segundos: el retroceso o el balance defensivo se rompió.' });
    else if (signoFranja(t0) === 'bajo') items.push({ tono: 'pos', icono: '🏃', titulo: 'Transición cerrada', texto: 'Los primeros 7 segundos del rival: ' + textoFranja(t0) + '.' });
    if (signoFranja(t8) === 'alto') items.push({ tono: 'neg', icono: '🧩', titulo: 'Defensa de set castigada', texto: 'El rival convirtió ' + textoFranja(t8) + ' entre los 8 y los 17 segundos: lo atacaron bien con la jugada armada.' });
    else if (signoFranja(t8) === 'bajo') items.push({ tono: 'pos', icono: '🧩', titulo: 'Defensa de set sólida', texto: 'Entre los 8 y los 17 segundos el rival hizo ' + textoFranja(t8) + '.' });
    const propia = c.alertaAtaque && c.propio.tiros >= MIN_TIROS_CIERRE ? [{ tono: c.alertaAtaque === 'alto' ? 'pos' : 'neg', icono: '⏱', titulo: c.alertaAtaque === 'alto' ? 'Nuestro cierre resolvió' : 'Nuestro cierre no resolvió',
      texto: 'Nuestros tiros con el reloj encima (18-24 s): ' + textoFranja(c.propio) + '.' }] : [];
    if (!V) return '';
    return items.concat(propia).map(V.alerta).join('') || '<p class="text-[11px] text-muted">Sin tiros suficientes en las franjas para leer el cierre.</p>';
  }

  /** La pintura rival: cuántos tiros, con qué efectividad y de qué lo rodea. PURA. */
  function pinturaRival(paq, pp, ctx) {
    const contra = pp && pp.tiros && pp.tiros.contra;
    if (!contra || !contra.length) return null;
    const orden = (paq.tiros && paq.tiros.detalle && paq.tiros.detalle.puntos && paq.tiros.detalle.puntos.zonas) || ZONAS;
    let i = 0, c = 0;
    contra.forEach((t) => { if (/^Z[1-4]$/.test(orden[t[3]])) { i++; if (t[2]) c++; } });
    let li = 0, lp = 0;
    ((paq.liga && paq.liga.zonas) || []).forEach((z) => { if (/^Z[1-4]$/.test(z.zona)) { li += z.i; lp += z.ppt * z.i; } });
    return { tiros: i, conv: c, de: contra.length, parte: 100 * i / contra.length, ppt: i ? 2 * c / i : null, liga: li ? lp / li : null,
      ro: ctx && ctx.rivalRo != null ? ctx.rivalRo : null, rd: ctx && ctx.nuestroRd != null ? ctx.nuestroRd : null, lideres: (ctx && ctx.rivalDobles) || [] };
  }
  function pinturaHtml(paq, pp, ctx) {
    const x = pinturaRival(paq, pp, ctx), V = vistaRend();
    if (!x || !V) return '';
    const alta = x.liga != null && x.tiros >= 8 && x.ppt - x.liga >= 0.15;
    const baja = x.liga != null && x.tiros >= 8 && x.liga - x.ppt >= 0.15;
    const quienes = x.lideres.length ? ' Los que más dobles intentaron: ' + x.lideres.map(l => l.n + ' ' + l.t2c + '/' + l.t2i).join(' · ') + '.' : '';
    const reb = x.ro != null ? ' El rival sumó ' + x.ro + ' rebotes ofensivos' + (x.rd != null ? ' contra ' + x.rd + ' rebotes defensivos nuestros' : '') + '.' : '';
    return [V.alerta({ tono: alta ? 'neg' : baja ? 'pos' : 'info', icono: '🎯',
      titulo: alta ? 'La pintura rival rindió: ' + x.conv + '/' + x.tiros : baja ? 'Pintura rival contenida: ' + x.conv + '/' + x.tiros : 'Pintura rival: ' + x.conv + '/' + x.tiros,
      texto: Math.round(x.parte) + ' % de sus tiros de campo fueron cerca del aro (zonas 1 a 4), con ' + num(x.ppt, 2) + ' puntos por tiro'
        + (x.liga != null ? ' contra ' + num(x.liga, 2) + ' de la liga' : '') + '.' + quienes + reb
        + (alta ? ' Lectura: rompieron la primera línea y el cierre del rebote no alcanzó; el tiro no trae quién penetró por cada zona, así que revisar en el video qué perimetrales lo hicieron.' : '') })].join('');
  }

  /** La tarjeta de lectura táctica: cierre del set y pintura rival. */
  function lecturaPartido(paq, pp, ctx) {
    if (!pp) return vacio('Sin play-by-play validado de este partido: no hay lectura del cierre del set.');
    return `<div class="pbp-bloque rend-raiz" data-pbp-listo="1" data-lectura-partido="1"><div class="rend-alertas">${cierreHtml(paq, pp)}${pinturaHtml(paq, pp, ctx)}</div></div>`;
  }
  /** La tercera directriz del plan: el reloj. */
  function planRelojHtml(paq, pp) {
    const c = pp ? cierreDelSet(paq, pp) : null, V = vistaRend();
    if (!c || !V) return vacio('Sin reloj de posesión de este partido: sin directriz de cierre.');
    const fin = c.franjas.contra[2];
    const texto = c.alertaDefensa === 'castigo'
      ? 'Concentración defensiva al final del set: el rival hizo ' + textoFranja(fin) + ' con el reloj encima. Trabajar el cierre de la posesión (18-24 s): quién sale a la bola, quién cierra la ayuda y no soltar la marca cuando el reloj aprieta.'
      : c.alertaDefensa === 'contuvo' ? 'El cierre del set funcionó (' + textoFranja(fin) + '): mantener la misma disciplina defensiva con el reloj encima.'
        : 'El cierre del set quedó en rango (' + textoFranja(fin) + '): sin un foco especial en el reloj; mantener la disciplina de posesión.';
    return V.alerta({ tono: c.alertaDefensa === 'castigo' ? 'neg' : c.alertaDefensa === 'contuvo' ? 'pos' : 'info', icono: '🧠', titulo: 'Disciplina de posesión y reloj', texto: texto });
  }

  /* ========================================= RELOJ DE POSESIÓN (PURO)

     En qué segundo de la posesión tira (y pierde la pelota) un equipo, sus
     rivales y cada jugador. Lo calcula la ingesta (src/pbp/reloj.js) y
     viaja en el campo OPCIONAL «reloj» del paquete, con la vara de la
     competencia en «liga.reloj». Un paquete viejo no lo trae: ninguna de
     estas funciones pinta nada sin él.

     LO QUE HAY QUE RESPETAR AL TOCARLO
     · El reloj es DERIVADO del reloj del período, que carga un operador a
       mano: sirve por franjas, no segundo a segundo. La pantalla lo dice.
     · Las franjas son de una posesión de 24. Lo que sigue a un rebote
       ofensivo o a una falta va aparte: corre con otro reloj.
     · Se informa puntos por TIRO, no por jugada: los libres no entran.
     · NINGUNA ETIQUETA SALE DE UN NÚMERO FIJO. Medido en la Conferencia
       Norte: la mediana de finales tardíos de un equipo es 15,5 %, así que
       «más de 15 %» marcaría a media liga. Se decide contra los cortes de
       la propia competencia (el cuarto más alto), y solo con muestra.
     · Ninguna franja es buena o mala por sí sola: describen un estilo. */
  /* EN EL PAPEL, CADA PIEZA VA ENTERA (.pbp-reloj-pieza, index.html): una
     tabla con su subtítulo, una lista de jugadores o la lectura no se
     parten entre dos hojas. Medido en el PDF del Scouting: sin eso la lista
     de «quién tira con el reloj encima» quedaba mitad en cada hoja. */
  /* TRES FRANJAS desde el 2026-10-18 (pedido del club): 0-7 · 8-17 · 18-24.
     Un paquete con las cuatro de antes (0-6 · 7-14 · 15-20 · 21-24) no se
     remapea —los bordes no coinciden y repartirlo sería inventar— : se dice
     que se actualiza con la próxima subida (`relojFormaVieja`). */
  const FRANJAS_RELOJ = ['0-7 s', '8-17 s', '18-24 s'];
  const MIN_EQUIPOS_RELOJ = 8, MIN_JUGADORES_RELOJ = 20, MIN_PARTIDOS_RELOJ = 30, MIN_TIROS_TINTE = 10;
  const ORIGENES_RELOJ = [['ROBO', 'Tras robo'], ['RD', 'Tras rebote defensivo'], ['MUERTA', 'Tras pelota muerta'],
    ['SAQUE', 'Tras canasta o libre recibido'], ['PERIODO', 'Arranque de período']];
  const relojValido = (acc) => !!(acc && Array.isArray(acc.f) && acc.f.length === FRANJAS_RELOJ.length
    && acc.f.every(c => Array.isArray(c) && c.length >= 6 && c.every(x => typeof x === 'number')));
  const relojLiga = (paq) => (paq && paq.liga && relojValido(paq.liga.reloj) ? paq.liga.reloj : null);
  /** El paquete trae el reloj con las CUATRO franjas de antes del 2026-10-18. */
  const es4 = (acc) => !!(acc && Array.isArray(acc.f) && acc.f.length === 4);
  const relojFormaVieja = (paq) => !!(paq && ((paq.reloj && es4(paq.reloj.favor)) || (paq.liga && es4(paq.liga.reloj))
    || (paq.partidosPbp || []).some(x => x && x.reloj && es4(x.reloj.favor))));
  const AVISO_CONVERTIDO = '≈ Reloj convertido de las cuatro franjas anteriores (0-6 · 7-14 · 15-20 · 21-24 s): el segundo 7 (un octavo de 7-14) pasa a 0-7 y el tramo 15-20 s se reparte mitad y mitad entre 8-17 y 18-24. '
    + 'Es una aproximación; la próxima subida de los paquetes trae el dato exacto, con la franja de cada tiro.';

  /* ------------------------------------------------------------------
     RETROCOMPATIBILIDAD · 4 FRANJAS → 3, AL VUELO (2026-10-18)

     Los paquetes subidos antes del cambio traen 0-6 · 7-14 · 15-20 · 21-24.
     No se pierden: se convierten al leerlos (`normalizarReloj`).

       0-7   ← 0-6 + un octavo de 7-14 (el segundo 7)
       8-17  ← el resto de 7-14 + la mitad de 15-20
       18-24 ← 21-24 + la otra mitad de 15-20

     La mitad se redondea por CUENTA (tiros, convertidos, puntos, triples,
     asistidas, pérdidas) y el resto va a la otra franja: las sumas se
     conservan y no aparecen decimales en un C/I. Es una aproximación y se
     DICE en cada superficie (`AVISO_CONVERTIDO`): ni 7-14 ni 15-20 traen el
     segundo de cada tiro, así que se reparten por la cantidad de segundos.
     Medido contra el dato exacto de los 17 equipos de la Conferencia Norte
     (paquetes viejos contra los regenerados): error medio de 0,5 · 1,6 ·
     1,4 puntos de reparto por franja; Amancay 20,1 · 40,9 · 39,0 % contra
     20,0 · 41,8 · 38,2 %. El cuarto alto de la temprana da 23,1 % en los dos.
     Los cortes de la competencia se escalan por el cambio de reparto de la
     liga en esa franja (un cuartil de 21-24 multiplicado por cuánto creció
     la franja tardía en la liga); la franja media de un jugador no tenía
     corte y queda sin evaluar. La franja de cada tiro (los mapas por franja)
     no se puede derivar: llega con la próxima subida.
     ------------------------------------------------------------------ */
  const mitad = (x) => Math.round((Number(x) || 0) / 2);
  /* El segundo 7 es uno de los ocho segundos de 7-14. */
  const octavo = (x) => Math.round((Number(x) || 0) / 8);
  function franjas4a3(acc) {
    if (!es4(acc)) return acc;
    const [a, b, c, d] = acc.f;
    const m = c.map(mitad), o = b.map(octavo);
    return Object.assign({}, acc, { f: [a.map((x, i) => x + o[i]), b.map((x, i) => x - o[i] + m[i]), d.map((x, i) => x + (c[i] - m[i]))], convertido: true });
  }
  const fam4a3 = (v) => (Array.isArray(v) && v.length === 4 ? [v[0] + octavo(v[1]), v[1] - octavo(v[1]) + mitad(v[2]), v[3] + v[2] - mitad(v[2])] : v);
  const escalar = (c, k) => (c && isFinite(k) && k > 0 ? Object.assign({}, c, ['p25', 'p50', 'p75', 'p90'].reduce((o, q) => {
    o[q] = c[q] == null ? c[q] : Math.round(10 * c[q] * k) / 10; return o; }, {})) : null);
  function ligaReloj4a3(L) {
    if (!es4(L)) return L;
    const nuevo = franjas4a3(L);
    const part = (acc, tiros) => { const t = acc.f.map(x => x[0] + (tiros ? 0 : x[5])); const n = t.reduce((p, q) => p + q, 0); return t.map(x => (n ? 100 * x / n : null)); };
    const vF = part(L), nF = part(nuevo), vT = part(L, true), nT = part(nuevo, true);
    const c = L.cortes || {}, e = c.equipo || {}, j = c.jugador || {}, pa = c.partido || {};
    const fam = {};
    Object.keys(L.fam || {}).forEach((k) => { fam[k] = fam4a3(L.fam[k]); });
    return Object.assign(nuevo, {
      fam: fam,
      franjas: FRANJAS_RELOJ.map((x, i) => ({ id: ['temprana', 'media', 'tardia'][i], label: x })),
      cortes: {
        equipo: { temprana: escalar(e.temprana, nF[0] / vF[0]),
          media: e.medio ? escalar(e.medio, nF[1] / (vF[1] + vF[2])) : escalar(e.media, nF[1] / vF[1]),
          tardia: escalar(e.tardia, nF[2] / vF[3]) },
        jugador: { temprana: escalar(j.temprana, nT[0] / vT[0]), media: null, tardia: escalar(j.tardia, nT[2] / vT[3]) },
        partido: { temprana: escalar(pa.temprana, nF[0] / vF[0]), tardia: escalar(pa.tardia, nF[2] / vF[3]) },
      },
      aproximado: true,
    });
  }
  const cacheNormal = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /**
   * El paquete con el reloj en TRES franjas. Uno que ya las trae vuelve tal
   * cual; uno de cuatro se convierte (ver arriba). PURA e idempotente.
   */
  function normalizarReloj(paq) {
    if (!paq || typeof paq !== 'object' || !relojFormaVieja(paq)) return paq;
    if (cacheNormal && cacheNormal.has(paq)) return cacheNormal.get(paq);
    const out = Object.assign({}, paq);
    if (paq.reloj) {
      const r = paq.reloj, jug = {}, fam = {};
      Object.keys(r.jugadores || {}).forEach((k) => { jug[k] = franjas4a3(r.jugadores[k]); });
      Object.keys(r.fam || {}).forEach((k) => { fam[k] = fam4a3(r.fam[k]); });
      out.reloj = Object.assign({}, r, { favor: franjas4a3(r.favor), contra: franjas4a3(r.contra), jugadores: jug, fam: fam, convertido: true });
    }
    if (paq.liga && paq.liga.reloj) out.liga = Object.assign({}, paq.liga, { reloj: ligaReloj4a3(paq.liga.reloj) });
    if (Array.isArray(paq.partidosPbp)) {
      out.partidosPbp = paq.partidosPbp.map(x => (x && x.reloj && es4(x.reloj.favor)
        ? Object.assign({}, x, { reloj: Object.assign({}, x.reloj, { favor: franjas4a3(x.reloj.favor), contra: franjas4a3(x.reloj.contra), convertido: true }) }) : x));
    }
    if (cacheNormal) cacheNormal.set(paq, out);
    return out;
  }
  const notaConvertido = (paq) => (paq && paq.reloj && paq.reloj.convertido
    ? `<p class="text-[11px] text-yellow-400 mb-2 leading-snug" data-reloj-convertido="1">${esc(AVISO_CONVERTIDO)}</p>` : '');
  const relojTiros = (acc) => acc.f.reduce((a, c) => a + c[0], 0);
  const relojFinales = (acc) => acc.f.reduce((a, c) => a + c[0] + c[5], 0);
  const porc = (n, d) => (d > 0 ? 100 * n / d : null);
  /** Porción de los finales con reloj (tiros + pérdidas) en cada franja; con soloTiros, de los tiros. */
  function relojReparto(acc, soloTiros) {
    const n = soloTiros ? relojTiros(acc) : relojFinales(acc);
    return acc.f.map(c => porc(c[0] + (soloTiros ? 0 : c[5]), n));
  }
  /* VOLUMEN RELATIVO NO ES FRANJA DE MAYOR FRECUENCIA (2026-10-14). Una
     etiqueta dice que alguien está en el cuarto más alto de la competencia
     en una franja, y eso no quiere decir que sea donde más tira: casi todos
     tiran más en la franja media. Cuando la franja de MAYOR volumen es otra, el texto
     lo aclara. */
  const VENTANAS_RELOJ = ['la ventana temprana de 0 a 7 s', 'la ventana media de 8 a 17 s', 'el final del reloj, de 18 a 24 s'];
  function aclaraMayor(reparto, i, unidad) {
    let m = 0;
    reparto.forEach((v, k) => { if (v != null && (reparto[m] == null || v > reparto[m])) m = k; });
    if (m === i || reparto[m] == null) return '';
    return ', aunque el ' + num(reparto[m]) + ' % de sus ' + unidad + ' ocurre en ' + VENTANAS_RELOJ[m];
  }
  const corteValido = (c, minimo) => !!(c && c.n >= minimo && isFinite(c.p50) && isFinite(c.p75) && c.p50 !== null && c.p75 !== null);
  const tr3 = (c) => (Array.isArray(c) && c.length >= 3 ? c : [0, 0, 0]);

  /* LA METODOLOGÍA, EN UN SOLO LUGAR (2026-10-14). La leen las tres cards
     del reloj («Cómo se lee»), el Glosario del panel y el manual de
     etiquetado: con el criterio escrito en tres lados, uno queda viejo. */
  const RELOJ_MINIMOS = { finalesEquipo: 150, tirosJugador: 30, canastasFranja: 5 };
  /* LAS DOS FILAS FUERA DE FRANJA (opción elegida por el club, 2026-10-14).
     No son lo mismo y por eso no se llaman igual: tras un rebote ofensivo
     el equipo tiene una SEGUNDA OPORTUNIDAD de tiro; tras una falta
     recibida el reloj se REINICIA y la posesión sigue. Ninguna de las dos
     entra en una franja: corren con otro reloj. */
  const FUERA_DE_FRANJA = {
    ro: { label: '2da oportunidad · tras rebote ofensivo',
      glosa: 'Tiros que siguen a un rebote ofensivo propio. Corren con un reloj de 14 segundos: no entran en ninguna franja.' },
    fa: { label: 'Reinicio · tras falta recibida',
      glosa: 'Tiros que siguen a una falta recibida con la pelota. El reloj se reinicia (14 segundos, o lo que quedaba): no entran en ninguna franja.' },
  };
  /* Los arquetipos, en el orden del pedido. En ataque, el volumen es el
     cuarto más alto de la competencia en esa franja; `ef` es el signo del
     rendimiento desde el punto de vista del EQUIPO (en defensa, +1 =
     concede menos que la competencia). */
  const ARQUETIPOS_RELOJ = {
    /* Tres franjas (2026-10-18): el Plan A y el Plan B de antes (7-14 y
       15-20) son ahora una sola ventana, la del juego armado (8-17). */
    ofensivos: [
      { id: 'vertigo', k: 0, ef: +1, emoji: '🏎️', label: 'Vértigo en transición',
        texto: 'Ofensiva vertical de alto impacto: castiga en transición primaria, antes de que la defensa arme el balance. Su plan de juego prioriza un ritmo alto.' },
      { id: 'transicion-desordenada', k: 0, ef: -1, emoji: '🎢', label: 'Transición desordenada',
        texto: 'Confunde prisa con velocidad: empuja transiciones rápidas, pero fuerza tiros incómodos o pierde la pelota antes del segundo 7.' },
      { id: 'plan-a', k: 1, ef: +1, emoji: '♟️', label: 'Sistemático · eficacia en el juego armado',
        texto: 'Ejecuta bien el juego armado: la primera acción y las opciones del sistema le dan ventajas en media cancha.' },
      { id: 'plan-a-esteril', k: 1, ef: -1, emoji: '📉', label: 'Juego armado estéril',
        texto: 'Concentra el volumen en el ataque armado, pero el movimiento no rompe la primera línea defensiva: el sistema es previsible.' },
      { id: 'sangre-fria', k: 2, ef: +1, emoji: '🧊', label: 'Sangre fría al final del reloj',
        texto: 'Llega seguido al final del reloj y lo resuelve: cuando la jugada no dio una ventaja, igual encuentra un tiro que rinde.' },
      { id: 'soga', k: 2, ef: -1, emoji: '⏳', label: 'Soga al cuello · tiros forzados',
        texto: 'Ataque lento y congestionado: agota el reloj sin generar ventajas y termina con tiros exigidos sobre la bocina.' },
    ],
    defensivos: [
      { id: 'balance-vulnerable', ks: [0], ef: -1, emoji: '🚨', label: 'Balance defensivo vulnerable',
        texto: 'Grieta táctica: concede tiros cómodos en la transición primaria rival, por el retroceso o por la asignación de marcas.' },
      { id: 'vulnerable-plan-a', ks: [1], ef: -1, emoji: '🔓', label: 'Vulnerable ante el juego armado',
        texto: 'Le cuesta contener el ataque armado rival: sus ajustes contra el bloqueo directo o las cortinas indirectas ceden ventajas.' },
      { id: 'muralla', ks: [2], ef: +1, emoji: '🧱', label: 'Defensa de resistencia · muralla',
        texto: 'Desgasta al rival: sostiene las rotaciones, niega el pase extra y fuerza tiros incómodos al límite del reloj.' },
    ],
  };

  /* Las constantes del perfil por tramo (ver relojTramosJugador) van antes de
     la metodología, que las lee para escribir sus reglas. */
  const TRAMOS_JUGADOR = [
    { k: 0, id: 'temprana', ataque: 'Ataque Rápido', defensa: 'Transición Defensiva', uno: 'Finalizador 1x1', cinco: 'Generador 5x5', fuga: true },
    { k: 1, id: 'media', ataque: 'Set Ofensivo', defensa: 'Set Defensivo', uno: 'Definidor 1x1', cinco: 'Facilitador 5x5', fuga: true },
    { k: 2, id: 'tardia', ataque: 'Clutch', defensa: 'Clutch Defensivo', uno: 'Definidor 1x1', cinco: 'Generador 5x5', fuga: false },
  ];
  /* m: el corte de la competencia · i: posición en e[franja] (−1: las pérdidas, que viven en f[franja][5]) */
  const ACCIONES_TRAMO = [
    { m: 'ro', i: 1, fase: 'ataque', label: 'Reboteador Ofensivo', que: 'rebotes ofensivos' },
    { m: 'per', i: -1, fase: 'ataque', label: 'Fuga por Pérdida', que: 'pérdidas', soloConFuga: true },
    { m: 'rec', i: 3, fase: 'defensa', label: 'Recuperador', que: 'recuperos' },
    { m: 'tap', i: 4, fase: 'defensa', label: 'Taponador', que: 'tapones' },
    { m: 'rd', i: 2, fase: 'defensa', label: 'Reboteador Defensivo', que: 'rebotes defensivos' },
  ];
  const TRAMO_MIN = { tiros: 10, pj: 3, acciones: 5, jugadoresLiga: 20 };
  const METODOLOGIA_RELOJ = {
    franjas: [
      { label: '0-7 s', nombre: 'Temprana', lectura: 'Transición y primera ventaja: el tiro sale antes de que la defensa termine de armarse.' },
      { label: '8-17 s', nombre: 'Media', lectura: 'Juego armado: la primera acción de la jugada y las opciones del sistema, con la defensa ya ubicada.' },
      { label: '18-24 s', nombre: 'Tardía', lectura: 'Final del reloj: el tiro que queda cuando la jugada no dio una ventaja antes.' },
    ],
    familias: [
      { id: 'aro', zonas: 'Z1', donde: 'A menos de 2,35 m del aro.' },
      { id: 'corta', zonas: 'Z2 · Z3 · Z4', donde: 'Entre 2,35 y 4,8 m del aro.' },
      { id: 'mediaLateral', zonas: 'Z5 · Z6 · Z8 · Z9', donde: 'Desde 4,8 m hasta la línea de tres, por los costados y el fondo.' },
      { id: 'mediaFrontal', zonas: 'Z7', donde: 'Desde 4,8 m hasta la línea de tres, de frente al aro.' },
      { id: 'tripleEsquina', zonas: 'Z10 · Z14', donde: 'Detrás de la línea de tres, en las esquinas.' },
      { id: 'tripleLateral', zonas: 'Z11 · Z13', donde: 'Detrás de la línea de tres, a 45 grados.' },
      { id: 'tripleFrontal', zonas: 'Z12', donde: 'Detrás de la línea de tres, de frente al aro.' },
    ],
    criterios: [
      { id: 'liga', titulo: 'Las etiquetas salen de la propia liga',
        texto: 'No hay umbrales fijos: un equipo o un jugador recibe una etiqueta cuando su porción en esa franja está en el cuarto más alto de SU competencia. El mismo porcentaje puede marcar a alguien en una liga y a nadie en otra.' },
      { id: 'tiro', titulo: 'Se mide Pts/tiro y eFG%',
        texto: 'Los tiros libres no se cronometran —el play-by-play no permite ubicarlos en el reloj—, así que lo que se informa es puntos por tiro de campo, no puntos por jugada.' },
      { id: 'reinicio', titulo: '2da oportunidad y reinicio, en filas propias',
        texto: 'Dos filas van fuera de las franjas porque corren con otro reloj (14 segundos, o lo que quedaba). «2da oportunidad» son los tiros que siguen a un rebote ofensivo: un palmeo a los 2 segundos del rebote no es una transición. «Reinicio» son los que siguen a una falta recibida con la pelota.' },
      { id: 'derivado', titulo: 'El reloj es derivado',
        texto: 'Sale del reloj del período que carga el operador del partido. Se lee por franjas, no segundo a segundo: hasta 3 segundos de más entran en la franja tardía, y el tiro sin un inicio atribuible queda «sin reloj» y se cuenta a la vista.' },
      { id: 'asistencia', titulo: 'Asistido es solo la canasta',
        texto: 'El play-by-play no registra el pase de un tiro errado, así que la asistencia se mide sobre las canastas, contra la tasa de la competencia en esa franja.' },
      { id: 'rinde', titulo: 'Cuándo una franja rinde distinto',
        texto: 'Los puntos por tiro se ajustan por muestra (con 20 tiros de la competencia) y cuentan como desvío desde 0,06 con 20 tiros o más. La 2da oportunidad y el reinicio piden más para una lectura especial: más de 30 tiros y 0,08 de desvío. Un equipo puede calzar en más de un arquetipo.' },
      { id: 'jugador', titulo: 'La card Tiro de cada jugador',
        texto: 'Cada jugador tiene su volumen por franja (qué parte de sus tiros sale en 0-7, 8-17 y 18-24 s, con C/I, puntos por tiro contra la liga, canastas asistidas y pérdidas) y el mapa completo de cada franja. Sus etiquetas de reloj salen de esos mismos números: el cuarto más alto de su competencia en la franja, y si sus canastas ahí llegan con asistencia o las crea él.' },
      { id: 'convertido', titulo: 'Paquetes de cuatro franjas',
        texto: 'Los partidos cargados antes del cambio (0-6 · 7-14 · 15-20 · 21-24 s) se convierten al leerlos: el segundo 7 (un octavo de 7-14) pasa a 0-7 y 15-20 se reparte mitad y mitad. Es una aproximación —error medio de 0,5 a 1,6 puntos de reparto por franja, medido— y se avisa con ≈; el mapa por franja necesita la próxima subida de los paquetes.' },
      { id: 'tramos', titulo: 'El perfil táctico por tramo del jugador',
        texto: 'Cada jugador recibe etiquetas por tramo del reloj —Ataque Rápido (0-7 s), Set Ofensivo (8-17 s) y Clutch (18-24 s, el final del reloj de posesión, no del partido), y sus pares defensivos con el reloj del rival—. Los cortes (P25, P50, P75, P90, mínimo y máximo de puntos por tiro, % de canastas asistidas, % de sus tiros y acciones por partido) salen SOLO de los jugadores de esa competencia. 1x1 si finaliza más de lo que asiste, 5x5 si asiste más. Hacen falta 5 acciones en la franja y 3 partidos. El color de una etiqueta de ataque es su puntos por tiro en la franja: verde por encima del P75, amarillo entre P25 y P75, rojo por debajo del P25. Con menos de 20 jugadores con muestra en la competencia, todas llevan ~.' },
      { id: 'muestra', titulo: 'Sin muestra no hay etiqueta',
        texto: 'Hacen falta ' + RELOJ_MINIMOS.finalesEquipo + ' finales con reloj para un equipo, ' + RELOJ_MINIMOS.tirosJugador + ' tiros con reloj para un jugador y '
          + RELOJ_MINIMOS.canastasFranja + ' canastas en la franja para decir si se las crean. Con menos, se muestra el reparto con ~ y sin etiqueta.' },
    ],
    equipo: [
      { label: 'Ataca temprano', regla: 'Su porción de finales en 0-7 s está en el cuarto más alto de la competencia.' },
      { label: 'Ofensiva armada', regla: 'Su porción de finales en 8-17 s está en el cuarto más alto, y la de 18-24 s por debajo de la mediana.' },
      { label: 'Llega tarde al tiro', regla: 'Su porción de finales en 18-24 s está en el cuarto más alto de la competencia.' },
      { label: 'Reparto de liga', regla: 'Ninguna franja lo separa del resto.' },
    ],
    jugador: [
      { label: 'Finalizador temprano', regla: 'Tira temprano (cuarto más alto) y sus canastas ahí llegan con asistencia.' },
      { label: 'Creador de transición', regla: 'Tira temprano y sus canastas ahí son creadas por él.' },
      { label: 'Ejecutor del juego armado', regla: 'Tira mucho entre los 8 y los 17 s (cuarto más alto) y sus canastas ahí llegan con asistencia: el sistema lo busca.' },
      { label: 'Creador en el juego armado', regla: 'Tira mucho entre los 8 y los 17 s y sus canastas ahí son creadas por él: el sistema termina en sus manos.' },
      { label: 'Válvula de escape', regla: 'Tira con el reloj encima y sus canastas ahí llegan con asistencia.' },
      { label: 'Resuelve con el reloj encima', regla: 'Tira con el reloj encima y sus canastas ahí son creadas por él.' },
      { label: 'Tira temprano en el reloj', regla: 'Tira temprano, con menos de ' + RELOJ_MINIMOS.canastasFranja + ' canastas ahí: no se decide quién las crea.' },
      { label: 'Tira en el juego armado', regla: 'Tira mucho entre los 8 y los 17 s, con menos de ' + RELOJ_MINIMOS.canastasFranja + ' canastas ahí: no se decide quién las crea.' },
      { label: 'Tira con el reloj encima', regla: 'Tira tarde, con menos de ' + RELOJ_MINIMOS.canastasFranja + ' canastas ahí: no se decide quién las crea.' },
    ],
    /* Los arquetipos del perfil de ritmo (punto 119): la regla sale de la
       MISMA tabla que los decide, así el texto no puede divergir. */
    arquetipos: ARQUETIPOS_RELOJ.ofensivos.map(a => ({ label: a.label, lado: 'ataque',
      regla: 'Su porción de finales en ' + FRANJAS_RELOJ[a.k] + ' está en el cuarto más alto de la competencia y rinde por '
        + (a.ef > 0 ? 'encima' : 'debajo') + ' de ella. ' + a.texto }))
      .concat(ARQUETIPOS_RELOJ.defensivos.map(a => ({ label: a.label, lado: 'defensa',
        regla: 'En ' + a.ks.map(k => FRANJAS_RELOJ[k]).join(' y en ') + ' le sacan ' + (a.ef > 0 ? 'menos' : 'más')
          + ' por tiro que a la competencia. ' + a.texto }))),
    /* El perfil táctico por tramo (2026-10-19): la regla sale de las MISMAS
       tablas que deciden la etiqueta. */
    tramos: TRAMOS_JUGADOR.map(t => ({ franja: FRANJAS_RELOJ[t.k], ataque: t.ataque, defensa: t.defensa,
      etiquetas: [
        { label: t.ataque + ' · ' + t.uno, regla: 'Su producción por partido en ' + FRANJAS_RELOJ[t.k] + ' (canastas propias + asistencias) está en el cuarto más alto de la competencia (P75) y finaliza más de lo que asiste.' },
        { label: t.ataque + ' · ' + t.cinco, regla: 'La misma producción en el cuarto más alto, pero asiste más de lo que finaliza.' },
      ].concat(ACCIONES_TRAMO.filter(a => !a.soloConFuga || t.fuga).map(a => ({
        label: (a.fase === 'ataque' ? t.ataque : t.defensa) + ' · ' + a.label,
        regla: 'Sus ' + a.que + ' por partido en ' + FRANJAS_RELOJ[t.k] + (a.fase === 'defensa' ? ' (con el reloj del rival)' : '') + ' están en el 10 % más alto de la competencia (P90).' }))) })),
    alerta: 'El aviso de «reloj tardío alto» de un partido dice que ese equipo terminó más posesiones después del segundo 17 que 9 de cada 10 partidos de la competencia (y solo con 30 finales con reloj o más). Describe, no juzga: puede venir de un ataque trabado o de una buena defensa rival, y el dato no los separa.',
    neutral: 'Ninguna franja es buena o mala por sí sola, y los rasgos no son excluyentes: describen cómo juega un equipo, no cuánto vale.',
  };
  const familiaLabel = (id) => { const f = FAMILIAS.filter(x => x.id === id)[0]; return f ? f.label : id; };

  /** La metodología completa, para el Glosario. PURA. */
  function relojMetodologiaHtml() {
    const M = METODOLOGIA_RELOJ;
    const li = (b, t) => `<li class="text-xs text-ink leading-snug mb-1"><b class="text-white">${esc(b)}</b> · ${esc(t)}</li>`;
    const h = (t) => `<h4 class="text-[11px] uppercase tracking-wider text-muted mt-3 mb-1">${t}</h4>`;
    return `<div data-reloj-metodologia="1">
      ${h('Las tres franjas del reloj')}<ul>${M.franjas.map(f => li(f.label + ' · ' + f.nombre, f.lectura)).join('')}</ul>
      ${h('Cómo se mide')}<ul>${M.criterios.map(c => li(c.titulo, c.texto)).join('')}</ul>
      ${h('Las siete familias de zona')}<ul>${M.familias.map(f => li(familiaLabel(f.id) + ' (' + f.zonas + ')', f.donde)).join('')}</ul>
      ${h('Etiquetas de equipo')}<ul>${M.equipo.map(e => li(e.label, e.regla)).join('')}</ul>
      ${h('Perfil de ritmo y ejecución · arquetipos')}<ul>${M.arquetipos.map(e => li(e.label + ' (' + e.lado + ')', e.regla)).join('')}</ul>
      ${h('Etiquetas de jugador')}<ul>${M.jugador.map(e => li(e.label, e.regla)).join('')}</ul>
      ${h('Perfil táctico por tramo del jugador')}<ul>${M.tramos.map(t => t.etiquetas.map(e => li(e.label, e.regla)).join('')).join('')}</ul>
      ${h('El aviso de reloj tardío')}<p class="text-xs text-ink leading-snug">${esc(M.alerta)}</p>
      <p class="text-xs text-muted leading-snug mt-2">${esc(M.neutral)}</p>
    </div>`;
  }

  /** «Cómo se lee», al pie de cada card del reloj: los criterios, plegados. No se imprime. PURA. */
  function relojAyuda(L) {
    const M = METODOLOGIA_RELOJ;
    const c = L && L.cortes && L.cortes.equipo;
    const cortes = c && corteValido(c.temprana, MIN_EQUIPOS_RELOJ) && corteValido(c.tardia, MIN_EQUIPOS_RELOJ)
      ? ' En esta competencia el cuarto más alto arranca en ' + num(c.temprana.p75) + ' % de finales tempranos y en ' + num(c.tardia.p75) + ' % de tardíos.' : '';
    return `<details class="pbp-detalle pbp-sub mt-2 no-imprimir" data-reloj-ayuda="1">
      <summary class="pbp-resumen text-[11px] uppercase tracking-wider text-muted cursor-pointer select-none">Cómo se lee · criterios del reloj</summary>
      <ul class="mt-1">${M.criterios.map(x => `<li class="text-[11px] text-ink leading-snug mb-1"><b>${esc(x.titulo)}</b> · ${esc(x.texto)}${x.id === 'liga' ? esc(cortes) : ''}</li>`).join('')}</ul>
      <p class="text-[11px] text-muted leading-snug">${esc(M.neutral)} La definición completa está en el Glosario.</p>
    </details>`;
  }

  /** La tabla por franja de un acumulado, contra la competencia (entre paréntesis). */
  function relojTabla(acc, liga, opciones) {
    const o = opciones || {};
    const rep = relojReparto(acc, o.soloTiros), repL = liga ? relojReparto(liga, o.soloTiros) : null;
    const fila = (c, i) => {
      const ppt = c[0] ? c[2] / c[0] : null;
      const l = liga && liga.f[i][0] ? liga.f[i][2] / liga.f[i][0] : null;
      const tono = ppt != null && l != null && c[0] >= MIN_TIROS_TINTE ? tonoMM(Math.round((ppt - l) * 100)) : '';
      return `<tr>
        <td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap">${FRANJAS_RELOJ[i]}</td>
        <td class="${TD}">${rep[i] == null ? '—' : num(rep[i]) + ' %'}${repL && repL[i] != null ? ` <span class="dato-sec">(${num(repL[i])})</span>` : ''}</td>
        <td class="${TD}">${c[1]}/${c[0]}</td>
        <td class="${TD} ${tono}">${num(ppt, 2)}${l != null ? ` <span class="dato-sec">(${num(l, 2)})</span>` : ''}</td>
        <td class="${TD}">${c[0] ? num(50 * c[2] / c[0]) + ' %' : '—'}</td>
        <td class="${TD}">${c[0] ? num(100 * c[3] / c[0]) + ' %' : '—'}</td>
        <td class="${TD}">${c[1] ? c[4] + '/' + c[1] : '—'}</td>
        <td class="${TD}">${c[5]}</td>
      </tr>`;
    };
    const aparte = (rotulo, glosa, c, cl) => {
      const x = tr3(c), y = cl ? tr3(cl) : null;
      if (!x[0]) return '';
      return `<tr class="fila-tenue">
        <td class="px-2 py-1 text-left text-xs whitespace-nowrap" title="${esc(glosa)}">${rotulo}</td><td class="${TD}">—</td>
        <td class="${TD}">${x[1]}/${x[0]}</td>
        <td class="${TD}">${num(x[2] / x[0], 2)}${y && y[0] ? ` <span class="dato-sec">(${num(y[2] / y[0], 2)})</span>` : ''}</td>
        <td class="${TD}">${num(50 * x[2] / x[0])} %</td><td class="${TD}">—</td><td class="${TD}">—</td><td class="${TD}">—</td>
      </tr>`;
    };
    const th = (t, glosa) => `<th class="${TH}"${glosa ? ` data-glosa="${esc(glosa)}"` : ''}>${t}</th>`;
    return `<div class="scrollbox"><table class="w-full" style="min-width:34rem">
      <thead><tr>
        <th class="${TH} text-left" data-glosa="Segundo de la posesión en que sale el tiro o se pierde la pelota. Derivado del reloj del período: se lee por franjas. La 2da oportunidad (tras rebote ofensivo) y el reinicio (tras falta recibida) van en filas aparte.">Reloj</th>
        ${th(o.soloTiros ? '% tiros' : '% finales', o.soloTiros
          ? 'Qué parte de sus tiros de campo con reloj sale en esta franja. Entre paréntesis, la competencia.'
          : 'Qué parte de sus finales de posesión con reloj (tiros de campo y pérdidas) cae en esta franja. Entre paréntesis, la competencia.')}
        ${th('C/I', 'Tiros de campo convertidos / intentados en la franja.')}
        ${th('Pts/tiro', 'Puntos por tiro de campo. No cuenta los libres: no es puntos por jugada. Entre paréntesis, la competencia en esa franja.')}
        ${th('eFG%', 'Acierto de campo con el triple valiendo uno y medio.')}
        ${th('% T3', 'Qué parte de los tiros de la franja son triples.')}
        ${th('Asist.', 'Canastas con asistencia / canastas. El play-by-play no registra el pase de un tiro errado.')}
        ${th('PP', 'Pérdidas en la franja.')}
      </tr></thead>
      <tbody>${acc.f.map(fila).join('')}
        ${aparte(FUERA_DE_FRANJA.ro.label, FUERA_DE_FRANJA.ro.glosa, acc.ro, liga && liga.ro)}${aparte(FUERA_DE_FRANJA.fa.label, FUERA_DE_FRANJA.fa.glosa, acc.fa, liga && liga.fa)}</tbody>
    </table></div>
    ${acc.sr ? `<p class="text-[10px] dato-sec mt-1">${acc.sr} tiro${acc.sr === 1 ? '' : 's'} sin reloj atribuible (sin rebote cargado, o a más de ${24 + ((liga && liga.tolerancia) || 3)} s del inicio): no entra${acc.sr === 1 ? '' : 'n'} en ninguna franja.</p>` : ''}`;
  }

  /**
   * La identidad de un equipo según su reloj. PURA.
   * Devuelve null sin datos, o { finales, reparto, muestra, comparable, rasgos }.
   * Los rasgos NO son excluyentes, y sin muestra o sin equipos contra los que comparar no hay ninguno.
   */
  function relojIdentidad(paq) {
    paq = normalizarReloj(paq);
    const r = paq && paq.reloj, L = relojLiga(paq);
    if (!r || !relojValido(r.favor)) return null;
    const rep = relojReparto(r.favor), n = relojFinales(r.favor);
    const minimo = (L && L.minimos && L.minimos.finalesEquipo) || RELOJ_MINIMOS.finalesEquipo;
    const out = { finales: n, reparto: rep, muestra: n >= minimo, minimo, comparable: false, rasgos: [] };
    const c = L && L.cortes && L.cortes.equipo;
    if (!c || !corteValido(c.temprana, MIN_EQUIPOS_RELOJ) || !corteValido(c.tardia, MIN_EQUIPOS_RELOJ) || !corteValido(c.media, MIN_EQUIPOS_RELOJ)) return out;
    out.comparable = true;
    if (!out.muestra) return out;
    const cuarto = (corte) => 'el cuarto más alto de la competencia arranca en ' + num(corte.p75) + ' %';
    if (rep[0] >= c.temprana.p75) {
      out.rasgos.push({ id: 'temprana', label: 'Ataca temprano',
        detalle: num(rep[0]) + ' % de sus finales en los primeros 7 segundos (' + cuarto(c.temprana) + ')' + aclaraMayor(rep, 0, 'finales') + '.' });
    }
    if (rep[1] >= c.media.p75 && rep[2] < c.tardia.p50) {
      out.rasgos.push({ id: 'armada', label: 'Ofensiva armada',
        detalle: num(rep[1]) + ' % de sus finales entre los 8 y los 17 segundos (' + cuarto(c.media) + ') y pocos con el reloj encima.' });
    }
    if (rep[2] >= c.tardia.p75) {
      out.rasgos.push({ id: 'tardia', label: 'Llega tarde al tiro',
        detalle: num(rep[2]) + ' % de sus finales después del segundo 17 (' + cuarto(c.tardia) + ')' + aclaraMayor(rep, 2, 'finales') + '.' });
    }
    return out;
  }

  /**
   * El perfil de un jugador según cuándo tira y si se lo crean. PURA.
   * Temprano + asistido = finalizador; temprano + creado = creador de transición;
   * tardío + asistido = válvula de escape; tardío + creado = resuelve con el reloj encima.
   */
  function relojPerfilJugador(paq, id) {
    paq = normalizarReloj(paq);
    const r = paq && paq.reloj, L = relojLiga(paq);
    const acc = r && r.jugadores && r.jugadores[id];
    if (!relojValido(acc)) return null;
    const tiros = relojTiros(acc);
    const minimo = (L && L.minimos && L.minimos.tirosJugador) || RELOJ_MINIMOS.tirosJugador;
    const minCanastas = (L && L.minimos && L.minimos.canastasFranja) || RELOJ_MINIMOS.canastasFranja;
    const out = { tiros, reparto: relojReparto(acc, true), muestra: tiros >= minimo, minimo, comparable: false, rasgos: [] };
    const c = L && L.cortes && L.cortes.jugador;
    if (!c || !corteValido(c.temprana, MIN_JUGADORES_RELOJ) || !corteValido(c.tardia, MIN_JUGADORES_RELOJ)) return out;
    out.comparable = true;
    if (!out.muestra) return out;
    const lado = (i, corte, t) => {
      if (!corte) return;
      if (!(out.reparto[i] >= corte.p75)) return;
      const f = acc.f[i], lf = L.f[i];
      const tasaLiga = lf[1] ? lf[4] / lf[1] : null;
      const repL = relojReparto(L, true);
      const base = 'Destaca por su alto volumen de tiro ' + t.volumen + ' en la competencia (' + num(out.reparto[i]) + ' % de sus tiros '
        + t.donde + ' contra ' + num(repL[i]) + ' % de la competencia; el cuarto más alto arranca en ' + num(corte.p75) + ' %)'
        + aclaraMayor(out.reparto, i, 'tiros');
      if (f[1] < minCanastas || tasaLiga == null) {
        out.rasgos.push({ id: t.id, label: t.neutro, detalle: base + '. Con ' + f[1] + ' canasta' + (f[1] === 1 ? '' : 's') + ' ahí todavía no se lee si se las crean.' });
        return;
      }
      const asistido = f[4] / f[1] >= tasaLiga;
      out.rasgos.push({ id: t.id + (asistido ? '-asistido' : '-creado'), label: asistido ? t.asistido : t.creado,
        detalle: base + ', y ' + f[4] + ' de sus ' + f[1] + ' canastas ahí llegaron con asistencia (la competencia: ' + num(100 * tasaLiga, 0) + ' %).' });
    };
    lado(0, c.temprana, { id: 'temprana', volumen: 'temprano', donde: 'en los primeros 7 segundos', neutro: 'Tira temprano en el reloj',
      asistido: 'Finalizador temprano', creado: 'Creador de transición' });
    /* LA FRANJA MEDIA (2026-10-18): el juego armado. Solo con su corte: un
       paquete convertido de las cuatro franjas no lo trae y no se evalúa. */
    lado(1, corteValido(c.media, MIN_JUGADORES_RELOJ) ? c.media : null, { id: 'media', volumen: 'en el juego armado', donde: 'entre los 8 y los 17 segundos',
      neutro: 'Tira en el juego armado', asistido: 'Ejecutor del juego armado', creado: 'Creador en el juego armado' });
    lado(2, c.tardia, { id: 'tardia', volumen: 'con el reloj encima', donde: 'después del segundo 17', neutro: 'Tira con el reloj encima',
      asistido: 'Válvula de escape', creado: 'Resuelve con el reloj encima' });
    return out;
  }

  /* ===================================================================
     EL PERFIL TÁCTICO POR TRAMO DEL RELOJ (2026-10-19)

     Cada jugador, en cada franja del reloj de posesión, contra los cortes
     de SU competencia (liga.reloj.cortes.tramos: P25, P50, P75, P90, mín y
     máx; la ingesta los calcula sobre los jugadores de ESA competencia).

       ATAQUE  rol 1x1 o 5x5: su producción por partido en la franja
               (canastas + asistencias) está en el cuarto más alto; 1x1 si
               finaliza más de lo que asiste, 5x5 si asiste más. Reboteador
               ofensivo y fuga por pérdida: el 10 % más alto por partido.
       DEFENSA recuperador, taponador y reboteador defensivo: el 10 % más
               alto por partido, con el reloj del RIVAL.

     Toda etiqueta pide 5 acciones en la franja y 3 partidos: dos jugadas
     sueltas no son un rasgo. El color de una etiqueta de ataque es su
     puntos por tiro en la franja contra la competencia (verde por encima
     del P75, rojo por debajo del P25, amarillo en el medio; sin 10 tiros
     ahí, neutro). Con menos de 20 jugadores con muestra en la competencia,
     todas salen con ~. «Clutch» es el final del RELOJ (18-24 s), no el
     final del partido.
     =================================================================== */
  const corteTramo = (c) => !!(c && c.n > 0 && isFinite(c.p25) && isFinite(c.p75) && isFinite(c.p90));

  /** El semáforo de un puntos por tiro contra los cortes de la franja. */
  function tonoTramo(pps, tiros, corte) {
    if (pps == null || !(tiros >= TRAMO_MIN.tiros) || !corteTramo(corte) || corte.n < TRAMO_MIN.jugadoresLiga) return 'neutro';
    return pps > corte.p75 ? 'verde' : pps < corte.p25 ? 'rojo' : 'amarillo';
  }
  /** En qué percentil cae un valor dentro de los cortes publicados (aprox. por tramos). */
  function percentilTramo(v, c) {
    if (v == null || !corteTramo(c)) return null;
    if (v <= c.p25) return 25; if (v <= c.p50) return 50; if (v <= c.p75) return 75; if (v <= c.p90) return 90; return 100;
  }

  /**
   * El perfil táctico por tramo de un jugador. PURA.
   * @returns {{disponible, motivo, chica, pj, filas, etiquetas}}
   */
  function relojTramosJugador(paq, id) {
    paq = normalizarReloj(paq);
    const acc = paq && paq.reloj && paq.reloj.jugadores && paq.reloj.jugadores[id];
    const L = relojLiga(paq);
    const tr = L && L.cortes && L.cortes.tramos;
    if (!acc || !relojValido(acc)) return { disponible: false, motivo: 'sin reloj del jugador', filas: [], etiquetas: [] };
    if (!tr || !Array.isArray(acc.e) || paq.reloj.convertido) {
      return { disponible: false, motivo: 'El perfil por tramo necesita las acciones por franja (asistencias, rebotes, recuperos y tapones), que llegan con la próxima subida de los paquetes.', filas: [], etiquetas: [] };
    }
    const min = Object.assign({}, TRAMO_MIN, (L.minimos && { tiros: L.minimos.tirosTramo || TRAMO_MIN.tiros, pj: L.minimos.pjTramo || TRAMO_MIN.pj, acciones: L.minimos.accionesTramo || TRAMO_MIN.acciones }) || {});
    const pj = acc.pj || 0;
    const chica = TRAMOS_JUGADOR.some(t => !(tr[t.id] && tr[t.id].pps && tr[t.id].pps.n >= TRAMO_MIN.jugadoresLiga));
    const tiros = relojTiros(acc);
    const filas = TRAMOS_JUGADOR.map((t) => {
      const c = acc.f[t.k], e = acc.e[t.k] || [0, 0, 0, 0, 0], ct = tr[t.id] || {};
      const pps = c[0] ? c[2] / c[0] : null;
      return { k: t.k, id: t.id, tiros: c[0], conv: c[1], pts: c[2], pps, ppsLiga: ct.pps ? ct.pps.p50 : null,
        percentil: c[0] >= min.tiros ? percentilTramo(pps, ct.pps) : null,
        parte: tiros ? 100 * c[0] / tiros : null, asistidas: c[4], astLiga: ct.ast ? ct.ast.p50 : null,
        asistencias: e[0], ro: e[1], rd: e[2], rec: e[3], tap: e[4], per: c[5],
        tono: tonoTramo(pps, c[0], ct.pps) };
    });
    const etiquetas = [];
    if (pj >= min.pj) {
      TRAMOS_JUGADOR.forEach((t) => {
        const f = filas[t.k], ct = tr[t.id] || {};
        const prod = f.conv + f.asistencias;
        if (corteTramo(ct.prod) && prod >= min.acciones && prod / pj >= ct.prod.p75 && f.conv !== f.asistencias) {
          const uno = f.conv > f.asistencias;
          etiquetas.push({ id: t.id + (uno ? '-1x1' : '-5x5'), fase: 'ataque', k: t.k, label: t.ataque + ' · ' + (uno ? t.uno : t.cinco), tono: f.tono,
            detalle: num(prod / pj, 2) + ' canastas más asistencias por partido en ' + FRANJAS_RELOJ[t.k] + ' (el cuarto más alto de la competencia arranca en ' + num(ct.prod.p75, 2) + '): '
              + f.conv + ' canastas propias contra ' + f.asistencias + ' asistencias, ' + (uno ? 'finaliza más de lo que asiste.' : 'asiste más de lo que finaliza.')
              + (f.pps != null && f.tiros >= min.tiros ? ' Rinde ' + num(f.pps, 2) + ' por tiro (la competencia: ' + num(f.ppsLiga, 2) + ').' : '') });
        }
        ACCIONES_TRAMO.forEach((a) => {
          if (a.soloConFuga && !t.fuga) return;
          const n = a.i === -1 ? f.per : (acc.e[t.k] || [])[a.i] || 0;
          const corte = ct[a.m];
          if (!corteTramo(corte) || n < min.acciones || !(n / pj > 0) || n / pj < corte.p90) return;
          etiquetas.push({ id: t.id + '-' + a.m, fase: a.fase, k: t.k, label: (a.fase === 'ataque' ? t.ataque : t.defensa) + ' · ' + a.label,
            tono: a.fase === 'ataque' ? f.tono : 'neutro',
            detalle: num(n / pj, 2) + ' ' + a.que + ' por partido en ' + FRANJAS_RELOJ[t.k] + (a.fase === 'defensa' ? ' del reloj del rival' : '')
              + ' (' + n + ' en ' + pj + ' partidos): el 10 % más alto de la competencia arranca en ' + num(corte.p90, 2) + '.' });
        });
      });
    }
    etiquetas.forEach((x) => { x.chica = chica; });
    return { disponible: true, motivo: null, chica, pj, filas, etiquetas, minimos: min };
  }

  const TONO_TRAMO_TITULO = { verde: 'Rinde por encima del P75 de la competencia en la franja', amarillo: 'Rinde entre el P25 y el P75 de la competencia',
    rojo: 'Rinde por debajo del P25 de la competencia', neutro: 'Sin semáforo: sin 10 tiros en la franja, o una etiqueta de defensa' };
  /** Las etiquetas por tramo como chips con semáforo. PURA. */
  function relojTramosChips(etiquetas) {
    return (etiquetas || []).map(x => `<span class="tramo-chip tramo-${x.tono} inline-flex items-center text-[11px] px-2 py-0.5 rounded-full border mr-1.5 mb-1.5"
      data-tramo-etiqueta="${esc(x.id)}" title="${esc(x.detalle + ' ' + TONO_TRAMO_TITULO[x.tono] + '.' + (x.chica ? ' ~ La competencia todavía tiene poca muestra: el corte se va a mover.' : ''))}">${x.chica ? '~ ' : ''}${esc(x.label)}</span>`).join('');
  }

  /** La card «Perfil táctico por tramo» de la pestaña Tiro. Sin datos devuelve ''. PURA. */
  function relojTramosHtml(paq, id) {
    try {
      const r = relojTramosJugador(paq, id);
      if (!r.filas.length && !r.motivo) return '';
      if (!r.disponible) {
        return r.motivo && r.motivo.indexOf('próxima subida') !== -1
          ? `<div class="mt-3" data-subcard="mapa.reloj-tramos">${subtitulo('Perfil táctico por tramo del reloj')}<p class="text-[11px] text-muted">${esc(r.motivo)}</p></div>` : '';
      }
      const grupo = (fase, titulo) => {
        const xs = r.etiquetas.filter(x => x.fase === fase);
        return xs.length ? `<p class="text-[10px] uppercase tracking-wider text-muted mt-1 mb-1">${titulo}</p><div>${relojTramosChips(xs)}</div>` : '';
      };
      const cab = r.etiquetas.length ? grupo('ataque', 'Ataque') + grupo('defensa', 'Defensa')
        : r.pj < r.minimos.pj ? `<p class="text-[11px] text-yellow-400 mb-2">~ Muestra chica: ${r.pj} partido${r.pj === 1 ? '' : 's'} con acciones cronometradas (hacen falta ${r.minimos.pj}).</p>`
        : '<p class="text-[11px] text-ink mb-2">Ninguna franja lo separa del resto de la competencia: reparte su juego como la mayoría.</p>';
      const fila = (f) => `<tr>
          <td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap">${FRANJAS_RELOJ[f.k]} <span class="dato-sec">${esc(TRAMOS_JUGADOR[f.k].ataque)}</span></td>
          <td class="${TD}">${f.parte == null ? '—' : num(f.parte, 0) + ' %'}</td>
          <td class="${TD}">${f.conv}/${f.tiros}</td>
          <td class="${TD}"><span class="tramo-texto tramo-${f.tono}">${num(f.pps, 2)}</span>${f.ppsLiga != null ? ` <span class="dato-sec">(${num(f.ppsLiga, 2)})</span>` : ''}${f.percentil ? ` <span class="dato-sec">≤P${f.percentil === 100 ? '100' : f.percentil}</span>` : ''}</td>
          <td class="${TD}">${f.conv ? num(100 * f.asistidas / f.conv, 0) + ' %' : '—'}${f.astLiga != null ? ` <span class="dato-sec">(${num(f.astLiga, 0)})</span>` : ''}</td>
          <td class="${TD}">${f.conv} · ${f.asistencias}</td>
          <td class="${TD}">${f.ro}</td><td class="${TD}">${f.per}</td>
          <td class="${TD}">${f.rec}</td><td class="${TD}">${f.tap}</td><td class="${TD}">${f.rd}</td>
        </tr>`;
      return `<div class="pbp-reloj-pieza mt-4" data-reloj-tramos="1" data-subcard="mapa.reloj-tramos">
        ${subtitulo('Perfil táctico por tramo del reloj · 1x1 o 5x5')}
        ${r.chica ? '<p class="text-[11px] text-yellow-400 mb-1">~ La competencia todavía tiene poca muestra: los cortes salen de sus propios percentiles y se van a mover.</p>' : ''}
        ${cab}
        <div class="scrollbox mt-2"><table class="w-full"><thead><tr>
          <th class="${TH} text-left">Tramo</th>
          <th class="${TH}" data-glosa="Qué parte de sus tiros de campo con reloj sale en la franja.">% tiros</th>
          <th class="${TH}">C/I</th>
          <th class="${TH}" data-glosa="Puntos por tiro de campo en la franja, con el semáforo contra la competencia; entre paréntesis la mediana de los jugadores de la competencia.">Pts/tiro</th>
          <th class="${TH}" data-glosa="Qué parte de sus canastas en la franja llegó con asistencia; entre paréntesis la mediana de la competencia.">Asistidas</th>
          <th class="${TH}" data-glosa="Canastas propias · asistencias que dio, en la franja: 1x1 si finaliza más, 5x5 si asiste más.">Can. · Ast.</th>
          <th class="${TH}" data-glosa="Rebotes ofensivos tras un tiro errado de su equipo en la franja.">RO</th>
          <th class="${TH}" data-glosa="Pérdidas en la franja.">PP</th>
          <th class="${TH}" data-glosa="Recuperos sobre posesiones del rival en la franja (el reloj del rival).">Rec.</th>
          <th class="${TH}" data-glosa="Tapones sobre tiros del rival en la franja (el reloj del rival).">Tap.</th>
          <th class="${TH}" data-glosa="Rebotes defensivos sobre tiros errados del rival en la franja (el reloj del rival).">RD</th>
        </tr></thead><tbody>${r.filas.map(fila).join('')}</tbody></table></div>
        <p class="text-[10px] dato-sec mt-1 leading-snug">${esc(NOTA_TRAMOS)} Totales en ${r.pj} partido${r.pj === 1 ? '' : 's'} con acciones cronometradas.</p>
      </div>`;
    } catch (e) { return ''; }
  }
  const NOTA_TRAMOS = 'Las etiquetas salen de los cortes de ESTA competencia (P75 para el rol, P90 para rebotes, pérdidas, recuperos y tapones, por partido), con 5 acciones y 3 partidos como mínimo. Verde: por encima del P75 en puntos por tiro; amarillo: entre P25 y P75; rojo: por debajo del P25. «Clutch» es el final del reloj de posesión (18-24 s), no el final del partido.';

  /** Las etiquetas por tramo para el bloque ADN de la ficha. '' sin etiquetas. PURA. */
  function relojTramosAdn(paq, nombre) {
    try {
      paq = normalizarReloj(paq);
      const id = Object.keys((paq && paq.jugadores) || {}).find(k => norm(paq.jugadores[k].n) === norm(nombre));
      if (!id) return '';
      const r = relojTramosJugador(paq, String(id));
      if (!r.disponible || !r.etiquetas.length) return '';
      const at = r.etiquetas.filter(x => x.fase === 'ataque'), de = r.etiquetas.filter(x => x.fase === 'defensa');
      return `<div data-reloj-tramos-adn="1">
        <p class="text-[10px] uppercase tracking-wider text-muted font-display mt-3 mb-1.5">Función por tramo del reloj · play-by-play</p>
        ${at.length ? `<div>${relojTramosChips(at)}</div>` : ''}${de.length ? `<div>${relojTramosChips(de)}</div>` : ''}
      </div>`;
    } catch (e) { return ''; }
  }
  /** El lugar de las etiquetas por tramo en el ADN del jugador. */
  function espacioTramos(nombre, equipo) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-tramos="${esc(nombre)}"></div>`;
  }

  const relojChips = (rasgos) => rasgos.map(x => `<span class="inline-block text-[11px] px-2 py-0.5 rounded border border-current/40 text-accent mr-1 mb-1" title="${esc(x.detalle)}">${esc(x.label)}</span>`).join('');
  const relojDetalles = (rasgos) => (rasgos.length ? `<ul class="mb-2">${rasgos.map(x => `<li class="text-[11px] text-ink leading-snug"><b>${esc(x.label)}</b> · ${esc(x.detalle)}</li>`).join('')}</ul>` : '');
  const NOTA_RELOJ = 'El reloj de posesión se deriva del reloj del período que carga el operador del partido: sirve por franjas, no segundo a segundo. '
    + 'Entre paréntesis, la competencia. Pts/tiro no cuenta los libres. La 2da oportunidad (tras rebote ofensivo) y el reinicio (tras falta recibida) van aparte: corren con otro reloj.';

  /** La sección del equipo en la card de Quintetos. Sin «reloj» en el paquete devuelve ''. PURA. */
  function relojEquipo(paq) {
    try {
      paq = normalizarReloj(paq);
      const r = paq && paq.reloj;
      if (!r || !relojValido(r.favor) || !relojValido(r.contra)) return '';
      const L = relojLiga(paq), idn = relojIdentidad(paq);
      let cabecera;
      if (!idn.comparable) cabecera = '<p class="text-[11px] text-muted mb-2">Todavía no hay equipos suficientes con muestra para comparar el reparto contra la competencia.</p>';
      else if (!idn.muestra) cabecera = `<p class="text-[11px] text-yellow-400 mb-2">~ Muestra chica: ${idn.finales} finales con reloj (hacen falta ${idn.minimo}). Se muestra el reparto, sin etiqueta.</p>`;
      else if (!idn.rasgos.length) cabecera = '<p class="text-[11px] text-ink mb-2"><b>Reparto de liga</b> · ninguna franja lo separa del resto de la competencia.</p>';
      else cabecera = `<div class="mb-1">${relojChips(idn.rasgos)}</div>${relojDetalles(idn.rasgos)}`;
      const o = r.origen || {};
      const origen = ORIGENES_RELOJ.filter(x => Array.isArray(o[x[0]]) && o[x[0]][0] > 0).map(x => `<tr>
          <td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap">${x[1]}</td>
          <td class="${TD}">${o[x[0]][0]}</td><td class="${TD}">${num(o[x[0]][2])} s</td><td class="${TD}">${num(o[x[0]][1] / o[x[0]][0], 2)}</td></tr>`).join('');
      const fam = r.fam || {};
      const totalFranja = FRANJAS_RELOJ.map((_, i) => FAMILIAS.reduce((a, f) => a + ((fam[f.id] || [])[i] || 0), 0));
      const lugar = FAMILIAS.filter(f => (fam[f.id] || []).some(x => x > 0)).map(f => `<tr>
          <td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap">${esc(f.label)}</td>
          ${FRANJAS_RELOJ.map((_, i) => `<td class="${TD}">${totalFranja[i] ? num(porc(fam[f.id][i] || 0, totalFranja[i]), 0) + ' %' : '—'}</td>`).join('')}</tr>`).join('');
      return `${notaConvertido(paq)}${cabecera}
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div class="min-w-0 pbp-reloj-pieza">${subtitulo('Lo que tira')}${relojTabla(r.favor, L)}</div>
          <div class="min-w-0 pbp-reloj-pieza">${subtitulo('Lo que le tiran')}${relojTabla(r.contra, L)}</div>
          ${origen ? `<div class="min-w-0 pbp-reloj-pieza">${subtitulo('Cómo nace la posesión · tiros de la primera opción')}
            <div class="scrollbox"><table class="w-full"><thead><tr><th class="${TH} text-left">Origen</th><th class="${TH}">Tiros</th>
              <th class="${TH}" data-glosa="Segundos promedio entre el inicio de la posesión y el tiro.">Seg.</th><th class="${TH}">Pts/tiro</th></tr></thead><tbody>${origen}</tbody></table></div></div>` : ''}
          ${lugar ? `<div class="min-w-0 pbp-reloj-pieza">${subtitulo('Desde dónde tira en cada franja')}
            <div class="scrollbox"><table class="w-full"><thead><tr><th class="${TH} text-left">Zona</th>${FRANJAS_RELOJ.map(f => `<th class="${TH}">${f}</th>`).join('')}</tr></thead><tbody>${lugar}</tbody></table></div>
            ${r.sinZona ? `<p class="text-[10px] dato-sec mt-1">${r.sinZona} partido${r.sinZona === 1 ? '' : 's'} sin zona: su lista de tiros no coincide con los eventos y no se adivina.</p>` : ''}</div>` : ''}
        </div>
        ${relojAyuda(L)}`;
    } catch (e) { return ''; }
  }

  /* EN SCOUTING (2026-10-13, a pedido del club): la misma sección del
     equipo, más lo que le sirve al que lo va a defender: una LECTURA por
     rasgo y quiénes toman los tiros tempranos y los del final del reloj.
     Es lectura de los números, no una orden: decide el cuerpo técnico. */
  const LECTURA_RELOJ = {
    temprana: () => 'buena parte de su ataque sale antes de que la defensa esté armada: el balance defensivo va antes que cargar el rebote ofensivo.',
    armada: () => 'ataca con la jugada armada y casi no llega al final del reloj: sacarlo de su primera opción lo lleva a un terreno que usa poco.',
    tardia: (L) => 'llega seguido al final del reloj' + (L && L.f[2][0] ? ', donde la competencia rinde ' + num(L.f[2][2] / L.f[2][0], 2) + ' por tiro' : '')
      + ': sostener la defensa los 24 segundos paga.',
  };
  /** Los jugadores con perfil de reloj, separados en tempranos y tardíos. PURA. */
  function relojQuienes(paq) {
    paq = normalizarReloj(paq);
    const out = { tempranos: [], tardios: [] };
    const jug = (paq && paq.reloj && paq.reloj.jugadores) || {};
    Object.keys(jug).forEach((id) => {
      const pf = relojPerfilJugador(paq, id);
      if (!pf) return;
      pf.rasgos.forEach((r) => {
        if (r.id.indexOf('media') === 0) return;   // las listas son de los extremos del reloj
        const i = r.id.indexOf('temprana') === 0 ? 0 : 2;
        const c = jug[id].f[i];
        (i === 0 ? out.tempranos : out.tardios).push({ id: id, nombre: paq.jugadores && paq.jugadores[id] ? paq.jugadores[id].n : id,
          label: r.label, conv: c[1], tiros: c[0], porcion: pf.reparto[i] });
      });
    });
    const orden = (a, b) => b.tiros - a.tiros || String(a.nombre).localeCompare(String(b.nombre), 'es');
    out.tempranos.sort(orden); out.tardios.sort(orden);
    return out;
  }
  /** La sección de la card de Scouting. Sin «reloj» en el paquete devuelve ''. PURA. */
  function relojScouting(paq) {
    try {
      const base = relojEquipo(paq);
      if (!base) return '';
      const idn = relojIdentidad(paq), L = relojLiga(paq), q = relojQuienes(paq);
      const lecturas = idn.rasgos.filter(r => LECTURA_RELOJ[r.id]).map(r => `<li class="text-[11px] text-ink leading-snug"><b>${esc(r.label)}</b> · ${esc(LECTURA_RELOJ[r.id](L))}</li>`).join('');
      const lista = (titulo, filas) => (filas.length ? `<div class="min-w-0 pbp-reloj-pieza">${subtitulo(titulo)}<ul>${filas.map(x => `<li class="text-[11px] text-ink leading-snug" title="${esc(x.nombre)}">
          <b class="text-white">${esc(apellido(x.nombre))}</b> · ${esc(x.label)} <span class="font-mono dato-sec">${x.conv}/${x.tiros} · ${num(x.porcion, 0)} % de sus tiros</span></li>`).join('')}</ul></div>` : '');
      const quienes = lista('Quién tira en los primeros 7 segundos', q.tempranos) + lista('Quién tira con el reloj encima', q.tardios);
      return `${lecturas ? `<div class="pbp-lectura pbp-reloj-pieza mb-3" data-reloj-lectura="1"><p class="text-[10px] uppercase tracking-wider text-muted mb-1">Lectura para defenderlo · decide el cuerpo técnico</p><ul>${lecturas}</ul></div>` : ''}
        ${quienes ? `<div class="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-3" data-reloj-quienes="1">${quienes}</div>` : ''}
        ${base}`;
    } catch (e) { return ''; }
  }

  /**
   * Cuándo y desde dónde tira UN jugador: su volumen por franja y el mapa
   * completo de cada franja (2026-10-18, card Tiro). PURA.
   */
  function relojJugadorFranjas(paq, id) {
    paq = normalizarReloj(paq);
    const acc = paq && paq.reloj && paq.reloj.jugadores && paq.reloj.jugadores[id];
    const L = relojLiga(paq);
    const filas = relojValido(acc) ? acc.f.map((c, k) => {
      const tiros = relojTiros(acc), parte = tiros ? 100 * c[0] / tiros : null;
      const lf = L && L.f[k], liga = lf && lf[0] ? lf[2] / lf[0] : null;
      /* Micro-tarjeta Bento: puntos por tiro con semáforo contra la liga en
         esa franja (±0,06, con 10 tiros o más; con menos, sin color) y la
         barra del volumen. Siempre con símbolo: ▲ ● ▼. */
      const ppt = c[0] ? c[2] / c[0] : null;
      const dif = (ppt != null && liga != null && c[0] >= 10) ? ppt - liga : null;
      const tono = dif == null ? 'nulo' : (dif >= 0.06 ? 'pos' : (dif <= -0.06 ? 'neg' : 'aviso'));
      const sim = { pos: '▲ ', aviso: '● ', neg: '▼ ', nulo: '' }[tono];
      return `<section class="rend-card" data-reloj-jugador-franja="${k}">
        <h5 class="rend-card-t">${FRANJAS_RELOJ[k]} <span class="dato-sec normal-case">${esc(METODOLOGIA_RELOJ.franjas[k].nombre)}</span></h5>
        <div class="rend-fichas">
          <div class="rend-ficha rend-t-${tono}"><div class="rend-ficha-l">Por tiro</div>
            <div class="rend-ficha-v">${sim}${ppt == null ? '—' : num(ppt, 2)}</div>
            <div class="rend-ficha-s">${c[1]}/${c[0]}${liga != null ? ' · liga ' + num(liga, 2) : ''}</div></div>
        </div>
        <div class="rend-barra"><div class="rend-barra-t"><span>De sus tiros</span><span>${parte == null ? '—' : num(parte, 0) + ' %'}</span></div>
          <div class="rend-pista" role="img" aria-label="${parte == null ? 'sin tiros' : num(parte, 0) + ' % de sus tiros'}"><div class="rend-relleno rend-t-info" style="width:${parte == null ? 2 : Math.max(2, Math.min(100, Math.round(parte)))}%"></div></div></div>
        <p class="rend-mini mt-1">${c[1] ? c[4] + ' de ' + c[1] + ' canastas asistidas' : 'sin canastas'}${c[5] ? ' · ' + c[5] + ' pérdidas' : ''}</p>
      </section>`;
    }).join('') : '';
    let mapas = '';
    if (conCodigoReloj(paq)) {
      mapas = FRANJAS_RELOJ.map((rotulo, k) => {
        const pf = paqFranja(paq, k);
        const j = (pf.tiros.detalle.jugadores || []).find(x => x.id === String(id));
        return `<details class="pbp-detalle pbp-sub mt-2" data-reloj-jugador-mapa="${k}">
          <summary class="pbp-resumen text-[11px] uppercase tracking-wider text-accent cursor-pointer select-none">Desde dónde tira en ${rotulo} <span class="normal-case tracking-normal dato-sec">· ${j ? j.c + '/' + j.i + ' · ' + num(j.ppt, 2) + ' por tiro' : 'sin tiros'}</span></summary>
          ${j ? mapa(pf, { sujeto: String(id), franja: k, diag: j.i >= MIN_TIROS_DIAGNOSTICO }) : vacio('Sin tiros en esta franja.')}
        </details>`;
      }).join('');
    } else if (filas) {
      mapas = '<p class="text-[11px] text-muted mt-2">El mapa por franja necesita la franja de cada tiro, que llega con la próxima subida de los paquetes.</p>';
    }
    if (!filas && !mapas) return '';
    return `<div class="mt-3 rend-raiz" data-reloj-jugador-franjas="1" data-subcard="mapa.reloj-franjas">
      ${subtitulo('Cuándo y desde dónde tira · por franja del reloj')}
      ${filas ? `<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">${filas}</div>` : ''}
      ${mapas}
    </div>`;
  }

  /** El bloque del jugador, debajo de su mapa. Sin datos devuelve ''. PURA. */
  function relojJugador(paq, id) {
    try {
      paq = normalizarReloj(paq);
      const perfil = relojPerfilJugador(paq, id);
      if (!perfil || !(perfil.tiros > 0)) return '';
      const acc = paq.reloj.jugadores[id];
      let cabecera = '';
      if (perfil.comparable && !perfil.muestra) cabecera = `<p class="text-[11px] text-yellow-400 mb-2">~ Muestra chica: ${perfil.tiros} tiros con reloj (hacen falta ${perfil.minimo}). Se muestra el reparto, sin perfil.</p>`;
      else if (perfil.rasgos.length) cabecera = `<div class="mb-1">${relojChips(perfil.rasgos)}</div>${relojDetalles(perfil.rasgos)}`;
      else if (perfil.comparable) cabecera = '<p class="text-[11px] text-ink mb-2">Reparte sus tiros en el reloj como la mayoría de la competencia: ninguna franja lo distingue.</p>';
      /* La tabla del reloj y el desglose por franja son HERMANOS y no uno
         dentro del otro: el PDF los elige por separado (data-subcard), y el
         desglose —con sus mapas— no puede ir adentro de una pieza que no se
         parte entre hojas. */
      return `<div class="pbp-reloj-jugador pbp-reloj-pieza mt-4" data-subcard="mapa.reloj">
        ${subtitulo('Reloj de posesión · cuándo tira')}
        ${notaConvertido(paq)}${cabecera}${relojTabla(acc, relojLiga(paq), { soloTiros: true })}
        <p class="text-[10px] dato-sec mt-1 leading-snug">${NOTA_RELOJ}</p>
        ${relojAyuda(relojLiga(paq))}
      </div>
      ${relojTramosHtml(paq, id)}
      ${relojJugadorFranjas(paq, id)}`;
    } catch (e) { return ''; }
  }

  /** La card del post-partido: los dos equipos por franja y el aviso de reloj tardío. PURA. */
  function relojPartido(paq, pp) {
    paq = normalizarReloj(paq);
    if (pp && pp.reloj && es4(pp.reloj.favor)) {
      pp = Object.assign({}, pp, { reloj: Object.assign({}, pp.reloj, { favor: franjas4a3(pp.reloj.favor), contra: franjas4a3(pp.reloj.contra), convertido: true }) });
    }
    const rp = pp && pp.reloj;
    if (!rp || !relojValido(rp.favor) || !relojValido(rp.contra)) {
      return vacio('Sin reloj de posesión de este partido (sin play-by-play validado, o paquete anterior al punto 115).');
    }
    const L = relojLiga(paq);
    const corte = L && L.cortes && L.cortes.partido && L.cortes.partido.tardia;
    const lado = (rotulo, acc) => {
      const n = relojFinales(acc), tard = relojReparto(acc)[2];
      const alto = corteValido(corte, MIN_PARTIDOS_RELOJ) && isFinite(corte.p90) && n >= 30 && tard != null && tard >= corte.p90;
      return `<div class="min-w-0 pbp-reloj-pieza">
        <p class="text-[11px] uppercase tracking-wider font-display text-accent mb-1">${esc(rotulo)}</p>
        <p class="text-[11px] text-ink mb-1">Finales con el reloj encima: <b class="font-mono">${tard == null ? '—' : num(tard) + ' %'}</b>
          ${corteValido(corte, MIN_PARTIDOS_RELOJ) ? `<span class="dato-sec">(un partido típico de la competencia: ${num(corte.p50)} %)</span>` : ''}</p>
        ${alto ? '<p class="text-[11px] text-yellow-400 mb-1" data-reloj-aviso="1">⚠ Reloj tardío alto: está entre el 10 % de partidos con más finales después del segundo 17. Puede ser un ataque trabado o una buena defensa rival: el dato no los separa.</p>' : ''}
        ${relojTabla(acc, L)}
      </div>`;
    };
    return `${rp.convertido ? `<p class="text-[11px] text-yellow-400 mb-2 leading-snug" data-reloj-convertido="1">${esc(AVISO_CONVERTIDO)}</p>` : ''}<div class="pbp-bloque grid grid-cols-1 gap-5" data-pbp-listo="1">
      ${lado(paq.equipo, rp.favor)}${lado(pp.rival, rp.contra)}
    </div>
    <p class="text-[11px] dato-sec mt-2 leading-snug">${NOTA_RELOJ} Con los tiros de un solo partido, los puntos por tiro de una franja son una noche, no una tendencia: por eso van con sus convertidos e intentados.</p>
    ${relojAyuda(L)}`;
  }

  /* ------------------------------------------------------------------
     EL RELOJ EN LA PERSONALIDAD (punto 118, 2026-10-14)

     La pestaña Personalidad del equipo suma «cuándo tira» y «cuándo le
     tiran» en barras, y una SÍNTESIS que se arma con las desviaciones que
     el dato sostiene. Nada sale de una plantilla fija: cada frase existe
     solo si su franja se separa de la competencia.

     · VOLUMEN: el reparto contra los cuartiles de la competencia (los
       mismos cortes de la identidad). Para lo que le tiran se usa la misma
       vara: es la distribución de los ataques de la liga, y medido en la
       Conferencia Norte el reparto en contra se mueve en el mismo rango.
     · RENDIMIENTO: puntos por tiro contra la competencia en esa franja,
       AJUSTADO POR MUESTRA con 20 tiros de la liga (el mismo criterio del
       mapa): un 4/5 no es una franja letal. Cuenta como desvío desde 0,06
       puntos por tiro y con 20 tiros o más. Medido sobre los 17 equipos
       de la Conferencia Norte: la mediana del desvío ajustado es 0,047 y
       el p75 0,077, así que 0,06 deja afuera a la mitad que es ruido.
     · Las armas y las grietas se ordenan por PUNTOS de diferencia en la
       temporada (desvío × tiros), no por el desvío solo: una franja con
       pocos tiros pesa poco aunque rinda mucho.
     ------------------------------------------------------------------ */
  const K_RELOJ = 20, SIGNIF_RELOJ = 0.06, MIN_TIROS_SINTESIS = 20;
  /* Los tres bloques del insight, en el orden del reloj, cada uno contra los
     cuartiles de SU franja (tres franjas desde el 2026-10-18). */
  const BLOQUES_RELOJ = [
    { id: 'temprano', titulo: 'Temprano · 0-7 s',
      alto: 'Vive del primer golpe: {v} % de sus finales salen en los primeros 7 segundos',
      bajo: 'Casi no ataca en transición: {v} % de sus finales en los primeros 7 segundos',
      altoC: 'Le corren: {v} % de los finales rivales salen en los primeros 7 segundos',
      bajoC: 'Cierra la transición: solo {v} % de los finales rivales en los primeros 7 segundos' },
    { id: 'medio', titulo: 'Medio · 8-17 s',
      alto: 'Vive del juego armado: {v} % de sus finales llegan entre los 8 y los 17 segundos',
      bajo: 'Usa poco el juego armado: {v} % de sus finales entre los 8 y los 17 segundos',
      altoC: 'Lo atacan seguido con la jugada armada: {v} % de los finales rivales entre los 8 y los 17 segundos',
      bajoC: 'Le quita el juego armado al rival: solo {v} % de los finales rivales entre los 8 y los 17 segundos' },
    { id: 'tardio', titulo: 'Tardío · 18-24 s',
      alto: 'Llega seguido al final del reloj: {v} % de sus finales llegan después del segundo 17',
      bajo: 'Rara vez llega al final del reloj: {v} % de sus finales después del segundo 17',
      altoC: 'Su defensa estira al rival: {v} % de los finales rivales llegan después del segundo 17',
      bajoC: 'Al rival le alcanza con poco reloj: solo {v} % de sus finales llegan después del segundo 17' },
  ];
  const FILAS_SINTESIS = [0, 1, 2, 'ro', 'fa'];
  const nombreFila = (k) => (typeof k === 'number'
    ? FRANJAS_RELOJ[k] + ' (' + METODOLOGIA_RELOJ.franjas[k].nombre.toLowerCase() + ')'
    : k === 'ro' ? '2da oportunidad' : 'reinicio tras falta');

  /** Cada franja (y las dos filas aparte) de un acumulado, con su rendimiento contra la competencia. PURA. */
  function relojCeldas(acc, L) {
    return FILAS_SINTESIS.map((k) => {
      const c = typeof k === 'number' ? acc.f[k] : tr3(acc[k]);
      const l = !L ? null : (typeof k === 'number' ? L.f[k] : tr3(L[k]));
      const liga = l && l[0] ? l[2] / l[0] : null;
      const ppt = c[0] ? c[2] / c[0] : null;
      const delta = liga == null ? null : (c[2] + K_RELOJ * liga) / (c[0] + K_RELOJ) - liga;
      return { k: k, tiros: c[0], conv: c[1], ppt: ppt, efg: c[0] ? 50 * c[2] / c[0] : null, liga: liga, delta: delta };
    });
  }
  /** ¿La celda se separa de la competencia? Devuelve +1 (mejor), -1 (peor) o 0, desde el punto de vista del equipo. */
  const signoCelda = (x, lado) => (x.delta == null || x.tiros < MIN_TIROS_SINTESIS || Math.abs(x.delta) < SIGNIF_RELOJ
    ? 0 : (lado === 'favor' ? Math.sign(x.delta) : -Math.sign(x.delta)));

  /* Qué hacer con cada franja que se separa. Las claves son lado + signo:
     «explotar» sale de sus grietas (en defensa, dónde atacarlo; en ataque,
     dónde dejarlo), «anular» de sus armas. La cifra va siempre con la de la
     competencia al lado: la recomendación se puede auditar. */
  const QUE_HACER = {
    explotar: {
      contra: {
        0: 'Correrle: en los primeros 7 segundos le sacan {p} por tiro (la competencia, {l}). Salir rápido tras recuperar o tras el rebote defensivo.',
        1: 'Atacarlo con la jugada armada: entre los 8 y los 17 segundos concede {p} por tiro ({l}).',
        2: 'Estirar la posesión: con el reloj encima su defensa concede {p} por tiro ({l}).',
        ro: 'Cargar el rebote ofensivo: la 2da oportunidad le cuesta {p} por tiro ({l}).',
        fa: 'Atacar el contacto: tras una falta recibida concede {p} por tiro ({l}).',
      },
      favor: {
        0: 'Su transición no castiga: en los primeros 7 segundos saca {p} por tiro ({l}). Presionar arriba le cuesta poco.',
        1: 'Concederle el juego armado: en 8-17 s rinde {p} por tiro ({l}).',
        2: 'Defender los 24 segundos: con el reloj encima saca {p} por tiro ({l}).',
        ro: 'Su 2da oportunidad no pesa: tras el rebote ofensivo saca {p} por tiro ({l}).',
        fa: 'Tras el reinicio por falta su ataque se apaga: saca {p} por tiro ({l}).',
      },
    },
    anular: {
      favor: {
        0: 'Balance defensivo primero: en los primeros 7 segundos saca {p} por tiro ({l}). Volver antes de cargar el rebote ofensivo.',
        1: 'Ensuciarle el juego armado: entre los 8 y los 17 segundos saca {p} por tiro ({l}).',
        2: 'No soltar al final: con el reloj encima saca {p} por tiro ({l}); la última defensa de la posesión también cuenta.',
        ro: 'Box-out en cada tiro: la 2da oportunidad le rinde {p} por tiro ({l}).',
        fa: 'Cuidar las faltas: tras una falta recibida saca {p} por tiro ({l}).',
      },
      contra: {
        0: 'No correrle sin ventaja clara: en los primeros 7 segundos concede apenas {p} por tiro ({l}).',
        1: 'No apurar la jugada armada contra él: en 8-17 s concede {p} por tiro ({l}).',
        2: 'Evitar el final del reloj: con el reloj encima concede solo {p} por tiro ({l}). Tirar en la primera ventaja.',
        ro: 'Su cierre del rebote rinde: la 2da oportunidad contra él vale {p} por tiro ({l}).',
        fa: 'Tras el reinicio por falta concede {p} por tiro ({l}).',
      },
    },
  };

  /* ------------------------------------------------------------------
     PERFIL DE RITMO Y EJECUCIÓN (punto 119, 2026-10-14)

     Arquetipos del reloj, desglose por franja y cruces con la identidad
     de juego. TODO se decide contra la competencia: el volumen contra los
     cuartiles (p25 / p75) de los equipos de ESA liga, y el rendimiento con
     el mismo desvío ajustado por muestra de las armas y las grietas
     (0,06 por tiro, 20 tiros o más). Las situaciones especiales (2da
     oportunidad y reinicio) piden más: 0,08 y más de 30 tiros.
     Desde el 2026-10-18 hay un corte por cada una de las tres franjas
     (`temprana`, `media`, `tardia`); si el paquete no trae alguno, esos
     arquetipos no se evalúan (se dice, no se adivina).
     ------------------------------------------------------------------ */
  const SIGNIF_ESPECIAL = 0.08, MIN_TIROS_ESPECIAL = 30;
  const CORTE_FRANJA = ['temprana', 'media', 'tardia'];
  const corteConQ1 = (c) => corteValido(c, MIN_EQUIPOS_RELOJ) && isFinite(c.p25) && c.p25 !== null;
  /** El corte de volumen de una franja (0-2); null si el paquete no lo trae. */
  function corteDe(L, k) {
    const c = L && L.cortes && L.cortes.equipo && L.cortes.equipo[typeof k === 'number' ? CORTE_FRANJA[k] : k];
    return corteConQ1(c) ? c : null;
  }
  const signoEspecial = (x) => (x.delta == null || !(x.tiros > MIN_TIROS_ESPECIAL) || Math.abs(x.delta) < SIGNIF_ESPECIAL ? 0 : Math.sign(x.delta));

  /**
   * Los arquetipos de reloj de un equipo. PURA. Devuelve TODOS los que calzan
   * (decisión del club, 2026-10-14): uno solo escondería una ventaja real.
   * null sin datos; sin muestra, listas vacías. `sinVara`: franjas cuyo corte el paquete no trae.
   */
  function relojArquetipos(paq) {
    paq = normalizarReloj(paq);
    const r = paq && paq.reloj, L = relojLiga(paq);
    if (!r || !relojValido(r.favor) || !relojValido(r.contra) || !L) return null;
    const idn = relojIdentidad(paq);
    const out = { muestra: idn.muestra, ofensivos: [], defensivos: [], sinVara: [] };
    if (!idn.muestra) return out;
    const rep = relojReparto(r.favor), repL = relojReparto(L);
    const fav = relojCeldas(r.favor, L), con = relojCeldas(r.contra, L);
    ARQUETIPOS_RELOJ.ofensivos.forEach((a) => {
      const c = corteDe(L, a.k);
      if (!c) { if (out.sinVara.indexOf(a.k) === -1) out.sinVara.push(a.k); return; }
      const x = fav[a.k];
      if (!(rep[a.k] >= c.p75) || signoCelda(x, 'favor') !== a.ef) return;
      out.ofensivos.push({ id: a.id, ef: a.ef, emoji: a.emoji, label: a.label, texto: a.texto,
        detalle: num(rep[a.k]) + ' % de sus finales en ' + FRANJAS_RELOJ[a.k] + ' (la competencia, ' + num(repL[a.k])
          + ' %; el cuarto más alto arranca en ' + num(c.p75) + ' %) y ' + num(x.ppt, 2) + ' por tiro contra ' + num(x.liga, 2)
          + aclaraMayor(rep, a.k, 'finales') + '.' });
    });
    ARQUETIPOS_RELOJ.defensivos.forEach((a) => {
      const xs = a.ks.map(k => con[k]);
      if (!xs.every(x => signoCelda(x, 'contra') === a.ef)) return;
      out.defensivos.push({ id: a.id, ef: a.ef, emoji: a.emoji, label: a.label, texto: a.texto,
        detalle: xs.map((x, i) => (i ? 'en ' : 'En ') + FRANJAS_RELOJ[x.k] + ' le sacan ' + num(x.ppt, 2) + ' por tiro contra ' + num(x.liga, 2)
          + ' (' + x.conv + '/' + x.tiros + ')').join('; ') + '.' });
    });
    return out;
  }

  /* El desglose por franja (3.B y 3.C del pedido) y los cruces con la
     identidad (3.D). Cada frase existe solo si su condición la sostiene;
     las cifras salen del paquete y de la identidad del índice
     ({ PACE, 'RO%', 'PT3%' } → { f: formateado, p: percentil }). */
  const pctl = (id, k) => (id && id[k] && isFinite(id[k].p) && id[k].p !== null ? id[k].p : null);
  function relojDesglose(paq, identidad) {
    paq = normalizarReloj(paq);
    const r = paq.reloj, L = relojLiga(paq);
    const out = { insight: {}, extra: [], explotar: [], anular: [] };
    const rep = relojReparto(r.favor), repL = relojReparto(L), fav = relojCeldas(r.favor, L);
    const p2 = (x) => num(x, 2), id = identidad || {};
    /* 0-7 */
    const c0 = corteDe(L, 0), x0 = fav[0], s0 = signoCelda(x0, 'favor');
    if (c0 && rep[0] >= c0.p75 && s0 > 0) {
      out.insight[0] = 'Ritmo vertiginoso en transición: finaliza ' + num(rep[0]) + ' % de sus jugadas en los primeros 7 segundos (la competencia, '
        + num(repL[0]) + ' %) y castiga con ' + p2(x0.ppt) + ' por tiro (' + p2(x0.liga) + ').';
      out.anular.push({ lado: 'favor', ks: [0], texto: 'Cargar el rebote ofensivo con un solo jugador y dejar el resto atrás: balance defensivo con tres hombres detrás de la línea de la pelota para negar el primer pase de salida y llevarlo al 5 contra 5.' });
    } else if (c0 && rep[0] <= c0.p25 && s0 < 0) {
      out.insight[0] = 'Ofensiva inerte a campo abierto: solo ' + num(rep[0]) + ' % de sus ataques terminan en los primeros 7 segundos (la competencia, '
        + num(repL[0]) + ' %) y ahí rinde por debajo (' + p2(x0.ppt) + ' contra ' + p2(x0.liga) + ' por tiro).';
      out.explotar.push({ lado: 'favor', ks: [0], texto: 'No intenta ni castiga a campo abierto. Regla táctica: no presionar toda la cancha —le acelera el juego—; replegar a media cancha, negar la primera opción y obligarlo a jugar 5 contra 5.' });
    } else if (c0 && rep[0] >= c0.p75 && s0 < 0) {
      out.insight[0] = 'Ataque apresurado y sin control: empuja el ritmo hacia la transición (' + num(rep[0]) + ' % de sus finales en los primeros 7 segundos; la competencia, '
        + num(repL[0]) + ' %), pero elige mal el tiro: ' + p2(x0.ppt) + ' por tiro contra ' + p2(x0.liga) + '.';
      let t = 'Aprovechar el desbalance de su tiro temprano: concederle el tiro apurado en los primeros 7 segundos sin saltar agresivo a las ayudas, y asegurar el rebote defensivo para salir de contra.';
      if (pctl(id, 'PACE') > 70) {
        t += ' Juega a un ritmo alto (PACE ' + id.PACE.f + ', percentil ' + num(id.PACE.p, 0) + '), pero es una falsa transición: no cortarle el ritmo con faltas tempranas; dejarlo acelerar para que se apure con tiros incómodos antes del segundo 7.';
      }
      out.explotar.push({ lado: 'favor', ks: [0], texto: t });
    }
    /* 8-17: el juego armado, contra el corte de SU franja */
    const cm = corteDe(L, 1), xm = fav[1], sm = signoCelda(xm, 'favor'), vm = rep[1];
    if (cm && vm >= cm.p75 && sm < 0) {
      out.insight.armada = 'Ejecución metódica pero estéril: ' + num(vm) + ' % de sus ofensivas maduran entre los 8 y los 17 segundos, pero el movimiento de pelota no le da ventajas ('
        + p2(xm.ppt) + ' por tiro contra ' + p2(xm.liga) + ').';
      out.explotar.push({ lado: 'favor', ks: [1], texto: 'Concederle la primera acción o el pase extra perimetral: su ofensiva se traba si la primera línea no colapsa la pintura.' });
    } else if (cm && vm >= cm.p75 && sm > 0) {
      out.insight.armada = 'Ataque de control: la paciencia colectiva concentra ' + num(vm) + ' % de sus finales entre los 8 y los 17 segundos, con '
        + p2(xm.ppt) + ' por tiro (' + p2(xm.liga) + ').';
      out.anular.push({ lado: 'favor', ks: [1], texto: 'Cambios defensivos automáticos en las cortinas indirectas para cortarle la circulación de pases y sostener la contención individual.' });
    }
    /* 18-24 */
    const c3 = corteDe(L, 2), x3 = fav[2], s3 = signoCelda(x3, 'favor');
    if (c3 && rep[2] >= c3.p75 && s3 < 0) {
      out.insight[2] = 'Colapso al final del reloj: resuelve bajo presión en ' + num(rep[2]) + ' % de sus finales (la competencia, ' + num(repL[2])
        + ' %) y saca apenas ' + p2(x3.ppt) + ' por tiro (' + p2(x3.liga) + ').';
      out.explotar.push({ lado: 'favor', ks: [2], texto: 'Defensa estricta de 24 segundos: disciplina individual, sin morder amagues ni regalar faltas; termina tomando un tiro punteado sobre la bocina.' });
    } else if (c3 && rep[2] <= c3.p25 && s3 >= 0) {
      out.insight[2] = 'Llegada disciplinada: rara vez compromete la pelota al límite del reloj (solo ' + num(rep[2]) + ' % de finales tardíos; la competencia, ' + num(repL[2]) + ' %).';
    }
    /* Situaciones especiales: más de 30 tiros y 0,08 de desvío ajustado */
    const ro = fav.filter(x => x.k === 'ro')[0], fa = fav.filter(x => x.k === 'fa')[0];
    if (signoEspecial(fa) < 0) {
      out.extra.push('Ataque inerte tras congelar el juego: tras una falta recibida saca ' + p2(fa.ppt) + ' por tiro (' + p2(fa.liga) + '; ' + fa.conv + '/' + fa.tiros + ').');
      out.explotar.push({ lado: 'favor', ks: ['fa'], texto: 'La falta táctica antes del bonus le cuesta poco a este rival: tras el reinicio saca ' + p2(fa.ppt) + ' por tiro (' + p2(fa.liga) + '). El bonus y las faltas de cada uno los mira el cuerpo técnico en el partido.' });
    }
    if (signoEspecial(ro) > 0) {
      out.extra.push('Castigo tras el rebote ofensivo: la 2da oportunidad le rinde ' + p2(ro.ppt) + ' por tiro (' + p2(ro.liga) + '; ' + ro.conv + '/' + ro.tiros + ').');
      let t = 'Box-out obligatorio de los cinco: concederle la segunda opción es regalarle ' + p2(ro.ppt) + ' por tiro (' + p2(ro.liga) + ').';
      if (pctl(id, 'RO%') > 90) {
        t += ' Su agresividad en el tablero ofensivo (RO% ' + id['RO%'].f + ', percentil ' + num(id['RO%'].p, 0) + ') se traduce en puntos de segunda oportunidad: el box-out extendido de los perimetrales es la prioridad del plan.';
      }
      out.anular.push({ lado: 'favor', ks: ['ro'], texto: t });
    }
    /* El triple en el juego armado, cruzado con el uso del triple de la identidad */
    const f1 = r.favor.f[1];
    if (pctl(id, 'PT3%') > 80 && f1[0] && 100 * f1[3] / f1[0] > 35) {
      out.extra.push('Dependencia del tiro externo en el juego armado: ' + num(100 * f1[3] / f1[0]) + ' % de sus tiros entre los 8 y los 17 segundos son triples (uso del triple, percentil '
        + num(id['PT3%'].p, 0) + ' de la liga). Negar las esquinas y cerrar fuerte sobre el tirador le rompe la fluidez.');
    }
    return out;
  }

  /** «Cómo nace la posesión»: barras por origen, con el trazo de la competencia. PURA. */
  function relojOrigenBarras(r, L) {
    const o = r.origen || {}, ol = (L && L.origen) || null;
    const total = ORIGENES_RELOJ.reduce((a, x) => a + (Array.isArray(o[x[0]]) ? o[x[0]][0] : 0), 0);
    const totalL = ol ? ORIGENES_RELOJ.reduce((a, x) => a + (Array.isArray(ol[x[0]]) ? ol[x[0]][0] : 0), 0) : 0;
    if (!total) return '';
    const filas = ORIGENES_RELOJ.filter(x => Array.isArray(o[x[0]]) && o[x[0]][0] > 0).map((x) => {
      const c = o[x[0]], cl = ol && Array.isArray(ol[x[0]]) ? ol[x[0]] : null;
      const parte = 100 * c[0] / total, parteL = cl && totalL ? 100 * cl[0] / totalL : null;
      const ppt = c[1] / c[0], liga = cl && cl[0] ? cl[1] / cl[0] : null;
      const s = signoCelda({ tiros: c[0], delta: liga == null ? null : (c[1] + K_RELOJ * liga) / (c[0] + K_RELOJ) - liga }, 'favor');
      const marca = s > 0 ? ' ▲' : s < 0 ? ' ▼' : '', tono = s > 0 ? 'mm-pos tono-alto' : s < 0 ? 'mm-neg tono-bajo' : '';
      return `<div class="reloj-fila" data-reloj-origen="${x[0]}">
        <div class="flex flex-wrap items-baseline justify-between gap-x-2 text-[11px]">
          <span class="text-white whitespace-nowrap">${x[1]}</span>
          <span class="whitespace-nowrap"><b class="font-mono text-white">${num(parte)} %</b>${parteL != null ? ` <span class="dato-sec">(${num(parteL)})</span>` : ''}
            · <span class="font-mono ${tono}">${num(ppt, 2)}${marca}</span>${liga != null ? ` <span class="dato-sec">(${num(liga, 2)})</span>` : ''}
            <span class="dato-sec">· ${c[0]} tiros${c[2] != null ? ' · ' + num(c[2]) + ' s' : ''}</span></span>
        </div>
        <div class="reloj-barra" aria-hidden="true"><div class="reloj-barra-relleno" style="width:${Math.min(100, parte).toFixed(1)}%"></div>
          ${parteL != null ? `<div class="reloj-barra-liga" style="left:${Math.min(100, parteL).toFixed(1)}%"></div>` : ''}</div>
      </div>`;
    }).join('');
    return `${filas}<p class="text-[10px] dato-sec mt-1 leading-snug">La barra es la parte de sus tiros de primera opción que nace de cada origen; el trazo, la competencia. Al lado, puntos por tiro (entre paréntesis, la competencia) y los segundos promedio hasta el tiro.${ol ? '' : ' Este paquete no trae el origen de la competencia: sin trazo.'}</p>`;
  }

  /**
   * La síntesis del reloj de un equipo. PURA.
   * null sin datos; sin muestra, { muestra: false, … } y listas vacías.
   * { insight: [frases], armas, grietas, explotar, anular } · cada ítem { lado, k, label, detalle }.
   */
  function relojSintesis(paq, identidad) {
    paq = normalizarReloj(paq);
    const r = paq && paq.reloj, L = relojLiga(paq);
    if (!r || !relojValido(r.favor) || !relojValido(r.contra) || !L) return null;
    const idn = relojIdentidad(paq);
    const out = { muestra: idn.muestra, minimo: idn.minimo, finales: idn.finales, comparable: idn.comparable,
      insight: [], bloques: [], extras: [], neutro: true, armas: [], grietas: [], explotar: [], anular: [] };
    if (!idn.muestra) return out;

    const cand = [];
    ['favor', 'contra'].forEach((lado) => relojCeldas(r[lado], L).forEach((x) => {
      const s = signoCelda(x, lado);
      if (s) cand.push(Object.assign({ lado: lado, signo: s, impacto: Math.abs(x.delta) * x.tiros }, x));
    }));
    const porImpacto = (a, b) => b.impacto - a.impacto;
    const item = (x) => ({ lado: x.lado, k: x.k, signo: x.signo,
      label: (x.lado === 'favor' ? 'Tira' : 'Le tiran') + ' · ' + nombreFila(x.k),
      detalle: (x.lado === 'favor' ? 'Saca ' : 'Le sacan ') + num(x.ppt, 2) + ' por tiro contra ' + num(x.liga, 2)
        + ' de la competencia (' + x.conv + '/' + x.tiros + ', eFG ' + num(x.efg) + ' %).' });
    const armas = cand.filter(x => x.signo > 0).sort(porImpacto).slice(0, 3);
    const grietas = cand.filter(x => x.signo < 0).sort(porImpacto).slice(0, 3);
    out.armas = armas.map(item);
    out.grietas = grietas.map(item);
    const accion = (tipo, x) => ({ lado: x.lado, k: x.k,
      texto: QUE_HACER[tipo][x.lado][x.k].replace('{p}', num(x.ppt, 2)).replace('{l}', num(x.liga, 2)) });
    /* El desglose por franja (punto 119) va primero; la acción genérica de
       una franja que el desglose ya cubre no se repite. */
    const dg = relojDesglose(paq, identidad);
    const cubiertas = dg.explotar.concat(dg.anular);
    const libre = (x) => !cubiertas.some(d => d.lado === x.lado && d.ks.indexOf(x.k) !== -1);
    const solo = (d) => ({ lado: d.lado, k: d.ks.join('-'), texto: d.texto });
    out.explotar = dg.explotar.map(solo).concat(grietas.filter(libre).map(x => accion('explotar', x)));
    out.anular = dg.anular.map(solo).concat(armas.filter(libre).map(x => accion('anular', x)));

    /* EL INSIGHT: el reparto contra los cuartiles, y si la franja que lo
       distingue además rinde, se dice en la misma frase. */
    const de = (lado, k) => cand.filter(x => x.lado === lado && x.k === k)[0];
    const colaAtaque = (x) => (!x ? '' : x.signo > 0
      ? ', y ahí rinde por encima de la competencia (' + num(x.ppt, 2) + ' contra ' + num(x.liga, 2) + ' por tiro)'
      : ', pero ahí rinde por debajo de la competencia (' + num(x.ppt, 2) + ' contra ' + num(x.liga, 2) + ' por tiro)');
    const colaDefensa = (x) => (!x ? '' : x.signo > 0
      ? ', y ahí su defensa responde (le sacan ' + num(x.ppt, 2) + ' por tiro; la competencia, ' + num(x.liga, 2) + ')'
      : ', y ahí lo castigan (le sacan ' + num(x.ppt, 2) + ' por tiro; la competencia, ' + num(x.liga, 2) + ')');
    /* EL INSIGHT POR BLOQUE (2026-10-14, a pedido del club): los tres
       bloques del reloj en orden —temprano, medio y tardío—, cada uno
       con su lectura de ataque y de defensa, para una vista panorámica.
       · `bloques` trae los tres, también los que están en el rango de la
         competencia: lo neutro también es información.
       · `insight` sigue siendo la lista de lo que DISTINGUE al equipo (el
         volumen fuera de los cuartiles), en el orden de los bloques.
       · El volumen se mide contra los cuartiles de CADA franja; sin el corte
         de esa franja se compara contra la competencia sin clasificar. */
    const rep = relojReparto(r.favor), repC = relojReparto(r.contra), repL = relojReparto(L);
    const fav = relojCeldas(r.favor, L), con = relojCeldas(r.contra, L);
    const alto = (corte) => ' (el cuarto más alto de la competencia arranca en ' + num(corte.p75) + ' %)';
    const bajo = (corte) => ' (el cuarto más bajo llega hasta ' + num(corte.p25) + ' %)';
    const comp = (v) => ' (la competencia, ' + num(v) + ' %)';
    const llenar = (t, v) => t.replace('{v}', num(v));
    const parejo = (x, lado) => (x.tiros < MIN_TIROS_SINTESIS
      ? ', con pocos tiros para medir el rendimiento (' + x.tiros + ')'
      : (lado === 'favor' ? ', con un rendimiento como el de la competencia (' : ', y le sacan lo mismo que a la competencia (')
        + num(x.ppt, 2) + ' contra ' + num(x.liga, 2) + ' por tiro)');
    let distintos = 0;
    out.bloques = BLOQUES_RELOJ.map((b, k) => {
      const c = idn.comparable ? corteDe(L, k) : null;
      const dA = de('favor', k), dD = de('contra', k);
      let ataque, defensa, distA = false, distD = false;
      const dgA = k === 0 ? dg.insight[0] : k === 2 ? dg.insight[2] : null;
      if (dgA) { ataque = dgA; distA = true; }
      else if (c && rep[k] >= c.p75) { ataque = llenar(b.alto, rep[k]) + alto(c) + colaAtaque(dA) + '.'; distA = true; }
      else if (c && rep[k] <= c.p25) { ataque = llenar(b.bajo, rep[k]) + bajo(c) + colaAtaque(dA) + '.'; distA = true; }
      else ataque = 'Reparte como la competencia: ' + num(rep[k]) + ' % de sus finales' + comp(repL[k]) + (dA ? colaAtaque(dA) : parejo(fav[k], 'favor')) + '.';
      if (c && repC[k] >= c.p75) { defensa = llenar(b.altoC, repC[k]) + alto(c) + colaDefensa(dD) + '.'; distD = true; }
      else if (c && repC[k] <= c.p25) { defensa = llenar(b.bajoC, repC[k]) + bajo(c) + colaDefensa(dD) + '.'; distD = true; }
      else defensa = 'El rival termina ahí ' + num(repC[k]) + ' % de sus finales' + comp(repL[k]) + (dD ? colaDefensa(dD) : parejo(con[k], 'contra')) + '.';
      if (distA) out.insight.push(ataque);
      if (distD) out.insight.push(defensa);
      const extra = k === 1 && dg.insight.armada ? dg.insight.armada : null;
      if (extra) out.insight.push(extra);
      if (distA || distD || extra || dA || dD) distintos++;
      return { id: b.id, k: k, titulo: b.titulo, ataque: ataque, defensa: defensa, extra: extra, distinto: distA || distD || !!extra };
    });
    out.extras = dg.extra.slice();
    dg.extra.forEach(t => out.insight.push(t));
    /* Sin un solo desvío, de volumen ni de rendimiento, no se fuerza un texto
       por bloque: una frase lo dice y la vista panorámica no se dibuja. */
    out.neutro = !distintos && !out.extras.length;
    if (!out.insight.length) {
      out.insight.push(cand.length
        ? 'Reparte el reloj como la competencia, de los dos lados: lo que lo distingue es cuánto rinde en algunas franjas.'
        : 'Ni el reparto del reloj ni el rendimiento por franja lo separan de la competencia: el reloj no es un rasgo de este equipo.');
    }
    return out;
  }

  /** Las barras de un lado: volumen por franja (trazo = la competencia) y el rendimiento al lado. PURA. */
  function relojBarras(acc, L, lado) {
    const rep = relojReparto(acc), repL = L ? relojReparto(L) : null;
    const celdas = relojCeldas(acc, L);
    const escala = Math.max(10, Math.ceil(Math.max.apply(null, rep.concat(repL || []).filter(x => x != null)) / 10) * 10);
    const rinde = (x) => {
      const s = signoCelda(x, lado);
      const marca = s > 0 ? ' ▲' : s < 0 ? ' ▼' : '';
      const tono = s > 0 ? 'mm-pos tono-alto' : s < 0 ? 'mm-neg tono-bajo' : '';
      return `<span class="font-mono ${tono}" title="${lado === 'favor' ? 'Puntos por tiro de campo' : 'Puntos por tiro que le sacan'}${x.liga != null ? '; la competencia, ' + num(x.liga, 2) : ''}. ▲/▼ solo si se separa de la competencia con muestra.">${num(x.ppt, 2)}${marca}</span>`
        + `${x.liga != null ? ` <span class="dato-sec">(${num(x.liga, 2)})</span>` : ''} <span class="dato-sec">· eFG ${x.efg == null ? '—' : num(x.efg) + ' %'}</span>`;
    };
    const filas = celdas.slice(0, FRANJAS_RELOJ.length).map((x, i) => `<div class="reloj-fila" data-reloj-franja="${i}">
        <div class="flex flex-wrap items-baseline justify-between gap-x-2 text-[11px]">
          <span class="text-white whitespace-nowrap">${FRANJAS_RELOJ[i]} <span class="dato-sec">${esc(METODOLOGIA_RELOJ.franjas[i].nombre)}</span></span>
          <span class="whitespace-nowrap"><b class="font-mono text-white">${rep[i] == null ? '—' : num(rep[i]) + ' %'}</b>${repL && repL[i] != null ? ` <span class="dato-sec">(${num(repL[i])})</span>` : ''} · ${rinde(x)}</span>
        </div>
        <div class="reloj-barra" aria-hidden="true">
          <div class="reloj-barra-relleno" style="width:${rep[i] == null ? 0 : Math.min(100, 100 * rep[i] / escala).toFixed(1)}%"></div>
          ${repL && repL[i] != null ? `<div class="reloj-barra-liga" style="left:${Math.min(100, 100 * repL[i] / escala).toFixed(1)}%"></div>` : ''}
        </div>
      </div>`).join('');
    const aparte = celdas.slice(FRANJAS_RELOJ.length).filter(x => x.tiros > 0).map(x => `<div class="flex flex-wrap items-baseline justify-between gap-x-2 text-[11px] fila-tenue" title="${esc(FUERA_DE_FRANJA[x.k].glosa)}">
        <span class="whitespace-nowrap">${esc(FUERA_DE_FRANJA[x.k].label)}</span>
        <span class="whitespace-nowrap"><span class="font-mono">${x.conv}/${x.tiros}</span> · ${rinde(x)}</span>
      </div>`).join('');
    return `${filas}${aparte ? `<div class="mt-2 pt-1 border-t border-hairline/40 space-y-0.5">${aparte}</div>` : ''}`;
  }

  /** La card «Perfil de ritmo y ejecución» (punto 119). PURA. */
  function relojPerfilHtml(a) {
    if (!a || !a.muestra) return '';
    const tarjeta = (x) => `<div class="pbp-reloj-pieza rounded border border-hairline bg-surface2/40 p-2" data-reloj-arquetipo="${x.id}">
        <p class="text-xs text-white font-display uppercase tracking-wide">${x.emoji} ${esc(x.label)}</p>
        <p class="text-[11px] text-ink leading-snug mt-0.5">${esc(x.texto)}</p>
        <p class="text-[10px] dato-sec leading-snug mt-0.5">${esc(x.detalle)}</p>
      </div>`;
    const grupo = (titulo, lista, vacioTxt) => `<div class="min-w-0">
        <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">${titulo}</p>
        ${lista.length ? `<div class="space-y-2">${lista.map(tarjeta).join('')}</div>` : `<p class="text-[11px] text-muted">${vacioTxt}</p>`}
      </div>`;
    const falta = a.sinVara.length ? `<p class="text-[10px] dato-sec mt-2">Este paquete no trae los cuartiles de ${a.sinVara.map(k => FRANJAS_RELOJ[k]).join(' y ')}: esos arquetipos se evalúan con la próxima subida de los paquetes.</p>` : '';
    return `<div class="pbp-lectura mb-3" data-reloj-perfil="1">
        <p class="text-[10px] uppercase tracking-wider text-accent font-display mb-2">Perfil de ritmo y ejecución</p>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${grupo('En ataque · cuándo tira', a.ofensivos, 'Ninguna franja combina volumen alto con un rendimiento que se separe de la competencia.')}
          ${grupo('En defensa · cuándo le tiran', a.defensivos, 'Ninguna franja de su defensa se separa de la competencia.')}
        </div>
        ${falta}
        <p class="text-[10px] dato-sec mt-2 leading-snug">Volumen alto = el cuarto más alto de la competencia en esa franja. Rendimiento: puntos por tiro ajustados por muestra, desde ${num(SIGNIF_RELOJ, 2)} de diferencia con ${MIN_TIROS_SINTESIS} tiros o más. Puede calzar más de un arquetipo.</p>
      </div>`;
  }

  /* ------------------------------------------------------------------
     EL RELOJ EN EL MAPA DE TIRO (2026-10-18, pedido del club)

     El reloj se mudó de la pestaña Personalidad a la card de Mapa de tiro,
     y «desde dónde tira en cada franja» dejó de ser una cancha chica por
     familias: cada franja tiene el MAPA COMPLETO —zonas por eficiencia,
     hexágonos, diagnóstico, tabla enlazada y los círculos y cruces de cada
     tiro—. No hay un segundo mapa: `paqFranja` recorta el paquete a los
     tiros de esa franja (cada punto trae su código de reloj desde la ingesta
     del 2026-10-18) y re-agrega zonas y hexágonos, y eso se le pasa al MISMO
     `mapa()` de siempre. Lo que cambie en el mapa principal cambia en los
     tres.

     La vara de cada zona es la de la liga en esa zona con todas las franjas
     juntas: el paquete no trae la eficiencia de la liga por franja y zona.
     Se dice al pie.
     ------------------------------------------------------------------ */
  const COD_RO = 3, COD_FA = 4;
  const ZONA_FAMILIA = {};
  METODOLOGIA_RELOJ.familias.forEach((f) => { f.zonas.split('·').map(z => z.trim()).forEach((z) => { ZONA_FAMILIA[z] = f.id; }); });
  const valorDeZona = (z) => (/^Z1[0-4]$/.test(z) ? 3 : 2);
  /** El hexágono de un punto (lateral, fondo en metros): la misma fórmula que la ingesta (hexDe). */
  function hexDePunto(lateral, fondo) {
    const q = (Math.sqrt(3) / 3 * lateral - fondo / 3) / HEX_R, r = (2 / 3 * fondo) / HEX_R;
    let x = q, z = r, y = -x - z;
    let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
    const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
    return [rx, rz];
  }
  /** ¿Los puntos del paquete traen el código de reloj (6.º elemento)? */
  const conCodigoReloj = (paq) => {
    const pts = paq && paq.tiros && paq.tiros.detalle && paq.tiros.detalle.puntos;
    return !!(pts && Array.isArray(pts.favor) && pts.favor.length && pts.favor.every(p => Array.isArray(p) && p.length >= 6));
  };
  /** Zonas y hexágonos de una lista de puntos, con la forma de `detalle.favor`. */
  function agregarPuntos(lista, zonasOrden) {
    const zonas = {}, hex = {};
    lista.forEach((p) => {
      const z = zonasOrden[p[3]];
      if (!z) return;
      const pts = p[2] ? valorDeZona(z) : 0;
      const a = zonas[z] || (zonas[z] = { zona: z, i: 0, c: 0, p: 0 });
      a.i++; a.c += p[2] ? 1 : 0; a.p += pts;
      const h = hexDePunto(p[0] / 10, p[1] / 10), k = h[0] + ',' + h[1];
      const b = hex[k] || (hex[k] = [h[0], h[1], 0, 0, 0]);
      b[2]++; b[3] += p[2] ? 1 : 0; b[4] += pts;
    });
    return {
      zonas: Object.keys(zonas).map((k) => { const a = zonas[k]; return { zona: a.zona, i: a.i, c: a.c, pct: Math.round(1000 * a.c / a.i) / 10, ppt: Math.round(1000 * a.p / a.i) / 1000 }; })
        .sort((x, y) => y.i - x.i),
      hex: Object.keys(hex).map(k => hex[k]),
    };
  }
  const cacheFranja = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /**
   * El paquete recortado a los tiros de UNA franja (0..2). PURA.
   * null si los puntos no traen el código de reloj.
   */
  function paqFranja(paq, k) {
    if (!conCodigoReloj(paq)) return null;
    const memo = cacheFranja ? (cacheFranja.get(paq) || {}) : {};
    if (memo[k]) return memo[k];
    const det = paq.tiros.detalle, pts = det.puntos, orden = pts.zonas || ZONAS;
    const fav = (pts.favor || []).filter(p => p[5] === k), con = (pts.contra || []).filter(p => p[5] === k);
    /* Los jugadores de la franja: sus tiros, re-agregados, para que el mapa
       de un jugador (card Tiro) también tenga su versión por franja. */
    const porJ = {};
    fav.forEach((p) => { if (p[4] >= 0) (porJ[p[4]] || (porJ[p[4]] = [])).push(p); });
    const pjDe = {};
    (det.jugadores || []).forEach((j) => { pjDe[String(j.id)] = j.pj || 0; });
    const jugadoresF = Object.keys(porJ).map((ix) => {
      const lista = porJ[ix], id = String((pts.ids || [])[Number(ix)]);
      const a = agregarPuntos(lista, orden);
      const c = lista.filter(p => p[2]).length, pt = lista.reduce((s2, p) => s2 + (p[2] ? valorDeZona(orden[p[3]]) : 0), 0);
      return { id: id, pj: pjDe[id] || 0, i: lista.length, c: c, ppt: Math.round(1000 * pt / lista.length) / 1000, dist: null,
        familias: {}, zonas: a.zonas, hex: a.hex };
    });
    const out = Object.assign({}, paq, {
      tiros: Object.assign({}, paq.tiros, {
        detalle: Object.assign({}, det, {
          favor: agregarPuntos(fav, orden), contra: agregarPuntos(con, orden), jugadores: jugadoresF,
          puntos: Object.assign({}, pts, { favor: fav, contra: con, sinUbicar: 0 }),
        }),
      }),
      franjaReloj: k,
    });
    memo[k] = out;
    if (cacheFranja) cacheFranja.set(paq, memo);
    return out;
  }

  /** Los tres mapas completos por franja. PURA. */
  function relojMapas(paq, opciones) {
    const o = opciones || {};
    if (!conCodigoReloj(paq)) {
      return '<p class="text-[11px] text-muted">Los mapas por franja necesitan la franja de cada tiro, que llega con la próxima subida de los paquetes.</p>';
    }
    const pts = paq.tiros.detalle.puntos;
    const conFranja = (pts.favor || []).filter(p => p[5] >= 0 && p[5] <= 2).length;
    const abreFranja = ['<div data-subcard="equipo.tiro.reloj-temprana">', '<div data-subcard="equipo.tiro.reloj-media">',
      '<div data-subcard="equipo.tiro.reloj-tardia">'];
    const mapas = FRANJAS_RELOJ.map((rotulo, k) => {
      const pf = paqFranja(paq, k);
      const fav = pf.tiros.detalle.puntos.favor;
      const c = fav.filter(p => p[2]).length, puntos = fav.reduce((a, p) => a + (p[2] ? valorDeZona((pts.zonas || ZONAS)[p[3]]) : 0), 0);
      const resumen = fav.length
        ? fav.length + ' tiros · ' + c + '/' + fav.length + ' · ' + num(puntos / fav.length, 2) + ' por tiro · ' + num(100 * fav.length / (conFranja || 1)) + ' % de sus tiros con reloj'
        : 'sin tiros';
      return `${abreFranja[k]}<details class="pbp-detalle pbp-sub mt-2" data-reloj-mapa-franja="${k}">
        <summary class="pbp-resumen text-[11px] uppercase tracking-wider text-accent cursor-pointer select-none">${rotulo} · ${esc(METODOLOGIA_RELOJ.franjas[k].nombre)} <span class="normal-case tracking-normal dato-sec">· ${esc(resumen)}</span></summary>
        <p class="text-[11px] text-muted mt-1 mb-2">${esc(METODOLOGIA_RELOJ.franjas[k].lectura)}</p>
        ${fav.length || (pf.tiros.detalle.puntos.contra || []).length ? mapa(pf, o.fijo ? { fijo: true, franja: k } : { sujeto: 'equipo', perspectiva: true, franja: k }) : vacio('Sin tiros en esta franja.')}
      </details></div>`;
    }).join('');
    const sinReloj = (pts.favor || []).filter(p => p[5] === COD_RO || p[5] === COD_FA || p[5] === -1).length;
    return `${mapas}
      <p class="text-[10px] dato-sec mt-2 leading-snug">Cada franja es el mapa completo de esos tiros: color por puntos por tiro contra la liga, C/I por zona, diagnóstico y, al tocar una zona, cada tiro (● convertido · ✕ errado). La vara es la liga en esa zona con todas las franjas juntas.${sinReloj ? ' ' + sinReloj + ' tiros (2da oportunidad, reinicio o sin reloj atribuible) no entran en ninguna franja.' : ''}</p>`;
  }

  /**
   * Las tendencias del reloj por zona: puntos altos, puntos de fuga y los
   * tres que más tiran en cada franja. PURA. null sin códigos de reloj.
   * Celda = franja × familia de zona, con el ajuste por muestra de siempre
   * (20 tiros de la liga) contra la liga en esa familia.
   */
  const MIN_TIROS_TENDENCIA = 15, SIGNIF_TENDENCIA = 0.05, MIN_TIROS_TOP = 5;
  function relojTendencias(paq) {
    if (!conCodigoReloj(paq)) return null;
    const pts = paq.tiros.detalle.puntos, orden = pts.zonas || ZONAS;
    const famLiga = (paq.liga && paq.liga.familias) || {};
    const celdas = [];
    const porFranja = FRANJAS_RELOJ.map(() => 0);
    const acc = {};
    (pts.favor || []).forEach((p) => {
      const k = p[5];
      if (!(k >= 0 && k <= 2)) return;
      porFranja[k]++;
      const z = orden[p[3]], f = ZONA_FAMILIA[z];
      if (!f) return;
      const a = acc[k + '|' + f] || (acc[k + '|' + f] = { k: k, fam: f, i: 0, c: 0, p: 0 });
      a.i++; if (p[2]) { a.c++; a.p += valorDeZona(z); }
    });
    Object.keys(acc).forEach((key) => {
      const a = acc[key], vara = famLiga[a.fam] && isFinite(famLiga[a.fam].ppt) ? famLiga[a.fam].ppt : null;
      const ppt = a.p / a.i;
      const delta = vara == null ? null : (a.p + K_EQUIPO * vara) / (a.i + K_EQUIPO) - vara;
      celdas.push(Object.assign(a, { ppt: ppt, vara: vara, delta: delta, share: porFranja[a.k] ? a.i / porFranja[a.k] : 0 }));
    });
    const altos = celdas.filter(x => x.delta != null && x.i >= MIN_TIROS_TENDENCIA && x.delta >= SIGNIF_TENDENCIA)
      .sort((a, b) => b.delta * b.i - a.delta * a.i).slice(0, 3);
    const fuga = celdas.filter(x => x.delta != null && x.i >= MIN_TIROS_TENDENCIA && x.delta <= -SIGNIF_TENDENCIA)
      .sort((a, b) => a.delta * a.i - b.delta * b.i).slice(0, 3)
      .map(x => Object.assign(x, { volumen: x.share >= 0.15 ? 'alto' : 'bajo' }));
    /* Top 3 de cada franja: quién toma esos tiros y desde dónde. */
    const ids = pts.ids || [];
    const jug = (paq.jugadores) || {};
    const top = FRANJAS_RELOJ.map((_, k) => {
      const porJ = {};
      (pts.favor || []).forEach((p) => {
        if (p[5] !== k || !(p[4] >= 0)) return;
        const j = porJ[p[4]] || (porJ[p[4]] = { i: 0, c: 0, p: 0, fam: {}, total: 0 });
        j.i++; if (p[2]) { j.c++; j.p += valorDeZona(orden[p[3]]); }
        const f = ZONA_FAMILIA[orden[p[3]]];
        if (f) j.fam[f] = (j.fam[f] || 0) + 1;
      });
      (pts.favor || []).forEach((p) => { if (porJ[p[4]] && p[5] >= 0 && p[5] <= 2) porJ[p[4]].total++; });
      return Object.keys(porJ).map((ix) => {
        const j = porJ[ix], id = ids[Number(ix)];
        const famTop = Object.keys(j.fam).sort((a, b) => j.fam[b] - j.fam[a])[0] || null;
        return { id: id, nombre: jug[id] && jug[id].n ? jug[id].n : String(id), i: j.i, c: j.c, ppt: j.p / j.i,
          familia: famTop, enFamilia: famTop ? j.fam[famTop] : 0, parte: j.total ? 100 * j.i / j.total : null };
      }).filter(x => x.i >= MIN_TIROS_TOP).sort((a, b) => b.i - a.i || String(a.nombre).localeCompare(String(b.nombre), 'es')).slice(0, 3);
    });
    return { altos: altos, fuga: fuga, top: top, porFranja: porFranja };
  }

  function relojTendenciasHtml(paq) {
    const t = relojTendencias(paq);
    if (!t) return '';
    const celda = (x) => `<b class="text-white">${FRANJAS_RELOJ[x.k]} · ${esc(familiaLabel(x.fam))}</b>: ${x.c}/${x.i}, ${num(x.ppt, 2)} por tiro contra ${num(x.vara, 2)} de la liga en esa zona`
      + ` <span class="dato-sec">(${num(100 * x.share, 0)} % de sus tiros de la franja)</span>`;
    const card = (titulo, tono, cuerpo, ayuda) => `<div class="pbp-reloj-pieza rounded border border-hairline bg-surface2/40 p-3 min-w-0" data-reloj-tendencia="${tono}">
        <p class="text-[10px] uppercase tracking-wider font-display mb-1 ${tono === 'altos' ? 'text-green-400' : tono === 'fuga' ? 'text-red-400' : 'text-accent'}">${titulo}</p>
        <p class="text-[10px] dato-sec leading-snug mb-2">${ayuda}</p>${cuerpo}</div>`;
    const lista = (items, fn, vacioTxt) => (items.length ? `<ul>${items.map(x => `<li class="text-[11px] text-ink leading-snug mb-1.5">${fn(x)}</li>`).join('')}</ul>` : `<p class="text-[11px] text-muted">${vacioTxt}</p>`);
    const altos = lista(t.altos, x => '▲ ' + celda(x) + '.', 'Ninguna franja y zona con muestra rinde claramente por encima de la liga.');
    const fuga = lista(t.fuga, x => '▼ ' + celda(x) + (x.volumen === 'alto'
      ? '. <span class="mm-neg">Mucho volumen con baja conversión: el desequilibrio más caro.</span>'
      : '. <span class="dato-sec">Poco volumen: se puede evitar sin tocar el plan.</span>'), 'Ninguna franja y zona con muestra cae claramente por debajo de la liga.');
    const top = t.top.map((lista3, k) => `<div class="mb-2"><p class="text-[11px] text-white mb-0.5">${FRANJAS_RELOJ[k]} · ${esc(METODOLOGIA_RELOJ.franjas[k].nombre)}</p>
        ${lista3.length ? `<ol class="list-decimal ml-4">${lista3.map(j => `<li class="text-[11px] text-ink leading-snug" title="${esc(j.nombre)}"><b class="text-white">${esc(apellido(j.nombre))}</b>
          <span class="font-mono">${j.c}/${j.i}</span> · ${num(j.ppt, 2)} por tiro${j.familia ? ' · más desde ' + esc(familiaLabel(j.familia).toLowerCase()) + ' (' + j.enFamilia + ')' : ''}
          <span class="dato-sec">· ${num(j.parte, 0)} % de sus tiros con reloj</span></li>`).join('')}</ol>`
          : `<p class="text-[11px] text-muted">Nadie con ${MIN_TIROS_TOP} tiros o más en esta franja.</p>`}</div>`).join('');
    return `<div class="grid grid-cols-1 lg:grid-cols-3 gap-3 mt-4" data-reloj-tendencias="1" data-subcard-de="equipo.tiro.tendencias-alto equipo.tiro.tendencias-fuga equipo.tiro.tendencias-top">
      <div data-subcard="equipo.tiro.tendencias-alto">${card('Puntos altos', 'altos', altos, 'Franja y zona donde más rinde, por volumen y por conversión: puntos por tiro ajustados por muestra contra la liga, con ' + MIN_TIROS_TENDENCIA + ' tiros o más.')}</div>
      <div data-subcard="equipo.tiro.tendencias-fuga">${card('Puntos de fuga', 'fuga', fuga, 'Donde cae la efectividad, ordenado por puntos perdidos contra lo esperado. Se separa el volumen alto (15 % o más de los tiros de la franja) del bajo.')}</div>
      <div data-subcard="equipo.tiro.tendencias-top">${card('Top 3 por zona y franja', 'top', top, 'Quién toma más tiros en cada franja, con su conversión y la zona desde donde más tira.')}</div>
    </div>`;
  }

  /** La parte del Scouting: la lectura por rasgo y quién tira temprano y tarde. PURA. */
  function relojLecturaScouting(paq) {
    try {
      paq = normalizarReloj(paq);
      const idn = relojIdentidad(paq), L = relojLiga(paq), q = relojQuienes(paq);
      if (!idn) return '';
      const lecturas = idn.rasgos.filter(r => LECTURA_RELOJ[r.id]).map(r => `<li class="text-[11px] text-ink leading-snug"><b>${esc(r.label)}</b> · ${esc(LECTURA_RELOJ[r.id](L))}</li>`).join('');
      const lista = (titulo, filas) => (filas.length ? `<div class="min-w-0 pbp-reloj-pieza">${subtitulo(titulo)}<ul>${filas.map(x => `<li class="text-[11px] text-ink leading-snug" title="${esc(x.nombre)}">
          <b class="text-white">${esc(apellido(x.nombre))}</b> · ${esc(x.label)} <span class="font-mono dato-sec">${x.conv}/${x.tiros} · ${num(x.porcion, 0)} % de sus tiros</span></li>`).join('')}</ul></div>` : '');
      const quienes = lista('Quién tira en los primeros 7 segundos', q.tempranos) + lista('Quién tira con el reloj encima', q.tardios);
      return `${lecturas ? `<div class="pbp-lectura pbp-reloj-pieza mb-3" data-reloj-lectura="1"><p class="text-[10px] uppercase tracking-wider text-muted mb-1">Lectura para defenderlo · decide el cuerpo técnico</p><ul>${lecturas}</ul></div>` : ''}
        ${quienes ? `<div class="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-3" data-reloj-quienes="1">${quienes}</div>` : ''}`;
    } catch (e) { return ''; }
  }

  /** El bloque del reloj en la card de Mapa de tiro (2026-10-18; antes vivía en Personalidad).
   *  Sin «reloj» en el paquete devuelve ''. PURA.
   *  @param {{identidad?: object, fijo?: boolean}} opciones  la identidad del índice: { PACE, 'RO%', 'PT3%' } → { f, p };
   *    `fijo` en Scouting: mapas en una sola vista, más la lectura para defenderlo. */
  function relojMapaTiro(paq, opciones) {
    try {
      const o = opciones || {};
      paq = normalizarReloj(paq);
      const r = paq && paq.reloj;
      if (!r || !relojValido(r.favor) || !relojValido(r.contra)) return '';
      const L = relojLiga(paq), idn = relojIdentidad(paq), s = relojSintesis(paq, o.identidad);
      const arq = relojArquetipos(paq), origen = relojOrigenBarras(r, L), mapas = relojMapas(paq, { fijo: !!o.fijo });
      let estado = '';
      if (!idn.muestra) estado = `<p class="text-[11px] text-yellow-400 mb-2">~ Muestra chica: ${idn.finales} finales con reloj (hacen falta ${idn.minimo}). Se muestra el reparto, sin síntesis.</p>`;
      else if (!idn.comparable) estado = '<p class="text-[11px] text-muted mb-2">Todavía no hay equipos suficientes con muestra para medir el reparto contra los cuartiles de la competencia: la síntesis mira solo el rendimiento por franja.</p>';
      const lista = (titulo, items, tono) => `<div class="min-w-0 pbp-reloj-pieza">
          <p class="text-[10px] uppercase tracking-wider font-display mb-1 ${tono}">${titulo}</p>
          ${items.length ? `<ul>${items.map(x => `<li class="text-[11px] text-ink leading-snug mb-1"><b>${esc(x.label || '')}</b>${x.label ? ' · ' : ''}${esc(x.detalle || x.texto)}</li>`).join('')}</ul>`
            : '<p class="text-[11px] text-muted">Ninguna franja se separa lo suficiente de la competencia.</p>'}
        </div>`;
      const sintesis = s && s.muestra ? `
        <div class="pbp-lectura pbp-reloj-pieza mt-4 mb-3" data-reloj-insight="1" data-subcard="equipo.tiro.reloj-insight">
          <p class="text-[10px] uppercase tracking-wider text-accent font-display mb-1">Insight del reloj</p>
          ${s.neutro ? s.insight.map(t => `<p class="text-xs text-ink leading-snug mb-1">${esc(t)}</p>`).join('')
            : `<ol class="space-y-2" data-reloj-bloques="1">${s.bloques.map(b => `<li data-reloj-bloque="${b.id}"${b.distinto ? '' : ' class="fila-tenue"'}>
                <p class="text-[11px] uppercase tracking-wider font-display ${b.distinto ? 'text-white' : 'text-muted'}">${esc(b.titulo)}</p>
                <p class="text-xs text-ink leading-snug"><b>Ataque</b> · ${esc(b.ataque)}</p>
                <p class="text-xs text-ink leading-snug"><b>Defensa</b> · ${esc(b.defensa)}</p>
                ${b.extra ? `<p class="text-xs text-ink leading-snug"><b>Juego armado</b> · ${esc(b.extra)}</p>` : ''}
              </li>`).join('')}</ol>
              ${s.extras.length ? `<div class="mt-2 pt-2 border-t border-hairline/40" data-reloj-extras="1">${s.extras.map(t => `<p class="text-xs text-ink leading-snug mb-1">${esc(t)}</p>`).join('')}</div>` : ''}`}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-3" data-reloj-armas="1" data-subcard="equipo.tiro.reloj-armas">
          ${lista('Sus armas del reloj', s.armas, 'text-green-400')}
          ${lista('Sus grietas del reloj', s.grietas, 'text-red-400')}
        </div>
        ${s.explotar.length || s.anular.length ? `<div data-subcard="equipo.tiro.reloj-recomendaciones"><div class="grid grid-cols-1 sm:grid-cols-2 gap-4" data-reloj-recomendacion="1">
          ${s.explotar.length ? lista('Para explotarle', s.explotar, 'text-accent') : ''}
          ${s.anular.length ? lista('Para anularle', s.anular, 'text-accent') : ''}
        </div>
        <p class="text-[10px] dato-sec mt-1">Es lectura de los números, no una orden: decide el cuerpo técnico.</p></div>` : ''}` : '';
      return `<div class="mt-6 pt-4 border-t border-hairline" data-reloj-mapa-tiro="1" data-subcard-de="equipo.tiro.reloj-perfil equipo.tiro.reloj-barras equipo.tiro.reloj-tablas equipo.tiro.reloj-origen equipo.tiro.reloj-temprana equipo.tiro.reloj-media equipo.tiro.reloj-tardia equipo.tiro.reloj-insight equipo.tiro.reloj-armas equipo.tiro.reloj-recomendaciones equipo.tiro.tendencias-alto equipo.tiro.tendencias-fuga equipo.tiro.tendencias-top">
        <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">Reloj de posesión · cuándo tira y cuándo le tiran</h4>
        <p class="text-[11px] text-muted mb-2 leading-snug">Tres franjas: 0-7 s (temprana), 8-17 s (media) y 18-24 s (tardía). La barra es la parte de sus finales (tiros y pérdidas) en cada franja; el trazo, la competencia. Al lado, puntos por tiro y eFG% (entre paréntesis, la competencia).</p>
        ${notaConvertido(paq)}
        ${o.fijo ? relojLecturaScouting(paq) : ''}
        <div data-subcard-de="equipo.tiro.reloj-perfil equipo.tiro.reloj-barras equipo.tiro.reloj-tablas equipo.tiro.reloj-origen">
        <div data-subcard="equipo.tiro.reloj-perfil">${estado}
        ${relojPerfilHtml(arq)}
        ${idn.rasgos.length ? `<div class="mb-2">${relojChips(idn.rasgos)}</div>` : ''}</div>
        <div data-subcard="equipo.tiro.reloj-barras">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div class="min-w-0 pbp-reloj-pieza" data-reloj-lado="favor">${subtitulo('Cuándo tira')}${relojBarras(r.favor, L, 'favor')}</div>
          <div class="min-w-0 pbp-reloj-pieza" data-reloj-lado="contra">${subtitulo('Cuándo le tiran')}${relojBarras(r.contra, L, 'contra')}</div>
        </div>
        <p class="text-[10px] dato-sec mt-1 leading-snug" data-reloj-leyenda="1">La barra de color representa el % de volumen del equipo; el marcador vertical (trazo) indica la media de la competencia.</p></div>
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-5 mt-3" data-reloj-tablas="1" data-subcard="equipo.tiro.reloj-tablas">
          <div class="min-w-0 pbp-reloj-pieza">${subtitulo('Cuándo tira · por franja')}${relojTabla(r.favor, L)}</div>
          <div class="min-w-0 pbp-reloj-pieza">${subtitulo('Cuándo le tiran · por franja')}${relojTabla(r.contra, L)}</div>
        </div>
        ${origen ? `<div class="min-w-0 pbp-reloj-pieza mt-3" data-reloj-origenes="1" data-subcard="equipo.tiro.reloj-origen">${subtitulo('Cómo nace la posesión · tiros de la primera opción')}${origen}</div>` : ''}
        </div>
        <div class="min-w-0 mt-4" data-reloj-lugar="1" data-subcard-de="equipo.tiro.reloj-temprana equipo.tiro.reloj-media equipo.tiro.reloj-tardia">${subtitulo('Desde dónde tira en cada franja · el mapa completo')}${mapas}</div>
        ${sintesis && !o.fijo ? sintesis : ''}
        ${relojTendenciasHtml(paq)}
        <p class="text-[10px] dato-sec mt-2 leading-snug">${NOTA_RELOJ} El rendimiento de una franja se ajusta por muestra y cuenta como desvío desde ${num(SIGNIF_RELOJ, 2)} puntos por tiro con ${MIN_TIROS_SINTESIS} tiros o más.</p>
        ${relojAyuda(L)}
      </div>`;
    } catch (e) { return ''; }
  }

  /** El lugar de una card de partido en el post-partido: 'partido-mapa', 'partido-momentum', 'partido-quintetos' o 'partido-reloj'. */
  function espacioPartido(equipo, partido, tipo, ctx) {
    const p = partido || {};
    const t = ['partido-curva', 'partido-mapa', 'partido-quintetos', 'partido-reloj', 'partido-rotaciones', 'partido-lectura', 'partido-plan-reloj', 'partido-conquien'].indexOf(tipo) !== -1 ? tipo : 'partido-momentum';
    const texto = { 'partido-curva': 'Cargando la curva del partido…', 'partido-mapa': 'Cargando el mapa de tiro del partido…', 'partido-momentum': 'Cargando la evolución del marcador…',
      'partido-quintetos': 'Cargando los quintetos del partido…', 'partido-reloj': 'Cargando el reloj de posesión del partido…',
      'partido-rotaciones': 'Cargando las rotaciones del partido…', 'partido-lectura': 'Cargando la lectura del cierre del set…',
      'partido-plan-reloj': 'Cargando la directriz del reloj…', 'partido-conquien': 'Cargando con quién se ganó…' }[t];
    /* `ctx`: lo que solo el box score sabe (generadores rivales, líderes de dobles, rebotes). */
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-tipo="${t}"
      data-pbp-partido="${esc(p.id || '')}" data-pbp-fecha="${esc(p.fecha || '')}" data-pbp-rival="${esc(p.rival || '')}"${ctx ? ` data-pbp-ctx="${esc(JSON.stringify(ctx))}"` : ''}>
      ${cargando(texto)}</div>`;
  }

  /* ============================================ QUINTETOS DE UN JUGADOR (PURO)

     La solapa Quintetos de la ficha del jugador (2026-10-26): las
     alineaciones de su equipo en las que ESTÁ él (quintetos, tríos y dúos,
     con la misma tabla que la card del equipo) y su On/Off: el Net por
     posesión del equipo con él en cancha contra sin él. Sale del mismo
     paquete; no se pide nada aparte. */
  function onOffDe(paq, id) {
    const R = paq && paq.rendimiento && paq.rendimiento.jugadores && paq.rendimiento.jugadores[id];
    if (!R || !Array.isArray(R.on) || !Array.isArray(R.off)) return null;
    const net = (t) => (t[3] > 0 && t[4] > 0 ? 100 * t[1] / t[3] - 100 * t[2] / t[4] : null);
    const on = net(R.on), off = net(R.off);
    return { minOn: R.on[0] / 60, minOff: R.off[0] / 60, netOn: on, netOff: off,
      dif: on != null && off != null ? on - off : null, pj: R.pjOnOff || R.pj || null };
  }
  function quintetosJugador(paq, nombre, equipo) {
    if (!paq || !paq.esquema) return vacio('Sin análisis de play-by-play.');
    const id = Object.keys(paq.jugadores || {}).find(k => norm(paq.jugadores[k].n) === norm(nombre));
    if (!id) return vacio('No aparece en los partidos con play-by-play de ' + esc(paq.equipo) + '.');
    const con = (lista) => (Array.isArray(lista) ? lista : []).filter(f => (f.ids || []).map(String).indexOf(String(id)) !== -1);
    const q = con(paq.quintetos), t = con(paq.trios), d = con(paq.duos);
    const oo = onOffDe(paq, id);
    const u = paq.umbrales || {};
    const V = typeof SGADD_RENDIMIENTO !== 'undefined' && SGADD_RENDIMIENTO.vista ? SGADD_RENDIMIENTO.vista : null;
    const tonoNet = (v) => (v == null ? 'info' : v >= 3 ? 'pos' : v <= -3 ? 'neg' : 'aviso');
    const fichas = oo && V ? `<div class="rend-raiz"><div class="rend-fichas">${[
      V.ficha({ label: 'On/Off Net', valor: oo.dif == null ? '—' : signo(oo.dif), sub: 'Net con él menos Net sin él, por 100 posesiones', tono: tonoNet(oo.dif) }),
      V.ficha({ label: 'Net con él', valor: oo.netOn == null ? '—' : signo(oo.netOn), sub: num(oo.minOn, 0) + ' min en cancha', tono: tonoNet(oo.netOn) }),
      V.ficha({ label: 'Net sin él', valor: oo.netOff == null ? '—' : signo(oo.netOff), sub: num(oo.minOff, 0) + ' min en el banco', tono: 'info' }),
      V.ficha({ label: 'Alineaciones', valor: String(q.length), sub: t.length + ' tríos · ' + d.length + ' dúos con él', tono: 'info' }),
    ].join('')}</div></div>` : '';
    /* LA MISMA LÓGICA QUE EQUIPOS (2026-12-05): con la cancha tramo a tramo,
       la ficha usa la card de unidades con él FIJO: muestra, 5 / tríos /
       dúos, mejor y más usado CON ÉL, fotos para sumar compañeros, con él
       contra sin él en la ventana, tabla con el mínimo y su fila arriba en
       las rotaciones. Las fichas de arriba siguen siendo el On/Off de la
       temporada del motor. Sin tramos, las tablas de siempre. */
    const U = moduloUnidades();
    const uni = U ? U.html(paq, U.estadoDe(equipo || paq.equipo, id), { equipo: equipo || paq.equipo || '', fijo: id }) : null;
    if (uni) {
      return `<div class="pbp-bloque" data-pbp-listo="1" data-subcard="quintetos.jugador">
      ${notaLaboratorio(paq)}
      ${fichas}
      ${seccion('q-jugador', 'Quintetos, tríos y dúos con él · mejor, más usado y a elección', uni.unidades, { abierta: true })}
      ${uni.rotaciones ? seccion('rot-jugador', 'Rotaciones · minuto a minuto (su fila, arriba)', uni.rotaciones, { abierta: true }) : ''}
    </div>`;
    }
    return `<div class="pbp-bloque" data-pbp-listo="1" data-subcard="quintetos.jugador">
      ${notaLaboratorio(paq)}
      ${fichas}
      ${seccion('q-jugador', 'Quintetos con él en cancha', tablaCombos(paq, q, 'Quinteto'), { abierta: true,
        nota: 'NET/pos: puntos a favor menos en contra cada 100 posesiones. Con ~ y atenuados, menos de ' + (u[5] || 15) + ' minutos juntos.' })}
      ${seccion('t-jugador', 'Tríos con él', tablaCombos(paq, t, 'Trío'))}
      ${seccion('d-jugador', 'Dúos con él · sus socios', tablaCombos(paq, d, 'Dúo'))}
    </div>`;
  }

  /* ------------------------------------------------------------------ vivo */

  function destino() {
    if (typeof SGADD === 'undefined' || !SGADD.CATALOGO || typeof SGADD_APP === 'undefined') return null;
    const p = (SGADD.CATALOGO.planillas || []).filter(x => x.id === SGADD_APP.estado.planillaId)[0];
    const club = (typeof CLUB !== 'undefined' && CLUB.estado && CLUB.estado.id) ? CLUB.estado.id : null;
    if (!p || !p.slug || !club) return null;
    return { club: club, slug: p.slug };
  }

  /** ¿La categoría abierta tiene la capa? La declara el servidor. */
  function activa() {
    if (typeof SGADD_APP === 'undefined') return false;
    const e = SGADD_APP.estado || {};
    /* El alcance tiene que ser el de la categoría ABIERTA: uno heredado de
       otra categoría no habilita nada. */
    if (e.alcancePlanilla && e.alcancePlanilla !== e.planillaId) return false;
    const a = e.alcance;
    return !!(a && Array.isArray(a.capas) && a.capas.indexOf(CAPA) !== -1 && destino());
  }

  const cargando = (t) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.cargando ? SGADD_UI.cargando(t) : 'Cargando…');

  /**
   * El lugar de una card de un equipo.
   * @param {string} tipo  'quintetos' (por defecto) o 'mapa' (el mapa de tiro con el reloj de posesión)
   * @param {string} propio  en Scouting, el otro lado del cruce (para «atacar / cerrar ahí»)
   */
  function espacio(equipo, contexto, propio, tipo, identidad) {
    const t = tipo === 'mapa' || tipo === 'rotaciones' ? tipo : 'quintetos';
    const id = identidad && t === 'mapa' ?` data-pbp-identidad="${esc(JSON.stringify(identidad))}"` : '';
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-contexto="${esc(contexto || 'equipo')}" data-pbp-tipo="${t}"${propio ? ` data-pbp-propio="${esc(propio)}"` : ''}${id}>
      ${cargando(t === 'mapa' ? 'Cargando el mapa de tiro…' : 'Cargando el análisis de play-by-play…')}</div>`;
  }
  /** El lugar de los quintetos de un jugador. */
  function espacioQuintetosJugador(nombre, equipo) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-quintetos-jugador="${esc(nombre)}">
      ${cargando('Cargando sus quintetos…')}</div>`;
  }
  /** El lugar del mapa de un jugador. */
  function espacioJugador(nombre, equipo) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-jugador="${esc(nombre)}">
      ${cargando('Cargando el mapa de tiro…')}</div>`;
  }

  /** El lugar del play-by-play dentro de la card de conclusiones (punto
      141). Arranca vacío: si el paquete no llega, la card queda con el
      box score y nada más. Sin jugador, son las del equipo. */
  function espacioConclusiones(equipo, jugador) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-tipo="conclusiones"${jugador ? ` data-pbp-concl-jugador="${esc(jugador)}"` : ''}></div>`;
  }

  /** El lugar de la card de Rendimiento de un jugador (punto 140). */
  function espacioRendimiento(nombre, equipo) {
    return `<div class="pbp-montaje" data-pbp-equipo="${esc(equipo)}" data-pbp-rendimiento="${esc(nombre)}">
      ${cargando('Cargando la card de Rendimiento…')}</div>`;
  }

  function pedir(equipo) {
    const d = destino();
    if (!d || typeof SGADD_DATA === 'undefined' || !SGADD_DATA.leerPbp) return Promise.reject(new Error('Sin backend.'));
    const k = d.club + '|' + d.slug + '|' + String(equipo).toUpperCase();
    if (!cache.has(k)) {
      /* Un paquete de las cuatro franjas de antes se convierte al leerlo. */
      cache.set(k, SGADD_DATA.leerPbp(d.club, d.slug, equipo).then(c => normalizarReloj(c.paquete))
        .catch((e) => { cache.delete(k); throw e; }));
    }
    return cache.get(k);
  }

  /* El paquete pintado de cada bloque: los conmutadores del mapa y la capa
     de tiros trabajan desde acá sin volver a pedir nada. */
  const paquetes = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  /* Devuelve una promesa que se cumple cuando TODOS los lugares montados
     terminaron (bien o mal): la ficha en PDF la espera antes de imprimir
     para que el mapa salga dibujado y no el cartel de «Cargando…». */
  /** La identidad que dejó la pestaña Mapa de tiro en el lugar; un JSON roto no tumba el bloque. */
  function leerIdentidad(nodo) {
    try { const t = nodo.getAttribute('data-pbp-identidad'); return t ? JSON.parse(t) : null; } catch (e) { return null; }
  }
  function montarPendientes(raiz) {
    const r = raiz || (typeof document !== 'undefined' ? document : null);
    if (!r || !r.querySelectorAll) return Promise.resolve();
    const tareas = [];
    r.querySelectorAll('.pbp-montaje:not([data-pbp-montado])').forEach((nodo) => {
      nodo.setAttribute('data-pbp-montado', '1');
      const nombreJugador = nodo.getAttribute('data-pbp-jugador');
      const nombreTramos = nodo.getAttribute('data-pbp-tramos');
      const nombreRendimiento = nodo.getAttribute('data-pbp-rendimiento');
      const nombreQuintetos = nodo.getAttribute('data-pbp-quintetos-jugador');
      const propio = nodo.getAttribute('data-pbp-propio');
      const tipo = nodo.getAttribute('data-pbp-tipo');
      const contexto = nodo.getAttribute('data-pbp-contexto');
      /* El paquete propio es opcional: sin él, la card sale igual y sin cruce. */
      tareas.push(Promise.all([pedir(nodo.getAttribute('data-pbp-equipo')), propio ? pedir(propio).catch(() => null) : null])
        .then(([paq, paqPropio]) => {
          if (!nodo.isConnected) return;
          const ctxPartido = (() => { try { const t = nodo.getAttribute('data-pbp-ctx'); return t ? JSON.parse(t) : null; } catch (e) { return null; } })();
          const pp = /^partido-/.test(tipo || '')
            ? partidoDe(paq, nodo.getAttribute('data-pbp-partido'), nodo.getAttribute('data-pbp-fecha'), nodo.getAttribute('data-pbp-rival'))
            : null;
          /* Lo que la vista del post-partido tomó del box se completa con el paquete (punto 198). */
          if (pp && typeof SGADD_POSTPARTIDO !== 'undefined' && nodo.closest) {
            try { SGADD_POSTPARTIDO.completar(nodo.closest('#detallePartido'), paq, pp); } catch (e) { /* queda lo del box */ }
          }
          if (tipo === 'conclusiones') {
            const C = typeof SGADD_CONCLUSIONES !== 'undefined' ? SGADD_CONCLUSIONES : null;
            const nj = nodo.getAttribute('data-pbp-concl-jugador');
            nodo.innerHTML = C ? C.pbpHtml(nj ? C.pbpJugador(paq, nj) : C.pbpEquipo(paq), !nj) : '';
            /* La filosofía del equipo: el box score ya la pintó; con el
               paquete se cruza con el play-by-play (v312). */
            const card = !nj && C && C.refinarFilosofia && nodo.closest ? nodo.closest('[data-conclusiones]') : null;
            const fil = card ? card.querySelector('[data-filosofia]') : null;
            if (fil) { try { C.refinarFilosofia(fil, paq); } catch (e) { /* queda la del box score */ } }
            return;
          }
          if (tipo === 'rival-cuartos') {
            nodo.innerHTML = cuartosCruzadoHtml(paq, paqPropio, nodo.getAttribute('data-pbp-equipo') || '', nodo.getAttribute('data-pbp-nombre-propio') || '');
            return;
          }
          if (tipo === 'rival-foda') {
            const f = fodaPbp(paq), card = nodo.closest ? nodo.closest('[data-bloque="foda"]') : null;
            if (card) ['F', 'O', 'D', 'A'].forEach((k) => {
              const ul = card.querySelector('[data-foda-pbp="' + k + '"]');
              if (ul) ul.innerHTML = f[k].map(t => '<li>' + (k === 'O' ? '◆' : k === 'D' ? '<span class="tono-bajo" style="color:#f87171">▼</span>' : '<span class="tono-alto" style="color:#4ade80">▲</span>') + ' ' + esc(t) + '</li>').join('');
            });
            nodo.remove();
            return;
          }
          if (tipo === 'rival-frias') {
            nodo.innerHTML = rivalFriasHtml(paq);
            /* La filosofía del rival: el box score ya la pintó; con su paquete se cruza (v313). */
            if (tipo === 'rival-frias' && typeof SGADD_CONCLUSIONES !== 'undefined' && SGADD_CONCLUSIONES.refinarFilosofia && nodo.closest) {
              const card = nodo.closest('[data-bloque="diagnostico"]');
              const fil = card ? card.querySelector('[data-filosofia]') : null;
              if (fil) { try { SGADD_CONCLUSIONES.refinarFilosofia(fil, paq); } catch (e) { /* queda la del box score */ } }
            }
            return;
          }
          /* El mapa del jugador lleva su barra de filtros (2026-11-27). */
          if (nombreJugador && !nombreTramos && !nombreQuintetos && !nombreRendimiento) { pintarJugador(nodo, paq); return; }
          nodo.innerHTML = nombreTramos ? relojTramosAdn(paq, nombreTramos)
            : nombreQuintetos ? quintetosJugador(paq, nombreQuintetos, nodo.getAttribute('data-pbp-equipo') || '')
            : nombreRendimiento ? (typeof SGADD_RENDIMIENTO !== 'undefined' ? SGADD_RENDIMIENTO.html(paq, nombreRendimiento) : '')
            : nombreJugador ? jugador(paq, nombreJugador)
            : tipo === 'partido-mapa' ? mapaPartido(paq, pp)
            : tipo === 'partido-curva' ? curvaPartido(paq, pp)
            : tipo === 'partido-momentum' ? momentumPartido(paq, pp, ctxPartido, { sinGrafico: true })
            : tipo === 'partido-conquien' ? conQuienPartido(paq, pp, nodo.getAttribute('data-pbp-equipo') || '')
            : tipo === 'partido-rotaciones' ? rotacionesPartido(paq, pp, ctxPartido)
            : tipo === 'partido-lectura' ? lecturaPartido(paq, pp, ctxPartido)
            : tipo === 'partido-plan-reloj' ? planRelojHtml(paq, pp)
            : tipo === 'partido-quintetos' ? quintetosPartido(paq, pp)
            : tipo === 'partido-reloj' ? relojPartido(paq, pp)
            : tipo === 'rotaciones' ? rotacionesCard(paq)
            : tipo === 'mapa' ? mapaCard(paq, { propio: paqPropio, fijo: contexto === 'scouting', identidad: leerIdentidad(nodo) }) : html(paq, { contexto: contexto, equipo: nodo.getAttribute('data-pbp-equipo') || '' });
          /* Post-partido sin datos del play-by-play: la sección no se muestra (v331). */
          if (/^partido-/.test(tipo || '') && sinDatosPartido(nodo)) {
            const vivo = nodo.isConnected;
            quitarSeccionPartido(nodo, tipo);
            if (vivo && !pp && typeof equiposRespaldoBox === 'function') equiposRespaldoBox();
            return;
          }
          activar(nodo, paq);
        }).catch((e) => {
          if (/^partido-/.test(tipo || '')) {
            /* El respaldo es para «no hay paquete»: con un 5xx o sin red el
               paquete puede estar, y mostrar el de box score sería mentir. El
               nodo se mira ANTES de sacarlo: si ya no estaba, es otro partido. */
            const vivo = nodo.isConnected;
            quitarSeccionPartido(nodo, tipo);
            if (vivo && e && e.codigo === 'SIN_DATOS' && typeof equiposRespaldoBox === 'function') equiposRespaldoBox();
            return;
          }
          if (!nodo.isConnected) return;
          if (nombreTramos || tipo === 'conclusiones' || tipo === 'rival-frias' || tipo === 'rival-foda' || tipo === 'rival-cuartos') { nodo.innerHTML = ''; return; }
          nodo.innerHTML = vacio(esc(e && e.message ? e.message : 'No se pudo cargar el análisis.'));
        }));
    });
    return Promise.all(tareas);
  }

  /** ¿El lugar quedó solo con el aviso de «sin datos»? Entonces no se muestra. */
  function sinDatosPartido(nodo) {
    const h = String(nodo.innerHTML || '');
    if (!h.trim()) return true;
    return h.indexOf('data-pbp-vacio') !== -1 && (h.match(/<p[\s>]/g) || []).length === 1 && h.indexOf('<svg') === -1 && h.indexOf('<table') === -1;
  }
  function quitarSeccionPartido(nodo, tipo) {
    const caja = tipo !== 'partido-plan-reloj' && nodo.closest ? nodo.closest('.mb-6[id]') : null;
    const detalle = nodo.closest ? nodo.closest('#detallePartido') : null;
    (caja || nodo).remove();
    /* Sin contenido no queda un «Detalle» ni una card vacíos (punto 198). */
    if (detalle && typeof SGADD_POSTPARTIDO !== 'undefined') SGADD_POSTPARTIDO.podar(detalle);
  }

  /* -------------------------------------------------------- interacción */

  function resaltarZona(caja, zona, encendido) {
    if (!caja || !zona) return;
    caja.querySelectorAll('[data-pbp-zona="' + zona + '"]').forEach(el => el.classList.toggle('pbp-activa', encendido));
  }

  /** Dibuja los tiros de una zona (o limpia la capa) y dice cuántos son. */
  function pintarTiros(caja, paq, zona) {
    if (!caja) return;
    const g = caja.querySelector('.pbp-capa-tiros');
    const ley = caja.querySelector('.pbp-capa-leyenda');
    if (!zona || !paq) {
      if (g) g.innerHTML = '';
      if (ley) ley.textContent = '';
      return;
    }
    const fr = caja.getAttribute('data-pbp-franja');
    const fuente = fr !== null && fr !== '' ? (paqFranja(paq, Number(fr)) || paq) : paq;
    const r = capaTiros(fuente, caja.getAttribute('data-pbp-sujeto'), zona);
    if (g) g.innerHTML = r.svg;
    if (ley) {
      ley.textContent = r.disponible
        ? zona + ' · ' + (NOMBRES_ZONA[zona] || '') + ': ● ' + r.convertidos + ' convertidos · ✕ ' + r.errados + ' errados'
        : '';
    }
  }

  function tooltip(nodo) {
    let t = nodo.querySelector(':scope > .pbp-tip');
    if (!t) {
      t = document.createElement('div');
      t.className = 'pbp-tip';
      t.hidden = true;
      nodo.appendChild(t);
    }
    return t;
  }

  /**
   * La interactividad de un bloque montado, UNA vez por nodo y por
   * delegación: un cambio de vista reemplaza el mapa entero y no hay nada
   * que reenganchar.
   */
  function activar(nodo, paq) {
    if (paq && paquetes && nodo) paquetes.set(nodo, paq);
    if (!nodo || !nodo.addEventListener || nodo.getAttribute('data-pbp-activo')) return;
    nodo.setAttribute('data-pbp-activo', '1');
    const cerca = (ev, sel) => (ev.target && ev.target.closest ? ev.target.closest(sel) : null);
    const cajaDe = (el) => (el.closest ? el.closest('.pbp-mapa-caja') : null);
    const paqueteDe = () => (paquetes ? paquetes.get(nodo) : null);

    const encender = (ev) => {
      const el = cerca(ev, '[data-pbp-zona]');
      if (!el) return;
      const caja = cajaDe(el);
      const zona = el.getAttribute('data-pbp-zona');
      const fija = caja && caja.getAttribute('data-pbp-fija');
      if (fija && fija !== zona) resaltarZona(caja, fija, false);
      resaltarZona(caja, zona, true);
      pintarTiros(caja, paqueteDe(), zona);
    };
    const apagar = (ev) => {
      const el = cerca(ev, '[data-pbp-zona]');
      if (!el) return;
      const caja = cajaDe(el);
      const zona = el.getAttribute('data-pbp-zona');
      const fija = caja && caja.getAttribute('data-pbp-fija');
      /* Una zona FIJADA con un toque no se apaga al salir el mouse, y al
         dejar otra zona la capa vuelve a la fijada. */
      if (fija === zona) return;
      resaltarZona(caja, zona, false);
      if (fija) { resaltarZona(caja, fija, true); pintarTiros(caja, paqueteDe(), fija); } else pintarTiros(caja, null, null);
    };
    nodo.addEventListener('mouseover', encender);
    nodo.addEventListener('mouseout', apagar);
    nodo.addEventListener('focusin', encender);
    nodo.addEventListener('focusout', apagar);

    /* La barra de filtros del mapa del jugador (2026-11-27). */
    /* Las unidades a elección (punto 187) se atienden desde estos mismos
       handlers: un listener por tipo en el nodo, como el resto. */
    const unidades = (ev) => { const U = moduloUnidades(); return !!(U && U.manejar && U.manejar(ev, nodo, paqueteDe)); };
    nodo.addEventListener('change', (ev) => {
      if (unidades(ev)) return;
      const sel = cerca(ev, '[data-pbp-jfiltro]');
      if (!sel) return;
      const c = {}; c[sel.getAttribute('data-pbp-jfiltro')] = sel.value;
      cambiarFiltroJugador(nodo, c);
    });
    nodo.addEventListener('click', (ev) => {
      if (unidades(ev)) return;
      const C = moduloConQuien();
      if (C && C.manejar(ev, nodo, paqueteDe)) return;
      const ven = cerca(ev, '[data-pbp-jventana]');
      if (ven) { cambiarFiltroJugador(nodo, { n: Number(ven.getAttribute('data-pbp-jventana')) }); return; }
      const acc = cerca(ev, '[data-pbp-accion]');
      if (acc) {
        const caja = cajaDe(acc);
        const entrada = paqueteDe();
        if (!caja || !entrada) return;
        const partes = acc.getAttribute('data-pbp-accion').split(':');
        const op = {
          sujeto: caja.getAttribute('data-pbp-sujeto'), vista: caja.getAttribute('data-pbp-vista'),
          metrica: caja.getAttribute('data-pbp-metrica'), diag: caja.getAttribute('data-pbp-diag') === '1',
          perspectiva: caja.getAttribute('data-pbp-perspectiva') === '1',
        };
        op[partes[0]] = partes[0] === 'diag' ? partes[1] === '1' : partes[1];
        /* Un mapa de una franja del reloj se vuelve a dibujar con su franja. */
        const fr = caja.getAttribute('data-pbp-franja');
        if (fr !== null && fr !== '') {
          op.franja = Number(fr);
          caja.outerHTML = mapa(paqFranja(entrada, op.franja) || entrada, op);
        } else caja.outerHTML = mapa(entrada, op);
        tooltip(nodo).hidden = true;
        return;
      }
      const el = cerca(ev, '[data-pbp-zona]');
      if (!el) return;
      const caja = cajaDe(el);
      if (!caja) return;
      const zona = el.getAttribute('data-pbp-zona');
      const antes = caja.getAttribute('data-pbp-fija');
      if (antes) resaltarZona(caja, antes, false);
      if (antes === zona) {
        caja.removeAttribute('data-pbp-fija');
        pintarTiros(caja, null, null);
      } else {
        caja.setAttribute('data-pbp-fija', zona);
        resaltarZona(caja, zona, true);
        pintarTiros(caja, paqueteDe(), zona);
      }
    });
    nodo.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const fila = cerca(ev, 'tr[data-pbp-zona], .pbp-zona-chip[data-pbp-zona]');
      if (!fila) return;
      ev.preventDefault();
      fila.click();
    });

    /* Tooltip propio: el `title` del SVG tarda un segundo y en táctil no
       aparece. Este sigue al puntero; el `title` queda para lectores. */
    nodo.addEventListener('mousemove', (ev) => {
      const el = cerca(ev, '[data-pbp-tip]');
      const t = tooltip(nodo);
      if (!el) { t.hidden = true; return; }
      const fila = el.closest('[data-pbp-fila]');
      let texto = (fila ? fila.getAttribute('data-pbp-fila') + ' · ' : '') + el.getAttribute('data-pbp-tip');
      /* En la vista de hexágonos los polígonos de zona van ARRIBA (son los
         que se enlazan con la tabla) y tapan al hexágono: se busca el que
         está debajo del puntero y el tooltip dice los dos. */
      if (el.classList && el.classList.contains('pbp-zona') && document.elementsFromPoint) {
        const hex = document.elementsFromPoint(ev.clientX, ev.clientY).filter(x => x.classList && x.classList.contains('pbp-hex'))[0];
        if (hex) texto = hex.getAttribute('data-pbp-tip') + ' — ' + el.getAttribute('data-pbp-zona') + ' · ' + (NOMBRES_ZONA[el.getAttribute('data-pbp-zona')] || '');
      }
      t.textContent = texto;
      const caja = nodo.getBoundingClientRect();
      t.style.left = Math.max(0, Math.min(ev.clientX - caja.left + 12, caja.width - 240)) + 'px';
      t.style.top = (ev.clientY - caja.top + 14) + 'px';
      t.hidden = false;
    });
    nodo.addEventListener('mouseleave', () => { tooltip(nodo).hidden = true; });
  }

  /* Al imprimir se abren todas las secciones: un <details> cerrado no sale
     en el papel. Se devuelven como estaban.
     Las tarjetas de baches van aparte: el Momentum del post-partido no
     vive dentro de un `.pbp-bloque`. */
  if (typeof window !== 'undefined' && window.addEventListener && typeof document !== 'undefined') {
    let cerradas = [];
    window.addEventListener('beforeprint', () => {
      cerradas = Array.prototype.slice.call(document.querySelectorAll('.pbp-bloque details:not([open]), details.bache-card:not([open]), details.bache-card details:not([open]), details.ci-bvm:not([open])'));
      cerradas.forEach(d => d.setAttribute('open', ''));
    });
    window.addEventListener('afterprint', () => { cerradas.forEach(d => d.removeAttribute('open')); cerradas = []; });
  }

  return {
    CAPA, NOMBRES_ZONA, FAMILIAS, ZONAS, GEOMETRIA, MIN_LIGA_HEX,
    html, mapaCard, jugador, jugadorVista, paqFiltrado, partidosDelFiltro, filtroJugador, barraFiltroJugador, VENTANAS_JUGADOR, mapa, capaTiros, bloqueSecciones, tieneSecciones, geometriaZonas, zonaGeometrica,
    rotacionesCard, diagnosticoZonas, diagnosticoJugador, cruceZonas, diagnosticoRival, rivalFriasHtml, espacioRival, fodaPbp, cuartosPatrones, juegoPorCuartoHtml, cuartosCruzadoHtml, espacioCuartos, marcasDiagnostico, lecturaTactica, colorDelta, varaHex,
    activa, espacio, espacioJugador, espacioQuintetosJugador, quintetosJugador, onOffDe, espacioRendimiento, espacioConclusiones, montarPendientes, activar, apellido, pedir, _cache: cache,
    partidoDe, mapaPartido, momentumPartido, curvaPartido, quintetosPartido, conQuienPartido, espacioPartido, MIN_TIROS_DIAGNOSTICO,
    quiebres, quiebresHtml, bachesDe, bachesHtml, parcialesDeBaches, clavesDeParciales, causasDe, quintetoNuestro, ordenTramos, anotadoresEn, rotacionesDe, rotacionesPartido, cierreDelSet, cierreHtml, pinturaRival, pinturaHtml, lecturaPartido, planRelojHtml, canchaEnVentana, periodoDeT,
    relojTabla, relojIdentidad, relojPerfilJugador, relojEquipo, relojJugador, relojPartido, relojReparto, FRANJAS_RELOJ,
    relojScouting, relojQuienes, relojMetodologiaHtml, relojAyuda, METODOLOGIA_RELOJ, RELOJ_MINIMOS, FUERA_DE_FRANJA,
    relojSintesis, relojBarras, relojMapaTiro, relojCeldas, relojMapas, relojTendencias, relojTendenciasHtml, paqFranja,
    relojLecturaScouting, relojFormaVieja, conCodigoReloj, hexDePunto, normalizarReloj, relojJugadorFranjas, AVISO_CONVERTIDO,
    TRAMOS_JUGADOR, ACCIONES_TRAMO, TRAMO_MIN, relojTramosJugador, relojTramosHtml, relojTramosAdn, relojTramosChips, espacioTramos, tonoTramo,
    relojArquetipos, relojDesglose, relojOrigenBarras, ARQUETIPOS_RELOJ, BLOQUES_RELOJ,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_PBP;
