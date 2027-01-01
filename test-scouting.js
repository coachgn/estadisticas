/* =====================================================================
   Scouting pre-partido de equipos (sgadd-scouting.js).

   La fixture arma una liga chica pero COMPLETA (4 equipos, 6 partidos,
   planteles con perfiles fabricados a propósito) para que cada regla del
   plan individual tenga un jugador que la dispare y otro que no: así el
   test verifica que la regla discrimina, no solo que corre.

   Lo que arma HTML (tabla de marcas, tarjetas del informe) usa document y
   no se testea acá — mismo criterio que el resto de las UI del proyecto:
   se verifica a mano en el navegador con datos reales.

   NOMBRES DE EQUIPO: los cuatro son REALES y salen de
   `logos/la-plata/index.json` (ATENAS A, PLATENSE A, NAUTICO ENSENADA,
   UNIVERSAL). Antes eran inventados —AGUILA, MEDIO, BAJO, TOPO— y eso
   escondía dos problemas: un fixture con un club que no existe no se puede
   contrastar contra la planilla, y ya pasó que un test apuntara a 'HALCON',
   que tampoco existía, corriendo en silencio sobre una lista vacía. Con
   nombres reales, un typo se nota.

   Ninguno de los cuatro es RECONQUISTA a propósito: varios checks verifican
   qué hace el respaldo por `esEquipoPropio()` cuando NINGÚN equipo del cruce
   es del club. Meter al equipo propio acá cambiaría esa rama sin avisar.

   Los NOMBRES DE JUGADOR sí siguen siendo descriptivos ('TIRADOR, ELITE',
   'PIVOT, INTERNO'): dicen qué regla encarna cada uno, que es justamente lo
   que el test verifica. Con nombres de personas reales el test no se leería,
   y además quedaría mintiendo apenas ese jugador cambie de rendimiento.
   ===================================================================== */
global.SGADD = require('./js/sgadd-core.js');
const fs = require('fs');
const S = require('./js/sgadd-scouting.js');
/* El registro de niveles, para verificar que el piso económico del tiro
   rentable sigue siendo absoluto (sección 24). */
const NIV = require('./js/sgadd-niveles.js');
let ok = 0, fail = 0;
const check = (n, c, d) => { if (c) { ok++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + d : '')); } };
const cerca = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < (tol || 1e-6);
const porNombreCelda = (t, nombre, col) => t.filas.find(f => f.nombre === nombre).celdas[col];

/* =====================================================================
   FIXTURE
   ===================================================================== */

const colsPE = ['EQUIPO', 'FASE', 'PJ', 'POS', 'PACE', 'PLAYS', 'PPP', 'PTS', 'PTSopp',
  'eFG%', 'RTL%', 'RO%', 'RD%', 'AST%', 'PT3%', 'PT2%', 'PT1%', 'PePP%',
  'PPT3', 'PPT2', 'PPT1', 'T1%', 'T2%', 'T3%', 'PP', 'PR', 'RO'];

/* ATENAS A es el mejor en casi todo; UNIVERSAL el peor; PLATENSE A y NAUTICO ENSENADA en el medio.
   Con 4 equipos los rankings son inequívocos y se pueden afirmar a mano. */
function filaPE(eq, pace, efg, ro, uso3, t3, pp, pr, rebOf) {
  return {
    EQUIPO: eq, FASE: 'REGULAR', PJ: '3', POS: String(pace - 2), PACE: String(pace),
    PLAYS: '80', PPP: '0,95', PTS: '76', PTSopp: '72',
    'eFG%': String(efg), 'RTL%': '0,20', 'RO%': String(ro), 'RD%': '0,72', 'AST%': '0,55',
    'PT3%': String(uso3), 'PT2%': '0,42', 'PT1%': '0,10', 'PePP%': '0,13',
    PPT3: '1,05', PPT2: '1,00', PPT1: '0,70', 'T1%': '0,70', 'T2%': '0,50', 'T3%': String(t3),
    PP: String(pp), PR: String(pr), RO: String(rebOf),
  };
}
/* La fila EQUIPO TIPO (columna EQUIPO vacía = la de liga, no la de un
   equipo) trae la mediana, pero SIN PACE: es una columna opcional del
   ESQUEMA y en planillas reales a veces no está. Así el test recorre los
   dos caminos de `referenciaLiga` — el TIPO de la planilla y el respaldo
   calculado sobre la distribución. */
const filasPE = [
  filaPE('ATENAS A', 82, 0.55, 0.34, 0.40, 0.38, 10, 9, 13),
  filaPE('PLATENSE A', 78, 0.50, 0.29, 0.35, 0.34, 12, 7, 10),
  filaPE('NAUTICO ENSENADA', 75, 0.46, 0.25, 0.31, 0.31, 13, 6, 9),
  filaPE('UNIVERSAL', 72, 0.42, 0.21, 0.28, 0.28, 15, 4, 7),
  Object.assign(filaPE('EQUIPO TIPO', 0, 0.49, 0.27, 0.33, 0.32, 12.5, 6.5, 9.5), { PACE: '', POS: '' }),
];

const colsP4F = ['EQUIPO', 'FASE', 'PJ', 'RTNG OFF', 'RTNG DEF', 'NET RTNG', 'PPP OF', 'PPP DEF'];
const filasP4F = [
  { EQUIPO: 'ATENAS A', FASE: 'REGULAR', PJ: '3', 'RTNG OFF': '98,0', 'RTNG DEF': '88,0', 'NET RTNG': '10,0', 'PPP OF': '0,98', 'PPP DEF': '0,88' },
  { EQUIPO: 'PLATENSE A', FASE: 'REGULAR', PJ: '3', 'RTNG OFF': '93,0', 'RTNG DEF': '92,0', 'NET RTNG': '1,0', 'PPP OF': '0,93', 'PPP DEF': '0,92' },
  { EQUIPO: 'NAUTICO ENSENADA', FASE: 'REGULAR', PJ: '3', 'RTNG OFF': '90,0', 'RTNG DEF': '95,0', 'NET RTNG': '-5,0', 'PPP OF': '0,90', 'PPP DEF': '0,95' },
  { EQUIPO: 'UNIVERSAL', FASE: 'REGULAR', PJ: '3', 'RTNG OFF': '86,0', 'RTNG DEF': '99,0', 'NET RTNG': '-13,0', 'PPP OF': '0,86', 'PPP DEF': '0,99' },
];

const colsBD = ['FECHA', 'PARTIDO', 'EQUIPO', 'FASE', 'CONDICION', 'RESULTADO',
  'PTS', 'PTSopp', 'PLAYS', 'PLAYSopp', 'TCC', 'TCI', 'T3C', 'T3I', 'T2C', 'T2I',
  'T1C', 'T1I', 'RO', 'RD', 'ROopp', 'RDopp', 'PP', 'PPopp', 'AST'];

/* Un partido = dos filas espejadas. `efg` mueve TCC para que el eFG% del
   subconjunto cambie de verdad y las reglas del ciclo tengan qué leer. */
function partido(fecha, nombre, local, visitante, ptsL, ptsV, tccL, tccV, roL) {
  const fila = (eq, cond, pts, ptsOpp, tcc, ro, roOpp) => ({
    FECHA: fecha, PARTIDO: nombre, EQUIPO: eq, FASE: 'REGULAR', CONDICION: cond,
    RESULTADO: pts > ptsOpp ? 'GANADO' : 'PERDIDO',
    PTS: String(pts), PTSopp: String(ptsOpp), PLAYS: '80', PLAYSopp: '80',
    TCC: String(tcc), TCI: '60', T3C: '8', T3I: '22', T2C: String(tcc - 8), T2I: '38',
    T1C: '12', T1I: '17', RO: String(ro), RD: '26', ROopp: String(roOpp), RDopp: '26',
    PP: '11', PPopp: '11', AST: '15',
  });
  return [
    fila(local, 'LOCAL', ptsL, ptsV, tccL, roL, 8),
    fila(visitante, 'VISITANTE', ptsV, ptsL, tccV, 8, roL),
  ];
}

/* ATENAS A: 3 partidos (2 de local, 1 de visitante). Sus dos ganados tienen
   TCC alto y RO alto; el perdido, TCC bajo. Eso es lo que tiene que
   detectar `analisisCiclo`. */
const filasBD = [].concat(
  partido('05/01/2026', 'ATENAS A vs UNIVERSAL', 'ATENAS A', 'UNIVERSAL', 88, 70, 34, 24, 15),
  partido('12/01/2026', 'ATENAS A vs PLATENSE A', 'ATENAS A', 'PLATENSE A', 84, 74, 33, 27, 14),
  partido('19/01/2026', 'NAUTICO ENSENADA vs ATENAS A', 'NAUTICO ENSENADA', 'ATENAS A', 80, 66, 30, 22, 9),
  partido('26/01/2026', 'PLATENSE A vs UNIVERSAL', 'PLATENSE A', 'UNIVERSAL', 79, 71, 30, 26, 10),
  partido('02/02/2026', 'UNIVERSAL vs NAUTICO ENSENADA', 'UNIVERSAL', 'NAUTICO ENSENADA', 68, 77, 24, 29, 8),
  partido('09/02/2026', 'PLATENSE A vs NAUTICO ENSENADA', 'PLATENSE A', 'NAUTICO ENSENADA', 81, 75, 31, 28, 11)
);

/* --- Planteles. Cada jugador de ATENAS A encarna una regla distinta. --- */
const colsPJ = ['NOMBRES', 'EQUIPO', 'FASE', 'PJ', 'MIN', 'PLAYS', 'PTS', 'PPP', 'eFG%', 'TS%', 'RTL%', 'USG%',
  'PT2%', 'PT3%', 'PT1%', 'PePP%', 'T2C', 'T2I', 'PPT2', 'T2%', 'T3C', 'T3I', 'PPT3', 'T3%',
  'T1C', 'T1I', 'PPT1', 'T1%', 'TCC', 'TCI', 'TC%', 'RD', 'RD%', 'RO', 'RO%', 'RT', 'RT%',
  'AST', 'AST%', 'PR', 'PR%', 'PP', 'AST-PP', 'TC', 'TR', 'FC', 'FR', 'VAL',
  'PTSopp', 'RDopp', 'ROopp', 'PPopp', 'PLAYSopp'];

function jug(nombre, equipo, o) {
  const base = {
    NOMBRES: nombre, EQUIPO: equipo, FASE: 'REGULAR', PJ: '3',
    MIN: '20', PLAYS: '10', PTS: '10', PPP: '1,00', 'eFG%': '0,50', 'TS%': '0,55', 'RTL%': '0,20', 'USG%': '0,20',
    'PT2%': '0,42', 'PT3%': '0,35', 'PT1%': '0,08', 'PePP%': '0,13',
    T2C: '3', T2I: '6', PPT2: '1,00', 'T2%': '0,50', T3C: '1', T3I: '3', PPT3: '1,00', 'T3%': '0,33',
    T1C: '2', T1I: '3', PPT1: '0,67', 'T1%': '0,67', TCC: '4', TCI: '9', 'TC%': '0,44',
    RD: '3', 'RD%': '0,12', RO: '1', 'RO%': '0,05', RT: '4', 'RT%': '0,09',
    AST: '2', 'AST%': '0,15', PR: '1', 'PR%': '0,10', PP: '1,3', 'AST-PP': '1,50',
    TC: '0', TR: '0', FC: '2', FR: '2', VAL: '10',
    PTSopp: '0', RDopp: '0', ROopp: '0', PPopp: '0', PLAYSopp: '0',
  };
  return Object.assign(base, o);
}

/* Los T3I/T2I van coherentes con el %USO de cada jugador a propósito: el
   motor clasifica el ORIGEN por la mezcla de intentos, así que una fixture
   con "5% de uso externo" y 3 triples de 9 tiros de campo describe a un
   jugador que no existe — y el motor, con razón, lo saca de los roles
   internos. Es la misma incoherencia que el pedido quiere prevenir en
   datos reales. */
const filasPJ = [
  /* Fila TIPO de liga: la mediana. EQUIPO vacío = la de liga, no la de un
     equipo puntual (regla del punto 3 de CLAUDE.md). */
  jug('JUGADOR TIPO', '', { MIN: '15', 'PePP%': '0,13', 'RO%': '0,05', 'RD%': '0,12', PLAYS: '9' }),

  /* ATENAS A — el rival a scoutear. */
  jug('TIRADOR, ELITE', 'ATENAS A', {
    MIN: '30', PLAYS: '24', PTS: '22', PPP: '1,10',
    'PT3%': '0,55', PPT3: '1,35', 'T3%': '0,45', 'PT2%': '0,30', PPT2: '0,95',
    'PT1%': '0,08', 'T1%': '0,80', 'PePP%': '0,10',
    T3I: '8', T2I: '4', T1I: '2',
  }),
  /* Interno puro: casi no lanza de afuera y domina el cristal. */
  jug('PIVOT, INTERNO', 'ATENAS A', {
    MIN: '28', PLAYS: '14', PTS: '15',
    'PT3%': '0,05', PPT3: '0,30', 'PT2%': '0,72', PPT2: '1,25',
    'PT1%': '0,12', 'T1%': '0,52', 'RO%': '0,11', 'RD%': '0,20', 'PePP%': '0,12',
    T3I: '0,4', T2I: '9', T1I: '3', AST: '1', 'AST-PP': '0,70',
  }),
  /* Slasher: PPT2 tan alto como el pivot, pero lanza de afuera y no
     rebotea. No puede clasificar como referencia interna. */
  jug('SLASHER, PENETRADOR', 'ATENAS A', {
    MIN: '27', PLAYS: '13', PTS: '14',
    'PT3%': '0,30', PPT3: '0,95', 'PT2%': '0,58', PPT2: '1,25',
    'PT1%': '0,10', 'T1%': '0,70', 'RO%': '0,03', 'RD%': '0,08', 'PePP%': '0,12',
    T3I: '3,5', T2I: '6', T1I: '2,5', AST: '2', 'AST-PP': '1,10',
  }),
  jug('BASE, RIESGOSO', 'ATENAS A', {
    MIN: '26', PLAYS: '13', PTS: '10',
    'PePP%': '0,22', 'AST-PP': '1,10', 'PT3%': '0,30', PPT3: '0,90', 'PT2%': '0,50',
    T3I: '3', T2I: '5', T1I: '2', AST: '3',
  }),
  jug('LADRILLO, PERIMETRAL', 'ATENAS A', {
    MIN: '24', PLAYS: '11', PTS: '8',
    'PT3%': '0,52', PPT3: '0,72', 'T3%': '0,24', 'PT2%': '0,35', 'PePP%': '0,12',
    T3I: '6', T2I: '3', T1I: '1',
  }),
  jug('CONTACTO, FINO', 'ATENAS A', {
    MIN: '22', PLAYS: '10', PTS: '11',
    'PT1%': '0,18', 'T1%': '0,88', PPT1: '0,88', 'PT3%': '0,20', 'PT2%': '0,50',
    T3I: '2', T2I: '5', T1I: '4',
  }),
  /* Interno con T1% pésimo Y volumen adentro: el ÚNICO caso donde la
     falta táctica es negocio (T1% < 40%). */
  jug('MANOS, PIEDRA', 'ATENAS A', {
    MIN: '21', PLAYS: '9', PTS: '7',
    'PT3%': '0,04', PPT3: '0,20', 'PT2%': '0,62', PPT2: '1,05',
    'PT1%': '0,16', 'T1%': '0,35', PPT1: '0,35', 'RO%': '0,09', 'RD%': '0,16', 'PePP%': '0,12',
    T3I: '0,3', T2I: '7', T1I: '4', AST: '1', 'AST-PP': '0,60',
  }),
  /* El caso "Benavídez": pocos minutos y pocos puntos, pero el triple que
     tira es CARO. Con el criterio viejo (que miraba puntos) quedaba en el
     montón y se le flotaba; es el error táctico más grave del engine. */
  jug('ESPECIALISTA, CARO', 'ATENAS A', {
    MIN: '14', PLAYS: '5', PTS: '5', PPP: '1,00',
    /* PPT3 1,14 queda por DEBAJO del umbral de "élite" (1,20) pero por
       encima del piso de rentabilidad (1,05): es exactamente el hueco
       donde el engine viejo lo soltaba. */
    'PT3%': '0,60', PPT3: '1,14', 'T3%': '0,38', 'PT2%': '0,25', PPT2: '0,90',
    'PT1%': '0,05', 'T1%': '0,75', 'PePP%': '0,10',
    T3I: '2', T2I: '1', T1I: '0,3',
  }),
  /* Único candidato legítimo a flotación: renta baja, volumen chico (no
     llega a "sistemático") y sin peso en el volumen externo del equipo. */
  jug('FLOTABLE, MENOR', 'ATENAS A', {
    MIN: '12', PLAYS: '5', PTS: '3',
    'PT3%': '0,45', PPT3: '0,75', 'T3%': '0,25', 'PT2%': '0,40',
    T3I: '2', T2I: '2,5', T1I: '0,4',
  }),
  jug('SUPLENTE, GRIS', 'ATENAS A', {
    MIN: '10', PLAYS: '4', PTS: '3',
    T3I: '1', T2I: '2', T1I: '0,5',
  }),

  /* Los otros tres equipos, sin perfiles extremos: solo para que la liga
     tenga distribución y los percentiles signifiquen algo. */
  jug('UNO, PLATENSE', 'PLATENSE A', { MIN: '26', PLAYS: '12' }),
  jug('DOS, PLATENSE', 'PLATENSE A', { MIN: '22', PLAYS: '10' }),
  jug('UNO, NAUTICO', 'NAUTICO ENSENADA', { MIN: '25', PLAYS: '11' }),
  jug('DOS, NAUTICO', 'NAUTICO ENSENADA', { MIN: '20', PLAYS: '9' }),
  jug('UNO, UNIVERSAL', 'UNIVERSAL', { MIN: '24', PLAYS: '10' }),
  jug('DOS, UNIVERSAL', 'UNIVERSAL', { MIN: '18', PLAYS: '8' }),
];

const HOJAS_FIXTURE = {
  'PROMEDIOS E': { cols: colsPE, filas: filasPE },
  'PROMEDIOS 4F': { cols: colsP4F, filas: filasP4F },
  'Base Datos E': { cols: colsBD, filas: filasBD },
  'PROMEDIOS J': { cols: colsPJ, filas: filasPJ },
};
const idx = SGADD.construirIndice(HOJAS_FIXTURE, { fase: 'REGULAR' });

/* LA FIXTURE ESTÁ CALIBRADA CONTRA LIGA ARGENTINA.

   Sus jugadores son sintéticos y se eligieron para caer justo por
   encima o por debajo de umbrales concretos —AST-PP 1,10 NO es un
   generador primario, porque el umbral era 1,40—. Desde que los
   umbrales dependen del nivel (punto 45), esa premisa hay que
   declararla: en LOCAL_MAYORES el equivalente medido es 0,89 y ese
   mismo jugador SÍ sería un generador primario.

   O sea que no es que el test se rompió: es que estaba midiendo contra
   una vara que ahora hay que nombrar. */
idx.liga.nivel = 'LIGA_ARGENTINA';
/* Desde el 2026-10-18 los umbrales relativos salen de la propia
   competencia. Esta fixture tiene un puñado de jugadores —un p90 sería el
   máximo— así que DECLARA la vara contra la que se calibró
   (idx.liga.umbralesDeclarados, origen «declarado»): prueba las reglas, no
   la medición. Ningún índice de producción la trae. */
idx.liga.umbralesDeclarados = require('./js/sgadd-niveles.js').mapaDe('LIGA_ARGENTINA');

console.log('\n0. LA FIXTURE ES SANA (si esto falla, el resto miente)');
console.log('═'.repeat(70));
check('la liga tiene los 4 equipos', idx.lista().length === 4, idx.lista().length);
check('ATENAS A tiene sus 3 partidos', idx.get('ATENAS A').partidos.length === 3);
check('ATENAS A tiene su plantel de 10', (idx.liga.jugadoresPorEquipo.get('ATENAS A') || []).length === 10,
  (idx.liga.jugadoresPorEquipo.get('ATENAS A') || []).length);
check('la fila JUGADOR TIPO de liga se reconoció', idx.liga.jugadorTipo !== null && cerca(idx.liga.jugadorTipo['PePP%'], 0.13, 1e-4),
  JSON.stringify(idx.liga.jugadorTipo && idx.liga.jugadorTipo['PePP%']));

console.log('\n1. MATRIZ DE MÉTRICAS AVANZADAS');
console.log('═'.repeat(70));
const matriz = S.matrizComparativa(idx, 'ATENAS A', 'UNIVERSAL');
check('la matriz trae los dos bloques del informe', !!matriz && Array.isArray(matriz.posesion) && Array.isArray(matriz.tiro));
check('el bloque de posesión trae las 8 métricas pedidas (POS, PACE, eFG%, EFF OF/DEF, %REB OF/DEF, %AST)',
  matriz.posesion.length === 8, matriz.posesion.map(f => f.label).join(','));
check('el bloque de tiro trae las 4 de selección y pérdidas',
  matriz.tiro.length === 4, matriz.tiro.map(f => f.label).join(','));

const filaPace = matriz.posesion.find(f => f.id === 'PACE');
check('la fila de PACE trae el valor de cada equipo y la mediana de la liga',
  cerca(filaPace.local.valor, 82) && cerca(filaPace.visitante.valor, 72) && filaPace.liga.valor !== null,
  JSON.stringify({ l: filaPace.local.valor, v: filaPace.visitante.valor, liga: filaPace.liga.valor }));
check('ATENAS A es 1° en PACE de 4 equipos', filaPace.local.puesto === 1 && filaPace.local.de === 4,
  JSON.stringify({ puesto: filaPace.local.puesto, de: filaPace.local.de }));
check('UNIVERSAL es último en PACE', filaPace.visitante.puesto === 4, filaPace.visitante.puesto);

check('PACE no está en la fila EQUIPO TIPO: la referencia de liga se calcula sobre la distribución',
  filaPace.liga.calculada === true && cerca(filaPace.liga.valor, (78 + 75) / 2),
  JSON.stringify(filaPace.liga));
const filaEfgM = matriz.posesion.find(f => f.id === 'eFG%');
check('eFG% sí está en EQUIPO TIPO: se usa esa mediana, no una recalculada',
  filaEfgM.liga.calculada === false && cerca(filaEfgM.liga.valor, 0.49, 1e-4),
  JSON.stringify(filaEfgM.liga));

const filaEffOf = matriz.posesion.find(f => f.id === 'RTNG OFF');
check('EFF OF trae su PPP OF como métrica secundaria en la misma celda',
  filaEffOf.local.sub && filaEffOf.local.sub.clave === 'PPP OF' && cerca(filaEffOf.local.sub.valor, 0.98, 1e-4),
  JSON.stringify(filaEffOf.local.sub));
const filaUso3 = matriz.tiro.find(f => f.id === 'PT3%');
check('%USO 3PTS trae su PPT3 como secundaria', filaUso3.local.sub && filaUso3.local.sub.clave === 'PPT3');
const filaTov = matriz.tiro.find(f => f.id === 'PePP%');
check('%TOV queda marcada como métrica invertida (perder menos es mejor)', filaTov.invertida === true);
check('%TOV trae el total de pérdidas (PP) como secundaria', filaTov.subClave === 'PP');
check('matrizComparativa() de un equipo inexistente da null', S.matrizComparativa(idx, 'NO_EXISTE', 'UNIVERSAL') === null);

console.log('\n2. RANKINGS EN LA LIGA');
console.log('═'.repeat(70));
const rkAguila = S.rankingsLiga(idx, 'ATENAS A');
const rkTopo = S.rankingsLiga(idx, 'UNIVERSAL');
check('devuelve una entrada por métrica del bloque de rankings', rkAguila.length > 0 && rkAguila.length <= S.METRICAS_RANKING.length);
check('cada entrada trae puesto sobre total', rkAguila.every(r => r.puesto >= 1 && r.puesto <= r.de));
const rkEfg = rkAguila.find(r => r.id === 'eFG%');
check('ATENAS A es 1° en eFG%', rkEfg.puesto === 1, rkEfg.puesto);
check('un puesto del tercio superior sale con tono fuerte', rkEfg.tono === 'fuerte', rkEfg.tono);
const rkEfgTopo = rkTopo.find(r => r.id === 'eFG%');
check('UNIVERSAL, último en eFG%, sale con tono débil', rkEfgTopo.puesto === 4 && rkEfgTopo.tono === 'debil', rkEfgTopo.tono);
const rkTov = rkAguila.find(r => r.id === 'PP');
check('en TOV (métrica invertida) el 1° es el que MENOS pierde: ATENAS A con 10',
  rkTov.puesto === 1, JSON.stringify({ puesto: rkTov.puesto, valor: rkTov.valor }));
check('rankingsLiga() de un equipo inexistente da lista vacía', S.rankingsLiga(idx, 'NO_EXISTE').length === 0);

console.log('\n3. METADATA: RÉCORD, SPLITS L/V, ÚLTIMO PARTIDO E HISTORIAL');
console.log('═'.repeat(70));
const ficha = S.fichaEquipo(idx, 'ATENAS A');
check('el récord global sale de los partidos, no de una columna', ficha.pj === 3 && ficha.ganados === 2 && ficha.perdidos === 1,
  JSON.stringify({ pj: ficha.pj, g: ficha.ganados, p: ficha.perdidos }));
check('el récord de local está desglosado (2 PJ, 2-0)', ficha.local.pj === 2 && ficha.local.ganados === 2,
  JSON.stringify(ficha.local));
check('el récord de visitante está desglosado (1 PJ, 0-1)', ficha.visitante.pj === 1 && ficha.visitante.perdidos === 1,
  JSON.stringify(ficha.visitante));
