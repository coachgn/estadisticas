/* =====================================================================
   SGADD · Sección DIAGNÓSTICO
   Pinta el resultado de la Fase 0 dentro del index.html.

   Sirve para dos cosas:
     1. Ver que el núcleo funciona contra la planilla real.
     2. Cazar errores de datos ANTES de que aparezcan como guiones en
        una tarjeta sin explicación.

   Convive con la capa de datos vieja del index sin tocarla. Cuando las
   secciones migren a SGADD, la vieja se borra.
   ===================================================================== */

const SGADD_DIAG = {
  planillaId: null,
  /* El TRAMO, no solo la fase: un libro con IDA y VUELTA en la misma
     FASE = REGULAR se colapsa si el índice no se scopea, y el Diagnóstico
     terminaba mostrando una foto que ninguna otra pantalla usa. Medido en
     DEPORTIVO: 373 jugadores acá contra los 208 de la app, porque cada uno
     tiene una fila por torneo. Es el mismo par que elige la barra. */
  torneo: null,
  selloNuevo: null,   // el bloque JSON listo para pegar tras certificar
  fase: 'REGULAR',
  estado: 'inicial',   // inicial | cargando | listo | error
  equipoSel: null,
  datos: null,
};

function buildDiagnostico() {
  const planillas = SGADD.CATALOGO.planillas;
  const activas = planillas.filter(p => p.activo);
  const d = SGADD_DIAG;

  if (!d.planillaId && activas.length) d.planillaId = activas[0].id;

  const opciones = planillas.map(p => `
    <option value="${escapeAttr(p.id)}" ${p.id === d.planillaId ? 'selected' : ''} ${p.activo ? '' : 'disabled'}>
      ${escapeHtml(p.label)}${p.activo ? '' : ' — sin sheetId'}
    </option>`).join('');

  return `
    <section class="space-y-5">
      <div class="card rounded-xl p-4 sm:p-5 border border-hairline">
        <div class="flex flex-col sm:flex-row sm:items-end gap-3">
          <div class="flex-1 min-w-0">
            <label class="block text-[11px] uppercase tracking-wider text-muted font-display mb-1">Planilla</label>
            <select id="diagPlanilla" onchange="diagCambiarPlanilla(this.value)"
              class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm focus:border-accent outline-none">
              ${opciones}
            </select>
          </div>
          <div class="sm:w-56">
            <label class="block text-[11px] uppercase tracking-wider text-muted font-display mb-1">Fase</label>
            <select id="diagFase" onchange="diagCambiarFase(this.value)"
              class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm focus:border-accent outline-none">
              ${diagOpcionesFase()}
            </select>
          </div>
          <button onclick="diagCorrer(true)"
            class="shrink-0 text-xs font-semibold uppercase tracking-wider bg-accent text-base rounded px-5 py-2.5 hover:bg-accentdeep transition-colors">
            Correr
          </button>
        </div>
        <p class="text-[11px] text-muted mt-3">
          ${planillas.filter(p => p.activo).length} de ${planillas.length} planillas con sheetId cargado.
        </p>
      </div>

      <div id="diagResultado">
        ${d.estado === 'inicial' ? diagCartel('Elegí una planilla y apretá Correr.') : ''}
      </div>
    </section>`;
}

/* Los mismos pares que ofrece la barra de la app (`combinacionesTorneoFase`),
   y por el mismo motivo: con dos desplegables el DT podía elegir un par que
   no existe en el libro y quedarse mirando una vista vacía sin saber por qué. */
function diagTramos() {
  const d = SGADD_DIAG;
  if (d.datos && d.datos.tramos && d.datos.tramos.length) return d.datos.tramos;
  return [{ id: 'GENERAL|REGULAR', torneo: 'GENERAL', fase: 'REGULAR', label: 'Fase regular' }];
}

function diagTramoActual() {
  const d = SGADD_DIAG;
  const l = diagTramos();
  const id = (d.torneo || 'GENERAL') + '|' + d.fase;
  return l.find(t => t.id === id) || l[0];
}

function diagOpcionesFase() {
  const act = diagTramoActual();
  return diagTramos().map(t =>
    `<option value="${escapeAttr(t.id)}" ${act && t.id === act.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`
  ).join('');
}

function diagCartel(txt, tono) {
  const color = tono === 'error' ? 'text-red-400' : (tono === 'ok' ? 'text-green-400' : 'text-muted');
  return `<div class="card rounded-xl p-8 border border-hairline text-center ${color} text-sm">${escapeHtml(txt)}</div>`;
}

function diagCambiarPlanilla(id) { SGADD_DIAG.planillaId = id; SGADD_DIAG.datos = null; diagCorrer(); }
/* Escribe los DOS de una sola vez: encadenar dos setters repintaría dos
   veces, y la primera pasada armaría el índice sobre un par intermedio que
   puede no existir en el libro. Es la misma regla que `cambiarTramo()`. */
function diagCambiarFase(id) {
  const t = diagTramos().find(x => x.id === id);
  if (!t) return;
  SGADD_DIAG.torneo = t.torneo;
  SGADD_DIAG.fase = t.fase;
  diagPintar();
}

