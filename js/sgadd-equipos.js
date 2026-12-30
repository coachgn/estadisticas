/* =====================================================================
   SGADD · Sección EQUIPOS

   Ruta:  #/<planilla>/<fase>/equipos/<equipo>/<tab>
   Ej:    #/primera-clausura-2026/REGULAR/equipos/reconquista-a/4factores

   Estructura:
     sin equipo  → grilla de escudos
     con equipo  → header + KPI hero + tabs de drill-down

   Regla: un tab, una pregunta. Si una métrica no ayuda a responder la
   pregunta del tab, no va.
   ===================================================================== */

const EQUIPOS = {
  planillaId: null,
  fase: 'REGULAR',
  equipo: null,
  tab: 'general',
  /* 'promedio' | 'total' — el toggle de la tabla de plantel. */
  modoPlantel: 'promedio',
  /* La tabla completa del plantel va plegada: se recuerda al repintar. */
  tablaPlantel: false,
  partido: null,
  idx: null,
  hojas: null,
  cargando: false,
  error: null,
};

const EQUIPOS_TABS = [
  /* RESUMEN (punto 195): primera, y la que abre el equipo propio. */
  { id: 'resumen',      label: 'Resumen',      pregunta: '¿Cómo llega hoy el equipo y qué se le viene?' },
  /* LA BARRA SIMÉTRICA (2026-10-26): las solapas propias de un equipo y
     después el mismo cierre que Jugadores: Partidos · Quintetos · Mapa de
     tiro · Diagnóstico. Sin la capa `pbp` (laboratorio, punto 62) no hay
     Quintetos y Mapa de tiro es «Tiro» (punto 196). */
  { id: 'general',      label: 'General',      pregunta: '¿Cómo viene?' },
  { id: 'ofensiva',     label: 'Ofensiva',     pregunta: '¿Cómo anota?' },
  { id: 'defensiva',    label: 'Defensiva',    pregunta: '¿Cómo defiende?' },
  { id: '4factores',    label: '4 Factores',   pregunta: '¿Dónde gana y dónde pierde?' },
  { id: 'condicion',    label: 'Local/Vis.',   pregunta: '¿Cambia de local?' },
  { id: 'personalidad', label: 'Personalidad', pregunta: '¿A qué juega?' },
  { id: 'plantel',      label: 'Plantel',      pregunta: '¿De quién depende?' },
  { id: 'partidos',     label: 'Partidos',     pregunta: '¿Qué pasó cada noche?' },
  { id: 'pbp',          label: 'Quintetos',    pregunta: '¿Con quién rinde y quién decide al final? · laboratorio' },
  { id: 'pbp-tiro',     label: 'Mapa de tiro', pregunta: '¿Desde dónde tira, dónde le tiran y qué conviene? · laboratorio' },
  { id: 'diagnostico',  label: 'Diagnóstico',  pregunta: '¿Qué sostener, qué ajustar, dónde se quiebra y cuánto vale mejorarlo?' },
]

/* SIN LA CAPA (punto 196) no hay solapa de Quintetos, los minutos viven en
   Plantel, y la de Mapa de tiro muestra lo que sale del box score. */
const EQUIPOS_TABS_BOX = {
  'pbp-tiro': { label: 'Tiro', pregunta: '¿Quién tira, de qué y cuánto rinde?' },
};

const equiposConCapa = () => typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa();
/** Un link viejo a `pbp` sin la capa (Rotación) abre Plantel. */
function equiposTabReal(id) { return (id === 'pbp' && !equiposConCapa()) ? 'plantel' : id; }

/* ===================== RUTEO ===================== */

function equiposLeerRuta() {
  const r = SGADD.Ruta.parse(window.location.hash);
  if (r.seccion !== 'equipos') return null;
  if (r.planilla) EQUIPOS.planillaId = r.planilla;
  if (r.fase) EQUIPOS.fase = r.fase;
  SGADD_APP.aplicarTorneoRuta(r.torneo);
  EQUIPOS.equipo = r.entidad || null;
  /* Sin pestaña en la ruta queda null: se resuelve cuando se conoce el equipo. */
  EQUIPOS.tab = r.tab || null;
  EQUIPOS.partido = r.sub || null;   // id del partido abierto, si hay
  /* Devuelve la ruta PARSEADA y no un booleano: quien llama necesita saber
     si la planilla vino de la URL en ESTA lectura, no si la sección tiene
     una guardada de un render anterior. Ver `buildEquipos()`. */
  return r;
}

function equiposEscribirRuta(reemplazar) {
  const h = SGADD.Ruta.build({
    planilla: EQUIPOS.planillaId,
    torneo: SGADD_APP.estado.torneo,
    fase: EQUIPOS.fase,
    seccion: 'equipos',
    entidad: EQUIPOS.equipo,
    tab: EQUIPOS.equipo ? EQUIPOS.tab : null,
    sub: EQUIPOS.partido || null,
  });
  // replaceState para no llenar el historial con cada cambio de tab.
  if (reemplazar) history.replaceState(null, '', h);
  else history.pushState(null, '', h);
}

function equiposIrA(clave) {
  EQUIPOS.equipo = clave ? SGADD.claveEquipo(clave).toLowerCase().replace(/\s+/g, '-') : null;
  EQUIPOS.tab = null;   // cada equipo entra por su pestaña de entrada
  EQUIPOS.partido = null;   // si no, caía en Partidos con el detalle del equipo anterior
  equiposEscribirRuta(false);
  equiposPintar();
}