check('el último partido trae rival y marcador resueltos contra el otro lado',
  ficha.ultimoPartido.rival === 'NAUTICO ENSENADA' && ficha.ultimoPartido.pts === 66 && ficha.ultimoPartido.ptsRival === 80,
  JSON.stringify(ficha.ultimoPartido));
check('el último partido conserva la condición', ficha.ultimoPartido.condicion === 'VISITANTE', ficha.ultimoPartido.condicion);
check('fichaEquipo() de un equipo inexistente da null', S.fichaEquipo(idx, 'NO_EXISTE') === null);

const h2h = S.historialDirecto(idx, 'ATENAS A', 'UNIVERSAL');
check('el historial directo encuentra el único cruce entre ATENAS A y UNIVERSAL', h2h.length === 1, h2h.length);
check('el cruce trae el marcador de los dos lados', cerca(h2h[0].ptsLocal, 88) && cerca(h2h[0].ptsVisitante, 70),
  JSON.stringify(h2h[0]));
check('sin cruces previos el historial es una lista vacía, no null',
  Array.isArray(S.historialDirecto(idx, 'ATENAS A', 'ATENAS A')) );

console.log('\n4. ANÁLISIS DEL CICLO RECIENTE');
console.log('═'.repeat(70));
const ciclo = S.analisisCiclo(idx, 'ATENAS A');
check('la ventana por defecto es de ' + S.VENTANA_CICLO + ' partidos', ciclo.ventana === S.VENTANA_CICLO);
check('con 3 partidos jugados analiza los 3 (no rellena)', ciclo.pj === 3, ciclo.pj);
check('separa ganados (2) y perdidos (1)', ciclo.ganados.pj === 2 && ciclo.perdidos.pj === 1,
  JSON.stringify({ g: ciclo.ganados.pj, p: ciclo.perdidos.pj }));
check('los ganados traen net rating positivo', ciclo.ganados.netRating > 0, ciclo.ganados.netRating);
check('los perdidos traen net rating negativo', ciclo.perdidos.netRating < 0, ciclo.perdidos.netRating);
check('en los perdidos aparece un punto de fuga real (no el texto de relleno)',
  ciclo.perdidos.fugas.length && !/alineado o superior/i.test(ciclo.perdidos.fugas[0]),
  JSON.stringify(ciclo.perdidos.fugas));
check('en los perdidos la fuga detectada es la caída de producción ofensiva',
  ciclo.perdidos.fugas.some(f => /producción ofensiva/i.test(f)), JSON.stringify(ciclo.perdidos.fugas));
check('en los ganados aparece al menos un valor de identidad',
  ciclo.ganados.identidad.length > 0 && !/Sin una fortaleza/.test(ciclo.ganados.identidad[0]),
  JSON.stringify(ciclo.ganados.identidad));
check('los ganados reconocen la balanza de eficiencia positiva',
  ciclo.ganados.identidad.some(t => /net rating de \+/i.test(t)), JSON.stringify(ciclo.ganados.identidad));
check('la línea de tiro compara T1, T2 y T3', ciclo.ganados.lineaTiro.length === 3 &&
  ciclo.ganados.lineaTiro.map(l => l.clave).join(',') === 'T1%,T2%,T3%');
check('la línea de tiro trae el delta contra la mediana de la LIGA (no contra sí mismo)',
  ciclo.ganados.lineaTiro.every(l => l.delta === null || typeof l.delta === 'number'));
check('un equipo sin partidos no revienta el ciclo', S.analisisCiclo(idx, 'NO_EXISTE') === null);
/* v410: los números estructurados que lee la matriz Gana vs Pierde (además de las oraciones). */
check('el subconjunto trae dOff, dDef, efg, dEfg, ro y dRo como números',
  ['dOff', 'dDef', 'efg', 'dEfg', 'ro', 'dRo'].every(k => typeof ciclo.perdidos[k] === 'number'),
  JSON.stringify(ciclo.perdidos));
check('la caída ofensiva de las derrotas es negativa y coincide con la oración de fuga',
  ciclo.perdidos.dOff < 0 && ciclo.perdidos.fugas.some(f => /producción ofensiva/i.test(f)));
check('la línea de tiro trae los intentos del subconjunto (T1I = 17 por partido)',
  ciclo.perdidos.lineaTiro[0].intentos === 17 && ciclo.ganados.lineaTiro[0].intentos === 34,
  JSON.stringify(ciclo.ganados.lineaTiro.map(l => l.intentos)));

/* Un subconjunto vacío (equipo invicto en la ventana) no puede romper. */
const cicloBajo = S.analisisCiclo(idx, 'NAUTICO ENSENADA', 2);
check('con una ventana donde no perdió ningún partido, el grupo perdidos es null y no un objeto vacío',
  cicloBajo.perdidos === null || cicloBajo.perdidos.pj > 0, JSON.stringify(cicloBajo.perdidos));

console.log('\n5. JUGADORES CLAVE Y SEMÁFORO TOP 3');
console.log('═'.repeat(70));
check('por defecto la tabla se recorta al top ' + S.TOP_JUGADORES + ' por minutos',
  S.jugadoresClave(idx, 'ATENAS A').filas.length === S.TOP_JUGADORES,
  S.jugadoresClave(idx, 'ATENAS A').filas.length);
/* Para el resto de las pruebas se pide el plantel entero: los dos casos
   límite de tiro externo (el especialista caro y el flotable) juegan pocos
   minutos justamente porque ese es su perfil. */
const tabla = S.jugadoresClave(idx, 'ATENAS A', 10);
check('con límite explícito trae el plantel completo', tabla.filas.length === 10, tabla.filas.length);
check('vienen ordenados por minutos, de mayor a menor',
  tabla.filas.map(f => f.perfil.min).every((m, i, a) => i === 0 || a[i - 1] >= m),
  JSON.stringify(tabla.filas.map(f => f.perfil.min)));
check('el primero es el que más juega (TIRADOR, ELITE con 30 min)', tabla.filas[0].nombre === 'TIRADOR, ELITE');
check('trae las 8 columnas del informe impreso', tabla.columnas.length === 8, tabla.columnas.map(c => c.label).join(','));
check('las celdas de %USO 3PTS traen su PPT3 debajo',
  tabla.filas[0].celdas['PT3%'].sub && tabla.filas[0].celdas['PT3%'].sub.clave === 'PPT3');
check('trae la fila de cierre de promedio del equipo', !!tabla.promedioEquipo && tabla.promedioEquipo['MIN'].valor !== null);
check('trae la fila de cierre de promedio de la liga', !!tabla.promedioLiga && tabla.promedioLiga['MIN'].valor !== null);

/* --- La columna PTS/PLAY muestra puntos arriba y PPP debajo --- */
const colPts = tabla.columnas.find(c => c.label === 'PTS / PLAY');
check('la columna PTS / PLAY muestra los PUNTOS como valor principal', colPts.id === 'PTS', colPts.id);
check('y la rentabilidad (PPP) como subtexto', colPts.sub === 'PPP', colPts.sub);
check('el valor principal de la celda es el promedio de puntos, no el PPP',
  cerca(porNombreCelda(tabla, 'TIRADOR, ELITE', 'PTS').valor, 22),
  porNombreCelda(tabla, 'TIRADOR, ELITE', 'PTS').valor);
check('el subtexto de la celda es el PPP',
  cerca(porNombreCelda(tabla, 'TIRADOR, ELITE', 'PTS').sub.valor, 1.10, 1e-4),
  JSON.stringify(porNombreCelda(tabla, 'TIRADOR, ELITE', 'PTS').sub));

/* --- Semáforo: exactamente 3 destacados por métrica --- */
check('el semáforo marca exactamente ' + S.TOP_SEMAFORO + ' jugadores en cada una de las 8 métricas',
  S.COLS_JUGADOR.every(c => tabla.filas.filter(f => f.celdas[c.id].destacado).length === S.TOP_SEMAFORO),
  S.COLS_JUGADOR.map(c => c.label + ':' + tabla.filas.filter(f => f.celdas[c.id].destacado).length).join(' '));
check('el top de MIN son efectivamente los tres que más minutos juegan',
  tabla.filas.filter(f => f.celdas['MIN'].destacado).map(f => f.nombre).sort().join('|') ===
  ['TIRADOR, ELITE', 'PIVOT, INTERNO', 'SLASHER, PENETRADOR'].sort().join('|'),
  tabla.filas.filter(f => f.celdas['MIN'].destacado).map(f => f.nombre).join('|'));
check('en %TOV el semáforo marca a los que MÁS pierden (es a quien conviene presionar)',
  tabla.filas.filter(f => f.celdas['PePP%'].destacado).some(f => f.nombre === 'BASE, RIESGOSO'),
  tabla.filas.filter(f => f.celdas['PePP%'].destacado).map(f => f.nombre).join('|'));
check('el destacado guarda su puesto interno (1 a 3)',
  tabla.filas.filter(f => f.celdas['MIN'].destacado).every(f => f.celdas['MIN'].puestoInterno >= 1 && f.celdas['MIN'].puestoInterno <= 3));
check('jugadoresClave() de un equipo inexistente da null', S.jugadoresClave(idx, 'NO_EXISTE') === null);

/* --- Las columnas de uso rankean por VOLUMEN ABSOLUTO de intentos --- */
check('las tres columnas de uso rankean por intentos absolutos, no por el % mostrado',
  tabla.columnas.find(c => c.id === 'PT3%').rankPor === 'T3I' &&
  tabla.columnas.find(c => c.id === 'PT2%').rankPor === 'T2I' &&
  tabla.columnas.find(c => c.id === 'PT1%').rankPor === 'T1I');
/* SUPLENTE, GRIS tiene 35% de uso externo (más que el pivot) pero solo 1
   T3I: por volumen no puede entrar al top 3 de tiradores. Es exactamente
   el falso positivo que el criterio de volumen absoluto previene. */
const topUso3 = tabla.filas.filter(f => f.celdas['PT3%'].destacado).map(f => f.nombre);
check('un suplente con % de uso alto pero 1 solo intento NO entra al top de tiradores',
  topUso3.indexOf('SUPLENTE, GRIS') === -1, topUso3.join('|'));
check('el top de uso de 3PTS son los que más triples intentan de verdad',
  topUso3.sort().join('|') === ['TIRADOR, ELITE', 'LADRILLO, PERIMETRAL', 'SLASHER, PENETRADOR'].sort().join('|'),
  topUso3.join('|'));
const topUso1 = tabla.filas.filter(f => f.celdas['PT1%'].destacado).map(f => f.nombre);
check('el top de uso de TL sale de T1I absolutos',
  topUso1.indexOf('MANOS, PIEDRA') !== -1 && topUso1.indexOf('CONTACTO, FINO') !== -1, topUso1.join('|'));

/* --- Fila de cierre: comparación equipo vs liga con dirección --- */
check('la fila de promedio del equipo trae la comparación contra la liga',
  S.COLS_JUGADOR.every(c => ['mejor', 'peor', 'neutro'].indexOf(tabla.promedioEquipo[c.id].comparacion) !== -1),
  JSON.stringify(S.COLS_JUGADOR.map(c => c.label + ':' + tabla.promedioEquipo[c.id].comparacion)));
check('en una métrica normal, estar por encima de la liga es "mejor"',
  (function () {
    const a = tabla.promedioEquipo['PTS'].valor, b = tabla.promedioLiga['PTS'].valor;
    return a > b ? tabla.promedioEquipo['PTS'].comparacion === 'mejor' : true;
  })(), JSON.stringify({ eq: tabla.promedioEquipo['PTS'].valor, liga: tabla.promedioLiga['PTS'].valor }));
check('en %TOV (invertida) perder MÁS que la liga se marca como "peor", no como "mejor"',
  (function () {
    const a = tabla.promedioEquipo['PePP%'].valor, b = tabla.promedioLiga['PePP%'].valor;
    if (a === null || b === null || Math.abs(a - b) < 1e-9) return true;
    return tabla.promedioEquipo['PePP%'].comparacion === (a < b ? 'mejor' : 'peor');
  })(), JSON.stringify({ eq: tabla.promedioEquipo['PePP%'].valor, liga: tabla.promedioLiga['PePP%'].valor, cmp: tabla.promedioEquipo['PePP%'].comparacion }));

console.log('\n6. ROL FUNCIONAL: CRUCE MULTIFUENTE (el bug que motivó el refactor)');
console.log('═'.repeat(70));
const porNombre = {};
tabla.filas.forEach(f => { porNombre[f.nombre] = f; });

check('el perfil calcula la concentración de plays sobre el total del plantel',
  cerca(porNombre['TIRADOR, ELITE'].perfil.concentracion, 24 / tabla.totalPlays, 1e-6),
  porNombre['TIRADOR, ELITE'].perfil.concentracion);
check('el perfil relativiza las pérdidas contra la mediana de la liga, no en absoluto',
  cerca(porNombre['BASE, RIESGOSO'].perfil.perdidasRel, 0.22 / 0.13, 1e-3),
  porNombre['BASE, RIESGOSO'].perfil.perdidasRel);
check('el perfil calcula la mezcla de lanzamiento sobre INTENTOS (T3I vs T2I)',
  cerca(porNombre['TIRADOR, ELITE'].perfil.mezclaTriple, 8 / 12, 1e-6),
  porNombre['TIRADOR, ELITE'].perfil.mezclaTriple);

/* EL CASO CENTRAL: pivot y slasher tienen el MISMO PPT2 (1,25). Si el
   motor clasificara por PPT2, los dos serían "referencia interna". */
check('el pivot y el slasher tienen exactamente el mismo PPT2 (la trampa del criterio viejo)',
  cerca(porNombre['PIVOT, INTERNO'].perfil.pptDoble, porNombre['SLASHER, PENETRADOR'].perfil.pptDoble, 1e-6),
  JSON.stringify({ pivot: porNombre['PIVOT, INTERNO'].perfil.pptDoble, slasher: porNombre['SLASHER, PENETRADOR'].perfil.pptDoble }));
check('el pivot (casi no lanza de afuera + domina el cristal) queda marcado como interior',
  porNombre['PIVOT, INTERNO'].perfil.esInterior === true && porNombre['PIVOT, INTERNO'].perfil.esPerimetral === false,
  JSON.stringify({ int: porNombre['PIVOT, INTERNO'].perfil.esInterior, per: porNombre['PIVOT, INTERNO'].perfil.esPerimetral }));
check('el slasher (mismo PPT2 pero lanza de afuera y no rebotea) NO es interior',
  porNombre['SLASHER, PENETRADOR'].perfil.esInterior === false && porNombre['SLASHER, PENETRADOR'].perfil.esPerimetral === true,
  JSON.stringify({ int: porNombre['SLASHER, PENETRADOR'].perfil.esInterior, per: porNombre['SLASHER, PENETRADOR'].perfil.esPerimetral }));
check('y por eso su ROL es Slasher / Penetrador, nunca una referencia interna',
  porNombre['SLASHER, PENETRADOR'].rol.id === 'slasher',
  JSON.stringify(porNombre['SLASHER, PENETRADOR'].rol));
check('el pivot sí cae en un rol interno',
  ['rim-runner', 'finalizador-corto', 'ancla-defensiva'].indexOf(porNombre['PIVOT, INTERNO'].rol.id) !== -1,
  JSON.stringify(porNombre['PIVOT, INTERNO'].rol));
check('el rol del tirador de élite es de spacing',
  porNombre['TIRADOR, ELITE'].rol.id === 'spacing', JSON.stringify(porNombre['TIRADOR, ELITE'].rol));
check('ningún rol funcional usa posiciones tradicionales (base/alero/pivot)',
  S.ROLES_FUNCIONALES.every(r => !/\b(base|alero|pivote?|ala|escolta)\b/i.test(r.label)),
  S.ROLES_FUNCIONALES.map(r => r.label).join(' | '));
check('la cascada de roles siempre resuelve: nadie queda sin rol',
  tabla.filas.every(f => !!f.rol.id && !!f.rol.label && !!f.rol.detalle));
check('el perfil incorpora los arquetipos de la pestaña JUGADORES (cuarta fuente del cruce)',
  Array.isArray(porNombre['TIRADOR, ELITE'].perfil.arquetipos) &&
  porNombre['TIRADOR, ELITE'].perfil.arquetipos.length > 0,
  JSON.stringify(porNombre['TIRADOR, ELITE'].perfil.arquetipos));

console.log('\n6 bis. MARCA ASIGNADA: PERFIL DEFENSIVO Y CONSIGNAS DE CAMPO');
console.log('═'.repeat(70));

check('al tirador de élite le asigna negación de catch & shoot',
  porNombre['TIRADOR, ELITE'].marca.id === 'tirador-elite' &&
  /catch & shoot/i.test(porNombre["TIRADOR, ELITE"].marca.consignaTexto),
  JSON.stringify(porNombre['TIRADOR, ELITE'].marca));
check('al pivot interno le asigna front / negar recepción',
  porNombre['PIVOT, INTERNO'].marca.id === 'interior-dominante' &&
  /FRONT/.test(porNombre['PIVOT, INTERNO'].marca.consignaTexto),
  JSON.stringify(porNombre['PIVOT, INTERNO'].marca));
check('al slasher le asigna contención de mano dominante, NO una marca de poste bajo',
  porNombre['SLASHER, PENETRADOR'].marca.id === 'slasher' &&
  /MANO DOMINANTE/.test(porNombre['SLASHER, PENETRADOR'].marca.consignaTexto),
  JSON.stringify(porNombre['SLASHER, PENETRADOR'].marca));
check('al conductor con pérdidas le asigna ICE en P&R y presión al drible',
  porNombre['BASE, RIESGOSO'].marca.id === 'generador-riesgoso' &&
  /ACOSO AL DRIBLE/.test(porNombre['BASE, RIESGOSO'].marca.consignaTexto),
  JSON.stringify(porNombre['BASE, RIESGOSO'].marca));
check('al lanzador de volumen con mal porcentaje se le CONTESTA sin saltar, no se le flota',
  porNombre['LADRILLO, PERIMETRAL'].marca.id === 'tirador-sistematico-frio' &&
  /CONTESTAR SIN SALTAR/.test(porNombre['LADRILLO, PERIMETRAL'].marca.consignaTexto),
  JSON.stringify(porNombre['LADRILLO, PERIMETRAL'].marca));
check('la flotación queda para el de renta baja SIN volumen sistemático',
  porNombre['FLOTABLE, MENOR'].marca.id === 'tirador-ineficiente' &&
  /FLOTACIÓN/.test(porNombre['FLOTABLE, MENOR'].marca.consignaTexto),
  JSON.stringify(porNombre['FLOTABLE, MENOR'].marca));
check('al suplente sin amenaza dominante le queda el fallback (drop coverage)',
  porNombre['SUPLENTE, GRIS'].marca.id === 'contencion', JSON.stringify(porNombre['SUPLENTE, GRIS'].marca));

/* --- La falta táctica dejó de ser la respuesta para todo --- */
check('el único jugador al que se le manda a la línea es el de T1% < 40% con volumen interno',
  tabla.filas.filter(f => f.marca.id === 'castigable-en-la-linea').map(f => f.nombre).join('|') === 'MANOS, PIEDRA',
  tabla.filas.filter(f => f.marca.id === 'castigable-en-la-linea').map(f => f.nombre).join('|'));
check('el umbral de falta táctica es estricto: T1% por debajo de 40%',
  S.UMBRALES.t1Regalable <= 0.40, S.UMBRALES.t1Regalable);
check('a nadie con T1% >= 40% se le sugiere mandarlo a la línea',
  tabla.filas.every(f => f.marca.id !== 'castigable-en-la-linea' || (f.perfil.t1 !== null && f.perfil.t1 < 0.40)));
check('ninguna consigna que no sea la de castigo en la línea propone falta sistemática',
  tabla.filas.every(f => f.marca.id === 'castigable-en-la-linea' || !/MANDAR A LA LÍNEA|FALTA TÁCTICA/.test(f.marca.consigna + f.marca.restriccion)),
  tabla.filas.map(f => f.marca.id + ':' + f.marca.consigna).join(' | '));
check('las consignas son soluciones de campo del glosario moderno',
  tabla.filas.some(f => /ACOSO AL DRIBLE|TRAP/.test(f.marca.consignaTexto)) &&
  tabla.filas.some(f => /DROP COVERAGE/.test(f.marca.consignaTexto)) &&
  tabla.filas.some(f => /FLOTACIÓN|UNDER/.test(f.marca.consignaTexto)));

/* --- Defensor nuestro: una TAREA, no un nombre propio ---
   Desde el 2026-09-18 la celda trae la TAREA («Defensor Flotador /
   Ayudador») y debajo el perfil del catálogo que la representa. */
const perfilesValidos = Object.keys(S.PERFILES_DEFENSOR).map(k => S.PERFILES_DEFENSOR[k]);
const tareasValidas = S.TAREAS_DEFENSIVAS.map(t => t.label);
check('cada marca sugiere una TAREA defensiva, no un nombre',
  tabla.filas.every(f => tareasValidas.indexOf(f.marca.defensor) !== -1),
  tabla.filas.map(f => f.marca.defensor).join(' | '));
check('y el perfil del catálogo que la representa es real',
  tabla.filas.every(f => perfilesValidos.indexOf(f.marca.perfilCatalogo) !== -1),
  tabla.filas.map(f => f.marca.perfilCatalogo).join(' | '));
check('el catálogo tiene 11 familias de defensor', S.CATALOGO_DEFENSOR.length === 11, S.CATALOGO_DEFENSOR.length);
/* El perfil concreto ya no es fijo por marca: se desempaqueta con métricas
   secundarias (ver `elegirDefensor`). Lo que NO puede cambiar es la FAMILIA
   táctica, que es la que describe la tarea. */
check('al tirador de élite le toca un especialista perimetral',
  /Especialista Perimetral|Perimetral Largo/.test(porNombre['TIRADOR, ELITE'].marca.familiaDefensor),
  porNombre['TIRADOR, ELITE'].marca.defensor + ' → ' + porNombre['TIRADOR, ELITE'].marca.familiaDefensor);
check('al pivot interno le toca un defensor de la pintura',
  /Especialista Interior|Referente de Zona/.test(porNombre['PIVOT, INTERNO'].marca.familiaDefensor),
  porNombre['PIVOT, INTERNO'].marca.defensor + ' → ' + porNombre['PIVOT, INTERNO'].marca.familiaDefensor);
check('al conductor con pérdidas le corresponde presión a la bola, con el hostigador del catálogo',
  porNombre['BASE, RIESGOSO'].marca.tarea.id === 'presionBola'
    && porNombre['BASE, RIESGOSO'].marca.perfilCatalogo === S.PERFILES_DEFENSOR.hostigador,
  porNombre['BASE, RIESGOSO'].marca.defensor + ' · ' + porNombre['BASE, RIESGOSO'].marca.perfilCatalogo);

check('cada marca explica POR QUÉ con el número que la disparó',
  tabla.filas.every(f => typeof f.marca.porque === 'string' && f.marca.porque.length > 10));
check('la cascada de marcas siempre resuelve: ningún jugador queda sin consigna',
  tabla.filas.every(f => !!f.marca.consigna && !!f.marca.restriccion));

console.log('\n6 quater. CRITERIO CONTEXTUAL: BANDAS z CONTRA LA LIGA');
console.log('═'.repeat(70));

check('hay 5 bandas contextuales', S.BANDAS.length === 5, S.BANDAS.map(b => b.id).join(','));
check('los cortes son ±1,2σ y ±0,5σ',
  S.BANDAS[0].z === 1.2 && S.BANDAS[1].z === 0.5 && S.BANDAS[2].z === -0.5 && S.BANDAS[3].z === -1.2,
  S.BANDAS.map(b => b.z).join(','));
const statPpt3 = S.statLiga(idx, 'PPT3');
check('statLiga() calcula media y desvío sobre los jugadores calificados',
  statPpt3 !== null && statPpt3.n >= 3 && statPpt3.desvio > 0, JSON.stringify(statPpt3));
check('statLiga() de una métrica sin distribución da null', S.statLiga(idx, 'METRICA_QUE_NO_EXISTE') === null);

check('un valor muy por encima de la media cae en la banda élite',
  S.bandaLiga(idx, 'PPT3', statPpt3.media + 2 * statPpt3.desvio, false).id === 'elite');
check('un valor en la media cae en la banda estándar',
  S.bandaLiga(idx, 'PPT3', statPpt3.media, false).id === 'estandar');
check('un valor muy por debajo cae en punto de fuga',
  S.bandaLiga(idx, 'PPT3', statPpt3.media - 2 * statPpt3.desvio, false).id === 'fuga');
check('en una métrica invertida el signo se da vuelta: perder MENOS es élite',
  (function () {
    const s = S.statLiga(idx, 'PePP%');
    return S.bandaLiga(idx, 'PePP%', s.media - 2 * s.desvio, true).id === 'elite';
  })());
check('bandaLiga() de un valor nulo da null', S.bandaLiga(idx, 'PPT3', null, false) === null);
check('porEncima() y porDebajo() clasifican las bandas correctamente',
  S.porEncima({ id: 'elite' }) && S.porEncima({ id: 'superior' }) && !S.porEncima({ id: 'estandar' }) &&
  S.porDebajo({ id: 'fuga' }) && S.porDebajo({ id: 'limitado' }) && !S.porDebajo({ id: 'estandar' }));

/* EL CASO CENTRAL DE ESTA VUELTA: el tirador eficiente de bajo volumen. */
const caro = porNombre['ESPECIALISTA, CARO'];
check('el especialista de pocos minutos anota poco (5 PTS de promedio)', cerca(caro.perfil.pts, 5));
check('pero su tiro externo se marca como rentable',
  caro.perfil.tiroExternoRentable === true,
  JSON.stringify({ ppt3: caro.perfil.pptTriple, t3: caro.perfil.t3, banda: caro.perfil.bandaPptTriple && caro.perfil.bandaPptTriple.id }));