async function diagCorrer(forzar) {
  const d = SGADD_DIAG;
  const p = SGADD.planilla(d.planillaId);
  const cont = document.getElementById('diagResultado');
  if (!p || !p.sheetId) { if (cont) cont.innerHTML = diagCartel('Esa planilla todavía no tiene sheetId.', 'error'); return; }

  d.estado = 'cargando';
  if (cont) cont.innerHTML = SGADD_UI.cargando('Bajando las 9 hojas de ' + p.label + '…', 'Es la carga más pesada del panel');

  try {
    if (forzar) SGADD.limpiarCache(p.sheetId);
    const t0 = performance.now();
    const { hojas, errores } = await SGADD.cargarCategoria(p.sheetId);
    const ms = Math.round(performance.now() - t0);

    d.datos = {
      hojas, erroresCarga: errores, ms,
      fases: SGADD.fasesDisponibles(hojas),
      tramos: SGADD.combinacionesTorneoFase(hojas),
      /* El guard de TORNEO va en el mismo bloque que el contrato de esquema:
         también es un problema de contrato con el productor (MotorStats), no
         de coherencia entre hojas. Se concatena en vez de abrir una card
         nueva para no renumerar los bloques que el club ya conoce. */
      esquema: SGADD.validarEsquema(hojas).concat(SGADD.validarTorneo(hojas)),
      coherencia: SGADD.validarCoherencia(hojas),
      simetria: SGADD.testSimetria(hojas, d.fase),
      totales: SGADD.testTotales(hojas, d.fase),
      cruces: SGADD.testCrucePartidos(hojas, d.fase),
    };
    /* Abre por el tramo de MAYOR COBERTURA, igual que la barra: en un libro
       sano todos cubren todo y gana el primero, o sea lo de siempre. */
    const act = d.datos.tramos.find(t => t.id === (d.torneo || 'GENERAL') + '|' + d.fase);
    if (!act) {
      const def = SGADD.tramoPorDefecto(d.datos.tramos);
      if (def) { d.torneo = def.torneo; d.fase = def.fase; }
    }
    d.estado = 'listo';
    diagPintar();
  } catch (e) {
    d.estado = 'error';
    if (cont) cont.innerHTML = diagCartel('Falló la carga: ' + (e.message || e), 'error');
  }
}

function diagPintar() {
  const d = SGADD_DIAG;
  const cont = document.getElementById('diagResultado');
  if (!cont || !d.datos) return;

  const { hojas, erroresCarga, ms } = d.datos;
  d.datos.simetria = SGADD.testSimetria(hojas, d.fase);
  d.datos.totales = SGADD.testTotales(hojas, d.fase);
  d.datos.cruces = SGADD.testCrucePartidos(hojas, d.fase);
  /* CON torneo. Sin él, un libro de dos torneos con la misma FASE colapsa
     —los promedios del segundo pisan a los del primero y los jugadores se
     duplican— y el Diagnóstico mostraba un índice que ninguna otra pantalla
     usa. La foto tiene que ser la de la app, o no sirve para auditarla. */
  const idx = SGADD.construirIndice(hojas, { fase: d.fase, torneo: d.torneo });

  const selFase = document.getElementById('diagFase');
  if (selFase) selFase.innerHTML = diagOpcionesFase();

  cont.innerHTML = [
    diagBloqueClub(),
    diagBloqueCompetencia(idx),
    diagBloqueCertificacion(),
    diagBloqueCarga(hojas, erroresCarga, ms),
    diagBloqueEsquema(d.datos.esquema),
    diagBloqueCoherencia(d.datos.coherencia),
    diagBloqueTotales(d.datos.totales, d.datos.cruces),
    diagBloqueSimetria(d.datos.simetria),
    diagBloqueTruncado(idx),
    diagBloqueIndice(idx),
    diagBloqueFicha(idx),
    diagBloqueEquipos(idx),
  ].join('');
}

/* --- 0. Config del club. Primero de todo: si esto está mal, lo demás miente. --- */
function diagBloqueClub() {
  const hay = (typeof CLUB !== 'undefined');
  const st = hay ? CLUB.estado : null;
  const ok = hay && st.cfg;

  const fila = (k, v, tono) => `<tr class="border-b border-hairline/40 last:border-0">
    <td class="py-1.5 pr-3 text-xs text-muted">${escapeHtml(k)}</td>
    <td class="py-1.5 font-mono text-xs ${tono || 'text-ink'}">${escapeHtml(String(v))}</td></tr>`;

  const filas = !hay
    ? fila('Módulo', 'sgadd-club.js NO cargó — el panel usa los valores por defecto', 'text-yellow-400')
    : [
        fila('Club en la URL', st.id || '(ninguno)'),
        fila('Archivo', st.url || 'clubes/' + st.id + '.json'),
        fila('Estado', ok ? 'cargado' : 'NO cargó — usando defaults', ok ? 'text-green-400' : 'text-yellow-400'),
        st.error ? fila('Error', st.error, 'text-red-400') : '',
        ok ? fila('Nombre', st.cfg.nombre) : '',
        ok ? fila('Color', CLUB.TEMA.acento) : '',
        fila('Equipo propio', String(SGADD.CATALOGO.patronEquipoPropio)),
        fila('Planillas', SGADD.CATALOGO.planillas.length + ' (' + SGADD.planillasVisibles({}).length + ' con datos)'),
        fila('Escudos', (typeof LOGOS !== 'undefined' ? (LOGOS.CFG.basePaths || []).join('  →  ') : '—')),
      ].join('');

  return diagCard('0 · Configuración del club',
    ok ? 'Personalizada' : (hay ? 'Valores por defecto' : 'Módulo ausente'),
    `<table class="w-full text-left"><tbody>${filas}</tbody></table>
     <p class="text-[11px] text-muted mt-3 leading-snug">
       El panel funciona sin este archivo: si no carga, usa los valores por defecto y nada se rompe.
       La fila <b>Escudos</b> muestra en qué carpetas busca, en orden.
     </p>
     <div class="mt-4 pt-3 border-t border-hairline">
       <p class="text-[11px] text-muted mb-2 leading-snug">
         Sin manifiesto, cada escudo se busca probando 8 extensiones en 2 carpetas: cientos de pedidos 404.
         Con manifiesto es uno solo. Generalo acá y subilo como
         <code class="text-ink">${escapeHtml((typeof LOGOS !== 'undefined' ? (LOGOS.CFG.basePaths || ['logos/'])[0] : 'logos/') + 'index.json')}</code>.
       </p>
       <button onclick="diagGenerarManifiesto()"
         class="text-xs font-semibold uppercase tracking-wider bg-accent text-base rounded px-4 py-2 hover:bg-accentdeep transition-colors">
         Generar index.json
       </button>
       <pre id="diagManifiesto" class="hidden mt-3 p-3 bg-surface2 rounded text-[11px] font-mono overflow-x-auto max-h-64"></pre>
     </div>`);
}