/** Abre el detalle de un partido dentro del tab Partidos. */
function equiposVerPartido(id) {
  EQUIPOS.tab = 'partidos';
  EQUIPOS.partido = id;
  equiposEscribirRuta(false);
  equiposPintar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function equiposCerrarPartido() {
  EQUIPOS.partido = null;
  equiposEscribirRuta(false);
  equiposPintar();
}

function equiposVerTab(id) {
  EQUIPOS.tab = equiposTabReal(id);
  EQUIPOS.partido = null;   // cambiar de tab cierra el detalle
  equiposEscribirRuta(true);
  equiposPintar();
}

function equiposVolver() { equiposIrA(null); }

/** Como `equiposVerTab` pero dejando historial: «Atrás» vuelve a la pestaña
    de donde se salió (los widgets de Resumen, punto 195). `sub` es la
    sub-card a la que bajar. */
function equiposSaltar(tab, sub) {
  equiposEscribirRuta(true);   // la entrada actual queda con su pestaña
  tab = equiposTabReal(tab);
  if (sub === 'equipo.box.minutos') sub = 'equipo.plantel.minutos';   // el id de antes del punto 196 bis
  EQUIPOS.tab = tab;
  EQUIPOS.partido = null;
  equiposEscribirRuta(false);
  equiposPintar();
  /* `instant`: con desplazamiento suave, la posición de partida no sería 0. */
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (sub) equiposSenalar(tab, sub, 40);
}

/** Baja a la sub-card y la resalta. El play-by-play llega después: se espera,
    con tope (40 × 200 ms), y se abandona si el DT ya se fue de la pestaña, del
    equipo o de la categoría, o si se puso a desplazarse: no se lo arrastra. */
function equiposSenalar(tab, sub, intentos, desde) {
  const aca = { equipo: EQUIPOS.equipo, planilla: SGADD_APP.estado.planillaId, y: window.scrollY };
  const de = desde || aca;
  if (EQUIPOS.tab !== tab || aca.equipo !== de.equipo || aca.planilla !== de.planilla || Math.abs(aca.y - de.y) > 4) return;
  const root = document.getElementById('equiposRoot');
  const n = root && root.querySelector('[data-subcard="' + sub + '"]');
  if (!n) {
    if (intentos > 0) setTimeout(() => equiposSenalar(tab, sub, intentos - 1, de), 200);
    return;
  }
  if (n.tagName === 'DETAILS') n.open = true;
  for (let d = n.querySelector(':scope > details') || (n.closest && n.closest('details')); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  const cabecera = document.querySelector('header.sticky');
  n.style.scrollMarginTop = ((cabecera ? cabecera.offsetHeight : 0) + 8) + 'px';
  n.scrollIntoView({ block: 'start' });
  n.classList.add('rsm-recien');
  setTimeout(() => n.classList.remove('rsm-recien'), 2500);
}


/** La pestaña de entrada: Resumen en el equipo propio, General en el resto.
    Una pestaña ya elegida (o escrita en la ruta) no se toca. */
function equiposResolverTab(e) {
  if (EQUIPOS.tab) return equiposTabReal(EQUIPOS.tab);
  return (EQUIPOS.partido ? 'partidos' : (e && SGADD.esEquipoPropio(e.clave) ? 'resumen' : 'general'));
}

/* ===================== CARGA ===================== */

function buildEquipos() {
  SGADD_APP.inicializar();
  const r = equiposLeerRuta();
  /* La categoría es una decisión global: si LA RUTA trae una, manda.

     Antes acá iba `EQUIPOS.planillaId`, que es la copia que la sección
     guarda entre repintados — y eso REVERTÍA el selector: al cambiar de
     categoría, `onCategoriaCambiada` repinta la sección, `buildEquipos`
     volvía a imponer la planilla vieja y el DT quedaba con la etiqueta de
     una categoría y los datos de la otra. Se ve con dos planillas
     activas; con una sola no se nota. */
  if (r && r.planilla) SGADD_APP.estado.planillaId = r.planilla;
  if (r && r.fase) SGADD_APP.estado.fase = r.fase;
  setTimeout(() => SGADD_APP.cargar(), 0);
  return `<section id="equiposRoot" class="space-y-5">${SGADD_APP.barra()}</section>`;
}

function equiposCartel(txt, tono) {
  const c = tono === 'error' ? 'text-red-400' : 'text-muted';
  return `<div class="card rounded-xl p-8 border border-hairline text-center ${c} text-sm">${escapeHtml(txt)}</div>`;
}

/* ===================== RENDER ===================== */

function equiposPintar() {
  const root = document.getElementById('equiposRoot');
  if (!root) return;
  const st = SGADD_APP.estado;

  const volver = EQUIPOS.equipo ? `<button onclick="equiposVolver()"
      class="shrink-0 text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-4 py-2.5 hover:bg-surface2 transition-colors">
      ← Todos</button>` : '';

  if (st.error) { root.innerHTML = SGADD_APP.barra({ extra: volver }) + SGADD_UI.aviso('No se pudo cargar', st.error, 'error'); return; }
  if (!st.idx) { root.innerHTML = SGADD_APP.barra({ extra: volver }) + SGADD_UI.cargando('Cargando la categoría…', (SGADD_APP.planillaActual() || {}).label); return; }

  /* LA MUESTRA (punto 139): la grilla y la ficha leen el recorte de la
     barra. El DETALLE DE UN PARTIDO no: sus desvíos se miden contra el
     promedio de la temporada, y en un recorte el partido puede no estar. */
  let idx = (EQUIPOS.partido || typeof SGADD_APP.idxVista !== 'function') ? st.idx : SGADD_APP.idxVista();
  /* Un equipo SIN partidos en la muestra (familia 2: el rival elegido, o
     uno que nunca ganó) no está en el recorte: su ficha sigue con el tramo
     entero, y la barra lo dice. Sin esto se abría la ficha mínima de un
     inscripto que no jugó. */
  if (EQUIPOS.equipo && idx !== st.idx && !idx.get(EQUIPOS.equipo.replace(/-/g, ' ')) && st.idx.get(EQUIPOS.equipo.replace(/-/g, ' '))) idx = st.idx;
  EQUIPOS.planillaId = st.planillaId;
  EQUIPOS.fase = st.fase;
  let e = EQUIPOS.equipo ? idx.get(EQUIPOS.equipo.replace(/-/g, ' ')) : null;
  if (e) {
    const pedida = EQUIPOS.tab;
    EQUIPOS.tab = equiposResolverTab(e);
    if (pedida && pedida !== EQUIPOS.tab) equiposEscribirRuta(true);   // la redirección queda en la URL
  }
  /* Resumen tiene SU selector: lee el tramo entero y la barra no ofrece la muestra. */
  const enResumen = !!e && EQUIPOS.tab === 'resumen';
  if (enResumen && idx !== st.idx && st.idx.get(e.clave)) { idx = st.idx; e = idx.get(e.clave); }

  /* EL GUARD DE EQUIPO va DONDE SE RESUELVE, no solo en el picker: a la
     ficha se llega también por hash pegado a mano y por el link cruzado
     desde Jugadores, y ninguno de los dos pasa por la grilla. Un solo
     punto de resolución es un solo lugar donde chequear.

     OJO con qué es esto y qué no: filtra la INTERFAZ. Los datos de todos
     los equipos están en el índice —hacen falta para los percentiles, los
     rankings y la tabla de posiciones, que van completos a propósito— y
     siguen a un `fetch` de distancia para cualquiera. Ver la cabecera de
     `sgadd-auth.js`. */
  if (e && !SGADD_AUTH.puedeVerEquipo(e.clave)) { equiposIrA(null); return; }
  /* Un inscripto del torneo que todavía no jugó (punto 93): no está en el
     índice, así que abre su ficha mínima. Pasa por la misma guarda. */
  const sinDatos = (!e && EQUIPOS.equipo && typeof inscriptoDe === 'function')
    ? inscriptoDe(idx, EQUIPOS.equipo) : null;
  if (sinDatos && !SGADD_AUTH.puedeVerEquipo(sinDatos.clave)) { equiposIrA(null); return; }

  /* LA FASE QUE NO JUGÓ (punto 196): sin partidos en el tramo abierto pero
     con partidos en otro de la misma categoría, se dice y se ofrece ir. La
     fase por defecto de la app no se toca. */
  const otraFase = (EQUIPOS.equipo && !EQUIPOS.partido) ? equiposFaseSinJugar(st, e, sinDatos) : null;

  SGADD_CHARTS.limpiar();
  root.innerHTML = [
    enResumen ? SGADD_APP.barra({ extra: volver }) : SGADD_APP.barra({ extra: volver, muestra: 'equipos' }),
    SGADD_APP.avisoMuestra(),
    otraFase || (e ? equiposFicha(idx, e) : sinDatos ? inscriptosFichaMinima(sinDatos) : equiposGrilla(idx)),
  ].filter(Boolean).join('');
  SGADD_CHARTS.dibujarPendientes();
  if (typeof SGADD_PBP !== 'undefined') SGADD_PBP.montarPendientes(root);
}

/** La card de «no jugó esta fase», o null si sí jugó (o no jugó en ninguna). */
function equiposFaseSinJugar(st, e, sinDatos) {
  if (typeof SGADD_BOX === 'undefined' || typeof SGADD_BOXUI === 'undefined' || !st.hojas) return null;
  const nombre = EQUIPOS.equipo.replace(/-/g, ' ');
  const enTramo = st.idx.get(nombre);
  if (enTramo && enTramo.partidos && enTramo.partidos.length) return null;
  const clave = (e || enTramo || sinDatos) ? (e || enTramo || sinDatos).clave : SGADD.claveEquipo(nombre);
  if (!SGADD_AUTH.puedeVerEquipo(clave)) return null;
  const tramo = SGADD_BOX.tramoConPartidos(st.hojas, clave);
  /* Los partidos cargados a mano suman a la tabla pero no traen box score:
     la fase SÍ la jugó. */
  const fila = typeof clasifFilaDe === 'function' ? clasifFilaDe(st.idx, clave) : null;
  return tramo ? SGADD_BOXUI.faseNoJugada((e || enTramo || sinDatos || {}).nombre || SGADD.limpiarNombre(nombre), tramo, !!(fila && fila.manuales > 0)) : null;
}

/** Panel con título, gráfico y su lectura. */
function equiposPanel(titulo, cuerpo, narrativa, ayuda) {
  /* `ayuda` (opcional): el botón `?` de SGADD_FORMA.botonAyudaHtml, a la derecha del título. Sin él, el HTML es el de siempre. */
  const h5 = ayuda
    ? `<div class="flex justify-between items-center mb-2" style="gap:.5rem"><h5 class="font-display uppercase tracking-wide text-xs text-accent">${escapeHtml(titulo)}</h5>${ayuda}</div>`
    : `<h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">${escapeHtml(titulo)}</h5>`;
  return `<div>
    ${h5}
    ${cuerpo}${narrativa || ''}
  </div>`;
}

/** Serie de una métrica: [valor del equipo, mediana de la liga]. */
function equiposSerie(idx, e, claves) {
  const eq = [], lg = [], lecturas = [];
  claves.forEach(k => {
    const r = idx.leer(e.clave, k);
    eq.push(r && r.valor !== null ? r.valor : 0);
    lg.push(r && r.tipo !== null ? r.tipo : 0);
    lecturas.push(r || null);
  });
  /* `lecturas` trae `propio` (contra la Regular) para el strip de deltas. */
  return { eq, lg, lecturas };
}

function equiposGrilla(idx) {
  /* Alfabético, igual que el picker de Jugadores: el escudo es un buscador,
     no un ranking. Para saber quién anda mejor está la tabla de rankings
     que va justo abajo, con el rating neto y el puesto de cada uno. */
  const lista = idx.lista().slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  /* Los inscriptos sin partidos (punto 93) entran al picker en su lugar
     alfabético, marcados. El aviso de «sin equipo» y los rankings siguen
     mirando solo al índice: ahí no tienen nada que aportar. */
  const conPj = typeof clasifConPjDeTabla === 'function' ? clasifConPjDeTabla(idx, lista) : lista;
  const todos = conPj.concat(typeof inscriptosFaltantes === 'function' ? inscriptosFaltantes(idx) : [])
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <h3 class="font-display uppercase tracking-wide text-sm text-ink mb-1">Elegí un equipo</h3>
      <p class="text-[11px] text-muted mb-4">Por orden alfabético. El tuyo va destacado con el color del club.</p>
      ${SGADD_UI.avisoSinEquipo(lista) /* equiposAvisoSinEquipo */}
      ${SGADD_UI.teamPicker(SGADD_AUTH.equiposVisibles(todos), { onClick: 'equiposIrA', seleccionado: EQUIPOS.equipo })}
    </div>
    ${SGADD_RANKINGS.render(idx)}`;
}

/* ---------- Ficha ---------- */

/* Las pestañas que se OFRECEN. La de play-by-play es de laboratorio: sin la
   capa no aparece —gris le diría a cada club que le falta algo que no
   existe para él— y un link viejo a `pbp` cae a General. */
/* Las fichas Bento de una pestaña (punto 141): el mismo componente que
   la card de Rendimiento del jugador. Sin el módulo, las statCard de antes. */
function equiposFichas(idx, e, claves) {
  if (typeof SGADD_CONCLUSIONES !== 'undefined') return SGADD_CONCLUSIONES.fichasEquipo(idx, e, claves);
  return `<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${claves
    .map(k => SGADD_UI.statCard(idx.leer(e.clave, k), { ranking: idx.ranking(e.clave, k) })).join('')}</div>`;
}

/* =====================================================================
   LA FORMA CONTRA LO PROYECTADO · el pegamento (punto 185)

   El motor (js/sgadd-forma.js) es puro; acá se le da de comer con lo que
   solo la app sabe:
     · el índice de la TEMPORADA COMPLETA (como la card de Calibración): la
       forma de un equipo no se corta cuando la barra elige una fase;
     · las predicciones CONGELADAS, SOLO si la card de Calibración del
       Simulador ya las leyó (admin). No se pide nada nuevo al servidor;
     · los partidos sin estadísticas del tramo (punto 44);
     · el puesto del rival EL DÍA DEL CRUCE: la tabla real de Clasificación
       con lo jugado hasta la jornada anterior y las reglas del tramo.
   Todo sale de `equiposFormaLiga`, que SGADD_FORMA cachea por índice.
   ===================================================================== */
function equiposFormaFecha(ms) { return SGADD.formatearFecha(new Date(ms)); }

/* LA TABLA DE «ESE DÍA» ES LA DE LA FASE REGULAR COMPLETA de la categoría, sumando
   TODOS sus torneos (punto 176 sigue en pie: ninguna instancia de postemporada
   se mezcla; un cuarto de final se mide contra la regular). IDA y VUELTA son
   ruedas de la MISMA regular: filtrar por el torneo del partido dejaba la
   primera fecha de la vuelta sin tabla («el rival no jugó», SP. SUARDI del
   01/12) y la segunda con un puesto armado con UN solo partido. Es lo mismo
   que muestra Clasificación por defecto (el tramo GENERAL|REGULAR). */
const equiposFormaEsRegular = (p) => /REGULAR/i.test(String((p && p['FASE']) || ''));

function equiposFormaSoloRegular(base, memo) {
  if (memo.has('regular')) return memo.get('regular');
  const lista = base.lista().map(e => Object.assign({}, e, {
    partidos: (e.partidos || []).filter(p => equiposFormaEsRegular(p)) })).filter(e => e.partidos.length);
  const v = { lista: () => lista, agregarPartidos: (c, ps) => base.agregarPartidos(c, ps) };
  memo.set('regular', v);
  return v;
}

function equiposFormaPuestoAntes(base, reglas, manuales) {
  const claveDe = (n) => SGADD.claveEquipo(n);
  const porFecha = new Map(), regulares = new Map();
  /* Los manuales son del tramo abierto: solo suman a una tabla si ese tramo es
     la regular (o el total de la regular); en un playoff no se mezclan. */
  const faseAbierta = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) ? String(SGADD_APP.estado.fase || '') : '';
  const manualesTabla = (!faseAbierta || /REGULAR|TOTAL/i.test(faseAbierta)) ? (manuales || []) : [];
  return function (fechaMs, claveRival, ctx) {
    if (!ctx || !String(ctx.fase || '').trim()) return { motivo: 'no se pudo determinar la fase del partido' };
    /* El torneo ya no cambia la tabla: el caché es solo por fecha. */
    const k = String(fechaMs);
    let t = porFecha.get(k);
    if (t === undefined) {
      t = null;
      try {
        const corte = fechaMs - 1;
        const previo = SGADD_CLASIF.idxHasta(equiposFormaSoloRegular(base, regulares), corte);
        const manPrev = manualesTabla.filter((p) => {
          const f = SGADD.fecha(p && p.fecha);
          return f && f.getTime() <= corte;
        });
        const filas = SGADD_CLASIF.tabla(previo, { orden: reglas && reglas.orden, manuales: manPrev,
          arrastre: reglas && reglas.arrastre && reglas.arrastre.porClave ? reglas.arrastre : null })
          .filter(f => !f.sinPartidos);
        const pjs = filas.map(f => f.pj).sort((a, b) => a - b);
        const n = pjs.length;
        const mediana = n ? (n % 2 ? pjs[(n - 1) / 2] : (pjs[n / 2 - 1] + pjs[n / 2]) / 2) : 0;
        t = { de: n, pjMediana: mediana, porClave: new Map(filas.map(f => [claveDe(f.clave), f])) };
      } catch (err) { t = null; }
      porFecha.set(k, t);
    }
    if (!t) return { motivo: 'no se pudo armar la tabla de ese día' };
    const f = t.porClave.get(claveDe(claveRival));
    return f ? { puesto: f.puesto, de: t.de, pjRival: f.pj, pjMediana: t.pjMediana }
      : { motivo: 'el rival todavía no había jugado en la fase regular' };
  };
}

/* EL PRIMER CÁLCULO NO BLOQUEA EL RENDER. Ajustar los modelos cuesta
   cientos de milisegundos (en la demo, ~0,7 s; con las tablas del tercio,
   más): la ficha se pinta en el acto con «calculando la forma…» y, cuando
   termina (setTimeout), se repinta. Después el caché por índice la devuelve
   al instante. El PDF pide `sincrono`: no puede salir con la cabecera
   «calculando».
   El cálculo en curso y el FALLO se llevan POR ÍNDICE (`base`) y firma: un
   fallo en una categoría no puede bloquear a otro club con la misma firma. */
const EQUIPOS_FORMA_PENDIENTE = { base: null, firma: null };
const EQUIPOS_FORMA_FALLOS = new WeakMap();   // base → firma que falló

function equiposFormaOpciones(idx) {
  const t = (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxTemporada) ? SGADD_APP.idxTemporada() : null;
  const base = (t && t.idx) || idx;
  const preds = (typeof simuladorPrediccionesCargadas === 'function') ? simuladorPrediccionesCargadas() : null;
  const congeladas = (preds || []).filter(p => p && p.localClave && p.visitanteClave && p.fecha && typeof p.margen === 'number')
    .map(p => ({ fecha: p.fecha, local: p.localClave, visitante: p.visitanteClave, margen: p.margen, congeladaEl: p.congeladaEl || null }));
  const manuales = (typeof clasifManualesVigentes === 'function' && !(base && base.__muestra)) ? clasifManualesVigentes() : [];
  const reglas = (typeof clasifReglasDeTramo === 'function') ? clasifReglasDeTramo() : null;
  const conTabla = typeof SGADD_CLASIF !== 'undefined' && !!SGADD_CLASIF.idxHasta && typeof base.agregarPartidos === 'function';
  const fase = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) ? String(SGADD_APP.estado.fase || '') : '';
  /* LA FIRMA ES UN HASH DEL CONTENIDO, no de las cantidades: el caché es por
     índice y no sabe qué cambió. Un manual corregido (mismo largo, otro
     tanteo), una congelada nueva en el mismo cupo, otro orden de desempate
     o un arrastre editado tienen que recalcular. */
  const contenido = [
    'M', manuales.map(m => m && [m.id || '', m.fecha, m.local, m.visitante, m.puntosLocal, m.puntosVisitante].join('~')).join(';'),
    'C', congeladas.map(c => [c.fecha, c.local, c.visitante, c.margen, c.congeladaEl || ''].join('~')).join(';'),
    'O', reglas ? JSON.stringify(reglas.orden || null) : '',
    'A', reglas && reglas.arrastre ? JSON.stringify(reglas.arrastre.porClave || null) : '',
    'T', conTabla ? 1 : 0, fase,
  ].join('|');
  return { base: base, opciones: { firma: SGADD_FORMA.hashDe(contenido), congeladas: congeladas, manuales: manuales,
    puestoAntes: conTabla ? equiposFormaPuestoAntes(base, reglas, manuales) : undefined } };
}

/** La forma de la liga, o null si todavía se está calculando (o falló). */
function equiposFormaLiga(idx, sincrono) {
  if (typeof SGADD_FORMA === 'undefined' || !idx) return null;
  let r = null;
  try {
    r = equiposFormaOpciones(idx);
    const hecho = SGADD_FORMA.deLigaCacheada(r.base, r.opciones);
    if (hecho) return hecho;
    /* Si ya falló con estas mismas opciones en ESTE índice no se reintenta: repintaría en bucle. */
    if (EQUIPOS_FORMA_FALLOS.get(r.base) === r.opciones.firma) return null;
    if (sincrono || typeof setTimeout !== 'function' || typeof document === 'undefined') return SGADD_FORMA.deLiga(r.base, r.opciones);
    if (EQUIPOS_FORMA_PENDIENTE.base !== r.base || EQUIPOS_FORMA_PENDIENTE.firma !== r.opciones.firma) {
      EQUIPOS_FORMA_PENDIENTE.base = r.base; EQUIPOS_FORMA_PENDIENTE.firma = r.opciones.firma;
      setTimeout(() => {
        try { SGADD_FORMA.deLiga(r.base, r.opciones); } catch (err) { EQUIPOS_FORMA_FALLOS.set(r.base, r.opciones.firma); console.error('[forma]', err); }
        EQUIPOS_FORMA_PENDIENTE.base = null; EQUIPOS_FORMA_PENDIENTE.firma = null;
        const repintar = () => {
          if (typeof equiposPintar === 'function' && EQUIPOS.equipo && document.getElementById('equiposRoot')) equiposPintar();
          /* El Scouting (fase 3) usa la misma forma: si está a la vista se
             reescriben sus líneas (solo esos nodos, sin repintar el informe). */
          if (typeof scoutFormaRefrescar === 'function' && document.getElementById('scoutInforme')) scoutFormaRefrescar();
          /* Y el Simulador (fase 4): solo su ficha de forma, sin relanzar el Monte Carlo. */
          if (typeof simuladorFormaRefrescar === 'function' && document.getElementById('simuladorRoot')) simuladorFormaRefrescar();
        };
        /* Si se está imprimiendo, repintar ahora ensuciaría el papel: se repinta al
           terminar (si no, la ficha queda en «calculando…» hasta el próximo clic). */
        if (document.body.classList.contains('modo-impresion') || document.body.classList.contains('modo-scout-print')) {
          const alTerminar = () => { window.removeEventListener('afterprint', alTerminar); repintar(); };
          window.addEventListener('afterprint', alTerminar);
        } else repintar();
      }, 0);
    }
    return null;
  } catch (err) {
    /* El PDF (síncrono) que falla también lo registra: el papel sale con el
       motivo y no con «calculando…», y no se reintenta en cada llamada. */
    if (r) EQUIPOS_FORMA_FALLOS.set(r.base, r.opciones.firma);
    console.error('[forma]', err);
    return null;
  }
}

/** ¿Hay un cálculo en curso? (para decir «calculando» y no «sin proyección»). */
function equiposFormaCalculando() { return EQUIPOS_FORMA_PENDIENTE.firma !== null; }

/** ¿Falló el cálculo de este índice? (para decirlo, y no quedar en «calculando…»). */
function equiposFormaFallo(idx) {
  try { const r = equiposFormaOpciones(idx); return EQUIPOS_FORMA_FALLOS.get(r.base) === r.opciones.firma; } catch (err) { return true; }
}

/** El aviso de una forma que no está: calculando, falló o no hay. */
function equiposFormaAusente(idx) {
  if (equiposFormaCalculando()) return 'Calculando la forma…';
  return equiposFormaFallo(idx) ? 'No se pudo calcular la forma de este equipo contra lo proyectado.' : 'Sin proyección de la forma en este momento.';
}

/** { liga, res } del equipo; res puede ser null (el equipo no está en la temporada). */
function equiposForma(idx, e) {
  const liga = equiposFormaLiga(idx);
  return liga ? { liga: liga, res: liga.porEquipo.get(e.clave) || null } : null;
}

/** La línea de la cabecera: la del récord y las 4 métricas no se tocan. */
function equiposFormaCabecera(idx, e) {
  const f = equiposForma(idx, e);
  if (!f) {
    const aus = equiposFormaCalculando() ? 'Calculando…' : (equiposFormaFallo(idx) ? 'No se pudo calcular contra lo proyectado.' : 'Sin proyección en este momento.');
    return SGADD_FORMA.cabeceraVacia(aus);
  }
  return f ? SGADD_FORMA.cabeceraHtml(f.res, f.liga, equiposFormaFecha) : '';
}

/** El Termómetro de General: barras del desvío, media móvil y banda ±MAE. */
function equiposFormaTermometro(idx, e) {
  const f = equiposForma(idx, e);
  if (!f) return { html: SGADD_CHARTS.nota(equiposFormaAusente(idx)), ayuda: '' };
  const d = SGADD_FORMA.termometroDatos(f.res ? f.res.filas : [], equiposFormaFecha);
  if (!d.n) {
    return { html: SGADD_CHARTS.nota('Todavía no hay partidos proyectados: ' + SGADD_UI.esc(SGADD_FORMA.motivoVacio(f.res, f.liga)) + '.'), ayuda: '' };
  }
  const ayuda = SGADD_FORMA.botonAyudaHtml('Evolución de forma', [
    { t: 'Línea blanca · Hacia dónde va el equipo', d: 'Es la tendencia de sus últimos ' + SGADD_FORMA.VENTANA + ' partidos. Si sube varias fechas seguidas, buscá qué cambió: una rotación nueva, un regreso, un ajuste de sistema. Si baja, puede haber bajas, cansancio o rivales que ya le encontraron la vuelta.', m: { k: 'linea', c: '#ffffff' } },
    { t: 'Barras verdes y rojas · Cada partido contra lo esperado', d: 'Verde: rindió por encima de lo que se esperaba antes de jugar (ganó por más o perdió por menos). Roja: por debajo. Varias verdes seguidas: un equipo que llega con confianza.', m: { k: 'barra', c: '#22c55e', c2: '#ef4444' } },
    { t: 'Borde amarillo · Noche atípica', d: 'Un partido que se fue más de ' + SGADD_FORMA.UMBRAL_GRANDE + ' pts de lo esperado. No te dejes engañar: una noche así —un rival con bajas, una lluvia de triples— no define al equipo. Mirá la tendencia, no el pico.', m: { k: 'borde', c: '#fbbf24' } },
    { t: 'Líneas punteadas · Cuánto confiar en sus números', d: 'Marcan lo que el equipo suele alejarse de lo esperado. Juntas: equipo confiable, el plan de partido se puede armar sobre lo que viene haciendo. Separadas: equipo irregular, prepará más de un escenario.', m: { k: 'punteada', c: '#9ca3af' } },
    { t: 'Abajo, el escudo de cada rival.' },
  ]);
  return { html: SGADD_CHARTS.termometro('chTermometro', d), ayuda: ayuda };
}

/** El bloque de Local / Visitante: desvío medio de cada condición y calendario reciente. */
function equiposFormaCondicion(idx, e) {
  const f = equiposForma(idx, e);
  if (!f) return SGADD_CHARTS.nota(equiposFormaAusente(idx));
  return SGADD_FORMA.condicionHtml(f.res, f.liga, equiposFormaFecha);
}

/** Las tres celdas de la pestaña Partidos (Proy., Real, Desvío), por id de partido. */
function equiposFormaColumnas(idx, e) {
  const f = equiposForma(idx, e);
  if (!f) return null;
  /* Por todos los ids del partido: con la fecha corrida entre las hojas (punto 71) la fila de factores y la de partidos no comparten id. */
  const porId = new Map();
  (f.res ? f.res.filas : []).forEach(x => (x.ids || [x.id]).forEach(i => { if (!porId.has(i) || x.id === i) porId.set(i, x); }));
  return { celdas: (id) => SGADD_FORMA.celdasPartidoHtml(porId.get(id)) };
}

/** La línea de lectura para el diagnóstico (solo si el semáforo no es estable). */
function equiposFormaLectura(idx, e) {
  const f = equiposForma(idx, e);
  return f && f.res ? SGADD_FORMA.lectura(f.res) : null;
}

/* La card de conclusiones del equipo, arriba de las pestañas (punto 141).
   El box score se pinta en el acto; con la capa pbp, los micro-momentos
   llegan después a su ranura. */
function equiposConclusiones(idx, e) {
  if (typeof SGADD_CONCLUSIONES === 'undefined') return '';
  const c = SGADD_CONCLUSIONES.equipo(idx, e);
  const pbp = typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa() && SGADD_PBP.espacioConclusiones;
  return SGADD_CONCLUSIONES.html(c, { tipo: 'equipo',
    contexto: [c.muestra ? '' : 'Muestra corta: con pocos partidos los percentiles todavía no separan una tendencia de una racha.',
      equiposFormaLectura(idx, e) || ''].filter(Boolean).join(' '),
    ranura: pbp ? SGADD_PBP.espacioConclusiones(e.nombre) : '' });
}

function equiposTabsOfrecidas() {
  if (equiposConCapa()) return EQUIPOS_TABS.slice();
  return EQUIPOS_TABS.filter(t => t.id !== 'pbp').map(t => EQUIPOS_TABS_BOX[t.id] ? Object.assign({}, t, EQUIPOS_TABS_BOX[t.id]) : t);
}

function equiposFicha(idx, e) {
  const ofrecidas = equiposTabsOfrecidas();
  EQUIPOS.tab = equiposResolverTab(e);
  if (!ofrecidas.some(t => t.id === EQUIPOS.tab)) EQUIPOS.tab = 'general';
  const tabs = ofrecidas.map(t => ({ id: t.id, label: t.label, disponible: equiposTabDisponible(idx, e, t.id) }));
  const actual = ofrecidas.find(t => t.id === EQUIPOS.tab) || ofrecidas[0];
  return [
    equiposHeader(idx, e),
    `<div class="card rounded-xl p-4 sm:p-5 border border-hairline">
       ${SGADD_UI.tabs(tabs, EQUIPOS.tab, 'equiposVerTab')}
       <p class="text-[11px] text-muted mb-4 -mt-2">${escapeHtml(actual.pregunta)}</p>
       ${equiposTab(idx, e, EQUIPOS.tab)}
     </div>`,
  ].join('');
}

function equiposTabDisponible(idx, e, id) {
  if (id === 'plantel') return e.jugadores && e.jugadores.length > 0;
  if (id === 'partidos' || id === 'condicion') return e.partidos && e.partidos.length > 0;
  if (id === 'pbp' || id === 'pbp-tiro') return typeof SGADD_PBP !== 'undefined' || typeof SGADD_BOXUI !== 'undefined';
  return true;
}

function equiposHeader(idx, e) {
  const logo = (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(e.nombre) : null;
  const rk = idx.ranking(e.clave, 'NET RTNG');
  /* EL RÉCORD Y EL PJ SON LOS DE LA TABLA DE POSICIONES, con los partidos
     sin estadísticas: la ficha no puede decir 6 PJ si la tabla dice 7. Las
     métricas de abajo siguen saliendo solo de los partidos con box score
     (punto 44), y el banner lo explica. */
  const fila = (typeof clasifFilaDe === 'function') ? clasifFilaDe(idx, e.clave) : null;
  const rec = fila ? { ganados: fila.pg, perdidos: fila.pp, pj: fila.pj }
    : (e.record || { ganados: 0, perdidos: 0, pj: 0 });
  /* LA RACHA TAMBIÉN, con los partidos sin estadísticas en su fecha: uno
     cargado a mano corta o estira la racha como cualquier otro. */
  const rachaE = (typeof clasifRachaDe === 'function') ? clasifRachaDe(idx, e) : e.racha;
  const racha = rachaE
    ? rachaE.n + ' ' + (rachaE.tipo === 'GANADO' ? 'ganado' : 'perdido') + (rachaE.n === 1 ? '' : 's') + ' al hilo'
    : '—';

  const hero = equiposFichas(idx, e, ['NET RTNG', 'RTNG OFF', 'RTNG DEF', 'eFG%']);

  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <div class="equipo-cab flex items-center gap-4 mb-5">
        ${logo ? `<img src="${escapeAttr(logo)}" alt="" class="w-16 h-16 object-contain shrink-0">` : ''}
        <div class="min-w-0 flex-1">
          <h2 class="font-display text-xl sm:text-2xl uppercase tracking-wide text-white truncate">${escapeHtml(e.nombre)}</h2>
          <p class="text-xs text-muted font-mono">
            ${rec.pj} PJ · ${rec.ganados}-${rec.perdidos} · ${racha}${rk ? ' · ' + rk.puesto + '° de ' + rk.de + ' en rating neto' : ''}
          </p>
        </div>
        <button onclick="SGADD_INFORME.abrir()" data-no-print
          class="shrink-0 text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-4 py-2.5
                 hover:border-accent hover:bg-surface2 transition-all duration-200" style="color:#fff">
          📄 Generar informe PDF
        </button>
      </div>
      ${fila && typeof clasifBannerManual === 'function' ? clasifBannerManual(fila) : ''}
      ${hero}
      ${equiposFormaCabecera(idx, e)}
    </div>`;
}

/* Tarjeta de un factor fuerte o débil. */
function equiposClave(f, bueno) {
  const borde = bueno ? 'border-green-400' : 'border-red-400';
  return `
    <div class="bg-surface2/50 rounded-lg p-2.5 mb-2 border-l-2 ${borde}
                hover:bg-surface2 hover:border-l-4 transition-all duration-200">
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-xs text-white">${escapeHtml(f.label)}</span>
        <span class="font-mono text-xs text-white">${escapeHtml(f.formateado)}</span>
      </div>
      <p class="text-[10px] text-muted font-mono mt-0.5">pctil ${f.percentil.toFixed(0)} · liga ${escapeHtml(f.tipoFormateado)}</p>
    </div>`;
}

/* ---------------------------------------------------------------------
   INSIGHT · el patrón de las victorias
   --------------------------------------------------------------------- */
function equiposInsight(ins) {
  if (!ins) return '';

  if (!ins.suficiente) {
    return `
      <div class="mt-6 rounded-lg border border-hairline bg-surface2/30 p-4">
        <p class="text-[10px] uppercase tracking-widest text-muted font-display mb-1">📌 Patrón de las victorias</p>
        <p class="text-xs dato-sec leading-snug">
          ${escapeHtml(ins.motivo || ('Hacen falta al menos ' + SGADD_PERSONALIDAD.PJ_MINIMO_INSIGHT +
            ' partidos ganados y ' + SGADD_PERSONALIDAD.PJ_MINIMO_INSIGHT + ' perdidos para comparar. Van ' +
            ins.g.pj + '-' + ins.d.pj + '.'))}
        </p>
      </div>`;
  }

  /* TABLA CURADA: solo lo que realmente cambia, hasta 5 filas. Las estables
     no van a la tabla — van a una línea de texto abajo. Mezclarlas hacía que
     lo importante se perdiera entre ruido. */
  const relevantes = ins.cambian.slice(0, 5);
  const filas = relevantes.map(f => {
    const flecha = f.aFavor ? '▲' : '▼';
    const color = f.aFavor ? 'text-green-400' : 'text-red-400';
    const barra = Math.min(100, (f.magnitud / (relevantes[0].magnitud || 1)) * 100);
    return `
      <tr class="border-b border-hairline/40 last:border-0">
        <td class="py-2 pr-3 text-xs text-white font-medium">${escapeHtml(f.label)}</td>
        <td class="py-2 pr-3 font-mono text-xs text-white">${escapeHtml(SGADD.formatear('eFG%', f.victoria))}</td>
        <td class="py-2 pr-3 font-mono text-xs dato-sec">${escapeHtml(SGADD.formatear('eFG%', f.derrota))}</td>
        <td class="py-2">
          <div class="flex items-center gap-2 justify-center">
            <div class="h-1.5 w-16 rounded-full bg-surface2 overflow-hidden">
              <div class="h-full rounded-full ${f.aFavor ? 'bg-green-400' : 'bg-red-400'}"
                   style="width:${barra.toFixed(0)}%"></div>
            </div>
            <span class="font-mono text-xs ${color} font-medium">${flecha} ${escapeHtml(SGADD.formatear('eFG%', f.magnitud))}</span>
          </div>
        </td>
      </tr>`;
  }).join('');

  const estables = ins.estables.slice(0, 4).map(f => f.label).join(', ');
  const notaEstables = estables
    ? `<p class="text-[11px] dato-sec mt-3 leading-snug">
         Se mantienen constantes gane o pierda: <span class="text-white">${escapeHtml(estables)}</span>.
         Eso también informa: el problema de las derrotas no pasa por ahí.
       </p>` : '';

  /* RECOMENDACIÓN: las dos lecturas opuestas del mismo perfil. */
  const rec = ins.recomendacion;
  const bloqueRec = !rec ? '' : `
    <div class="mt-5 pt-4 border-t border-hairline">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-3">💡 Recomendación estratégica</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="rounded-lg border border-green-400/40 bg-green-400/5 p-3
                    hover:border-green-400 hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider text-green-400 font-display mb-1.5">Para explotarle</p>
          ${rec.explotar.map(t => `<p class="text-xs text-white leading-relaxed mb-1.5 last:mb-0">${escapeHtml(t)}</p>`).join('')}
        </div>
        <div class="rounded-lg border border-red-400/40 bg-red-400/5 p-3
                    hover:border-red-400 hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider text-red-400 font-display mb-1.5">Para anularle</p>
          ${rec.anular.map(t => `<p class="text-xs text-white leading-relaxed mb-1.5 last:mb-0">${escapeHtml(t)}</p>`).join('')}
        </div>
      </div>
    </div>`;

  return `
    <div class="mt-6 rounded-lg border border-accent/40 bg-accent/5 p-4 sm:p-5
                hover:border-accent hover:shadow-lg transition-all duration-200">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-3">
        📌 Insight clave · el patrón de las victorias
      </p>

      <div class="space-y-2 mb-5 max-w-4xl">
        ${ins.texto.map((t, i) => `
          <p class="${i === 0 ? 'text-base text-white font-medium' : 'text-sm text-slate-100'} leading-relaxed">
            ${escapeHtml(t)}
          </p>`).join('')}
      </div>

      <div class="scrollbox">
        <table class="w-full">
          <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
            <th class="pb-2 pr-3">Lo que cambia</th>
            <th class="pb-2 pr-3">Ganando (${ins.g.pj})</th>
            <th class="pb-2 pr-3">Perdiendo (${ins.d.pj})</th>
            <th class="pb-2">Impacto</th>
          </tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>
      ${notaEstables}
      ${bloqueRec}
    </div>`;
}

/* ---------- Tabs ---------- */

function equiposTab(idx, e, id) {
  switch (id) {
    case 'resumen':   return typeof SGADD_RESUMENUI !== 'undefined' ? SGADD_RESUMENUI.html(idx, e) : '';
    case 'general':   return equiposTabGeneral(idx, e);
    case 'diagnostico': return equiposConclusiones(idx, e);
    case 'ofensiva':  return equiposTabOfensiva(idx, e);
    case 'defensiva': return equiposTabDefensiva(idx, e);
    case '4factores': return equiposTab4F(idx, e);
    case 'personalidad': return equiposTabPersonalidad(idx, e);
    case 'condicion': return equiposTabCondicion(idx, e);
    case 'plantel':   return equiposTabPlantel(idx, e);
    case 'partidos':  return equiposTabPartidos(idx, e);
    case 'pbp':
    case 'pbp-tiro':
      if (!equiposConCapa()) {
        if (id === 'pbp') return equiposTabPlantel(idx, e);
        return typeof SGADD_BOXUI !== 'undefined' ? SGADD_BOXUI.tiroEquipo(idx, e) : '';
      }
      return id === 'pbp' ? SGADD_PBP.espacio(e.nombre, 'equipo')
        : SGADD_PBP.espacio(e.nombre, 'equipo', null, 'mapa', equiposIdentidadReloj(idx, e));
    default:          return '';
  }
}

/**
 * La línea de tiempo del equipo en una fase de ELIMINACIÓN (v335): sus
 * partidos de la Regular van antes que los de la fase abierta, así la
 * evolución no arranca en blanco con dos puntos. Es una serie de partidos,
 * no un promedio: las métricas de liga siguen separadas por fase. Fuera de
 * una eliminatoria devuelve `e.partidos` tal cual.
 */
function equiposHistoria(e) {
  const propios = e.partidos || [];
  const reg = (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxRegular) ? SGADD_APP.idxRegular() : null;
  const er = reg && reg.get ? reg.get(e.clave) : null;
  if (!er || !er.partidos) return { partidos: propios, previos: 0, fase: null };
  const ids = new Set(propios.map(p => p.__id).filter(Boolean));
  const antes = er.partidos.filter(p => !p.__id || !ids.has(p.__id));
  return { partidos: antes.concat(propios), previos: antes.length, fase: (SGADD_APP.etiquetaRegular && SGADD_APP.etiquetaRegular()) || 'Regular' };
}

function equiposTabGeneral(idx, e) {
  const u5 = e.ultimos5 || {};
  const dif = (u5.ptsFavor || 0) - (u5.ptsContra || 0);
  const kpis = equiposFichas(idx, e, ['AST-PP', 'PePP%', 'RO%', 'PACE']);

  const log = (e.partidos || []).slice(-5).map(p => {
    const gano = SGADD.texto(p['RESULTADO']).toUpperCase() === 'GANADO';
    return `<tr class="border-b border-hairline/40 last:border-0 cursor-pointer hover:bg-surface2 transition-all duration-200"
                onclick="equiposVerPartido('${SGADD_UI.escJs(p.__id || '')}')"
                ${SGADD_UI.atributosFila('Ver el detalle del partido contra ' + equiposRival(p, e))}>
      <td class="py-1.5 pr-3 text-xs truncate max-w-[220px]">${escapeHtml(equiposRival(p, e))}</td>
      <td class="py-1.5 pr-3 text-xs text-muted">${escapeHtml(SGADD.texto(p['CONDICION']))}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${SGADD.num(p['PTS'])}-${SGADD.num(p['PTSopp'])}</td>
      <td class="py-1.5 text-xs font-semibold ${gano ? 'text-green-400' : 'text-red-400'}">${gano ? 'G' : 'P'}</td>
    </tr>`;
  }).join('');

  const clavesRank = ['RO%', 'PLAYS', 'PP Opp%', 'PePP%', 'PT3%', 'eFG%', 'PPP', 'T2%', 'T1%'];
  const filasRank = clavesRank.map(k => {
    const r = idx.leer(e.clave, k);
    if (!r) return null;
    r.rk = idx.ranking(e.clave, k);
    return r;
  }).filter(Boolean).sort((a, b) => (b.percentil || 0) - (a.percentil || 0));

  // Fecha + rival + condición (L/V) en el tooltip: "14/10/2025 - vs X (L)".
  const hist = equiposHistoria(e);
  const etiquetas = hist.partidos.map(p => equiposEtiquetaEvolucion(p, e));

  return `
    <div class="mb-5" data-subcard="equipo.general.kpis">${kpis}</div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6" data-subcard-de="equipo.general.ranking equipo.general.evolucion">
      <div data-subcard="equipo.general.ranking">${equiposPanel(e.nombre + ' vs liga · métricas clave',
        SGADD_CHARTS.barrasRanking(filasRank),
        SGADD_CHARTS.narrarAtaque(idx, e))}</div>
      <div data-subcard="equipo.general.evolucion">${equiposPanel('Evolución · puntos a favor y en contra',
        SGADD_CHARTS.evolucion('chEvolucion', hist.partidos, { etiquetas: etiquetas }),
        SGADD_CHARTS.nota(hist.previos ? hist.previos + ' partido(s) de ' + hist.fase + ' + ' + (hist.partidos.length - hist.previos) + ' de esta fase, en orden cronológico.' : e.sinFecha ? e.sinFecha + ' partido(s) sin fecha cargada van al final.' : 'Orden cronológico.'))}</div>
    </div>

    <div class="mb-6" data-subcard="equipo.general.termometro">${(() => { const t = equiposFormaTermometro(idx, e); return equiposPanel('Evolución de forma · rendimiento vs. pronóstico', t.html, '', t.ayuda); })()}</div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-subcard-de="equipo.general.ultimos5 equipo.general.distribucion">
      <div data-subcard="equipo.general.ultimos5">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Últimos 5</h5>
        <table class="w-full text-left"><tbody>${log || '<tr><td class="text-xs text-muted py-2">Sin partidos.</td></tr>'}</tbody></table>
        <p class="text-[11px] text-muted mt-2 font-mono">
          ${u5.ganados || 0}-${u5.perdidos || 0} · diferencial ${dif > 0 ? '+' : ''}${dif}
        </p>
      </div>
      <div data-subcard="equipo.general.distribucion">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'distribucion-plays'))}</div>
    </div>`;
}

function equiposTabOfensiva(idx, e) {
  const cards = equiposFichas(idx, e, ['PPP', 'TS%', 'PT3%', 'TC%']);

  const lanz = equiposSerie(idx, e, ['T2I', 'T3I', 'T1I', 'T2C', 'T3C', 'T1C']);
  const ppt = equiposSerie(idx, e, ['PPT2', 'PPT3', 'PPT1']);

  // Errados = intentados - convertidos. Guardado: si falta una columna,
  // leer() devuelve null y no queremos que reviente el tab entero.
  const val = (k, campo) => { const r = idx.leer(e.clave, k); const v = r ? r[campo] : null; return (typeof v === 'number' && isFinite(v)) ? v : 0; };
  const conv  = ['T2C', 'T3C', 'T1C'].map(k => val(k, 'valor'));
  const convL = ['T2C', 'T3C', 'T1C'].map(k => val(k, 'tipo'));
  const errEq = ['T2I', 'T3I', 'T1I'].map((k, i) => Math.max(0, val(k, 'valor') - conv[i]));
  const errL  = ['T2I', 'T3I', 'T1I'].map((k, i) => Math.max(0, val(k, 'tipo') - convL[i]));

  return `
    <div class="mb-5" data-subcard="equipo.ofensiva.kpis">${cards}</div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6" data-subcard-de="equipo.ofensiva.lanzamientos equipo.ofensiva.ppt">
      <div data-subcard="equipo.ofensiva.lanzamientos">${equiposPanel('Distribución de lanzamientos · ' + e.nombre + ' vs liga',
        SGADD_CHARTS.barrasComparadas('chLanz', ['T2 int.', 'T3 int.', 'T1 int.', 'T2 conv.', 'T3 conv.', 'T1 conv.'],
          lanz.eq, lanz.lg, { nombreEquipo: e.nombre })
          + SGADD_UI.deltasRegular(['T2 int.', 'T3 int.', 'T1 int.', 'T2 conv.', 'T3 conv.', 'T1 conv.'], lanz.lecturas),
        SGADD_CHARTS.nota('Promedios por partido. Muestra de dónde salen los tiros, no si entran.'))}</div>
      <div data-subcard="equipo.ofensiva.ppt">${equiposPanel('Efectividad por zona · PPP convertido',
        SGADD_CHARTS.barrasComparadas('chPPT', ['PPT2 (dobles)', 'PPT3 (triples)', 'PPT1 (libres)'],
          ppt.eq, ppt.lg, { nombreEquipo: e.nombre })
          + SGADD_UI.deltasRegular(['PPT2', 'PPT3', 'PPT1'], ppt.lecturas),
        SGADD_CHARTS.narrarPPT(idx, e))}</div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6" data-subcard-de="equipo.ofensiva.convertidos-equipo equipo.ofensiva.convertidos-liga">
      <div data-subcard="equipo.ofensiva.convertidos-equipo">${equiposPanel(e.nombre + ' · convertidos vs errados',
        SGADD_CHARTS.convertidosErrados('chCE1', conv, errEq))}</div>
      <div data-subcard="equipo.ofensiva.convertidos-liga">${equiposPanel('Liga (equipo tipo) · convertidos vs errados',
        SGADD_CHARTS.convertidosErrados('chCE2', convL, errL, { gris: true }))}</div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-subcard-de="equipo.ofensiva.tablas-eficiencia equipo.ofensiva.tablas-tiro">
      <div data-subcard="equipo.ofensiva.tablas-eficiencia">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'eficiencia'))}</div>
      <div data-subcard="equipo.ofensiva.tablas-tiro">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'tiro'))}</div>
    </div>`;
}

function equiposTabVistas(idx, e, vistas, kpis) {
  const cards = (kpis && kpis.length) ? equiposFichas(idx, e, kpis) : '';
  const tablas = vistas.map(v => SGADD_UI.metricTable(idx.leerVista(e.clave, v))).join('');
  return `
    ${cards ? `<div class="mb-5">${cards}</div>` : ''}
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">${tablas}</div>`;
}

function equiposTabDefensiva(idx, e) {
  const cards = equiposFichas(idx, e, ['RTNG DEF', 'PTSopp', 'RD%', 'PR']);
  const perd = equiposSerie(idx, e, ['PePP%', 'PP Opp%']);
  const reb = equiposSerie(idx, e, ['RO', 'RD', 'RT']);

  return `
    <div class="mb-5" data-subcard="equipo.defensiva.kpis">${cards}</div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6" data-subcard-de="equipo.defensiva.perdidas equipo.defensiva.rebotes">
      <div data-subcard="equipo.defensiva.perdidas">${equiposPanel('Pérdidas de balón · propias vs provocadas',
        SGADD_CHARTS.barrasComparadas('chPerd', ['PP% propias (menos=mejor)', 'PP Opp% provocadas (más=mejor)'],
          perd.eq, perd.lg, { horizontal: true, nombreEquipo: e.nombre, formato: 'PePP%' })
          + SGADD_UI.deltasRegular(['PP% propias', 'PP Opp% provocadas'], perd.lecturas),
        SGADD_CHARTS.narrarPerdidas(idx, e))}</div>
      <div data-subcard="equipo.defensiva.rebotes">${equiposPanel('Rebotes · ' + e.nombre + ' vs liga',
        SGADD_CHARTS.barrasComparadas('chReb', ['RO', 'RD', 'RT'], reb.eq, reb.lg, { nombreEquipo: e.nombre })
          + SGADD_UI.deltasRegular(['RO', 'RD', 'RT'], reb.lecturas),
        SGADD_CHARTS.narrarRebote(idx, e))}</div>
    </div>

    <div data-subcard-de="equipo.defensiva.tablas-factores equipo.defensiva.tablas-rebote">
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div data-subcard="equipo.defensiva.tablas-factores">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'factores-def'))}</div>
      <div data-subcard="equipo.defensiva.tablas-rebote">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'rebote'))}</div>
    </div>
    <details class="rend-detalle mt-4"><summary>Lectura detallada</summary><ul>
      <li>Los factores del rival se calculan sumando su box score en cada partido, no promediando porcentajes: son comparables uno a uno con los tuyos.</li>
    </ul></details>
    </div>`;
}

/* La capa fantasma de los radares: el mismo equipo medido contra la liga
   en su REGULAR, dibujado punteado debajo de la fase actual. Solo existe
   en una fase de eliminación con Regular en el libro; si el equipo no jugó
   la Regular, no hay capa (null). `armar(idxRegular, eRegular)` devuelve
   los datos del radar. */
function equiposCapaRegular(e, armar) {
  if (typeof SGADD_APP === 'undefined' || typeof SGADD_APP.idxRegular !== 'function') return null;
  const ridx = SGADD_APP.idxRegular();
  const er = ridx && ridx.get ? ridx.get(e.clave) : null;
  if (!er) return null;
  try {
    const data = armar(ridx, er);
    return data ? { label: 'Regular (baseline)', data: data, fantasma: true,
      color: SGADD_CHARTS.COL.tinta, relleno: 'transparent' } : null;
  } catch (err) { return null; }
}

function equiposTab4F(idx, e) {
  /* El radar necesita una escala común: usamos el percentil, que ya viene
     0-100 y con la dirección resuelta (en métricas invertidas, más lejos del
     centro sigue siendo mejor). */
  const of = ['eFG%', 'PePP%', 'RTL%', 'RO%'];
  const df = ['eFG Opp%', 'PP Opp%', 'RTL Opp%', 'RO Opp%'];
  const pct = ks => ks.map(k => { const r = idx.leer(e.clave, k); return r && r.percentil !== null ? r.percentil : 50; });
  const lbl = ks => ks.map(k => SGADD.metrica(k).label);
  const fantasmaDe = ks => equiposCapaRegular(e, (ri, er) => ks.map(k => {
    const r = ri.leer(er.clave, k); return r && r.percentil !== null ? r.percentil : 50; }));
  const conFantasma = (serie, ks) => { const f = fantasmaDe(ks); return f ? serie.concat([f]) : serie; };

  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6" data-subcard-de="equipo.4factores.radar-of equipo.4factores.radar-def">
      <div data-subcard="equipo.4factores.radar-of">${equiposPanel('Perfil ofensivo · percentiles',
        SGADD_CHARTS.radar('chRadarOf', lbl(of), conFantasma([
          { label: e.nombre, data: pct(of) },
          { label: 'Mediana de la liga', data: of.map(() => 50), color: SGADD_CHARTS.COL.liga, relleno: 'transparent' },
        ], of)),
        SGADD_CHARTS.nota('El círculo del 50 es la mediana. Cuanto más lejos del centro, mejor — también en las métricas donde menos es mejor.'))}</div>
      <div data-subcard="equipo.4factores.radar-def">${equiposPanel('Perfil defensivo · percentiles',
        SGADD_CHARTS.radar('chRadarDef', lbl(df), conFantasma([
          { label: e.nombre, data: pct(df), color: SGADD_CHARTS.COL.acento, relleno: SGADD_CHARTS.COL.acentoSuave },
          { label: 'Mediana de la liga', data: df.map(() => 50), color: SGADD_CHARTS.COL.liga, relleno: 'transparent' },
        ], df)))}</div>
    </div>
    <div data-subcard-de="equipo.4factores.tablas-of equipo.4factores.tablas-def">
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-hoja>
      <div data-subcard="equipo.4factores.tablas-of">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'factores-of'))}</div>
      <div data-subcard="equipo.4factores.tablas-def">${SGADD_UI.metricTable(idx.leerVista(e.clave, 'factores-def'))}</div>
    </div>
    <p class="text-[11px] text-muted mt-4 leading-snug">
      Los ocho salen de la misma fuente y con el mismo método: ratio sobre los totales de la temporada.
      La flecha ↓ marca las métricas donde menos es mejor.
    </p>
    </div>`;
}

/* El radar de este tab va con el ancho ACOTADO (`max-w-3xl`), aunque el
   bloque tenga la fila entera para él.

   Chart.js dibuja el canvas al ancho de su contenedor, y el radar sale del
   lado MÁS CORTO. Con el contenedor a 1498px y 265 de alto, al escalarlo
   para imprimir —manteniendo aspecto— el radar quedaba de 110px, contra los
   164 de "Perfil ofensivo/defensivo", que van en media columna. O sea:
   cuanto MÁS ANCHO el contenedor, más chico sale el radar. Agrandar la caja
   en el CSS de impresión no alcanzaba; hay que igualar el contenedor.

   OJO al comentar acá adentro: el cuerpo de esta función es un template
   literal, así que un backtick en un comentario HTML lo cierra y rompe el
   módulo entero. Por eso esta explicación vive afuera. */
function equiposTabCondicion(idx, e) {
  const filas = ['eFG%', 'PePP%', 'RTL%', 'RO%', 'eFG Opp%', 'PP Opp%', 'RTL Opp%', 'RO Opp%'].map(k => {
    const l = e.split.LOCAL.factores[k], v = e.split.VISITANTE.factores[k];
    const dif = (l !== null && v !== null) ? l - v : null;
    const m = SGADD.metrica(k);
    const mejorLocal = dif === null ? null : (m.invertida ? dif < 0 : dif > 0);
    return `<tr class="border-b border-hairline/40 last:border-0">
      <td class="py-1.5 pr-3 text-xs">${escapeHtml(m.label)}${m.invertida ? ' <span class="text-muted">↓</span>' : ''}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-ink">${escapeHtml(SGADD.formatear(k, l))}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-ink">${escapeHtml(SGADD.formatear(k, v))}</td>
      <td class="py-1.5 font-mono text-xs ${dif === null ? 'text-muted' : mejorLocal ? 'text-green-400' : 'text-red-400'}">
        ${dif === null ? '—' : (dif > 0 ? '+' : '') + SGADD.formatear(k, dif)}
      </td>
    </tr>`;
  }).join('');

  /* EL RÉCORD DE LOCAL Y DE VISITANTE, igual que las columnas PG L / PP L
     de la tabla: con los partidos sin estadísticas. Los factores de abajo
     NO los llevan, porque no tienen box score. */
  const cond = (typeof clasifFilaDe === 'function' && typeof SGADD_CLASIF !== 'undefined')
    ? SGADD_CLASIF.condicionConManuales(e.split, clasifFilaDe(idx, e.clave)) : e.split;
  const cab = (t, s2) => `<div class="bg-surface2/50 rounded-lg p-3">
      <p class="text-[10px] uppercase tracking-wider text-muted font-display">${t}</p>
      <p class="font-display text-2xl text-ink leading-tight">${s2.ganados}-${s2.perdidos}</p>
      <p class="text-[11px] text-muted font-mono">${s2.pj} PJ · ${s2.ptsFavor}-${s2.ptsContra}${s2.manuales
        ? ` · <span class="badge-manual" title="Sin estadísticas: cuentan en el récord, no en los factores">⚠ ${s2.manuales}</span>` : ''}</p>
    </div>`;

  /* Radar Local vs Visitante. Las métricas van escaladas a una base común
     (×100 los porcentajes) para que compartan un mismo eje. */
  const ejesRadar = ['eFG%', 'RTL%', 'RO%', 'PePP%', 'PP Opp%', 'eFG Opp%'];
  const escala = (obj) => ejesRadar.map(k => {
    const v = obj.factores[k];
    if (v === null || v === undefined) return 0;
    const inv = SGADD.metrica(k).invertida;
    // En invertidas mostramos el complemento: más lejos del centro = mejor.
    return Math.round((inv ? (1 - v) : v) * 100);
  });

  return `
    <div class="grid grid-cols-2 gap-3 mb-5" data-subcard="equipo.condicion.record">
      ${cab('De local', cond.LOCAL)}
      ${cab('De visitante', cond.VISITANTE)}
    </div>

    <div class="mb-6 max-w-3xl" data-subcard="equipo.condicion.radar">
      ${equiposPanel('Local vs visitante · comparación por condición',
        SGADD_CHARTS.radar('chRadarCond', ejesRadar.map(k => SGADD.metrica(k).label + (SGADD.metrica(k).invertida ? ' (inv.)' : '')), [
          { label: 'Local', data: escala(e.split.LOCAL) },
          { label: 'Visitante', data: escala(e.split.VISITANTE), color: SGADD_CHARTS.COL.acento, relleno: SGADD_CHARTS.COL.acentoSuave },
        ]),
        SGADD_CHARTS.narrarCondicion(e))}
    </div>
    <div data-subcard="equipo.condicion.tabla">
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-1 pr-3">Factor</th><th class="pb-1 pr-3">Local</th>
        <th class="pb-1 pr-3">Visitante</th><th class="pb-1">Dif</th>
      </tr></thead><tbody>${filas}</tbody></table></div>
    <p class="text-[11px] text-muted mt-3 leading-snug">
      La columna Dif está pintada desde la mirada de local: verde significa que juegan mejor en casa.
    </p>
    </div>

    <div class="mt-6" data-subcard-de="equipo.condicion.desvio-condicion equipo.condicion.desvio-calendario">${equiposPanel('Desvío contra lo proyectado · local y visitante',
      equiposFormaCondicion(idx, e))}</div>`;
}

/* =====================================================================
   SINCRONIZACIÓN BIDIRECCIONAL · scatter ↔ tabla de plantel

   Un único punto de entrada para las dos direcciones, y ese es el punto:
   con dos handlers separados (uno que pinta la fila, otro que agranda el
   nodo) el hover sobre el gráfico dispara el de la tabla, que vuelve a
   disparar el del gráfico, y se entra en un bucle de repintado.

   `origen` corta ese bucle: cuando el aviso viene del gráfico NO se le
   vuelve a hablar al gráfico, y viceversa.
   ===================================================================== */
let equiposJugDestacado = null;

function equiposDestacarJugador(clave, origen) {
  const val = clave || null;
  if (val === equiposJugDestacado) return;   // sin cambio, sin trabajo
  equiposJugDestacado = val;

  /* --- Tabla --- */
  const filas = document.querySelectorAll('#plantelTabla tr[data-jug]');
  filas.forEach(tr => {
    tr.classList.toggle('fila-destacada', !!val && tr.getAttribute('data-jug') === val);
  });

  /* --- Gráfico: solo si el aviso NO vino de él --- */
  if (origen === 'grafico') return;
  const cv = document.getElementById('chUsoTs');
  if (!cv || typeof Chart === 'undefined') return;
  const ch = Chart.getChart(cv);
  if (!ch) return;
  const datos = ch.data.datasets[0].data;
  const i = val ? datos.findIndex(d => d.clave === val) : -1;
  if (i === -1) {
    ch.setActiveElements([]);
    if (ch.tooltip) ch.tooltip.setActiveElements([], { x: 0, y: 0 });
  } else {
    ch.setActiveElements([{ datasetIndex: 0, index: i }]);
    /* El tooltip también, si no el nodo crece pero no se sabe cuál es. */
    if (ch.tooltip) ch.tooltip.setActiveElements([{ datasetIndex: 0, index: i }], { x: 0, y: 0 });
  }
  ch.update('none');   // sin animación: el hover tiene que sentirse inmediato
}

/* =====================================================================
   PROMEDIOS o TOTALES · el mismo plantel, dos preguntas

   "¿Cuánto rinde por noche?" y "¿cuánto lleva aportado?" son preguntas
   distintas y el DT necesita las dos: la primera compara jugadores entre
   sí, la segunda mide la carga real de la temporada.

   Solo cambian las CUENTAS. Las tasas —`eFG%`, `TS%`, `USG%`, `AST-PP`—
   no se acumulan: el eFG% de la temporada no es la suma de los eFG% de
   cada noche, es el mismo número. Por eso `ACUMULADO J` trae 32 columnas
   contra las 53 de `PROMEDIOS J`, y las 21 que faltan son exactamente
   esas. Al pasar a totales, la columna que no tiene acumulado muestra su
   valor de siempre y se marca en el encabezado.
   ===================================================================== */

/** Columnas que SÍ cambian entre promedio y total. El resto es una tasa. */
const PLANTEL_ACUMULABLES = ['MIN', 'PTS', 'PLAYS', 'PJ', 'RT', 'RD', 'RO',
  'AST', 'PR', 'PP', 'TC', 'TR', 'FC', 'FR', 'VAL',
  'T2C', 'T2I', 'T3C', 'T3I', 'T1C', 'T1I', 'TCC', 'TCI'];

/**
 * El valor de una columna según el modo elegido.
 *
 * En `total` se lee de `__acum` —que el índice cuelga de cada jugador— y
 * solo para las columnas acumulables. Sin acumulado cargado, se cae al
 * promedio en vez de mostrar un hueco: la fila sigue siendo legible y el
 * encabezado ya avisa de qué se está hablando.
 */
function plantelValor(j, col, modo) {
  if (modo !== 'total') return j[col];
  if (PLANTEL_ACUMULABLES.indexOf(col) === -1) return j[col];
  return (j.__acum && j.__acum[col] !== undefined) ? j.__acum[col] : j[col];
}

/**
 * El texto ya formateado de una celda del plantel.
 *
 * En totales las cuentas van ENTERAS: `MIN` deja de ser 22,4 por noche y
 * pasa a 246 de temporada, donde el decimal es ruido. Las tasas conservan
 * su formato de siempre, que es el que las hace comparables.
 */
function plantelTexto(j, col, modo) {
  const v = plantelValor(j, col, modo);
  const acumulable = PLANTEL_ACUMULABLES.indexOf(col) >= 0;
  if (modo === 'total' && acumulable && typeof v === 'number') return String(Math.round(v));
  /* El +/- promedio va SIEMPRE con un decimal: «+4» al lado de «+3,2» se lee
     como dos cosas distintas. */
  if (col === '+/-' && modo !== 'total' && typeof v === 'number' && isFinite(v)) {
    /* Se redondea ANTES del signo: un +0,04 no es «+0,0» ni un −0,04 «−0,0». */
    const r = Number(v.toFixed(1)) || 0;
    return (r > 0 ? '+' : '') + r.toFixed(1).replace('.', ',');
  }
  return SGADD.formatear(col, v);
}

function equiposCambiarModoPlantel(modo) {
  EQUIPOS.modoPlantel = (modo === 'total') ? 'total' : 'promedio';
  equiposPintar();
}

function equiposTabPlantel(idx, e) {
  /* El MISMO corte que el scatter (`SGADD_CHARTS.MIN_SCATTER`), no uno
     propio. La tabla y el gráfico son dos vistas del mismo conjunto y la
     sincronización cruzada los ata: con cortes distintos, la mitad de las
     filas apuntaba a un nodo que no existe y el hover no hacía nada.
     Se lee la constante en vez de repetir el 10, que es la única forma de
     que no se separen la próxima vez que alguien la mueva. */
  const pisoMin = (typeof SGADD_CHARTS !== 'undefined' && typeof SGADD_CHARTS.MIN_SCATTER === 'number')
    ? SGADD_CHARTS.MIN_SCATTER : 10;
  /* La tabla muestra el PLANTEL COMPLETO: es la lista del equipo y esconder
     a la mitad no la vuelve más clara, la vuelve incompleta. Lo que sí
     cambia es la jerarquía visual — los que están en el gráfico van en
     blanco y el resto atenuado. */
  const jug = (idx.liga.jugadoresPorEquipo.get(e.clave) || e.jugadores || [])
    .slice().sort((a, b) => (b['MIN'] || 0) - (a['MIN'] || 0));
  const enGrafico = (j) => typeof j['MIN'] === 'number' && j['MIN'] >= pisoMin;
  const fueraDelGrafico = jug.filter(j => !enGrafico(j)).length;
  const cols = ['MIN', 'PTS', 'USG%', 'TS%', 'eFG%', 'AST-PP', 'VAL', '+/-'];
  const modo = (EQUIPOS.modoPlantel === 'total') ? 'total' : 'promedio';
  /* El toggle se ofrece solo si el acumulado cubre al plantel de verdad.

     Con `some()` alcanzaba UN jugador para mostrarlo, y medido en el libro
     de Jujuy `ACUMULADO J` trae 17 filas para 260 jugadores —otra derivada
     a medio calcular, el mismo patrón que el U21— así que el botón habría
     aparecido para dejar 244 filas cayendo al promedio en silencio. Un
     control que promete cambiar la vista y no la cambia es peor que no
     tenerlo; el Diagnóstico lo denuncia por separado. */
  const conAcum = jug.filter(j => !!j.__acum).length;
  const hayAcum = jug.length > 0 && conAcum >= Math.ceil(jug.length * 0.8);

  /* LOS PUNTOS 1 A 3 (jugadores para tocar, panel y minutos partido a
     partido) salen de la planilla; sin ella la pestaña queda como siempre. */
  const fila = typeof clasifFilaDe === 'function' ? clasifFilaDe(idx, e.clave) : null;
  const vivo = typeof SGADD_BOXUI !== 'undefined'
    ? SGADD_BOXUI.plantelEquipo(idx, e, { pj: fila && fila.pj, capa: equiposConCapa() }) : '';
  const enHoja = typeof SGADD_BOXUI !== 'undefined' && SGADD_BOXUI.enPapel();
  const elegidos = (vivo && !enHoja) ? SGADD_BOXUI.elegidos() : [];
  equiposJugDestacado = null;

  const filas = jug.map(j => {
    /* Dos preguntas distintas, dos marcas distintas:
         · `enGrafico` (MIN ≥ 10) decide el PESO VISUAL, porque es el que
           empareja la fila con un nodo del scatter;
         · `__califica` (MIN ≥ umbral de liga) decide si tiene percentil,
           y eso se dice con una nota al costado, no atenuando la fila.
       Antes las dos se resolvían con `__califica` y quedaban atenuados
       jugadores que sí están en el gráfico — el DT los veía grises en la
       tabla y en blanco en el nodo. */
    const cal = enGrafico(j);
    const sinPercentil = !j.__califica;
    /* El estado sale del buzón, no de la planilla. Sin el módulo cargado
       todos son ACTIVO y la fila se pinta igual que siempre. */
    const est = (typeof SGADD_BUZON !== 'undefined') ? SGADD_BUZON.estadoDe(j['NOMBRES'], j['EQUIPO']) : null;
    const badgeEstado = (est && est.id !== 'ACTIVO')
      ? `<span class="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full border ${est.borde} ${est.color} whitespace-nowrap"
              title="${escapeAttr(est.descripcion + (est.origen === 'usuario' ? ' · confirmado a mano' : ''))}">${est.emoji} ${escapeHtml(est.label)}</span>`
      : '';
    /* `data-jug` es el ancla de la sincronización con el scatter: el mismo
       string que lleva cada punto del gráfico. */
    return `<tr data-jug="${escapeAttr(j.__clave || '')}"
      onmouseenter="equiposDestacarJugador('${SGADD_UI.escJs(j.__clave || '')}', 'tabla')"
      onmouseleave="equiposDestacarJugador(null, 'tabla')"
      class="fila-jug border-b border-hairline/40 last:border-0 ${cal ? '' : 'fila-flojo'}${elegidos.indexOf(j.__clave) !== -1 ? ' fila-elegida' : ''}">
      <td class="py-1.5 pr-3 text-xs whitespace-nowrap">
        <span class="fila-inicial" aria-hidden="true">${escapeHtml(
          (typeof SGADD_CHARTS !== 'undefined' ? SGADD_CHARTS.inicialesJugador(j['NOMBRES']) : ''))}</span>
        ${escapeHtml((typeof torneoPrefijoDorsal === 'function' ? torneoPrefijoDorsal(j['NOMBRES'], j['EQUIPO']) : '') + j['NOMBRES'])}${badgeEstado}
        ${typeof torneoBadgeTitular === 'function' && torneoBadgeTitular(j['NOMBRES'], j['EQUIPO'], true)
          ? '<span class="ml-1">' + torneoBadgeTitular(j['NOMBRES'], j['EQUIPO'], true) + '</span>' : ''}</td>
      ${cols.map(c => `<td class="py-1.5 pr-3 font-mono text-xs ${
        c === '+/-' ? SGADD_UI.claseMasMenos(plantelValor(j, c, modo)) : ''}">${
        escapeHtml(plantelTexto(j, c, modo))}</td>`).join('')}
      <td class="py-1.5 text-[10px] whitespace-nowrap">${
        !cal ? `<span class="text-muted" title="Por debajo de ${pisoMin} minutos: no entra al gráfico">fuera del gráfico</span>`
        : sinPercentil ? `<span class="text-yellow-400" title="No llega al umbral de calificación de la liga: se muestra sin percentil">sin percentil</span>`
        : ''}</td>
    </tr>`;
  }).join('');

  /* Plegada solo con los minutos arriba y en la pestaña: en el papel y en un
     widget de Resumen va abierta. */
  const plegable = !!vivo;
  const abierta = enHoja || EQUIPOS.tab !== 'plantel' || EQUIPOS.tablaPlantel;

  return `${vivo}
    <div class="mb-6" data-subcard="equipo.plantel.scatter">
      ${equiposPanel('Uso vs eficiencia · quién carga y quién rinde',
        /* Se le pasa el PLANTEL COMPLETO, no `jugadoresCalificados`: el
           gráfico filtra por su propio piso de 10 minutos.

           El umbral de calificación de la liga (~15,4 en La Plata) responde
           otra pregunta —si un PERCENTIL tiene sentido— y acá no se muestra
           ningún percentil, se muestran dos métricas crudas. Con el filtro
           viejo quedaban afuera los refuerzos de última fecha y los de
           rotación corta, que son justamente los que el DT quiere ubicar
           en el cuadrante. */
        SGADD_CHARTS.scatterUsoEficiencia('chUsoTs',
          (idx.liga.jugadoresPorEquipo.get(e.clave) || e.jugadores || []), idx.liga,
          (vivo && !enHoja) ? { elegidos: () => SGADD_BOXUI.elegidos(), alTocar: (c) => SGADD_BOXUI.elegir(c) } : null),
        SGADD_CHARTS.nota('Incluye a todo el que promedie 10 minutos o más, califique o no para percentiles.'))}
    </div>

    <div data-subcard="equipo.plantel.tabla">
    ${plegable ? `<details class="pl-tabla"${abierta ? ' open' : ''}${enHoja ? '' : ` ontoggle="if (EQUIPOS.tab === 'plantel') EQUIPOS.tablaPlantel = this.open"`}>
    <summary>Tabla completa · promedios y totales</summary>` : ''}
    ${hayAcum ? `
    <div class="flex items-center justify-between gap-3 mb-2 flex-wrap">
      <p class="text-[11px] uppercase tracking-wider text-muted font-display">Plantel</p>
      <div class="inline-flex rounded-md border border-hairline overflow-hidden" role="group"
           aria-label="Mostrar promedios por partido o totales de la temporada">
        ${[['promedio', 'Promedios', 'Por partido'], ['total', 'Totales', 'De toda la fase']]
          .map(([id, txt, ayuda]) => `
          <button type="button" onclick="equiposCambiarModoPlantel('${id}')"
            aria-pressed="${modo === id}" title="${ayuda}"
            class="px-3 py-1.5 text-[11px] font-semibold transition-colors duration-150
                   focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset
                   ${modo === id ? 'bg-surface2 text-ink' : 'text-muted hover:text-ink'}">${txt}</button>`).join('')}
      </div>
    </div>` : ''}
    <div class="scrollbox"><table id="plantelTabla" class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-1 pr-3">Jugador</th>
        ${cols.map(c => { const fija = modo === 'total' && PLANTEL_ACUMULABLES.indexOf(c) === -1;
          return `<th class="pb-1 pr-3 ${fija ? 'text-muted/70' : ''}"${
            fija ? ' title="Es una tasa: no se acumula, el valor es el mismo"' : ''
          }>${escapeHtml(c)}${fija ? ' <span aria-hidden="true">≡</span>' : ''}</th>`; }).join('')}
        <th class="pb-1"></th>
      </tr></thead><tbody>${filas}</tbody></table></div>
    <p class="text-[11px] text-muted mt-3 leading-snug">
      <b>El plantel completo</b>, ordenado por minutos. Los que van en blanco son los mismos
      ${jug.length - fueraDelGrafico} que están en el gráfico (<b>${pisoMin} minutos o más</b>):
      pasá el cursor por cualquiera de los dos y se destaca en el otro.
      ${fueraDelGrafico ? `Los ${fueraDelGrafico} atenuados juegan menos de ${pisoMin} minutos y no entran al
        gráfico: con esa muestra, un tiro convertido mueve el eFG% diez puntos.` : ''}
      Los marcados <span class="text-yellow-400">sin percentil</span> no llegan al umbral de
      calificación de la liga (MIN ≥ ${idx.liga.minJugador !== null ? idx.liga.minJugador.toFixed(2) : '—'}):
      sus datos se muestran igual, pero no entran en ningún ranking.
    </p>
    ${plegable ? '</details>' : ''}
    </div>`;
}

