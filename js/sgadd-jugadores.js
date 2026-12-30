/* =====================================================================
   SGADD · Sección JUGADORES

   Ruta:  #/<planilla>/<fase>/jugadores/<jugador>/<tab>
   Ej:    #/primera-clausura-2026/REGULAR/jugadores/moreira-pedro--atenas-a/general

   Misma estructura que Equipos, ya probada: grilla → ficha → tabs.

   DECISIÓN: la clave de un jugador es NOMBRE + EQUIPO (no el nombre solo).
   Hay dos jugadores homónimos de equipos distintos que hoy mezclan sus
   estadísticas en SGADD.statJugador() — deuda técnica conocida y
   postergada (ver CLAUDE.md). Esta clave compuesta no arregla eso, pero
   evita que ADEMÁS la navegación de la grilla abra la ficha equivocada.

   Tabs de esta entrega: General, Tiro, Evolución, Partidos. Rol (uso
   detallado) y Comparar (contra otro jugador o el JUGADOR TIPO) quedan
   para la próxima vuelta.

   ROL POR MINUTOS: clasificación categórica ESTRICTA (no percentiles, no
   heurístico "titular/suplente"). Se define por bandas fijas de MIN de
   promedio, iguales para cualquier liga.

   ADN DEL JUGADOR: motor de arquetipos y jerarquía técnica, adaptado del
   `obtenerSintesisPerfil(dataI)` que ya usa el club en otros tableros.
   Regla del proyecto: donde esa lógica original usaba VAL (índice
   compuesto), acá se usa PLAYS — VAL está deliberadamente afuera del box
   score de SGADD (ver punto 4 del CLAUDE.md), PLAYS da el mismo contexto
   de volumen de forma más legible.
   ===================================================================== */

const JUGADORES = {
  planillaId: null,
  fase: 'REGULAR',
  jugador: null,        // slug del jugador abierto
  tab: 'general',
  filtroEquipo: null,   // clave del equipo elegido en el picker, o null
  metricaEvolucion: 'PTS',
  rankingAbierto: 'produccion',
  /* 'promedio' | 'total' — por partido o el total de la fase. */
  rankingModo: 'promedio',
  /* La ventana de las dos tablas de ranking (v391): 0 = temporada, o los
     últimos 4, 6 o 10 partidos de cada equipo. */
  rankingVentana: 0,
  /* null = usar el umbral de la liga (MIN del JUGADOR TIPO). El DT puede
     bajarlo para ver especialistas de pocos minutos. */
  rankingMinManual: null,
  /* Orden de la tabla abierta. null = el de la propia tabla (la métrica
     que define el top). Se resetea al cambiar de tab: un orden por RD
     arrastrado a la tabla de triples no significa nada. */
  /* CONTRA QUIÉN se comparan las tres cards de referencia. Es UNO solo
     para las tres a propósito: el pedido lo llamó «unificado», y tener
     Tiro contra pares y Uso contra la liga entera daría dos lecturas del
     mismo jugador en la misma ficha. */
  refModo: 'pares',      // 'pares' | 'global'

  rankingOrdenPor: null,
  rankingOrdenDir: 'desc',

  /* EL RANKING DEL PLANTEL LLEVA SU PROPIO ESTADO, no comparte el de la
     liga. Son dos preguntas distintas —«quién manda en la liga» y «cómo se
     reparte esto adentro del equipo»— y arrastrar el orden de una a la
     otra deja al DT mirando un cuadro que no pidió.

     VA DECLARADO Y NO IMPLÍCITO. Andaba sin estar acá —los setters lo
     creaban al vuelo y los lectores caían a 'promedio' por `undefined`—
     pero una clave de estado que no figura en el objeto es de las que se
     pierden en la próxima edición sin que nadie lo note. */
  plantelRankingAbierto: 'produccion',
  top3Abierto: false,   // la card TOP 3 del plantel arranca minimizada
  partidosFiltro: 'todos',  // la pill activa de la pestaña Partidos
  partidosFiltroDe: null,   // de qué jugador es: cambiar de ficha lo resetea
  plantelRankingModo: 'promedio',
  plantelRankingOrdenPor: null,
  plantelRankingOrdenDir: 'desc',
};

/* =====================================================================
   RANKINGS TOP 20 DE LA LIGA

   Réplica calculada en el cliente de la hoja `RANKINGS J`, que está
   excluida del ESQUEMA a propósito (no es una tabla: son bloques
   apilados con encabezados repetidos y GViz devuelve basura — ver punto 3
   de CLAUDE.md). Misma idea que `sgadd-rankings.js` hace con RANKINGS E.

   `orden` es la métrica que decide QUIÉN entra al top 20; las columnas se
   muestran completas para cada uno de esos veinte. No se rankea columna
   por columna como en la planilla: un top 20 por PTS donde además cada
   celda trae su propio puesto se vuelve ilegible en pantalla chica.
   ===================================================================== */

const JUGADORES_TOP_N = 20;

const JUGADORES_RANKINGS = [
  /* `+/-` va como columna pero NUNCA como `orden`: el top 20 de esta tabla
     tiene que seguir siendo el de puntos. El +/- depende tanto del resto del
     quinteto que ordenar por él daría un ranking del equipo disfrazado de
     ranking de jugadores. */
  { id: 'produccion', titulo: 'Participación y puntos', orden: 'PTS',
    cols: ['PJ', 'MIN', 'PTS', 'PLAYS', 'PPP', '+/-'] },
  { id: 'eficiencia', titulo: 'Eficiencia', orden: 'eFG%',
    cols: ['PJ', 'MIN', 'USG%', 'eFG%', 'TS%', 'RTL%'] },
  { id: 'tiro', titulo: 'Tiro de campo', orden: 'TCI',
    cols: ['PJ', 'MIN', 'PTS', 'TC%', 'TCC', 'TCI'] },
  { id: 't2', titulo: 'Tiro de 2', orden: 'T2I',
    cols: ['MIN', 'PT2%', 'T2%', 'T2C', 'T2I', 'PPT2'] },
  { id: 't3', titulo: 'Tiro de 3', orden: 'T3I',
    cols: ['MIN', 'PT3%', 'T3%', 'T3C', 'T3I', 'PPT3'] },
  { id: 'libres', titulo: 'Tiros libres', orden: 'T1I',
    cols: ['MIN', 'PT1%', 'T1%', 'T1C', 'T1I', 'PPT1'] },
  /* Las dos nuevas de esta vuelta. */
  { id: 'rebotes', titulo: 'Rebotes', orden: 'RO',
    cols: ['MIN', 'RO', 'RD', 'RT'],
    nota: 'Ordenado por rebote ofensivo: es el que genera segundas chances y el que hay que salir a bloquear.' },
  { id: 'creacion', titulo: 'Creación y disciplina', orden: 'AST-PP',
    cols: ['MIN', 'AST-PP', 'AST%', 'FC', 'FR'],
    nota: 'AST-PP es la métrica que más separa a un conductor real de uno que solo tiene la pelota.' },
];

/** Umbral de minutos vigente: el manual si lo hay, si no el de la liga. */
/* Columnas que cambian entre promedio y total; el resto es una tasa y no
   se acumula. Es la misma lista que usa el plantel de Equipos, repetida
   acá a propósito: los dos módulos son independientes y `sgadd-equipos.js`
   no exporta nada que `sgadd-jugadores.js` pueda leer sin invertir la
   dependencia, que hoy va en un solo sentido. Hay un test que falla si las
   dos listas dejan de coincidir. */
const RANKING_ACUMULABLES = ['MIN', 'PTS', 'PLAYS', 'PJ', 'RT', 'RD', 'RO',
  'AST', 'PR', 'PP', 'TC', 'TR', 'FC', 'FR', 'VAL',
  'T2C', 'T2I', 'T3C', 'T3I', 'T1C', 'T1I', 'TCC', 'TCI'];

function jugadoresUmbralRanking(idx) {
  if (typeof JUGADORES.rankingMinManual === 'number') return JUGADORES.rankingMinManual;
  return (idx.liga && typeof idx.liga.minJugador === 'number') ? idx.liga.minJugador : 0;
}

/**
 * Top N de la liga para un grupo de ranking. Puro: no toca el DOM ni el
 * estado global salvo para leer el umbral, que se puede pasar por
 * `opciones.umbral` para poder testearlo sin tocar `JUGADORES`.
 */
function jugadoresRanking(idx, id, opciones) {
  const o = opciones || {};
  const g = JUGADORES_RANKINGS.find(x => x.id === id);
  if (!g || !idx || !idx.liga) return null;

  const umbral = (typeof o.umbral === 'number') ? o.umbral : jugadoresUmbralRanking(idx);
  const topN = o.topN || JUGADORES_TOP_N;

  /* EL UNIVERSO ES UN PARÁMETRO, no siempre la liga entera. Con `pool` se
     puede rankear el plantel de un solo equipo sin duplicar una línea del
     motor: el criterio de selección, el desempate, los nulos al fondo y la
     mediana del propio top valen igual adentro de un plantel que adentro
     de la liga. Dos motores que ordenen distinto es lo que este proyecto
     ya se comió con el rol funcional (CLAUDE.md, punto 8). */
  const universo = o.pool || (idx.liga.jugadores || []);
  const ambito = o.ambito === 'plantel' ? 'plantel' : 'liga';

  /* El valor de orden sale del mismo extractor que las celdas, para que
     no pueda pasar que la tabla ordene por una cosa y muestre otra.

     En modo `total` las CUENTAS se leen del acumulado que el índice cuelga
     de cada jugador; las tasas no cambian, porque una tasa acumulada es la
     misma tasa. Y como el extractor es el mismo que usa la selección del
     top N, el ranking de totales es de verdad el de los máximos anotadores
     de la fase y no el de los que más promedian: son dos preguntas
     distintas y cada modo contesta la suya. */
  const modo = (o.modo === 'total') ? 'total' : 'promedio';
  const crudo = (j, k) => (modo === 'total' && RANKING_ACUMULABLES.indexOf(k) >= 0
    && j.__acum && j.__acum[k] !== undefined) ? j.__acum[k] : j[k];
  const valor = (j, k) => (k === 'RT')
    ? (modo === 'total' && j.__acum ? jugadoresRT(j.__acum) : jugadoresRT(j))
    : (typeof crudo(j, k) === 'number' && isFinite(crudo(j, k))) ? crudo(j, k) : null;

  /* El umbral es de MINUTOS POR PARTIDO y se compara siempre contra el
     promedio, incluso en modo total: en totales un suplente con 12
     partidos cortos supera en minutos a un titular con 4, y el filtro
     dejaría entrar justo a los que vino a excluir. */
  const elegibles = universo.filter(j => {
    const m = (typeof j['MIN'] === 'number' && isFinite(j['MIN'])) ? j['MIN'] : null;
    return m !== null && m >= umbral && valor(j, g.orden) !== null;
  });

  /* Dos pasos separados a propósito:
       1. QUIÉN entra al top N — siempre por la métrica del grupo. Eso es
          lo que define "el top 20 de rebotes"; si el orden de pantalla
          cambiara la selección, al ordenar por RD dejaría de ser el top
          de rebotes y pasaría a ser otro cuadro.
       2. CÓMO se muestran esos N — el orden que elija el usuario en la
          cabecera. Por defecto, el mismo del grupo. */
  const ordenados = elegibles.slice().sort((a, b) => valor(b, g.orden) - valor(a, g.orden));
  const top = ordenados.slice(0, topN);

  const ordenPor = (o.ordenPor && g.cols.indexOf(o.ordenPor) !== -1) ? o.ordenPor : g.orden;
  const dir = (o.dir === 'asc') ? 'asc' : 'desc';
  const signo = dir === 'asc' ? 1 : -1;
  top.sort((a, b) => {
    const va = valor(a, ordenPor), vb = valor(b, ordenPor);
    /* Los nulos siempre al fondo, ordene como ordene: un "—" arriba de
       todo en orden ascendente parece el mejor y es el que no tiene dato. */
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * signo;
  });

  /* LAS COLUMNAS SON UN PARÁMETRO, igual que el universo.

     Por defecto son las del grupo —que es lo que pinta la pantalla— pero
     la exportación a PDF deja elegir métricas de VARIOS grupos, y sin
     esto el resultado traía las celdas de UNO solo: el PDF salía con las
     seis del grupo abierto y las otras veintinueve en «—». Lo cazó el
     render de papel, no la suite: las columnas estaban, con guiones.

     Se resuelven con el MISMO extractor que la pantalla. Un segundo
     camino para leer una celda es el bug del rol funcional (punto 8). */
  const columnas = (Array.isArray(o.cols) && o.cols.length)
    ? o.cols.filter(k => typeof k === 'string')
    : g.cols;

  const filas = top.map((j, i) => {
    const celdas = {};
    columnas.forEach(k => { celdas[k] = valor(j, k); });
    /* La de ORDEN entra siempre, aunque no se muestre: la usa el
       desempate y el anillo de la mediana. */
    if (celdas[g.orden] === undefined) celdas[g.orden] = valor(j, g.orden);
    return {
      puesto: i + 1,
      jugador: String(j['NOMBRES'] || '').trim(),
      equipo: SGADD.limpiarNombre(j['EQUIPO'] || ''),
      equipoCrudo: String(j['EQUIPO'] || ''),
      claveEquipo: SGADD.claveEquipo(j['EQUIPO'] || ''),
      slug: jugadoresSlug(j),
      celdas: celdas,
      valorOrden: valor(j, ordenPor),
    };
  });

  /* Mediana del propio top, para el anillo de referencia: la de la liga
     entera no sirve acá porque estos veinte ya son la cola de arriba. */
  const medianas = {};
  columnas.forEach(k => {
    const vals = filas.map(f => f.celdas[k]).filter(v => v !== null).sort((a, b) => a - b);
    medianas[k] = vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2]
      : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2) : null;
  });

  return {
    id: g.id, titulo: g.titulo, orden: g.orden, nota: g.nota || null, modo: modo, ambito: ambito,
    columnas: columnas, filas: filas, medianas: medianas,
    umbral: umbral, elegibles: elegibles.length,
    /* Con qué se está mostrando, que puede no ser con qué se seleccionó. */
    ordenPor: ordenPor, dir: dir,
  };
}

const JUGADORES_TABS = [
  /* LA BARRA SIMÉTRICA (2026-10-26): General · Tiro · Rendimiento ·
     Evolución · Partidos · Quintetos · Mapa de tiro · Diagnóstico. El mapa
     sale de Tiro a su propia solapa. Quintetos y Mapa de tiro se ven SIEMPRE:
     sin la capa `pbp` dicen qué les falta. Rendimiento sigue exclusiva de la
     capa (`jugadoresTabsVisibles`, punto 140). */
  { id: 'general',   label: 'General',   pregunta: '¿Qué tipo de jugador es?' },
  { id: 'tiro',      label: 'Tiro',      pregunta: '¿De dónde anota?' },
  { id: 'rendimiento', label: 'Rendimiento', pregunta: '¿Qué le dice el play-by-play al cuerpo técnico?', pbp: true },
  { id: 'evolucion', label: 'Evolución', pregunta: '¿Está mejorando?' },
  { id: 'partidos',  label: 'Partidos',  pregunta: '¿Qué hizo cada noche?' },
  { id: 'quintetos', label: 'Quintetos', pregunta: '¿Con quién rinde el equipo cuando él está en cancha?' },
  { id: 'mapa',      label: 'Mapa de tiro', pregunta: '¿Desde dónde tira, cuándo y con qué rédito?' },
  { id: 'diagnostico', label: 'Diagnóstico', pregunta: '¿Qué sostener, qué ajustar, dónde se quiebra y cuánto vale mejorarlo?' },
]

/** Métricas seleccionables en el gráfico de evolución. T2/T3/T1 se leen como
    porcentaje de acierto (T2%/T3%/T1%): es lo que tiene sentido ver
    evolucionar partido a partido, no el conteo crudo. */
/* `conv`/`int` son las columnas del box score que forman ese porcentaje.

   Un 100% de triple con UN intento y otro con seis se leen igual en el
   gráfico y no son lo mismo, así que donde el C/I es inequívoco se
   muestra al lado. `TS%` no lo lleva a propósito: mezcla tiros de campo
   con libres ponderados (0,44), así que no hay un par convertidos/
   intentos que lo describa sin mentir. Antes que inventar uno, no va. */
const JUGADORES_METRICAS_EVOLUCION = [
  { id: 'PTS',    label: 'Puntos' },
  { id: 'MIN',    label: 'Minutos' },
  { id: 'PLAYS',  label: 'Plays' },
  { id: 'eFG%',   label: 'eFG%',   conv: 'TCC', int: 'TCI' },
  { id: 'TS%',    label: 'True Shooting' },
  { id: 'USG%',   label: 'Uso' },
  { id: 'RTL%',   label: 'Ratio de libres' },
  { id: 'T2%',    label: 'T2%',    conv: 'T2C', int: 'T2I' },
  { id: 'T3%',    label: 'T3%',    conv: 'T3C', int: 'T3I' },
  { id: 'T1%',    label: 'T1%',    conv: 'T1C', int: 'T1I' },
  { id: 'AST-PP', label: 'Ast. por pérdida' },
  { id: 'RO',     label: 'Rebotes ofensivos' },
  { id: 'RD',     label: 'Rebotes defensivos' },
  { id: 'RT',     label: 'Rebotes totales' },
];

/** "3/8" para la métrica y el partido dados, o null si no corresponde. */
function jugadoresConvIntento(metricaId, p) {
  const def = JUGADORES_METRICAS_EVOLUCION.find(m => m.id === metricaId);
  if (!def || !def.conv) return null;
  const c = p[def.conv], i = p[def.int];
  if (typeof c !== 'number' || typeof i !== 'number') return null;
  /* Sin intentos no hay nada que contextualizar, y "0/0" se lee como un
     fracaso cuando en realidad es una zona que no usó. */
  if (i <= 0) return null;
  return SGADD.num(c) + '/' + SGADD.num(i);
}

/* =====================================================================
   LÓGICA PURA — sin DOM. Testeada directamente en Node (test-jugadores.js).
   ===================================================================== */

/** Clave estable para navegar a un jugador puntual: nombre + equipo. */
/**
 * «#32 NOMBRE» (2026-10-08): el dorsal delante del nombre como lo muestra
 * cada vista (`visible`; por defecto el nombre tal cual). Sin dorsal
 * conocido, el nombre solo. Ver `torneoDorsal` en sgadd-inscriptos.js.
 */
function jugadoresConDorsal(nombre, equipo, visible) {
  const v = visible == null ? String(nombre || '') : String(visible);
  return typeof torneoPrefijoDorsal === 'function' ? torneoPrefijoDorsal(nombre, equipo) + v : v;
}

/** «Titular X/Y» (punto 97): solo con la columna TITULAR del libro. */
function jugadoresBadgeTitular(j, compacta) {
  return typeof torneoBadgeTitular === 'function' ? torneoBadgeTitular(j['NOMBRES'], j['EQUIPO'], compacta) : '';
}

function jugadoresSlug(j) {
  const nombre = SGADD.clavePersona(j['NOMBRES']).toLowerCase().replace(/,\s*/g, '-').replace(/\s+/g, '-');
  const equipo = SGADD.claveEquipo(j['EQUIPO']).toLowerCase().replace(/\s+/g, '-');
  return nombre + '--' + equipo;
}

/** Busca en TODA la liga (calificados o no: los datos se muestran igual). */
function jugadoresBuscar(idx, slug) {
  return (idx.liga.jugadores || []).find(j => jugadoresSlug(j) === slug) || null;
}

/* =====================================================================
   ROL POR MINUTOS — bandas fijas, no relativas a la liga.

   A propósito NO usa percentiles: un promedio de 27 minutos es "Jugador
   Clave" en cualquier categoría, no depende de cómo reparte minutos el
   resto del plantel. Eso sí varía entre ligas: el umbral de CALIFICACIÓN
   (liga.minJugador, ver grilla) sigue siendo relativo, porque decide si
   hay muestra para confiar en un percentil, pregunta distinta.
   ===================================================================== */
/* Recalibradas contra la distribución real de la liga (Primera · Clausura
   2026, 210 jugadores): MIN p25 19,4 · p50 22,7 · p75 27,9 entre los
   calificados. Los cortes anteriores (26/23/13) dejaban la banda
   "Importante" en una franja de 3 minutos —14 jugadores en toda la liga—
   y metían en "Rotación" un rango de 10 minutos con 60. Los nuevos cortes
   parten la liga en cuatro grupos comparables y coinciden con el umbral de
   calificación (~15,4 min), así que "Pocos Minutos" pasa a significar
   exactamente "no llega a calificar para percentiles". */
const ROLES_MINUTOS = [
  { id: 'clave', min: 25, label: 'Jugador Clave', corto: 'Clave',
    rol: 'Dependencia Absoluta', color: 'text-accent' },
  { id: 'importante', min: 20, label: 'Jugador Importante', corto: 'Importante',
    rol: 'Consistencia Estructural', color: 'text-green-400' },
  { id: 'rotacion', min: 15, label: 'Jugador de Rotación', corto: 'Rotación',
    rol: 'Impacto Quirúrgico', color: 'text-blue-400' },
  { id: 'pocos', min: -Infinity, label: 'Pocos Minutos', corto: 'Pocos min.',
    rol: 'Contención y Emergencia', color: 'text-yellow-400' },
];

/** Clasificación estricta por promedio de MIN. Sin heurísticos ni
    percentiles: bandas fijas, iguales para cualquier liga o categoría. */
function jugadoresRolMinutos(minutos) {
  if (typeof minutos !== 'number' || !isFinite(minutos)) return null;
  const nivel = ROLES_MINUTOS.find(r => minutos >= r.min);
  return {
    id: nivel.id, label: nivel.label, corto: nivel.corto, rol: nivel.rol, color: nivel.color,
    minutos: minutos,
    // Dentro de "Pocos Minutos" hay un matiz: por debajo de 10' la muestra
    // es tan chica que ni siquiera esa banda alcanza a describirlo bien.
    urgente: minutos < 10,
  };
}

/* =====================================================================
   ADN DEL JUGADOR — arquetipos técnicos + jerarquía dentro del plantel.

   Adaptado de obtenerSintesisPerfil(dataI). Los umbrales relativos
   ("x.xx del promedio") se calculan contra idx.liga.jugadoresCalificados
   de ESTA liga: agnóstico de liga, igual que Personalidad en Equipos.
   ===================================================================== */

/** Promedio simple de una métrica entre los jugadores que califican.
    `extractor`, si viene, reemplaza la lectura directa de la columna
    (por ejemplo, para sumar RO+RD como "rebotes totales"). */
