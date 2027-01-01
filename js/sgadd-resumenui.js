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
     · Sin personalizar se pinta el tablero de siempre; personalizado, el
       orden del DT. Los widgets de Equipos son las MISMAS sub-cards de la
       ficha (`data-subcard`): acá no se reescribe ningún bloque.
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
    editando: false,         // modo «Personalizar»
    catalogoAbierto: false,
    confirmando: false,      // «Volver al original» pide confirmación en línea
    movil: false,            // con qué orden arranca el tablero al editar
    visibles: [],            // los widgets pintados, en orden
    aviso: '',               // lo próximo que se anuncia
    recien: null,            // el widget recién agregado, para señalarlo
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
  const NV = () => (typeof SGADD_NIVEL !== 'undefined') ? SGADD_NIVEL : null;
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
  const tarjeta = (clase, titulo, cuerpo, extra, ayudaHtml, chipsCab, widget) => '<section class="rsm-card ' + clase + '"' + (extra || '') + '>'
    + '<div class="rsm-cab"><h4 class="rsm-titulo">' + tituloDe(widget, titulo) + '</h4>' + (chipsCab || '') + (ayudaHtml || '') + '</div>' + cuerpo + '</section>';
  const chip = (txt, tono) => '<span class="bento-chip' + (tono ? ' ' + tono : '') + '">' + txt + '</span>';
  /* El cambio de 4 partidos: chip solo cuando hay cambio; sin cambio, un «=»
     que dice el valor al apoyar el puntero. Nunca solo color. */
  const flecha = (c, u4) => {
    if (!c) return '';
    if (c.estado === 'estable') {
      const t = 'Últimos 4: ' + (u4 || '—') + ', sin un cambio que valga marcar';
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
    const editaba = estado.editando;
    estado.editando = false;
    estado.catalogoAbierto = false;
    estado.confirmando = false;
    estado.recien = null;
    /* Cambiar de equipo apaga la edición: lo retenido se resuelve ahora (el
       repintado lo hace quien llamó). */
    if (editaba) almacen.cerrarEdicion(false);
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
        /* El mismo respaldo que la base del Scouting. */
        const reg = app().idxRegular ? app().idxRegular() : null;
        if (reg) return { idx: reg, temporada: true };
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
      /* La agenda de TODOS, para comparar calendarios, con el mismo filtro. */
      todos: (a.partidos || []).filter(p => !fuera(p)),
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

  /* LA PROBABILIDAD DE UN PARTIDO, UNA SOLA CUENTA: la usan «Próximos» y la
     card del rival en Scouting. En eliminación el reemplazo sale de la regular
     y, sin plantel de la liga, no se simulan bajas. */
  function proyectar(idx, clave, partidos, conTemporada) {
    const resp = conTemporada ? reemplazoDeRespaldo() : { falta: false };
    const e = idx.get(clave) || { nombre: clave };
    const bajasDe = (k) => resp.falta ? [] : bajasDelBuzon(idx, k);
    const propias = conOnOff(bajasDe(clave), e);
    const opts = { idx: idx, clave: clave, partidos: partidos, reemplazo: resp.reemplazo, bajasDe: bajasDe };
    return { opts: opts, falta: !!resp.falta, reemplazo: resp.reemplazo, sim: R.simular(Object.assign({}, opts, { bajas: propias })),
      conBajas: propias.length > 0 || partidos.some(p => bajasDe(p.rivalClave).length > 0) };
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
    M.postemporada = postemporada;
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
    const sana = M.agenda ? agendaSana(M.agenda) : { sanos: [], sacados: 0, todos: [] };
    M.hoy = hoy;
    M.todos = sana.todos;
    M.sacados = sana.sacados;
    M.proximos = sana.sanos.filter(p => !p.jugado && p.fecha >= hoy).slice(0, R.PROXIMOS);
    const mios = sana.sanos.length ? sana.sanos : M.historia.filter(p => p.t !== null).map(p => ({
      fecha: new Date(p.t).toISOString().slice(0, 10), jugado: true }));
    M.calendario = R.contextoCalendario(mios, hoy);
    M.concentracion = R.concentracion(M.idxSel.liga.jugadoresPorEquipo.get(e.clave) || []);

    const proy = idxProyeccion(idx);
    M.idxSim = proy.idx;
    M.conTemporada = proy.temporada;
    /* El nivel es del plantel que jugó: el escenario de bajas no lo toca. */
    M.nv = (!M.pase && NV()) ? NV().de(M.idxSim) : null;
    const pro = (M.proximos.length && !M.pase) ? proyectar(M.idxSim, e.clave, M.proximos, M.conTemporada) : null;
    const resp = pro || (M.conTemporada ? reemplazoDeRespaldo() : { falta: false });
    M.sinReemplazo = !!resp.falta;
    M.reemplazo = resp.reemplazo;
    M.ajeno = typeof SGADD !== 'undefined' && !!SGADD.esEquipoPropio && !SGADD.esEquipoPropio(e.clave);
    M.bajasBase = bajasDelBuzon(M.idxSim, e.clave);
    M.bajasEf = conOnOff(R.bajasEfectivas(M.bajasBase, estado.overrides), e);
    M.escenario = R.cambiosDeEscenario(M.bajasBase, estado.overrides);
    M.conEscenario = puede('equipos.resumen-escenario') && !M.sinReemplazo;
    if (!M.conEscenario) M.escenario = { sin: [], con: [], activo: false };
    M.sim = pro ? pro.sim : null;
    M.simEsc = (pro && M.escenario.activo) ? R.simular(Object.assign({}, pro.opts, { bajas: M.bajasEf })) : null;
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

  /* ===================== A DÓNDE LLEVA CADA WIDGET ===================== */

  /* Solo lo que esta sesión puede abrir y hoy tiene algo para mostrar. */
  function destinoVisible(M, id) {
    if (!M || estado.editando) return null;
    /* Los propios no necesitan armar el catálogo: se resuelven por su id. */
    const d = R.destinoDe(R.DESTINOS[id] ? { id: id } : porId().get(id));
    if (!d) return null;
    const entra = (s) => typeof SGADD_AUTH === 'undefined' || !SGADD_AUTH.puedoAcceder || SGADD_AUTH.puedoAcceder(s).ok;
    if (d.seccion === 'scouting') {
      const p = M.proximos[0];
      return !M.pase && p && M.idxSim.get(p.rivalClave) && entra('scouting') ? { seccion: d.seccion, rotulo: 'Scouting' } : null;
    }
    if (d.seccion === 'fixture') return M.agendaEstado !== 'sin' && entra('fixture') ? { seccion: d.seccion, rotulo: 'Fixture' } : null;
    const marca = d.sub || (d.tab === 'diagnostico' ? 'equipo.diagnostico.sostener' : id);
    const box = /^equipo\.box\./.test(marca);
    if (!permitido(M, { id: marca, tab: d.tab, pbp: !box && /^pbp/.test(d.tab), box: box, temporada: R.DE_TEMPORADA.indexOf(marca) !== -1 })) return null;
    const t = pestanas().filter(x => x.id === d.tab)[0];
    return t ? { tab: d.tab, sub: d.sub, rotulo: t.label } : null;
  }

  /* El título es el enlace, no la card: adentro hay controles. Sin destino,
     texto pelado. La flecha no va al papel. */
  function tituloDe(widget, titulo) {
    const d = widget ? destinoVisible(estado.modelo, widget) : null;
    if (!d) return esc(titulo);
    const ver = 'Ver en ' + d.rotulo;
    return '<button type="button" class="rsm-ir" id="' + fichaId(widget) + '_ir" title="' + esc(ver) + '" aria-label="' + esc(titulo + '. ' + ver)
      + '" onclick="SGADD_RESUMENUI.ir(\'' + escJs(widget) + '\')"><span>' + esc(titulo) + '</span><span class="rsm-ir-f rsm-noprint" aria-hidden="true">›</span></button>';
  }

  /* La entrada actual queda escrita con su pestaña y el destino entra con
     `push`: «Atrás» vuelve a Resumen. */
  function dejarVuelta(hash) {
    if (typeof equiposEscribirRuta !== 'function' || typeof history === 'undefined') return;
    equiposEscribirRuta(true);
    history.pushState(null, '', hash);
  }

  function ir(id) {
    const d = destinoVisible(estado.modelo, id);
    if (!d) return;
    if (d.seccion === 'scouting') {
      const p = estado.modelo.proximos[0];
      scouting(p.rivalClave, p.esLocal);
    } else if (d.seccion) {
      dejarVuelta('#' + d.seccion);
      if (typeof navigate === 'function') navigate(d.seccion);
    } else if (typeof equiposSaltar === 'function') equiposSaltar(d.tab, d.sub);
  }

  /* ===================== BLOQUES ===================== */

  function selector(M) {
    const motivo = M.idx4 ? '' : ' title="Con menos de ' + R.MIN_PARTIDOS_VENTANA + ' partidos, los últimos 4 son casi toda la temporada."';
    const btn = (id, txt, off) => '<button type="button" id="rsmVent_' + id + '" class="rsm-vent" aria-pressed="' + (estado.ventana === id) + '"'
      + (off ? ' disabled' + motivo : '') + ' onclick="SGADD_RESUMENUI.ventana(\'' + id + '\')">' + txt + '</button>';
    return '<div class="rsm-barra rsm-noprint">'
      + '<div role="group" aria-label="Período de la pestaña" class="rsm-vents">' + btn('temporada', esc(M.rotTemp)) + btn('u4', 'Últimos 4', !M.idx4)
      + (M.idxAnio ? btn('anio', 'Año completo') : '') + '</div>'
      + '<div class="rsm-acciones"><button type="button" class="rsm-boton" id="rsmPersonalizar" aria-pressed="' + estado.editando + '" onclick="SGADD_RESUMENUI.personalizar()">'
      + (estado.editando ? 'Listo' : 'Personalizar') + '</button>'
      + (estado.editando ? '' : '<button type="button" class="rsm-boton" id="rsmPdf" onclick="SGADD_RESUMENUI.pdf()">Exportar PDF</button>')
      + '</div></div>' + avisoConflicto();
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
        { t: 'Flechas', d: 'Solo marcan cambio cuando los últimos 4 se separan de la temporada más de lo que este equipo suele variar de un partido a otro (hacen falta 8 partidos). En DRTG, bajar es mejor.' }]), chips, 'forma');
  }

  /* La tabla del tramo abierto; en eliminación no hay tabla que comparar, y el
     pase no ve nada derivado de ella contra el rival. */
  function tablaDe(M) {
    if (M.conTemporada || !NV()) return null;
    return NV().tabla(M.idx);
  }

  /* A cuánto está el rival en la tabla: solo con bastantes partidos los dos. */
  function rivalDirecto(M, filas, rival) {
    if (!filas) return false;
    const yo = filas.filter(x => x.clave === M.e.clave)[0], el = filas.filter(x => x.clave === rival)[0];
    const N = NV();
    return !!(yo && el && yo.pg + yo.pp >= N.U.MIN_PARTIDOS && el.pg + el.pp >= N.U.MIN_PARTIDOS
      && N.distancia(yo, el) <= N.U.DIRECTO_PARTIDOS);
  }

  /* Las claves de cada zona del torneo, o null con una sola. */
  function zonasDelTorneo() {
    const d = fixtureDe();
    const z = d.datos.doc && d.datos.doc.zonas;
    if (!z || Object.keys(z).length < 2 || !d.planilla || !z[d.planilla.zonaId]) return null;
    const claves = (id) => new Set([].concat.apply([], (z[id].equipos || []).map(q => [q.nombre].concat(q.alias || []))).map(n => SGADD.claveEquipo(n)));
    return { propia: claves(d.planilla.zonaId), otras: Object.keys(z).filter(id => id !== d.planilla.zonaId).map(claves) };
  }

  /* Por qué un rival no tiene nivel: es de otra zona, o todavía no jugó. */
  function deOtraZona(M, p) {
    if (M.nv.niv.valor.has(p.rivalClave)) return false;
    if (p.naturaleza === 'interzonal') return true;
    const z = zonasDelTorneo();
    return !!z && !z.propia.has(p.rivalClave) && z.otras.some(s => s.has(p.rivalClave));
  }

  const conclusion = (c) => c ? '<p class="nv-concl"><b>' + esc(c.fuerte) + '</b>' + (c.resto ? ' ' + esc(c.resto) : '') + '</p>' : '';

  function ayudaProximos(M, t, verEsc) {
    const N = NV();
    if (M.pase || !N) return '';
    const A = (k) => N.ayudaDe(k, M.ajeno);
    const items = M.nv ? [A('dificultad')] : [];
    if (verEsc) items.push({ t: A('ganar').t, d: A('ganar').d + (M.conTemporada ? ' En una eliminación usa la temporada completa.' : '') });
    items.push(A('esperable'));
    if (!M.postemporada) items.push(A('directo'));
    if (M.nv) { items.push(A('exigente')); if (!M.postemporada) items.push(A('tramo')); }
    return ayuda(t, items);
  }

  /* Por qué no se compara el tramo, con el motivo cierto. */
  function notaSinTramo(M, otra) {
    const N = NV();
    const p = N.rankingPendiente(M.todos, M.hoy, M.nv.modelo, M.nv.niv, M.e.clave);
    if (N.tramo(M.todos, M.hoy, M.nv.modelo, M.nv.niv, M.e.clave) === 'parejo') {
      return '<p class="rsm-nota">El tramo es parejo: todos tienen por delante rivales parecidos.</p>';
    }
    const porque = otra ? (otra === 1 ? 'uno de los rivales es de otra zona y no tiene nivel en esta liga.' : 'hay rivales de otra zona, sin nivel en esta liga.')
      : p.total < p.min ? 'hay pocos partidos publicados por delante.' : 'faltan partidos publicados o jugados de otros equipos.';
    return '<p class="rsm-nota">No se compara si el tramo es difícil o accesible: ' + porque + '</p>';
  }

  function bloqueProximos(M) {
    const cuantos = M.proximos.length || R.PROXIMOS;
    const t = cuantos === 1 ? 'Lo que viene' : 'Próximos ' + cuantos;
    const extra = ' data-rsm="proximos" id="rsmProximos"';
    const verEsc = puede('equipos.resumen-escenario');
    const ayudaProx = ayudaProximos(M, t, verEsc);
    const espera = sinCalendario(M);
    if (espera) return tarjeta('rsm-prox rsm-espera', t, espera, extra, ayudaProx, '', 'proximos');
    const sacados = M.sacados ? '<p class="rsm-nota">' + M.sacados + (M.sacados === 1 ? ' partido suspendido o con la fecha mal cargada, afuera.'
      : ' partidos suspendidos o con la fecha mal cargada, afuera.') + '</p>' : '';
    if (!M.proximos.length) return tarjeta('rsm-prox', t, vacio('Sin próximos partidos publicados en el fixture.') + sacados, extra, ayudaProx, '', 'proximos');
    const s = (M.simEsc && !M.costo.nulo) ? M.simEsc : M.sim;
    let cab = '';
    const vict = (n) => n + (n === 1 ? ' victoria' : ' victorias');
    /* Con un solo partido la distribución ES la probabilidad (Plan Oro). */
    if (s && s.completo && (verEsc || s.distribucion.dist.length > 2)) {
      const d = s.distribucion.dist, r = s.rango, max = Math.max.apply(null, d) || 1;
      cab = '<div class="rsm-rec"><p><span class="rsm-num">' + R.record(r.moda, r.n) + '</span><span class="rsm-nota">lo esperable · '
        + (r.desde === r.hasta ? r.desde : 'entre ' + r.desde + ' y ' + r.hasta) + (r.hasta === 1 ? ' victoria' : ' victorias') + '</span></p>'
        + '<div class="rsm-dist" role="img" aria-label="' + esc(d.map((p, k) => vict(k) + ' ' + Math.round(100 * p) + '%').join(', ')) + '">'
        + d.map((p, k) => '<span class="rsm-casilla' + (k >= r.desde && k <= r.hasta ? ' rsm-en-rango' : '') + '" title="' + vict(k) + ': ' + Math.round(100 * p) + '%">'
          + '<i style="height:' + Math.max(2, Math.round(22 * p / max)) + 'px"></i><b>' + k + '</b></span>').join('') + '</div></div>';
    } else if (s && !s.completo) {
      cab = vacio('Sin récord conjunto: ' + (s.faltan === 1 ? 'falta 1 partido' : 'faltan ' + s.faltan + ' partidos') + ' sin proyección.');
    }
    const N = NV();
    const difs = M.proximos.map(p => (M.nv && N) ? N.dificultad(M.nv.modelo, M.nv.niv, p.rivalClave, p.esLocal) : null);
    const otraZona = M.proximos.map(p => !!M.nv && deOtraZona(M, p));
    const conDif = difs.filter(esNum).sort((a, b) => b - a);
    const maxDif = conDif[0] || 1;
    const exigente = conDif.length >= 2 ? difs.indexOf(conDif[0]) : -1;
    const tabla = (M.postemporada || M.pase) ? null : tablaDe(M);
    const filas = M.proximos.map((p, i) => {
      const f = s && s.filas[i];
      const pct = f && f.ok && verEsc ? '<b>' + Math.round(100 * f.p) + '%</b>' : (f && !f.ok ? '<span class="rsm-nota" title="' + esc(f.motivo) + '">—</span>' : '');
      /* Sin dificultad, el motivo va escrito: una barra vacía no dice nada. */
      const sin = (M.nv && !esNum(difs[i])) ? '<span class="nv-tag nv-tag-sin">' + (otraZona[i] ? 'Es de otra zona' : 'Sin partidos cargados') + '</span>' : '';
      const tags = (rivalDirecto(M, tabla, p.rivalClave) ? '<span class="nv-tag nv-tag-directo">Rival directo</span>' : '')
        + (i === exigente ? '<span class="nv-tag nv-tag-duro">El más exigente</span>' : '') + sin;
      const lugar = esNum(difs[i]) ? conDif.indexOf(difs[i]) + 1 : 0;
      /* Con un solo partido no hay contra qué medir la barra. */
      const barra = (conDif.length < 2 || !lugar) ? '<span></span>'
        : '<span class="nv-barra" role="img" aria-label="Dificultad: ' + lugar + '.º más exigente de ' + conDif.length + '"><i style="width:' + Math.max(6, Math.round(100 * difs[i] / maxDif)) + '%"></i></span>';
      return '<li class="rsm-rivchip nv-fila' + (i === 0 ? ' rsm-primero' : '') + '" title="' + esc(fechaCorta(p.fecha) + ' · ' + p.rival) + '">'
        + '<span class="nv-cuando">' + esc(fechaCorta(p.fecha)) + '<span class="rsm-lv">' + (p.esLocal ? 'Local' : 'Visita') + '</span></span>'
        + logo(p.rival) + '<span class="nv-quien"><span class="rsm-rival">' + esc(p.rival) + '</span>' + tags + '</span>'
        + barra + '<span class="nv-pct">' + pct + '</span></li>';
    }).join('');
    const tramo = (M.nv && N && !M.postemporada && M.proximos.length > 1) ? N.tramo(M.todos, M.hoy, M.nv.modelo, M.nv.niv, M.e.clave) : null;
    const concl = !N ? '' : conclusion(N.conclusionProximos({
      filas: M.proximos.map((p, i) => ({ rival: p.rival, local: p.esLocal, dif: difs[i] })),
      tramo: tramo, ajeno: M.ajeno,
      esperado: (s && s.completo) ? { g: s.rango.moda, p: s.rango.n - s.rango.moda } : null,
      prob: (verEsc && s && s.filas[0] && s.filas[0].ok) ? s.filas[0].p : null }));
    const sinTramo = (M.nv && !M.postemporada && (tramo === null || tramo === 'parejo') && M.proximos.length > 1)
      ? notaSinTramo(M, otraZona.filter(Boolean).length) : '';
    const titulos = (conDif.length > 1 || (verEsc && s)) ? '<p class="nv-cols" aria-hidden="true"><span>' + (conDif.length > 1 ? 'Dificultad' : '') + '</span><span>' + (verEsc && s ? 'Ganar' : '') + '</span></p>' : '';
    const plan = (M.pase || !planSinEscenario()) ? '' : '<p class="rsm-nota">% por partido y bajas: Plan Oro.</p>';
    return tarjeta('rsm-prox', t, concl + cab + titulos + '<ul class="rsm-rivales nv-lista">' + filas + '</ul>' + sinTramo + sacados + plan, extra, ayudaProx, '', 'proximos');
  }

  /* El calendario de liga: lo jugado y lo que queda contra los demás. En una
     eliminación no hay, y con pase no hay nivel. */
  function bloqueCalendario(M) {
    const N = NV();
    if (!N || M.pase || M.postemporada) return '';
    const niv = M.nv && M.nv.niv, c = M.e.clave;
    const suyo = M.ajeno ? 'Su calendario' : 'Tu calendario';
    /* «En la zona» solo si todos los que se comparan son de esa zona. */
    const z = zonasDelTorneo();
    const t = suyo + ' en ' + (z && niv && niv.orden.every(k => z.propia.has(k)) ? 'la zona' : 'la liga');
    const extra = ' data-rsm="calendario" id="rsmCalendario"';
    const ayudaCal = ayuda(suyo, ['calendario', 'jugado', 'mejores', 'nivel', 'provisorio'].map(k => N.ayudaDe(k, M.ajeno)));
    const caja = (dentro, chips, clase) => tarjeta('rsm-cal' + (clase || ''), t, dentro, extra, ayudaCal, chips || '', 'calendario');
    const espera = sinCalendario(M);
    if (espera) return caja(espera, '', ' rsm-espera');
    if (!M.nv) return caja(vacio('Todavía no se puede comparar niveles: hacen falta al menos ' + N.U.MIN_EQUIPOS + ' equipos con partidos cargados.'));
    if (!niv.valor.has(c)) return caja(vacio('Sin partidos cargados: todavía no hay nivel para comparar.'));
    const url = (() => { try { return (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(M.e.nombre) : null; } catch (err) { return null; } })();
    const sos = M.nv.sos;
    const pend = N.rankingPendiente(M.todos, M.hoy, M.nv.modelo, niv, c);
    const res = pend.rank;
    const mias = M.todos.filter(p => !p.jugado && p.fecha >= M.hoy && (p.localClave === c || p.visitanteClave === c));
    const quedan = mias.length;
    const ajenas = mias.filter(p => deOtraZona(M, { rivalClave: p.localClave === c ? p.visitanteClave : p.localClave, naturaleza: p.naturaleza })).length;
    const j = M.nv.jugado.get(c) || { total: 0, n: 0 };
    /* El récord solo se ata al calendario si el calendario lo cubre entero. */
    const rec = (M.fila && j.n === j.total && M.fila.pg + M.fila.pp === j.total) ? M.fila.pg + '-' + M.fila.pp : null;
    const de = (r) => {
      if (r && r.parejo && r.valor.has(c)) return { parejo: true };
      return r && r.puesto.has(c) ? { puesto: r.puesto.get(c), de: r.n, media: r.valor.get(c) } : null;
    };
    const partidos = (n) => n + (n === 1 ? ' partido' : ' partidos');
    const escalera = (titulo, r, falta) => {
      const x = de(r);
      if (x && x.parejo) return '<h5 class="nv-h">' + esc(titulo) + '</h5><p class="rsm-nota">Parejo para todos: no hay un orden que mostrar.</p>';
      return '<h5 class="nv-h">' + esc(titulo) + '</h5>' + (x ? N.escaleraHtml(Array.from(r.valor.values()),
        [{ v: r.valor.get(c), nombre: M.e.nombre, url: url, clase: 'yo' }], 'Más accesible', 'Más difícil',
        titulo + ': ' + N.extremo(x.puesto, x.de).suelto.toLowerCase() + ' entre ' + x.de + ' equipos') : '<p class="rsm-nota">' + esc(falta) + '</p>');
    };
    const faltaJugado = j.n < N.U.COBERTURA * j.total
      ? 'Solo ' + j.n + ' de ' + partidos(j.total) + (j.n === 1 ? ' tiene' : ' tienen') + ' estadísticas: son pocos para ordenar el calendario.'
      : 'Faltan equipos con partidos para poder ordenarlo.';
    const faltaQueda = !quedan ? 'No quedan partidos publicados en esta fase.'
      : ajenas > (1 - N.U.COBERTURA) * quedan ? (quedan === 1 ? 'El único partido que queda es contra un equipo de otra zona'
        : ajenas + ' de ' + partidos(quedan) + ' que quedan ' + (ajenas === 1 ? 'es contra un equipo' : 'son contra equipos') + ' de otra zona') + ', sin nivel en esta liga.'
        : quedan < pend.min ? 'Quedan pocos partidos publicados para comparar con los demás.'
          : 'Al fixture le faltan partidos para ordenar a todos.';
    const tabla = tablaDe(M);
    const fila = tabla ? tabla.filter(x => x.clave === c)[0] : null;
    const m = N.contraMejores(M.nv.juegos, niv, c);
    const dato = (v, k) => '<div class="nv-dato"><b>' + esc(v) + '</b><span>' + esc(k) + '</span></div>';
    const datos = '<div class="nv-tres">' + dato(m.g + m.p ? m.g + '-' + m.p : 'Sin cruces', 'contra ' + m.texto)
      + (fila ? dato(fila.puesto + '.º de ' + tabla.length, 'en la tabla') : '')
      + dato(niv.puesto.get(c) + '.º de ' + niv.n, 'en nivel') + '</div>';
    const chips = niv.pj.get(c) < N.U.MIN_PARTIDOS ? chip('Provisorio') : '';
    return caja(conclusion(N.conclusionCalendario({ sos: de(sos), res: de(res), record: rec, quedan: quedan, ajeno: M.ajeno }))
      + escalera((M.ajeno ? 'Lo que ya jugó · ' : 'Lo que ya jugaste · ') + (j.n < j.total ? j.n + ' de ' + partidos(j.total) + ', los que tienen estadísticas' : partidos(j.total)), sos, faltaJugado)
      + escalera((M.ajeno ? 'Lo que le queda' : 'Lo que te queda') + (quedan ? ' · ' + partidos(quedan) : ''), res, faltaQueda)
      + datos, chips);
  }

  function bloqueDescanso(M) {
    const c = M.calendario;
    const dato = (valor, rotulo) => '<li><b>' + valor + '</b><span>' + rotulo + '</span></li>';
    const dias = (n) => n === null ? '—' : n + ' d';
    const espera = sinCalendario(M);
    if (espera) return tarjeta('rsm-desc rsm-espera', 'Descanso', espera, ' data-rsm="descanso" id="rsmDesc"', '', '', 'descanso');
    return tarjeta('rsm-desc', 'Descanso', '<ul class="rsm-tres">'
      + dato(dias(c.diasDesde), c.diasDesde === null ? 'sin partidos' : 'desde el último')
      + dato(dias(c.diasHasta), c.diasHasta === null ? 'sin fecha próxima' : 'hasta el próximo')
      + dato(M.concentracion ? coma(M.concentracion.pct, 0) + '%' : '—', 'minutos de los 5') + '</ul>'
      + (c.visitasSeguidas >= 2 ? '<div class="rsm-chips">' + chip('Gira: ' + c.visitasSeguidas + '.ª visita seguida') + '</div>' : ''),
      ' data-rsm="descanso" id="rsmDesc"', ayuda('Descanso', [{ t: 'Minutos', d: 'Minutos de partido, no carga física: cuánto del total juegan los 5 de más minutos (' + M.ventanaTxt + ').' },
        { t: 'Es contexto', d: 'No suma ni resta puntos a la proyección.' }]), '', 'descanso');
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
        { t: 'La barra', d: 'El equipo contra la liga: la marca blanca es el promedio de liga. La flecha compara los últimos 4 con la temporada.' }]), '', 'sostener');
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
    return tarjeta('rsm-tiro', 'De dónde tira · % de las plays', barra(M.e.nombre, eq) + barra('Liga', lg) + leyenda + badges, ' data-rsm="tiro"',
      ayuda('De dónde tira', [{ t: 'Reparto', d: 'En qué terminan las plays: 2 puntos, 3 puntos, libres y pérdidas. La barra de la liga usa la mediana de cada parte, llevada a 100.' },
        { t: 'Contra la liga', d: 'eFG%, TS% y PPP, con la diferencia contra la mediana de la liga.' }]), chip(esc(M.ventanaTxt)), 'tiro');
  }

  /* Cuánto de lo que tira entra, y cuántos puntos es eso contra acertar
     como la liga. Los colores son los del reparto. */
  function bloqueAciertos(M) {
    const lee = (idx) => (k) => idx ? idx.leer(M.e.clave, k) : null;
    /* La mediana de la liga, la de la temporada: igual que en el reparto. */
    const a = R.aciertos(lee(M.idxSel), lee(estado.ventana === 'anio' ? M.idxAnio : M.idx));
    const pct = (k, v) => v === null ? '—' : SGADD.formatear(k, v);
    const fila = (x, color) => {
      const k = x.k;
      const u4 = M.idx4 ? M.idx4.leer(M.e.clave, k) : null;
      const t = M.idx.leer(M.e.clave, k);
      const c = (u4 && t) ? R.cambio(u4.valor, t.valor, false, M.ruido(k), 4) : null;
      const ligaV = x.liga;
      const lectura = R.lecturaPuntos(x.puntos);
      const cons = x.intentos === 0 ? 'Sin intentos en este período'
        : lectura === null ? 'Sin dato para medirlo contra la liga'
          : lectura === 'igual' ? 'igual que la liga (' + signo(x.puntos) + ' pts por partido)'
            : signo(x.puntos) + ' pts por partido vs acertar como la liga';
      const volumen = x.convertidos !== null && x.intentos ? coma(x.convertidos) + '/' + coma(x.intentos) + ' p/p' : '';
      return '<li data-acierto="' + x.label + '"><p class="rsm-ac-1"><span class="rsm-ac-l"><i style="background:' + color + '"></i>' + x.label + '</span><b>' + esc(pct(k, x.pct)) + '</b>'
        + (x.pct === null ? '' : difLiga(k, { valor: x.pct }, { tipo: ligaV, invertida: false })) + flecha(c, u4 && u4.formateado)
        + (volumen ? '<span class="rsm-ac-vol">' + volumen + '</span>' : '') + '</p>'
        + (x.pct === null ? '' : '<span class="vbar rsm-ac-barra" aria-hidden="true" title="La marca es la liga"><span class="vbar-r" style="background:' + color + ';width:' + Math.min(100, 100 * x.pct).toFixed(0) + '%"></span>'
          + (ligaV === null ? '' : '<span class="vbar-meta" style="left:' + Math.min(100, 100 * ligaV).toFixed(0) + '%"></span>') + '</span>')
        + '<p class="rsm-ac-2"><b class="' + (lectura === 'suma' ? 'rsm-txt-pos' : lectura === 'resta' ? 'rsm-txt-neg' : 'rsm-ac-igual') + '">' + cons + '</b></p></li>';
    };
    const cuerpoA = '<ul class="rsm-aciertos">' + a.filas.map((x, i) => fila(x, REPARTO[i][2])).join('')
      + fila(a.campo, '#cbd5e1') + '</ul>';
    return tarjeta('rsm-acierto', '% de aciertos', cuerpoA, ' data-rsm="aciertos"',
      ayuda('% de aciertos', [{ t: 'Qué mide', d: 'T2%, T3%, T1% (libres) y TC%, con convertidos e intentados por partido. La marca blanca es la mediana de la liga.' },
        { t: 'Los puntos', d: '(Acierto − liga) × intentos por partido × valor del tiro: lo que suma o cuesta esa puntería, con el mismo volumen. El de TC suma 2P y 3P.' }]), chip(esc(M.ventanaTxt)), 'aciertos');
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
    if (!base.length) return tarjeta('rsm-plantelc', 'Plantel', vacio('No hay estadísticas de jugadores cargadas para este equipo.'), extra, '', '', 'plantel');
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
      ayuda('Plantel', [{ t: '▲ En alza', d: 'En los últimos 4 sube en minutos, TS% o USG% más de lo que ese jugador suele variar de un partido a otro, y en ninguna de las otras cae. Hacen falta 8 partidos; el TS% además pide ' + R.MIN_TIROS_TS + ' tiros en la ventana. Puede ser una racha: miralo en su ficha.' },
        { t: 'Comparar', d: 'De 2 a 4: quedan arriba y el resto atenuado.' },
        { t: 'Juega', d: 'Apagarlo recalcula la proyección. No escribe nada en el buzón.' },
        { t: '+N min', d: 'A dónde van los minutos de quien no juega: todos los que suman 1 o más, y el total cierra con lo que se libera.' }]), aviso, 'plantel');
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
    if (espera) return tarjeta('rsm-panel rsm-espera', t, espera, extra, '', '', 'cruce');
    if (!p) return tarjeta('rsm-panel', t, vacio('Sin próximo partido publicado.'), extra, '', '', 'cruce');
    const hist = historialCon(M, p);
    const cuando = fechaCorta(p.fecha) + (p.hora ? ' · ' + p.hora : '') + ' · ' + (p.esLocal ? 'Local' : 'Visitante') + (p.sede ? ' · ' + p.sede : '');
    const cab = '<p class="rsm-rivalg">' + logo(p.rival) + '<span>' + esc(p.rival) + '</span></p>'
      + '<p class="rsm-nota rsm-linea1" title="' + esc(cuando) + '">' + esc(cuando) + '</p>'
      + '<p class="rsm-nota">' + (hist.length ? esc(hist.join(' · ')) + ' en la temporada' : 'Sin cruces previos en la temporada') + '</p>';
    if (M.pase) return tarjeta('rsm-panel', t, cab + bajasHtml(M, p), extra, '', '', 'cruce');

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
        { t: 'Bajas', d: 'Carga manual del buzón: no salen de la planilla.' }]), '', 'cruce');
  }

  function bajasHtml(M, p) {
    if (typeof SGADD_BUZON === 'undefined') return '<p class="rsm-nota">Buzón de estados no disponible en esta vista.</p>';
    const rivalCon = (M.idxSim.liga.jugadoresPorEquipo.get(p.rivalClave) || []).length > 0;
    return '<h5>Bajas</h5>' + chipsBajas(M.e.nombre, M.bajasEf) + chipsBajas(p.rival, rivalCon ? bajasDelBuzon(M.idxSim, p.rivalClave) : null);
  }

  /* En el teléfono el panel queda arriba: mientras se recorre el plantel, una
     barra compacta con lo que cambia. */
  function barraMovil(M) {
    /* Editando no va: taparía lo que se está acomodando. */
    if (estado.editando) return '<div id="rsmMovil" class="rsm-movil rsm-vacia rsm-noprint"></div>';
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

  /* ===================== EL TABLERO PERSONALIZADO ===================== */

  /* EL ÚNICO LUGAR que sabe dónde se guarda: LA CUENTA MANDA y el navegador
     es la copia rápida. La clave lleva la huella de la persona: en una
     máquina compartida, lo de una no se le aplica ni se le sube a la cuenta
     de otra (cerrar sesión además borra la copia, ver `SGADD_LOGIN.salir`).
     Demo, pase y sin sesión: solo el navegador.

     NADA SE PISA SIN ELEGIR: el servidor rechaza (409) un cambio hecho sobre
     una versión vieja. Editando se pregunta; fuera de la edición se muestra
     lo de la cuenta y lo de este dispositivo queda a un botón. */
  const ESPERA_GUARDAR = 800, CADA_PEDIDO = 60000;
  const REINTENTOS = [30000, 60000, 120000, 300000];   // el último se repite
  const MAX_ENVIADOS = 5;
  /* Rechazos que repetir no arregla (sesión vencida, sin permiso, servidor
     viejo sin la ruta). */
  const SIN_REINTENTO = [400, 401, 403, 404, 413];

  /* La huella no esconde el mail (no es criptográfica): solo evita dejarlo
     escrito en el nombre de una clave. */
  function huella(t) {
    let a = 0x811c9dc5, b = 0x1000193;
    for (let i = 0; i < t.length; i++) {
      a = Math.imul(a ^ t.charCodeAt(i), 0x01000193);
      b = Math.imul(b ^ t.charCodeAt(i), 0x5bd1e995);
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  const almacen = (function () {
    const memoria = new Map();   // sin almacenamiento, lo elegido dura la visita
    const pedido = new Map();    // clave → { leido, hora }
    const fallos = new Map();    // clave → { fatal, veces }
    const enVuelo = new Set();
    let espera = null;

    function identidad() {
      const c = typeof CLUB !== 'undefined' ? ((CLUB.estado && CLUB.estado.id) || (CLUB.cfg && CLUB.cfg.id)) : null;
      const demo = typeof SGADD_DEMO !== 'undefined' && !!SGADD_DEMO.activo && SGADD_DEMO.activo();
      let p = null;
      try { p = !demo && typeof SGADD_AUTH !== 'undefined' && SGADD_AUTH.token ? SGADD_AUTH.leerPayload(SGADD_AUTH.token()) : null; } catch (e) { p = null; }
      const mail = p && p.email ? String(p.email).trim().toLowerCase() : '';
      const cuenta = !!(c && mail && !p.cortesia && typeof SGADD_DATA !== 'undefined' && SGADD_DATA.leerTablero
        && SGADD_DATA.estadosCompartibles && SGADD_DATA.estadosCompartibles());
      return { club: c, cuenta: cuenta,
        clave: 'sgadd.resumen.tablero.v1.' + (c || 'club') + (mail ? '.' + huella(mail) : '') };
    }
    const registro = (k) => {
      if (memoria.has(k)) return memoria.get(k);
      try {
        const r = JSON.parse(localStorage.getItem(k));
        return r && typeof r === 'object' ? r : null;
      } catch (e) { return null; }
    };
    const anotar = (k, r) => {
      try { localStorage.setItem(k, JSON.stringify(r)); memoria.delete(k); } catch (e) { memoria.set(k, r); }
    };
    /* Se compara como lo guarda el servidor (que descarta lo que sobra). */
    const forma = (t) => JSON.stringify(R.paraGuardar(t));
    const igual = (a, b) => forma(a) === forma(b);

    /* La línea de estado del modo edición se cambia en el lugar. */
    function estadoTexto() {
      const id = identidad();
      if (!id.cuenta) return 'Se guarda solo en este navegador.';
      const r = registro(id.clave);
      if (r && r.conflicto) return 'Sin guardar: elegí con cuál quedarte.';
      if (r && r.recortado) return 'La cuenta guardó solo ' + r.recortado + ' de ' + r.orden.length + ' widgets: el tablero completo queda en este dispositivo.';
      if (r && r.pendiente) {
        const f = fallos.get(id.clave);
        return !f ? 'Guardando en tu cuenta…' : f.fatal ? 'Guardado en este dispositivo.' : 'Guardado en este dispositivo, se reintenta.';
      }
      return r && r.base ? 'Guardado en tu cuenta.' : 'Se guarda en tu cuenta y lo ves en todos tus dispositivos.';
    }
    function avisar() {
      const n = typeof document !== 'undefined' && document.getElementById ? document.getElementById('rsmGuardado') : null;
      if (n) n.textContent = estadoTexto();
    }

    function programar(ms) {
      if (typeof setTimeout !== 'function') return;
      if (espera) clearTimeout(espera);
      espera = setTimeout(() => { espera = null; subir(); }, ms);
    }

    /* Sube lo pendiente de quien está AHORA: lo de otra sesión queda en su
       clave. Con un conflicto sin resolver no sube nada. */
    function subir(opciones) {
      const id = identidad();
      const r = registro(id.clave);
      if (!id.cuenta || !r || !r.pendiente || r.conflicto || enVuelo.has(id.clave)) return Promise.resolve();
      enVuelo.add(id.clave);
      const rev = r.rev;
      /* Lo enviado sin confirmación: si la respuesta se pierde, la cuenta
         vuelve con esto y no es «otro dispositivo». */
      r.enviado = (r.enviado || []).concat([{ orden: r.orden, propios: r.propios }]).slice(-MAX_ENVIADOS);
      const mandados = Array.isArray(r.orden) ? r.orden.length : 0;
      anotar(id.clave, r);
      return SGADD_DATA.guardarTablero(id.club, { orden: r.orden, propios: r.propios, base: r.base || null }, opciones).then((res) => {
        enVuelo.delete(id.clave);
        fallos.delete(id.clave);
        const hoy = registro(id.clave);
        if (!hoy) return;
        hoy.base = (res && res.tablero && res.tablero.actualizado) || hoy.base;
        delete hoy.enviado;
        delete hoy.recortado;
        /* Un servidor con un tope menor devuelve menos de lo mandado: lo local
           no se da por guardado (y no se reintenta: daría lo mismo). */
        const guardados = res && res.tablero && Array.isArray(res.tablero.orden) ? res.tablero.orden.length : mandados;
        if (hoy.rev !== rev) programar(ESPERA_GUARDAR);
        else if (guardados < mandados) hoy.recortado = guardados;
        else hoy.pendiente = false;
        anotar(id.clave, hoy);
        avisar();
      }, (err) => {
        enVuelo.delete(id.clave);
        if (err && err.status === 409 && err.tablero) {
          fallos.delete(id.clave);
          const sigue = aplicar(id.clave, err.tablero);
          avisar();
          return sigue;
        }
        const f = fallos.get(id.clave);
        const fatal = !!err && (SIN_REINTENTO.indexOf(err.status) !== -1 || err.codigo === 'SIN_API' || err.codigo === 'SIN_TOKEN');
        const veces = f ? f.veces + 1 : 0;
        fallos.set(id.clave, { fatal: fatal, veces: veces });
        if (!fatal) programar(REINTENTOS[Math.min(veces, REINTENTOS.length - 1)]);
        avisar();
      });
    }

    const comoLaCuenta = (r, rem) => ({ v: R.VERSION_TABLERO, orden: rem.orden, propios: rem.propios, base: rem.actualizado, pendiente: false, rev: r.rev || 0 });

    /* Lo que trae la cuenta (un GET o un 409). */
    function aplicar(clave, rem, sinPintar) {
      if (!rem || identidad().clave !== clave) return;
      /* Con un envío en viaje, decide su respuesta. */
      if (enVuelo.has(clave)) return;
      const r = registro(clave) || {};
      if (!(rem.actualizado > (r.base || 0))) return;
      /* Es algo que mandó este dispositivo y siguió editando: se toma su hora
         como base y sube lo último, sin preguntar. La lista se vacía, así
         que cada envío se reconoce una sola vez (no hay ida y vuelta). */
      if (r.pendiente && !igual(r, rem) && (r.enviado || []).some(x => igual(x, rem))) {
        const m = Object.assign({}, r, { base: rem.actualizado });
        delete m.enviado;
        delete m.conflicto;
        anotar(clave, m);
        return subir();
      }
      const antes = JSON.stringify([leer(), r.conflicto, r.otro]);
      let n;
      if (r.pendiente && igual(r, rem)) n = comoLaCuenta(r, rem);   // ya estaba subido
      else if (estado.editando) n = Object.assign({}, r, { conflicto: rem });
      else {
        n = comoLaCuenta(r, rem);
        /* Lo de este dispositivo no se tira: queda a un botón. */
        if (r.pendiente) n.otro = { orden: r.orden, propios: r.propios };
        else if (r.otro) n.otro = r.otro;
      }
      anotar(clave, n);
      if (!sinPintar && JSON.stringify([leer(), n.conflicto, n.otro]) !== antes) repintar();
    }

    /* La elección de la persona ante dos versiones. */
    function elegir(cual) {
      const id = identidad();
      const r = registro(id.clave);
      if (!r) return;
      if (cual === 'cuenta') {
        if (r.conflicto) anotar(id.clave, comoLaCuenta(r, r.conflicto));
        else { delete r.otro; anotar(id.clave, r); }
      } else {
        const local = r.conflicto ? r : r.otro;
        if (!local) return;
        anotar(id.clave, { v: R.VERSION_TABLERO, orden: local.orden, propios: local.propios,
          /* La base es la versión que la persona VIO: si después hubo otra,
             el servidor contesta 409 y se pregunta de nuevo. */
          base: r.conflicto ? r.conflicto.actualizado : r.base, pendiente: true, rev: (r.rev || 0) + 1 });
        fallos.delete(id.clave);
        subir();
      }
    }

    /* Una vez por sesión y club; al volver a la pestaña del navegador, como
       mucho una por minuto. */
    function pedir(deVuelta) {
      const id = identidad();
      if (!id.cuenta) return Promise.resolve();
      const p = pedido.get(id.clave);
      if (p && ((p.leido && !deVuelta) || Date.now() - p.hora < CADA_PEDIDO)) return Promise.resolve();
      const marca = { leido: !!(p && p.leido), hora: Date.now() };
      pedido.set(id.clave, marca);
      return SGADD_DATA.leerTablero(id.club).then((res) => {
        marca.leido = true;
        aplicar(id.clave, res && res.tablero);
      }, (err) => { if (typeof console !== 'undefined') console.warn('[resumen] tablero de la cuenta', err && err.codigo); });
    }

    function leer() {
      const r = registro(identidad().clave);
      return r ? R.normalizarTablero(r) : null;
    }
    /* `orden: null` = volver al original, que también viaja a la cuenta. */
    function anotarCambio(orden, propios) {
      const id = identidad();
      const r = registro(id.clave) || {};
      const n = { v: R.VERSION_TABLERO, orden: orden, propios: propios, base: r.base || 0, pendiente: id.cuenta, rev: (r.rev || 0) + 1 };
      /* La pregunta abierta sigue abierta; el aviso de lo ya aplicado, no. */
      if (r.conflicto) n.conflicto = r.conflicto;
      if (r.enviado) n.enviado = r.enviado;
      anotar(id.clave, n);
      fallos.delete(id.clave);
      if (id.cuenta) programar(ESPERA_GUARDAR);
    }

    return {
      clave: () => identidad().clave,
      leer: leer,
      escribir: (t) => anotarCambio(t.orden, t.propios),
      /* Sin cuenta no hay nada que avisarle a nadie: se saca la copia. */
      borrar: () => {
        const id = identidad();
        if (id.cuenta) { anotarCambio(null, R.tableroInicial().propios); return; }
        try { localStorage.removeItem(id.clave); memoria.delete(id.clave); } catch (e) { memoria.set(id.clave, null); }
      },
      estado: estadoTexto,
      conflicto: () => { const id = identidad(); const r = id.cuenta && registro(id.clave); return !r ? null : r.conflicto ? 'editando' : r.otro ? 'aplicado' : null; },
      elegir: elegir,
      pedir: pedir,
      subir: subir,
      /* Sube ya, sin esperar la demora, y aunque la pestaña se esté yendo. */
      subirYa: () => {
        if (espera) { clearTimeout(espera); espera = null; }
        return subir({ keepalive: true });
      },
      /* Al salir de la edición: lo que quedó sin elegir muestra la cuenta y
         guarda lo propio a un botón. */
      cerrarEdicion: (pintar) => {
        const id = identidad();
        const r = registro(id.clave);
        if (r && r.conflicto) {
          const rem = r.conflicto;
          delete r.conflicto;
          anotar(id.clave, r);
          aplicar(id.clave, rem, pintar === false);
        }
        if (espera) { clearTimeout(espera); espera = null; }
        subir();
      },
    };
  })();

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!estado.args) return;
      if (document.visibilityState !== 'visible') { almacen.subirYa(); return; }
      if (document.getElementById('resumenRoot')) { almacen.subir(); almacen.pedir(true); }
    });
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', () => almacen.subir());
  }

  /* Dos versiones del tablero: se dice y se elige. */
  function avisoConflicto() {
    const c = almacen.conflicto();
    if (!c) return '';
    const b = (id, txt, accion) => '<button type="button" class="rsm-boton" id="' + id + '" onclick="SGADD_RESUMENUI.elegir(\'' + accion + '\')">' + txt + '</button>';
    return '<div class="rsm-conflicto rsm-noprint" role="status"><span>Tu tablero cambió en otro dispositivo.</span>'
      + (c === 'editando' ? b('rsmUsarCuenta', 'Usar el de la cuenta', 'cuenta') + b('rsmUsarEste', 'Quedarme con este', 'este')
        : b('rsmUsarEste', 'Usar el de este dispositivo', 'este') + b('rsmUsarCuenta', 'Dejar así', 'cuenta')) + '</div>';
  }

  function elegir(cual) {
    almacen.elegir(cual);
    estado.aviso = cual === 'cuenta' ? 'Quedó el tablero de la cuenta' : 'Quedó el tablero de este dispositivo';
    repintar('rsmPersonalizar');
  }

  const tableroActual = () => almacen.leer() || R.tableroInicial(estado.movil);

  /* Las pestañas como se ven: sin la capa, dos cambian de nombre (punto 196). */
  const pestanas = () => (typeof equiposTabsOfrecidas === 'function') ? equiposTabsOfrecidas()
    : (typeof EQUIPOS_TABS !== 'undefined' ? EQUIPOS_TABS : []);

  /* Los nombres salen de la estructura del informe: es la lista de las cards
     de Equipos, y una segunda copia se desactualiza sola. */
  function catalogo() {
    const est = (typeof SGADD_INFORME !== 'undefined' && SGADD_INFORME.estructura) ? SGADD_INFORME.estructura() : [];
    const rotulo = (tab) => {
      const t = pestanas().filter(x => x.id === tab)[0];
      return t ? t.label : '';
    };
    return [{ grupo: 'resumen', label: 'Resumen', items: R.WIDGETS }].concat(R.catalogo(est, rotulo));
  }

  /* Solo lo que la ficha ya muestra en esta sesión. */
  function permitido(M, item) {
    if (item.id === 'calendario') return !M.pase && !M.postemporada;
    if (!item.tab) return true;
    if (item.pbp) return !M.pase && hayPbp();
    if (item.box && (M.pase || hayPbp())) return false;
    /* El pase no ve nada proyectado. */
    if (M.pase && item.temporada && item.id !== 'equipo.partidos.tabla') return false;
    return typeof equiposTabDisponible !== 'function' || !!equiposTabDisponible(M.idx, M.e, item.tab);
  }

  const porId = () => {
    const m = new Map();
    catalogo().forEach(g => g.items.forEach(x => m.set(x.id, x)));
    return m;
  };

  /* La pestaña se arma UNA vez por repintado aunque haya varios widgets de
     ella. Lo que se calcula contra la temporada va aparte y con otro prefijo
     de canvas: con el mismo id, un gráfico pisaría al otro. */
  function subcardDe(M, item, hechas) {
    const temporada = item.temporada && M.idxSel !== M.idx;
    const idx = temporada ? M.idx : M.idxSel;
    const e = idx.get(M.e.clave) || M.e;
    const ficha = item.tab + (temporada ? '|temporada' : '');
    if (!hechas.has(ficha)) {
      const armar = () => item.tab === 'diagnostico'
        ? (typeof equiposConclusiones === 'function' ? equiposConclusiones(idx, e) : '')
        : (typeof equiposTab === 'function' ? equiposTab(idx, e, item.tab) : '');
      let h = '';
      try {
        if (temporada && typeof SGADD_CHARTS !== 'undefined' && SGADD_CHARTS.conPrefijo) {
          h = String(SGADD_CHARTS.conPrefijo('rsmT-', armar)).replace(/(<canvas\b[^>]*?\sid=")([^"]+)"/g, (m, a, id) => a + 'rsmT-' + id + '"');
        } else h = armar();
      } catch (err) { if (typeof console !== 'undefined') console.warn('[resumen] widget', item.id, err); }
      hechas.set(ficha, h);
    }
    return R.extraerSubcard(hechas.get(ficha), item.id);
  }

  function contenidoWidget(M, item, hechas) {
    switch (item.id) {
      case 'forma': return bloqueForma(M);
      case 'proximos': return bloqueProximos(M);
      case 'calendario': return bloqueCalendario(M);
      case 'descanso': return bloqueDescanso(M);
      case 'sostener': return bloquePuntos(M) || tarjeta('rsm-puntos', item.label, vacio('Sin criterio para este equipo.'), '', '', '', item.id);
      case 'tiro': return bloqueTiro(M);
      case 'aciertos': return bloqueAciertos(M);
      case 'plantel': return bloquePlantel(M) + barraMovil(M);
      case 'cruce': return bloquePanel(M);
      default: break;
    }
    const periodo = chip(esc(periodoDe(M, item)));
    /* El play-by-play llega después: se monta con el nodo ya en la página. */
    const dentro = item.pbp ? '<div class="rsm-wpbp" data-rsm-pbp="' + esc(item.id) + '"><p class="rsm-vacio">Cargando el play-by-play…</p></div>'
      : (subcardDe(M, item, hechas) || vacio('Sin dato para este equipo en este período.'));
    /* En «convertidos» los encabezados separan equipo de liga: se quedan. */
    const c = /^equipo\.ofensiva\.convertidos-/.test(item.id) ? { html: dentro, ayuda: '' } : R.sinTitulo(dentro);
    /* Los tonos del diagnóstico (--rt-*) solo existen dentro de `.rend-raiz`,
       que en su pestaña es la card entera: sin esto salía sin colores. */
    const html = /^equipo\.diagnostico\./.test(item.id) ? '<div class="rend-raiz">' + c.html + '</div>' : c.html;
    return tarjeta('rsm-wcat', item.label, html, '', c.ayuda, periodo, item.id);
  }

  /* El chip dice lo que la card muestra: en una eliminación la forma contra
     lo proyectado sale de toda la temporada, y la evolución suma la Regular. */
  function periodoDe(M, item) {
    if (M.postemporada) {
      if (item.id === 'equipo.general.termometro' || /^equipo\.condicion\.desvio-/.test(item.id)) return 'Temporada completa';
      if (item.id === 'equipo.general.evolucion' && typeof equiposHistoria === 'function'
        && equiposHistoria(M.idxSel.get(M.e.clave) || M.e).previos) return 'Regular + ' + M.rotTemp;
    }
    return item.temporada ? M.rotTemp : M.ventanaTxt;
  }

  const fichaId = (id) => 'rsmW_' + id.replace(/[^A-Za-z0-9]+/g, '_');
  const nombreAncho = { 4: ['⅓', 'un tercio'], 6: ['½', 'la mitad'], 8: ['⅔', 'dos tercios'], 12: ['Todo', 'completo'] };

  function herramientas(item, ancho, i, n) {
    const id = fichaId(item.id), args = '\'' + escJs(item.id) + '\'';
    const boton = (sufijo, txt, rotulo, accion, extra) => '<button type="button" class="rsm-h" id="' + id + '_' + sufijo + '" aria-label="' + esc(rotulo)
      + '" title="' + esc(rotulo) + '" onclick="SGADD_RESUMENUI.' + accion + '"' + (extra || '') + '>' + txt + '</button>';
    const rotuloM = 'Arrastrar ' + item.label + ' (con las flechas del teclado se mueve)';
    return '<div class="rsm-herr rsm-noprint">'
      + '<button type="button" class="rsm-h rsm-manija" id="' + id + '_manija" aria-label="' + esc(rotuloM) + '" title="' + esc(rotuloM)
      + '" onpointerdown="SGADD_RESUMENUI.tomar(event, ' + args + ')" onkeydown="SGADD_RESUMENUI.tecla(event, ' + args + ')">⠿</button>'
      + '<span class="rsm-h-nombre" title="' + esc(item.label) + '">' + esc(item.label) + '</span>'
      /* `aria-disabled` y no `disabled`: el foco no se cae al llegar al borde. */
      + boton('antes', '↑', 'Mover ' + item.label + ' antes', 'mover(' + args + ', -1)', i === 0 ? ' aria-disabled="true"' : '')
      + boton('desp', '↓', 'Mover ' + item.label + ' después', 'mover(' + args + ', 1)', i === n - 1 ? ' aria-disabled="true"' : '')
      + '<span class="rsm-anchos" role="group" aria-label="' + esc('Ancho de ' + item.label) + '">'
      + R.ANCHOS.map(a => boton('a' + a, nombreAncho[a][0], 'Ancho ' + nombreAncho[a][1], 'ancho(' + args + ', ' + a + ')', ' aria-pressed="' + (ancho === a) + '"')).join('') + '</span>'
      + boton('quitar', '✕', 'Quitar ' + item.label, 'quitar(' + args + ')') + '</div>';
  }

  function panelEdicion(M, t) {
    const puestos = new Set(t.orden.map(x => x.id));
    const nuevos = new Set(R.widgetsNuevos(almacen.leer()));
    const b = (id, txt, accion, extra) => '<button type="button" class="rsm-boton" id="' + id + '" onclick="SGADD_RESUMENUI.' + accion + '"' + (extra || '') + '>' + txt + '</button>';
    const pie = estado.confirmando
      ? '<span class="rsm-nota">¿Volver al tablero original? Se pierde tu orden.</span>' + b('rsmSi', 'Sí, volver', 'original(true)') + b('rsmNo', 'Cancelar', 'original(null)')
      : b('rsmOriginal', 'Volver al original', 'original(false)');
    const lista = !estado.catalogoAbierto ? '' : '<div class="rsm-catalogo" id="rsmCatalogo"><div class="rsm-cat-cab">'
      + b('rsmCatCerrar', '✕ Cerrar', 'abrirCatalogo()') + '</div><div class="rsm-cat-grupos">' + catalogo().map((g) => {
      const items = g.items.filter(x => permitido(M, x));
      if (!items.length) return '';
      return '<section><h5>' + esc(g.label) + '</h5><ul>' + items.map((x) => {
        const ya = puestos.has(x.id);
        return '<li><button type="button" class="rsm-cat" id="' + fichaId(x.id) + '_mas"' + (ya ? ' aria-disabled="true"' : '')
          + ' onclick="SGADD_RESUMENUI.agregar(\'' + escJs(x.id) + '\')"><span>' + esc(x.label) + '</span>'
          + (ya ? '<small>En el tablero</small>' : nuevos.has(x.id) ? chip('Nuevo') : '<small aria-hidden="true">+</small>') + '</button></li>';
      }).join('') + '</ul></section>';
    }).join('') + '</div></div>';
    return '<div class="rsm-edicion rsm-noprint"><div class="rsm-edicion-b">'
      + b('rsmAgregar', '+ Agregar widget', 'abrirCatalogo()', ' aria-expanded="' + estado.catalogoAbierto + '"') + pie + '</div>'
      + '<p class="rsm-nota">Arrastrá desde ⠿ o usá las flechas. El tablero vale para todos los equipos del club. <span id="rsmGuardado">' + almacen.estado() + '</span></p>' + lista + '</div>';
  }

  function tablero(M, t) {
    const items = porId();
    const hechas = new Map();
    const lista = t.orden.filter(x => items.has(x.id) && permitido(M, items.get(x.id)));
    estado.visibles = lista.map(x => x.id);
    const dentro = lista.map((x, i) => {
      const item = items.get(x.id);
      let cont = '';
      try { cont = contenidoWidget(M, item, hechas); } catch (err) {
        if (typeof console !== 'undefined') console.warn('[resumen] widget', x.id, err);
        cont = tarjeta('rsm-wcat', item.label, vacio('No se pudo mostrar este widget.'));
      }
      return '<div class="rsm-w' + (estado.recien === x.id ? ' rsm-recien' : '') + '" data-w="' + esc(x.id) + '" style="--w:' + x.ancho + '">'
        + (estado.editando ? herramientas(item, x.ancho, i, lista.length) : '')
        + '<div class="rsm-wcont"' + (estado.editando ? ' inert' : '') + '>' + cont + '</div></div>';
    }).join('');
    const nada = lista.length ? '' : '<div class="rsm-card rsm-nada"><p class="rsm-vacio">El tablero está vacío.</p>'
      + (estado.editando ? '' : '<button type="button" class="rsm-boton rsm-noprint" id="rsmVacioMas" onclick="SGADD_RESUMENUI.abrirCatalogo()">Agregar widget</button>') + '</div>';
    return (estado.editando ? panelEdicion(M, t) : '') + nada + '<div class="rsm-tablero">' + dentro + '</div>';
  }

  /* ---------- el play-by-play de un widget ---------- */

  /* Se monta la card entera de la ficha (con sus manejadores) y se sacan los
     hermanos del bloque pedido: así lo interactivo sigue andando. */
  function aislar(cont, id) {
    const q = cont.querySelector('[data-subcard="' + id + '"]');
    if (!q) {
      if (cont.querySelector('.pbp-bloque') || /^equipo\.diagnostico\./.test(id)) cont.innerHTML = vacio('El play-by-play de este equipo no trae este bloque.');
      return;
    }
    if (q.tagName === 'DETAILS') q.open = true;
    for (let d = q.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    const tope = q.closest('.pbp-montaje');
    /* Se poda desde la SECCIÓN, no desde la pieza: la otra mitad de una card
       partida vuelve al tocar un control, así que la esconde el CSS (por
       `data-rsm-pbp`) y no se quita del DOM. */
    const desde = q.closest('[data-pbp-seccion], [data-subcard-de^="equipo.tiro.mapa"]') || q;
    for (let n = desde; n && n !== tope && n.parentNode; n = n.parentNode) {
      Array.from(n.parentNode.children).forEach((h) => {
        /* La nota de laboratorio (qué partidos entraron) se queda. */
        if (h !== n && h.tagName !== 'P' && h.tagName !== 'SUMMARY') h.remove();
      });
    }
  }

  function montarPbp(raiz) {
    const a = estado.args;
    if (!a || !raiz || !raiz.querySelectorAll || !hayPbp() || !SGADD_PBP.espacio) return Promise.resolve();
    /* La filosofía se refina con el play-by-play igual que en la pestaña: acá
       no hay ranura al lado, así que se pide el paquete aparte. */
    const C = typeof SGADD_CONCLUSIONES !== 'undefined' ? SGADD_CONCLUSIONES : null;
    const filos = C && C.refinarFilosofia && SGADD_PBP.pedir
      ? Array.from(raiz.querySelectorAll('[data-filosofia]')) : [];
    const refinadas = filos.map(f => SGADD_PBP.pedir(a.e.nombre).then((paq) => { if (f.isConnected !== false) C.refinarFilosofia(f, paq); }, () => null));
    return Promise.all(refinadas.concat(Array.from(raiz.querySelectorAll('.rsm-wpbp:not([data-montado])')).map((n) => {
      n.setAttribute('data-montado', '1');
      const id = n.getAttribute('data-rsm-pbp');
      n.innerHTML = /^equipo\.diagnostico\./.test(id) ? SGADD_PBP.espacioConclusiones(a.e.nombre)
        : SGADD_PBP.espacio(a.e.nombre, 'equipo', null, /^equipo\.tiro\.mapa/.test(id) ? 'mapa' : undefined);
      return Promise.resolve(SGADD_PBP.montarPendientes(n)).then(() => aislar(n, id));
    }))).catch((err) => { if (typeof console !== 'undefined') console.warn('[resumen] pbp', err); });
  }

  /* ===================== EL INFORME DEL EQUIPO ===================== */

  /** Espera (sin techo propio: lo pone quien llama) al fixture y al On/Off. */
  function listo(idx, e) {
    sincronizarAmbito(e);
    const M = modelo(idx, e);
    pedirOnOff(M);
    const k = claveOo(e.nombre);
    const falta = () => {
      const d = fixtureDe().datos;
      return d.faltan > 0 || (hayPbp() && !conPase() && estado.onOffPedidos.has(k) && !estado.onOffFallidos.has(k)
        && typeof SIMULADOR !== 'undefined' && !!SIMULADOR.onOff && SIMULADOR.onOff[k] === undefined);
    };
    return new Promise((hecho) => {
      let vueltas = 0;
      const mirar = () => { if (!falta() || ++vueltas > 60) hecho(); else setTimeout(mirar, 100); };
      mirar();
    });
  }

  /** Los nueve bloques de la pestaña, cada uno en su sub-card del informe.
      Un bloque sin nada que decir no sale: el modal lo deshabilita. */
  function informe(idx, e) {
    if (!e.partidos || !e.partidos.length) return '';
    sincronizarAmbito(e);
    const M = modelo(idx, e);
    /* Sin modelo «en pantalla» los títulos no son enlaces. */
    const previo = estado.modelo;
    estado.modelo = null;
    const conProximo = M.proximos.length > 0;
    const bloques = [
      ['<div data-subcard="equipo.resumen.forma" style="--w:8">', () => bloqueForma(M)],
      ['<div data-subcard="equipo.resumen.descanso" style="--w:4">', () => !sinCalendario(M) && bloqueDescanso(M)],
      ['<div data-subcard="equipo.resumen.proximos" style="--w:6">', () => conProximo && bloqueProximos(M)],
      ['<div data-subcard="equipo.resumen.calendario" style="--w:6">', () => !sinCalendario(M) && bloqueCalendario(M)],
      ['<div data-subcard="equipo.resumen.sostener" style="--w:5">', () => bloquePuntos(M)],
      ['<div data-subcard="equipo.resumen.tiro" style="--w:3">', () => bloqueTiro(M)],
      ['<div data-subcard="equipo.resumen.aciertos" style="--w:4">', () => bloqueAciertos(M)],
      ['<div data-subcard="equipo.resumen.plantel" style="--w:8">', () => ((M.idx.liga.jugadoresPorEquipo.get(e.clave) || e.jugadores || []).length > 0) && bloquePlantel(M)],
      ['<div data-subcard="equipo.resumen.cruce" style="--w:4">', () => conProximo && bloquePanel(M)],
    ];
    let dentro = '';
    try {
      dentro = bloques.map(([abre, f]) => { const h = f(); return h ? abre + h + '</div>' : ''; }).join('');
    } finally { estado.modelo = previo; }
    return dentro ? '<div class="rsm rsm-informe"><p class="rsm-inf-periodo">Período: ' + esc(M.ventanaTxt) + '</p>'
      + selloPdf(M) + '<div class="rsm-inf-grilla">' + dentro + '</div></div>' : '';
  }

  /* ---------- las acciones ---------- */

  const posicion = (id) => (porId().get(id) || { label: id }).label + ', posición ' + (estado.visibles.indexOf(id) + 1) + ' de ' + estado.visibles.length;

  /* El orden en el teléfono es otro: el tablero parte del que se ve. */
  function esMovil() {
    const n = typeof document !== 'undefined' && document.getElementById ? document.getElementById('resumenRoot') : null;
    const ancho = (n && n.clientWidth) || (typeof window !== 'undefined' && window.innerWidth) || 1024;
    return ancho < 680;
  }

  function personalizar() {
    estado.editando = !estado.editando;
    estado.catalogoAbierto = false;
    estado.confirmando = false;
    if (estado.editando) estado.movil = esMovil();
    estado.aviso = estado.editando ? 'Modo personalizar' : 'Tablero listo';
    repintar('rsmPersonalizar');
    if (!estado.editando) almacen.cerrarEdicion();
  }

  function guardarTablero(t, foco, aviso) {
    almacen.escribir(t);
    estado.confirmando = false;
    /* Con la misma animación del arrastre: se ve qué se corrió. */
    flip(widgetsPintados, () => repintar(foco), true);
    /* La posición se conoce recién con lo repintado. */
    decir(typeof aviso === 'function' ? aviso() : aviso);
  }

  function mover(id, paso) {
    const t = tableroActual();
    const n = R.mover(t, id, paso, estado.visibles);
    if (n === t) return;
    guardarTablero(n, fichaId(id) + (paso < 0 ? '_antes' : '_desp'), () => posicion(id));
  }

  function ancho(id, a) {
    guardarTablero(R.cambiarAncho(tableroActual(), id, a), fichaId(id) + '_a' + a, () => (porId().get(id) || { label: id }).label + ', ancho ' + (nombreAncho[a] || [])[1]);
  }

  function quitar(id) {
    const i = estado.visibles.indexOf(id);
    const nombre = (porId().get(id) || { label: id }).label;
    const vecino = estado.visibles[i + 1] || estado.visibles[i - 1];
    guardarTablero(R.quitar(tableroActual(), id), vecino ? fichaId(vecino) + '_manija' : 'rsmAgregar', nombre + ' quitado');
  }

  function agregar(id) {
    const item = porId().get(id);
    const t = tableroActual();
    if (!item || t.orden.some(x => x.id === id)) return;
    if (t.orden.length >= R.MAX_WIDGETS) { decir('El tablero ya tiene ' + R.MAX_WIDGETS + ' widgets: quitá uno para sumar otro.'); return; }
    estado.recien = id;
    guardarTablero(R.agregar(t, id, item.ancho), fichaId(id) + '_mas', () => 'Agregado: ' + posicion(id));
    /* La marca es breve: los repintados siguientes no la repiten. */
    estado.recien = null;
  }

  function abrirCatalogo() {
    if (!estado.editando) { estado.editando = true; estado.movil = esMovil(); estado.catalogoAbierto = true; }
    else estado.catalogoAbierto = !estado.catalogoAbierto;
    estado.confirmando = false;
    repintar('rsmAgregar');
  }

  /* false: preguntar · true: volver · null: cancelar */
  function original(si) {
    if (si === false) { estado.confirmando = true; repintar('rsmNo'); return; }
    estado.confirmando = false;
    if (si) {
      almacen.borrar();
      estado.aviso = 'Tablero original';
    }
    repintar('rsmOriginal');
  }

  function tecla(ev, id) {
    const paso = ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : 0;
    if (!paso) return;
    ev.preventDefault();
    const t = tableroActual();
    const n = R.mover(t, id, paso, estado.visibles);
    if (n !== t) guardarTablero(n, fichaId(id) + '_manija', () => posicion(id));
  }

  /* ---------- arrastrar (Pointer Events: mouse y dedo) ---------- */

  let arrastre = null;
  const BORDE = 80;    // px desde el borde donde la página se desplaza sola
  const ANIMA = 300;   // ms del reacomodo
  const CURVA = 'cubic-bezier(.22,1,.36,1)';   // llega frenando
  const ATERRIZA = 240;  // ms del fantasma hasta su hueco
  const FUNDE = 120;     // ms en los que se va sobre el widget ya visible
  /* Sobre un mismo destino antes de reacomodar: pasar de largo no sacude. */
  const DEMORA = 75;
  const SUAVE = 30;      // constante del seguimiento: alcanza al puntero en ~90 ms

  const quieto = () => !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const widgetsPintados = () => (typeof document !== 'undefined' && document.querySelectorAll)
    ? Array.from(document.querySelectorAll('#resumenRoot .rsm-w')) : [];

  /* FLIP: se mide lo que SE VE (con la animación en curso, así un cambio a
     mitad de camino sigue desde ahí), se cambia el DOM y cada widget viaja al
     lugar nuevo. Con `entran`, el que recién aparece se funde. */
  function flip(nodos, mutar, entran) {
    if (quieto()) { mutar(); return; }
    const antes = new Map(nodos().map(n => [n.getAttribute('data-w'), n.getBoundingClientRect()]));
    mutar();
    nodos().forEach((n) => {
      const a = antes.get(n.getAttribute('data-w'));
      if (!n.animate) return;
      if (!a) {
        if (entran && antes.size) n.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: ANIMA, easing: CURVA });
        return;
      }
      /* Solo la del FLIP: cancelar todas dejaba fijo el contorno de «recién
         agregado», que es una animación CSS. */
      if (n.__flip) n.__flip.cancel();
      const d = n.getBoundingClientRect();
      const dx = a.left - d.left, dy = a.top - d.top;
      if (dx || dy) n.__flip = n.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }], { duration: ANIMA, easing: CURVA });
    });
  }

  /* La copia que sigue al puntero: inerte, sin ids ni `name` (un radio clonado
     con el mismo nombre desmarcaría al original) y con los gráficos pintados. */
  function crearFantasma(w, r) {
    const copia = w.cloneNode(true);
    copia.className = 'rsm-fantasma-w';
    copia.removeAttribute('data-w');
    Array.from(copia.querySelectorAll('[id], [name]')).forEach((n) => { n.removeAttribute('id'); n.removeAttribute('name'); });
    const originales = w.querySelectorAll('canvas');
    Array.from(copia.querySelectorAll('canvas')).forEach((c, i) => {
      try { c.getContext('2d').drawImage(originales[i], 0, 0); } catch (e) { /* un gráfico sin dibujar queda en blanco */ }
    });
    const f = document.createElement('div');
    f.className = 'rsm-fantasma rsm-personal rsm-editando';
    f.setAttribute('aria-hidden', 'true');
    f.setAttribute('inert', '');
    f.style.width = r.width + 'px';
    f.style.height = Math.min(r.height, Math.max(140, window.innerHeight * 0.6)) + 'px';
    /* La posición va en `f` (un cuadro a la vez); la escala, la sombra y la
       opacidad en los de adentro, que transicionan por CSS. */
    const marco = document.createElement('div');
    marco.className = 'rsm-fantasma-marco';
    const sombra = document.createElement('div');
    sombra.className = 'rsm-fantasma-sombra';
    const caja = document.createElement('div');
    caja.className = 'rsm-fantasma-caja';
    caja.appendChild(copia);
    marco.appendChild(sombra);
    marco.appendChild(caja);
    f.appendChild(marco);
    document.body.appendChild(f);
    return f;
  }

  const posFantasma = (x, y) => 'translate3d(' + x + 'px,' + y + 'px,0)';
  /* Dónde queda un widget según el layout, sin la animación en curso. */
  function cajaDe(grilla, n) {
    const g = grilla.getBoundingClientRect();
    return { id: n.getAttribute('data-w'), x: g.left + n.offsetLeft, y: g.top + n.offsetTop, w: n.offsetWidth, h: n.offsetHeight };
  }

  /* Se mueven los OTROS alrededor del que se lleva: sacarlo del DOM con el
     dedo apoyado le corta los eventos. */
  function ordenarDom(a, ids) {
    const nodo = new Map(Array.from(a.grilla.children).map(n => [n.getAttribute('data-w'), n]));
    const i = ids.indexOf(a.id);
    for (let k = 0; k < i; k++) a.grilla.insertBefore(nodo.get(ids[k]), a.nodo);
    for (let k = ids.length - 1; k > i; k--) a.grilla.insertBefore(nodo.get(ids[k]), a.nodo.nextSibling);
  }

  /* Contra el LAYOUT, así vale también con una animación en curso. `ya` salta
     la demora: la usan el propio temporizador y el soltar, que tiene que dar
     lo mismo que haberse quedado quieto. */
  function evaluar(a, ya) {
    const cajas = Array.from(a.grilla.children).map(n => cajaDe(a.grilla, n));
    const d = R.destinoArrastre(cajas, a.x, a.y, a.id, a.grilla.getBoundingClientRect().width);
    /* En coordenadas de página: el desplazamiento solo no cuenta como gesto. */
    const px = a.x + window.scrollX, py = a.y + window.scrollY;
    const ids = cajas.map(c => c.id);
    const nuevos = R.debeReacomodar(a.previo, d, px, py) ? R.colocar(ids, a.id, d.sobre, d.despues) : ids;
    const clave = nuevos.join() === ids.join() ? null : d.sobre + (d.despues ? '>' : '<');
    if (clave && !ya && !quieto()) {
      if (a.clave === clave) return;
      clearTimeout(a.espera);
      a.clave = clave;
      a.espera = setTimeout(() => { if (arrastre === a && a.grilla.isConnected) evaluar(a, true); }, DEMORA);
      return;
    }
    clearTimeout(a.espera);
    a.clave = null;
    if (!clave) return;
    a.previo = { sobre: d.sobre, x: px, y: py };
    flip(() => Array.from(a.grilla.children), () => ordenarDom(a, nuevos));
  }

  /* El puntero se movió: el destino sale SIEMPRE del puntero real; el
     fantasma lo alcanza en el cuadro siguiente. */
  function ubicar() {
    const a = arrastre;
    if (!a) return;
    if (quieto()) a.fantasma.style.transform = posFantasma(a.x - a.dx, a.y - a.dy);
    if (a.grilla.isConnected) evaluar(a, false);
  }

  function alMover(ev) {
    if (!arrastre || ev.pointerId !== arrastre.puntero) return;
    arrastre.x = ev.clientX; arrastre.y = ev.clientY;
    ubicar();
  }
  function alSoltar(ev) {
    if (!arrastre || ev.pointerId !== arrastre.puntero) return;
    arrastre.x = ev.clientX; arrastre.y = ev.clientY;
    soltar(true);
  }
  function alCancelar(ev) { if (arrastre && ev.pointerId === arrastre.puntero) soltar(false); }
  function alEsc(ev) { if (ev.key === 'Escape') { ev.preventDefault(); soltar(false); } }
  /* Perder la ventana o cambiar de ruta en el medio: no se guarda. */
  function alSalir() { soltar(false); }

  function escuchar(accion) {
    window[accion]('pointermove', alMover);
    window[accion]('pointerup', alSoltar);
    window[accion]('pointercancel', alCancelar);
    window[accion]('keydown', alEsc, true);
    window[accion]('blur', alSalir);
    window[accion]('hashchange', alSalir);
  }

  /* Interpolación hacia el puntero, independiente de los cuadros por segundo. */
  function seguir(a, ahora) {
    const paso = a.t ? Math.min(64, ahora - a.t) : 16;
    a.t = ahora;
    const k = quieto() ? 1 : 1 - Math.exp(-paso / SUAVE);
    a.fx += (a.x - a.dx - a.fx) * k;
    a.fy += (a.y - a.dy - a.fy) * k;
    a.fantasma.style.transform = posFantasma(a.fx, a.fy);
  }

  function desplazar(ahora) {
    if (!arrastre) return;
    seguir(arrastre, ahora || 0);
    const paso = arrastre.y < BORDE ? -14 : arrastre.y > window.innerHeight - BORDE ? 14 : 0;
    if (paso) { window.scrollBy(0, paso); ubicar(); }
    arrastre.cuadro = window.requestAnimationFrame(desplazar);
  }

  function tomar(ev, id) {
    if (arrastre || (ev.button !== undefined && ev.button > 0)) return;
    const w = ev.target && ev.target.closest ? ev.target.closest('.rsm-w') : null;
    if (!w) return;
    ev.preventDefault();
    Array.from(document.querySelectorAll('.rsm-fantasma')).forEach(n => n.remove());
    Array.from(document.querySelectorAll('.rsm-hueco')).forEach(n => n.classList.remove('rsm-hueco'));
    Array.from(document.querySelectorAll('.rsm-recien')).forEach(n => n.classList.remove('rsm-recien'));
    const r = w.getBoundingClientRect();
    const f = crearFantasma(w, r);
    arrastre = { id: id, puntero: ev.pointerId, x: ev.clientX, y: ev.clientY, nodo: w, grilla: w.parentNode,
      inicio: Array.from(w.parentNode.children), fantasma: f, previo: null, clave: null, pendiente: false, fx: r.left, fy: r.top, t: 0,
      /* Tomada del punto donde se agarró. */
      dx: ev.clientX - r.left, dy: Math.min(ev.clientY - r.top, parseFloat(f.style.height) - 10) };
    /* Nace sobre el widget y se levanta: leer el ancho fija el estado de
       partida para que la transición ocurra. */
    f.style.transform = posFantasma(r.left, r.top);
    void f.offsetWidth;
    f.classList.add('rsm-alzado');
    w.classList.add('rsm-hueco');
    escuchar('addEventListener');
    arrastre.cuadro = window.requestAnimationFrame(desplazar);
  }

  /* El fantasma se desliza a su hueco, aparece el widget real debajo y el
     fantasma se funde encima: no hay cuadro sin ninguno de los dos. Los
     temporizadores limpian aunque la animación no avise. */
  function aterrizar(a) {
    const f = a.fantasma;
    const mostrar = () => { if (!arrastre || arrastre.nodo !== a.nodo) a.nodo.classList.remove('rsm-hueco'); };
    if (quieto() || !f.animate || !a.grilla.isConnected) { mostrar(); f.remove(); return; }
    const c = cajaDe(a.grilla, a.nodo);
    f.classList.remove('rsm-alzado');
    f.animate([{ transform: f.style.transform }, { transform: posFantasma(c.x, c.y) }], { duration: ATERRIZA, easing: CURVA, fill: 'forwards' });
    setTimeout(() => {
      mostrar();
      f.classList.add('rsm-fundido');
      setTimeout(() => f.remove(), FUNDE);
    }, ATERRIZA);
  }

  /* Sin repintar la grilla: el DOM ya está en el orden final y así los
     gráficos y el play-by-play no se rehacen. Las flechas se ponen al día en el
     lugar; el panel de edición (sin gráficos) se rehace entero, para que no
     quede una pregunta de «Volver al original» de antes del cambio. */
  function sincronizarOrden(nodos) {
    estado.visibles = nodos.map(n => n.getAttribute('data-w'));
    nodos.forEach((n, i) => {
      const id = fichaId(n.getAttribute('data-w'));
      [['_antes', i === 0], ['_desp', i === nodos.length - 1]].forEach(([s, tope]) => {
        const b = document.getElementById(id + s);
        if (!b) return;
        if (tope) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      });
    });
    const panel = document.querySelector('#resumenRoot .rsm-edicion');
    if (panel && estado.modelo) {
      const enCatalogo = (document.getElementById('rsmCatalogo') || {}).scrollTop || 0;
      panel.outerHTML = panelEdicion(estado.modelo, tableroActual());
      const cat = document.getElementById('rsmCatalogo');
      if (cat) cat.scrollTop = enCatalogo;
    }
    /* El aviso de otro dispositivo se va si el cambio ya lo resolvió. */
    const aviso = document.querySelector('#resumenRoot .rsm-conflicto');
    if (aviso && !almacen.conflicto()) aviso.remove();
  }

  /** `sinRepintar`: la sección entera se está pintando; solo se limpia. */
  function soltar(aplicar, sinRepintar) {
    const a = arrastre;
    if (!a) return;
    /* El último punto se evalúa siempre, sin la demora. */
    if (aplicar && a.grilla.isConnected) evaluar(a, true);
    arrastre = null;
    window.cancelAnimationFrame(a.cuadro);
    clearTimeout(a.espera);
    escuchar('removeEventListener');
    if (sinRepintar) { a.fantasma.remove(); return; }
    const viva = a.grilla.isConnected;
    if (viva && !aplicar) flip(() => Array.from(a.grilla.children), () => a.inicio.forEach(n => a.grilla.appendChild(n)));
    const nodos = viva ? Array.from(a.grilla.children) : [];
    const cambio = aplicar && viva && nodos.some((n, i) => n !== a.inicio[i]);
    aterrizar(a);
    if (cambio) {
      const ids = nodos.map(n => n.getAttribute('data-w'));
      const i = ids.indexOf(a.id);
      const t = tableroActual();
      almacen.escribir(i < ids.length - 1 ? R.moverA(t, a.id, ids[i + 1], false) : R.moverA(t, a.id, ids[i - 1], true));
      estado.confirmando = false;
      sincronizarOrden(nodos);
    }
    const manija = fichaId(a.id) + '_manija';
    if (a.pendiente) repintar(manija);
    else {
      const m = document.getElementById(manija);
      if (m && m.focus) m.focus({ preventScroll: true });
    }
    if (cambio) decir(posicion(a.id));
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
    const propio = almacen.leer();
    if (propio || estado.editando) {
      return '<div class="rsm rsm-personal' + (estado.editando ? ' rsm-editando' : '') + '">' + selector(M) + tablero(M, propio || R.tableroInicial(estado.movil)) + '</div>';
    }
    /* El panel va antes que el plantel: en el teléfono se lee primero. */
    return '<div class="rsm">' + selector(M)
      + '<div class="rsm-fila1">' + bloqueForma(M) + bloqueDescanso(M) + '</div>'
      /* Qué se viene: lo inmediato al lado del calendario entero. */
      + '<div class="rsm-fila-delante">' + bloqueProximos(M) + bloqueCalendario(M) + '</div>'
      + '<div class="rsm-fila2">' + bloquePuntos(M) + bloqueTiro(M) + bloqueAciertos(M) + '</div>'
      + '<div class="rsm-fila3">' + bloquePanel(M) + '<div class="rsm-col">' + bloquePlantel(M) + barraMovil(M) + '</div></div></div>';
  }

  /* ===================== EVENTOS ===================== */

  function html(idx, e) {
    /* Un repintado de la sección entera deja sin piso al arrastre. */
    soltar(false, true);
    sincronizarAmbito(e);
    estado.args = { idx: idx, e: e };
    soltarFallidos();
    /* El On/Off se pide al montar: la píldora y la proyección lo necesitan
       antes de que alguien toque un interruptor. */
    estado.modelo = null;
    const dentro = cuerpo();
    /* Se pinta en el acto con la copia del navegador; la cuenta llega después
       (y si trae algo más nuevo, repinta sola). */
    if (typeof setTimeout === 'function') setTimeout(() => { almacen.subir(); almacen.pedir(); }, 0);
    if (estado.modelo) pedirOnOff(estado.modelo);
    /* `equiposPintar` mete el HTML y dibuja: el play-by-play de los widgets
       se monta después, con los nodos ya en la página. */
    if (typeof document !== 'undefined' && hayPbp()) setTimeout(() => montarPbp(document.getElementById('resumenRoot')), 0);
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

  function decir(t) {
    const v = typeof document !== 'undefined' && document.getElementById ? document.getElementById('rsmVivo') : null;
    if (v && t) v.textContent = t;
  }

  function anunciar() {
    if (estado.aviso) { decir(estado.aviso); estado.aviso = ''; return; }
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
    /* Con el informe del equipo armándose, soltar los gráficos le vaciaría
       las hojas: al cerrar la impresión `equiposPintar` repinta todo. */
    if (document.body && document.body.classList && document.body.classList.contains('modo-impresion')) return;
    /* Con un widget en la mano no se cambia el piso: se hace al soltar. */
    if (arrastre) { arrastre.pendiente = true; return; }
    /* Reemplazar el contenido no puede mover la lectura. */
    const x = window.scrollX, y = window.scrollY;
    const lados = Array.from(n.querySelectorAll ? n.querySelectorAll('.scrollbox') : []).map(s => s.scrollLeft);
    const enCatalogo = (document.getElementById('rsmCatalogo') || {}).scrollTop || 0;
    conFoco(n, () => {
      /* Cada repintado encola sus gráficos: se sueltan los de antes y se
         dibujan los nuevos (la primera pintada la hace `equiposPintar`). */
      if (typeof SGADD_CHARTS !== 'undefined') SGADD_CHARTS.limpiar();
      n.innerHTML = cuerpo();
      if (typeof SGADD_CHARTS !== 'undefined') SGADD_CHARTS.dibujarPendientes();
      /* La ranura de Diagnóstico y los widgets de play-by-play. */
      if (hayPbp() && SGADD_PBP.montarPendientes) { SGADD_PBP.montarPendientes(n); montarPbp(n); }
      Array.from(n.querySelectorAll ? n.querySelectorAll('.scrollbox') : []).forEach((s, i) => { s.scrollLeft = lados[i] || 0; });
      const cat = document.getElementById('rsmCatalogo');
      if (cat) cat.scrollTop = enCatalogo;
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
    /* En un tablero personalizado puede faltar cualquiera: se cambia lo que
       está. Sin ninguno (o fuera de ámbito), se repinta todo. */
    if (!nodos.some(n => n)) { repintar(preferido); return; }
    const ancho = () => Array.from(document.querySelectorAll('#rsmPanel .barra-victoria-b span'));
    const antes = ancho().map(n => n.style.width);
    const M = modelo(a.idx, a.e);
    estado.modelo = M;
    conFoco(document.getElementById('resumenRoot'), () => {
      [bloqueProximos, bloquePanel, bloquePlantel, barraMovil].forEach((f, i) => { if (nodos[i]) nodos[i].outerHTML = f(M); });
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
    dejarVuelta('#scouting');
    if (typeof navigate === 'function') navigate('scouting');
  }

  /* ===================== EL PAPEL ===================== */

  /** El sello del PDF con un escenario activo, o ''. */
  function selloPdf(M) {
    if (!M || !M.escenario.activo) return '';
    return '<p class="rsm-sello">ESCENARIO SIMULADO · ' + esc(textoEscenarioActivo(M).replace('Escenario simulado: ', '')) + '</p>';
  }

  /* `cloneNode` no copia el dibujo de un canvas: cada uno pasa a imagen. */
  function canvasAImagen(origen, copia) {
    const originales = origen.querySelectorAll('canvas');
    Array.from(copia.querySelectorAll('canvas')).forEach((c, i) => {
      let url = '';
      try { url = originales[i] && originales[i].width ? originales[i].toDataURL('image/png') : ''; } catch (e) { url = ''; }
      if (!url) { c.remove(); return; }
      const img = document.createElement('img');
      img.src = url; img.alt = ''; img.className = 'rsm-grafico';
      c.replaceWith(img);
    });
  }

  /* EN EL PAPEL EL TABLERO VA POR RENGLONES: una grilla o un `flex` que
     envuelve superponen los widgets al partirse entre hojas; bloques uno
     debajo del otro, no. */
  function enRenglones(grilla) {
    if (!grilla) return;
    let fila = null, ocupado = 0;
    Array.from(grilla.children).forEach((w) => {
      const n = parseInt(w.style.getPropertyValue('--w'), 10) || 6;
      if (!fila || ocupado + n > R.COLUMNAS) {
        fila = document.createElement('div');
        fila.className = 'rsm-renglon';
        grilla.appendChild(fila);
        ocupado = 0;
      }
      ocupado += n;
      fila.appendChild(w);
    });
  }

  /* La grilla de fotos y sus instrucciones son controles de pantalla: sin
     una unidad elegida no dicen nada en el papel. */
  function sinControlesDeUnidades(copia) {
    /* Lo mismo la invitación a tocar de la forma por condición. */
    copia.querySelectorAll('p').forEach((p) => {
      if (/Tocá un desvío/.test(p.textContent)) p.innerHTML = p.innerHTML.replace(/\s*Tocá un desvío[^<]*/, '');
    });
    copia.querySelectorAll('[data-unidades]').forEach((u) => {
      if (u.querySelector('.uni-jug-on:not(.uni-jug-fijo)')) return;
      u.querySelectorAll('[data-uni-accion]').forEach(b => { if (b.parentNode && b.parentNode !== u) b.parentNode.remove(); });
      u.querySelectorAll('.uni-plantel, .uni-juntos-vacio, [data-uni-nota]').forEach(n => n.remove());
      u.querySelectorAll('p').forEach((p) => { if (/^\s*(Tocá|Él va siempre)/.test(p.textContent)) p.remove(); });
    });
  }

  /** Lo que en el papel sobra o no se ve. Lo usan este PDF y el informe del equipo. */
  function limpiarParaPapel(copia) {
    sinControlesDeUnidades(copia);
    copia.querySelectorAll('.rsm-noprint, .card-ayuda, .pbp-tip, .pbp-controles, select').forEach(n => n.remove());
    copia.querySelectorAll('[inert]').forEach(n => n.removeAttribute('inert'));
    copia.querySelectorAll('details').forEach(n => n.setAttribute('open', ''));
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
    /* Los ids de los <canvas> se quedan: el gráfico ya está encolado por id. */
    copia.querySelectorAll('[id]').forEach((n) => { if (n.tagName !== 'CANVAS' && (!n.closest || !n.closest('svg'))) n.removeAttribute('id'); });
  }

  function pdf() {
    const a = estado.args;
    if (!a || typeof document === 'undefined') return;
    const personal = !!almacen.leer();
    /* Los colores de un gráfico se fijan al dibujarlo: se pide la paleta de
       papel ANTES de repintar (sin ocultar la pantalla todavía). */
    if (personal) document.body.classList.add('modo-resumen-papel');
    repintar();
    const origen = document.getElementById('resumenRoot');
    if (!origen) { document.body.classList.remove('modo-resumen-papel'); return; }
    if (!personal) { armarPapel(a, origen, false); return; }
    const espera = Promise.race([montarPbp(origen), new Promise(o => setTimeout(o, 5000))]);
    espera.then(() => setTimeout(() => {
      /* `repintarParaPapel` corta la animación: la foto sale con el gráfico entero. */
      if (typeof SGADD_CHARTS !== 'undefined') SGADD_CHARTS.repintarParaPapel();
      armarPapel(a, document.getElementById('resumenRoot') || origen, true);
    }, 500));
  }

  function armarPapel(a, origen, personal) {
    const previo = document.getElementById('resumenSalida');
    if (previo) previo.remove();
    const copia = origen.cloneNode(true);
    copia.removeAttribute('id');
    if (personal) canvasAImagen(origen, copia);
    limpiarParaPapel(copia);
    const p = app() && app().planillaActual ? app().planillaActual() : null;
    const salida = document.createElement('div');
    salida.id = 'resumenSalida';
    salida.innerHTML = '<div class="rsm-hoja"><header><h1>Resumen · ' + esc(a.e.nombre) + '</h1><p>' + esc(p ? p.label : '')
      + ' · ' + esc(SGADD_UI.fechaHoy()) + ' · Período: ' + esc(estado.modelo ? estado.modelo.ventanaTxt : '') + '</p>'
      + selloPdf(estado.modelo) + '</header></div>';
    salida.firstChild.appendChild(copia);
    document.body.appendChild(salida);
    document.body.classList.add('modo-resumen-print');
    if (personal) enRenglones(salida.querySelector('.rsm-tablero'));
    /* Una hoja A4: si el contenido no entra, se achica entero, hasta 8/11 (la
       letra de 11 px no baja de 8). Si ni así entra, sigue en otra hoja sin
       partir cards. */
    const hoja = salida.firstChild;
    const ALTO_UTIL = 900;   // px: A4 menos márgenes, encabezado y pie de hoja
    const PISO = 0.73;
    const zoom = hoja.offsetHeight > ALTO_UTIL ? Math.max(PISO, ALTO_UTIL / hoja.offsetHeight) : 1;
    if (zoom < 1) hoja.style.zoom = String(zoom);
    /* Lo que es más alto que una hoja tiene que poder partirse. */
    salida.querySelectorAll('.rsm-renglon, .rsm-fila1, .rsm-fila2, .rsm-fila3, .rsm-fila-delante').forEach((f) => {
      if (f.offsetHeight * zoom > ALTO_UTIL) f.classList.add('rsm-alto');
    });
    SGADD_UI.inyectarPieDeHoja('resumenSalida', null, a.e.nombre);
    SGADD_UI.tituloPdf('Resumen - ' + a.e.nombre);
    SGADD_UI.embeberImagenes('#resumenSalida');
    let respaldo = null;
    const limpiar = () => {
      window.removeEventListener('afterprint', limpiar);
      clearTimeout(respaldo);
      document.body.classList.remove('modo-resumen-print');
      salida.remove();
      if (personal) { document.body.classList.remove('modo-resumen-papel'); repintar(); }
    };
    window.addEventListener('afterprint', limpiar);
    respaldo = setTimeout(limpiar, 60000);
    setTimeout(() => window.print(), 300);
  }

  return {
    RATINGS, EN_CABECERA, estado, html, repintar, modelo, cuerpo, selloPdf, textoEscenarioActivo,
    ventana, juega, restablecer, proyectar, comparar, scouting, pdf, olvidarFixture, reintentar, textoVivo, pedirOnOff,
    almacen, catalogo, elegir, antesDeSalir: () => almacen.subirYa(), sinControlesDeUnidades, limpiarParaPapel, informe, listo, personalizar, mover, ancho, quitar, agregar, abrirCatalogo, original, tecla, tomar, montarPbp, ir,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_RESUMENUI;