function equiposTabPartidos(idx, e) {
  // Si hay un partido abierto en la ruta, se muestra el detalle.
  if (EQUIPOS.partido && typeof equiposDetallePartido === 'function') {
    const det = equiposDetallePartido(idx, e, EQUIPOS.partido);
    if (det) return det;
  }

  const colsForma = equiposFormaColumnas(idx, e);
  const filas = (e.partidos || []).slice().reverse().map(p => {
    const gano = SGADD.texto(p['RESULTADO']).toUpperCase() === 'GANADO';
    return `<tr class="border-b border-hairline/40 last:border-0 cursor-pointer hover:bg-surface2 transition-all duration-200"
                onclick="equiposVerPartido('${SGADD_UI.escJs(p.__id || '')}')"
                title="Ver el detalle de este partido"
                ${SGADD_UI.atributosFila('Ver el detalle del partido contra ' + equiposRival(p, e))}>
      <td class="py-1.5 pr-3 text-xs dato-sec font-mono whitespace-nowrap">${escapeHtml(SGADD.formatearFecha(p.__fecha))}</td>
      <td class="py-1.5 pr-3 text-xs text-white truncate max-w-[200px]">${escapeHtml(equiposRival(p, e))}</td>
      <td class="py-1.5 pr-3 text-xs text-muted">${escapeHtml(SGADD.texto(p['CONDICION']))}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${SGADD.num(p['PTS'])}-${SGADD.num(p['PTSopp'])}</td>
      ${colsForma ? colsForma.celdas(p.__id) : ''}
      <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(SGADD.formatear('eFG%', p['eFG%']))}</td>
      <td class="py-1.5 text-xs font-semibold ${gano ? 'text-green-400' : 'text-red-400'}">${gano ? 'G' : 'P'}</td>
    </tr>`;
  }).join('');

  return `
    <div data-subcard="equipo.partidos.tabla">
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-1 pr-3">Fecha</th><th class="pb-1 pr-3">Rival</th><th class="pb-1 pr-3">Cond.</th>
        <th class="pb-1 pr-3">Result.</th>${colsForma ? `<th class="pb-1 pr-3" title="Lo que se esperaba antes del partido, desde el lado de este equipo">Proy.</th>
        <th class="pb-1 pr-3" title="Margen real, con signo">Real</th><th class="pb-1 pr-3" title="Real − proyectado: verde, rindió por encima de lo esperado">Desvío</th>` : ''}<th class="pb-1 pr-3">eFG%</th><th class="pb-1"></th>
      </tr></thead><tbody>${filas}</tbody></table></div>
    <p class="text-[11px] text-muted mt-3">
      Clic en cualquier fila para ver el detalle del partido.${colsForma ? ' Proy./Real/Desvío: el margen que proyectaba el modelo con lo jugado hasta la jornada anterior (⚑: desvío grande o una nota para leerlo con cuidado).' : ''}
      Orden cronológico.${e.sinFecha ? ' <span class="text-yellow-400">' + e.sinFecha + ' partido(s) sin fecha cargada</span>, van al final.' : ''}
    </p></div>`;
}

