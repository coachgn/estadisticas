/* =====================================================================
   SGADD · LAS CUENTAS DE BOX SCORE · la vista (punto 196)

   Lo que sale de la planilla: la pestaña Plantel de TODAS las cuentas
   (jugadores para tocar y minutos partido a partido) y, sin la capa, Tiro,
   el post-partido y Ciclos. El cálculo es de `sgadd-box.js`; quién ve qué lo
   decide `SGADD_PBP.activa()` en cada pantalla, no este módulo.

   No nombra lo que la cuenta no tiene: cada card dice qué muestra.
   ===================================================================== */
const SGADD_BOXUI = (function () {
  'use strict';

  const motor = () => (typeof SGADD_BOX !== 'undefined') ? SGADD_BOX : require('./sgadd-box.js');
  const core = () => (typeof SGADD !== 'undefined') ? SGADD : require('./sgadd-core.js');
  const esc = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.esc) ? SGADD_UI.esc(v)
    : String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /* Como `SGADD_UI.escJs`: ya escapa para el atributo. No volver a pasarlo por `esc`. */
  const escJs = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.escJs) ? SGADD_UI.escJs(v)
    : esc(String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")).replace(/'/g, '&#39;');

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const f0 = (v) => esNum(v) ? String(Math.round(v)) : '—';
  const f1 = (v) => esNum(v) ? (Math.round(v * 10) / 10).toFixed(1).replace('.', ',') : '—';
  const signo = (v, d) => !esNum(v) ? '—' : (Number(v.toFixed(d === 0 ? 0 : 1)) > 0 ? '+' : Number(v.toFixed(d === 0 ? 0 : 1)) < 0 ? '−' : '') + (d === 0 ? f0(Math.abs(v)) : f1(Math.abs(v)));
  const pct = (v) => esNum(v) ? Math.round(v * 100) + ' %' : '—';
  const dia = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? m[3] + '/' + m[2] : ''; };

  /* Nunca solo color: cada número con tono lleva su glifo. */
  const tonoDe = (v) => !esNum(v) || Math.abs(v) < 0.5 ? 'nulo' : v > 0 ? 'pos' : 'neg';
  const GLIFO = { pos: '▲', neg: '▼', nulo: '' };
  const valor = (v, texto, sinColor) => {
    const t = sinColor ? 'nulo' : tonoDe(v);
    return '<b class="box-v rend-t-' + t + '">' + (GLIFO[t] ? '<i aria-hidden="true">' + GLIFO[t] + '</i> ' : '') + texto + '</b>';
  };
  const barra = (v, max) => '<span class="dbar" aria-hidden="true"><span class="dbar-r ' + (v > 0 ? 'dbar-pos' : v < 0 ? 'dbar-neg' : 'dbar-neu')
    + '" style="width:' + Math.min(50, max > 0 ? 50 * Math.abs(v) / max : 0).toFixed(1) + '%"></span></span>';

  const card = (o, titulo, cuerpo) => '<div class="rend-card rend-raiz box-card' + (o.ancho ? ' rend-ancho' : '') + '"'
    + (o.subcard ? ` data-subcard="${esc(o.subcard)}"` : '') + '><h5 class="rend-card-t">' + esc(titulo) + '</h5>' + cuerpo + '</div>';
  const grilla = (cards) => '<div class="rend-raiz"><div class="rend-grid">' + cards + '</div></div>';
  /* `data-box-vacio`: una card que solo tiene el motivo no se puede tildar en el PDF. */
  const vacio = (t) => '<p class="rend-mini" data-box-vacio="1">' + esc(t) + '</p>';
  /* Lo de poca muestra va plegado; en el papel no sale y se dice cuántos son. */
  const plegado = (n, cuerpo, titulo, papel) => !n ? '' : '<details class="box-pocos"><summary>' + titulo + ' (' + n + ')</summary>' + cuerpo + '</details>'
    + '<p class="rend-mini box-papel">' + n + (n === 1 ? ' jugador ' : ' jugadores ') + papel + ' no se ' + (n === 1 ? 'lista.' : 'listan.') + '</p>';
  const tabla = (cab, filas, clase) => '<div class="scrollbox"><table class="box-tabla' + (clase ? ' ' + clase : '') + '"><thead><tr>' + cab.map((c) => '<th scope="col">' + c + '</th>').join('')
    + '</tr></thead><tbody>' + filas + '</tbody></table></div>';

  /* ===================================================== LA SELECCIÓN */

  /* Con menos de 3 partidos de un lado, «cuánto juega cuando se gana» no se compara. */
  const MIN_LADO = 3;
  const MAX_ELEGIDOS = 5;
  const POCOS_MINUTOS = 10;
  const piso = () => (typeof SGADD_CHARTS !== 'undefined' && esNum(SGADD_CHARTS.MIN_SCATTER)) ? SGADD_CHARTS.MIN_SCATTER : POCOS_MINUTOS;
  const unidades = () => (typeof SGADD_UNIDADES !== 'undefined') ? SGADD_UNIDADES : require('./sgadd-unidades.js');

  /* En memoria y por categoría y equipo: la elección de uno no pasa a otro. */
  const estados = new Map();
  let ultimo = null;   // lo que está pintado en pantalla
  let papel = 0;
  const claveEstado = (e) => ((typeof SGADD_APP !== 'undefined' && SGADD_APP.estado && SGADD_APP.estado.planillaId) || '') + '|' + e.clave;
  function estadoDe(e) {
    const k = claveEstado(e);
    if (!estados.has(k)) estados.set(k, { sel: [], n: 0, res: '', tabla: false });
    return estados.get(k);
  }
  /* El PDF no depende de lo que se haya tocado en la pantalla. */
  const enPapel = () => papel > 0 || !!(typeof document !== 'undefined' && document.body && document.body.classList
    && document.body.classList.contains('modo-resumen-papel'));
  function conPapel(fn) { papel++; try { return fn(); } finally { papel--; } }
  const elegidos = () => (ultimo && !enPapel()) ? estadoDe(ultimo.e).sel.slice() : [];

  const boton = (o) => '<button type="button" class="' + o.clase + '" data-pl="' + esc(o.id) + '"'
    + (o.pulsado === undefined ? '' : ' aria-pressed="' + (o.pulsado ? 'true' : 'false') + '"')
    + (o.apagado ? ' disabled' : '') + (o.titulo ? ' title="' + esc(o.titulo) + '"' : '')
    + (o.aria ? ' aria-label="' + esc(o.aria) + '"' : '') + ' onclick="' + o.al + '">' + o.cuerpo + '</button>';

  const corto = (nombre) => unidades().nombreCorto(nombre);
  const circulo = (nombre, equipo) => {
    const d = typeof torneoDorsal === 'function' ? torneoDorsal(nombre, equipo) : null;
    const f = typeof torneoFotoJugador === 'function' ? torneoFotoJugador(nombre, equipo) : null;
    const G = typeof SGADD_CHARTS !== 'undefined' ? SGADD_CHARTS : require('./sgadd-charts.js');
    return unidades().avatarHtml(nombre, d === null ? '' : d, f, '', G.inicialesJugador(nombre));
  };
  const lleno = () => 'Ya hay ' + MAX_ELEGIDOS + ': sacá uno para sumar otro.';
  const cuentaDe = (n) => n >= MAX_ELEGIDOS ? lleno() : n + ' de ' + MAX_ELEGIDOS + ' elegidos';
  /* Con una muestra en la barra, el rival se lee del índice entero. */
  const completoDe = (idx) => (idx && idx.__muestra && typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) ? SGADD_APP.estado.idx : null;
  const plantelDe = (o) => (o.idx.liga && o.idx.liga.jugadoresPorEquipo && o.idx.liga.jugadoresPorEquipo.get(o.e.clave)) || o.e.jugadores || [];
  const tabActual = () => (typeof EQUIPOS !== 'undefined') ? EQUIPOS.tab : null;
  const enWidget = () => { const t = tabActual(); return !!t && t !== 'plantel' && t !== 'pbp-tiro'; };
  /* Si lo abierto es una fase y no la temporada (la regular, o su total cuando
     el libro la parte en torneos), no se le dice «Temporada». */
  function esFase() {
    const est = typeof SGADD_APP !== 'undefined' ? SGADD_APP.estado : null;
    if (!est || !est.fase) return false;
    if (!/REGULAR|TOTAL/i.test(est.fase)) return true;
    const total = core().TORNEO_TOTAL;
    return !!est.hojas && est.torneo !== total
      && core().combinacionesTorneoFase(est.hojas).some(c => c.fase === est.fase && c.torneo === total);
  }
  const nombreTramo = () => esFase() ? 'Esta fase' : 'Temporada';
  /* Fuera del bloque que se reemplaza, para que el lector lo anuncie. */
  const aviso = (id, t) => '<p class="pl-sr" id="' + id + '" role="status" aria-live="polite">' + esc(t) + '</p>';

  /* Los jugadores para tocar, con el formato de Quintetos. Los que casi no
     juegan van atenuados, nunca escondidos. */
  function chips(datos, sel, equipo) {
    const uno = (j) => {
      const on = sel.indexOf(j.clave) !== -1;
      const min = j.min === null ? 'sin minutos en estos partidos' : f1(j.min) + ' min por partido';
      return boton({ id: 'jug:' + j.clave, pulsado: on, aria: j.nombre + ' · ' + min, titulo: j.nombre + ' · ' + min,
        clase: 'uni-jug' + (on ? ' uni-jug-on' : '') + (j.min === null || j.min < piso() ? ' pl-poco' : ''),
        al: "SGADD_BOXUI.elegir('" + escJs(j.clave) + "')",
        cuerpo: circulo(j.nombre, equipo) + '<span class="uni-jug-n">' + esc(corto(j.nombre)) + '</span>' });
    };
    return '<div class="uni-plantel" role="group" aria-label="Jugadores: tocá para elegir">' + datos.jugadores.map(uno).join('') + '</div>'
      + '<div class="uni-acciones no-imprimir">' + boton({ id: 'lim', clase: 'uni-btn', apagado: !sel.length, al: 'SGADD_BOXUI.limpiar()', cuerpo: 'Limpiar' })
      + '<span class="rend-mini pl-cuenta">' + cuentaDe(sel.length) + '</span></div>';
  }

  /* ===================================================== EQUIPOS · PLANTEL */

  const ficha = (l, v, s) => '<div class="rend-ficha rend-t-info"><div class="rend-ficha-l">' + l + '</div><div class="rend-ficha-v">' + v
    + '</div><div class="rend-ficha-s">' + s + '</div></div>';
  const cuantos = (n) => n + (n === 1 ? ' partido' : ' partidos');

  /* Puede faltar o estar cargada con otra fecha que `Base Datos E`: no cruza. */
  const sinPlanilla = (n) => n > 0 ? '<p class="rend-mini">' + (n === 1
    ? '1 partido no está contado: su planilla de jugadores falta o tiene otra fecha.'
    : n + ' partidos no están contados: sus planillas de jugadores faltan o tienen otra fecha.') + '</p>' : '';

  const resumenMinutos = (d) => '<div class="rend-fichas">'
    + ficha('Los 5 que más juegan', pct(d.cinco), 'de los minutos')
    + ficha('Con 10 min o más', f1(d.de10.todos), 'por noche · ' + f1(d.de10.ganados) + ' en ganados, ' + f1(d.de10.perdidos) + ' en perdidos') + '</div>';

  function filtros(d, recortado) {
    const ventanas = recortado ? '<p class="rend-mini">Los partidos son los de la muestra elegida en la barra.</p>'
      : !motor().VENTANAS.some((n) => n && n < d.disponibles) ? ''
      : '<div class="uni-grupo" role="group" aria-label="Ventana de partidos" data-selector-ventana>' + motor().VENTANAS.filter((n) => n < d.disponibles).map((n) => boton({
        id: 'v:' + n, clase: 'uni-btn' + (d.n === n ? ' uni-btn-on' : ''), pulsado: d.n === n,
        al: 'SGADD_BOXUI.ventana(' + n + ')', cuerpo: n ? 'Últimos ' + n : nombreTramo() })).join('') + '</div>';
    const res = [['', 'Todos', d.contados], ['G', 'Ganados', d.ganados], ['P', 'Perdidos', d.perdidos]].map(([id, t, n]) => boton({
      id: 'r:' + id, clase: 'uni-btn' + (d.res === id ? ' uni-btn-on' : ''), pulsado: d.res === id, apagado: !n && d.res !== id,
      al: "SGADD_BOXUI.resultado('" + id + "')", cuerpo: t + ' (' + n + ')' })).join('');
    return '<div class="uni-barra no-imprimir">' + ventanas + '<div class="uni-grupo" role="group" aria-label="Resultado">' + res + '</div></div>';
  }

  const rotuloRecorte = (d, recortado) => (recortado ? 'Muestra de la barra' : d.n ? 'Últimos ' + d.n + ' del equipo' : nombreTramo())
    + (d.res === 'G' ? ' · ganados' : d.res === 'P' ? ' · perdidos' : '') + ' · ' + cuantos(d.partidos.length);

  const jugadorDelIndice = (idx, e, clave) => ((idx.liga && idx.liga.jugadores) || [])
    .find((j) => j.__clave === clave && core().claveEquipo(j['EQUIPO']) === e.clave) || null;
  const puedeFicha = (idx, e, clave) => typeof jugadoresSlug === 'function' && !!jugadorDelIndice(idx, e, clave);

  const tiroDe = (x) => x && x.i ? x.c + '/' + x.i : '—';
  const aciertoDe = (x) => x && x.i ? pct(x.c / x.i) + ' · convertidos/intentados' : 'sin intentos';

  function panelUno(d, j, recortado, conFicha) {
    const conDif = j.pjGanados >= MIN_LADO && j.pjPerdidos >= MIN_LADO;
    const sd = d.partidos.filter((p) => j.celdas[p.id] === 'sd').length;
    const sinMin = sd ? sd + ' sin minutos cargados' : '';
    return '<div class="pl-cab"><h6 class="pl-nombre">' + esc(j.nombre) + '</h6>'
      + (conFicha ? boton({ id: 'ficha', clase: 'box-boton', al: "SGADD_BOXUI.verFicha('" + escJs(j.clave) + "')", cuerpo: 'Ver su ficha' }) : '') + '</div>'
      + '<div class="rend-fichas">'
      + ficha('Min por partido', f1(j.min), j.pj ? 'jugó ' + j.pj + ' de ' + cuantos(d.partidos.length) + (sd ? ' · ' + sinMin : '') : sinMin || (d.partidos.some((p) => j.celdas[p.id] === 0) ? 'figura con 0 minutos' : 'no jugó en estos partidos'))
      + (recortado || d.disponibles <= 4 ? '' : ficha('Últimos 4 del equipo', f1(j.ult4.min), 'jugó ' + j.ult4.pj + ' de ' + d.ultimos4
        + (esFase() ? ' · en esta fase ' : ' · en la temporada ') + f1(j.temporada.min)))
      + ficha('En ganados', f1(j.ganados), 'min · ' + cuantos(j.pjGanados))
      + ficha('En perdidos', f1(j.perdidos), 'min · ' + cuantos(j.pjPerdidos))
      + ficha('Dobles', tiroDe(j.T2), aciertoDe(j.T2)) + ficha('Triples', tiroDe(j.T3), aciertoDe(j.T3)) + ficha('Libres', tiroDe(j.T1), aciertoDe(j.T1))
      + '</div>'
      + '<p class="rend-mini">' + (conDif ? 'En ganados contra en perdidos: ' + signo(j.ganados - j.perdidos) + ' min.'
        : 'La diferencia entre ganados y perdidos sale con ' + MIN_LADO + ' partidos de cada lado.') + '</p>';
  }

  function panelVarios(datos, sel, capa) {
    const s = motor().sumaPlantel(datos, sel);
    const parte = (l, x, u) => ficha(l, pct(x.pct), f0(x.suyo) + ' de ' + f0(x.equipo) + ' ' + u);
    return '<h6 class="pl-nombre">' + datos.jugadores.filter(j => sel.indexOf(j.clave) !== -1).map(j => esc(corto(j.nombre))).join(' + ') + '</h6>'
      + '<div class="rend-fichas">' + parte('Minutos', s.min, 'minutos-jugador') + parte('Puntos', s.pts, 'puntos')
      + parte('Dobles', s.T2, 'intentados') + parte('Triples', s.T3, 'intentados') + '</div>'
      + '<p class="rend-mini">Parte del equipo en estos partidos. Suma lo que aportó cada uno: no dice si estuvieron juntos en cancha.'
      + (capa ? ' Eso está en Quintetos.' : '') + '</p>';
  }

  function celda(m) {
    if (m === null || m === undefined) return '<td class="pl-nj"><span class="pl-sr">no jugó</span></td>';
    if (m === 'sd') return '<td class="pl-sd" title="sin minutos cargados">s/d<span class="pl-sr"> sin minutos cargados</span></td>';
    if (!m) return '<td class="pl-cero">0</td>';
    /* Cinco pasos de 8 minutos. Se salta el medio de la escala, donde ni la
       tinta clara ni la oscura llegan a AA. */
    const i = PASOS[Math.min(PASOS.length - 1, Math.floor(m / 8))];
    return '<td class="pl-c' + (i > 50 ? ' pl-claro' : '') + '" style="--i:' + i + '">' + f0(m) + '</td>';
  }
  const PASOS = [10, 22, 36, 68, 92];

  /* Palabras enteras, las que hagan falta para no confundirlo con otro rival
     del período. «A.» sola no dice nada: arranca con dos. */
  function rivalCorto(nombre, todos) {
    const partir = (n) => String(n || '').split(' ').filter(Boolean);
    const p = partir(nombre);
    let n = p[0] && p[0].length <= 2 ? 2 : 1;
    const igual = (x) => x !== nombre && partir(x).slice(0, n).join(' ') === p.slice(0, n).join(' ');
    while (n < p.length && todos.some(igual)) n++;
    return p.slice(0, n).join(' ');
  }

  /* Escudo y fecha; sin escudo (o si no carga), el nombre abreviado. */
  function rivalEnColumna(p, todos) {
    const url = p.rival && typeof LOGOS !== 'undefined' && LOGOS.getUrl ? LOGOS.getUrl(p.rival) : null;
    const texto = esc(rivalCorto(p.rival, todos));
    return (url ? '<img class="pl-escudo" src="' + esc(url) + '" alt="" onerror="this.nextElementSibling.hidden=false;this.remove()">'
      + '<span class="pl-f" hidden>' + texto + '</span>' : '')
      + '<span class="pl-d">' + esc(dia(p.fecha)) + '</span>';
  }

  function grillaMinutos(d, sel, enHoja, recortado, sinContar) {
    const rivales = d.partidos.map(p => p.rival);
    const cab = d.partidos.map((p) => {
      const gp = p.gano === null ? '–' : p.gano ? 'G' : 'P';
      const marcador = p.gano === null ? '' : (p.gano ? 'Ganado ' : 'Perdido ') + f0(p.favor) + '-' + f0(p.contra);
      const texto = [marcador, p.rival ? 'contra ' + p.rival : ''].filter(Boolean).join(' ') + (dia(p.fecha) ? (marcador || p.rival ? ', ' : '') + dia(p.fecha) : '');
      const conEscudo = !!(p.rival && typeof LOGOS !== 'undefined' && LOGOS.getUrl && LOGOS.getUrl(p.rival));
      return '<th scope="col" class="pl-col">' + boton({ id: 'col:' + p.id, clase: 'pl-partido', titulo: texto, aria: texto + ': ver el partido',
        al: "equiposVerPartido('" + escJs(p.id) + "')",
        cuerpo: '<span class="pl-gp' + (p.gano === null ? '' : p.gano ? ' pl-g' : ' pl-p') + '">' + gp + '</span>'
          + (conEscudo ? rivalEnColumna(p, rivales)
            : '<span class="pl-f">' + esc((dia(p.fecha) + ' ' + rivalCorto(p.rival, rivales)).trim()) + '</span>') }) + '</th>';
    }).join('');
    const filas = d.jugadores.map((j) => {
      const on = sel.indexOf(j.clave) !== -1;
      return '<tr' + (on ? ' class="pl-elegida"' : '') + '><th scope="row" class="pl-nom">' + boton({ id: 'fila:' + j.clave, clase: 'pl-jugador', pulsado: on,
        titulo: j.nombre, al: "SGADD_BOXUI.elegir('" + escJs(j.clave) + "')", cuerpo: esc(corto(j.nombre)) }) + '</th>'
        + d.partidos.map(p => celda(j.celdas[p.id])).join('') + '<td class="pl-prom">' + f1(j.min) + '</td></tr>';
    }).join('');
    return '<div class="rend-raiz" data-subcard="equipo.plantel.minutos"><div class="rend-card box-card pl-card">'
      + '<h5 class="rend-card-t">Minutos partido a partido</h5>'
      + '<p class="rend-mini">' + rotuloRecorte(d, recortado) + (enHoja ? '' : ' · tocá un nombre para elegirlo o una columna para abrir el partido') + '</p>'
      + (enHoja ? resumenMinutos(d) : '')
      /* Con pocas columnas, tope de ancho: una sola no se estira a todo lo ancho. */
      + (d.partidos.length ? '<div class="pl-scroll" role="region" tabindex="0" aria-label="Minutos partido a partido"><table class="pl-grid"'
        + (d.partidos.length < 12 ? ' style="max-width:' + (200 + 64 * d.partidos.length) + 'px"' : '') + '>'
        + '<caption class="pl-sr">Minutos de cada jugador en cada partido, en orden cronológico. La última columna es su promedio por partido en que figura, incluido el de 0 minutos.</caption>'
        + '<thead><tr><th scope="col" class="pl-nom">Jugador</th>' + cab + '<th scope="col" class="pl-prom">Min/PJ</th></tr></thead><tbody>' + filas + '</tbody></table></div>'
        : vacio('Ningún partido cumple el recorte.'))
      + (d.jugadores.some(j => d.partidos.some(p => j.celdas[p.id] === 'sd')) ? '<p class="rend-mini">s/d: sin minutos cargados; sus puntos y tiros sí cuentan.</p>' : '')
      + sinPlanilla(sinContar)
      + (!enHoja && enWidget() ? '<p class="rend-mini no-imprimir" data-pl-widget role="status" aria-live="polite"></p>' : '')
      + '</div></div>';
  }

  /* `pj`: los partidos de la tabla de posiciones. Los que no traen planilla de
     jugadores cuentan ahí y no en los minutos, y se dice. */
  function datosPlantel(o, est) {
    const armar = () => motor().plantelVentana(o.idx, o.e.clave, { n: o.idx.__muestra ? 0 : est.n, res: est.res, plantel: plantelDe(o), completo: completoDe(o.idx) });
    let d = armar();
    /* Al achicar la ventana puede no quedar ninguno del resultado elegido. */
    if (d && est.res && !d.partidos.length) { est.res = ''; d = armar(); }
    /* Una ventana que ya no recorta nada no se ofrece: vuelve al tramo entero. */
    if (d && d.n && d.n >= d.disponibles) { est.n = 0; d = armar(); }
    return d;
  }

  function plantelVivo(o) {
    const enHoja = enPapel();
    /* El widget de Resumen conserva la elección, no los filtros de Plantel. */
    const est = enHoja ? { sel: [], n: 0, res: '' } : enWidget() ? { sel: estadoDe(o.e).sel, n: 0, res: '' } : estadoDe(o.e);
    const d = datosPlantel(o, est);
    if (!d) return '';
    const recortado = !!o.idx.__muestra;
    const sel = est.sel.filter(c => d.jugadores.some(j => j.clave === c));
    const enIndice = (o.e.partidos || []).length;
    const sinContar = (d.n ? d.enVentana : Math.max(o.pj || 0, enIndice)) - d.contados;
    const grilla_ = grillaMinutos(d, sel, enHoja, recortado, sinContar);
    if (enHoja) return grilla_;
    const uno = sel.length === 1 ? d.jugadores.find(j => j.clave === sel[0]) : null;
    const panel = !sel.length ? resumenMinutos(d) + '<p class="rend-mini">Tocá hasta ' + MAX_ELEGIDOS + ' jugadores para ver sus números.</p>'
      : uno ? panelUno(d, uno, recortado, puedeFicha(o.idx, o.e, uno.clave)) : panelVarios(d, sel, o.capa);
    return '<div id="plantelVivo" class="pl-raiz mb-6">' + (enWidget() ? '' : filtros(d, recortado)) + chips(d, sel, o.e.nombre)
      + '<div class="rend-card box-card pl-panel">' + panel + '</div>' + grilla_ + '</div>';
  }

  /** Los puntos 1 a 3 de la pestaña Plantel, o '' si no hay planillas. */
  function plantelEquipo(idx, e, o) {
    const x = { idx: idx, e: e, pj: o && o.pj, capa: !!(o && o.capa) };
    if (!enPapel()) ultimo = x;
    const h = plantelVivo(x);
    return h && !enPapel() && !enWidget() ? aviso('plantelAviso', '') + h : h;
  }

  /* ===================================================== EQUIPOS · TIRO */

  const POCOS_TIROS = 10;

  function celdaTiro(x, label) {
    if (!x) return '<td data-l="' + esc(label) + '">—</td>';
    const tenue = x.i < POCOS_TIROS;
    return '<td data-l="' + esc(label) + '" class="' + (tenue ? 'box-tenue' : '') + '"><b>' + pct(x.pct) + '</b><small>' + f1(x.intentos) + ' int. · '
      + (Math.round(x.porTiro * 100) / 100).toFixed(2).replace('.', ',') + ' pts/tiro</small>'
      + (x.puntos === null ? '' : valor(x.puntos, signo(x.puntos) + ' pts', tenue)) + '</td>';
  }

  function tiradores(tipos) {
    if (!tipos) return vacio('No hay box score de este equipo en este período.');
    const por = new Map();
    tipos.forEach(t => t.jugadores.forEach((j) => {
      const x = por.get(j.clave) || { nombre: j.nombre, peso: 0 };
      x[t.id] = j; x.peso += j.intentos * t.valor;
      por.set(j.clave, x);
    }));
    const todos = Array.from(por.values()).sort((a, b) => b.peso - a.peso);
    let firmes = todos.filter(x => tipos.some(t => x[t.id] && x[t.id].i >= POCOS_TIROS));
    if (!firmes.length) firmes = todos;
    const pocos = todos.filter(x => firmes.indexOf(x) === -1);
    const armar = (l) => tabla(['Jugador'].concat(tipos.map(t => t.label)),
      l.map(x => '<tr><th scope="row">' + esc(x.nombre) + '</th>' + tipos.map(t => celdaTiro(x[t.id], t.label)).join('') + '</tr>').join(''), 'box-tiradores');
    return '<p class="rend-mini">Por partido. Los puntos: lo que sumó o costó su acierto contra el de la liga, con los mismos intentos. Atenuado, menos de '
      + POCOS_TIROS + ' tiros.</p>' + armar(firmes) + plegado(pocos.length, armar(pocos), 'Pocos tiros', 'con menos de ' + POCOS_TIROS + ' tiros de cada tipo');
  }

  function concedido(r) {
    if (!r) return vacio('No hay planillas de los dos equipos en este período.');
    let balance = 0;
    const lado = (x) => '<td><b>' + pct(x.pct) + '</b><small>' + f1(x.intentos) + ' int.</small>'
      + (x.puntos === null ? '' : valor(x.puntos, signo(x.puntos) + ' pts')) + '</td>';
    const filas = r.tipos.map((t) => {
      const b = t.propio.puntos !== null && t.rival.puntos !== null ? t.propio.puntos + t.rival.puntos : null;
      balance = balance !== null && b !== null ? balance + b : null;
      return '<tr><th scope="row">' + esc(t.label) + '<small>liga ' + pct(t.liga) + '</small></th>' + lado(t.propio) + lado(t.rival)
        + '<td>' + (b === null ? '—' : valor(b, signo(b) + ' pts')) + '</td></tr>';
    }).join('');
    return '<p class="rend-mini">Puntos por partido contra acertar como la liga: ▲ a favor nuestro, ▼ en contra.'
      + (balance === null ? '' : ' Balance: <b>' + signo(balance) + ' pts</b>.') + '</p>' + tabla(['Tiro', 'Nuestro', 'Nos tiran', 'Balance'], filas);
  }

  const acierto = (x) => x ? pct(x.pct) + ' · ' + f1(x.intentos) + ' int. por partido' : 'sin tiros';
  const porTiroDe = (x) => (Math.round(x.porTiro * 100) / 100).toFixed(2).replace('.', ',');

  /* Sin nadie elegido, el que más tira de cada tipo (en total, no por
     partido: con un solo partido cualquiera encabezaría). */
  function panelTiro(tipos, datos, sel) {
    if (!sel.length) {
      return '<div class="rend-fichas">' + tipos.map((t) => {
        const x = t.jugadores.slice().sort((a, b) => b.i - a.i)[0];
        return ficha('El que más tira · ' + t.label, x ? esc(corto(x.nombre)) : '—', x ? acierto(x) + ' · liga ' + pct(t.liga) : 'sin tiros');
      }).join('') + '</div><p class="rend-mini">Tocá hasta ' + MAX_ELEGIDOS + ' jugadores para compararlos.</p>';
    }
    const elegidos_ = datos.jugadores.filter(j => sel.indexOf(j.clave) !== -1);
    return '<div class="pl-tipos">' + tipos.map((t) => '<section class="pl-tipo"><h6 class="pl-nombre">' + t.label
      + ' <small>marca: liga ' + pct(t.liga) + '</small></h6><ul>' + elegidos_.map((j) => {
        const x = t.jugadores.find(y => y.clave === j.clave);
        if (!x) return '<li><span class="pl-tn">' + esc(corto(j.nombre)) + '</span><small>sin tiros</small></li>';
        const tenue = x.i < POCOS_TIROS;
        return '<li class="' + (tenue ? 'pl-tenue' : '') + '"><span class="pl-tn">' + esc(corto(j.nombre)) + '</span><b>' + pct(x.pct) + '</b>'
          + '<span class="pl-barra" aria-hidden="true"><span style="width:' + Math.round(100 * x.pct) + '%"></span>'
          + (t.liga === null ? '' : '<i style="left:' + Math.round(100 * t.liga) + '%"></i>') + '</span>'
          + '<small>' + f1(x.intentos) + ' int. por partido · ' + porTiroDe(x) + ' pts/tiro'
          + (x.puntos === null ? '' : ' · ' + valor(x.puntos, signo(x.puntos) + ' pts', tenue) + ' contra la liga')
          + (tenue ? ' · menos de ' + POCOS_TIROS + ' tiros' : '') + '</small></li>';
      }).join('') + '</ul></section>').join('') + '</div>';
  }

  function tiroVivo(o) {
    const tipos = motor().tiradores(o.idx, o.e.clave);
    if (!tipos) return tiradores(tipos);
    if (enPapel()) return tiradores(tipos);
    const datos = motor().plantelVentana(o.idx, o.e.clave, { plantel: plantelDe(o) });
    /* Sin un solo minuto cargado no hay a quién tocar: queda la tabla. */
    if (!datos) return tiradores(tipos);
    const est = estadoDe(o.e);
    const sel = est.sel.filter(c => datos.jugadores.some(j => j.clave === c));
    return '<div id="tiroVivo" class="pl-raiz">' + chips(datos, sel, o.e.nombre)
      + '<div class="pl-panel">' + panelTiro(tipos, datos, sel) + '</div>'
      + '<details class="pl-tabla"' + (est.tabla ? ' open' : '') + ' ontoggle="SGADD_BOXUI.tablaTiro(this.open)"><summary>Tabla completa</summary>'
      + tiradores(tipos) + '</details></div>';
  }

  function tiroEquipo(idx, e) {
    const x = { idx: idx, e: e };
    if (!enPapel()) ultimo = x;
    return (enPapel() || enWidget() ? '' : aviso('tiroAviso', ''))
      + grilla(card({ subcard: 'equipo.box.tiro-concedido', ancho: true }, 'Lo nuestro contra lo que nos tiran', concedido(motor().tiroConcedido(idx, e.clave, completoDe(idx))))
      + card({ subcard: 'equipo.box.tiradores', ancho: true }, 'Quién tira y cuánto rinde', tiroVivo(x)));
  }

  /* ===================================================== LO QUE SE TOCA */

  /* Se repinta solo el bloque: la grilla no pierde su desplazamiento ni el
     teclado su lugar, y el gráfico no se vuelve a crear. */
  function repintar() {
    if (!ultimo || typeof document === 'undefined') return;
    const id = tabActual() === 'plantel' ? 'plantelVivo' : tabActual() === 'pbp-tiro' ? 'tiroVivo' : null;
    const nodo = id && document.getElementById(id);
    if (!nodo) { if (typeof equiposPintar === 'function') equiposPintar(); return; }
    const activo = document.activeElement;
    const foco = activo && activo.getAttribute ? activo.getAttribute('data-pl') : null;
    const scroll = nodo.querySelector('.pl-scroll');
    const izq = scroll ? scroll.scrollLeft : 0;
    nodo.outerHTML = id === 'plantelVivo' ? plantelVivo(ultimo) : tiroVivo(ultimo);
    const nuevo = document.getElementById(id);
    if (nuevo) {
      const s = nuevo.querySelector('.pl-scroll');
      if (s) s.scrollLeft = izq;
      const b = foco && Array.from(nuevo.querySelectorAll('[data-pl]')).find(n => n.getAttribute('data-pl') === foco);
      /* «Limpiar» queda apagado después de usarlo: el foco va al primer jugador. */
      const destino = b && !b.disabled ? b : foco ? nuevo.querySelector('.uni-jug') : null;
      if (destino) destino.focus({ preventScroll: true });
    }
    const sel = estadoDe(ultimo.e).sel;
    const voz = document.getElementById(id === 'plantelVivo' ? 'plantelAviso' : 'tiroAviso');
    const rotulo = nuevo && id === 'plantelVivo' ? nuevo.querySelector('.pl-card .rend-mini') : null;
    if (voz) voz.textContent = cuentaDe(sel.length) + (rotulo ? ' · ' + rotulo.textContent.split(' · tocá')[0] : '');
    document.querySelectorAll('#equiposRoot #plantelTabla tr[data-jug]').forEach(tr => tr.classList.toggle('fila-elegida', sel.indexOf(tr.getAttribute('data-jug')) !== -1));
    const cv = document.getElementById('chUsoTs');
    const ch = cv && typeof Chart !== 'undefined' ? Chart.getChart(cv) : null;
    if (ch) ch.update('none');
  }

  /** Toca un jugador: entra o sale de la elección (hasta 5). Desde un widget de
      Resumen lo elige y abre Plantel. */
  function elegir(clave) {
    if (!ultimo || !clave) return;
    const est = estadoDe(ultimo.e);
    /* Los elegidos de otra fase o torneo no ocupan lugar. */
    const vigentes = motor().plantelVentana(ultimo.idx, ultimo.e.clave, { plantel: plantelDe(ultimo) });
    if (vigentes) est.sel = est.sel.filter(c => vigentes.jugadores.some(j => j.clave === c));
    const i = est.sel.indexOf(clave);
    const afuera = tabActual() !== 'plantel' && tabActual() !== 'pbp-tiro';
    if (i !== -1) { if (!afuera) est.sel.splice(i, 1); }
    else if (est.sel.length < MAX_ELEGIDOS) est.sel.push(clave);
    else if (afuera && typeof document !== 'undefined') {
      /* Desde un widget con la elección llena: se dice ahí, sin saltar. */
      document.querySelectorAll('[data-pl-widget]').forEach((n) => { n.textContent = lleno(); });
      return;
    }
    if (afuera && typeof equiposSaltar === 'function') { equiposSaltar('plantel', 'equipo.plantel.minutos'); return; }
    repintar();
  }
  function limpiar() { if (ultimo) { estadoDe(ultimo.e).sel = []; repintar(); } }
  function ventana(n) { if (ultimo) { estadoDe(ultimo.e).n = n; repintar(); } }
  function resultado(r) { if (ultimo) { estadoDe(ultimo.e).res = r; repintar(); } }
  function tablaTiro(abierta) { if (ultimo) estadoDe(ultimo.e).tabla = !!abierta; }

  /* La misma navegación que usa el buzón para abrir una ficha. */
  function verFicha(clave) {
    const j = ultimo && jugadorDelIndice(ultimo.idx, ultimo.e, clave);
    if (!j || typeof jugadoresSlug !== 'function' || typeof navigate !== 'function') return;
    history.pushState(null, '', core().Ruta.build({ planilla: SGADD_APP.estado.planillaId, torneo: SGADD_APP.estado.torneo,
      fase: SGADD_APP.estado.fase, seccion: 'jugadores', entidad: jugadoresSlug(j), tab: 'general' }));
    navigate('jugadores');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /* ===================================================== JUGADOR */

  /* Sus minutos, partidos y cómo se reparten según el resultado. Va en la
     pestaña General: solo no alcanzaba para una solapa. */
  function minutosJugador(idx, j) {
    const d = motor().plantelVentana(idx, core().claveEquipo(j['EQUIPO']), { completo: completoDe(idx) });
    const m = d ? d.jugadores.find(x => x.clave === j.__clave) : null;
    /* El mismo piso que la tabla del equipo: con menos partidos de un lado la
       comparación no dice nada y la card no se muestra. */
    if (!m || m.pjGanados < MIN_LADO || m.pjPerdidos < MIN_LADO) return '';
    const lado = (n) => 'min por partido · ' + n + (n === 1 ? ' partido' : ' partidos');
    return '<div class="rend-raiz mb-6"><div class="rend-card box-card" data-subcard="general.minutos"><h5 class="rend-card-t">Minutos en ganados y en perdidos</h5><div class="rend-fichas">'
      + ficha('En los partidos contados', f1(m.min), lado(m.fig)) + ficha('En ganados', f1(m.ganados), lado(m.pjGanados)) + ficha('En perdidos', f1(m.perdidos), lado(m.pjPerdidos))
      + '</div></div></div>';
  }

  /* ===================================================== DE DÓNDE SALIÓ */

  function origen(o, cuando) {
    const max = Math.max(1, ...o.tipos.map(t => Math.abs(t.dif)));
    const tiro = (x) => x.c + '/' + x.i + (x.i ? ' (' + pct(x.c / x.i) + ')' : '');
    const filas = o.tipos.map(t => '<li class="box-or"><span class="box-or-n">' + esc(t.label) + '</span>' + barra(t.dif, max)
      + valor(t.dif, signo(t.dif, 0) + ' pts')
      + '<small>' + tiro(t.propio) + ' contra ' + tiro(t.rival) + ' · volumen ' + signo(t.volumen) + ' · acierto ' + signo(t.acierto) + '</small></li>').join('');
    const causa = (c, titulo) => {
      if (!c) return '';
      const n = Math.abs(c.posesiones);
      return '<li><b>' + titulo + ' ' + c.propias + ' contra ' + c.rival + '</b>: ' + (!n ? 'parejo, sin costo.'
        : n + (n === 1 ? ' posesión de tiro ' : ' posesiones de tiro ') + (c.posesiones > 0 ? 'de más' : 'de menos') + ' para nosotros'
          + (c.puntos === null ? '.' : ' ≈ ' + valor(c.puntos, signo(c.puntos) + ' pts') + '.')) + '</li>';
    };
    const causas = causa(o.causas.perdidas, 'Pérdidas') + causa(o.causas.rebote, 'Rebote ofensivo');
    return '<p class="box-margen">' + valor(o.margen, signo(o.margen, 0) + ' pts') + ' ' + esc(cuando || 'de diferencia') + '</p><ul class="box-lista">' + filas + '</ul>'
      + (causas ? '<p class="plan-sub">Por qué hubo más o menos tiros · no se suma al margen</p><ul class="box-causas">' + causas + '</ul>' : '');
  }

  /* ===================================================== EL PARTIDO */

  /** El bloque del post-partido, o '' si no hay con qué. */
  function partido(propio, riv) {
    if (!propio || !riv) return '';
    const o = motor().origenDelMargen(propio.fila, riv.fila);
    return o ? '<div class="mb-6 rend-raiz" id="boxPartido"><div class="rend-grid">' + card({ ancho: true }, 'De dónde salió la diferencia', origen(o)) + '</div></div>' : '';
  }

  /** La quinta directriz del plan: las pérdidas propias y lo que costaron. */
  function cuidado(lado, habitualPct) {
    const c = motor().cuidadoPelota(lado, habitualPct);
    if (!c) return null;
    const P = typeof SGADD_PARTIDO !== 'undefined' ? SGADD_PARTIDO : require('./sgadd-partido.js');
    const quien = c.lider ? ' Quien más perdió: ' + P.rotulador(lado.box)(c.lider) + ' (' + c.lider.PP + ').' : '';
    if (c.demas === null) return { tono: 'info', titulo: 'Cuidado de la pelota', texto: c.pp + ' pérdidas, sin partidos previos contra los que medirlas.' + quien };
    const mal = c.demas >= 1, bien = c.demas <= -1;
    return { tono: mal ? 'neg' : bien ? 'pos' : 'info', titulo: 'Cuidado de la pelota',
      texto: c.pp + ' pérdidas contra ' + f1(c.esperadas) + ' habituales para esta cantidad de jugadas'
        + (mal || bien ? ': ' + f1(Math.abs(c.demas)) + (mal ? ' de más' : ' de menos')
          + (c.puntos === null ? '' : ', ≈ ' + signo(-c.puntos) + ' pts') : ': lo de siempre') + '.' + quien };
  }

  /* ===================================================== EL CICLO */

  function ciclo(idx, clave, numero, nombre) {
    const c = motor().cicloBox(idx, clave, 4, numero);
    if (!c) return vacio('No hay partidos cargados para armar un ciclo.');
    const m = c.meta;
    const ratings = '<div class="rend-fichas">' + c.ratings.map((r) => {
      const d = esNum(r.valor) && esNum(r.temporada) ? (r.valor - r.temporada) * (r.invertida ? -1 : 1) : null;
      return '<div class="rend-ficha rend-t-' + tonoDe(d) + '"><div class="rend-ficha-l">' + r.label + '</div><div class="rend-ficha-v">'
        + (GLIFO[tonoDe(d)] ? '<span aria-hidden="true">' + GLIFO[tonoDe(d)] + '</span> ' : '') + (r.label === 'NET' ? signo(r.valor) : f1(r.valor))
        + '</div><div class="rend-ficha-s">temporada ' + (r.label === 'NET' ? signo(r.temporada) : f1(r.temporada)) + '</div></div>';
    }).join('') + '</div>';
    const partidos = tabla(['Fecha', 'Rival', 'Resultado'], c.partidos.map(p => '<tr><td>' + dia(p.fecha) + '</td><th scope="row">' + esc(p.rival) + '</th><td>'
      + (p.gano === null ? '—' : valor(p.favor - p.contra, (p.gano ? 'G ' : 'P ') + f0(p.favor) + '-' + f0(p.contra))) + '</td></tr>').join(''));
    const factores = tabla(['Factor', 'Nuestro', 'Temp.', 'Rival', 'Temp.'], c.factores.map((f) => {
      const d = esNum(f.propio) && esNum(f.temporada) ? (f.propio - f.temporada) * (f.invertida ? -100 : 100) : null;
      const dR = esNum(f.rival) && esNum(f.temporadaRival) ? (f.rival - f.temporadaRival) * (f.invertida ? 100 : -100) : null;
      return '<tr><th scope="row">' + f.label + '</th><td>' + valor(d, pct(f.propio)) + '</td><td>' + pct(f.temporada) + '</td><td>'
        + valor(dR, pct(f.rival)) + '</td><td>' + pct(f.temporadaRival) + '</td></tr>';
    }).join(''));
    return '<div data-ciclo-box="' + m.numero + '">' + grilla(
      card({ ancho: true }, 'Ciclo ' + m.numero + ' · ' + (nombre || ''), '<p class="rend-mini">' + dia(m.desde) + ' al ' + dia(m.hasta) + ' · '
        + c.record.g + '-' + c.record.p + (m.cerrado ? '' : ' · ciclo abierto: ' + m.partidos + ' de ' + m.n + ' partidos') + '</p>' + partidos)
      + card({}, 'ORTG · DRTG · NET del ciclo', ratings)
      + card({}, 'Los 4 factores del ciclo', factores)
      /* A todo el ancho: sola en su fila, a media grilla quedaba un hueco. */
      + (c.origen ? card({ ancho: true }, 'De dónde salió la diferencia', origen(c.origen, 'en el ciclo')) : '')) + '</div>';
  }

  /* ===================================================== LA FASE QUE NO JUGÓ */

  function faseNoJugada(nombre, tramo, sinStats) {
    return '<div class="card rounded-xl p-6 border border-hairline text-center" data-fase-sin-jugar="1">'
      + '<h2 class="font-display uppercase tracking-wide text-base text-white mb-1">' + esc(nombre) + '</h2>'
      + '<p class="text-sm text-muted mb-4">' + (sinStats ? 'Jugó esta fase, sin estadísticas cargadas.' : 'No jugó esta fase.') + '</p>'
      + '<button type="button" class="box-boton" onclick="SGADD_APP.cambiarTramo(\'' + escJs(tramo.id) + '\')">Ver ' + esc(tramo.label)
      + ' · ' + tramo.partidos + (tramo.partidos === 1 ? ' partido' : ' partidos') + '</button></div>';
  }

  return { plantelEquipo, tiroEquipo, elegir, limpiar, ventana, resultado, tablaTiro, verFicha, elegidos, conPapel, enPapel, estadoDe, minutosJugador, partido, cuidado, ciclo, faseNoJugada, origen };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_BOXUI;