/* --- 1. Carga --- */
function diagBloqueCarga(hojas, errores, ms) {
  /* Solo las del contrato: el box del rival de un cliente no es una hoja del libro. */
  const leidas = Object.keys(SGADD.ESQUEMA).filter(n => hojas[n]).length;
  const total = Object.keys(SGADD.ESQUEMA).length;
  const filas = Object.keys(SGADD.ESQUEMA).map(n => {
    const h = hojas[n];
    const err = errores.find(e => e.hoja === n);
    return `<tr class="border-b border-hairline/40">
      <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(n)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${h ? h.filas.length : '—'}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${h ? h.cols.length : '—'}</td>
      <td class="py-1.5 text-xs ${h ? 'text-green-400' : 'text-red-400'}">${h ? 'ok' : escapeHtml(err ? err.mensaje : 'no leída')}</td>
    </tr>`;
  }).join('');

  return diagCard('1 · Carga', `${leidas}/${total} hojas · ${ms} ms`, `
    <div class="scrollbox">
      <table class="w-full text-left">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="pb-2 pr-3">Hoja</th><th class="pb-2 pr-3">Filas</th>
          <th class="pb-2 pr-3">Cols</th><th class="pb-2">Estado</th>
        </tr></thead>
        <tbody>${filas}</tbody>
      </table>
    </div>
    <p class="text-[11px] text-muted mt-3">RANKINGS J y RANKINGS E no se bajan a propósito: son bloques apilados, GViz no las puede parsear.</p>`);
}

/* --- 2. Esquema --- */
function diagBloqueEsquema(problemas) {
  const errores = problemas.filter(p => p.nivel === 'error');
  const avisos = problemas.filter(p => p.nivel === 'aviso');

  if (!problemas.length) {
    return diagCard('2 · Contrato de esquema', 'Todo en orden',
      `<p class="text-sm text-green-400">Las 9 hojas tienen todas las columnas esperadas.</p>`);
  }
  const item = (p) => `
    <li class="flex gap-3 py-2 border-b border-hairline/40 last:border-0">
      <span class="shrink-0 w-1 rounded-full ${p.nivel === 'error' ? 'bg-red-400' : 'bg-yellow-400'}"></span>
      <div class="min-w-0">
        <p class="font-mono text-xs ${p.nivel === 'error' ? 'text-red-400' : 'text-yellow-400'}">${escapeHtml(p.hoja)}</p>
        <p class="text-xs text-muted break-words">${escapeHtml(p.mensaje)}</p>
      </div>
    </li>`;

  return diagCard('2 · Contrato de esquema',
    `${errores.length} error${errores.length === 1 ? '' : 'es'} · ${avisos.length} aviso${avisos.length === 1 ? '' : 's'}`,
    `<ul class="max-h-72 overflow-y-auto">${errores.concat(avisos).map(item).join('')}</ul>`);
}

/* --- 0b. Competencia · lo que la config declara contra lo que el libro trae

   El unico lugar donde config y dato pueden contradecirse. La regla de
   `sgadd-config.js` es que la ESTRUCTURA sale del dato, asi que aca no se
   corrige nada: se denuncia. `equiposEsperados` existe justamente para que
   un descuadre salga a los gritos en vez de callado — con 12 declarados y
   13 reales las zonas se corren un puesto y la tabla se ve perfecta.
   -------------------------------------------------------------------- */