/** Saca el nombre del rival del string "A vs B". */
function equiposRival(p, e) {
  const partido = SGADD.texto(p['PARTIDO']);
  const partes = partido.split(/\s+vs\s+/i);
  if (partes.length !== 2) return partido;
  const mio = SGADD.claveEquipo(e.nombre);
  const otro = SGADD.claveEquipo(partes[0]) === mio ? partes[1] : partes[0];
  return SGADD.limpiarNombre(otro);
}

/** "L" / "V" / "?" — la condición corta que va en badges y tooltips. */
function equiposCondicionCorta(p) {
  const cond = SGADD.texto(p['CONDICION']).toUpperCase();
  return cond === 'LOCAL' ? 'L' : cond === 'VISITANTE' ? 'V' : '?';
}

/** "14/10/2025 - vs RECONQUISTA (L)" — para el tooltip del gráfico de
    evolución: fecha, rival y condición en una sola línea. */
function equiposEtiquetaEvolucion(p, e) {
  return SGADD.formatearFecha(p.__fecha) + ' - vs ' + equiposRival(p, e) + ' (' + equiposCondicionCorta(p) + ')';
}


/* ---------------------------------------------------------------------
   TAB PERSONALIDAD

   Todo en percentiles contra la propia liga: el mismo código sirve para
   La Plata y para Liga Argentina sin tocar nada.
   --------------------------------------------------------------------- */