function jugadoresPromedioMetrica(idx, clave, extractor) {
  /* LA VARA DEL SERVIDOR (punto 139, fase 3): con el log recortado del
     cliente y una muestra activa, la liga del período no está en el
     índice; su promedio viene ya calculado. */
  const vara = idx && idx.liga && idx.liga.vara;
  if (vara) {
    const col = vara.columnas[extractor === jugadoresRT ? '__RT' : clave];
    return col ? col.media : null;
  }
  const cal = idx.liga.jugadoresCalificados || [];
  const vals = cal.map(j => (extractor ? extractor(j) : j[clave])).filter(v => typeof v === 'number' && isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** Rebotes totales de un jugador: usa la columna RT si vino, si no suma
    RO+RD a mano (mismo criterio que el resto del núcleo). */
function jugadoresRT(j) {
  if (typeof j['RT'] === 'number') return j['RT'];
  const ro = typeof j['RO'] === 'number' ? j['RO'] : 0;
  const rd = typeof j['RD'] === 'number' ? j['RD'] : 0;
  return ro + rd;
}

/** Promedios de liga que necesitan los arquetipos y la jerarquía, en un
    solo lugar para no recalcular la distribución completa por cada check. */
/* =====================================================================
   LOS UMBRALES VIGENTES DE ESTA COMPETENCIA

   `JUGADORES_UMBRALES` son las semillas del nivel por defecto. Acá se
   resuelven contra la liga que se está mirando: el nivel declarado de la
   categoría más, si hay muestra suficiente, el percentil real.

   SE CACHEA POR ÍNDICE. Resolver 27 umbrales implica ordenar 27 muestras
   de un par de cientos de jugadores, y esto se llama una vez por jugador
   al armar el ADN: sin caché sería cuadrático.
   ===================================================================== */
const JUGADORES_UMBRALES_CACHE = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;

/** La métrica de cada umbral, sobre los calificados. Lo que el motor de
    niveles no puede saber solo: sabe QUÉ pedir, no cómo leer el índice. */
function jugadoresValoresDe(idx, clave) {
  const N = JUGADORES_NIVELES;
  const d = N && N.definicion(clave);
  if (!d) return [];
  const cal = (idx && idx.liga && idx.liga.jugadoresCalificados) || [];
  const refs = jugadoresReferenciasRebote(idx);
  /* Con la vara del servidor no hay filas de la liga: cada umbral se lee
     de su columna, ya resumida (las que cruzan dos métricas del mismo
     jugador vienen derivadas). Las tres que dependen del plantel se
     quedan en la semilla, igual que abajo. */
  const vara = idx && idx.liga && idx.liga.vara;
  if (vara && typeof SGADD_MUESTRA_J !== 'undefined' && SGADD_MUESTRA_J) {
    const X = SGADD_MUESTRA_J;
    const col = (k) => X.expandir(vara.columnas[k]);
    switch (d.metrica) {
      case 'T3I/(T3I+T2I)': return col('__MEZCLA');
      case 'RO% / mediana': return refs['RO%'] ? col('RO%').map(v => v / refs['RO%']) : [];
      case 'RT / mediana': return refs.RT ? col('__RT').map(v => v / refs.RT) : [];
      case 'RDrel / ROrel': return col('__RDROREL');
      case 'PePP% / JUGADOR TIPO':
      case 'PLAYS jugador / Σ plantel':
      case 'T3I jugador / T3I equipo':
        return [];
      default: return col(d.metrica);
    }
  }
  const tipo = (j) => {
    switch (d.metrica) {
      case 'T3I/(T3I+T2I)': {
        const a = jugadoresNN(j['T3I']), b = jugadoresNN(j['T2I']);
        return (a !== null && b !== null && (a + b) > 0) ? a / (a + b) : null;
      }
      case 'RO% / mediana': {
        const v = jugadoresNN(j['RO%']);
        return (v !== null && refs['RO%']) ? v / refs['RO%'] : null;
      }
      case 'RDrel / ROrel': {
        /* OJO CON LA RECURSIÓN: esto NO puede pasar por
           `jugadoresPerfilBase`, que a su vez pide los umbrales. El
           «es interior» se decide con la mezcla de tiro, que usa solo
           los umbrales ABSOLUTOS y por lo tanto no depende de nada que
           estemos resolviendo. */
        const a = jugadoresNN(j['T3I']), b = jugadoresNN(j['T2I']);
        const mezcla = (a !== null && b !== null && (a + b) > 0) ? a / (a + b) : null;
        if (mezcla === null || mezcla >= N.valorDe('mezclaTripleaPerimetral')) return null;
        const rd = jugadoresNN(j['RD%']), ro = jugadoresNN(j['RO%']);
        if (rd === null || ro === null || !refs['RD%'] || !refs['RO%']) return null;
        const roRel = ro / refs['RO%'];
        return roRel > 0 ? (rd / refs['RD%']) / roRel : null;
      }
      case 'RT / mediana': {
        const v = jugadoresNN(jugadoresRT(j));
        return (v !== null && refs.RT) ? v / refs.RT : null;
      }
      /* Estas tres dependen del PLANTEL o del equipo rival, no del
         jugador suelto: el índice no las expone por jugador, así que no
         se pueden calcular acá. Se quedan en la semilla del nivel, que
         es lo correcto — inventarlas sería peor. */
      case 'PePP% / JUGADOR TIPO':
      case 'PLAYS jugador / Σ plantel':
      case 'T3I jugador / T3I equipo':
        return null;
      default:
        return jugadoresNN(j[d.metrica]);
    }
  };
  const out = [];
  cal.forEach(j => { const v = tipo(j); if (v !== null) out.push(v); });
  return out;
}

/** El nivel declarado para la categoría abierta. */
function jugadoresNivelActivo() {
  const N = JUGADORES_NIVELES;
  if (!N) return { nivel: 'LOCAL_MAYORES', origen: 'defecto' };
  let pl = null, clubKV = null;
  try {
    if (typeof SGADD !== 'undefined' && SGADD.planilla && typeof SGADD_APP !== 'undefined') {
      pl = SGADD.planilla(SGADD_APP.estado.planillaId);
    }
  } catch (e) { /* fuera del navegador no hay estado */ }
  try {
    if (typeof SGADD_CLIENTES !== 'undefined' && typeof SGADD_CONFIG !== 'undefined') {
      const id = SGADD_CONFIG.clubActivo();
      clubKV = (SGADD_CLIENTES.estado.clubes || [])
        .filter(c => c.id === id || c.slug === id)[0] || null;
    }
  } catch (e) { /* sin catálogo, manda el JSON */ }
  return N.nivelDeCategoria(pl, clubKV);
}

/**
 * El mapa de umbrales que rige para ESTE índice, con su procedencia.
 *
 * Se puede forzar el nivel —`opciones.nivel`— para poder testear y para
 * la vista previa del Panel Master, pero por defecto sale de la
 * declaración de la categoría.
 */
function jugadoresUmbrales(idx, opciones) {
  const N = JUGADORES_NIVELES;
  if (!N || !idx || !idx.liga) return JUGADORES_UMBRALES;
  const o = opciones || {};
  const cacheable = !o.nivel && JUGADORES_UMBRALES_CACHE;
  if (cacheable && JUGADORES_UMBRALES_CACHE.has(idx)) return JUGADORES_UMBRALES_CACHE.get(idx);

  /* PRECEDENCIA: lo forzado, lo que declare el propio índice, y recién
     ahí el estado de la app. Que el índice pueda declararlo importa:
     hace que la resolución NO dependa de un global, así que se puede
     testear y se puede resolver del lado del servidor. */
  const nv = o.nivel ? { nivel: o.nivel, origen: 'forzado' }
    : (idx.liga.nivel ? { nivel: idx.liga.nivel, origen: 'indice' }
       : jugadoresNivelActivo());
  const partidos = (idx.liga.partidos && idx.liga.partidos.length)
    || (idx.liga.filasPartido || 0) || 0;
  const mapa = N.mapaVigente(
    { nivel: nv.nivel, partidos: partidos, declarados: idx.liga.umbralesDeclarados || null },
    (clave) => jugadoresValoresDe(idx, clave));
  try { Object.defineProperty(mapa, '__nivel', { value: nv, enumerable: false }); } catch (e) {}
  if (cacheable) JUGADORES_UMBRALES_CACHE.set(idx, mapa);
  return mapa;
}

/* =====================================================================
   LA VARA DE MEDICIÓN · etapa 5

   Un umbral que se movió solo y uno escrito a mano se ven EXACTAMENTE
   IGUAL en pantalla: los dos son un número. Mientras los treinta valían
   un literal eso no importaba; desde que se adaptan, sí — el DT que ve
   una etiqueta nueva tiene derecho a saber si cambió el jugador o cambió
   la vara.

   `jugadoresVara(idx)` es PURA y devuelve la foto completa: qué nivel
   rige, de dónde salió esa declaración, cuánta muestra hay y, por cada
   umbral, su valor con su procedencia. La UI la pinta; el manual la
   imprime; un test la puede leer sin navegador.
   ===================================================================== */
const VARA_ORIGENES = {
  absoluto: { label: 'Fijo', tono: 'neutro' },
  tier:     { label: 'Nivel', tono: 'aviso' },
  mezcla:   { label: 'En transición', tono: 'aviso' },
  vivo:     { label: 'Medido', tono: 'exito' },
  declarado: { label: 'Declarado', tono: 'aviso' },
  'sin-datos': { label: 'Sin datos', tono: 'peligro' },
};

/* De dónde salió la DECLARACIÓN del nivel, que es otra pregunta que de
   dónde salió el número. Un `defecto` no es un error, pero sí es algo
   que nadie declaró, y eso hay que poder verlo. */
const VARA_ORIGEN_NIVEL = {
  forzado: 'Forzado a mano (vista previa o test).',
  indice:  'Lo declara el índice de esta competencia.',
  kv:      'Publicado desde el Panel Master.',
  json:    'Declarado en clubes/<club>.json.',
  defecto: 'Nadie lo declaró: se usa el nivel por defecto.',
};

function jugadoresVara(idx, opciones) {
  const N = JUGADORES_NIVELES;
  if (!N || !idx || !idx.liga) return null;
  const U = jugadoresUmbrales(idx, opciones);
  const det = U && U.__detalle;
  /* Sin detalle el mapa es el RESPALDO estático: no hay procedencia que
     mostrar y decir que la hay sería peor que no mostrar nada. */
  if (!det) return null;
  const nv = U.__nivel || { nivel: N.POR_DEFECTO, origen: 'defecto' };
  const info = N.nivel(nv.nivel);

  const umbrales = N.claves().map(k => {
    const r = det[k] || {};
    const d = N.definicion(k) || {};
    return {
      clave: k,
      metrica: d.metrica || null,
      dir: d.dir || null,
      tipo: d.tipo || null,
      valor: (r.valor === undefined ? null : r.valor),
      origen: r.origen || null,
      mezcla: r.mezcla || 0,
      semilla: (r.semilla === undefined ? null : r.semilla),
      base: N.baseDe(k),
      acotado: !!r.acotado,
      nota: r.nota || null,
    };
  });

  const cuenta = {};
  umbrales.forEach(u => { if (u.origen) cuenta[u.origen] = (cuenta[u.origen] || 0) + 1; });
  const muestra = (det[N.claves()[0]] && det[N.claves()[0]].muestra) || { partidos: 0, n: 0 };

  return {
    nivel: nv.nivel,
    nivelLabel: info ? info.label : nv.nivel,
    nivelNota: info ? info.nota : null,
    origenNivel: nv.origen,
    origenNivelTexto: VARA_ORIGEN_NIVEL[nv.origen] || null,
    muestra: muestra,
    umbrales: umbrales,
    cuenta: cuenta,
  };
}

function jugadoresPromediosLiga(idx) {
  return {
    PLAYS: jugadoresPromedioMetrica(idx, 'PLAYS'),
    'eFG%': jugadoresPromedioMetrica(idx, 'eFG%'),
    RT: jugadoresPromedioMetrica(idx, null, jugadoresRT),
    PR: jugadoresPromedioMetrica(idx, 'PR'),
    /* Los umbrales VIAJAN con el contexto de liga del que salieron. Sin
       esto habría que pasarlos por parámetro a cada regla, o —peor—
       mutar el global y depender del orden de las llamadas. */
    U: jugadoresUmbrales(idx),
  };
}

/* =====================================================================
   REFERENCIA DE LOS RELATIVOS DE REBOTE — la mediana de los CALIFICADOS

   La fila `JUGADOR TIPO` de la planilla es la mediana de TODOS los
   jugadores del libro, incluidos los que promedian 0 minutos. Medido en la
   liga real: `RO%` del TIPO 0,0131 contra 0,0216 de mediana entre los 97
   calificados — un factor de 1,66x. En `RD%`, 1,70x.

   Consecuencia: `reboteRel = RO% / TIPO.RO%` daba 1,66 de MEDIANA para un
   jugador de rotación normal, así que un umbral de "1,20x la liga" lo
   pasaba el 65% del plantel y uno de "1,15x" el 85%. Los umbrales decían
   "muy por encima de la liga" y en los hechos significaban "juega".

   Eso hacía que `esInterior` fuera casi gratis en su parte de rebote y que
   `rim-runner` —primero de los tres roles interiores— absorbiera al grupo
   entero: `finalizador-corto` y `ancla-defensiva` daban CERO sobre 210
   jugadores (punto ciego P-1 de la auditoría).

   Se compara contra la mediana de los calificados, que es el universo con
   el que ya se construyen los percentiles y las bandas z. El TIPO queda
   como respaldo para libros sin muestra suficiente: viene de la planilla y
   es lo que el club audita, así que no se descarta, se degrada a él.
   ===================================================================== */

/** Mediana de una lista de números, o null. Local para no depender del
    orden de carga de `sgadd-core.js` en el navegador. */
function jugadoresMediana(vals) {
  const v = vals.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Mínimo de calificados para confiar en la mediana propia. Con menos, la
    "mediana de la liga" sería la de dos o tres jugadores. */
const MIN_CALIFICADOS_REFERENCIA = 3;

/**
 * Referencias de rebote contra las que se miden `reboteRel`, `reboteDefRel`
 * y `reboteTotalRel`. Devuelve además `origen` para poder auditarlo.
 */
function jugadoresReferenciasRebote(idx) {
  const tipo = (idx && idx.liga && idx.liga.jugadorTipo) ? idx.liga.jugadorTipo : {};
  const cal = (idx && idx.liga && idx.liga.jugadoresCalificados) || [];
  const vara = idx && idx.liga && idx.liga.vara;
  if (vara && typeof SGADD_MUESTRA_J !== 'undefined' && SGADD_MUESTRA_J
      && vara.calificados >= MIN_CALIFICADOS_REFERENCIA) {
    const ro = SGADD_MUESTRA_J.medianaDeVara(vara, 'RO%'), rd = SGADD_MUESTRA_J.medianaDeVara(vara, 'RD%');
    if (ro && rd) {
      return { 'RO%': ro, 'RD%': rd, RT: SGADD_MUESTRA_J.medianaDeVara(vara, '__RT'),
        origen: 'mediana de calificados del período (servidor)' };
    }
  }
  const respaldo = {
    'RO%': jugadoresNN(tipo['RO%']), 'RD%': jugadoresNN(tipo['RD%']),
    RT: jugadoresNN(tipo['RT']) !== null ? jugadoresNN(tipo['RT']) : jugadoresNN(jugadoresRT(tipo)),
    origen: 'JUGADOR TIPO',
  };
  if (cal.length < MIN_CALIFICADOS_REFERENCIA) return respaldo;

  const ro = jugadoresMediana(cal.map(j => j['RO%']));
  const rd = jugadoresMediana(cal.map(j => j['RD%']));
  const rt = jugadoresMediana(cal.map(j => jugadoresRT(j)));
  if (ro === null || rd === null || !ro || !rd) return respaldo;
  return { 'RO%': ro, 'RD%': rd, RT: rt, origen: 'mediana de calificados' };
}

/* Perfiles técnicos: no son excluyentes, un jugador puede calzar en más
   de uno (por ejemplo, un tirador que además rebotea bien). */
const PERFILES_TECNICOS = [
  {
    id: 'terminador', emoji: '🎯', label: 'Terminador de Élite', relativa: true,
    condiciones: (j, prom) => (prom.PLAYS === null || prom['eFG%'] === null) ? null : [
      { v: j['PLAYS'], u: prom.PLAYS }, { v: j['eFG%'], u: 1.15 * prom['eFG%'] }, { v: j['PPP'], u: 1.05 }],
    detalle: 'Alto volumen de plays con una eficiencia muy por encima de la liga: no solo participa, resuelve.',
  },
  {
    id: 'generador', emoji: '🧠', label: 'Generador',
    /* El 1,40 estaba duplicado a mano acá y en `astPPGenerador`. Se lee
       de una sola fuente para que no puedan quedar distintos. */
    condiciones: (j, prom) => [{ v: j['AST-PP'], u: ((prom && prom.U) || JUGADORES_UMBRALES).astPPGenerador }],
    detalle: 'Reparte muchas más asistencias de las que pierde la pelota: hace mejor a los demás.',
  },
  {
    id: 'puntal', emoji: '🏰', label: 'Puntal en la Pintura', relativa: true,
    condiciones: (j, prom) => prom.RT === null ? null : [{ v: jugadoresRT(j), u: 1.20 * prom.RT }],
    detalle: 'Domina el vidrio muy por encima del promedio de la liga, en ataque y en defensa.',
  },
  {
    id: 'amenaza', emoji: '🎯', label: 'Amenaza Perimetral Real',
    condiciones: (j, prom) => { const U = (prom && prom.U) || JUGADORES_UMBRALES;
      return [{ v: j['T3I'], u: U.amenazaVolumenT3 }, { v: j['T3%'], u: U.amenazaT3 }]; },
    detalle: 'Volumen y acierto de triple genuinos: hay que salir a buscarlo afuera.',
  },
  {
    id: 'especialistaDef', emoji: '🧤', label: 'Especialista Defensivo', relativa: true,
    condiciones: (j, prom) => prom.PR === null ? null : [{ v: j['PR'], u: 1.30 * prom.PR }],
    detalle: 'Roba muchas más pelotas que el resto de la liga: genera posesiones extra.',
  },
  {
    /* Multivariable a propósito. El criterio anterior (`PT1% > 0,25` y
       `T1% > 0,80`) era IMPOSIBLE de cumplir: el PT1% más alto de la liga
       real es 0,230, así que el arquetipo daba cero sobre 210 jugadores
       (punto ciego P-5). Un cuarto de los plays terminando en la línea es
       un perfil de NBA, no de liga amateur.

       Ahora el viaje a la línea se mide con cuatro señales que describen
       cosas distintas y por eso se exigen juntas:
         · RTL%  → con qué frecuencia el ataque termina en tiro libre
         · FR    → agresividad: cuántas faltas recibe por partido
         · PT1%  → qué porción de SUS plays son libres
         · T1%   → si el viaje además rinde
       Los tres primeros están calibrados sobre el percentil ~70 de la liga
       real; el T1% es el único absoluto, porque convertir 72% de libres es
       bueno en cualquier categoría. */
    id: 'buscadorContacto', emoji: '📏', label: 'Buscador de Contacto',
    condiciones: (j, prom) => { const U = (prom && prom.U) || JUGADORES_UMBRALES;
      return [{ v: j['RTL%'], u: U.rtlContacto, op: '>=' }, { v: j['FR'], u: U.frContacto, op: '>=' },
        { v: j['PT1%'], u: U.usoLibreContacto, op: '>=' }, { v: j['T1%'], u: U.t1Contacto, op: '>=' }]; },
    detalle: 'Ataca el contacto con volumen real (tasa de libres y faltas recibidas por encima de la liga) y además convierte.',
  },
];

/* CADA PERFIL DECLARA SUS CONDICIONES, y de esa MISMA lista salen dos
   cosas: si calza (todas se cumplen, con su operador) y qué tan cerca
   queda el que no calza (`jugadoresCercaniaPerfil`, el crédito parcial
   de la búsqueda de Fichajes). Con `calza` escrito aparte, el umbral de
   la búsqueda y el de la etiqueta terminarían distintos — el bug del rol
   funcional duplicado (punto 8). Un `null` de condiciones es «falta el
   contexto de liga»: no calza, y la cercanía es 0. */
function jugadoresCumpleCondicion(c) {
  if (!c || typeof c.v !== 'number' || !isFinite(c.v)) return false;
  return c.op === '>=' ? c.v >= c.u : c.v > c.u;
}
PERFILES_TECNICOS.forEach(p => {
  p.calza = (j, prom) => {
    const cs = p.condiciones(j, prom);
    return !!cs && cs.every(jugadoresCumpleCondicion);
  };
});

/* Tope del crédito parcial: el que no calza nunca empata con el que sí. */
const CERCANIA_PERFIL_TOPE = 0.9;

/**
 * Qué tan cerca queda un jugador de un perfil técnico, de 0 a 1. Calza → 1.
 * Si no, el PRODUCTO de `valor / umbral` de las condiciones que no cumple
 * (las que cumple valen 1), con tope en 0,9: un AST-PP de 1,25 contra el
 * 1,40 de Generador da 0,89. Un dato ausente vale 0.
 */
function jugadoresCercaniaPerfil(p, j, prom) {
  let cs = null;
  try { cs = p.condiciones(j, prom); } catch (e) { cs = null; }
  if (!cs || !cs.length) return 0;
  if (cs.every(jugadoresCumpleCondicion)) return 1;
  let r = 1;
  cs.forEach(c => {
    if (jugadoresCumpleCondicion(c)) return;
    if (typeof c.v !== 'number' || !isFinite(c.v) || !(c.u > 0)) { r = 0; return; }
    r *= Math.max(0, Math.min(1, c.v / c.u));
  });
  return Math.min(CERCANIA_PERFIL_TOPE, r);
}

/** Perfiles técnicos que calza un jugador. Puede devolver varios o ninguno. */
function jugadoresArquetipos(idx, j) {
  const prom = jugadoresPromediosLiga(idx);
  return PERFILES_TECNICOS
    .filter(p => { try { return !!p.calza(j, prom); } catch (e) { return false; } })
    .map(p => ({ id: p.id, emoji: p.emoji, label: p.label, detalle: p.detalle, relativa: !!p.relativa }));
}

/* Jerarquía dentro del plantel: ACÁ SÍ son excluyentes entre sí, se evalúa
   en cascada y gana el primero que calce (de más a menos exigente). */
const JERARQUIA = [
  {
    id: 'franquicia', emoji: '⭐', label: 'Jugador Franquicia', relativa: true,
    calza: (j, prom) => prom.PLAYS !== null && j['PLAYS'] > 1.20 * prom.PLAYS &&
      typeof j['MIN'] === 'number' && j['MIN'] > 28,
    descripcion: 'Líder absoluto del plantel: el equipo pasa por sus manos y por sus minutos.',
  },
  {
    id: 'referente', emoji: '⚔️', label: 'Referente Ofensivo / Segunda Espada', relativa: true,
    calza: (j, prom) => prom.PLAYS !== null && j['PLAYS'] > prom.PLAYS,
    descripcion: 'Alto volumen de decisiones: carga una parte grande del ataque.',
  },
  {
    /* NO decir "titular". La planilla no trae el quinteto inicial, y 23
       minutos de promedio los puede hacer perfectamente un sexto hombre.
       La etiqueta describe la CARGA DE MINUTOS, que es lo que el dato
       sostiene, no el momento en que entra a la cancha. */
    id: 'quinteto', emoji: '🧱', label: 'Pieza de Rotación Alta',
    calza: (j) => typeof j['MIN'] === 'number' && j['MIN'] >= 23,
    descripcion: 'Carga de minutos alta y aporte estable, sin ser el foco del ataque.',
  },
  {
    id: 'especialista', emoji: '🛠️', label: 'Especialista de Rol',
    calza: () => true,
    descripcion: 'Ejecuta tareas puntuales dentro de un rol acotado.',
  },
];

/** Un único nivel de jerarquía (ADN), el primero que calza en la cascada. */
function jugadoresJerarquia(idx, j) {
  const prom = jugadoresPromediosLiga(idx);
  const nivel = JERARQUIA.find(n => { try { return !!n.calza(j, prom); } catch (e) { return false; } });
  return { id: nivel.id, emoji: nivel.emoji, label: nivel.label, descripcion: nivel.descripcion, relativa: !!nivel.relativa };
}

/* =====================================================================
   MOTOR CENTRALIZADO DE ADN — single source of truth

   Todo lo que "etiqueta" a un jugador (banda de minutos, jerarquía,
   arquetipos técnicos y rol funcional) sale de acá y de ningún otro lado.
   Antes el rol funcional vivía en `sgadd-scouting.js` y el resto acá, así
   que el mismo jugador aparecía como "Manejador Secundario" en el informe
   pre-partido y como "⭐ Jugador Franquicia · 🧤 Especialista Defensivo"
   en su ficha, sin que nada explicara la diferencia.

   No son taxonomías que compitan: responden preguntas distintas (cuánto
   juega / cuánto pesa en el plantel / qué sabe hacer / qué función cumple
   en cancha). El error era MOSTRAR un subconjunto distinto en cada
   sección. Ahora las dos piden `jugadoresADN()` y pintan lo mismo.

   `sgadd-scouting.js` carga DESPUÉS que este archivo, así que puede usar
   estos globals; la dependencia va en un solo sentido.
   ===================================================================== */

/* Umbrales del rol funcional. Viven acá porque el rol vive acá: si
   quedaran en scouting, cambiar uno movería la etiqueta en una sección y
   no en la otra, que es justo el bug que esto cierra. */
/* =====================================================================
   LOS NÚMEROS SALEN DEL REGISTRO DE NIVELES

   Hasta acá eran catorce literales. Medido sobre cinco libros reales, la
   mitad se corre entre 20 y 45 puntos percentiles entre Liga Argentina y
   formativas locales: `astPPGenerador` = 1,40 marca al p59 en Liga
   Argentina y al p93 en Deportivo, así que «generador» pasa de ser el 28%
   de la liga a ser el 6%.

   `sgadd-niveles.js` declara, para cada umbral, si es ABSOLUTO —economía
   del básquet, mismo percentil en cualquier liga— o RELATIVO, y qué
   número le toca a cada nivel de competencia.

   ESTA ENTREGA NO MUEVE NINGÚN NÚMERO: las semillas de los seis niveles
   valen lo mismo que valía el literal, y hay un test que compara el mapa
   entero contra los valores históricos. Lo que cambia es dónde viven.

   El nivel todavía no se declara por categoría (es la etapa 3), así que
   se pide el de por defecto. Como las semillas son iguales en los seis,
   el resultado es idéntico corra donde corra.
   ===================================================================== */
const JUGADORES_NIVELES = (function () {
  if (typeof SGADD_NIVELES !== 'undefined') return SGADD_NIVELES;
  try { return require('./sgadd-niveles.js'); } catch (e) { return null; }
})();

/* El motor de la muestra, para leer la vara del servidor (punto 139, fase
   3). Mismo patrón que el de niveles: global en el navegador, require en Node. */
const SGADD_MUESTRA_J = (function () {
  if (typeof SGADD_MUESTRA !== 'undefined') return SGADD_MUESTRA;
  try { return require('./sgadd-muestra.js'); } catch (e) { return null; }
})();

const JUGADORES_UMBRALES = (function () {
  /* Las catorce claves de siempre, en el mismo orden. Se listan a mano y
     no se toma el registro entero porque ese trae además los de scouting:
     este mapa es el contrato que `sgadd-scouting.js` lee por
     `COMPARTIDOS`, y agrandarlo le cambiaría la forma sin avisar. */
  const CLAVES = [
    'minutosClave', 'astPPGenerador', 'astVolumenGenerador',
    'usoTripleAlto', 'pptDobleAlto', 'reboteOfensivoAlto',
    'reboteInterior', 'reboteDesempate', 'mezclaTripleaPerimetral',
    'mezclaTripleInterior', 'rtlContacto', 'frContacto',
    'usoLibreContacto', 't1Contacto',
    'amenazaVolumenT3', 'amenazaT3', 'anclaRatioDefensivo',
  ];
  const RESPALDO = {
    minutosClave: 20,              // debajo de esto no condiciona un plan
    astPPGenerador: 1.40,          // asistencias por pérdida de un conductor real
    astVolumenGenerador: 2.5,      // el ratio solo no alcanza: hace falta volumen
    usoTripleAlto: 0.40,           // 40% de sus plays terminan en triple
    pptDobleAlto: 1.10,            // finaliza de verdad cerca del aro (p75 de la liga)
    /* --- Rebote, todo x la MEDIANA DE LOS CALIFICADOS ---
       Ver `jugadoresReferenciasRebote()`: antes se medía contra el JUGADOR
       TIPO, que es la mediana de TODOS (incluidos los de 0 minutos) y venía
       1,7x abajo. Con la referencia corregida estos números por fin
       significan lo que dicen; en percentiles de la liga real:
         1,10 ≈ p57 · 1,15 ≈ p62 · 1,30 ≈ p68 */
    reboteOfensivoAlto: 1.30,      // rim runner: vive del cristal OFENSIVO
    reboteInterior: 1.15,          // ancla defensiva y origen interior, sobre RD%
    reboteDesempate: 1.10,         // zona gris de mezcla: define interior vs perimetral
    /* Discriminantes de ORIGEN. El bug que cerraron: clasificar por PPT2
       solo mete a cualquier slasher eficiente en la bolsa de "referencia
       interna". De dónde LANZA se mide sobre intentos, no sobre aciertos. */
    mezclaTripleaPerimetral: 0.30, // T3I / (T3I + T2I): de acá arriba, tira de afuera
    mezclaTripleInterior: 0.12,    // debajo, prácticamente no sale del área
    /* --- Viaje a la línea (arquetipo Buscador de Contacto) ---
       Los tres primeros salen del percentil ~70 de la liga real; el T1% es
       absoluto porque convertir 72% es bueno en cualquier categoría. */
    rtlContacto: 0.28,             // RTL%: frecuencia con que el ataque termina en la línea
    frContacto: 2.5,               // faltas recibidas por partido
    usoLibreContacto: 0.12,        // PT1%: porción de SUS plays que son libres
    t1Contacto: 0.72,              // efectividad mínima en el cobro
    amenazaVolumenT3: 3.0,
    amenazaT3: 0.34,
    anclaRatioDefensivo: 1.00,
  };
  if (!JUGADORES_NIVELES) return RESPALDO;
  const o = {};
  CLAVES.forEach(k => {
    /* El LITERAL histórico, no la semilla del nivel por defecto: este
       mapa es el respaldo sin contexto, y scouting lo lee por
       COMPARTIDOS. Resolverlo a un nivel cambiaría la vara de sus
       reglas en silencio. La adaptación vive en `jugadoresUmbrales`. */
    const v = JUGADORES_NIVELES.baseDe(k);
    /* Un umbral que el registro no conozca cae a su literal en vez de
       quedar `undefined`: una comparación contra undefined es siempre
       falsa y apagaría la regla en silencio. */
    o[k] = (typeof v === 'number') ? v : RESPALDO[k];
  });
  return o;
})();

/** Rol funcional: cascada excluyente, sin posiciones tradicionales. */
/* Los umbrales de un perfil, con respaldo. `jugadoresPerfilBase` le
   cuelga `.U` con los vigentes de esa liga, pero hay llamadores que
   arman el perfil a mano —los tests, y cualquiera que quiera evaluar
   una regla suelta—: sin esto, la regla revienta con TypeError en vez
   de evaluar contra las semillas. Degradar, no romper. */
function jugadoresU(p) { return (p && p.U) || JUGADORES_UMBRALES; }

const JUGADORES_ROLES_FUNCIONALES = [
  {
    id: 'generador-primario', eje: 'creacion', label: 'Generador Primario',
    test: (p) => p.astPP !== null && p.ast !== null &&
      p.astPP >= jugadoresU(p).astPPGenerador &&
      p.ast >= jugadoresU(p).astVolumenGenerador &&
      p.min >= jugadoresU(p).minutosClave,
    detalle: (p) => 'conduce el ataque: ' + jugadoresNum(p.ast, 1) + ' AST con ' + jugadoresNum(p.astPP, 2) + ' de AST-PP.',
  },
  /* ------------------------------------------------------------------
     LOS TRES ROLES INTERIORES · orden y umbrales recalibrados (P-1)

     Antes `rim-runner` iba primero y pedía `reboteRel ≥ 1,20` contra una
     referencia inflada, así que se llevaba el 100% del grupo interior:
     `finalizador-corto` y `ancla-defensiva` daban CERO sobre 210 jugadores.

     Ahora cada uno pide su ESPECIALIDAD DOMINANTE:
       1. ancla-defensiva   → protege el aro y sostiene el cristal DEFENSIVO
       2. finalizador-corto → termina cerca del aro (PPT2)
       3. rim-runner        → vive del cristal OFENSIVO
       4. poste-bajo        → interior sin una dimensión dominante

     EL ANCLA VA PRIMERA, Y ES UNA DECISIÓN DE BÁSQUET, no un ajuste para
     que un número quede lindo. La cascada ordena por lo que CONDICIONA
     el plan del rival, y la protección de aro condiciona más que la
     finalización: contra un ancla se cambia a qué mano se penetra y
     desde dónde se ayuda; contra un finalizador se cambia quién lo
     bloquea. Medido en RQ Primera, `finalizador-corto` se llevaba a 4 de
     sus 5 interiores calificados y dejaba la etiqueta defensiva en 0%.

     LO QUE FINALIZA NO SE PIERDE: `jugadoresRolFuncional` devuelve
     además los roles que TAMBIÉN dispararon (`secundarios`), así que un
     interior que protege y finaliza muestra sus dos facetas en la ficha.
     La cascada sigue eligiendo UNA para el plan defensivo —ahí hay que
     decidir una marca, no describir— y la ficha muestra las dos.

     Sin el comparativo contra la liga, el ancla y el rim runner vuelven a
     ser el mismo test con otro nombre: en esta liga el que rebotea en
     defensa casi siempre también rebotea en ataque.
     ------------------------------------------------------------------ */

  {
    id: 'ancla-defensiva', eje: 'defensa', label: 'Ancla Defensiva', relativa: true,
    /* EL COMPARATIVO ES CONTRA LA LIGA, NO UN `RD rel > RO rel` CRUDO.

       Los dos relativos se miden contra medianas DISTINTAS, y el rebote
       ofensivo está mucho más concentrado en los interiores que el
       defensivo: medido sobre los cinco libros, la mediana del ratio
       entre interiores es 0,51–0,82. O sea que pedir `> 1` era pedir
       algo atípico POR CONSTRUCCIÓN, y por eso la etiqueta daba 0% en
       tres de las cinco ligas.

       Va `>` y no `>=` a propósito: con el respaldo estático —que vale
       1,00, el número viejo— la regla se comporta exactamente como
       antes, así que el cambio de vara vive entero en el umbral y no
       en el operador. */
    test: (p) => p.esInterior && p.reboteDefRel !== null && p.reboteRel !== null &&
      p.reboteDefRel >= jugadoresU(p).reboteInterior &&
      p.reboteRel > 0 &&
      (p.reboteDefRel / p.reboteRel) > jugadoresU(p).anclaRatioDefensivo,
    detalle: (p) => 'sostiene el cristal defensivo (' + jugadoresNum(p.reboteDefRel, 2) +
      'x la mediana de la liga en RD%) por encima de lo que su liga espera de un ' +
      'interior con ese rebote ofensivo (' + jugadoresNum(p.reboteRel, 2) + 'x).',
  },
  {
    id: 'finalizador-corto', eje: 'finalizacion', label: 'Finalizador Corto / Short Roll',
    test: (p) => p.esInterior && p.pptDoble !== null && p.pptDoble >= jugadoresU(p).pptDobleAlto,
    detalle: (p) => 'termina cerca del aro con ' + jugadoresNum(p.pptDoble, 2) + ' por doble intentado.',
  },
  {
    id: 'rim-runner', eje: 'cristal', label: 'Rebotador de Impacto / Rim Runner', relativa: true,
    test: (p) => p.esInterior && p.reboteRel !== null && p.reboteRel >= jugadoresU(p).reboteOfensivoAlto,
    detalle: (p) => 'vive del cristal ofensivo: ' + jugadoresNum(p.reboteRel, 2) + 'x la mediana de la liga en RO%.',
  },
  {
    /* Fallback INTERIOR. Sin él, un interior que no destaca en ninguna de
       las tres dimensiones caía en "Rol Complementario" junto a los
       perimetrales sin rasgo, y el informe perdía el único dato que sí
       tenía de él: que juega de espaldas al aro. */
    id: 'poste-bajo', label: 'Juego de Espaldas / Poste Bajo',
    test: (p) => p.esInterior,
    detalle: (p) => 'juega de espaldas al aro: solo ' + jugadoresPct(p.mezclaTriple) +
      ' de sus tiros de campo salen de la línea de 3.',
  },
  {
    id: 'spacing', eje: 'tiro', label: 'Spacing / Tirador de Descarga',
    test: (p) => p.esPerimetral && p.usoTriple !== null && p.usoTriple >= jugadoresU(p).usoTripleAlto,
    detalle: (p) => 'abre la cancha: ' + jugadoresPct(p.usoTriple) + ' de sus plays terminan en triple.',
  },
  {
    id: 'slasher', eje: 'penetracion', label: 'Slasher / Penetrador',
    /* PPT2 alto pero origen perimetral: ataca el aro DESDE afuera, no
       juega de espaldas. */
    test: (p) => p.esPerimetral && p.pptDoble !== null && p.pptDoble >= 1.00,
    detalle: (p) => 'ataca el aro desde el perímetro: ' + jugadoresNum(p.pptDoble, 2) +
      ' por doble intentado con ' + jugadoresPct(p.mezclaTriple) + ' de sus tiros de campo desde la línea de 3.',
  },
  {
    id: 'manejador-secundario', eje: 'creacion', label: 'Manejador Secundario',
    test: (p) => p.astPP !== null && p.astPP >= 1.00 && p.min >= jugadoresU(p).minutosClave,
    detalle: (p) => 'segunda línea de conducción: ' + jugadoresNum(p.astPP, 2) + ' de AST-PP.',
  },
  {
    id: 'perimetral-media', label: 'Perimetral de Media Distancia',
    test: (p) => p.esPerimetral,
    detalle: (p) => 'juega de cara al aro sin volumen de triple: ' + jugadoresPct(p.usoTriple) + ' de uso externo.',
  },
  {
    id: 'complementario', label: 'Rol Complementario',
    test: () => true,
    detalle: () => 'sin una función dominante que condicione el plan defensivo.',
  },
];

function jugadoresNum(v, dec) {
  return (typeof v === 'number' && isFinite(v)) ? v.toFixed(dec).replace('.', ',') : '—';
}
function jugadoresPct(v) {
  return (typeof v === 'number' && isFinite(v)) ? (v * 100).toFixed(1).replace('.', ',') + '%' : '—';
}
function jugadoresNN(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
function jugadoresDiv(a, b) {
  return (jugadoresNN(a) !== null && jugadoresNN(b) !== null && b !== 0) ? a / b : null;
}

/**
 * Perfil métrico de un jugador, SIN los campos que dependen del total del
 * equipo (concentración de plays, cuota de triples). Esos los agrega
 * Scouting encima, porque solo tienen sentido dentro de un plantel.
 *
 * Es la base compartida: las dos secciones parten de los mismos números.
 */
function jugadoresPerfilBase(idx, j) {
  /* Los umbrales de ESTA liga viajan con el perfil: las reglas los leen
     de `p.U` y no del global, así que no dependen de que alguien haya
     resuelto el nivel antes ni del orden en que se llamen. */
  const U_VIG = jugadoresUmbrales(idx);
  const tipo = (idx && idx.liga && idx.liga.jugadorTipo) ? idx.liga.jugadorTipo : {};
  const ref = jugadoresReferenciasRebote(idx);
  const rebote = jugadoresNN(j['RO%']);
  const reboteDef = jugadoresNN(j['RD%']);
  const t3i = jugadoresNN(j['T3I']);
  const t2i = jugadoresNN(j['T2I']);

  /* Sobre INTENTOS, no sobre conversiones: de dónde tira no depende de si
     le entra. */
  const mezclaTriple = jugadoresDiv(t3i, (t3i || 0) + (t2i || 0));
  const reboteRel = jugadoresDiv(rebote, ref['RO%']);
  const reboteDefRel = jugadoresDiv(reboteDef, ref['RD%']);
  const reboteTotalRel = jugadoresDiv(jugadoresRT(j), ref.RT);

  const p = {
    nombre: String(j['NOMBRES'] || '').trim(),
    clave: j.__clave || null,
    /* El equipo CRUDO, tal cual viene de la planilla: lo necesita el buzón
       para armar la clave de estado, que es NOMBRE + EQUIPO normalizado. */
    equipo: j['EQUIPO'] || null,
    min: jugadoresNN(j['MIN']), plays: jugadoresNN(j['PLAYS']),
    pts: jugadoresNN(j['PTS']), ppp: jugadoresNN(j['PPP']),
    efg: jugadoresNN(j['eFG%']), ts: jugadoresNN(j['TS%']),
    usg: jugadoresNN(j['USG%']), rtl: jugadoresNN(j['RTL%']),
    usoTriple: jugadoresNN(j['PT3%']), pptTriple: jugadoresNN(j['PPT3']),
    usoDoble: jugadoresNN(j['PT2%']), pptDoble: jugadoresNN(j['PPT2']),
    usoLibre: jugadoresNN(j['PT1%']), pptLibre: jugadoresNN(j['PPT1']),
    t1: jugadoresNN(j['T1%']), t2: jugadoresNN(j['T2%']), t3: jugadoresNN(j['T3%']),
    t3i: t3i, t2i: t2i, t1i: jugadoresNN(j['T1I']),
    perdidas: jugadoresNN(j['PePP%']),
    rebote: rebote, reboteDef: reboteDef,
    ro: jugadoresNN(j['RO']), rd: jugadoresNN(j['RD']),
    ast: jugadoresNN(j['AST']), astPP: jugadoresNN(j['AST-PP']),
    pr: jugadoresNN(j['PR']),
    mezclaTriple: mezclaTriple,
    perdidasRel: jugadoresDiv(jugadoresNN(j['PePP%']), jugadoresNN(tipo['PePP%'])),
    reboteRel: reboteRel, reboteDefRel: reboteDefRel, reboteTotalRel: reboteTotalRel,
    refRebote: ref.origen,
    rtl: jugadoresNN(j['RTL%']), fr: jugadoresNN(j['FR']), fc: jugadoresNN(j['FC']),
    califica: !!j.__califica,
  };

  /* SIN INTENTOS NO HAY PORCENTAJE (v332). La hoja de promedios trae 0 en
     T1% o PPT3 cuando el jugador no tiró: el scouting de San Isidro leía
     «T1% 0,0 %: cortar con falta sobre él cuesta menos que sobre cualquier
     otro» de cinco jugadores que no habían ido nunca a la línea (uno hizo
     3/3 esa noche). Con intentos en 0 la tasa es null; la cuenta en 0 sigue
     siendo un dato. Sin la columna de intentos no se toca nada. */
  const sinIntentos = (n) => n !== null && n <= 0;
  if (sinIntentos(p.t1i)) { p.t1 = null; p.pptLibre = null; }
  if (sinIntentos(p.t3i)) { p.t3 = null; p.pptTriple = null; }
  if (sinIntentos(p.t2i)) { p.t2 = null; p.pptDoble = null; }

  /* ------------------------------------------------------------------
     ORIGEN · sin zona gris (P-6 / P-9)

     Tres tramos de mezcla de triple, no dos:
       < 0,12          → interior sin discusión (casi no sale del área)
       ≥ 0,30          → perimetral sin discusión (volumen real de triple)
       [0,12 ; 0,30)   → DESEMPATE por cristal: el rebote total decide.

     Antes ese tramo intermedio no era ni una cosa ni la otra y dejaba al
     35% de la liga sin origen; como cuatro de los nueve roles funcionales
     exigen uno de los dos flags, esos jugadores solo podían caer en el
     fallback. El ala que tira poco de afuera y no rebotea es un perfil
     real —no un residuo— y ahora se resuelve hacia el lado que su juego
     indica en vez de quedar afuera del sistema.

     Se usa el rebote TOTAL y no el ofensivo: en la franja intermedia lo
     que define si alguien juega adentro es cuánto vidrio toma, no de qué
     lado del aro lo toma.
     ------------------------------------------------------------------ */
  const U = U_VIG;
  if (mezclaTriple === null) {
    // Sin un solo tiro de campo no hay origen que inferir. No se inventa.
    p.esInterior = false;
    p.esPerimetral = false;
  } else if (mezclaTriple < U.mezclaTripleInterior) {
    p.esInterior = true;
    p.esPerimetral = false;
  } else if (mezclaTriple >= U.mezclaTripleaPerimetral) {
    p.esInterior = false;
    p.esPerimetral = true;
  } else {
    const pesaEnElCristal = reboteTotalRel !== null && reboteTotalRel >= U.reboteDesempate;
    p.esInterior = pesaEnElCristal;
    p.esPerimetral = !pesaEnElCristal;
  }

  /* Los arquetipos son la fuente primaria del origen: si acá ya se lo
     marcó como amenaza perimetral, eso pisa el cálculo de mezcla. */
  p.arquetipos = jugadoresArquetipos(idx, j).map(a => a.label);
  if (p.arquetipos.indexOf('Amenaza Perimetral Real') !== -1) {
    p.esPerimetral = true;
    p.esInterior = false;
  }
  p.U = U_VIG;
  return p;
}

/** Rol funcional: primera de la cascada que calza (excluyente). */
/* UN SECUNDARIO SOLO INFORMA SI ES OTRA FACETA.

   Cada rol declara su `eje`. Dos roles del MISMO eje son el mismo rasgo
   con distinta exigencia —`generador-primario` pide AST-PP ≥ 1,40 y
   `manejador-secundario` ≥ 1,00— así que «es Generador Primario, +
   Manejador Secundario» no dice nada: el segundo está contenido en el
   primero por construcción.

   Medido antes de poner este filtro: los secundarios saltaban en el
   27–45% de los planteles y la mitad eran ese par tautológico. Con el
   eje quedan los que describen dos cosas distintas — proteger el aro y
   finalizar cerca, abrir la cancha y penetrar.

   Los roles SIN eje son los fallbacks: calzan siempre, para eso están,
   así que listarlos como «además es...» sería listar la ausencia de un
   rasgo. */

/**
 * El rol funcional, más los que TAMBIÉN dispararon.
 *
 * La cascada tiene que elegir UNO: el plan defensivo asigna una marca y
 * no once matices. Pero un interior que protege el aro Y finaliza cerca
 * tiene dos facetas reales, y quedarse con la primera de la cascada las
 * borraba — que es justo lo que pasaba cuando `finalizador-corto` iba
 * antes que `ancla-defensiva`.
 *
 * `secundarios` es ADITIVO: quien ya leía `.id` y `.label` sigue leyendo
 * lo mismo. Scouting no lo usa a propósito — ahí se decide una marca.
 */
function jugadoresRolFuncional(perfil) {
  const calza = (d) => { try { return !!d.test(perfil); } catch (e) { return false; } };
  const r = JUGADORES_ROLES_FUNCIONALES.find(calza)
    || JUGADORES_ROLES_FUNCIONALES[JUGADORES_ROLES_FUNCIONALES.length - 1];

  const secundarios = JUGADORES_ROLES_FUNCIONALES
    .filter(d => d.id !== r.id && d.eje && d.eje !== r.eje && calza(d))
    .map(d => ({ id: d.id, eje: d.eje, label: d.label, detalle: d.detalle(perfil),
                 relativa: !!d.relativa }));

  return { id: r.id, eje: r.eje || null, label: r.label, detalle: r.detalle(perfil),
           relativa: !!r.relativa, secundarios: secundarios };
}

/**
 * ADN completo de un jugador: LA función que tienen que llamar todas las
 * secciones. Devuelve las cuatro taxonomías juntas para que ninguna vista
 * pueda mostrar un subconjunto distinto de otra.
 */
function jugadoresADN(idx, j) {
  if (!idx || !j) return null;
  const perfil = jugadoresPerfilBase(idx, j);
  return {
    nombre: perfil.nombre,
    clave: perfil.clave,
    perfil: perfil,
    rolMinutos: jugadoresRolMinutos(perfil.min),      // cuánto juega
    jerarquia: jugadoresJerarquia(idx, j),            // cuánto pesa en el plantel
    arquetipos: jugadoresArquetipos(idx, j),          // qué sabe hacer
    rolFuncional: jugadoresRolFuncional(perfil),      // qué función cumple en cancha
  };
}

/**
 * Etiquetas cortas del ADN, para pintar badges iguales en todas las vistas.
 *
 * SIN RESPALDO (punto ciego P-7 de la auditoría). Las medias y las bandas de
 * liga se calculan SOLO sobre los jugadores calificados, pero las etiquetas
 * se le asignan a todos. Un jugador de 6 minutos con AST-PP de 2,0 sobre una
 * muestra de tres pases recibía "🧠 Generador" con el mismo peso visual que
 * uno de 30 minutos, mientras su propia ficha mostraba los percentiles en
 * blanco: la etiqueta se veía firme y el dato que la sostiene, no.
 *
 * La regla del proyecto es mostrar el dato y quitarle autoridad, no
 * esconderlo — igual que el `~` del percentil y las barras grises. Así que
 * el badge se marca, no se borra.
 *
 * SE MARCAN TODAS, no solo las relativas, y esto se corrigió DESPUÉS de
 * medirlo: acotar la marca a las etiquetas que se comparan contra la liga
 * dejaba **1 badge marcado sobre 216 jugadores** en la liga real, o sea que
 * no tocaba el caso que la auditoría denuncia. El ejemplo del punto ciego
 * —"🧠 Generador con AST-PP 2,0 sobre una muestra de tres pases"— es de
 * UMBRAL ABSOLUTO: lo que lo vuelve poco confiable no es contra qué se
 * compara, sino que **su propio promedio se calculó sobre nada**. Un
 * jugador que no llega al umbral de minutos tiene todas sus tasas flojas,
 * así que toda etiqueta derivada de ellas tiene el mismo problema. Es
 * exactamente el criterio que ya usa el percentil, que no aparece para
 * NINGUNA métrica de un no calificado.
 *
 * El flag `relativa` del catálogo sigue vivo y sirve para decirlo con más
 * precisión en el tooltip: esas además se miden contra una mediana armada
 * con los que sí califican.
 */
function jugadoresBadges(adn) {
  if (!adn) return [];
  const califica = !!(adn.perfil && adn.perfil.califica);
  /* LA COMPETENCIA DESDE EL DÍA 1 (2026-10-18): los umbrales relativos
     salen del percentil de ESTA competencia aunque tenga pocos partidos.
     Con muestra chica la etiqueta se muestra igual, con ~: la vara existe
     pero todavía se mueve. */
  const competenciaChica = !!(adn.perfil && adn.perfil.U && adn.perfil.U.__chica);
  const out = [];
  const marca = (tipo, texto, relativa) => {
    const sinRespaldo = !califica || competenciaChica;
    const motivos = [];
    if (!califica) motivos.push(relativa ? JUGADORES_MOTIVO_SIN_RESPALDO + ' Además se mide contra una mediana armada con los que sí califican.'
      : JUGADORES_MOTIVO_SIN_RESPALDO);
    if (competenciaChica) motivos.push(JUGADORES_MOTIVO_COMPETENCIA_CHICA);
    out.push({
      tipo: tipo,
      texto: sinRespaldo ? '~ ' + texto : texto,
      sinRespaldo: sinRespaldo,
      competenciaChica: competenciaChica,
      /* El motivo va en el objeto y no armado en cada vista: son tres
         renders distintos —card del plantel, ficha y scouting— y un texto
         duplicado tres veces termina diciendo tres cosas. */
      motivo: motivos.length ? motivos.join(' ') : null,
    });
  };
  if (adn.jerarquia) marca('jerarquia', adn.jerarquia.emoji + ' ' + adn.jerarquia.label, adn.jerarquia.relativa);
  if (adn.rolFuncional) marca('rol', adn.rolFuncional.label, adn.rolFuncional.relativa);
  (adn.arquetipos || []).forEach(a => marca('arquetipo', a.emoji + ' ' + a.label, a.relativa));
  return out;
}

/* =====================================================================
   GRUPO DE PARES · contra QUIÉN se compara un jugador

   Es el pedido B-5 del punto 10 bis. El problema, medido contra el libro
   real de Primera (221 jugadores, 111 calificados, umbral 12,7 min):

     CARUSO · Jugador Clave / Franquicia   él    TIPO   calif.  PARES
       T2I                              11,21    1,64    3,77   6,92
       AST                               0,86    0,47    1,14   2,19
       eFG%                              0,57    0,46    0,47   0,48
       PePP%                             0,08    0,16    0,16   0,16

   DOS HALLAZGOS QUE MANDAN SOBRE EL DISEÑO:

   1. LA DISTORSIÓN ES SOLO DE VOLUMEN. Las tasas —eFG%, TS%, PPP,
      PePP%— casi no se mueven entre referencias (0,96–0,99x): un
      porcentaje no depende de cuánto juega el que lo produce. Las
      CUENTAS por partido sí: el `JUGADOR TIPO` de la planilla vale
      0,42–0,53x la mediana de los calificados, porque incluye a los 211
      que no llegan al umbral. Ahí está el «1,0 contra 6,2» del pedido.

   2. POR ESO EL MODO GLOBAL TAMPOCO ES EL `JUGADOR TIPO`. Se usa la
      mediana de los CALIFICADOS, que es el universo con el que este
      proyecto ya construye percentiles y bandas z (punto 8), y con el
      que `jugadoresReferenciasRebote()` ya corrigió el mismo sesgo. El
      TIPO queda de último respaldo: viene de la planilla y es lo que el
      club audita, así que no se descarta, se degrada a él.

   LA CASCADA, con su fallback:

     afines    volumen comparable Y ≥ 60 % de coincidencia de etiquetas
     primaria  solo la banda de minutos          (si los afines < 3)
     global    mediana de los calificados        (si la primaria < 3)
     tipo      la fila JUGADOR TIPO              (si no hay calificados)

   EL PRIMER ESCALÓN ERA `exacto` —misma banda de minutos y misma
   jerarquía— y se reemplazó el 2026-09-12 a pedido del club, con un caso
   de control medido en el libro U23 de Reconquista:

     RAINERI, TADEO     Clave · ⭐ Franquicia · Generador + Especialista
                        Defensivo + Buscador de Contacto · Generador
                        Primario (+ Slasher)
     BENAVIDEZ, JULIAN  Clave · ⭐ Franquicia · Generador + Amenaza
                        Perimetral Real · Spacing / Tirador de Descarga

   Con `exacto` los dos eran «pares»: comparten banda y jerarquía. Pero uno
   penetra buscando contacto y el otro tira de descarga, y medir a uno
   contra la mediana del otro no dice nada de ninguno. Ver
   `jugadoresSimilitud`: les da 40 %.

   El mínimo es 3 y es el mismo `MIN_CALIFICADOS_REFERENCIA` que ya usa
   el rebote: una «mediana» de dos jugadores no es una mediana. Medido en
   el libro real, los 9 grupos del cruce tienen 3 o más y NINGÚN jugador
   cae al fallback — pero un libro chico (la U21 tiene 91) sí lo va a
   necesitar, y por eso el nivel viaja en el resultado y se dice en la
   pantalla. Una referencia degradada en silencio es peor que ninguna.
   ===================================================================== */

const PEER_MIN = MIN_CALIFICADOS_REFERENCIA;

const PEER_MODOS = [
  { id: 'pares', label: 'Mismo rol', titulo: 'Mediana de la liga · jugadores afines por rol y etiquetas' },
  { id: 'global', label: 'Liga completa', titulo: 'Mediana de la liga · todos los que califican' },
];

/* El ADN de la liga entera se calcula UNA vez por índice. `jugadoresADN`
   recorre la liga por dentro —promedios y referencias de rebote— así que
   llamarlo por jugador para armar un grupo lo volvería cuadrático, y se
   llama en cada repintado de una card. */
const PEER_CACHE = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;

function jugadoresAdnLiga(idx) {
  if (!idx || !idx.liga) return new Map();
  if (PEER_CACHE && PEER_CACHE.has(idx)) return PEER_CACHE.get(idx);
  const m = new Map();
  (idx.liga.jugadores || []).forEach(j => {
    try { m.set(j, jugadoresADN(idx, j)); } catch (e) { /* un jugador roto no tumba el grupo */ }
  });
  if (PEER_CACHE) PEER_CACHE.set(idx, m);
  return m;
}

/** Las etiquetas que definen el grupo de un jugador, en texto. */
function jugadoresEtiquetasPeer(adn) {
  if (!adn) return [];
  const out = [];
  if (adn.rolMinutos) out.push(adn.rolMinutos.label);
  if (adn.jerarquia) out.push(adn.jerarquia.label);
  return out;
}

/* =====================================================================
   SIMILITUD MULTI-ETIQUETA · qué tan afines son dos jugadores

   La TAXONOMÍA es la de AUDITORIA_ETIQUETAS_JUGADORES.md, sección I, y NO
   se copia: se lee de los mismos catálogos que etiquetan (I.2 `JERARQUIA`,
   I.3 `PERFILES_TECNICOS`, I.4 `JUGADORES_ROLES_FUNCIONALES`). Hay un test
   que parsea el documento y falla si alguna de las tres listas deja de
   coincidir con él.

   DOS PASOS, y el orden es la regla:

   1 · VOLUMEN (filtro duro). Misma banda de minutos (I.1) o menos de 5
       minutos de diferencia, Y menos de 6 puntos de USG%. Es la misma
       lección del grupo de pares (punto 42): la distorsión grande es de
       VOLUMEN, así que dos jugadores que juegan y usan la pelota muy
       distinto no se comparan por mucho que se parezcan sus etiquetas.
       El «o» de los minutos existe por el borde: 24,9 y 25,1 caen en
       bandas distintas y juegan lo mismo. Sin USG% cargado no se filtra
       por uso: un dato ausente no excluye a nadie.

   2 · ETIQUETAS (puntaje ponderado, 0 a 1):

       función en cancha   50 %   es lo que decide cómo se lo defiende
       perfiles técnicos   30 %   la intersección de los arquetipos
       ADN · jerarquía     20 %   cuánto pesa en su plantel

   El piso es 60 %. Medido sobre los libros reales, se miden contra afines
   el 92 % de los calificados de Reconquista Primera, el 91 % de la U23 y
   el 94 % de DEPORTIVO; los demás caen al escalón siguiente y la pantalla
   lo dice. La U21 (49 calificados) cae más seguido, 69 %: es la muestra.
   ===================================================================== */

const SIMILITUD = {
  piso: 0.60,
  pesos: { funcion: 0.50, perfiles: 0.30, adn: 0.20 },
  tolMinutos: 5,
  tolUsg: 0.06,
};

/**
 * Función en cancha (I.4): 1 si es el mismo rol; 0,6 si el rol de uno es
 * una faceta SECUNDARIA del otro (punto 46); 0,5 si comparten eje —el
 * generador primario y el manejador secundario crean los dos—; 0,25 si
 * solo comparten origen (los dos juegan adentro o los dos afuera).
 */
function jugadoresSimilitudFuncion(a, b) {
  const A = a && a.rolFuncional, B = b && b.rolFuncional;
  if (!A || !B) return 0;
  if (A.id === B.id) return 1;
  const secA = (A.secundarios || []).map(x => x.id);
  const secB = (B.secundarios || []).map(x => x.id);
  if (secA.indexOf(B.id) > -1 || secB.indexOf(A.id) > -1) return 0.6;
  if (A.eje && A.eje === B.eje) return 0.5;
  const pa = a.perfil || {}, pb = b.perfil || {};
  if ((pa.esInterior && pb.esInterior) || (pa.esPerimetral && pb.esPerimetral)) return 0.25;
  return 0;
}

/**
 * Perfiles técnicos (I.3): intersección sobre unión de los arquetipos. Dos
 * jugadores SIN ninguno coinciden en eso —ninguno destaca en un rasgo
 * técnico— y dan 1: es la convención de Jaccard para dos conjuntos vacíos.
 */
function jugadoresSimilitudPerfiles(a, b) {
  const A = new Set(((a && a.arquetipos) || []).map(x => x.id));
  const B = new Set(((b && b.arquetipos) || []).map(x => x.id));
  if (!A.size && !B.size) return 1;
  let comunes = 0;
  A.forEach(x => { if (B.has(x)) comunes++; });
  return comunes / (A.size + B.size - comunes);
}

/**
 * ADN · jerarquía en el plantel (I.2): 1 si es la misma, 0,5 si es la de al
 * lado en la cascada, 0 si están a dos escalones o más. El orden sale de
 * `JERARQUIA`, el mismo que etiqueta.
 */
function jugadoresSimilitudAdn(a, b) {
  const orden = JERARQUIA.map(x => x.id);
  const ia = orden.indexOf(a && a.jerarquia && a.jerarquia.id);
  const ib = orden.indexOf(b && b.jerarquia && b.jerarquia.id);
  if (ia < 0 || ib < 0) return 0;
  const d = Math.abs(ia - ib);
  return d === 0 ? 1 : d === 1 ? 0.5 : 0;
}

/** El filtro de volumen: minutos y uso comparables. */
function jugadoresVolumenComparable(a, b) {
  const pa = (a && a.perfil) || {}, pb = (b && b.perfil) || {};
  const num = (v) => (typeof v === 'number' && isFinite(v)) ? v : null;
  const ma = num(pa.min), mb = num(pb.min);
  const ua = num(pa.usg), ub = num(pb.usg);
  const dMin = (ma !== null && mb !== null) ? Math.abs(ma - mb) : null;
  const dUsg = (ua !== null && ub !== null) ? Math.abs(ua - ub) : null;
  const mismaBanda = !!(a && b && a.rolMinutos && b.rolMinutos && a.rolMinutos.id === b.rolMinutos.id);
  const minutosOk = mismaBanda || (dMin !== null && dMin <= SIMILITUD.tolMinutos);
  const usoOk = dUsg === null || dUsg <= SIMILITUD.tolUsg + 1e-9;
  return { ok: minutosOk && usoOk, minutos: minutosOk, uso: usoOk, dMin: dMin, dUsg: dUsg };
}

/**
 * QUÉ TAN AFINES SON DOS JUGADORES, a partir de sus ADN (`jugadoresADN`).
 *
 * Devuelve el puntaje y su desglose: un «62 %» sin decir de dónde sale no
 * se puede auditar. `afin` exige las DOS cosas —volumen comparable y el
 * piso— porque el puntaje de etiquetas solo no mira cuánto juega nadie.
 */
function jugadoresSimilitud(a, b) {
  const P = SIMILITUD.pesos;
  const funcion = jugadoresSimilitudFuncion(a, b);
  const perfiles = jugadoresSimilitudPerfiles(a, b);
  const adn = jugadoresSimilitudAdn(a, b);
  const total = P.funcion * funcion + P.perfiles * perfiles + P.adn * adn;
  const volumen = jugadoresVolumenComparable(a, b);
  return {
    total: total,
    porcentaje: Math.round(total * 100),
    funcion: funcion, perfiles: perfiles, adn: adn,
    volumen: volumen,
    afin: volumen.ok && total >= SIMILITUD.piso - 1e-9,
  };
}

/**
 * EL GRUPO DE PARES de un jugador.
 *
 * Devuelve {jugadores, n, nivel, etiquetas, label, motivo}. `nivel` dice
 * por qué escalón de la cascada salió, y `motivo` es el texto que la
 * pantalla muestra en el tooltip: sin eso, el DT no puede auditar contra
 * qué muestra se lo está midiendo.
 */
function jugadoresPeerGroup(idx, j, modo) {
  const liga = (idx && idx.liga) || {};
  const todos = liga.jugadores || [];
  const cal = liga.jugadoresCalificados || [];

  const global = () => ({
    jugadores: cal, n: cal.length, nivel: 'global', etiquetas: [],
    label: 'Liga (mediana)',
    /* Se formatea a mano y no con `SGADD.formatear`: este modulo no
       requiere el nucleo —vive del global del navegador— y el motor
       tiene que poder correr en Node para poder testearse. */
    motivo: 'Mediana sobre ' + cal.length + ' jugadores de la liga que llegan al umbral de minutos'
      + (typeof liga.minJugador === 'number'
         ? ' (' + (Math.round(liga.minJugador * 10) / 10).toFixed(1).replace('.', ',') + ').' : '.'),
  });
  /* Último respaldo: sin calificados, la fila de la planilla. No tiene
     lista de jugadores detrás, así que la mediana la resuelve el que
     llama leyendo el TIPO. */
  const tipo = () => ({
    jugadores: [], n: 0, nivel: 'tipo', etiquetas: [],
    label: 'Liga (mediana)',
    motivo: 'La liga no tiene jugadores suficientes por encima del umbral, '
      + 'así que se usa la fila JUGADOR TIPO de la planilla.',
  });

  /* LA VARA DEL SERVIDOR: los rivales del período no están en el índice
     (el log del cliente viene recortado), así que no hay grupo de afines
     que armar. Se compara contra la mediana de la liga del período, y se
     DICE por qué. */
  const vara = liga.vara;
  if (vara) {
    return {
      jugadores: [], n: vara.calificados, nivel: 'servidor', etiquetas: [], vara: vara,
      label: 'Liga del período (mediana)',
      motivo: 'Mediana sobre los ' + vara.calificados + ' jugadores de la liga que llegan al umbral de minutos en la muestra, '
        + 'calculada por el servidor: con tu plan, los jugadores rivales no viajan al panel, así que no se arma un grupo de afines.',
    };
  }

  if (!cal.length && !todos.length) return tipo();
  if (modo === 'global') return cal.length >= PEER_MIN ? global() : tipo();

  const adnMapa = jugadoresAdnLiga(idx);
  const mio = adnMapa.get(j) || (function () {
    try { return jugadoresADN(idx, j); } catch (e) { return null; }
  })();
  if (!mio || !mio.rolMinutos) return cal.length >= PEER_MIN ? global() : tipo();

  const mismos = (fn) => todos.filter(x => { const a = adnMapa.get(x); return a && fn(a); });

  /* 1 · los AFINES: volumen comparable y 60 % de coincidencia de etiquetas.
     Solo entre los CALIFICADOS: las etiquetas de un jugador que no llega
     al umbral van con `~` (punto 8) y no pueden decidir contra quién se
     mide otro. El propio jugador entra si califica, igual que en los
     escalones de abajo. */
  const afines = [];
  cal.forEach(x => {
    const a = adnMapa.get(x);
    if (!a) return;
    const sim = jugadoresSimilitud(mio, a);
    if (sim.afin) afines.push({ jugador: x, similitud: sim });
  });
  if (afines.length >= PEER_MIN) {
    const g = afines.map(x => x.jugador);
    const et = [];
    if (mio.rolFuncional) et.push(mio.rolFuncional.label);
    if (mio.jerarquia) et.push(mio.jerarquia.label);
    return { jugadores: g, n: g.length, nivel: 'afines', etiquetas: et,
      similitudes: afines.map(x => ({ nombre: x.jugador['NOMBRES'], porcentaje: x.similitud.porcentaje })),
      label: 'Afines (' + g.length + ')',
      motivo: 'Mediana calculada sobre ' + g.length + ' jugadores afines: minutos y uso comparables y al menos '
        + Math.round(SIMILITUD.piso * 100) + ' % de coincidencia en función en cancha, perfiles técnicos y jerarquía.' };
  }

  /* 2 · solo la etiqueta PRIMARIA, que es la banda de minutos */
  const g2 = mismos(a => a.rolMinutos && a.rolMinutos.id === mio.rolMinutos.id);
  if (g2.length >= PEER_MIN) {
    const et = [mio.rolMinutos.label];
    return { jugadores: g2, n: g2.length, nivel: 'primaria', etiquetas: et,
      label: 'Pares (' + g2.length + ')',
      motivo: 'Mediana calculada sobre ' + g2.length + ' jugadores con etiqueta «'
        + et.join(' / ') + '». No hubo ' + PEER_MIN + ' jugadores afines (al menos '
        + Math.round(SIMILITUD.piso * 100) + ' % de coincidencia de etiquetas con volumen comparable), '
        + 'así que se agrupó por el rol principal.' };
  }

  /* 3 · la liga entera, DICIÉNDOLO */
  if (cal.length >= PEER_MIN) {
    const g = global();
    g.nivel = 'global';
    g.motivo = 'No hubo ' + PEER_MIN + ' jugadores con el rol «' + mio.rolMinutos.label
      + '», así que se compara contra la liga entera: ' + g.motivo.charAt(0).toLowerCase()
      + g.motivo.slice(1);
    return g;
  }
  return tipo();
}

/**
 * La referencia para un puñado de claves, ya resuelta.
 *
 * Con `nivel: 'tipo'` no hay grupo del que sacar la mediana y se lee la
 * fila de la planilla — que es exactamente lo que hacía la app antes de
 * que existiera todo esto, así que un libro sin muestra se comporta como
 * siempre.
 */
function jugadoresPeerReferencia(idx, j, claves, modo) {
  const g = jugadoresPeerGroup(idx, j, modo);
  const tipo = (idx && idx.liga && idx.liga.jugadorTipo) || {};
  const valores = {};
  (claves || []).forEach(k => {
    if (g.nivel === 'servidor') {
      valores[k] = (typeof SGADD_MUESTRA_J !== 'undefined' && SGADD_MUESTRA_J)
        ? SGADD_MUESTRA_J.medianaDeVara(g.vara, k === 'RT' ? '__RT' : k) : null;
      return;
    }
    if (g.nivel === 'tipo') {
      const v = jugadoresNN(tipo[k]);
      valores[k] = (v === null && k === 'RT') ? jugadoresNN(jugadoresRT(tipo)) : v;
      return;
    }
    valores[k] = jugadoresMediana(g.jugadores.map(x => (k === 'RT') ? jugadoresRT(x) : x[k]));
  });
  return { valores: valores, grupo: g };
}

const JUGADORES_MOTIVO_COMPETENCIA_CHICA =
  'La competencia todavía tiene poca muestra: los cortes salen de sus propios percentiles ' +
  'desde el primer partido y se van a mover a medida que se jueguen más fechas.';
const JUGADORES_MOTIVO_SIN_RESPALDO =
  'El jugador no llega al umbral de minutos de la liga: sus promedios salen de ' +
  'una muestra chica, así que la etiqueta se muestra igual pero con menos respaldo.';

/** El percentil más bajo entre un puñado de métricas de referencia: la
    lectura más corta de "por dónde se lo puede exponer o mejorar". */
function jugadoresPuntoDeFuga(idx, j) {
  const claves = ['eFG%', 'PePP%', 'RTL%', 'AST-PP', 'T1%'];
  const leidas = claves.map(k => idx.leerJugador(j, k)).filter(r => r && r.percentil !== null);
  if (!leidas.length) return null;
  const peor = leidas.slice().sort((a, b) => a.percentil - b.percentil)[0];
  return {
    clave: peor.clave, label: peor.label, formateado: peor.formateado, percentil: peor.percentil,
    texto: 'Su punto de fuga es ' + peor.label.toLowerCase() + ' (' + peor.formateado +
      ', percentil ' + peor.percentil.toFixed(0) + ').',
  };
}

/** Síntesis completa de un jugador: rol por minutos, arquetipos, jerarquía,
    impacto/eficiencia (para las tarjetas Alto/Medio/Bajo) y una conclusión
    táctica. No es una recomendación de renovación de contrato (esto es
    scouting de un club amateur, no gestión de plantel profesional): la
    "conclusión" es la condición de uso, no una decisión de continuidad. */
function jugadoresSintesisPerfil(idx, j) {
  const prom = jugadoresPromediosLiga(idx);
  const rolMinutos = jugadoresRolMinutos(j['MIN']);
  const arquetipos = jugadoresArquetipos(idx, j);
  const jerarquia = jugadoresJerarquia(idx, j);
  const fuga = jugadoresPuntoDeFuga(idx, j);

  const nivelImpacto = (prom.PLAYS === null || typeof j['PLAYS'] !== 'number') ? 'Bajo'
    : j['PLAYS'] > 1.20 * prom.PLAYS ? 'Alto'
    : j['PLAYS'] > prom.PLAYS ? 'Medio' : 'Bajo';
  const impacto = {
    nivel: nivelImpacto, titulo: 'Impacto colectivo',
    detalle: SGADD.formatear('PLAYS', j['PLAYS']) + ' PLAYS · ' + SGADD.formatear('MIN', j['MIN']) + ' MIN',
    texto: nivelImpacto === 'Alto'
      ? 'Máximo volumen de decisiones y minutos del plantel. El equipo se apoya en él cuando el sistema colectivo se traba.'
      : nivelImpacto === 'Medio'
      ? 'Volumen de uso por encima de la media de la liga: participa activamente del armado del juego.'
      : 'Bajo volumen de uso: su aporte no pasa por acumular decisiones.',
  };

  const efgProm = prom['eFG%'];
  const nivelEficiencia = (efgProm === null || typeof j['eFG%'] !== 'number') ? 'Medio'
    : j['eFG%'] > 1.15 * efgProm ? 'Alto'
    : j['eFG%'] >= efgProm ? 'Medio' : 'Bajo';
  const eficiencia = {
    nivel: nivelEficiencia, titulo: 'Eficiencia individual',
    detalle: 'eFG% ' + SGADD.formatear('eFG%', j['eFG%']) + ' · PPP ' + SGADD.formatear('PPP', j['PPP']),
    texto: nivelEficiencia === 'Alto'
      ? 'Convierte con una eficiencia muy por encima del promedio de la liga: no solo participa, resuelve.'
      : nivelEficiencia === 'Medio'
      ? 'Eficiencia sostenible pero mejorable: el volumen compensa lo que le falta de acierto.'
      : 'Eficiencia por debajo de la media de la liga: el volumen de uso no se traduce en producción limpia.',
  };

  const nivelConclusion = (nivelImpacto === 'Alto' || nivelEficiencia === 'Alto') ? 'Alta' : 'Media';
  const partesConclusion = ['Rol actual: ' + rolMinutos.rol + ' (' + rolMinutos.label.toLowerCase() + ', ' +
    SGADD.formatear('MIN', rolMinutos.minutos) + ' MIN de promedio).'];
  if (fuga) partesConclusion.push('Para optimizarlo, atender ' + fuga.label.toLowerCase() + '.');
  const conclusion = { nivel: nivelConclusion, titulo: 'Conclusión táctica', texto: partesConclusion.join(' ') };

  /* Que el jugador califique o no viaja con la síntesis: la ficha marca con
     `~` las etiquetas que se apoyan en una comparación contra la liga que su
     muestra no sostiene (P-7). */
  /* El rol funcional viaja con la síntesis para que la ficha pueda
     mostrar sus SECUNDARIOS. No se recalcula en la vista: dos motores
     que se contradigan entre secciones es peor que ninguno (punto 8). */
  const rolFuncional = jugadoresRolFuncional(jugadoresPerfilBase(idx, j));

  return { rolMinutos, arquetipos, jerarquia, impacto, eficiencia, puntoDeFuga: fuga, conclusion,
    rolFuncional: rolFuncional,
    califica: !!j.__califica };
}

/** z-score de un valor puntual contra la media/desvío del propio jugador. */
function jugadoresZScore(valor, media, desvio) {
  if (typeof valor !== 'number' || typeof media !== 'number' || typeof desvio !== 'number') return null;
  return (valor - media) / (desvio || 1);
}

/** Wrapper de idx.leerJugador() con las props que esperan StatCard/PercentileBar. */
function jugadoresLeer(idx, j, clave) {
  const r = idx.leerJugador(j, clave);
  if (r) { r.muestraSuficiente = r.califica; r.pj = j['PJ']; }
  return r;
}

/** Partidos de un jugador, orden cronológico ascendente. Los sin fecha
    quedan al final — mismo criterio que e.partidos en sgadd-equipos.js.
    Para "más reciente primero" (tab Partidos), el que llama hace .reverse(). */
function jugadoresPartidosOrdenados(idx, clave) {
  const lista = (idx.liga.jugadorPartidos.get(clave) || []).slice();
  lista.sort((a, b) => {
    if (a.__fecha && b.__fecha) return a.__fecha - b.__fecha;
    if (a.__fecha) return -1;
    if (b.__fecha) return 1;
    return 0;
  });
  return lista;
}

/**
 * EL HISTORIAL CONTINUO DEL JUGADOR (v335)
 *
 * En una fase de ELIMINACIÓN el índice abierto trae solo esa fase: el log, la
 * banda de consistencia y las tendencias de un jugador con un único partido
 * de playoff quedaban ciegos ("1 PJ", sin desvío), aunque jugó toda la
 * Regular. La línea de tiempo de UN jugador sí se puede leer de corrido —no
 * es un promedio de liga que mezcle fases—: sus partidos de la Regular
 * (`SGADD_APP.idxRegular`) van antes y los de la fase abierta después, cada
 * uno marcado con su fase. Un partido que está en las dos no se cuenta dos
 * veces. Fuera de una eliminatoria devuelve exactamente el log de siempre.
 * PURA salvo por el índice de la Regular que le pide a la app.
 */
function jugadoresHistoria(idx, clave) {
  const propios = jugadoresPartidosOrdenados(idx, clave);
  const reg = (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxRegular) ? SGADD_APP.idxRegular() : null;
  if (!reg || !reg.liga || !reg.liga.jugadorPartidos) return { partidos: propios, previos: 0, fase: null };
  const ids = new Set(propios.map(p => p.__id).filter(Boolean));
  const antes = jugadoresPartidosOrdenados(reg, clave)
    .filter(p => !p.__id || !ids.has(p.__id))
    .map(p => Object.assign({}, p, { __faseRegular: true }));
  return {
    partidos: antes.concat(propios), previos: antes.length,
    fase: (SGADD_APP.etiquetaRegular && SGADD_APP.etiquetaRegular()) || 'Regular',
  };
}

/** Media y desvío sobre un log ya armado: lo mismo que `statJugador`, pero
    sobre el historial continuo. Menos de 3 valores, nada. */
function jugadoresStatDe(partidos, metrica) {
  const vals = partidos.map(p => p[metrica]).filter(v => typeof v === 'number' && isFinite(v));
  if (vals.length < 3) return null;
  const m = vals.reduce((a, v) => a + v, 0) / vals.length;
  const varianza = vals.reduce((a, v) => a + (v - m) * (v - m), 0) / vals.length;
  return { media: m, desvio: Math.sqrt(varianza), n: vals.length };
}

/**
 * El id canónico del partido de UNA fila de jugador: el que usa Equipos.
 *
 * Desde el join de FECHA en `construirIndice()`, `Base Datos J` hereda la
 * fecha del mismo PARTIDO en `Base Datos E`, así que el `__id` de la fila
 * YA suele ser el bueno. Por eso el primer intento es usarlo tal cual —es
 * exacto, no una inferencia— y recién si no existe en el índice del equipo
 * se cae al match por TEXTO de PARTIDO.
 *
 * Ese fallback sigue haciendo falta para el caso que el join no puede
 * resolver: un cruce con ida y vuelta (mismo `"A vs B"` en dos fechas) donde
 * la fila del jugador viene sin fecha. Ahí el texto no alcanza para saber de
 * qué noche se trata y se abre la primera; es una aproximación conocida, no
 * un dato. La forma de cerrarla de verdad es que la planilla traiga la
 * FECHA en `Base Datos J`.
 */
function jugadoresIdCanonico(idx, p) {
  const e = idx.get(p['EQUIPO']);
  if (!e) return p.__id || null;
  if (p.__id && e.partidosPorId && e.partidosPorId.has(p.__id)) return p.__id;
  const match = e.partidos.find(x => x.__partido === p.__partido);
  return match ? match.__id : (p.__id || null);
}

/** Saca el nombre del rival del string "A vs B", desde la fila de un jugador. */
function jugadoresRival(p) {
  const partido = SGADD.texto(p['PARTIDO']);
  const partes = partido.split(/\s+vs\s+/i);
  if (partes.length !== 2) return partido;
  const mio = SGADD.claveEquipo(p['EQUIPO']);
  const otro = SGADD.claveEquipo(partes[0]) === mio ? partes[1] : partes[0];
  return SGADD.limpiarNombre(otro);
}

/** "L" / "V" / "?" — la condición corta que va en badges y tooltips. */
function jugadoresCondicionCorta(p) {
  const cond = SGADD.texto(p['CONDICION']).toUpperCase();
  return cond === 'LOCAL' ? 'L' : cond === 'VISITANTE' ? 'V' : '?';
}

/** "14/10/2025 - vs RECONQUISTA (L)" — para el tooltip del gráfico de
    evolución: fecha, rival y condición en una sola línea. */
function jugadoresEtiquetaEvolucion(p) {
  return SGADD.formatearFecha(p.__fecha) + ' - vs ' + jugadoresRival(p) + ' (' + jugadoresCondicionCorta(p) + ')';
}

/* =====================================================================
   LOCAL VS. VISITANTE

   Si un jugador rinde distinto de local que de visitante, es una señal de
   scouting real (¿depende del aliento? ¿de dormir en la ruta?). No hay
   equivalente ya calculado para jugadores como e.split en Equipos: se
   arma acá filtrando liga.jugadorPartidos por CONDICION.
   ===================================================================== */

/** Métricas que se comparan entre local y visitante. */
const CLAVES_CONDICION = ['PTS', 'eFG%', 'PLAYS', 'MIN', 'USG%', 'AST-PP'];

/** Con menos partidos de un lado, un solo picazo decide la comparación:
    no hay suficiente para leer "sensibilidad" y no una racha. */
const MIN_PJ_CONDICION = 2;

/** Promedio y cantidad de partidos de un jugador, separado en LOCAL/VISITANTE. */
function jugadoresSplitCondicion(idx, j) {
  const partidos = idx.liga.jugadorPartidos.get(j.__clave) || [];
  const porCondicion = (cond) => partidos.filter(p => SGADD.texto(p['CONDICION']).toUpperCase() === cond);
  const local = porCondicion('LOCAL');
  const visitante = porCondicion('VISITANTE');

  const promedio = (arr, k) => {
    const vals = arr.map(p => p[k]).filter(v => typeof v === 'number' && isFinite(v));
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const armar = (arr) => {
    const o = { pj: arr.length };
    CLAVES_CONDICION.forEach(k => { o[k] = promedio(arr, k); });
    return o;
  };

  const localM = armar(local), visitanteM = armar(visitante);
  const suficiente = localM.pj >= MIN_PJ_CONDICION && visitanteM.pj >= MIN_PJ_CONDICION;

  return {
    local: localM, visitante: visitanteM, suficiente,
    sensibilidad: suficiente ? jugadoresSensibilidadCondicion(localM, visitanteM) : null,
  };
}

/* Umbral = diferencia mínima para no confundir ruido con una tendencia real.
   `tipo` separa métricas de RENDIMIENTO (PTS/eFG%/AST-PP: subir o bajar es
   una mejora o una caída) de métricas de USO (PLAYS/MIN/USG%: cambian el
   rol, no necesariamente la calidad). */
const SENSIBILIDAD_CONDICION = [
  { clave: 'PTS', umbral: 2.0, tipo: 'rendimiento' },
  { clave: 'eFG%', umbral: 0.03, tipo: 'rendimiento' },
  { clave: 'AST-PP', umbral: 0.3, tipo: 'rendimiento' },
  { clave: 'PLAYS', umbral: 2.0, tipo: 'uso' },
  { clave: 'MIN', umbral: 2.0, tipo: 'uso' },
  { clave: 'USG%', umbral: 0.03, tipo: 'uso' },
];

/** El indicador rápido: cuál es la métrica que más cambia entre local y
    visitante (en relación a SU propio umbral, no en términos absolutos —
    así 3 puntos de más en PTS y 3pp de más en eFG% se pueden comparar). */
function jugadoresSensibilidadCondicion(localM, visitanteM) {
  const filas = SENSIBILIDAD_CONDICION.map(def => {
    const l = localM[def.clave], v = visitanteM[def.clave];
    if (l === null || v === null) return null;
    const dif = l - v;
    return { clave: def.clave, tipo: def.tipo, dif: dif, peso: Math.abs(dif) / def.umbral };
  }).filter(Boolean);

  const relevantes = filas.filter(f => f.peso >= 1).sort((a, b) => b.peso - a.peso);
  if (!relevantes.length) {
    return { nivel: 'estable', clave: null, dif: 0,
      texto: 'Rendimiento estable entre local y visitante: ninguna métrica cambia de forma relevante.' };
  }

  const top = relevantes[0];
  const label = SGADD.metrica(top.clave).label;
  const valor = SGADD.formatear(top.clave, Math.abs(top.dif));
  const nivel = top.dif > 0 ? 'local' : 'visitante';
  const texto = top.tipo === 'rendimiento'
    ? 'Mejora de ' + (nivel === 'local' ? 'Local' : 'Visitante') + ' en ' + label +
      ' (' + (top.dif > 0 ? '+' : '-') + valor + ' respecto a la otra condición)'
    : (nivel === 'local' ? 'Más ' : 'Menos ') + label.toLowerCase() + ' de local (' +
      (top.dif > 0 ? '+' : '') + SGADD.formatear(top.clave, top.dif) + ')';

  return { nivel: nivel, clave: top.clave, dif: top.dif, texto: texto };
}

/* =====================================================================
   RUTEO
   ===================================================================== */

function jugadoresLeerRuta() {
  const r = SGADD.Ruta.parse(window.location.hash);
  if (r.seccion !== 'jugadores') return null;
  if (r.planilla) JUGADORES.planillaId = r.planilla;
  if (r.fase) JUGADORES.fase = r.fase;
  SGADD_APP.aplicarTorneoRuta(r.torneo);
  JUGADORES.jugador = r.entidad || null;
  JUGADORES.tab = r.tab || 'general';
  /* Devuelve la ruta PARSEADA: quien llama necesita saber si la planilla
     vino de la URL en ESTA lectura, no si la sección guardó una de un
     render anterior (ver el build). */
  return r;
}

function jugadoresEscribirRuta(reemplazar) {
  const h = SGADD.Ruta.build({
    planilla: JUGADORES.planillaId,
    torneo: SGADD_APP.estado.torneo,
    fase: JUGADORES.fase,
    seccion: 'jugadores',
    entidad: JUGADORES.jugador,
    tab: JUGADORES.jugador ? JUGADORES.tab : null,
  });
  if (reemplazar) history.replaceState(null, '', h);
  else history.pushState(null, '', h);
}

function jugadoresIrA(slug) {
  JUGADORES.jugador = slug || null;
  JUGADORES.tab = 'general';
  jugadoresEscribirRuta(false);
  jugadoresPintar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function jugadoresVerTab(id) {
  JUGADORES.tab = id;
  jugadoresEscribirRuta(true);
  jugadoresPintar();
}

function jugadoresVolver() { jugadoresIrA(null); }

/** Cruza a la sección Equipos, al detalle del partido donde jugó. Reusa el
    box score y el insight que ya tiene Equipos: no hay que duplicarlo acá. */
function jugadoresVerPartido(equipoCrudo, idPartido) {
  if (!equipoCrudo || !idPartido) return;
  const slug = SGADD.claveEquipo(equipoCrudo).toLowerCase().replace(/\s+/g, '-');
  const hash = SGADD.Ruta.build({
    planilla: JUGADORES.planillaId, torneo: SGADD_APP.estado.torneo, fase: JUGADORES.fase,
    seccion: 'equipos', entidad: slug, tab: 'partidos', sub: idPartido,
  });
  history.pushState(null, '', hash);
  if (typeof navigate === 'function') navigate('equipos');
}

/* ===================== CARGA ===================== */

function buildJugadores() {
  SGADD_APP.inicializar();
  const r = jugadoresLeerRuta();
  /* Solo lo que trae LA RUTA pisa la decisión global. Con la copia de la
     sección, cambiar de categoría en el selector la revertía al repintar. */
  if (r && r.planilla) SGADD_APP.estado.planillaId = r.planilla;
  if (r && r.fase) SGADD_APP.estado.fase = r.fase;
  setTimeout(() => SGADD_APP.cargar(), 0);
  /* CON EL ÍNDICE YA EN MEMORIA SE PINTA EN EL ACTO, en una microtarea:
     corre apenas `renderSection` inserta este HTML y ANTES de que el
     navegador pinte. Esperar a `cargar()` en un `setTimeout` dejaba un
     cuadro con la barra sola —la sección «vacía»— aunque no hubiera nada
     que bajar. No se pinta acá adentro porque los gráficos necesitan su
     canvas ya en el DOM. */
  if (SGADD_APP.estado.idx && typeof Promise !== 'undefined') {
    Promise.resolve().then(() => {
      if (typeof currentSection === 'undefined' || currentSection === 'jugadores') jugadoresPintar();
    });
  }
  return `<section id="jugadoresRoot" class="space-y-5">${SGADD_APP.barra()}</section>`;
}

function jugadoresCartel(txt, tono) {
  const c = tono === 'error' ? 'text-red-400' : 'text-muted';
  return `<div class="card rounded-xl p-8 border border-hairline text-center ${c} text-sm">${escapeHtml(txt)}</div>`;
}

/* ===================== RENDER ===================== */

function jugadoresPintar() {
  const root = document.getElementById('jugadoresRoot');
  if (!root) return;
  const st = SGADD_APP.estado;

  const volver = JUGADORES.jugador ? `<button onclick="jugadoresVolver()"
      class="shrink-0 text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-4 py-2.5 hover:bg-surface2 transition-colors">
      ← Todos</button>` : '';

  if (st.error) { root.innerHTML = SGADD_APP.barra({ extra: volver }) + SGADD_UI.aviso('No se pudo cargar', st.error, 'error'); return; }
  if (!st.idx) { root.innerHTML = SGADD_APP.barra({ extra: volver }) + SGADD_UI.cargando('Cargando la categoría…', (SGADD_APP.planillaActual() || {}).label); return; }

  /* LA MUESTRA (punto 139). Con el log recortado del cliente devuelve la
     temporada: ver `jugadoresRecortados` en sgadd-app.js. */
  let idx = (typeof SGADD_APP.idxVista === 'function') ? SGADD_APP.idxVista({ jugadores: true }) : st.idx;
  /* Mismo respaldo que Equipos: un equipo o un jugador sin partidos en la
     muestra se mira sobre el tramo entero en vez de desaparecer. */
  if (idx !== st.idx && ((JUGADORES.filtroEquipo && !idx.get(JUGADORES.filtroEquipo) && st.idx.get(JUGADORES.filtroEquipo))
      || (JUGADORES.jugador && !jugadoresBuscar(idx, JUGADORES.jugador) && jugadoresBuscar(st.idx, JUGADORES.jugador)))) idx = st.idx;
  JUGADORES.planillaId = st.planillaId;
  JUGADORES.fase = st.fase;
  /* UN EQUIPO ELEGIDO QUE NO EXISTE EN ESTE LIBRO SE SUELTA. El filtro
     vive en el estado de la sección y sobrevive al cambio de categoría:
     elegido «RECONQUISTA A» en Primera y pasado a la U23 —donde el equipo
     se llama «RECONQUISTA»—, la grilla escondía el selector y no había
     plantel que mostrar. La sección quedaba vacía y solo un F5, que
     reinicia el estado, la devolvía. Medido en producción el 2026-09-12.
     No se adivina el equivalente: la letra distingue equipos (punto 19). */
  if (JUGADORES.filtroEquipo && !idx.get(JUGADORES.filtroEquipo)) JUGADORES.filtroEquipo = null;
  const j = JUGADORES.jugador ? jugadoresBuscar(idx, JUGADORES.jugador) : null;

  /* Mismo guard que en Equipos y por el mismo motivo: a una ficha se
     llega por hash pegado a mano. La ficha de un jugador es la de su
     equipo, así que el permiso se resuelve por `EQUIPO` — con el nombre
     solo, dos homónimos de equipos distintos abrirían el que no es
     (punto 8). */
  if (j && !SGADD_AUTH.puedeVerEquipo(j['EQUIPO'])) { jugadoresIrA(null); return; }

  SGADD_CHARTS.limpiar();
  root.innerHTML = [
    SGADD_APP.barra({ extra: volver, muestra: 'jugadores' }),
    SGADD_APP.avisoMuestra(),
    j ? jugadoresFicha(idx, j) : jugadoresGrilla(idx),
  ].filter(Boolean).join('');
  SGADD_CHARTS.dibujarPendientes();
  if (typeof SGADD_PBP !== 'undefined') SGADD_PBP.montarPendientes(root);
}

/* ---------- Grilla ---------- */

/* ---------- Landing: elegí un equipo + rankings de la liga ---------- */

function jugadoresVerRanking(id) {
  JUGADORES.rankingAbierto = id;
  /* Cada tabla arranca con su propio orden: un "ordenado por RD" heredado
     de Rebotes no significa nada en la tabla de triples. */
  JUGADORES.rankingOrdenPor = null;
  JUGADORES.rankingOrdenDir = 'desc';
  jugadoresPintar();
}

/** Click en una cabecera de métrica: ordena, y al repetir invierte. */
function jugadoresOrdenarRanking(clave) {
  if (JUGADORES.rankingOrdenPor === clave) {
    JUGADORES.rankingOrdenDir = (JUGADORES.rankingOrdenDir === 'desc') ? 'asc' : 'desc';
  } else {
    JUGADORES.rankingOrdenPor = clave;
    JUGADORES.rankingOrdenDir = 'desc';   // en básquet "más" es lo que se busca primero
  }
  jugadoresPintar();
}

/**
 * Click en un escudo: filtra EN ESTA MISMA SECCIÓN y muestra las cards del
 * plantel de ese club. NO navega a Equipos — que lo hiciera rompía el flujo
 * de trabajo: el DT entra a Jugadores para mirar jugadores, y terminaba en
 * otra pantalla. Volver a tocar el mismo escudo saca el filtro.
 */
function jugadoresElegirEquipo(clave) {
  JUGADORES.filtroEquipo = (JUGADORES.filtroEquipo === clave) ? null : clave;
  jugadoresPintar();
  if (JUGADORES.filtroEquipo) {
    const el = document.getElementById('jugadoresPlantel');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function jugadoresCambiarUmbral(v) {
  const n = parseFloat(String(v).replace(',', '.'));
  JUGADORES.rankingMinManual = isFinite(n) ? n : null;
  jugadoresPintar();
}

function jugadoresPickerEquipos(idx) {
  const lista = idx.lista().slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <h3 class="font-display uppercase tracking-wide text-sm text-ink mb-1">Elegí un equipo</h3>
      <p class="text-[11px] text-muted mb-4">
        Muestra el plantel del club acá mismo, ordenado por minutos. Volvé a tocarlo para quitar el filtro.
      </p>
      ${SGADD_UI.avisoSinEquipo(lista) /* equiposAvisoSinEquipo */}
      ${SGADD_UI.teamPicker(SGADD_AUTH.equiposVisibles(typeof clasifConPjDeTabla === 'function' ? clasifConPjDeTabla(idx, lista) : lista), { onClick: 'jugadoresElegirEquipo', seleccionado: JUGADORES.filtroEquipo })}
    </div>`;
}

function jugadoresTablaRanking(idx, r) {
  if (!r || !r.filas.length) {
    return `<p class="text-xs text-muted py-4">Ningún jugador llega al umbral de minutos.</p>`;
  }

  /* La MISMA tabla sirve a la liga y a un plantel. Lo único que cambia:
     a quién le habla el clic de la cabecera, y que adentro de un plantel
     la columna Equipo dice doce veces lo mismo — es ancho gastado en una
     pantalla donde ya sobra poco. */
  const dePlantel = (r.ambito === 'plantel');
  const alOrdenar = dePlantel ? 'jugadoresOrdenarRankingPlantel' : 'jugadoresOrdenarRanking';

  /* Cabeceras de métrica ordenables. La flecha marca por cuál se está
     ordenando y en qué sentido; el resto queda con un ⇅ tenue para que se
     note que también se pueden tocar. */
  const th = r.columnas.map(k => {
    const activa = (k === r.ordenPor);
    const flecha = activa ? (r.dir === 'asc' ? '▲' : '▼') : '⇅';
    /* `data-metrica` y no el texto: la flecha de orden vive DENTRO del `th`,
       asi que su `textContent` ya no coincide con la sigla y el tooltip del
       glosario no la reconoce. El atributo dice cual es la metrica sin
       depender de como se dibuje la celda. */
    return `<th data-metrica="${SGADD_UI.esc(k)}"
        class="py-1 px-2 text-center align-middle whitespace-nowrap cursor-pointer select-none
        hover:text-accent transition-colors ${activa ? 'text-accent' : ''}"
        onclick="${alOrdenar}('${SGADD_UI.escJs(k)}')"
        title="Ordenar por ${SGADD_UI.esc(k)}"
        aria-sort="${activa ? (r.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"
        ${SGADD_UI.atributosFila('Ordenar por ' + k)}>${SGADD_UI.esc(k)}
      <span class="${activa ? 'text-accent' : 'opacity-40'}">${flecha}</span></th>`;
  }).join('');

  const filas = r.filas.map(f => {
    /* La miniatura (2026-10-08): la foto del jugador si la liga la publicó,
       y si no el escudo, como antes. */
    const equipoFila = f.equipoCrudo || f.equipo;
    const logo = (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(f.equipo) : null;
    const imagen = typeof torneoImagenJugador === 'function'
      ? torneoImagenJugador(f.jugador, equipoFila, 'w-6 h-6')
      : (logo ? `<img src="${SGADD_UI.esc(logo)}" alt="" class="w-5 h-5 object-contain shrink-0">` : '');
    const visible = jugadoresConDorsal(f.jugador, equipoFila);
    /* EL RESALTE DEL EQUIPO PROPIO NO VA EN EL RANKING DEL PLANTEL.

       Sirve para encontrar a los tuyos entre doce equipos rivales, que es
       lo que hace el top 20 de la liga. Adentro de un plantel son TODOS
       del mismo club: pintarlos a todos de naranja no distingue a nadie,
       y encima le compite al unico resalte que ahi si informa — la columna
       por la que se esta ordenando. */
    const propio = (r.ambito !== 'plantel') && SGADD.esEquipoPropio(f.claveEquipo);
    /* Anillo en el más cercano a la mediana del propio top, igual que en
       los rankings de equipos. La columna por la que se ordena va en
       blanco para que se lea de un vistazo cuál manda. */
    const celdas = r.columnas.map(k => {
      const v = f.celdas[k];
      const med = r.medianas[k];
      const esMediana = v !== null && med !== null && r.filas.length > 3 &&
        Math.abs(v - med) === Math.min.apply(null, r.filas.map(x =>
          x.celdas[k] === null ? Infinity : Math.abs(x.celdas[k] - med)));
      const destaca = (k === r.ordenPor);
      const base = k === '+/-' ? SGADD_UI.claseMasMenos(v) : 'text-ink';
      return `<td class="py-1.5 px-2 text-center align-middle font-mono text-xs whitespace-nowrap
        ${destaca ? 'text-white font-semibold' : base}${esMediana ? ' ring-1 ring-accent/50 rounded' : ''}"
        ${esMediana ? 'title="El más cercano a la mediana de este top"' : ''}
        >${SGADD_UI.esc(rankingTexto(k, v, r.modo))}</td>`;
    }).join('');

    const colorPuesto = f.puesto === 1 ? 'text-accent font-bold'
      : f.puesto <= 3 ? 'text-green-400 font-semibold'
        : f.puesto <= 10 ? 'text-ink' : 'text-muted';

    return `
      <tr class="border-b border-hairline/40 last:border-0 cursor-pointer hover:bg-surface2 ${propio ? 'bg-accent/5' : ''}"
          onclick="jugadoresIrA('${SGADD_UI.escJs(f.slug)}')"
          ${SGADD_UI.atributosFila('Abrir la ficha de ' + f.jugador)}>
        <td class="py-1.5 pr-2 text-left align-middle font-mono text-xs ${colorPuesto}">${f.puesto}</td>
        <td class="py-1.5 pr-3 text-left align-middle">
          <div class="flex items-center gap-2 min-w-0">
            ${imagen}
            <span class="text-xs truncate ${propio ? 'text-accent font-semibold' : 'text-white'}">${SGADD_UI.esc(visible)}</span>
          </div>
        </td>
        ${dePlantel ? '' : `<td class="py-1.5 px-2 text-center align-middle text-[11px] text-muted truncate max-w-[9rem]">${SGADD_UI.esc(f.equipo)}</td>`}
        ${celdas}
      </tr>`;
  }).join('');

  const dirTexto = r.dir === 'asc' ? 'de menor a mayor' : 'de mayor a menor';
  const reordenada = (r.ordenPor !== r.orden);

  return `
    <div class="scrollbox"><table class="w-full">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="py-1 pr-2 text-left">#</th>
        <th class="py-1 pr-3 text-left">Jugador</th>
        ${dePlantel ? '' : '<th class="py-1 px-2 text-center">Equipo</th>'}${th}
      </tr></thead>
      <tbody>${filas}</tbody>
    </table></div>
    <p class="text-[11px] text-muted mt-3 leading-snug">
      ${dePlantel
        ? `Los ${r.filas.length} del plantel, ordenados por <span class="font-mono">${SGADD_UI.esc(r.orden)}</span>.`
        : `Top ${r.filas.length} de ${r.elegibles} jugadores con MIN ≥ ${r.umbral.toFixed(2).replace('.', ',')}
           ${r.modo === 'total' ? '<b>de promedio por partido</b>' : ''},
           seleccionados por <span class="font-mono">${SGADD_UI.esc(r.orden)}</span>.`}
      ${reordenada ? 'Mostrados por <span class="font-mono">' + SGADD_UI.esc(r.ordenPor) + '</span> ' + dirTexto + '.' : ''}
      Clic en una cabecera para reordenar, clic en una fila para abrir la ficha.
      El valor con anillo naranja es el más cercano a la mediana ${dePlantel ? 'del plantel' : 'de este top'}.${r.nota ? '<br>' + SGADD_UI.esc(r.nota) : ''}
    </p>`;
}

/**
 * Cambia la escala de los rankings entre promedio y total.
 *
 * Y RESETEA el orden de columna a propósito: un "por RD descendente"
 * elegido sobre promedios no significa lo mismo sobre totales, y
 * arrastrarlo deja al DT mirando un cuadro que él no pidió. Es el mismo
 * criterio que ya se aplica al cambiar de pestaña de ranking.
 */
function jugadoresCambiarModoRanking(modo) {
  JUGADORES.rankingModo = (modo === 'total') ? 'total' : 'promedio';
  JUGADORES.rankingOrdenPor = null;
  JUGADORES.rankingOrdenDir = 'desc';
  jugadoresPintar();
}

/** El texto de una celda de ranking: en totales las cuentas van enteras. */
function rankingTexto(col, v, modo) {
  if (modo === 'total' && RANKING_ACUMULABLES.indexOf(col) >= 0 && typeof v === 'number') {
    return String(Math.round(v));
  }
  return SGADD.formatear(col, v);
}

/* ---------- La ventana de los rankings (v391) ----------

   Temporada · Últimos 4 · 6 · 10, adentro de la card. El índice de la
   ventana lo arma `SGADD_APP.idxUltimos` (cada equipo con sus últimos N).
   El ranking de la LIGA no la ofrece con el log de jugadores recortado
   del cliente (punto 19): recalculado, la liga quedaría formada solo por
   su plantel. El del plantel sí: sus jugadores están en el log. */
function jugadoresVentanaRecortada() {
  return typeof SGADD_APP !== 'undefined' && SGADD_APP.jugadoresRecortados ? SGADD_APP.jugadoresRecortados() : false;
}

function jugadoresIdxVentana(idx, deLiga) {
  const n = JUGADORES.rankingVentana;
  if (!n || (deLiga && jugadoresVentanaRecortada())) return { idx: idx, n: 0, falta: !!n };
  const v = (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxUltimos) ? SGADD_APP.idxUltimos(n) : null;
  /* En el plantel, sin al menos 4 jugadores en la ventana la card se
     quedaría sin tabla y sin el selector para volver: se queda el tramo. */
  const plantelOk = deLiga || !v || ((v.liga.jugadoresPorEquipo.get(JUGADORES.filtroEquipo) || []).length >= 4);
  return (v && plantelOk) ? { idx: v, n: n, falta: false } : { idx: idx, n: 0, falta: true };
}

function jugadoresCambiarVentana(n) {
  JUGADORES.rankingVentana = Number(n) || 0;
  JUGADORES.rankingOrdenPor = null;
  JUGADORES.plantelRankingOrdenPor = null;
  jugadoresPintar();
}

function jugadoresSelectorVentana(vActiva, deLiga, falta) {
  const recortada = deLiga && jugadoresVentanaRecortada();
  const motivo = recortada ? 'Con tu plan el registro de partidos trae solo a tu plantel: la liga de los últimos partidos no se puede armar acá' : null;
  return `<div class="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
      ${SGADD_UI.selectorVentana(vActiva, 'jugadoresCambiarVentana', { deshabilitar: () => motivo })}
      <span class="text-[11px] text-muted font-mono">${vActiva
        ? 'Últimos ' + vActiva + ' partidos de cada equipo · promedios y medianas de esa ventana'
        : 'Todo el tramo de la barra'}${falta && !recortada ? ' · sin partidos para esa ventana: se muestra el tramo' : ''}</span>
    </div>`;
}

function jugadoresBloqueRankings(idxBase) {
  const vent = jugadoresIdxVentana(idxBase, true);
  const idx = vent.idx;
  /* La cobertura decide si el toggle se puede ofrecer: con el acumulado a
     medio calcular —Jujuy trae 17 filas para 260 jugadores— el botón
     prometería un cambio que no puede hacer. */
  const conAcum = (idx.liga.jugadores || []).filter(j => !!j.__acum).length;
  const hayAcum = idx.liga.jugadores.length > 0 &&
    conAcum >= Math.ceil(idx.liga.jugadores.length * 0.8);
  const modo = (hayAcum && JUGADORES.rankingModo === 'total') ? 'total' : 'promedio';
  const op = { ordenPor: JUGADORES.rankingOrdenPor, dir: JUGADORES.rankingOrdenDir, modo: modo };
  const r = jugadoresRanking(idx, JUGADORES.rankingAbierto, op) ||
            jugadoresRanking(idx, JUGADORES_RANKINGS[0].id, op);
  if (!r) return '';
  const tabs = JUGADORES_RANKINGS.map(g => ({ id: g.id, label: g.titulo }));
  const umbral = jugadoresUmbralRanking(idx);

  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <div class="flex flex-wrap items-end gap-3 mb-3">
        <div class="flex-1 min-w-[200px]">
          <h3 class="font-display uppercase tracking-wide text-sm text-ink mb-1">Rankings de la liga · top ${JUGADORES_TOP_N}</h3>
          <p class="text-[11px] text-muted">
            Las mismas tablas de la hoja RANKINGS J, calculadas en vivo sobre ${idx.liga.jugadores.length} jugadores.
          </p>
          ${idx.liga.vara ? `<p class="text-[11px] text-amber-400 mt-1" data-vara-ranking>
            ⚠ En esta muestra, con tu plan, la tabla tiene solo a tu plantel: los jugadores rivales del período no viajan al panel.
            Los percentiles sí se miden contra la liga entera del período (${idx.liga.vara.calificados} jugadores, calculado en el servidor).</p>` : ''}
        </div>
        ${hayAcum ? `
        <div>
          <span class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">Escala</span>
          <div class="inline-flex rounded-md border border-hairline overflow-hidden" role="group"
               aria-label="Mostrar promedios por partido o totales de la fase">
            ${[['promedio', 'Promedios', 'Por partido'], ['total', 'Totales', 'De toda la fase']]
              .map(([id, txt, ayuda]) => `
              <button type="button" onclick="jugadoresCambiarModoRanking('${id}')"
                aria-pressed="${modo === id}" title="${ayuda}"
                class="px-3 py-2 text-[11px] font-semibold transition-colors duration-150
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset
                       ${modo === id ? 'bg-surface2 text-ink' : 'text-muted hover:text-ink'}">${txt}</button>`).join('')}
          </div>
        </div>` : ''}
        <div>
          <label class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">Minutos mínimos</label>
          <input type="number" step="0.5" min="0" value="${umbral.toFixed(1)}"
            onchange="jugadoresCambiarUmbral(this.value)"
            class="w-24 bg-surface2 border border-hairline rounded-md px-3 py-2 text-xs focus:border-accent outline-none">
        </div>
      </div>
      ${jugadoresSelectorVentana(vent.n, true, vent.falta)}
      ${SGADD_UI.tabs(tabs, r.id, 'jugadoresVerRanking')}
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-2">${SGADD_UI.esc(r.titulo)}</h4>
      ${jugadoresTablaRanking(idx, r)}
    </div>`;
}

/* =====================================================================
   RANKING DEL PLANTEL

   Las mismas ocho tablas del top 20, pero ADENTRO de un equipo. Contesta
   otra pregunta: no «quién manda en la liga» sino «cómo se reparte esto
   entre los míos» — que es la que el DT tiene cuando ya eligió un club y
   está mirando su plantel.

   NO SE FILTRA POR MINUTOS. En la liga el umbral existe para que el top
   20 signifique algo: sin él, un especialista de tres noches se cuela
   arriba de los titulares. Adentro de un plantel de quince el umbral de
   liga deja seis, y el DT que abrió el plantel quiere ver el plantel —
   las cards de arriba ya los muestran a todos, y una tabla que muestra la
   mitad se lee como datos que faltan. Los que juegan poco quedan al fondo
   solos, que es exactamente lo que el orden tiene que decir.

   Y SE VA SOLO AL ABRIR UNA FICHA: `jugadoresGrilla` no se llama cuando
   hay un jugador abierto, así que la tabla desaparece sin ninguna guarda
   propia. Colgarla de una condición aparte sería un segundo lugar que se
   desincroniza del primero.
   ===================================================================== */

function jugadoresVerRankingPlantel(id) {
  JUGADORES.plantelRankingAbierto = id;
  JUGADORES.plantelRankingOrdenPor = null;
  JUGADORES.plantelRankingOrdenDir = 'desc';
  jugadoresPintar();
}

function jugadoresOrdenarRankingPlantel(clave) {
  if (JUGADORES.plantelRankingOrdenPor === clave) {
    JUGADORES.plantelRankingOrdenDir = (JUGADORES.plantelRankingOrdenDir === 'desc') ? 'asc' : 'desc';
  } else {
    JUGADORES.plantelRankingOrdenPor = clave;
    JUGADORES.plantelRankingOrdenDir = 'desc';
  }
  jugadoresPintar();
}

function jugadoresCambiarModoRankingPlantel(modo) {
  JUGADORES.plantelRankingModo = (modo === 'total') ? 'total' : 'promedio';
  JUGADORES.plantelRankingOrdenPor = null;
  JUGADORES.plantelRankingOrdenDir = 'desc';
  jugadoresPintar();
}

function jugadoresBloqueRankingPlantel(idxBase) {
  const vent = jugadoresIdxVentana(idxBase, false);
  const idx = vent.idx;
  const clave = JUGADORES.filtroEquipo;
  if (!clave || !idx || !idx.liga) return '';
  const plantel = (idx.liga.jugadoresPorEquipo.get(clave) || []);
  /* Con dos o tres jugadores no hay nada que rankear: la tabla diría lo
     mismo que las cards de arriba, con más ruido. */
  if (plantel.length < 4) return '';

  const e = idx.get(clave);
  const nombre = e ? e.nombre : SGADD.limpiarNombre(plantel[0]['EQUIPO'] || '');

  /* El toggle de escala se ofrece solo si el acumulado cubre a ESTE
     plantel, no a la liga entera: un equipo puede tenerlo completo en un
     libro donde el resto no. Un botón que promete un cambio y no lo hace
     es peor que no tenerlo (CLAUDE.md, punto 8). */
  const conAcum = plantel.filter(j => !!j.__acum).length;
  const hayAcum = conAcum >= Math.ceil(plantel.length * 0.8);
  const modo = (hayAcum && JUGADORES.plantelRankingModo === 'total') ? 'total' : 'promedio';

  const op = {
    pool: plantel, ambito: 'plantel',
    umbral: 0, topN: plantel.length,
    ordenPor: JUGADORES.plantelRankingOrdenPor,
    dir: JUGADORES.plantelRankingOrdenDir,
    modo: modo,
  };
  const r = jugadoresRanking(idx, JUGADORES.plantelRankingAbierto, op) ||
            jugadoresRanking(idx, JUGADORES_RANKINGS[0].id, op);
  if (!r) return '';

  const tabs = JUGADORES_RANKINGS.map(g => ({ id: g.id, label: g.titulo }));

  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline" id="jugadoresRankingPlantel">
      <div class="flex flex-wrap items-end gap-3 mb-3">
        <div class="flex-1 min-w-[200px]">
          <h3 class="font-display uppercase tracking-wide text-sm text-ink mb-1">
            Ranking del plantel · ${SGADD_UI.esc(nombre)}</h3>
          <p class="text-[11px] text-muted">
            Cómo se reparte cada cosa adentro del equipo. Los ${plantel.length} del
            plantel, sin filtro de minutos: los que juegan poco quedan al fondo,
            que es lo que el orden tiene que decir.
          </p>
        </div>
        ${hayAcum ? `
        <div>
          <span class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">Escala</span>
          <div class="inline-flex rounded-md border border-hairline overflow-hidden" role="group"
               aria-label="Mostrar promedios por partido o totales de la fase">
            ${[['promedio', 'Promedios', 'Por partido'], ['total', 'Totales', 'De toda la fase']]
              .map(([id, txt, ayuda]) => `
              <button type="button" onclick="jugadoresCambiarModoRankingPlantel('${id}')"
                aria-pressed="${modo === id}" title="${ayuda}"
                class="px-3 py-2 text-[11px] font-semibold transition-colors duration-150
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset
                       ${modo === id ? 'bg-surface2 text-ink' : 'text-muted hover:text-ink'}">${txt}</button>`).join('')}
          </div>
        </div>` : ''}
        ${typeof SGADD_RANKPDF !== 'undefined' ? `
        <div>
          <span class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">Exportar</span>
          <button type="button" onclick="SGADD_RANKPDF.abrir(SGADD_APP.idxVista({ jugadores: true }))"
            class="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider rounded-md
                   border border-hairline hover:border-accent hover:bg-surface2 transition-colors
                   focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            title="Elegir columnas y generar el PDF de este ranking">🖨 PDF</button>
        </div>` : ''}
      </div>
      ${jugadoresSelectorVentana(vent.n, false, vent.falta)}
      ${SGADD_UI.tabs(tabs, r.id, 'jugadoresVerRankingPlantel')}
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-2">${SGADD_UI.esc(r.titulo)}</h4>
      ${jugadoresTablaRanking(idx, r)}
    </div>`;
}

/**
 * Landing de la sección: picker de escudos + rankings de la liga.
 *
 * La card "Plantel de la liga" se sacó en esta vuelta: repetía lo que ya
 * muestra el tab Plantel de Equipos, y con el picker de arriba llevando
 * directo ahí, tener las dos listas era pedirle al DT que eligiera entre
 * dos caminos al mismo lugar.
 */
/**
 * Plantel del equipo elegido. Aparece SOLO con un equipo seleccionado: sin
 * filtro no hay card (la lista completa de la liga se sacó en su momento
 * por redundante, ver CLAUDE.md).
 *
 * Orden estricto por MIN de mayor a menor: el que más juega es el que más
 * condiciona el partido, independientemente de cuánto anote.
 */
/**
 * Badge del estado de plantel (lesión, refuerzo, baja). Sale del buzón, no
 * de la planilla: sin el módulo cargado devuelve vacío y la card se pinta
 * exactamente como antes.
 *
 * ACTIVO no dibuja nada a propósito: si el 90% del plantel lleva un badge
 * verde, el badge deja de significar algo y solo agrega ruido a la card.
 */
/**
 * Lo que el buzón tiene PENDIENTE sobre este jugador, al lado suyo.
 *
 * Hasta acá el aviso vivía solo adentro del drawer: el DT tenía que
 * abrirlo para enterarse de que el pibe llevaba fechas sin entrar. Son
 * dos niveles y se ven distinto a propósito:
 *
 *   ⏳ aviso  (2-3 fechas) — informa. Casi nunca es una baja: un golpe,
 *                            un viaje, una fecha de sanción.
 *   🔔 alerta (4 o más)    — pide una decisión, y por eso lleva el color
 *                            de advertencia y manda al buzón.
 */
function jugadoresBadgePendiente(j) {
  if (typeof SGADD_BUZON === 'undefined' || !SGADD_BUZON.pendienteDe) return '';
  const a = SGADD_BUZON.pendienteDe(j['NOMBRES'], j['EQUIPO']);
  if (!a) return '';
  const aviso = (a.nivel === 'aviso');
  const clase = aviso ? 'text-muted border-hairline' : 'text-yellow-400 border-yellow-400/40';
  const texto = a.tipo === 'inactividad'
    ? (a.racha + ' fechas sin entrar')
    : (a.tipo === 'reingreso' ? 'volvió a jugar' : 'posible traspaso');
  return `<span class="text-[10px] font-display uppercase tracking-wider px-2.5 py-1 rounded border ${clase}"
    title="${escapeAttr(a.detalle)}">${aviso ? '⏳' : '🔔'} ${escapeHtml(texto)}</span>`;
}

/**
 * Marcar el estado a mano, sin esperar al detector.
 *
 * El motor necesita cuatro fechas para sospechar; el DT sabe HOY que se
 * lesionó. Queda con `origen: "usuario"`, así que ningún escaneo
 * posterior lo pisa ni le vuelve a preguntar (punto 13).
 */
function jugadoresMarcarEstado(slug, idEstado) {
  const idx = SGADD_APP.estado.idx;
  const j = idx ? jugadoresBuscar(idx, slug) : null;
  if (!j || typeof SGADD_BUZON === 'undefined' || !SGADD_BUZON.marcar) return;
  SGADD_BUZON.marcar(j['NOMBRES'], j['EQUIPO'], idEstado);
  jugadoresPintar();
}

/** El control de estado de la ficha: los cuatro, el vigente resaltado. */
function jugadoresControlEstado(j, slug) {
  if (typeof SGADD_ESTADOS === 'undefined' || typeof SGADD_BUZON === 'undefined') return '';
  const actual = SGADD_BUZON.estadoDe(j['NOMBRES'], j['EQUIPO']);
  const botones = SGADD_ESTADOS.ESTADOS.map(e => {
    const vigente = actual && actual.id === e.id;
    return `<button type="button" onclick="jugadoresMarcarEstado('${SGADD_UI.escJs(slug)}', '${SGADD_UI.escJs(e.id)}')"
      title="${escapeAttr(e.descripcion)}" ${vigente ? 'aria-current="true"' : ''}
      class="text-[10px] font-display uppercase tracking-wider px-2 py-1 rounded border transition-colors
             ${vigente ? e.color + ' ' + e.borde + ' bg-surface2' : 'text-muted border-hairline hover:bg-surface2'}">
      ${e.emoji} ${escapeHtml(e.label)}</button>`;
  }).join('');
  return `
    <div class="mt-3 pt-3 border-t border-hairline" data-no-print>
      <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1.5">Estado del jugador</p>
      <div class="flex flex-wrap gap-1.5">${botones}</div>
      <p class="text-[10px] dato-sec leading-snug mt-1.5">
        Lo que marques acá manda sobre el detector automático y queda guardado en este navegador.
      </p>
    </div>`;
}

/**
 * El aviso en la CARD del plantel: una línea corta, sin borde.
 *
 * Es el mismo dato que el badge de la ficha pero acá compite con el
 * nombre, los badges del ADN y cuatro KPIs, así que va como texto y no
 * como pastilla. Si el jugador ya tiene un estado confirmado no se
 * repite: el estado manda sobre la sospecha.
 */
function jugadoresLineaPendiente(j) {
  if (typeof SGADD_BUZON === 'undefined' || !SGADD_BUZON.pendienteDe) return '';
  const est = SGADD_BUZON.estadoDe(j['NOMBRES'], j['EQUIPO']);
  if (est && est.id !== 'ACTIVO') return '';
  const a = SGADD_BUZON.pendienteDe(j['NOMBRES'], j['EQUIPO']);
  if (!a || a.tipo !== 'inactividad') return '';
  const clase = a.nivel === 'aviso' ? 'text-muted' : 'text-yellow-400';
  return `<p class="text-[9px] mt-0.5 ${clase} truncate" title="${escapeAttr(a.detalle)}">
    ${a.nivel === 'aviso' ? '⏳' : '🔔'} ${a.racha} fechas sin entrar</p>`;
}

function jugadoresBadgeEstado(j) {
  if (typeof SGADD_BUZON === 'undefined') return '';
  const est = SGADD_BUZON.estadoDe(j['NOMBRES'], j['EQUIPO']);
  if (!est || est.id === 'ACTIVO') return '';
  const nota = est.descripcion + (est.origen === 'usuario' ? ' · confirmado por el cuerpo técnico' : '');
  return `<p class="text-[9px] mt-0.5 ${est.color} truncate" title="${escapeAttr(nota)}">${est.emoji} ${escapeHtml(est.label)}</p>`;
}

/** 🔥 / 🧊 / ⚓ de UN jugador (punto 162, `sgadd-rachas.js`). Chip chico y
    sin ruido: el ⚓ no se muestra en las cards (es lo normal), solo en la
    ficha. La alerta de carga suma un ⚠ discreto para el preparador físico. */
function jugadoresRacha(idx, j) {
  if (typeof SGADD_RACHAS === 'undefined' || !idx || !j) return null;
  try {
    const hist = jugadoresHistoria(idx, j.__clave);
    return SGADD_RACHAS.analizar(hist.partidos, { idx, equipo: j['EQUIPO'] });
  } catch (e) { return null; }
}
function jugadoresBadgeRacha(idx, j, compacta) {
  const r = jugadoresRacha(idx, j);
  const c = typeof SGADD_RACHAS !== 'undefined' ? SGADD_RACHAS.chip(r) : null;
  if (!c || (compacta && c.estado === 'ancla')) return '';
  const color = c.estado === 'caliente' ? 'text-orange-400 border-orange-400/40'
    : c.estado === 'fria' ? 'text-sky-300 border-sky-300/40' : 'text-muted border-hairline';
  const tam = compacta ? 'text-[9px] px-1.5 py-0.5' : 'text-[10px] px-2.5 py-1';
  const carga = c.carga ? ' <span title="Alerta de carga: produce más a costa de muchos más minutos. Para el preparador físico.">⚠</span>' : '';
  return `<span class="${tam} font-display uppercase tracking-wider rounded border ${color} whitespace-nowrap"
    title="${escapeAttr(c.tooltip)}">${c.emoji}${compacta ? '' : ' ' + escapeHtml(c.texto)}${carga}</span>`;
}

function jugadoresPlantelEquipo(idx) {
  const clave = JUGADORES.filtroEquipo;
  if (!clave) return '';
  const e = idx.get(clave);
  const lista = (idx.liga.jugadoresPorEquipo.get(clave) || [])
    .slice()
    .sort((a, b) => (b['MIN'] || 0) - (a['MIN'] || 0));

  if (!lista.length) {
    return `<div id="jugadoresPlantel" class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <p class="text-xs text-muted">Este equipo no tiene jugadores cargados en la fase activa.</p></div>`;
  }

  const cards = lista.map(j => {
    const adn = jugadoresADN(idx, j);
    const slug = jugadoresSlug(j);
    const logo = (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(j['EQUIPO']) : null;
    const rolMin = adn.rolMinutos;

    /* Badges del ADN compartido: los mismos que muestra la ficha y el
       informe de Scouting. Se recortan a tres para que la card no se
       convierta en un párrafo. */
    const badges = jugadoresBadges(adn).slice(0, 3).map(b => {
      /* Sin respaldo va en gris: el mismo tratamiento que la barra de
         percentil de una muestra pobre. El `~` lo dice sin depender del
         color, que es la regla del punto 14. */
      const color = b.sinRespaldo ? 'text-muted border-hairline'
        : b.tipo === 'jerarquia' ? 'text-accent border-accent/40'
          : b.tipo === 'rol' ? 'text-blue-400 border-blue-400/30'
            : 'text-green-400 border-green-400/30';
      return `<span class="text-[9px] leading-tight px-1.5 py-0.5 rounded-full border ${color} whitespace-nowrap"
        ${b.motivo ? `title="${escapeAttr(b.motivo)}"` : ''}>${escapeHtml(b.texto)}</span>`;
    }).join('');

    const kpi = (k) => `<span class="whitespace-nowrap"><span class="dato-sec">${escapeHtml(k)}</span> <span class="${k === '+/-' ? SGADD_UI.claseMasMenos(j[k]) : ''}">${escapeHtml(SGADD.formatear(k, j[k]))}</span></span>`;
    /* El +/- solo aparece si la planilla lo trae: sumar un "—" fijo a cada
       card de las planillas viejas es ruido, no información. */
    const kpiMasMenos = typeof j['+/-'] === 'number' ? kpi('+/-') : '';

    return `
      <button type="button" onclick="jugadoresIrA('${SGADD_UI.escJs(slug)}')"
        class="flex flex-col gap-2 p-3 rounded-lg border border-hairline hover:border-accent hover:bg-surface2 transition-all duration-200 text-left min-w-0">
        <div class="flex items-center gap-2 min-w-0">
          ${typeof torneoImagenJugador === 'function' ? torneoImagenJugador(j['NOMBRES'], j['EQUIPO'], 'w-8 h-8')
            : logo ? `<img src="${escapeAttr(logo)}" alt="" class="w-8 h-8 object-contain shrink-0">` : ''}
          <div class="min-w-0 flex-1">
            <p class="text-xs text-white font-medium truncate">${escapeHtml(jugadoresConDorsal(j['NOMBRES'], j['EQUIPO']))}</p>
            ${rolMin || jugadoresBadgeTitular(j, true) || jugadoresBadgeRacha(idx, j, true) ? `<div class="flex items-center gap-1.5 min-w-0">
              ${rolMin ? `<p class="text-[10px] ${rolMin.color} truncate" title="${escapeAttr(rolMin.rol)}">${escapeHtml(rolMin.label)}</p>` : ''}
              ${jugadoresBadgeTitular(j, true)}${jugadoresBadgeRacha(idx, j, true)}</div>` : ''}
            ${jugadoresBadgeEstado(j)}
            ${jugadoresLineaPendiente(j)}
          </div>
        </div>
        ${badges ? `<div class="flex flex-wrap gap-1">${badges}</div>` : ''}
        <div class="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[10px] text-ink border-t border-hairline/40 pt-1.5">
          ${kpi('MIN')} ${kpi('PLAYS')} ${kpi('PTS')} ${kpi('eFG%')} ${kpiMasMenos}
        </div>
      </button>`;
  }).join('');

  return `
    <div id="jugadoresPlantel" class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h3 class="font-display uppercase tracking-wide text-sm text-ink">
          Plantel · ${escapeHtml(e ? e.nombre : clave)}
        </h3>
        <!-- Con el picker escondido este boton es el UNICO camino de vuelta,
             asi que dice a donde lleva y no que hace por dentro. -->
        <span class="flex flex-wrap gap-2">
        ${typeof SGADD_FICHA !== 'undefined' && lista.length ? `<button type="button" onclick="SGADD_FICHA.abrirPack('${SGADD_UI.escJs(clave)}')" data-no-print
          class="text-[11px] text-accent border border-accent/60 hover:bg-accent/10 rounded px-2.5 py-1 transition-colors">🖨 Pack PLANTEL</button>` : ''}
        <button type="button" onclick="jugadoresElegirEquipo('${SGADD_UI.escJs(clave)}')"
          class="text-[11px] text-muted hover:text-accent border border-hairline hover:border-accent rounded px-2.5 py-1 transition-colors">
          ← Elegir otro equipo
        </button>
        </span>
      </div>
      <p class="text-[11px] text-muted mb-4">
        ${lista.length} jugador${lista.length === 1 ? '' : 'es'}, ordenados por minutos de mayor a menor.
        Clic en una card para abrir el perfil 360°.
      </p>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">${cards}</div>
    </div>`;
}

/* =====================================================================
   TOP 3 DEL PLANTEL (2026-10-19)

   Los líderes del equipo en cada dimensión del ranking del plantel, en
   una card arriba de las cards del plantel. Sale del MISMO motor que el
   ranking (`jugadoresRanking` con `pool` = el plantel, sin piso de
   minutos, como el ranking del plantel del punto 21): quién entra es el
   top 3 por la métrica del grupo, y las columnas son # · Jugador · PJ ·
   MIN más las de referencia de ese grupo. Cada sub-card lleva
   su marca data-subcard «plantel.top3-» + el id del grupo: el Pack PLANTEL
   las elige de a una.
   ===================================================================== */
const JUGADORES_TOP3_N = 3;
function jugadoresTop3Plantel(idx, clave) {
  if (!idx || !idx.liga || !clave) return [];
  const plantel = (idx.liga.jugadoresPorEquipo && idx.liga.jugadoresPorEquipo.get(clave)) || [];
  if (!plantel.length) return [];
  return JUGADORES_RANKINGS.map((g) => {
    const cols = ['PJ', 'MIN'].concat(g.cols.filter(k => k !== 'PJ' && k !== 'MIN'));
    const r = jugadoresRanking(idx, g.id, { pool: plantel, ambito: 'plantel', umbral: 0, topN: JUGADORES_TOP3_N, cols: cols });
    if (!r || !r.filas.length) return null;
    /* Una columna que la planilla no trae (el +/- de un libro viejo) se
       omite: una columna muerta en «—» es ruido, no información (punto 3 bis). */
    const vivas = cols.filter(k => k === 'PJ' || k === 'MIN' || k === g.orden || r.filas.some(f => f.celdas[k] !== null && f.celdas[k] !== undefined));
    return { id: g.id, titulo: g.titulo, orden: g.orden, cols: vivas, filas: r.filas };
  }).filter(Boolean);
}
/* El plegado vive en el estado del módulo y no en el DOM: la grilla se
   repinta entera (punto 13). Arranca CERRADA: gana espacio en pantallas de staff. */
function jugadoresTop3Plegar(abierto) { JUGADORES.top3Abierto = !!abierto; }
function jugadoresBloqueTop3Plantel(idx, clave, opts) {
  const plegable = !!(opts && opts.plegable);   // solo la pantalla; el PDF lo pide abierto (sin opts)
  const grupos = jugadoresTop3Plantel(idx, clave);
  if (!grupos.length) return '';
  const e = idx.get(clave);
  const th = 'px-2 py-1 text-[10px] uppercase tracking-wider text-muted font-display whitespace-nowrap';
  const sub = (g) => `
      <div class="rounded-lg border border-hairline bg-surface2/30 p-3 min-w-0 top3-sub" data-subcard="plantel.top3-${escapeAttr(g.id)}">
        <p class="text-[11px] uppercase tracking-wider text-accent font-display mb-1">${escapeHtml(g.titulo)}
          <span class="normal-case tracking-normal text-[10px] text-muted">· por ${escapeHtml(SGADD.siglaVisible ? SGADD.siglaVisible(g.orden) : g.orden)}</span></p>
        <div class="scrollbox"><table class="w-full">
          <thead><tr><th class="${th}">#</th><th class="${th} text-left">Jugador</th>
            ${g.cols.map(k => `<th class="${th}" data-metrica="${escapeAttr(k)}">${escapeHtml(SGADD.siglaVisible ? SGADD.siglaVisible(k) : k)}</th>`).join('')}</tr></thead>
          <tbody>${g.filas.map(f => `<tr class="fila-jug cursor-pointer" ${SGADD_UI.atributosFila('Abrir el perfil de ' + f.jugador)}
              onclick="jugadoresIrA('${SGADD_UI.escJs(f.slug)}')">
            <td class="px-2 py-1 text-xs font-mono text-muted">${f.puesto}</td>
            <td class="px-2 py-1 text-left text-xs text-white whitespace-nowrap">${escapeHtml(jugadoresConDorsal(f.jugador, f.equipoCrudo))}</td>
            ${g.cols.map(k => `<td class="px-2 py-1 text-xs font-mono ${k === g.orden ? 'text-accent' : 'text-ink'}">${escapeHtml(SGADD.formatear(k, f.celdas[k]))}</td>`).join('')}
          </tr>`).join('')}</tbody>
        </table></div>
      </div>`;
  const titulo = `TOP 3 del PLANTEL · ${escapeHtml(e ? e.nombre : clave)}`;
  const cuerpo = `
      <p class="text-[11px] text-muted mb-3">Los tres primeros del plantel en cada dimensión del ranking, por promedio por partido y sin piso de minutos. En color, la métrica que ordena.</p>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">${grupos.map(sub).join('')}</div>`;
  if (plegable) {
    return `
    <details id="jugadoresTop3" class="card hub-plegable rounded-xl border border-hairline mb-4" data-top3-plantel="1"
      ${JUGADORES.top3Abierto ? 'open' : ''} ontoggle="jugadoresTop3Plegar(this.open)">
      <summary class="p-4 sm:p-5 cursor-pointer font-display uppercase tracking-wide text-sm text-ink">${titulo}
        <span class="normal-case tracking-normal text-[11px] text-muted font-sans">· plegable</span></summary>
      <div class="px-4 sm:px-5 pb-4 sm:pb-5">${cuerpo}</div>
    </details>`;
  }
  return `
    <div id="jugadoresTop3" class="card rounded-xl p-4 sm:p-5 border border-hairline mb-4" data-top3-plantel="1">
      <h3 class="font-display uppercase tracking-wide text-sm text-ink mb-1">${titulo}</h3>${cuerpo}
    </div>`;
}

/**
 * El landing de Jugadores tiene DOS estados, no uno con cosas encima.
 *
 *   sin equipo   → el picker y el top 20 de la liga.
 *   con equipo   → el plantel de ese club, y nada más.
 *
 * Antes se apilaba todo: el picker seguía ocupando media pantalla
 * después de elegir, y el top 20 de la liga quedaba debajo del plantel
 * contestando una pregunta que el DT ya no está haciendo. Elegir un
 * equipo es entrar a otra vista, no agregarle una card a la anterior.
 *
 * El camino de vuelta es el botón de la card del plantel, que saca el
 * filtro: sin él, esconder el picker dejaría al DT encerrado.
 */
function jugadoresGrilla(idx) {
  const conEquipo = !!JUGADORES.filtroEquipo;
  return [
    conEquipo ? '' : jugadoresPickerEquipos(idx),
    /* El TOP 3 va ARRIBA del plantel (2026-10-19, pedido del club). */
    conEquipo ? jugadoresBloqueTop3Plantel(idx, JUGADORES.filtroEquipo, { plegable: true }) : '',
    jugadoresPlantelEquipo(idx),
    /* El ranking del plantel va DEBAJO de las cards y solo con un equipo
       elegido; el de la liga, solo sin equipo. Nunca conviven: son la
       misma tabla contestando preguntas distintas, y verlas juntas obliga
       a mirar dos veces para saber cuál es cuál. */
    conEquipo ? jugadoresBloqueRankingPlantel(idx) : '',
    conEquipo ? '' : jugadoresBloqueRankings(idx),
  ].filter(Boolean).join('');
}

/* ---------- Ficha ---------- */

function jugadoresFicha(idx, j) {
  const visibles = jugadoresTabsVisibles();
  /* Un link viejo a «Mapa de tiro» cae en Tiro, no en General. */
  if (JUGADORES.tab === 'mapa' && !visibles.some(t => t.id === 'mapa')) JUGADORES.tab = 'tiro';
  /* Cualquier otra solapa que hoy no se ofrece (un link a «quintetos» sin capa)
     abre General CON su botón activo. */
  if (!visibles.some(t => t.id === JUGADORES.tab)) JUGADORES.tab = 'general';
  const tabs = visibles.map(t => ({ id: t.id, label: t.label, disponible: jugadoresTabDisponible(idx, j, t.id) }));
  const actual = visibles.find(t => t.id === JUGADORES.tab) || visibles[0];
  return [
    jugadoresHeader(idx, j),
    `<div class="card rounded-xl p-4 sm:p-5 border border-hairline">
       ${SGADD_UI.tabs(tabs, JUGADORES.tab, 'jugadoresVerTab')}
       <p class="text-[11px] text-muted mb-4 -mt-2">${escapeHtml(actual.pregunta)}</p>
       ${jugadoresTab(idx, j, actual.id)}
     </div>`,
  ].join('');
}

/** La card de conclusiones del jugador (punto 141): medido con las
    métricas de SU función en cancha. Con la capa pbp, las fichas de su
    card de Rendimiento llegan después a su ranura. */
function jugadoresConclusiones(idx, j) {
  if (typeof SGADD_CONCLUSIONES === 'undefined') return '';
  const adn = jugadoresADN(idx, j);
  const c = SGADD_CONCLUSIONES.jugador(idx, j, adn);
  const pbp = typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa && SGADD_PBP.activa() && SGADD_PBP.espacioConclusiones;
  const contexto = 'Medido para su función' + (c.rol ? ' · ' + c.rol : '') + ': ' + c.ejeLabel + '.'
    + (c.califica ? '' : ' No llega al umbral de minutos de la liga: sin percentil, no se juzga.');
  return SGADD_CONCLUSIONES.html(c, { tipo: 'jugador', contexto,
    ranura: pbp ? SGADD_PBP.espacioConclusiones(j['EQUIPO'], j['NOMBRES']) : '' });
}

/** Las pestañas de la ficha: la de Rendimiento solo con la capa `pbp`. Sin
    ella tampoco están Quintetos ni Mapa de tiro: los minutos van en General
    (punto 196) y el tiro ya lo cubre la solapa Tiro. */
function jugadoresTabsVisibles() {
  const pbp = typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa && SGADD_PBP.activa();
  if (pbp) return JUGADORES_TABS.slice();
  return JUGADORES_TABS.filter(t => !t.pbp && t.id !== 'mapa' && t.id !== 'quintetos');
}

function jugadoresTabDisponible(idx, j, id) {
  if (id === 'evolucion' || id === 'partidos') {
    const n = jugadoresHistoria(idx, j.__clave).partidos.length;
    return id === 'evolucion' ? n >= 3 : n >= 1;
  }
  return true;
}

function jugadoresHeader(idx, j) {
  const logo = (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(j['EQUIPO']) : null;
  const rolMin = jugadoresRolMinutos(j['MIN']);
  const jerarquia = jugadoresJerarquia(idx, j);
  const stat = idx.statJugador(j.__clave, 'PTS');

  const hero = ['PTS', 'MIN', 'eFG%', 'USG%'].map(k => SGADD_UI.statCard(jugadoresLeer(idx, j, k))).join('');

  const badgeRol = rolMin ? `
    <span class="text-[10px] font-display uppercase tracking-wider px-2.5 py-1 rounded border ${rolMin.color} border-current/40">
      ${escapeHtml(rolMin.label)} · ${escapeHtml(rolMin.rol)}
    </span>` : '';

  return `
    <div class="card rounded-xl p-4 sm:p-5 border border-hairline">
      <div class="flex items-center gap-4 mb-3">
        ${/* LA FOTO DEL JUGADOR si la liga la publicó (punto 95); si no, el escudo. */
          typeof torneoImagenJugador === 'function' ? torneoImagenJugador(j['NOMBRES'], j['EQUIPO'], 'w-14 h-14')
            : logo ? `<img src="${escapeAttr(logo)}" alt="" class="w-14 h-14 object-contain shrink-0">` : ''}
        <div class="min-w-0 flex-1">
          <h2 class="font-display text-xl sm:text-2xl uppercase tracking-wide text-white truncate">${escapeHtml(jugadoresConDorsal(j['NOMBRES'], j['EQUIPO']))}</h2>
          <p class="text-xs text-muted font-mono">
            ${escapeHtml(SGADD.limpiarNombre(j['EQUIPO']))} · ${jerarquia.emoji} ${escapeHtml(jerarquia.label)}
            ${stat ? ' · consistencia en PTS: ' + stat.media.toFixed(1) + ' ± ' + stat.desvio.toFixed(1) + ' (' + stat.n + ' PJ)' : ''}
          </p>
        </div>
        <button onclick="SGADD_FICHA.abrir()" data-no-print
          class="shrink-0 text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-4 py-2.5
                 hover:border-accent hover:bg-surface2 transition-all duration-200" style="color:#fff">
          📄 Ficha en PDF
        </button>
      </div>
      <div class="mb-4 flex items-center gap-2 flex-wrap">
        ${badgeRol}
        ${jugadoresBadgeTitular(j)}
        ${jugadoresBadgeRacha(idx, j)}
        ${(() => {
          /* En la FICHA el estado sí se muestra completo, con la fecha de
             corte: acá hay lugar y es el dato que explica por qué sus
             promedios se cortaron en la fecha 8. */
          if (typeof SGADD_BUZON === 'undefined') return '';
          const est = SGADD_BUZON.estadoDe(j['NOMBRES'], j['EQUIPO']);
          if (!est || est.id === 'ACTIVO') return '';
          return `<span class="text-[10px] font-display uppercase tracking-wider px-2.5 py-1 rounded border ${est.borde} ${est.color}"
            title="${escapeAttr(est.descripcion)}">${est.emoji} ${escapeHtml(est.label)}${est.desde ? ' · desde ' + escapeHtml(est.desde) : ''}</span>`;
        })()}
        ${jugadoresBadgePendiente(j)}
        ${rolMin && rolMin.urgente ? `<span class="text-[10px] text-yellow-400">⚠ menos de 10 min de promedio: muestra muy chica</span>` : ''}
      </div>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${hero}</div>
      ${jugadoresControlEstado(j, jugadoresSlug(j))}
    </div>`;
}

/* ---------- Tabs ---------- */

function jugadoresTab(idx, j, id) {
  switch (id) {
    case 'general':   return jugadoresTabGeneral(idx, j);
    case 'tiro':      return jugadoresTabTiro(idx, j);
    case 'rendimiento': return jugadoresTabRendimiento(j);
    case 'evolucion': return jugadoresTabEvolucion(idx, j);
    case 'partidos':  return jugadoresTabPartidos(idx, j);
    case 'quintetos': return jugadoresTabQuintetos(j);
    case 'mapa':      return jugadoresBloqueMapaPbp(j);
    case 'diagnostico': return jugadoresConclusiones(idx, j);
    default:          return '';
  }
}

/* ---------- ADN del jugador: render de arquetipos + jerarquía ---------- */

function jugadoresBadgeNivel(nivel) {
  const cls = (nivel === 'Alto' || nivel === 'Alta') ? 'text-green-400 border-green-400/40 bg-green-400/5'
    : (nivel === 'Medio' || nivel === 'Media') ? 'text-accent border-accent/40 bg-accent/5'
    : 'text-muted border-hairline bg-surface2/30';
  return `<span class="text-[10px] font-display uppercase tracking-wider px-2 py-0.5 rounded border shrink-0 ${cls}">${escapeHtml(nivel)}</span>`;
}

function jugadoresTarjetaSintesis(bloque) {
  return `
    <div class="rounded-lg border border-hairline bg-surface2/30 p-4">
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <p class="text-[10px] uppercase tracking-widest text-muted font-display">${escapeHtml(bloque.titulo)}</p>
        ${jugadoresBadgeNivel(bloque.nivel)}
      </div>
      ${bloque.detalle ? `<p class="text-xs font-mono text-ink mb-1.5">${escapeHtml(bloque.detalle)}</p>` : ''}
      <p class="text-[11px] text-muted leading-snug">${escapeHtml(bloque.texto)}</p>
    </div>`;
}

function jugadoresBloqueADN(sintesis, j) {
  /* Una etiqueta RELATIVA sobre un jugador que no califica se muestra igual
     —la regla es no esconder el dato— pero con `~` y en gris, como el
     percentil de una muestra pobre. P-7 de la auditoría. */
  const flojo = () => !sintesis.califica;
  const nota = () => flojo() ? ' · ' + JUGADORES_MOTIVO_SIN_RESPALDO : '';

  /* LA FUNCIÓN EN CANCHA, CON SUS DOS CARAS.

     La cascada elige UNA para el plan defensivo —ahí hay que decidir una
     marca, no describir— pero un interior que protege el aro Y finaliza
     cerca tiene dos facetas reales, y mostrar solo la primera las borra.
     El secundario va visualmente subordinado: sigue siendo una etiqueta,
     no un segundo rol. */
  const rolBloque = () => {
    const rf = sintesis.rolFuncional;
    if (!rf) return '';
    const sec = (rf.secundarios || []).map(x => `
        <span class="inline-flex items-center gap-1 text-[10px] ${flojo() ? 'text-muted' : 'text-blue-400/80'}
                     border border-hairline rounded-full px-2 py-0.5 mr-1.5"
              title="${escapeAttr('También ' + x.detalle + nota())}">
          ${flojo() ? '~ ' : ''}+ ${escapeHtml(x.label)}
        </span>`).join('');
    return `
      <p class="text-[10px] uppercase tracking-wider text-muted font-display mt-3 mb-1.5">Función en cancha</p>
      <div>
        <span class="inline-flex items-center gap-1 text-[11px] ${flojo() ? 'text-muted' : 'text-blue-400'}
                     bg-surface2/60 border border-hairline rounded-full px-2.5 py-1 mr-1.5 mb-1.5"
              title="${escapeAttr(rf.detalle + nota())}">
          ${flojo() ? '~ ' : ''}${escapeHtml(rf.label)}
        </span>${sec}
      </div>`;
  };

  const arqs = sintesis.arquetipos.length
    ? sintesis.arquetipos.map(a => `
        <span class="inline-flex items-center gap-1 text-[11px] ${flojo() ? 'text-muted' : ''} bg-surface2/60 border border-hairline rounded-full px-2.5 py-1 mr-1.5 mb-1.5"
              title="${escapeAttr(a.detalle + nota())}">
          ${flojo() ? '~ ' : ''}${a.emoji} ${escapeHtml(a.label)}
        </span>`).join('')
    : `<p class="text-xs text-muted">Ningún perfil técnico se destaca lo suficiente todavía.</p>`;

  return `
    <div class="rounded-lg border border-accent/40 bg-accent/5 p-4 mb-5">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-1">ADN del jugador</p>
      <h4 class="font-display text-lg sm:text-xl uppercase tracking-wide ${flojo() ? 'text-muted' : 'text-ink'} leading-tight"
          title="${escapeAttr(sintesis.jerarquia.descripcion + nota())}">
        ${flojo() ? '~ ' : ''}${sintesis.jerarquia.emoji} ${escapeHtml(sintesis.jerarquia.label)}
      </h4>
      <p class="text-xs text-muted mt-1 mb-3 leading-snug">${escapeHtml(sintesis.jerarquia.descripcion)}</p>
      ${flojo()
        ? `<p class="text-[10px] text-yellow-400 mb-3 leading-snug">~ ${escapeHtml(JUGADORES_MOTIVO_SIN_RESPALDO)}</p>` : ''}
      <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1.5">Perfiles técnicos</p>
      <div>${arqs}</div>
      ${rolBloque()}
      ${/* Las etiquetas por tramo del reloj (2026-10-19): llegan con el
           play-by-play, después del primer pintado. Sin la capa, nada. */
        j && typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa && SGADD_PBP.activa() ? SGADD_PBP.espacioTramos(j['NOMBRES'], j['EQUIPO']) : ''}
    </div>`;
}

/** Tarjeta comparativa Local vs. Visitante, con el badge de sensibilidad. */
/* =====================================================================
   EL BLOQUE «VARA DE MEDICIÓN»

   Va PLEGADO y al final del tab: es auditoría, no lectura de cancha. El
   DT abre la ficha para mirar al jugador; el que viene a preguntarse por
   qué el motor decidió lo que decidió abre esto.

   Los tonos son los del punto 15 —vocabulario cerrado, contraste ya
   medido— y NO colores sueltos: este bloque también se imprime, y un hex
   crudo no sobrevive al aplanado del papel.
   ===================================================================== */
/* VA CON `.no-imprimir`. El PDF de la ficha reusa estos mismos bloques
   (punto 7.6 ter) y es la hoja que el DT se lleva a la charla con UN
   jugador: treinta y dos filas de auditoría ahí adentro son ruido, y
   encima empujan la ficha a una carilla más. Quien audita lo hace en
   pantalla; el manual imprime la matriz de los seis niveles. */
/**
 * Solo ADMIN, y `ABIERTO` tampoco.
 *
 * La vara contesta «con qué números se decidió esto», que es una
 * pregunta sobre el MOTOR y no sobre el jugador. Al cliente le suma
 * treinta y dos filas de ruido debajo de su ficha, y al que entra sin
 * sesión también — así que acá no vale `sinRestricciones()`, que deja
 * pasar al público junto con el admin.
 *
 * Falla CERRADO: sin `SGADD_AUTH` cargado no se pinta. No es una
 * frontera de seguridad —nada de esto lo es, punto 19— pero el modo de
 * equivocarse barato es no mostrarlo.
 */
function jugadoresVaraVisible() {
  try {
    return typeof SGADD_AUTH !== 'undefined'
      && SGADD_AUTH.rol() === SGADD_AUTH.ROLES.ADMIN;
  } catch (e) { return false; }
}

function jugadoresBloqueVara(idx) {
  if (!jugadoresVaraVisible()) return '';
  const v = jugadoresVara(idx);
  if (!v) return '';

  const chip = (origen) => {
    const o = VARA_ORIGENES[origen] || { label: origen || '—', tono: 'neutro' };
    /* `zona-<tono>` solo define la VARIABLE; el color lo pinta
       `zona-texto`. Sin las dos el chip sale del color heredado y el
       semáforo no se ve — y en papel tampoco, que es donde se audita. */
    return `<span class="zona-${o.tono} zona-texto text-[10px] uppercase tracking-wider">${escapeHtml(o.label)}</span>`;
  };
  const nf = (x) => (x === null || x === undefined) ? '—'
    : String(Math.round(x * 1000) / 1000).replace('.', ',');

  const filas = v.umbrales.map(u => {
    /* El valor de referencia que se muestra al lado NO es el mismo en
       los dos casos: para un absoluto no existe semilla —vale igual en
       las seis ligas— y mostrar el literal ahí sugeriría que se movió. */
    const ref = u.origen === 'absoluto' ? '—' : nf(u.semilla === null ? u.base : u.semilla);
    return `<tr>
        <td class="font-mono">${escapeHtml(u.clave)}</td>
        <td>${escapeHtml(u.metrica || '—')}</td>
        <td class="font-mono">${nf(u.valor)}</td>
        <td class="font-mono text-muted">${ref}</td>
        <td>${chip(u.origen)}${u.acotado
          ? ' <span class="text-[10px] text-muted" title="El percentil real caía fuera del rango observado en libros reales y se acotó: es lo que impide que una liga floja fabrique «tiradores de élite».">acotado</span>'
          : ''}</td>
      </tr>`;
  }).join('');

  const resumen = ['vivo', 'mezcla', 'tier', 'absoluto']
    .filter(k => v.cuenta[k])
    .map(k => v.cuenta[k] + ' ' + (VARA_ORIGENES[k] ? VARA_ORIGENES[k].label.toLowerCase() : k))
    .join(' · ');

  return `
    <details class="no-imprimir mt-6 rounded-lg border border-hairline bg-surface2/40">
      <summary class="cursor-pointer select-none px-4 py-2.5 text-[11px] uppercase tracking-widest font-display text-muted">
        Vara de medición · ${escapeHtml(v.nivelLabel)}
        <span class="normal-case tracking-normal">(${escapeHtml(resumen)})</span>
      </summary>
      <div class="px-4 pb-4">
        <p class="text-xs text-muted leading-snug mb-1">
          Con qué números se decidieron las etiquetas de esta pantalla.
          ${escapeHtml(v.nivelNota || '')}
        </p>
        <p class="text-[11px] text-muted leading-snug mb-3">
          ${escapeHtml(v.origenNivelTexto || '')}
          Muestra: ${v.muestra.partidos} partidos · ${v.muestra.n} jugadores calificados.
        </p>
        <div class="scrollbox">
          <table class="w-full text-xs">
            <thead><tr>
              <th>Umbral</th><th>Métrica</th><th>Vigente</th><th>Semilla</th><th>Procedencia</th>
            </tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>
        <p class="text-[11px] text-muted leading-snug mt-3">
          <b>Fijo</b>: describe economía del básquet y vale igual en cualquier liga.
          <b>Nivel</b>: la semilla medida del nivel declarado, porque todavía no hay muestra.
          <b>En transición</b>: se está pasando de esa semilla al percentil real.
          <b>Medido</b>: el percentil sobre los calificados de esta competencia.
        </p>
      </div>
    </details>`;
}

function jugadoresBloqueCondicion(idx, j) {
  const split = jugadoresSplitCondicion(idx, j);
  if (!split.suficiente) {
    return SGADD_UI.aviso('Local vs. Visitante',
      'Hacen falta al menos ' + MIN_PJ_CONDICION + ' partidos de local y ' + MIN_PJ_CONDICION + ' de visitante para comparar. ' +
      'Lleva ' + split.local.pj + ' de local y ' + split.visitante.pj + ' de visitante.');
  }

  const filas = CLAVES_CONDICION.map(k => {
    const l = split.local[k], v = split.visitante[k];
    const dif = (l !== null && v !== null) ? l - v : null;
    const m = SGADD.metrica(k);
    const mejorLocal = dif === null ? null : (m.invertida ? dif < 0 : dif > 0);
    return `<tr class="border-b border-hairline/40 last:border-0">
      <td class="py-1.5 pr-3 text-xs">${escapeHtml(m.label)}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-ink">${escapeHtml(SGADD.formatear(k, l))}</td>
      <td class="py-1.5 pr-3 font-mono text-xs text-ink">${escapeHtml(SGADD.formatear(k, v))}</td>
      <td class="py-1.5 font-mono text-xs ${dif === null ? 'text-muted' : mejorLocal ? 'text-green-400' : 'text-red-400'}">
        ${dif === null ? '—' : (dif > 0 ? '+' : '') + escapeHtml(SGADD.formatear(k, dif))}
      </td>
    </tr>`;
  }).join('');

  const sens = split.sensibilidad;
  const colorBadge = sens.nivel === 'estable' ? 'text-muted border-hairline bg-surface2/30'
    : sens.nivel === 'local' ? 'text-green-400 border-green-400/40 bg-green-400/5'
    : 'text-accent border-accent/40 bg-accent/5';
  const etiquetaBadge = sens.nivel === 'estable' ? 'Rendimiento estable'
    : sens.nivel === 'local' ? 'Sensible: mejor de Local' : 'Sensible: mejor de Visitante';

  return `
    <div class="rounded-lg border border-hairline bg-surface2/30 p-4 mb-6">
      <div class="flex items-center justify-between gap-2 mb-3">
        <h5 class="font-display uppercase tracking-wide text-xs text-accent">Local vs. Visitante</h5>
        <span class="text-[10px] font-display uppercase tracking-wider px-2 py-0.5 rounded border shrink-0 ${colorBadge}">${escapeHtml(etiquetaBadge)}</span>
      </div>
      <div class="scrollbox"><table class="w-full text-left">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="pb-1 pr-3">Métrica</th><th class="pb-1 pr-3">Local (${split.local.pj})</th>
          <th class="pb-1 pr-3">Visitante (${split.visitante.pj})</th><th class="pb-1">Dif</th>
        </tr></thead><tbody>${filas}</tbody></table></div>
      <p class="text-[11px] text-muted mt-3 leading-snug">${escapeHtml(sens.texto)}</p>
    </div>`;
}

/* Sin play-by-play no hay quintetos: quedan sus minutos según el resultado. */
function jugadoresMinutosSinCapa(idx, j) {
  if (typeof SGADD_BOXUI === 'undefined' || !idx) return '';
  if (typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa && SGADD_PBP.activa()) return '';
  return SGADD_BOXUI.minutosJugador(idx, j);
}

function jugadoresTabGeneral(idx, j) {
  const carta = (id) => jugadoresCardRef(idx, j, JUGADORES_CARDS_REF.find(c => c.id === id));
  const sintesis = jugadoresSintesisPerfil(idx, j);
  const conclusionBloque = {
    nivel: sintesis.conclusion.nivel, titulo: sintesis.conclusion.titulo,
    detalle: sintesis.puntoDeFuga ? sintesis.puntoDeFuga.label : null,
    texto: sintesis.conclusion.texto,
  };

  const cards = ['TS%', 'AST-PP', 'RT', 'PePP%'].map(k => SGADD_UI.statCard(jugadoresLeer(idx, j, k))).join('');

  const vistaOtras = {
    label: 'Otras estadísticas', descriptiva: false,
    filas: ['AST', 'PR', 'PP', 'TC', 'TR'].map(k => idx.leerJugador(j, k)).filter(Boolean),
  };
  /* `+/-` entra a la tabla solo si la planilla lo trae (MotorStats v30+).
     Con las planillas viejas la fila saldría con "—" en valor y percentil:
     una fila muerta permanente en la vista principal del jugador. */
  const clavesMarcador = ['PTS', 'PLAYS', 'MIN'];
  if (typeof j['+/-'] === 'number') clavesMarcador.push('+/-');
  const vistaMarcador = {
    label: 'Marcador y contexto', descriptiva: false,
    filas: clavesMarcador.map(k => idx.leerJugador(j, k)).filter(Boolean),
  };

  /* Cada bloque lleva `data-subcard` (2026-10-18): la exportación a PDF
     arma su lista de cards y sub-cards desde ESTAS marcas y poda lo que el
     DT destilda (SGADD_FICHA). Un bloque nuevo sin marca no se puede elegir
     y un test lo denuncia. Las marcas no cambian nada en pantalla. */
  return `
    <div data-subcard="general.adn">${jugadoresBloqueADN(sintesis, j)}</div>
    <div data-subcard="general.sintesis" class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
      ${jugadoresTarjetaSintesis(sintesis.impacto)}
      ${jugadoresTarjetaSintesis(sintesis.eficiencia)}
      ${jugadoresTarjetaSintesis(conclusionBloque)}
    </div>
    <div data-subcard="general.condicion">${jugadoresBloqueCondicion(idx, j)}</div>
    <div data-subcard="general.kpis" class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">${cards}</div>
    ${jugadoresMinutosSinCapa(idx, j)}
    <div data-subcard-de="general.uso general.pases" class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
      <div data-subcard="general.uso">${carta('uso')}</div>
      <div data-subcard="general.pases">${carta('pases')}</div>
    </div>
    <div data-subcard="general.tablas">
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        ${SGADD_UI.metricTable(vistaMarcador)}
        ${SGADD_UI.metricTable(vistaOtras)}
      </div>
      <p class="text-[11px] text-muted mt-4 leading-snug">
        Percentiles contra el resto de la liga que llega al umbral de minutos.
        ${j.__califica ? '' : 'Este jugador está debajo de ese umbral: sus datos se muestran, pero sin percentil, para no mentir con poca muestra.'}
      </p>
    </div>
    ${jugadoresBloqueVara(idx)}`;
}

/* =====================================================================
   LAS TRES CARDS COMPARADAS

   Qué mide cada una y con qué claves REALES de la planilla. El pedido
   nombró algunas por su nombre de la NBA; acá va la traducción, que no
   es cosmética:

     «TOV%»            → `PePP%`   (PP / PLAYS, tasa de pérdidas)
     «Ratio AST/TO»    → `AST-PP`  (asistencias por pérdida)
     «Puntos por Posesión» → `PPP`

   LO QUE NO ENTRA, Y POR QUÉ. El pedido también pedía «Net Rating /
   On-Off +/-» para el jugador:

   - `NET RTNG` y `RTNG OFF/DEF` son columnas de EQUIPO (`PROMEDIOS 4F`).
     No existen por jugador y derivarlas sería inventarlas.
   - El On-Off necesita saber quiénes estaban en cancha, o sea el
     play-by-play que la planilla no trae (B-7 del punto 10 bis, trabado
     del lado de MotorStats).
   - `+/-` SÍ existe, y por eso se muestra en la card de Uso — pero SIN
     barra de referencia. El punto 3 bis ya fijó que no entra a rankings
     ni a desvíos porque depende de los otros cuatro que estaban en
     cancha; una mediana de pares sobre `+/-` ordenaría equipos
     disfrazados de jugadores, que es el mismo error con otra ropa.
   ===================================================================== */

/* MÉTRICAS SIN LADO BUENO NI LADO MALO.

   Es la regla del punto 4: «ningún eje tiene lado bueno y lado malo;
   cuidar el balón no es mejor que arriesgar, es distinto». Los
   INTENTOS y la CARGA son selección de tiro y decisión del cuerpo
   técnico, no rendimiento: tirar menos triples que sus pares no es
   peor, es otro jugador. Pintarlo de rojo convertiría una
   descripción de estilo en un reproche.

   Lo que SÍ lleva semáforo son los RESULTADOS —convertidos, eFG%,
   TS%, PPP, puntos, asistencias, pérdidas—, donde más (o menos, si la
   métrica está invertida) es inequívocamente mejor.

   El número igual se muestra: lo que se saca es el color, no el dato.
   Es el mismo criterio del `~` del percentil (punto 8) — mostrar y
   quitarle autoridad, nunca esconder. */
const JUGADORES_REF_NEUTRAS = ['T2I', 'T3I', 'T1I', 'USG%', 'PLAYS', 'MIN'];

const JUGADORES_CARDS_REF = [
  { id: 'tiro', label: 'Tiro · volumen y eficiencia',
    pregunta: '¿Tira más o menos que sus pares, y le entra mejor?',
    claves: ['T2I', 'T2C', 'T3I', 'T3C', 'eFG%', 'TS%', 'PPP'] },
  { id: 'uso', label: 'Uso e impacto',
    pregunta: '¿Cuánta carga ofensiva se lleva, y qué rinde con ella?',
    claves: ['USG%', 'PLAYS', 'PPP', 'PTS'], suelta: '+/-' },
  { id: 'pases', label: 'Pases y pérdidas',
    pregunta: '¿Crea para los demás y cuida la pelota?',
    claves: ['AST', 'AST%', 'PePP%', 'AST-PP'] },
];

function jugadoresCambiarRef(modo) {
  if (JUGADORES.refModo === modo) return;
  JUGADORES.refModo = modo;
  jugadoresPintar();
}

/* El conmutador. Va en el encabezado de CADA card y escribe un estado
   compartido, así que tocarlo en una las cambia a las tres: es lo que
   pedía «unificado» sin obligar al DT a subir a buscar un control que
   está en otra pestaña. */
function jugadoresToggleRef() {
  return `<div class="flex items-center gap-1" role="group" aria-label="Contra quién se compara">
    ${PEER_MODOS.map(m => `<button onclick="jugadoresCambiarRef('${m.id}')"
      title="${escapeHtml(m.titulo)}"
      aria-pressed="${JUGADORES.refModo === m.id}"
      class="px-2 py-1 rounded text-[10px] uppercase tracking-wider transition-colors ${
        JUGADORES.refModo === m.id
          ? 'bg-accent text-base' : 'border border-hairline text-muted hover:text-ink'}">${
      escapeHtml(m.label)}</button>`).join('')}
  </div>`;
}

/* La comparación de UNA métrica. El delta se expresa en la unidad de la
   métrica —puntos porcentuales para las tasas, múltiplo para las
   cuentas— porque un «+0,09» sobre un eFG% y un «+0,09» sobre T2I no
   significan lo mismo ni de lejos. */
function jugadoresFilaRef(idx, j, clave, ref) {
  const m = SGADD.METRICAS[clave] || {};
  const propio = (clave === 'RT') ? jugadoresRT(j) : jugadoresNN(j[clave]);
  const base = ref.valores[clave];
  const fmt = (x) => (x === null || x === undefined) ? '—' : SGADD.formatear(clave, x);

  /* DOS CLASES, y hacen falta las dos. `tono-*` solo existe dentro de
     `@media print` (punto 7.6): en pantalla no pinta nada, y ahi manda
     la clase de Tailwind. Al reves, el aplanado del papel
     (`body * { color: #111 !important }`) se comeria el verde y el
     rojo, y la lectura rapida de «esto lo hace mejor / peor que sus
     pares» es justo para lo que estan los colores. */
  let delta = '—', tono = 'text-muted tono-neutro';
  if (propio !== null && base !== null && base !== undefined) {
    const esTasa = m.formato === 'pct';
    const dif = propio - base;
    /* `invertida` es la dirección de la métrica: en PePP% perder menos es
       mejor. Pintar de verde «superó el valor» contradiría al resto del
       sistema, donde el verde siempre significa ventaja. */
    const bueno = m.invertida ? dif < 0 : dif > 0;
    const nulo = Math.abs(dif) < 1e-9;
    const neutra = JUGADORES_REF_NEUTRAS.indexOf(clave) > -1;
    tono = (nulo || neutra) ? 'text-muted tono-neutro'
      : (bueno ? 'text-green-400 tono-alto' : 'text-red-400 tono-bajo');
    /* `SGADD.formatear` toma una CLAVE DE METRICA, no un nombre de
       formato: pasarle 'num1' cae a un default de dos decimales, que
       para puntos porcentuales es ruido («+12,00 pp»). El delta se
       arma a mano, con la coma decimal del resto del panel. */
    const uno = (x) => (Math.round(x * 10) / 10).toFixed(1).replace('.', ',');
    const signo = dif >= 0 ? '+' : '−';
    if (esTasa) {
      delta = signo + uno(Math.abs(dif) * 100) + ' pp';
    } else if (base) {
      delta = (Math.round((propio / base) * 100) / 100).toFixed(2).replace('.', ',') + 'x';
    } else {
      /* Sin referencia con la que dividir, la diferencia cruda es lo
         unico honesto: un multiplo contra cero no existe. */
      delta = signo + uno(Math.abs(dif));
    }
  }

  /* La barra compara contra la referencia y se recorta al doble: un
     jugador que triplica a sus pares llenaría la barra y taparía la
     diferencia entre los que están cerca, que es lo que hay que leer. */
  const pct = (propio !== null && base) ? Math.max(0, Math.min(100, (propio / base) * 50)) : null;

  return `<tr class="border-b border-hairline/40 last:border-0">
    <td class="py-1.5 pr-3 text-xs text-white font-medium" data-metrica="${escapeHtml(clave)}">${
      escapeHtml(m.label || clave)}</td>
    <td class="py-1.5 pr-3 font-mono text-xs text-ink text-right">${escapeHtml(fmt(propio))}</td>
    <td class="py-1.5 pr-3 font-mono text-xs text-muted text-right"
      title="${escapeHtml(ref.grupo.motivo)}">${escapeHtml(fmt(base))}</td>
    <td class="py-1.5 pr-3 font-mono text-xs text-right ${tono}">${escapeHtml(delta)}</td>
    <td class="py-1.5 w-24">${pct === null ? '' :
      `<div class="h-1.5 rounded bg-surface2 overflow-hidden" aria-hidden="true">
        <div class="h-full rounded" style="width:${pct.toFixed(1)}%;background:var(--acento)"></div>
      </div>`}</td>
  </tr>`;
}

/**
 * UNA de las tres cards comparadas.
 *
 * El nivel de la cascada se DICE en la card, no solo en el tooltip: una
 * referencia que se degradó de «pares» a «la liga entera» sigue siendo
 * una respuesta válida, pero a otra pregunta.
 */
function jugadoresCardRef(idx, j, card) {
  const ref = jugadoresPeerReferencia(idx, j, card.claves, JUGADORES.refModo);
  const g = ref.grupo;
  const degradado = JUGADORES.refModo === 'pares' && g.nivel !== 'afines';
  const filas = card.claves.map(k => jugadoresFilaRef(idx, j, k, ref)).join('');

  /* `+/-` va suelto y sin comparar: ver el comentario de
     `JUGADORES_CARDS_REF`. Solo si la planilla lo trae. */
  const suelta = (card.suelta && typeof j[card.suelta] === 'number')
    ? `<p class="text-[11px] text-muted mt-2 leading-snug">
        <b class="text-ink">+/-</b> ${escapeHtml(SGADD.formatear('+/-', j['+/-']))} ·
        va sin comparar a propósito: depende de los otros cuatro que estaban en cancha,
        así que una mediana de pares ordenaría equipos disfrazados de jugadores.</p>`
    : '';

  return `<section class="card rounded-xl p-4 border border-hairline">
    <div class="flex items-baseline justify-between gap-3 flex-wrap mb-1">
      <h5 class="font-display uppercase tracking-wide text-xs text-accent">${escapeHtml(card.label)}</h5>
      ${jugadoresToggleRef()}
    </div>
    <p class="text-[11px] text-muted mb-3">${escapeHtml(card.pregunta)}</p>
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-1 pr-3">Métrica</th>
        <th class="pb-1 pr-3 text-right">Él</th>
        <th class="pb-1 pr-3 text-right" title="${escapeHtml(g.motivo)}">${escapeHtml(g.label)}</th>
        <th class="pb-1 pr-3 text-right">Dif.</th>
        <th class="pb-1"></th>
      </tr></thead><tbody>${filas}</tbody></table></div>
    ${suelta}
    <p class="text-[11px] mt-2 leading-snug ${degradado ? 'zona-texto zona-aviso' : 'text-muted'}">${
      escapeHtml(g.motivo)}</p>
  </section>`;
}

/* ---------- Tab Tiro ---------- */

const ZONAS_TIRO = [
  { id: 'T3', label: 'Triple',     peso: 'PT3%', conv: 'T3%', ppp: 'PPT3', c: 'T3C', i: 'T3I' },
  { id: 'T2', label: 'Doble',      peso: 'PT2%', conv: 'T2%', ppp: 'PPT2', c: 'T2C', i: 'T2I' },
  { id: 'T1', label: 'Tiro libre', peso: 'PT1%', conv: 'T1%', ppp: 'PPT1', c: 'T1C', i: 'T1I' },
];

/* La vista Bento (fichas, barras, alertas y chips) es UNA sola y vive en
   sgadd-rendimiento.js: la card de Tiro la comparte para no tener dos
   definiciones del mismo semáforo (punto 8). En el navegador es el global;
   en Node, el require. */
function jugadoresBentoVista() {
  if (typeof SGADD_RENDIMIENTO !== 'undefined' && SGADD_RENDIMIENTO.vista) return SGADD_RENDIMIENTO.vista;
  try { return require('./sgadd-rendimiento.js').vista; } catch (e) { return null; }
}

/** El semáforo de una métrica del jugador: su percentil contra la liga.
    Verde sobre el cuarto alto, rojo bajo el cuarto bajo; sin percentil
    (no califica) queda sin color. Cada tono lleva su símbolo. */
function jugadoresTonoPct(p) {
  if (typeof p !== 'number' || !isFinite(p)) return null;
  return p >= 75 ? 'pos' : (p <= 25 ? 'neg' : 'aviso');
}

/** Los chips de la cabecera de Tiro: eficiencia contra la liga. El volumen
    de triples lleva tono informativo: tirar más o menos no es ni bueno ni
    malo (punto 4). */
function jugadoresChipsTiro(idx, j, V) {
  const defs = [
    { k: 'eFG%', label: 'eFG%' },
    { k: 'TS%', label: 'True Shooting' },
    { k: 'PPP', label: 'Puntos por play' },
    { k: 'T3I', label: 'Triples int.', info: true },
  ];
  const chips = defs.map(d => {
    const r = idx.leerJugador(j, d.k);
    if (!r || r.valor === null || r.valor === undefined) return '';
    const sufijo = (!d.info && r.percentil == null) ? ' ~' : '';
    return V.chip({ label: d.label, valor: r.formateado + sufijo, tono: d.info ? 'info' : jugadoresTonoPct(r.percentil) });
  }).join('');
  return chips ? `<div class="rend-chips">${chips}</div>` : '';
}

function jugadoresTabTiro(idx, j) {
  const carta = (id) => jugadoresCardRef(idx, j, JUGADORES_CARDS_REF.find(c => c.id === id));
  const V = jugadoresBentoVista();
  const tarjetasZona = V ? ZONAS_TIRO.map((z, i) => {
    const peso = idx.leerJugador(j, z.peso);
    const conv = idx.leerJugador(j, z.conv);
    const ppp = idx.leerJugador(j, z.ppp);
    const ci = SGADD.formatear(z.c, j[z.c]) + '/' + SGADD.formatear(z.i, j[z.i]);
    const pesoPct = peso && typeof peso.valor === 'number' ? peso.valor * 100 : null;
    /* CONTRA SU REGULAR (Corte 3): cada ficha trae su chip y el baseline en
       el subtítulo, con la jerarquía de liga al lado. El C/I compara los
       intentos (el volumen): no tiene lado bueno, así que el chip sale
       informativo. Sin Regular, `delta` queda null y la ficha es la de antes. */
    const cdDe = (r) => SGADD_UI.chipDeLectura(r);
    const cdPpp = cdDe(ppp), cdConv = cdDe(conv), cdVol = cdDe(idx.leerJugador(j, z.i));
    const subReg = (cd, resto) => (cd && cd.base ? 'Reg ' + cd.base + ' · ' : '') + resto;
    const fichas = [
      { label: 'PPP', valor: ppp ? ppp.formateado : '—', sub: subReg(cdPpp, 'puntos por intento'), tono: ppp ? jugadoresTonoPct(ppp.percentil) : null, delta: cdPpp },
      { label: 'Conv%', valor: conv ? conv.formateado : '—', sub: subReg(cdConv, conv && conv.percentil != null ? 'percentil ' + Math.round(conv.percentil) : 'sin percentil'), tono: conv ? jugadoresTonoPct(conv.percentil) : null, delta: cdConv },
      { label: 'C/I', valor: ci, sub: subReg(cdVol, 'por partido'), delta: cdVol ? Object.assign({}, cdVol, { tono: cdVol.ruido ? 'nulo' : 'info' }) : null },
    ];
    return `<section class="rend-card${i === ZONAS_TIRO.length - 1 ? ' rend-ancho' : ''}" data-tiro-zona="${escapeHtml(z.id)}">
      <h5 class="rend-card-t">${escapeHtml(z.label)}</h5>
      <div class="rend-fichas">${fichas.map(V.ficha).join('')}</div>
      <div class="rend-barras">${V.barra({ label: 'Peso en sus jugadas', sub: peso ? peso.formateado : '—', pct: pesoPct, tono: 'info' })}</div>
    </section>`;
  }).join('') : '';

  const valorDe = k => { const r = idx.leerJugador(j, k); return r && r.valor !== null ? r.valor : 0; };
  const etiquetas = ZONAS_TIRO.map(z => z.label);

  /* LOS DOS GRÁFICOS USAN LA MISMA REFERENCIA QUE LA CARD DE ARRIBA.
     Antes leían `r.tipo`, o sea la fila JUGADOR TIPO de la planilla, que
     incluye a los que no llegan al umbral de minutos: medido en Primera,
     su T2I vale 1,64 contra 3,77 de la mediana de los calificados y 6,92
     de los pares de un titular. La barra gris quedaba a la mitad de
     donde corresponde y el jugador parecía tirar el triple de todos.

     Si el gráfico y la tabla de la misma pestaña usaran referencias
     distintas, la pestaña se contradiría sola. */
  const clavesTiro = ZONAS_TIRO.map(z => z.i).concat(ZONAS_TIRO.map(z => z.conv));
  const refTiro = jugadoresPeerReferencia(idx, j, clavesTiro, JUGADORES.refModo);
  const refDe = k => { const v = refTiro.valores[k]; return (v === null || v === undefined) ? 0 : v; };
  const lecDe = k => idx.leerJugador(j, k);
  const deltasVol = SGADD_UI.deltasRegular(etiquetas, ZONAS_TIRO.map(z => lecDe(z.i)));
  const deltasConv = SGADD_UI.deltasRegular(etiquetas, ZONAS_TIRO.map(z => lecDe(z.conv)));
  const volEq = ZONAS_TIRO.map(z => valorDe(z.i));
  const volLg = ZONAS_TIRO.map(z => refDe(z.i));
  const cvEq = ZONAS_TIRO.map(z => valorDe(z.conv));
  const cvLg = ZONAS_TIRO.map(z => refDe(z.conv));

  /* Las marcas data-subcard (PDF a elección) siguen en los mismos tres
     bloques; lo que cambió es cómo se ven por dentro. */
  return `<div class="rend-raiz">
    <div data-subcard="tiro.distribucion" class="mb-4">
      ${V ? jugadoresChipsTiro(idx, j, V) : ''}
      <div class="rend-grid">${tarjetasZona}</div>
      <details class="rend-detalle mt-2"><summary>Lectura detallada</summary>
        <ul><li class="text-muted">Peso en sus jugadas = qué porción de sus plays terminan en esa zona.</li>
        <li class="text-muted">PPP = puntos por intento en esa zona (no por convertido). C/I son promedios por partido, no el acumulado de la temporada.</li>
        <li class="text-muted">El semáforo compara con el percentil de la liga: verde desde el 75, rojo hasta el 25; sin color si el jugador no llega al umbral de minutos (~). Los triples intentados llevan tono informativo (◆): tirar más o menos no es mejor ni peor.</li></ul>
      </details>
    </div>
    <div data-subcard="tiro.carta" class="mb-4">${carta('tiro')}</div>
    <div data-subcard="tiro.graficos" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${equiposPanel('Volumen por zona · intentos por partido',
        SGADD_CHARTS.barrasComparadas('chTiroVol', etiquetas, volEq, volLg,
          { nombreEquipo: j['NOMBRES'], nombreLiga: refTiro.grupo.label,
            notaLiga: refTiro.grupo.motivo }) + deltasVol)}
      ${equiposPanel('Acierto por zona · CONV%',
        SGADD_CHARTS.barrasComparadas('chTiroConv', etiquetas, cvEq, cvLg,
          { nombreEquipo: j['NOMBRES'], formato: 'T2%', nombreLiga: refTiro.grupo.label,
            notaLiga: refTiro.grupo.motivo }) + deltasConv)}
    </div></div>`;
}

/* La card de RENDIMIENTO (punto 140): el play-by-play traducido para el
   cuerpo técnico. Los datos llegan después del pintado, por
   `SGADD_PBP.montarPendientes`, como el mapa. */
function jugadoresTabRendimiento(j) {
  if (typeof SGADD_PBP === 'undefined' || !SGADD_PBP.activa() || !j || !SGADD_PBP.espacioRendimiento) return '';
  return `
    <div class="card-rendimiento" data-subcard="rendimiento.card">
      <h4 class="font-display uppercase tracking-wide text-sm text-white mb-2">📊 Card de rendimiento · ${escapeHtml(j['NOMBRES'])}</h4>
      ${SGADD_PBP.espacioRendimiento(j['NOMBRES'], j['EQUIPO'])}
    </div>`;
}

/* El mapa de tiro por zona y hexágono del play-by-play (punto 62). Solo con
   la capa de laboratorio de la categoría; los datos llegan después del
   pintado, por `SGADD_PBP.montarPendientes`. `.no-imprimir`: la ficha en PDF
   reusa este tab y no espera a un pedido que puede no haber vuelto. */
function jugadoresBloqueMapaPbp(j) {
  if (typeof SGADD_PBP === 'undefined' || !j) return '';
  if (!SGADD_PBP.activa()) return '';
  return `
    <div class="rend-card no-imprimir mapa-pbp-jugador" data-subcard-de="mapa.zonas mapa.reloj mapa.reloj-tramos mapa.reloj-franjas">
      <h5 class="rend-card-t">Mapa de tiro y diagnóstico individual · play-by-play</h5>
      ${SGADD_PBP.espacioJugador(j['NOMBRES'], j['EQUIPO'])}
    </div>`;
}

/* La solapa QUINTETOS del jugador (2026-10-26): las alineaciones de su
   equipo en las que está él y su On/Off, del mismo paquete. */
function jugadoresTabQuintetos(j) {
  if (typeof SGADD_PBP === 'undefined' || !j) return '';
  if (!SGADD_PBP.activa()) return '';
  return SGADD_PBP.espacioQuintetosJugador(j['NOMBRES'], j['EQUIPO']);
}

function jugadoresElegirMetricaEvolucion(id) {
  JUGADORES.metricaEvolucion = id;
  jugadoresPintar();
}

function jugadoresTabEvolucion(idx, j) {
  const metricaId = JUGADORES_METRICAS_EVOLUCION.some(m => m.id === JUGADORES.metricaEvolucion)
    ? JUGADORES.metricaEvolucion : 'PTS';
  const metricaLbl = JUGADORES_METRICAS_EVOLUCION.find(m => m.id === metricaId).label;

  /* `.no-imprimir` en el CONTENEDOR y no solo en el <select>: la regla
     general de `@media print` esconde todo control de formulario, y sin
     esto la etiqueta "MÉTRICA" quedaba huérfana flotando en la hoja —el
     mismo defecto que tuvieron los selectores de scouting—. La métrica
     elegida ya viaja en el título del gráfico. */
  const selector = `
    <div class="flex items-center gap-2 mb-3 no-imprimir">
      <label class="text-[10px] uppercase tracking-wider text-muted font-display">Métrica</label>
      <select onchange="jugadoresElegirMetricaEvolucion(this.value)"
        class="bg-surface2 border border-hairline rounded-md px-3 py-1.5 text-xs focus:border-accent outline-none">
        ${JUGADORES_METRICAS_EVOLUCION.map(m => `<option value="${escapeAttr(m.id)}" ${m.id === metricaId ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
      </select>
    </div>`;

  return selector + jugadoresBloqueEvolucion(idx, j, metricaId, 'chEvolJugador');
}

/**
 * UN gráfico de evolución, para UNA métrica.
 *
 * Se separó del tab porque la ficha en PDF exporta VARIAS métricas —el DT
 * elige cuáles— y cada una necesita su propio canvas. El tab sigue siendo
 * el mismo bloque con el selector arriba: si el gráfico cambia, cambia en
 * los dos lados.
 */
function jugadoresBloqueEvolucion(idx, j, metricaId, idCanvas) {
  const def = JUGADORES_METRICAS_EVOLUCION.find(m => m.id === metricaId);
  const metricaLbl = def ? def.label : metricaId;
  const hist = jugadoresHistoria(idx, j.__clave);
  const partidos = hist.partidos;
  const stat = jugadoresStatDe(partidos, metricaId);
  if (!stat) {
    return SGADD_UI.aviso('Todavía no hay suficientes partidos',
      'Hacen falta al menos 3 partidos con box score para calcular una banda de consistencia en ' + metricaLbl.toLowerCase() + '.');
  }

  const atipicos = partidos.map(p => {
    const z = jugadoresZScore(p[metricaId], stat.media, stat.desvio);
    return (z !== null && Math.abs(z) >= SGADD_PARTIDO.Z_ATIPICO) ? (z > 0 ? 1 : -1) : null;
  });
  // Fecha + rival + condición (L/V) en el tooltip: "14/10/2025 - vs X (L)".
  const etiquetas = partidos.map(jugadoresEtiquetaEvolucion);
  /* Cada punto lleva el ESCUDO del rival de esa noche. En pantalla el rival
     salía en el tooltip, pero en papel no hay hover: el escudo es lo único
     que dice contra quién fue ese pico sin agregar una tabla al lado. */
  const rivales = partidos.map(jugadoresRival);
  /* Los convertidos sobre intentos de ESA noche, para que el tooltip
     ponga el porcentaje en contexto (B-3 del backlog). */
  const convInt = partidos.map(p => jugadoresConvIntento(metricaId, p));

  return `
    <div class="mb-2">
      ${equiposPanel(metricaLbl + ' por partido · banda de ±1 desvío',
        SGADD_CHARTS.evolucionJugador(idCanvas, partidos, metricaId,
          { media: stat.media, desvio: stat.desvio, atipicos: atipicos, label: metricaLbl,
            etiquetas: etiquetas, rivales: rivales, convInt: convInt }),
        `<p class="text-[11px] text-muted mt-3 leading-snug">
           Media ${escapeHtml(SGADD.formatear(metricaId, stat.media))} · desvío ${escapeHtml(SGADD.formatear(metricaId, stat.desvio))}
           sobre ${stat.n} partidos con box score. Cada punto es el escudo del rival de esa noche.
           Los resaltados están a más de ${SGADD_PARTIDO.Z_ATIPICO} desvíos de su propio promedio: ni el umbral
           ni el desvío son fijos, se recalculan solos a medida que juega más partidos.
         </p>`)}
    </div>`;
}

/* El tiro de una zona como "3/8". Sin intentos va "—" y no "0/0": un
   cero sobre cero se lee como un fracaso y es una zona que no usó. */
function tiroDe(p, zona) {
  const c = p[zona + 'C'], i = p[zona + 'I'];
  if (typeof i !== 'number' || i <= 0) return '—';
  return SGADD.num(c || 0) + '/' + SGADD.num(i);
}

/* =====================================================================
   LA PESTAÑA PARTIDOS · log visual (2026-10-26, v306)

   De planilla de cálculo a log de rendimiento: arriba, las tendencias del
   historial como fichas Bento (la misma vista que Rendimiento y Tiro, punto
   8: una sola definición del semáforo); después las pills de filtro; y la
   tabla, con micro-barras proporcionales al PROMEDIO del jugador en MIN y
   PTS. Las reglas validadas no se tocan: verde/rojo a más de 1,5 desvíos de
   su promedio de puntos, atenuado con menos de 8 minutos, C/I y la fila que
   cruza al detalle del partido en Equipos.
   ===================================================================== */

const PARTIDOS_FILTROS = [
  { id: 'todos',     label: 'Todos' },
  { id: 'elite',     label: '🔥 Partidos élite' },
  { id: 'local',     label: '🏠 Local' },
  { id: 'visitante', label: '✈️ Visitante' },
  { id: 'bajas',     label: '⚠️ Noches bajas' },
];

/** Últimos N partidos que definen la «racha». */
const PARTIDOS_RACHA = 5;
/** Con menos partidos jugados (a más de MIN_MINUTOS) no hay tendencia que leer. */
const PARTIDOS_MIN_TENDENCIA = 6;
/** Una diferencia cuenta como tendencia desde medio desvío de sus propios puntos. */
const PARTIDOS_DESVIO_TENDENCIA = 0.5;

function jugadoresPartidosMedia(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
}
function jugadoresPartidosDesvio(arr) {
  if (arr.length < 2) return null;
  const m = jugadoresPartidosMedia(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) * (b - m), 0) / (arr.length - 1));
}

/**
 * Cada partido del jugador, clasificado: `flojo` (menos de MIN_MINUTOS),
 * `nivel` ('elite' | 'baja' | null, por el z de sus puntos contra SU promedio
 * y solo si no es flojo), la condición y el resultado. Orden ascendente.
 * PURA: la usan la tabla, las pills y las tendencias.
 */
function jugadoresClasificarPartidos(idx, j) {
  const hist = jugadoresHistoria(idx, j.__clave);
  const stat = jugadoresStatDe(hist.partidos, 'PTS');
  const filas = hist.partidos.map(p => {
    const flojo = (typeof p['MIN'] !== 'number') || p['MIN'] < SGADD_PARTIDO.MIN_MINUTOS;
    const z = jugadoresZScore(p['PTS'], stat && stat.media, stat && stat.desvio);
    const atipico = !flojo && z !== null && Math.abs(z) >= SGADD_PARTIDO.Z_ATIPICO;
    const cond = SGADD.texto(p['CONDICION']).toUpperCase();
    return {
      p, flojo, z,
      nivel: atipico ? (z > 0 ? 'elite' : 'baja') : null,
      local: cond === 'LOCAL', visitante: cond === 'VISITANTE',
      gano: SGADD.texto(p['RESULTADO']).toUpperCase() === 'GANADO',
    };
  });
  return { stat, filas, previos: hist.previos, fase: hist.fase };
}

/** ¿Este partido pasa la pill? */
function jugadoresPartidoCumple(f, filtro) {
  switch (filtro) {
    case 'elite':     return f.nivel === 'elite';
    case 'bajas':     return f.nivel === 'baja';
    case 'local':     return f.local;
    case 'visitante': return f.visitante;
    default:          return true;
  }
}

/**
 * Las tendencias del historial, como fichas { label, valor, sub, tono }.
 * Se miden sobre los partidos JUGADOS (≥ MIN_MINUTOS): una noche de 3 minutos
 * hunde el promedio sin decir nada del jugador. Sin PARTIDOS_MIN_TENDENCIA
 * jugados no se afirma una tendencia (`corta: true`). PURA.
 */
function jugadoresTendenciasPartidos(filas) {
  const jugados = filas.filter(f => !f.flojo && typeof f.p['PTS'] === 'number');
  const pts = jugados.map(f => f.p['PTS']);
  const media = jugadoresPartidosMedia(pts);
  const desvio = jugadoresPartidosDesvio(pts);
  const fmt = (v) => (v === null ? '—' : SGADD.num(Math.round(v * 10) / 10));
  const signo = (v) => (v > 0 ? '+' : '') + SGADD.num(Math.round(v * 10) / 10);
  /* El tono de un cambio: contra medio desvío de SUS puntos. Sin desvío
     (todas las noches iguales) no hay con qué medirlo: informativo. */
  const tonoDelta = (d) => {
    if (desvio === null || desvio === 0) return 'info';
    const u = PARTIDOS_DESVIO_TENDENCIA * desvio;
    return d >= u ? 'pos' : (d <= -u ? 'neg' : 'aviso');
  };
  const fichas = [];
  const corta = jugados.length < PARTIDOS_MIN_TENDENCIA;

  fichas.push({ label: 'Promedio de puntos', valor: fmt(media), sub: jugados.length + ' PJ jugados' + (desvio !== null ? ' · ± ' + fmt(desvio) : ''), tono: 'info' });

  if (!corta) {
    const ult = pts.slice(-PARTIDOS_RACHA);
    const dRacha = jugadoresPartidosMedia(ult) - media;
    fichas.push({ label: 'Racha · últimos ' + PARTIDOS_RACHA, valor: fmt(jugadoresPartidosMedia(ult)),
      sub: signo(dRacha) + ' vs su promedio', tono: tonoDelta(dRacha) });

    const mitad = Math.floor(pts.length / 2);
    const primera = pts.slice(0, mitad), segunda = pts.slice(pts.length - mitad);
    const dMitad = jugadoresPartidosMedia(segunda) - jugadoresPartidosMedia(primera);
    fichas.push({ label: 'Primera vs segunda mitad', valor: fmt(jugadoresPartidosMedia(primera)) + ' → ' + fmt(jugadoresPartidosMedia(segunda)),
      sub: signo(dMitad) + ' pts por partido', tono: tonoDelta(dMitad) });
  }

  const ptsDe = (fn) => jugados.filter(fn).map(f => f.p['PTS']);
  const loc = ptsDe(f => f.local), vis = ptsDe(f => f.visitante);
  if (loc.length >= MIN_PJ_CONDICION && vis.length >= MIN_PJ_CONDICION) {
    /* Local contra visitante es una descripción, no un reproche: informativo. */
    fichas.push({ label: 'Local vs visitante', valor: fmt(jugadoresPartidosMedia(loc)) + ' / ' + fmt(jugadoresPartidosMedia(vis)),
      sub: loc.length + ' L · ' + vis.length + ' V', tono: 'info' });
  }

  const nElite = filas.filter(f => f.nivel === 'elite').length, nBaja = filas.filter(f => f.nivel === 'baja').length;
  fichas.push({ label: 'Élite / bajas', valor: nElite + ' / ' + nBaja, sub: 'noches a más de ' + SGADD_PARTIDO.Z_ATIPICO + ' desvíos',
    tono: nElite > nBaja ? 'pos' : (nBaja > nElite ? 'neg' : 'aviso') });

  const mejor = jugados.reduce((m, f) => (!m || f.p['PTS'] > m.p['PTS'] ? f : m), null);
  if (mejor) {
    fichas.push({ label: 'Mejor noche', valor: SGADD.num(mejor.p['PTS']) + ' pts',
      sub: 'vs ' + jugadoresRival(mejor.p) + ' · ' + SGADD.formatearFecha(mejor.p.__fecha), tono: 'info' });
  }
  return { fichas, corta, jugados: jugados.length };
}

function jugadoresFiltrarPartidos(id) {
  JUGADORES.partidosFiltro = PARTIDOS_FILTROS.some(f => f.id === id) ? id : 'todos';
  jugadoresPintar();
}

/** La micro-barra de una celda: el ancho es el valor contra DOS veces el
    promedio del jugador (la marca del medio es su promedio), así un pico o
    una caída se ven sin leer número por número. */
function jugadoresMicroBarra(valor, promedio, tono) {
  if (typeof valor !== 'number' || !isFinite(valor) || !promedio) return '';
  const pct = Math.max(2, Math.min(100, Math.round(100 * valor / (2 * promedio))));
  return `<span class="part-pista" aria-hidden="true"><i class="part-relleno${tono ? ' rend-t-' + tono : ''}" style="width:${pct}%"></i></span>`;
}

function jugadoresTabPartidos(idx, j) {
  const { stat, filas: asc, previos, fase } = jugadoresClasificarPartidos(idx, j);
  const V = jugadoresBentoVista();
  if (JUGADORES.partidosFiltroDe !== j.__clave) { JUGADORES.partidosFiltro = 'todos'; JUGADORES.partidosFiltroDe = j.__clave; }
  const filtro = JUGADORES.partidosFiltro;
  const todos = asc.slice().reverse();
  const visibles = todos.filter(f => jugadoresPartidoCumple(f, filtro));

  const tend = jugadoresTendenciasPartidos(asc);
  const jugadosMin = asc.filter(f => !f.flojo && typeof f.p['MIN'] === 'number').map(f => f.p['MIN']);
  const jugadosPts = asc.filter(f => !f.flojo && typeof f.p['PTS'] === 'number').map(f => f.p['PTS']);
  const promMin = jugadoresPartidosMedia(jugadosMin), promPts = jugadoresPartidosMedia(jugadosPts);

  const cabecera = V && todos.length ? `
    <section class="rend-card rend-ancho" data-partidos="tendencias">
      <h5 class="rend-card-t">Tendencias del historial</h5>
      ${previos ? `<p class="text-[11px] dato-sec mb-2" data-historia="continua">Historial completo: ${previos} partido${previos === 1 ? '' : 's'} de ${escapeHtml(fase)} + ${asc.length - previos} de esta fase. La línea de tiempo del jugador se lee de corrido; los promedios de la liga no se mezclan.</p>` : ''}
      ${tend.corta ? V.alerta({ tono: 'aviso', titulo: 'Muestra corta', texto: 'Con menos de ' + PARTIDOS_MIN_TENDENCIA + ' partidos jugados no se afirma una racha: se muestran los datos sin tendencia.' }) : ''}
      <div class="rend-fichas">${tend.fichas.map(V.ficha).join('')}</div>
    </section>` : '';

  const pills = `<div class="part-pills" role="group" aria-label="Filtrar los partidos" data-no-print>${PARTIDOS_FILTROS.map(f => {
    const n = todos.filter(x => jugadoresPartidoCumple(x, f.id)).length;
    const on = f.id === filtro;
    return `<button type="button" class="part-pill${on ? ' part-pill-on' : ''}" aria-pressed="${on}" onclick="jugadoresFiltrarPartidos('${f.id}')">${f.label} <b>${n}</b></button>`;
  }).join('')}</div>`;

  const filasHtml = visibles.map(f => {
    const p = f.p;
    const colorPts = f.nivel ? (f.nivel === 'elite' ? 'text-green-400 font-medium' : 'text-red-400 font-medium') : 'text-white';
    const tonoPts = f.nivel === 'elite' ? 'pos' : (f.nivel === 'baja' ? 'neg' : null);
    const deOtraFase = !!p.__faseRegular;
    /* Solo la fila con detalle es clicable; su atributosFila viaja en `accion`. */
    const claseClic = deOtraFase ? '' : 'cursor-pointer hover:bg-surface2 ';
    const accion = deOtraFase
      ? `title="Partido de ${escapeAttr(fase)}: su detalle está en esa fase"`
      : `onclick="jugadoresVerPartido('${SGADD_UI.escJs(p['EQUIPO'] || '')}', '${SGADD_UI.escJs(jugadoresIdCanonico(idx, p) || '')}')"
                title="Ver el detalle de este partido en Equipos"
                ${SGADD_UI.atributosFila('Ver el detalle del partido contra ' + jugadoresRival(p))}`;
    return `<tr class="border-b border-hairline/40 last:border-0 ${claseClic}transition-all duration-200 ${f.flojo ? 'opacity-50' : ''}"
                data-nivel="${f.nivel || ''}" ${deOtraFase ? 'data-fase-previa="1"' : ''}
                ${accion}>
      <td class="py-1.5 pr-3 text-xs dato-sec font-mono whitespace-nowrap">${escapeHtml(SGADD.formatearFecha(p.__fecha))}${deOtraFase ? ' <span class="text-[9px] uppercase tracking-wider text-muted border border-hairline rounded px-1" title="Partido de ' + escapeAttr(fase) + '">Reg.</span>' : ''}</td>
      <td class="py-1.5 pr-3 text-xs text-white truncate max-w-[200px]">${escapeHtml(jugadoresRival(p))}</td>
      <td class="py-1.5 pr-3 text-xs text-muted">${escapeHtml(SGADD.texto(p['CONDICION']))}</td>
      <td class="py-1.5 pr-3 font-mono text-xs"><span class="part-celda">${escapeHtml(SGADD.formatear('MIN', p['MIN']))}${jugadoresMicroBarra(p['MIN'], promMin)}</span></td>
      <td class="py-1.5 pr-3 font-mono text-xs ${colorPts}"><span class="part-celda">${f.nivel ? `<span aria-hidden="true">${f.nivel === 'elite' ? '▲' : '▼'}</span> ` : ''}${escapeHtml(SGADD.formatear('PTS', p['PTS']))}${jugadoresMicroBarra(p['PTS'], promPts, tonoPts)}</span></td>
      ${['T2', 'T3', 'T1'].map(z => `<td class="py-1.5 pr-3 font-mono text-xs dato-sec whitespace-nowrap">${
        escapeHtml(tiroDe(p, z))}</td>`).join('')}
      <td class="py-1.5 pr-3 font-mono text-xs ${SGADD_UI.claseMasMenos(p['+/-'])}">${escapeHtml(SGADD.formatear('+/-', p['+/-']))}</td>
      <td class="py-1.5 text-xs font-semibold ${f.gano ? 'text-green-400' : 'text-red-400'}">${f.gano ? 'G' : 'P'}</td>
    </tr>`;
  }).join('');

  const vacio = todos.length ? 'Ningún partido cumple este filtro.' : 'Sin partidos con box score.';
  const rotuloFiltro = filtro !== 'todos'
    ? `<p class="solo-imprimir text-[11px] text-muted mb-1">Filtro: ${escapeHtml(PARTIDOS_FILTROS.find(f => f.id === filtro).label)}</p>` : '';

  return `
    <div class="rend-raiz">
    ${cabecera}
    ${pills}${rotuloFiltro}
    <div class="scrollbox"><table class="w-full text-left">
      <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
        <th class="pb-1 pr-3">Fecha</th><th class="pb-1 pr-3">Rival</th><th class="pb-1 pr-3">Cond.</th>
        <th class="pb-1 pr-3">MIN</th><th class="pb-1 pr-3">PTS</th>
        <th class="pb-1 pr-3" title="Convertidos sobre intentos">T2 C/I</th>
        <th class="pb-1 pr-3" title="Convertidos sobre intentos">T3 C/I</th>
        <th class="pb-1 pr-3" title="Convertidos sobre intentos">T1 C/I</th>
        <th class="pb-1 pr-3">+/-</th><th class="pb-1"></th>
      </tr></thead>
      <tbody>${filasHtml || `<tr><td class="text-xs text-muted py-2" colspan="10">${vacio}</td></tr>`}</tbody>
    </table></div>
    <details class="rend-detalle mt-3"><summary>Cómo se lee</summary>
      <p class="text-[11px] text-muted leading-snug">
        En verde (▲) o rojo (▼), los partidos a más de ${SGADD_PARTIDO.Z_ATIPICO} desvíos de su propio promedio de puntos.
        Los atenuados jugaron menos de ${SGADD_PARTIDO.MIN_MINUTOS} minutos y no entran en las tendencias.
        Las barras de MIN y PTS miden la noche contra el promedio del jugador: la marca del medio es su promedio.
        La racha compara sus últimos ${PARTIDOS_RACHA} partidos con su promedio, y la segunda mitad con la primera;
        cuenta como cambio desde medio desvío de sus puntos. Local contra visitante es una descripción, no un juicio.
        Clic en cualquier fila para ver el detalle completo de ese partido (box score de los dos equipos) en Equipos.
        <b>C/I</b> son convertidos sobre intentos de esa noche: un 100% con un intento y otro con seis
        no son lo mismo, y el porcentaje solo no lo dice.
        <b>+/-</b> es la diferencia de puntos con él en cancha: no es el margen del partido, que es del equipo.
      </p>
    </details>
    </div>`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    JUGADORES_TABS, JUGADORES_METRICAS_EVOLUCION, ROLES_MINUTOS, PERFILES_TECNICOS, JERARQUIA, ZONAS_TIRO,
    JUGADORES_RANKINGS, JUGADORES_TOP_N, jugadoresRanking, jugadoresUmbralRanking, RANKING_ACUMULABLES, JUGADORES,
    JUGADORES_UMBRALES, JUGADORES_ROLES_FUNCIONALES,
    JUGADORES_NIVELES,
    jugadoresUmbrales, jugadoresNivelActivo, jugadoresValoresDe,
    jugadoresVara, VARA_ORIGENES, VARA_ORIGEN_NIVEL,
    jugadoresPerfilBase, jugadoresRolFuncional, jugadoresADN, jugadoresBadges,
    JUGADORES_METRICAS_EVOLUCION,
    JUGADORES_MOTIVO_SIN_RESPALDO, JUGADORES_MOTIVO_COMPETENCIA_CHICA,
    JUGADORES_TOP3_N, jugadoresTop3Plantel, jugadoresBloqueTop3Plantel, jugadoresTop3Plegar,
    CLAVES_CONDICION, MIN_PJ_CONDICION, SENSIBILIDAD_CONDICION,
    jugadoresSlug, jugadoresBuscar, jugadoresZScore, jugadoresRacha, jugadoresBadgeRacha,
    jugadoresPartidosOrdenados, jugadoresHistoria, jugadoresStatDe, jugadoresRival, jugadoresIdCanonico,
    PARTIDOS_FILTROS, PARTIDOS_RACHA, jugadoresClasificarPartidos, jugadoresPartidoCumple, jugadoresTendenciasPartidos, jugadoresMicroBarra, jugadoresFiltrarPartidos, jugadoresTabPartidos,
    jugadoresRolMinutos, jugadoresPromedioMetrica, jugadoresPromediosLiga, jugadoresRT,
    jugadoresConvIntento,
    jugadoresReferenciasRebote, jugadoresMediana, MIN_CALIFICADOS_REFERENCIA,
    jugadoresPeerGroup, jugadoresPeerReferencia, jugadoresEtiquetasPeer, jugadoresAdnLiga,
    SIMILITUD, jugadoresSimilitud, jugadoresSimilitudFuncion, jugadoresSimilitudPerfiles,
    jugadoresSimilitudAdn, jugadoresVolumenComparable,
    JUGADORES_CARDS_REF, JUGADORES_REF_NEUTRAS,
    PEER_MIN, PEER_MODOS,
    jugadoresArquetipos, jugadoresCercaniaPerfil, jugadoresJerarquia, jugadoresPuntoDeFuga, jugadoresSintesisPerfil,
    jugadoresCondicionCorta, jugadoresEtiquetaEvolucion, jugadoresSplitCondicion, jugadoresSensibilidadCondicion,
  };
}