function diagBloqueCompetencia(idx) {
  if (typeof SGADD_CONFIG === 'undefined') return '';
  const cfgClub = (typeof CLUB !== 'undefined' && CLUB.cfg) ? CLUB.cfg : null;
  /* Lo VIGENTE, no lo que declara el JSON: si el DT editó desde
     Configuración, el Diagnóstico tiene que auditar ESO. Una auditoría
     que mira otra cosa que la app es el defecto que ya tuvo esta misma
     pantalla con el índice sin torneo (punto 5). */
  const vig = SGADD_CONFIG.vigente(cfgClub, SGADD_CONFIG.clubActivo());
  const comp = vig.config;

  /* Sin bloque no se pinta la card. Es config OPCIONAL: una card diciendo
     'no hay nada configurado' en los dos clubes que no lo usan es ruido
     permanente, y el Diagnostico que avisa siempre se deja de leer. */
  if (!comp) return '';

  const d = SGADD_DIAG;
  const equipos = idx ? idx.lista().length : 0;
  const formato = SGADD_CONFIG.formatoDeTramo(comp, d.torneo, d.fase);
  const problemas = SGADD_CONFIG.validar(comp, {
    torneo: d.torneo, fase: d.fase, equipos: equipos });

  const errores = problemas.filter(p => p.nivel === 'error');
  const avisos = problemas.filter(p => p.nivel === 'aviso');

  const item = (p) => `
    <li class="flex gap-3 py-2 border-b border-hairline/40 last:border-0">
      <span class="shrink-0 w-1 rounded-full ${p.nivel === 'error' ? 'bg-red-400' : 'bg-yellow-400'}"></span>
      <p class="text-xs text-muted break-words min-w-0">${escapeHtml(p.mensaje)}</p>
    </li>`;

  if (!formato) {
    return diagCard('0b · Formato de competencia', 'Sin zonas en este tramo',
      `<p class="text-sm text-muted">El tramo abierto no tiene formato asignado,
       así que la tabla sale sin zonas de color. Es lo esperable en playoffs.</p>` +
      (problemas.length ? `<ul class="mt-3">${problemas.map(item).join('')}</ul>` : ''));
  }

  /* La leyenda se calcula sobre los equipos REALES, no sobre los
     declarados: es la unica forma de que el DT vea donde caen los cortes
     de verdad y no donde deberian caer. */
  const leyenda = SGADD_CONFIG.leyenda(formato, equipos);
  const zonas = leyenda.map(z => `
    <li class="flex items-center gap-2 py-1.5 zona-${escapeAttr(z.tono)}">
      <span class="zona-punto shrink-0"></span>
      <span class="font-mono text-xs text-ink w-16 shrink-0">${z.desde}–${z.hasta}</span>
      <span class="text-xs zona-texto">${escapeHtml(z.label)}</span>
    </li>`).join('');

  const declarados = formato.equiposEsperados;
  const cuadra = !declarados || declarados === equipos;
  const fila = (k, v, tono) => `<tr class="border-b border-hairline/40 last:border-0">
    <td class="py-1.5 pr-3 text-xs text-muted">${escapeHtml(k)}</td>
    <td class="py-1.5 font-mono text-xs ${tono || 'text-ink'}">${escapeHtml(String(v))}</td></tr>`;

  return diagCard('0b · Formato de competencia',
    `${errores.length} error${errores.length === 1 ? '' : 'es'} · ${avisos.length} aviso${avisos.length === 1 ? '' : 's'}`,
    `<div class="grid sm:grid-cols-2 gap-5">
      <table class="w-full"><tbody>
        ${fila('Formato', formato.label)}
        ${fila('Tramo', (d.torneo || 'GENERAL') + ' · ' + d.fase)}
        ${fila('Equipos en el libro', equipos)}
        ${fila('Equipos declarados', declarados === null ? '(no se declara)' : declarados,
               cuadra ? 'text-green-400' : 'text-red-400')}
        ${fila('Orden de la tabla', comp.ordenTabla.join(' › '))}
      </tbody></table>
      <div>
        <p class="text-[11px] uppercase tracking-wider text-muted mb-1">Zonas sobre ${equipos} equipos</p>
        <ul>${zonas || '<li class="text-xs text-muted py-1.5">Ninguna zona alcanza un puesto.</li>'}</ul>
      </div>
    </div>` +
    (problemas.length
      ? `<ul class="mt-4 pt-3 border-t border-hairline">${errores.concat(avisos).map(item).join('')}</ul>`
      : `<p class="text-xs text-green-400 mt-4 pt-3 border-t border-hairline">La configuración y el libro coinciden.</p>`));
}

/* --- 0c. Certificación · lo PROYECTADO contra lo que trae el libro

   El semáforo por tramo. No corrige nada: el dato sigue mandando y acá
   solo se denuncia la divergencia.

   Lo que hace útil a esta card no es "¿el torneo va bien?" sino
   ¿CAMBIÓ ALGO DESPUÉS DE QUE LO DIMOS POR BUENO? Un tramo ya sellado
   se compara contra su propia huella, no contra la proyección: que la
   entrevista dijera 12 equipos y el torneo cerrara con 8 es historia,
   pero que aparezca un partido nuevo en un torneo cerrado es un
   problema hoy.
   -------------------------------------------------------------------- */
const DIAG_SEMAFORO = {
  CERTIFICADO: { icono: '🟢', tono: 'zona-exito',    texto: 'Certificado' },
  EN_CURSO:    { icono: '🟡', tono: 'zona-aviso',    texto: 'En curso' },
  PROYECTADO:  { icono: '🔵', tono: 'zona-positivo', texto: 'Proyectado' },
  DIVERGENTE:  { icono: '🔴', tono: 'zona-peligro',  texto: 'Divergente' },
  /* Hay datos y encajan, pero alguna fecha cae fuera de la ventana. Va
     en amarillo y no en rojo: no hay nada mal calculado, hay algo que
     mirar antes de certificar. */
  DESVIO_CALENDARIO: { icono: '🟡', tono: 'zona-aviso', texto: 'Desvío de calendario' },
  SIN_VINCULO: { icono: '⚪', tono: 'zona-neutro',   texto: 'Sin vincular' },
};

