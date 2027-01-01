/* =====================================================================
   SGADD · Scouting pre-partido de equipos

   Réplica calculada en el cliente del informe que el cuerpo técnico ya
   arma a mano antes de cada partido (los PDFs "REPORTE SCOUTING"): un
   cruce A vs B con metadata, matriz de métricas avanzadas contra la liga,
   splits de local/visitante, lectura del ciclo reciente, plan individual
   de marcas y claves estratégicas.

   Dos capas, como el resto del proyecto:
     - SGADD_SCOUT  → motor puro, testeable en Node, sin `document`.
     - UI (globals) → render, se verifica a mano en el navegador.

   Nada acá inventa datos. Todo sale de `idx` (Base Datos E, 4 FACTORES,
   PROMEDIOS E/4F/J). Lo que la planilla no tiene (el fixture: fecha del
   partido y próximo rival programado) es campo manual en la UI, no un
   número estimado — un scouting con una fecha inventada es peor que uno
   sin fecha.
   ===================================================================== */

const SGADD_SCOUT = (function () {
  'use strict';

  /* =====================================================================
     0. CONSTANTES DE ANÁLISIS

     Los umbrales relativos (x veces la mediana de la liga) son la regla
     del proyecto: un 40% de uso en triples es muchísimo en una liga y
     normal en otra. Los absolutos que quedan son los que SÍ son físicos
     del básquet y no dependen de la liga: un 75% de acierto en libres es
     bueno en cualquier lado.
     ===================================================================== */

  const VENTANA_CICLO = 4;          // "últimos N partidos" del informe impreso
  const MIN_PARTIDOS_SUBSET = 1;    // con 0 no hay nada que leer
  const TOP_JUGADORES = 8;          // los que realmente juegan el partido
  const TOP_SEMAFORO = 3;           // "top 3 de cada métrica", pedido del club

  /* Umbrales compartidos con el motor de JUGADORES. Se leen de allá, no se
     copian: un número duplicado es un número que en algún momento va a
     quedar distinto en cada archivo y a etiquetar al mismo jugador de dos
     formas — exactamente el bug que este módulo cerró. */
  const COMPARTIDOS = (function () {
    if (typeof JUGADORES_UMBRALES !== 'undefined') return JUGADORES_UMBRALES;
    try { return require('./sgadd-jugadores.js').JUGADORES_UMBRALES; } catch (e) { return {}; }
  })();

  /* Umbrales del plan individual. */
  const U = {
    /* Recalibrado contra la liga real. La concentración es
       `PLAYS del jugador / Σ PLAYS del plantel COMPLETO`, y con planteles
       de 14 a 22 jugadores el techo matemático es bajo: medido sobre las
       96 fichas, mediana 0,092 · p90 0,157 · máximo 0,228, y en 10 de los
       12 equipos el jugador MÁS usado no llegaba a 0,20.

       O sea que con el umbral viejo la regla no podía activarse jamás en
       la mayoría de los equipos — ese era el bloqueo real de
       `volumen-sin-eficiencia` (P-4), no el orden de la cascada. Con 0,15
       (≈ p88) marca al eje real del ataque: 15 de 96, uno o dos por
       equipo. */
    concentracionAlta: 0.15,   // ≥15% de los plays del equipo = eje del ataque
    pptTripleElite: 1.20,      // 1,20 pts por triple intentado = hay que cerrarlo
    pptTriplePobre: 0.90,      // por debajo de 0,90 conviene regalárselo
    usoLibreAlto: 0.10,        // 10% de sus plays terminan en la línea
    t1Confiable: 0.75,         // no mandarlo a la línea
    t1Pobre: 0.60,             // castigable, pero NO con falta sistemática
    perdidasAltas: 1.25,       // x la mediana de la liga → presionable

    /* --- Compartidos con el rol funcional (sgadd-jugadores.js) --- */
    usoTripleAlto: COMPARTIDOS.usoTripleAlto,
    reboteOfensivoAlto: COMPARTIDOS.reboteOfensivoAlto,
    pptDobleAlto: COMPARTIDOS.pptDobleAlto,
    minutosClave: COMPARTIDOS.minutosClave,
    mezclaTripleaPerimetral: COMPARTIDOS.mezclaTripleaPerimetral,
    mezclaTripleInterior: COMPARTIDOS.mezclaTripleInterior,
    reboteInterior: COMPARTIDOS.reboteInterior,
    astPPGenerador: COMPARTIDOS.astPPGenerador,
    astVolumenGenerador: COMPARTIDOS.astVolumenGenerador,

    /* --- Falta táctica: criterio restrictivo a propósito ---
       Mandar a la línea es la excepción, no el plan. Solo con un T1%
       realmente malo (< 40%) Y volumen interno: al que tira 45% de libres
       igual le estás dando 0,90 puntos por posesión, que es más de lo que
       vale una posesión promedio en estas ligas. */
    t1Regalable: 0.40,
    usoDobleInterno: 0.45,

    /* --- Pisos de tiro externo ---
       Estos SÍ son absolutos porque son economía del básquet, no de la
       liga: 1,05 pts por triple intentado supera el valor de una posesión
       promedio en cualquier categoría, así que a ese tirador no se le
       flota ni aunque sea el peor de su liga. Se combinan con la banda
       contextual: hace falta que se cumpla el piso duro O que esté por
       encima de la liga. */
    pptTripleRentable: 1.05,   // por encima de esto, prohibido flotar
    t3Rentable: 0.35,
    pptTripleFrio: 0.88,       // por debajo, se le contesta sin desarmar
    t3Frio: 0.30,
    /* Volumen mínimo de triples por partido para considerarlo "tirador
       sistemático". Debajo de esto la muestra no alcanza para una regla. */
    volumenTripleSistematico: 2.5,
    /* Cuánto de los triples del equipo tiene que concentrar para que su
       tiro sea "la vía principal de ataque" y quede prohibido invitarlo. */
    viaPrincipalTriple: 0.25,
  };

  /* LOS UMBRALES QUE RIGEN PARA UN JUGADOR · unificados con el ADN
     (2026-09-19). Hasta acá las reglas de marca leían este mapa `U` fijo,
     calibrado contra Liga Argentina, mientras las etiquetas del mismo
     jugador —rol funcional, arquetipos— ya se adaptaban al nivel de su
     competencia: en una categoría Local Mayores el mismo informe decía
     «Generador» con AST-PP ≥ 0,79 en la ficha y lo exigía ≥ 1,40 para la
     marca. Dos varas para lo mismo.

     Ahora manda el mapa que el motor de JUGADORES resolvió para ESTE
     índice (`p.U`, ver `jugadoresUmbrales`): las 32 claves del registro de
     niveles, incluidas las propias de scouting. `U` queda como RESPALDO:
     para un perfil armado a mano, sin índice, o sin el registro cargado.
     Se funde por encima de `U` y no lo reemplaza, así una clave que el
     registro no declare nunca queda en `undefined` —una comparación
     contra `undefined` es siempre falsa y apagaría la regla en silencio. */
  const U_FUNDIDO = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function Up(p) {
    const a = p && p.U;
    if (!a || a === COMPARTIDOS) return U;
    if (U_FUNDIDO && U_FUNDIDO.has(a)) return U_FUNDIDO.get(a);
    const m = Object.assign({}, U, a);
    if (U_FUNDIDO) U_FUNDIDO.set(a, m);
    return m;
  }

  /* =====================================================================
     BANDAS CONTEXTUALES CONTRA LA LIGA

     Ninguna decisión táctica individual se toma solo contra un umbral
     absoluto: primero se mide cuánto se desvía el jugador de la media de
     jugadores calificados de ESTA liga. Un PPT3 de 1,05 es de élite en una
     liga y del montón en otra; el umbral fijo miente al cambiar de
     categoría, el z-score no.

     Se usa media/desvío (no percentil) porque las reglas del pedido están
     expresadas en sigmas, y porque el percentil comprime los extremos:
     entre el 1° y el 3° de la liga puede haber medio punto de PPT3 y los
     tres caer en "percentil 95".
     ===================================================================== */

  const BANDAS = [
    { id: 'elite', z: 1.2, label: 'Muy por encima de la liga', tono: 'muy-alto' },
    { id: 'superior', z: 0.5, label: 'Por encima de la liga', tono: 'alto' },
    { id: 'estandar', z: -0.5, label: 'En el promedio de la liga', tono: 'medio' },
    { id: 'limitado', z: -1.2, label: 'Por debajo de la liga', tono: 'bajo' },
    { id: 'fuga', z: -Infinity, label: 'Muy por debajo de la liga', tono: 'muy-bajo' },
  ];

  /** Media y desvío de una métrica sobre los jugadores calificados. */
  function statLiga(idx, metrica) {
    const vals = (idx.liga.distribucionesJ && idx.liga.distribucionesJ[metrica]) || [];
    if (vals.length < 3) return null;
    const media = vals.reduce((a, v) => a + v, 0) / vals.length;
    const varianza = vals.reduce((a, v) => a + (v - media) * (v - media), 0) / vals.length;
    return { media: media, desvio: Math.sqrt(varianza), n: vals.length };
  }

  /**
   * Ubica un valor en las cinco bandas contextuales. `invertida` da vuelta
   * el signo del z (en %TOV, menos es mejor), para que "elite" signifique
   * siempre lo mismo: mejor que la liga.
   */
  function bandaLiga(idx, metrica, valor, invertida) {
    const s = statLiga(idx, metrica);
    if (s === null || nn(valor) === null || s.desvio === 0) return null;
    const z = ((valor - s.media) / s.desvio) * (invertida ? -1 : 1);
    const b = BANDAS.find(d => z >= d.z);
    return { id: b.id, label: b.label, tono: b.tono, z: z, media: s.media, desvio: s.desvio, n: s.n };
  }

  /** ¿La banda está por encima del estándar de la liga? */
  function porEncima(b) { return !!b && (b.id === 'elite' || b.id === 'superior'); }
  /** ¿Por debajo? */
  function porDebajo(b) { return !!b && (b.id === 'limitado' || b.id === 'fuga'); }

  /* =====================================================================
     SEÑALES · UN SOLO PREDICADO PARA LA MARCA Y PARA LAS CLAVES

     El defecto que esto cierra (auditoría del 2026-09-20, caso SCHROEDER ·
     ATENAS 'A'): `REGLAS_CLAVE` es MULTI-etiqueta —devuelve todas las
     reglas que el jugador activa— y `PERFILES_MARCA` es una CASCADA
     EXCLUYENTE que se queda con la primera y descarta el resto en
     silencio. Los predicados estaban escritos DOS VECES, uno en cada
     sección, así que el informe podía decir «stay home, prohibido flotar»
     en la tabla de marcas y «trap y acoso al drible» en las claves sobre
     el mismo jugador, en la misma hoja. Medido sobre el libro real de
     DEPORTIVO: 14 de 206 fichas contradichas.

     Ahora las dos secciones leen de acá. Un mismo hecho produce una misma
     instrucción, y lo que la cascada descarta no se pierde: vuelve como
     MODIFICADOR de la marca (ver `modificadoresDe`).

     Es la misma lección del rol funcional duplicado (punto 8 del
     CLAUDE.md): un número escrito dos veces termina distinto.
     ===================================================================== */

  /* Volumen mínimo para que una vía de ataque entre a la comparación de
     valor esperado. Sin piso, un jugador con un triple en todo el torneo
     tendría «la vía más cara» en el triple. */
  const VOL_MIN_TRIPLE = 1.0;   // triples por partido
  const VOL_MIN_DOBLE = 2.0;    // dobles por partido
  const VOL_MIN_LIBRE = 1.5;    // libres por partido

  /* %TOV absoluto que dispara el acoso al drible, ADEMÁS del relativo a la
     liga que ya existía. Pedido del club (2026-09-20): perder una de cada
     cinco posesiones es presionable en cualquier categoría, aunque la liga
     entera pierda mucho y el relativo no lo marque. */
  const TOV_ACOSO = 0.20;

  /* FALTA TÁCTICA · el techo de la banda condicional y el margen.
     `2 × T1%` son los puntos esperados de mandarlo a la línea; si eso es
     menor que lo que rinde terminando la jugada (PPT2), la falta es
     negocio. El MARGEN existe porque sin él la decisión se da vuelta por
     ruido: medido en el caso Schroeder, 1,07 contra 1,09 — dos centésimas
     no son una diferencia táctica.

     BAJÓ DE 0,15 A 0,10 a pedido del club (2026-09-20). Con 0,15 la marca
     `castigable-en-la-linea` quedaba en 1 de 206 fichas del libro real:
     protegía del automatismo pero se comía también los casos intermedios,
     que son justamente los que el DT quiere ver. Con 0,10 sigue haciendo
     falta una brecha REAL —el caso Schroeder, 1,07 contra 1,09, sigue sin
     disparar— y vuelven los que rinden claramente más adentro de lo que
     rinden en la línea. El margen no puede bajar a cero: ahí la decisión
     la toma el redondeo. */
  const T1_CONDICIONAL = 0.58;
  const MARGEN_FALTA = 0.10;

  /**
   * Las lecturas que la marca y las claves comparten. Función PURA: recibe
   * el perfil ya calculado y no toca el índice.
   *
   * Cada campo contesta UNA pregunta de cancha, no una métrica suelta.
   */
  function senales(p) {
    const q = p || {};
    const U_ = Up(q);
    const vias = [];
    if (nn(q.t3i) !== null && q.t3i >= VOL_MIN_TRIPLE && nn(q.pptTriple) !== null) {
      vias.push({ id: 'triple', valor: q.pptTriple, label: 'el triple' });
    }
    if (nn(q.t2i) !== null && q.t2i >= VOL_MIN_DOBLE && nn(q.pptDoble) !== null) {
      vias.push({ id: 'doble', valor: q.pptDoble, label: 'la penetración o el poste' });
    }
    if (nn(q.t1i) !== null && q.t1i >= VOL_MIN_LIBRE && nn(q.t1) !== null) {
      vias.push({ id: 'linea', valor: 2 * q.t1, label: 'la línea' });
    }
    vias.sort((a, b) => b.valor - a.valor);

    /* EL DESEMPATE POR VALOR ESPERADO. Con `>=` el empate se resuelve a
       favor del triple: cerrar el perímetro es la decisión conservadora y
       es lo que el informe venía haciendo, así que un empate exacto no
       cambia de comportamiento. */
    const tripleEsLaViaCara = nn(q.pptTriple) !== null && nn(q.pptDoble) !== null
      ? q.pptTriple >= q.pptDoble
      : true;

    /* LA AMENAZA EXTERIOR PRIMARIA · el gate que reemplaza a
       `tiroExternoRentable` a secas en todo lo que ORDENA perseguir el
       tiro. Dos condiciones: que el tiro pague (economía o banda de liga)
       y que sea SU vía más cara. Cerrarle el triple de 0,94 a alguien que
       rinde 1,09 adentro es regalarle la vía buena — medido: 9 de 31
       asignaciones agresivas del libro real estaban invertidas. */
    const amenazaExteriorPrimaria = !!q.tiroExternoRentable && tripleEsLaViaCara;

    const min = nn(q.min);
    const minClave = min !== null && min >= U_.minutosClave;

    return {
      vias: vias,
      viaCara: vias.length ? vias[0] : null,
      tripleEsLaViaCara: tripleEsLaViaCara,
      amenazaExteriorPrimaria: amenazaExteriorPrimaria,

      /* Eje del ataque: concentra los plays del equipo. */
      ejeDelAtaque: nn(q.concentracion) !== null && q.concentracion >= U_.concentracionAlta,

      /* Su triple es caro de verdad y lo tira seguido. */
      castigaDeTresCaro: nn(q.usoTriple) !== null && nn(q.pptTriple) !== null &&
        q.usoTriple >= U_.usoTripleAlto && q.pptTriple >= U_.pptTripleElite,

      /* Tira mucho de afuera y no rinde: es el tiro que conviene conceder. */
      invitableAlTriple: nn(q.usoTriple) !== null && nn(q.pptTriple) !== null &&
        q.usoTriple >= U_.usoTripleAlto && q.pptTriple <= U_.pptTriplePobre && minClave,

      /* Castiga adentro y termina ahí la mayoría de sus ataques. */
      colapsaLaPintura: nn(q.pptDoble) !== null && nn(q.usoDoble) !== null &&
        q.pptDoble >= U_.pptDobleAlto && q.usoDoble >= 0.40,

      /* Pérdidas: el absoluto del club O el relativo a la liga. */
      pierdeMucho: (nn(q.perdidas) !== null && q.perdidas >= TOV_ACOSO) ||
        (nn(q.perdidasRel) !== null && q.perdidasRel >= U_.perdidasAltas),
      presionable: ((nn(q.perdidas) !== null && q.perdidas >= TOV_ACOSO) ||
        (nn(q.perdidasRel) !== null && q.perdidasRel >= U_.perdidasAltas)) && minClave,

      /* CRISTAL · dos lecturas, a propósito distintas. La OFENSIVA es la
         que decide la marca `rebotador` y el grupo del plan: son las
         segundas chances que nos cuestan puntos. La TOTAL (ofensivo o
         defensivo) dispara el modificador de box-out, porque el defensor
         que no puede rotar es el de cualquiera que domine el vidrio. */
      cristalOfensivo: nn(q.reboteRel) !== null && q.reboteRel >= U_.reboteOfensivoAlto,
      dominaElCristal: (nn(q.reboteRel) !== null && q.reboteRel >= U_.reboteOfensivoAlto) ||
        (nn(q.reboteDefRel) !== null && q.reboteDefRel >= U_.reboteOfensivoAlto),

      /* Manos: condiciona NUESTRO manejo. */
      robaBalones: porEncima(q.bandaPr) && minClave,

      /* LÍNEA DE LIBRES · las dos caras, que nunca pueden apuntar al mismo.
         `faltaRentable` es económica y por jugador: los puntos esperados de
         mandarlo a la línea contra lo que rinde si termina la jugada. */
      protegeLaLinea: nn(q.usoLibre) !== null && nn(q.t1) !== null &&
        q.usoLibre >= U_.usoLibreAlto && q.t1 >= U_.t1Confiable,
      regalableEnLaLinea: nn(q.usoLibre) !== null && nn(q.t1) !== null &&
        q.usoLibre >= U_.usoLibreAlto && q.t1 <= U_.t1Pobre,
      /* CON VOLUMEN DE LÍNEA, o el T1% no es un dato. Sin la guarda, un
         jugador que casi no va a la línea sale con «T1% 0,0% → la falta es
         negocio»: el cero no dice que falle los libres, dice que no los
         tiró (la distinción del punto 3 del CLAUDE.md, tercera vez que
         aparece en el proyecto). Medido: GARCIA, MATÍAS en el libro real. */
      /* LA FALTA ES NEGOCIO POR DOS VÍAS (punto 80). La económica de
         siempre —la línea vale menos que lo que rinde si termina la
         jugada— y la de LIGA: un T1% bajo su umbral de liga es la falta
         táctica rentable, sin excepción. Antes solo corría la primera y un
         44 % en libres con un PPT2 flojo salía «NO CORTAR CON FALTA»
         mientras su ficha decía que la línea es su peor escenario. */
      t1BajoLiga: nn(q.t1) !== null && (q.t1 < U_.t1Regalable || porDebajo(q.bandaT1)),
      faltaRentable: nn(q.t1) !== null && nn(q.t1i) !== null && q.t1i >= VOL_MIN_LIBRE &&
        q.t1 < T1_CONDICIONAL && (
          (nn(q.pptDoble) !== null && (2 * q.t1 + MARGEN_FALTA) <= q.pptDoble)
          || q.t1 < U_.t1Regalable || porDebajo(q.bandaT1)),
      faltaEvaluable: nn(q.t1) !== null && nn(q.t1i) !== null &&
        q.t1i >= VOL_MIN_LIBRE && q.t1 < T1_CONDICIONAL,

      /* El que lanza lo justo para que importe y no lo justo para perseguirlo. */
      concesionPerimetral: !!q.tiroExternoOcasionalFrio && minClave,
      minutosClave: minClave,
    };
  }

  /* =====================================================================
     ROLES FUNCIONALES — sin posiciones tradicionales

     Cascada excluyente, del rol que más condiciona el plan al que menos.
     Cada test cruza CUATRO fuentes, no una sola métrica:
       1. la ficha de la pestaña JUGADORES (arquetipos ya calculados),
       2. el volumen real de lanzamientos (T3I vs T2I),
       3. la generación de juego (AST y AST-PP),
       4. el impacto en los cristales (RO/RO%, RD/RD%).

     `esPerimetral` es la guarda que impide el bug original: un jugador con
     PPT2 alto pero que lanza de afuera y no rebotea NUNCA cae en los roles
     internos, cae en Slasher.
     ===================================================================== */
  /* Los ROLES FUNCIONALES viven en `sgadd-jugadores.js` (JUGADORES_ROLES_FUNCIONALES).
     Acá solo se re-exporta la referencia para que los tests y la UI de
     scouting puedan leerla sin duplicar la cascada. */
  function rolesFuncionales() {
    const f = fichaJugadores();
    if (typeof JUGADORES_ROLES_FUNCIONALES !== 'undefined') return JUGADORES_ROLES_FUNCIONALES;
    try { return require('./sgadd-jugadores.js').JUGADORES_ROLES_FUNCIONALES; } catch (e) { return []; }
  }

  /* =====================================================================
     MATRIZ DE PERFILES DEFENSIVOS DE NUESTRO PLANTEL

     La columna "Defensor nuestro" sugiere un PERFIL, no un nombre propio:
     quién lo cubre depende de quién esté en cancha y de las faltas de cada
     uno. El DT reemplaza el perfil por el nombre cuando arma la rotación.

     Diez familias, cada una con sus especialidades. `CATALOGO_DEFENSOR` es
     la referencia completa que ve el cuerpo técnico; `PERFILES_DEFENSOR`
     es el índice plano que usan las reglas de asignación. Ojo: hay dos
     familias de perimetral atlético (🏃 contención en la línea de pelota y
     🦅 ayudas desde el lado débil) — son tareas distintas y por eso no se
     fusionaron.
     ===================================================================== */
  const CATALOGO_DEFENSOR = [
    {
      id: 'especialista1x1', emoji: '🛡', familia: 'Especialista 1x1',
      perfiles: [
        { id: 'onBall', label: 'Defensor sobre la Bola / On-Ball Stopper', detalle: 'Neutraliza aclarados e isolaciones del generador principal.' },
        { id: 'sombra', label: 'Sombra / Shadow', detalle: 'Persigue cara a cara al anotador rival por toda la cancha.' },
        { id: 'lockdown', label: 'Anulador Defensivo / Lockdown Defender', detalle: 'Cancela por completo el impacto de la estrella rival.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { pr: 1.0, min: 0.8, fc: -0.5 },
    },
    {
      id: 'presionInicial', emoji: '⚡', familia: 'Presión Inicial',
      perfiles: [
        { id: 'poa', label: 'Defensor en Punto de Ataque / POA Defender', detalle: 'Asfixia el inicio de la ofensiva en el eje de la cancha.' },
        { id: 'disruptor', label: 'Disruptor de Bloqueos / P&R Disruptor', detalle: 'Rompe la dinámica del bloqueo y reanudación central.' },
        { id: 'hostigador', label: 'Hostigador / Ball-Screen Pest', detalle: 'Fuerza pérdidas metiendo las manos en la línea de drible.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { pr: 1.4, perimetral: 0.8, min: 0.3 },
    },
    {
      id: 'perimetralAtletico', emoji: '🏃', familia: 'Perimetral Atlético',
      perfiles: [
        { id: 'wingChaser', label: 'Perseguidor de Líneas / Wing Chaser', detalle: 'Niega las líneas de carrera de exteriores explosivos.' },
        { id: 'transicion', label: 'Defensor de Transición / Transition Defender', detalle: 'Frena el contraataque rival mediante velocidad de repliegue.' },
        { id: 'driveContainment', label: 'Contenedor de Penetraciones / Drive Containment', detalle: 'Absorbe el primer paso rival con físico y desplazamiento lateral.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { perimetral: 1.0, pr: 0.8, fc: -0.6, min: 0.3 },
    },
    {
      id: 'perimetralFisico', emoji: '💪', familia: 'Perimetral Físico',
      perfiles: [
        { id: 'enforcer', label: 'Desgastador Perimetral / Perimeter Enforcer', detalle: 'Choca en pantallas y ensucia el juego exterior.' },
        { id: 'goon', label: 'Defensor de Choque / Defensive Goon', detalle: 'Castiga los cortes rivales mediante contacto legal.' },
        { id: 'rebotandoGuard', label: 'Cerrador Rebotero / Rebounding Guard', detalle: 'Sella el box-out desde afuera hacia adentro para asegurar la posesión.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { perimetral: 0.8, fc: 1.0, rd: 0.6 },
    },
    {
      id: 'perimetralLargo', emoji: '📏', familia: 'Perimetral Largo',
      perfiles: [
        { id: 'envergadura', label: 'Defensor de Envergadura / Length Defender', detalle: 'Usa brazos largos para puntear tiros de alto alcance.' },
        { id: 'volumeContainment', label: 'Contenedor de Volumen / Volume Containment', detalle: 'Molesta la visual de tiradores lejanos (8-9 metros).' },
        { id: 'closeout', label: 'Cerrador de Tiros Abiertos / Closeout Specialist', detalle: 'Llegada rápida a los tiros externos usando su alcance de brazos.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { perimetral: 0.7, tc: 1.2, rd: 0.9, min: 0.3 },
    },
    {
      id: 'especialistaPerimetral', emoji: '🎯', familia: 'Especialista Perimetral',
      perfiles: [
        { id: 'sniperStopper', label: 'Anulador de Tiradores / Sniper Stopper', detalle: 'Persigue a especialistas a través de cortinas indirectas.' },
        { id: 'denier', label: 'Defensor de Denegación / Denier', detalle: 'Evita por completo que el tirador letal reciba la pelota.' },
        { id: 'screenNavigator', label: 'Navegador de Pantallas / Screen Navigator', detalle: 'Esquiva o pasa pantallas por arriba (over the top).' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { perimetral: 1.0, pr: 1.0, min: 0.6 },
    },
    {
      id: 'especialistaInterior', emoji: '🏢', familia: 'Especialista Interior',
      perfiles: [
        { id: 'drop', label: 'Defensor en Caída / Drop Protector', detalle: 'Se hunde en la pintura ante penetradores sin salir al exterior.' },
        { id: 'rimProtector', label: 'Protector de Aro Clásico / Classic Rim Protector', detalle: 'Se mantiene en la restricción para intimidar tiros cortos.' },
        { id: 'paintPillar', label: 'Muro de Pintura / Paint Pillar', detalle: 'Anula físicamente el juego de espaldas al aro de los terminales internos.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { interior: 1.2, tc: 1.3, rd: 0.9, fc: 0.2 },
    },
    {
      id: 'referenteZona', emoji: '🏰', familia: 'Referente de Zona',
      perfiles: [
        { id: 'rimProtectorPrimario', label: 'Protector de Aro Primario / Primary Rim Protector', detalle: 'Lidera la comunicación trasera y bloquea tiros cerca del aro.' },
        { id: 'glassCleaner', label: 'Asegurador del Rebote / Glass Cleaner', detalle: 'Termina la posesión defensiva capturando el rebote defensivo.' },
        { id: 'paintDominator', label: 'Defensor del Eje / Paint Dominator', detalle: 'Domina la zona pintada alterando la efectividad rival en su eje central.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { interior: 1.0, tc: 1.5, rd: 1.2, ro: 0.4 },
    },
    {
      id: 'hibridoFisico', emoji: '🧱', familia: 'Híbrido Físico',
      perfiles: [
        { id: 'switchable', label: 'Defensor Multiuso / Switchable Forward', detalle: 'Cambia de marca y absorbe contactos de internos en alineaciones bajas o intermedias.' },
        { id: 'lowPostWall', label: 'Muro de Ayudas / Low-Post Wall', detalle: 'Dobla la marca en el poste bajo o colapsa la zona pintada.' },
        { id: 'interiorImpact', label: 'Defensor de Impacto Interno / Interior Impact Defender', detalle: 'Aporta masa muscular para defender la pintura y ayudar adentro.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { interior: 0.9, fc: 0.9, rd: 0.7, tc: 0.4 },
    },
    {
      id: 'ayudasAtleticas', emoji: '🦅', familia: 'Perimetral Atlético · Ayudas',
      perfiles: [
        { id: 'freeSafety', label: 'Líbero de Ayudas / Free Safety', detalle: 'Salta desde el lado débil para taponar o cortar pases en cortes directos.' },
        { id: 'verticalRotator', label: 'Rotador Vertical / Vertical Rotator', detalle: 'Cierra el aro llegando a toda velocidad gracias a su zancada e hiperatletismo.' },
        { id: 'interceptor', label: 'Interceptor de Línea / Passing Lane Interceptor', detalle: 'Lee los ojos del pasador para robar balones dirigidos a cortes hacia el aro.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { pr: 1.3, tc: 0.9, perimetral: 0.5, min: 0.3 },
    },
    {
      id: 'contencionTactica', emoji: '📐', familia: 'Contención Táctica',
      perfiles: [
        { id: 'targetDefender', label: 'Defensor Flotante / Target Defender', detalle: 'Flota (sag-off) ante rivales sin tiro exterior o con tiro de bajo porcentaje para cargar las ayudas.' },
        { id: 'readSpecialist', label: 'Especialista de Lectura / Read Specialist', detalle: 'Compensa falta de tiro o físico anticipando los esquemas tácticos rivales.' },
        { id: 'paceController', label: 'Freno de Ritmo / Pace Controller', detalle: 'Jugador de refresco que ralentiza el partido o ejecuta faltas tácticas de gestión.' },
      ],
      /* Señales con las que se busca a NUESTRO defensor para esta tarea. */
      defiende: { min: 1.0, fc: -0.4 },
    },
  ];

  /* Índice plano: id de perfil → etiqueta con su familia. Lo usan las
     reglas de asignación, así que el label de la tabla y el del catálogo
     no pueden divergir. */
  const PERFILES_DEFENSOR = (function () {
    const out = {};
    CATALOGO_DEFENSOR.forEach(cat => {
      cat.perfiles.forEach(p => {
        out[p.id] = p.label;
        out[p.id + '__familia'] = cat.emoji + ' ' + cat.familia;
      });
    });
    return out;
  })();

  /* =====================================================================
     DESEMPAQUETADO DEL CATÁLOGO DEFENSIVO (P-2)

     El catálogo documenta 33 perfiles pero el motor solo podía asignar 11:
     uno fijo por regla de marca. Los otros 22 quedaban de adorno, y la UI
     no comunicaba que la sugerencia automática elegía entre 11 y no entre
     33 — el cuerpo técnico veía las once familias y suponía lo contrario.

     Ahora cada marca declara una LISTA de candidatos ordenada, y gana el
     primero cuyo `cuando(perfil)` da verdadero. El último no lleva
     `cuando`: es el default de esa marca, así que **la asignación
     automática nunca puede quedar vacía** — es la propiedad que había que
     conservar.

     Los discriminantes son métricas que ya estaban calculadas y que ninguna
     regla usaba (`PR` vía `bandaPr`, `RO%` vía `bandaRo`, `AST-PP` vía
     `bandaAstPP`): elegir entre `Denier` e `Interceptor` es una pregunta
     sobre manos activas, y entre `Paint Pillar` y `Drop Protector`, una
     sobre dónde defiende el aro.
     ===================================================================== */

  /**
   * Perfil de defensor para una marca y un jugador concretos.
   * Devuelve siempre una etiqueta válida: si ningún candidato calza, el
   * último de la lista (el que no tiene `cuando`) es el default.
   */
  function elegirDefensor(marca, perfil) {
    const lista = perfilesDeTarea(tareaDefensiva(perfil || {}, marca && marca.id).id);
    for (let i = 0; i < lista.length; i++) {
      const c = lista[i];
      if (!c.cuando) return PERFILES_DEFENSOR[c.id] || null;
      try { if (c.cuando(perfil)) return PERFILES_DEFENSOR[c.id] || null; } catch (e) { /* sigue */ }
    }
    return lista.length ? (PERFILES_DEFENSOR[lista[lista.length - 1].id] || null) : null;
  }

  /**
   * Igual que `elegirDefensor`, pero repartiendo la carga sobre el plantel
   * propio: si un perfil ya se sugirió `MAX_REPETICIONES` veces, se prueba
   * el siguiente candidato.
   *
   * El motivo es de cancha, no de estética: sugerir cuatro veces "Sniper
   * Stopper" en la misma tabla le pide al DT cuatro defensores del mismo
   * tipo que probablemente no tiene. Cuando NO hay alternativa se repite
   * igual — antes que dejar la celda vacía, se repite y el DT decide.
   */
  const MAX_REPETICIONES_DEFENSOR = 2;

  function elegirDefensorBalanceado(marca, perfil, usados) {
    const lista = perfilesDeTarea(tareaDefensiva(perfil || {}, marca && marca.id).id);
    const cuenta = usados || {};
    const califican = lista.filter(c => {
      if (!c.cuando) return true;
      try { return !!c.cuando(perfil); } catch (e) { return false; }
    });
    const orden = califican.length ? califican : lista;
    for (let i = 0; i < orden.length; i++) {
      const et = PERFILES_DEFENSOR[orden[i].id];
      if (et && (cuenta[et] || 0) < MAX_REPETICIONES_DEFENSOR) return et;
    }
    return elegirDefensor(marca, perfil);
  }

  /** Todos los perfiles que el motor PUEDE llegar a sugerir. Lo usan los
      tests y sirve para auditar cuánto del catálogo está vivo. */
  function defensoresAlcanzables() {
    const out = new Set();
    TAREAS_DEFENSIVAS.forEach(t => (t.perfiles || []).forEach(c => {
      if (PERFILES_DEFENSOR[c.id]) out.add(PERFILES_DEFENSOR[c.id]);
    }));
    return Array.from(out);
  }

  /* =====================================================================
     QUÉ BUSCAR EN EL DEFENSOR · el perfil, no el nombre (2026-09-18)

     Hasta acá esta sección proponía NOMBRES de nuestro plantel ("De los
     nuestros: …"). Se sacó a pedido del club, después de medirlo: la
     planilla no trae altura ni posición, y el único rastro de biotipo era
     interior/perimetral, que sale de CÓMO TIRA. Un 4 abierto y un base son
     los dos «perimetrales»: sobre los 272 cruces de la Conferencia Norte, el
     8,3 % de los primeros sugeridos tenía el tamaño opuesto al atacante.

     Un nombre equivocado cuesta más que ninguno. La celda dice ahora la
     TAREA (el perfil) y QUÉ ATRIBUTOS buscar para cumplirla; el nombre lo
     pone el cuerpo técnico, que conoce a su plantel mejor que la planilla.

     Los atributos salen de los MISMOS pesos `defiende` de cada familia: son
     la descripción de la tarea, así que no hay un segundo vocabulario que
     pueda decir otra cosa.
     ===================================================================== */

  /** Cómo se dice en cancha cada señal de `defiende`, según el signo del
      peso. Una señal sin frase para su signo no se lista. Sin comas ni «y» adentro:
      las frases se enumeran, y una coma interna parte la lista en dos. */
  const ATRIBUTOS_SEÑAL = {
    perimetral: { mas: 'desplazamiento lateral lejos del aro' },
    interior:   { mas: 'cuerpo para defender cerca del aro' },
    pr:         { mas: 'manos activas (recuperos)' },
    tc:         { mas: 'timing para tapar' },
    rd:         { mas: 'cierre del rebote defensivo' },
    ro:         { mas: 'presencia en el rebote ofensivo' },
    fc:         { mas: 'contacto físico legal (acepta cargar faltas)', menos: 'bajo promedio de faltas' },
    min:        { mas: 'resistencia para sostener muchos minutos' },
  };
  /** Un peso más chico que esto no describe la tarea: es un matiz. */
  const PESO_MIN_ATRIBUTO = 0.4;
  /** Más de cuatro deja de ser una guía rápida. */
  const MAX_ATRIBUTOS = 4;

  /** Los atributos de una familia, del peso más fuerte al más débil. PURO. */
  function atributosDefensor(familiaId) {
    const cat = CATALOGO_DEFENSOR.find(c => c.id === familiaId);
    if (!cat || !cat.defiende) return [];
    return Object.keys(cat.defiende)
      .map(k => ({ k: k, w: cat.defiende[k] }))
      .filter(x => ATRIBUTOS_SEÑAL[x.k] && Math.abs(x.w) >= PESO_MIN_ATRIBUTO)
      .sort((a, b) => Math.abs(b.w) - Math.abs(a.w))
      .map(x => ATRIBUTOS_SEÑAL[x.k][x.w >= 0 ? 'mas' : 'menos'])
      .filter(Boolean)
      .slice(0, MAX_ATRIBUTOS);
  }

  /**
   * La guía de un perfil defensivo, por su etiqueta. PURO.
   * `texto` es lo que imprime la celda: «Desplazamiento lateral…, manos
   * activas… y disciplina…». `null` si la etiqueta no es del catálogo (el DT
   * escribió otra cosa): no se inventa una guía para un perfil que no existe.
   */
  function queBuscar(label) {
    /* Una TAREA (lo que la celda trae desde el 2026-09-18) tiene su propia
       guía, escrita para esa tarea: se devuelve esa. */
    const t = TAREAS_DEFENSIVAS.find(x => x.label === label);
    if (t) {
      const l = enumerar(t.buscar);
      return { familia: t.id, tarea: t.tarea, atributos: t.buscar.slice(), texto: l ? l.charAt(0).toUpperCase() + l.slice(1) : '' };
    }
    const cat = CATALOGO_DEFENSOR.find(c => c.perfiles.some(p => p.label === label));
    if (!cat) return null;
    const perfil = cat.perfiles.find(p => p.label === label);
    const atributos = atributosDefensor(cat.id);
    const lista = enumerar(atributos);
    return {
      familia: cat.id,
      tarea: perfil.detalle,
      atributos: atributos,
      texto: lista ? lista.charAt(0).toUpperCase() + lista.slice(1) : '',
    };
  }

  /** Familia (con emoji) a la que pertenece un perfil, por su etiqueta. */
  function familiaDefensor(label) {
    let fam = null;
    CATALOGO_DEFENSOR.forEach(cat => {
      cat.perfiles.forEach(p => { if (p.label === label) fam = cat.emoji + ' ' + cat.familia; });
    });
    return fam;
  }

  /* =====================================================================
     LA TAREA DEFENSIVA · matriz multivariable (2026-09-18)

     EL PROBLEMA QUE CIERRA. El perfil de defensor salía de una lista de
     candidatos POR MARCA, y las tres marcas de tiro externo elegían con el
     volumen de triples solo: el que tiraba mucho recibía una familia de
     BIOTIPO (📏 Perimetral Largo, «usa su alcance de brazos») y el «qué
     buscar» salía de los pesos de esa familia («timing para tapar»). Medido
     con RONDINONE, NICOLAS (Hogar Social · 3,8 triples por partido al
     21,9 %, Generador Primario): la consigna decía «contestar sin saltar,
     puntear por volumen, no por peligro» y en la misma fila el perfil
     pedía «llegada rápida» y «timing para tapar». Dos órdenes opuestas.

     AHORA LA TAREA SE DECIDE EN DOS EJES:

       FILA     la MARCA de la cascada (`PERFILES_MARCA`): cuál es la amenaza
                más cara. Es la que escribe consigna y restricción, así que la
                tarea no puede contradecirla.
       COLUMNA  la LECTURA del jugador, siempre con las cuatro dimensiones
                de la taxonomía (AUDITORIA_ETIQUETAS_JUGADORES.md, sección I):
                  ADN          jerarquía en el plantel      (I.2)
                  técnico      arquetipos                   (I.3)
                  función      rol funcional en cancha      (I.4)
                  eficiencia   volumen × efectividad, del tiro de 3 y del uso

     Cada tarea trae su propio «qué buscar», escrito para ESA tarea: ya no
     sale de los pesos de una familia, que describían a un defensor genérico
     y no a lo que hay que hacerle a este rival.

     EL BIOTIPO NO SE INFIERE. La planilla no trae talla ni puesto, y el
     único rastro —interior/perimetral— sale de CÓMO TIRA. Las familias de
     biotipo (Largo, Físico, Atlético, Híbrido Físico) no se eligen desde el
     tiro de 3: la de envergadura solo con talla EXPLÍCITA (`biotipoExplicito`),
     y las otras desde el rebote o la penetración, que describen el juego y
     no el cuerpo. Hay tests que lo fijan.

     LA AGRESIVIDAD DEL CIERRE SE RESERVA. «Llegada rápida», «salto a tapar»
     y «cierre agresivo» solo aparecen en tareas `agresivo: true`, y esas
     solo se asignan a tiradores RENTABLES. Al que tira mucho y mal se le
     pide paso atrás y mano arriba sin saltar, para que su defensor sea el
     primero en la ayuda.
     ===================================================================== */

  /**
   * El biotipo, SOLO si la fila lo trae escrito. PURO.
   *
   * Hoy ninguna planilla trae estas columnas: el día que MotorStats o el club
   * sumen `TALLA`/`ALTURA` o `PUESTO`, esto se enciende solo. Mientras tanto
   * devuelve `null` y ninguna regla que dependa del cuerpo se dispara.
   * @returns {{talla: number|null, puesto: string|null, alto: boolean|null, interior: boolean|null}|null}
   */
  const TALLA_ALTA = 1.95;
  function biotipoExplicito(j) {
    if (!j) return null;
    const bruto = j['TALLA'] !== undefined ? j['TALLA'] : j['ALTURA'];
    let talla = null;
    if (bruto !== undefined && bruto !== null && bruto !== '') {
      const n = parseFloat(String(bruto).replace(',', '.'));
      if (isFinite(n) && n > 0) talla = n > 3 ? n / 100 : n;   // 198 → 1,98
      if (talla !== null && (talla < 1.4 || talla > 2.4)) talla = null;
    }
    const pu = j['PUESTO'] ? String(j['PUESTO']).trim().toLowerCase() : '';
    const puesto = pu || null;
    const interior = puesto ? /pivot|pívot|ala.?pivot|ala.?pívot|centro|^4$|^5$|interno/.test(puesto) : null;
    if (talla === null && puesto === null) return null;
    return { talla: talla, puesto: puesto, alto: talla !== null ? talla >= TALLA_ALTA : null, interior: interior };
  }

  /** Las familias del catálogo que describen un CUERPO. No salen del tiro de 3. */
  const FAMILIAS_BIOTIPO = ['perimetralLargo', 'perimetralFisico', 'perimetralAtletico', 'hibridoFisico'];

  /**
   * La lectura del jugador en las cuatro dimensiones. PURO.
   * Siempre las cuatro: la tarea se decide con la combinación, y el texto
   * `porque` las cita a todas para que el DT pueda auditar la decisión.
   */
  function lecturaMultivariable(p) {
    const q = p || {};
    const adn = q.adn || {};
    const jer = adn.jerarquia ? adn.jerarquia.id : null;
    const tecnicos = (adn.arquetipos || q.arquetipos || []).map(a => (a && a.id) || a).filter(Boolean);
    let funcion = adn.rolFuncional ? adn.rolFuncional.id : null;
    if (!funcion) { try { funcion = rolFuncional(q).id; } catch (e) { funcion = null; } }

    const t3i = nn(q.t3i);
    const volTiro = t3i === null || t3i < 1.0 ? (t3i === null || t3i === 0 ? 'nulo' : 'bajo')
      : (t3i >= Up(q).volumenTripleSistematico ? 'alto' : 'medio');
    /* «Efectividad alta» significa que su tiro ES la amenaza, no solo que
       el porcentaje alcanza: un jugador que rinde más adentro no puede
       leerse como amenaza exterior alta o la matriz le asigna una tarea de
       perímetro (2026-09-20). */
    const efTiro = volTiro === 'nulo' ? null
      : (senales(q).amenazaExteriorPrimaria ? 'alta'
        : ((q.tiroExternoFrio || q.tiroExternoOcasionalFrio) ? 'baja' : 'media'));

    const conc = nn(q.concentracion);
    const volUso = (jer === 'franquicia' || jer === 'referente' || (conc !== null && conc >= Up(q).concentracionAlta)) ? 'alto'
      : ((jer === 'quinteto' || (q.min !== null && q.min !== undefined && q.min >= Up(q).minutosClave)) ? 'medio' : 'bajo');
    const efUso = porEncima(q.bandaEfg) ? 'alta' : (porDebajo(q.bandaEfg) ? 'baja' : (q.bandaEfg ? 'media' : null));

    return {
      adn: jer, adnLabel: adn.jerarquia ? adn.jerarquia.label : null,
      tecnicos: tecnicos,
      funcion: funcion, funcionLabel: adn.rolFuncional ? adn.rolFuncional.label : null,
      tiro: { volumen: volTiro, efectividad: efTiro, t3i: t3i, t3: nn(q.t3), ppt3: nn(q.pptTriple) },
      uso: { volumen: volUso, efectividad: efUso },
      biotipo: q.biotipo || null,
    };
  }

  const tiene = (L, id) => L.tecnicos.indexOf(id) !== -1;
  const ROLES_INTERIORES = ['finalizador-corto', 'ancla-defensiva', 'rim-runner', 'poste-bajo'];
  const esGenerador = (L) => L.funcion === 'generador-primario' ||
    (tiene(L, 'generador') && (L.adn === 'franquicia' || L.adn === 'referente'));

  /**
   * LAS TAREAS · el «perfil de marca recomendado». Cada una:
   *   label      lo que va en la celda (editable: el DT pone el nombre)
   *   tarea      qué hacer, en una frase
   *   buscar     qué atributos buscar en NUESTRO defensor, para ESTA tarea
   *   agresivo   ¿autoriza el cierre agresivo? Solo contra tiro rentable
   *   perfiles   el perfil del catálogo que la representa, con candidatos
   *              (el último sin `cuando` es el default: nunca queda vacío)
   *   biotipo    true = solo con talla/puesto explícitos
   *
   * Las frases de `buscar` no llevan coma ni «y» adentro: se enumeran.
   */
  const TAREAS_DEFENSIVAS = [
    {
      id: 'cierreNegacion', label: 'Defensor de Negación / Cierre Agresivo', agresivo: true,
      tarea: 'Negarle la recepción y llegar rápido al cierre: su tiro es el que no se concede.',
      buscar: ['piernas para negar la recepción', 'llegada rápida al cierre', 'timing para tapar sin cometer falta', 'disciplina para no ayudar desde él'],
      perfiles: [{ id: 'denier', cuando: (p) => p.viaPrincipalExterna }, { id: 'sniperStopper' }],
    },
    {
      id: 'perseguidorCortinas', label: 'Perseguidor de Cortinas / Off-Screen', agresivo: true,
      tarea: 'Pasar las cortinas por arriba y seguirlo sin perder contacto: su tiro sale de la descarga.',
      buscar: ['navegar cortinas por arriba', 'resistencia para perseguir toda la posesión', 'llegada rápida al cierre', 'comunicación en los cambios'],
      perfiles: [{ id: 'screenNavigator', cuando: (p) => p.tiradorSistematico }, { id: 'sniperStopper' }],
    },
    {
      id: 'flotadorAyudador', label: 'Defensor Flotador / Ayudador', agresivo: false,
      tarea: 'Paso atrás: flotar, contestar con la mano arriba sin saltar y ser el primero en la ayuda.',
      buscar: ['lectura de las ayudas', 'paciencia para flotar sin perder la línea de pase', 'mano arriba sin saltar', 'cierre del rebote defensivo'],
      perfiles: [{ id: 'readSpecialist', cuando: (p) => porEncima(p.bandaAstPP) }, { id: 'targetDefender' }],
    },
    {
      id: 'underPickRoll', label: 'Contenedor del Pick & Roll / Under', agresivo: false,
      tarea: 'Pasar las cortinas por detrás, contener la penetración y doblar en el pick & roll: su tiro exterior no es el daño.',
      buscar: ['desplazamiento lateral para contener el primer paso', 'pasar cortinas por detrás sin perder la línea', 'disciplina para no saltar al amague', 'comunicación para el doble en el pick & roll'],
      perfiles: [{ id: 'onBall', cuando: (p) => lecturaMultivariable(p).adn === 'franquicia' }, { id: 'disruptor' }],
    },
    {
      id: 'presionBola', label: 'Defensor Rápido / Presión a la Bola', agresivo: false,
      tarea: 'Presión sobre el manejo desde mitad de cancha: sacarle ritmo y buscar la pérdida sin falta.',
      buscar: ['pies rápidos', 'manos activas (recuperos)', 'resistencia para presionar toda la cancha', 'bajo promedio de faltas'],
      perfiles: [{ id: 'disruptor', cuando: (p) => porEncima(p.bandaAstPP) }, { id: 'poa', cuando: (p) => p.min !== null && p.min >= 28 }, { id: 'hostigador' }],
    },
    {
      id: 'contencionPenetracion', label: 'Contenedor de Penetración', agresivo: false,
      tarea: 'Cerrarle el primer paso hacia su mano dominante y obligarlo a la media distancia, sin saltar al amague.',
      buscar: ['desplazamiento lateral', 'defensa de pecho sin falta', 'disciplina para no saltar al amague', 'recuperación después del primer paso'],
      perfiles: [{ id: 'poa', cuando: (p) => porEncima(p.bandaAstPP) && p.min >= Up(p).minutosClave }, { id: 'transicion', cuando: (p) => porEncima(p.bandaPr) }, { id: 'driveContainment' }],
    },
    {
      id: 'unoContraUno', label: 'Defensor 1x1 / Anulador', agresivo: false,
      tarea: 'Marca personal toda la posesión: negarle el balón y que termine incómodo, sin darle ventajas para ayudar a otro.',
      buscar: ['disciplina táctica', 'desplazamiento lateral', 'resistencia para sostener muchos minutos', 'bajo promedio de faltas'],
      perfiles: [{ id: 'lockdown', cuando: (p) => lecturaMultivariable(p).adn === 'franquicia' }, { id: 'sombra', cuando: (p) => p.tiraDeAfuera }, { id: 'onBall' }],
    },
    {
      id: 'largoMolesto', label: 'Defensor Largo / Molesto', agresivo: false, biotipo: true,
      tarea: 'Tapar la visión del generador alto en el aislamiento: contestar cada tiro con envergadura, sin saltar tarde.',
      buscar: ['envergadura para contestar sin saltar', 'desplazamiento lateral', 'paciencia en el uno contra uno'],
      perfiles: [{ id: 'envergadura' }],
    },
    {
      id: 'fisicoRebotero', label: 'Defensor Físico / Rebotero', agresivo: false,
      tarea: 'Contacto antes de que salte y box-out en cada posesión: la segunda chance es su arma.',
      buscar: ['contacto físico legal', 'cierre del rebote defensivo', 'cuerpo para defender cerca del aro'],
      perfiles: [{ id: 'rebotandoGuard', cuando: (p) => p.esPerimetral }, { id: 'paintDominator', cuando: (p) => porEncima(p.bandaRo) && p.reboteDefRel !== null && p.reboteDefRel >= Up(p).reboteInterior }, { id: 'glassCleaner' }],
    },
    {
      id: 'protectorPintura', label: 'Protector de Pintura / Frente al Poste', agresivo: false,
      tarea: 'Tres cuartos por delante en el poste y cuerpo antes de la recepción: la ayuda llega desde el lado débil.',
      buscar: ['cuerpo para defender cerca del aro', 'timing para tapar sin cometer falta', 'cierre del rebote defensivo'],
      perfiles: [{ id: 'rimProtectorPrimario', cuando: (p) => p.pptDoble !== null && p.pptDoble >= 1.30 }, { id: 'drop', cuando: (p) => porEncima(p.bandaRo) && porEncima(p.bandaPptDoble) }, { id: 'paintPillar' }],
    },
    {
      id: 'contactoLinea', label: 'Defensor de Impacto / Falta Dura', agresivo: false,
      tarea: 'Si finaliza cerca del aro la falta dura es negocio: mandarlo a la línea antes que dejarlo terminar.',
      buscar: ['contacto físico legal', 'cuerpo para defender cerca del aro', 'margen de faltas para gastar'],
      perfiles: [{ id: 'lowPostWall', cuando: (p) => p.esInterior }, { id: 'interiorImpact' }],
    },
    {
      id: 'lectorRotaciones', label: 'Defensor de Lectura / Rotaciones', agresivo: false,
      tarea: 'No regalarle nada fácil y rotar primero: es el lado desde donde sale la ayuda a los que condicionan el partido.',
      buscar: ['lectura de las ayudas', 'comunicación en las rotaciones', 'manos activas (recuperos)'],
      perfiles: [{ id: 'interceptor', cuando: (p) => porEncima(p.bandaPr) }, { id: 'paceController', cuando: (p) => p.min !== null && p.min < Up(p).minutosClave }, { id: 'freeSafety', cuando: (p) => porEncima(p.bandaRo) }, { id: 'switchable' }],
    },
  ];

  const TAREA = (id) => TAREAS_DEFENSIVAS.find(t => t.id === id);

  /**
   * LA MATRIZ: fila = marca, columnas = la lectura. Cada entrada devuelve el
   * id de la tarea. El default de cada fila es la tarea que no contradice su
   * consigna; las ramas la afinan con las otras dimensiones.
   */
  const MATRIZ_TAREAS = {
    'tirador-elite': (L) => (L.funcion === 'spacing' && L.tiro.volumen === 'alto') ? 'perseguidorCortinas' : 'cierreNegacion',
    'generador-sin-tiro': (L) => 'underPickRoll',
    'volumen-sin-eficiencia': (L) => ROLES_INTERIORES.indexOf(L.funcion) !== -1 ? 'protectorPintura' : 'flotadorAyudador',
    'tirador-eficiente-bajo-volumen': (L) => (L.funcion === 'spacing' && L.tiro.volumen === 'alto') ? 'perseguidorCortinas' : 'cierreNegacion',
    'interior-dominante': (L, p) => (L.funcion === 'rim-runner' || (tiene(L, 'puntal') && p.reboteRel !== null && p.reboteRel >= Up(p).reboteOfensivoAlto))
      ? 'fisicoRebotero' : 'protectorPintura',
    'slasher': (L) => (L.biotipo && L.biotipo.alto && esGenerador(L)) ? 'largoMolesto'
      : (L.tiro.efectividad === 'alta' ? 'unoContraUno' : 'contencionPenetracion'),
    'generador-riesgoso': (L) => (L.biotipo && L.biotipo.alto) ? 'largoMolesto' : 'presionBola',
    'tirador-sistematico-frio': (L) => L.funcion === 'slasher' ? 'contencionPenetracion' : 'flotadorAyudador',
    'castigable-en-la-linea': () => 'contactoLinea',
    'tirador-ineficiente': () => 'flotadorAyudador',
    'rebotador': () => 'fisicoRebotero',
    'contencion': (L, p) => {
      if ((L.adn === 'franquicia' || L.adn === 'referente') && L.uso.efectividad === 'alta') {
        return (L.biotipo && L.biotipo.alto && esGenerador(L)) ? 'largoMolesto' : 'unoContraUno';
      }
      if (p.perdidasRel !== null && p.perdidasRel !== undefined && p.perdidasRel >= Up(p).perdidasAltas && esGenerador(L)) return 'presionBola';
      if (L.funcion === 'slasher') return 'contencionPenetracion';
      if (L.tiro.efectividad === 'baja') return 'flotadorAyudador';
      if (L.biotipo && L.biotipo.interior && (L.funcion === 'spacing' || L.funcion === 'perimetral-media')) return 'fisicoRebotero';
      return 'lectorRotaciones';
    },
  };

  /* Las tareas que CADA FILA de la matriz puede devolver. Lo lee el manual
     de etiquetado (las filas son funciones y no se pueden listar), y un test
     barre la matriz con todas las lecturas posibles y falla si una fila
     devuelve algo que no está declarado acá: una copia que no se puede
     desincronizar en silencio. */
  const TAREAS_POSIBLES = {
    /* Las dos filas de tiro declaran además `contencionPenetracion` y
       `flotadorAyudador`: son los destinos de las guardas de
       `tareaDefensiva` cuando el tiro no paga o no es su vía más cara. */
    'tirador-elite': ['cierreNegacion', 'perseguidorCortinas', 'contencionPenetracion', 'flotadorAyudador'],
    'generador-sin-tiro': ['underPickRoll'],
    'volumen-sin-eficiencia': ['flotadorAyudador', 'protectorPintura'],
    'tirador-eficiente-bajo-volumen': ['cierreNegacion', 'perseguidorCortinas', 'contencionPenetracion', 'flotadorAyudador'],
    'interior-dominante': ['protectorPintura', 'fisicoRebotero'],
    'slasher': ['contencionPenetracion', 'unoContraUno', 'largoMolesto'],
    'generador-riesgoso': ['presionBola', 'largoMolesto'],
    'tirador-sistematico-frio': ['flotadorAyudador', 'contencionPenetracion'],
    'castigable-en-la-linea': ['contactoLinea'],
    'tirador-ineficiente': ['flotadorAyudador'],
    'rebotador': ['fisicoRebotero'],
    'contencion': ['lectorRotaciones', 'unoContraUno', 'presionBola', 'contencionPenetracion',
      'flotadorAyudador', 'fisicoRebotero', 'largoMolesto'],
  };

  /** Las cuatro dimensiones en una frase, para el `title` y el PDF. */
  function textoLectura(L) {
    const ef = { alta: 'efectividad alta', media: 'efectividad media', baja: 'efectividad baja' };
    const vol = { alto: 'volumen alto', medio: 'volumen medio', bajo: 'volumen bajo', nulo: 'sin tiro de 3' };
    const tiro = L.tiro.volumen === 'nulo' ? 'sin tiro de 3'
      : 'triple: ' + vol[L.tiro.volumen] + (L.tiro.efectividad ? ' · ' + ef[L.tiro.efectividad] : '')
        + (L.tiro.t3 !== null ? ' (' + pct(L.tiro.t3) + ')' : '');
    return [
      'ADN: ' + (L.adnLabel || 'sin jerarquía'),
      'técnico: ' + (L.tecnicos.length ? L.tecnicos.join(', ') : 'sin arquetipo'),
      'función: ' + (L.funcionLabel || L.funcion || 'sin rol'),
      tiro + ' · uso: ' + vol[L.uso.volumen] + (L.uso.efectividad ? ' · ' + ef[L.uso.efectividad] : ''),
    ].join(' | ') + (L.biotipo ? ' | biotipo declarado' : '');
  }

  /**
   * La tarea defensiva de un jugador frente a una marca. PURO.
   * Nunca devuelve una tarea de biotipo sin biotipo explícito, ni una tarea
   * agresiva contra un tiro que no es rentable.
   */
  function tareaDefensiva(p, marcaId) {
    const perfil = p || {};
    const L = lecturaMultivariable(perfil);
    const elegir = MATRIZ_TAREAS[marcaId] || MATRIZ_TAREAS.contencion;
    let id;
    try { id = elegir(L, perfil); } catch (e) { id = 'lectorRotaciones'; }
    let t = TAREA(id) || TAREA('lectorRotaciones');
    /* Las tres guardas duras, por si una rama futura se olvida de ellas.

       LO AGRESIVO SE RESERVA PARA EL TIRO QUE CASTIGA **Y ES SU VÍA MÁS
       CARA** (2026-09-20). La primera mitad ya estaba; la segunda es el
       desempate por valor esperado. Sin ella, el informe le cerraba el
       triple de 0,94 a un jugador que rinde 1,09 adentro —o sea le
       cerraba la vía barata y le abría la cara— en 9 de las 31
       asignaciones agresivas del libro real.

       Los dos destinos son distintos a propósito: si el tiro NO paga, se
       flota; si paga pero su penetración paga MÁS, no se flota —seguiría
       siendo un tiro rentable— sino que se le cierra el primer paso. */
    if (t.biotipo && !(L.biotipo && (L.biotipo.alto || L.biotipo.interior))) t = TAREA('unoContraUno');
    if (t.agresivo && !perfil.tiroExternoRentable) t = TAREA('flotadorAyudador');
    if (t.agresivo && !senales(perfil).tripleEsLaViaCara) t = TAREA('contencionPenetracion');
    return {
      id: t.id, label: t.label, tarea: t.tarea, buscar: t.buscar.slice(), agresivo: !!t.agresivo,
      lectura: L, porque: textoLectura(L),
    };
  }

  /** El perfil del catálogo que representa una tarea, con candidatos. */
  function perfilesDeTarea(tareaId) {
    const t = TAREA(tareaId);
    return t ? t.perfiles : [];
  }

  /** La guía de la celda, para una tarea ya resuelta. */
  function guiaDeTarea(td) {
    if (!td) return null;
    const lista = enumerar(td.buscar);
    return {
      familia: td.id, tarea: td.tarea, atributos: td.buscar.slice(), porque: td.porque,
      texto: lista ? lista.charAt(0).toUpperCase() + lista.slice(1) : '',
    };
  }

  /* =====================================================================
     MARCA ASIGNADA — "elegir el veneno" con soluciones de campo

     Cascada excluyente, ordenada de la amenaza más cara a la más barata.
     Todas las consignas son de CAMPO (flotación, ice, drop, show corto,
     negación de catch & shoot, cierre de esquinas, ayuda de lado débil).
     La falta táctica quedó reducida a un solo perfil y con un umbral duro
     (T1% < 40% + volumen interno): mandar a la línea a alguien que
     convierte 60% es regalarle 1,20 puntos por posesión.

     FORMATO: `consigna` y `restriccion` son objetos {titulo, detalle}.
       - `titulo`  → la directiva táctica corta, en mayúsculas. Es lo que
                     el DT canta en el vestuario y lo único editable.
       - `detalle` → la justificación con el NÚMERO que la disparó. Sin
                     esto el informe es una lista de órdenes sin sustento;
                     con esto el ayudante puede discutirla con el dato en
                     la mano.
     ===================================================================== */
  const PERFILES_MARCA = [
    {
      id: 'tirador-elite',
      etiqueta: 'Amenaza perimetral de élite',
      test: (p) => p.usoTriple >= Up(p).usoTripleAlto && p.pptTriple >= Up(p).pptTripleElite &&
        senales(p).tripleEsLaViaCara,
      consigna: (p) => ({
        titulo: 'TOP LOCK / OVER.',
        detalle: 'Pasar siempre por arriba de la cortina para negarle el catch & shoot: tirador de élite (' +
          num2(p.pptTriple) + ' PPT3 sobre ' + pct(p.usoTriple) +
          ' de uso). La contención es a cuerpo, nunca un paso atrás.',
      }),
      restriccion: (p) => ({
        titulo: 'STAY HOME · NO AYUDAR DESDE ÉL.',
        detalle: 'Su defensor no entra a ninguna rotación. Cada ayuda que lo deja solo vale ' +
          num2(p.pptTriple) + ' puntos por intento: antes de doblar a otro, chequear dónde está él.',
      }),
    },
    {
      /* EL GENERADOR SIN TIRO EXTERIOR (2026-09-18). Genera el juego pero su
         triple no castiga: el daño está en la penetración que sale del
         pick & roll, no en el tiro. Va ARRIBA de las tres reglas de tiro
         externo y de `volumen-sin-eficiencia`: sin ella, RONDINONE, NICOLAS
         (Generador Primario, 3,8 triples al 21,9 %) caía en
         `tirador-sistematico-frio` y el informe le pedía a su defensor
         cerrarle el tiro en vez de contenerle la penetración.

         Es la ÚNICA marca que dobla a un jugador de tiro frío, y por eso es
         FOCO del plan colectivo (`clasificarEcosistema`): tiene la pelota,
         no puede ser el lado desde donde sale la ayuda. */
      id: 'generador-sin-tiro',
      etiqueta: 'Generador sin tiro exterior',
      /* «Sin tiro» = sin tiro RENTABLE, no «en la cola fría de la liga».
         Pedía además frío: con los umbrales unificados el frío pasó a ser
         relativo a la competencia, y RONDINONE (0,656 PPT3 contra un corte
         de 0,652 en Local Mayores) quedaba afuera por cuatro milésimas y
         caía en «Lector de rotaciones». Ir por debajo del bloqueo vale
         contra cualquier tiro que no castiga. */
      test: (p) => !p.esInterior && !senales(p).amenazaExteriorPrimaria &&
        esGenerador(lecturaMultivariable(p)),
      consigna: (p) => ({
        titulo: 'UNDER EN EL P&R / CONTENER LA PENETRACIÓN.',
        detalle: 'Genera el juego (' + num2(p.astPP) + ' AST-PP) pero su tiro exterior no castiga: ' +
          (p.tiraDeAfuera
            ? num1(p.t3i) + ' triples por partido con ' + pct(p.t3) + ' (' + num2(p.pptTriple) + ' PPT3)'
            : pct(p.usoTriple) + ' de sus plays terminan en triple') +
          '. Pasar las cortinas por detrás, cerrarle el camino al aro y sacarlo de su mano hábil.',
      }),
      restriccion: (p) => ({
        titulo: 'DOBLAR EL PICK & ROLL, NO EL TIRO.',
        detalle: 'La segunda ayuda va a la penetración que sale del bloqueo: su tiro se contesta con la mano arriba, sin saltar' +
          (lecturaMultivariable(p).tecnicos.indexOf('buscadorContacto') !== -1
            ? ' y sin falta: busca el contacto y convierte ' + pct(p.t1) + ' de libres (T1%).'
            : ' (' + num2(p.astPP) + ' AST-PP: el pase que sale del doble es el riesgo que se acepta).'),
      }),
    },
    {
      /* SUBIÓ AL SEGUNDO LUGAR (P-4). Es una lectura de VOLUMEN, no de
         tiro: describe al que resuelve mucho y mal, y esa conclusión no
         debería depender de qué reglas de tiro se hayan evaluado antes.

         No puede pisar a ninguna de las tres reglas de tiro externo porque
         exige `!tiroExternoRentable`, y las dos que van arriba de ella
         (`tirador-elite` y esta misma condición) solo aplican a tiradores
         rentables. La única que quedaba realmente tapada era esta.

         Ojo: su bloqueo principal NO era el orden sino
         `concentracionAlta`, que estaba en 0,20 y era inalcanzable. Se
         corrigieron las dos cosas. */
      id: 'volumen-sin-eficiencia',
      etiqueta: 'Volumen alto, eficiencia baja',
      test: (p) => senales(p).ejeDelAtaque &&
        !senales(p).amenazaExteriorPrimaria && (porDebajo(p.bandaEfg) ||
          (p.efg !== null && p.bandaEfg !== null && p.bandaEfg.id === 'fuga')),
      consigna: (p) => ({
        titulo: 'PERMITIR EL TIRO EXTERNO.',
        detalle: 'Defensa de pecho a un paso, sin presión al manejo: concentra ' + pct(p.concentracion) +
          ' de los plays del equipo con un eFG% de ' + pct(p.efg) + ' (' +
          (p.bandaEfg ? p.bandaEfg.label.toLowerCase() : 'sin referencia de liga') +
          '). Cuanto más resuelva él, mejor para nosotros.',
      }),
      restriccion: (p) => ({
        titulo: 'NO DOBLAR · SINK & FILL.',
        detalle: 'Su defensor se hunde a tapar el pase interior en vez de salir a doblarlo: ' +
          'doblarlo le baja el volumen y le sube la eficiencia al resto, y con ' + pct(p.efg) +
          ' de eFG% que termine él la posesión es el mejor escenario.',
      }),
    },
    {
      /* REGLA DURA: tirador eficiente aunque anote poco. El error que
         corrige es tratar "pocos puntos" como "no es amenaza". */
      id: 'tirador-eficiente-bajo-volumen',
      etiqueta: 'Tirador eficiente (poco volumen, alta renta)',
      test: (p) => p.tiraDeAfuera && senales(p).amenazaExteriorPrimaria,
      consigna: (p) => ({
        titulo: 'OVER / STAY HOME EN LA RECEPCIÓN.',
        detalle: 'Pasar por arriba de toda cortina y negarle el balón: convierte ' + pct(p.t3) +
          ' de triple con ' + num2(p.pptTriple) + ' por intento aunque promedie ' + num1(p.pts) +
          ' PTS. Anota poco por volumen, no por eficiencia.',
      }),
      restriccion: (p) => ({
        titulo: 'PROHIBIDO FLOTAR.',
        detalle: 'Su defensor no ayuda ni se hunde: su bajo promedio de puntos engaña, y si lo soltamos ese tiro es el más caro que conceden (' +
          num2(p.pptTriple) + ' PPT3).',
      }),
    },
    {
      id: 'interior-dominante',
      etiqueta: 'Referencia interna',
      /* `esInterior` es obligatorio: sin esa guarda, un slasher con buen
         PPT2 entraba acá y se le asignaba una marca de poste bajo. */
      test: (p) => p.esInterior && p.pptDoble >= Up(p).pptDobleAlto,
      consigna: (p) => ({
        titulo: '3/4 POR DELANTE / FRONT.',
        detalle: 'Letal en la pintura (' + num2(p.pptDoble) + ' PPT2) y con peso en el cristal (' +
          num2(p.reboteRel) + 'x la liga en RO%). No debe recibir cómodo de espaldas al aro.',
      }),
      restriccion: (p) => ({
        titulo: 'AYUDA DE LADO DÉBIL AL PASE INTERIOR.',
        detalle: 'Si le ganan la posición, la ayuda llega desde el lado débil y nunca desde un tirador rentable. ' +
          'El box-out es de choque: con ' + num2(p.reboteRel) + 'x la liga en RO%, sus segundas chances valen tanto como su primer tiro.',
      }),
    },
    {
      id: 'slasher',
      etiqueta: 'Slasher / penetrador',
      test: (p) => p.esPerimetral && p.pptDoble >= Up(p).pptDobleAlto,
      consigna: (p) => ({
        titulo: 'UNDER / CONTENCIÓN DE MANO DOMINANTE.',
        detalle: 'Pasar las cortinas por detrás y cerrarle el primer paso hacia su mano hábil: ataca el aro con ' +
          num2(p.pptDoble) + ' PPT2 y ' + pct(p.mezclaTriple) +
          ' de sus tiros de campo desde la línea de 3. El daño es en el primer paso.',
      }),
      restriccion: (p) => ({
        titulo: 'SIN SALTAR AL AMAGUE · AYUDA AL DRIVE.',
        detalle: 'Defensa de pecho y recupero, y la ayuda temprana entra al drive: obligarlo a la media distancia, ' +
          'que es donde su renta cae por debajo de ' + num2(p.pptDoble) + '.',
      }),
    },
    {
      id: 'generador-riesgoso',
      etiqueta: 'Conductor con pérdidas altas',
      test: (p) => senales(p).presionable,
      consigna: (p) => ({
        titulo: 'ACOSO AL DRIBLE / TRAP.',
        detalle: 'Es el eje pero con ' + pct(p.perdidas) + ' de pérdidas (' + num2(p.perdidasRel) +
          'x la liga). Saltarle al atrape en mitad de cancha e ir al ice en cada P&R.',
      }),
      restriccion: (p) => ({
        titulo: 'CERRAR LA SALIDA · SIN FALTA.',
        detalle: 'El trap solo paga si la línea de pase de la salida está cubierta: sus ' + pct(p.perdidas) +
          ' de pérdidas son más baratas que defenderle la jugada, pero una falta en el atrape le devuelve la posesión y nos carga el bonus.',
      }),
    },
    {
      /* Contracara: mucho volumen, poca renta. Hay que contestarle igual,
         pero sin desarmar la estructura defensiva por él. */
      id: 'tirador-sistematico-frio',
      etiqueta: 'Tirador sistemático de bajo porcentaje',
      test: (p) => p.tiradorSistematico && p.tiroExternoFrio,
      consigna: (p) => ({
        titulo: 'PASO ATRÁS / CONTESTAR SIN SALTAR.',
        detalle: 'Under en toda cortina y mano arriba sin saltar, por volumen, no por peligro: lanza ' +
          num1(p.t3i) + ' triples por partido con ' + pct(p.t3) + ' de acierto (' +
          num2(p.pptTriple) + ' PPT3).',
      }),
      restriccion: (p) => ({
        titulo: 'HELP & RECOVER · NO VOLAR AL CIERRE.',
        detalle: 'Su defensor es de los primeros en la ayuda y vuelve: con ' + num2(p.pptTriple) +
          ' por intento no justifica romper la estructura, y un cierre largo lo deja pasar de cara.',
      }),
    },
    {
      id: 'castigable-en-la-linea',
      etiqueta: 'Vulnerable en la línea',
      /* EL CORTE ES ECONÓMICO Y POR JUGADOR (2026-09-20), no un percentil.
         `t1Regalable` se había relativizado a p3 y en el libro real
         resolvía a 0,20: la marca quedaba prácticamente muerta. Ahora
         `faltaRentable` compara los puntos esperados de mandarlo a la
         línea (2 × T1%) contra lo que rinde si termina la jugada (PPT2),
         con un margen para que la decisión no se dé vuelta por ruido.
         Se conserva la exigencia de volumen interno: la falta se comete
         cuando va a finalizar cerca del aro, no en cualquier posesión. */
      test: (p) => senales(p).faltaRentable && p.usoDoble >= Up(p).usoDobleInterno,
      consigna: (p) => ({
        titulo: 'VERTICALIDAD SIN CONTACTO.',
        detalle: 'Cuerpo antes de la recepción y brazos arriba: concentra ' + pct(p.usoDoble) +
          ' de sus plays adentro pero convierte ' + pct(p.t1) +
          ' de libres. Si finaliza cerca del aro, la falta dura es negocio.',
      }),
      restriccion: (p) => ({
        titulo: 'ÚNICO PERFIL DONDE LA FALTA ES NEGOCIO.',
        detalle: 'Con ' + pct(p.t1) + ' en la línea le estamos cambiando una finalización de ' +
          num2(p.pptDoble) + ' por ' + num2((p.t1 || 0) * 2) +
          ' puntos esperados. Fuera del bonus y con margen de faltas del defensor; con cualquier otro rival, no.',
      }),
    },
    {
      /* La invitación al tiro es la consigna más fácil de aplicar mal:
         tres condiciones acumuladas. */
      id: 'tirador-ineficiente',
      etiqueta: 'Tirador de volumen sin renta',
      test: (p) => p.usoTriple >= Up(p).usoTripleAlto && p.pptTriple <= Up(p).pptTriplePobre &&
        !senales(p).amenazaExteriorPrimaria && !p.viaPrincipalExterna,
      consigna: (p) => ({
        titulo: 'UNDER / FLOTACIÓN.',
        detalle: 'Bajo toda cortina, un paso atrás y a cerrar la penetración: tira ' + pct(p.usoTriple) +
          ' de sus plays de afuera y saca ' + num2(p.pptTriple) +
          ' por intento sin ser la vía principal del ataque. Dejarlo lanzar.',
      }),
      restriccion: (p) => ({
        titulo: 'INVITACIÓN AL TIRO · ES FUENTE DE AYUDA.',
        detalle: 'Su defensor es de los primeros en rotar y su PPT2 es de ' + num2(p.pptDoble) +
          ': es preferible que flote a que entre al aro.',
      }),
    },
    {
      id: 'rebotador',
      etiqueta: 'Rebotador de impacto',
      test: (p) => senales(p).cristalOfensivo,
      consigna: (p) => ({
        titulo: 'BOX-OUT DE CHOQUE.',
        detalle: 'Contacto antes de que salte: captura ' + num2(p.reboteRel) +
          'x la mediana de la liga en rebote ofensivo (' + num1(p.ro) +
          ' RO). Hay que sacarlo del semicírculo, no mirar el tiro.',
      }),
      restriccion: (p) => ({
        titulo: 'NO ROTAR DESDE ÉL.',
        detalle: 'Su defensor no participa de las ayudas: lo bloquea. Las segundas chances son su vía de anotación (' +
          num2(p.reboteRel) + 'x la liga en RO%) y si llega lanzado al rebote la posesión defensiva no termina.',
      }),
    },
    {
      id: 'contencion',
      etiqueta: 'Rol complementario',
      test: () => true,   // fallback: siempre calza
      consigna: (p) => ({
        titulo: 'DROP COVERAGE / CLOSE-OUT CORTO.',
        detalle: 'Drop en el P&R y cierre corto, sin perseguirlo: con ' + num1(p.min) + ' minutos y ' +
          num2(p.ppp) + ' PPP no concentra volumen ni tiene una amenaza dominante. ' +
          'Alcanza con no regalarle nada fácil.',
      }),
      restriccion: (p) => ({
        titulo: 'HELP & RECOVER · AYUDAR DESDE ÉL.',
        detalle: 'Con ' + pct(p.usoTriple) + ' de uso externo y ' + num2(p.pptTriple) + ' PPT3 no castiga ' +
          'la rotación: es el lado por donde mandar la ayuda y desde donde doblar a los que sí condicionan el partido.',
      }),
    },
  ];

  /* =====================================================================
     1. HELPERS DE FORMATO

     Duplicados a propósito y no tomados de SGADD.formatear(): estos textos
     van dentro de frases generadas ("concentra 42,1% de sus plays"), donde
     hace falta el número suelto, no la celda de una tabla.
     ===================================================================== */

  function pct(v, dec) { return v === null || v === undefined || !isFinite(v) ? '—' : (v * 100).toFixed(dec === undefined ? 1 : dec).replace('.', ',') + '%'; }
  function num1(v) { return v === null || v === undefined || !isFinite(v) ? '—' : v.toFixed(1).replace('.', ','); }
  function num2(v) { return v === null || v === undefined || !isFinite(v) ? '—' : v.toFixed(2).replace('.', ','); }
  function nn(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  function div(a, b) { return (nn(a) !== null && nn(b) !== null && b !== 0) ? a / b : null; }

  /* =====================================================================
     2. MATRIZ DE MÉTRICAS AVANZADAS

     El orden y el agrupado replican el panel del informe impreso: primero
     posesión/eficiencia, después selección de tiro y pérdidas. `sub` es la
     métrica que en el papel va debajo en la misma celda (ORTG trae su
     PPP OF; %USO 3PTS trae su PPT3): son la misma pregunta desde dos
     ángulos — cuánto lo usa y cuánto le rinde — y separarlas en dos filas
     rompe la lectura.
     ===================================================================== */

  const MATRIZ_POSESION = [
    { id: 'POS', label: 'POS' },
    { id: 'PACE', label: 'PACE' },
    { id: 'eFG%', label: 'eFG%' },
    { id: 'RTNG OFF', label: 'ORTG', sub: 'PPP OF' },
    { id: 'RTNG DEF', label: 'DRTG', sub: 'PPP DEF' },
    { id: 'RO%', label: '%REB OF' },
    { id: 'RD%', label: '%REB DEF' },
    { id: 'AST%', label: '%AST' },
  ];

  const MATRIZ_TIRO = [
    { id: 'PT3%', label: '%USO 3PTS', sub: 'PPT3' },
    { id: 'PT2%', label: '%USO 2PTS', sub: 'PPT2' },
    { id: 'PT1%', label: '%USO TL', sub: 'PPT1' },
    { id: 'PePP%', label: '%TOV', sub: 'PP' },
  ];

  /** Una celda de la matriz: valor + ranking + la métrica secundaria. */
  function celdaMatriz(idx, clave, def) {
    const r = idx.leer(clave, def.id);
    if (!r) return null;
    const rk = idx.ranking(clave, def.id);
    const sub = def.sub ? idx.leer(clave, def.sub) : null;
    return {
      valor: r.valor, formateado: r.formateado, percentil: r.percentil,
      puesto: rk ? rk.puesto : null, de: rk ? rk.de : null,
      sub: sub ? { clave: def.sub, valor: sub.valor, formateado: sub.formateado } : null,
    };
  }

  /**
   * Referencia de liga de una métrica. Normalmente es la fila EQUIPO TIPO
   * (que es la mediana, verificado 16/16 columnas — ver punto 3 de
   * CLAUDE.md). Si esa fila no trae la columna (pasa con las opcionales,
   * como PACE en algunas planillas), se cae a la mediana calculada sobre
   * la distribución de los N equipos: es el mismo estadístico, y dejar la
   * columna "Promedio Liga" vacía en pleno informe es peor que
   * recalcularla. NO se invierte el orden: el TIPO manda cuando existe,
   * porque viene de la planilla y es lo que el club ya audita.
   */
  function referenciaLiga(idx, clave, metrica) {
    const r = idx.leer(clave, metrica);
    if (!r) return { valor: null, formateado: '—', calculada: false };
    if (r.tipo !== null && r.tipo !== undefined) {
      return { valor: r.tipo, formateado: r.tipoFormateado, calculada: false, origen: r.ligaOrigen || null };
    }
    /* Un equipo de OTRA zona sin mediana declarada no cae a la de esta: sería
       medirlo con la vara de una liga que no es la suya (punto 80). */
    if (r.ligaOrigen) return { valor: null, formateado: '—', calculada: false, origen: r.ligaOrigen };
    const dist = idx.liga.distribuciones ? idx.liga.distribuciones[metrica] : null;
    const med = (dist && dist.length) ? SGADD.mediana(dist) : null;
    return { valor: med, formateado: SGADD.formatear(metrica, med), calculada: med !== null };
  }

  function filaMatriz(idx, claveL, claveV, def) {
    const met = SGADD.metrica(def.id);
    const liga = referenciaLiga(idx, claveL, def.id);
    if (def.sub) liga.sub = Object.assign({ clave: def.sub }, referenciaLiga(idx, claveL, def.sub));
    /* LA MEDIANA DE CADA UNO (punto 80): con un rival de otra zona, cada
       equipo va al lado de la mediana de SU liga. Sin rival de otra zona
       las dos son la misma y la pantalla muestra una sola columna. */
    const ligaV = referenciaLiga(idx, claveV, def.id);
    if (def.sub) ligaV.sub = Object.assign({ clave: def.sub }, referenciaLiga(idx, claveV, def.sub));
    return {
      ligaLocal: liga,
      ligaVisitante: ligaV,
      id: def.id,
      label: def.label,
      subClave: def.sub || null,
      invertida: met ? !!met.invertida : false,
      local: celdaMatriz(idx, claveL, def),
      visitante: celdaMatriz(idx, claveV, def),
      liga: liga,
    };
  }

  /** Matriz completa A vs B vs mediana de liga, en los dos bloques. */
  function matrizComparativa(idx, claveL, claveV) {
    const eL = idx.get(claveL), eV = idx.get(claveV);
    if (!eL || !eV) return null;
    const oL = eL.__ligaOrigen || null, oV = eV.__ligaOrigen || null;
    return {
      /* Cruzada = los dos equipos NO se miden contra la misma liga. */
      cruzada: !!(oL || oV) && (!oL || !oV || oL.zona !== oV.zona),
      ligaLocal: oL ? (oL.label || 'su liga') : null,
      ligaVisitante: oV ? (oV.label || 'su liga') : null,
      posesion: MATRIZ_POSESION.map(d => filaMatriz(idx, claveL, claveV, d)),
      tiro: MATRIZ_TIRO.map(d => filaMatriz(idx, claveL, claveV, d)),
    };
  }

  /* =====================================================================
     3. RANKINGS EN LA LIGA

     El bloque "RANKING LIGA" del informe. Se listan TODAS las métricas
     pedidas (no solo las buenas): un 17° en eFG% dice tanto como un 1° en
     rebote ofensivo, y el DT necesita las dos caras.
     ===================================================================== */

  const METRICAS_RANKING = [
    { id: 'PACE', label: 'PACE' },
    { id: 'PPP', label: 'PTS/PLAY' },
    { id: 'eFG%', label: 'eFG%' },
    { id: 'RTL%', label: 'RTL%' },
    { id: 'RTNG OFF', label: 'ORTG' },
    { id: 'RTNG DEF', label: 'DRTG' },
    { id: 'PT3%', label: 'USO 3PTS' },
    { id: 'T3%', label: 'EFECTIVIDAD 3PTS' },
    { id: 'RO', label: 'REB OF' },
    { id: 'PP', label: 'TOV' },
    { id: 'PR', label: 'REC' },
  ];

  function rankingsLiga(idx, clave) {
    if (!idx.get(clave)) return [];
    /* Un equipo de otra zona trae sus puestos calculados en SU zona. */
    return METRICAS_RANKING.map(d => {
      const r = idx.leer(clave, d.id);
      const rk = idx.ranking(clave, d.id);
      if (!r || r.valor === null || !rk) return null;
      return {
        id: d.id, label: d.label,
        puesto: rk.puesto, de: rk.de,
        valor: r.valor, formateado: r.formateado,
        /* Tercio superior/inferior en vez de un umbral fijo de puesto: en
           una liga de 12 el 4° es top, en una de 20 es media tabla. */
        tono: rk.puesto <= rk.de / 3 ? 'fuerte' : rk.puesto > (rk.de * 2) / 3 ? 'debil' : 'medio',
      };
    }).filter(Boolean);
  }

  /* =====================================================================
     4. METADATA DEL PARTIDO: récord, splits y último partido
     ===================================================================== */

  /* El rival de un partido cuyo otro lado NO está en el índice: un equipo
     injertado de otra zona juega contra equipos de SU zona (punto 80). El
     texto «A vs B» lo dice; con el nombre limpio del núcleo. */
  function rivalDelTexto(partido, claveEq) {
    const lados = String(partido || '').split(/\s+vs\.?\s+/i);
    if (lados.length !== 2) return '—';
    const otro = SGADD.claveEquipo(lados[0]) === claveEq ? lados[1] : lados[0];
    return SGADD.limpiarNombre ? SGADD.limpiarNombre(otro) : otro;
  }

  /** Rival y marcador de una fila de partido, resuelto contra el otro lado. */
  function detallePartido(idx, e, fila) {
    const p = fila.__id ? idx.partido(fila.__id) : null;
    const otro = p ? p.lados.find(l => l.equipo.clave !== e.clave) : null;
    return {
      id: fila.__id || null,
      fecha: fila.__fecha || null,
      partido: fila.__partido || '',
      rival: otro ? otro.equipo.nombre : rivalDelTexto(fila.__partido, e.clave),
      claveRival: otro ? otro.equipo.clave : null,
      condicion: String(fila['CONDICION'] || '').toUpperCase(),
      resultado: String(fila['RESULTADO'] || '').toUpperCase(),
      pts: nn(fila['PTS']),
      ptsRival: nn(fila['PTSopp']),
    };
  }

  /* LA TABLA DE POSICIONES, para los partidos sin estadísticas (punto 82).
     Se lee perezosa: en el navegador es el global, en Node el módulo. */
  function clasif() {
    if (typeof SGADD_CLASIF !== 'undefined') return SGADD_CLASIF;
    try { return require('./sgadd-clasificacion.js'); } catch (e) { return null; }
  }

  /**
   * La ficha del equipo en la cabecera del informe.
   *
   * PJ, RÉCORD, LOCAL/VISITANTE, RACHA Y ÚLTIMO PARTIDO son los de la TABLA
   * DE POSICIONES (punto 82): con `fila` —la del equipo en Clasificación—
   * suman los partidos cargados sin estadísticas, igual que la tabla y que
   * la ficha de Equipos (punto 44). Sin `fila`, los del índice.
   *
   * LOS PROMEDIOS NO: siguen saliendo de los partidos con box score. Un
   * partido del que solo se sabe el marcador no tiene tiros, rebotes ni
   * minutos; dividir los totales por él daría promedios plausibles y
   * falsos. Por eso la ficha trae `pjConEstadisticas` al lado.
   */
  function fichaEquipo(idx, clave, fila) {
    const e = idx.get(clave);
    if (!e) return null;
    const ultima = e.partidos.length ? e.partidos[e.partidos.length - 1] : null;
    const base = {
      clave: e.clave, nombre: e.nombre,
      pj: e.record.pj, ganados: e.record.ganados, perdidos: e.record.perdidos,
      racha: e.racha,
      local: { pj: e.split.LOCAL.pj, ganados: e.split.LOCAL.ganados, perdidos: e.split.LOCAL.perdidos },
      visitante: { pj: e.split.VISITANTE.pj, ganados: e.split.VISITANTE.ganados, perdidos: e.split.VISITANTE.perdidos },
      ultimoPartido: ultima ? detallePartido(idx, e, ultima) : null,
      pjConEstadisticas: e.record.pj, manuales: 0, detalleManual: [],
    };
    if (!fila || !fila.manuales) return base;
    const C = clasif();
    const cond = C ? C.condicionConManuales(e.split, fila) : null;
    const dm = fila.detalleManual || [];
    const out = Object.assign(base, {
      pj: fila.pj, ganados: fila.pg, perdidos: fila.pp,
      manuales: fila.manuales, detalleManual: dm,
      racha: C ? C.rachaConManuales(e.partidos, dm) : e.racha,
    });
    if (cond) {
      out.local = { pj: cond.LOCAL.pj, ganados: cond.LOCAL.ganados, perdidos: cond.LOCAL.perdidos, manuales: cond.LOCAL.manuales };
      out.visitante = { pj: cond.VISITANTE.pj, ganados: cond.VISITANTE.ganados, perdidos: cond.VISITANTE.perdidos, manuales: cond.VISITANTE.manuales };
    }
    /* El ÚLTIMO partido puede ser uno sin estadísticas: se muestra con su
       marcador y marcado, en vez de un partido anterior. */
    const tUlt = ultima && ultima.__fecha instanceof Date ? ultima.__fecha.getTime() : null;
    const ultM = dm.filter(d => d && d.fecha).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).pop();
    if (ultM) {
      const f = String(ultM.fecha).slice(0, 10).split('-');
      const tM = f.length === 3 ? new Date(Number(f[0]), Number(f[1]) - 1, Number(f[2])).getTime() : null;
      if (tM !== null && (tUlt === null || tM > tUlt)) {
        out.ultimoPartido = { id: null, fecha: new Date(tM), partido: '', rival: ultM.rival ? (SGADD.limpiarNombre ? SGADD.limpiarNombre(ultM.rival) : ultM.rival) : '—', claveRival: null,
          condicion: ultM.rol === 'Local' ? 'LOCAL' : 'VISITANTE', resultado: ultM.gano ? 'GANADO' : 'PERDIDO',
          pts: nn(Number(ultM.puntosPropios)), ptsRival: nn(Number(ultM.puntosRival)), sinEstadisticas: true };
      }
    }
    return out;
  }

  /**
   * Cruces previos entre los dos equipos, del más viejo al más nuevo.
   * Se resuelve por id de partido compartido (no por texto del nombre):
   * "A vs B" como string colisiona entre ida y vuelta — es la misma regla
   * de `idPartido()` que documenta el punto 3 de CLAUDE.md.
   */
  function historialDirecto(idx, claveL, claveV) {
    const eL = idx.get(claveL), eV = idx.get(claveV);
    if (!eL || !eV) return [];
    const cruces = [];
    eL.partidos.forEach(fila => {
      if (!fila.__id || !eV.partidosPorId.has(fila.__id)) return;
      const filaV = eV.partidosPorId.get(fila.__id);
      cruces.push({
        id: fila.__id,
        fecha: fila.__fecha || null,
        partido: fila.__partido || '',
        ptsLocal: nn(fila['PTS']),
        ptsVisitante: nn(filaV['PTS']),
        condicionLocal: String(fila['CONDICION'] || '').toUpperCase(),
        ganoLocal: String(fila['RESULTADO'] || '').toUpperCase() === 'GANADO',
      });
    });
    return cruces;
  }

  /* =====================================================================
     5. ANÁLISIS DEL CICLO RECIENTE (últimos N partidos)

     El bloque más denso del informe impreso. Separa los últimos N partidos
     en ganados y perdidos y, para cada grupo, contesta tres preguntas:

       🚩 Puntos de fuga     — qué se cayó respecto de SU PROPIA temporada
       ✅ Valores de identidad — qué sostuvo respecto de SU PROPIA temporada
       📊 Línea de tiro       — cómo tiró contra la MEDIANA DE LA LIGA

     Ojo con las dos referencias distintas: fuga/identidad se miden contra
     el propio promedio (¿este equipo jugó como él mismo?) y la línea de
     tiro contra la liga (¿tiró bien en términos absolutos?). Mezclarlas
     daba lecturas contradictorias en los primeros borradores.
     ===================================================================== */

  const DELTA = {
    ratingRelevante: 2.0,   // pts por 100 plays: menos que esto es ruido
    efgRelevante: 0.02,     // 2 puntos porcentuales de eFG%
    reboteRelevante: 0.05,  // 5 pp de RO%
  };

  /** Rating ofensivo/defensivo de un subconjunto ya agregado. */
  function ratingsSubset(sub) {
    return {
      off: div(sub.propio['PTS'], sub.propio['PLAYS']),
      def: div(sub.rival['PTS'], sub.rival['PLAYS']),
    };
  }

  function analizarSubset(idx, e, partidos, etiqueta) {
    if (partidos.length < MIN_PARTIDOS_SUBSET) return null;
    const sub = idx.agregarPartidos(e.clave, partidos);
    const r = ratingsSubset(sub);
    const temporada = { off: div(e.totales.propio['PTS'], e.totales.propio['PLAYS']),
                        def: div(e.totales.rival['PTS'], e.totales.rival['PLAYS']) };
    const efgTemporada = e.ponderado['eFG%'];
    const roTemporada = e.ponderado['RO%'];

    const fugas = [], identidad = [];

    /* Por 100 plays, para que "2,5 pts menos" se lea igual que en el
       informe de papel (que trabaja en rating, no en PPP crudo). */
    const dOff = (r.off !== null && temporada.off !== null) ? (r.off - temporada.off) * 100 : null;
    const dDef = (r.def !== null && temporada.def !== null) ? (r.def - temporada.def) * 100 : null;
    const dEfg = (sub.tiro['eFG%'] !== null && efgTemporada !== null) ? sub.tiro['eFG%'] - efgTemporada : null;
    const dRo = (sub.tiro['RO%'] !== null && roTemporada !== null) ? sub.tiro['RO%'] - roTemporada : null;

    if (dOff !== null && dOff <= -DELTA.ratingRelevante) {
      fugas.push('Baja producción ofensiva: anotaron ' + num1(Math.abs(dOff)) + ' pts menos que su media (rating OFF).');
    }
    if (dDef !== null && dDef >= DELTA.ratingRelevante) {
      fugas.push('Permisividad defensiva: el rival anotó ' + num1(dDef) + ' pts sobre la media (rating DEF).');
    }
    if (dEfg !== null && dEfg <= -DELTA.efgRelevante) {
      fugas.push('Déficit en eFG%: el rendimiento estuvo ' + pct(Math.abs(dEfg)) + ' bajo su eficiencia esperada.');
    }
    if (!fugas.length) fugas.push('Rendimiento alineado o superior a su propia media.');

    if (dRo !== null && dRo >= DELTA.reboteRelevante) {
      identidad.push('Control del cristal: capturaron un ' + pct(dRo) + ' más de rebotes ofensivos que su media.');
    }
    const net = (r.off !== null && r.def !== null) ? (r.off - r.def) * 100 : null;
    if (net !== null && net > 0) {
      identidad.push('Balanza de eficiencia positiva: net rating de +' + num1(net) + ' puntos.');
    }
    if (dEfg !== null && dEfg >= DELTA.efgRelevante) {
      identidad.push('Alta efectividad: rendimiento de tiro ' + pct(dEfg) + ' superior a su promedio.');
    }
    if (!identidad.length) identidad.push('Sin una fortaleza que se despegue de su propia media.');

    /* Línea de tiro contra la liga: acá sí la referencia es externa. */
    const lineaTiro = ['T1%', 'T2%', 'T3%'].map(k => {
      const propio = sub.tiro[k];
      const ligaMed = idx.leer(e.clave, k);
      const med = ligaMed ? ligaMed.tipo : null;
      /* Intentos del subconjunto (T1I/T2I/T3I): la matriz y las alertas los
         piden para no sacar conclusiones de 3 libres. `null` si la planilla
         no trae la columna (sumar() la dejaría en 0 y 0 no es «sin dato»). */
      const iv = sub.propio[k.replace('%', 'I')];
      return {
        clave: k, valor: propio, formateado: pct(propio),
        delta: (propio !== null && med !== null) ? propio - med : null,
        intentos: (typeof iv === 'number' && isFinite(iv) && iv > 0) ? iv : null,
      };
    });

    return {
      etiqueta: etiqueta, pj: partidos.length,
      ratingOff: r.off !== null ? r.off * 100 : null,
      ratingDef: r.def !== null ? r.def * 100 : null,
      netRating: net,
      /* Los números que ya se calculaban para escribir las oraciones, ahora
         también sin escribir: la matriz Gana vs Pierde y las alertas (v410)
         leen ESTOS, no parsean texto. `dOff`/`dDef` van por 100 plays. */
      dOff: dOff, dDef: dDef,
      efg: sub.tiro['eFG%'], dEfg: dEfg,
      ro: sub.tiro['RO%'], dRo: dRo,
      fugas: fugas, identidad: identidad, lineaTiro: lineaTiro,
    };
  }

  /** Ciclo reciente partido a partido, separado en ganados y perdidos. */
  function analisisCiclo(idx, clave, ventana) {
    const e = idx.get(clave);
    if (!e || !e.partidos.length) return null;
    const n = ventana || VENTANA_CICLO;
    const ultimos = e.partidos.slice(-n);
    const ganados = ultimos.filter(p => String(p['RESULTADO'] || '').toUpperCase() === 'GANADO');
    const perdidos = ultimos.filter(p => String(p['RESULTADO'] || '').toUpperCase() === 'PERDIDO');
    return {
      ventana: n, pj: ultimos.length,
      ganados: analizarSubset(idx, e, ganados, 'Partidos ganados'),
      perdidos: analizarSubset(idx, e, perdidos, 'Partidos perdidos'),
    };
  }

  /* =====================================================================
     5 bis. LA CARD DE ESCENARIOS · Gana vs Pierde (v410)

     Tres piezas PURAS sobre lo que ya devuelve `analisisCiclo`:
       matrizEscenarios  → la tabla Métrica | Cuando gana | Cuando pierde
       alertasCiclo      → solo las anomalías, por impacto, tope 3
       bajadaTactica     → 1 o 2 líneas de entrenador a entrenador

     Todas las reglas son umbrales con nombre acá abajo: se cambian en un
     solo lugar y el test los toca en el borde. Ninguna lee el DOM ni el módulo de la forma;
     el dato de calendario (forma) llega por argumento.
     ===================================================================== */
  const UMBRAL_ESC = {
    /* Tono de las celdas: los DELTA de arriba para lo que se mide contra la
       propia media, y ±3 pp para el tiro contra la liga (un 3 % de T2 sobre
       cuatro partidos es el mínimo que se despega del ruido de muestra). */
    tiroLiga: 0.03,
    /* Alarma de localía: un split con 4+ PJ y ≤25 % o ≥75 % de victorias, y 40 pp
       o más de distancia con el otro (si los dos son malos no es de localía). */
    localiaPJ: 4, localiaBajo: 0.25, localiaAlto: 0.75, localiaBrecha: 0.40,
    /* Colapso ofensivo / defensa que se cae, en las derrotas, por 100 plays. */
    colapsoOff: -8, caidaDef: 8,
    /* Punto débil de tiro en derrotas: contra la liga y con volumen. Sin
       intentos conocidos NO dispara: no se acusa a un tirador con una muestra
       que no se puede ver. */
    tiroDebilT1: -0.10, tiroDebilT2: -0.06, tiroDebilT3: -0.06, intentosMin: 6,
    /* Calendario exigente: la forma contra lo proyectado por debajo de −5 pts
       y la mitad o más de la ventana contra el tercio alto. */
    calendarioForma: -5, calendarioAlto: 0.5,
    /* Bajada táctica: libres por debajo de 60 % (con 10+ intentos: en cuatro
       partidos hay de sobra y 6 libres no hacen un porcentaje) y brecha de
       eFG% de 7 pp entre ganar y perder. */
    libresBajo: 0.60, libresIntentosMin: 10, brechaEfg: 0.07,
    maxAlertas: 3, maxBajadas: 2,
  };

  /** Número con signo y coma decimal: «+3,2» / «−4,0» (el menos tipográfico no se confunde con un guion). */
  function signado(v, dec) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const t = Math.abs(v).toFixed(dec === undefined ? 1 : dec).replace('.', ',');
    /* −0,04 redondea a «0,0»: no se le pone un menos a un cero. */
    return (v < 0 && Number(t.replace(',', '.')) !== 0 ? '−' : '+') + t;
  }
  /** Puntos porcentuales con signo: 0,034 → «+3,4». */
  function signadoPP(v) { return v === null || v === undefined || !isFinite(v) ? '—' : signado(v * 100, 1); }
  function pctEntero(v) { return Math.round(v * 100) + ' %'; }

  /** pos / neg / nulo según un delta y su umbral; `mejorMenos` invierte (rating DEF: menos es mejor). */
  function tonoDe(delta, umbral, mejorMenos) {
    if (delta === null || delta === undefined || !isFinite(delta)) return null;
    const d = mejorMenos ? -delta : delta;
    if (d >= umbral) return 'pos';
    if (d <= -umbral) return 'neg';
    return 'nulo';
  }

  /**
   * La matriz de la card: filas × {gana, pierde}. Cada celda { valor, fmt, delta,
   * deltaFmt, tono } o null si ese escenario no tiene partidos. Los tonos: verde
   * mejor que su referencia, rojo peor, gris en la media (sin atención táctica);
   * `tono: null` si no hay referencia para medir (el valor se muestra igual).
   */
  function matrizEscenarios(ciclo) {
    if (!ciclo || (!ciclo.ganados && !ciclo.perdidos)) return null;
    const celda = (valor, fmt, delta, deltaFmt, tono) => ({ valor: valor, fmt: fmt, delta: delta, deltaFmt: deltaFmt, tono: tono });
    const filaDe = (id, rotulo, grupo, f) => ({
      id: id, rotulo: rotulo, grupo: grupo,
      gana: ciclo.ganados ? f(ciclo.ganados) : null,
      pierde: ciclo.perdidos ? f(ciclo.perdidos) : null,
    });
    const sinValor = (v) => v === null || v === undefined || !isFinite(v);
    const rating = (campo, dCampo, mejorMenos) => (s) => sinValor(s[campo]) ? null :
      celda(s[campo], num1(s[campo]), s[dCampo], signado(s[dCampo], 1), tonoDe(s[dCampo], DELTA.ratingRelevante, mejorMenos));
    const porcentaje = (campo, dCampo, umbral) => (s) => sinValor(s[campo]) ? null :
      celda(s[campo], pct(s[campo]), s[dCampo], signadoPP(s[dCampo]), tonoDe(s[dCampo], umbral, false));
    const tiro = (clave) => (s) => {
      const l = (s.lineaTiro || []).find(x => x.clave === clave);
      if (!l || sinValor(l.valor)) return null;
      const c = celda(l.valor, pct(l.valor), l.delta, signadoPP(l.delta), tonoDe(l.delta, UMBRAL_ESC.tiroLiga, false));
      c.intentos = l.intentos === undefined ? null : l.intentos;
      return c;
    };
    return {
      pj: ciclo.pj,
      nGana: ciclo.ganados ? ciclo.ganados.pj : 0,
      nPierde: ciclo.perdidos ? ciclo.perdidos.pj : 0,
      sinGanadas: !ciclo.ganados, sinPerdidas: !ciclo.perdidos,
      filas: [
        filaDe('off', 'Rating OFF', 'media', rating('ratingOff', 'dOff', false)),
        filaDe('def', 'Rating DEF', 'media', rating('ratingDef', 'dDef', true)),
        filaDe('efg', 'eFG%', 'media', porcentaje('efg', 'dEfg', DELTA.efgRelevante)),
        filaDe('ro', 'Rebote of.', 'media', porcentaje('ro', 'dRo', DELTA.reboteRelevante)),
        filaDe('t1', 'T1% · libres', 'liga', tiro('T1%')),
        filaDe('t2', 'T2%', 'liga', tiro('T2%')),
        filaDe('t3', 'T3%', 'liga', tiro('T3%')),
      ],
    };
  }

  /** Un tiro con volumen suficiente para opinar: sin intentos conocidos, no. */
  function tiroConVolumen(l, minimo) {
    return !!l && l.valor !== null && l.valor !== undefined && l.delta !== null && l.delta !== undefined
      && typeof l.intentos === 'number' && l.intentos >= minimo;
  }

  /**
   * Las anomalías de un equipo, ordenadas por impacto (el desvío dividido por su
   * propio umbral: 1 = justo en el borde, 2 = el doble) y con tope de 3.
   * `splits` = { local: {pj, ganados, perdidos}, visitante: {...} }.
   * `extra` (opcional, lo trae la capa de UI porque sale de el módulo de forma):
   *   { forma: pts contra lo proyectado, calendario: { n, alto } }.
   * Si nada dispara devuelve [] y la card no pinta la sección.
   */
  function alertasCiclo(ciclo, splits, extra) {
    const U2 = UMBRAL_ESC, out = [];
    const rate = (s) => (s && s.pj > 0) ? s.ganados / s.pj : null;

    if (splits && splits.local && splits.visitante) {
      [['local', 'visitante', 'Local'], ['visitante', 'local', 'Visitante']].forEach(([k, otro, nombre]) => {
        const s = splits[k], o = splits[otro], r = rate(s), ro = rate(o);
        if (r === null || ro === null || s.pj < U2.localiaPJ) return;
        const brecha = Math.abs(r - ro);
        if (brecha < U2.localiaBrecha - 1e-9) return;
        const registro = s.ganados + 'G-' + s.perdidos + 'P';
        if (r <= U2.localiaBajo + 1e-9) {
          out.push({ id: 'alarma-' + k, icono: '🚨', rotulo: 'Alarma ' + nombre.toLowerCase(), valor: registro, tono: 'neg', impacto: brecha / U2.localiaBrecha });
        } else if (r >= U2.localiaAlto - 1e-9) {
          out.push({ id: 'fortaleza-' + k, icono: '💪', rotulo: 'Fortaleza ' + nombre.toLowerCase(), valor: registro, tono: 'pos', impacto: brecha / U2.localiaBrecha });
        }
      });
    }

    const p = ciclo && ciclo.perdidos;
    if (p) {
      if (p.dOff !== null && p.dOff !== undefined && p.dOff <= U2.colapsoOff) {
        out.push({ id: 'colapso-ataque', icono: '📉', rotulo: 'Colapso ofensivo', valor: signado(p.dOff, 1) + ' pts/100', tono: 'neg', impacto: Math.abs(p.dOff) / Math.abs(U2.colapsoOff) });
      }
      if (p.dDef !== null && p.dDef !== undefined && p.dDef >= U2.caidaDef) {
        out.push({ id: 'defensa-cae', icono: '🧱', rotulo: 'Defensa que se cae', valor: signado(p.dDef, 1) + ' pts/100', tono: 'neg', impacto: p.dDef / U2.caidaDef });
      }
      /* Un solo aviso de tiro: el peor por impacto. Tres chips de tiro se
         comerían el tope de 3 y taparían lo demás. */
      const umbrales = { 'T1%': U2.tiroDebilT1, 'T2%': U2.tiroDebilT2, 'T3%': U2.tiroDebilT3 };
      let peor = null;
      (p.lineaTiro || []).forEach(l => {
        const um = umbrales[l.clave];
        if (um === undefined || !tiroConVolumen(l, U2.intentosMin) || l.delta > um + 1e-9) return;
        const imp = l.delta / um;
        if (!peor || imp > peor.impacto) peor = { l: l, impacto: imp };
      });
      if (peor) {
        out.push({ id: 'tiro-debil', icono: '🎯', rotulo: 'Punto débil de tiro', valor: peor.l.clave.replace('%', '') + ' ' + pctEntero(peor.l.valor) + ' · ' + signadoPP(peor.l.delta) + ' pp', tono: 'neg', impacto: peor.impacto });
      }
    }

    const cal = extra && extra.calendario;
    if (extra && typeof extra.forma === 'number' && cal && cal.n > 0 && extra.forma < U2.calendarioForma
        && cal.alto / cal.n >= U2.calendarioAlto - 1e-9) {
      out.push({ id: 'calendario', icono: '📆', rotulo: 'Bache con calendario exigente', valor: cal.alto + ' de ' + cal.n + ' contra el tercio alto', tono: 'aviso', impacto: Math.abs(extra.forma) / Math.abs(U2.calendarioForma) });
    }

    /* Orden estable: a igual impacto, el orden de aparición (localía primero). */
    return out.map((a, i) => ({ a: a, i: i })).sort((x, y) => (y.a.impacto - x.a.impacto) || (x.i - y.i))
      .slice(0, U2.maxAlertas).map(x => x.a);
  }

  /**
   * La bajada táctica: 0, 1 o 2 líneas. Si no dispara nada devuelve [] (no se
   * inventa una frase de relleno). Voz de entrenador, sin jerga estadística.
   */
  function bajadaTactica(ciclo) {
    if (!ciclo) return [];
    const U2 = UMBRAL_ESC, out = [];

    /* Libres: el peor escenario con volumen. */
    let peor = null;
    [ciclo.ganados, ciclo.perdidos].forEach(sub => {
      const l = sub && (sub.lineaTiro || []).find(x => x.clave === 'T1%');
      if (l && l.valor !== null && l.valor !== undefined && typeof l.intentos === 'number'
          && l.intentos >= U2.libresIntentosMin && l.valor < U2.libresBajo - 1e-9 && (!peor || l.valor < peor.valor)) peor = l;
    });
    if (peor) {
      out.push({ id: 'libres', texto: 'Libres flojos (T1 ' + pctEntero(peor.valor) + '): en el cierre, cortar con falta y mandarlo a la línea.',
        impacto: (U2.libresBajo - peor.valor) / 0.10 });
    }

    const g = ciclo.ganados, p = ciclo.perdidos;
    if (g && p && g.efg !== null && g.efg !== undefined && p.efg !== null && p.efg !== undefined && (g.efg - p.efg) > U2.brechaEfg + 1e-9) {
      out.push({ id: 'porcentajes', texto: 'Equipo dependiente de porcentajes: priorizar defensa del tiro exterior (cerrar, negar el triple en transición).',
        impacto: (g.efg - p.efg) / U2.brechaEfg });
    }

    if (p && p.dOff !== null && p.dOff !== undefined && p.dOff <= U2.colapsoOff) {
      out.push({ id: 'sin-plan-b', texto: 'Cuando se le corta el ataque no tiene plan B: negarle la primera opción y obligarlo a resolver tarde en el reloj.',
        impacto: Math.abs(p.dOff) / Math.abs(U2.colapsoOff) });
    }

    return out.map((a, i) => ({ a: a, i: i })).sort((x, y) => (y.a.impacto - x.a.impacto) || (x.i - y.i))
      .slice(0, U2.maxBajadas).map(x => x.a);
  }

  /* =====================================================================
     6. JUGADORES CLAVE DEL RIVAL

     Tabla itemizada + semáforo. El "top 3" se calcula DENTRO del plantel
     del rival, no contra la liga: la pregunta del bloque es "de estos
     siete, ¿a quién le doy la marca?", no "¿es bueno para la liga?".
     Eso último ya lo contesta el ranking de la sección Jugadores.
     ===================================================================== */

  /* `rankPor` es la métrica con la que se ORDENA el semáforo, que no
     siempre es la que se muestra:

     - PTS/PLAY muestra los puntos (número grande) con el PPP debajo, pero
       el top-3 se decide por PTS: la pregunta del bloque es quién anota,
       y el PPP es el contexto de rentabilidad.
     - Las tres columnas de uso muestran el % de plays del jugador, pero
       rankean por INTENTOS ABSOLUTOS (T3I/T2I/T1I). Un jugador de pocos
       minutos que tiró 3 triples en el torneo puede tener 60% de uso
       externo y no es un tirador: el semáforo tiene que marcar volumen
       real dentro de la estructura, no una fracción sobre casi nada. */
  const COLS_JUGADOR = [
    { id: 'MIN', label: 'MIN', formato: 'num1' },
    { id: 'PLAYS', label: 'PLAYS', formato: 'num1' },
    { id: 'eFG%', label: 'eFG%', formato: 'pct' },
    { id: 'PTS', label: 'PTS / PLAY', formato: 'num1', sub: 'PPP', rankPor: 'PTS', destacada: true },
    { id: 'PT3%', label: '%USO 3PTS', formato: 'pct', sub: 'PPT3', rankPor: 'T3I' },
    { id: 'PT2%', label: '%USO 2PTS', formato: 'pct', sub: 'PPT2', rankPor: 'T2I' },
    { id: 'PT1%', label: '%USO TL', formato: 'pct', sub: 'PPT1', rankPor: 'T1I' },
    /* %TOV es invertida: menos es mejor. El semáforo igual marca a los que
       MÁS pierden, porque son a quienes conviene presionar — el color
       señala dónde mirar, no quién es bueno. */
    { id: 'PePP%', label: '%TOV', formato: 'pct', invertida: true },
  ];

  function formatearJ(formato, v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    if (formato === 'pct') return pct(v);
    if (formato === 'num2') return num2(v);
    return num1(v);
  }

  /** Promedio simple de una métrica sobre una lista de jugadores. */
  function promedioDe(jugadores, clave) {
    const vals = jugadores.map(j => nn(j[clave])).filter(v => v !== null);
    if (!vals.length) return null;
    return vals.reduce((a, v) => a + v, 0) / vals.length;
  }

  /**
   * Ficha de la pestaña JUGADORES. Es la fuente PRIMARIA del perfil: los
   * arquetipos ya están calculados ahí contra la liga y no tiene sentido
   * recalcularlos con otro criterio (dos motores de perfil que se
   * contradigan entre secciones es peor que no tener ninguno).
   *
   * Se resuelve tarde, no al cargar el módulo: en el navegador son globals
   * de `sgadd-jugadores.js` y en Node llegan por `require`, y así el orden
   * de carga de los <script> deja de importar.
   *
   * NOTA: la planilla no tiene columna de TALLA ni de posición cargada a
   * mano, así que "datos base de perfil" son los arquetipos calculados,
   * no una ficha física. Si algún día entra una columna de altura, el
   * cruce se enriquece acá y en ningún otro lado.
   */
  function fichaJugadores() {
    if (typeof jugadoresADN === 'function') {
      return {
        adn: jugadoresADN, perfilBase: jugadoresPerfilBase,
        rolFuncional: jugadoresRolFuncional, badges: jugadoresBadges,
        zonasTiro: (typeof ZONAS_TIRO !== 'undefined') ? ZONAS_TIRO : null,
      };
    }
    try {
      const m = require('./sgadd-jugadores.js');
      return {
        adn: m.jugadoresADN, perfilBase: m.jugadoresPerfilBase,
        rolFuncional: m.jugadoresRolFuncional, badges: m.jugadoresBadges,
        zonasTiro: m.ZONAS_TIRO || null,
      };
    } catch (e) { return null; }
  }

  /**
   * Perfil crudo de un jugador para el plan individual. Se arma una sola
   * vez y lo consumen la marca asignada, el rol funcional, la ficha y las
   * claves estratégicas: si cada uno leyera las columnas por su cuenta, un
   * cambio de umbral quedaría aplicado en un lado y no en el otro.
   */
  function perfilJugador(idx, j, totalPlaysEquipo, totalTriplesEquipo) {
    const ficha = fichaJugadores();
    /* La base sale ENTERA del motor de JUGADORES: mismas métricas, mismos
       relativos a la liga, mismos discriminantes de origen. Acá solo se
       agrega lo que depende del plantel, que es lo único que Jugadores no
       puede saber (cuánto del equipo pasa por él). */
    const p = (ficha && ficha.perfilBase) ? ficha.perfilBase(idx, j) : {};
    p.concentracion = div(nn(j['PLAYS']), totalPlaysEquipo);
    /* Talla y puesto SOLO si la fila los trae escritos (ver `biotipoExplicito`). */
    p.biotipo = biotipoExplicito(j);

    /* Etiquetas del ADN compartido, para que el informe muestre las mismas
       que la ficha del jugador. */
    const adn = (ficha && ficha.adn) ? ficha.adn(idx, j) : null;
    p.adn = adn;
    p.jerarquia = adn && adn.jerarquia ? adn.jerarquia.label : null;
    p.rolMinutos = adn && adn.rolMinutos ? adn.rolMinutos.label : null;
    if (!Array.isArray(p.arquetipos)) p.arquetipos = [];
    /* --- Lectura contextual del tiro externo ---
       Acá se decide si se le flota o no, que es la consigna más cara de
       equivocar. Cada flag combina el piso absoluto (economía del básquet)
       con la banda contra la liga (contexto de la categoría): alcanza con
       cualquiera de los dos para tratarlo como amenaza, pero hacen falta
       los dos para tratarlo como regalable. */
    p.bandaPptTriple = bandaLiga(idx, 'PPT3', p.pptTriple, false);
    p.bandaT3 = bandaLiga(idx, 'T3%', p.t3, false);
    p.bandaEfg = bandaLiga(idx, 'eFG%', p.efg, false);
    p.bandaTov = bandaLiga(idx, 'PePP%', p.perdidas, true);
    p.bandaT1 = bandaLiga(idx, 'T1%', p.t1, false);
    /* Lo que vale una jugada promedio en SU liga (la mediana de PPP de los
       equipos): la vara con la que se decide si la falta es negocio. */
    const rPpp = idx.leer ? idx.leer(j['EQUIPO'], 'PPP') : null;
    p.pppLiga = rPpp && typeof rPpp.tipo === 'number' ? rPpp.tipo : null;
    /* Bandas nuevas: las fortalezas y las fugas se leen contra la liga y no
       contra umbrales fijos. Un eFG% de 0,45 es flojo en La Plata y muy malo
       en Liga Argentina — medido: la mediana pasa de 0,469 a 0,530. */
    p.bandaPptDoble = bandaLiga(idx, 'PPT2', p.pptDoble, false);
    p.bandaAstPP = bandaLiga(idx, 'AST-PP', p.astPP, false);
    p.bandaPr = bandaLiga(idx, 'PR', p.pr, false);
    p.bandaRtl = bandaLiga(idx, 'RTL%', p.rtl, false);
    p.bandaFr = bandaLiga(idx, 'FR', p.fr, false);
    p.bandaRo = bandaLiga(idx, 'RO%', p.rebote, false);

    /* Tira de afuera de verdad: sin volumen mínimo no hay regla que valga,
       dos triples en todo el torneo no describen a nadie. */
    p.tiraDeAfuera = (p.t3i !== null && p.t3i >= 1.0);
    p.tiradorSistematico = (p.t3i !== null && p.t3i >= Up(p).volumenTripleSistematico);

    /* Rentable = supera el piso duro O está por encima de su liga. */
    p.tiroExternoRentable = p.tiraDeAfuera && (
      (p.pptTriple !== null && p.pptTriple >= Up(p).pptTripleRentable) ||
      (p.t3 !== null && p.t3 >= Up(p).t3Rentable) ||
      porEncima(p.bandaPptTriple) || porEncima(p.bandaT3));

    /* Frío = por debajo del piso absoluto **Y** por debajo de su liga.
       CONJUNCIÓN, no disyunción: es la asimetría que el comentario de
       arriba viene declarando desde siempre y que el código no cumplía.

       Con la disyunción, alcanzaba con estar bajo en CUALQUIERA de las
       cuatro señales, y como el piso de 0,88 PPT3 cae en el percentil 57
       de La Plata, `tirador-sistematico-frio` se llevaba el 34% de las
       fichas. Peor: ese mismo piso cae en el p35 de Liga Argentina, así
       que la etiqueta significaba cosas distintas según la categoría — lo
       contrario de lo que un umbral absoluto debería garantizar.

       Sin bandas (liga sin muestra) manda el piso absoluto solo: es el
       único dato disponible y negarse a decidir sería peor. */
    const pisoFrio = (p.pptTriple !== null && p.pptTriple < Up(p).pptTripleFrio) ||
      (p.t3 !== null && p.t3 < Up(p).t3Frio);
    /* El contexto es "NO destaca en su liga", no "está en el fondo de su
       liga". Con `porDebajo` estricto la regla se apagaba casi entera (2%
       de las fichas), que es el mismo defecto de P-3 dado vuelta: pedir
       las dos señales en su versión más dura deja la etiqueta sin uso.
       Lo que hay que negar es la contradicción —piso bajo pero por encima
       de su categoría—, no exigir que además sea de los peores. */
    const hayBandaTiro = p.bandaPptTriple !== null || p.bandaT3 !== null;
    const contextoFrio = !hayBandaTiro ||
      (!porEncima(p.bandaPptTriple) && !porEncima(p.bandaT3));
    p.tiroExternoFrio = !p.tiroExternoRentable && pisoFrio && contextoFrio;

    /* Tirador de volumen MEDIO sin renta: tira lo suficiente como para que
       importe (≥ 1 por partido) pero no llega a "sistemático", así que
       ninguna de las tres reglas de tiro lo tocaba. Medido: 17 fichas en
       La Plata y 18 en Jujuy quedaban con su tiro sin mencionar en todo el
       informe. No merece una marca propia —su amenaza principal casi
       siempre es otra— pero sí un bullet de fuga. */
    p.tiroExternoOcasionalFrio = !p.tiroExternoRentable && p.tiraDeAfuera &&
      !p.tiradorSistematico && pisoFrio;

    /* ¿Su tiro externo es la vía principal del ataque rival? Si concentra
       una porción grande de los triples del equipo, invitarlo a tirar es
       invitar al equipo entero a hacer lo que mejor sabe. */
    p.cuotaTriplesEquipo = div(p.t3i, totalTriplesEquipo);
    p.viaPrincipalExterna = p.cuotaTriplesEquipo !== null &&
      p.cuotaTriplesEquipo >= Up(p).viaPrincipalTriple;

    return p;
  }

  /** Rol funcional: delega en el motor de JUGADORES. No hay una segunda
      cascada acá — que existiera es lo que hacía que el mismo jugador
      tuviera un rol en el informe y otro en su ficha. */
  function rolFuncional(perfil) {
    const ficha = fichaJugadores();
    if (ficha && ficha.rolFuncional) return ficha.rolFuncional(perfil);
    return { id: 'complementario', label: 'Rol Complementario', detalle: '' };
  }

  /* =====================================================================
     LOS MODIFICADORES · lo que la cascada descarta no se pierde

     La marca sigue siendo UNA sola —el plan defensivo asigna un defensor
     por rival, no cuatro etiquetas—, pero las señales que la cascada dejó
     atrás vuelven acá como instrucción. Es la otra mitad del arreglo del
     2026-09-20: antes esas señales solo sobrevivían en las 🎯 Claves, y
     por eso la tabla de marcas y las claves podían pedir cosas opuestas
     sobre el mismo jugador.

     Cada modificador declara su EJE, así cae en la celda que corresponde:
     el acoso al drible y la falta son decisiones CON pelota, el box-out
     es responsabilidad SIN pelota.
     ===================================================================== */
  /* Lo que cada marca YA DICE en su propio título: repetirlo como
     modificador es ruido, y en una celda angosta el ruido tapa lo que sí
     es nuevo. «BOX-OUT DE CHOQUE» + «BOX-OUT ASIGNADO OBLIGATORIO» en la
     misma fila es la marca discutiendo consigo misma. */
  const MARCA_YA_LO_DICE = {
    'rebotador': ['boxOut'],
    'generador-riesgoso': ['acosoDrible'],
    'castigable-en-la-linea': ['faltaRentable', 'faltaCara'],
  };

  function modificadoresDe(perfil, marcaId) {
    const p = perfil || {};
    const s = senales(p);
    const dichos = MARCA_YA_LO_DICE[marcaId] || [];
    const m = [];

    if (s.pierdeMucho) {
      m.push({
        id: 'acosoDrible', eje: 'conPelota', icono: '🧤',
        titulo: 'ACOSO AL DRIBLE.',
        detalle: 'Pierde ' + pct(p.perdidas) + ' de sus plays (' + num2(p.perdidasRel) +
          'x la liga): presión sobre el manejo y forzarle el pase bajo presión, sin falta.',
      });
    }
    if (s.faltaEvaluable) {
      /* LA CUENTA A LA VISTA (punto 81). Una falta son DOS libres: 2 × PPT1
         es lo que vale la posesión cortada, y es lo que se compara contra una
         jugada que termina. No es una duplicación — sin el ×2 se compararía
         UN libre contra una posesión entera y toda falta saldría rentable.
         El PPT1 que se cita es el de la tabla del jugador; sin esa columna,
         el T1%, que es el mismo número (un punto por libre convertido). */
      const ppt1 = nn(p.pptLibre) !== null ? p.pptLibre : (p.t1 || 0);
      const esperado = ppt1 * 2;
      /* LA UNIDAD ES LA ACCIÓN CORTADA (punto 82), no «la posesión» del
         equipo: 2 × PPT1 es lo que vale ESA jugada si se la corta con falta,
         y se compara contra lo que vale la misma jugada si termina —su PPT2,
         por doble intentado— o contra la jugada promedio de su liga (PPP). */
      const cuenta = 'PPT1 ' + num2(ppt1) + ' × 2 libres = ' + num2(esperado) + ' puntos por la acción cortada con falta';
      const porEconomia = nn(p.pptDoble) !== null && (esperado + MARGEN_FALTA) <= p.pptDoble;
      m.push(s.faltaRentable ? {
        id: 'faltaRentable', eje: 'conPelota', icono: '🎯',
        titulo: 'FALTA TÁCTICA RENTABLE.',
        detalle: 'Convierte ' + pct(p.t1) + ' de libres' + (porEconomia ? '' : ', por debajo de su liga') +
          ': ' + cuenta +
          (porEconomia ? ', contra ' + num2(p.pptDoble) + ' por doble intentado (PPT2) si termina la jugada'
            : (nn(p.pppLiga) !== null && esperado <= p.pppLiga
              ? ', no más que una jugada promedio de su liga (PPP ' + num2(p.pppLiga) + ')'
              : '') + ', y le baja la eficiencia a la jugada') +
          '. Solo fuera del bonus y con margen de faltas del defensor.',
      } : {
        id: 'faltaCara', eje: 'conPelota', icono: '⚖',
        titulo: 'NO CORTAR CON FALTA.',
        detalle: 'Convierte ' + pct(p.t1) + ' de libres: ' + cuenta + ', contra ' + num2(p.pptDoble) +
          ' por doble intentado (PPT2) si termina la jugada. Cortarla con falta le sube el valor.',
      });
    }
    if (s.dominaElCristal) {
      m.push({
        id: 'boxOut', eje: 'sinPelota', icono: '🏰',
        titulo: 'BOX-OUT ASIGNADO OBLIGATORIO.',
        detalle: 'Domina el cristal (' + num2(p.reboteRel) + 'x la liga en RO% · ' +
          num2(p.reboteDefRel) + 'x en RD%): su defensor busca el contacto antes de mirar el tiro ' +
          'y no abandona el rebote para rotar.',
      });
    }
    return m.filter(x => dichos.indexOf(x.id) === -1);
  }

  /**
   * Marca asignada sugerida: primera de la cascada que calza.
   *
   * `consigna` y `restriccion` salen como {titulo, detalle}. Se exponen
   * además `consignaTexto`/`restriccionTexto` planos, porque el input
   * editable de la tabla y el export a PDF necesitan un string y no un
   * objeto — pero el que manda es el objeto.
   *
   * DESDE 2026-09-20 el par tiene nombre de EJE: `conPelota` y `sinPelota`
   * son el MISMO objeto que `consigna` y `restriccion` (no una copia: dos
   * copias se desincronizan en cuanto alguien edite una). Lo viejo queda
   * porque es el contrato que leen el input editable, el PDF y los tests.
   */
  function marcaSugerida(perfil) {
    const p = PERFILES_MARCA.find(d => {
      try { return d.test(perfil); } catch (e) { return false; }
    }) || PERFILES_MARCA[PERFILES_MARCA.length - 1];

    const armar = (fn) => {
      try {
        const r = fn(perfil);
        return { titulo: String(r.titulo || ''), detalle: String(r.detalle || '') };
      } catch (e) { return { titulo: '', detalle: '' }; }
    };
    const consigna = armar(p.consigna);
    const restriccion = armar(p.restriccion);

    /* LA TAREA se decide AHORA, con el jugador delante: fila = esta marca,
       columnas = sus cuatro dimensiones (ver `tareaDefensiva`). La celda
       muestra la tarea («Defensor Flotador / Ayudador»); el perfil del
       catálogo que la representa va debajo, con su familia. */
    const tarea = tareaDefensiva(perfil, p.id);
    const perfilCatalogo = elegirDefensor(p, perfil);

    return {
      id: p.id, etiqueta: p.etiqueta,
      defensor: tarea.label,
      tarea: tarea,
      perfilCatalogo: perfilCatalogo,
      familiaDefensor: familiaDefensor(perfilCatalogo),
      queBuscar: guiaDeTarea(tarea),
      consigna: consigna, restriccion: restriccion,
      /* Los dos ejes, apuntando a los MISMOS objetos. */
      conPelota: consigna, sinPelota: restriccion,
      modificadores: modificadoresDe(perfil, p.id),
      senales: senales(perfil),
      consignaTexto: (consigna.titulo + ' ' + consigna.detalle).trim(),
      restriccionTexto: (restriccion.titulo + ' ' + restriccion.detalle).trim(),
      /* `porque` se mantiene por compatibilidad con el resto del módulo:
         es la justificación de la consigna, que es la que explica la
         decisión principal. */
      porque: consigna.detalle,
    };
  }

  /* =====================================================================
     FICHA DE ANÁLISIS DE RIVAL (por jugador)

     Fortalezas = por dónde nos daña. Fugas = por dónde lo atacamos. Cada
     bullet es métrica + lectura táctica, nunca la métrica sola: un "PPT3
     1,35" sin la consecuencia en cancha no es scouting, es una planilla.
     ===================================================================== */

  /* ---------------------------------------------------------------------
     BANDAS z EN VEZ DE UMBRALES ABSOLUTOS (P-10)

     Los bullets se leían contra números fijos, y eso los volvía inútiles al
     cambiar de categoría. Medido sobre las dos ligas cargadas:

       "Sin una fisura clara"       La Plata 19%  ·  Liga Argentina  46%
       "Sin fortaleza destacada"    La Plata 21%  ·  Liga Argentina   8%

     El bloque de fugas se apagaba justo donde más falta hace: en una liga
     pareja y de mejor nivel, casi nadie baja de `eFG% < 0,45` o de
     `T1% < 0,40`, así que la mitad de las fichas quedaba sin punto de
     ataque. Ahora cada bullet pregunta "¿está por debajo de SU liga?" y la
     respuesta viaja con el nivel de la categoría.

     Los pocos absolutos que quedan son los que describen economía del
     básquet y no el promedio de una liga: 1,20 pts por triple intentado es
     caro en cualquier lado, y 40% de libres es malo en cualquier lado.
     Verificado: esos dos umbrales caen en el mismo percentil (±1) en las
     dos categorías, mientras que `pptTriplePobre` se movía 26 puntos.
     --------------------------------------------------------------------- */

  /** Sufijo con la lectura de liga, cuando hay banda. */
  function ctx(b) { return b ? ' (' + b.label.toLowerCase() + ')' : ''; }

  /* =====================================================================
     6 bis. PLAN DEFENSIVO COLECTIVO

     El problema que resuelve: hasta acá la tabla de marcas era un listado
     de fichas AISLADAS. Cada celda decía qué hacerle a un jugador, pero
     ninguna decía de dónde sale la ayuda para hacerlo. Y una defensa no es
     la suma de once marcas individuales: si a cuatro rivales les ponés
     "doblar", te quedaste sin nadie para doblar.

     El plan clasifica el ecosistema rival ANTES de escribir las conexiones,
     y después cada celda se escribe sabiendo qué hacen las otras diez:

       FOCOS       → a quién se dobla (y desde dónde sale esa ayuda)
       INTOCABLES  → de quién NO se sale nunca (tiro rentable)
       FUENTES     → desde quién se ayuda (tiro frío o sin renta)
       CRISTAL     → quién exige box-out asignado en vez de rotar

     La regla de coherencia que amarra todo: **si hay un foco tiene que
     haber una fuente**. Si el rival no tiene ningún lado barato, el plan
     lo dice en vez de inventar una ayuda que no existe.
     ===================================================================== */

  /** Cuántos focos como máximo antes de que "doblar a todos" deje de ser
      un plan. Con más de dos, la ayuda se diluye y conviene defender 1x1. */
  const MAX_FOCOS = 2;
  /** Mínimo de tiradores rentables para considerar que el rival abre la
      cancha y las ayudas profundas dejan de ser rentables. */
  const MIN_TIRADORES_SPACING = 3;

  const ESCENARIOS = [
    {
      id: 'franquicia-solitaria',
      label: 'Franquicia solitaria',
      /* Un foco que concentra bastante más que el segundo: el plan puede
         permitirse cargar las ayudas sobre él sin quedar descubierto. */
      test: (e) => e.focos.length === 1 && e.fuentes.length >= 1,
      consigna: (e) => 'Todo el peso de la ayuda va sobre ' + e.focos[0].nombre +
        '. La segunda y la tercera opción defienden 1x1 y saltan al doblaje cuando él ataca.',
    },
    {
      id: 'spacing-alto',
      label: 'Ataque abierto · spacing alto',
      /* Con tres o más tiradores rentables, cada ayuda profunda es un
         triple liberado. El plan cambia de doblar a cerrar líneas. */
      test: (e) => e.intocables.length >= MIN_TIRADORES_SPACING,
      consigna: (e) => 'Con ' + e.intocables.length + ' amenazas externas rentables no hay ayuda profunda que pague: ' +
        'defensa 1x1, close-out corto y negación de la línea de pase. Nadie sale de su tirador.',
    },
    {
      id: 'interior-y-frios',
      label: 'Interior dominante con perímetro frío',
      test: (e) => e.focos.some(f => f.interior) && e.fuentes.length >= 2,
      consigna: (e) => 'La ayuda al poste bajo sale de los perimetrales fríos (' +
        enumerar(e.fuentes.slice(0, 2).map(f => f.nombre)) + '), no del lado de los tiradores.',
    },
    {
      id: 'sin-lado-barato',
      label: 'Sin lado barato',
      /* Caso incómodo y real: todos tiran bien. Decirlo es más útil que
         designar una fuente de ayuda que no existe. */
      test: (e) => e.focos.length >= 1 && e.fuentes.length === 0,
      consigna: () => 'No hay un lado barato desde donde ayudar: la ayuda tiene que salir de rotación corta ' +
        'y volver, o directamente jugar 1x1 y aceptar el duelo.',
    },
    {
      id: 'distribuido',
      label: 'Ataque distribuido',
      test: () => true,
      consigna: (e) => e.focos.length
        ? 'Sin un eje único: marcas individuales firmes y ayuda solo sobre ' +
          enumerar(e.focos.map(f => f.nombre)) + '.'
        : 'Ningún jugador condiciona el plan por sí solo: el partido se define en la disciplina colectiva, no en una marca.',
    },
  ];

  /**
   * Clasifica el plantel rival en los cuatro grupos del plan.
   * Recibe las filas ya calculadas (perfil + marca) para no recalcular
   * nada: el plan no puede contradecir a la tabla que tiene al lado.
   */
  function clasificarEcosistema(filas) {
    const ref = (f, motivo, extra) => Object.assign({
      clave: f.clave, nombre: f.nombre, motivo: motivo,
      interior: !!f.perfil.esInterior,
    }, extra || {});

    /* INTOCABLES primero: la pertenencia a este grupo veta la de FUENTES.
       Es la regla más cara del informe — soltar a un tirador rentable.

       Desde el 2026-09-20 el gate es `amenazaExteriorPrimaria` y no
       `tiroExternoRentable` a secas: a alguien que rinde MÁS adentro no se
       le puede pedir al defensor que no se hunda nunca. Medido en el libro
       real antes del cambio: 6 intocables con PPT3 por debajo de 1,00. */
    const intocables = filas.filter(f => senales(f.perfil).amenazaExteriorPrimaria)
      .map(f => ref(f, 'T3% ' + pct(f.perfil.t3) + ' con ' + num2(f.perfil.pptTriple) + ' por intento'));
    const esIntocable = (f) => intocables.some(x => x.clave === f.clave);

    /* FOCOS: los que obligan a mandar una segunda marca. El motivo cita la
       razón por la que entró, no una métrica cualquiera: decir "7,8% de
       los plays" de alguien que entró por ser referencia interna hace
       parecer que 7,8% es mucho, y no lo es. */
    const motivoFoco = (f) => {
      if (senales(f.perfil).ejeDelAtaque) {
        return pct(f.perfil.concentracion) + ' de los plays del equipo';
      }
      if (f.perfil.adn && f.perfil.adn.jerarquia && f.perfil.adn.jerarquia.id === 'franquicia') {
        return 'jugador franquicia del plantel';
      }
      return f.marca.etiqueta.toLowerCase();
    };
    const focos = filas.filter(f =>
      ['tirador-elite', 'interior-dominante', 'slasher', 'generador-sin-tiro'].indexOf(f.marca.id) !== -1 ||
      senales(f.perfil).ejeDelAtaque ||
      (f.perfil.adn && f.perfil.adn.jerarquia && f.perfil.adn.jerarquia.id === 'franquicia'))
      .sort((a, b) => (b.perfil.concentracion || 0) - (a.perfil.concentracion || 0))
      .slice(0, MAX_FOCOS)
      .map(f => ref(f, motivoFoco(f)));
    const esFoco = (f) => focos.some(x => x.clave === f.clave);

    /* CRISTAL: no se rota desde ellos, se los bloquea. Se calcula ANTES que
       las fuentes porque las dos tareas son incompatibles: no se puede
       pedirle al mismo defensor que sea el primero en rotar y que no
       abandone el box-out. El rebote gana, porque la segunda chance anula
       todo el trabajo defensivo previo. */
    const cristal = filas.filter(f => senales(f.perfil).cristalOfensivo)
      .sort((a, b) => b.perfil.reboteRel - a.perfil.reboteRel)
      .map(f => ref(f, num2(f.perfil.reboteRel) + 'x la mediana de la liga en RO%'));
    const esCristal = (f) => cristal.some(x => x.clave === f.clave);

    /* FUENTES: desde acá sale la ayuda. Tres vetos, en este orden de
       importancia: un intocable NUNCA (soltar un tiro rentable es el error
       más caro), un foco tampoco (el que exige doblaje no puede estar
       ayudando en otro lado) y un reboteador tampoco (ver arriba).

       Y un GENERADOR SIN TIRO tampoco, aunque haya quedado fuera del tope
       de focos: su defensor está en la cobertura del pick & roll (under,
       contener la penetración), y ése no puede ser el primero en rotar.
       Sin este veto, con MAX_FOCOS lleno, el que conduce caía acá por su
       tiro frío y la celda decía «desde acá sale la ayuda» al lado de una
       consigna que dice «doblar el pick & roll» — medido: 7 de 15 en el
       libro de DEPORTIVO.

       Lo mismo con un JUGADOR FRANQUICIA: la jerarquía lo hace candidato a
       foco, y si queda fuera del tope no pasa a ser el lado barato del
       rival — el eje de su equipo no es desde donde se suelta la marca.
       Medido: 1 de 16 franquicias del mismo libro caía acá. */
    const esFranquicia = (f) => !!(f.perfil.adn && f.perfil.adn.jerarquia &&
      f.perfil.adn.jerarquia.id === 'franquicia');
    const fuentes = filas.filter(f => !esIntocable(f) && !esFoco(f) && !esCristal(f) &&
        f.marca.id !== 'generador-sin-tiro' && !esFranquicia(f) &&
        (f.perfil.tiroExternoFrio || f.perfil.tiroExternoOcasionalFrio ||
         ['tirador-ineficiente', 'volumen-sin-eficiencia'].indexOf(f.marca.id) !== -1))
      .sort((a, b) => (a.perfil.pptTriple || 0) - (b.perfil.pptTriple || 0))
      .map(f => ref(f, f.perfil.pptTriple !== null
        ? num2(f.perfil.pptTriple) + ' por triple intentado'
        : 'sin amenaza externa'));

    return { focos, intocables, fuentes, cristal };
  }

  /**
   * Plan defensivo colectivo del cruce.
   *
   * `nuestroPlantel` es opcional y hoy solo se usa para dimensionar el
   * reparto de marcas: la planilla no trae quinteto inicial, así que el
   * plan sugiere PERFILES y el DT pone los nombres.
   */
  function generarPlanDefensivoColectivo(filas, nuestroPlantel) {
    const eco = clasificarEcosistema(filas || []);
    const esc = ESCENARIOS.find(e => { try { return !!e.test(eco); } catch (err) { return false; } });
    const nuestros = (nuestroPlantel || []).length;

    /* La coherencia que hay que poder auditar: un plan que manda a doblar
       sin decir desde dónde no es un plan.

       Con UNA excepción real, no una concesión: en `spacing-alto` la
       ausencia de fuente no es un agujero, es la conclusión. Con tres o más
       tiradores rentables el plan renuncia a ayudar a propósito y pasa a
       1x1 — pedirle una fuente de ayuda sería contradecir su propia
       consigna. Medido en Liga Argentina: 8 de 17 planteles caen ahí. */
    const renunciaAAyudar = esc.id === 'spacing-alto';
    const coherente = eco.focos.length === 0 || eco.fuentes.length >= 1 || renunciaAAyudar;

    return {
      escenario: { id: esc.id, label: esc.label, texto: esc.consigna(eco) },
      focos: eco.focos, intocables: eco.intocables, fuentes: eco.fuentes, cristal: eco.cristal,
      coherente: coherente,
      /* El aviso sale solo cuando falta la ayuda de verdad. En spacing alto
         no falta: se decidió no usarla. */
      aviso: coherente ? null
        : 'El rival no tiene ningún jugador de tiro barato: no hay lado desde donde ayudar sin pagarlo.',
      /* Cuántos defensores nuestros hacen falta con una tarea especial.
         Si supera el plantel disponible, el plan pide priorizar. */
      cargaEspecial: eco.focos.length + eco.intocables.length + eco.cristal.length,
      nuestroPlantel: nuestros || null,
      sobrecargado: nuestros ? (eco.focos.length + eco.intocables.length + eco.cristal.length) > nuestros : false,
    };
  }

  /**
   * Conexión de UN jugador con el resto del plan. Devuelve el texto que se
   * agrega al `detalle` de su consigna y de su restricción — nunca al
   * `titulo`, que es lo único editable por el DT y tiene que seguir siendo
   * su firma.
   */
  function conexionColectiva(fila, plan) {
    if (!plan) return { consigna: '', restriccion: '' };
    const yo = fila.clave;
    const en = (lista) => lista.some(x => x.clave === yo);
    const otros = (lista) => lista.filter(x => x.clave !== yo).map(x => x.nombre);
    const fuente = plan.fuentes.length ? plan.fuentes[0].nombre : null;
    const foco = plan.focos.length ? plan.focos[0].nombre : null;

    if (en(plan.focos)) {
      const ayuda = fuente
        ? 'La ayuda salta desde ' + fuente + (plan.fuentes.length > 1 ? ' o ' + plan.fuentes[1].nombre : '') + '.'
        : 'No hay lado barato: la ayuda es de rotación corta y vuelve.';
      const desde = otros(plan.intocables);
      /* Un tirador de élite es foco Y intocable a la vez: se lo dobla, y
         desde él no se ayuda nunca. Con la cascada a secas se comía la
         segunda mitad, que es justamente la más cara de olvidar. */
      const tambienIntocable = en(plan.intocables)
        ? ' Y NO es la fuente de ayuda del plan: sobre él se va, de él no se sale.'
        : '';
      return {
        consigna: ' ' + ayuda,
        restriccion: (desde.length
          ? ' Nunca desde ' + enumerar(desde) + ': ese tiro es el más caro del cruce.'
          : ' Antes de doblar, chequear que el lado débil esté cubierto.') + tambienIntocable,
      };
    }
    if (en(plan.intocables)) {
      return {
        consigna: ' Su defensor no participa de las ayudas' + (foco ? ' sobre ' + foco : '') + ': se queda.',
        restriccion: fuente
          ? ' NO es la fuente de ayuda del plan: para eso está ' + fuente + '.'
          : ' NO es la fuente de ayuda del plan bajo ninguna circunstancia.',
      };
    }
    if (en(plan.fuentes)) {
      const destino = plan.focos.length ? enumerar(plan.focos.map(f => f.nombre)) : null;
      return {
        consigna: destino
          ? ' Es el lado desde donde mandar la ayuda y doblar a ' + destino + '.'
          : ' Es el lado por donde puede salir la ayuda si hace falta.',
        restriccion: ' Su defensor es el primero que rota: quedarse con él es desperdiciar la única ayuda barata del cruce.',
      };
    }
    if (en(plan.cristal)) {
      return {
        consigna: ' Su defensor NO rota: lo bloquea y termina la posesión.',
        restriccion: ' Si su marca se va a ayudar, el rebote de ataque anula todo el trabajo defensivo previo.',
      };
    }
    return {
      consigna: foco ? ' Puede ceder su marca para doblar a ' + foco + ' si la jugada lo pide.' : '',
      restriccion: '',
    };
  }

  function fortalezasJugador(p) {
    const out = [];
    if (p.pptTriple !== null && p.usoTriple !== null &&
        p.pptTriple >= Up(p).pptTripleElite && p.usoTriple >= 0.25) {
      out.push('PPT3 ' + num2(p.pptTriple) + ' sobre ' + pct(p.usoTriple) +
        ' de uso: castiga cualquier ayuda que lo deje solo en el perímetro.');
    } else if (p.tiroExternoRentable && p.tiraDeAfuera) {
      /* El caso del especialista de pocos minutos: anota poco pero su
         tiro es caro. Sin esta rama quedaba invisible en las fortalezas. */
      out.push('T3% ' + pct(p.t3) + ' con ' + num1(p.t3i) + ' intentos por partido' +
        ctx(p.bandaPptTriple) + ': volumen bajo, pero cada tiro liberado es caro.');
    }
    /* Contra la liga, no contra 1,10 fijo: en Liga Argentina ese piso cae en
       el percentil 61 y describía a más de un tercio del plantel. */
    if (porEncima(p.bandaPptDoble)) {
      out.push('PPT2 ' + num2(p.pptDoble) + ctx(p.bandaPptDoble) + ': ' + (p.esInterior
        ? 'finaliza de espaldas y gana la posición previa a la recepción.'
        : 'gana el primer paso y termina en carrera.'));
    }
    if (porEncima(p.bandaAstPP)) {
      out.push('AST-PP ' + num2(p.astPP) + ctx(p.bandaAstPP) +
        ': genera ventaja para terceros, no solo para él.');
    }
    if (p.reboteRel !== null && p.reboteRel >= Up(p).reboteOfensivoAlto) {
      out.push('RO% ' + num2(p.reboteRel) + 'x la mediana de la liga: convierte tiros errados en segundas chances.');
    }
    /* PR no participaba de NINGUNA regla del informe pese a existir el
       arquetipo "Especialista Defensivo" en la ficha del jugador. Un rival
       que roba condiciona nuestro manejo de pelota y había que decirlo. */
    if (porEncima(p.bandaPr)) {
      out.push('PR ' + num1(p.pr) + ' recuperos' + ctx(p.bandaPr) +
        ': lee las líneas de pase, ojo con los envíos cruzados y el pase de salida.');
    }
    if (p.t1 !== null && p.t1 >= Up(p).t1Confiable && p.usoLibre !== null && p.usoLibre >= Up(p).usoLibreAlto) {
      out.push('T1% ' + pct(p.t1) + ' con ' + pct(p.usoLibre) + ' de sus plays en la línea: el contacto le rinde.');
    }
    /* RTL% y FR tampoco entraban al scouting. Un jugador que vive de la
       línea obliga a defender vertical toda la noche. */
    if (porEncima(p.bandaRtl) && porEncima(p.bandaFr)) {
      out.push('Ataca el contacto: ' + pct(p.rtl) + ' de tasa de tiros libres y ' +
        num1(p.fr) + ' faltas recibidas' + ctx(p.bandaFr) + '. Defensa vertical o se instala en la línea.');
    }
    if (p.usg !== null && p.concentracion !== null && p.concentracion >= Up(p).concentracionAlta) {
      out.push('Concentra ' + pct(p.concentracion) + ' de los plays del equipo: el ataque pasa por él.');
    }
    if (!out.length) out.push('Sin una fortaleza que se despegue del resto del plantel: no condiciona el plan.');
    return out;
  }

  function fugasJugador(p) {
    const out = [];
    if (p.pptTriple !== null && p.usoTriple !== null &&
        p.pptTriple <= Up(p).pptTriplePobre && p.usoTriple >= 0.30) {
      out.push('PPT3 ' + num2(p.pptTriple) + ' con ' + pct(p.usoTriple) +
        ' de uso externo' + ctx(p.bandaPptTriple) + ': su tiro preferido es el que menos le rinde.');
    } else if (p.tiroExternoOcasionalFrio) {
      /* El hueco del tirador de volumen MEDIO: tira entre 1 y 2,5 por
         partido sin renta, así que ninguna de las tres reglas de marca lo
         alcanza y su tiro quedaba sin mencionar en todo el informe.
         Medido: 17 fichas en La Plata y 18 en Jujuy. */
      out.push('Tira ' + num1(p.t3i) + ' triples por partido con ' + num2(p.pptTriple) +
        ' de renta' + ctx(p.bandaPptTriple) + ': poco volumen para perseguirlo, ' +
        'pero es el lanzamiento que le queremos dejar.');
    }
    if (p.perdidasRel !== null && p.perdidasRel >= Up(p).perdidasAltas) {
      out.push('%TOV ' + pct(p.perdidas) + ' (' + num2(p.perdidasRel) +
        'x la liga)' + ctx(p.bandaTov) + ': pierde bajo presión sostenida al drible.');
    } else if (porDebajo(p.bandaTov)) {
      out.push('%TOV ' + pct(p.perdidas) + ctx(p.bandaTov) +
        ': la presión al drible le rinde más de lo que le cuesta al resto del plantel.');
    }
    /* Absoluto a propósito: 40% en la línea es malo en cualquier categoría
       y habilita la falta táctica. La banda cubre el resto del rango. */
    if (p.t1 !== null && p.t1 < Up(p).t1Regalable) {
      out.push('T1% ' + pct(p.t1) + ': la línea es su peor escenario de finalización.');
    } else if (porDebajo(p.bandaT1)) {
      out.push('T1% ' + pct(p.t1) + ctx(p.bandaT1) +
        ': cortar una jugada con falta sobre él cuesta menos que sobre cualquier otro.');
    }
    if (p.esInterior && (p.usoTriple === null || p.usoTriple < 0.10)) {
      out.push('Sin amenaza de triple (' + pct(p.usoTriple || 0) +
        ' de uso): alejarlo del aro lo saca de la jugada.');
    }
    if (porDebajo(p.bandaAstPP)) {
      out.push('AST-PP ' + num2(p.astPP) + ctx(p.bandaAstPP) +
        ': si lo contenemos sin falta, la posesión muere en sus manos.');
    }
    if (porDebajo(p.bandaEfg)) {
      out.push('eFG% ' + pct(p.efg) + ctx(p.bandaEfg) +
        ': su volumen no viene acompañado de eficiencia.');
    }
    /* Un perimetral que no llega al aro es un tiro exterior forzado
       esperando: cerrarle la línea de fondo lo deja sin plan B. */
    if (porDebajo(p.bandaPptDoble) && p.esPerimetral) {
      out.push('PPT2 ' + num2(p.pptDoble) + ctx(p.bandaPptDoble) +
        ': no resuelve cerca del aro, se lo puede empujar a la penetración.');
    }
    if (!out.length) out.push('Sin una fisura clara: el plan pasa por reducirle volumen, no por explotar una debilidad.');
    return out;
  }

  /** Ficha completa de un jugador rival, lista para pintar. */
  function fichaRival(idx, j, totalPlaysEquipo, totalTriplesEquipo) {
    const p = perfilJugador(idx, j, totalPlaysEquipo, totalTriplesEquipo);
    return {
      nombre: p.nombre, clave: p.clave, perfil: p,
      rol: rolFuncional(p),
      marca: marcaSugerida(p),
      fortalezas: fortalezasJugador(p),
      fugas: fugasJugador(p),
    };
  }

  /**
   * REGLA DE ORO DEL CRUCE · el defensor sale SIEMPRE del otro equipo.
   *
   * De qué plantel salen los "nuestros" para defender al equipo `claveRival`.
   * Es el OTRO lado del cruce, y punto. Nunca el equipo que ataca.
   *
   * El bug que cierra: acá se resolvía con `esEquipoPropio()`, o sea "el
   * equipo del club configurado en el JSON". Eso funciona mientras el equipo
   * scouteado sea el ajeno, pero el informe deja elegir el rival a mano
   * (`o.claveRival`) justamente para preparar un partido ajeno o para mirar
   * el cruce desde el otro lado. Cuando el DT scouteaba a Reconquista, el
   * rival era Reconquista Y el "plantel propio" también: la tabla salía con
   * MITIDIERI marcando a MITIDIERI, su propio compañero.
   *
   * El `claveNuestro` explícito manda. El respaldo por `esEquipoPropio()`
   * queda para las llamadas sueltas (`clavesEstrategicas`), pero **excluye
   * al equipo atacante**, así que ni siquiera el fallback puede devolver un
   * compañero. Si después de excluirlo no queda nadie, se devuelve vacío: sin
   * un plantel rival no hay a quién sugerir, y una lista inventada sería
   * peor que ninguna.
   */
  /**
   * ¿Entra a un plan? Los dados de 🔴 BAJA no: no van a estar en la cancha.
   * Lo usan los DOS planteles del informe —el rival (`plantelOrdenado`) y el
   * que defiende (`plantelDefensor`)— y por eso es una sola función: con dos
   * criterios, un jugador dado de baja salía del plan del rival pero seguía
   * contando como defensor disponible. Sin el módulo de estados (Node, o
   * antes de que el DT confirme nada) entran todos.
   */
  function enPlan(j) {
    return (typeof SGADD_BUZON === 'undefined') ? true
      : SGADD_BUZON.enPlan(j['NOMBRES'], j['EQUIPO']);
  }

  function plantelDefensor(idx, claveAtacante, claveNuestro) {
    const porEquipo = idx.liga.jugadoresPorEquipo;
    if (!porEquipo) return [];
    const atacante = idx.get(claveAtacante);
    const claveAt = atacante ? atacante.clave : claveAtacante;

    if (claveNuestro) {
      const e = idx.get(claveNuestro);
      const k = e ? e.clave : claveNuestro;
      if (k === claveAt) return [];   // el cruce degenerado nunca se sirve
      return (porEquipo.get(k) || []).filter(enPlan);
    }

    return Array.from(porEquipo.keys())
      .filter(k => k !== claveAt && SGADD.esEquipoPropio(k))
      .reduce((acc, k) => acc.concat(porEquipo.get(k) || []), [])
      .filter(enPlan);
  }

  /**
   * Tabla de jugadores clave del rival con semáforo top-3 por métrica.
   * Devuelve también las dos filas de cierre del informe impreso:
   * promedio del plantel mostrado y promedio de la liga.
   *
   * `opciones.claveNuestro` es el equipo que DEFIENDE (ver `plantelDefensor`).
   */
  /**
   * El plantel de un equipo, ordenado como lo lee el informe.
   *
   * Por minutos: el que más juega es el que más condiciona el plan,
   * independientemente de cuánto anote.
   *
   * Los dados de BAJA salen: no van a estar en la cancha, así que
   * asignarles una marca es gastar una decisión defensiva en alguien que
   * no juega. Sus datos SÍ siguen contando en las medianas de la
   * competencia (`enMedianas`), que es lo que decidió el club: los
   * partidos que jugó, los jugó. Sin el módulo de estados cargado —Node, o
   * antes de que el DT confirme nada— todos pasan.
   *
   * VIVE EN UNA SOLA FUNCIÓN porque `jugadoresClave` se queda con los
   * primeros y `restoDelPlantel` con el resto: dos ordenamientos calcados
   * terminan cortando en distinto lugar, y un jugador saldría en los dos
   * bloques o en ninguno.
   */
  function plantelOrdenado(idx, clave) {
    const e = idx.get(clave);
    if (!e) return [];
    return (idx.liga.jugadoresPorEquipo.get(e.clave) || [])
      .filter(enPlan)
      .slice()
      .sort((a, b) => (nn(b['MIN']) || 0) - (nn(a['MIN']) || 0));
  }

  function jugadoresClave(idx, clave, limite, opciones) {
    const e = idx.get(clave);
    if (!e) return null;
    const n = limite || TOP_JUGADORES;
    const o = opciones || {};

    const plantel = plantelOrdenado(idx, e.clave);
    const elegidos = plantel.slice(0, n);
    if (!elegidos.length) return null;

    const totalPlays = plantel.reduce((s, j) => s + (nn(j['PLAYS']) || 0), 0);
    /* Sobre el plantel COMPLETO, no sobre los elegidos: la cuota de
       triples de un jugador se mide contra todo lo que tira el equipo. */
    const totalTriples = plantel.reduce((s, j) => s + (nn(j['T3I']) || 0), 0);

    /* Semáforo: top 3 por métrica DENTRO de los elegidos, ordenado por
       `rankPor` cuando la columna lo define (volumen absoluto de tiros,
       puntos) y por el valor mostrado cuando no. Siempre descendente:
       "más" es lo destacable en todas las columnas, incluida %TOV. */
    const top = {};
    COLS_JUGADOR.forEach(c => {
      const metricaRank = c.rankPor || c.id;
      top[c.id] = elegidos
        .map(j => ({ clave: j.__clave, v: nn(j[metricaRank]) }))
        .filter(x => x.v !== null)
        .sort((a, b) => b.v - a.v)
        .slice(0, TOP_SEMAFORO)
        .map(x => x.clave);
    });

    const filas = elegidos.map(j => {
      const perfil = perfilJugador(idx, j, totalPlays, totalTriples);
      const celdas = {};
      COLS_JUGADOR.forEach(c => {
        const v = nn(j[c.id]);
        const sub = c.sub ? nn(j[c.sub]) : null;
        celdas[c.id] = {
          valor: v, formateado: formatearJ(c.formato, v),
          sub: c.sub ? { clave: c.sub, valor: sub, formateado: num2(sub) } : null,
          destacado: top[c.id].indexOf(j.__clave) !== -1,
          puestoInterno: top[c.id].indexOf(j.__clave) + 1,   // 0 = fuera del top
        };
      });
      return {
        clave: j.__clave, nombre: perfil.nombre, perfil: perfil, celdas: celdas,
        rol: rolFuncional(perfil),
        marca: marcaSugerida(perfil),
        fortalezas: fortalezasJugador(perfil),
        fugas: fugasJugador(perfil),
      };
    });

    /* ------------------------------------------------------------------
       SEGUNDA PASADA · el plan colectivo

       Hace falta que las once fichas estén calculadas para saber quién es
       foco, quién intocable y quién fuente de ayuda. Recién con el mapa
       completo se pueden escribir las conexiones entre celdas: una marca
       que dice "doblar" necesita que otra diga "desde acá sale la ayuda".

       El texto se agrega SOLO al `detalle`. El `titulo` en mayúsculas es
       la firma del DT y sigue siendo lo único editable.
       ------------------------------------------------------------------ */
    const nuestroPlantel = plantelDefensor(idx, e.clave, o.claveNuestro);
    const plan = generarPlanDefensivoColectivo(filas, nuestroPlantel);

    /* La carga se reparte sobre las filas ordenadas por minutos, que ya es
       el orden de la tabla: el que más juega elige perfil primero. */
    const usados = {};
    filas.forEach(f => {
      const def = elegirDefensorBalanceado(
        PERFILES_MARCA.find(m => m.id === f.marca.id), f.perfil, usados);
      if (def) {
        usados[def] = (usados[def] || 0) + 1;
        f.marca.perfilCatalogo = def;
        f.marca.familiaDefensor = familiaDefensor(def);
      }
      /* La TAREA y qué buscar para cumplirla. Ningún nombre propio: quién
         de nuestro plantel lo hace lo decide el cuerpo técnico. La guía sale
         de la tarea y no de la familia del catálogo: la familia describe un
         defensor genérico, la tarea lo que hay que hacerle a ESTE rival. */
      f.marca.queBuscar = guiaDeTarea(f.marca.tarea);
      const cx = conexionColectiva(f, plan);
      f.plan = {
        foco: plan.focos.some(x => x.clave === f.clave),
        intocable: plan.intocables.some(x => x.clave === f.clave),
        fuente: plan.fuentes.some(x => x.clave === f.clave),
        cristal: plan.cristal.some(x => x.clave === f.clave),
      };
      if (cx.consigna) {
        f.marca.consigna.detalle += cx.consigna;
        f.marca.consignaTexto = (f.marca.consigna.titulo + ' ' + f.marca.consigna.detalle).trim();
      }
      if (cx.restriccion) {
        f.marca.restriccion.detalle += cx.restriccion;
        f.marca.restriccionTexto = (f.marca.restriccion.titulo + ' ' + f.marca.restriccion.detalle).trim();
      }
    });

    const promedioFila = (jugs) => {
      const out = {};
      COLS_JUGADOR.forEach(c => {
        const v = promedioDe(jugs, c.id);
        out[c.id] = { valor: v, formateado: formatearJ(c.formato, v) };
      });
      return out;
    };
    const promEquipo = promedioFila(elegidos);
    const promLiga = promedioFila(idx.liga.jugadoresCalificados || []);

    /* Comparación de la fila de cierre: verde si el plantel está MEJOR que
       la liga, rojo si está peor, neutro si empatan. Se respeta la
       dirección de la métrica (en %TOV, menos es mejor): pintar de verde
       a un equipo que pierde más pelotas que la liga contradiría el resto
       del sistema, donde el verde siempre significa ventaja. */
    COLS_JUGADOR.forEach(c => {
      const a = promEquipo[c.id].valor, b = promLiga[c.id].valor;
      let cmp = 'neutro';
      if (a !== null && b !== null && Math.abs(a - b) > 1e-9) {
        const mejor = c.invertida ? a < b : a > b;
        cmp = mejor ? 'mejor' : 'peor';
      }
      promEquipo[c.id].comparacion = cmp;
      promEquipo[c.id].delta = (a !== null && b !== null) ? a - b : null;
    });

    return {
      equipo: e.nombre, clave: e.clave,
      columnas: COLS_JUGADOR,
      filas: filas,
      plan: plan,
      promedioEquipo: promEquipo,
      promedioLiga: promLiga,
      totalPlays: totalPlays,
      totalTriples: totalTriples,
    };
  }

  /* =====================================================================
     6 bis. EL RESTO DEL PLANTEL · el arma principal del banco, de un vistazo

     `jugadoresClave` se queda con los ocho que más juegan, que son los que
     condicionan el plan. Los otros —cuatro, ocho, a veces doce— no
     aparecían en ninguna parte del informe. El bloque los nombra en una
     fila cada uno: su muestra, su arma principal y sus etiquetas; los de
     menos de 5 minutos por partido, solo por su nombre al pie.

     SIN ALERTAS, Y A PROPÓSITO. Tuvo alertas de impacto —una tasa por
     minuto 35% por encima de la mediana de su rol— y se sacaron a pedido
     del club (2026-09-12): son jugadores de baja rotación y el bloque está
     para leer su arma principal rápido, no para sumarle a la fila otra capa
     de semáforo. El motor que las calculaba se fue con la vista: sin nadie
     que las muestre era cálculo muerto corriendo en cada informe, con tests
     que verificaban algo que el DT no ve. Está en el historial (fd6d842)
     si alguna vez vuelve.
     ===================================================================== */

  /* EL PISO DE LA TABLA · 5 minutos por partido (pedido del club,
     2026-09-12). Por debajo de eso la fila no tiene arma principal que
     leer —un «0,0/0,1 x PJ» no describe a nadie— y la tabla se llenaba de
     renglones que el DT salteaba. No se los esconde: van al pie del bloque
     por su nombre, porque saber que ESTÁN en el plantel es información.

     Es un número PROPIO y no el `MIN_MINUTOS` (8) del punto 4: aquél dice
     cuándo un PORCENTAJE deja de ser ruido; éste, cuándo vale la pena
     darle una fila a alguien. Con 8 se irían a la nota jugadores de
     rotación corta que sí tienen un arma para leer.

     El `MIN` de `PROMEDIOS J` ya es por partido. Sin minutos cargados
     también va a la nota: no hay fila que armarle a un dato ausente. */
  const MIN_MINUTOS_TABLA_RESTO = 5;

  /**
   * LA VÍA DE GOL DE MAYOR VOLUMEN · doble, triple o libre.
   *
   * SE ELIGE POR EL PESO EN SUS PLAYS (`PT2%`/`PT3%`/`PT1%`), NO POR LOS
   * INTENTOS CRUDOS. Es la misma «distribución por zona» del tab Tiro
   * (`ZONAS_TIRO`), y la diferencia importa en una sola vía pero importa
   * mucho: DOS libres son UN play, así que por intentos el que va seguido
   * a la línea saldría «tirador de libres» con la mitad de sus ataques
   * terminando en otro lado. Sin la columna de peso —un libro viejo— se
   * decide por intentos, que es lo único que queda; con empate de peso,
   * desempatan los intentos.
   *
   * EL PAR VA POR PARTIDO, SIEMPRE, aunque el libro traiga el acumulado
   * (pedido del club, 2026-09-12). En una fila de banco se compara un
   * jugador contra otro, y «1,2/2,8 x PJ» se compara sin pensar en cuántos
   * partidos jugó cada uno; la muestra la dicen los PJ, que van en la misma
   * fila. El % y el PPT son las columnas de la hoja de PROMEDIOS —tasas
   * sobre los totales de la temporada—: el cociente del par, redondeado a
   * un decimal, daría otro número para la misma pregunta.
   *
   * `null` si el jugador no registra un solo intento: no hay vía que
   * nombrar, y un «Doble 0/0» se lee como un fracaso.
   */
  function viaDeGolLider(j) {
    const f = fichaJugadores();
    const zonas = (f && f.zonasTiro) || null;
    if (!zonas || !j) return null;
    const cand = zonas
      .map(z => ({ z: z, peso: nn(j[z.peso]), i: nn(j[z.i]) }))
      .filter(x => x.i !== null && x.i > 0);
    if (!cand.length) return null;
    const porPeso = cand.every(x => x.peso !== null);
    cand.sort((a, b) => (porPeso ? (b.peso - a.peso) : 0) || (b.i - a.i));
    const g = cand[0].z;
    const c = nn(j[g.c]);
    const i = nn(j[g.i]);
    return {
      id: g.id, label: g.label, criterio: porPeso ? 'peso' : 'intentos',
      peso: cand[0].peso,
      /* Promedios por partido: los de la fila de PROMEDIOS J. */
      convertidos: c, intentos: i,
      claveConv: g.c, claveInt: g.i, clavePct: g.conv, clavePpt: g.ppp,
      pct: nn(j[g.conv]) !== null ? j[g.conv] : div(c, i),
      ppt: nn(j[g.ppp]),
    };
  }

  /**
   * El resto del plantel del rival: los que no entraron al análisis
   * principal, con su muestra, su arma principal y sus etiquetas.
   *
   * `filas` son los de 5 minutos o más por partido; `pocosMinutos`, los de
   * menos, SOLO con su nombre —la nota del pie no lleva estadísticas ni
   * etiquetas, y armárselas sería trabajo que nadie lee—. Los dos van en el
   * orden del plantel, de más a menos minutos.
   *
   * `null` si no sobra nadie — un bloque vacío diciendo «no hay resto» es
   * ruido en un informe que ya tiene ocho secciones.
   */
  function restoDelPlantel(idx, clave, opciones) {
    const e = idx.get(clave);
    if (!e) return null;
    const o = opciones || {};
    const desde = o.desde || TOP_JUGADORES;
    const plantel = plantelOrdenado(idx, e.clave);
    const resto = plantel.slice(desde);
    if (!resto.length) return null;

    const ficha = fichaJugadores();
    const juega = (j) => nn(j['MIN']) !== null && j['MIN'] >= MIN_MINUTOS_TABLA_RESTO;
    const pocosMinutos = resto.filter(j => !juega(j)).map(j => ({
      clave: j.__clave, nombre: String(j['NOMBRES'] || '').trim(), min: nn(j['MIN']),
    }));
    const filas = resto.filter(juega).map((j) => {
      const adn = (ficha && ficha.adn) ? ficha.adn(idx, j) : null;
      const perfil = (adn && adn.perfil) ? adn.perfil
        : ((ficha && ficha.perfilBase) ? ficha.perfilBase(idx, j) : {});
      const rol = (adn && adn.rolFuncional) ? adn.rolFuncional : rolFuncional(perfil);
      const pj = nn(j['PJ']);
      return {
        clave: j.__clave, nombre: perfil.nombre || String(j['NOMBRES'] || '').trim(),
        perfil: perfil, adn: adn, rol: rol,
        /* Las MISMAS etiquetas que pintan la ficha del jugador y el
           informe de arriba: se piden al motor compartido, no se rearman
           acá (punto 8). */
        etiquetas: (ficha && ficha.badges && adn) ? ficha.badges(adn) : [],
        min: nn(perfil.min), pj: pj,
        plays: nn(perfil.plays), pts: nn(perfil.pts), usg: nn(perfil.usg),
        via: viaDeGolLider(j),
      };
    });

    return {
      equipo: e.nombre, clave: e.clave,
      desde: desde, total: plantel.length,
      filas: filas,
      pocosMinutos: pocosMinutos,
    };
  }

  /* =====================================================================
     7. CLAVES ESTRATÉGICAS DINÁMICAS

     No hay una lista fija de bullets: cada regla mira el plantel del rival
     y se activa sola si los datos la justifican. Un informe contra un
     equipo de tiradores y otro contra un equipo de pintura salen distintos
     sin tocar código.
     ===================================================================== */

  const REGLAS_CLAVE = [
    {
      id: 'ejes-eficiencia', icono: '📉', titulo: 'Ejes de eficiencia',
      buscar: (ps) => ps.filter(p => senales(p).ejeDelAtaque),
      texto: (ms) => 'Neutralizar a ' + nombres(ms) + ': concentra' + (ms.length > 1 ? 'n' : '') + ' ' +
        ms.map(m => pct(m.concentracion)).join(' y ') + ' de los plays del equipo. ' +
        'Sacarlo' + (ms.length > 1 ? 's' : '') + ' del partido descompone la ofensiva entera.',
    },
    {
      id: 'clausura-tiradores', icono: '🏹', titulo: 'Clausura de tiradores',
      buscar: (ps) => ps.filter(p => senales(p).castigaDeTresCaro),
      texto: (ms) => 'Deny y close-out largo sobre ' + nombres(ms) + ': ' +
        detallePorJugador(ms, m => 'saca ' + num2(m.pptTriple) + ' pts por triple intentado') +
        '. Es el tiro más caro que conceden.',
    },
    {
      id: 'invitacion-triple', icono: '🎁', titulo: 'Invitación selectiva al triple',
      buscar: (ps) => ps.filter(p => senales(p).invitableAlTriple),
      texto: (ms) => 'Regalarle el perímetro a ' + nombres(ms) + ': tira' + (ms.length > 1 ? 'n' : '') +
        ' mucho de afuera con ' + ms.map(m => num2(m.pptTriple)).join(' y ') + ' de renta por intento. ' +
        'Cerrar los caminos a la pintura y dejar que siga' + (ms.length > 1 ? 'n' : '') + ' lanzando.',
    },
    {
      id: 'disciplina-bonus', icono: '🚫', titulo: 'Disciplina de bonus / control de T1',
      buscar: (ps) => ps.filter(p => senales(p).protegeLaLinea),
      texto: (ms) => 'Defensa vertical sin contacto sobre ' + nombres(ms) + ': ' +
        detallePorJugador(ms, m => 'convierte ' + pct(m.t1) + ' de libres con ' + pct(m.usoLibre) + ' de sus plays en la línea') +
        '. Mandarlo' + (ms.length > 1 ? 's' : '') + ' a la línea es regalarle puntos.',
    },
    {
      id: 'castigo-linea', icono: '🎯', titulo: 'Falta táctica rentable',
      /* La misma decisión que el modificador de la marca: el que tiene la
         falta rentable está acá, o las claves y la tabla se contradicen. */
      buscar: (ps) => ps.filter(p => senales(p).faltaRentable),
      texto: (ms) => 'Si hay que cortar una jugada, la falta va sobre ' + nombres(ms) + ' (' +
        ms.map(m => pct(m.t1)).join(' y ') + ' en libres). Cambiar una posesión por sus tiros libres ' +
        'baja el valor esperado de esa jugada.',
    },
    {
      id: 'presion-conduccion', icono: '🧤', titulo: 'Presión a la conducción',
      buscar: (ps) => ps.filter(p => senales(p).presionable),
      texto: (ms) => 'Trap y acoso al drible sobre ' + nombres(ms) + ': ' +
        detallePorJugador(ms, m => 'pierde ' + pct(m.perdidas) + ' de sus plays (' + num2(m.perdidasRel) + 'x la liga)') +
        '. El error propio es la forma más barata de defenderlos.',
    },
    {
      id: 'cristal', icono: '🏰', titulo: 'Control del cristal',
      buscar: (ps) => ps.filter(p => senales(p).cristalOfensivo),
      texto: (ms) => 'Box-out asignado sobre ' + nombres(ms) + ' (' +
        ms.map(m => num2(m.reboteRel) + 'x la liga en rebote ofensivo').join('; ') +
        '). Sin cargado físico nos generan segundas oportunidades toda la noche.',
    },
    {
      id: 'pintura', icono: '🛡', titulo: 'Colapso de la pintura',
      buscar: (ps) => ps.filter(p => senales(p).colapsaLaPintura),
      texto: (ms) => 'Ayuda temprana sobre ' + nombres(ms) + ': ' +
        detallePorJugador(ms, m => 'rinde ' + num2(m.pptDoble) + ' por doble intentado') +
        '. Obligarlos a soltar la pelota antes de la posición de tiro.',
    },
    {
      /* NUEVA. `PR` era la única métrica defensiva del rival que el informe
         no miraba: ocho reglas y ninguna hablaba de sus manos. Un plantel
         que roba por encima de su liga condiciona NUESTRO manejo, y eso se
         prepara antes del partido, no en el primer tiempo muerto. */
      id: 'lineas-de-pase', icono: '🧲', titulo: 'Líneas de pase del rival',
      buscar: (ps) => ps.filter(p => senales(p).robaBalones),
      texto: (ms) => 'Manos activas en ' + nombres(ms) + ': ' +
        detallePorJugador(ms, m => 'recupera ' + num1(m.pr) + ' balones por partido') +
        '. Nada de pases cruzados ni de salida en bandeja: pivotear y pasar con el cuerpo entre medio.',
    },
    {
      /* NUEVA. La contracara barata del bloque de tiro: los que lanzan lo
         suficiente para que importe pero no lo suficiente para perseguirlos.
         Sin esta clave, el DT no tenía dónde leer que ESE es el tiro que
         conviene conceder cuando hay que elegir. */
      id: 'concesion-perimetral', icono: '📐', titulo: 'Concesión perimetral selectiva',
      buscar: (ps) => ps.filter(p => senales(p).concesionPerimetral),
      texto: (ms) => 'Si hay que soltar a alguien, es ' + nombres(ms) + ': ' +
        detallePorJugador(ms, m => 'lanza ' + num1(m.t3i) + ' triples con ' + num2(m.pptTriple) + ' de renta') +
        '. Volumen bajo para perseguirlos, renta baja para preocuparse: cerrar el aro y aceptar ese tiro.',
    },
  ];

  /** Enumeración natural: "A", "A y B", "A, B y C". Con `join(' y ')` a
      partir de tres elementos queda "A y B y C", que se lee a los tropezones
      en un informe que el DT lee en voz alta al plantel. */
  function enumerar(items) {
    if (!items.length) return '';
    if (items.length === 1) return items[0];
    return items.slice(0, -1).join(', ') + ' y ' + items[items.length - 1];
  }

  /**
   * Marca un nombre para que salga en negrita. Se usa `**...**` y NO
   * `<b>` a propósito: el motor es puro y su salida se escapa antes de
   * inyectarla en el DOM. Si emitiera HTML habría que dejar de escapar el
   * resumen entero, y un nombre de jugador con `<` en la planilla se
   * convertiría en un agujero. La UI escapa primero y recién después
   * convierte el marcador (`scoutNegritas`).
   */
  function neg(nombre) { return '**' + nombre + '**'; }

  function nombres(perfiles) { return enumerar(perfiles.map(p => p.nombre)); }

  /**
   * Detalle por jugador de una clave. Con UNO solo omite el nombre: ya lo
   * dijo la frase de arriba y repetirlo da "…sobre LOPEZ. LOPEZ saca 1,38",
   * que es como lee un informe generado por una máquina. Con varios sí hace
   * falta, para saber qué número es de quién.
   */
  function detallePorJugador(ms, fn) {
    if (ms.length === 1) return fn(ms[0]);
    return ms.map(m => m.nombre + ' ' + fn(m)).join('; ');
  }

  /**
   * Corre todas las reglas contra el plantel del rival y devuelve solo las
   * que se activaron, con los jugadores que las dispararon.
   */
  function clavesEstrategicas(idx, clave, limite, opciones) {
    const tabla = jugadoresClave(idx, clave, limite, opciones);
    if (!tabla) return [];
    const perfiles = tabla.filas.map(f => f.perfil);
    return REGLAS_CLAVE.map(r => {
      const marcados = r.buscar(perfiles);
      if (!marcados.length) return null;
      /* Los más determinantes primero dentro de cada clave: si la regla
         marcó a cuatro jugadores, el DT igual actúa sobre los dos que más
         juegan. */
      const orden = marcados.slice().sort((a, b) => (b.min || 0) - (a.min || 0)).slice(0, 3);
      return {
        id: r.id, icono: r.icono, titulo: r.titulo,
        jugadores: orden.map(p => p.nombre),
        texto: r.texto(orden),
      };
    }).filter(Boolean);
  }

  /* =====================================================================
     8. RESUMEN EJECUTIVO

     Un párrafo que une el diagnóstico de equipo (matriz + ciclo) con el
     plan individual. Se arma de las mismas piezas que ya calcularon los
     bloques de arriba: no vuelve a leer nada de `idx` por su cuenta, para
     que no pueda contradecir a la tabla que está justo encima.
     ===================================================================== */

  /**
   * Síntesis ejecutiva del plan. Seis tramos fijos, todos alrededor de los
   * JUGADORES y no del equipo como bloque:
   *
   *   1. ritmo y balance defensivo
   *   2. eje de ataque y creación (volumen + PPP)
   *   3. a quién NO se puede soltar (stay home)
   *   4. a quién conviene invitar a tirar
   *   5. carga del cristal (box-out asignado)
   *   6. criterio global + momento reciente
   *
   * La prioridad la marcan MIN y PLAYS: se nombra primero a los que el
   * motor de JUGADORES clasifica como Clave o Importante por su banda de
   * minutos, porque son los que van a estar en cancha en los momentos que
   * definen el partido. Los de rotación baja entran solo si disparan una
   * regla puntual (un tirador caro de 12 minutos sigue siendo caro).
   *
   * NUNCA se los llama titulares: la planilla no trae el quinteto inicial
   * y 25 minutos de promedio los puede hacer un sexto hombre.
   */
  function resumenEjecutivo(idx, claveNuestro, claveRival) {
    const eR = idx.get(claveRival);
    if (!eR) return '';
    /* Misma tabla que pinta el bloque de arriba, con el mismo defensor: si
       el resumen recalculara con otro plantel, el texto contradiría al
       cuadro que tiene al lado. */
    const tabla = jugadoresClave(idx, claveRival, null, { claveNuestro: claveNuestro });
    if (!tabla || !tabla.filas.length) return '';

    const partes = [];
    const filas = tabla.filas;
    const orden = (fn) => filas.slice().sort((a, b) => (fn(b) || 0) - (fn(a) || 0));

    /* Carga alta = Clave o Importante por banda de minutos. Es la etiqueta
       del motor centralizado, no un umbral propio de este archivo. */
    const cargaAlta = (f) => f.perfil.adn && f.perfil.adn.rolMinutos &&
      ['clave', 'importante'].indexOf(f.perfil.adn.rolMinutos.id) !== -1;
    /* Prioriza a los de carga alta sin descartar al resto: un especialista
       de pocos minutos que dispara una regla se nombra igual, pero después. */
    const priorizar = (lista) => lista.slice().sort((a, b) => {
      const d = (cargaAlta(b) ? 1 : 0) - (cargaAlta(a) ? 1 : 0);
      return d !== 0 ? d : (b.perfil.min || 0) - (a.perfil.min || 0);
    });

    /* ---- 1. Ritmo y balance defensivo ---- */
    const pace = idx.leer(claveRival, 'PACE');
    if (pace && pace.percentil !== null) {
      partes.push(neg(eR.nombre) + (pace.percentil >= 66
        ? ' juega a ritmo alto (' + pace.formateado + '), así que el plan individual se sostiene o se cae con el balance defensivo.'
        : pace.percentil <= 34
          ? ' juega a ritmo controlado (' + pace.formateado + '): pocas posesiones, y cada marca individual pesa el doble.'
          : ' maneja un ritmo de media tabla (' + pace.formateado + '): el partido lo definen los duelos, no el tempo.'));
    }

    /* ---- 2. Eje de ataque y creación ---- */
    const porPlays = orden(f => f.perfil.concentracion);
    const eje = porPlays[0];
    if (eje && eje.perfil.concentracion !== null) {
      const segundo = porPlays[1];
      partes.push('El ataque pasa por ' + neg(eje.nombre) + ' (' + pct(eje.perfil.concentracion) +
        ' de los plays del equipo, ' + num1(eje.perfil.pts) + ' pts con ' + num2(eje.perfil.ppp) + ' PPP, ' +
        eje.rol.label.toLowerCase() + ')' +
        (segundo && segundo.perfil.concentracion !== null
          ? ', con ' + neg(segundo.nombre) + ' como segunda vía (' + pct(segundo.perfil.concentracion) + ').'
          : '.') +
        ' Su marca es la decisión más cara de la noche: ' + eje.marca.consigna.titulo.toLowerCase().replace(/.$/, '') + '.');
    }

    /* ---- 3. Stay home: los que no se sueltan ----
       El mismo gate que los INTOCABLES del plan y que la tabla de marcas
       (2026-09-20). Con `tiroExternoRentable` a secas este tramo mandaba
       stay home sobre jugadores que rinden más adentro y contradecía a la
       celda de su propia marca, en la misma hoja. */
    const cerrar = priorizar(filas.filter(f => senales(f.perfil).amenazaExteriorPrimaria)).slice(0, 3);
    if (cerrar.length) {
      partes.push('Prohibido soltar a ' +
        enumerar(cerrar.map(f => neg(f.nombre) + ' (' + pct(f.perfil.t3) + ' de 3, ' + num2(f.perfil.pptTriple) + ' PPT3)')) +
        ': sobre ' + (cerrar.length > 1 ? 'ellos' : 'él') + ' la consigna es stay home, ' +
        'no se ayuda desde ese lado aunque se rompa la pintura.');
    }

    /* ---- 4. Invitación selectiva al tiro ---- */
    const permitir = priorizar(filas.filter(f =>
      ['tirador-ineficiente', 'tirador-sistematico-frio', 'volumen-sin-eficiencia'].indexOf(f.marca.id) !== -1
    )).slice(0, 3);
    if (permitir.length) {
      partes.push('En cambio ' +
        enumerar(permitir.map(f => neg(f.nombre) + ' (eFG% ' + pct(f.perfil.efg) +
          (f.perfil.pptTriple !== null ? ', ' + num2(f.perfil.pptTriple) + ' PPT3' : '') + ')')) +
        ' ' + (permitir.length > 1 ? 'son' : 'es') + ' donde queremos que termine la posesión. ' +
        'Cerrar los caminos al aro y aceptar ese lanzamiento es ganancia, no concesión.');
    }

    /* ---- 5. Carga y control del cristal ---- */
    const cristal = priorizar(orden(f => f.perfil.reboteRel).filter(f =>
      f.perfil.reboteRel !== null && f.perfil.reboteRel >= Up(f.perfil).reboteOfensivoAlto)).slice(0, 2);
    if (cristal.length) {
      /* El múltiplo va pegado a cada nombre: separarlos en dos listas
         obliga a contar posiciones para saber cuál es de quién. */
      partes.push('Box-out asignado sobre ' +
        enumerar(cristal.map(f => neg(f.nombre) + ' (' + num2(f.perfil.reboteRel) + 'x la liga en RO%)')) +
        ': sin cargarlos, las segundas chances les devuelven las posesiones que la defensa les saca.');
    }

    /* Extra táctico: por dónde se los rompe. No es uno de los seis tramos
       fijos, pero cuando hay un conductor que pierde mucho es la vía más
       barata de sacarlos de partido y sería una omisión callarla. */
    const presionables = priorizar(orden(f => f.perfil.perdidasRel).filter(f =>
      f.perfil.perdidasRel !== null && f.perfil.perdidasRel >= Up(f.perfil).perdidasAltas &&
      f.perfil.min >= Up(f.perfil).minutosClave)).slice(0, 2);
    if (presionables.length) {
      partes.push('La vía para romperlos es la conducción: ' +
        enumerar(presionables.map(f => neg(f.nombre) + ' pierde ' + pct(f.perfil.perdidas) +
          ' de sus plays (' + num2(f.perfil.perdidasRel) + 'x la liga)')) +
        '. Presión al drible en mitad de cancha y trap en la primera cortina.');
    }

    /* ---- 6. Criterio global + momento reciente, en un solo cierre ---- */
    const cuenta = {};
    filas.forEach(f => { cuenta[f.marca.id] = (cuenta[f.marca.id] || 0) + 1; });
    const perimetro = (cuenta['tirador-elite'] || 0) + (cuenta['tirador-eficiente-bajo-volumen'] || 0);
    const interior = (cuenta['interior-dominante'] || 0) + (cuenta['rebotador'] || 0);

    let criterio;
    if (perimetro && interior) {
      criterio = 'Criterio global: no se puede cerrar todo. Con ' + perimetro + ' amenaza' +
        (perimetro > 1 ? 's' : '') + ' externa' + (perimetro > 1 ? 's' : '') + ' real' +
        (perimetro > 1 ? 'es' : '') + ' y ' + interior + ' de pintura, se sostiene el perímetro y se colapsa con ayuda ' +
        'de lado débil, aceptando la media distancia como el mal menor.';
    } else if (perimetro) {
      criterio = 'Criterio global: clausura perimetral. El daño llega de afuera, así que se niega el catch & shoot ' +
        'y se cierran esquinas, aun a costa de conceder penetraciones controladas hacia la ayuda.';
    } else if (interior) {
      criterio = 'Criterio global: colapso de la pintura. Sin amenaza externa que castigue, se hunde la defensa, ' +
        'se niega la recepción interior y se carga el cristal.';
    } else {
      criterio = 'Criterio global: sin una amenaza que se despegue, alcanza con sostener la estructura y no regalar tiros cómodos.';
    }

    const ciclo = analisisCiclo(idx, claveRival);
    const efgEq = idx.leer(claveRival, 'eFG%');
    let momento = '';
    if (ciclo && ciclo.pj) {
      const g = ciclo.ganados ? ciclo.ganados.pj : 0;
      const p = ciclo.perdidos ? ciclo.perdidos.pj : 0;
      momento = ' Llegan ' + g + '-' + p + ' en sus últimos ' + ciclo.pj + ' partidos' +
        (efgEq && efgEq.percentil !== null
          ? ', con un eFG% de temporada de ' + efgEq.formateado + ' (percentil ' + efgEq.percentil.toFixed(0) + ' de la liga).'
          : '.');
    }
    partes.push(criterio + momento);

    return partes.join(' ');
  }

  /* =====================================================================
     8 bis. SOPORTE DE DECISIÓN (v313) · la versión perdedora, el mal menor
     y las tres cosas

     Todo PURO y determinista: ninguna frase sale de un modelo. Y con
     box score solo: el play-by-play, si está, suma las zonas frías por
     otro camino (`SGADD_PBP.diagnosticoRival`).
     ===================================================================== */

  /* Un grupo con menos de 3 partidos no separa nada; con menos de 6 se
     dice, pero se muestra (la regla del punto 4: dato con autoridad
     recortada, no escondido). */
  const MIN_GRUPO_QUIEBRE = 3;
  const GRUPO_CHICO = 6;
  const MIN_PARTIDOS_LADO_MALO = 3;

  /* `mejor`: +1 si más es mejor, -1 si menos es mejor. `accion` es lo que
     el cuerpo técnico puede hacer sobre esa métrica: una LECTURA, no una
     orden — el dato no prueba que se la pueda forzar. */
  const METRICAS_QUIEBRE = [
    { id: 'eFG%', label: 'eFG%', mejor: 1, accion: 'Todo lo que le saque tiros cómodos —marca, ayudas, contestar— apunta a este número.' },
    { id: 'T3%', label: 'T3%', mejor: 1, accion: 'Contestar el triple sin saltar en falso y no regalarle tiros abiertos.' },
    { id: 'PePP%', label: '%TOV', mejor: -1, accion: 'Presión a la bola y trap donde el plan lo permita: forzar la pérdida.' },
    { id: 'RO%', label: 'RO%', mejor: 1, accion: 'Box-out de los cinco: sin segundas chances el partido se le complica.' },
    { id: 'eFG Opp%', label: 'eFG% de sus rivales', art: 'el', mejor: -1, accion: 'Es el lado de su defensa: atacarla con ritmo y pelota en movimiento.' },
    { id: 'RTL%', label: 'RTL%', mejor: 1, accion: 'No regalarle faltas: que no llegue a la línea sin que le cueste.' },
  ];

  const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  function desvio(v, m) {
    if (v.length < 2) return 0;
    return Math.sqrt(v.reduce((a, x) => a + (x - m) * (x - m), 0) / (v.length - 1));
  }

  /**
   * SU VERSIÓN PERDEDORA. Separa los partidos del rival en ganados y
   * perdidos y busca la métrica que más los distingue (diferencia de
   * medias en desvíos conjuntos). Su punto de quiebre es el medio entre la
   * media de las victorias y la de las derrotas; con ese corte cuenta
   * cuántas veces pierde cuando cae del lado malo.
   *
   * No es causal: que pierda cuando mete poco triple no prueba que se lo
   * puedas negar. Y con 13 fechas son pocos casos: `chica` lo dice.
   */
  function versionPerdedora(idx, clave) {
    const e = idx && idx.get ? idx.get(clave) : null;
    if (!e || !Array.isArray(e.partidos)) return { ok: false, motivo: 'Sin partidos cargados de este equipo.' };
    const res = (p) => String(p['RESULTADO'] || '').toUpperCase();
    const ganados = e.partidos.filter(p => res(p) === 'GANADO');
    const perdidos = e.partidos.filter(p => res(p) === 'PERDIDO');
    if (ganados.length < MIN_GRUPO_QUIEBRE || perdidos.length < MIN_GRUPO_QUIEBRE) {
      return { ok: false, ganados: ganados.length, perdidos: perdidos.length,
        motivo: 'Hace falta al menos ' + MIN_GRUPO_QUIEBRE + ' partidos ganados y ' + MIN_GRUPO_QUIEBRE +
          ' perdidos para ver qué los separa (hoy: ' + ganados.length + ' y ' + perdidos.length + ').' };
    }
    const valorDe = (p, id) => {
      const a = idx.agregarPartidos(e.clave, [p]);
      const v = a && a.tiro ? a.tiro[id] : null;
      return nn(v);
    };
    const cand = [];
    METRICAS_QUIEBRE.forEach((m) => {
      const vg = ganados.map(p => valorDe(p, m.id)).filter(v => v !== null);
      const vp = perdidos.map(p => valorDe(p, m.id)).filter(v => v !== null);
      if (vg.length < MIN_GRUPO_QUIEBRE || vp.length < MIN_GRUPO_QUIEBRE) return;
      const mg = media(vg), mp = media(vp);
      const sg = desvio(vg, mg), sp = desvio(vp, mp);
      const pooled = Math.sqrt(((vg.length - 1) * sg * sg + (vp.length - 1) * sp * sp) / (vg.length + vp.length - 2));
      if (!(pooled > 0)) return;
      const d = (mg - mp) / pooled;
      /* Solo cuenta si gana con el lado BUENO de la métrica: una
         relación al revés es ruido o es otra cosa, no un quiebre. */
      if (d * m.mejor <= 0) return;
      const corte = (mg + mp) / 2;
      const malo = (v) => (m.mejor > 0 ? v < corte : v > corte);
      const todos = ganados.map(p => ({ v: valorDe(p, m.id), g: true })).concat(perdidos.map(p => ({ v: valorDe(p, m.id), g: false })))
        .filter(x => x.v !== null);
      const ladoMalo = todos.filter(x => malo(x.v));
      const ladoBueno = todos.filter(x => !malo(x.v));
      cand.push({
        id: m.id, label: m.label, art: m.art, mejor: m.mejor, accion: m.accion,
        mediaGanados: mg, mediaPerdidos: mp, corte: corte, efecto: Math.abs(d),
        nMalo: ladoMalo.length, perdidosMalo: ladoMalo.filter(x => !x.g).length,
        nBueno: ladoBueno.length, ganadosBueno: ladoBueno.filter(x => x.g).length,
      });
    });
    cand.sort((a, b) => b.efecto - a.efecto);
    const usable = cand.filter(c => c.nMalo >= MIN_PARTIDOS_LADO_MALO);
    const base = {
      ok: true, ganados: ganados.length, perdidos: perdidos.length,
      chica: Math.min(ganados.length, perdidos.length) < GRUPO_CHICO,
    };
    if (!usable.length) {
      return Object.assign(base, { principal: null, otras: [],
        motivo: 'Ninguna métrica separa con claridad sus victorias de sus derrotas.' });
    }
    return Object.assign(base, { principal: usable[0], otras: usable.slice(1, 3) });
  }

  function textoQuiebre(q) {
    if (!q || !q.principal) return '';
    const c = q.principal;
    const f = (v) => (c.id === 'PePP%' || /%$/.test(c.id) ? pct(v) : num2(v));
    const verbo = c.mejor > 0 ? 'cae por debajo de' : 'sube por encima de';
    return 'Cuando ' + (c.art || 'su') + ' ' + c.label + ' ' + verbo + ' ' + f(c.corte) + ', pierde ' + c.perdidosMalo + ' de ' + c.nMalo +
      ' partidos (' + Math.round(100 * c.perdidosMalo / c.nMalo) + '%).';
  }

  /* ---------------------------------------------------------------------
     v314 · DUELOS CRUZADOS, VOLÚMENES DE UMBRAL, FODA Y LAS 3 COSAS

     El mal menor (v313) se fue: era redundante con las marcas y el plan
     colectivo. Las tres cosas del tiempo muerto salen ahora de los duelos
     de los 4 Factores y de los volúmenes que sostienen cada umbral.
     --------------------------------------------------------------------- */

  /** El simulador de los 4 Factores: global en el navegador, require en Node. */
  function motor4F() {
    if (typeof SGADD_4F !== 'undefined') return SGADD_4F;
    try { if (typeof require === 'function') return require('./sgadd-4factores.js'); } catch (e) { /* sin simulador */ }
    return null;
  }

  function cuantil(arr, q) {
    const a = (arr || []).filter(v => typeof v === 'number' && isFinite(v)).sort((x, y) => x - y);
    if (!a.length) return null;
    const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return a[lo] + (a[hi] - a[lo]) * (i - lo);
  }

  /**
   * LOS DUELOS CRUZADOS. El mismo cálculo del Simulador (regresión de
   * liga sobre los 4 Factores de Dean Oliver), puesto desde el lado de
   * NUESTRO equipo: nuestro ataque contra su defensa y su ataque contra la
   * nuestra. ★ marca el factor que más mueve el margen; ✓/✗ dice si ese
   * ataque supera a esa defensa; `balance` > 0 inclina el factor a favor
   * nuestro.
   */
  function duelosCruzados(idx, claveNuestro, claveRival, claveLocal, claveVisitante) {
    const F4 = motor4F();
    if (!F4 || typeof F4.simularEnfrentamiento !== 'function') return { ok: false, motivo: 'El simulador de duelos no está disponible.' };
    const r = F4.simularEnfrentamiento(idx, claveLocal, claveVisitante);
    if (!r || !r.ok) return { ok: false, motivo: (r && r.motivo) || 'Sin muestra suficiente para cruzar los dos equipos.' };
    const eN = idx.get(claveNuestro);
    const nuestroLocal = !!eN && eN.clave === r.claveLocal;
    const lado = (esLocal, d) => {
      const o = esLocal
        ? { propio: d.propioL, contra: d.defV, net: d.netL, impacto: d.impactoL }
        : { propio: d.propioV, contra: d.defL, net: d.netV, impacto: d.impactoV };
      o.ok = o.net !== null && o.net !== undefined && o.net > 0;
      return o;
    };
    const filas = r.duelos.map((d) => {
      const n = lado(nuestroLocal, d), v = lado(!nuestroLocal, d);
      return { id: d.id, label: d.label, nota: d.id === 'PP%' ? ' de pérdidas' : '', nuestro: n, rival: v,
        estrella: !!(r.factorClave && d.id === r.factorClave.id), balance: n.impacto - v.impacto };
    });
    const margenNuestro = nuestroLocal ? r.margen : -r.margen;
    return { ok: true, filas: filas, margenNuestro: margenNuestro,
      favorece: margenNuestro >= 0 ? 'nuestro' : 'rival', nuestroLocal: nuestroLocal,
      muestraNuestro: nuestroLocal ? r.muestraLocal : r.muestraVisitante,
      muestraRival: nuestroLocal ? r.muestraVisitante : r.muestraLocal };
  }

  /**
   * LOS VOLÚMENES DE UMBRAL. En vez de un porcentaje suelto, cuántos
   * tiros, pérdidas, rebotes o libres por partido sostienen la zona
   * positiva. «Positiva» = la mediana de la liga con la propia eficiencia
   * del equipo (el tope de pérdidas, el peor cuarto de la liga). Cada
   * ítem trae el volumen actual para ver de qué lado está.
   */
  function volumenesUmbral(idx, clave) {
    const e = idx && idx.get ? idx.get(clave) : null;
    if (!e || typeof idx.leer !== 'function') return null;
    const rd = (k) => { const r = idx.leer(clave, k); return r ? { v: nn(r.valor), m: nn(r.tipo) } : { v: null, m: null }; };
    const TCI = rd('TCI'), T1C = rd('T1C'), PTS = rd('PTS'), EFG = rd('eFG%'), T3C = rd('T3C'), T3I = rd('T3I'), T3P = rd('T3%'),
      PP = rd('PP'), PL = rd('PLAYS'), RO = rd('RO'), ROP = rd('RO%'), T1I = rd('T1I'), RTL = rd('RTL%');
    const items = [];
    const poner = (id, label, actual, umbral, dir, corto, texto) => {
      items.push({ id: id, label: label, actual: actual, umbral: umbral, dir: dir, corto: corto, texto: texto,
        ok: dir === 'max' ? actual <= umbral : actual >= umbral });
    };
    if (TCI.v !== null && PTS.m !== null && T1C.v !== null && EFG.v) {
      const nec = (PTS.m - T1C.v) / (2 * EFG.v);
      if (nec > 0) poner('tc', 'Tiros de campo', TCI.v, nec, 'min', num1(nec) + ' tiros de campo por partido',
        'Con su eFG% (' + pct(EFG.v) + ') y sus libres, necesita ' + num1(nec) + ' tiros de campo por partido para igualar los ' + num1(PTS.m) + ' puntos de la mediana de la liga; tira ' + num1(TCI.v) + '.');
    }
    if (T3C.m !== null && T3P.v && T3I.v !== null) {
      const nec = T3C.m / T3P.v;
      poner('t3', 'Triples', T3I.v, nec, 'min', num1(nec) + ' triples por partido',
        'Con su T3% (' + pct(T3P.v) + ') necesita ' + num1(nec) + ' triples por partido para aportar lo que aporta la mediana de la liga (' + num1(T3C.m) + ' convertidos); tira ' + num1(T3I.v) + '.');
    }
    const distTov = idx.liga && idx.liga.distribuciones ? idx.liga.distribuciones['PePP%'] : null;
    const tovMalo = cuantil(distTov, 0.75);
    if (PL.v !== null && PP.v !== null && tovMalo !== null) {
      const tope = PL.v * tovMalo;
      poner('perdidas', 'Pérdidas', PP.v, tope, 'max', 'no más de ' + num1(tope) + ' pérdidas por partido',
        'Por encima de ' + num1(tope) + ' pérdidas por partido su %TOV pasa al peor cuarto de la liga (desde ' + pct(tovMalo) + '); promedia ' + num1(PP.v) + '.');
    }
    if (RO.v !== null && ROP.v && ROP.m !== null) {
      const nec = ROP.m * (RO.v / ROP.v);
      poner('ro', 'Rebotes ofensivos', RO.v, nec, 'min', num1(nec) + ' rebotes ofensivos por partido',
        'Para sostener el RO% de la mediana de la liga (' + pct(ROP.m) + ') necesita ' + num1(nec) + ' rebotes ofensivos por partido; toma ' + num1(RO.v) + '.');
    }
    if (RTL.m !== null && TCI.v !== null && T1I.v !== null) {
      const nec = RTL.m * TCI.v;
      poner('tl', 'Libres', T1I.v, nec, 'min', num1(nec) + ' libres por partido',
        'Para sostener el RTL% de la mediana de la liga (' + pct(RTL.m) + ') con sus tiros de campo necesita ' + num1(nec) + ' libres intentados por partido; llega a ' + num1(T1I.v) + '.');
    }
    return { clave: clave, nombre: e.nombre, pj: e.pj, items: items };
  }

  /** La clave de volumen que acompaña a cada métrica de quiebre. */
  const VOLUMEN_DE_QUIEBRE = { 'eFG%': 'tc', 'T3%': 't3', 'PePP%': 'perdidas', 'RO%': 'ro', 'RTL%': 'tl' };

  /**
   * LAS TRES COSAS para el tiempo muerto, como directivas cortas:
   *   1 · el duelo cruzado que más mueve el margen,
   *   2 · su punto de quiebre, con el volumen que lo sostiene,
   *   3 · nuestro volumen límite (y a quién no soltar).
   * Lo que el dato no sostiene no se escribe: faltan piezas, quedan menos.
   */
  function tresCosas(duelos, quiebre, volRival, volNuestro, amenaza) {
    const out = [];
    if (duelos && duelos.ok) {
      const k = duelos.filas.filter(f => f.estrella)[0] || duelos.filas[0];
      if (k) {
        const margen = (duelos.margenNuestro >= 0 ? '+' : '−') + num1(Math.abs(duelos.margenNuestro));
        out.push({ id: 'duelo', titulo: 'El duelo que decide', tono: k.rival.ok ? 'alto' : 'bajo',
          texto: '★ ' + k.label + ': su ataque ' + pct(k.rival.propio) + k.nota + ' contra nuestra defensa ' + pct(k.rival.contra) + k.nota +
            (k.rival.ok ? ' — nos gana: hay que quitárselo.' : ' — lo ganamos: sostenerlo.') +
            ' Margen proyectado del cruce: ' + margen + ' pts.' });
      }
    }
    if (quiebre && quiebre.ok && quiebre.principal) {
      const c = quiebre.principal;
      const vi = volRival && VOLUMEN_DE_QUIEBRE[c.id]
        ? volRival.items.filter(i => i.id === VOLUMEN_DE_QUIEBRE[c.id])[0] : null;
      out.push({ id: 'quiebre', titulo: 'Dónde se quiebra', tono: 'medio',
        texto: textoQuiebre(quiebre) + (vi ? ' Su referencia: ' + vi.corto + ' (hoy ' + num1(vi.actual) + ').' : '') +
          (quiebre.chica ? ' (Muestra chica.)' : '') });
    }
    if (volNuestro && volNuestro.items.length) {
      const g = (id) => volNuestro.items.filter(i => i.id === id)[0];
      const partes = [];
      if (g('perdidas')) partes.push('no pasar de ' + num1(g('perdidas').umbral) + ' pérdidas');
      if (g('tc')) partes.push('al menos ' + num1(g('tc').umbral) + ' tiros de campo');
      if (g('tl')) partes.push(num1(g('tl').umbral) + ' libres');
      if (g('ro')) partes.push(num1(g('ro').umbral) + ' rebotes ofensivos');
      if (partes.length) {
        out.push({ id: 'volumen', titulo: 'Nuestro volumen límite', tono: 'info',
          texto: 'Por partido: ' + partes.join(', ') + '.' + (amenaza ? ' Sin soltar a ' + amenaza + '.' : '') });
      }
    }
    return out;
  }

  /**
   * EL FODA DINÁMICO. Cruza el box score (y el play-by-play, que suma sus
   * propias líneas en el navegador) desde la mirada de NUESTRO cuerpo
   * técnico: F lo del rival a neutralizar, O nuestro foco, D su mayor
   * grieta y A el riesgo oculto. Recibe las listas ya calculadas: es pura.
   *   F · percentil ≥ 70      D · percentil < 35 (o su versión perdedora)
   */
  function foda(e) {
    const x = e || {};
    const lim = (l, n) => (l || []).slice(0, n);
    let F = lim((x.fortalezasRival || []).filter(i => i.percentil === null || i.percentil === undefined || i.percentil >= 70), 3)
      .map(i => ({ texto: i.titulo + ' ' + i.valor + (i.sub ? ' · ' + i.sub : '') + '. A neutralizar.', percentil: i.percentil }));
    /* Sin nada sobre el corte de 70, no se calla la casilla: se muestran las
       métricas operativas más altas del rival (percentil 55 o más), dichas
       como lo que son, y recién sin ninguna se dice que no hay ventaja. */
    if (!F.length) {
      F = lim((x.fortalezasAltas || []).filter(i => typeof i.percentil === 'number' && i.percentil >= 55), 3)
        .map(i => ({ texto: i.titulo + ' ' + i.valor + (i.sub ? ' · ' + i.sub : '') + ': por encima de la mitad de la liga, condiciona el planteo.', percentil: i.percentil }));
    }
    const D = lim((x.debilidadesRival || []).filter(i => typeof i.percentil === 'number' && i.percentil < 35), 3)
      .map(i => ({ texto: i.titulo + ' ' + i.valor + (i.sub ? ' · ' + i.sub : '') + '. Su mayor grieta.', percentil: i.percentil }));
    if (x.quiebre && x.quiebre.ok && x.quiebre.principal) {
      D.push({ texto: textoQuiebre(x.quiebre) + ' Es donde se rompe.', percentil: null });
    }
    const duelos = x.duelos && x.duelos.ok ? x.duelos.filas : [];
    const O = duelos.filter(f => f.nuestro.ok).sort((a, b) => b.balance - a.balance).slice(0, 2)
      .map(f => ({ texto: 'Nuestro ' + f.label.toLowerCase() + ' (' + pct(f.nuestro.propio) + f.nota + ') supera su defensa (' + pct(f.nuestro.contra) + f.nota + '): es nuestro foco.', percentil: null }));
    if (duelos.length && !O.length) O.push({ texto: 'Ningún factor de nuestro ataque supera su defensa: la ventaja hay que construirla con volumen.', percentil: null });
    const A = duelos.filter(f => f.rival.ok).sort((a, b) => a.balance - b.balance).slice(0, 2)
      .map(f => ({ texto: 'Su ' + f.label.toLowerCase() + ' (' + pct(f.rival.propio) + f.nota + ') supera nuestra defensa (' + pct(f.rival.contra) + f.nota + '): riesgo del partido.', percentil: null }));
    if (x.amenaza) A.push({ texto: x.amenaza + ': su tiro paga y no se lo puede soltar.', percentil: null });
    return { F: F, O: O, D: D, A: A, hay: !!(F.length + O.length + D.length + A.length) };
  }

  /* =====================================================================
     9. INFORME COMPLETO — lo que consume la UI de una sola llamada
     ===================================================================== */

  function informePrePartido(idx, claveLocal, claveVisitante, opciones) {
    const o = opciones || {};
    const eL = idx.get(claveLocal), eV = idx.get(claveVisitante);
    if (!eL || !eV) return { ok: false, motivo: 'Alguno de los dos equipos no existe en esta liga.' };
    if (eL.clave === eV.clave) return { ok: false, motivo: 'Elegí dos equipos distintos.' };

    /* El rival a scoutear es el que NO es nuestro. Las tres ramas son
       necesarias: con un solo ternario sobre el local, un partido donde
       NOSOTROS somos el visitante terminaba scouteando a nuestro propio
       equipo. Si ninguno de los dos es del club (escenario válido:
       preparar un partido ajeno), se toma el visitante, que es la
       convención del informe impreso. */
    const claveRival = o.claveRival
      || (SGADD.esEquipoPropio(eL.clave) ? eV.clave
        : SGADD.esEquipoPropio(eV.clave) ? eL.clave
          : eV.clave);
    const claveNuestro = claveRival === eL.clave ? eV.clave : eL.clave;

    /* `filas` = las de la tabla de posiciones, por clave (punto 82). */
    const filaDe = (k) => (o.filas && typeof o.filas.get === 'function') ? (o.filas.get(k) || null) : null;
    const jugadoresRival = jugadoresClave(idx, claveRival, null, { claveNuestro: claveNuestro });
    /* Soporte de decisión (v313): salen del mismo plan colectivo que la
       tabla de marcas, así que no pueden contradecirla. */
    const quiebreRival = versionPerdedora(idx, claveRival);
    const duelosCruzadosInf = duelosCruzados(idx, claveNuestro, claveRival, eL.clave, eV.clave);
    const volumenesRival = volumenesUmbral(idx, claveRival);
    const volumenesNuestro = volumenesUmbral(idx, claveNuestro);
    const plan = jugadoresRival && jugadoresRival.plan;
    const amenazaP = plan && ((plan.intocables || [])[0] || (plan.focos || [])[0]);
    const amenazaNombre = amenazaP ? (amenazaP.nombre || (amenazaP.perfil && amenazaP.perfil.nombre) || amenazaP.clave) : null;
    return {
      ok: true,
      local: fichaEquipo(idx, eL.clave, filaDe(eL.clave)),
      visitante: fichaEquipo(idx, eV.clave, filaDe(eV.clave)),
      claveRival: claveRival,
      claveNuestro: claveNuestro,
      historial: historialDirecto(idx, eL.clave, eV.clave),
      matriz: matrizComparativa(idx, eL.clave, eV.clave),
      rankingsLocal: rankingsLiga(idx, eL.clave),
      rankingsVisitante: rankingsLiga(idx, eV.clave),
      cicloLocal: analisisCiclo(idx, eL.clave),
      cicloVisitante: analisisCiclo(idx, eV.clave),
      /* `claveNuestro` viaja explícito: sin él, `jugadoresClave` lo
         re-resolvía por `esEquipoPropio()` y con el rival elegido a mano
         sugería defensores del MISMO equipo que atacaba. */
      jugadoresRival: jugadoresRival,
      quiebreRival: quiebreRival,
      duelos: duelosCruzadosInf,
      volumenesRival: volumenesRival,
      volumenesNuestro: volumenesNuestro,
      amenazaRival: amenazaNombre,
      tresCosas: tresCosas(duelosCruzadosInf, quiebreRival, volumenesRival, volumenesNuestro, amenazaNombre),
      /* Los que NO entraron a la tabla de arriba. Parte del mismo plantel
         ordenado, así que el corte no se puede desalinear. */
      restoRival: restoDelPlantel(idx, claveRival),
      claves: clavesEstrategicas(idx, claveRival, null, { claveNuestro: claveNuestro }),
      resumen: resumenEjecutivo(idx, claveNuestro, claveRival),
    };
  }

  return {
    VENTANA_CICLO, TOP_JUGADORES, TOP_SEMAFORO, UMBRALES: U, DELTA, BANDAS,
    MATRIZ_POSESION, MATRIZ_TIRO, METRICAS_RANKING, COLS_JUGADOR,
    PERFILES_MARCA, PERFILES_DEFENSOR, CATALOGO_DEFENSOR, familiaDefensor, REGLAS_CLAVE,
    elegirDefensor, elegirDefensorBalanceado, defensoresAlcanzables,
    TAREAS_DEFENSIVAS, MATRIZ_TAREAS, TAREAS_POSIBLES, FAMILIAS_BIOTIPO, lecturaMultivariable, tareaDefensiva,
    textoLectura, guiaDeTarea, perfilesDeTarea, biotipoExplicito, umbralesDe: Up,
    ATRIBUTOS_SEÑAL, atributosDefensor, queBuscar, plantelDefensor, enPlan,
    ESCENARIOS, clasificarEcosistema, generarPlanDefensivoColectivo, conexionColectiva,
    get ROLES_FUNCIONALES() { return rolesFuncionales(); },
    statLiga, bandaLiga, porEncima, porDebajo,
    /* EL predicado compartido por la cascada de marcas y las claves. */
    senales, modificadoresDe,
    TOV_ACOSO, T1_CONDICIONAL, MARGEN_FALTA,
    VOL_MIN_TRIPLE, VOL_MIN_DOBLE, VOL_MIN_LIBRE,
    celdaMatriz, referenciaLiga, filaMatriz, matrizComparativa, rankingsLiga,
    detallePartido, fichaEquipo, historialDirecto,
    analizarSubset, analisisCiclo,
    UMBRAL_ESC, matrizEscenarios, alertasCiclo, bajadaTactica,
    perfilJugador, rolFuncional, marcaSugerida, jugadoresClave, plantelOrdenado,
    MIN_MINUTOS_TABLA_RESTO, restoDelPlantel, viaDeGolLider, enumerar,
    fortalezasJugador, fugasJugador, fichaRival,
    clavesEstrategicas, resumenEjecutivo, informePrePartido,
    METRICAS_QUIEBRE, versionPerdedora, textoQuiebre, tresCosas,
    duelosCruzados, volumenesUmbral, VOLUMEN_DE_QUIEBRE, foda,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_SCOUT;

/* =====================================================================
   SECCIÓN SCOUTING · INFORME PRE-PARTIDO (capa de presentación)

   Plain globals, como el resto de las UI del proyecto (Equipos, Jugadores,
   Simulador): usa `document`, `LOGOS` y `SGADD_APP`, así que no se testea
   en Node — se verifica a mano en el navegador. Toda la matemática vive
   arriba, en SGADD_SCOUT.

   El DOM queda deliberadamente seccionado (`<section class="scout-card"
   data-bloque="...">` dentro de `#scoutInforme`) para que la exportación a
   PDF/imagen de la próxima etapa pueda cortar por bloque sin tener que
   reestructurar nada.
   ===================================================================== */

const SCOUT_UI = {
  local: null,
  visitante: null,
  claveRival: null,      // null = lo decide el motor (nuestro equipo vs el otro)
  forzado: null,         // 'local'|'visitante' si el gate corrigió ese lado
  fecha: '',             // metadata de fixture: la planilla no la tiene
  torneo: '',
  proximoRival: '',
  marcas: {},            // clave de jugador -> { defensor, consigna, restriccion }
  /* Qué cards entran en el PDF. Todas por defecto: el DT destilda las que
     no quiere en ESE informe (a veces el rival se prepara solo con marcas
     y claves, sin la matriz entera). */
  cards: {
    encabezado: true, rival: true, 'tres-cosas': true, duelos: true, diagnostico: true, foda: true, matriz: true, ciclo: true, resumen: true, marcas: true,
    jugadores: true, resto: true, claves: true, 'marcas-tabla': true, fichas: true,
    pbp: true, 'pbp-tiro': true, 'pbp-cuartos': true,
  },
};

/* LAS DIEZ CARDS SE ELIGEN DE A UNA (pedido del club, 2026-10-02).
   Antes el plan defensivo y la tabla de marcas compartían un checkbox
   (`data-bloque="marcas"`): no se podía llevar la tabla sin el plan. Ahora
   cada `<section>` tiene su propio `data-bloque` y su propia opción.

   El orden de esta lista es el del modal, el de la pantalla y el del PDF.
   El rótulo es el TÍTULO de la card, así el DT reconoce en el modal lo que
   ve en la pantalla. */
const SCOUT_CARDS = [
  { id: 'encabezado', label: 'Reporte de scouting' },
  { id: 'rival', label: 'A quién te enfrentás' },
  { id: 'tres-cosas', label: '⏱ Tiempo muerto · las 3 cosas' },
  { id: 'diagnostico', label: '🩺 Diagnóstico del rival y su versión perdedora' },
  { id: 'duelos', label: '⚔ Duelos cruzados y volúmenes de umbral' },
  { id: 'foda', label: '🧭 FODA del partido' },
  { id: 'matriz', label: '📊 Métricas avanzadas y ranking en la liga' },
  { id: 'ciclo', label: '🔀 Splits local/visitante, forma y tendencia reciente' },
  { id: 'resumen', label: '🧠 Resumen de criterio estratégico' },
  { id: 'marcas', label: '🛡 Plan defensivo · marca asignada' },
  { id: 'jugadores', label: '👥 Jugadores clave' },
  { id: 'resto', label: '🧩 Resto del plantel' },
  { id: 'claves', label: '🎯 Claves estratégicas y anticipación' },
  { id: 'marcas-tabla', label: '🛡 Marcas · jugador por jugador' },
  /* `bloque` = la clave de la matriz de bloques (`SGADD_AUTH.BLOQUES`).
     Una card que el plan no incluye NO se ofrece en el modal: tildarla
     metería el cartel de upgrade adentro del PDF que el DT lleva a la
     cancha. */
  { id: 'fichas', label: '📋 Ficha de análisis por jugador', bloque: 'scouting.fichas' },
  /* LABORATORIO (punto 62): quintetos, cierre, clutch y mapa del rival,
     desde el play-by-play. Solo con la capa `pbp` de la categoría. */
  { id: 'pbp', label: '🔁 Quintetos, cierre, rotaciones y clutch del rival · laboratorio', capa: 'pbp' },
  { id: 'pbp-tiro', label: '🎯 Mapa de tiro del rival · laboratorio', capa: 'pbp' },
  { id: 'pbp-cuartos', label: '⏲ Rendimiento por cuarto · laboratorio', capa: 'pbp' },
];

/* =====================================================================
   EL GATE DE UN BLOQUE · quién decide, y en qué orden

   MANDA EL SERVIDOR. La respuesta de `/api/v1/scouting` declara en
   `alcance.bloques` lo que concede el plan EFECTIVO del catálogo, que
   puede ser más estricto que el plan firmado en el link (punto 55): un
   cliente bajado de Oro a Plata sigue teniendo un token que dice Oro.

   Sin esa declaración —GViz directo, la demo, un libro abierto sin
   token— decide el motor local con la sesión que haya. Y sin
   `SGADD_AUTH` cargado se abre: es un gate de interfaz, no seguridad
   (punto 19), y romper el informe porque falta un `<script>` sería
   cambiar un problema comercial por uno de producto.
   ===================================================================== */
function scoutPuedeBloque(id) {
  const st = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) ? SGADD_APP.estado : null;
  const dec = st && st.alcance && st.alcance.bloques;
  if (dec && Object.prototype.hasOwnProperty.call(dec, id)) return !!dec[id];
  if (typeof SGADD_AUTH === 'undefined' || !SGADD_AUTH.tieneBloque) return true;
  return SGADD_AUTH.tieneBloque(id);
}

/** Las cards que ESTA sesión puede exportar. */
function scoutCardsVisibles() {
  /* Con pase de cortesía la card del rival no se pinta: tampoco se ofrece. */
  return SCOUT_CARDS.filter(c => !(c.id === 'rival' && scoutCortesia()) && (!c.bloque || scoutPuedeBloque(c.bloque))
    && (!c.capa || (typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa())));
}

/* La card de play-by-play del RIVAL. Pinta el lugar y sigue: el paquete lo
   pide `SGADD_PBP.montarPendientes` después de pintar la sección. */
function scoutBloquePbp(inf) {
  if (typeof SGADD_PBP === 'undefined' || !SGADD_PBP.activa()) return '';
  const rivalEsLocal = !!(inf.local && inf.local.clave === inf.claveRival);
  const rival = rivalEsLocal ? inf.local : inf.visitante;
  if (!rival) return '';
  /* El otro lado del cruce, para el diagnóstico «atacar ahí / cerrar ahí»:
     la misma regla de oro del plan de marcas, nunca `esEquipoPropio()`. */
  const propio = rivalEsLocal ? inf.visitante : inf.local;
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="pbp">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1 flex items-center gap-1.5">🔁 Quintetos, cierre, rotaciones y clutch · ${scoutNombreConLogo(rival.nombre, 18)}</h4>
      ${SGADD_PBP.espacio(rival.nombre, 'scouting')}
    </section>
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="pbp-tiro">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1 flex items-center gap-1.5">🎯 Mapa de tiro · ${scoutNombreConLogo(rival.nombre, 18)}</h4>
      ${SGADD_PBP.espacio(rival.nombre, 'scouting', propio && propio.clave !== rival.clave ? propio.nombre : null, 'mapa')}
    </section>`;
}

/* ===================== ESTADO Y EVENTOS ===================== */

/* LA REGLA DE ORO: un cliente solo scoutea cruces donde juega SU equipo.

   El lado que el DT acaba de tocar se RESPETA y el otro se fuerza a su
   equipo. Al revés —pisar el que eligió— le borraría justo lo que acaba
   de elegir, y la mitad de las veces parecería que el selector no anda.

   `SCOUT_UI.forzado` guarda QUÉ lado se corrigió, para que la UI lo diga:
   un selector que cambia solo y en silencio se lee como un bug. */
function scoutElegir(lado, clave) {
  if (lado === 'local') SCOUT_UI.local = clave || null;
  else SCOUT_UI.visitante = clave || null;

  const r = SGADD_AUTH.forzarCruce(SCOUT_UI.local, SCOUT_UI.visitante, lado);
  SCOUT_UI.local = r.local;
  SCOUT_UI.visitante = r.visitante;
  SCOUT_UI.forzado = r.forzado ? (lado === 'local' ? 'visitante' : 'local') : null;

  SCOUT_UI.claveRival = null;   // cambió el cruce: que el motor vuelva a decidir
  scoutPintar();
}

function scoutIntercambiar() {
  const t = SCOUT_UI.local; SCOUT_UI.local = SCOUT_UI.visitante; SCOUT_UI.visitante = t;
  /* Invertir un cruce válido da otro cruce válido: acá no hay nada que
     forzar. Se limpia el aviso porque el cambio lo pidió el DT. */
  SCOUT_UI.forzado = null;
  scoutPintar();
}

/** Cambia a qué equipo se le hace el scouting (por defecto, el rival). */
function scoutCambiarObjetivo(clave) {
  SCOUT_UI.claveRival = clave || null;
  scoutPintar();
}

/* Los campos de texto NO repintan: escriben en el estado y listo. Un
   repintado por tecla le saca el foco al input y hace imposible escribir
   un nombre completo. */
function scoutMeta(campo, valor) { SCOUT_UI[campo] = valor; }

function scoutMarca(claveJug, campo, valor) {
  if (!SCOUT_UI.marcas[claveJug]) SCOUT_UI.marcas[claveJug] = {};
  SCOUT_UI.marcas[claveJug][campo] = valor;
}

/* ===================== EXPORTACIÓN POR CARDS ===================== */

/** Marca/desmarca una card para el informe impreso.
 *
 *  `querySelectorAll` y no `querySelector`: el laboratorio pinta su card
 *  de nuevo al llegar el paquete, y si alguna vez quedaran dos nodos con el
 *  mismo `data-bloque` el checkbox tiene que alcanzar a los dos. */
function scoutCard(id, incluir) {
  SCOUT_UI.cards[id] = !!incluir;
  const els = document.querySelectorAll('.scout-card[data-bloque="' + id + '"]');
  Array.prototype.forEach.call(els, el => el.classList.toggle('no-imprimir', !incluir));
}

function scoutAbrirExport() {
  const m = document.getElementById('scoutExportModal');
  if (m) m.classList.remove('hidden');
}
function scoutCerrarExport() {
  const m = document.getElementById('scoutExportModal');
  if (m) m.classList.add('hidden');
}

/**
 * Imprime solo las cards marcadas. `body.modo-scout-print` es lo que
 * activa las reglas de `@media print` del index.html: sin esa clase, un
 * Ctrl+P normal sigue imprimiendo la página como siempre.
 */
/* Los escudos se pasan a `data:` URI antes de imprimir: si no, el navegador
   re-resuelve el `src` de cada <img> al imprimir y cualquier fallo ahí lo deja
   afuera del PDF sin avisar (medido: 9 escudos en pantalla, 0 en el archivo).
   La utilidad vive en `sgadd-ui.js` porque la usan las TRES exportaciones. */
function scoutEmbeberEscudos() { return SGADD_UI.embeberImagenes('#scoutInforme'); }
function scoutRestaurarEscudos() { SGADD_UI.restaurarImagenes('#scoutInforme'); }

function scoutImprimir() {
  scoutCerrarExport();
  /* LA FORMA TIENE QUE ESTAR CALCULADA (punto 185, fase 3): el PDF no puede
     salir con «calculando…». Se calcula acá, sincrónico, y se reescriben solo
     los nodos de la forma (no se repinta: se perdería el laboratorio montado). */
  if (typeof equiposFormaLiga === 'function') {
    try { equiposFormaLiga(scoutBase(), true); } catch (e) { /* queda el estado «no se pudo calcular» */ }
    scoutFormaRefrescar();
  }
  scoutCardsVisibles().forEach(c => scoutCard(c.id, SCOUT_UI.cards[c.id]));
  scoutActualizarCabeceraImpresa();
  scoutEmbeberEscudos();
  /* `Scouting vs <rival>`. El rival sale de `__claveRival`, que
     `scoutCabeceraImpresa()` ya dejó guardado con el cruce vigente: es el
     equipo scouteado de verdad, no el visitante por convención — el DT
     puede haberlo cambiado a mano. */
  SGADD_UI.tituloPdf(SGADD_UI.nombrePdf('scouting', { rival: SCOUT_UI.__claveRival }));
  /* La clase va en el <html> ADEMÁS del <body>. Las reglas de papel blanco
     de `@media print` apuntan a `:root, html, body` con `!important`, y una
     clase del body no le puede ganar al selector `html`: el informe salía
     aplanado a blanco y negro aunque el modo scout pidiera lo contrario.
     La del body se conserva porque hay reglas viejas que la usan. */
  document.documentElement.classList.add('modo-scout-print');
  document.body.classList.add('modo-scout-print');
  /* EL PIE INSTITUCIONAL, EN TODAS LAS HOJAS · con el <tfoot>.

     Esta exportacion era la ULTIMA que seguia con `position: fixed`, y
     el club volvio a reportar que su PDF sale sin firma. Es exactamente
     el defecto del punto 51: su Chrome no pinta el elemento fijo en cada
     hoja —de todo el pie le salia unicamente el `<sup>`— mientras el de
     aca si. Siete vueltas de CSS no lo movieron; lo que si esta probado
     en SU navegador es el `<tfoot>`, que es la misma maquinaria que le
     repite los `<thead>` de las tablas.

     Se quedaba afuera porque "imprime la seccion viva, sin contenedor",
     y eso resulto ser falso: `#scoutInforme` envuelve las once cards.
     Lo unico que habia que medir era si el A3 apaisado se movia al
     envolverlo en una tabla, y no se mueve: 8 hojas A3 apaisada antes y
     despues, con la firma legible en las 8. La fecha se calcula ACA. */
  /* La terna del encabezado (punto 141): el EQUIPO es el rival que se analiza. */
  SGADD_UI.inyectarPieDeHoja('scoutInforme', null, SCOUT_UI.__claveRival || null);
  /* Por si alguna vista de scouting suma un gráfico: los ya dibujados
     tienen la paleta de pantalla congelada en sus opciones. */
  if (typeof SGADD_CHARTS !== 'undefined') SGADD_CHARTS.repintarParaPapel();
  const limpiar = () => {
    document.documentElement.classList.remove('modo-scout-print');
    document.body.classList.remove('modo-scout-print');
    SGADD_UI.quitarPieDeHoja('scoutInforme');
    scoutRestaurarEscudos();
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  /* Las FOTOS de los jugadores van con `loading="lazy"`: las que quedan
     fuera de pantalla no se piden hasta scrollear, y al imprimir salían
     cuadros grises. Se fuerzan y se espera a que bajen antes del diálogo. */
  scoutCargarFotos().then(() => setTimeout(() => window.print(), 60));
}

/** Pide ahora las imágenes diferidas del informe y espera a que terminen (techo
 *  de 6 s: una foto que no baja cae a su escudo y no cuelga la impresión). */
function scoutCargarFotos() {
  const raiz = typeof document !== 'undefined' ? document.getElementById('scoutInforme') : null;
  if (!raiz) return Promise.resolve();
  const pend = [];
  Array.prototype.forEach.call(raiz.querySelectorAll('img'), (img) => {
    if (img.getAttribute('loading') === 'lazy') img.setAttribute('loading', 'eager');
    if (!img.complete) pend.push(new Promise((ok) => { img.addEventListener('load', ok, { once: true }); img.addEventListener('error', ok, { once: true }); }));
  });
  if (!pend.length) return Promise.resolve();
  return Promise.race([Promise.all(pend), new Promise((ok) => setTimeout(ok, 6000))]);
}

function scoutModalExport() {
  const items = scoutCardsVisibles().map(c => `
    <label class="flex items-center gap-2 py-1 cursor-pointer">
      <input type="checkbox" ${SCOUT_UI.cards[c.id] ? 'checked' : ''}
        onchange="scoutCard('${c.id}', this.checked)"
        class="accent-current" style="accent-color:var(--acento)">
      <span class="text-xs text-ink">${escapeHtml(c.label)}</span>
    </label>`).join('');

  return `
    <div id="scoutExportModal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 no-imprimir"
      style="background:rgba(0,0,0,.7)">
      <div class="card rounded-xl border border-hairline p-5 w-full max-w-sm">
        <h4 class="font-display uppercase tracking-wide text-sm text-ink mb-1">Exportar informe</h4>
        <p class="text-[11px] text-muted mb-3">
          Elegí qué cards entran en el PDF (A3 apaisada). Van una debajo de la otra: una card
          pasa a la hoja siguiente solo si no entra entera en lo que queda.
        </p>
        <div class="max-h-64 overflow-y-auto mb-4">${items}</div>
        <div class="flex gap-2 justify-end">
          <button type="button" onclick="scoutCerrarExport()"
            class="px-3 py-1.5 text-xs border border-hairline rounded hover:bg-surface2 transition-colors">Cancelar</button>
          <button type="button" onclick="scoutImprimir()"
            class="px-3 py-1.5 text-xs rounded bg-accent text-black font-semibold">Imprimir / PDF</button>
        </div>
      </div>
    </div>`;
}

/* ===================== RENDER ===================== */

/* =====================================================================
   EL RIVAL DE LA LLAVE QUE JUEGA EN OTRA ZONA (punto 79)

   Su libro no le llega al cliente; el servidor entrega SOLO a ese equipo
   (`/api/v1/torneos/:torneo/rival`) si la llave lo pone contra el propio.
   Se injerta en una COPIA del índice de la zona —la de la app no se toca:
   la tabla, los rankings y el buzón siguen siendo los de la zona— y esa
   copia es la que usa el informe.

   El estado es por índice: cambiar de fase o de categoría trae otro índice
   y la copia se descarta sola, con los rivales que tuviera.
   ===================================================================== */
const SCOUT_EXT = { base: null, datos: {}, idx: null, claves: '' };

/* EL SCOUTING HÍBRIDO DEL PASE DE CORTESÍA (punto 179): el equipo del pase
   con sus datos reales contra rivales de MUESTRA, que salen del snapshot
   anónimo de la demo. Ningún rival de la liga entra al informe. */
function scoutCortesia() {
  return typeof SGADD_CORTESIA !== 'undefined' && SGADD_CORTESIA.activa();
}

function scoutRivalesLlave() {
  if (scoutCortesia()) return SGADD_CORTESIA.rivales();
  return (typeof SGADD_FASES !== 'undefined' && SGADD_FASES.rivalesDeOtraZona)
    ? SGADD_FASES.rivalesDeOtraZona() : [];
}

function scoutTorneoAbierto() {
  const p = SGADD_APP.planillaActual() || {};
  return p.torneoId || null;
}

/** Pide un rival de otra zona. Repinta al llegar, si sigue siendo el mismo índice. */
function scoutPedirRival(clave) {
  const base = scoutBase();
  if (SCOUT_EXT.datos[clave]) return;
  SCOUT_EXT.datos[clave] = { estado: 'cargando' };
  const torneo = scoutTorneoAbierto();
  const p = scoutCortesia() ? SGADD_CORTESIA.serial(clave).then(s => (s ? { equipo: s } : null))
    : (torneo && typeof SGADD_DATA !== 'undefined' && SGADD_DATA.rivalDeTorneo)
      ? SGADD_DATA.rivalDeTorneo(torneo, clave) : Promise.resolve(null);
  Promise.resolve(p).then((r) => {
    if (SCOUT_EXT.base !== base) return;
    SCOUT_EXT.datos[clave] = r && r.equipo ? { estado: 'ok', r: r }
      : { estado: 'error', mensaje: 'Sin conexión con el servidor: el rival de otra zona se pide con tu sesión.' };
    SCOUT_EXT.idx = null;
    scoutPintar();
  }).catch((e) => {
    if (SCOUT_EXT.base !== base) return;
    SCOUT_EXT.datos[clave] = { estado: 'error', mensaje: (e && e.message) || 'No se pudo traer al rival.' };
    scoutPintar();
  });
}

/** El índice del informe: el de la app, o una copia con los rivales de otra zona injertados. */
/** El índice sobre el que se arma el informe. En una fase de ELIMINACIÓN es la
    Regular del mismo libro (v335): un cuarto de final con un partido por
    equipo no tiene con qué armar matriz, marcas ni claves, y el scouting de
    un playoff se prepara con la temporada. Las fases no se mezclan. */
/* LA BASE DEL INFORME (v361). En una fase de POSTEMPORADA —o en modo
   llave— el informe se arma con el ACUMULADO DE LA TEMPORADA (las
   regulares + la postemporada jugada): la barra elige la fase, pero no
   puede vaciar la base. Medido en Bahía: con la barra en Cuartos del
   Clausura, NAPOSTA salía «sin partidos cargados» teniendo 22 en la
   Regular. Fuera de la postemporada la base es el tramo de la barra. */
function scoutBase() {
  if (typeof SGADD_APP !== 'undefined' && SGADD_APP.enPostemporada && SGADD_APP.enPostemporada()) {
    const t = SGADD_APP.idxTemporada ? SGADD_APP.idxTemporada(null) : null;
    if (t && t.idx) return t.idx;
  }
  const reg = (typeof SGADD_APP !== 'undefined' && SGADD_APP.idxRegular) ? SGADD_APP.idxRegular() : null;
  return reg || SGADD_APP.estado.idx;
}

/** Lo que cada equipo del cruce jugó en la POSTEMPORADA: el «ajuste»
    contra la norma de la Regular. [{ nombre, pj, pg, pp }] */
/* El torneo REAL de la postemporada elegida en la barra (v362): con
   «Cuartos de Final - CLAUSURA» o «Play-In - CLAUSURA» es CLAUSURA, aunque
   el libro lo escriba al revés (TORNEO = PLAY IN, FASE = CLAUSURA). null si
   no se puede saber: ahí se cuenta toda la postemporada, como antes. */
function scoutTorneoPostemporada() {
  const st = SGADD_APP.estado;
  if (typeof SGADD_FASES === 'undefined') return null;
  const up = (v) => SGADD.texto(v).toUpperCase();
  try {
    if (SGADD_FASES.esLlave(st.torneo)) {
      const f = (SGADD_FASES.declaradas() || []).find(x => (x.libro || []).some(l => up(l) === up(st.fase)) || up(x.id) === up(st.fase));
      const t = f ? SGADD_FASES.torneoRealDe(f, st.hojas) : null;
      return t ? up(t) : null;
    }
    const t = (st.tramoIndice || { torneo: st.torneo, fase: st.fase });
    if (!t.torneo || String(t.torneo).indexOf('*') === 0) return null;
    return SGADD_FASES.invertido(t.torneo, t.fase) ? up(t.fase) : up(t.torneo);
  } catch (e) { return null; }
}

function scoutPostemporadaDe(claves) {
  const st = SGADD_APP.estado;
  const E = st.hojas && st.hojas['Base Datos E'];
  if (!E) return [];
  const torneo = scoutTorneoPostemporada();
  return claves.filter(Boolean).map((k) => {
    const vistos = new Set();
    let pg = 0, pp = 0, nombre = k;
    (E.filas || []).forEach((f) => {
      const fase = SGADD.texto(f['FASE']).toUpperCase();
      if (!fase || fase === 'REGULAR' || SGADD.claveEquipo(f['EQUIPO']) !== k) return;
      if (torneo) {
        const tor = SGADD.texto(f['TORNEO']).toUpperCase();
        const real = SGADD_FASES.invertido(tor, fase) ? fase : tor;
        if (real !== torneo) return;
      }
      const id = SGADD.texto(f['FECHA']) + '|' + SGADD.texto(f['PARTIDO']).toUpperCase();
      if (vistos.has(id)) return;
      vistos.add(id);
      nombre = SGADD.limpiarNombre ? SGADD.limpiarNombre(f['EQUIPO']) : k;
      if (SGADD.texto(f['RESULTADO']).toUpperCase() === 'GANADO') pg++; else pp++;
    });
    return { clave: k, nombre: nombre, pj: vistos.size, pg: pg, pp: pp };
  });
}

function scoutIdx() {
  const st = SGADD_APP.estado;
  const baseIdx = scoutBase();
  if (SCOUT_EXT.base !== baseIdx) { SCOUT_EXT.base = baseIdx; SCOUT_EXT.datos = {}; SCOUT_EXT.idx = null; SCOUT_EXT.claves = ''; }
  const listos = Object.keys(SCOUT_EXT.datos).filter(k => SCOUT_EXT.datos[k].estado === 'ok').sort();
  if (!listos.length || !st.hojas) return baseIdx;
  const firma = listos.join('|');
  if (SCOUT_EXT.idx && SCOUT_EXT.claves === firma) return SCOUT_EXT.idx;
  const regCtx = (SGADD_APP.contextoRegular && SGADD_APP.contextoRegular()) || null;
  const scope = regCtx && regCtx.tramo ? { fase: regCtx.tramo.fase, torneo: regCtx.tramo.torneo }
    : (st.tramoIndice || { fase: st.fase, torneo: st.torneo });
  let idx;
  if (baseIdx && baseIdx.__temporada && typeof SGADD_MUESTRA !== 'undefined' && SGADD_MUESTRA.recortarTemporada) {
    idx = SGADD.construirIndice(SGADD_MUESTRA.recortarTemporada(st.hojas, null).hojas, { fase: 'REGULAR', torneo: SGADD.TORNEO_TOTAL });
    idx.__temporada = true;
    if (baseIdx.liga && baseIdx.liga.nivel && idx.liga && !idx.liga.nivel) idx.liga.nivel = baseIdx.liga.nivel;
  } else idx = SGADD.construirIndice(st.hojas, { fase: scope.fase, torneo: scope.torneo });
  listos.forEach(k => idx.injertarEquipo(SCOUT_EXT.datos[k].r.equipo));
  SCOUT_EXT.idx = idx; SCOUT_EXT.claves = firma;
  return idx;
}

function scoutPintar() {
  const root = document.getElementById('scoutRoot');
  if (!root) return;
  const st = SGADD_APP.estado;
  if (st.error) { root.innerHTML = SGADD_UI.aviso('No se pudo cargar', st.error, 'error'); return; }
  if (!st.idx) { root.innerHTML = SGADD_UI.cargando('Cargando la categoría…', (SGADD_APP.planillaActual() || {}).label); return; }
  scoutIdx();   // descarta la copia si cambió el índice
  const idxBase = scoutBase();
  /* EN LA MUESTRA, solo el equipo propio y los rivales de muestra: un
     rival de la liga elegido por el hash se suelta. */
  if (scoutCortesia()) {
    if (!SGADD_CORTESIA.rivales().length) {
      SGADD_CORTESIA.cargarRivales().then(scoutPintar).catch(() => {});
      root.innerHTML = SGADD_UI.cargando('Armando el informe de muestra…', 'Tu equipo contra un rival de muestra');
      return;
    }
    const propioK = (idxBase.lista().find(e => SGADD.esEquipoPropio(e.clave)) || {}).clave || null;
    ['local', 'visitante'].forEach((l) => {
      const k = SCOUT_UI[l];
      if (k && k !== propioK && !SGADD_CORTESIA.esRivalDeMuestra(k)) SCOUT_UI[l] = null;
    });
    if (!SCOUT_UI.local && !SCOUT_UI.visitante && propioK) {
      SCOUT_UI.local = propioK; SCOUT_UI.visitante = SGADD_CORTESIA.rivales()[0].clave;
    }
  }
  const rivales = scoutRivalesLlave();
  /* EN MODO LLAVE se abre directo en el cruce: el equipo propio contra su
     rival de esa fase. Es lo que el DT viene a preparar. */
  if (SGADD_APP.enLlave && SGADD_APP.enLlave() && !SCOUT_UI.local && !SCOUT_UI.visitante && rivales.length) {
    const propio = idxBase.lista().find(e => SGADD.esEquipoPropio(e.clave));
    if (propio) { SCOUT_UI.local = propio.clave; SCOUT_UI.visitante = rivales[0].clave; }
  }
  const pendiente = [SCOUT_UI.local, SCOUT_UI.visitante].filter(k => k && !idxBase.get(k) && rivales.some(r => r.clave === k));
  pendiente.forEach(scoutPedirRival);
  const cargando = pendiente.find(k => SCOUT_EXT.datos[k] && SCOUT_EXT.datos[k].estado === 'cargando');
  const fallo = pendiente.map(k => SCOUT_EXT.datos[k]).find(d => d && d.estado === 'error');
  const idx = scoutIdx();
  /* EL ESCUDO DEL RIVAL DE OTRA ZONA (punto 80): el caché de LOGOS solo
     tiene los equipos del libro propio, así que se pide acá —igual que la
     llave— y el hook de LOGOS repinta cuando llega. */
  if (typeof SGADD_FASES !== 'undefined' && SGADD_FASES.pedirEscudos) {
    SGADD_FASES.pedirEscudos(rivales.map(r => r.nombre)
      .concat(idx.lista().filter(e => e.__externo).map(e => e.nombre)));
  }
  let cuerpo;
  if (cargando) cuerpo = '<div class="mt-4">' + SGADD_UI.cargando('Trayendo al rival de la otra zona…', 'Su fase regular, sin abrir el libro de su zona') + '</div>';
  else if (fallo) cuerpo = '<div class="mt-4">' + SGADD_UI.aviso('No se pudo traer al rival', fallo.mensaje, 'error') + '</div>';
  else if (scoutSinDatos(idx).length) cuerpo = scoutCruceSinDatos(scoutSinDatos(idx));
  else cuerpo = scoutInforme(idx);
  const temp = idxBase && idxBase.__temporada && SGADD_APP.idxTemporada ? SGADD_APP.idxTemporada(null) : null;
  const avisoReg = temp ? scoutAvisoTemporada(temp) : idxBase !== st.idx
    ? '<div class="mt-3 no-imprimir" data-scout-regular="1">' + SGADD_UI.aviso('Informe armado con la Regular',
        'Estás en una fase de eliminación: el informe usa la ' + escapeHtml((SGADD_APP.etiquetaRegular && SGADD_APP.etiquetaRegular()) || 'Regular')
        + ' (los partidos de esta fase no alcanzan para una matriz, marcas ni claves, y las fases no se mezclan).') + '</div>' : '';
  root.innerHTML = scoutSelectores(idx, rivales) + avisoReg + cuerpo;
  if (typeof SGADD_PBP !== 'undefined') SGADD_PBP.montarPendientes(root);
}

/* La base del informe en postemporada, dicha: de qué está hecha y qué
   jugó cada equipo del cruce en esta postemporada. Va al papel: quien lee
   el PDF tiene que saber contra qué se armó. */
function scoutAvisoTemporada(temp) {
  const post = scoutPostemporadaDe([SCOUT_UI.local, SCOUT_UI.visitante]).map((x) =>
    x.pj ? escapeHtml(x.nombre) + ' ' + x.pj + ' (' + x.pg + '-' + x.pp + ')'
      : escapeHtml(x.nombre) + ' todavía no jugó');
  return '<div class="mt-3" data-scout-temporada="1">' + SGADD_UI.aviso('Informe con la temporada completa',
    'Estás en una fase de postemporada: el informe usa el acumulado de cada equipo (' + escapeHtml(temp.etiqueta || 'temporada completa')
    + '). La Regular es la norma; la postemporada, el ajuste.'
    + (post.length ? ' En la postemporada' + (scoutTorneoPostemporada() ? ' del ' + escapeHtml(scoutTorneoPostemporada().charAt(0) + scoutTorneoPostemporada().slice(1).toLowerCase()) : '') + ': ' + post.join(' · ') + '.' : '')) + '</div>';
}

/* LOS EQUIPOS DEL CRUCE QUE TODAVÍA NO JUGARON (punto 93). Están en el
   selector porque el DT prepara el partido igual, pero no hay informe que
   armar: sin box score cualquier número sería inventado. Se muestra su
   ficha mínima, con los próximos partidos del calendario. */
function scoutSinDatos(idx) {
  if (typeof inscriptoDe !== 'function') return [];
  return [SCOUT_UI.local, SCOUT_UI.visitante]
    .filter(k => k && !idx.get(k))
    .map(k => inscriptoDe(idx, k))
    .filter(Boolean);
}

function scoutCruceSinDatos(lista) {
  const nombres = lista.map(f => f.nombre).join(' y ');
  return '<div class="mt-4 space-y-4">'
    + SGADD_UI.aviso('Sin datos para el informe',
      nombres + (lista.length > 1 ? ' todavía no tienen' : ' todavía no tiene')
      + ' partidos cargados en esta temporada. El informe pre-partido se arma con su primer partido.')
    + lista.map(inscriptosFichaMinima).join('')
    + '</div>';
}

function scoutSelectores(idx, rivales) {
  const cortesia = scoutCortesia();
  const equipos = idx.lista().filter(e => !e.__externo && (!cortesia || SGADD.esEquipoPropio(e.clave)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  /* Los rivales de la llave que juegan en OTRA zona van aparte: se piden
     al servidor al elegirlos (punto 79). */
  const ext = (rivales || []).filter(r => !equipos.some(e => e.clave === r.clave));
  /* Los inscriptos sin partidos también van aparte (punto 93). Sin filtro
     de equipo, igual que los demás rivales: `forzarCruce` ya fija el
     propio de un lado. */
  const sin = (!cortesia && typeof inscriptosFaltantes === 'function') ? inscriptosFaltantes(idx) : [];
  const opts = (sel) => equipos.map(e =>
    `<option value="${escapeAttr(e.clave)}" ${sel === e.clave ? 'selected' : ''}>${escapeHtml(e.nombre)}</option>`).join('')
    + (sin.length ? `<optgroup label="Sin partidos todavía">${sin.map(f =>
      `<option value="${escapeAttr(f.clave)}" ${sel === f.clave ? 'selected' : ''}>${escapeHtml(f.nombre)}</option>`).join('')}</optgroup>` : '')
    + (ext.length ? `<optgroup label="${cortesia ? 'Rivales de muestra · datos anonimizados' : 'Rival de la llave · otra zona'}">${ext.map(r =>
      `<option value="${escapeAttr(r.clave)}" ${sel === r.clave ? 'selected' : ''}>${escapeHtml(r.nombre)}${cortesia ? '' : ' · ' + escapeHtml(r.zonaLabel) + ' · ' + escapeHtml(r.cruce)}${r.estado === 'proyectado' ? ' (proyectado)' : ''}</option>`).join('')}</optgroup>` : '');

  /* Fecha, torneo y próximo rival son los únicos datos del informe que la
     planilla NO tiene (no hay hoja de fixture). Van como campo manual: un
     scouting con una fecha inventada es peor que uno sin fecha. */
  /* `no-imprimir`: este bloque es el FORMULARIO del informe, no el informe.
     En el papel sus selects e inputs quedan ocultos y solo sobreviven las
     etiquetas sueltas ("LOCAL", "VISITANTE", "FECHA DEL PARTIDO"…) sobre una
     card vacía. Los valores que el DT carga acá se imprimen igual, en la
     ficha del cruce del encabezado — ver `scoutCabeceraImpresa`. */
  return `
    <div class="card no-imprimir rounded-xl p-4 sm:p-5 border border-hairline space-y-4">
      <div>
        <h3 class="font-display uppercase tracking-wide text-sm text-ink">Informe pre-partido</h3>
        <p class="text-[11px] text-muted mt-1">
          Elegí el cruce. Todo el análisis sale de los partidos cargados de la liga activa;
          la fecha, el torneo y el próximo rival se completan a mano porque la planilla no tiene fixture.
        </p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-3 items-end">
        <div>
          <label class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">Local</label>
          <select onchange="scoutElegir('local', this.value)"
            class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm focus:border-accent outline-none">
            <option value="">Elegir equipo…</option>${opts(SCOUT_UI.local)}
          </select>
        </div>
        <button type="button" onclick="scoutIntercambiar()" title="Invertir local/visitante"
          class="shrink-0 justify-self-center text-xs font-semibold uppercase tracking-wider border border-hairline rounded px-3 py-2.5 hover:bg-surface2 transition-colors">⇄</button>
        <div>
          <label class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">Visitante</label>
          <select onchange="scoutElegir('visitante', this.value)"
            class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm focus:border-accent outline-none">
            <option value="">Elegir equipo…</option>${opts(SCOUT_UI.visitante)}
          </select>
        </div>
      </div>
      ${cortesia ? `
        <p class="text-[11px] text-muted border-l-2 border-accent pl-2" data-scout-muestra="1">
          Es la muestra: tu equipo va con <strong class="text-ink">sus datos reales</strong> y el rival es
          <strong class="text-ink">de muestra, con datos anonimizados</strong> de otra liga. Con tu licencia,
          el informe se arma contra cualquier rival de tu torneo.
        </p>` : (rivales || []).length ? `
        <p class="text-[11px] text-muted border-l-2 border-accent pl-2">
          Tu rival en la llave juega en otra zona: sus datos son los de <strong class="text-ink">su fase regular</strong>,
          medidos contra la liga de tu zona. El servidor los entrega solo para ese cruce.
        </p>` : ''}
      ${SCOUT_UI.forzado ? `
        <p class="text-[11px] text-muted border-l-2 border-accent pl-2">
          Se fijó <strong class="text-ink">${escapeHtml(SGADD_AUTH.equipoPropio() || '')}</strong>
          como ${SCOUT_UI.forzado === 'local' ? 'local' : 'visitante'}: el informe pre-partido
          prepara <strong class="text-ink">tus</strong> cruces, así que tu equipo va siempre de un lado.
        </p>` : ''}
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        ${scoutInput('fecha', 'Fecha del partido', 'dd/mm/aaaa')}
        ${scoutInput('torneo', 'Torneo / instancia', 'Fase regular, Playoffs…')}
        ${scoutInput('proximoRival', 'Próximo rival programado', 'Opcional')}
      </div>
    </div>`;
}

function scoutInput(campo, label, ph) {
  return `
    <div>
      <label class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">${escapeHtml(label)}</label>
      <input type="text" value="${escapeAttr(SCOUT_UI[campo] || '')}" placeholder="${escapeAttr(ph)}"
        oninput="scoutMeta('${campo}', this.value)"
        class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm focus:border-accent outline-none">
    </div>`;
}

/* ---------- Utilidades de presentación ---------- */

function scoutFecha(d) { return d ? SGADD.formatearFecha(d) : '—'; }
function scoutLogo(nombre) { return (typeof LOGOS !== 'undefined') ? LOGOS.getUrl(nombre) : null; }

/**
 * El jugador del rival como lo nombra el informe (2026-10-08): su foto
 * redonda (o el escudo, si la liga no la publicó) y «#32 NOMBRE». Los dos
 * salen de sgadd-inscriptos.js, los mismos que usan Jugadores y Rankings.
 * `tam` son las clases de tamaño de la imagen; sin `tam`, solo el texto.
 */
function scoutNombreJugador(f, equipo, tam) {
  const nombre = String((f && f.nombre) || '');
  const texto = escapeHtml((typeof torneoPrefijoDorsal === 'function' ? torneoPrefijoDorsal(nombre, equipo) : '') + nombre);
  if (!tam || typeof torneoImagenJugador !== 'function') return texto;
  /* «TITULAR (X/Y)» (2026-10-09), la misma badge compacta de Jugadores y
     Equipos: solo con la columna TITULAR del libro (punto 8). De un rival
     recortado sale del conteo que manda el servidor. */
  const tit = typeof torneoBadgeTitular === 'function' ? torneoBadgeTitular(nombre, equipo, true) : '';
  /* 🔥 / 🧊 (punto 162): la racha reciente del rival, sobre la base del informe. */
  let racha = '';
  try {
    const b = (typeof scoutBase === 'function') ? scoutBase() : null;
    const ce = SGADD.claveEquipo(equipo);
    const jug = b && b.liga && (b.liga.jugadores || []).find(x => x['NOMBRES'] === nombre && SGADD.claveEquipo(x['EQUIPO']) === ce);
    if (jug && typeof jugadoresBadgeRacha === 'function') racha = jugadoresBadgeRacha(b, jug, true);
  } catch (e) { racha = ''; }
  return `<span class="inline-flex flex-wrap items-center gap-1.5 min-w-0 align-middle">${torneoImagenJugador(nombre, equipo, tam)}<span class="truncate">${texto}</span>${tit}${racha}</span>`;
}
function scoutRecord(r) { return r.ganados + ' - ' + r.perdidos; }

/** Chip de ranking, coloreado por tercio de la liga. */
/**
 * Badges del ADN, con el MISMO formato y las mismas etiquetas que la
 * sección Jugadores. Salen de `jugadoresBadges()`, no de una lista propia:
 * si esta función armara sus propios textos volvería el bug de que el
 * mismo jugador se llama distinto en cada pantalla.
 */
/**
 * Aviso de estado en la ficha del rival.
 *
 * Solo se pinta para los estados con `avisaEnScouting` (🟡 SUSPENSO y 🔵
 * ALTA). Los dados de 🔴 BAJA no llegan hasta acá: `jugadoresClave()` ya
 * los sacó del plan, así que no hay ficha que marcar — y ese es el punto,
 * no gastar una decisión defensiva en alguien que no va a estar.
 *
 * Es una alerta y no un badge más: va en su propia línea, con borde, para
 * que no se lea como un arquetipo. Un lesionado que vuelve y un refuerzo
 * recién llegado cambian el plan de la misma forma que un dato del box
 * score, y el DT tiene que verlo antes de repartir las marcas.
 */
function scoutEstadoJugador(perfil) {
  if (typeof SGADD_BUZON === 'undefined' || !perfil) return '';
  const est = SGADD_BUZON.estadoDe(perfil.nombre, perfil.equipo || '');

  /* Sin estado confirmado, lo PENDIENTE igual se avisa: preparar un cruce
     sin saber que el tirador del rival lleva tres fechas sin entrar es
     repartir una marca sobre alguien que capaz no juega. Es un aviso, no
     un veredicto — por eso va en tono neutro y dice la racha. */
  if ((!est || est.id === 'ACTIVO') && SGADD_BUZON.pendienteDe) {
    const a = SGADD_BUZON.pendienteDe(perfil.nombre, perfil.equipo || '');
    if (a && a.tipo === 'inactividad') {
      return `<p class="mt-1 text-[10px] leading-snug px-2 py-1 rounded border border-hairline text-muted">
        ${a.nivel === 'aviso' ? '⏳' : '🔔'} <b>${a.racha} fechas sin entrar</b> · ${escapeHtml(a.detalle)}</p>`;
    }
  }
  if (!est || !est.avisaEnScouting) return '';
  const detalle = est.id === 'ALTA'
    ? 'Incorporación reciente: sus promedios salen de pocos partidos.'
    : 'Sin minutos en las últimas fechas. Si vuelve, entra con esta ficha.';
  return `<p class="mt-1 text-[10px] leading-snug px-2 py-1 rounded border ${est.borde} ${est.color}">
    ${est.emoji} <b>${escapeHtml(est.label)}</b> · ${escapeHtml(detalle)}</p>`;
}

function scoutBadgesADN(perfil) {
  if (!perfil || !perfil.adn || typeof jugadoresBadges !== 'function') return '';
  return scoutChipsEtiquetas(jugadoresBadges(perfil.adn));
}

/**
 * Los chips de una lista de etiquetas YA ARMADA por el motor compartido.
 *
 * Está partido de `scoutBadgesADN` porque el resto del plantel recibe la
 * lista hecha (`f.etiquetas`) y no un perfil con su ADN colgado: con dos
 * renderizadores, el mismo jugador saldría con chips de un color en la
 * ficha y de otro tres centímetros más abajo.
 */
function scoutChipsEtiquetas(badges, enCelda) {
  if (!badges || !badges.length) return '';
  /* En una celda de tabla el margen de arriba sobra: lo pone el padding de
     la celda, y sumarlo alarga cada fila de la tabla del resto. */
  return `<div class="flex flex-wrap gap-1${enCelda ? '' : ' mt-1'}">${badges.map(b => {
    /* El `~` y el gris avisan que esa etiqueta se apoya en una comparación
       contra la liga que este jugador, por minutos, no sostiene. */
    const color = b.sinRespaldo ? 'text-muted border-hairline'
      : b.tipo === 'jerarquia' ? 'text-accent border-accent/40'
        : b.tipo === 'rol' ? 'text-blue-400 border-blue-400/30'
          : 'text-green-400 border-green-400/30';
    return `<span class="text-[9px] leading-tight px-1.5 py-0.5 rounded-full border ${color} whitespace-nowrap"
      ${b.motivo ? `title="${escapeAttr(b.motivo)}"` : ''}>${escapeHtml(b.texto)}</span>`;
  }).join('')}</div>`;
}

/** Nombre de equipo con su escudo al lado. `alto` en px. */
function scoutNombreConLogo(nombre, alto) {
  const l = scoutLogo(nombre);
  const px = alto || 18;
  /* Sin escudo resuelto NO se deja el hueco: va una insignia con las
     iniciales. Antes se emitía cadena vacía, así que el informe quedaba sin
     ninguna marca del equipo — y eso pasa siempre que el manifiesto de
     logos no se pueda leer, por ejemplo abriendo el panel como `file://`,
     donde el `fetch` del índice lo bloquea CORS. La insignia mantiene la
     lectura y el ancho de la fila estable. */
  const marca = l
    ? `<img src="${escapeAttr(l)}" alt="" style="width:${px}px;height:${px}px"
        class="escudo-scout object-contain shrink-0">`
    : `<span class="escudo-scout escudo-iniciales shrink-0"
        style="width:${px}px;height:${px}px;font-size:${Math.max(7, Math.round(px * 0.42))}px"
        aria-hidden="true">${escapeHtml(scoutIniciales(nombre))}</span>`;
  return `<span class="inline-flex items-center gap-1.5 min-w-0">
    ${marca}
    <span class="truncate">${escapeHtml(nombre)}</span>
  </span>`;
}

/** Iniciales del equipo para la insignia de respaldo. */
function scoutIniciales(nombre) {
  if (typeof LOGOS !== 'undefined' && LOGOS.iniciales) return LOGOS.iniciales(nombre);
  return String(nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2)
    .map(p => p.charAt(0).toUpperCase()).join('');
}

/**
 * Ficha del cruce para el PAPEL.
 *
 * El bloque de arriba de la pantalla —cruce, fecha, torneo, próximo rival—
 * vive en `<select>` e `<input>`, y la regla general de `@media print`
 * esconde todo control de formulario. Resultado: los tres datos que el DT
 * carga a mano, que son justamente los que la planilla NO tiene, no salían
 * en el PDF. Acá se repiten como texto plano, solo para imprimir.
 *
 * No se toca la regla que esconde los controles: en el papel un `<select>`
 * se imprime como una caja con una flecha, que no es lo que hay que leer.
 */
function scoutCabeceraImpresa(inf) {
  /* Las claves del cruce se guardan para poder REGENERAR este bloque justo
     antes de imprimir, sin volver a calcular el informe entero. */
  SCOUT_UI.__claveRival = inf.claveRival;
  SCOUT_UI.__claveNuestro = inf.claveNuestro;
  return `<div class="solo-imprimir scout-meta-impresa">${scoutCamposMeta()}</div>`;
}

function scoutCamposMeta() {
  const dato = (label, valor) => valor
    ? `<div>
         <p class="text-[9px] uppercase tracking-widest text-muted font-display">${escapeHtml(label)}</p>
         <p class="text-[11px] text-ink font-semibold">${escapeHtml(valor)}</p>
       </div>`
    : '';
  return [
    dato('Fecha del partido', SCOUT_UI.fecha),
    dato('Torneo / instancia', SCOUT_UI.torneo),
    dato('Próximo rival programado', SCOUT_UI.proximoRival),
    dato('Equipo scouteado', SCOUT_UI.__claveRival),
    dato('Plan defensivo de', SCOUT_UI.__claveNuestro),
  ].filter(Boolean).join('');
}

/**
 * Refresca la ficha del cruce justo antes de imprimir.
 *
 * `scoutMeta()` escribe en el estado y NO repinta la sección — si lo hiciera,
 * cada tecla le sacaría el foco al input y sería imposible escribir un nombre
 * completo. La contra es que el HTML de la cabecera queda con los valores que
 * había al renderizar, o sea vacíos: la fecha y el torneo que el DT acababa
 * de cargar no salían en el PDF. Se regenera acá, que es el único momento en
 * que importa y donde ya nadie está tipeando.
 */
function scoutActualizarCabeceraImpresa() {
  const el = document.querySelector('.scout-meta-impresa');
  if (el) el.innerHTML = scoutCamposMeta();
  /* El título del reporte también lleva torneo y fecha. */
  const t = document.querySelector('[data-bloque="encabezado"] .scout-titulo-reporte');
  if (t) {
    t.textContent = 'Reporte de scouting'
      + (SCOUT_UI.torneo ? ' · ' + SCOUT_UI.torneo : '')
      + (SCOUT_UI.fecha ? ' · ' + SCOUT_UI.fecha : '');
  }
}

/* =====================================================================
   EL SEMÁFORO, TAMBIÉN EN EL PAPEL

   El informe pinta el mismo juego de tres tonos en ocho lugares distintos
   (matriz, rankings, línea de tiro, filas de cierre, leyenda del top 3) y
   siempre con `style="color:…"` INLINE.

   En pantalla eso alcanza, pero al imprimir el aplanado a papel
   (`body * { color: #111 !important }`) le gana al inline —un `!important`
   de autor gana a un estilo en línea sin `!important`— y el informe salía
   con todos los números en negro: se perdía justamente la lectura rápida
   de "esto lo hace bien / esto lo hace mal".

   La solución es emitir, junto al color de pantalla, una CLASE que diga
   qué significa ese color. El CSS de impresión la repinta con la variante
   oscura, que sobre papel blanco sí se lee. La clase no hace nada en
   pantalla: ahí sigue mandando el inline.
   ===================================================================== */
const SCOUT_TONOS = {
  '#22c55e': 'tono-alto',     // verde  · tercio alto de la liga, o mejor que
  '#ef4444': 'tono-bajo',     // rojo   · tercio bajo, o peor que
  '#f97316': 'tono-medio',    // naranja· 2° del top 3
  '#facc15': 'tono-aviso',    // amarillo· 3° del top 3
  '#9CA3AF': 'tono-neutro',
  '#e5e7eb': 'tono-neutro',
};

/** Clase de significado para un color del semáforo. Cadena vacía si el
 *  color no es uno de los del juego (no se inventa un tono). */
function scoutTono(col) {
  const c = SCOUT_TONOS[String(col || '').toLowerCase()] ||
            SCOUT_TONOS[String(col || '')];
  return c ? ' ' + c : '';
}

function scoutChipRk(puesto, de) {
  if (!puesto) return '';
  const tono = puesto <= de / 3 ? '#22c55e' : puesto > (de * 2) / 3 ? '#ef4444' : '#9CA3AF';
  /* El chip lleva su tono como clase además del color inline: en el papel
     el inline pierde contra el aplanado y salía en negro. */
  return `<span class="text-[9px] font-mono px-1 py-0.5 rounded ml-1 chip-rk${scoutTono(tono)}"
    style="background:${tono}22;color:${tono}">${puesto}°</span>`;
}

/* ===================== BLOQUE 1 · ENCABEZADO ===================== */

function scoutBloqueEncabezado(inf) {
  const cara = (f, rol) => {
    const logo = scoutLogo(f.nombre);
    const u = f.ultimoPartido;
    return `
      <div class="flex-1 min-w-0">
        <p class="text-[10px] uppercase tracking-widest dato-sec">${rol}</p>
        <div class="flex items-center gap-2 mt-1">
          ${logo ? `<img src="${escapeAttr(logo)}" alt="" class="w-10 h-10 object-contain shrink-0">` : ''}
          <div class="min-w-0">
            <p class="font-display text-base text-white truncate">${escapeHtml(f.nombre)}</p>
            <p class="text-[11px] font-mono text-ink">${f.pj} PJ · récord ${scoutRecord(f)}${f.manuales && typeof clasifBadgeManual === 'function' ? ' ' + clasifBadgeManual({ manuales: f.manuales, detalleManual: f.detalleManual }) : ''}</p>
            ${f.manuales ? `<p class="text-[10px] dato-sec">Promedios sobre los ${f.pjConEstadisticas} partidos con estadísticas.</p>` : ''}
          </div>
        </div>
        <div class="mt-2 space-y-0.5 text-[11px] font-mono dato-sec">
          <p>De local: ${f.local.pj} PJ · ${scoutRecord(f.local)}</p>
          <p>De visitante: ${f.visitante.pj} PJ · ${scoutRecord(f.visitante)}</p>
          ${u ? `<p class="text-ink">Último: ${escapeHtml(String(u.pts))} vs ${escapeHtml(String(u.ptsRival))} ${escapeHtml(u.rival)} · ${scoutFecha(u.fecha)}${u.sinEstadisticas ? ' · sin estadísticas' : ''}</p>` : ''}
        </div>
      </div>`;
  };

  const h2h = inf.historial.length ? inf.historial.slice().reverse().map(c => `
    <li class="text-[11px] font-mono text-ink">
      ${scoutFecha(c.fecha)} · ${escapeHtml(c.partido)} —
      <span class="text-white">${c.ptsLocal} : ${c.ptsVisitante}</span>
    </li>`).join('') : '';

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="encabezado">
      <p class="scout-titulo-reporte text-[10px] uppercase tracking-widest text-accent font-display mb-3">
        Reporte de scouting${SCOUT_UI.torneo ? ' · ' + escapeHtml(SCOUT_UI.torneo) : ''}${SCOUT_UI.fecha ? ' · ' + escapeHtml(SCOUT_UI.fecha) : ''}
      </p>
      ${scoutCabeceraImpresa(inf)}
      <div class="flex flex-col sm:flex-row gap-4">
        ${cara(inf.local, 'Local')}
        <div class="hidden sm:block w-px bg-hairline"></div>
        ${cara(inf.visitante, 'Visitante')}
      </div>
      ${SCOUT_UI.proximoRival ? `<p class="text-[11px] text-muted mt-3 font-mono">Próximo rival programado: ${escapeHtml(SCOUT_UI.proximoRival)}</p>` : ''}
      <div class="border-t border-hairline/50 mt-3 pt-3">
        <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Historial directo</p>
        ${h2h ? `<ul class="space-y-0.5">${h2h}</ul>`
          : `<p class="text-[11px] text-muted">Sin cruces previos entre estos dos equipos en la fase cargada.</p>`}
      </div>
    </section>`;
}

/* ===================== BLOQUE 2 · MATRIZ + RANKINGS ===================== */

function scoutCeldaMatriz(c) {
  if (!c) return `<td class="px-2 py-1.5 text-center dato-sec">—</td>`;
  /* El color sale del percentil, no del valor crudo: es la regla del
     proyecto de comparar siempre contra la propia liga. `leer()` ya
     devuelve el percentil con el signo dado vuelta si la métrica es
     invertida, así que acá no hay que volver a invertir nada. */
  const p = c.percentil;
  const col = p === null ? '#e5e7eb' : p >= 66 ? '#22c55e' : p <= 34 ? '#ef4444' : '#e5e7eb';
  return `
    <td class="px-2 py-1.5 text-center">
      <span class="font-mono text-sm${scoutTono(col)}" style="color:${col}">${escapeHtml(c.formateado)}</span>${scoutChipRk(c.puesto, c.de)}
      ${c.sub ? `<span class="block text-[10px] font-mono dato-sec">${escapeHtml(c.sub.clave)}: ${escapeHtml(c.sub.formateado)}</span>` : ''}
    </td>`;
}

function scoutCeldaLiga(l) {
  return `
      <td class="px-2 py-1.5 text-center">
        <span class="font-mono text-sm dato-sec">${escapeHtml(l.formateado)}</span>
        ${l.sub ? `<span class="block text-[10px] font-mono dato-sec">${escapeHtml(l.sub.clave)}: ${escapeHtml(l.sub.formateado)}</span>` : ''}
      </td>`;
}

/* CON UN RIVAL DE OTRA ZONA cada equipo va al lado de la mediana de SU
   liga (punto 80): [A] [mediana liga A] | [B] [mediana liga B]. */
function scoutFilasMatriz(filas, cruzada) {
  return filas.map(f => `
    <tr class="border-b border-hairline/40 last:border-0">
      <td class="px-2 py-1.5 text-[11px] uppercase tracking-wide text-muted font-display whitespace-nowrap">${escapeHtml(f.label)}</td>
      ${scoutCeldaMatriz(f.local)}
      ${cruzada ? scoutCeldaLiga(f.ligaLocal || f.liga) + '<td class="w-px p-0 border-l border-hairline" aria-hidden="true"></td>' : ''}
      ${scoutCeldaMatriz(f.visitante)}
      ${scoutCeldaLiga(cruzada ? (f.ligaVisitante || f.liga) : f.liga)}
    </tr>`).join('');
}

function scoutSubtituloMatriz(texto, cruzada) {
  return `<tr><td colspan="${cruzada ? 6 : 4}" class="px-2 pt-3 pb-1 text-[10px] uppercase tracking-wider text-muted font-display">${escapeHtml(texto)}</td></tr>`;
}

/** El nombre de la liga de la categoría abierta, para rotular su mediana. */
function scoutLigaPropia() {
  try {
    const doc = SGADD_FASES.docActual();
    const z = SGADD_FASES.zonaAbierta();
    return (doc && z && doc.zonas && doc.zonas[z] && doc.zonas[z].label) || 'tu liga';
  } catch (e) { return 'tu liga'; }
}

function scoutBloqueMatriz(inf) {
  const m = inf.matriz;
  if (!m) return '';

  const listaRk = (rks, nombre, liga) => `
    <div class="bg-surface2/50 rounded-lg p-3">
      <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1.5">${scoutNombreConLogo(nombre, 14)}${liga ? `<span class="normal-case tracking-normal"> · en ${escapeHtml(liga)}</span>` : ''}</p>
      <div class="space-y-0.5">
        ${rks.map(r => {
          const col = r.tono === 'fuerte' ? '#22c55e' : r.tono === 'debil' ? '#ef4444' : '#9CA3AF';
          return `<p class="text-[11px] font-mono">
            <span class="${scoutTono(col).trim()}" style="color:${col}">${r.puesto}°</span>
            <span class="dato-sec"> de ${r.de} en </span>${escapeHtml(r.label)}
            <span class="text-ink">(${escapeHtml(r.formateado)})</span></p>`;
        }).join('')}
      </div>
    </div>`;

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="matriz">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">📊 Métricas avanzadas y ranking en la liga</h4>
      <p class="text-[11px] text-muted mb-2">
        Verde = tercio alto de la liga, rojo = tercio bajo. El chip es el puesto en la liga de esa métrica.
        ${m.cruzada ? 'Los dos equipos juegan en <b class="text-ink">zonas distintas</b>: cada uno se colorea, se rankea y va al lado de la mediana de <b class="text-ink">su propia liga</b>. Lo que es lento o bajo en una puede ser el promedio en la otra.' : ''}
      </p>
      <div class="scrollbox"><table class="w-full text-left">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="px-2 pb-1 text-left">Métrica</th>
          <th class="px-2 pb-1 text-center">${scoutNombreConLogo(inf.local.nombre, 16)}</th>
          ${m.cruzada ? `<th class="px-2 pb-1 text-center">Mediana<span class="block normal-case tracking-normal">${escapeHtml(m.ligaLocal || scoutLigaPropia())}</span></th><th class="w-px p-0" aria-hidden="true"></th>` : ''}
          <th class="px-2 pb-1 text-center">${scoutNombreConLogo(inf.visitante.nombre, 16)}</th>
          <th class="px-2 pb-1 text-center">${m.cruzada ? `Mediana<span class="block normal-case tracking-normal">${escapeHtml(m.ligaVisitante || scoutLigaPropia())}</span>` : 'Liga'}</th>
        </tr></thead>
        <tbody>
          ${scoutSubtituloMatriz('Posesión y eficiencia', m.cruzada)}
          ${scoutFilasMatriz(m.posesion, m.cruzada)}
          ${scoutSubtituloMatriz('Selección de tiro y pérdidas', m.cruzada)}
          ${scoutFilasMatriz(m.tiro, m.cruzada)}
        </tbody>
      </table></div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
        ${listaRk(inf.rankingsLocal, inf.local.nombre, m.cruzada ? (m.ligaLocal || scoutLigaPropia()) : null)}
        ${listaRk(inf.rankingsVisitante, inf.visitante.nombre, m.cruzada ? (m.ligaVisitante || scoutLigaPropia()) : null)}
      </div>
    </section>`;
}

/* ===================== BLOQUE 3 · SPLITS Y CICLO RECIENTE ===================== */

/* =====================================================================
   LA CARD DE ESCENARIOS · Gana vs Pierde (v410)

   Reemplaza las dos tarjetas de texto (ganados / perdidos). La pregunta del
   cuerpo técnico es el CONTRASTE —¿qué cambia cuando pierde?—, así que va
   una matriz de dos columnas lado a lado y no tabs (que lo esconderían
   detrás de un clic). Arriba, solo las anomalías; abajo, la bajada táctica.
   Las reglas viven en el motor (alertasCiclo / bajadaTactica /
   matrizEscenarios); acá solo se arma el HTML.

   Color = significado, nunca decoración: verde mejor que su referencia,
   rojo peor, ámbar aviso, gris en la media. Y nunca solo color: ▲ / ▼.
   ===================================================================== */

/** Splits como chips: «L 9-7 · V 8-8». El detalle largo va en el title. */
function scoutSplitsChips(ficha) {
  const chip = (letra, nombre, s) => {
    if (!s) return '';
    return `<span class="esc-chip" title="${escapeAttr('De ' + nombre + ': ' + s.pj + ' PJ (' + scoutRecord(s) + ')')}">${letra} <span class="esc-num">${s.ganados}-${s.perdidos}</span></span>`;
  };
  return `<div class="esc-chips">${chip('L', 'local', ficha.local)}${chip('V', 'visitante', ficha.visitante)}</div>`;
}

/** Una celda de la matriz: valor + ▲/▼ con su Δ, o «—» si ese escenario no tiene dato. */
function scoutCeldaEscenario(c) {
  if (!c) return '<td class="esc-c esc-t-nulo"><span class="esc-v">—</span></td>';
  const tono = c.tono || 'nulo';
  const flecha = tono === 'pos' ? '▲ ' : tono === 'neg' ? '▼ ' : '';
  const tit = c.intentos ? ` title="${escapeAttr(c.intentos + ' intentos')}"` : '';
  const d = c.deltaFmt && c.deltaFmt !== '—' ? `<span class="esc-d">${flecha}${escapeHtml(c.deltaFmt)}</span>` : '';
  return `<td class="esc-c esc-t-${tono}"${tit}><span class="esc-v">${escapeHtml(c.fmt)}</span>${d}</td>`;
}

/** La matriz Métrica | Cuando gana | Cuando pierde. '' si no hay ningún partido con resultado. */
function scoutMatrizEscenarios(ciclo) {
  const m = SGADD_SCOUT.matrizEscenarios(ciclo);
  if (!m) return '';
  const grupos = { media: 'Contra su propia media', liga: 'Tiro contra la mediana de la liga' };
  let ultimo = null;
  const filas = m.filas.map((f) => {
    const sub = f.grupo !== ultimo ? `<tr class="esc-grupo"><th colspan="3" scope="colgroup">${grupos[f.grupo]}</th></tr>` : '';
    ultimo = f.grupo;
    return `${sub}<tr><th scope="row" class="esc-rot">${escapeHtml(f.rotulo)}</th>${scoutCeldaEscenario(f.gana)}${scoutCeldaEscenario(f.pierde)}</tr>`;
  }).join('');
  const aviso = m.sinPerdidas ? `Sin derrotas en los últimos ${m.pj} partidos.` : m.sinGanadas ? `Sin victorias en los últimos ${m.pj} partidos.` : '';
  return `
    <table class="esc-matriz" data-scout-matriz>
      <thead><tr>
        <th scope="col" class="esc-rot">Últimos ${m.pj}</th>
        <th scope="col" class="esc-col esc-t-pos">Cuando gana<span class="esc-n">${m.nGana} PJ</span></th>
        <th scope="col" class="esc-col esc-t-neg">Cuando pierde<span class="esc-n">${m.nPierde} PJ</span></th>
      </tr></thead>
      <tbody>${filas}</tbody>
    </table>
    ${aviso ? `<p class="esc-sin" data-scout-sin-escenario>${escapeHtml(aviso)}</p>` : ''}`;
}

/** Las alertas (solo anomalías): chips con ícono, rótulo corto y número. '' si no hay ninguna. */
function scoutAlertasHtml(alertas) {
  if (!alertas || !alertas.length) return '';
  const lis = alertas.map(a => `<li class="esc-alerta esc-t-${a.tono}" data-alerta="${escapeAttr(a.id)}"><span aria-hidden="true">${a.icono}</span> <span class="esc-alerta-rot">${escapeHtml(a.rotulo)}</span> <span class="esc-alerta-val esc-num">${escapeHtml(a.valor)}</span></li>`).join('');
  return `<ul class="esc-alertas" data-scout-alertas-lista aria-label="Alertas">${lis}</ul>`;
}

/* El ciclo y los splits de cada equipo, para reescribir SOLO las alertas cuando
   llega la forma (el cálculo es diferido): un repintado entero tiraría el
   laboratorio ya montado, igual que con la línea de forma. */
const SCOUT_CICLO_CTX = {};

function scoutAlertasInterior(clave) {
  const c = SCOUT_CICLO_CTX[clave];
  if (!c) return '';
  let extra = null;
  const f = scoutFormaDe(clave);
  if (f && f.res && f.res.ventana) extra = { forma: f.res.ventana.forma, calendario: f.res.ventana.calendario };
  return scoutAlertasHtml(SGADD_SCOUT.alertasCiclo(c.ciclo, c.splits, extra));
}

function scoutBajadaHtml(ciclo) {
  const b = SGADD_SCOUT.bajadaTactica(ciclo);
  if (!b.length) return '';
  return `<div class="esc-bajada" data-scout-bajada>${b.map(x => `<p data-bajada="${escapeAttr(x.id)}"><span aria-hidden="true">🧭</span> ${escapeHtml(x.texto)}</p>`).join('')}</div>`;
}

/** El `?` de la card: lo que antes era un párrafo fijo arriba, ahora a pedido. */
function scoutAyudaCiclo() {
  if (typeof SGADD_FORMA === 'undefined' || typeof SGADD_FORMA.botonAyudaHtml !== 'function') return '';
  const U = SGADD_SCOUT.UMBRAL_ESC, D = SGADD_SCOUT.DELTA;
  return SGADD_FORMA.botonAyudaHtml('Gana vs Pierde', [
    { t: 'Qué se compara con qué', d: 'Ataque, defensa, eFG% y rebote ofensivo se miden contra el promedio de ese mismo equipo en la temporada: ¿jugó como él mismo? El tiro (T1, T2, T3) se mide contra la mediana de la liga: ¿tiró bien en términos absolutos?' },
    { t: 'Los colores', d: 'Verde: mejor que su referencia. Rojo: peor. Gris: en su media, nada para ajustar. «—»: ese escenario no tiene partidos o falta el dato. Se tiñe a partir de ±' + D.ratingRelevante + ' pts por 100 jugadas (ataque y defensa), ±' + Math.round(D.efgRelevante * 100) + ' pp de eFG%, ±' + Math.round(D.reboteRelevante * 100) + ' pp de rebote ofensivo y ±' + Math.round(U.tiroLiga * 100) + ' pp de tiro contra la liga.' },
    { t: 'Las alertas', d: 'Solo aparecen anomalías, de mayor a menor impacto y hasta ' + U.maxAlertas + ': una localía de 25 % o menos (o 75 % o más) con ' + U.localiaPJ + '+ partidos, un ataque o una defensa que se cae en las derrotas, un tiro por debajo de la liga con volumen y un bache que puede ser calendario. Si no hay ninguna, no se muestra nada.' },
    { t: 'La bajada táctica', d: 'Una o dos líneas, solo si una regla se cumple: libres flojos, dependencia de que le entren los tiros o un ataque sin plan B cuando se lo cortan.' },
  ]);
}

/* =====================================================================
   LA FORMA CONTRA LO PROYECTADO, EN EL SCOUTING (punto 185 · fase 3)

   El informe trabaja con números de TEMPORADA; esto le dice al cuerpo técnico
   si cada equipo llega por encima o por debajo de ese nivel. La línea es LA
   MISMA de Equipos (`SGADD_FORMA.cabeceraHtml`), con la misma base de liga
   (`equiposFormaLiga` usa siempre el índice de la temporada): el número no
   puede cambiar entre una sección y otra.

   Vive acá, en el pegamento, y NO en el motor puro: `informePrePartido` se
   testea en Node sin SGADD_FORMA y no tiene que enterarse de que existe.

   El cálculo es diferido (≈0,7 s la primera vez): mientras tanto la línea
   dice «calculando…» y, al terminar, `equiposFormaLiga` llama a
   `scoutFormaRefrescar`. Se reescriben SOLO los nodos de la forma y no se
   repinta el informe entero: un repintado tira el laboratorio ya montado y
   el foco de los inputs de las marcas.
   ===================================================================== */
function scoutFormaLineaVacia(texto, paraPapel) {
  /* `data-forma-vacia` es la marca que el papel descarta (v409): un
     «calculando…» impreso es ruido que ya no se va a actualizar. */
  return `<p class="text-[11px] text-muted mt-1.5" ${paraPapel ? '' : 'data-forma-vacia '}data-scout-forma-estado>${escapeHtml(texto)}</p>`;
}

/** { estado, html, lectura } de un equipo. estado: ok | calculando | fallo | otra-zona | sin-proyeccion | no-disponible. */
function scoutFormaDe(clave) {
  if (typeof equiposFormaLiga !== 'function' || typeof SGADD_FORMA === 'undefined') return { estado: 'no-disponible', html: '', lectura: null };
  let idx = null;
  try { idx = scoutBase(); } catch (e) { idx = null; }
  if (!idx) return { estado: 'no-disponible', html: '', lectura: null };
  const liga = equiposFormaLiga(idx);
  if (!liga) {
    const calculando = typeof equiposFormaCalculando === 'function' && equiposFormaCalculando();
    if (calculando) return { estado: 'calculando', html: scoutFormaLineaVacia('Forma: calculando…'), lectura: null };
    return { estado: 'fallo', html: scoutFormaLineaVacia('Forma: no se pudo calcular contra lo proyectado.'), lectura: null };
  }
  const res = liga.porEquipo.get(clave) || null;
  if (!res) {
    /* El rival de otra zona (punto 169) se inyecta desde su propio libro: su
       forma no está en la liga de ESTA zona. Pendiente 13 del punto 185: no
       se proyecta, se dice. Va al papel (no lleva `data-forma-vacia`): es
       información sobre el alcance del número. */
    if (typeof SCOUT_EXT !== 'undefined' && SCOUT_EXT.datos && SCOUT_EXT.datos[clave]) {
      return { estado: 'otra-zona', html: scoutFormaLineaVacia('Forma: sin proyección (equipo de otra zona: no está en el libro de esta zona)', true), lectura: null };
    }
    return { estado: 'sin-proyeccion', html: scoutFormaLineaVacia('Forma: sin proyección (el equipo no tiene partidos en la temporada)'), lectura: null };
  }
  const fecha = typeof equiposFormaFecha === 'function' ? equiposFormaFecha : null;
  return { estado: 'ok', html: SGADD_FORMA.cabeceraHtml(res, liga, fecha), lectura: SGADD_FORMA.lectura(res), res: res };
}

function scoutFormaInterior(clave) {
  const f = scoutFormaDe(clave);
  return f.html + (f.lectura ? `<p class="text-[11px] text-ink leading-snug mt-1.5" data-forma-lectura>${escapeHtml(f.lectura)}</p>` : '');
}

/** El contenedor que `scoutFormaRefrescar` reescribe. Sin módulo de forma no deja ni el nodo. */
function scoutFormaBloque(clave) {
  if (typeof equiposFormaLiga !== 'function' || typeof SGADD_FORMA === 'undefined') return '';
  return `<div data-scout-forma="${escapeAttr(clave)}">${scoutFormaInterior(clave)}</div>`;
}

/** «<Rival>: el número de temporada …», o '' si no hay lectura. */
function scoutLecturaRivalInterior(clave, nombre) {
  const f = scoutFormaDe(clave);
  if (!f.lectura) return '';
  const t = f.lectura.charAt(0).toLowerCase() + f.lectura.slice(1);
  return `<p class="text-[12px] text-ink leading-relaxed mt-2" data-forma-lectura-rival>${escapeHtml(nombre)}: ${escapeHtml(t)}</p>`;
}

/** Vuelve a escribir la forma ya pintada (terminó el cálculo diferido o se va a imprimir). */
function scoutFormaRefrescar() {
  if (typeof document === 'undefined') return;
  /* Las alertas llevan la del calendario, que sale de la forma: cuando ésta
     termina de calcularse hay que reescribirlas (y solo ellas). */
  Array.prototype.forEach.call(document.querySelectorAll('[data-scout-alertas]'), (n) => {
    n.innerHTML = scoutAlertasInterior(n.getAttribute('data-scout-alertas'));
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-scout-forma]'), (n) => {
    n.innerHTML = scoutFormaInterior(n.getAttribute('data-scout-forma'));
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-scout-nivel]'), (n) => {
    n.innerHTML = scoutRivalInterior();
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-scout-lectura-rival]'), (n) => {
    n.innerHTML = scoutLecturaRivalInterior(n.getAttribute('data-scout-lectura-rival'), n.getAttribute('data-scout-nombre') || '');
  });
}

function scoutBloqueCiclo(inf) {
  const columna = (ficha, ciclo) => {
    const splits = { local: ficha.local, visitante: ficha.visitante };
    SCOUT_CICLO_CTX[ficha.clave] = { ciclo: ciclo, splits: splits };
    const hayEscenario = ciclo && (ciclo.ganados || ciclo.perdidos);
    return `
    <div class="space-y-3 esc-columna">
      <div>
        <p class="font-display text-sm text-white">${scoutNombreConLogo(ficha.nombre, 16)}</p>
        ${scoutSplitsChips(ficha)}
      </div>
      ${scoutFormaBloque(ficha.clave)}
      <div data-scout-alertas="${escapeAttr(ficha.clave)}">${scoutAlertasInterior(ficha.clave)}</div>
      ${hayEscenario ? scoutMatrizEscenarios(ciclo) : ''}
      ${hayEscenario ? scoutBajadaHtml(ciclo) : ''}
      ${ciclo && !hayEscenario ? `<p class="text-[11px] text-muted">Sin partidos con resultado cargado en la ventana.</p>` : ''}
    </div>`;
  };

  /* El párrafo metodológico fijo se fue a un `?` (divulgación progresiva):
     la card se lee en cinco segundos sin él. */
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="ciclo">
      <div class="flex items-center justify-between gap-2 mb-3">
        <h4 class="font-display uppercase tracking-wide text-xs text-accent">🔀 Splits local/visitante, forma y tendencia reciente</h4>
        ${scoutAyudaCiclo()}
      </div>
      <div class="esc-equipos grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${columna(inf.local, inf.cicloLocal)}
        ${columna(inf.visitante, inf.cicloVisitante)}
      </div>
    </section>`;
}

/* ===================== BLOQUE 4 · MARCAS ASIGNADAS ===================== */

/**
 * Cabecera del plan colectivo: el escenario del rival y los cuatro grupos.
 * Va ARRIBA de la tabla a propósito — es el marco que explica por qué cada
 * celda dice lo que dice, y leerlo después convierte las conexiones en
 * ruido.
 */
function scoutPlanColectivo(plan) {
  if (!plan) return '';
  /* `scout-grupo` + el tono permiten darles al imprimir un borde SÓLIDO:
     en pantalla van al 40% de opacidad, que sobre el fondo oscuro alcanza,
     pero en papel se desdibujan y los cuatro grupos dejan de distinguirse. */
  const grupo = (titulo, lista, color, nota, tono) => {
    if (!lista.length) return '';
    return `
      <div class="scout-grupo grupo-${tono} rounded-lg border ${color} p-3 min-w-0">
        <p class="text-[10px] uppercase tracking-widest font-display mb-1.5">${escapeHtml(titulo)}</p>
        <ul class="space-y-1">
          ${lista.map(x => `<li class="text-[11px] leading-snug">
            <span class="text-white font-medium">${escapeHtml(x.nombre)}</span>
            <span class="dato-sec"> · ${escapeHtml(x.motivo)}</span></li>`).join('')}
        </ul>
        <p class="text-[10px] dato-sec mt-2 leading-snug">${escapeHtml(nota)}</p>
      </div>`;
  };

  const aviso = plan.aviso
    ? `<p class="text-[11px] text-yellow-400 mt-3 leading-snug">⚠ ${escapeHtml(plan.aviso)}</p>` : '';
  const sobrecarga = plan.sobrecargado
    ? `<p class="text-[11px] text-yellow-400 mt-1 leading-snug">⚠ El plan pide ${plan.cargaEspecial} tareas
       defensivas especiales y el plantel tiene ${plan.nuestroPlantel} jugadores cargados: hay que priorizar.</p>` : '';

  return `
    <div class="rounded-lg border border-accent/40 bg-accent/5 p-4 mb-4">
      <p class="text-[10px] uppercase tracking-widest text-accent font-display mb-1">Plan colectivo · ${escapeHtml(plan.escenario.label)}</p>
      <p class="text-xs text-ink leading-snug mb-3">${escapeHtml(plan.escenario.texto)}</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
        ${grupo('🎯 Focos · se dobla', plan.focos, 'border-red-400/40', 'La segunda marca llega acá.', 'foco')}
        ${grupo('🚫 No se sueltan', plan.intocables, 'border-green-400/40', 'Su defensor no ayuda nunca.', 'intocable')}
        ${grupo('↩ Fuentes de ayuda', plan.fuentes, 'border-blue-400/40', 'Desde acá sale la rotación.', 'fuente')}
        ${grupo('🏰 Box-out asignado', plan.cristal, 'border-yellow-400/40', 'Se los bloquea, no se rota desde ellos.', 'cristal')}
      </div>
      ${aviso}${sobrecarga}
    </div>`;
}

/** Las `<tr>` de la tabla de marcas. Vive aparte porque el bloque se
 *  reparte en dos hojas y solo la segunda las usa. */
function scoutFilasMarcas(t) {
  return t.filas.map(f => {
    const g = SCOUT_UI.marcas[f.clave] || {};
    /* Solo el TÍTULO es editable. La justificación numérica va debajo en
       solo lectura: es el dato que sostiene la directiva y no tiene
       sentido que el DT la reescriba a mano — si el número cambia, tiene
       que cambiar con la planilla. */
    const consigna = g.consigna !== undefined ? g.consigna : f.marca.consigna.titulo;
    const restriccion = g.restriccion !== undefined ? g.restriccion : f.marca.restriccion.titulo;
    /* El defensor viene precargado con el PERFIL táctico sugerido, no con
       un nombre: quién lo cubre depende de quién esté en cancha y de las
       faltas de cada uno. El DT lo reemplaza al armar la rotación. */
    const defensor = g.defensor !== undefined ? g.defensor : f.marca.defensor;
    /* LOS MODIFICADORES caen en la celda de SU eje (con o sin pelota): son
       las señales que la cascada descartó al elegir una sola marca y que
       antes solo sobrevivían en las claves estratégicas. Van FUERA del
       input: el título editable sigue siendo uno solo por celda. */
    const modsDe = (eje) => (f.marca.modificadores || [])
      .filter(m => m.eje === eje)
      .map(m => `
          <p class="scout-modificador text-[10px] leading-snug mt-1 text-left">
            <span class="text-accent font-semibold">${escapeHtml(m.icono + ' ' + m.titulo)}</span>
            <span class="text-muted">${escapeHtml(m.detalle)}</span>
          </p>`).join('');
    const celdaDirectiva = (valor, campo, detalle, color, eje) => `
        <td class="px-2 py-2 align-top text-left">
          <input type="text" value="${escapeAttr(valor)}"
            oninput="scoutMarca('${SGADD_UI.escJs(f.clave)}', '${campo}', this.value)"
            class="w-full bg-surface2 border border-hairline rounded px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${color} focus:border-accent outline-none">
          <p class="text-[10px] text-muted leading-snug mt-1 text-left">${escapeHtml(detalle)}</p>
          ${modsDe(eje)}
        </td>`;
    return `
      <tr class="border-b border-hairline/40 last:border-0 align-top">
        <td class="px-2 py-2 text-left">
          <p class="text-xs text-white">${scoutNombreJugador(f, t.equipo, 'w-6 h-6')}</p>
          <p class="text-[10px] text-accent">${escapeHtml(f.rol.label)}</p>
          ${f.perfil.jerarquia ? `<p class="text-[10px] text-blue-400">${escapeHtml(f.perfil.jerarquia)}</p>` : ''}
          <p class="text-[10px] dato-sec">${escapeHtml(SGADD.formatear('MIN', f.perfil.min))} min · ${escapeHtml(SGADD.formatear('PTS', f.perfil.pts))} pts · ${escapeHtml(SGADD.formatear('PPP', f.perfil.ppp))} PPP</p>
        </td>
        <td class="px-2 py-2 align-top text-left">
          <input type="text" value="${escapeAttr(defensor)}" title="${escapeAttr(defensor)}" placeholder="Perfil o nombre" aria-label="Perfil defensivo ideal: editable para escribir el nombre de tu defensor"
            oninput="scoutMarca('${SGADD_UI.escJs(f.clave)}', 'defensor', this.value)"
            class="w-full bg-surface2 border border-hairline rounded px-2 py-1 text-[11px] focus:border-accent outline-none">
          ${f.marca.perfilCatalogo ? `<p class="text-[10px] text-muted mt-1 text-left">${escapeHtml(f.marca.perfilCatalogo)}${f.marca.familiaDefensor ? ' · ' + escapeHtml(f.marca.familiaDefensor) : ''}</p>` : ''}
          ${(f.marca.queBuscar && f.marca.queBuscar.tarea) ? `
            <p class="scout-tarea text-[10px] text-left mt-1 leading-snug"
              title="${escapeAttr('Por qué esta tarea · ' + (f.marca.queBuscar.porque || ''))}">
              <span class="dato-sec">Tarea:</span>
              <span class="text-ink">${escapeHtml(f.marca.queBuscar.tarea)}</span>
            </p>` : ''}
          ${(f.marca.queBuscar && f.marca.queBuscar.texto) ? `
            <p class="scout-que-buscar text-[10px] text-left mt-1 leading-snug"
              title="${escapeAttr('El nombre lo elige el cuerpo técnico: buscá en tu plantel quién cumple estos atributos.')}">
              <span class="dato-sec">Qué buscar:</span>
              <span class="text-ink">${escapeHtml(f.marca.queBuscar.texto)}.</span>
            </p>` : ''}
        </td>
        ${celdaDirectiva(consigna, 'consigna', f.marca.consigna.detalle, 'text-accent', 'conPelota')}
        ${celdaDirectiva(restriccion, 'restriccion', f.marca.restriccion.detalle, 'text-white', 'sinPelota')}
      </tr>`;
  }).join('');
}

function scoutBloqueMarcas(inf) {
  const t = inf.jugadoresRival;
  if (!t || !t.filas.length) return '';

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="marcas">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">🛡 Plan defensivo · marca asignada</h4>
      <p class="text-[11px] text-muted mb-3">
        Cada celda trae la <strong>directiva en mayúsculas</strong> (editable: el plan lo firma el cuerpo
        técnico) y debajo la <strong>justificación con el número</strong> que la disparó, que sale de la
        planilla y no se toca a mano. Las marcas están <strong>conectadas entre sí</strong>: la ayuda que
        pide una celda sale del jugador que otra celda designa como fuente.
      </p>
      <p class="text-[11px] text-muted mb-3 leading-snug">
        La columna <b>Perfil defensivo ideal</b> recomienda el <b>arquetipo</b> que conviene para
        cada rival —la tarea, no un nombre— y debajo <b>qué buscar</b> en el defensor para cumplirla.
        <b>Qué jugador de tu plantel</b> reúne esos atributos lo decide el cuerpo técnico: la
        planilla no trae altura ni posición, y el trabajo sin pelota —desplazamiento, navegación de
        cortinas, puntos permitidos por marca— no aparece en ninguna columna. El campo es editable
        para escribir el nombre al armar la rotación.
      </p>
      ${scoutPlanColectivo(t.plan)}
    </section>`;
}

/* ---------------------------------------------------------------------
   BLOQUE 4 bis · la TABLA de marcas, en su propia hoja y APAISADA

   Va separada del panel colectivo por dos motivos:

   1. **Le cabe la columna que se perdía.** La tabla mide 62rem (≈992px) y
      en A4 vertical el área útil es ~190mm (≈718px): la última columna,
      "Restricción / alerta", quedaba FUERA del área de página y
      directamente no salía en el PDF. Apaisada hay ~277mm (≈1047px) y
      entra completa. Desde el 2026-09 todo el informe va en A3 apaisada.
   2. El DT lee el plan colectivo y su síntesis de un lado, y el detalle
      jugador por jugador del otro, con las dos hojas sobre la mesa.

   Tiene su PROPIO `data-bloque` (`marcas-tabla`) desde el 2026-10-02: el
   DT puede llevar la tabla sin el plan colectivo, o al revés.
   --------------------------------------------------------------------- */

function scoutBloqueMarcasTabla(inf) {
  const t = inf.jugadoresRival;
  if (!t || !t.filas.length) return '';
  const filas = scoutFilasMarcas(t);

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline"
      data-bloque="marcas-tabla">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">🛡 Marcas · jugador por jugador</h4>
      <p class="text-[11px] text-muted mb-2">
        ${escapeHtml(inf.claveRival || '')} · la directiva en mayúsculas la firma el cuerpo técnico;
        el detalle con el número sale de la planilla y no se toca a mano.
      </p>
      <div class="scout-nota-sugerencia rounded-lg p-3 mb-3">
        <p class="text-[11px] leading-snug">
          Cada marca sale de cruzar dos cosas: por dónde ataca más ese jugador y por dónde
          hace más daño. Tirar mucho no es lo mismo que lastimar, así que se le cierra la vía
          que le rinde y se le concede la que no. Es una <strong class="scout-sugerencia">SUGERENCIA</strong>
          calculada sobre la planilla: la marca que se juega la decide el
          <strong class="scout-cuerpo-tecnico">CUERPO TÉCNICO</strong>.
        </p>
      </div>
      <div class="scrollbox"><table class="tabla-marcas w-full text-left" style="min-width:62rem">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="px-2 pb-1" style="width:18%">Jugador rival</th>
          <th class="px-2 pb-1" style="width:22%" data-glosa="El arquetipo defensivo que conviene contra este jugador y qué atributos buscar. Qué jugador de tu plantel lo cumple lo decide el cuerpo técnico.">Perfil defensivo ideal</th>
          <th class="px-2 pb-1" style="width:30%" data-glosa="Qué hacer cuando ESTE jugador tiene la pelota: cobertura del bloqueo directo (under, drop, over, trap), mano hábil y distancia de contención.">Con pelota · cobertura</th>
          <th class="px-2 pb-1" style="width:30%" data-glosa="Qué hace su defensor cuando la pelota NO está en sus manos: posición de ayuda (stay home, help &amp; recover, sink &amp; fill) y responsabilidad en el cristal.">Sin pelota · ayudas y cristal</th>
        </tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
    </section>`;
}

/* ===================== BLOQUE 5 · TABLA DE JUGADORES ===================== */

function scoutBloqueJugadores(inf) {
  const t = inf.jugadoresRival;
  if (!t || !t.filas.length) return '';

  const th = t.columnas.map(c => `<th class="px-2 pb-1 text-center whitespace-nowrap">${escapeHtml(c.label)}</th>`).join('');
  const filas = t.filas.map(f => `
    <tr class="border-b border-hairline/40 last:border-0">
      <td class="px-2 py-1.5 whitespace-nowrap">
        <span class="text-xs text-white">${scoutNombreJugador(f, t.equipo, 'w-6 h-6')}</span>
        <span class="block text-[9px] dato-sec">${escapeHtml(f.rol.label)}</span>
      </td>
      ${t.columnas.map(c => {
        const cel = f.celdas[c.id];
        /* Mapa de calor por jerarquía de amenaza dentro del plantel:
           1° verde (máximo exponente), 2° naranja (precaución), 3° amarillo
           (foco complementario). El color dice "acá está el especialista",
           no "este número es bueno". */
        const col = !cel.destacado ? null
          : cel.puestoInterno === 1 ? '#22c55e'
            : cel.puestoInterno === 2 ? '#f97316' : '#facc15';
        /* La clase de puesto deja repintar el semáforo para el papel: los
           tonos de pantalla (verde #22c55e, naranja #f97316, amarillo
           #facc15) sobre blanco dan 2,3 · 2,9 · 1,4 de contraste y se leen
           lavados, sobre todo el amarillo. */
        const clasePuesto = cel.destacado ? ' top-' + cel.puestoInterno : '';
        const tam = c.destacada ? 'text-sm' : 'text-xs';
        return `<td class="px-2 py-1.5 text-center">
          <span class="font-mono ${tam}${clasePuesto} ${cel.destacado ? 'font-bold px-1 rounded' : 'text-ink'}"
            ${col ? `style="color:${col};background:${col}1a"` : ''}>${escapeHtml(cel.formateado)}</span>
          ${cel.sub ? `<span class="block text-[9px] font-mono dato-sec">${escapeHtml(cel.sub.clave)}: ${escapeHtml(cel.sub.formateado)}</span>` : ''}
        </td>`;
      }).join('')}
    </tr>`).join('');

  /* La fila del plantel se colorea contra la liga; la de la liga es la
     referencia y va siempre neutra. */
  const cierre = (prom, etiqueta, comparar) => `
    <tr class="border-t border-hairline">
      <td class="px-2 py-1.5 text-[10px] uppercase tracking-wide text-muted font-display whitespace-nowrap">${escapeHtml(etiqueta)}</td>
      ${t.columnas.map(c => {
        const cmp = comparar ? prom[c.id].comparacion : 'neutro';
        const col = cmp === 'mejor' ? '#22c55e' : cmp === 'peor' ? '#ef4444' : null;
        return `<td class="px-2 py-1.5 text-center font-mono text-[11px] ${col ? 'font-semibold' + scoutTono(col) : 'dato-sec'}"
          ${col ? `style="color:${col}"` : ''}>${escapeHtml(prom[c.id].formateado)}</td>`;
      }).join('')}
    </tr>`;

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="jugadores">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1 flex items-center gap-1.5">👥 Jugadores clave · ${scoutNombreConLogo(t.equipo, 18)}</h4>
      <p class="text-[11px] text-muted mb-3">
        Top ${SGADD_SCOUT.TOP_SEMAFORO} de cada métrica dentro de este plantel:
        <span class="tono-alto" style="color:#22c55e">1° amenaza principal</span> ·
        <span class="tono-medio" style="color:#f97316">2° precaución</span> ·
        <span class="tono-aviso" style="color:#facc15">3° foco complementario</span>.
        Las columnas de uso se ordenan por intentos absolutos, no por el porcentaje:
        un 60% de uso externo sobre 2 tiros no es un tirador.
      </p>
      <div class="scrollbox"><table class="w-full text-left">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="px-2 pb-1 text-left">Jugador</th>${th}
        </tr></thead>
        <tbody>
          ${filas}
          ${cierre(t.promedioEquipo, 'Prom. jugadores/equipo', true)}
          ${cierre(t.promedioLiga, 'Prom. jugadores/liga', false)}
        </tbody>
      </table></div>
    </section>`;
}

/* ===================== BLOQUE 6 · RESUMEN Y CLAVES ===================== */

/**
 * Escapa PRIMERO y convierte el marcador `**...**` DESPUÉS. El orden
 * importa: al revés, un nombre con `<` en la planilla saldría del texto y
 * entraría al DOM como markup.
 */
function scoutNegritas(texto) {
  return escapeHtml(texto || '').replace(/\*\*(.+?)\*\*/g, '<b class="text-white">$1</b>');
}

/* ===================== SOPORTE DE DECISIÓN (v313) ===================== */

/* El glifo y el color de cada tono: ▲ el rival es fuerte ahí (hay que
   respetarlo), ▼ es débil (se explota), ● en rango, ◆ informativo. Nunca
   solo color (punto 14). */
const SCOUT_GLIFO = {
  alto: { g: '▲', c: '#4ade80', t: 'tono-alto' },
  pos: { g: '▲', c: '#4ade80', t: 'tono-alto' },
  medio: { g: '●', c: '#fbbf24', t: 'tono-medio' },
  aviso: { g: '●', c: '#fbbf24', t: 'tono-medio' },
  bajo: { g: '▼', c: '#f87171', t: 'tono-bajo' },
  neg: { g: '▼', c: '#f87171', t: 'tono-bajo' },
  info: { g: '◆', c: '#7dd3fc', t: 'tono-neutro' },
};
function scoutMarcaTono(tono) {
  const m = SCOUT_GLIFO[tono] || SCOUT_GLIFO.info;
  return `<span class="${m.t}" style="color:${m.c}" aria-hidden="true">${m.g}</span>`;
}

/** La página del tiempo muerto: las tres cosas, nada más. */
function scoutBloqueTresCosas(inf) {
  const t = inf.tresCosas || [];
  if (!t.length) return '';
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="tres-cosas">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-2">⏱ Tiempo muerto · las 3 cosas</h4>
      <ol class="grid grid-cols-1 md:grid-cols-3 gap-2">
        ${t.map((c, i) => `<li class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display">${i + 1} · ${scoutMarcaTono(c.tono)} ${escapeHtml(c.titulo)}</p>
          <p class="text-[12px] text-ink leading-snug mt-1">${escapeHtml(c.texto)}</p>
        </li>`).join('')}
      </ol>
      <p class="text-[10px] text-muted mt-2">Lectura del dato, no una orden: el cuerpo técnico decide.</p>
    </section>`;
}

function scoutFmtQuiebre(c, v) {
  return (/%$/.test(c.id) ? (v * 100).toFixed(1).replace('.', ',') + '%' : v.toFixed(2).replace('.', ','));
}

/** El nombre del rival tal cual lo conoce el paquete del play-by-play. */
function scoutNombreRival(inf) {
  const esLocal = !!(inf.local && inf.local.clave === inf.claveRival);
  const r = esLocal ? inf.local : inf.visitante;
  return r ? r.nombre : '';
}

/** El diagnóstico clínico del rival: dependencias, fugas, zonas frías, filosofía y su versión perdedora. */
function scoutBloqueDiagnostico(inf) {
  const idx = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) ? scoutBase() : null;
  const eR = idx ? idx.get(inf.claveRival) : null;
  const C = (typeof SGADD_CONCLUSIONES !== 'undefined') ? SGADD_CONCLUSIONES : null;
  let concl = null;
  try { concl = C && idx && eR ? C.equipo(idx, eR) : null; } catch (e) { concl = null; }

  const jc = inf.jugadoresRival;
  /* TOP 3 CON NOMBRE (punto 151): los que más plays concentran, en el
     formato [Nombre] · X Plays · Y% USG (primero PLAYS, después USG%). */
  const deps = jc && jc.filas ? jc.filas
    .filter(f => f.perfil && (f.perfil.concentracion || 0) > 0)
    .sort((a, b) => (b.perfil.concentracion || 0) - (a.perfil.concentracion || 0)).slice(0, 3) : [];
  const lecturaPl = (f) => `${f.perfil.plays !== null && f.perfil.plays !== undefined && isFinite(f.perfil.plays) ? f.perfil.plays.toFixed(1).replace('.', ',') : '—'} Plays · ${scoutPctFino(f.perfil.usg)} USG`;
  const dependencias = deps.length
    ? deps.map((f) => `<li>${scoutMarcaTono(SGADD_SCOUT.senales(f.perfil).ejeDelAtaque ? 'alto' : 'info')} <strong>${escapeHtml(f.nombre)}</strong> · ${lecturaPl(f)} · ${Math.round(100 * f.perfil.concentracion)}% de los plays del equipo (${escapeHtml(f.rol.label)}).</li>`).join('')
      + '<li class="text-muted">Si se frena esa vía, el ataque necesita otra opción clara.</li>'
    : '<li>◆ Ningún jugador concentra los plays por encima del corte de su liga: el ataque está repartido.</li>';

  const fuga = concl ? concl.alertas.slice(0, 3).map(a =>
    `<li>${scoutMarcaTono('bajo')} <strong>${escapeHtml(a.titulo)}</strong> ${escapeHtml(a.valor)} · ${escapeHtml(a.sub)}. ${escapeHtml(a.texto)}</li>`).join('') : '';
  const fuerte = concl ? concl.fortalezas.slice(0, 2).map(a =>
    `<li>${scoutMarcaTono('alto')} <strong>${escapeHtml(a.titulo)}</strong> ${escapeHtml(a.valor)} · ${escapeHtml(a.sub)}.</li>`).join('') : '';

  const q = inf.quiebreRival;
  let quiebre;
  if (q && q.ok && q.principal) {
    const c = q.principal;
    const otras = (q.otras || []).map(o => `${escapeHtml(o.label)} (${o.perdidosMalo} de ${o.nMalo})`).join(' · ');
    quiebre = `<p class="text-[12px] text-ink leading-snug">${scoutMarcaTono('medio')} <strong>${escapeHtml(SGADD_SCOUT.textoQuiebre(q))}</strong></p>
      <p class="text-[11px] text-muted mt-1">En sus victorias promedia ${escapeHtml(c.label)} ${scoutFmtQuiebre(c, c.mediaGanados)}; en sus derrotas, ${scoutFmtQuiebre(c, c.mediaPerdidos)}. ${escapeHtml(c.accion)}</p>
      ${otras ? `<p class="text-[10px] text-muted mt-1">También separa: ${otras}.</p>` : ''}
      <p class="text-[10px] text-muted mt-1">${q.ganados} ganados · ${q.perdidos} perdidos${q.chica ? ' · ⚠ muestra chica, leerlo con cuidado' : ''}. Que pierda cuando cae no prueba que se lo pueda forzar.</p>`;
  } else {
    quiebre = `<p class="text-[11px] text-muted">${scoutMarcaTono('info')} ${escapeHtml((q && q.motivo) || 'Sin datos para ver qué separa sus victorias de sus derrotas.')}</p>`;
  }

  const filo = (C && concl && concl.filosofia && C.filosofiaHtml) ? C.filosofiaHtml(concl.filosofia, false) : '';
  const pbp = (typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa() && SGADD_PBP.espacioRival)
    ? SGADD_PBP.espacioRival(scoutNombreRival(inf), 'frias') : '';

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="diagnostico">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">🩺 Diagnóstico del rival y su versión perdedora</h4>
      <p class="text-[10px] text-muted mb-2">▲ fuerte (hay que respetarlo) · ▼ débil (se explota) · ● en rango · ◆ informativo.</p>
      ${filo}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
        <div class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Dependencias de uso</p>
          <ul class="text-[11px] space-y-1">${dependencias}</ul>
        </div>
        <div class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Fugas estructurales y fortalezas</p>
          <ul class="text-[11px] space-y-1">${fuga || '<li>◆ Sin variables bajo el corte de su liga.</li>'}${fuerte}</ul>
        </div>
        <div class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Su versión perdedora</p>
          ${quiebre}
        </div>
        <div class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Zonas frías</p>
          ${pbp || '<p class="text-[11px] text-muted">◆ El mapa de tiro necesita la capa de laboratorio; sin ella se lee solo el box score.</p>'}
        </div>
      </div>
    </section>`;
}

/** El nombre de NUESTRO equipo en el cruce (el otro lado del rival). */
function scoutNombreNuestro(inf) {
  const esLocal = !!(inf.local && inf.local.clave === inf.claveRival);
  const n = esLocal ? inf.visitante : inf.local;
  return n ? n.nombre : '';
}

/** Porcentaje de una razón 0-1, con coma. */
function scoutPctFino(v) {
  return (v === null || v === undefined || !isFinite(v)) ? '—' : (v * 100).toFixed(1).replace('.', ',') + '%';
}

/** Los duelos de los 4 Factores y los volúmenes que sostienen cada umbral. */
function scoutBloqueDuelos(inf) {
  const d = inf.duelos;
  const vr = inf.volumenesRival, vn = inf.volumenesNuestro;
  const hayVol = (vr && vr.items.length) || (vn && vn.items.length);
  if ((!d || !d.ok) && !hayVol) return '';
  const rival = scoutNombreRival(inf), nuestro = scoutNombreNuestro(inf);
  /* BENTO (punto 150): por factor, dos barras de diferencial (ataque propio
     menos la defensa que enfrenta, en puntos porcentuales) y un balance en
     puntos del margen. Verde = el ataque supera a esa defensa; rojo = no.
     El número va escrito siempre: la barra ayuda, no reemplaza. */
  const ppDif = (o) => ((o.propio - o.contra) * 100);
  const maxDif = d && d.ok ? Math.max(1, ...d.filas.map(f => Math.max(Math.abs(ppDif(f.nuestro)), Math.abs(ppDif(f.rival))))) : 1;
  const maxBal = d && d.ok ? Math.max(0.5, ...d.filas.map(f => Math.abs(f.balance))) : 1;
  const barraD = (v, max, ok) => `<div class="dbar" aria-hidden="true"><div class="dbar-r ${ok ? 'dbar-pos' : 'dbar-neg'}" style="width:${Math.min(50, 50 * Math.abs(v) / max).toFixed(1)}%"></div></div>`;
  const signoPp = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',') + ' pp';
  const lado = (titulo, o, nota) => `<div class="min-w-0" data-duelo-lado="1">
          <p class="text-[10px] text-muted leading-tight">${titulo}</p>
          <p class="text-[11px] font-mono mt-0.5">${scoutPctFino(o.propio)} <span class="text-muted">vs</span> ${scoutPctFino(o.contra)} <b>${signoPp(ppDif(o))}</b></p>
          <p class="text-[10px] mt-0.5"><span class="${o.ok ? 'tono-alto' : 'tono-bajo'}" style="color:${o.ok ? '#4ade80' : '#f87171'}">${o.ok ? '✓ a favor' : '✗ en contra'}</span>${nota ? ' <span class="text-muted">· menos es mejor</span>' : ''}</p>
          ${barraD(ppDif(o), maxDif, o.ok)}
        </div>`;
  const tabla = d && d.ok ? `
      <p class="text-[10px] text-muted mb-2">★ el factor que más mueve el margen · ▲ el ataque supera a esa defensa, ▼ no · ◀ inclina el factor a favor de ${escapeHtml(nuestro)}, ▶ a favor de ${escapeHtml(rival)}. Las barras miden la diferencia en puntos porcentuales.</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3" data-duelos-bento="1">${d.filas.slice().sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).map(f => `
        <div class="rend-card rounded-lg border border-hairline p-3" data-duelo="${escapeHtml(f.id)}">
          <div class="flex items-center justify-between gap-2 mb-2">
            <p class="text-xs text-white font-display uppercase tracking-wide">${escapeHtml(f.label)}${f.estrella ? ' <span class="text-accent" title="El factor que más mueve el margen">★</span>' : ''}</p>
            <span class="bento-chip ${f.balance >= 0 ? 'tono-alto' : 'tono-bajo'}" style="color:${f.balance >= 0 ? '#4ade80' : '#f87171'}">${f.balance >= 0 ? '◀' : '▶'} ${Math.abs(f.balance).toFixed(1).replace('.', ',')} pts</span>
          </div>
          <div class="grid grid-cols-2 gap-3">
            ${lado('Nuestro ataque vs su defensa', f.nuestro, f.nota)}
            ${lado('Su ataque vs nuestra defensa', f.rival, f.nota)}
          </div>
          <div class="mt-2"><p class="text-[10px] text-muted">Balance del factor</p>
            <div class="dbar" aria-hidden="true"><div class="dbar-r ${f.balance >= 0 ? 'dbar-pos' : 'dbar-neg'}" style="width:${Math.min(50, 50 * Math.abs(f.balance) / maxBal).toFixed(1)}%"></div></div></div>
        </div>`).join('')}</div>`
    : `<p class="text-[11px] text-muted">◆ ${escapeHtml((d && d.motivo) || 'Sin muestra para cruzar los duelos.')}</p>`;
  /* Volúmenes como mini-tarjetas: barra de progreso hasta la meta (la marca
     blanca), brecha escrita y estado en palabras. La meta está al 2/3 del
     ancho para que se vea cuánto se pasa o cuánto falta. */
  const lista = (v) => !v || !v.items.length
    ? '<p class="text-[11px] text-muted">◆ Sin datos para calcular volúmenes.</p>'
    : `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${v.items.map((i) => {
      const brecha = i.actual - i.umbral;
      const pctBarra = Math.min(100, 66.7 * (i.umbral ? i.actual / i.umbral : 0));
      const estado = i.ok ? (i.dir === 'max' ? 'Dentro del tope' : 'En zona positiva') : (i.dir === 'max' ? 'Pasa el tope' : 'Bache crítico');
      return `<div class="rounded-lg border border-hairline p-2" data-volumen="${escapeHtml(i.id)}" title="${escapeHtml(i.texto)}">
          <div class="flex items-center justify-between gap-1">
            <p class="text-[11px] text-white font-semibold">${escapeHtml(i.label)}</p>
            <span class="bento-chip ${i.ok ? 'tono-alto' : 'tono-bajo'}" style="color:${i.ok ? '#4ade80' : '#f87171'}">${i.ok ? '✓' : '✗'} ${estado}</span>
          </div>
          <p class="text-[10px] font-mono mt-1">hoy <b>${i.actual.toFixed(1).replace('.', ',')}</b> · ${i.dir === 'max' ? 'tope' : 'meta'} <b>${i.umbral.toFixed(1).replace('.', ',')}</b> · ${brecha >= 0 ? '+' : '−'}${Math.abs(brecha).toFixed(1).replace('.', ',')}</p>
          <div class="vbar mt-1" aria-hidden="true"><div class="vbar-r ${i.ok ? 'vbar-ok' : 'vbar-mal'}" style="width:${pctBarra.toFixed(1)}%"></div><div class="vbar-meta" style="left:66.7%"></div></div>
        </div>`;
    }).join('')}</div>`;
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="duelos">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">⚔ Duelos cruzados y volúmenes de umbral</h4>
      ${tabla}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
        <div class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Volumen de ${escapeHtml(rival)} · para sostener su zona positiva</p>
          ${lista(vr)}
        </div>
        <div class="rend-card rounded-lg border border-hairline p-3">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-1">Nuestro volumen · para sostener la nuestra</p>
          ${lista(vn)}
        </div>
      </div>
      <p class="text-[10px] text-muted mt-2">Meta = mediana de la liga con la eficiencia propia de cada equipo (la marca blanca de la barra); el tope de pérdidas es donde su %TOV pasa al peor cuarto. Pasá el mouse para ver la cuenta. Lectura del dato: decide el cuerpo técnico.</p>
    </section>`;
}

/** Qué se dice cuando una casilla del FODA queda sin ítems: una lectura, no un «sin datos». */
const SIN_ITEM_FODA = {
  F: 'Ninguna métrica operativa del rival se separa de la liga: su ventaja no está en un rasgo sino en el volumen.',
  O: 'Ningún factor de nuestro ataque supera su defensa: la ventaja hay que construirla.',
  D: 'No tiene una grieta clara contra la liga: hay que provocarla desde el plan.',
  A: 'Ningún factor de su ataque supera nuestra defensa.',
};

/** Las métricas operativas más altas del rival contra su liga (percentil), con el formato de la card. */
function scoutFortalezasAltas(idx, e) {
  if (!idx || !e || typeof idx.leer !== 'function') return [];
  return ['RTNG OFF', 'RTNG DEF', 'eFG%', 'PePP%', 'RO%', 'RD%', 'RTL%', 'T1%', 'AST-PP', 'eFG Opp%', 'PP Opp%', 'RO Opp%', 'RTL Opp%']
    .map((k) => {
      const r = idx.leer(e.clave, k);
      if (!r || typeof r.percentil !== 'number' || !isFinite(r.percentil)) return null;
      return { titulo: r.label, valor: r.formateado, sub: 'percentil ' + Math.round(r.percentil) + ' · liga ' + r.tipoFormateado, percentil: r.percentil };
    }).filter(Boolean).sort((a, b) => b.percentil - a.percentil).slice(0, 3);
}

/** El FODA del partido: box score acá, y el play-by-play suma sus líneas después de pintar. */
function scoutBloqueFoda(inf) {
  const idx = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) ? scoutBase() : null;
  const eR = idx ? idx.get(inf.claveRival) : null;
  const C = (typeof SGADD_CONCLUSIONES !== 'undefined') ? SGADD_CONCLUSIONES : null;
  let concl = null;
  try { concl = C && idx && eR ? C.equipo(idx, eR) : null; } catch (e) { concl = null; }
  const f = SGADD_SCOUT.foda({
    fortalezasRival: concl ? concl.fortalezas : [],
    fortalezasAltas: scoutFortalezasAltas(idx, eR),
    debilidadesRival: concl ? concl.alertas : [],
    duelos: inf.duelos, quiebre: inf.quiebreRival, amenaza: inf.amenazaRival,
  });
  const pbpActiva = typeof SGADD_PBP !== 'undefined' && SGADD_PBP.activa() && SGADD_PBP.espacioRival;
  if (!f.hay && !pbpActiva) return '';
  const cuad = (k, titulo, sub, glifo) => `
        <div class="rend-card rounded-lg border border-hairline p-3" data-foda="${k}">
          <p class="text-[10px] uppercase tracking-wider text-muted font-display mb-0.5"><strong class="text-accent">${k}</strong> · ${titulo}</p>
          <p class="text-[10px] text-muted mb-1">${sub}</p>
          <ul class="text-[11px] space-y-1" data-foda-lista="${k}">${f[k].length ? f[k].map(i => `<li>${scoutMarcaTono(glifo)} ${escapeHtml(i.texto)}</li>`).join('')
            : `<li class="text-muted">◆ ${SIN_ITEM_FODA[k]}</li>`}</ul>
          <ul class="text-[11px] space-y-1 mt-1" data-foda-pbp="${k}"></ul>
        </div>`;
  const slot = pbpActiva ? SGADD_PBP.espacioRival(scoutNombreRival(inf), 'foda') : '';
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="foda">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">🧭 FODA del partido</h4>
      <p class="text-[10px] text-muted mb-2">Lo del rival visto desde nuestro banco: ▲ fuerte (hay que respetarlo) · ▼ débil (se explota) · ◆ nuestro foco. Fortalezas desde el percentil 70 y debilidades bajo el 35 de su liga.</p>
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        ${cuad('F', 'Fortalezas operativas', 'A neutralizar', 'alto')}
        ${cuad('O', 'Oportunidades de explotación', 'Nuestro foco', 'info')}
        ${cuad('D', 'Debilidades estructurales', 'Su mayor grieta', 'bajo')}
        ${cuad('A', 'Amenazas de partido', 'Riesgo oculto', 'alto')}
      </div>
      ${slot}
    </section>`;
}

/** El rendimiento por cuarto del rival y el nuestro. Solo con la capa de laboratorio. */
function scoutBloqueCuartos(inf) {
  if (typeof SGADD_PBP === 'undefined' || !SGADD_PBP.activa() || !SGADD_PBP.espacioCuartos) return '';
  const rival = scoutNombreRival(inf), nuestro = scoutNombreNuestro(inf);
  if (!rival) return '';
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="pbp-cuartos">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1 flex items-center gap-1.5">⏲ Rendimiento por cuarto · ${scoutNombreConLogo(rival, 18)}</h4>
      ${SGADD_PBP.espacioCuartos(rival, nuestro && nuestro !== rival ? nuestro : null)}
    </section>`;
}

/* La lectura del momento del RIVAL, solo si el cruce tiene equipo propio: sin
   «nosotros» no hay a quién compararlo y el resumen es del scouteado. Se mira
   el rival que no es del club (el que se scoutea); si el DT dio vuelta el
   objetivo y scoutea al propio, no se agrega nada. */
function scoutLecturaRivalBloque(inf) {
  if (typeof equiposFormaLiga !== 'function' || typeof SGADD_FORMA === 'undefined') return '';
  if (!inf.claveRival || !inf.claveNuestro) return '';
  if (!SGADD.esEquipoPropio(inf.claveNuestro) || SGADD.esEquipoPropio(inf.claveRival)) return '';
  const nombre = scoutNombreRival(inf);
  return `<div data-scout-lectura-rival="${escapeAttr(inf.claveRival)}" data-scout-nombre="${escapeAttr(nombre)}">${scoutLecturaRivalInterior(inf.claveRival, nombre)}</div>`;
}

function scoutBloqueResumen(inf) {
  if (!inf.resumen) return '';
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="resumen">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-2">🧠 Resumen de criterio estratégico</h4>
      <p class="text-[12px] text-ink leading-relaxed">${scoutNegritas(inf.resumen)}</p>
      ${scoutLecturaRivalBloque(inf)}
    </section>`;
}

function scoutBloqueClaves(inf) {
  const bullets = inf.claves.map(c => `
    <li class="flex gap-2 items-start">
      <span class="shrink-0 text-sm leading-tight">${c.icono}</span>
      <p class="text-[11px] leading-snug">
        <span class="text-white font-semibold">${escapeHtml(c.titulo)}:</span>
        <span class="text-ink">${escapeHtml(c.texto)}</span>
      </p>
    </li>`).join('');

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="claves">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-2">🎯 Claves estratégicas y anticipación</h4>
      ${bullets ? `<ul class="space-y-2">${bullets}</ul>`
        : `<p class="text-[11px] text-muted">Ninguna métrica del rival dispara una clave específica: el plan es sostener la estructura defensiva propia.</p>`}
    </section>`;
}

/* ============ BLOQUE 6 bis · RESTO DEL PLANTEL ============ */

/** La vía de gol líder en una línea: «Doble 1,2/2,8 x PJ · 42,9% · 0,86 PPT».
    El par es el PROMEDIO POR PARTIDO, con el formato de la columna, igual
    que el tab Tiro. */
function scoutViaLider(v) {
  if (!v) return '<span class="dato-sec">Sin lanzamientos registrados</span>';
  const par = SGADD.formatear(v.claveConv, v.convertidos) + '/' + SGADD.formatear(v.claveInt, v.intentos);
  return `<span class="text-ink" title="Vía de gol de mayor volumen, por su peso en los plays del jugador · convertidos/intentos por partido">🎯 ${escapeHtml(v.label)}</span>
    <span class="dato-sec">${escapeHtml(par)} x PJ ·
    ${escapeHtml(SGADD.formatear(v.clavePct, v.pct))} · ${escapeHtml(SGADD.formatear(v.clavePpt, v.ppt))} PPT</span>`;
}

/**
 * La nota del pie: «3 jugadores promedian menos de 5 min: A, B y C.»
 * SOLO NOMBRES, a pedido del club: sin estadísticas, etiquetas ni badges.
 * La lista se arma con `enumerar` del motor, la misma que usa el resumen
 * ejecutivo, para que «A, B y C» no salga «A y B y C».
 */
function scoutNotaPocosMinutos(lista) {
  if (!lista || !lista.length) return '';
  const n = lista.length;
  const nombres = SGADD_SCOUT.enumerar(lista.map(x => escapeHtml(x.nombre)));
  return `<p class="scout-resto-nota text-[11px] text-muted mt-2">
    ${n} ${n === 1 ? 'jugador promedia' : 'jugadores promedian'} menos de
    ${SGADD_SCOUT.MIN_MINUTOS_TABLA_RESTO} min: <span class="text-ink">${nombres}</span>.</p>`;
}

function scoutBloqueResto(inf) {
  const t = inf.restoRival;
  if (!t || (!t.filas.length && !(t.pocosMinutos || []).length)) return '';

  /* TABLA COMPACTA Y NO TARJETAS. Con doce suplentes, las tarjetas
     llenaban media hoja A3 para decir de cada uno lo mismo que entra en
     dos renglones. La columna del JUGADOR lleva exactamente nombre,
     muestra y vía de gol líder, y la del PERFIL las etiquetas del
     motor compartido, TODAS —la función en cancha incluida—: en tabla la
     etiqueta ya no se repite en otra línea. */
  const dato = (clave, v, sufijo) => v === null || v === undefined ? null
    : escapeHtml(SGADD.formatear(clave, v)) + ' ' + sufijo;
  const filas = t.filas.map(f => {
    const muestra = [
      f.pj !== null ? f.pj + ' PJ' : null,
      dato('MIN', f.min, 'MIN'), dato('PLAYS', f.plays, 'PLAYS'),
      dato('USG%', f.usg, 'USG'), dato('PTS', f.pts, 'PTS'),
    ].filter(Boolean).join(' · ');
    /* NI ALERTAS NI BADGE DE EFICIENCIA (pedidos del club, 2026-09-12):
       la fila está para leer el arma principal de un vistazo. */
    /* UN SOLO FLUJO que envuelve solo cuando no entra. Medido en la A3
       apaisada: con nombre, muestra, vía y chips en renglones separados
       cada fila medía 65px y la tabla quedaba MÁS alta que las tarjetas
       (513px contra 407 para seis suplentes). La columna del jugador tiene
       ~800px y todo eso ocupa ~700: en un renglón entra. */
    return `
      <tr class="scout-resto border-b border-hairline/40 last:border-0">
        <td class="px-2 py-1 align-top text-left">
          <div class="flex flex-wrap items-center gap-x-4 gap-y-0.5 leading-snug">
            <span class="text-xs text-white font-semibold">${scoutNombreJugador(f, t.equipo, 'w-5 h-5')}</span>
            <span class="text-[10px] font-mono dato-sec">${muestra}</span>
            <span class="text-[10px] font-mono">${scoutViaLider(f.via)}</span>
          </div>
        </td>
        <td class="px-2 py-1 align-top text-left">${scoutChipsEtiquetas(f.etiquetas, true)}</td>
      </tr>`;
  }).join('');

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="resto">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1 flex items-center gap-1.5">🧩 Resto del plantel · ${scoutNombreConLogo(t.equipo, 18)}</h4>
      <p class="text-[11px] text-muted mb-3">
        Los que no entran al análisis de arriba: su muestra, su arma principal
        —la vía de gol de mayor volumen, en <b class="text-ink">promedio por
        partido</b>— y sus etiquetas.
      </p>
      ${t.filas.length ? `<div class="scrollbox"><table class="w-full text-left">
        <thead><tr class="text-[10px] uppercase tracking-wider text-muted">
          <th class="px-2 pb-1 text-left" style="width:55%">Jugador · muestra · vía de gol líder</th>
          <th class="px-2 pb-1 text-left">Perfil · ADN, perfiles técnicos y función en cancha</th>
        </tr></thead>
        <tbody>${filas}</tbody>
      </table></div>` : ''}
      ${scoutNotaPocosMinutos(t.pocosMinutos)}
    </section>`;
}

/* ===================== BLOQUE 7 · FICHAS INDIVIDUALES ===================== */

/**
 * EL BLOQUE QUE SEPARA PLATA DE ORO.
 *
 * Va como card de venta y no como un hueco: el punto del gate es que el
 * cliente SEPA que el módulo existe y cómo pedirlo (punto 19). Y lleva
 * `.no-imprimir` porque no es contenido del informe — un PDF con el
 * cartel de upgrade adentro no se le muestra a nadie.
 */
function scoutFichasBloqueadas() {
  const v = (typeof SGADD_AUTH !== 'undefined' && SGADD_AUTH.puedoVerBloque)
    ? SGADD_AUTH.puedoVerBloque('scouting.fichas') : null;
  const plan = (v && v.plan && SGADD_AUTH.nombrePlan) ? SGADD_AUTH.nombrePlan(v.plan) : 'Oro';
  return `
    <section id="scoutFichasBloqueadas" class="card rounded-xl p-5 border border-hairline text-center no-imprimir">
      <div class="text-2xl mb-1" aria-hidden="true">🔒</div>
      <h4 class="font-display uppercase tracking-wide text-xs text-ink mb-2">
        📋 Ficha de análisis por jugador · Plan ${escapeHtml(plan)}</h4>
      <p class="text-[11px] text-muted max-w-lg mx-auto mb-4">
        El informe que estás viendo prepara al EQUIPO. La ficha individual baja a cada rival:
        rol funcional, fortalezas, puntos de fuga y la decisión táctica de uno por uno,
        con su defensor sugerido. Tu plan actual no la incluye.
      </p>
      ${(typeof SGADD_UI !== 'undefined' && SGADD_UI.pedirPlan) ? SGADD_UI.pedirPlan(plan) : ''}
    </section>`;
}

function scoutBloqueFichas(inf) {
  const t = inf.jugadoresRival;
  if (!t || !t.filas.length) return '';
  /* El gate ANTES de armar nada: no se pinta media ficha y se tapa. */
  if (!scoutPuedeBloque('scouting.fichas')) return scoutFichasBloqueadas();

  const lista = (items, color) => items.map(x =>
    `<li class="flex gap-1.5 items-start"><span class="shrink-0${scoutTono(color)}" style="color:${color}">•</span><span>${escapeHtml(x)}</span></li>`).join('');

  /* Los mismos modificadores de la tabla de marcas, en el eje que les
     toca. Se leen del motor, no se rearman: dos renderizadores que
     escriban el mismo texto terminan diciendo cosas distintas. */
  const modsFicha = (f, eje) => (f.marca.modificadores || [])
    .filter(m => m.eje === eje)
    .map(m => `<p class="scout-modificador text-[10px] leading-snug mt-0.5">
        <span class="text-accent font-semibold">${escapeHtml(m.icono + ' ' + m.titulo)}</span>
        <span class="text-muted">${escapeHtml(m.detalle)}</span></p>`).join('');

  const fichas = t.filas.map(f => {
    const p = f.perfil;
    return `
      <article class="scout-ficha bg-surface2/40 rounded-lg p-3">
        <p class="font-display text-sm text-white leading-tight">${scoutNombreJugador(f, t.equipo, 'w-9 h-9')}</p>
        <p class="text-[10px] uppercase tracking-wider text-accent font-display">${escapeHtml(f.rol.label)}</p>
        ${scoutEstadoJugador(p)}
        ${scoutBadgesADN(p)}
        <p class="text-[11px] font-mono text-ink mt-1 mb-2">
          MIN ${escapeHtml(SGADD.formatear('MIN', p.min))} ·
          PLAYS ${escapeHtml(SGADD.formatear('PLAYS', p.plays))} ·
          PTS ${escapeHtml(SGADD.formatear('PTS', p.pts))} <span class="dato-sec">(PPP ${escapeHtml(SGADD.formatear('PPP', p.ppp))})</span> ·
          eFG% ${escapeHtml(SGADD.formatear('eFG%', p.efg))}
        </p>
        <p class="text-[10px] uppercase tracking-wider text-green-400 font-display">Fortalezas · dónde nos daña</p>
        <ul class="text-[11px] text-ink leading-snug space-y-0.5 mt-0.5 mb-2">${lista(f.fortalezas, '#22c55e')}</ul>
        <p class="text-[10px] uppercase tracking-wider text-red-400 font-display">Puntos de fuga · dónde lo atacamos</p>
        <ul class="text-[11px] text-ink leading-snug space-y-0.5 mt-0.5 mb-2">${lista(f.fugas, '#ef4444')}</ul>
        <div class="border-t border-hairline/50 pt-2 space-y-1.5">
          <div>
            <p class="text-[10px] uppercase tracking-wider dato-sec font-display">Con pelota</p>
            <p class="text-[11px] text-accent font-semibold uppercase tracking-wide">${escapeHtml(f.marca.consigna.titulo)}</p>
            <p class="text-[10px] text-muted leading-snug">${escapeHtml(f.marca.consigna.detalle)}</p>
            ${modsFicha(f, 'conPelota')}
          </div>
          <div>
            <p class="text-[10px] uppercase tracking-wider dato-sec font-display">Sin pelota</p>
            <p class="text-[11px] text-white font-semibold uppercase tracking-wide">${escapeHtml(f.marca.restriccion.titulo)}</p>
            <p class="text-[10px] text-muted leading-snug">${escapeHtml(f.marca.restriccion.detalle)}</p>
            ${modsFicha(f, 'sinPelota')}
          </div>
          <p class="text-[10px]"><span class="dato-sec">Defensor sugerido:</span>
            <span class="text-ink">${escapeHtml(f.marca.defensor)}</span>
            ${f.marca.perfilCatalogo ? `<span class="dato-sec"> · ${escapeHtml(f.marca.perfilCatalogo)}${f.marca.familiaDefensor ? ' · ' + escapeHtml(f.marca.familiaDefensor) : ''}</span>` : ''}</p>
          ${f.marca.tarea ? `<p class="text-[10px] text-muted leading-snug">${escapeHtml(f.marca.tarea.tarea)}</p>` : ''}
        </div>
      </article>`;
  }).join('');

  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="fichas">
      <h4 class="font-display uppercase tracking-wide text-xs text-accent mb-1">📋 Ficha de análisis por jugador</h4>
      <p class="text-[11px] text-muted mb-3">
        Rol funcional, fortalezas, fisuras y plan de acción de cada rival. Cada punto cruza la métrica
        con su consecuencia en cancha.
      </p>
      <div class="scout-fichas-grid grid grid-cols-1 lg:grid-cols-2 gap-3">${fichas}</div>
    </section>`;
}

/* ===================== ARMADO ===================== */

/* =====================================================================
   «A QUIÉN TE ENFRENTÁS» (punto 199) · la lectura antes del informe

   El encabezado ya dice récord y localía; acá va qué significan. El nivel es
   el mismo de la pestaña Resumen (`SGADD_NIVEL` sobre la base del informe) y
   la forma es la del punto 185: no hay un segundo cálculo de nada.
   ===================================================================== */
let SCOUT_NIVEL_CTX = null;

function scoutRivalAyuda(conProb, provisorio, conBajas) {
  if (typeof SGADD_FORMA === 'undefined' || !SGADD_FORMA.botonAyudaHtml) return '';
  const A = SGADD_NIVEL.AYUDA;
  const items = [A.nivel, A.tablaNivel, A.tuvo, A.forma, A.mejores];
  if (conBajas) items.push(A.bajas);
  if (conProb) items.push(A.neutral);
  if (provisorio) items.push(A.provisorio);
  return SGADD_FORMA.botonAyudaHtml('A quién te enfrentás', items);
}

/* La probabilidad de este cruce: la MISMA cuenta que «Próximos» del Resumen. */
const SCOUT_ONOFF_PEDIDOS = new Set();
function scoutRivalProb(base, nuestro, rival, nuestroLocal) {
  if (typeof SGADD_RESUMENUI === 'undefined' || !SGADD_RESUMENUI.proyectar) return null;
  const post = typeof SGADD_APP !== 'undefined' && SGADD_APP.enPostemporada && SGADD_APP.enPostemporada();
  const p = SGADD_RESUMENUI.proyectar(base, nuestro, [{ rivalClave: rival, esLocal: nuestroLocal }], post);
  /* El On/Off de quien trae bajas cambia el número: se pide una vez y se
     reescribe la card cuando llega. */
  if (!p.falta && typeof simuladorPedirOnOff === 'function') {
    [nuestro, rival].forEach((k) => {
      const e = base.get(k);
      if (!e || !p.opts.bajasDe(k).length) return;
      const ficha = (typeof simuladorClaveOnOff === 'function') ? simuladorClaveOnOff(e.nombre) : e.nombre;
      if (SCOUT_ONOFF_PEDIDOS.has(ficha)) return;
      SCOUT_ONOFF_PEDIDOS.add(ficha);
      const pedido = simuladorPedirOnOff(e.nombre);
      if (pedido && pedido.then) pedido.then(() => scoutFormaRefrescar(), () => {});
    });
  }
  const f = p.sim.filas[0];
  return { partido: f && f.ok ? f.p : null, conBajas: p.conBajas, cuentaRival: p.opts.bajasDe(rival).length > 0 };
}

/* Las bajas del rival, de la misma fuente que la probabilidad (buzón,
   suspendidos y dados de baja) y los minutos de sus propias filas. La nota
   del buzón es privada: de acá salen solo nombre, minutos y partidos.

   En una eliminación el cliente recibe la temporada sin el plantel ajeno: se
   toma el de la regular, que ya está cargada (la del reemplazo). Sin ninguno
   de los dos se avisa; callarlo se leería como que no falta nadie. */
function scoutRivalBajas(base, clave) {
  const plantelEn = (idx) => {
    const e = idx && idx.get(clave);
    const filas = (e && idx.liga.jugadoresPorEquipo.get(e.clave)) || [];
    return filas.filter(j => !/TIPO/i.test(String(j['NOMBRES'] || '')));
  };
  let fuente = base;
  if (!plantelEn(fuente).length) {
    try { fuente = SGADD_APP.idxRegular ? SGADD_APP.idxRegular() : null; } catch (e) { fuente = null; }
  }
  const filas = plantelEn(fuente);
  if (!filas.length) return { lista: [], sinPlantel: true };
  if (typeof simuladorBajasDe !== 'function' || typeof SGADD_RESUMEN === 'undefined') return { lista: [] };
  const bajas = simuladorBajasDe(fuente, clave);
  if (!bajas.length) return { lista: [] };
  const corto = SGADD_RESUMEN.apellidos(filas.map(j => j['NOMBRES']));
  const e = fuente.get(clave);
  const pjEquipo = SGADD.num(e.pj) || SGADD.num(e.promedios && e.promedios['PJ'])
    || Math.max.apply(null, filas.map(j => SGADD.num(j['PJ']) || 0));
  return { lista: bajas.map((b) => {
    const j = filas.filter(f => f['NOMBRES'] === b.nombre)[0];
    return { nombre: corto.get(b.nombre) || b.nombre, min: j ? SGADD.num(j['MIN']) : null,
      pj: j ? SGADD.num(j['PJ']) : null, pjEquipo: pjEquipo };
  }) };
}

/** El cuerpo de la card; se reescribe cuando termina de calcularse la forma. */
function scoutRivalInterior() {
  const ctx = SCOUT_NIVEL_CTX;
  if (!ctx) return '';
  const N = SGADD_NIVEL, base = ctx.base;
  const titulo = (ayudaHtml, chipProv) => `
      <div class="flex items-center justify-between gap-2">
        <h4 class="font-display uppercase tracking-wide text-xs text-accent flex items-center gap-1.5 flex-wrap">A quién te enfrentás · ${scoutNombreConLogo(ctx.rival.nombre, 18)}${chipProv || ''}</h4>
        ${ayudaHtml || ''}
      </div>`;
  const solo = (texto) => titulo('') + `<p class="text-[12px] text-muted mt-2">${escapeHtml(texto)}</p>`;
  const datos = N.de(base);
  if (!datos) return solo('Todavía no se puede comparar niveles: hacen falta al menos ' + N.U.MIN_EQUIPOS + ' equipos con partidos cargados.');
  const niv = datos.niv, r = ctx.rival.clave, n = ctx.nuestro.clave;
  if (!niv.valor.has(r) || !niv.valor.has(n)) {
    const afuera = !niv.valor.has(r) ? ctx.rival : ctx.nuestro;
    const otraZona = typeof SCOUT_EXT !== 'undefined' && SCOUT_EXT.datos && SCOUT_EXT.datos[afuera.clave];
    return solo(afuera.nombre + (otraZona ? ' juega en otra zona: no hay un nivel que se pueda comparar con el de esta liga.'
      : ' todavía no tiene partidos cargados: no hay nivel para comparar.'));
  }
  const conProb = scoutPuedeBloque('equipos.resumen-escenario');
  const provisorio = niv.pj.get(r) < N.U.MIN_PARTIDOS;
  const forma = scoutFormaDe(r);
  const sem = (forma.estado === 'ok' && forma.res && forma.res.semaforo) ? forma.res.semaforo : null;
  const pts = sem ? Math.round(forma.res.ventana.forma) : null;
  const post = typeof SGADD_APP !== 'undefined' && SGADD_APP.enPostemporada && SGADD_APP.enPostemporada();
  const tabla = post ? null : N.tabla(base);
  const fila = tabla ? tabla.filter(x => x.clave === r)[0] : null;
  const puesto = niv.puesto.get(r);
  /* La comparación, sobre los mismos equipos de un lado y del otro. */
  const comunes = fila ? tabla.map(x => x.clave).filter(k => niv.valor.has(k)) : [];
  const porNivel = niv.orden.filter(k => comunes.indexOf(k) !== -1);
  const concl = N.conclusionRival(fila
    ? { provisorio: provisorio, tabla: comunes.indexOf(r) + 1, nivel: porNivel.indexOf(r) + 1, de: comunes.length, forma: sem }
    : { provisorio: provisorio, tabla: null, nivel: puesto, de: niv.n, forma: sem });

  const dato = (rotulo, valor, extra) => `<div class="nv-dato"${extra || ''}><span>${rotulo}</span><b>${valor}</b></div>`;
  /* «Sin dato» siempre con su porqué. */
  const sinDato = (rotulo, porque) => `<div class="nv-dato"><span>${rotulo}</span><b>Sin dato</b><span>${porque}</span></div>`;
  const sos = datos.sos;
  const tuvoHtml = !sos ? sinDato('Calendario que tuvo', 'faltan partidos de la liga')
    : !sos.valor.has(r) ? sinDato('Calendario que tuvo', 'pocos con estadísticas')
      : dato('Calendario que tuvo', sos.parejo ? 'Parejo' : escapeHtml(N.extremo(sos.puesto.get(r), sos.n).suelto));
  let formaHtml;
  if (sem) {
    formaHtml = sem.id === 'estable' ? dato('Forma', '= En lo esperado')
      : dato('Forma', `<span class="${sem.id === 'alza' ? 'nv-alza' : 'nv-baja'}">${sem.id === 'alza' ? '▲ +' : '▼ −'}${Math.abs(pts)}</span>`);
  } else if (forma.estado === 'calculando') {
    formaHtml = dato('Forma', 'calculando…', ' data-forma-vacia');
  } else {
    formaHtml = sinDato('Forma', forma.estado === 'otra-zona' ? 'es de otra zona'
      : forma.estado === 'sin-proyeccion' ? 'sin partidos en la temporada'
        : forma.estado === 'ok' ? 'pocos partidos proyectados' : 'no se pudo calcular');
  }

  const url = (f) => scoutLogo(f.nombre);
  const escalera = N.escaleraHtml(Array.from(niv.valor.values()), [
    { v: niv.valor.get(n), nombre: ctx.nuestro.nombre, url: url(ctx.nuestro), clase: 'yo' },
    { v: niv.valor.get(r), nombre: ctx.rival.nombre, url: url(ctx.rival), clase: 'el' },
  ], 'Menor nivel', 'Mayor nivel', 'Nivel: ' + ctx.rival.nombre + ' es ' + puesto + '.º y ' + ctx.nuestro.nombre + ' ' + niv.puesto.get(n) + '.º, de ' + niv.n + ' equipos');

  const proj = conProb ? scoutRivalProb(base, n, r, ctx.nuestroLocal) : null;
  const prob = conProb ? { neutral: SGADD_4F.probabilidadLocal(niv.valor.get(n) - niv.valor.get(r), datos.modelo.sigma),
    partido: proj ? proj.partido : null, conBajas: !!(proj && proj.conBajas) } : null;
  const pasos = N.paraPrepararlo({
    nombres: { rival: ctx.rival.nombre, nuestro: ctx.nuestro.nombre, propio: ctx.propio },
    nivelRival: niv.valor.get(r), nivelNuestro: niv.valor.get(n), nuestroLocal: ctx.nuestroLocal, prob: prob,
    su: ctx.nuestroLocal ? ctx.rival.visitante : ctx.rival.local,
    otro: ctx.nuestroLocal ? ctx.rival.local : ctx.rival.visitante,
    mejores: N.contraMejores(datos.juegos, niv, r) });

  /* Estable ya está dicho arriba («En lo esperado»): sin pie. */
  const pie = sem && sem.id !== 'estable' ? `<p class="text-[11px] text-muted mt-2">Forma: ${Math.abs(pts) + (Math.abs(pts) === 1 ? ' punto' : ' puntos') + ' por partido por ' + (pts > 0 ? 'encima' : 'debajo') + ' de lo esperado'} en los últimos ${forma.res.ventana.n}. Es cómo llega; no cambia el pronóstico.</p>` : '';

  const delRival = scoutRivalBajas(base, r);
  const falta = N.lineaBajas(delRival.lista);
  /* Si el número de al lado se calculó sin ellas, se dice en la misma línea. */
  const sinContar = (falta && conProb && !(proj && proj.cuentaRival)) ? ' La probabilidad de ganar no las cuenta.' : '';
  const bajasHtml = falta ? `<p class="nv-bajas" data-scout-bajas><b>${falta.fuerte}</b> ${escapeHtml(falta.resto + sinContar)}</p>`
    : delRival.sinPlantel ? '<p class="nv-bajas nv-bajas-sin">No se pueden ver sus bajas: su plantel no está en esta vista.</p>' : '';

  return titulo(scoutRivalAyuda(!!prob, provisorio, !!falta), provisorio ? ' <span class="bento-chip">Provisorio</span>' : '') + `
      <p class="nv-concl nv-concl-g"><b>${escapeHtml(concl.posicion)}</b>${concl.aviso ? ' ' + escapeHtml(concl.aviso) : ''}${concl.forma ? ' ' + escapeHtml(concl.forma) : ''}</p>
      <div class="nv-cuatro">
        ${fila ? dato('Tabla', fila.puesto + '.º de ' + tabla.length) : post ? dato('Tabla', 'Eliminación')
    : sinDato('Tabla', tabla ? 'todavía no figura' : 'no se pudo armar')}
        ${dato('Nivel', puesto + '.º de ' + niv.n)}
        ${tuvoHtml}
        ${formaHtml}
      </div>
      ${bajasHtml}
      ${escalera}
      <h5 class="nv-h">Para prepararlo</h5>
      <ul class="nv-prep">${pasos.map(p => `<li><b>${escapeHtml(p.fuerte)}</b>${p.resto ? (p.pegado ? '' : ' ') + escapeHtml(p.resto) : ''}</li>`).join('')}</ul>
      ${pie}`;
}

function scoutBloqueRival(inf) {
  SCOUT_NIVEL_CTX = null;
  if (typeof SGADD_NIVEL === 'undefined' || scoutCortesia() || !inf.claveRival || !inf.claveNuestro) return '';
  const ficha = (k) => (inf.local && inf.local.clave === k) ? inf.local : inf.visitante;
  /* El rival es el que no es del club, aunque el objetivo del informe esté
     puesto en el propio; si ninguno es del club, el objetivo. */
  const alReves = SGADD.esEquipoPropio(inf.claveRival) && !SGADD.esEquipoPropio(inf.claveNuestro);
  const rival = ficha(alReves ? inf.claveNuestro : inf.claveRival);
  const nuestro = ficha(alReves ? inf.claveRival : inf.claveNuestro);
  if (!rival || !nuestro) return '';
  let base = null;
  try { base = scoutBase(); } catch (e) { base = null; }
  if (!base) return '';
  SCOUT_NIVEL_CTX = { base: base, rival: rival, nuestro: nuestro, nuestroLocal: !!(inf.local && inf.local.clave === nuestro.clave),
    propio: SGADD.esEquipoPropio(nuestro.clave) && !SGADD.esEquipoPropio(rival.clave) };
  return `
    <section class="scout-card card rounded-xl p-4 sm:p-5 border border-hairline" data-bloque="rival">
      <div data-scout-nivel>${scoutRivalInterior()}</div>
    </section>`;
}

function scoutInforme(idx) {
  if (!SCOUT_UI.local || !SCOUT_UI.visitante) {
    return `<div class="card rounded-xl p-8 border border-hairline text-center text-muted text-sm mt-4">
      Elegí los dos equipos del cruce para generar el informe.</div>`;
  }
  /* LA TABLA DE POSICIONES, con los partidos sin estadísticas del tramo:
     la cabecera muestra el mismo PJ que Clasificación (punto 82). */
  const opcInf = SCOUT_UI.claveRival ? { claveRival: SCOUT_UI.claveRival } : {};
  if (typeof clasifFilasVigentes === 'function') opcInf.filas = clasifFilasVigentes(idx);
  const inf = SGADD_SCOUT.informePrePartido(idx, SCOUT_UI.local, SCOUT_UI.visitante, opcInf);
  if (!inf.ok) return '<div class="mt-4">' + SGADD_UI.aviso('No se pudo armar el informe', inf.motivo, 'error') + '</div>';

  /* Selector del equipo scouteado: por defecto el motor elige el rival (el
     que no es del club), pero preparar un partido ajeno es un caso real. */
  const eR = idx.get(inf.claveRival), eN = idx.get(inf.claveNuestro);
  const toggle = `
    <div class="flex flex-wrap items-center gap-2 no-imprimir">
      <span class="text-[10px] uppercase tracking-wider text-muted font-display">Scouting sobre</span>
      ${[eR, eN].map(e => `<button type="button" onclick="scoutCambiarObjetivo('${SGADD_UI.escJs(e.clave)}')"
        class="px-3 py-1 text-[11px] rounded border transition-colors ${e.clave === inf.claveRival
          ? 'bg-accent text-black border-accent font-semibold' : 'border-hairline text-muted hover:text-ink'}"
        >${escapeHtml(e.nombre)}</button>`).join('')}
      <button type="button" onclick="scoutAbrirExport()"
        class="ml-auto px-3 py-1 text-[11px] rounded border border-hairline text-muted hover:text-accent hover:border-accent transition-colors">
        🖨 Exportar PDF
      </button>
    </div>`;

  /* ORDEN · el mismo en pantalla, en el modal y en el papel:

        1. Reporte de scouting (encabezado y récord)
        2. Métricas avanzadas y ranking en la liga
        3. Splits local/visitante, forma y tendencia reciente
        4. Resumen de criterio estratégico
        5. Plan defensivo · marca asignada (plan colectivo)
        6. Jugadores clave
        7. Resto del plantel
        8. Claves estratégicas y anticipación
        9. Marcas · jugador por jugador
       10. Ficha de análisis por jugador
       11. Quintetos, cierre y clutch del rival (laboratorio)
       12. Mapa de tiro del rival (laboratorio)

     FLUJO CONTINUO (2026-10-02). Ninguna card abre hoja por clase: van una
     debajo de la otra y una card pasa a la hoja siguiente solo si no entra
     ENTERA en lo que queda. La que no entra en ninguna hoja (la tabla de
     marcas, las fichas) se parte entre filas. Las reglas están en el
     `index.html`, bloque «FLUJO CONTINUO». */
  return `
    <div id="scoutInforme" class="space-y-4 mt-4">
      ${toggle}
      ${scoutBloqueEncabezado(inf)}
      ${scoutBloqueRival(inf)}
      ${scoutBloqueTresCosas(inf)}
      ${scoutBloqueDiagnostico(inf)}
      ${scoutBloqueDuelos(inf)}
      ${scoutBloqueFoda(inf)}
      ${scoutBloqueMatriz(inf)}
      ${scoutBloqueCiclo(inf)}
      ${scoutBloqueResumen(inf)}
      ${scoutBloqueMarcas(inf)}
      ${scoutBloqueJugadores(inf)}
      ${scoutBloqueResto(inf)}
      ${scoutBloqueClaves(inf)}
      ${scoutBloqueMarcasTabla(inf)}
      ${scoutBloqueFichas(inf)}
      ${scoutBloquePbp(inf)}
      ${scoutBloqueCuartos(inf)}
      <footer class="informe-pie solo-imprimir">${SGADD_UI.pieInforme()}</footer>
      ${scoutModalExport()}
    </div>`;
}