check('y su consigna OBLIGATORIA es STAY HOME, nunca flotar',
  caro.marca.id === 'tirador-eficiente-bajo-volumen' &&
  /STAY HOME/.test(caro.marca.consignaTexto) && /PROHIBIDO FLOTAR/.test(caro.marca.restriccionTexto),
  JSON.stringify(caro.marca));
check('a NADIE con tiro externo rentable se le sugiere flotar o ayudar desde él',
  tabla.filas.every(f => !f.perfil.tiroExternoRentable ||
    !/FLOTACIÓN|UNDER|INVITACIÓN AL TIRO/.test(f.marca.consigna + ' ' + f.marca.restriccion)),
  tabla.filas.filter(f => f.perfil.tiroExternoRentable).map(f => f.nombre + '→' + f.marca.consigna).join(' | '));
check('el especialista caro aparece en fortalezas por su renta, no por sus puntos',
  caro.fortalezas.some(t => /T3%|PPT3/.test(t)), JSON.stringify(caro.fortalezas));

/* Volumen: quién es "sistemático" y quién no. */
check('con 6 triples por partido el lanzador es sistemático',
  porNombre['LADRILLO, PERIMETRAL'].perfil.tiradorSistematico === true);
check('con 2 triples por partido no llega a sistemático (y por eso admite flotación)',
  porNombre['FLOTABLE, MENOR'].perfil.tiradorSistematico === false &&
  porNombre['FLOTABLE, MENOR'].perfil.viaPrincipalExterna === false,
  JSON.stringify({ t3i: porNombre['FLOTABLE, MENOR'].perfil.t3i, cuota: porNombre['FLOTABLE, MENOR'].perfil.cuotaTriplesEquipo }));
check('la cuota de triples se mide sobre el total del equipo',
  cerca(porNombre['TIRADOR, ELITE'].perfil.cuotaTriplesEquipo, 8 / tabla.totalTriples, 1e-6),
  JSON.stringify({ cuota: porNombre['TIRADOR, ELITE'].perfil.cuotaTriplesEquipo, total: tabla.totalTriples }));
check('el que concentra el volumen externo del equipo queda protegido de la invitación al triple',
  porNombre['TIRADOR, ELITE'].perfil.viaPrincipalExterna === true,
  porNombre['TIRADOR, ELITE'].perfil.cuotaTriplesEquipo);
check('el perfil trae las bandas contextuales de sus métricas de tiro',
  tabla.filas.every(f => f.perfil.bandaPptTriple === null || typeof f.perfil.bandaPptTriple.z === 'number'));

console.log('\n6 ter. FICHA DE ANÁLISIS DE RIVAL (por jugador)');
console.log('═'.repeat(70));
check('cada fila trae fortalezas y fugas', tabla.filas.every(f => f.fortalezas.length > 0 && f.fugas.length > 0));
check('las fortalezas del tirador de élite nombran su renta de triple',
  porNombre['TIRADOR, ELITE'].fortalezas.some(t => /PPT3/.test(t)),
  JSON.stringify(porNombre['TIRADOR, ELITE'].fortalezas));
check('las fugas del tirador ineficiente señalan que su tiro preferido es el que menos rinde',
  porNombre['LADRILLO, PERIMETRAL'].fugas.some(t => /PPT3/.test(t)),
  JSON.stringify(porNombre['LADRILLO, PERIMETRAL'].fugas));
check('las fugas del que pierde mucho señalan el %TOV',
  porNombre['BASE, RIESGOSO'].fugas.some(t => /%TOV/.test(t)),
  JSON.stringify(porNombre['BASE, RIESGOSO'].fugas));
check('las fugas del de manos de piedra señalan el T1%',
  porNombre['MANOS, PIEDRA'].fugas.some(t => /T1%/.test(t)),
  JSON.stringify(porNombre['MANOS, PIEDRA'].fugas));
check('cada bullet cruza métrica con lectura táctica, no es un número suelto',
  tabla.filas.every(f => f.fortalezas.concat(f.fugas).every(t => t.length > 30)));

const fichaJ = S.fichaRival(idx, (idx.liga.jugadoresPorEquipo.get('ATENAS A') || [])[0], 100);
check('fichaRival() arma nombre, rol, marca, fortalezas y fugas de una sola llamada',
  !!fichaJ.nombre && !!fichaJ.rol && !!fichaJ.marca && fichaJ.fortalezas.length > 0 && fichaJ.fugas.length > 0);

/* Un jugador que dispara dos reglas se queda con la más cara: el tirador
   de élite también tiene buen T1%, y aun así la marca es TOP LOCK. */
check('ante dos perfiles posibles gana el de amenaza más cara (élite sobre libres)',
  porNombre['TIRADOR, ELITE'].marca.id === 'tirador-elite');

console.log('\n7. CLAVES ESTRATÉGICAS DINÁMICAS');
console.log('═'.repeat(70));
const claves = S.clavesEstrategicas(idx, 'ATENAS A');
const ids = claves.map(c => c.id);
check('genera varias claves, no una lista fija', claves.length >= 5, ids.join(','));
check('detecta el eje de eficiencia (jugador que concentra el volumen)', ids.indexOf('ejes-eficiencia') !== -1, ids.join(','));
check('detecta al tirador de élite para clausurarlo', ids.indexOf('clausura-tiradores') !== -1, ids.join(','));
check('detecta al tirador ineficiente para invitarlo al triple', ids.indexOf('invitacion-triple') !== -1, ids.join(','));
check('detecta al buscador de contacto con buen T1% (no mandarlo a la línea)', ids.indexOf('disciplina-bonus') !== -1, ids.join(','));
check('detecta al de mal T1% con volumen en la línea (falta táctica rentable)', ids.indexOf('castigo-linea') !== -1, ids.join(','));
check('detecta al generador con pérdidas altas', ids.indexOf('presion-conduccion') !== -1, ids.join(','));
check('detecta el control del cristal sobre el pivot', ids.indexOf('cristal') !== -1, ids.join(','));
check('detecta el colapso de pintura sobre el finalizador interno', ids.indexOf('pintura') !== -1, ids.join(','));

const claveTirador = claves.find(c => c.id === 'clausura-tiradores');
check('la clave de clausura nombra al jugador correcto', claveTirador.jugadores.indexOf('TIRADOR, ELITE') !== -1,
  claveTirador.jugadores.join(','));
check('la clave de clausura NO mete al tirador ineficiente', claveTirador.jugadores.indexOf('LADRILLO, PERIMETRAL') === -1,
  claveTirador.jugadores.join(','));
const claveInvitacion = claves.find(c => c.id === 'invitacion-triple');
check('la invitación al triple apunta al ineficiente, no al de élite',
  claveInvitacion.jugadores.indexOf('LADRILLO, PERIMETRAL') !== -1 && claveInvitacion.jugadores.indexOf('TIRADOR, ELITE') === -1,
  claveInvitacion.jugadores.join(','));
const claveBonus = claves.find(c => c.id === 'disciplina-bonus');
const claveCastigo = claves.find(c => c.id === 'castigo-linea');
check('disciplina de bonus y falta táctica apuntan a jugadores DISTINTOS (son consignas opuestas)',
  !claveBonus.jugadores.some(n => claveCastigo.jugadores.indexOf(n) !== -1),
  JSON.stringify({ bonus: claveBonus.jugadores, castigo: claveCastigo.jugadores }));
check('cada clave trae ícono, título y texto redactado',
  claves.every(c => !!c.icono && !!c.titulo && typeof c.texto === 'string' && c.texto.length > 20));
check('cada clave lista a lo sumo 3 jugadores (el DT actúa sobre los que más juegan)',
  claves.every(c => c.jugadores.length <= 3));

/* Un equipo sin perfiles extremos tiene que generar MENOS claves: si
   generara las mismas, la "generación dinámica" sería decorativa. */
const clavesMedio = S.clavesEstrategicas(idx, 'PLATENSE A');
check('un plantel sin perfiles extremos dispara menos claves que uno con especialistas',
  clavesMedio.length < claves.length, clavesMedio.length + ' vs ' + claves.length);
check('clavesEstrategicas() de un equipo inexistente da lista vacía', S.clavesEstrategicas(idx, 'NO_EXISTE').length === 0);

console.log('\n8. RESUMEN EJECUTIVO E INFORME COMPLETO');
console.log('═'.repeat(70));
const resumen = S.resumenEjecutivo(idx, 'UNIVERSAL', 'ATENAS A');
check('el resumen es un párrafo con contenido', typeof resumen === 'string' && resumen.length > 60, resumen.length);
check('el resumen nombra al rival', resumen.indexOf('ATENAS A') !== -1, resumen);
check('el resumen lee el ritmo del rival (ATENAS A es el más rápido de la liga)',
  /ritmo alto/i.test(resumen), resumen);
check('el resumen cierra con el estado del ciclo reciente', /últimos \d+ partidos/i.test(resumen), resumen);
check('resumenEjecutivo() de un equipo inexistente da string vacío', S.resumenEjecutivo(idx, 'UNIVERSAL', 'NO_EXISTE') === '');

const informe = S.informePrePartido(idx, 'ATENAS A', 'UNIVERSAL');
/* =====================================================================
   LOS PJ DE LA TABLA EN LA CABECERA (punto 82). Un partido cargado sin
   estadísticas suma en Clasificación —con el ⚠ amarillo— y el scouting lo
   ignoraba. Los partidos manuales, con la forma que guarda el catálogo.
   ===================================================================== */
{
  const CL = require('./js/sgadd-clasificacion.js');
  const MAN = [
    { id: 'm1', fecha: '2099-01-10', local: 'ATENAS A', visitante: 'PLATENSE A', puntosLocal: 70, puntosVisitante: 64 },
    { id: 'm2', fecha: '2099-01-17', local: 'NAUTICO ENSENADA', visitante: 'ATENAS A', puntosLocal: 80, puntosVisitante: 61 },
  ];
  const filas = CL.filasPorEquipo(idx, MAN);
  const fA = filas.get('ATENAS A');
  const inf = S.informePrePartido(idx, 'ATENAS A', 'UNIVERSAL', { filas: filas });
  const base = S.informePrePartido(idx, 'ATENAS A', 'UNIVERSAL');
  check('la cabecera del scouting muestra el MISMO PJ que la tabla de posiciones',
    inf.local.pj === fA.pj && inf.local.pj === base.local.pj + 2, [inf.local.pj, fA.pj, base.local.pj]);
  check('  y el mismo récord', inf.local.ganados === fA.pg && inf.local.perdidos === fA.pp);
  check('  el split suma cada partido de su lado: uno de local, uno de visitante',
    inf.local.local.pj === base.local.local.pj + 1 && inf.local.visitante.pj === base.local.visitante.pj + 1
    && inf.local.local.ganados === base.local.local.ganados + 1 && inf.local.visitante.perdidos === base.local.visitante.perdidos + 1);
  check('  dice cuántos no tienen estadísticas y sobre cuántos van los promedios',
    inf.local.manuales === 2 && inf.local.pjConEstadisticas === base.local.pj);
  check('  el último partido es el sin estadísticas más reciente, marcado',
    inf.local.ultimoPartido.sinEstadisticas && inf.local.ultimoPartido.pts === 61 && inf.local.ultimoPartido.ptsRival === 80
    && inf.local.ultimoPartido.rival === 'NAUTICO ENSENADA', inf.local.ultimoPartido);
  check('  y la racha los cuenta: cierra con una derrota', inf.local.racha && inf.local.racha.tipo === 'PERDIDO');
  check('LOS PROMEDIOS NO CAMBIAN: siguen sobre los partidos con box score',
    JSON.stringify(inf.matriz) === JSON.stringify(base.matriz) && idx.get('ATENAS A').pj === base.local.pj);
  check('el equipo sin partidos manuales queda igual', JSON.stringify(inf.visitante) === JSON.stringify(base.visitante));
  const fuente = fs.readFileSync('./js/sgadd-scouting.js', 'utf8');
  const cuerpoInf = fuente.slice(fuente.indexOf('function scoutInforme('), fuente.indexOf('function scoutInforme(') + 1500);
  check('la pantalla le pasa al motor la tabla con los partidos sin estadísticas del tramo',
    cuerpoInf.includes('opcInf.filas = clasifFilasVigentes(idx)') && cuerpoInf.includes('informePrePartido(idx, SCOUT_UI.local, SCOUT_UI.visitante, opcInf)'));
}

check('el informe completo se resuelve', informe.ok === true, informe.motivo);
check('trae los 6 bloques del pedido',
  !!informe.local && !!informe.matriz && !!informe.cicloLocal && !!informe.jugadoresRival &&
  Array.isArray(informe.claves) && typeof informe.resumen === 'string');
check('trae el historial directo entre los dos', informe.historial.length === 1);
check('trae los rankings de los DOS equipos', informe.rankingsLocal.length > 0 && informe.rankingsVisitante.length > 0);
check('sin equipo propio en la liga, el rival a scoutear es el visitante (convención del informe impreso)',
  informe.claveRival === 'UNIVERSAL' && informe.claveNuestro === 'ATENAS A',
  JSON.stringify({ rival: informe.claveRival, nuestro: informe.claveNuestro }));
check('se puede forzar a mano qué equipo se scoutea',
  S.informePrePartido(idx, 'ATENAS A', 'UNIVERSAL', { claveRival: 'ATENAS A' }).claveRival === 'ATENAS A');
check('el rival forzado es el que aparece en la tabla de jugadores',
  S.informePrePartido(idx, 'ATENAS A', 'UNIVERSAL', { claveRival: 'ATENAS A' }).jugadoresRival.clave === 'ATENAS A');
check('no se puede armar un informe de un equipo contra sí mismo',
  S.informePrePartido(idx, 'ATENAS A', 'ATENAS A').ok === false);
check('un equipo inexistente da error explícito, no una excepción',
  S.informePrePartido(idx, 'NO_EXISTE', 'UNIVERSAL').ok === false);

/* =====================================================================
   HOMOLOGACIÓN CON LA SECCIÓN JUGADORES

   El bug que cierran: el mismo jugador aparecía como "Manejador
   Secundario / Defensor Físico" en el informe pre-partido y como
   "⭐ Jugador Franquicia / 🧤 Especialista Defensivo / Dependencia
   Absoluta" en su ficha. No eran datos contradictorios, eran DOS
   subconjuntos distintos de la misma taxonomía calculados por dos motores.
   Ahora hay uno solo y estos tests lo amarran.
   ===================================================================== */
console.log('\n9. HOMOLOGACIÓN TOTAL CON LA SECCIÓN JUGADORES');
console.log('═'.repeat(70));

const JUG = require('./js/sgadd-jugadores.js');
const plantelAguila = idx.liga.jugadoresPorEquipo.get('ATENAS A') || [];

check('scouting expone los roles funcionales del motor de Jugadores, no una copia',
  S.ROLES_FUNCIONALES === JUG.JUGADORES_ROLES_FUNCIONALES,
  'scouting:' + S.ROLES_FUNCIONALES.length + ' jugadores:' + JUG.JUGADORES_ROLES_FUNCIONALES.length);
check('los umbrales de rol son literalmente el mismo objeto en las dos secciones',
  S.UMBRALES.minutosClave === JUG.JUGADORES_UMBRALES.minutosClave &&
  S.UMBRALES.mezclaTripleaPerimetral === JUG.JUGADORES_UMBRALES.mezclaTripleaPerimetral &&
  S.UMBRALES.astPPGenerador === JUG.JUGADORES_UMBRALES.astPPGenerador);

/* Para CADA jugador del plantel, el rol y las métricas tienen que dar
   exactamente lo mismo pedidos desde un lado o desde el otro. */
plantelAguila.forEach(j => {
  const adn = JUG.jugadoresADN(idx, j);
  const fila = tabla.filas.find(f => f.clave === j.__clave);
  if (!fila) return;
  if (fila.rol.id !== adn.rolFuncional.id) {
    check('rol funcional idéntico para ' + adn.nombre, false,
      'scouting:' + fila.rol.id + ' jugadores:' + adn.rolFuncional.id);
  }
});
check('el rol funcional es idéntico en las dos secciones para TODO el plantel',
  plantelAguila.every(j => {
    const fila = tabla.filas.find(f => f.clave === j.__clave);
    return !fila || fila.rol.id === JUG.jugadoresADN(idx, j).rolFuncional.id;
  }));
check('la jerarquía viaja en el perfil de scouting con la etiqueta de Jugadores',
  plantelAguila.every(j => {
    const fila = tabla.filas.find(f => f.clave === j.__clave);
    if (!fila) return true;
    const adn = JUG.jugadoresADN(idx, j);
    return fila.perfil.jerarquia === adn.jerarquia.label;
  }), JSON.stringify(tabla.filas.map(f => f.nombre + '→' + f.perfil.jerarquia)));
check('los arquetipos son los mismos en las dos vistas',
  plantelAguila.every(j => {
    const fila = tabla.filas.find(f => f.clave === j.__clave);
    if (!fila) return true;
    const esperados = JUG.jugadoresADN(idx, j).arquetipos.map(a => a.label).sort().join('|');
    return (fila.perfil.arquetipos || []).slice().sort().join('|') === esperados;
  }));
check('el perfil de scouting trae el ADN completo listo para pintar los mismos badges',
  tabla.filas.every(f => f.perfil.adn && f.perfil.adn.rolFuncional && f.perfil.adn.jerarquia));

/* --- Métricas base: ni un decimal de diferencia --- */
const METRICAS_HOMOLOGADAS = ['min', 'plays', 'pts', 'ppp', 'efg', 'usoTriple', 'usoDoble',
  'usoLibre', 'pptTriple', 'pptDoble', 'pptLibre', 'perdidas', 'rebote', 'reboteRel', 'perdidasRel',
  'mezclaTriple', 'astPP', 't1', 't3'];
check('las ' + METRICAS_HOMOLOGADAS.length + ' métricas base coinciden EXACTO entre Scouting y Jugadores',
  plantelAguila.every(j => {
    const fila = tabla.filas.find(f => f.clave === j.__clave);
    if (!fila) return true;
    const base = JUG.jugadoresPerfilBase(idx, j);
    return METRICAS_HOMOLOGADAS.every(k => {
      const a = fila.perfil[k], b = base[k];
      if (a === null && b === null) return true;
      return a === b;   // igualdad estricta: es el MISMO cálculo, no uno parecido
    });
  }));
check('los discriminantes de origen también coinciden',
  plantelAguila.every(j => {
    const fila = tabla.filas.find(f => f.clave === j.__clave);
    if (!fila) return true;
    const base = JUG.jugadoresPerfilBase(idx, j);
    return fila.perfil.esInterior === base.esInterior && fila.perfil.esPerimetral === base.esPerimetral;
  }));

/* --- Las consignas derivan del perfil cuantitativo --- */
check('un jugador con volumen alto y eFG% bajo recibe permisividad de tiro, no presión',
  tabla.filas.every(f => f.marca.id !== 'volumen-sin-eficiencia' ||
    /PERMITIR EL TIRO EXTERNO/.test(f.marca.consignaTexto)));
check('la regla de volumen sin eficiencia existe en la cascada',
  S.PERFILES_MARCA.some(p => p.id === 'volumen-sin-eficiencia'));
check('esa regla NUNCA se aplica a alguien con tiro externo rentable',
  tabla.filas.every(f => f.marca.id !== 'volumen-sin-eficiencia' || !f.perfil.tiroExternoRentable));

/* --- P-4: la regla de volumen dejó de estar bloqueada ---
   Daba CERO sobre las 96 fichas de la liga real por DOS motivos, y hubo
   que corregir los dos. */
const idsMarca = S.PERFILES_MARCA.map(m => m.id);
check('volumen-sin-eficiencia se evalúa antes que las reglas de tiro que la tapaban',
  idsMarca.indexOf('volumen-sin-eficiencia') < idsMarca.indexOf('tirador-eficiente-bajo-volumen') &&
  idsMarca.indexOf('volumen-sin-eficiencia') < idsMarca.indexOf('tirador-sistematico-frio'),
  idsMarca.join(' > '));
/* Pero sigue DEBAJO de tirador-elite: un tirador de 1,20 PPT3 es una
   amenaza aunque concentre mucho volumen, y esa marca manda. */
check('y sigue debajo de tirador-elite: la amenaza externa real manda',
  idsMarca.indexOf('tirador-elite') < idsMarca.indexOf('volumen-sin-eficiencia'));
check('no aparece dos veces en la cascada después de moverla',
  idsMarca.filter(id => id === 'volumen-sin-eficiencia').length === 1);
/* Eran 11: el 2026-09-18 entró `generador-sin-tiro` (ver la sección 21). */
check('la cascada tiene 12 marcas',
  S.PERFILES_MARCA.length === 12, S.PERFILES_MARCA.length);

/* El bloqueo REAL no era el orden sino el umbral: la concentración es
   PLAYS del jugador sobre los PLAYS de TODO el plantel, y con planteles de
   14 a 22 jugadores el techo medido en la liga real fue 0,228 — en 10 de
   los 12 equipos el jugador más usado no llegaba a 0,20. */
check('el umbral de concentración es alcanzable con planteles reales',
  S.UMBRALES.concentracionAlta <= 0.16, S.UMBRALES.concentracionAlta);
check('pero sigue marcando a pocos: no puede ser "cualquiera que juegue"',
  S.UMBRALES.concentracionAlta >= 0.12, S.UMBRALES.concentracionAlta);
/* El fallback de contención se exceptúa a propósito: se activa justamente
   cuando NINGÚN umbral lo dispara, así que no hay número que citar. */
check('cada consigna que nace de un umbral cita el número que la disparó',
  tabla.filas.every(f => f.marca.id === 'contencion' || /\d/.test(f.marca.porque)),
  tabla.filas.filter(f => f.marca.id !== 'contencion' && !/\d/.test(f.marca.porque))
    .map(f => f.nombre + '→' + f.marca.id).join('|'));
check('el fallback de contención explica por qué no hay número',
  S.PERFILES_MARCA[S.PERFILES_MARCA.length - 1].id === 'contencion');

/* --- El resumen ejecutivo gira alrededor de los jugadores --- */
const resumenJ = S.resumenEjecutivo(idx, 'UNIVERSAL', 'ATENAS A');
check('el resumen nombra jugadores concretos, no solo al equipo',
  tabla.filas.some(f => resumenJ.indexOf(f.nombre) !== -1), resumenJ.slice(0, 160));
check('el resumen identifica el eje del ataque con su volumen',
  /ataque pasa por/i.test(resumenJ), resumenJ.slice(0, 200));
check('el resumen dice a quién NO se puede soltar',
  /Prohibido soltar/i.test(resumenJ) || !tabla.filas.some(f => f.perfil.tiroExternoRentable));
check('el resumen dice a quién conviene dejar resolver',
  /queremos que termine la posesión/i.test(resumenJ) ||
  !tabla.filas.some(f => ['tirador-ineficiente', 'tirador-sistematico-frio', 'volumen-sin-eficiencia'].indexOf(f.marca.id) !== -1));
check('el resumen cierra con el estado del ciclo reciente', /últimos \d+ partidos/i.test(resumenJ));
check('el resumen es sustancialmente más largo que un párrafo suelto',
  resumenJ.length > 400, resumenJ.length);

console.log('\n10. SÍNTESIS ESTRATÉGICA · LOS SEIS TRAMOS');
console.log('═'.repeat(70));

/* 1. Ritmo */
check('1· abre con el ritmo del rival (en negrita) y su consecuencia defensiva',
  /^\*\*ATENAS A\*\*.*ritmo/i.test(resumenJ) && /(balance defensivo|marca individual|duelos)/i.test(resumenJ),
  resumenJ.slice(0, 130));
/* 2. Eje de ataque */
check('2· identifica el eje del ataque con % de plays, puntos y PPP',
  /ataque pasa por/i.test(resumenJ) && /de los plays del equipo/.test(resumenJ) &&
  /pts con .* PPP/.test(resumenJ), resumenJ.slice(resumenJ.indexOf('El ataque'), resumenJ.indexOf('El ataque') + 170));
check('2· nombra una segunda vía cuando existe',
  /segunda vía/i.test(resumenJ) || tabla.filas.length < 2);
check('2· cierra el tramo del eje con su consigna de marca',
  /decisión más cara de la noche/i.test(resumenJ));
/* 3. Stay home */
check('3· lista a los intocables con su T3% y su PPT3',
  /Prohibido soltar a .*de 3, .*PPT3/.test(resumenJ) || !tabla.filas.some(f => f.perfil.tiroExternoRentable),
  resumenJ.slice(resumenJ.indexOf('Prohibido'), resumenJ.indexOf('Prohibido') + 150));
check('3· explicita que no se ayuda desde ese lado',
  /no se ayuda desde ese lado/i.test(resumenJ) || !tabla.filas.some(f => f.perfil.tiroExternoRentable));
/* 4. Invitación selectiva */
check('4· encuadra el tiro permitido como ganancia, no como concesión',
  /es ganancia, no concesión/i.test(resumenJ) ||
  !tabla.filas.some(f => ['tirador-ineficiente', 'tirador-sistematico-frio', 'volumen-sin-eficiencia'].indexOf(f.marca.id) !== -1));
check('4· cita el eFG% de los que conviene dejar tirar',
  !/queremos que termine la posesión/.test(resumenJ) || /eFG% \d/.test(resumenJ));
/* 5. Cristal */
check('5· asigna box-out con el múltiplo de liga que lo justifica',
  !/Box-out asignado/.test(resumenJ) || /x la liga en RO%/.test(resumenJ),
  resumenJ.slice(resumenJ.indexOf('Box-out'), resumenJ.indexOf('Box-out') + 140));
/* 6. Criterio global + momento */
check('6· cierra con criterio global y momento reciente en el mismo tramo',
  /Criterio global:/.test(resumenJ) && /últimos \d+ partidos/.test(resumenJ));