function diagBloqueCertificacion() {
  if (typeof SGADD_CONFIG === 'undefined' || !SGADD_CONFIG.proyeccion) return '';
  const d = SGADD_DIAG;
  const cfgClub = (typeof CLUB !== 'undefined' && CLUB.cfg) ? CLUB.cfg : null;

  /* La categoría se resuelve por la PLANILLA abierta: es el vínculo
     natural entre lo que declara la entrevista y lo que el DT está
     mirando. Sin bloque `torneo` la card no se pinta — misma regla que
     el bloque 0b: una card diciendo 'no hay nada configurado' en los
     clubes que no lo usan es ruido permanente. */
  const proy = SGADD_CONFIG.proyeccion(cfgClub, d.planillaId);

  /* COBERTURA DEL CATÁLOGO. Cada categoría del club es un libro aparte y
     se dan de alta de a una: una planilla nueva puede estar funcionando
     sin que nadie haya declarado su torneo. No falla —simplemente no hay
     nada que contrastar— y por eso hay que decirlo. */
  const planillas = (typeof SGADD !== 'undefined' && SGADD.CATALOGO)
    ? SGADD.CATALOGO.planillas : [];
  const cob = SGADD_CONFIG.cobertura(cfgClub, planillas);

  /* Sin bloque `torneo` el club no usa la preconfiguración y la card no
     se pinta: es config OPCIONAL, igual que las zonas. Pero si SÍ la usa
     y hay libros sin declarar, eso se muestra aunque la planilla abierta
     no tenga proyección. */
  if (!proy && !cob.declarado) return '';

  const huecos = (cob.sinDeclarar.length || cob.sinLibro.length) ? `
    <ul class="mt-3 pt-3 border-t border-hairline">
      ${cob.sinDeclarar.map(x => `<li class="flex gap-2.5 py-1">
        <span class="shrink-0 w-1 rounded-full bg-yellow-400"></span>
        <span class="text-xs text-yellow-400 break-words">La categoría
          <span class="text-ink">${escapeHtml(x.label)}</span> tiene libro conectado pero
          NADIE declaró su torneo: no tiene calendario, ni zonas, ni auditoría.
          Se declara en la pestaña Torneo de Configuración.</span></li>`).join('')}
      ${cob.sinLibro.map(x => `<li class="flex gap-2.5 py-1">
        <span class="shrink-0 w-1 rounded-full bg-red-400"></span>
        <span class="text-xs text-red-400 break-words">La categoría
          <span class="text-ink">${escapeHtml(x.categoria)}</span> apunta a la planilla
          <span class="font-mono">${escapeHtml(x.planilla)}</span>, que no está en el catálogo
          del club. O es un id mal escrito, o la hoja todavía no se conectó.</span></li>`).join('')}
    </ul>` : '';

  /* La planilla abierta no está declarada, pero otras sí: se muestra el
     hueco en vez de no mostrar nada. */
  if (!proy) {
    return diagCard('0c · Certificación del torneo',
      cob.cubiertas.length + ' de ' + (cob.cubiertas.length + cob.sinDeclarar.length) + ' con torneo declarado',
      `<p class="text-sm text-muted">La categoría abierta no tiene torneo declarado,
       así que no hay nada que auditar en ella.</p>` + huecos);
  }

  const hojas = d.datos ? d.datos.hojas : null;
  const tramosLibro = (hojas && typeof SGADD !== 'undefined')
    ? SGADD.combinacionesTorneoFase(hojas) : [];

  /* Se construye el índice de CADA tramo vinculado, y solo de esos:
     armar un índice no es gratis y los no vinculados no se auditan. */
  const cache = {};
  const idxDe = (clave) => {
    if (!hojas || !clave) return null;
    if (cache[clave] !== undefined) return cache[clave];
    const p = String(clave).split('|');
    try {
      cache[clave] = SGADD.construirIndice(hojas, { torneo: p[0], fase: p[1] || 'REGULAR' });
    } catch (e) { cache[clave] = null; }
    return cache[clave];
  };

  const filas = SGADD_CONFIG.auditar(proy, idxDe, { tramosDelLibro: tramosLibro });
  const cuenta = {};
  filas.forEach(f => { cuenta[f.estado] = (cuenta[f.estado] || 0) + 1; });

  const item = (f) => {
    const sem = DIAG_SEMAFORO[f.estado] || DIAG_SEMAFORO.SIN_VINCULO;
    /* El botón de certificar solo aparece cuando el tramo está COMPLETO
       y sin sello. Certificar a mitad de camino sellaría una foto que va
       a cambiar mañana. */
    const puede = f.certificable && !f.sello;
    return `
      <li class="py-2.5 border-b border-hairline/40 last:border-0 ${sem.tono}">
        <div class="flex items-center gap-2.5 flex-wrap">
          <span aria-hidden="true">${sem.icono}</span>
          <span class="text-xs text-ink font-medium">${escapeHtml(f.label)}</span>
          <span class="text-[10px] uppercase tracking-wider zona-texto">${sem.texto}</span>
          ${f.clave ? `<span class="font-mono text-[10px] text-muted">${escapeHtml(f.clave)}</span>` : ''}
          ${puede ? `<button onclick="diagCertificar('${escapeAttr(f.id)}')"
            class="ml-auto text-[10px] uppercase tracking-wider border border-hairline rounded px-2 py-1 text-muted hover:text-ink hover:border-ink/40">
            Certificar</button>` : ''}
        </div>
        <p class="text-[11px] text-muted mt-1 break-words">${escapeHtml(f.detalle)}</p>
      </li>`;
  };

  const resumen = Object.keys(cuenta)
    .map(k => (DIAG_SEMAFORO[k] || {}).icono + ' ' + cuenta[k]).join(' · ');

  return diagCard('0c · Certificación del torneo', resumen,
    `<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-3 text-[11px] text-muted">
      <span>Cliente <span class="text-ink">${escapeHtml(proy.cliente || '—')}</span></span>
      <span>Categoría <span class="text-ink">${escapeHtml(proy.categoria.label)}</span></span>
      ${proy.declaradoEl ? `<span>Declarado el <span class="text-ink font-mono">${escapeHtml(proy.declaradoEl)}</span></span>` : ''}
      ${proy.declaradoPor ? `<span>${escapeHtml(proy.declaradoPor)}</span>` : ''}
    </div>
    <ul>${filas.map(item).join('') ||
      '<li class="text-xs text-muted py-2">Esta categoría no declara tramos.</li>'}</ul>
    <p class="text-[11px] text-muted mt-3">El dato manda siempre: acá solo se contrasta. 
      Un tramo ya certificado se compara contra su propia huella, no contra lo proyectado.</p>` +
    huecos +
    (SGADD_DIAG.selloNuevo
      ? `<pre class="scrollbox bg-surface2 border border-hairline rounded p-3 mt-3 text-[11px] font-mono text-ink overflow-x-auto whitespace-pre">${
          escapeHtml(SGADD_DIAG.selloNuevo)}</pre>` : ''));
}