function equiposTabPersonalidad(idx, e) {
  if (typeof SGADD_PERSONALIDAD === 'undefined') return '';
  const p = SGADD_PERSONALIDAD.perfil(idx, e);

  /* --- Titular --- */
  const neto = p.arquetipo.neto;
  const cabecera = `
    <div class="rounded-lg border border-accent/40 bg-accent/5 p-4 mb-5" data-subcard="equipo.personalidad.identidad">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-1">Identidad de juego</p>
      <h4 class="font-display text-xl sm:text-2xl uppercase tracking-wide text-ink leading-tight">
        ${escapeHtml(p.arquetipo.titulo)}
      </h4>
      <p class="text-xs text-muted mt-2 leading-snug max-w-3xl">${escapeHtml(p.arquetipo.frase)}</p>
      ${neto && neto.valor !== null ? `<p class="text-[11px] text-muted mt-2 font-mono">
        Rating neto ${escapeHtml(neto.formateado)} · percentil ${neto.percentil === null ? '—' : neto.percentil.toFixed(0)}
      </p>` : ''}
    </div>`;

  /* --- Ejes: un slider por rasgo, con los dos polos --- */
  const eje = (x) => {
    const pos = Math.max(2, Math.min(98, x.percentil));
    const color = x.fuerte ? 'var(--acento)' : '#6b7280';
    return `
      <div class="py-2.5 px-2 -mx-2 rounded border-b border-hairline/40 last:border-0
                    hover:bg-surface2/40 transition-all duration-200">
        <div class="flex items-baseline justify-between gap-3 mb-1.5">
          <span class="text-[11px] uppercase tracking-wider text-muted font-display">${escapeHtml(x.titulo)}</span>
          <span class="text-xs font-semibold ${x.fuerte ? 'text-accent' : 'text-white'}">${escapeHtml(x.etiqueta)}</span>
        </div>
        <div class="relative h-1.5 rounded-full bg-surface2">
          <div class="absolute inset-y-0 left-1/2 w-px bg-ink/30"></div>
          <div class="absolute -top-1 h-3.5 w-3.5 rounded-full border-2 border-base"
               style="left:calc(${pos.toFixed(0)}% - 7px);background:${color}"></div>
        </div>
        <div class="flex justify-between mt-1">
          <span class="text-[10px] ${x.polo === 'izq' ? 'text-white' : 'dato-sec'}">${escapeHtml(x.izq)}</span>
          <span class="text-[10px] ${x.polo === 'der' ? 'text-white' : 'dato-sec'}">${escapeHtml(x.der)}</span>
        </div>
        ${x.descripcion ? `<p class="text-[10px] text-slate-300 mt-1.5 leading-snug">${escapeHtml(x.descripcion)}</p>` : ''}
        <p class="text-[10px] dato-sec mt-1 font-mono">
          ${escapeHtml(x.metrica)} ${escapeHtml(x.valor)} · liga ${escapeHtml(x.mediana)} · pctil ${x.percentil.toFixed(0)}
        </p>
      </div>`;
  };

  const ataque = p.ejes.filter(x => x.familia === 'ataque' || x.familia === 'tempo');
  const defensa = p.ejes.filter(x => x.familia === 'defensa');

  /* --- Rasgos definitorios --- */
  const rasgos = p.rasgos.length
    ? p.rasgos.map(r => `
        <div class="bg-surface2/50 rounded-lg p-3 border border-transparent
                    hover:border-accent hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display">${escapeHtml(r.titulo)}</p>
          <p class="font-display text-base text-accent leading-tight mt-0.5">${escapeHtml(r.etiqueta)}</p>
          <p class="text-[10px] text-muted mt-1 font-mono">pctil ${r.percentil.toFixed(0)}</p>
        </div>`).join('')
    : `<p class="text-xs text-muted">Ningún rasgo se separa lo suficiente de la media como para definirlo.</p>`;

  /* --- Radar: los 8 ejes en percentil --- */
  const fantasmaPers = equiposCapaRegular(e, (ri, er) => {
    const pr = SGADD_PERSONALIDAD.perfil(ri, er);
    /* Los mismos 8 ejes en el mismo orden; sin alguno, no hay capa. */
    return pr && pr.ejes && pr.ejes.length === p.ejes.length ? pr.ejes.map(x => x.percentil) : null;
  });
  const radar = SGADD_CHARTS.radar('chPersonalidad',
    p.ejes.map(x => x.titulo),
    [
      { label: e.nombre, data: p.ejes.map(x => x.percentil) },
      { label: 'Mediana de la liga', data: p.ejes.map(() => 50), color: SGADD_CHARTS.COL.liga, relleno: 'transparent' },
    ].concat(fantasmaPers ? [fantasmaPers] : []));

  const aviso = p.ejes.some(x => !x.muestraSuficiente)
    ? SGADD_UI.aviso('Perfil provisorio',
        'Con pocos partidos, un rasgo puede ser una racha y no una identidad. Se estabiliza con la temporada.')
    : '';

  return `
    ${cabecera}
    ${aviso}
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6" data-subcard="equipo.personalidad.rasgos">${rasgos}</div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6" data-subcard-de="equipo.personalidad.radar equipo.personalidad.ataque">
      <div data-subcard="equipo.personalidad.radar">${equiposPanel('Perfil completo · 8 ejes', radar,
        SGADD_CHARTS.nota('El anillo del 50 es la mediana de su liga. Los ejes no tienen lado bueno ni malo: son formas de jugar.'
          + (fantasmaPers ? ' La línea punteada es su perfil de la Regular: si la capa sólida se corre, el equipo cambió de forma de jugar en la fase.' : '')))}</div>
      <div data-hoja data-subcard="equipo.personalidad.ataque">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Cómo ataca</h5>
        ${ataque.map(eje).join('')}
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-subcard-de="equipo.personalidad.defensa equipo.personalidad.armas">
      <div data-subcard="equipo.personalidad.defensa">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Cómo defiende</h5>
        ${defensa.map(eje).join('')}
      </div>
      ${p.resumen ? `
      <div data-hoja data-subcard="equipo.personalidad.armas">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Dónde gana y dónde pierde</h5>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <p class="text-[10px] uppercase tracking-wider text-green-400 font-display mb-1.5">Sus 3 armas</p>
            ${p.resumen.fuertes.map(f => equiposClave(f, true)).join('')}
          </div>
          <div>
            <p class="text-[10px] uppercase tracking-wider text-red-400 font-display mb-1.5">Sus 3 grietas</p>
            ${p.resumen.debiles.map(f => equiposClave(f, false)).join('')}
          </div>
        </div>
        <p class="text-[11px] text-muted mt-3 leading-snug">
          Los tres mejores y los tres peores percentiles de los 8 factores. Es la lectura más corta
          de para qué prepararlos y por dónde atacarlos.
        </p>
      </div>` : ''}
    </div>
    <div data-subcard="equipo.personalidad.insight">${equiposInsight(p.insight)}</div>`;
}

/* EL RELOJ DE POSESIÓN SE MUDÓ A LA PESTAÑA MAPA DE TIRO (2026-10-18, pedido
   del club): la Personalidad vuelve a ser solo los 8 ejes. Lo monta
   `SGADD_PBP.mapaCard`, con la identidad de abajo para sus cruces. */

/* Los tres ejes de la identidad que cruza el reloj (punto 119; desde el
   2026-10-18 lo lee la pestaña Mapa de tiro): ritmo,
   uso del triple y rebote ofensivo, con su percentil contra la liga. Salen
   del MISMO índice que los 8 ejes de arriba; un eje sin dato no viaja. */
function equiposIdentidadReloj(idx, e) {
  const out = {};
  ['PACE', 'PT3%', 'RO%'].forEach((k) => {
    const r = idx && idx.leer ? idx.leer(e.clave, k) : null;
    if (r && r.percentil !== null && isFinite(r.percentil)) out[k] = { f: r.formateado, p: Math.round(r.percentil) };
  });
  return out;
}

/* =====================================================================
   LOS COLORES DEL CRUCE (v333) · salen del ESCUDO de cada equipo
   (`CLUB.colorDeImagen`, la misma lectura que propone el color en el alta).
   Se aclaran hasta leerse sobre la card, y si los dos quedan parecidos (dos
   azules) el rival pasa a un neutro: dos colores iguales no distinguen nada.
   Sin escudo cargado: el acento del club para el propio, gris para el rival.
   ===================================================================== */
function equiposColorEscudo(nombre) {
  try {
    const img = (typeof LOGOS !== 'undefined' && LOGOS.getImage) ? LOGOS.getImage(nombre) : null;
    return img && typeof CLUB !== 'undefined' && CLUB.colorDeImagen ? CLUB.colorDeImagen(img) : null;
  } catch (e) { return null; }
}

