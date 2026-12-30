/* =====================================================================
   SGADD · LAS CUENTAS DE BOX SCORE · la vista (punto 196)

   Lo que ve una categoría sin la capa en el lugar de Quintetos, Mapa de
   tiro, el post-partido y Ciclos. El cálculo es de `sgadd-box.js`; quién ve
   qué lo decide `SGADD_PBP.activa()` en cada pantalla, no este módulo.

   No nombra lo que la cuenta no tiene: cada card dice qué muestra.
   ===================================================================== */
const SGADD_BOXUI = (function () {
  'use strict';

  const motor = () => (typeof SGADD_BOX !== 'undefined') ? SGADD_BOX : require('./sgadd-box.js');
  const core = () => (typeof SGADD !== 'undefined') ? SGADD : require('./sgadd-core.js');
  const esc = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.esc) ? SGADD_UI.esc(v)
    : String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const escJs = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.escJs) ? SGADD_UI.escJs(v) : String(v).replace(/'/g, "\\'");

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

  /* ===================================================== EQUIPOS · ROTACIÓN */

  /* Con menos de 3 partidos de un lado, «cuánto juega cuando se gana» no se compara. */
  const MIN_LADO = 3;
  function filaMinutos(j, conDif) {
    const d = esNum(j.ganados) && esNum(j.perdidos) ? j.ganados - j.perdidos : null;
    return '<tr><th scope="row">' + esc(j.nombre) + '</th><td>' + j.pj + '</td><td>' + f0(j.min) + '</td><td>' + f0(j.ganados) + '</td><td>' + f0(j.perdidos) + '</td>'
      + (conDif ? '<td>' + (d === null ? '—' : signo(d, 0) + ' min') + '</td>' : '') + '</tr>';
  }
  function tablaMinutos(ganados, perdidos, jugadores) {
    const conDif = ganados >= MIN_LADO && perdidos >= MIN_LADO;
    const corto = ganados < perdidos ? 'ganados' : 'perdidos';
    return (conDif ? '' : '<p class="rend-mini">Con menos de ' + MIN_LADO + ' partidos ' + corto + ', la diferencia no dice nada todavía.</p>')
      + tabla(['Jugador', 'PJ', 'Min', 'Ganados (' + ganados + ')', 'Perdidos (' + perdidos + ')'].concat(conDif ? ['Diferencia'] : []),
        jugadores.map(j => filaMinutos(j, conDif)).join(''));
  }

  /* `pj`: los partidos de la tabla de posiciones. Los que no traen planilla de
     jugadores cuentan ahí y no en la rotación, y se dice. */
  function minutos(r, pj) {
    if (!r) return vacio('No hay box score de este equipo en este período.');
    const ficha = (l, v, s) => '<div class="rend-ficha rend-t-info"><div class="rend-ficha-l">' + l + '</div><div class="rend-ficha-v">' + v
      + '</div><div class="rend-ficha-s">' + s + '</div></div>';
    return '<div class="rend-fichas">'
      + ficha('Los 5 que más juegan', pct(r.cinco), 'de los minutos')
      + ficha('Con 10 min o más', f1(r.de10.todos), 'por noche · ' + f1(r.de10.ganados) + ' en ganados, ' + f1(r.de10.perdidos) + ' en perdidos') + '</div>'
      + tablaMinutos(r.ganados, r.perdidos, r.jugadores)
      + sinPlanilla(pj - r.partidos);
  }

  /* Puede faltar o estar cargada con otra fecha que `Base Datos E`: no cruza. */
  const sinPlanilla = (n) => n > 0 ? '<p class="rend-mini">' + (n === 1
    ? '1 partido no está contado: su planilla de jugadores falta o tiene otra fecha.'
    : n + ' partidos no están contados: sus planillas de jugadores faltan o tienen otra fecha.') + '</p>' : '';

  function rotacionEquipo(idx, e, pj) {
    const B = motor();
    const enIndice = (e.partidos || []).length;

    return grilla(card({ subcard: 'equipo.box.minutos', ancho: true }, 'Minutos en ganados y en perdidos', minutos(B.rotacionTemporada(idx, e.clave), Math.max(pj || 0, enIndice))));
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

  function tiroEquipo(idx, e) {
    const B = motor();
    return grilla(card({ subcard: 'equipo.box.tiradores', ancho: true }, 'Quién tira y cuánto rinde', tiradores(B.tiradores(idx, e.clave)))
      + card({ subcard: 'equipo.box.tiro-concedido', ancho: true }, 'Lo nuestro contra lo que nos tiran', concedido(B.tiroConcedido(idx, e.clave))));
  }

  /* ===================================================== JUGADOR */

  /* Sus minutos, partidos y cómo se reparten según el resultado. Va en la
     pestaña General: solo no alcanzaba para una solapa. */
  function minutosJugador(idx, j) {
    const rot = motor().rotacionTemporada(idx, core().claveEquipo(j['EQUIPO']));
    const m = rot ? rot.jugadores.find(x => x.clave === j.__clave) : null;
    /* El mismo piso que la tabla del equipo: con menos partidos de un lado la
       comparación no dice nada y la card no se muestra. */
    if (!m || m.pjGanados < MIN_LADO || m.pjPerdidos < MIN_LADO) return '';
    const ficha = (l, v, s) => '<div class="rend-ficha rend-t-info"><div class="rend-ficha-l">' + l + '</div><div class="rend-ficha-v">' + v
      + '</div><div class="rend-ficha-s">' + s + '</div></div>';
    const lado = (n) => 'min por partido · ' + n + (n === 1 ? ' partido' : ' partidos');
    return '<div class="rend-raiz mb-6"><div class="rend-card box-card" data-subcard="general.minutos"><h5 class="rend-card-t">Minutos en ganados y en perdidos</h5><div class="rend-fichas">'
      + ficha('En los partidos contados', f1(m.min), lado(m.pj)) + ficha('En ganados', f1(m.ganados), lado(m.pjGanados)) + ficha('En perdidos', f1(m.perdidos), lado(m.pjPerdidos))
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

  return { rotacionEquipo, tiroEquipo, minutosJugador, partido, cuidado, ciclo, faseNoJugada, origen };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_BOXUI;