/**
 * Sella un tramo y deja el bloque listo para pegar en el JSON.
 *
 * NO escribe nada por su cuenta: el panel es estático y el sello va al
 * JSON del club, commiteado. Certificar es un hito administrativo que el
 * resto del cuerpo técnico tiene que ver, y el historial de git es
 * justamente la trazabilidad que pide una auditoría.
 */
function diagCertificar(tramoId) {
  const d = SGADD_DIAG;
  const cfgClub = (typeof CLUB !== 'undefined' && CLUB.cfg) ? CLUB.cfg : null;
  const proy = SGADD_CONFIG.proyeccion(cfgClub, d.planillaId);
  if (!proy || !d.datos) return;
  const t = proy.categoria.tramos.find(x => x.id === tramoId);
  if (!t || !t.clave) return;
  const p = String(t.clave).split('|');
  const idx = SGADD.construirIndice(d.datos.hojas, { torneo: p[0], fase: p[1] || 'REGULAR' });
  const sello = SGADD_CONFIG.certificar(idx);
  if (!sello) return;
  d.selloNuevo = '"certificacion": {' + '\n  "' + tramoId + '": ' +
    JSON.stringify(sello) + '\n}';
  if (navigator.clipboard) navigator.clipboard.writeText(d.selloNuevo).catch(() => {});
  diagPintar();
}

/* --- 2b. Coherencia entre hojas --- */
function diagBloqueCoherencia(res) {
  const fallan = res.filter(r => r.nivel === 'error').length;
  const filas = res.map(r => {
    const color = r.nivel === 'ok' ? 'text-green-400' : 'text-red-400';
    return `<tr class="border-b border-hairline/40">
      <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(r.par)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${r.a}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${r.b}</td>
      <td class="py-1.5 text-xs ${color}">${escapeHtml(r.mensaje)}</td>
    </tr>`;
  }).join('');
  return diagCard('2b · Coherencia entre hojas',
    fallan ? fallan + ' desajuste(s)' : 'Todo cuadra',
    `<div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-2 pr-3">Par</th><th class="pb-2 pr-3">A</th>
        <th class="pb-2 pr-3">B</th><th class="pb-2"></th>
      </tr></thead><tbody>${filas}</tbody></table></div>
    <p class="text-[11px] text-muted mt-3">Cada hoja de promedios y su acumulado tienen que traer las mismas filas. Cada partido, sus dos equipos.</p>`);
}

/* --- 3. Invariantes exactos --- */
function diagBloqueTotales(res, cruces) {
  const fallan = res.concat(cruces || []).filter(r => r.nivel === 'error').length;
  const filas = res.map(r => {
    const color = r.nivel === 'ok' ? 'text-green-400' : (r.nivel === 'error' ? 'text-red-400' : 'text-yellow-400');
    return `<tr class="border-b border-hairline/40">
      <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(r.par)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${r.propio !== undefined ? r.propio.toFixed(0) : '—'}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${r.rival !== undefined ? r.rival.toFixed(0) : '—'}</td>
      <td class="py-1.5 text-xs ${color}">${escapeHtml(r.mensaje)}</td>
    </tr>`;
  }).join('');
  return diagCard('3 · Invariantes exactos (totales)',
    fallan ? fallan + ' roto(s)' : 'Los totales cierran exacto',
    `<div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-2 pr-3">Invariante</th><th class="pb-2 pr-3">Σ A</th>
        <th class="pb-2 pr-3">Σ B</th><th class="pb-2"></th>
      </tr></thead><tbody>${filas}</tbody></table></div>
    <h5 class="font-display uppercase tracking-wide text-xs text-accent mt-5 mb-2">Cruce partido por partido</h5>
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-2 pr-3">Columna</th><th class="pb-2 pr-3">Partidos</th>
        <th class="pb-2 pr-3">Fallan</th><th class="pb-2"></th>
      </tr></thead><tbody>${(cruces || []).map(c => `
        <tr class="border-b border-hairline/40">
          <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(c.par)}</td>
          <td class="py-1.5 pr-3 font-mono text-xs">${c.propio !== undefined ? c.propio : '—'}</td>
          <td class="py-1.5 pr-3 font-mono text-xs">${c.rival !== undefined ? c.rival : '—'}</td>
          <td class="py-1.5 text-xs ${c.nivel === 'ok' ? 'text-green-400' : 'text-red-400'}">${escapeHtml(c.mensaje)}</td>
        </tr>`).join('')}</tbody></table></div>
    <p class="text-[11px] text-muted mt-3">Sobre totales no hay tolerancia: si no da idéntico, hay un partido mal cargado. El cruce por partido es todavía más fino — caza dos errores que se compensen entre sí.</p>`);
}

/* --- 3b. Simetría (promedios) --- */
function diagBloqueSimetria(res) {
  const fallan = res.filter(r => r.nivel === 'error').length;
  const filas = res.map(r => {
    const color = r.nivel === 'ok' ? 'text-green-400' : (r.nivel === 'error' ? 'text-red-400' : 'text-yellow-400');
    return `<tr class="border-b border-hairline/40">
      <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(r.par)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${r.propio !== undefined ? r.propio.toFixed(3) : '—'}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${r.rival !== undefined ? r.rival.toFixed(3) : '—'}</td>
      <td class="py-1.5 pr-3 font-mono text-xs ${color}">${r.dif !== undefined ? (r.dif > 0 ? '+' : '') + r.dif.toFixed(3) : '—'}</td>
      <td class="py-1.5 text-xs ${color}">${escapeHtml(r.mensaje)}</td>
    </tr>`;
  }).join('');

  return diagCard('3b · Simetría de liga (promedios)',
    fallan ? fallan + ' par(es) no cierran' : 'Los datos cierran',
    `<div class="scrollbox">
      <table class="w-full text-left">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="pb-2 pr-3">Par</th><th class="pb-2 pr-3">Propio</th>
          <th class="pb-2 pr-3">Rival</th><th class="pb-2 pr-3">Dif</th><th class="pb-2"></th>
        </tr></thead><tbody>${filas}</tbody>
      </table>
    </div>
    <p class="text-[11px] text-muted mt-3">En una liga cerrada, lo que un equipo hace es lo que otro sufre. Si un par no cierra, hay partidos mal cargados.</p>`);
}


