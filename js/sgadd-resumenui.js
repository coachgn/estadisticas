/* =====================================================================
   SGADD · PESTAÑA «RESUMEN» DE UN EQUIPO · la vista (punto 195)

   El motor está en `sgadd-resumen.js`. Acá: de dónde salen los datos, el
   selector (Temporada · Últimos 4 · Año completo en eliminación), el tablero
   visual (pulso, KPI, tiro, plantel y próximo partido), el escenario de
   bajas y el PDF de una hoja.

   REGLAS QUE NO SE ROMPEN:
     · «Temporada» es el índice de la vista abierta, sin la muestra de la
       barra (dos selectores mandarían sobre lo mismo): los números son los
       de General y Plantel.
     · «Últimos 4» se arma con el MISMO recorte que la muestra «sus últimos
       4» (`SGADD_MUESTRA` + `construirIndice`), no con cuentas propias.
     · El escenario no se guarda en ningún lado ni toca el buzón.
     · Sin dato, un texto. Nunca 0, NaN ni undefined.
   ===================================================================== */
const SGADD_RESUMENUI = (function () {
  'use strict';

  const R = (typeof SGADD_RESUMEN !== 'undefined') ? SGADD_RESUMEN : require('./sgadd-resumen.js');

  /* [clave, rótulo]: las tres que mueven la card de Forma. */
  const RATINGS = [['RTNG OFF', 'ORTG'], ['RTNG DEF', 'DRTG'], ['NET RTNG', 'NET RTNG']];
  const TIRO = [['eFG%', 'eFG%'], ['TS%', 'TS%'], ['PPP', 'PPP']];
  /* Con las pérdidas, las cuatro suman el 100 % de las plays. */
  const REPARTO = [['PT2%', '2P', '#f7941e'], ['PT3%', '3P', '#60a5fa'], ['PT1%', 'TL', '#a78bfa'], ['PePP%', 'Pérdidas', '#64748b']];
  const COLS_PLANTEL = ['MIN', 'PTS', 'USG%', 'TS%', '+/-'];
  const MAX_COMPARAR = 4;
  const MAX_KPI = 3;
  /* Lo que la cabecera del club ya muestra (y sus gemelas por play): los KPI
     siguen con la que viene después en el mismo criterio. */
  const EN_CABECERA = ['RTNG OFF', 'RTNG DEF', 'NET RTNG', 'eFG%', 'PPP OF', 'PPP DEF', 'NET PPP'];
  const ETIQUETA_KPI = { 'T1%': 'T1% · libres', 'PP Opp%': 'Pérdidas forzadas', 'PePP%': 'PePP% · pérdidas',
    'RO%': 'RO% · rebote of.', 'RD%': 'RD% · rebote def.', 'RTL%': 'RTL% · tiros libres', 'AST-PP': 'AST por pérdida',
    'eFG Opp%': 'eFG% rival', 'RO Opp%': 'RO% rival', 'RTL Opp%': 'RTL% rival' };

  const estado = {
    ambito: null,            // planilla | torneo | fase | equipo
    ventana: 'temporada',    // 'temporada' | 'u4' | 'anio' (solo en eliminación)
    overrides: new Map(),    // nombre normalizado → { nombre, juega }
    comparar: new Set(),     // __clave de jugador
    args: null,              // { idx, e }
    ultimoSwitch: null,      // id del último interruptor tocado
    modelo: null,            // lo último calculado (lo usa el PDF)
    onOffPedidos: new Set(), // planilla|equipo ya pedidos
    onOffFallidos: new Set(), // los que fallaron: se reintentan al volver a entrar o tocar
    paqs: new Map(),         // planilla|equipo → paquete de play-by-play
    pAnterior: null,         // la probabilidad antes del último toque (para la barra)
  };
  const fixtures = new Map();     // planilla → { doc, vivo, estructura, estado }
  const ventanas4 = new WeakMap(); // idx → Map(equipo → idx de sus últimos 4)

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const esc = (v) => SGADD_UI.esc(v === null || v === undefined ? '' : v);
  const escJs = (v) => SGADD_UI.escJs(v);
  const coma = (v, d) => v.toFixed(d === undefined ? 1 : d).replace('.', ',');
  /* Se redondea ANTES de poner el signo: un −0,04 no es «−0,0». */
  const signo = (v, d) => {
    const r = Number(v.toFixed(d === undefined ? 1 : d));
    return (r > 0 ? '+' : r < 0 ? '−' : '') + coma(Math.abs(r), d);
  };
  const app = () => (typeof SGADD_APP !== 'undefined') ? SGADD_APP : null;
  /* El pase de cortesía ve calendario, sede e historial: nada proyectado. */
  const conPase = () => typeof SGADD_CORTESIA !== 'undefined' && SGADD_CORTESIA.activa();
  const puede = (bloque) => !conPase() && ((typeof SGADD_AUTH === 'undefined') ? true : SGADD_AUTH.tieneBloque(bloque));
  const planSinEscenario = () => typeof SGADD_AUTH !== 'undefined' && !SGADD_AUTH.tieneBloque('equipos.resumen-escenario');

  /* Las pestañas a las que lleva cada KPI. */
  const DEFENSA = ['eFG Opp%', 'PP Opp%', 'RO Opp%', 'RTL Opp%', 'RD%'];

  const vacio = (texto) => '<p class="rsm-vacio">' + esc(texto) + '</p>';
  /* El `?` de la casa (popover de la forma): ahí van las aclaraciones. */
  const ayuda = (titulo, items) => (typeof SGADD_FORMA !== 'undefined' && SGADD_FORMA.botonAyudaHtml)
    ? SGADD_FORMA.botonAyudaHtml(titulo, items) : '';
  const tarjeta = (clase, titulo, cuerpo, extra, ayudaHtml, chipsCab) => '<section class="rsm-card ' + clase + '"' + (extra || '') + '>'
    + '<div class="rsm-cab"><h4 class="rsm-titulo">' + esc(titulo) + '</h4>' + (chipsCab || '') + (ayudaHtml || '') + '</div>' + cuerpo + '</section>';
  const chip = (txt, tono) => '<span class="bento-chip' + (tono ? ' ' + tono : '') + '">' + txt + '</span>';
  /* El cambio de 4 partidos: chip solo cuando hay cambio; sin cambio, un «=»
     que dice el valor al apoyar el puntero. Nunca solo color. */
  const flecha = (c, u4) => {
    if (!c) return '';
    if (c.estado === 'estable') {
      const t = 'Últimos 4: ' + (u4 || '—') + ', sin cambio fuera del ruido';
      return '<span class="rsm-igual" title="' + esc(t) + '" aria-label="' + esc(t) + '">=</span>';
    }
    const bien = c.estado === 'mejora';
    return '<span class="delta-chip delta-' + (bien ? 'pos' : 'neg') + '">' + (bien ? '▲ mejoró' : '▼ empeoró') + '</span>';
  };

  function logo(nombre) {
    let url = null;
    try { url = (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(nombre) : null; } catch (e) { url = null; }
    return url ? '<img src="' + esc(url) + '" alt="" class="rsm-escudo">' : '<span class="rsm-escudo" aria-hidden="true"></span>';
  }

  const fechaCorta = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return '—';
    const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    return dias[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ' ' + m[3] + '/' + m[2];
  };

  /* ===================== DATOS ===================== */

  function ambitoDe(e) {
    const st = (app() && app().estado) || {};
    return [st.planillaId, st.torneo, st.fase, e.clave].join('|');
  }

  /* El escenario y la comparación son de ESTE equipo en ESTE tramo. */
  function sincronizarAmbito(e) {
    const a = ambitoDe(e);
    if (estado.ambito === a) return;
    estado.ambito = a;
    estado.overrides = new Map();
    estado.comparar = new Set();
    estado.pAnterior = null;
    estado.ultimoSwitch = null;
  }

  /** El índice de los últimos 4 del equipo, o null con menos de 8 partidos. */
  function idx4De(idx, e) {
    if (!e.partidos || e.partidos.length < R.MIN_PARTIDOS_VENTANA) return null;
    let m = ventanas4.get(idx);
    if (!m) { m = new Map(); ventanas4.set(idx, m); }
    if (m.has(e.clave)) return m.get(e.clave);
    let out = null;
    try {
      const st = app().estado;
      const t = st.tramoIndice || { torneo: st.torneo, fase: st.fase };
      const rec = SGADD_MUESTRA.recortarPorCondicion(st.hojas, t, { tipo: 'ultimos', n: 4 });
      const v = SGADD.construirIndice(rec.hojas, { fase: t.fase, torneo: SGADD.TORNEO_TOTAL, conservar: rec.conservar });
      if (idx.liga && idx.liga.nivel && v.liga && !v.liga.nivel) v.liga.nivel = idx.liga.nivel;
      out = v.get(e.clave) ? v : null;
    } catch (err) { if (typeof console !== 'undefined') console.warn('[resumen] últimos 4', err); }
    m.set(e.clave, out);
    return out;
  }

  /* En una fase de eliminación un cruce se proyecta con la temporada entera,
     como el Scouting: dos partidos de serie no alcanzan para un modelo. */
  function idxProyeccion(idx) {
    try {
      if (app() && app().enPostemporada && app().enPostemporada()) {
        const t = app().idxTemporada(null);
        if (t && t.idx) return { idx: t.idx, temporada: true };
      }
    } catch (e) { /* queda la vista */ }
    return { idx: idx, temporada: false };
  }

  /* ---------- el fixture ---------- */
  function fixtureDe() {
    const p = app() && app().planillaActual ? app().planillaActual() : null;
    if (!p || !p.torneoId || typeof SGADD_FIXTURE === 'undefined') return { planilla: p, datos: { estado: 'sin' } };
    const ficha = p.id + '|' + p.torneoId;
    let d = fixtures.get(ficha);
    if (!d) {
      /* Cada fuente por separado: el archivo llega primero y la fuente en vivo
         tarda unos segundos; «sin partidos» solo se dice con todo leído. */
      d = { faltan: 2, falla: false, doc: null, vivo: null, estructura: [] };
      fixtures.set(ficha, d);
      const fallo = (err) => {
        d.faltan--; d.falla = true;
        if (typeof console !== 'undefined') console.warn('[resumen] fixture', err);
        repintar();
      };
      SGADD_FIXTURE.cargarTorneo(p.torneoId).then((doc) => {
        d.doc = doc; d.faltan--; if (!doc) d.falla = true; repintar();
      }, fallo);
      SGADD_FIXTURE.cargarVivo(p.torneoId, p.zonaId || '').then((v) => {
        const f = SGADD_FIXTURE.estado;
        /* Otra categoría pidió encima: esta lectura no llegó a escribirse. */
        if (f.vivoPidiendo && f.vivoPidiendo !== p.torneoId + '|' + (p.zonaId || '')) { fixtures.delete(ficha); return; }
        d.vivo = v; d.estructura = f.vivoEstructura || [];
        d.faltan--;
        if (f.vivoFallo || (!v && f.vivoEstado && (f.vivoEstado.fallaron || []).length)) d.falla = true;
        repintar();
      }, fallo);
    }
    return { planilla: p, datos: d };
  }

  /* `estado`: 'pidiendo' o 'falla' (solo cuentan si no hay próximos que
     mostrar) y 'ok'. Una categoría sin fuente no tiene nada que esperar. */
  function agendaDe(idx, e) {
    if (typeof SGADD_FIXTURE === 'undefined') return { estado: 'sin', a: null };
    const d = fixtureDe().datos;
    const pendiente = d.faltan > 0 ? 'pidiendo' : d.falla ? 'falla' : 'ok';
    try {
      return { estado: pendiente, a: SGADD_FIXTURE.agendaDeEquipo(e.clave, { doc: d.doc, fuente: d.vivo, estructura: d.estructura }) };
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('[resumen] agenda', err);
      return { estado: d.faltan > 0 ? 'pidiendo' : 'falla', a: null };
    }
  }

  /** «Actualizar»: la próxima vez el calendario se vuelve a pedir. */
  function olvidarFixture() {
    fixtures.clear();
    /* «Actualizar» también vuelve a pedir el On/Off. */
    estado.onOffPedidos.clear();
    estado.onOffFallidos.clear();
    if (typeof SGADD_FIXTURE !== 'undefined' && SGADD_FIXTURE.estado) SGADD_FIXTURE.estado.vivoPidiendo = null;
  }

  function reintentar() {
    olvidarFixture();
    repintar();
  }

  /* Lo que va en los tres bloques del calendario cuando todavía no hay
     próximos: cargando, falló o (con todo leído) lo que diga el bloque. */
  function sinCalendario(M) {
    if (M.proximos.length) return null;
    if (M.agendaEstado === 'pidiendo') return '<p class="rsm-vacio">Cargando el calendario…</p>';
    if (M.agendaEstado === 'falla') return '<p class="rsm-vacio">No se pudo leer el calendario · <button type="button" class="rsm-boton rsm-noprint" onclick="SGADD_RESUMENUI.reintentar()">Reintentar</button></p>';
    return null;
  }

  /* El On/Off del play-by-play lo pide y lo guarda el Simulador, por
     planilla y equipo. Se le cuelga a las bajas, también a las de acá. */
  const hayPbp = () => typeof SGADD_PBP !== 'undefined' && !!SGADD_PBP.activa && SGADD_PBP.activa();
  const claveOo = (nombre) => (typeof simuladorClaveOnOff === 'function') ? simuladorClaveOnOff(nombre)
    : (((app() && app().estado) || {}).planillaId || '') + '|' + nombre;

  function mapaOnOff(e) {
    if (!hayPbp() || typeof SIMULADOR === 'undefined' || !SIMULADOR.onOff) return null;
    const m = SIMULADOR.onOff[claveOo(e.nombre)];
    return m instanceof Map ? m : null;
  }

  function conOnOff(bajas, e) {
    const m = mapaOnOff(e);
    if (!m) return bajas;
    return bajas.map(b => b.onOff ? b : Object.assign({}, b, { onOff: m.get(R.normNombre(b.nombre)) || null }));
  }

  /* El propio y los rivales que vienen con bajas cargadas: sin el suyo, la
     probabilidad de ese partido sale solo del box score. Una vez por planilla
     y equipo, y se repinta una sola vez cuando llegan todos. */
  function pedirOnOff(M) {
    if (conPase() || !hayPbp()) return;
    const equipos = [M.e.nombre];
    if (!M.sinReemplazo) (M.proximos || []).forEach((p) => {
      const r = M.idxSim.get(p.rivalClave);
      if (r && bajasDelBuzon(M.idxSim, p.rivalClave).length) equipos.push(r.nombre);
    });
    const nuevos = equipos.filter(n => !estado.onOffPedidos.has(claveOo(n)));
    if (!nuevos.length) return;
    const pedidos = [];
    nuevos.forEach((n) => {
      const k = claveOo(n);
      estado.onOffPedidos.add(k);
      const falla = () => { estado.onOffFallidos.add(k); };
      const p1 = (typeof simuladorPedirOnOff === 'function') ? simuladorPedirOnOff(n) : null;
      if (p1) pedidos.push(p1.then(() => {
        if (typeof SIMULADOR !== 'undefined' && SIMULADOR.onOff && SIMULADOR.onOff[k] === undefined) falla();
      }, falla));
      if (n === M.e.nombre && SGADD_PBP.pedir) pedidos.push(SGADD_PBP.pedir(n).then((paq) => { estado.paqs.set(k, paq); }, falla));
    });
    if (pedidos.length) Promise.all(pedidos).then(() => repintar()).catch(() => { /* sin capa: se ve lo del box score */ });
  }

  /* Solo al entrar o tocar algo: desde un repintado sería un reintento sin fin. */
  function soltarFallidos() {
    estado.onOffFallidos.forEach(k => estado.onOffPedidos.delete(k));
    estado.onOffFallidos.clear();
  }

  /* Los partidos que la agenda da por buenos: un suspendido o uno con el año
     mal cargado no cuentan para descanso, gira ni próximos. */
  function agendaSana(a) {
    const malos = a.atipicos || [];
    const atipico = (p) => malos.indexOf(p) !== -1 || malos.some(x => x.fecha === p.fecha && x.localClave === p.localClave);
    const fuera = (p) => p.estado === 'SUSPENDIDO' || atipico(p);
    /* Se avisa lo que afecta de hoy en adelante; un año mal cargado, siempre. */
    return { sanos: a.mios.filter(p => !fuera(p)),
      sacados: a.mios.filter(p => !p.jugado && (atipico(p) || (p.estado === 'SUSPENDIDO' && p.fecha >= a.hoy))).length };
  }

  /* Jugadores en alza, con el vaivén de cada uno partido a partido
     (`SGADD_RESUMEN.enAlzaDe`). Sin ocho partidos no hay respuesta. */
  function enAlza(M) {
    const out = new Map();
    if (!M.idx4) return out;
    const filasDe = (idx, j) => ((idx.liga.jugadorPartidos && idx.liga.jugadorPartidos.get(j.__clave)) || [])
      .filter(f => !f.__equipo || f.__equipo === M.e.clave);
    (M.idx4.liga.jugadoresPorEquipo.get(M.e.clave) || []).forEach((j) => {
      if (/TIPO/i.test(String(j['NOMBRES']))) return;
      const subas = R.enAlzaDe(filasDe(M.idx, j), filasDe(M.idx4, j));
      if (!subas) return;
      out.set(j.__clave, { nombre: j['NOMBRES'], subas: subas.map(s => ({ label: s.label, antes: SGADD.formatear(s.k, s.antes), ahora: SGADD.formatear(s.k, s.ahora) })) });
    });
    return out;
  }

  /* Los 3 puntos fuertes y los 3 a corregir, con el criterio de Diagnóstico
     (`SGADD_CONCLUSIONES`). Acá se descartan las que repiten la cabecera y
     las que no se separan de la liga más que el error de la temporada. */
  function sostenerCorregir(M) {
    if (typeof SGADD_CONCLUSIONES === 'undefined') return null;
    const c = SGADD_CONCLUSIONES.equipo(M.idx, M.e, { sinTope: true });
    const ligaDe = (it) => M.idx.leer(M.e.clave, it.clave);
    const peor = (it) => { const r = ligaDe(it); return !!(r && esNum(r.valor) && esNum(r.tipo) && (r.invertida ? r.valor > r.tipo : r.valor < r.tipo)); };
    const lejos = (it) => { const r = ligaDe(it); return !!r && R.lejosDeLaLiga(r.valor, r.tipo, M.ruido(it.clave)); };
    const libre = (it) => EN_CABECERA.indexOf(it.clave) === -1;
    const armar = (it) => {
      const r = ligaDe(it);
      const u = M.idx4 ? M.idx4.leer(M.e.clave, it.clave) : null;
      return { clave: it.clave, label: ETIQUETA_KPI[it.clave] || it.titulo, valor: it.valor, num: r ? r.valor : null,
        liga: r ? r.tipoFormateado : '—', ligaNum: r ? r.tipo : null, puesto: M.idx.ranking(M.e.clave, it.clave),
        u4: u ? u.formateado : null, cambio: (u && r) ? R.cambio(u.valor, r.valor, r.invertida, M.ruido(it.clave), 4) : null,
        tab: DEFENSA.indexOf(it.clave) !== -1 ? 'defensiva' : 'ofensiva' };
    };
    const vistos = new Set();
    const sostener = R.sinRepetidos(c.fortalezas.filter(it => libre(it) && lejos(it)), vistos).slice(0, MAX_KPI);
    const malas = c.alertas.filter(libre).concat(c.ajustes.filter(it => libre(it) && peor(it) && lejos(it)));
    return { sostener: sostener.map(armar), corregir: R.sinRepetidos(malas, vistos).slice(0, MAX_KPI).map(armar) };
  }

  function bajasDelBuzon(idx, clave) {
    return (typeof simuladorBajasDe === 'function') ? simuladorBajasDe(idx, clave) : [];
  }

  /* ---------- todo lo que la pestaña muestra ---------- */

  /* El nombre de la fase abierta, para rotular la columna en una eliminación. */
  function nombreFase() {
    const st = (app() && app().estado) || {};
    const t = st.tramoIndice || { fase: st.fase };
    const s = String(t.label || t.fase || 'Fase abierta').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /* El cliente recibe `Base Datos J` con su plantel nada más: en una
     eliminación el índice sale de esas filas y el «reemplazo de la liga»
     serían sus propios suplentes. Se toma el del índice regular del libro. */
  function reemplazoDeRespaldo() {
    const al = app() && app().estado && app().estado.alcance;
    const recortada = !!(al && Array.isArray(al.hojasRecortadas) && al.hojasRecortadas.indexOf('Base Datos J') !== -1);
    let reg = null;
    try { reg = app().idxRegular ? app().idxRegular() : null; } catch (e) { reg = null; }
    const equipos = reg ? new Set((reg.liga.jugadores || []).map(j => SGADD.claveEquipo(j['EQUIPO']))) : new Set();
    /* Administración también: en una eliminación el reemplazo de la fase
       abierta son dos equipos. Sin la regular, solo es falta si llega recortado. */
    if (equipos.size < 2 || typeof SGADD_4F === 'undefined') return { falta: recortada };
    return { falta: false, reemplazo: SGADD_4F.reemplazoLiga(reg) };
  }

  /* El índice del año entero, en una eliminación y si trae al equipo. */
  function idxAnioDe(e, postemporada) {
    if (!postemporada) return null;
    try {
      const t = app().idxTemporada(null);
      return t && t.idx && t.idx.get(e.clave) ? t.idx : null;
    } catch (err) { return null; }
  }

  function modelo(idx, e) {
    const M = { idx: idx, e: e, pase: conPase() };
    M.idx4 = idx4De(idx, e);
    let postemporada = false;
    try { postemporada = !!(app() && app().enPostemporada && app().enPostemporada()); } catch (err) { postemporada = false; }
    M.idxAnio = idxAnioDe(e, postemporada);
    if ((!M.idx4 && estado.ventana === 'u4') || (!M.idxAnio && estado.ventana === 'anio')) estado.ventana = 'temporada';
    M.idxSel = estado.ventana === 'u4' ? M.idx4 : estado.ventana === 'anio' ? M.idxAnio : idx;
    M.rotTemp = postemporada ? nombreFase() : 'Temporada';
    M.ventanaTxt = estado.ventana === 'u4' ? 'Últimos 4' : estado.ventana === 'anio' ? 'Año completo' : M.rotTemp;

    /* El vaivén de cada métrica, partido a partido: se calcula una vez. */
    const vaivenes = new Map();
    M.ruido = (k) => {
      if (!vaivenes.has(k)) vaivenes.set(k, R.vaiven(R.serieEquipo(idx, e, k)));
      return vaivenes.get(k);
    };

    /* El récord, los márgenes y el historial cuentan también lo cargado a
       mano, como la tabla y la racha. */
    const fila = (typeof clasifFilaDe === 'function') ? clasifFilaDe(idx, e.clave) : null;
    const box = (e.partidos || []).map(p => ({ fecha: p.__fecha || null,
      gano: SGADD.texto(p['RESULTADO']).toUpperCase() === 'GANADO', a: SGADD.num(p['PTS']), b: SGADD.num(p['PTSopp']),
      rival: (typeof equiposRival === 'function') ? equiposRival(p, e) : '' }));
    M.fila = fila;
    M.historia = R.historia(box, (fila && fila.detalleManual) || []);

    M.ratings = RATINGS.map(([k, label]) => {
      const t = idx.leer(e.clave, k);
      const u = M.idx4 ? M.idx4.leer(e.clave, k) : null;
      const inv = !!(SGADD.METRICAS[k] && SGADD.METRICAS[k].invertida);
      return { k: k, label: label, temporada: t, u4: u, invertida: inv,
        cambio: (t && u) ? R.cambio(u.valor, t.valor, inv, M.ruido(k), 4) : null };
    });
    M.puntos = sostenerCorregir(M);
    M.alza = enAlza(M);

    const ag = agendaDe(idx, e);
    M.agendaEstado = ag.estado;
    M.agenda = ag.a;
    const hoy = M.agenda ? M.agenda.hoy : new Date().toISOString().slice(0, 10);
    const sana = M.agenda ? agendaSana(M.agenda) : { sanos: [], sacados: 0 };
    M.sacados = sana.sacados;
    M.proximos = sana.sanos.filter(p => !p.jugado && p.fecha >= hoy).slice(0, R.PROXIMOS);
    const mios = sana.sanos.length ? sana.sanos : M.historia.filter(p => p.t !== null).map(p => ({
      fecha: new Date(p.t).toISOString().slice(0, 10), jugado: true }));
    M.calendario = R.contextoCalendario(mios, hoy);
    M.concentracion = R.concentracion(M.idxSel.liga.jugadoresPorEquipo.get(e.clave) || []);

    const proy = idxProyeccion(idx);
    M.idxSim = proy.idx;
    M.conTemporada = proy.temporada;
    const resp = M.conTemporada ? reemplazoDeRespaldo() : { falta: false };
    M.sinReemplazo = resp.falta;
    M.reemplazo = resp.reemplazo;
    M.bajasBase = bajasDelBuzon(M.idxSim, e.clave);
    M.bajasEf = conOnOff(R.bajasEfectivas(M.bajasBase, estado.overrides), e);
    M.escenario = R.cambiosDeEscenario(M.bajasBase, estado.overrides);
    M.conEscenario = puede('equipos.resumen-escenario') && !M.sinReemplazo;
    if (!M.conEscenario) M.escenario = { sin: [], con: [], activo: false };
    M.sim = null; M.simEsc = null;
    if (M.proximos.length && !M.pase) {
      const o = { idx: M.idxSim, clave: e.clave, partidos: M.proximos, reemplazo: resp.reemplazo,
        bajasDe: (k) => M.sinReemplazo ? [] : bajasDelBuzon(M.idxSim, k) };
      M.sim = R.simular(Object.assign({}, o, { bajas: M.sinReemplazo ? [] : conOnOff(M.bajasBase, e) }));
      M.simEsc = M.escenario.activo ? R.simular(Object.assign({}, o, { bajas: M.bajasEf })) : null;
    }
    M.costo = costoDe(M);
    plantelSimulado(M);
    return M;
  }

  /* Quién se puede simular, a quién el box score no le mide costo (se dice
     ANTES de tocar), quién absorbe minutos y qué quinteto se rompe. */
  function plantelSimulado(M) {
    M.simulables = new Set(); M.neutros = new Map(); M.absorben = new Map(); M.quinteto = null;
    if (typeof SGADD_4F === 'undefined' || !SGADD_4F.plantelDe) return;
    const plantel = SGADD_4F.plantelDe(M.idxSim, M.e.clave);
    plantel.forEach(j => M.simulables.add(R.normNombre(j.nombre)));
    if (!M.conEscenario) return;
    const opts = { reemplazo: M.reemplazo };
    plantel.forEach((j) => {
      const baja = conOnOff([{ nombre: j.nombre }], M.e)[0];
      const r = SGADD_4F.impactoBajas(M.idxSim, M.e.clave, [baja], opts);
      const x = r && r.ok ? r.jugadores[0] : null;
      if (!x || !x.sinCosto) return;
      const oo = baja.onOff;
      M.neutros.set(R.normNombre(j.nombre), { pj: x.pj, dif: oo && esNum(oo.dif) ? oo.dif : null });
    });
    if (!M.escenario.activo) return;
    const imp = M.bajasEf.length ? SGADD_4F.impactoBajas(M.idxSim, M.e.clave, M.bajasEf, opts) : null;
    R.minutosEnteros(imp && imp.ok ? imp.reparto : []).forEach(x => M.absorben.set(R.normNombre(x.nombre), x.min));
    M.quinteto = quintetoRoto(M);
  }

  function quintetoRoto(M) {
    const paq = estado.paqs.get(claveOo(M.e.nombre));
    if (!paq || !hayPbp() || typeof SGADD_UNIDADES === 'undefined') return null;
    try {
      const top = SGADD_UNIDADES.unidades(paq, SGADD_UNIDADES.muestra(paq, {}), 5).slice().sort((a, b) => b.min - a.min)[0];
      if (!top) return null;
      const fuera = new Set(M.escenario.sin.map(R.normNombre));
      const esta = top.ids.some(id => paq.jugadores && paq.jugadores[id] && fuera.has(R.normNombre(paq.jugadores[id].n)));
      return esta ? { min: Math.round(top.min) } : null;
    } catch (err) { if (typeof console !== 'undefined') console.warn('[resumen] quinteto', err); return null; }
  }

  /* Qué le mide el box score a las ausencias que se tocaron. «Sin costo» no
     es «cero»: es que la planilla no ve lo que ese jugador aporta. */
  function costoDe(M) {
    const out = { sinCosto: [], nulo: false };
    if (!M.escenario.activo || !M.simEsc) return out;
    const tocados = M.escenario.sin.concat(M.escenario.con).map(R.normNombre);
    [M.simEsc.propias, M.sim && M.sim.propias].forEach((imp) => {
      ((imp && imp.jugadores) || []).forEach((j) => {
        if (j.sinCosto && tocados.indexOf(R.normNombre(j.nombre)) !== -1 && out.sinCosto.indexOf(j.nombre) === -1) out.sinCosto.push(j.nombre);
      });
    });
    const a = M.sim.margenMedio, b = M.simEsc.margenMedio;
    out.nulo = a === null || b === null || Math.abs(b - a) < 0.05;
    return out;
  }

  const TEXTO_SIN_COSTO = 'el box score no le mide un costo a su ausencia: no se ajusta';

  /* ===================== BLOQUES ===================== */

  function selector(M) {
    const motivo = M.idx4 ? '' : ' title="Con menos de ' + R.MIN_PARTIDOS_VENTANA + ' partidos, los últimos 4 son casi toda la temporada."';
    const btn = (id, txt, off) => '<button type="button" id="rsmVent_' + id + '" class="rsm-vent" aria-pressed="' + (estado.ventana === id) + '"'
      + (off ? ' disabled' + motivo : '') + ' onclick="SGADD_RESUMENUI.ventana(\'' + id + '\')">' + txt + '</button>';
    return '<div class="rsm-barra rsm-noprint">'
      + '<div role="group" aria-label="Período de la pestaña" class="rsm-vents">' + btn('temporada', esc(M.rotTemp)) + btn('u4', 'Últimos 4', !M.idx4)
      + (M.idxAnio ? btn('anio', 'Año completo') : '') + '</div>'
      + '<button type="button" class="rsm-boton" onclick="SGADD_RESUMENUI.pdf()">PDF de una hoja</button></div>';
  }

  /* ---------- fila 1 · el pulso ---------- */

  function puestoDe(M) {
    try {
      if (typeof SGADD_CLASIF === 'undefined' || M.conTemporada) return null;
      const reglas = (typeof clasifReglasDeTramo === 'function') ? clasifReglasDeTramo() : null;
      const tabla = SGADD_CLASIF.tabla(M.idx, {
        orden: reglas && reglas.orden,
        manuales: (typeof clasifManualesVigentes === 'function') ? clasifManualesVigentes() : [],
        arrastre: reglas && reglas.arrastre && reglas.arrastre.porClave ? reglas.arrastre : null });
      const f = tabla.filter(x => x.clave === M.e.clave)[0];
      return f ? f.puesto + '.º/' + tabla.length : null;
    } catch (err) { if (typeof console !== 'undefined') console.warn('[resumen] tabla', err); return null; }
  }

  /* Barras divergentes sobre la línea de cero; los últimos 4 resaltados. */
  function margenes(M) {
    const ps = M.historia.slice(-10).filter(p => esNum(p.a) && esNum(p.b));
    if (!ps.length) return vacio('Todavía no hay márgenes para mostrar.');
    const max = ps.reduce((x, p) => Math.max(x, Math.abs(p.a - p.b)), 1);
    return '<div class="rsm-margenes" role="list" aria-label="Márgenes de los últimos ' + ps.length + ' partidos">'
      + ps.map((p, i) => {
        const m = p.a - p.b;
        const alto = Math.max(2, Math.round(18 * Math.abs(m) / max));
        const barra = '<span class="rsm-barra-fill ' + (m >= 0 ? 'rsm-pos' : 'rsm-neg') + '" style="height:' + alto + 'px"></span>';
        const n = '<span class="rsm-margen-n">' + signo(m, 0) + '</span>';
        return '<div role="listitem" class="rsm-margen' + (i >= ps.length - 4 ? ' rsm-reciente' : '') + '" title="' + esc(p.rival) + ' · ' + p.a + '-' + p.b + '">'
          + '<span class="rsm-arriba">' + (m >= 0 ? n + barra : '') + '</span>'
          + '<span class="rsm-abajo">' + (m < 0 ? barra + n : '') + '</span></div>';
      }).join('') + '</div>';
  }

  function bloqueForma(M) {
    const rec = M.fila ? { ganados: M.fila.pg, perdidos: M.fila.pp } : M.e.record;
    const racha = (typeof clasifRachaDe === 'function') ? clasifRachaDe(M.idx, M.e) : M.e.racha;
    const puesto = puestoDe(M);
    const chips = '<div class="rsm-chips rsm-chips-cab">'
      + (puesto ? chip(esc(puesto)) : (M.conTemporada ? chip('Fase de eliminación') : ''))
      + (rec && (rec.ganados + rec.perdidos) ? chip(rec.ganados + '-' + rec.perdidos) : chip('Sin partidos'))
      + (racha && racha.n > 1 ? chip((racha.tipo === 'GANADO' ? '▲ ' : '▼ ') + racha.n + (racha.tipo === 'GANADO' ? ' ganados' : ' perdidos'), racha.tipo === 'GANADO' ? 'rsm-txt-pos' : 'rsm-txt-neg') : '')
      + '</div>';
    const net = M.ratings[2];
    const grande = net.u4
      ? '<p class="rsm-nota">NET RTNG · U4</p><p class="rsm-num">' + esc(net.u4.formateado) + '</p>' + flecha(net.cambio, net.u4.formateado)
        + '<p class="rsm-nota">' + esc(M.rotTemp.toLowerCase()) + ' ' + (net.temporada ? esc(net.temporada.formateado) : '—') + '</p>'
      : '<p class="rsm-nota">NET RTNG · ' + esc(M.rotTemp.toLowerCase()) + '</p><p class="rsm-num">' + (net.temporada ? esc(net.temporada.formateado) : '—') + '</p>';
    const par = M.idx4 ? '<div class="rsm-chips">' + M.ratings.slice(0, 2).map(x => '<span class="rsm-dato">' + x.label + ' U4 <b>'
      + (x.u4 ? esc(x.u4.formateado) : '—') + '</b> ' + flecha(x.cambio, x.u4 && x.u4.formateado) + '</span>').join('') + '</div>' : '';
    return tarjeta('rsm-forma', 'Forma', '<div class="rsm-forma-fila">' + margenes(M) + '<div class="rsm-net">' + grande + '</div></div>' + par,
      ' data-rsm="forma"', ayuda('Forma', [{ t: 'Barras', d: 'Margen de los últimos 10 partidos: arriba ganados, abajo perdidos. Resaltados, los últimos 4.' },
        { t: 'Flechas', d: 'Solo marcan cambio cuando los últimos 4 se separan de la temporada más que el vaivén habitual del equipo (hacen falta 8 partidos). En DRTG, bajar es mejor.' }]), chips);
  }

  function bloqueProximos(M) {
    const t = 'Próximos ' + R.PROXIMOS;
    const extra = ' data-rsm="proximos" id="rsmProximos"';
    const ayudaProx = M.pase ? '' : ayuda(t, [{ t: 'El récord', d: 'El resultado más probable de los próximos partidos; la barra de cada número es su probabilidad y lo sombreado, lo normal.' },
      { t: 'Cómo se proyecta', d: 'Con el Simulador, partido por partido.' + (M.conTemporada ? ' En una fase de eliminación usa la temporada completa.' : '') }]);
    const espera = sinCalendario(M);
    if (espera) return tarjeta('rsm-prox rsm-espera', t, espera, extra, ayudaProx);
    const sacados = M.sacados ? '<p class="rsm-nota">' + M.sacados + (M.sacados === 1 ? ' partido suspendido o con la fecha mal cargada, afuera.'
      : ' partidos suspendidos o con la fecha mal cargada, afuera.') + '</p>' : '';
    if (!M.proximos.length) return tarjeta('rsm-prox', t, vacio('Sin próximos partidos publicados en el fixture.') + sacados, extra, ayudaProx);
    const verEsc = puede('equipos.resumen-escenario');
    const s = (M.simEsc && !M.costo.nulo) ? M.simEsc : M.sim;
    let cab = '';
    const vict = (n) => n + (n === 1 ? ' victoria' : ' victorias');
    /* Con un solo partido la distribución ES la probabilidad (Plan Oro). */
    if (s && s.completo && (verEsc || s.distribucion.dist.length > 2)) {
      const d = s.distribucion.dist, r = s.rango, max = Math.max.apply(null, d) || 1;
      cab = '<div class="rsm-rec"><p><span class="rsm-num">' + R.record(r.moda, r.n) + '</span><span class="rsm-nota">lo normal: '
        + (r.desde === r.hasta ? r.desde : r.desde + ' a ' + r.hasta) + (r.hasta === 1 ? ' victoria' : ' victorias') + '</span></p>'
        + '<div class="rsm-dist" role="img" aria-label="' + esc(d.map((p, k) => vict(k) + ' ' + Math.round(100 * p) + '%').join(', ')) + '">'
        + d.map((p, k) => '<span class="rsm-casilla' + (k >= r.desde && k <= r.hasta ? ' rsm-en-rango' : '') + '" title="' + vict(k) + ': ' + Math.round(100 * p) + '%">'
          + '<i style="height:' + Math.max(2, Math.round(22 * p / max)) + 'px"></i><b>' + k + '</b></span>').join('') + '</div></div>';
    } else if (s && !s.completo) {
      cab = vacio('Sin récord conjunto: ' + (s.faltan === 1 ? 'falta 1 partido' : 'faltan ' + s.faltan + ' partidos') + ' sin proyección.');
    }
    const filas = M.proximos.map((p, i) => {
      const f = s && s.filas[i];
      const pct = f && f.ok && verEsc ? '<b>' + Math.round(100 * f.p) + '%</b>' : (f && !f.ok ? '<span class="rsm-nota" title="' + esc(f.motivo) + '">—</span>' : '');
      return '<li class="rsm-rivchip' + (i === 0 ? ' rsm-primero' : '') + '" title="' + esc(fechaCorta(p.fecha) + ' · ' + p.rival) + '">'
        + logo(p.rival) + '<span class="rsm-rival">' + esc(p.rival) + '</span><span class="rsm-rivmeta"><span class="rsm-lv" title="' + (p.esLocal ? 'Local' : 'Visitante') + '">'
        + (p.esLocal ? 'L' : 'V') + '</span>' + pct + '</span></li>';
    }).join('');
    const plan = (M.pase || !planSinEscenario()) ? '' : '<p class="rsm-nota">% por partido y bajas: Plan Oro.</p>';
    return tarjeta('rsm-prox', t, cab + '<ul class="rsm-rivales">' + filas + '</ul>' + sacados + plan, extra, ayudaProx);
  }

  function bloqueDescanso(M) {
    const c = M.calendario;
    const dato = (valor, rotulo) => '<li><b>' + valor + '</b><span>' + rotulo + '</span></li>';
    const dias = (n) => n === null ? '—' : n + ' d';
    const espera = sinCalendario(M);
    if (espera) return tarjeta('rsm-desc rsm-espera', 'Descanso', espera, ' data-rsm="descanso" id="rsmDesc"');
    return tarjeta('rsm-desc', 'Descanso', '<ul class="rsm-tres">'
      + dato(dias(c.diasDesde), c.diasDesde === null ? 'sin partidos' : 'desde el último')
      + dato(dias(c.diasHasta), c.diasHasta === null ? 'sin fecha próxima' : 'hasta el próximo')
      + dato(M.concentracion ? coma(M.concentracion.pct, 0) + '%' : '—', 'minutos de los 5') + '</ul>'
      + (c.visitasSeguidas >= 2 ? '<div class="rsm-chips">' + chip('Gira: ' + c.visitasSeguidas + '.ª visita seguida') + '</div>' : ''),
      ' data-rsm="descanso" id="rsmDesc"', ayuda('Descanso', [{ t: 'Minutos', d: 'Minutos de partido, no carga física: cuánto del total juegan los 5 de más minutos (' + M.ventanaTxt + ').' },
        { t: 'Es contexto', d: 'No suma ni resta puntos a la proyección.' }]));
  }

  /* ---------- fila 2 · sostener, corregir y tiro ---------- */

  function kpi(x, bueno) {
    const max = Math.max(Math.abs(x.num || 0), Math.abs(x.ligaNum || 0)) || 1;
    const ancho = (v) => Math.max(0, Math.min(100, 85 * Math.abs(v || 0) / max));
    return '<button type="button" class="rsm-kpi rend-ficha ' + (bueno ? 'rend-t-pos' : 'rend-t-aviso rsm-kpi-mal') + '" data-kpi="' + esc(x.clave) + '"'
      + ' onclick="equiposVerTab(\'' + x.tab + '\')" title="Ver en la pestaña ' + (x.tab === 'defensiva' ? 'Defensiva' : 'Ofensiva') + '">'
      + '<span class="rend-ficha-l">' + esc(x.label) + '</span>'
      + '<span class="rsm-kpi-fila"><span class="rend-ficha-v">' + esc(x.valor) + '</span>' + (x.puesto ? chip(x.puesto.puesto + '.º/' + x.puesto.de) : '') + flecha(x.cambio, x.u4) + '</span>'
      + '<span class="rsm-kpi-liga">' + (esNum(x.num) && esNum(x.ligaNum) ? '<span class="vbar" aria-hidden="true"><span class="vbar-r ' + (bueno ? 'vbar-ok' : 'vbar-mal') + '" style="width:'
        + ancho(x.num).toFixed(0) + '%"></span><span class="vbar-meta" style="left:' + ancho(x.ligaNum).toFixed(0) + '%"></span></span>' : '')
      + '<span class="rend-ficha-s">liga ' + esc(x.liga) + '</span></span></button>';
  }

  function bloquePuntos(M) {
    const p = M.puntos;
    if (!p) return '';
    const fila = (titulo, l, bueno, sinNada) => '<h5>' + titulo + '</h5>' + (l.length
      ? '<div class="rend-raiz rsm-kpis">' + l.map(x => kpi(x, bueno)).join('') + '</div>' : vacio(sinNada));
    return tarjeta('rsm-puntos', 'Sostener · Corregir',
      fila('▲ Sostener', p.sostener, true, 'Nada se separa de la liga para sostener.')
      + fila('▼ Corregir', p.corregir, false, 'Nada se separa de la liga para corregir.'), ' data-rsm="sostener"',
      ayuda('Sostener · Corregir', [{ t: 'Qué entra', d: 'El criterio de Diagnóstico, sin repetir las cuatro de la cabecera y solo lo que se separa de la liga más que el error de la temporada.' },
        { t: 'La barra', d: 'El equipo contra la liga: la marca blanca es el promedio de liga. La flecha compara los últimos 4 con la temporada.' }]));
  }

  /* El signo sale del número YA formateado: un +0,0 es «igual». */
  function difLiga(k, r, ligaR) {
    if (!r || !ligaR || !esNum(r.valor) || !esNum(ligaR.tipo)) return '';
    const d = r.valor - ligaR.tipo;
    /* La resta de dos porcentajes son PUNTOS, no otro porcentaje. */
    const puntos = (v) => SGADD.formatear(k, v).replace(/\s*%$/, ' pts');
    const txt = puntos(Math.abs(d));
    if (txt === puntos(0)) return chip('= liga');
    return chip((d > 0 ? '▲ +' : '▼ −') + esc(txt) + ' vs liga', (ligaR.invertida ? d < 0 : d > 0) ? 'rsm-txt-pos' : 'rsm-txt-neg');
  }

  function bloqueTiro(M) {
    const lee = (k) => M.idxSel.leer(M.e.clave, k);
    const ref = (k) => (estado.ventana === 'anio' ? M.idxAnio : M.idx).leer(M.e.clave, k);
    const barra = (rotulo, valores) => {
      const total = valores.reduce((a, v) => a + (esNum(v.n) ? v.n : 0), 0);
      if (!(total > 0)) return '';
      return '<div class="rsm-reparto"><span>' + esc(rotulo) + '</span><div class="barra-victoria-b" role="img" aria-label="' + esc(rotulo + ': ' + valores.map(v => v.l + ' ' + v.t).join(', ')) + '">'
        + valores.map(v => '<span style="width:' + (100 * (v.n || 0) / total).toFixed(2) + '%;background:' + v.c + '" title="' + esc(v.l + ' ' + v.t) + '"></span>').join('') + '</div></div>';
    };
    const eq = REPARTO.map(([k, l, c]) => { const r = lee(k); return { l: l, c: c, n: r ? r.valor : null, t: r ? r.formateado : '—' }; });
    const lg = REPARTO.map(([k, l, c]) => { const r = ref(k); return { l: l, c: c, n: r ? r.tipo : null, t: r ? r.tipoFormateado : '—' }; });
    const leyenda = '<ul class="rsm-leyenda">' + eq.map((v, i) => '<li><i style="background:' + v.c + '"></i>' + v.l + ' <b>' + esc(v.t) + '</b><small>liga ' + esc(lg[i].t) + '</small></li>').join('') + '</ul>';
    const badges = '<div class="rsm-badges">' + TIRO.map(([k, l]) => { const r = lee(k); return '<div class="rsm-badge"><span>' + l + '</span><b>' + (r ? esc(r.formateado) : '—') + '</b>' + difLiga(k, r, ref(k)) + '</div>'; }).join('') + '</div>';
    return tarjeta('rsm-tiro', 'Tiro · ' + M.ventanaTxt, barra(M.e.nombre, eq) + barra('Liga', lg) + leyenda + badges, ' data-rsm="tiro"',
      ayuda('Tiro', [{ t: 'Reparto', d: 'En qué terminan las plays: 2 puntos, 3 puntos, libres y pérdidas. La barra de la liga usa la mediana de cada parte, llevada a 100.' },
        { t: 'Contra la liga', d: 'eFG%, TS% y PPP, con la diferencia contra la mediana de la liga.' }]));
  }

  /* ---------- fila 3 · plantel y próximo partido ---------- */

  const nombreCorto = (n) => R.primerApellido(n);

  function avatar(nombre, equipo) {
    const dorsal = (typeof torneoPrefijoDorsal === 'function') ? String(torneoPrefijoDorsal(nombre, equipo) || '').trim() : '';
    const url = (typeof torneoFotoJugador === 'function') ? torneoFotoJugador(nombre, equipo) : null;
    return '<span class="uni-avatar rsm-avatar"><span class="uni-avatar-txt" aria-hidden="true">' + esc(dorsal || nombreCorto(nombre).charAt(0)) + '</span>'
      + (url ? '<img src="' + esc(url) + '" alt="" referrerpolicy="no-referrer" class="foto-jugador" onerror="this.remove()">' : '') + '</span>';
  }

  function pillNeutro(x) {
    const onOff = x.dif !== null && x.dif <= 0;
    const titulo = (onOff ? 'Con él en cancha el NET RTNG no fue mejor que sin él (On/Off ' + signo(x.dif) + '); son ' + x.pj + ' partidos y depende de con quién juega.'
      : 'El box score no le mide un costo a su ausencia (' + x.pj + ' partidos).' + (x.dif !== null ? ' On/Off ' + signo(x.dif) + '.' : ''))
      + ' No se ajusta el pronóstico.';
    const texto = (onOff ? 'On/Off neutro' : 'Sin costo medible') + ' · ' + x.pj + ' PJ';
    /* En el teléfono va corta: los PJ quedan en el emergente. */
    const visible = (onOff ? 'On/Off neutro' : 'Sin costo<span class="rsm-largo"> medible</span>') + '<span class="rsm-largo"> · ' + x.pj + ' PJ</span>';
    const pop = (typeof SGADD_FORMA !== 'undefined' && SGADD_FORMA.popAttrBoton)
      ? SGADD_FORMA.popAttrBoton([{ t: texto, d: titulo }], texto + '. ' + titulo) : '';
    return '<button type="button" class="rsm-pill forma-trigger"' + pop + ' title="' + esc(titulo) + '">' + visible + '</button>';
  }

  function bloquePlantel(M) {
    const e = M.e;
    const extra = ' data-rsm="plantel" id="rsmPlantel"';
    const base = (M.idx.liga.jugadoresPorEquipo.get(e.clave) || e.jugadores || []).slice()
      .sort((a, b) => (b['MIN'] || 0) - (a['MIN'] || 0));
    if (!base.length) return tarjeta('rsm-plantelc', 'Plantel', vacio('No hay estadísticas de jugadores cargadas para este equipo.'), extra);
    const sel = new Map((M.idxSel.liga.jugadoresPorEquipo.get(e.clave) || []).map(j => [j.__clave, j]));
    const formato = (v, c) => (typeof plantelTexto === 'function') ? plantelTexto(v, c, 'promedio') : SGADD.formatear(c, v[c]);
    const fuera = new Set(M.bajasEf.map(b => R.normNombre(b.nombre)));
    /* Sin nadie con minutos para simular, todos van en card. */
    const sinMin = M.simulables.size ? base.filter(j => !M.simulables.has(R.normNombre(j['NOMBRES']))) : [];
    const conCard = base.filter(j => sinMin.indexOf(j) === -1);
    const corto = R.apellidos(base.map(j => j['NOMBRES']));
    const elegidos = conCard.filter(j => estado.comparar.has(j.__clave));
    const comparando = elegidos.length > 1;

    const card = (j) => {
      const nombre = j['NOMBRES'];
      const n = R.normNombre(nombre);
      const v = sel.get(j.__clave);
      const est = (typeof SGADD_BUZON !== 'undefined') ? SGADD_BUZON.estadoDe(nombre, j['EQUIPO']) : null;
      const marcado = estado.comparar.has(j.__clave);
      const lleno = !marcado && estado.comparar.size >= MAX_COMPARAR;
      const idN = n.replace(/[^A-Z0-9]+/g, '_');
      const off = fuera.has(n);
      const alza = M.alza.get(j.__clave);
      const neutro = M.neutros.get(n);
      const mas = M.absorben.get(n);
      const dorsal = (typeof torneoPrefijoDorsal === 'function') ? String(torneoPrefijoDorsal(nombre, j['EQUIPO']) || '') : '';
      const marcas = (off ? chip('No juega', 'rsm-txt-neg') : '')
        + (mas ? chip('+' + mas + ' min', 'rsm-txt-pos') : '')
        + (est && est.id !== 'ACTIVO' ? chip(esc(est.emoji + ' ' + est.label)) : '')
        + (alza ? '<span class="bento-chip rsm-txt-pos" title="' + esc('Últimos 4: ' + alza.subas.map(s => s.label + ' ' + s.antes + ' → ' + s.ahora).join(' · ')) + '">▲ En alza</span>' : '')
        + (neutro ? pillNeutro(neutro) : '');
      const juega = (M.conEscenario && M.simulables.has(n))
        ? '<label class="rsm-juega rsm-noprint"><input type="checkbox" role="switch" aria-label="Juega ' + esc(nombre) + '" id="rsmJ_' + idN + '" aria-checked="' + !off + '"' + (off ? '' : ' checked')
          + ' onchange="SGADD_RESUMENUI.juega(\'' + escJs(nombre) + '\', this.checked)"><span>Juega</span></label>' : '';
      const rotulo = (marcado ? 'Quitar de la comparación a ' : 'Comparar a ') + nombre;
      return '<article class="rsm-jcard' + (marcado ? ' rsm-fijada' : '') + (comparando && !marcado ? ' rsm-atenuada' : '') + (off ? ' rsm-fuera' : '') + '" data-jug="' + esc(n) + '">'
        + '<div class="rsm-jcab">' + avatar(nombre, j['EQUIPO']) + '<div class="rsm-jid"><p class="rsm-jnom" title="' + esc(nombre) + '">' + esc(dorsal + corto.get(nombre)) + '</p></div></div>'
        + (marcas ? '<div class="rsm-chips rsm-marcas">' + marcas + '</div>' : '')
        + (v ? '<dl class="rsm-nums">' + COLS_PLANTEL.map(c => '<div><dt>' + c + '</dt><dd data-l="' + c + '">' + esc(formato(v, c)) + '</dd></div>').join('') + '</dl>'
          : '<p class="rsm-nota">No jugó en este período</p>')
        + '<div class="rsm-jpie rsm-noprint"><button type="button" class="rsm-comp" id="rsmC_' + idN + '" aria-pressed="' + marcado + '"' + (lleno ? ' disabled' : '')
        + ' title="' + esc(lleno ? 'Se comparan hasta ' + MAX_COMPARAR : rotulo) + '" aria-label="' + esc(rotulo) + '" onclick="SGADD_RESUMENUI.comparar(\'' + escJs(j.__clave) + '\', ' + !marcado + ')">⇄</button>'
        + juega + '</div></article>';
    };

    const orden = elegidos.concat(conCard.filter(j => !estado.comparar.has(j.__clave)));
    const resto = sinMin.length ? '<p class="rsm-nota rsm-sinmin">Sin minutos: ' + sinMin.map(j => '<span title="' + esc(j['NOMBRES']) + '">' + esc(corto.get(j['NOMBRES'])) + '</span>').join(', ') + '</p>' : '';
    const aviso = estado.comparar.size === 1 ? '<span class="rsm-elegi">Elegí otro para comparar</span>' : '';
    return tarjeta('rsm-plantelc', 'Plantel · ' + M.ventanaTxt, '<div class="rsm-jgrid">' + orden.map(card).join('') + resto + '</div>', extra,
      ayuda('Plantel', [{ t: '▲ En alza', d: 'En los últimos 4 sube en minutos, TS% o USG% por encima de su vaivén habitual, y en ninguna de las otras cae. Hacen falta 8 partidos; el TS% además pide ' + R.MIN_TIROS_TS + ' tiros en la ventana. Puede ser una racha: miralo en su ficha.' },
        { t: 'Comparar', d: 'De 2 a 4: quedan arriba y el resto atenuado.' },
        { t: 'Juega', d: 'Apagarlo recalcula la proyección. No escribe nada en el buzón.' },
        { t: '+N min', d: 'A dónde van los minutos de quien no juega: todos los que suman 1 o más, y el total cierra con lo que se libera.' }]), aviso);
  }

  /* ---------- el próximo partido ---------- */

  function historialCon(M, p) {
    try {
      const temp = app() && app().idxTemporada ? app().idxTemporada(null) : null;
      const idxH = temp && temp.idx ? temp.idx : M.idx;
      const eh = idxH.get(M.e.clave) || M.e;
      const box = (eh.partidos || []).map(q => ({ fecha: q.__fecha || null, a: SGADD.num(q['PTS']), b: SGADD.num(q['PTSopp']),
        rival: (typeof equiposRival === 'function') ? equiposRival(q, eh) : '' }));
      return R.historia(box.map(q => Object.assign(q, { gano: q.a > q.b })), (M.fila && M.fila.detalleManual) || [])
        .filter(q => SGADD.claveEquipo(q.rival) === p.rivalClave && esNum(q.a) && esNum(q.b))
        .map(q => (q.gano ? 'G ' : 'P ') + q.a + '-' + q.b);
    } catch (err) { if (typeof console !== 'undefined') console.warn('[resumen] historial', err); return []; }
  }

  function chipsBajas(rotulo, lista) {
    return '<p class="rsm-bajas"><span>' + esc(rotulo) + '</span>' + (lista === null ? chip('sin plantel en esta vista')
      : lista.length ? lista.map(b => '<span class="bento-chip" title="' + esc((b.motivo || 'Simulado') + ' · ' + b.nombre) + '">' + esc(nombreCorto(b.nombre)) + '</span>').join('')
        : chip('sin bajas')) + '</p>';
  }

  /* Debajo de la barra, contra qué se compara; solo con un escenario. */
  function cambioEscenario(M) {
    if (!M.escenario.activo) return '';
    const a = M.sim && M.sim.filas[0], b = M.simEsc && M.simEsc.filas[0];
    const reset = '<button type="button" class="rsm-boton rsm-noprint" id="rsmReset" onclick="SGADD_RESUMENUI.restablecer()">Restablecer</button>';
    let linea = '', record = '';
    if (a && a.ok && b && b.ok) {
      const d = Math.round(100 * b.p) - Math.round(100 * a.p);
      linea = (puede('equipos.resumen-escenario') ? '<span>antes ' + Math.round(100 * a.p) + ' %</span>'
        + (d ? '<span class="delta-chip delta-' + (d > 0 ? 'pos' : 'neg') + '">' + signo(d, 0) + '</span>' : chip('sin cambio')) : '')
        + '<span>margen ' + signo(a.margen) + ' → ' + signo(b.margen) + '</span>';
      if (M.sim.completo && M.simEsc.completo) record = '<p class="rsm-nota">Próximos ' + M.sim.n + ': ' + R.record(M.sim.rango.moda, M.sim.n) + ' → ' + R.record(M.simEsc.rango.moda, M.simEsc.n) + '</p>';
    }
    const aviso = M.costo.sinCosto.length ? M.costo.sinCosto.map(nombreCorto).join(', ') + ': ' + TEXTO_SIN_COSTO + '.'
      : (M.costo.nulo ? 'El escenario no cambia la proyección de forma medible.' : '');
    return '<div class="rsm-escenario"><p class="rsm-cambio">' + linea + reset + '</p>' + record + (aviso ? '<p class="rsm-nota">' + esc(aviso) + '</p>' : '')
      + (M.quinteto ? '<p class="rsm-nota rsm-roto">Se rompe el quinteto más usado (' + M.quinteto.min + ' min juntos).</p>' : '') + '</div>';
  }

  /* Un solo juego de números enteros, con el redondeo de Próximos 4. */
  function barraProbabilidad(M, p, f, col) {
    const a = Math.round(100 * f.p), b = 100 - a;
    return '<div class="barra-victoria" data-barra-victoria="1"><p class="barra-victoria-t">Probabilidad de victoria previa</p>'
      + '<div class="barra-victoria-b" role="img" aria-label="' + esc(M.e.nombre + ' ' + a + ' %, ' + p.rival + ' ' + b + ' %') + '"><span style="width:' + a + '%;background:' + col.propio + '"></span><span style="width:' + b + '%;background:' + col.rival + '"></span></div>'
      + '<div class="barra-victoria-n"><b style="color:' + col.propio + '" title="' + esc(M.e.nombre) + '">' + a + ' %</b><b style="color:' + col.rival + '" title="' + esc(p.rival) + '">' + b + ' %</b></div></div>';
  }

  function probabilidad(M) {
    const s = M.simEsc || M.sim;
    const f = s && s.filas[0];
    return puede('equipos.resumen-escenario') && f && f.ok ? f : null;
  }

  function bloquePanel(M) {
    const t = 'Próximo partido';
    const extra = ' data-rsm="cruce" id="rsmPanel"';
    const p = M.proximos[0];
    const espera = sinCalendario(M);
    if (espera) return tarjeta('rsm-panel rsm-espera', t, espera, extra);
    if (!p) return tarjeta('rsm-panel', t, vacio('Sin próximo partido publicado.'), extra);
    const hist = historialCon(M, p);
    const cuando = fechaCorta(p.fecha) + (p.hora ? ' · ' + p.hora : '') + ' · ' + (p.esLocal ? 'Local' : 'Visitante') + (p.sede ? ' · ' + p.sede : '');
    const cab = '<p class="rsm-rivalg">' + logo(p.rival) + '<span>' + esc(p.rival) + '</span></p>'
      + '<p class="rsm-nota rsm-linea1" title="' + esc(cuando) + '">' + esc(cuando) + '</p>'
      + '<p class="rsm-nota">' + (hist.length ? esc(hist.join(' · ')) + ' en la temporada' : 'Sin cruces previos en la temporada') + '</p>';
    if (M.pase) return tarjeta('rsm-panel', t, cab + bajasHtml(M, p), extra);

    const f = probabilidad(M);
    const col = (typeof equiposColoresCruce === 'function') ? equiposColoresCruce(M.e.nombre, p.rival) : { propio: '#f7941e', rival: '#60a5fa' };
    const barra = f ? barraProbabilidad(M, p, f, col) : '';

    const rivalEnIdx = M.idxSim.get(p.rivalClave);
    let cruces = '';
    if (!rivalEnIdx) cruces = vacio('El rival es de otra zona o todavía no tiene partidos: el cruce no se proyecta.');
    else if (!puede('equipos.resumen-cruce')) {
      cruces = '<p class="rsm-nota">Los cruces clave están desde el Plan Plata.</p>'
        + (SGADD_UI.pedirPlan ? '<div class="rsm-noprint">' + SGADD_UI.pedirPlan('Plata') + '</div>' : '');
    } else {
      const d = (typeof SGADD_SCOUT !== 'undefined')
        ? SGADD_SCOUT.duelosCruzados(M.idxSim, M.e.clave, p.rivalClave, p.esLocal ? M.e.clave : p.rivalClave, p.esLocal ? p.rivalClave : M.e.clave)
        : null;
      if (!d || !d.ok) cruces = vacio((d && d.motivo) || 'Sin muestra suficiente para cruzar los dos equipos.');
      else {
        const top = d.filas.slice().sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).slice(0, 3);
        const max = Math.abs(top[0] ? top[0].balance : 0) || 1;
        cruces = '<ul class="rsm-cruces">' + top.map(x => '<li data-cruce="' + esc(x.label) + '"><span>' + esc(x.label) + '</span><b class="'
          + (x.balance >= 0 ? 'rsm-txt-pos' : 'rsm-txt-neg') + '" title="' + (x.balance >= 0 ? 'Inclina a favor' : 'Inclina al rival') + '">' + (x.balance >= 0 ? '◀' : '▶') + ' ' + signo(x.balance) + '</b>'
          + '<div class="dbar" aria-hidden="true"><div class="dbar-r ' + (x.balance >= 0 ? 'dbar-pos' : 'dbar-neg') + '" style="width:' + Math.min(50, 50 * Math.abs(x.balance) / max).toFixed(1) + '%"></div></div></li>').join('') + '</ul>';
      }
    }
    const puedeScout = typeof SGADD_AUTH === 'undefined' || !SGADD_AUTH.puedoAcceder || SGADD_AUTH.puedoAcceder('scouting').ok;
    const boton = (rivalEnIdx && puedeScout)
      ? '<button type="button" class="rsm-boton rsm-noprint" onclick="SGADD_RESUMENUI.scouting(\'' + escJs(p.rivalClave) + '\', ' + (p.esLocal ? 'true' : 'false') + ')">Ir a Scouting</button>' : '';
    const notas = (M.conTemporada ? chip('Con la temporada completa') : '') + (M.sinReemplazo ? '<p class="rsm-nota">Sin el plantel de la liga en esta fase: no se simulan bajas.</p>' : '');
    return tarjeta('rsm-panel', t, cab + barra + cambioEscenario(M) + '<h5>Cruces clave</h5>' + cruces + bajasHtml(M, p) + notas + boton, extra,
      ayuda(t, [{ t: 'Margen', d: 'Es el del modelo; en un cruce casi empatado puede diferir algo del marcador del Simulador o del Scouting.' + (M.conTemporada ? ' En una fase de eliminación usa la temporada completa, igual que Scouting, que es a donde lleva el botón.' : '') },
        { t: 'Cruces clave', d: '◀ a favor, ▶ del rival, en puntos. Salen del cruce con los planteles completos: apagar un jugador mueve el margen y la probabilidad, no estos tres.' },
        { t: 'Bajas', d: 'Carga manual del buzón: no salen de la planilla.' }]));
  }

  function bajasHtml(M, p) {
    if (typeof SGADD_BUZON === 'undefined') return '<p class="rsm-nota">Buzón de estados no disponible en esta vista.</p>';
    const rivalCon = (M.idxSim.liga.jugadoresPorEquipo.get(p.rivalClave) || []).length > 0;
    return '<h5>Bajas</h5>' + chipsBajas(M.e.nombre, M.bajasEf) + chipsBajas(p.rival, rivalCon ? bajasDelBuzon(M.idxSim, p.rivalClave) : null);
  }

  /* En el teléfono el panel queda arriba: mientras se recorre el plantel, una
     barra compacta con lo que cambia. */
  function barraMovil(M) {
    const p = M.proximos[0];
    const f = p ? probabilidad(M) : null;
    if (!f) return '<div id="rsmMovil" class="rsm-movil rsm-vacia rsm-noprint"></div>';
    const a = M.escenario.activo && M.sim && M.sim.filas[0];
    const d = a && a.ok ? Math.round(100 * f.p) - Math.round(100 * a.p) : null;
    return '<div id="rsmMovil" class="rsm-movil rsm-noprint"><span class="rsm-rival" title="' + esc(p.rival) + '">vs ' + esc(p.rival) + '</span><b>' + Math.round(100 * f.p) + ' %</b>'
      + (d === null ? '' : d ? '<span class="delta-chip delta-' + (d > 0 ? 'pos' : 'neg') + '">' + signo(d, 0) + '</span>' : '<span class="rsm-igual" title="El escenario no mueve la probabilidad">=</span>')
      + (M.escenario.activo ? '<button type="button" class="rsm-boton" id="rsmResetMovil" title="Restablecer" aria-label="Restablecer" onclick="SGADD_RESUMENUI.restablecer()">↺</button>' : '') + '</div>';
  }

  function textoEscenarioActivo(M) {
    const c = M.escenario;
    const partes = [];
    if (c.sin.length) partes.push('sin ' + c.sin.join(', '));
    if (c.con.length) partes.push('con ' + c.con.join(', '));
    const s = M.simEsc, b = M.sim;
    if (!s || !b || s.margenMedio === null || b.margenMedio === null) partes.push('sin próximos partidos para proyectar');
    else if (M.costo.nulo) {
      partes.push(M.costo.sinCosto.length ? TEXTO_SIN_COSTO : 'no cambia la proyección de forma medible');
    } else {
      partes.push('margen por partido ' + signo(s.margenMedio - b.margenMedio));
      if (s.completo && b.completo) partes.push(R.record(b.rango.moda, b.n) + ' → ' + R.record(s.rango.moda, s.n));
      if (M.costo.sinCosto.length) partes.push('a ' + M.costo.sinCosto.join(', ') + ' el box score no le mide un costo');
    }
    return 'Escenario simulado: ' + partes.join(' · ');
  }

  function cuerpo() {
    const a = estado.args;
    if (!a) return '';
    if (app() && app().enLlave && app().enLlave()) {
      return vacio('La llave entre zonas se juega en otro libro: elegí una fase de la zona para ver el resumen.');
    }
    if (!a.e.partidos || !a.e.partidos.length) {
      return vacio('Este equipo todavía no tiene partidos cargados en esta fase.');
    }
    const M = modelo(a.idx, a.e);
    estado.modelo = M;
    /* El panel va antes que el plantel: en el teléfono se lee primero. */
    return '<div class="rsm">' + selector(M)
      + '<div class="rsm-fila1">' + bloqueForma(M) + bloqueProximos(M) + bloqueDescanso(M) + '</div>'
      + '<div class="rsm-fila2">' + bloquePuntos(M) + bloqueTiro(M) + '</div>'
      + '<div class="rsm-fila3">' + bloquePanel(M) + '<div class="rsm-col">' + bloquePlantel(M) + barraMovil(M) + '</div></div></div>';
  }

  /* ===================== EVENTOS ===================== */

  function html(idx, e) {
    sincronizarAmbito(e);
    estado.args = { idx: idx, e: e };
    soltarFallidos();
    /* El On/Off se pide al montar: la píldora y la proyección lo necesitan
       antes de que alguien toque un interruptor. */
    estado.modelo = null;
    const dentro = cuerpo();
    if (estado.modelo) pedirOnOff(estado.modelo);
    /* La región que se anuncia queda afuera de todo lo que se repinta. */
    return '<div id="resumenRoot">' + dentro + '</div><div id="rsmVivo" class="rsm-oculto" aria-live="polite"></div>';
  }

  /* Lo que un lector de pantalla tiene que escuchar de lo que cambió. */
  function textoVivo(M) {
    if (!M) return '';
    const partes = [];
    if (!M.proximos.length && M.agendaEstado === 'pidiendo') partes.push('Cargando el calendario');
    if (!M.proximos.length && M.agendaEstado === 'falla') partes.push('No se pudo leer el calendario');
    if (M.escenario.activo) {
      const f = probabilidad(M);
      partes.push(textoEscenarioActivo(M) + (f ? ' · probabilidad ' + Math.round(100 * f.p) + ' %' : ''));
    }
    if (estado.comparar.size === 1) partes.push('Elegí otro para comparar');
    return partes.join('. ');
  }

  function anunciar() {
    const v = document.getElementById('rsmVivo');
    if (!v) return;
    let t = textoVivo(estado.modelo);
    if (!t && /Escenario/.test(v.textContent || '')) t = 'Escenario restablecido';
    if (v.textContent !== t) v.textContent = t;
  }

  /* Repintar no le saca el foco a nadie: se restaura solo si estaba en la
     pestaña (un repintado asíncrono llega cuando el DT ya puede estar en otro
     lado). `preferido` manda cuando el control tocado desaparece. */
  function conFoco(n, pintar, preferido) {
    const act = document.activeElement;
    const id = (n && act && n.contains && n.contains(act) && act.id) || null;
    pintar();
    const destino = preferido || id;
    const f = destino ? document.getElementById(destino) : null;
    if (f && f.focus) f.focus({ preventScroll: true });
  }

  function repintar(preferido) {
    if (typeof document === 'undefined') return;
    const n = document.getElementById('resumenRoot');
    /* Si el DT cambió de categoría o de equipo, pinta `equiposPintar`. */
    if (!n || !estado.args || ambitoDe(estado.args.e) !== estado.ambito) return;
    /* Reemplazar el contenido no puede mover la lectura. */
    const x = window.scrollX, y = window.scrollY;
    const lados = Array.from(n.querySelectorAll ? n.querySelectorAll('.scrollbox') : []).map(s => s.scrollLeft);
    conFoco(n, () => {
      n.innerHTML = cuerpo();
      Array.from(n.querySelectorAll ? n.querySelectorAll('.scrollbox') : []).forEach((s, i) => { s.scrollLeft = lados[i] || 0; });
      if (window.scrollTo) window.scrollTo(x, y);
    }, preferido);
    /* El calendario puede haber traído rivales: se piden sus On/Off. */
    if (estado.modelo) pedirOnOff(estado.modelo);
    anunciar();
  }

  function ventana(v) {
    estado.ventana = (v === 'u4' || v === 'anio') ? v : 'temporada';
    repintar();
  }

  /* Un interruptor mueve Próximos, el panel, el plantel y la barra del
     teléfono: se repintan esos, no la pestaña (las fotos no parpadean). */
  function repintarEscenario(preferido) {
    if (typeof document === 'undefined') return;
    const a = estado.args;
    const ids = ['rsmProximos', 'rsmPanel', 'rsmPlantel', 'rsmMovil'];
    const nodos = a && ambitoDe(a.e) === estado.ambito ? ids.map(id => document.getElementById(id)) : [];
    if (!nodos.length || nodos.some(n => !n)) { repintar(preferido); return; }
    const ancho = () => Array.from(document.querySelectorAll('#rsmPanel .barra-victoria-b span'));
    const antes = ancho().map(n => n.style.width);
    const M = modelo(a.idx, a.e);
    estado.modelo = M;
    conFoco(document.getElementById('resumenRoot'), () => {
      [bloqueProximos, bloquePanel, bloquePlantel, barraMovil].forEach((f, i) => { nodos[i].outerHTML = f(M); });
    }, preferido);
    /* La barra de probabilidad se mueve desde donde estaba. */
    const nuevos = ancho();
    if (antes.length === nuevos.length && typeof window.requestAnimationFrame === 'function') {
      const fin = nuevos.map(n => n.style.width);
      nuevos.forEach((n, i) => { n.style.width = antes[i]; });
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => nuevos.forEach((n, i) => { n.style.width = fin[i]; })));
    }
    anunciar();
  }

  function juega(nombre, si) {
    estado.overrides.set(R.normNombre(nombre), { nombre: nombre, juega: !!si });
    estado.ultimoSwitch = 'rsmJ_' + R.normNombre(nombre).replace(/[^A-Z0-9]+/g, '_');
    soltarFallidos();
    repintarEscenario();
    if (estado.modelo) pedirOnOff(estado.modelo);
  }

  function restablecer() {
    estado.overrides = new Map();
    /* El botón desaparece: el foco vuelve al último interruptor, no a <body>. */
    repintarEscenario(estado.ultimoSwitch);
  }

  function comparar(clave, si) {
    if (!si) estado.comparar.delete(clave);
    else if (estado.comparar.size < MAX_COMPARAR) estado.comparar.add(clave);
    repintar();
  }

  function scouting(rivalClave, esLocal) {
    if (typeof SCOUT_UI === 'undefined' || !estado.args) return;
    SCOUT_UI.local = esLocal ? estado.args.e.clave : rivalClave;
    SCOUT_UI.visitante = esLocal ? rivalClave : estado.args.e.clave;
    SCOUT_UI.claveRival = rivalClave;
    SCOUT_UI.forzado = null;
    if (typeof navigate === 'function') navigate('scouting');
  }

  /* ===================== EL PAPEL ===================== */

  /** El sello del PDF con un escenario activo, o ''. */
  function selloPdf(M) {
    if (!M || !M.escenario.activo) return '';
    return '<p class="rsm-sello">ESCENARIO SIMULADO · ' + esc(textoEscenarioActivo(M).replace('Escenario simulado: ', '')) + '</p>';
  }

  function pdf() {
    const a = estado.args;
    if (!a || typeof document === 'undefined') return;
    repintar();
    const origen = document.getElementById('resumenRoot');
    if (!origen) return;
    const previo = document.getElementById('resumenSalida');
    if (previo) previo.remove();
    const copia = origen.cloneNode(true);
    copia.removeAttribute('id');
    copia.querySelectorAll('.rsm-noprint, .card-ayuda').forEach(n => n.remove());
    /* La hoja impresa oculta los botones: las tarjetas que lo son pasan a
       ser texto o el PDF sale sin ellas. */
    copia.querySelectorAll('button').forEach((b) => {
      const d = document.createElement('div');
      d.className = b.className;
      d.innerHTML = b.innerHTML;
      b.replaceWith(d);
    });
    /* El estado del interruptor va en `checked` del nodo, que no se clona en el atributo. */
    copia.querySelectorAll('input').forEach(n => n.remove());
    copia.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    const p = app() && app().planillaActual ? app().planillaActual() : null;
    const salida = document.createElement('div');
    salida.id = 'resumenSalida';
    salida.innerHTML = '<div class="rsm-hoja"><header><h1>Resumen · ' + esc(a.e.nombre) + '</h1><p>' + esc(p ? p.label : '')
      + ' · ' + esc(SGADD_UI.fechaHoy()) + ' · Período: ' + esc(estado.modelo ? estado.modelo.ventanaTxt : '') + '</p>'
      + selloPdf(estado.modelo) + '</header></div>';
    salida.firstChild.appendChild(copia);
    document.body.appendChild(salida);
    document.body.classList.add('modo-resumen-print');
    /* Una hoja A4: si el contenido no entra, se achica entero. */
    const hoja = salida.firstChild;
    const ALTO_UTIL = 900;   // px: A4 menos márgenes, encabezado y pie de hoja
    if (hoja.offsetHeight > ALTO_UTIL) hoja.style.zoom = String(Math.max(0.5, ALTO_UTIL / hoja.offsetHeight));
    SGADD_UI.inyectarPieDeHoja('resumenSalida', null, a.e.nombre);
    SGADD_UI.tituloPdf('Resumen - ' + a.e.nombre);
    SGADD_UI.embeberImagenes('#resumenSalida');
    let respaldo = null;
    const limpiar = () => {
      window.removeEventListener('afterprint', limpiar);
      clearTimeout(respaldo);
      document.body.classList.remove('modo-resumen-print');
      salida.remove();
    };
    window.addEventListener('afterprint', limpiar);
    respaldo = setTimeout(limpiar, 60000);
    setTimeout(() => window.print(), 300);
  }

  return {
    RATINGS, EN_CABECERA, estado, html, repintar, modelo, cuerpo, selloPdf, textoEscenarioActivo,
    ventana, juega, restablecer, comparar, scouting, pdf, olvidarFixture, reintentar, textoVivo, pedirOnOff,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_RESUMENUI;