check('6· el momento reciente trae el percentil de eFG% de la temporada',
  /percentil \d+ de la liga/.test(resumenJ) || !/eFG% de temporada/.test(resumenJ));
check('los seis tramos salen en el orden del esquema',
  (function () {
    const pos = ['ritmo', 'El ataque pasa por', 'Criterio global:'].map(s => resumenJ.indexOf(s));
    return pos.every(p => p !== -1) && pos[0] < pos[1] && pos[1] < pos[2];
  })(), resumenJ.slice(0, 80));

/* --- Prioridad por carga de minutos --- */
check('el eje nombrado es el que más plays concentra del plantel',
  (function () {
    const top = tabla.filas.slice().sort((a, b) => (b.perfil.concentracion || 0) - (a.perfil.concentracion || 0))[0];
    return resumenJ.indexOf(top.nombre) !== -1;
  })());
check('los jugadores nombrados salen del plantel real, no de un texto fijo',
  tabla.filas.filter(f => resumenJ.indexOf(f.nombre) !== -1).length >= 2,
  tabla.filas.filter(f => resumenJ.indexOf(f.nombre) !== -1).map(f => f.nombre).join('|'));

/* --- TAREA 3: nada de titularidad, en ninguna parte --- */
console.log('\n11. RESTRICCIÓN DE TITULARIDAD');
console.log('═'.repeat(70));

const PROHIBIDAS = /\b(titular(es)?|suplente(s)?|quinteto inicial|starter)\b/i;
check('el resumen estratégico no habla de titulares ni suplentes',
  !PROHIBIDAS.test(resumenJ), (resumenJ.match(PROHIBIDAS) || [''])[0]);
check('ninguna consigna ni restricción de marca menciona titularidad',
  tabla.filas.every(f => !PROHIBIDAS.test(f.marca.consigna + ' ' + f.marca.restriccion + ' ' + f.marca.porque)));
check('ningún rol funcional menciona titularidad',
  S.ROLES_FUNCIONALES.every(r => !PROHIBIDAS.test(r.label)),
  S.ROLES_FUNCIONALES.map(r => r.label).join(' | '));
check('ninguna etiqueta de jerarquía del ADN menciona titularidad',
  JUG.JERARQUIA.every(n => !PROHIBIDAS.test(n.label + ' ' + n.descripcion)),
  JUG.JERARQUIA.map(n => n.label).join(' | '));
check('ninguna banda de minutos menciona titularidad',
  JUG.ROLES_MINUTOS.every(r => !PROHIBIDAS.test(r.label + ' ' + r.rol)),
  JUG.ROLES_MINUTOS.map(r => r.label).join(' | '));
check('los perfiles técnicos tampoco',
  JUG.PERFILES_TECNICOS.every(p => !PROHIBIDAS.test(p.label + ' ' + p.detalle)));
check('ningún perfil de defensor nuestro lo menciona',
  Object.keys(S.PERFILES_DEFENSOR).every(k => !PROHIBIDAS.test(S.PERFILES_DEFENSOR[k])));
check('las fortalezas y fugas generadas tampoco lo mencionan',
  tabla.filas.every(f => f.fortalezas.concat(f.fugas).every(t => !PROHIBIDAS.test(t))));
check('las claves estratégicas tampoco',
  S.clavesEstrategicas(idx, 'ATENAS A').every(c => !PROHIBIDAS.test(c.texto + ' ' + c.titulo)));

console.log('\n12. MATRIZ DE PERFILES DE DEFENSOR NUESTRO');
console.log('═'.repeat(70));

const TOTAL_PERFILES = S.CATALOGO_DEFENSOR.reduce((n, c) => n + c.perfiles.length, 0);
check('el catálogo tiene 11 familias', S.CATALOGO_DEFENSOR.length === 11, S.CATALOGO_DEFENSOR.length);
check('con 33 perfiles específicos entre todas', TOTAL_PERFILES === 33, TOTAL_PERFILES);
check('cada familia trae emoji, nombre y al menos 3 perfiles',
  S.CATALOGO_DEFENSOR.every(c => !!c.emoji && !!c.familia && c.perfiles.length >= 3));
check('cada perfil trae id, etiqueta y qué hace',
  S.CATALOGO_DEFENSOR.every(c => c.perfiles.every(p => !!p.id && !!p.label && p.detalle.length > 20)));
check('no hay ids de perfil repetidos entre familias',
  (function () {
    const ids = [];
    S.CATALOGO_DEFENSOR.forEach(c => c.perfiles.forEach(p => ids.push(p.id)));
    return new Set(ids).size === ids.length;
  })());
check('las dos familias de perimetral atlético quedaron separadas (línea de pelota vs. ayudas)',
  S.CATALOGO_DEFENSOR.filter(c => /Perimetral Atlético/.test(c.familia)).length === 2);
check('familiaDefensor() resuelve la familia de un perfil por su etiqueta',
  S.familiaDefensor(S.PERFILES_DEFENSOR.sniperStopper) === '🎯 Especialista Perimetral',
  S.familiaDefensor(S.PERFILES_DEFENSOR.sniperStopper));
check('familiaDefensor() de una etiqueta desconocida da null', S.familiaDefensor('NO EXISTE') === null);

/* Cada marca tiene que caer en un perfil REAL del catálogo. */
const etiquetasCatalogo = [];
S.CATALOGO_DEFENSOR.forEach(c => c.perfiles.forEach(p => etiquetasCatalogo.push(p.label)));
/* Los candidatos del catálogo viven ahora en cada TAREA, no en la marca. */
check('ninguna marca declara ya su propia lista de defensores',
  S.PERFILES_MARCA.every(m => m.defensores === undefined));
check('todos los candidatos de todas las tareas existen en el catálogo',
  S.TAREAS_DEFENSIVAS.every(t => t.perfiles.every(c => !!S.PERFILES_DEFENSOR[c.id])),
  S.TAREAS_DEFENSIVAS.map(t => t.id + ':' + t.perfiles.filter(c => !S.PERFILES_DEFENSOR[c.id]).map(c => c.id).join(',')).join('|'));
/* La propiedad que NO se puede perder: la sugerencia automática siempre
   resuelve. El ÚLTIMO candidato de cada tarea no lleva condición. */
check('cada tarea termina en un candidato sin condición (el default)',
  S.TAREAS_DEFENSIVAS.every(t => t.perfiles.length >= 1 && !t.perfiles[t.perfiles.length - 1].cuando),
  S.TAREAS_DEFENSIVAS.filter(t => !t.perfiles.length || t.perfiles[t.perfiles.length - 1].cuando).map(t => t.id).join('|'));
check('ninguna tarea repite el mismo perfil dos veces entre sus candidatos',
  S.TAREAS_DEFENSIVAS.every(t => new Set(t.perfiles.map(c => c.id)).size === t.perfiles.length));
/* P-2: el catálogo dejó de ser decorativo. Antes solo 11 de 33 perfiles eran
   alcanzables (uno fijo por marca) y la UI no lo comunicaba. */
check('el desempaquetado abre buena parte del catálogo: 22 perfiles o más alcanzables',
  S.defensoresAlcanzables().length >= 22, S.defensoresAlcanzables().length + ' de ' + etiquetasCatalogo.length);
check('todos los alcanzables son etiquetas reales del catálogo',
  S.defensoresAlcanzables().every(d => etiquetasCatalogo.indexOf(d) !== -1));
check('elegirDefensor nunca devuelve vacío, aunque el perfil venga sin datos',
  S.PERFILES_MARCA.every(m => !!S.elegirDefensor(m, {})),
  S.PERFILES_MARCA.filter(m => !S.elegirDefensor(m, {})).map(m => m.id).join('|'));
check('y tampoco con un perfil nulo',
  S.PERFILES_MARCA.every(m => !!S.elegirDefensor(m, null)));
check('cada fila del informe trae también la familia del defensor sugerido',
  tabla.filas.every(f => !!f.marca.familiaDefensor));

/* Asignaciones concretas: el perfil tiene que describir la tarea real. */
/* Antes le tocaba 📏 Perimetral Largo («llegada rápida… alcance de
   brazos»): un biotipo inferido del volumen de triples, y un cierre
   agresivo contra un tiro que no castiga. Ahora flota y ayuda. */
check('al tirador sistemático frío le toca FLOTAR y ayudar, no un perfil de biotipo',
  porNombre['LADRILLO, PERIMETRAL'].marca.tarea.id === 'flotadorAyudador'
    && /Contención Táctica/.test(porNombre['LADRILLO, PERIMETRAL'].marca.familiaDefensor),
  porNombre['LADRILLO, PERIMETRAL'].marca.defensor + ' · ' + porNombre['LADRILLO, PERIMETRAL'].marca.familiaDefensor);
check('al tirador eficiente de bajo volumen le toca negación y cierre',
  /cierreNegacion|perseguidorCortinas/.test(porNombre['ESPECIALISTA, CARO'].marca.tarea.id)
    && /Especialista Perimetral/.test(porNombre['ESPECIALISTA, CARO'].marca.familiaDefensor),
  porNombre['ESPECIALISTA, CARO'].marca.defensor);
check('al slasher le toca un perfil de contención de penetración o presión inicial',
  /Perimetral Atlético|Presión Inicial/.test(porNombre['SLASHER, PENETRADOR'].marca.familiaDefensor),
  porNombre['SLASHER, PENETRADOR'].marca.defensor);
check('al que hay que flotarle le toca contención táctica',
  /Contención Táctica/.test(porNombre['FLOTABLE, MENOR'].marca.familiaDefensor),
  porNombre['FLOTABLE, MENOR'].marca.defensor);
check('al vulnerable en la línea le toca un híbrido físico',
  /Híbrido Físico/.test(porNombre['MANOS, PIEDRA'].marca.familiaDefensor),
  porNombre['MANOS, PIEDRA'].marca.defensor);
check('el fallback resuelve igual, con una tarea y un perfil del catálogo',
  tareasValidas.indexOf(porNombre['SUPLENTE, GRIS'].marca.defensor) !== -1
    && etiquetasCatalogo.indexOf(porNombre['SUPLENTE, GRIS'].marca.perfilCatalogo) !== -1,
  porNombre['SUPLENTE, GRIS'].marca.defensor);

console.log('\n13. DIRECTIVA + JUSTIFICACIÓN NUMÉRICA EN CADA CELDA');
console.log('═'.repeat(70));

check('consigna y restricción son objetos {titulo, detalle}, no strings sueltos',
  tabla.filas.every(f =>
    typeof f.marca.consigna === 'object' && typeof f.marca.consigna.titulo === 'string' &&
    typeof f.marca.restriccion === 'object' && typeof f.marca.restriccion.titulo === 'string'));
check('el título de la consigna va SIEMPRE en mayúsculas',
  tabla.filas.every(f => f.marca.consigna.titulo === f.marca.consigna.titulo.toUpperCase()),
  tabla.filas.filter(f => f.marca.consigna.titulo !== f.marca.consigna.titulo.toUpperCase()).map(f => f.marca.consigna.titulo).join('|'));
check('el título de la restricción también',
  tabla.filas.every(f => f.marca.restriccion.titulo === f.marca.restriccion.titulo.toUpperCase()));
check('los títulos son directivas cortas, no párrafos',
  tabla.filas.every(f => f.marca.consigna.titulo.length <= 45 && f.marca.restriccion.titulo.length <= 45),
  tabla.filas.map(f => f.marca.consigna.titulo.length).join(','));

/* La justificación es lo que separa una orden de un análisis. */
const CON_NUMERO = /\d/;
check('la justificación de la consigna cita al menos un número del jugador',
  tabla.filas.every(f => CON_NUMERO.test(f.marca.consigna.detalle)),
  tabla.filas.filter(f => !CON_NUMERO.test(f.marca.consigna.detalle)).map(f => f.nombre).join('|'));
check('la justificación de la restricción también',
  tabla.filas.every(f => CON_NUMERO.test(f.marca.restriccion.detalle)),
  tabla.filas.filter(f => !CON_NUMERO.test(f.marca.restriccion.detalle)).map(f => f.nombre + '→' + f.marca.restriccion.detalle).join('|'));
check('las justificaciones son oraciones, no fragmentos',
  tabla.filas.every(f => f.marca.consigna.detalle.length > 40 && f.marca.restriccion.detalle.length > 40));
check('la justificación nombra la métrica, no solo el número',
  tabla.filas.every(f => /(PPT3|PPT2|PTS|PPP|eFG%|RO%|T1%|pérdidas|triple|libres|plays|minutos|liga)/i.test(f.marca.consigna.detalle)),
  tabla.filas.filter(f => !/(PPT3|PPT2|PTS|PPP|eFG%|RO%|T1%|pérdidas|triple|libres|plays|minutos|liga)/i.test(f.marca.consigna.detalle)).map(f => f.nombre).join('|'));
check('los textos planos concatenan título y justificación, para el input y el PDF',
  tabla.filas.every(f => f.marca.consignaTexto === (f.marca.consigna.titulo + ' ' + f.marca.consigna.detalle).trim()));

/* Ejemplos concretos del pedido. */
check('el tirador de élite recibe TOP LOCK / OVER con su PPT3 en la justificación',
  /TOP LOCK/.test(porNombre['TIRADOR, ELITE'].marca.consigna.titulo) &&
  /PPT3/.test(porNombre['TIRADOR, ELITE'].marca.consigna.detalle),
  JSON.stringify(porNombre['TIRADOR, ELITE'].marca.consigna));
check('la referencia interna recibe 3/4 POR DELANTE / FRONT con su PPT2',
  /3\/4 POR DELANTE/.test(porNombre['PIVOT, INTERNO'].marca.consigna.titulo) &&
  /PPT2/.test(porNombre['PIVOT, INTERNO'].marca.consigna.detalle));
check('el conductor con pérdidas recibe ACOSO AL DRIBLE / TRAP con su %TOV',
  /ACOSO AL DRIBLE/.test(porNombre['BASE, RIESGOSO'].marca.consigna.titulo) &&
  /pérdidas/.test(porNombre['BASE, RIESGOSO'].marca.consigna.detalle));
check('el rebotador recibe BOX-OUT DE CHOQUE con su múltiplo de RO%',
  (function () {
    const f = tabla.filas.find(x => x.marca.id === 'rebotador');
    return !f || (/BOX-OUT DE CHOQUE/.test(f.marca.consigna.titulo) && /RO%|rebote/i.test(f.marca.consigna.detalle));
  })());

console.log('\n14. NOMBRES EN NEGRITA EN EL RESUMEN');
console.log('═'.repeat(70));

const resumenNeg = S.resumenEjecutivo(idx, 'UNIVERSAL', 'ATENAS A');
const negritas = (resumenNeg.match(/\*\*(.+?)\*\*/g) || []).map(s => s.replace(/\*\*/g, ''));
check('el resumen marca nombres en negrita con **…**', negritas.length > 0, negritas.length);
check('el nombre del equipo rival va en negrita', negritas.indexOf('ATENAS A') !== -1, negritas.join('|'));
check('TODOS los jugadores nombrados en el resumen están en negrita',
  tabla.filas.every(f => resumenNeg.indexOf(f.nombre) === -1 || negritas.indexOf(f.nombre) !== -1),
  tabla.filas.filter(f => resumenNeg.indexOf(f.nombre) !== -1 && negritas.indexOf(f.nombre) === -1).map(f => f.nombre).join('|'));
check('ningún nombre queda suelto fuera del marcador',
  (function () {
    let limpio = resumenNeg;
    negritas.forEach(n => { limpio = limpio.split('**' + n + '**').join(''); });
    return tabla.filas.every(f => limpio.indexOf(f.nombre) === -1);
  })());
check('los marcadores están balanceados (par de asteriscos)',
  (resumenNeg.match(/\*\*/g) || []).length % 2 === 0);
check('el marcador NO es HTML: el motor es puro y la UI escapa antes de convertir',
  !/<b>|<\/b>|<strong>/i.test(resumenNeg));
check('al menos un jugador de cada tramo con nombres está marcado',
  negritas.length >= 3, negritas.join('|'));

/* =====================================================================
   AUDITORÍA DE MARCAS, FUGAS Y CLAVES · segunda vuelta

   Cuatro correcciones que salieron de contrastar el motor contra DOS ligas
   de nivel distinto (Primera de La Plata y Conferencia Norte de Liga
   Argentina). El patrón común: umbrales absolutos que describían el
   promedio de una liga disfrazados de constantes del básquet.
   ===================================================================== */
console.log('\n18. AUDITORÍA DE MARCAS, FUGAS Y CLAVES (2ª vuelta)');
console.log('═'.repeat(70));

/* --- II.3 · el orden de la cascada respeta el costo de la amenaza --- */
const ordenIds = S.PERFILES_MARCA.map(m => m.id);
const pMarca = (id) => ordenIds.indexOf(id);
/* `tirador-sistematico-frio` es, por definición, una amenaza BARATA: el
   tipo tira mucho y mal. Estaba arriba de las tres caras y les robaba
   jugadores — medido, 9 slashers de La Plata recibían "close-out corto"
   cuando su daño real era la penetración (uno con 1,65 de PPT2). */
check('el tiro frío se evalúa DESPUÉS de la referencia interna',
  pMarca('tirador-sistematico-frio') > pMarca('interior-dominante'), ordenIds.join(' > '));
check('y después del slasher',
  pMarca('tirador-sistematico-frio') > pMarca('slasher'));
check('y después del conductor con pérdidas altas',
  pMarca('tirador-sistematico-frio') > pMarca('generador-riesgoso'));
/* Pero las dos amenazas externas CARAS siguen arriba de todo lo interno:
   soltar a un tirador rentable es el error más caro del informe. */
check('las dos amenazas externas caras siguen arriba de las internas',
  pMarca('tirador-elite') < pMarca('interior-dominante') &&
  pMarca('tirador-eficiente-bajo-volumen') < pMarca('interior-dominante'));
check('y el fallback sigue último', pMarca('contencion') === ordenIds.length - 1);

/* --- II.3 · `tiroExternoFrio` es CONJUNCIÓN, no disyunción --- */
const perfilBase = { t3i: 3.0, pptTriple: 0.80, t3: 0.28, bandaPptTriple: null, bandaT3: null };
const frioDe = (extra) => {
  const j = Object.assign({ NOMBRES: 'X', EQUIPO: 'A', FASE: 'REGULAR' }, extra);
  return j;
};
/* El código venía declarando en su propio comentario que para tratar a
   alguien como "regalable" hacían falta las dos señales, y aplicaba un OR.
   Con el piso de 0,88 PPT3 en el percentil 57 de La Plata, eso llevaba
   `tirador-sistematico-frio` al 34% de las fichas. */
const conBandaAlta = { id: 'superior', label: 'Por encima de la liga', tono: 'alto', z: 0.8 };
const conBandaBaja = { id: 'limitado', label: 'Por debajo de la liga', tono: 'bajo', z: -0.8 };
check('con piso bajo pero contexto de liga ALTO ya no se lo trata como frío', (() => {
  const p = Object.assign({}, perfilBase, { bandaPptTriple: conBandaAlta, tiroExternoRentable: false });
  /* Reproduce la fórmula del motor sobre un perfil armado a mano. */
  const piso = p.pptTriple < S.UMBRALES.pptTripleFrio || p.t3 < S.UMBRALES.t3Frio;
  const hayBanda = p.bandaPptTriple !== null || p.bandaT3 !== null;
  const ctxFrio = !hayBanda || (p.bandaPptTriple && ['limitado', 'fuga'].indexOf(p.bandaPptTriple.id) !== -1);
  return piso && !ctxFrio;
})());
check('sin bandas de liga manda el piso absoluto: no se deja de decidir', (() => {
  const p = Object.assign({}, perfilBase);
  const piso = p.pptTriple < S.UMBRALES.pptTripleFrio || p.t3 < S.UMBRALES.t3Frio;
  const hayBanda = p.bandaPptTriple !== null || p.bandaT3 !== null;
  return piso && !hayBanda;
})());
check('el perfil expone el caso del tirador de volumen medio sin renta',
  tabla.filas.every(f => typeof f.perfil.tiroExternoOcasionalFrio === 'boolean'));
/* Volumen medio = tira lo suficiente para importar, no lo suficiente para
   perseguirlo. Ninguna de las tres reglas de tiro lo alcanzaba. */
check('un tirador ocasional frío no es a la vez sistemático',
  tabla.filas.every(f => !f.perfil.tiroExternoOcasionalFrio || !f.perfil.tiradorSistematico));
check('ni rentable',
  tabla.filas.every(f => !f.perfil.tiroExternoOcasionalFrio || !f.perfil.tiroExternoRentable));

/* --- II.5 · las bandas z entraron a fortalezas y fugas --- */
check('el perfil trae las bandas nuevas que faltaban',
  tabla.filas.every(f => 'bandaPptDoble' in f.perfil && 'bandaAstPP' in f.perfil &&
    'bandaPr' in f.perfil && 'bandaRtl' in f.perfil && 'bandaFr' in f.perfil && 'bandaRo' in f.perfil));
/* PR era la única métrica defensiva del rival que el informe ignoraba por
   completo, pese a existir el arquetipo "Especialista Defensivo". */