/* --- 6. Box scores truncados · el dato de origen, no una fórmula ---

   Ningún invariante del bloque 3 lo puede ver: `Σ PTS = Σ PTSopp` cierra
   igual, porque lo que falta no es el marcador sino las acciones. */
function diagBloqueTruncado(idx) {
  const r = SGADD.detectarBoxTruncado(idx);
  if (!r || !r.n) return '';
  const n1 = (v) => (typeof v === 'number' && isFinite(v)) ? v.toFixed(1).replace('.', ',') : '—';
  const n2 = (v) => (typeof v === 'number' && isFinite(v)) ? v.toFixed(2).replace('.', ',') : '—';
  const filas = r.filas.map(f => `<tr class="border-b border-hairline/40">
      <td class="py-1.5 pr-3 font-mono text-xs">${escapeHtml(f.fechaTexto || '')}</td>
      <td class="py-1.5 pr-3 text-xs">${escapeHtml(f.nombre)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-red-400">${n1(f.pace)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-red-400">${n2(f.ppp)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${f.tci === null ? '—' : f.tci}</td>
      <td class="py-1.5 pr-3 font-mono text-xs">${f.pp === null ? '—' : f.pp}</td>
      <td class="py-1.5 text-xs text-muted">${escapeHtml(f.partido)}</td>
    </tr>`).join('');

  const vara = `<p class="text-[11px] text-muted mt-3 leading-snug">
      Marca la fila que sale <b>lenta y eficientísima a la vez</b>: PACE por debajo del
      ${Math.round(r.cortePace * 100)} % de la mediana de la liga (${n1(r.medianas.pace)} →
      corte ${n1(r.cortes.pace)}) <b>y</b> PPP por encima del ${Math.round(r.cortePpp * 100)} %
      (${n2(r.medianas.ppp)} → corte ${n2(r.cortes.ppp)}). Las dos juntas: un partido rápido y
      goleador cruza una sola y no tiene nada roto.
      Sobre ${r.n} filas equipo-partido de este tramo.</p>
    <p class="text-[11px] text-muted mt-2 leading-snug">El panel <b>no excluye</b> esos partidos:
      sacarlos sería reescribir el torneo. La corrección va en el box score de origen o en MotorStats.</p>`;

  if (!r.filas.length) {
    return diagCard('6 · Box scores truncados', 'Sin registro parcial',
      `<p class="text-xs text-green-400">Ninguna fila sale lenta y eficientísima a la vez: el registro de acciones acompaña al marcador.</p>` + vara);
  }
  return diagCard('6 · Box scores truncados',
    r.filas.length + ' fila(s) · ' + r.partidos.length + ' partido(s)',
    `<p class="text-xs text-red-400 mb-2">Estos partidos presentan <b>registro parcial de acciones</b>:
      el marcador está cargado y los tiros, las pérdidas o los rebotes no. Sus ORTG, DRTG y PACE
      —y los promedios de temporada de esos equipos— salen distorsionados.</p>
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-2 pr-3">Fecha</th><th class="pb-2 pr-3">Equipo</th>
        <th class="pb-2 pr-3">PACE</th><th class="pb-2 pr-3">PPP</th>
        <th class="pb-2 pr-3">TCI</th><th class="pb-2 pr-3">PP</th>
        <th class="pb-2">Partido</th>
      </tr></thead><tbody>${filas}</tbody></table></div>` + vara);
}
/* --- 4. Índice --- */
function diagBloqueIndice(idx) {
  const equipos = idx.lista();
  const propio = equipos.find(e => SGADD.esEquipoPropio(e.clave));
  const conFactores = equipos.filter(e => e.factores).length;
  const partidos = idx.liga.partidos;
  const jug = idx.liga.jugadores ? idx.liga.jugadores.length : 0;
  const jugCal = idx.liga.jugadoresCalificados ? idx.liga.jugadoresCalificados.length : 0;

  const dato = (l, v, extra) => `
    <div class="bg-surface2/50 rounded-lg p-3">
      <p class="text-[10px] uppercase tracking-wider text-muted font-display">${escapeHtml(l)}</p>
      <p class="font-display text-2xl text-accent leading-tight">${escapeHtml(String(v))}</p>
      ${extra ? `<p class="text-[10px] text-muted">${escapeHtml(extra)}</p>` : ''}
    </div>`;

  const alertaMuestra = idx.liga.muestraSuficiente ? '' : `
    <div class="mt-4 rounded-lg border border-yellow-400/40 bg-yellow-400/5 p-3">
      <p class="text-xs text-yellow-400 font-display uppercase tracking-wide mb-1">Muestra insuficiente</p>
      <p class="text-[11px] text-muted leading-snug">
        El PJ mediano es ${idx.liga.pjMediano} y el mínimo razonable es ${idx.liga.PJ_MINIMO}.
        Con tan pocos partidos, la mediana de la liga y los percentiles no distinguen una debilidad
        estructural de un mal día. Los números se muestran igual, pero no los uses para decidir todavía.
      </p>
    </div>`;

  const avisos = idx.avisos.length
    ? `<p class="text-[11px] text-yellow-400 mt-3">${idx.avisos.map(escapeHtml).join(' · ')}</p>` : '';

  const propioTxt = propio
    ? `Detectado: <span class="text-accent">${escapeHtml(propio.nombre)}</span>`
    : `<span class="text-yellow-400">No se encontró ningún equipo que matchee /RECONQUISTA/</span>`;

  return diagCard('4 · Índice', 'Fase ' + idx.fase, `
    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      ${dato('Equipos', equipos.length)}
      ${dato('Con 4F', conFactores, conFactores === equipos.length ? 'cruce completo' : 'faltan cruces')}
      ${dato('Partidos', partidos, idx.liga.filasPartido + ' filas equipo-partido')}
      ${dato('Jugadores', jug)}
      ${dato('Califican', jugCal, idx.liga.minJugador !== null ? 'MIN ≥ ' + idx.liga.minJugador.toFixed(2) : 'sin umbral')}
      ${dato('PJ mediano', idx.liga.pjMediano, 'rango ' + idx.liga.pjMin + '–' + idx.liga.pjMax)}
    </div>
    <p class="text-xs text-muted mt-3">Equipo propio · ${propioTxt}</p>
    ${alertaMuestra}
    ${avisos}`);
}