function equiposDistanciaColor(a, b) {
  const rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const x = rgb(a), y = rgb(b);
  return x && y ? Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) * (v - y[i]), 0)) : 999;
}

function equiposColoresCruce(nombrePropio, nombreRival) {
  const leg = (c) => (typeof CLUB !== 'undefined' && CLUB.aclararHastaLegible) ? CLUB.aclararHastaLegible(c, '#141414', 3) : c;
  const acento = (typeof CLUB !== 'undefined' && CLUB.TEMA && CLUB.TEMA.acentoTexto) || '#f7941e';
  const p = leg(equiposColorEscudo(nombrePropio) || acento);
  let r = leg(equiposColorEscudo(nombreRival) || '#94a3b8');
  /* Parecidos (los dos azules, o el mismo escudo): el rival pasa al color de la
     paleta MÁS LEJANO del propio, no a un gris que se confunde con el fondo. */
  if (equiposDistanciaColor(p, r) < 140) {
    r = ['#f97316', '#f43f5e', '#22d3ee', '#facc15', '#a3e635', '#e879f9']
      .map(c => ({ c, d: equiposDistanciaColor(p, c) })).sort((x, y) => y.d - x.d)[0].c;
  }
  return { propio: p, rival: r };
}

/** El radar de ocho ejes en SVG. `ejes` sale de `SGADD_PARTIDO.radarPartido`. */
function equiposRadarSvg(ejes, nombreP, nombreR, col) {
  const W = 380, H = 340, cx = W / 2, cy = 172, R = 108, n = ejes.length;
  const ang = (i) => -Math.PI / 2 + 2 * Math.PI * i / n;
  const pt = (i, s) => [cx + R * s * Math.cos(ang(i)), cy + R * s * Math.sin(ang(i))];
  const poly = (s) => ejes.map((e, i) => pt(i, s).map(v => v.toFixed(1)).join(',')).join(' ');
  const forma = (k) => ejes.map((e, i) => pt(i, e[k] === null ? 0 : e[k]).map(v => v.toFixed(1)).join(',')).join(' ');
  const fmt = (e, v) => typeof v !== 'number' ? '—' : (e.pct ? (v * 100).toFixed(1) : v.toFixed(1)).replace('.', ',');
  const anillos = [0.25, 0.5, 0.75, 1].map(s => `<polygon points="${poly(s)}" class="rad-anillo"/>`).join('');
  const rayos = ejes.map((e, i) => { const p = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${p[0].toFixed(1)}" y2="${p[1].toFixed(1)}" class="rad-rayo"/>`; }).join('');
  const puntos = (k, c) => ejes.map((e, i) => { const p = pt(i, e[k] === null ? 0 : e[k]); return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" fill="${c}" stroke="#0B1121" stroke-width="1"/>`; }).join('');
  const etiquetas = ejes.map((e, i) => {
    const p = [cx + (R + 24) * Math.cos(ang(i)), cy + (R + 24) * Math.sin(ang(i))];
    const anc = Math.abs(p[0] - cx) < 8 ? 'middle' : (p[0] > cx ? 'start' : 'end');
    const y0 = p[1] + (Math.sin(ang(i)) < -0.5 ? -14 : Math.sin(ang(i)) > 0.5 ? 2 : -8);
    return `<text x="${p[0].toFixed(1)}" y="${y0.toFixed(1)}" text-anchor="${anc}" class="rad-eje">${escapeHtml(e.label)}</text>
      <text x="${p[0].toFixed(1)}" y="${(y0 + 11).toFixed(1)}" text-anchor="${anc}" class="rad-v" fill="${col.propio}">${fmt(e, e.propio)}</text>
      <text x="${p[0].toFixed(1)}" y="${(y0 + 21).toFixed(1)}" text-anchor="${anc}" class="rad-v" fill="${col.rival}">${fmt(e, e.rival)}</text>`;
  }).join('');
  return `<div class="radar-partido" data-radar-partido="1">
    <div class="radar-leyenda">
      <span><i style="background:${col.propio}"></i>${escapeHtml(nombreP)}</span>
      <span><i style="background:${col.rival}"></i>${escapeHtml(nombreR)}</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Radar del partido: ${escapeAttr(nombreP)} contra ${escapeAttr(nombreR)} en ocho métricas">
      ${anillos}${rayos}
      <polygon points="${forma('sR')}" fill="${col.rival}" fill-opacity=".2" stroke="${col.rival}" stroke-width="2"/>
      <polygon points="${forma('sP')}" fill="${col.propio}" fill-opacity=".25" stroke="${col.propio}" stroke-width="2.4"/>
      ${puntos('sR', col.rival)}${puntos('sP', col.propio)}
      ${etiquetas}
    </svg>
    <p class="text-[10px] dato-sec text-center">Escala fija por métrica. DRTG y TOV% van invertidos: más afuera siempre es mejor.</p>
  </div>`;
}

/** La barra de % de victoria previa (v333): cada equipo con su color, el número escrito. */
function equiposBarraVictoria(prob, nombreP, nombreR, col) {
  if (typeof prob !== 'number' || !isFinite(prob)) return '';
  const p = Math.round(prob * 1000) / 10, r = Math.round((100 - p) * 10) / 10;
  const f = (v) => v.toFixed(1).replace('.', ',') + ' %';
  return `<div class="barra-victoria" data-barra-victoria="1">
    <p class="barra-victoria-t">Probabilidad de victoria previa</p>
    <div class="barra-victoria-b" role="img" aria-label="${escapeAttr(nombreP)} ${f(p)} contra ${escapeAttr(nombreR)} ${f(r)}">
      <span style="width:${p}%;background:${col.propio}"></span><span style="width:${r}%;background:${col.rival}"></span>
    </div>
    <div class="barra-victoria-n"><b style="color:${col.propio}">${f(p)}</b><span>${escapeHtml(nombreP)} · ${escapeHtml(nombreR)}</span><b style="color:${col.rival}">${f(r)}</b></div>
  </div>`;
}

/* La frase de «no hay jugadores del rival», con mayúscula inicial. */
function equiposSinRival() {
  const t = SGADD_PARTIDO.sinPlanillaRival();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/* =====================================================================
   DETALLE DE UN PARTIDO · sub-vista dentro del tab Partidos
   ===================================================================== */
function equiposDetallePartido(idx, e, id) {
  const part = idx.partido(id);
  if (!part) return null;

  const propio = part.lados.find(l => l.equipo.clave === e.clave);
  if (!propio) return null;

  /* LA VARA ES LA PREVIA (v332): el habitual, los desvíos, el simulador y el
     plan del scouting salen de los partidos ANTERIORES a esta fecha. */
  /* v361: la vara es el ACUMULADO DE LA TEMPORADA hasta el día anterior
     (regulares + postemporada), no solo el tramo de la barra. El primer
     partido de un Play-In o del Clausura se quedaba sin partidos previos y
     el post-partido no podía contestarle al scouting. */
  const previo = (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxPrevio) ? SGADD_APP.idxPrevio(part.fecha, { temporada: true }) : null;
  const opcBase = previo ? { base: previo.idx, previa: { partidos: previo.partidos, hasta: previo.hasta, tramo: previo.tramo } } : {};
  const a = SGADD_PARTIDO.analizar(idx, part, propio, opcBase);
  const riv = a.rival;
  const gano = a.gano;

  /* --- Cabecera con marcador --- */
  const marcador = (lado, esPropio) => {
    const logo = (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(lado.equipo.nombre) : null;
    return `
      <div class="flex-1 min-w-0 text-center">
        ${logo ? `<img src="${escapeAttr(logo)}" alt="" class="w-12 h-12 object-contain mx-auto mb-1">` : ''}
        <p class="text-[11px] uppercase tracking-wider truncate ${esPropio ? 'text-accent font-semibold' : 'dato-sec'}">
          ${escapeHtml(lado.equipo.nombre)}
        </p>
        <p class="font-display text-3xl sm:text-4xl leading-none mt-1" style="color:#fff">${lado.fila['PTS'] || 0}</p>
        ${dato(lado.fila, 'ENTRENADOR') ? `<p class="text-[10px] dato-sec mt-1 truncate" title="Entrenador">DT ${escapeHtml(dato(lado.fila, 'ENTRENADOR'))}</p>` : ''}
      </div>`;
  };

  /* LOS DATOS DEL ENCUENTRO (2026-10-08): hora, estadio y entrenadores.
     Son columnas que la ingesta agrega al final de `Base Datos E`; un libro
     con Excel manual no las trae y la línea queda como estaba. */
  function dato(fila, col) {
    const v = fila ? fila[col] : null;
    return (v === null || v === undefined) ? '' : SGADD.texto(v).trim();
  }
  const local = part.lados.find(l => SGADD.texto(l.fila && l.fila['CONDICION']).toUpperCase() === 'LOCAL') || propio;
  const hora = dato(local.fila, 'HORA') || dato(propio.fila, 'HORA');
  const estadio = dato(local.fila, 'ESTADIO') || dato(propio.fila, 'ESTADIO');

  const cabecera = `
    <div class="mb-5">
      <div class="flex items-center justify-between gap-3 mb-3" data-no-print>
        <button onclick="equiposCerrarPartido()"
          class="text-xs uppercase tracking-wider dato-sec hover:text-white transition-all duration-200">
          ← Volver a partidos
        </button>
        <button onclick="equiposImprimirPartido()"
          class="text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-4 py-2
                 hover:border-accent hover:bg-surface2 transition-all duration-200" style="color:#fff">
          📄 Descargar PDF
        </button>
      </div>
      <div class="rounded-lg border ${gano ? 'border-green-400/40' : 'border-red-400/40'} bg-surface2/30 p-4">
        <p class="text-[10px] uppercase tracking-widest dato-sec text-center mb-3">
          ${escapeHtml(SGADD.formatearFecha(part.fecha))} ·
          ${hora ? escapeHtml(hora) + ' h · ' : ''}${estadio ? escapeHtml(estadio) + ' · ' : ''}
          ${escapeHtml(SGADD.texto(propio.fila['CONDICION']))} ·
          <span class="${gano ? 'text-green-400' : 'text-red-400'}">${gano ? 'Ganado' : 'Perdido'}</span>
        </p>
        <div class="flex items-center gap-3">
          ${marcador(part.lados[0], part.lados[0] === propio)}
          <span class="dato-sec text-sm shrink-0">—</span>
          ${riv ? marcador(part.lados[1], part.lados[1] === propio) : ''}
        </div>
      </div>
    </div>`;

  /* --- Insight del partido --- */
  const lista = (arr, color) => arr.map(x => `
    <div class="bg-surface2/50 rounded-lg p-2.5 mb-2 border-l-2 ${color}
                hover:bg-surface2 hover:border-l-4 transition-all duration-200">
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-xs text-white">${escapeHtml(x.label)}</span>
        <span class="font-mono text-xs text-white">${escapeHtml(SGADD.formatear('eFG%', x.partido))}</span>
      </div>
      <p class="text-[10px] dato-sec font-mono mt-0.5">
        habitual ${escapeHtml(SGADD.formatear('eFG%', x.habitual))} · ${x.dif > 0 ? '+' : ''}${escapeHtml(SGADD.formatear('eFG%', x.dif))}
      </p>
    </div>`).join('') || '<p class="text-xs dato-sec">Sin desvíos relevantes.</p>';

  const rec = a.recomendacion;
  /* v330 (punto 156): el post-partido en Bento. `dec` trae las tarjetas con
     nombres, los focos y el plan; sin rival o sin la vista de Rendimiento
     (que da las fichas, barras y alertas) el informe sale como antes. */
  const V = (typeof SGADD_RENDIMIENTO !== 'undefined' && SGADD_RENDIMIENTO.vista) ? SGADD_RENDIMIENTO.vista : null;
  const p1 = (v) => (v * 100).toFixed(1).replace('.', ',') + ' %';
  const pp1 = (v) => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1).replace('.', ',') + ' pp';
  let dec = null, planReal = null;
  if (riv && previo && SGADD_PARTIDO.planContraRealidad) {
    try { planReal = SGADD_PARTIDO.planContraRealidad(previo.idx, idx, propio, riv); } catch (e) { planReal = null; }
  }
  if (riv && V) { try { dec = SGADD_PARTIDO.decision(idx, propio, riv, a, (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxRegular) ? SGADD_APP.idxRegular() : null, Object.assign({ plan: planReal }, opcBase)); } catch (e) { dec = null; } }
  const coloresCruce = riv ? equiposColoresCruce(propio.equipo.nombre, riv.equipo.nombre) : null;
  const barraVictoria = (dec && dec.proyeccion && coloresCruce)
    ? equiposBarraVictoria(dec.proyeccion.probPropio, propio.equipo.nombre, riv.equipo.nombre, coloresCruce) : '';
  /* Va al FINAL del informe, debajo de los box scores: es la conclusión,
     no la introducción. Y si no entra en la hoja, salta a la siguiente
     sin apretar el box score. */
  const bloqueRecViejo = `
    <div id="proximoCruce" class="mt-6 pt-4 border-t border-hairline">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-3">💡 Para el próximo cruce</p>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div class="rounded-lg border border-green-400/40 bg-green-400/5 p-3 hover:border-green-400 hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider text-green-400 font-display mb-1.5">${gano ? 'Sostener' : 'Corregir'}</p>
          ${(gano ? rec.sostener : rec.corregir).map(t => `<p class="text-xs text-white leading-relaxed mb-1.5 last:mb-0">${escapeHtml(t)}</p>`).join('')}
        </div>
        <div class="rounded-lg border border-accent/40 bg-accent/5 p-3 hover:border-accent hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider text-accent font-display mb-1.5">🎯 Nuestros jugadores</p>
          ${(rec.destacados.concat(rec.potenciar).slice(0, 3).map(t => `<p class="text-xs text-white leading-relaxed mb-1.5 last:mb-0">${escapeHtml(t)}</p>`).join('')
            || '<p class="text-xs dato-sec">' + (previo && previo.idx ? 'Nadie se salió de su promedio previo.' : 'Sin partidos previos: no hay promedio contra el cual medir.') + '</p>')}
        </div>
        <div class="rounded-lg border border-red-400/40 bg-red-400/5 p-3 hover:border-red-400 hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider text-red-400 font-display mb-1.5">🎯 Atención al rival</p>
          ${(rec.vigilar.map(t => `<p class="text-xs text-white leading-relaxed mb-1.5 last:mb-0">${escapeHtml(t)}</p>`).join('')
            || '<p class="text-xs dato-sec">' + (riv && riv.box.length ? 'Ningún rival tuvo un pico atípico.' : escapeHtml(equiposSinRival()) + '.') + '</p>')}
        </div>
      </div>
    </div>`;

  /* El plan de ajuste: tres directrices sobre los nombres que desequilibraron.
     La del reloj la completa el play-by-play (tarjeta montada después). Lo
     anterior —sostener, corregir, nuestros jugadores, atención al rival— queda
     plegado: es la lectura por desvío contra el promedio de cada uno. */
  const ctxPbp = dec ? dec.ctx : null;
  const conPbp = typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa && SGADD_PBP.activa();
  const fechaIso = (f) => {
    const d = f instanceof Date ? f : (f ? new Date(f) : null);
    if (!d || isNaN(d)) return '';
    const p = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  const refPbp = {
    id: dato(propio.fila, 'ID_PARTIDO_FUENTE'),
    fecha: fechaIso(part.fecha),
    rival: riv ? riv.equipo.nombre : '',
  };
  /* La tercera directriz del plan es el reloj: sale del play-by-play y llega
     después de pintar. Sin la capa, el plan lo dice en vez de callarlo. */
  const conPbpPlan = (p, r, d) => conPbp
    ? SGADD_PBP.espacioPartido(p.equipo.nombre, refPbp, 'partido-plan-reloj', d.ctx)
    : equiposAlertaPelota(V, propio, previo);
  const bloqueRec = !dec ? bloqueRecViejo : `
    <div id="proximoCruce" class="mt-6 pt-4 border-t border-hairline">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-3">📋 Plan de ajuste para el próximo cruce</p>
      <div class="rend-raiz"><div class="rend-alertas" data-plan-ajuste="1">
        ${[['perimetro', '🛑'], ['interior', '🏰'], ['generacion', '🧠'], ['segundas', '🚀']].map(([k, ic]) => dec.plan[k]
          ? V.alerta({ tono: dec.plan[k].lectura ? 'neg' : 'info', icono: ic, titulo: dec.plan[k].titulo, texto: dec.plan[k].texto }) : '').join('')}
        ${conPbpPlan(propio, riv, dec)}
      </div></div>
      <p class="text-[11px] dato-sec mt-2 leading-snug">${dec.plan.sinJugadores
        ? escapeHtml(equiposSinRival()) + ': las lecturas salen de su fila de equipo en la noche, y la decisión táctica la toma el cuerpo técnico.'
        : 'Sale del box score de la noche y de los nombres que desequilibraron. La planilla no trae posiciones ni tipo de jugada: las lecturas dicen cómo jugó cada uno, y la decisión táctica la toma el cuerpo técnico.'}</p>
      <details class="rend-detalle mt-3"><summary>Notas por desvío contra el promedio</summary>${bloqueRecViejo.replace('id="proximoCruce"', '')}</details>
    </div>`;

  /* EL PLAN CONTRA LA REALIDAD (v332). El post-partido como respuesta al
     scouting: el informe pre-partido rearmado con los partidos previos y
     cada pieza contrastada con lo que pasó. Va primero, arriba de todo. */
  const planHtml = (() => {
    if (!riv || !V) return '';
    /* GOLPE DE OJO (v333): solo números. Cada uno lleva su tono —verde a favor,
       ámbar cerca, rojo en contra— y además un glifo (nunca solo color). Las
       frases quedan plegadas en «Ver el detalle». */
    const TONO = { ok: 'pos', no: 'neg', parcial: 'aviso', info: 'info' };
    const GLIFO = { ok: '✓', no: '✗', parcial: '◐', info: '◆', pos: '✓', aviso: '◐', neg: '✗' };
    const PALABRA = { ok: 'cumplido', no: 'no cumplido', parcial: 'a medias', info: 'sin veredicto' };
    if (!planReal || !planReal.ok) {
      return `<div class="mb-5" id="planRealidad" data-plan-realidad="0">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-1">📋 Plan contra realidad</h5>
        <p class="text-[11px] dato-sec">${escapeHtml((planReal && planReal.motivo) || 'No se pudo rearmar el scouting previo a este partido.')}</p></div>`;
    }
    const pct = (v) => typeof v === 'number' ? (v * 100).toFixed(1).replace('.', ',') : '—';
    const n1 = (v) => typeof v === 'number' ? (Math.round(v * 10) / 10).toFixed(1).replace('.', ',').replace(',0', '') : '—';
    const sgn = (v) => typeof v === 'number' ? (v >= 0 ? '+' : '−') + n1(Math.abs(v)) : '—';
    const num = (tono, v, titulo) => `<b class="rend-t-${tono}" title="${escapeAttr(titulo || '')}">${v}<i>${GLIFO[tono] || ''}</i></b>`;
    const linea = (etq, antes, real, tono, titulo) => `<div class="plan-f"><span>${etq}</span><span>${antes}<em>→</em>${num(tono, real, titulo)}</span></div>`;
    const tile = (titulo, cuerpo, extra) => `<div class="plan-t"${extra || ''}><div class="plan-t-l"><span>${titulo}</span></div>${cuerpo}</div>`;
    const de = (b) => planReal.filas.filter(f => f.bloque === b && f.datos);

    const tiles = [];
    de('duelos').forEach((f) => {
      const d = f.datos;
      tiles.push(tile((d.estrella ? '<span class="text-accent">★</span> ' : '') + escapeHtml(d.corto),
        linea('Ellos', pct(d.ellos.antes), pct(d.ellos.real), d.ellos.tono, 'Su ataque traía ' + pct(d.ellos.antes) + '; nuestra defensa concedía ' + pct(d.ellos.contra) + (d.inv ? ' (menos es mejor)' : ''))
        + linea('Nos', pct(d.nos.antes), pct(d.nos.real), d.nos.tono, 'Nuestro ataque traía ' + pct(d.nos.antes) + '; su defensa concedía ' + pct(d.nos.contra) + (d.inv ? ' (menos es mejor)' : '')),
        ` data-plan-duelo="${escapeAttr(d.id)}"`));
    });
    de('margen').forEach((f) => tiles.push(tile('Margen', linea('Pts', sgn(f.datos.antes), sgn(f.datos.real), f.datos.tono, 'Margen previsto por el simulador contra el final'), ' data-plan-margen="1"')));
    de('quiebre').forEach((f) => {
      const q = f.datos;
      tiles.push(tile('Su quiebre · ' + escapeHtml(q.label),
        linea(q.mejor > 0 ? '&lt;' : '&gt;', /%$/.test(q.id) ? pct(q.corte) : n1(q.corte), /%$/.test(q.id) ? pct(q.real) : n1(q.real), q.tono,
          'Pierde ' + q.pierde + ' de ' + q.de + ' cuando cruza el corte'), ' data-plan-quiebre="1"'));
    });
    const vol = de('volumen');
    vol.forEach((f, i) => {
      tiles.push(tile(i === 0 && /rival/i.test(f.titulo) ? 'Su volumen' : 'Nuestro volumen',
        f.datos.items.map(it => linea(escapeHtml(it.corto), (it.dir === 'max' ? '≤' : '≥') + n1(it.umbral), String(it.real), it.tono, it.label)).join(''),
        ' data-plan-volumen="1"'));
    });

    const tres = planReal.tresCosas.map(t => `<span class="rend-chip rend-t-${TONO[t.estado]}" title="${escapeAttr(t.texto)}" data-plan-tres="${escapeAttr(t.estado)}">${GLIFO[t.estado]} ${escapeHtml(t.titulo)}</span>`).join('');
    const GRUPO = { intocable: 'no se suelta', foco: 'foco', fuente: 'fuente de ayuda', cristal: 'box-out' };
    const danio = (planReal.danio || []).map((m) => `
      <div class="plan-t plan-danio rend-t-${m.estado === 'no' ? 'neg' : 'aviso'}" data-plan-danio="1">
        <div class="plan-t-l"><span>${escapeHtml(SGADD_PARTIDO.rotulador(riv && riv.box)(m.nombre))}</span><span>${escapeHtml(GRUPO[m.grupo] || 'marca')}</span></div>
        <div class="plan-f"><span>Pts</span><span>${n1(m.pre.pts)}<em>→</em>${num(m.estado === 'no' ? 'neg' : 'aviso', String(m.real.pts), m.resultado)}</span></div>
        ${m.grupo === 'intocable' ? `<div class="plan-f"><span>T3</span><span>${num(m.estado === 'no' ? 'neg' : 'aviso', m.real.t3c + '/' + m.real.t3i)}</span></div>` : ''}
      </div>`).join('');
    const r = planReal.resumen;
    const detalle = planReal.filas.map(f => `<li><b>${escapeHtml(f.titulo)}</b> · ${escapeHtml(f.previsto)} <span class="dato-sec">→</span> ${escapeHtml(f.real)}</li>`).join('')
      + planReal.tresCosas.map(t => `<li><b>${escapeHtml(t.titulo)}</b> · ${escapeHtml(t.texto)}</li>`).join('');
    return `
      <div class="mb-5 rend-raiz" id="planRealidad" data-plan-realidad="1">
        <div class="plan-cab">
          <h5 class="font-display uppercase tracking-wide text-xs text-accent">📋 Plan contra realidad</h5>
          <span class="plan-res"><span class="rend-chip rend-t-pos">${r.ok} ✓</span><span class="rend-chip rend-t-aviso">${r.parcial} ◐</span><span class="rend-chip rend-t-neg">${r.no} ✗</span></span>
          ${planReal.muestraChica ? '<span class="rend-chip rend-t-aviso" title="Uno de los dos equipos llegó con menos de 3 partidos">⚠ muestra chica</span>' : ''}
        </div>
        ${tres ? `<div class="rend-chips">${tres}</div>` : ''}
        <div class="plan-g">${tiles.join('')}</div>
        ${danio ? `<p class="plan-sub">Los que más dañaron el plan</p><div class="plan-g">${danio}</div>` : ''}
        <details class="rend-detalle mt-2"><summary>Ver el detalle</summary>
          <ul class="plan-detalle">${detalle}</ul>
          <p class="text-[10px] dato-sec mt-1">Plan rearmado con lo jugado antes de esta fecha${previo && previo.tramo ? ' · ' + escapeHtml(previo.tramo) : ''} (${planReal.pjRival} del rival, ${planReal.pjPropio} nuestros): no trae las consignas editadas a mano.${planReal.marcasConTemporada ? ' Marcas con la temporada completa.' : ''}</p>
        </details>
      </div>`;
  })();

  /* Los focos a sostener: lo que salió bien, también en una derrota. */
  const focosHtml = !dec ? '' : (() => {
    const col = (titulo, lista, vacio) => `<div>
        <p class="text-[10px] uppercase tracking-wider text-green-400 font-display mb-1.5">${titulo}</p>
        <div class="rend-alertas">${lista.length ? lista.map(f => V.alerta({ tono: 'pos', titulo: f.titulo, texto: f.texto })).join('')
          : `<p class="text-xs dato-sec">${vacio}</p>`}</div>
      </div>`;
    return `<div class="mb-6" id="focosPartido" data-focos="1">
      <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">✅ Focos a sostener${a.gano ? '' : ' · también en la derrota'}</h5>
      <div class="rend-raiz grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${col('Ataque', dec.focos.ataque, 'Ningún factor ofensivo se despegó de lo habitual a favor.')}
        ${col('Defensa', dec.focos.defensa, 'El rival no quedó bajo su habitual en ningún factor.')}
      </div>
      <p class="text-[11px] dato-sec mt-2 leading-snug">Lo que quedó por encima del promedio del propio equipo, o del rival por debajo del suyo: es lo que conviene no tocar de cara al próximo partido.</p>
    </div>`;
  })();

  const insightViejo = `
    <div class="rounded-lg border border-accent/40 bg-accent/5 p-4 sm:p-5 mb-6
                hover:border-accent hover:shadow-lg transition-all duration-200">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-3">📌 Insight del partido</p>
      <div class="space-y-2 mb-5 max-w-4xl">
        ${a.texto.map((t, i) => `<p class="${i === 0 ? 'text-base text-white font-medium' : 'text-sm text-slate-100'} leading-relaxed">${escapeHtml(t)}</p>`).join('')}
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <p class="text-[10px] uppercase tracking-wider text-green-400 font-display mb-1.5">3 claves del partido</p>
          ${lista(a.claves, 'border-green-400')}
        </div>
        <div>
          <p class="text-[10px] uppercase tracking-wider text-red-400 font-display mb-1.5">3 grietas del partido</p>
          ${lista(a.grietas, 'border-red-400')}
        </div>
      </div>
    </div>`;
  // bloqueRec NO va acá: se inserta al final, debajo de los box scores.

  /* QUÉ DECIDIÓ EL PARTIDO · Bento (v330). La frase del marcador arriba y
     una tarjeta por cosa que lo inclinó, con nombres. Las claves y grietas
     por desvío contra el promedio quedan plegadas: son el detalle. */
  const insight = !dec ? insightViejo : `
    <div class="rounded-lg border border-accent/40 bg-accent/5 p-4 sm:p-5 mb-6" id="decisionPartido" data-decision-partido="1">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-2">📌 Qué decidió el partido</p>
      <p class="text-base text-white font-medium leading-relaxed mb-3 max-w-4xl">${escapeHtml(a.texto[0])}</p>
      <div class="rend-raiz"><div class="rend-grid">${dec.tarjetas.map(t => `
        <section class="rend-card" data-decision="${escapeAttr(t.id)}">
          <h5 class="rend-card-t">${V.marca(t.tono)}${escapeHtml(t.titulo)}</h5>
          ${t.ficha.length ? `<div class="rend-fichas">${t.ficha.map((f, i) => V.ficha({ label: f.label, valor: f.valor, sub: f.sub, tono: f.tono || (i === 0 ? t.tono : 'info') })).join('')}</div>` : ''}
          <p class="rend-titular">${escapeHtml(t.texto)}</p>
        </section>`).join('')}</div></div>
      ${barraVictoria}
      <details class="rend-detalle mt-3"><summary>Claves, grietas y el resto del relato</summary>
        <div class="space-y-2 mb-4 max-w-4xl mt-2">${a.texto.slice(1).map(t => `<p class="text-sm text-slate-100 leading-relaxed">${escapeHtml(t)}</p>`).join('')}</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><p class="text-[10px] uppercase tracking-wider text-green-400 font-display mb-1.5">3 claves del partido</p>${lista(a.claves, 'border-green-400')}</div>
          <div><p class="text-[10px] uppercase tracking-wider text-red-400 font-display mb-1.5">3 grietas del partido</p>${lista(a.grietas, 'border-red-400')}</div>
        </div>
      </details>
    </div>`;

  /* --- 4 Factores enfrentados · Bento (v330) ---
     Una tarjeta por factor: la barra propia y la rival, contra el habitual de
     cada uno y la mediana de la liga. Verde = se ganó el factor; ámbar =
     se perdió; rojo = se perdió Y quedó claramente bajo lo habitual (desvío
     crítico). En pérdidas, menos es mejor. */
  /* EL RADAR DEL PARTIDO (v333): ocho ejes con escala fija por métrica y los
     colores de cada escudo, en SVG (sale igual en el PDF). Cada eje lleva los
     dos valores escritos: el color ayuda, el número informa. */
  const radarFactores = (riv && SGADD_PARTIDO.radarPartido) ? (() => {
    let ejes = null;
    try { ejes = SGADD_PARTIDO.radarPartido(propio, riv, a); } catch (e) { ejes = null; }
    if (!ejes || ejes.filter(e => e.sP !== null && e.sR !== null).length < 5) return '';
    return equiposRadarSvg(ejes, propio.equipo.nombre, riv.equipo.nombre, coloresCruce);
  })() : '';
  const factoresBento = (dec && dec.factores.length) ? (() => {
    const fx = (v) => p1(v);
    const tarj = (f) => {
      const tonoP = f.gano === true ? 'pos' : f.gano === false ? (f.critico ? 'neg' : 'aviso') : 'info';
      const tope = Math.max(f.propio, f.rival, f.habitual || 0, f.liga || 0) || 1;
      const etiq = f.gano === true ? (f.superior ? 'ganado y sobre su habitual' : 'ganado') : f.gano === false ? (f.critico ? 'desvío crítico' : 'perdido') : 'parejo';
      const sub = (v, hab, des) => (hab === null ? '' : 'habitual ' + fx(hab) + ' (' + pp1(des === null ? 0 : (f.inv ? -des : des)) + ')') + (f.liga !== null ? ' · liga ' + fx(f.liga) : '');
      const barraP = V.barra({ label: 'Propio · ' + f.corto + ' ' + fx(f.propio), sub: sub(f.propio, f.habitual, f.desvioPropio), pct: 100 * f.propio / tope, tono: tonoP });
      const barraR = V.barra({ label: 'Rival · ' + f.corto + ' ' + fx(f.rival), sub: sub(f.rival, f.habitualRival, f.desvioRival) + (f.defensaSuperior ? ' · bajo su habitual: defensa superior' : ''), pct: 100 * f.rival / tope, tono: f.gano === false ? 'pos' : 'info' });
      return `<section class="rend-card" data-factor="${escapeAttr(f.k)}">
        <h5 class="rend-card-t">${V.marca(tonoP)}${escapeHtml(f.label)} <span class="font-normal dato-sec">· ${escapeHtml(etiq)}</span></h5>
        <div class="rend-barras">${barraP}${barraR}</div>
        <p class="rend-mini">${f.regular !== null && f.regular !== undefined ? 'Fase actual: ' + (f.habitual === null ? '—' : fx(f.habitual)) + ' · Regular: ' + fx(f.regular) + ' (' + escapeHtml(pp1(f.propio - f.regular)) + ' esta noche contra la Regular) · ' : ''}Diferencia con el rival: ${escapeHtml(pp1(f.propio - f.rival))}${f.inv ? ' (menos es mejor)' : ''} · peso ${f.peso} %</p>
      </section>`;
    };
    return `
      <div class="mb-6" id="factoresBento">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">4 Factores del partido · contra su habitual y la liga</h5>
        <div class="rend-raiz"><div class="rend-grid">${dec.factores.map(tarj).join('')}</div></div>
        <p class="text-[11px] dato-sec mt-2 leading-snug">${dec.factores.some(f => f.regular !== null && f.regular !== undefined) ? 'En una fase de eliminación cada factor se contrasta con dos referencias: la Fase Regular (lo estructural) y la fase actual (la racha de playoffs). ' : ''}Verde: se ganó el factor. Ámbar: se perdió. Rojo: se perdió y quedó claramente bajo lo habitual (desvío crítico).
          En pérdidas, menos es mejor. El peso es el de Dean Oliver (40 · 25 · 20 · 15), el prior de Dean Oliver.</p>
      </div>`;
  })() : '';
  const factoresViejo = (propio.factores && riv && riv.factores) ? (() => {
    const filas = ['eFG%', 'PP%', 'RTL%', 'RO%'].map(k => {
      const vp = propio.factores[k], vr = riv.factores[k];
      if (typeof vp !== 'number' || typeof vr !== 'number') return '';
      const inv = k === 'PP%';
      const mejorP = inv ? vp < vr : vp > vr;
      const total = (vp + vr) || 1;
      return `
        <tr class="border-b border-hairline/40 last:border-0">
          <td class="py-2 pr-3 font-mono text-xs ${mejorP ? 'text-green-400 font-medium' : 'text-white'}">${escapeHtml(SGADD.formatear('eFG%', vp))}</td>
          <td class="py-2">
            <div class="flex items-center gap-1">
              <div class="flex-1 h-2 rounded-full bg-surface2 overflow-hidden flex justify-end">
                <div class="h-full ${mejorP ? 'bg-green-400' : 'bg-muted'}" style="width:${(vp / total * 100).toFixed(0)}%"></div>
              </div>
              <span class="text-[10px] dato-sec whitespace-nowrap px-1">${escapeHtml(SGADD.metrica(k === 'PP%' ? 'PePP%' : k).label)}</span>
              <div class="flex-1 h-2 rounded-full bg-surface2 overflow-hidden">
                <div class="h-full ${!mejorP ? 'bg-red-400' : 'bg-muted'}" style="width:${(vr / total * 100).toFixed(0)}%"></div>
              </div>
            </div>
          </td>
          <td class="py-2 pl-3 font-mono text-xs ${!mejorP ? 'text-red-400 font-medium' : 'text-white'}">${escapeHtml(SGADD.formatear('eFG%', vr))}</td>
        </tr>`;
    }).join('');
    return `
      <div class="mb-6">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">4 Factores del partido</h5>
        <table class="w-full"><tbody>${filas}</tbody></table>
        <p class="text-[11px] dato-sec mt-2">Verde = quién ganó ese factor. En pérdidas, menos es mejor.</p>
      </div>`;
  })() : '';
  const factores = factoresBento || factoresViejo;

  /* --- Métricas avanzadas del partido --- */
  const avanzadas = (a.avanzadas) ? (() => {
    const av = a.avanzadas, ar = a.avanzadasRival;
    const tarjeta = (label, valor, propio, rival, fmt, mejorAlto) => {
      if (valor === null || valor === undefined) return '';
      const cmp = (typeof propio === 'number' && typeof rival === 'number')
        ? (mejorAlto ? propio > rival : propio < rival) : null;
      const color = cmp === null ? 'text-white' : (cmp ? 'text-green-400' : 'text-red-400');
      return `
        <div class="bg-surface2/50 rounded-lg p-3 border border-transparent
                    hover:border-accent hover:shadow-lg transition-all duration-200">
          <p class="text-[10px] uppercase tracking-wider dato-sec font-display">${escapeHtml(label)}</p>
          <p class="font-display text-2xl ${color} leading-tight">${escapeHtml(fmt(valor))}</p>
          ${typeof rival === 'number'
            ? `<p class="text-[10px] dato-sec font-mono mt-0.5">rival ${escapeHtml(fmt(rival))}</p>` : ''}
        </div>`;
    };
    const n1 = v => v.toFixed(1).replace('.', ',');
    const n0 = v => String(Math.round(v));

    return `
      <div class="mb-6">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Eficiencia del partido</h5>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3" id="avanzadasPartido">
          ${tarjeta('Ritmo (PACE)', av.pace, null, null, n1)}
          ${tarjeta('ORTG', av.ortg, av.ortg, ar ? ar.ortg : null, n1, true)}
          ${tarjeta('DRTG', av.drtg, av.drtg, ar ? ar.drtg : null, n1, false)}
          ${tarjeta('PLAYS', av.plays, av.plays, ar ? ar.plays : null, n0, true)}
        </div>
        <p class="text-[11px] dato-sec mt-2 leading-snug">
          ORTG, DRTG y PACE calculados sobre <b>POSESIONES</b> (POS = PLAYS − RO)
          bajo norma CAB/FIBA. PPP es la única métrica por PLAY.
        </p>
      </div>`;
  })() : '';

  /* --- Perfil de tiro: distribución, acierto y la liga en el mismo gráfico ---

     Va acá, entre la eficiencia y los box scores, porque cierra la lectura
     de EQUIPO —cómo repartió los tiros y con qué acierto— justo antes de
     bajar al detalle jugador por jugador. En el papel abre la primera hoja
     junto al resto del análisis y los box scores empiezan en la segunda. */
  const perfilesTiro = (() => {
    const tipo = (idx.liga && idx.liga.tipo) ? idx.liga.tipo : null;
    const lados = [
      { lado: propio, color: null, nombre: propio.equipo.nombre },
      riv ? { lado: riv, color: SGADD_CHARTS.COL.acento, nombre: riv.equipo.nombre } : null,
    ].filter(Boolean);

    const paneles = lados.map((x, i) => {
      const p = SGADD_PARTIDO.perfilTiro(x.lado, tipo);
      if (!p) return '';
      const pct = (v) => v === null ? '—' : (v * 100).toFixed(1).replace('.', ',') + '%';
      /* Bajo el gráfico, la misma información en texto: el gráfico se lee
         de un vistazo, la línea de abajo se puede citar en la charla. */
      const detalle = p.zonas.map(z => {
        if (!z.intentos) return '';
        const cmp = z.delta === null ? ''
          : ` <span class="${z.delta >= 0 ? 'tono-alto text-green-400' : 'tono-bajo text-red-400'}">${
              z.delta >= 0 ? '+' : '−'}${Math.abs(z.delta * 100).toFixed(1).replace('.', ',')} pp</span>`;
        return `<p class="text-[10px] font-mono dato-sec leading-snug">
          ${escapeHtml(z.label)}: ${z.convertidos}/${z.intentos} · ${pct(z.pct)}${cmp}</p>`;
      }).join('');

      return `
        <div>
          <p class="text-[10px] uppercase tracking-wider dato-sec font-display mb-1">${escapeHtml(x.nombre)}</p>
          ${SGADD_CHARTS.tiroPartido('chTiro' + i, p, { color: x.color })}
          <div class="mt-1">${detalle}</div>
        </div>`;
    }).filter(Boolean).join('');

    if (!paneles) return '';
    return `
      <div class="mb-6" id="perfilTiro">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Perfil de tiro del partido</h5>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">${paneles}</div>
        <p class="text-[11px] dato-sec mt-2 leading-snug">
          La altura de cada barra son los <b>lanzamientos intentados</b> en esa zona: ahí se lee la
          distribución. Abajo van los convertidos y arriba los errados. La <b>línea punteada</b> marca
          cuántos habría convertido la <b>mediana de la liga</b> con esos mismos intentos: si el bloque
          lleno la pasa, tiraron mejor que la liga en esa zona.
        </p>
      </div>`;
  })();

  /* --- Cuarto a cuarto (2026-10-08) ---
     Los parciales de `Base Datos E` (PTS Q1..Q4 y PTS OT, la suma de los
     suplementarios). Sin esas columnas —libro con Excel manual— no va. */
  const cuartos = (() => {
    const lados = [propio, riv].filter(Boolean);
    const COLS = [['PTS Q1', '1.º'], ['PTS Q2', '2.º'], ['PTS Q3', '3.º'], ['PTS Q4', '4.º'], ['PTS OT', 'Supl.']];
    const n = (fila, c) => { const v = fila ? SGADD.num(fila[c]) : null; return (typeof v === 'number' && isFinite(v)) ? v : null; };
    const usadas = COLS.filter(([c]) => lados.some(l => n(l.fila, c) !== null)
      && (c !== 'PTS OT' || lados.some(l => n(l.fila, c) > 0)));
    if (lados.length < 2 || usadas.filter(([c]) => c !== 'PTS OT').length < 4) return '';
    const fila = (l, otro, esPropio) => `
      <tr class="border-b border-hairline/40 last:border-0">
        <td class="text-xs whitespace-nowrap ${esPropio ? 'text-accent font-semibold' : 'text-white'}">${escapeHtml(l.equipo.nombre)}</td>
        ${usadas.map(([c]) => {
          const a = n(l.fila, c), b = n(otro.fila, c);
          const tono = a === null || b === null || a === b ? 'text-white' : a > b ? 'text-green-400 font-medium' : 'text-red-400';
          return `<td class="font-mono text-xs ${tono}">${a === null ? '—' : a}</td>`;
        }).join('')}
        <td class="font-mono text-xs text-white font-semibold">${escapeHtml(String(l.fila['PTS'] || 0))}</td>
      </tr>`;
    const dif = usadas.map(([c]) => {
      const a = n(propio.fila, c), b = n(riv.fila, c);
      const d = a === null || b === null ? null : a - b;
      return `<td class="font-mono text-[11px] ${d > 0 ? 'text-green-400' : d < 0 ? 'text-red-400' : 'dato-sec'}">${d === null ? '' : (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d)}</td>`;
    }).join('');
    return `
      <div class="mb-6" id="cuartosPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Cuarto a cuarto</h5>
        <div class="scrollbox"><table class="w-full tabla-cuartos">
          <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
            <th>Equipo</th>${usadas.map(([, r]) => `<th>${r}</th>`).join('')}<th>Final</th></tr></thead>
          <tbody>
            ${fila(propio, riv, true)}
            ${fila(riv, propio, false)}
            <tr><td class="text-[10px] dato-sec">Parcial ${escapeHtml(propio.equipo.nombre)}</td>${dif}<td></td></tr>
          </tbody>
        </table></div>
      </div>`;
  })();

  /* --- Momentum y mapa del partido (2026-10-08) ---
     Salen del paquete de play-by-play del equipo (capa de laboratorio):
     se montan después de pintar, como las otras cards de pbp. Sin la
     capa, no van. */
  /* (`conPbp` y `refPbp` se arman más arriba: el plan de ajuste los usa.) */
  const momentum = conPbp ? `
      <div class="mb-6" id="momentumPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Momentum · evolución del marcador y quintetos en cancha</h5>
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-momentum', ctxPbp)}
      </div>` : '';
  /* Con quién se ganó y con quién se perdió (punto 197). El título va
     adentro de la card, con su `?`. */
  const conQuien = conPbp ? `
      <div class="mb-6" id="conQuienPartido">
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-conquien', ctxPbp)}
      </div>` : '';
  /* Rotaciones minuto a minuto, mapa de calor (punto 156) y la lectura del
     cierre del set y de la pintura rival. */
  const rotaciones = conPbp ? `
      <div class="mb-6" id="rotacionesPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Rotaciones y cargas de minutos · quién estuvo cuando se movió el marcador</h5>
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-rotaciones', ctxPbp)}
      </div>` : '';
  const lectura = conPbp ? `
      <div class="mb-6" id="lecturaPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Lectura táctica · cierre del set y pintura rival</h5>
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-lectura', ctxPbp)}
      </div>` : '';
  /* Los quintetos (punto 97): inicial, de cierre y clutch, justo arriba
     de los box scores. */
  const quintetos = conPbp ? `
      <div class="mb-6" id="quintetosPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Quintetos · inicial, de cierre y clutch</h5>
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-quintetos')}
      </div>` : '';
  /* El reloj de posesión del partido (punto 115): en qué segundo tiró y
     perdió la pelota cada equipo. */
  const relojPartido = conPbp ? `
      <div class="mb-6" id="relojPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Reloj de posesión · cuándo tiró cada equipo</h5>
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-reloj')}
      </div>` : '';
  const mapaPartido = conPbp ? `
      <div class="mb-6" id="mapaTiroPartido">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">Mapa de tiro del partido</h5>
        ${SGADD_PBP.espacioPartido(propio.equipo.nombre, refPbp, 'partido-mapa')}
      </div>` : '';

  /* --- Box scores --- */
  /* El dorsal de ESA noche, de la fila del partido; si la fila no lo trae,
     el del padrón (`torneoDorsal`). */
  const dorsalBox = (j) => {
    const d = SGADD.texto(j['DORSAL']).trim();
    if (/^\d{1,3}$/.test(d)) return '#' + Number(d) + ' ';
    return typeof torneoPrefijoDorsal === 'function' ? torneoPrefijoDorsal(j['NOMBRES'], j['EQUIPO']) : '';
  };
  const boxScore = (lado, desvios, titulo, esRival) => {
    if (!lado || !lado.box.length) {
      return `<div><h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">${escapeHtml(titulo)}</h5>
              <p class="text-xs dato-sec">${esRival ? escapeHtml(equiposSinRival()) + '.' : 'Sin box score cargado para este partido.'}</p></div>`;
    }
    /* El +/- del EQUIPO es el margen del partido, no la suma de la columna:
       con 5 en cancha esa suma da ~5x el margen. Por eso sale de
       SGADD.masMenosEquipo y va en el encabezado, no como fila de totales
       (una fila de totales invitaría justamente a sumar la columna). */
    const margen = SGADD.masMenosEquipo(lado.fila['PTS'],
      lado.rivalFila ? lado.rivalFila['PTS'] : lado.fila['PTSopp']);
    const badgeMargen = margen === null ? '' :
      `<span class="ml-2 font-mono normal-case ${SGADD_UI.claseMasMenos(margen)}"
             title="Margen del partido. El +/- del equipo NO es la suma de los +/- individuales.">
         ${escapeHtml(SGADD.formatear('+/-', margen))}</span>`;
    const cols = SGADD_PARTIDO.COLS_BOX;
    const rot = SGADD_PARTIDO.rotulador(lado.box);
    const filas = desvios.map(d => {
      const j = d.fila;
      const flojo = !d.fiable;
      const dest = d.destacado;
      return `
        <tr class="border-b border-hairline/40 last:border-0 ${flojo ? 'opacity-50 fila-tenue' : ''}
                   ${dest ? (dest.z > 0 ? 'bg-green-400/5' : 'bg-red-400/5') : ''}">
          <td class="py-1.5 pr-3 text-xs whitespace-nowrap ${dest ? 'text-white font-medium' : 'text-white'}">
            ${escapeHtml(dorsalBox(j) + rot(j))}
            ${dest ? `<span class="ml-1 text-[10px] font-mono ${dest.z > 0 ? 'text-green-400' : 'text-red-400'}"
              title="${escapeAttr(dest.clave + ' ' + SGADD.formatear(dest.clave, dest.valor) + ' vs ' + SGADD.formatear(dest.clave, dest.media) + ' de promedio')}">
              ${dest.z > 0 ? '▲' : '▼'}${escapeHtml(dest.clave)}</span>` : ''}
          </td>
          ${cols.map(c => {
            const m = d.marcas[c];
            const marcado = m && m.atipico && d.fiable;
            /* El +/- lleva su propio color tenue: no compite con el marcado
               de atípicos, que es el semáforo fuerte de esta tabla. */
            const base = c === '+/-' ? SGADD_UI.claseMasMenos(j[c]) : 'text-white';
            return `<td class="py-1.5 pr-2 font-mono text-xs ${marcado ? (m.z > 0 ? 'text-green-400 font-medium' : 'text-red-400 font-medium') : base}"
                     ${m ? `title="promedio ${SGADD.formatear(c, m.media)} en ${m.n} partidos"` : ''}>
              ${escapeHtml(SGADD.formatear(c, j[c]))}${marcado ? `<span class="text-[9px] block leading-none">${signoNum(m.delta)}</span>` : ''}
            </td>`;
          }).join('')}
        </tr>`;
    }).join('');

    return `
      <div>
        <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">${escapeHtml(titulo)}${badgeMargen}</h5>
        <div class="scrollbox">
          <table class="w-full">
            <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
              <th class="pb-2 pr-3">Jugador</th>
              ${cols.map(c => `<th class="pb-2 pr-2">${escapeHtml(c)}</th>`).join('')}
            </tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>
      </div>`;
  };

  const notaBox = `
    <p class="text-[11px] dato-sec mt-3 leading-snug">
      Verde y rojo marcan rendimientos atípicos <b>para ese jugador</b>: más de ${SGADD_PARTIDO.Z_ATIPICO}
      desvíos estándar sobre su propio promedio. El número chico debajo es la diferencia contra ese promedio.
      Los atenuados jugaron menos de ${SGADD_PARTIDO.MIN_MINUTOS} minutos.
      <b>+/-</b> es la diferencia de puntos con el jugador en cancha; el que va al lado del título es el
      margen del equipo en el partido, que <b>no</b> es la suma de los individuales (en cancha hay cinco a la vez).
    </p>`;

  /* Los box scores van uno debajo del otro, el propio primero: lado a lado las
     trece columnas no entran y la de +/- quedaba cortada. */
  return `
    <div id="detallePartido">
      ${cabecera}
      ${planHtml}
      ${insight}
      ${!conPbp && riv && typeof SGADD_BOXUI !== 'undefined' ? SGADD_BOXUI.partido(propio, riv) : ''}
      ${focosHtml}
      ${factores}
      ${radarFactores}
      ${avanzadas}
      ${cuartos}
      ${momentum}
      ${conQuien}
      ${rotaciones}
      ${lectura}
      ${perfilesTiro}
      ${relojPartido}
      ${mapaPartido}
      ${quintetos}
      <div class="grid grid-cols-1 gap-6" id="boxScores">
        ${boxScore(propio, a.propios, 'Box score · ' + propio.equipo.nombre)}
        ${riv ? boxScore(riv, a.rivales, 'Box score · ' + riv.equipo.nombre, true) : ''}
      </div>
      ${notaBox}
      ${bloqueRec}
      <footer class="informe-pie solo-imprimir">${SGADD_UI.pieInforme()}</footer>
    </div>`;
}

/* La quinta directriz sin la capa: las pérdidas propias contra las de antes. */
function equiposAlertaPelota(V, propio, previo) {
  if (typeof SGADD_BOXUI === 'undefined') return '';
  let habitual = null;
  try {
    const base = previo ? previo.idx : null;
    const r = base && base.get(propio.equipo.clave) ? base.leer(propio.equipo.clave, 'PePP%') : null;
    habitual = r && typeof r.valor === 'number' ? r.valor : null;
  } catch (e) { habitual = null; }
  const c = SGADD_BOXUI.cuidado(propio, habitual);
  return c ? V.alerta({ tono: c.tono, icono: '🏀', titulo: c.titulo, texto: c.texto }) : '';
}

/* PARTIDO SIN PLAY-BY-PLAY en una categoría que sí tiene la capa: cuando el
   paquete no trae esa noche, `sgadd-pbp.js` avisa y entran los bloques de box
   score en el mismo lugar que en las categorías sin capa. */
function equiposRespaldoBox() {
  const caja = document.getElementById('detallePartido');
  if (!caja || typeof SGADD_BOXUI === 'undefined' || document.getElementById('boxPartido')) return;
  const idx = SGADD_APP.estado.idx;
  const part = idx && EQUIPOS.partido ? idx.partido(EQUIPOS.partido) : null;
  const e = idx && EQUIPOS.equipo ? idx.get(EQUIPOS.equipo.replace(/-/g, ' ')) : null;
  const propio = part && e ? part.lados.find(l => l.equipo.clave === e.clave) : null;
  const riv = propio ? part.lados.find(l => l !== propio) : null;
  const html = SGADD_BOXUI.partido(propio, riv);
  if (!html) return;
  const antes = caja.querySelector('#decisionPartido');
  if (antes) antes.insertAdjacentHTML('afterend', html);
  else caja.insertAdjacentHTML('beforeend', html);
  const plan = caja.querySelector('[data-plan-ajuste]');
  const V = typeof SGADD_RENDIMIENTO !== 'undefined' ? SGADD_RENDIMIENTO.vista : null;
  if (plan && V) plan.insertAdjacentHTML('beforeend', equiposAlertaPelota(V, propio,
    SGADD_APP.idxPrevio ? SGADD_APP.idxPrevio(part.fecha, { temporada: true }) : null));
}

/* ---------------------------------------------------------------------
   PDF del partido · exactamente una hoja A4.

   No reusa el modal del informe de equipo: acá no hay nada que elegir, el
   informe post-partido es siempre el mismo. Un clic y afuera.
   --------------------------------------------------------------------- */
/* El nombre del PDF del post-partido: los dos equipos y la fecha.

   La fecha entra porque es lo ÚNICO que separa la ida de la vuelta contra
   el mismo rival — sin ella los dos informes pisan el mismo archivo. El
   marcador NO entra: el archivo se busca por el cruce, no por el
   resultado, y un nombre con el resultado adentro se vuelve incómodo de
   compartir cuando se perdió. */
function equiposNombrePdfPartido() {
  /* El índice sale de `SGADD_APP.estado`, que es de donde lo lee TODO el
     módulo (`equiposPintar`). `EQUIPOS.idx` está declarado en el estado
     local pero no lo escribe nadie: leerlo devolvía null y el nombre del
     archivo caía al genérico sin ningún síntoma. */
  const idx = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado)
    ? SGADD_APP.estado.idx : null;
  const part = (idx && EQUIPOS.partido) ? idx.partido(EQUIPOS.partido) : null;
  const lados = (part && part.lados) || [];
  /* La condición se normaliza igual que en `equiposCondicionCorta()`: la
     planilla la escribe con mayúsculas y acentos variables. Sin un lado
     marcado LOCAL se cae al primero, que es el orden del cruce. */
  const esLocal = (l) => SGADD.texto(l.fila && l.fila['CONDICION']).toUpperCase() === 'LOCAL';
  const local = lados.find(esLocal) || lados[0];
  const visita = lados.find(l => l !== local);
  return SGADD_UI.nombrePdf('partido', {
    local: local && local.equipo && local.equipo.nombre,
    visitante: visita && visita.equipo && visita.equipo.nombre,
    fecha: part && part.fecha ? SGADD.formatearFecha(part.fecha) : '',
  });
}

function equiposImprimirPartido() {
  /* Los escudos se serializan antes de imprimir: al imprimir, el navegador
     vuelve a resolver el `src` de cada <img> y cualquier fallo ahí los deja
     afuera del PDF sin avisar. Misma utilidad que usan las otras dos
     exportaciones. */
  /* ENCABEZADO, PIE INSTITUCIONAL Y MARCA DE AGUA EN TODAS LAS HOJAS
     (2026-10-09): la misma tabla firmada de las otras cinco exportaciones
     (`<thead>`/`<tfoot>` que Chromium repite). El pie fijo de antes —un
     `position: fixed` colgado del body— en el Chrome del club solo dibujaba
     el «AR». Las reglas de papel del post-partido se ajustaron para no
     tratar a esa tabla como una del informe (index.html). Va ANTES de
     embeber: así el logo del encabezado y del pie también se serializa. */
  SGADD_UI.inyectarPieDeHoja('detallePartido');
  SGADD_UI.embeberImagenes('#detallePartido');
  SGADD_UI.tituloPdf(equiposNombrePdfPartido());
  document.body.classList.add('modo-partido-print');
  /* Los gráficos ya están dibujados con la paleta de PANTALLA: hay que
     reaplicarles la del papel o su leyenda y sus ejes salen en gris
     clarísimo sobre blanco. */
  SGADD_CHARTS.repintarParaPapel();
  setTimeout(() => {
    window.print();
    setTimeout(() => {
      document.body.classList.remove('modo-partido-print');
      SGADD_UI.restaurarImagenes('#detallePartido');
      SGADD_UI.quitarPieDeHoja('detallePartido');
    }, 400);
  }, 250);
}

function signoNum(v) {
  const n = Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1);
  return (v > 0 ? '+' : '') + String(n).replace('.', ',');
}

/* Este módulo es sobre todo render (document/LOGOS) y no se testea en Node
   como un todo — mismo criterio que siempre. Se exportan nada más las
   funciones puras nuevas, para poder testear la generación de etiquetas
   del gráfico de evolución sin mockear el DOM. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { equiposRival, equiposCondicionCorta, equiposEtiquetaEvolucion };
}