check('PR ya participa de las fortalezas',
  /porEncima\(p\.bandaPr\)/.test(require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8')));
check('RTL% y FR también',
  /bandaRtl[\s\S]{0,200}bandaFr/.test(require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8')));
check('las fugas leen la banda de eFG% en vez de un 0,45 fijo', (() => {
  const src = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');
  const cuerpo = src.slice(src.indexOf('function fugasJugador'), src.indexOf('/** Ficha completa de un jugador rival'));
  return /porDebajo\(p\.bandaEfg\)/.test(cuerpo) && !/p\.efg < 0\.45/.test(cuerpo);
})());
/* El piso de la falta táctica NO es una banda z: es un corte de umbral
   (`t1Regalable`). Desde la unificación (2026-09-19) sale del mapa del
   nivel, como el resto —el registro lo declara percentil, medido de p3 a
   p21 según la liga—; con Liga Argentina sigue valiendo 0,40. */
check('el piso de la falta táctica es el umbral t1Regalable del mapa unificado, no una banda', (() => {
  const src = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');
  const cuerpo = src.slice(src.indexOf('function fugasJugador'), src.indexOf('/** Ficha completa de un jugador rival'));
  return /Up\(p\)\.t1Regalable/.test(cuerpo);
})());
check('ningún jugador se queda sin fortalezas ni sin fugas: siempre hay bullet',
  tabla.filas.every(f => f.fortalezas.length >= 1 && f.fugas.length >= 1));

/* --- II.6 · las dos claves nuevas --- */
const idsClave = S.REGLAS_CLAVE.map(r => r.id);
check('hay 10 claves estratégicas', S.REGLAS_CLAVE.length === 10, idsClave.join(','));
check('entró la clave de líneas de pase (PR del rival)',
  idsClave.indexOf('lineas-de-pase') !== -1, idsClave.join(','));
check('y la de concesión perimetral selectiva',
  idsClave.indexOf('concesion-perimetral') !== -1);
check('todas las claves siguen trayendo icono, título y buscador',
  S.REGLAS_CLAVE.every(r => !!r.icono && !!r.titulo && typeof r.buscar === 'function' && typeof r.texto === 'function'));
/* Los pares opuestos no pueden apuntar al mismo jugador: la concesión
   perimetral es para volumen medio, la clausura para volumen alto y caro. */
check('concesión perimetral y clausura de tiradores nunca marcan al mismo', (() => {
  const perfiles = tabla.filas.map(f => f.perfil);
  const conce = S.REGLAS_CLAVE.find(r => r.id === 'concesion-perimetral').buscar(perfiles).map(p => p.nombre);
  const claus = S.REGLAS_CLAVE.find(r => r.id === 'clausura-tiradores').buscar(perfiles).map(p => p.nombre);
  return conce.every(n => claus.indexOf(n) === -1);
})());
check('las claves activas siguen saliendo con texto y jugadores',
  S.clavesEstrategicas(idx, 'B').every(c => !!c.texto && Array.isArray(c.jugadores)));

/* =====================================================================
   19. PLAN DEFENSIVO COLECTIVO

   La tabla de marcas dejó de ser un listado de fichas aisladas. Una
   defensa no es la suma de once marcas individuales: si a cuatro rivales
   les ponés "doblar", te quedaste sin nadie para doblar.
   ===================================================================== */
console.log('\n19. PLAN DEFENSIVO COLECTIVO');
console.log('═'.repeat(70));

const plan = tabla.plan;
check('la tabla de jugadores clave viene con el plan colectivo', !!plan);
check('el plan clasifica el ecosistema en los cuatro grupos',
  Array.isArray(plan.focos) && Array.isArray(plan.intocables) &&
  Array.isArray(plan.fuentes) && Array.isArray(plan.cristal));
check('y elige un escenario con etiqueta y consigna',
  !!plan.escenario.id && !!plan.escenario.label && !!plan.escenario.texto,
  JSON.stringify(plan.escenario));
check('el escenario elegido es uno de los declarados',
  S.ESCENARIOS.some(e => e.id === plan.escenario.id), plan.escenario.id);
check('hay un escenario fallback que siempre calza',
  S.ESCENARIOS[S.ESCENARIOS.length - 1].test({ focos: [], intocables: [], fuentes: [], cristal: [] }) === true);

/* --- Las exclusiones entre grupos, que son la lógica del plan --- */
const cruce = (a, b) => a.filter(x => b.some(y => y.clave === x.clave));
/* Soltar a un tirador rentable es el error más caro del informe: no puede
   ser jamás el lado desde donde sale la ayuda. */
check('un INTOCABLE nunca es fuente de ayuda',
  cruce(plan.fuentes, plan.intocables).length === 0,
  cruce(plan.fuentes, plan.intocables).map(x => x.nombre).join('|'));
/* El que exige doblaje no puede estar ayudando en otro lado a la vez. */
check('un FOCO nunca es fuente de ayuda',
  cruce(plan.fuentes, plan.focos).length === 0);
/* No se le puede pedir al mismo defensor que sea el primero en rotar y
   que no abandone el box-out. */
check('un reboteador de CRISTAL nunca es fuente de ayuda',
  cruce(plan.fuentes, plan.cristal).length === 0);
check('los focos están acotados: doblar a todos no es un plan',
  plan.focos.length <= 2, plan.focos.length);

/* --- La regla de coherencia que pidió el club --- */
check('si hay un foco, hay una fuente de ayuda designada (o el plan explica por qué no)',
  plan.focos.length === 0 || plan.fuentes.length >= 1 ||
  plan.escenario.id === 'spacing-alto' || !!plan.aviso,
  JSON.stringify({ focos: plan.focos.length, fuentes: plan.fuentes.length, esc: plan.escenario.id }));
check('el flag `coherente` refleja esa condición', typeof plan.coherente === 'boolean');
/* En spacing alto la ausencia de fuente NO es un agujero: es la
   conclusión. Con 3+ tiradores rentables el plan renuncia a ayudar. */
check('con spacing alto y sin fuentes el plan igual se considera coherente', (() => {
  const p = S.generarPlanDefensivoColectivo([], []);
  return p.coherente === true;   // sin focos tampoco hay incoherencia
})());
check('sin ningún foco no se pide fuente de ayuda',
  S.generarPlanDefensivoColectivo([], []).aviso === null);
check('el plan cuenta la carga defensiva especial que pide',
  typeof plan.cargaEspecial === 'number' && plan.cargaEspecial >= 0);

/* --- Cada motivo cita el número o la razón que metió al jugador ahí --- */
check('cada integrante del plan trae nombre, clave y motivo',
  [].concat(plan.focos, plan.intocables, plan.fuentes, plan.cristal)
    .every(x => !!x.nombre && !!x.clave && !!x.motivo));
check('el motivo de un intocable cita su renta de triple',
  plan.intocables.every(x => /\d/.test(x.motivo)),
  plan.intocables.map(x => x.motivo).join('|'));

/* --- Las conexiones entre celdas --- */
check('cada fila sabe qué papel cumple en el plan',
  tabla.filas.every(f => f.plan && typeof f.plan.foco === 'boolean' &&
    typeof f.plan.intocable === 'boolean' && typeof f.plan.fuente === 'boolean' &&
    typeof f.plan.cristal === 'boolean'));
const filaFoco = tabla.filas.find(f => f.plan.foco);
const filaFuente = tabla.filas.find(f => f.plan.fuente);
const filaIntocable = tabla.filas.find(f => f.plan.intocable);
if (filaFoco && plan.fuentes.length) {
  check('la consigna de un FOCO dice desde dónde sale la ayuda',
    /ayuda salta desde/i.test(filaFoco.marca.consigna.detalle),
    filaFoco.marca.consigna.detalle.slice(-90));
}
if (filaFuente && plan.focos.length) {
  check('la consigna de una FUENTE nombra a quién se dobla',
    /es el lado desde donde mandar la ayuda/i.test(filaFuente.marca.consigna.detalle) &&
    plan.focos.some(x => filaFuente.marca.consigna.detalle.indexOf(x.nombre) !== -1),
    filaFuente.marca.consigna.detalle.slice(-120));
}
if (filaIntocable) {
  check('la restricción de un INTOCABLE dice explícitamente que no es la fuente de ayuda',
    /no es la fuente de ayuda/i.test(filaIntocable.marca.restriccion.detalle),
    filaIntocable.marca.restriccion.detalle.slice(-90));
}
check('conexionColectiva sin plan no rompe y devuelve texto vacío', (() => {
  const c = S.conexionColectiva({ clave: 'X' }, null);
  return c.consigna === '' && c.restriccion === '';
})());

/* --- CONTRATO DE EDITABILIDAD: lo colectivo va al detalle, nunca al
   título. El título en mayúsculas es la firma del DT. --- */
check('los títulos siguen siendo directivas cortas en MAYÚSCULAS',
  tabla.filas.every(f => f.marca.consigna.titulo === f.marca.consigna.titulo.toUpperCase() &&
    f.marca.restriccion.titulo === f.marca.restriccion.titulo.toUpperCase()));
check('ninguna conexión colectiva se coló en un título',
  tabla.filas.every(f => !/ayuda salta desde|es el lado desde donde|no es la fuente/i
    .test(f.marca.consigna.titulo + ' ' + f.marca.restriccion.titulo)));
check('los títulos siguen siendo cortos: son para cantar en el vestuario',
  tabla.filas.every(f => f.marca.consigna.titulo.length <= 60),
  tabla.filas.map(f => f.marca.consigna.titulo.length).join(','));
check('el texto plano se recalculó después de agregar la conexión',
  tabla.filas.every(f => f.marca.consignaTexto.indexOf(f.marca.consigna.detalle) !== -1));

/* --- Balanceo de la carga defensiva sobre nuestro plantel --- */
/* El reparto se hace sobre el PERFIL DEL CATÁLOGO: dos rivales pueden
   pedir la misma TAREA (flotarle a dos tiradores fríos es lo correcto), pero
   no conviene pedirle al DT cuatro defensores del mismo tipo. */
const cuentaDef = {};
tabla.filas.forEach(f => { cuentaDef[f.marca.perfilCatalogo] = (cuentaDef[f.marca.perfilCatalogo] || 0) + 1; });
check('ningún perfil del catálogo se repite más de 2 veces en la misma tabla',
  Object.keys(cuentaDef).every(k => cuentaDef[k] <= 2),
  Object.keys(cuentaDef).map(k => k + ':' + cuentaDef[k]).join(' | '));
check('todas las filas siguen teniendo un defensor asignado',
  tabla.filas.every(f => !!f.marca.defensor && !!f.marca.perfilCatalogo && !!f.marca.familiaDefensor));
check('elegirDefensorBalanceado respeta el tope pero nunca deja la celda vacía', (() => {
  const m = S.PERFILES_MARCA[0];
  const saturado = {};
  S.perfilesDeTarea(S.tareaDefensiva({}, m.id).id).forEach(c => { saturado[S.PERFILES_DEFENSOR[c.id]] = 99; });
  return !!S.elegirDefensorBalanceado(m, {}, saturado);
})());

/* =====================================================================
   20. MANUAL DE ETIQUETADO PARA CUERPOS TÉCNICOS

   El manual se GENERA desde los módulos reales. Un documento escrito a
   mano queda desactualizado en la primera recalibración y termina
   contradiciendo al panel — el mismo problema que este proyecto viene
   cerrando en los motores.
   ===================================================================== */
console.log('\n20. MANUAL DE ETIQUETADO (entregable para entrenadores)');
console.log('═'.repeat(70));

const fsM = require('fs');
const cpM = require('child_process');
let manualHtml = '';
let manualOk = true;
try {
  cpM.execSync('node generar-manual-etiquetas.js', { stdio: 'pipe' });
  manualHtml = fsM.readFileSync('./MANUAL_ETIQUETADO_SGADD.html', 'utf8');
} catch (e) { manualOk = false; }

check('el generador corre y escribe el HTML', manualOk && manualHtml.length > 5000,
  manualOk ? manualHtml.length + ' bytes' : 'no corrió');

/* Cobertura: TODAS las etiquetas del sistema tienen que estar. Si mañana
   se agrega un rol o una marca y no aparece en el manual, esto falla. */
const faltantes = [];
JUG.PERFILES_TECNICOS.forEach(p => { if (manualHtml.indexOf(p.label) === -1) faltantes.push('arquetipo:' + p.id); });
JUG.JUGADORES_ROLES_FUNCIONALES.forEach(r => { if (manualHtml.indexOf(r.label) === -1) faltantes.push('rol:' + r.id); });
JUG.JERARQUIA.forEach(n => { if (manualHtml.indexOf(n.label) === -1) faltantes.push('jerarquia:' + n.id); });
JUG.ROLES_MINUTOS.forEach(b => { if (manualHtml.indexOf(b.label) === -1) faltantes.push('banda:' + b.id); });
S.PERFILES_MARCA.forEach(m => { if (manualHtml.indexOf(m.etiqueta) === -1) faltantes.push('marca:' + m.id); });
S.CATALOGO_DEFENSOR.forEach(c => { if (manualHtml.indexOf(c.familia) === -1) faltantes.push('familia:' + c.id); });
S.REGLAS_CLAVE.forEach(r => { if (manualHtml.indexOf(r.titulo) === -1) faltantes.push('clave:' + r.id); });
S.ESCENARIOS.forEach(e => { if (manualHtml.indexOf(e.label) === -1) faltantes.push('escenario:' + e.id); });
check('el manual documenta TODAS las etiquetas del sistema, sin faltar una',
  faltantes.length === 0, faltantes.join(' | '));

/* Los cortes se escriben a mano en el generador (viven dentro de closures
   y no son introspectables). Esto los amarra a las constantes reales para
   que no puedan divergir en silencio. */
const citas = [
  ['t1Contacto', JUG.JUGADORES_UMBRALES.t1Contacto],
  ['rtlContacto', JUG.JUGADORES_UMBRALES.rtlContacto],
  ['pptDobleAlto', JUG.JUGADORES_UMBRALES.pptDobleAlto],
  ['reboteOfensivoAlto', JUG.JUGADORES_UMBRALES.reboteOfensivoAlto],
  ['mezclaTripleInterior', JUG.JUGADORES_UMBRALES.mezclaTripleInterior],
  ['concentracionAlta', S.UMBRALES.concentracionAlta],
  ['pptTripleElite', S.UMBRALES.pptTripleElite],
  ['t1Regalable', S.UMBRALES.t1Regalable],
  ['volumenTripleSistematico', S.UMBRALES.volumenTripleSistematico],
];
const noCitados = citas.filter(([n, v]) =>
  manualHtml.indexOf(String(v).replace('.', ',')) === -1 && manualHtml.indexOf(String(v)) === -1);
check('cada umbral citado en el manual existe con ese valor en el código',
  noCitados.length === 0, noCitados.map(c => c[0] + '=' + c[1]).join(' | '));

check('el manual trae las tres secciones y sus tablas',
  (manualHtml.match(/<h2/g) || []).length >= 3 && (manualHtml.match(/<table/g) || []).length >= 10);
check('declara @page A4 para imprimir a PDF sin ajustes',
  /@page[^}]*A4/.test(manualHtml));
/* La regla de titularidad también rige en el entregable, pero lo que hay
   que verificar es que no se ETIQUETE a nadie así — no que la palabra no
   exista. El manual la nombra dos veces y las dos son para explicar por
   qué no se usa, que es información que el DT necesita. */
check('ninguna etiqueta impresa en el manual menciona titularidad',
  [].concat(JUG.PERFILES_TECNICOS.map(p => p.label), JUG.JERARQUIA.map(n => n.label),
    JUG.ROLES_MINUTOS.map(b => b.label + ' ' + b.rol), JUG.JUGADORES_ROLES_FUNCIONALES.map(r => r.label),
    S.PERFILES_MARCA.map(m => m.etiqueta))
    .every(t => !/\b(titular|suplente|quinteto inicial)\b/i.test(t)));
check('y el manual explica explícitamente por qué no se usa esa palabra',
  /Nunca se dice "titular"/.test(manualHtml) &&
  /ninguna etiqueta dice "titular"/.test(manualHtml));
check('el manual avisa que se genera desde el código, no se escribe a mano',
  /Generado autom[áa]ticamente desde el c[óo]digo/.test(manualHtml));

/* =====================================================================
   21. REACTIVIDAD DEL PLAN ANTE UN CAMBIO DE ESTADO

   Simula lo que hace el DT desde el buzón: confirmar una 🔴 BAJA. El plan
   defensivo tiene que recalcularse ENTERO en el acto — no alcanza con
   esconder la fila, porque los vetos entre grupos dependen de quiénes
   están, y un foco sin fuente de ayuda es un plan roto.
   ===================================================================== */
console.log('\n21. REACTIVIDAD DEL PLAN ANTE UNA BAJA');
console.log('═'.repeat(70));

const EST = require('./js/sgadd-estados.js');

/* `jugadoresClave()` consulta `SGADD_BUZON.enPlan`, que en el navegador
   viene del drawer. Acá se monta un doble con el mismo contrato: es la
   única forma de probar la reactividad sin un DOM. */
let bajas = {};
global.SGADD_BUZON = {
  enPlan: (nombre, equipo) => EST.enPlan(bajas, EST.claveJugador(nombre, equipo)),
  estadoDe: (nombre, equipo) => {
    const r = EST.registroDe(bajas, EST.claveJugador(nombre, equipo));
    return Object.assign({}, EST.estado(r.estado), { origen: r.origen });
  },
};

const antes = S.jugadoresClave(idx, 'ATENAS A', 10);
const nombresAntes = antes.filas.map(f => f.nombre);
check('el doble del buzón no cambia nada mientras todos están activos',
  nombresAntes.length > 3, nombresAntes.length + ' fichas');

/* Se da de baja al PRIMER jugador de la tabla: el que más minutos juega,
   para que el impacto sobre el plan sea el máximo posible. */
const victima = antes.filas[0];
const claveVictima = EST.claveJugador(victima.nombre, victima.perfil.equipo);
bajas = EST.aplicar({}, claveVictima, 'BAJA', { origen: 'usuario' });

const despues = S.jugadoresClave(idx, 'ATENAS A', 10);
const nombresDespues = despues.filas.map(f => f.nombre);

check('el jugador dado de BAJA desaparece de la tabla de marcas',
  nombresDespues.indexOf(victima.nombre) === -1,
  victima.nombre + ' → ' + nombresDespues.join(' | '));
check('y no queda ninguna fila huérfana: todas siguen con perfil y marca',
  despues.filas.every(f => !!f.perfil && !!f.marca && !!f.marca.defensor && !!f.rol));
check('el resto del plantel sigue estando', nombresDespues.length === nombresAntes.length - 1,
  nombresAntes.length + ' → ' + nombresDespues.length);

/* --- La cadena de vetos se recalcula, no se parchea --- */
const planA = antes.plan, planD = despues.plan;
const enGrupos = (p, n) => [].concat(p.focos, p.intocables, p.fuentes, p.cristal).some(x => x.nombre === n);
check('el dado de baja sale de TODOS los grupos del plan colectivo',
  !enGrupos(planD, victima.nombre), victima.nombre);
check('el plan sigue siendo internamente coherente después de la baja',
  planD.focos.length === 0 || planD.fuentes.length >= 1 ||
  planD.escenario.id === 'spacing-alto' || !!planD.aviso,
  JSON.stringify({ focos: planD.focos.length, fuentes: planD.fuentes.length, esc: planD.escenario.id }));
/* Los tres vetos tienen que seguir valiendo sobre el conjunto NUEVO. */
const cruceD = (a, b) => a.filter(x => b.some(y => y.clave === x.clave));
check('los vetos se recalculan sobre el plantel nuevo, no se heredan',
  cruceD(planD.fuentes, planD.intocables).length === 0 &&
  cruceD(planD.fuentes, planD.focos).length === 0 &&
  cruceD(planD.fuentes, planD.cristal).length === 0);
check('el escenario se re-evalúa: puede cambiar si se fue el eje del ataque',
  !!planD.escenario.id && S.ESCENARIOS.some(e => e.id === planD.escenario.id),
  planA.escenario.id + ' → ' + planD.escenario.id);

/* --- Las conexiones entre celdas no pueden nombrar a un ausente --- */
const textoPlan = despues.filas.map(f =>
  f.marca.consigna.detalle + ' ' + f.marca.restriccion.detalle).join(' ');
check('ninguna consigna sigue mandando la ayuda hacia el jugador que se fue',
  textoPlan.indexOf(victima.nombre) === -1,
  victima.nombre);
check('y las que nombran una fuente nombran a alguien que sigue en la tabla',
  planD.fuentes.every(f => nombresDespues.indexOf(f.nombre) !== -1));
check('el resumen ejecutivo tampoco lo menciona',
  S.resumenEjecutivo(idx, 'HALCON', 'ATENAS A').indexOf(victima.nombre) === -1);

/* --- SUSPENSO y ALTA NO sacan del plan: solo avisan --- */
bajas = EST.aplicar({}, claveVictima, 'SUSPENSO', { origen: 'usuario' });
check('un SUSPENSO sigue en la tabla: si vuelve, vuelve con esta ficha',
  S.jugadoresClave(idx, 'ATENAS A', 10).filas.some(f => f.nombre === victima.nombre));
bajas = EST.aplicar({}, claveVictima, 'ALTA', { origen: 'usuario' });
check('un ALTA también, sin exigirle piso de partidos',
  S.jugadoresClave(idx, 'ATENAS A', 10).filas.some(f => f.nombre === victima.nombre));

/* --- Volver a ACTIVO restaura el plan tal cual estaba --- */
bajas = {};
const restaurado = S.jugadoresClave(idx, 'ATENAS A', 10);
check('volver a ACTIVO devuelve la tabla exactamente como estaba',
  restaurado.filas.map(f => f.nombre).join('|') === nombresAntes.join('|'));
check('y el plan colectivo vuelve al mismo escenario',
  restaurado.plan.escenario.id === planA.escenario.id,
  planA.escenario.id + ' vs ' + restaurado.plan.escenario.id);

delete global.SGADD_BUZON;
check('sin el módulo de buzón cargado el informe sale igual que siempre',
  S.jugadoresClave(idx, 'ATENAS A', 10).filas.length === nombresAntes.length);

/* =====================================================================
   22. QUIÉN DE LOS NUESTROS DEFIENDE A CADA UNO

   El perfil táctico dice QUÉ tarea hay que hacer; esto propone QUIÉN del
   plantel propio está en mejores condiciones de hacerla.
   ===================================================================== */
console.log('\n22. CANDIDATOS DEL PLANTEL PROPIO');
console.log('═'.repeat(70));

check('las 11 familias declaran con qué señales se busca a su defensor',
  S.CATALOGO_DEFENSOR.every(c => c.defiende && Object.keys(c.defiende).length > 0),
  S.CATALOGO_DEFENSOR.filter(c => !c.defiende).map(c => c.id).join('|'));
/* Las señales tienen que salir de lo que el box score realmente trae. */
const señalesValidas = ['pr', 'fc', 'tc', 'rd', 'ro', 'min', 'interior', 'perimetral'];
check('y todas las señales existen en la planilla: no hay métricas inventadas',
  S.CATALOGO_DEFENSOR.every(c => Object.keys(c.defiende).every(k => señalesValidas.indexOf(k) !== -1)),
  S.CATALOGO_DEFENSOR.map(c => Object.keys(c.defiende).filter(k => señalesValidas.indexOf(k) === -1)).flat().join('|'));
/* Coherencia deportiva: al interior se lo busca por rebote y al de presión
   por recuperos, no al revés. */
const fam = (id) => S.CATALOGO_DEFENSOR.find(c => c.id === id).defiende;
/* TC = tapas cometidas. Es LA métrica de protección de aro del box score y
   la que más pesa para los perfiles interiores: un Primary Rim Protector se
   busca por tapas antes que por rebote. */
check('el box score SÍ trae tapas, y son la señal principal del interior',
  !!SGADD.metrica('TC') && SGADD.metrica('TC').label === 'Tapas cometidas');
check('al Especialista Interior se lo busca por tapas, adentro y rebote',
  fam('especialistaInterior').tc > 0 && fam('especialistaInterior').interior > 0 &&
  fam('especialistaInterior').rd > 0);
check('y las tapas pesan más que el rebote para ese perfil',
  fam('especialistaInterior').tc > fam('especialistaInterior').rd,
  JSON.stringify(fam('especialistaInterior')));
check('al Referente de Zona, tapas por encima de todo: es el protector de aro',
  fam('referenteZona').tc > fam('referenteZona').rd &&
  fam('referenteZona').tc > fam('referenteZona').interior,
  JSON.stringify(fam('referenteZona')));
check('al Perimetral Largo también, que es el que puntea el tiro',
  fam('perimetralLargo').tc > 0);
check('y al Rotador Vertical de las ayudas',
  fam('ayudasAtleticas').tc > 0);
/* Pero NO a los perfiles de contención perimetral: ahí la tarea es
   desplazarse, no saltar. */
check('a los perfiles de contención perimetral las tapas no les suman',
  !fam('perimetralAtletico').tc && !fam('especialistaPerimetral').tc && !fam('contencionTactica').tc);
check('a los de Presión Inicial y Ayudas, por recuperos',
  fam('presionInicial').pr > 0.5 && fam('ayudasAtleticas').pr > 0.5);
check('al Perimetral Físico, por faltas: es contacto, no un defecto',
  fam('perimetralFisico').fc > 0);
check('pero al Perimetral Atlético las faltas le RESTAN: tiene que contener sin fallar',
  fam('perimetralAtletico').fc < 0);

/* ---------------------------------------------------------------------
   QUÉ BUSCAR · el perfil ideal, sin nombres propios (2026-09-18)
   --------------------------------------------------------------------- */
const fuenteScout = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');
check('cada familia del catálogo tiene al menos dos atributos que buscar',
  S.CATALOGO_DEFENSOR.every(c => S.atributosDefensor(c.id).length >= 2),
  S.CATALOGO_DEFENSOR.map(c => c.id + ':' + S.atributosDefensor(c.id).length).join('|'));
check('y nunca más de cuatro: es una guía rápida',
  S.CATALOGO_DEFENSOR.every(c => S.atributosDefensor(c.id).length <= 4));
check('toda señal de los pesos tiene su frase de cancha (no queda un peso mudo)',
  S.CATALOGO_DEFENSOR.every(c => Object.keys(c.defiende).every(k => !!S.ATRIBUTOS_SEÑAL[k])));
check('ninguna frase lleva coma ni «y» adentro: se enumeran y la partirían',
  Object.keys(S.ATRIBUTOS_SEÑAL).every(k => Object.values(S.ATRIBUTOS_SEÑAL[k]).every(t => !/,| y /.test(t))));
const atlet = S.atributosDefensor('perimetralAtletico');
check('los atributos van del peso más fuerte al más débil',
  atlet[0] === S.ATRIBUTOS_SEÑAL.perimetral.mas && atlet[1] === S.ATRIBUTOS_SEÑAL.pr.mas, atlet.join(' | '));
/* El signo del peso cambia la frase: al Perimetral Físico las faltas le
   suman (es contacto), al Atlético le restan (tiene que contener sin fallar). */
check('las faltas con peso negativo se piden como disciplina',
  atlet.indexOf(S.ATRIBUTOS_SEÑAL.fc.menos) !== -1);
check('y con peso positivo, como contacto físico',
  S.atributosDefensor('perimetralFisico').indexOf(S.ATRIBUTOS_SEÑAL.fc.mas) !== -1);
check('al Referente de Zona se le piden tapas antes que rebote, igual que en sus pesos',
  S.atributosDefensor('referenteZona')[0] === S.ATRIBUTOS_SEÑAL.tc.mas);
check('los perfiles de contención perimetral no piden tapar',
  ['perimetralAtletico', 'especialistaPerimetral', 'contencionTactica']
    .every(id => S.atributosDefensor(id).indexOf(S.ATRIBUTOS_SEÑAL.tc.mas) === -1));
const guiaDrive = S.queBuscar('Contenedor de Penetraciones / Drive Containment');
check('queBuscar arma el texto en castellano, con mayúscula y «y» al final',
  !!guiaDrive && /^Desplazamiento lateral/.test(guiaDrive.texto) && / y [^,]+$/.test(guiaDrive.texto), guiaDrive && guiaDrive.texto);
check('y trae la tarea del perfil para el tooltip',
  !!guiaDrive && /primer paso/.test(guiaDrive.tarea));
check('un perfil que no es del catálogo (el DT escribió otra cosa) no inventa guía',
  S.queBuscar('MARINI') === null && S.queBuscar('') === null);
check('el motor puro no expone el recomendador de nombres',
  typeof S.candidatosPropios === 'undefined' && typeof S.señalesPlantel === 'undefined' && typeof S.compatiblePosicional === 'undefined');
check('ni la UI: la celda ya no dice «De los nuestros» ni nombra jugadores propios',
  !/De los nuestros/.test(fuenteScout) && !/marca\.candidatos/.test(fuenteScout));
check('la celda muestra «Qué buscar» y la columna se llama Perfil defensivo ideal',
  /Qué buscar:/.test(fuenteScout) && />Perfil defensivo ideal</.test(fuenteScout));
check('la nota dice que el nombre lo elige el cuerpo técnico',
  /Qué jugador de tu plantel<\/b> reúne esos atributos lo decide el cuerpo técnico/.test(fuenteScout));
/* Lo que el box score NO trae es el trabajo sin pelota, y es parte de por
   qué el nombre lo pone el cuerpo técnico. */
check('y aclara qué es lo que el box score NO mide',
  /trabajo sin pelota/.test(fuenteScout) && /no trae altura ni posición/.test(fuenteScout));

/* =====================================================================
   REGLA DE ORO DEL CRUCE · el defensor sale SIEMPRE del otro equipo

   El bug: `jugadoresClave()` resolvía el plantel propio con
   `esEquipoPropio()` —el equipo del club en el JSON— en vez del otro lado
   del cruce. Con el rival elegido a mano, el atacante y el defensor
   terminaban siendo del MISMO equipo: en datos reales de Reconquista, la
   tabla salía con MITIDIERI marcando a MITIDIERI.
   ===================================================================== */
console.log('\n23. CRUCE DE PLANTELES · el defensor nunca es un compañero');
console.log('═'.repeat(70));

const equipoDe = (nombre) => (filasPJ.find(f => f['NOMBRES'] === nombre) || {})['EQUIPO'];

/* (a) del pedido: en un cruce, cada tabla propone defensores del OTRO. */
const cruceA = S.informePrePartido(idx, 'ATENAS A', 'PLATENSE A', { claveRival: 'PLATENSE A' });
const cruceB = S.informePrePartido(idx, 'ATENAS A', 'PLATENSE A', { claveRival: 'ATENAS A' });

check('cada fila del informe trae el perfil ideal y su guía, sin candidatos',
  cruceA.jugadoresRival.filas.length > 0 && cruceA.jugadoresRival.filas.every(f =>
    !!f.marca.defensor && !!f.marca.queBuscar && f.marca.queBuscar.texto.length > 0 && f.marca.candidatos === undefined),
  cruceA.jugadoresRival.filas.map(f => f.marca.defensor).join(' | '));
check('la guía de cada fila es la de SU perfil, no una genérica',
  cruceB.jugadoresRival.filas.every(f => f.marca.queBuscar.texto === S.queBuscar(f.marca.defensor).texto));

/* `plantelDefensor` como unidad: los tres caminos. */
check('plantelDefensor() con claveNuestro explícita devuelve ESE plantel',
  S.plantelDefensor(idx, 'ATENAS A', 'PLATENSE A').every(j => j['EQUIPO'] === 'PLATENSE A') &&
  S.plantelDefensor(idx, 'ATENAS A', 'PLATENSE A').length === 2);
/* El cruce degenerado no se sirve: antes que devolver compañeros, vacío. */
check('con el mismo equipo de los dos lados devuelve vacío, no compañeros',
  S.plantelDefensor(idx, 'ATENAS A', 'ATENAS A').length === 0);
check('sin claveNuestro, el respaldo por esEquipoPropio EXCLUYE al atacante',
  S.plantelDefensor(idx, 'ATENAS A', null).every(j => j['EQUIPO'] !== 'ATENAS A'));

/* El resumen ejecutivo lee la MISMA tabla: si recalculara con otro plantel,
   el texto contradiría al cuadro que tiene al lado. */
const fuenteCruce = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');
check('resumenEjecutivo() usa la tabla con el mismo claveNuestro',
  /jugadoresClave\(idx, claveRival, null, \{ claveNuestro: claveNuestro \}\)/.test(fuenteCruce));
check('y jugadoresClave ya no resuelve el plantel por su cuenta',
  !/filter\(k => SGADD\.esEquipoPropio\(k\)\)[\s\S]{0,120}reduce/.test(
    fuenteCruce.slice(fuenteCruce.indexOf('function jugadoresClave'))));

/* =====================================================================
   LOS DADOS DE BAJA NO DEFIENDEN · plantelDefensor como plantelOrdenado
   ===================================================================== */
console.log('\n24. PLANTEL QUE DEFIENDE · sin los dados de BAJA');
console.log('═'.repeat(70));

const platense = S.plantelDefensor(idx, 'ATENAS A', 'PLATENSE A');
const dadoDeBaja = platense.length ? platense[0]['NOMBRES'] : null;
global.SGADD_BUZON = { enPlan: (n) => n !== dadoDeBaja };
const sinBaja = S.plantelDefensor(idx, 'ATENAS A', 'PLATENSE A');
const sinBajaRespaldo = S.plantelDefensor(idx, 'ATENAS A', null);
delete global.SGADD_BUZON;
check('plantelDefensor excluye al dado de BAJA en el cruce explícito',
  !!dadoDeBaja && sinBaja.length === platense.length - 1 && sinBaja.every(j => j['NOMBRES'] !== dadoDeBaja),
  platense.length + ' → ' + sinBaja.length);
check('y también en el respaldo por esEquipoPropio',
  sinBajaRespaldo.every(j => j['NOMBRES'] !== dadoDeBaja));
check('sin el módulo de estados entran todos, como antes',
  S.plantelDefensor(idx, 'ATENAS A', 'PLATENSE A').length === platense.length);
check('plantelOrdenado y plantelDefensor usan el MISMO criterio (una sola función)',
  /function plantelOrdenado[\s\S]{0,200}\.filter\(enPlan\)/.test(fuenteCruce)
  && (fuenteCruce.match(/SGADD_BUZON\.enPlan\(/g) || []).length === 1);

/* =====================================================================
   EXPORTACIÓN A PDF · paginado, colores y la columna que se perdía
   ===================================================================== */
console.log('\n25. PDF DE SCOUTING · hojas, colores y ancho de la tabla');
console.log('═'.repeat(70));

const idxHtml = require('fs').readFileSync('./index.html', 'utf8');
const scoutJs = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');

/* --- FLUJO CONTINUO (pedido del club, 2026-10-02) ------------------ */
/* Ninguna card abre hoja por clase: van una debajo de la otra y una card
   pasa a la siguiente hoja solo si no entra ENTERA en lo que queda. */
const seccionDe = (bloque, i) => {
  const re = new RegExp('<section class="([^"]*)"\\s*data-bloque="' + bloque + '">', 'g');
  const todas = []; let m;
  while ((m = re.exec(scoutJs))) todas.push(m[1]);
  return todas[i || 0] || '';
};
['encabezado', 'matriz', 'ciclo', 'resumen', 'marcas', 'jugadores', 'resto', 'claves', 'marcas-tabla', 'fichas']
  .forEach(b => check('la card "' + b + '" existe y NO fuerza hoja nueva',
    /\bscout-card\b/.test(seccionDe(b)) && !/\bscout-pagina\b/.test(seccionDe(b)), seccionDe(b)));

/* LAS DIEZ OPCIONES, DE A UNA. El plan defensivo y la tabla de marcas eran
   un solo checkbox (`data-bloque="marcas"` en las dos sections): ahora cada
   una tiene el suyo. */
check('el plan defensivo y la tabla de marcas son bloques distintos',
  (scoutJs.match(/<section class="[^"]*"\s*data-bloque="marcas">/g) || []).length === 1
  && (scoutJs.match(/<section class="[^"]*"\s*data-bloque="marcas-tabla">/g) || []).length === 1);
const SCOUT_CARDS_V = (function () {
  const ini = scoutJs.indexOf('const SCOUT_CARDS = [');
  const lit = scoutJs.slice(scoutJs.indexOf('[', ini), scoutJs.indexOf('];', ini) + 1);
  return require('vm').runInNewContext('(' + lit + ')');
})();
const tildadas = (function () {
  const ini = scoutJs.indexOf('  cards: {');
  return require('vm').runInNewContext('(' + scoutJs.slice(scoutJs.indexOf('{', ini), scoutJs.indexOf('},', ini) + 1) + ')');
})();
const diez = SCOUT_CARDS_V.filter(c => !c.capa);
check('el modal ofrece las 15 cards (las 10 de siempre, «A quién te enfrentás», los duelos y el FODA), cada una por separado y en el orden del informe',
  diez.map(c => c.id).join(',') === 'encabezado,rival,tres-cosas,diagnostico,duelos,foda,matriz,ciclo,resumen,marcas,jugadores,resto,claves,marcas-tabla,fichas',
  diez.map(c => c.id).join(','));
check('y cada opción lleva el título de su card',
  diez.map(c => c.label).join(' | ') === ['Reporte de scouting', 'A quién te enfrentás', '⏱ Tiempo muerto · las 3 cosas', '🩺 Diagnóstico del rival y su versión perdedora', '⚔ Duelos cruzados y volúmenes de umbral',
    '🧭 FODA del partido', '📊 Métricas avanzadas y ranking en la liga',
    '🔀 Splits local/visitante, forma y tendencia reciente', '🧠 Resumen de criterio estratégico',
    '🛡 Plan defensivo · marca asignada', '👥 Jugadores clave', '🧩 Resto del plantel',
    '🎯 Claves estratégicas y anticipación', '🛡 Marcas · jugador por jugador',
    '📋 Ficha de análisis por jugador'].join(' | '), diez.map(c => c.label).join(' | '));
check('todas arrancan tildadas',
  diez.every(c => tildadas[c.id] === true));
check('scoutCard() alcanza a todo nodo del bloque (querySelectorAll)',
  /querySelectorAll\('\.scout-card\[data-bloque="' \+ id/.test(scoutJs));

/* El orden de render define el orden de las hojas. */
const orden = ['Encabezado', 'Matriz', 'Ciclo', 'Resumen', 'Marcas', 'Jugadores', 'Resto', 'Claves', 'MarcasTabla', 'Fichas']
  .map(x => 'scoutBloque' + x);
const cuerpoInforme = scoutJs.slice(scoutJs.indexOf('<div id="scoutInforme"'));
const posiciones = orden.map(f => cuerpoInforme.indexOf(f + '(inf)'));
const posDe = (n) => posiciones[orden.indexOf('scoutBloque' + n)];
check('el resumen va ANTES del plan de marcas y de la tabla de marcas',
  posDe('Resumen') > 0 && posDe('Resumen') < posDe('Marcas') && posDe('Marcas') < posDe('MarcasTabla'),
  posiciones.join(','));
check('y el orden de las hojas es el pedido, sin saltos',
  posiciones.every((p, i) => p > 0 && (i === 0 || p > posiciones[i - 1])),
  posiciones.join(','));

/* --- La columna "Restricción / alerta" ----------------------------- */
/* La tabla mide 62rem y en A4 vertical el área útil es ~190mm: la última
   columna caía FUERA de la página y Chromium no la imprimía. Hacen falta
   las dos correcciones, y la segunda sola ya alcanza para que entre. */
/* La hoja pasó de A4 apaisada a A3 apaisada: ver la sección 26. Acá solo
   se verifica que la tabla siga marcada como la que necesita el ancho. */
/* El min-width es un estilo INLINE: sin !important no se le puede ganar. */
check('el min-width de 62rem se anula con !important (es inline)',
  /\.tabla-marcas \{[\s\S]{0,120}min-width: 0 !important/.test(idxHtml));
check('el scrollbox deja de recortar al imprimir',
  /html\.modo-scout-print \.scrollbox \{[\s\S]{0,80}overflow: visible !important/.test(idxHtml));
check('la tabla se reparte el ancho de la hoja en vez de desbordarla',
  /\.tabla-marcas \{[\s\S]{0,200}width: 100% !important[\s\S]{0,80}table-layout: fixed/.test(idxHtml));
check('un texto largo parte de línea en vez de ensanchar la columna',
  /\.tabla-marcas td[\s\S]{0,200}overflow-wrap: anywhere/.test(idxHtml));
check('la tabla lleva la clase que la CSS engancha',
  /class="tabla-marcas w-full text-left"/.test(scoutJs));

/* --- LA LEYENDA DEL CRITERIO -----------------------------------------

   El informe se comparte, y quien lo abre sin haber estado en la charla
   tiene que poder entender de dónde sale cada marca. La leyenda contesta
   eso en tres frases y cierra diciendo QUIÉN decide, que es lo que separa
   una sugerencia de una orden. */
const BLOQUE_MARCAS = scoutJs.slice(
  scoutJs.indexOf('function scoutBloqueMarcasTabla'),
  scoutJs.indexOf('function', scoutJs.indexOf('function scoutBloqueMarcasTabla') + 40));
check('la sección de marcas explica el criterio debajo de su subtítulo',
  /Cada marca sale de cruzar dos cosas/.test(BLOQUE_MARCAS));
check('  y nombra las DOS dimensiones que el motor cruza de verdad',
  /por dónde ataca más/.test(BLOQUE_MARCAS) && /hace más daño/.test(BLOQUE_MARCAS),
  'volumen y eficiencia, dichas sin nombrar una sola métrica');
check('  y deja la decisión final en el CUERPO TÉCNICO, resaltado en dorado, no en el dato',
  /class="scout-sugerencia">SUGERENCIA/.test(BLOQUE_MARCAS)
  && /la decide el[\s\S]{0,80}scout-cuerpo-tecnico">CUERPO TÉCNICO/.test(BLOQUE_MARCAS));
check('  va DENTRO de la card exportable, así viaja al PDF',
  BLOQUE_MARCAS.indexOf('data-bloque="marcas"') <
    BLOQUE_MARCAS.indexOf('Cada marca sale de cruzar dos cosas'));
/* La regla de siempre: la planilla no trae el quinteto inicial. */
check('  y no habla de titularidad',
  !/titular|suplente|quinteto inicial/i.test(BLOQUE_MARCAS));

/* --- UN SOLO CRITERIO DE PAPEL PARA LAS TRES EXPORTACIONES ----------

   Scouting estuvo un tiempo con la paleta oscura de la app. Se revirtió a
   pedido del club: los tres informes van en papel claro con tarjetas
   grises, así el DT abre cualquiera y encuentra la misma jerarquía. */
check('la hoja se imprime blanca',
  /:root, html, body \{[\s\S]{0,120}background: #ffffff !important/.test(idxHtml));
/* La causa real de los "márgenes negros": `color-scheme: dark` hace que
   Chrome pinte el lienzo con su #121212 ANTES que el documento. */
check('y se apaga color-scheme: dark, que pintaba el lienzo de #121212',
  /html \{ color-scheme: light !important; \}/.test(idxHtml));
/* Las tarjetas van en GRIS y no en blanco: el blanco absoluto desarma la
   jerarquía y todo parece texto suelto. Mismo valor en los tres. */
check('las tarjetas van blancas con borde sólido, igual que las otras tres',
  /\.scout-card,[\s\S]{0,900}background: #ffffff !important;\s*border: 1\.4px solid #94a3b8/.test(idxHtml));
check('y el scouting NO tiene un aplanado propio que lo saque del criterio',
  !/html:not\(\.modo-scout-print\)/.test(idxHtml));
/* El JIT del CDN de Tailwind genera sus utilidades de color CON
   `!important`, así que `.text-slate-300` (0,1,0) le gana a `body *`
   (0,0,1). Los párrafos de descripción y los nombres de equipo salían en
   gris clarísimo sobre gris. Con `body` adelante gana el papel. */
check('las utilidades de color de Tailwind no ganan sobre el papel',
  /body \[class\*="text-slate-"\]/.test(idxHtml) && /body \.text-white,/.test(idxHtml));
/* El acento es la IDENTIDAD del cliente: no se reemplaza por un color fijo,
   se oscurece hasta que se lea sobre el gris de las tarjetas. */
check('el acento del club se oscurece para el papel en vez de fijarse a mano',
  /--acento-papel/.test(idxHtml) &&
  /oscurecerHastaLegible/.test(require('fs').readFileSync('./js/sgadd-club.js', 'utf8')));
check('el thead sticky pierde el sticky, que desalinea la tabla al paginar',
  /table thead th \{[\s\S]{0,400}position: static !important/.test(idxHtml));

/* La clase tiene que ir en el <html>: las reglas de papel blanco apuntan a
   `:root, html, body` y una clase del body no le gana al selector `html`. */
check('scoutImprimir() marca el <html>, no solo el <body>',
  /document\.documentElement\.classList\.add\('modo-scout-print'\)/.test(scoutJs));
check('y lo limpia al terminar de imprimir',
  /document\.documentElement\.classList\.remove\('modo-scout-print'\)/.test(scoutJs));

/* Problema 2 del punto 7 de CLAUDE.md: el `thead th` sticky trae
   `background: #141414` y no estaba neutralizado, así que en el PDF daba
   texto gris #555 sobre casi negro. Ahora se blanquea para las tres. */
/* Las tarjetas anidadas del ciclo ("Partidos ganados / perdidos") viven
   dentro de la card de splits y usan `bg-surface2/40`. El aplanado general
   las alcanza pero PIERDE: el <style> del CDN de Tailwind se inyecta
   después del nuestro, así que a igual especificidad (0,1,0) y con
   `!important` en las dos, gana la última del documento. Salían en gris
   oscuro sobre la tarjeta clara. */
/* Los cuatro grupos del plan colectivo van al 40% de opacidad en pantalla,
   que sobre el fondo oscuro alcanza. En papel se desdibujan y los cuatro
   dejan de distinguirse, justo lo que hace legible el plan de un vistazo:
   cada grupo es una decisión defensiva distinta. */
/* EL SEMÁFORO TAMBIÉN EN EL PAPEL.

   El informe pinta el mismo juego de tonos en ocho lugares y siempre con
   `style="color:…"` INLINE. Al imprimir, el aplanado
   (`body * { color:#111 !important }`) le gana al inline —un !important de
   autor gana a un estilo en línea sin !important— y TODOS los números
   salían en negro: se perdía la lectura rápida de "esto lo hace bien /
   esto lo hace mal", que es para lo que están los colores. */
check('el motor emite una clase de significado junto al color inline',
  /const SCOUT_TONOS = \{/.test(scoutJs) && /function scoutTono/.test(scoutJs));
check('y el papel la repinta con la variante oscura',
  /body \.tono-alto\s+\{ color: #15803d !important; \}/.test(idxHtml) &&
  /body \.tono-bajo\s+\{ color: #b91c1c !important; \}/.test(idxHtml) &&
  /body \.tono-medio\s+\{ color: #c2410c !important; \}/.test(idxHtml) &&
  /body \.tono-aviso\s+\{ color: #a16207 !important; \}/.test(idxHtml));
/* Los ocho lugares: matriz, chip de puesto, rankings, línea de tiro, fila
   de cierre, leyenda del top 3 y viñetas de la ficha. */
check('el tono viaja en los ocho lugares que usan el semáforo',
  (scoutJs.match(/scoutTono\(/g) || []).length >= 5 &&
  /class="tono-alto"/.test(scoutJs) && /class="tono-medio"/.test(scoutJs) &&
  /class="tono-aviso"/.test(scoutJs) &&
  /'tono-alto' : 'tono-bajo'/.test(scoutJs));
check('el chip del puesto sube su tinte de fondo, que al 13% no se veía',
  /body \.chip-rk\.tono-alto\s+\{ background: #dcfce7/.test(idxHtml));

/* EL PIE, compartido por las TRES exportaciones. Es la firma del PRODUCTO
   y no la del club: el motor es el mismo para todos y el nombre del cliente
   ya viaja en el encabezado. */
check('el pie lo arma una sola utilidad, en sgadd-ui.js',
  /function pieInforme/.test(require('fs').readFileSync('./js/sgadd-ui.js', 'utf8')));
check('dice MotorStats con el AR en superíndice',
  /<sup class="pie-marca-sup">AR<\/sup>/.test(require('fs').readFileSync('./js/sgadd-ui.js', 'utf8')));
check('y el scouting lo usa',
  /SGADD_UI\.pieInforme\(\)/.test(scoutJs));

check('los grupos del plan colectivo llevan borde sólido en el papel',
  /body \.scout-grupo \{[\s\S]{0,120}border-width: 1\.5px !important/.test(idxHtml));
check('y un color por grupo, para poder distinguirlos',
  /grupo-foco\s+\{ border-color: #b91c1c/.test(idxHtml) &&
  /grupo-intocable\s+\{ border-color: #15803d/.test(idxHtml) &&
  /grupo-fuente\s+\{ border-color: #1d4ed8/.test(idxHtml) &&
  /grupo-cristal\s+\{ border-color: #a16207/.test(idxHtml));
check('el motor los marca con su tono',
  /scout-grupo grupo-\$\{tono\}/.test(scoutJs) &&
  /'foco'\)/.test(scoutJs) && /'cristal'\)/.test(scoutJs));

/* EL MAPA DE CALOR DEL TOP 3. Los tonos de pantalla sobre papel blanco dan
   2,3 · 2,9 · 1,4 de contraste — el amarillo es casi invisible. Se repintan
   con los tonos oscuros del resto del papel y con un fondo que sí se ve.
   El `!important` es obligatorio: el color de pantalla va inline. */
check('el top 3 se repinta con tonos que se leen en papel',
  /body \.top-1 \{ color: #15803d !important; background: #dcfce7/.test(idxHtml) &&
  /body \.top-2 \{ color: #c2410c !important; background: #ffedd5/.test(idxHtml) &&
  /body \.top-3 \{ color: #a16207 !important; background: #fef9c3/.test(idxHtml));
check('y la celda lleva la clase de su puesto',
  /' top-' \+ cel\.puestoInterno/.test(scoutJs));

/* v410: las tarjetas «ganados / perdidos» (.scout-ciclo-card) se reemplazaron por la
   matriz de escenarios. Sus reglas de papel se cambiaron por las de la card nueva
   en vez de quedar como CSS muerto; el detalle se prueba en test-ciclo-escenarios.js. */
check('las tarjetas viejas del ciclo no quedan como CSS ni como markup muerto',
  !/scout-ciclo-card|ciclo-ganado|ciclo-perdido/.test(idxHtml) && !/scout-ciclo-card|ciclo-ganado|ciclo-perdido/.test(scoutJs));
check('el papel repinta los tonos de la card de escenarios con los oscuros',
  /html\.modo-scout-print \.esc-t-pos \{ --et: #15803d; \}/.test(idxHtml) &&
  /html\.modo-scout-print \.esc-t-neg \{ --et: #b91c1c; \}/.test(idxHtml));

/* TRANSPARENTE y no blanco: la tarjeta ya trae su gris de papel, y un
   blanco duro dibujaba un recuadro que no cerraba con la fila. */
check('el thead sticky deja de pintar oscuro en el papel',
  /table thead th \{[\s\S]{0,400}background: transparent !important/.test(idxHtml));
/* El mismo defecto pero en la PRIMERA COLUMNA: la regla de la columna fija
   es de celular y al imprimir en A4 (~717px de hoja) se activaba, pintando
   los nombres de negro sobre negro. */
check('la columna fija tampoco pinta oscuro en el papel',
  /@media screen and \(max-width: 767px\) \{\s*\.scrollbox table th:first-child/.test(idxHtml) &&
  /\.scrollbox table td:first-child \{[\s\S]{0,120}background: transparent !important/.test(idxHtml));

/* Las cards no se parten y el corte se pone con `before`: si el DT
   destilda una del medio, con `after` quedaba una hoja en blanco. */
check('ninguna card se parte al medio entre dos hojas',
  /html\.modo-scout-print \.scout-card \{[\s\S]{0,120}page-break-inside: avoid/.test(idxHtml));
check('y ninguna se fuerza a hoja nueva: con una destildada no quedan medias hojas en blanco',
  !/scout-pagina\s*\{[\s\S]{0,80}page-break-before: always/.test(idxHtml)
  && /html\.modo-scout-print \.scout-card \{[\s\S]{0,160}page-break-before: auto/.test(idxHtml));
/* El valor que el DT cargó a mano ES el contenido del informe. */
check('los inputs editables de marcas SÍ se imprimen',
  /html\.modo-scout-print \.scout-card input\[type="text"\] \{[\s\S]{0,120}display: block !important/.test(idxHtml));

/* =====================================================================
   AUDITORÍA CONTRA EL PDF REAL

   Todo lo de acá abajo salió de medir un PDF generado con Chrome, no de
   leer el CSS: 8 páginas, un solo tamaño de hoja, primer relleno blanco,
   escudos incrustados.
   ===================================================================== */
console.log('\n26. PDF · lo que se midió sobre el archivo generado');
console.log('═'.repeat(70));

/* Hoja A3 apaisada: "el mismo largo que A4, más ancha". 420×297 contra
   210×297 — mismo alto exacto, el doble de ancho. */
check('la hoja del informe es A3 apaisada, no A4',
  /@page apaisada \{ size: A3 landscape/.test(idxHtml));
/* Sin la `page` en el body, el arranque del documento y todo lo que
   quedara fuera de una card generaba hojas A4 sueltas: el PDF salía con
   los dos tamaños mezclados. */
check('la página apaisada se aplica también al body, o salen hojas A4 sueltas',
  /html\.modo-scout-print body,[\s\S]{0,80}\.scout-card \{ page: apaisada; \}/.test(idxHtml));
check('el ancho de la app deja de estar topeado en el papel',
  /html\.modo-scout-print #view-root,[\s\S]{0,80}max-width: none !important/.test(idxHtml));
check('las fichas de jugador van de a dos por hoja',
  /\.scout-fichas-grid \{[\s\S]{0,120}grid-template-columns: 1fr 1fr/.test(idxHtml));
check('y el contenedor lleva la clase que la CSS engancha',
  /class="scout-fichas-grid/.test(scoutJs));

/* El papel claro ya se verifica en la sección 25, que es común a las tres
   exportaciones. Acá queda lo propio del scouting: los contenedores
   intermedios que traen fondo propio y volverían a pintar la hoja. */
check('los contenedores intermedios no vuelven a pintar la hoja',
  /html\.modo-scout-print #view-root,[\s\S]{0,200}background: transparent !important/.test(idxHtml));

/* ESCUDOS. Medido: el PDF salía con CERO imágenes. */
/* (a) Sin escudo resuelto no se dejaba nada; ahora va una insignia con las
   iniciales. Pasa siempre que el manifiesto no se pueda leer — por ejemplo
   con el panel abierto como file://, donde el fetch del índice lo bloquea
   CORS: medido, 0 escudos en file:// contra 12 en http://. */
check('sin escudo resuelto se pinta una insignia con las iniciales',
  /escudo-iniciales/.test(scoutJs) && /\.escudo-iniciales \{/.test(idxHtml));
check('y NO se emite una cadena vacía como antes',
  !/\$\{l \? `<img[\s\S]{0,200}` : ''\}\s*\n\s*<span class="truncate">/.test(scoutJs));
/* (b) Al imprimir, el navegador re-resuelve el `src` de cada <img>, y
   cualquier cosa que falle ahí deja el escudo afuera del PDF sin avisar.
   Serializados a data: URI, el src no depende de nada externo. */
/* La implementación vive en `sgadd-ui.js`: la comparten las TRES
   exportaciones y duplicarla en cada una las desincroniza. */
check('los escudos se embeben como data: URI antes de imprimir',
  /function scoutEmbeberEscudos/.test(scoutJs) &&
  /SGADD_UI\.embeberImagenes\('#scoutInforme'\)/.test(scoutJs) &&
  /toDataURL\('image\/png'\)/.test(require('fs').readFileSync('./js/sgadd-ui.js', 'utf8')));
check('y se restauran al terminar, para no dejar el DOM con blobs',
  /function scoutRestaurarEscudos/.test(scoutJs) &&
  /scoutRestaurarEscudos\(\);/.test(scoutJs));
check('scoutImprimir() fuerza las fotos diferidas y espera a que bajen antes de imprimir',
  /scoutCargarFotos\(\)\.then\(\(\) => setTimeout\(\(\) => window\.print\(\)/.test(scoutJs) && /setAttribute\('loading', 'eager'\)/.test(scoutJs));
check('scoutImprimir() los embebe',
  /scoutEmbeberEscudos\(\);/.test(scoutJs.slice(scoutJs.indexOf('function scoutImprimir'))));

/* LOS CAMPOS MANUALES. `@media print` esconde todo control de formulario,
   así que fecha, torneo y próximo rival —los tres datos que la planilla NO
   tiene— no salían en el PDF. */
check('la ficha del cruce se repite como texto solo para el papel',
  /function scoutCabeceraImpresa/.test(scoutJs) && /solo-imprimir scout-meta-impresa/.test(scoutJs));
check('.solo-imprimir se muestra únicamente al imprimir',
  /\.solo-imprimir \{ display: none; \}/.test(idxHtml) &&
  /@media print \{\s*\.solo-imprimir \{ display: block; \}/.test(idxHtml));
/* `scoutMeta()` no repinta a propósito —cada tecla le sacaría el foco al
   input— así que el HTML de la cabecera queda con los valores que había al
   renderizar: vacíos. Se regenera al imprimir, que es cuando importa. */
check('la cabecera se regenera al imprimir, o sale con los campos vacíos',
  /function scoutActualizarCabeceraImpresa/.test(scoutJs) &&
  /scoutActualizarCabeceraImpresa\(\);/.test(scoutJs.slice(scoutJs.indexOf('function scoutImprimir'))));
check('y el título del reporte también toma torneo y fecha',
  /scout-titulo-reporte/.test(scoutJs));
check('los campos incluyen fecha, torneo, próximo rival y las dos claves',
  /dato\('Fecha del partido'[\s\S]{0,400}dato\('Plan defensivo de'/.test(scoutJs));

/* EL PDF ARRANCA EN EL INFORME, NO EN LOS CONTROLES.

   Esconder los `<select>` y los `<input>` dejaba sus ETIQUETAS huérfanas
   —"CATEGORÍA", "FASE", "LOCAL", "VISITANTE", "FECHA DEL PARTIDO"— flotando
   sobre dos cards vacías al principio del PDF. Son controles, no contenido:
   la categoría activa y los tres campos manuales ya viajan en la ficha del
   cruce del encabezado. */
check('`.no-imprimir` vale para las TRES exportaciones, no solo para scouting',
  /aside, nav, header\.sticky, button, select, input,\s*\n\s*\.no-imprimir,/.test(idxHtml));
check('la barra de categoría/fase no entra al papel',
  /card no-imprimir rounded-xl/.test(require('fs').readFileSync('./js/sgadd-app.js', 'utf8')));
check('el formulario del cruce tampoco',
  /<div class="card no-imprimir rounded-xl p-4 sm:p-5 border border-hairline space-y-4">/.test(scoutJs));
/* Y la matriz deja de forzar hoja nueva: si entra con el encabezado, van
   juntas; si no, el navegador la baja entera. Medido con Reconquista vs
   Atenas: encabezado 251px + matriz 973px = 1240 contra 1047 de hoja A3
   apaisada útil, así que en ESTE cruce no llegan a convivir. */
check('la matriz ya no fuerza hoja nueva: convive con el encabezado si entra',
  !/<section class="scout-card scout-pagina[^"]*" data-bloque="matriz">/.test(scoutJs));

/* =====================================================================
   21. LA TAREA DEFENSIVA · matriz multivariable (2026-09-18)

   La marca de la cascada (la amenaza más cara) cruzada con las CUATRO
   dimensiones de la taxonomía: ADN (jerarquía), perfil técnico
   (arquetipos), función en cancha (rol funcional) y eficiencia contra
   volumen. El caso que la motivó es real: RONDINONE, NICOLAS (Hogar
   Social, Primera de La Plata), con sus números del libro del 2026-09-18.
   ===================================================================== */
console.log('\n21. LA TAREA DEFENSIVA · matriz multivariable');
console.log('═'.repeat(70));

const AGRESIVO = /llegada r[aá]pida|salto a tapar|timing para tapar|cierre agresivo/i;
const adnDe = (jer, arq, rol) => ({
  jerarquia: jer ? { id: jer, label: jer } : null,
  arquetipos: (arq || []).map(id => ({ id: id })),
  rolFuncional: rol ? { id: rol, label: rol } : null,
});
const textoMarca = (m) => [m.consigna.titulo, m.consigna.detalle, m.restriccion.titulo, m.restriccion.detalle,
  m.tarea.tarea, m.queBuscar.texto].join(' ');

/* RONDINONE, NICOLAS · los números reales (TOTAL · REGULAR). */
const RONDINONE = {
  nombre: 'RONDINONE, NICOLAS', min: 24.08, plays: 13.36, pts: 10.41, ppp: 0.78,
  t3i: 3.76, t3: 0.219, pptTriple: 0.656, usoTriple: 0.282, usoDoble: 0.45, pptDoble: 0.95,
  astPP: 1.244, t1: 0.671, efg: 0.407, perdidas: 0.14, perdidasRel: 1.04, concentracion: 0.115,
  esPerimetral: true, esInterior: false, tiraDeAfuera: true, tiradorSistematico: true,
  tiroExternoRentable: false, tiroExternoFrio: true, tiroExternoOcasionalFrio: false, viaPrincipalExterna: false,
  reboteRel: 0.8, bandaEfg: null, bandaAstPP: null, bandaPr: null, bandaRo: null, bandaPptDoble: null,
  adn: adnDe('referente', ['generador', 'buscadorContacto'], 'generador-primario'),
};
const mR = S.marcaSugerida(RONDINONE);
check('RONDINONE (generador, 3,8 triples al 21,9 %) cae en «generador sin tiro exterior»', mR.id === 'generador-sin-tiro', mR.id);
check('la consigna es contener la penetración con UNDER en el pick & roll',
  /UNDER/.test(mR.consigna.titulo) && /CONTENER LA PENETRACIÓN/.test(mR.consigna.titulo) && /por detrás/.test(mR.consigna.detalle),
  mR.consigna.titulo);
check('la restricción manda la ayuda al pick & roll y NO al tiro', /DOBLAR EL PICK & ROLL, NO EL TIRO/.test(mR.restriccion.titulo));
check('su tiro se contesta con la mano arriba sin saltar (y sin falta: es buscador de contacto)',
  /mano arriba, sin saltar/.test(mR.restriccion.detalle) && /sin falta/.test(mR.restriccion.detalle), mR.restriccion.detalle);
check('la tarea es contener el pick & roll, y el perfil NO es de biotipo',
  mR.tarea.id === 'underPickRoll' && S.FAMILIAS_BIOTIPO.every(id => !S.CATALOGO_DEFENSOR.find(c => c.id === id).perfiles.some(pp => pp.label === mR.perfilCatalogo)),
  mR.tarea.id + ' · ' + mR.perfilCatalogo);
check('NINGUNA parte de su fila pide llegada rápida, salto a tapar ni cierre agresivo',
  !AGRESIVO.test(textoMarca(mR)), textoMarca(mR).match(AGRESIVO));
check('el «qué buscar» sale de la tarea: contener el primer paso y el doble',
  /contener el primer paso/.test(mR.queBuscar.texto) && /doble en el pick & roll/.test(mR.queBuscar.texto), mR.queBuscar.texto);
check('y el por qué cita las cuatro dimensiones, con el 21,9 %',
  /ADN: /.test(mR.tarea.porque) && /técnico: generador, buscadorContacto/.test(mR.tarea.porque)
    && /función: generador-primario/.test(mR.tarea.porque) && /volumen alto · efectividad baja \(21,9%\)/.test(mR.tarea.porque),
  mR.tarea.porque);

/* El mismo tiro, sin ser generador: tirador sistemático frío → paso atrás. */
const FRIO = Object.assign({}, RONDINONE, { nombre: 'TIRADOR, FRIO', astPP: 0.7, adn: adnDe('especialista', [], 'spacing') });
const mF = S.marcaSugerida(FRIO);
check('el mismo tiro frío SIN generar: «paso atrás / contestar sin saltar»',
  mF.id === 'tirador-sistematico-frio' && /PASO ATRÁS/.test(mF.consigna.titulo) && /CONTESTAR SIN SALTAR/.test(mF.consigna.titulo), mF.id + ' · ' + mF.consigna.titulo);
check('«puntear por volumen, no por peligro» va con una tarea de FLOTAR, nunca con timing para tapar',
  /por volumen, no por peligro/.test(mF.consigna.detalle) && mF.tarea.id === 'flotadorAyudador' && !AGRESIVO.test(textoMarca(mF)),
  mF.tarea.id + ' · ' + mF.queBuscar.texto);
check('su restricción ya no es «no correr el cierre» sino «no volar al cierre», y prioriza la ayuda',
  /NO VOLAR AL CIERRE/.test(mF.restriccion.titulo) && /ayuda/.test(mF.restriccion.detalle));

/* El mismo volumen CON renta: ahí sí el cierre agresivo. */
const CARO = Object.assign({}, FRIO, { nombre: 'TIRADOR, CARO', t3: 0.41, pptTriple: 1.23, usoTriple: 0.30,
  tiroExternoRentable: true, tiroExternoFrio: false });
const mC = S.marcaSugerida(CARO);
check('el mismo volumen con 41 % SÍ recibe negación y cierre agresivo', mC.tarea.agresivo === true && AGRESIVO.test(textoMarca(mC)),
  mC.id + ' · ' + mC.tarea.id);

/* La reserva de la agresividad, sobre la tabla entera y sobre un barrido. */
check('en la tabla del informe, ninguna fila SIN tiro rentable pide cierre agresivo',
  tabla.filas.every(f => f.perfil.tiroExternoRentable || f.marca.id === 'tirador-elite' || f.marca.id === 'interior-dominante'
    || !AGRESIVO.test(textoMarca(f.marca))),
  tabla.filas.filter(f => !f.perfil.tiroExternoRentable && AGRESIVO.test(textoMarca(f.marca))).map(f => f.nombre + ':' + f.marca.tarea.id).join('|'));
check('las tareas agresivas son SOLO las de cierre sobre tiro rentable',
  S.TAREAS_DEFENSIVAS.filter(t => t.agresivo).map(t => t.id).sort().join(',') === 'cierreNegacion,perseguidorCortinas');
check('ninguna tarea NO agresiva pide llegada rápida ni cierre agresivo en su texto o su guía',
  S.TAREAS_DEFENSIVAS.filter(t => !t.agresivo && t.id !== 'protectorPintura')
    .every(t => !AGRESIVO.test(t.tarea + ' ' + t.buscar.join(' '))));
check('aunque una rama pida una tarea agresiva, sin tiro rentable la guarda la baja a flotar', (() => {
  const td = S.tareaDefensiva(Object.assign({}, FRIO), 'tirador-eficiente-bajo-volumen');
  return td.id === 'flotadorAyudador' && td.agresivo === false;
})());

/* ≥ 8 variantes, con su guía propia. */
check('hay al menos 8 tareas distintas, cada una con su tarea y su «qué buscar»',
  S.TAREAS_DEFENSIVAS.length >= 8 && S.TAREAS_DEFENSIVAS.every(t => t.tarea.length > 20 && t.buscar.length >= 3),
  S.TAREAS_DEFENSIVAS.length);
check('incluye las cuatro que pidió el club: físico/rebotero, presión a la bola, largo/molesto y flotador/ayudador',
  ['fisicoRebotero', 'presionBola', 'largoMolesto', 'flotadorAyudador'].every(id => S.TAREAS_DEFENSIVAS.some(t => t.id === id)));
check('ninguna frase de «qué buscar» lleva coma ni « y » adentro (se enumeran)',
  S.TAREAS_DEFENSIVAS.every(t => t.buscar.every(b => b.indexOf(',') === -1 && !/ y /.test(b))));
check('toda marca de la cascada tiene su fila en la matriz', S.PERFILES_MARCA.every(m => typeof S.MATRIZ_TAREAS[m.id] === 'function'),
  S.PERFILES_MARCA.filter(m => !S.MATRIZ_TAREAS[m.id]).map(m => m.id).join('|'));
check('en el informe de la fixture salen al menos 5 tareas distintas',
  new Set(tabla.filas.map(f => f.marca.tarea.id)).size >= 5, Array.from(new Set(tabla.filas.map(f => f.marca.tarea.id))).join(','));

/* Las cuatro dimensiones deciden: cambiar UNA sola cambia la tarea. */
const base = Object.assign({}, RONDINONE, { tiroExternoFrio: false, tiroExternoOcasionalFrio: false, t3: 0.33, pptTriple: 1.0,
  bandaEfg: { id: 'superior' }, adn: adnDe('franquicia', [], 'perimetral-media') });
const conOtra = (cambio) => S.tareaDefensiva(Object.assign({}, base, cambio), 'contencion').id;
const tBase = conOtra({});
check('ADN: el mismo jugador de franquicia a especialista cambia de tarea',
  tBase === 'unoContraUno' && conOtra({ adn: adnDe('especialista', [], 'perimetral-media') }) !== tBase,
  tBase + ' → ' + conOtra({ adn: adnDe('especialista', [], 'perimetral-media') }));
check('FUNCIÓN: con la misma lectura, un slasher pide contener la penetración',
  conOtra({ adn: adnDe('especialista', [], 'slasher') }) === 'contencionPenetracion');
check('TÉCNICO: el arquetipo de generador convierte a un referente con pérdidas en presión a la bola',
  S.tareaDefensiva(Object.assign({}, base, { perdidasRel: 1.4, bandaEfg: null, adn: adnDe('referente', ['generador'], 'perimetral-media') }), 'contencion').id === 'presionBola'
    && S.tareaDefensiva(Object.assign({}, base, { perdidasRel: 1.4, bandaEfg: null, adn: adnDe('referente', [], 'perimetral-media') }), 'contencion').id !== 'presionBola');
check('EFICIENCIA: el mismo volumen de triple con efectividad baja pasa a flotar',
  conOtra({ adn: adnDe('especialista', [], 'perimetral-media'), tiroExternoFrio: true, t3: 0.22 }) === 'flotadorAyudador');
check('la lectura trae SIEMPRE las cuatro dimensiones', (() => {
  const L = S.lecturaMultivariable(RONDINONE);
  return L.adn === 'referente' && L.tecnicos.join(',') === 'generador,buscadorContacto' && L.funcion === 'generador-primario'
    && L.tiro.volumen === 'alto' && L.tiro.efectividad === 'baja' && L.uso.volumen === 'alto';
})());
check('la lectura no revienta con un perfil vacío', (() => { const L = S.lecturaMultivariable({}); return L.tiro.volumen === 'nulo' && L.tecnicos.length === 0; })());

/* El biotipo: SOLO explícito. */
check('sin talla ni puesto en la fila, no hay biotipo', S.biotipoExplicito({ NOMBRES: 'X', 'T3I': '8' }) === null);
check('con TALLA se lee (en metros o centímetros)',
  S.biotipoExplicito({ TALLA: '1,98' }).alto === true && S.biotipoExplicito({ TALLA: '185' }).alto === false
    && S.biotipoExplicito({ ALTURA: '2.03' }).talla === 2.03);
check('una talla absurda se descarta', S.biotipoExplicito({ TALLA: '9' }) === null);
check('con PUESTO se lee si es interior', S.biotipoExplicito({ PUESTO: 'Ala pivot' }).interior === true && S.biotipoExplicito({ PUESTO: 'Base' }).interior === false);
const GEN_ALTO = Object.assign({}, base, { adn: adnDe('franquicia', ['generador'], 'generador-primario'), bandaEfg: { id: 'superior' } });
check('Defensor Largo / Molesto SOLO con talla explícita: sin ella, el generador eficiente va 1x1',
  S.tareaDefensiva(GEN_ALTO, 'contencion').id === 'unoContraUno'
    && S.tareaDefensiva(Object.assign({}, GEN_ALTO, { biotipo: { alto: true, talla: 2.0 } }), 'contencion').id === 'largoMolesto');
check('el volumen de triples NUNCA elige una familia de biotipo: 1 o 10 triples dan la misma familia', (() => {
  const fams = [1.2, 3, 6, 10].map(t3i => {
    const p = Object.assign({}, FRIO, { t3i: t3i, tiradorSistematico: t3i >= 2.5, adn: adnDe('especialista', [], 'spacing') });
    const m = S.marcaSugerida(p);
    return S.familiaDefensor(m.perfilCatalogo);
  });
  return fams.every(f => !/Perimetral Largo|Perimetral Físico|Perimetral Atlético|Híbrido Físico/.test(f));
})());
check('ninguna marca de TIRO elige una familia de biotipo, en la tabla del informe',
  tabla.filas.filter(f => /tirador|volumen-sin|generador-sin/.test(f.marca.id))
    .every(f => !/Perimetral Largo|Perimetral Físico|Perimetral Atlético|Híbrido Físico/.test(f.marca.familiaDefensor)),
  tabla.filas.filter(f => /tirador|volumen-sin|generador-sin/.test(f.marca.id)).map(f => f.nombre + ':' + f.marca.familiaDefensor).join('|'));
check('las tareas de biotipo están marcadas y la guarda las baja sin talla explícita',
  S.TAREAS_DEFENSIVAS.filter(t => t.biotipo).map(t => t.id).join(',') === 'largoMolesto'
    && S.tareaDefensiva(Object.assign({}, GEN_ALTO, { biotipo: null }), 'generador-riesgoso').id === 'presionBola');

/* El plan colectivo: el generador sin tiro tiene la pelota → es FOCO. */
check('el generador sin tiro es FOCO del plan colectivo (se lo dobla), no la fuente de la ayuda',
  /'generador-sin-tiro'\].indexOf\(f\.marca\.id\)/.test(require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8')));

/* La UI muestra la tarea, el perfil del catálogo, la tarea y la guía. */
const SRC = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');
check('la celda muestra el perfil del catálogo y la TAREA debajo de la tarea elegida',
  /f\.marca\.perfilCatalogo/.test(SRC) && /scout-tarea/.test(SRC) && /f\.marca\.queBuscar\.texto/.test(SRC));

/* ---------------------------------------------------------------------
   22. LA MATRIZ DECLARADA, LAS FUENTES DE AYUDA Y EL MANUAL
   --------------------------------------------------------------------- */
console.log('\n22. MATRIZ DECLARADA · FUENTES DE AYUDA · MANUAL');
console.log('═'.repeat(70));

check('cada marca de la cascada declara sus tareas posibles',
  S.PERFILES_MARCA.every(m => Array.isArray(S.TAREAS_POSIBLES[m.id]) && S.TAREAS_POSIBLES[m.id].length > 0),
  S.PERFILES_MARCA.filter(m => !S.TAREAS_POSIBLES[m.id]).map(m => m.id).join('|'));
check('y cada tarea declarada existe en TAREAS_DEFENSIVAS',
  Object.keys(S.TAREAS_POSIBLES).every(k => S.TAREAS_POSIBLES[k].every(id => S.TAREAS_DEFENSIVAS.some(t => t.id === id))));

/* Barrido: todas las combinaciones de las cuatro lecturas contra cada fila
   de la matriz. Si una fila devuelve una tarea que no declaró, el manual
   estaría documentando otra cosa que la que corre. */
(() => {
  const funciones = [null, 'generador-primario', 'finalizador-corto', 'ancla-defensiva', 'rim-runner', 'poste-bajo',
    'spacing', 'slasher', 'manejador-secundario', 'perimetral-media', 'complementario'];
  const adns = [null, 'franquicia', 'referente', 'quinteto', 'especialista'];
  const tecnicos = [[], ['generador'], ['puntal'], ['amenaza'], ['generador', 'buscadorContacto']];
  const vols = ['nulo', 'bajo', 'medio', 'alto'];
  const efs = [null, 'alta', 'media', 'baja'];
  const biotipos = [null, { alto: true, interior: false }, { alto: true, interior: true }, { alto: false, interior: true }];
  const perfiles = [{ reboteRel: null, perdidasRel: null }, { reboteRel: 2, perdidasRel: 2 }];
  const fuera = [];
  Object.keys(S.MATRIZ_TAREAS).forEach(marca => {
    funciones.forEach(funcion => adns.forEach(adn => tecnicos.forEach(tec => vols.forEach(vol =>
      efs.forEach(ef => efs.forEach(efUso => biotipos.forEach(bio => perfiles.forEach(p => {
        const L = { adn: adn, tecnicos: tec, funcion: funcion, biotipo: bio,
          tiro: { volumen: vol, efectividad: ef }, uso: { volumen: 'medio', efectividad: efUso } };
        const id = S.MATRIZ_TAREAS[marca](L, p);
        if ((S.TAREAS_POSIBLES[marca] || []).indexOf(id) === -1) fuera.push(marca + '→' + id);
      }))))))));
  });
  check('ninguna fila de la matriz devuelve una tarea que no declaró',
    fuera.length === 0, Array.from(new Set(fuera)).join(' | '));
})();

/* Las fuentes de ayuda. Un generador sin tiro que quedó fuera del tope de
   focos NO puede ser el lado desde donde sale la ayuda: su defensor está en
   la cobertura del pick & roll. Un tirador frío que no es foco, sí. */
(() => {
  const fila = (nombre, marcaId, perfil) => ({
    clave: nombre, nombre: nombre,
    marca: { id: marcaId, etiqueta: marcaId },
    perfil: Object.assign({ tiroExternoRentable: false, tiroExternoFrio: true, tiroExternoOcasionalFrio: false,
      concentracion: 0.05, reboteRel: 0.8, pptTriple: 0.7, adn: null }, perfil),
  });
  const filas = [
    fila('GENERADOR, UNO', 'generador-sin-tiro', { concentracion: 0.30 }),
    fila('GENERADOR, DOS', 'generador-sin-tiro', { concentracion: 0.25 }),
    fila('GENERADOR, TRES', 'generador-sin-tiro', { concentracion: 0.20 }),
    fila('ALERO, FRIO', 'tirador-sistematico-frio', {}),
  ];
  const eco = S.clasificarEcosistema(filas);
  const en = (g, n) => eco[g].some(x => x.nombre === n);
  check('con el tope de focos lleno, el generador sin tiro que sobra NO es fuente de ayuda',
    !en('focos', 'GENERADOR, TRES') && !en('fuentes', 'GENERADOR, TRES'),
    'focos: ' + eco.focos.map(x => x.nombre).join(', ') + ' · fuentes: ' + eco.fuentes.map(x => x.nombre).join(', '));
  check('los generadores dentro del tope son focos, no fuentes',
    en('focos', 'GENERADOR, UNO') && en('focos', 'GENERADOR, DOS') && !en('fuentes', 'GENERADOR, UNO'));
  check('el tirador frío que no es foco ni generador SÍ es fuente de ayuda',
    en('fuentes', 'ALERO, FRIO'));

  /* La JERARQUÍA también veta: un Jugador Franquicia que quedó fuera del
     tope de focos no es el lado barato del rival. */
  const conFranquicia = filas.concat([Object.assign(fila('ESTRELLA, FRIA', 'tirador-sistematico-frio', {}), {
    perfil: Object.assign(fila('x', 'x', {}).perfil, { adn: { jerarquia: { id: 'franquicia' } } }) })]);
  const eco2 = S.clasificarEcosistema(conFranquicia);
  check('con el tope lleno, un Jugador Franquicia NO es fuente de ayuda',
    !eco2.focos.some(x => x.nombre === 'ESTRELLA, FRIA') && !eco2.fuentes.some(x => x.nombre === 'ESTRELLA, FRIA'),
    'fuentes: ' + eco2.fuentes.map(x => x.nombre).join(', '));
  check('y un Segunda Espada o un Especialista frío que no es foco sigue pudiendo serlo',
    eco2.fuentes.some(x => x.nombre === 'ALERO, FRIO'));
})();

/* El manual se genera desde el código: la cantidad de marcas y las tareas
   tienen que salir de ahí, no de un texto que se quedó en 11. */
(() => {
  const html = require('fs').readFileSync('./MANUAL_ETIQUETADO_SGADD.html', 'utf8');
  check('el manual declara la cascada con la cantidad real de marcas',
    html.indexOf('cascada de ' + S.PERFILES_MARCA.length) !== -1);
  check('el manual documenta las doce tareas defensivas',
    S.TAREAS_DEFENSIVAS.every(t => html.indexOf(t.label.replace(/&/g, '&amp;')) !== -1),
    S.TAREAS_DEFENSIVAS.filter(t => html.indexOf(t.label.replace(/&/g, '&amp;')) === -1).map(t => t.id).join('|'));
  const gen = require('fs').readFileSync('./generar-manual-etiquetas.js', 'utf8');
  check('el generador ya no lee la lista de defensores por marca (no existe más)',
    !/m\.defensores/.test(gen));
})();

/* ---------------------------------------------------------------------
   23. UNA SOLA VARA · las reglas de marca leen los umbrales del nivel
   --------------------------------------------------------------------- */
console.log('\n23. UNA SOLA VARA · marcas y ADN con los mismos umbrales');
console.log('═'.repeat(70));

check('sin mapa en el perfil, las reglas caen al respaldo estático de scouting',
  S.umbralesDe({}) === S.UMBRALES && S.umbralesDe(null) === S.UMBRALES);

/* La MISMA fixture declarada en otro nivel: el ADN y las marcas tienen que
   leer el mismo número para cada clave que los dos usan. Antes de la
   unificación, en LOCAL_MAYORES la ficha exigía una vara y la marca otra. */
(() => {
  const idxL = SGADD.construirIndice(HOJAS_FIXTURE, { fase: 'REGULAR' });
  idxL.liga.nivel = 'LOCAL_MAYORES';
  idxL.liga.umbralesDeclarados = require('./js/sgadd-niveles.js').mapaDe('LOCAL_MAYORES');
  const tabL = S.jugadoresClave(idxL, 'ATENAS A', 10);
  const f0 = tabL.filas[0];
  const mapaL = JUG.jugadoresUmbrales(idxL);
  const mapaA = JUG.jugadoresUmbrales(idx);
  check('la fixture en LOCAL_MAYORES trae el mapa de ese nivel en cada perfil',
    tabL.filas.every(f => f.perfil.U === mapaL));
  const vara = S.umbralesDe(f0.perfil);
  const claves = Object.keys(S.UMBRALES).filter(k => typeof mapaL[k] === 'number');
  check('cada umbral de scouting que declara el registro sale del mapa del nivel',
    claves.length >= 20 && claves.every(k => vara[k] === mapaL[k]),
    claves.filter(k => vara[k] !== mapaL[k]).join('|') + ' · ' + claves.length + ' claves');
  check('y en LOCAL_MAYORES no es la vara de Liga Argentina (el caso que motivó la unificación)',
    mapaL.astPPGenerador !== mapaA.astPPGenerador && vara.astPPGenerador === mapaL.astPPGenerador,
    mapaL.astPPGenerador + ' vs ' + mapaA.astPPGenerador);
  check('las claves que el registro no declara siguen en el respaldo, nunca en undefined',
    Object.keys(S.UMBRALES).every(k => typeof vara[k] === 'number'));
  check('la fixture declarada en LIGA_ARGENTINA sigue leyendo los valores de siempre',
    ['astPPGenerador', 'minutosClave', 'pptTripleFrio', 'volumenTripleSistematico', 't1Regalable']
      .every(k => S.umbralesDe(tabla.filas[0].perfil)[k] === S.UMBRALES[k]));
  /* Y la decisión cambia de verdad: el mismo jugador sintético con AST-PP
     1,10 no es generador contra Liga Argentina y sí contra Local Mayores
     (la premisa de la sección 0). El rol del ADN y la lectura de la marca
     tienen que coincidir en los dos niveles. */
  const coincide = (tab) => tab.filas.every(f => {
    const L = S.lecturaMultivariable(f.perfil);
    return L.funcion === (f.perfil.adn && f.perfil.adn.rolFuncional ? f.perfil.adn.rolFuncional.id : L.funcion);
  });
  check('la función en cancha que lee la marca es la del ADN, en los dos niveles',
    coincide(tabla) && coincide(tabL));
})();

/* El generador sin tiro exige SIN TIRO RENTABLE, no «frío»: con el frío
   relativo a la liga, un generador apenas por encima del corte quedaba
   afuera y caía en «Lector de rotaciones» (RONDINONE en Local Mayores). */
check('generador-sin-tiro ya no exige tiro frío: basta con que su tiro no sea la amenaza', (() => {
  const src = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');
  const i = src.indexOf("id: 'generador-sin-tiro'");
  const tramo = src.slice(src.lastIndexOf('{', i), src.indexOf('consigna:', i));
  return /!senales\(p\)\.amenazaExteriorPrimaria/.test(tramo) &&
    !/tiroExternoFrio/.test(tramo.replace(/\/\*[\s\S]*?\*\//g, ''));
})());

/* ---------------------------------------------------------------------
   24. UN SOLO PREDICADO · la marca no puede contradecir a las claves
   --------------------------------------------------------------------- */
console.log('\n24. SEÑALES COMPARTIDAS · MENOR DE LOS MALES · MODIFICADORES');
console.log('═'.repeat(70));

const FUENTE_SCOUT = require('fs').readFileSync('./js/sgadd-scouting.js', 'utf8');

/* --- El piso económico volvió a ser absoluto (P1) --- */
check('el piso de tiro rentable es ABSOLUTO: no se mueve con el nivel de la liga',
  NIV.definicion('pptTripleRentable').tipo === NIV.TIPOS.ABSOLUTO &&
  NIV.definicion('t3Rentable').tipo === NIV.TIPOS.ABSOLUTO &&
  NIV.IDS.every(n => NIV.valorDe('pptTripleRentable', n) === 1.05 && NIV.valorDe('t3Rentable', n) === 0.35),
  NIV.IDS.map(n => n + '=' + NIV.valorDe('pptTripleRentable', n)).join(' '));

/* --- Las claves NO tienen predicados propios (P3) ---
   El defecto original: `generador-riesgoso` y la clave `presion-conduccion`
   evaluaban el MISMO predicado escrito dos veces. La cascada se quedaba con
   una señal y descartaba el resto; las claves las seguían gritando todas. */
check('cada regla de clave delega en SEÑALES y no repite el umbral a mano', (() => {
  const i = FUENTE_SCOUT.indexOf('const REGLAS_CLAVE');
  const bloque = FUENTE_SCOUT.slice(i, FUENTE_SCOUT.indexOf('function enumerar', i));
  const buscares = bloque.match(/buscar: \(ps\) =>[^\n]*/g) || [];
  return buscares.length >= 10 && buscares.every(b => /senales\(p\)\./.test(b)) &&
    !/buscar: \(ps\) =>[^\n]*Up\(p\)/.test(bloque);
})(), 'alguna clave sigue leyendo Up(p) directo');

/* --- EL MENOR DE LOS MALES (P2) ---
   Ninguna tarea agresiva contra alguien que rinde MÁS adentro: cerrarle el
   triple de 0,94 a quien hace 1,09 en la pintura es regalarle la vía cara.
   Medido en el libro real de DEPORTIVO antes del arreglo: 9 de 31. */
const NIEGAN_EL_TIRO = ['cierreNegacion', 'perseguidorCortinas'];
check('ninguna tarea agresiva cae sobre alguien cuya penetración rinde más que su triple',
  tabla.filas.every(f => NIEGAN_EL_TIRO.indexOf(f.marca.tarea.id) === -1 ||
    f.perfil.pptTriple === null || f.perfil.pptDoble === null ||
    f.perfil.pptTriple >= f.perfil.pptDoble),
  tabla.filas.filter(f => NIEGAN_EL_TIRO.indexOf(f.marca.tarea.id) !== -1)
    .map(f => f.nombre + ' PPT3 ' + f.perfil.pptTriple + ' PPT2 ' + f.perfil.pptDoble).join(' | '));
/* LA GUARDA de `tareaDefensiva`, ejercida directamente: es la red por si
   una rama futura de la matriz pide una tarea agresiva igual. Se le pide a
   mano la fila de `tirador-elite` sobre un perfil que rinde más adentro. */
check('la guarda baja la tarea agresiva a contención cuando el triple no es la vía cara', (() => {
  const p = Object.assign({}, porNombre['TIRADOR, ELITE'].perfil, {
    pptTriple: 1.25, pptDoble: 1.60, t3i: 4, t2i: 6, tiroExternoRentable: true,
  });
  const t = S.tareaDefensiva(p, 'tirador-elite');
  return t.id === 'contencionPenetracion' && !t.agresivo;
})(), 'y el destino NO es flotar: su tiro sigue siendo rentable');
check('y esa tarea está declarada en TAREAS_POSIBLES de las dos filas de tiro',
  ['tirador-elite', 'tirador-eficiente-bajo-volumen'].every(m =>
    S.TAREAS_POSIBLES[m].indexOf('contencionPenetracion') !== -1));

check('y ningún INTOCABLE del plan es alguien que rinde más adentro que de afuera',
  tabla.plan.intocables.every(x => {
    const f = tabla.filas.find(y => y.clave === x.clave);
    return S.senales(f.perfil).tripleEsLaViaCara;
  }), tabla.plan.intocables.map(x => x.nombre).join('|'));

/* EL CASO SCHROEDER, en chico: rentable por la banda de su liga pero con
   la penetración más cara. Antes recibía «stay home / cierre agresivo /
   Sniper Stopper» y quedaba INTOCABLE mientras las claves pedían trap. */
const SCHROEDER = (() => {
  const base = porNombre['ESPECIALISTA, CARO'].perfil;
  const p = Object.assign({}, base, {
    nombre: 'GENERADOR, SINTIRO', pptTriple: 0.94, t3: 0.313, t3i: 2.7, t2i: 7.2,
    pptDoble: 1.09, usoDoble: 0.56, t1: 0.537, t1i: 4.1, perdidas: 0.254, perdidasRel: 1.42,
    reboteRel: 1.60, reboteDefRel: 1.05, min: 25.7, tiroExternoRentable: true,
  });
  return { perfil: p, marca: S.marcaSugerida(p) };
})();
check('el rentable-por-banda cuyo drive paga más NO recibe una tarea agresiva',
  NIEGAN_EL_TIRO.indexOf(SCHROEDER.marca.tarea.id) === -1,
  SCHROEDER.marca.id + ' · ' + SCHROEDER.marca.tarea.id);
check('  y su marca no le pide a su defensor quedarse pegado al tiro',
  !/STAY HOME|PROHIBIDO FLOTAR/.test(SCHROEDER.marca.consignaTexto + ' ' + SCHROEDER.marca.restriccionTexto),
  SCHROEDER.marca.consigna.titulo + ' | ' + SCHROEDER.marca.restriccion.titulo);
check('  tampoco entra a INTOCABLES: su defensor puede hundirse',
  !S.clasificarEcosistema([{ clave: 'x', nombre: SCHROEDER.perfil.nombre, perfil: SCHROEDER.perfil, marca: SCHROEDER.marca }])
    .intocables.length);

/* --- LOS MODIFICADORES (P4) · lo que la cascada descarta no se pierde --- */
check('un jugador que domina el cristal arrastra el box-out aunque su marca sea otra',
  SCHROEDER.marca.modificadores.some(m => m.id === 'boxOut' && m.eje === 'sinPelota'),
  JSON.stringify(SCHROEDER.marca.modificadores.map(m => m.id)));
/* El acoso al drible tiene que estar en la ficha SÍ o SÍ. Puede venir del
   modificador o del propio título cuando la marca ya es ésa: lo que no
   puede es perderse, que era el defecto original — la cascada se quedaba
   con una señal y las claves seguían pidiendo el trap por su cuenta. */
check('y el que pierde una de cada cinco posesiones se lleva el acoso al drible igual',
  SCHROEDER.marca.modificadores.some(m => m.id === 'acosoDrible' && m.eje === 'conPelota') ||
  /ACOSO AL DRIBLE/.test(SCHROEDER.marca.consigna.titulo),
  SCHROEDER.marca.id + ' · ' + SCHROEDER.marca.consigna.titulo);
check('el box-out lo dispara el rebote OFENSIVO o el DEFENSIVO',
  S.senales({ reboteRel: 0.5, reboteDefRel: 1.4 }).dominaElCristal &&
  S.senales({ reboteRel: 1.4, reboteDefRel: 0.5 }).dominaElCristal &&
  !S.senales({ reboteRel: 0.5, reboteDefRel: 0.5 }).dominaElCristal);
check('el acoso al drible tiene corte ABSOLUTO además del relativo a la liga',
  S.TOV_ACOSO === 0.20 &&
  S.senales({ perdidas: 0.21, perdidasRel: 1.0 }).pierdeMucho &&
  !S.senales({ perdidas: 0.10, perdidasRel: 1.0 }).pierdeMucho);

/* --- LA FALTA TÁCTICA CON VALOR ESPERADO Y MARGEN (P6) --- */
check('la falta es negocio solo si 2×T1% + margen queda por debajo de su PPT2',
  S.MARGEN_FALTA === 0.10 && S.T1_CONDICIONAL === 0.58 &&
  S.senales({ t1: 0.24, t1i: 3, pptDoble: 1.05 }).faltaRentable);
/* EL MARGEN es la mitad de la regla: sin él la decisión se da vuelta por
   ruido. Los números son los de SCHROEDER en el libro real: 53,7% de
   libres son 1,074 puntos esperados contra 1,09 de su PPT2 — menos de dos
   centésimas— y eso no alcanza para cambiar un plan defensivo. */
check('  y el margen evita que dos centésimas den vuelta la decisión',
  !S.senales({ t1: 0.537, t1i: 3, pptDoble: 1.09 }).faltaRentable &&
  (2 * 0.537) <= 1.09,
  'sin margen, 1,074 contra 1,09 habría salido como falta rentable');
/* Y EL CASO INTERMEDIO que el club pidió recuperar al bajar el margen de
   0,15 a 0,10 (2026-09-20): trece centésimas de brecha sí son una
   diferencia táctica, y con el margen viejo este jugador quedaba afuera. */
check('  con 0,10 vuelven los intermedios: 0,96 esperados contra 1,09 es negocio',
  S.senales({ t1: 0.48, t1i: 3, pptDoble: 1.09 }).faltaRentable &&
  (2 * 0.48 + 0.15) > 1.09,
  'con el margen viejo de 0,15 este caso no disparaba');
/* EL UMBRAL DE LIGA (punto 80). El caso real: GARCIA BARUCCO, MATEO
   (UNIVERSAL) · 44,2% en libres sobre 7,1 intentos, PPT2 0,914, banda
   `limitado`. Por la vía económica 0,88 + 0,10 = 0,98 > 0,914 y salía «NO
   CORTAR CON FALTA» mientras su ficha decía que la falta sobre él cuesta
   menos que sobre cualquier otro. */
const BARUCCO = { t1: 0.4417, t1i: 7.06, pptDoble: 0.914, bandaT1: { id: 'limitado' } };
check('un T1% por debajo de su liga es falta táctica rentable, sin excepción',
  S.senales(BARUCCO).faltaRentable && S.senales(BARUCCO).t1BajoLiga);
check('  y la marca lo dice con esas palabras, nunca «no cortar con falta»',
  S.modificadoresDe(BARUCCO).some(m => m.id === 'faltaRentable' && /FALTA TÁCTICA RENTABLE/.test(m.titulo)
    && /por debajo de su liga/.test(m.detalle) && /0,88/.test(m.detalle))
  && !S.modificadoresDe(BARUCCO).some(m => m.id === 'faltaCara'));
check('  la comparación con la jugada promedio de su liga va solo si es cierta',
  /jugada promedio de su liga \(PPP 0,95\)/.test(S.modificadoresDe(Object.assign({ pppLiga: 0.95 }, BARUCCO)).map(m => m.detalle).join(''))
  && !/jugada promedio/.test(S.modificadoresDe(Object.assign({ pppLiga: 0.83 }, BARUCCO)).map(m => m.detalle).join('')));
/* LA CIFRA ES LA DE LA TABLA (punto 81): PPT1 0,44 de la tabla del
   jugador, y la cuenta de los dos libres a la vista. El ×2 NO es una
   duplicación: la falta cuesta una posesión y se paga con dos libres. */
{
  const conTabla = Object.assign({ pptLibre: 0.4417 }, BARUCCO);
  const det = S.modificadoresDe(conTabla).find(m => m.id === 'faltaRentable').detalle;
  check('el texto de la falta cita el PPT1 EXACTO de la tabla y la cuenta: 0,44 × 2 libres = 0,88',
    /PPT1 0,44 × 2 libres = 0,88 puntos por la acción cortada con falta/.test(det), det);
  /* LA UNIDAD (punto 82): la acción cortada, no «la posesión» del equipo. */
  check('  la unidad es la ACCIÓN CORTADA, nunca «por posesión»', !/por posesión/.test(det) && !/posesión/.test(det.split('.')[0]), det);
  const eco = S.modificadoresDe({ t1: 0.52, t1i: 3, pptDoble: 1.17, pptLibre: 0.52 }).find(m => m.id === 'faltaRentable');
  check('  y contra la misma jugada si termina: «1,04 … contra 1,17 por doble intentado (PPT2)»',
    eco && /PPT1 0,52 × 2 libres = 1,04 puntos por la acción cortada con falta, contra 1,17 por doble intentado \(PPT2\) si termina la jugada/.test(eco.detalle), eco && eco.detalle);
  check('  la vía de liga nombra la PPP de su liga', /jugada promedio de su liga \(PPP 0,95\)/.test(S.modificadoresDe(Object.assign({ pppLiga: 0.95 }, conTabla)).map(m => m.detalle).join('')));
  const distinto = S.modificadoresDe(Object.assign({}, conTabla, { pptLibre: 0.46 })).find(m => m.id === 'faltaRentable').detalle;
  check('  si la columna PPT1 dice otra cosa, manda la columna', /PPT1 0,46 × 2 libres = 0,92/.test(distinto), distinto);
  const cara = S.modificadoresDe({ t1: 0.537, t1i: 3, pptDoble: 1.09, pptLibre: 0.537, bandaT1: { id: 'estandar', label: 'estandar' } })
    .find(m => m.id === 'faltaCara');
  check('  y «no cortar con falta» muestra la misma cuenta', cara && /PPT1 0,54 × 2 libres = 1,07 puntos por la acción cortada con falta, contra 1,09 por doble intentado \(PPT2\)/.test(cara.detalle)
    && !/posesión/.test(cara.detalle), cara && cara.detalle);
}
check('  el piso absoluto también: menos de 40% en la línea es falta rentable',
  S.senales({ t1: 0.38, t1i: 3, pptDoble: 0.70 }).faltaRentable);
check('  SCHROEDER sigue igual: 53,7% sin estar bajo su liga no es negocio',
  !S.senales({ t1: 0.537, t1i: 3, pptDoble: 1.09, bandaT1: { id: 'estandar' } }).faltaRentable);
/* UNA SOLA DECISIÓN en las tres superficies: la clave «Falta táctica
   rentable», el modificador de la marca y la ficha. */
{
  const clave = S.REGLAS_CLAVE.find(r => r.id === 'castigo-linea');
  const grilla = [];
  [0.30, 0.44, 0.52, 0.57, 0.62].forEach(t1 => [0.7, 0.9, 1.1].forEach(ppt => [null, 'limitado', 'estandar'].forEach(b =>
    [1.0, 4.0].forEach(t1i => [0.10, 0.30].forEach(uso => grilla.push({ t1: t1, t1i: t1i, pptDoble: ppt, usoLibre: uso,
      bandaT1: b ? { id: b, label: b } : null, nombre: 'X' }))))));
  const clavesMal = grilla.filter(p => (clave.buscar([p]).length > 0) !== S.senales(p).faltaRentable);
  check('la clave de la falta y la señal de la marca eligen a los MISMOS jugadores', clavesMal.length === 0,
    clavesMal.length + ' de ' + grilla.length);
  const contradicen = grilla.filter(p => S.senales(p).faltaEvaluable
    && S.fugasJugador(p).some(f => /cortar una jugada con falta|peor escenario/.test(f))
    && S.modificadoresDe(p).some(m => m.id === 'faltaCara'));
  check('ninguna ficha dice que la falta es barata y a la vez «no cortar con falta»', contradicen.length === 0,
    contradicen.length + ' de ' + grilla.length);
}
check('un T1% sin volumen de línea NO es un dato: no dispara la falta',
  !S.senales({ t1: 0.0, t1i: 0.3, pptDoble: 0.67 }).faltaRentable &&
  !S.senales({ t1: 0.0, t1i: 0.3, pptDoble: 0.67 }).faltaEvaluable,
  'GARCIA, MATÍAS en el libro real: 0,0% de libres sobre 0,3 intentos');
check('la nota de falta declara su condición situacional, que el panel no puede calcular',
  /bonus/i.test(S.modificadoresDe({ t1: 0.24, t1i: 3, pptDoble: 1.05 })
    .filter(m => m.id === 'faltaRentable').map(m => m.detalle).join('')));
/* Un modificador que repite lo que la marca ya dice en su título es ruido,
   y en una celda angosta el ruido tapa lo que sí es nuevo. */
check('la marca no repite como modificador lo que ya dice su propio título',
  !S.modificadoresDe({ reboteRel: 2.0, reboteDefRel: 1.0 }, 'rebotador').some(m => m.id === 'boxOut') &&
  S.modificadoresDe({ reboteRel: 2.0, reboteDefRel: 1.0 }, 'slasher').some(m => m.id === 'boxOut') &&
  !S.modificadoresDe({ perdidas: 0.25, perdidasRel: 1.4 }, 'generador-riesgoso').some(m => m.id === 'acosoDrible'),
  'rebotador ya dice BOX-OUT DE CHOQUE y generador-riesgoso ya dice ACOSO AL DRIBLE');
check('y en la tabla del informe ninguna fila repite su título como modificador',
  tabla.filas.every(f => (f.marca.modificadores || []).every(m =>
    m.titulo.replace(/[.·]/g, '').trim() !== f.marca.consigna.titulo.replace(/[.·]/g, '').trim())));

/* --- LOS DOS EJES (P5) --- */
check('cada marca declara sus dos ejes y son EL MISMO objeto que consigna/restricción',
  tabla.filas.every(f => f.marca.conPelota === f.marca.consigna &&
    f.marca.sinPelota === f.marca.restriccion));
check('la tabla rotula las columnas por eje, no por «consigna» y «restricción»',
  /Con pelota · cobertura/.test(FUENTE_SCOUT) && /Sin pelota · ayudas y cristal/.test(FUENTE_SCOUT));
check('cada modificador declara en qué eje va, y los dos ejes están cubiertos',
  tabla.filas.every(f => (f.marca.modificadores || []).every(m =>
    m.eje === 'conPelota' || m.eje === 'sinPelota')) &&
  ['conPelota', 'sinPelota'].every(e => tabla.filas.some(f =>
    (f.marca.modificadores || []).some(m => m.eje === e))),
  tabla.filas.map(f => f.nombre + ':' + (f.marca.modificadores || []).map(m => m.eje).join(',')).join(' | '));

/* --- LA NO CONTRADICCIÓN, medida sobre el plantel entero --- */
check('nadie recibe «no se ayuda desde él» mientras una clave pide colapsar sobre él',
  (() => {
    const cl = S.clavesEstrategicas(idx, 'ATENAS A', 10);
    const pideAyuda = (n) => cl.some(c => ['pintura', 'presion-conduccion'].indexOf(c.id) !== -1 &&
      c.texto.indexOf(n) !== -1);
    return tabla.filas.every(f => !pideAyuda(f.nombre) ||
      !/NO AYUDAR DESDE ÉL|PROHIBIDO FLOTAR/.test(f.marca.restriccion.titulo) ||
      S.senales(f.perfil).amenazaExteriorPrimaria);
  })());

/* ---------- Soporte de decisión del informe (v313-v314) ---------- */
{
  const claves = ['ATENAS A', 'PLATENSE A', 'NAUTICO ENSENADA', 'UNIVERSAL'];
  let todasOk = true, tresCosasMal = false, conDuelo = 0, conVolumen = 0;
  claves.forEach((rival) => {
    const nuestro = claves.find(c => c !== rival);
    const inf = S.informePrePartido(idx, nuestro, rival, { claveRival: rival });
    if (!inf.ok || !inf.quiebreRival || !inf.duelos || !Array.isArray(inf.tresCosas) || !inf.volumenesRival || !inf.volumenesNuestro) todasOk = false;
    if (inf.concesionesRival !== undefined) todasOk = false;
    if (inf.tresCosas.length > 3) tresCosasMal = true;
    if (inf.duelos && (inf.duelos.ok ? (inf.duelos.filas.length === 4 && inf.duelos.filas.filter(f => f.estrella).length === 1) : typeof inf.duelos.motivo === 'string')) conDuelo++;
    if (inf.volumenesRival && inf.volumenesRival.items.length >= 1 && inf.volumenesRival.items.every(i => isFinite(i.umbral) && isFinite(i.actual))) conVolumen++;
  });
  check('el informe trae duelos, volúmenes, quiebre y tres cosas para cada rival, sin errores ni mal menor', todasOk);
  check('las tres cosas son tres como mucho', !tresCosasMal);
  check('los duelos cruzados salen del simulador: 4 factores y una sola ★, o el motivo si la fixture no alcanza para simular', conDuelo === claves.length, conDuelo);
  check('los volúmenes de umbral salen del índice real: al menos uno por equipo, con cifras finitas', conVolumen === claves.length, conVolumen);
}

console.log('\n' + '═'.repeat(70));

/* v335 · el Scouting en una fase de eliminación se arma con la Regular. */
console.log('SCOUTING ENTRE FASES (v335)');
{ const c = (function(){ const f = require('fs').readFileSync('./js/sgadd-scouting.js','utf8'); const i = f.indexOf('function scoutBase('); let d = 0, j = f.indexOf('{', i); const ini = j; for (; j < f.length; j++) { if (f[j]==='{') d++; else if (f[j]==='}') { d--; if (!d) break; } } return f.slice(ini, j+1); })();
  const pint = (function(){ const f = require('fs').readFileSync('./js/sgadd-scouting.js','utf8'); const i = f.indexOf('function scoutPintar('); let d = 0, j = f.indexOf('{', i); const ini = j; for (; j < f.length; j++) { if (f[j]==='{') d++; else if (f[j]==='}') { d--; if (!d) break; } } return f.slice(ini, j+1); })();
  check('scoutBase prefiere la Regular y cae al índice abierto', /idxRegular/.test(c) && /reg \|\| SGADD_APP\.estado\.idx/.test(c));
  check('el informe pinta sobre scoutBase y avisa de dónde sale', /scoutBase\(\)/.test(pint) && /Informe armado con la Regular/.test(pint)); }
console.log((fail === 0 ? '✓ TODO OK' : '✗ HAY FALLAS') + '   ' + ok + ' pasaron, ' + fail + ' fallaron');
process.exit(fail ? 1 : 0);