/* --- 5. Ficha · ahora armada con SGADD_UI --- */
function diagBloqueFicha(idx) {
  const equipos = idx.lista();
  const propio = equipos.find(e => SGADD.esEquipoPropio(e.clave)) || equipos[0];
  if (!propio) return '';

  const hero = ['NET RTNG', 'RTNG OFF', 'RTNG DEF', 'eFG%', 'AST-PP', 'RO%']
    .map(k => SGADD_UI.statCard(idx.leer(propio.clave, k), { ranking: idx.ranking(propio.clave, k) }))
    .join('');

  const vistas = ['factores-of', 'factores-def', 'distribucion-plays']
    .map(id => SGADD_UI.metricTable(idx.leerVista(propio.clave, id)))
    .join('');

  /* Contraste ponderado vs promedio simple: la razón por la que los
     factores defensivos ya no salen de PROMEDIOS 4F. */
  const comparacion = ['eFG Opp%', 'PP Opp%', 'RTL Opp%', 'RO Opp%'].map(k => {
    const pond = propio.ponderado ? propio.ponderado[k] : null;
    const simple = propio.factores ? propio.factores[k] : null;
    const dif = (pond !== null && simple !== null && simple !== undefined) ? (pond - simple) : null;
    return `<tr class="border-b border-hairline/40 last:border-0">
      <td class="py-1.5 pr-3 text-xs">${escapeHtml(SGADD.metrica(k).label)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-ink">${escapeHtml(SGADD.formatear(k, pond))}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-muted">${escapeHtml(SGADD.formatear(k, simple))}</td>
      <td class="py-1.5 font-mono text-xs ${dif === null ? 'text-muted' : Math.abs(dif) > 0.005 ? 'text-yellow-400' : 'text-muted'}">
        ${dif === null ? '—' : (dif > 0 ? '+' : '') + (dif * 100).toFixed(2) + ' pp'}
      </td>
    </tr>`;
  }).join('');

  return diagCard('5 · Ficha de ' + propio.nombre,
    'n = ' + idx.liga.n + ' equipos · PJ ' + (propio.pj || 0) + (idx.liga.muestraSuficiente ? '' : ' · muestra floja'), `
    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">${hero}</div>
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">${vistas}</div>

    <h5 class="font-display uppercase tracking-wide text-xs text-accent mt-6 mb-2">Ponderado vs promedio simple</h5>
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-1 pr-3">Factor defensivo</th>
        <th class="pb-1 pr-3">Calculado</th>
        <th class="pb-1 pr-3">PROMEDIOS 4F</th>
        <th class="pb-1">Dif</th>
      </tr></thead><tbody>${comparacion}</tbody></table></div>
    <p class="text-[10px] text-muted mt-2 leading-snug">
      El calculado sale de sumar el box score del rival en cada partido (join por PARTIDO) y sacar el ratio
      sobre los totales, igual que el lado ofensivo. El de PROMEDIOS 4F promedia los ratios partido a partido:
      un partido de 40 tiros pesa igual que uno de 70.
    </p>`);
}

/* Grilla de escudos: primera pieza reusable de la sección Equipos. */
function diagBloqueEquipos(idx) {
  return diagCard('6 · Selector de equipos', idx.lista().length + ' equipos',
    SGADD_UI.teamPicker(idx.lista(), { onClick: 'diagVerEquipo', seleccionado: SGADD_DIAG.equipoSel }));
}

function diagVerEquipo(clave) {
  SGADD_DIAG.equipoSel = clave;
  diagPintar();
}

function diagCard(titulo, subtitulo, cuerpo) {
  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline mb-5">
      <div class="flex items-baseline justify-between gap-3 mb-3 pb-3 border-b border-hairline">
        <h4 class="font-display uppercase tracking-wide text-sm text-ink">${escapeHtml(titulo)}</h4>
        <span class="text-[11px] text-muted font-mono shrink-0">${escapeHtml(subtitulo || '')}</span>
      </div>
      ${cuerpo}
    </div>`;
}


/** Vuelca el manifiesto de escudos para copiar y pegar. */
function diagGenerarManifiesto() {
  const pre = document.getElementById('diagManifiesto');
  if (!pre || typeof LOGOS === 'undefined') return;
  const txt = LOGOS.generarManifiesto();
  pre.textContent = txt;
  pre.classList.remove('hidden');
  if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
}
