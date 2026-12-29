/* =====================================================================
   SGADD · SECCIÓN FIXTURE (punto 68)

   Contesta las dos preguntas que el DT hace el lunes y que ninguna otra
   sección podía contestar, porque todas miran hacia atrás:

     1. ¿qué me queda este mes?
     2. ¿contra quién juego, cómo le fue y qué tiene después?

   ---------------------------------------------------------------------
   DE DÓNDE SALEN LOS DATOS · dos fuentes que NO se pisan

     CALENDARIO   `torneos/<id>.json` · lo que se va a jugar
     ÍNDICE       el libro de MotorStats · lo que se jugó

   El calendario es lo único que existe ANTES del primer partido, y el
   índice lo único que tiene el marcador DESPUÉS. Se cruzan por
   FECHA + los dos equipos, la misma clave que el resto del proyecto
   (`idPartido`, punto 3 quater) pero sin depender del texto `PARTIDO`,
   que el calendario no tiene.

   **EL MARCADOR SALE SIEMPRE DEL ÍNDICE, NUNCA DEL CALENDARIO.** El
   calendario es una declaración de intención publicada semanas antes: si
   un partido se reprograma o se define por secretaría, lo que vale es lo
   que MotorStats escribió. Un resultado del calendario contradiciendo a la
   tabla de posiciones es exactamente el bug que este proyecto no comete.

   Y AL REVÉS: un partido que el índice tiene y el calendario no se
   muestra igual (`soloJugados`). El calendario de LAB 2026-27 es parcial
   —el sitio publicó dos semanas— así que descartar lo jugado por no estar
   declarado dejaría la sección mintiendo apenas empiece el torneo.

   Motor puro arriba (testeable desde Node), UI abajo.
   ===================================================================== */
const SGADD_FIXTURE = (function () {
  'use strict';

  const esc = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.esc)
    ? SGADD_UI.esc(v) : String(v == null ? '' : v).replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* EL NORMALIZADOR ES EL DEL NÚCLEO, también desde Node.
     Con un respaldo propio (`trim().toUpperCase()`) los tests probarían un
     módulo con OTRA vara: `"C. MARCHIGIANO - MM"` y `"C MARCHIGIANO"` —el
     nombre del libro y la clave del índice— dejarían de cruzar y la
     sección saldría vacía sin que ningún test lo viera. */
  const CORE = (typeof SGADD !== 'undefined') ? SGADD
    : (typeof require !== 'undefined' ? require('./sgadd-core.js') : null);
  const clave = (v) => (CORE && CORE.claveEquipo)
    ? CORE.claveEquipo(v) : String(v == null ? '' : v).trim().toUpperCase();

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

  /* =====================================================================
     MOTOR · puro
     ===================================================================== */

  /**
   * Una fecha del calendario a `AAAA-MM-DD`.
   *
   * Se acepta ISO y `d/m/aaaa`, que es lo que escribe la planilla de La
   * Plata. **Se trabaja con el TEXTO y no con `Date`**: un `new Date('2026-10-15')`
   * es medianoche UTC, o sea el 14 a las 21 en Argentina, y el partido
   * aparecería un día antes en la agenda del DT.
   */
  function fechaISO(v) {
    /* Un `Date` ya armado se lee en hora LOCAL: sus campos son los del día
       que se cargó, y pasarlo por `toISOString` lo correría a UTC. */
    if (v instanceof Date) {
      if (isNaN(v.getTime())) return null;
      return v.getFullYear() + '-' + ('0' + (v.getMonth() + 1)).slice(-2) + '-' + ('0' + v.getDate()).slice(-2);
    }
    const t = String(v == null ? '' : v).trim();
    if (!t) return null;
    /* EL FORMATO DE GViz, que el punto 3 ya lista y acá faltaba:
       «Date(2025,10,5)» es el 5 de NOVIEMBRE —el mes viene 0-indexado—.
       Sin esta rama, con GViz de respaldo (y en la demo, que sale de un
       snapshot de GViz) el Fixture perdía TODOS los partidos jugados: la
       fecha no se leía y el partido se descartaba sin aviso. */
    let m = t.match(/^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/);
    if (m) return m[1] + '-' + ('0' + (+m[2] + 1)).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return null;
  }

  /** `AAAA-MM-DD` → «domingo 18 de octubre». Sin `Date`, por lo de arriba. */
  function fechaLarga(iso, conDia) {
    const p = String(iso || '').split('-');
    if (p.length !== 3) return '';
    const d = Number(p[2]), mes = MESES[Number(p[1]) - 1] || '';
    const texto = d + ' de ' + mes;
    if (!conDia) return texto;
    /* El día de la semana sí necesita aritmética, y ahí `Date` en UTC es
       seguro: no se lo compara con nada ni se lo muestra como fecha. */
    const dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, d));
    return DIAS[dt.getUTCDay()] + ' ' + texto;
  }

  /** `AAAA-MM` → «octubre 2026». */
  function mesLargo(am) {
    const p = String(am || '').split('-');
    if (p.length < 2) return '';
    return (MESES[Number(p[1]) - 1] || '') + ' ' + p[0];
  }

  function mesDe(iso) { return String(iso || '').slice(0, 7); }

  /** Suma meses a `AAAA-MM`, sin `Date`: la aritmética es de calendario. */
  function mesMas(am, n) {
    const p = String(am || '').split('-');
    let a = Number(p[0]), m = Number(p[1]) - 1 + Number(n);
    a += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return a + '-' + ('0' + (m + 1)).slice(-2);
  }

  /** La clave de un cruce: fecha + los dos equipos, sin importar el orden. */
  function claveCruce(iso, a, b) {
    return String(iso || '') + '|' + [clave(a), clave(b)].sort().join('|');
  }

  /**
   * El calendario declarado del torneo, acotado a una zona.
   *
   * Sin `zona` van todos: un torneo de zona única no tiene por qué
   * declararla en cada partido.
   */
  function normalizarCalendario(doc, zona) {
    const cal = (doc && doc.calendario) || {};
    const lista = Array.isArray(cal.partidos) ? cal.partidos : [];
    const out = [];
    lista.forEach((p) => {
      if (zona && p.zona && p.zona !== zona) return;
      const f = fechaISO(p.fecha);
      if (!f || !p.local || !p.visitante) return;
      out.push({
        fecha: f, hora: p.hora || null, zona: p.zona || null,
        local: p.local, visitante: p.visitante,
        localClave: clave(p.local), visitanteClave: clave(p.visitante),
        declarado: true, jugado: false, ptsLocal: null, ptsVisitante: null,
      });
    });
    return out.sort(ordenar);
  }

  /**
   * El mapa `nombre de la fuente` -> `nombre del libro`, desde el archivo
   * del torneo.
   *
   * La fuente escribe `ATENAS` y el libro `ATENAS 'B' - MM`; la fuente
   * `CEYE` y el libro `C E Y E`. Sin esto el partido en vivo y el jugado
   * NO cruzan y la seccion muestra el mismo cruce dos veces.
   *
   * Los alias se declaran en `torneos/<id>.json` (los resuelve el conector
   * del servidor al dar de alta el torneo) y NO se adivinan aca: un equipo
   * atribuido al que no es contamina el calendario de dos clubes.
   */
  function mapaAlias(doc, zona) {
    const out = {};
    const zs = (doc && doc.zonas) || {};
    Object.keys(zs).forEach((z) => {
      if (zona && z !== zona) return;
      (zs[z].equipos || []).forEach((e) => {
        if (!e || !e.nombre) return;
        out[clave(e.nombre)] = e.nombre;
        (e.alias || []).forEach((al) => { out[clave(al)] = e.nombre; });
      });
    });
    return out;
  }

  /**
   * Los partidos que devuelve la fuente EN VIVO, a la forma de la seccion.
   *
   * Trae lo que el calendario declarado no tiene: el ESTADO del partido,
   * la hora actualizada y por donde se TRANSMITE. El marcador tambien
   * viene, pero se usa solo como respaldo: manda el libro (ver `unir`).
   */
  function normalizarFuente(partidos, alias, zona) {
    const mapa = alias || {};
    const nombre = (n) => mapa[clave(n)] || n;
    const filas = (partidos || []).map((p) => {
      const l = nombre(p.local), v = nombre(p.visitante);
      return {
        fecha: fechaISO(p.fecha), hora: p.hora || null, zona: p.zona || zona || null,
        local: l, visitante: v,
        localClave: clave(l), visitanteClave: clave(v),
        declarado: true, envivo: true,
        estado: p.estado || null, estadoTexto: p.estadoTexto || '',
        transmision: Array.isArray(p.transmision) ? p.transmision : [],
        /* El marcador de la fuente viaja aparte: `unir` deja que el libro
           lo pise, y si el libro no tiene el partido se usa este. */
        jugado: p.ptsLocal != null && p.ptsVisitante != null,
        ptsLocal: p.ptsLocal == null ? null : p.ptsLocal,
        ptsVisitante: p.ptsVisitante == null ? null : p.ptsVisitante,
        /* De qué página del sitio salió: la de fixture no trae hora ni
           estado, así que pierde contra la programación del mismo cruce. */
        estructural: !!p.estructural,
        /* La RONDA tal cual la rotula la fuente («Fecha 21», «Torneo
           Apertura - Cuartos de Final») y su INSTANCIA leída por palabra
           clave. Es lo que divide el calendario en fases sin adivinar por
           la fecha. Y la cancha, si la fuente la publica. */
        ronda: p.ronda || null,
        instancia: (p.instancia && p.instancia.id) ? p.instancia : null,
        sede: p.sede || null,
      };
    }).filter(p => p.fecha).sort(ordenar);
    return dedupFuente(filas);
  }

  /**
   * EL MISMO CRUCE ESCRITO DISTINTO POR DOS PÁGINAS DEL MISMO SITIO.
   *
   * El servidor ya deduplica lo que lee, pero lo hace con el texto CRUDO, y
   * las páginas de apdeb abrevian cada club a su manera:
   *
   *     resultados   «Bco Provincia»    «Deportivo LP»
   *     fixture      «BANCO PROVINCIA»  «DEPORTIVO»
   *
   * `claveEquipo` normaliza mayúsculas y espacios, no abreviaturas, así que
   * allá pasan como dos cruces distintos. Lo que los homogeniza es el mapeo
   * al nombre del libro (`mapaAlias`), y eso recién ocurre acá — así que la
   * deduplicación tiene que ir DESPUÉS del mapeo, no antes.
   *
   * Medido en la U23 el 2026-09-25, al sumar la tercera página: 32 cruces
   * duplicados, 4 de ellos del equipo propio. Y el modo de fallar era el
   * peor: el mismo partido dos veces en el mes, una con resultado y otra
   * «a jugarse», sin ningún síntoma de que fuera el mismo.
   */
  function dedupFuente(filas) {
    const pos = {};
    const out = [];
    (filas || []).forEach((p) => {
      const k = claveCruce(p.fecha, p.localClave, p.visitanteClave);
      if (pos[k] === undefined) { pos[k] = out.length; out.push(p); return; }
      /* GANA LA VERSIÓN MÁS INFORMATIVA, en este orden: la que trae
         MARCADOR, y entre las que no, la que NO es del fixture estructural
         —esa página no publica hora ni estado—. Es el mismo criterio que
         aplica el servidor entre páginas, un nivel más abajo. */
      const antes = out[pos[k]];
      if (p.jugado && !antes.jugado) out[pos[k]] = p;
      else if (!p.jugado && antes.jugado) return;
      else if (antes.estructural && !p.estructural) out[pos[k]] = p;
    });
    return sinEstructuralesCubiertos(out);
  }

  /* EL FIXTURE ESTRUCTURAL QUE LA FUENTE EN VIVO YA CUBRE · la misma regla
     del servidor (`server/rutas/fixture.js`), DESPUÉS del alias. Allá se
     compara con el texto crudo y la nota de la ABB escribe «Leandro Alem» y
     «Oimpo» donde Volcala dice «Leandro N. Alem» y «Olimpo»: recién acá,
     con los nombres del libro, se ve que son el mismo cruce.

     Una fila estructural (día PLANIFICADO, sin hora) se va si el mismo par
     tiene una fila de la fuente en vivo a 14 días o menos: medido en Bahía
     Blanca, la Jornada 10 de la ABB dice 22/10 y se jugó el 27/10. */
  const VENTANA_ESTRUCTURAL_DIAS = 14;
  function sinEstructuralesCubiertos(filas) {
    const reales = {};
    const par = p => [p.localClave, p.visitanteClave].sort().join('|');
    (filas || []).forEach((p) => {
      if (p.estructural || !p.fecha) return;
      (reales[par(p)] = reales[par(p)] || []).push(Date.parse(p.fecha + 'T00:00:00Z'));
    });
    const ventana = VENTANA_ESTRUCTURAL_DIAS * 86400000;
    return (filas || []).filter((p) => {
      if (!p.estructural || !p.fecha) return true;
      const t = Date.parse(p.fecha + 'T00:00:00Z');
      return !(reales[par(p)] || []).some(x => Math.abs(x - t) <= ventana);
    });
  }

  /* =====================================================================
     LA ESTRUCTURA DEL TORNEO · sus fases, de la fuente

     Cada partido de una fuente en vivo viene con su INSTANCIA (fase
     regular, octavos, cuartos…). Acá se agrupan para mostrar el torneo
     entero de un vistazo: qué fase va, cuándo, cuánto se jugó y cuánto
     falta. Las fases que la liga ANUNCIÓ y todavía no tienen cruces (la
     nota de la ABB publica los días de los playoffs) entran con sus días y
     «cruces a definir»: no se inventa quién juega.

     Sin instancias (una fuente que no rotula sus rondas, o el calendario
     declarado del archivo) devuelve una lista vacía y el bloque no se
     dibuja: no hay nada que dividir sin inventar.
     ===================================================================== */
  function estructuraTorneo(partidos, anunciada, hoy) {
    const grupos = {};
    (partidos || []).forEach((p) => {
      const i = p.instancia;
      if (!i || !i.id || !p.fecha) return;
      const k = i.id + '|' + (i.etapa || '');
      const g = grupos[k] = grupos[k] || { id: i.id, etapa: i.etapa || null,
        label: i.label + (i.etapa ? ' · ' + i.etapa : ''), orden: i.orden || 10,
        desde: p.fecha, hasta: p.fecha, jugados: 0, porJugar: 0, anunciada: false, mejorDe: null };
      if (p.fecha < g.desde) g.desde = p.fecha;
      if (p.fecha > g.hasta) g.hasta = p.fecha;
      if (p.jugado) g.jugados++; else g.porJugar++;
    });
    const lista = Object.keys(grupos).map(k => grupos[k]);
    if (!lista.length) return [];
    (anunciada || []).forEach((e) => {
      if (!e || !e.instancia || !(e.fechas || []).length) return;
      const fs = e.fechas.slice().sort();
      /* CUBIERTA si una fase con la misma instancia ya tiene partidos en
         esos días: es la misma, y la fuente en vivo la describe mejor. */
      const cubre = lista.find(g => g.id === e.instancia && !(g.hasta < fs[0] || g.desde > fs[fs.length - 1]));
      if (cubre) { if (!cubre.mejorDe && e.mejorDe) cubre.mejorDe = e.mejorDe; return; }
      lista.push({ id: e.instancia, etapa: null, label: e.label || e.instancia, orden: e.orden || 10,
        desde: fs[0], hasta: fs[fs.length - 1], jugados: 0, porJugar: 0, anunciada: true,
        dias: fs, mejorDe: e.mejorDe || null });
    });
    const h = hoy || '';
    lista.forEach((g) => {
      g.estado = (g.hasta < h && !g.porJugar) ? 'jugada'
        : (g.desde <= h && (g.hasta >= h || g.porJugar)) ? 'en-curso' : 'por-jugar';
      if (g.anunciada) g.estado = g.hasta < h ? 'jugada' : (g.desde <= h ? 'en-curso' : 'por-jugar');
    });
    return lista.sort((a2, b2) => a2.desde.localeCompare(b2.desde) || a2.orden - b2.orden);
  }

  /* CRONOLÓGICO DE VERDAD: fecha, HORA y después el nombre para desempatar.
     Sin la hora, dos partidos del mismo día quedaban en orden alfabético, y
     el bloque del mes —que se apila al revés (punto 71)— mostraba primero
     el de las 19 y después el de las 21:30. El nombre queda como último
     criterio porque es estable: sin él, dos partidos con la misma fecha y
     hora podrían intercambiarse entre repintados. */
  function ordenar(a, b) {
    return String(a.fecha).localeCompare(String(b.fecha))
      || String(a.hora || '').localeCompare(String(b.hora || ''))
      || String(a.localClave).localeCompare(String(b.localClave));
  }

  /**
   * Los partidos JUGADOS, derivados del índice.
   *
   * Se recorren los equipos y se toma cada partido **desde el lado LOCAL**,
   * así cada cruce entra una sola vez sin tener que deduplicar después. Un
   * libro sin la columna `CONDICION` no produce nada, que es degradar y no
   * inventar de qué lado jugó cada uno.
   */
  function jugadosDelIndice(idx) {
    const out = [];
    if (!idx || typeof idx.lista !== 'function') return out;
    idx.lista().forEach((e) => {
      (e.partidos || []).forEach((p) => {
        if (String(p.CONDICION || '').toUpperCase() !== 'LOCAL') return;
        const f = fechaISO(p.FECHA);
        const rival = rivalDelTexto(p.PARTIDO, e.clave);
        if (!f || !rival) return;
        out.push({
          fecha: f, hora: null, zona: null,
          local: e.nombre || e.clave, visitante: rival,
          localClave: clave(e.clave), visitanteClave: clave(rival),
          declarado: false, jugado: true,
          ptsLocal: num(p.PTS), ptsVisitante: num(p.PTSopp),
        });
      });
    });
    return out.sort(ordenar);
  }

  function num(v) { const n = Number(v); return isFinite(n) ? n : null; }

  /** El otro lado de `"A vs B"`. Devuelve `null` si no se puede saber cuál es. */
  function rivalDelTexto(texto, propio) {
    const partes = String(texto || '').split(/\s+vs\.?\s+/i);
    if (partes.length !== 2) return null;
    const c = clave(propio);
    const a = clave(partes[0]), b = clave(partes[1]);
    if (a === c) return partes[1].trim();
    if (b === c) return partes[0].trim();
    return null;
  }

  /**
   * Calendario + índice, con el ÍNDICE MANDANDO sobre el marcador.
   *
   * Un cruce declarado que ya se jugó conserva su hora y su zona —que el
   * índice no tiene— y toma el resultado. Uno que el índice tiene y el
   * calendario no, entra igual: el calendario puede ser parcial.
   */
  function unir(calendario, jugados) {
    /* EL MAPA GUARDA LA POSICIÓN, no el objeto.

       La primera versión guardaba la fila del calendario y después buscaba
       su `indexOf` en la lista de COPIAS: siempre daba -1, así que el
       marcador se escribía en `out[-1]` —o sea en ninguna parte— y el
       partido jugado seguía saliendo como «a jugarse». Lo cazó el test, no
       la pantalla: sin datos reales de un torneo empezado, no se veía. */
    const posicion = {};
    const out = (calendario || []).map((p, i) => {
      posicion[claveCruce(p.fecha, p.localClave, p.visitanteClave)] = i;
      return Object.assign({}, p);
    });
    /* EL MISMO CRUCE CON LA FECHA CORRIDA · la segunda pasada.

       Medido en la U23 de Reconquista el 2026-09-25: apdeb declara
       ESTRELLA vs RECONQUISTA el domingo 6 y el libro lo tiene el sábado 5,
       con el mismo 45-80. Son el MISMO partido —se reprogramó, o uno de los
       dos cargó mal el día— y el cruce por fecha exacta lo mostraba DOS
       VECES, con el marcador repetido.

       Se busca el cruce declarado de los mismos dos equipos dentro de unos
       días. La ventana es CHICA a propósito: en una liga de ida y vuelta los
       dos cruces del mismo par están a semanas, así que no hay con qué
       confundirse; con una ventana grande se fusionarían la ida y la vuelta,
       que es exactamente el error que no se puede cometer. */
    const VENTANA_DIAS = 3;
    const porPar = {};
    out.forEach((p, i) => {
      const par = [p.localClave, p.visitanteClave].sort().join('|');
      (porPar[par] = porPar[par] || []).push(i);
    });
    /* ¿Los dos traen el mismo resultado? Se compara respetando de qué lado
       jugó cada uno: una fuente puede escribir el cruce al revés. */
    const mismoMarcador = (a2, b2) => {
      if (a2.ptsLocal == null || b2.ptsLocal == null) return false;
      if (a2.localClave === b2.localClave) {
        return a2.ptsLocal === b2.ptsLocal && a2.ptsVisitante === b2.ptsVisitante;
      }
      return a2.ptsLocal === b2.ptsVisitante && a2.ptsVisitante === b2.ptsLocal;
    };
    const cerca = (a2, b2) => {
      const d = Math.abs(Date.parse(a2 + 'T00:00:00Z') - Date.parse(b2 + 'T00:00:00Z'));
      return isFinite(d) && d <= VENTANA_DIAS * 86400000;
    };

    (jugados || []).forEach((j) => {
      const k = claveCruce(j.fecha, j.localClave, j.visitanteClave);
      let i = posicion[k];
      if (i === undefined) {
        /* Sin match exacto, el mismo par de equipos a pocos días y TODAVÍA
           SIN JUGAR: es el partido declarado que ya se disputó. */
        const par = [j.localClave, j.visitanteClave].sort().join('|');
        /* EL CANDIDATO PUEDE VENIR YA JUGADO DESDE LA FUENTE. apdeb publica
           sus propios resultados, así que el mismo partido llega con
           marcador por los dos lados y con un día de diferencia. Se fusiona
           solo si el marcador COINCIDE: si difiere, son dos partidos
           distintos —o hay una discrepancia entre la web y la planilla— y
           en ninguno de los dos casos corresponde taparla. */
        const candidatos = (porPar[par] || []).filter((x) => {
          const c2 = out[x];
          if (!c2 || !c2.fecha || !cerca(c2.fecha, j.fecha)) return false;
          if (!c2.jugado) return true;
          return mismoMarcador(c2, j);
        });
        /* CON DOS CANDIDATOS NO SE ELIGE: fusionar el equivocado movería un
           partido de fecha y dejaría al otro sin resultado. */
        if (candidatos.length === 1) i = candidatos[0];
      }
      if (i === undefined) {
        posicion[k] = out.length;
        const par = [j.localClave, j.visitanteClave].sort().join('|');
        (porPar[par] = porPar[par] || []).push(out.length);
        out.push(Object.assign({}, j));
        return;
      }
      /* El declarado conserva hora y zona; el marcador y de qué lado jugó
         cada uno los pone el índice, que es la fuente del resultado. */
      out[i] = Object.assign({}, out[i], {
        jugado: true, ptsLocal: j.ptsLocal, ptsVisitante: j.ptsVisitante,
        local: j.local, visitante: j.visitante,
        localClave: j.localClave, visitanteClave: j.visitanteClave,
        /* LA FECHA DEL LIBRO MANDA cuando difieren: es la del partido que se
           jugó de verdad, y es la que el club audita en su planilla. Se
           anota la declarada para poder decir que se movió. */
        fecha: j.fecha,
        fechaDeclarada: (out[i].fecha && out[i].fecha !== j.fecha) ? out[i].fecha : null,
      });
    });
    return out.sort(ordenar);
  }

  /** Los partidos de un equipo, con su rival y su condición ya resueltos. */
  function delEquipo(partidos, equipo) {
    const c = clave(equipo);
    if (!c) return [];
    return (partidos || []).filter(p => p.localClave === c || p.visitanteClave === c)
      .map((p) => {
        const local = p.localClave === c;
        return Object.assign({}, p, {
          esLocal: local,
          rival: local ? p.visitante : p.local,
          rivalClave: local ? p.visitanteClave : p.localClave,
          ptsPropios: local ? p.ptsLocal : p.ptsVisitante,
          ptsRival: local ? p.ptsVisitante : p.ptsLocal,
        });
      });
  }

  /** ¿Ganó, perdió, o todavía no se jugó? */
  function resultado(p) {
    if (!p || !p.jugado || p.ptsPropios == null || p.ptsRival == null) return null;
    if (p.ptsPropios > p.ptsRival) return 'GANADO';
    if (p.ptsPropios < p.ptsRival) return 'PERDIDO';
    return 'EMPATE';   // en básquet no existe: si aparece, el dato está mal
  }

  /** Los meses que tienen algún partido, ordenados. */
  function meses(partidos) {
    const v = {};
    (partidos || []).forEach(p => { if (p.fecha) v[mesDe(p.fecha)] = true; });
    return Object.keys(v).sort();
  }

  /**
   * Por qué mes abrir la sección.
   *
   * El mes en curso si tiene partidos; si no, **el primero que venga
   * después** —antes del torneo, septiembre está vacío y lo útil es
   * octubre—; y si ya terminó todo, el último jugado. Devuelve `motivo`
   * para poder DECIRLO en pantalla: un mes que no es el actual sin
   * explicación se lee como que la sección se equivocó.
   */
  function mesPorDefecto(partidos, hoy) {
    const ms = meses(partidos);
    if (!ms.length) return { mes: mesDe(hoy), motivo: 'sin-partidos' };
    const actual = mesDe(hoy);
    if (ms.indexOf(actual) !== -1) return { mes: actual, motivo: 'actual' };
    const siguiente = ms.find(m => m > actual);
    if (siguiente) return { mes: siguiente, motivo: 'proximo' };
    return { mes: ms[ms.length - 1], motivo: 'terminado' };
  }

  /**
   * Los partidos de un mes, del MÁS RECIENTE al más antiguo (punto 71).
   *
   * A pedido del club: dentro del mes la lista se apila al revés. El DT
   * entra a ver qué pasó anoche y qué viene, no a repasar la primera fecha,
   * así que lo último queda arriba y no al final de una lista de veinte.
   *
   * SOLO SE INVIERTE LO QUE SE MUESTRA. El resto del motor sigue en orden
   * cronológico ascendente porque de eso dependen `proximo()` —que busca el
   * primero que viene— y `anterior()`, que toma el último de los previos:
   * invertir la lista de base los daría vuelta a los dos y el «próximo
   * rival» pasaría a ser el de la primera fecha del torneo.
   */
  function deMes(partidos, mes) {
    return (partidos || []).filter(p => mesDe(p.fecha) === mes).sort((a, b) => -ordenar(a, b));
  }

  /**
   * Partidos con un AÑO que se aparta del resto · se DENUNCIAN, no se tocan.
   *
   * Medido en el libro de la Zona C el 2026-09-25: dos fechas vienen
   * cargadas como `27/05/2029` y `29/05/2029` en una temporada 2026. El
   * panel las muestra donde caen —«mayo 2029»— y eso se lee como un error
   * del panel, no del dato.
   *
   * Una temporada abarca a lo sumo dos años seguidos (octubre a abril), así
   * que se toma el año MÁS FRECUENTE y se marca todo lo que esté a más de
   * uno de distancia. Con un solo año no marca nada, que es el caso sano.
   *
   * NO se corrige ni se descarta: no se puede saber si el año bueno es el
   * del resto o si ese partido es de otra cosa. Es la regla de siempre —un
   * dato inventado es peor que uno ausente— y la corrección va en el libro.
   */
  function aniosAtipicos(partidos) {
    const cuenta = {};
    (partidos || []).forEach((p) => {
      const a = Number(String(p.fecha || '').slice(0, 4));
      if (a) cuenta[a] = (cuenta[a] || 0) + 1;
    });
    const anios = Object.keys(cuenta).map(Number).sort((x, y) => cuenta[y] - cuenta[x] || x - y);
    if (anios.length < 2) return [];
    const modal = anios[0];
    return (partidos || []).filter((p) => {
      const a = Number(String(p.fecha || '').slice(0, 4));
      return a && Math.abs(a - modal) > 1;
    });
  }

  /** El próximo partido a jugarse (hoy incluido: se juega hoy). */
  function proximo(partidos, hoy) {
    const h = fechaISO(hoy) || '';
    return (partidos || []).find(p => !p.jugado && p.fecha >= h) || null;
  }

  /** El último que ya se jugó. */
  function anterior(partidos, hoy) {
    const h = fechaISO(hoy) || '';
    const previos = (partidos || []).filter(p => p.jugado || p.fecha < h);
    return previos.length ? previos[previos.length - 1] : null;
  }

  /**
   * La agenda completa que pinta la sección.
   *
   * Es PURA y devuelve todo lo que la vista necesita, incluido por qué el
   * mes elegido es ése. Sin equipo propio —un torneo que el admin mira
   * entero— devuelve el calendario igual, sin los bloques del rival: la
   * sección sigue sirviendo para ver qué se juega.
   */
  function agenda(opciones) {
    const o = opciones || {};
    const hoy = fechaISO(o.hoy) || fechaISO(new Date().toISOString().slice(0, 10));
    /* LA FUENTE EN VIVO MANDA SOBRE EL CALENDARIO DECLARADO: trae los
       horarios de hoy, las reprogramaciones y la transmision. El declarado
       del archivo queda de respaldo para cuando no hay fuente (LAB) o
       cuando el backend no contesta. */
    const alias = mapaAlias(o.torneo, o.zona);
    const calCompleto = (o.fuente && o.fuente.length)
      ? normalizarFuente(o.fuente, alias, o.zona)
      : normalizarCalendario(o.torneo, o.zona);
    /* En una eliminatoria lo jugado viene ARMADO de la llave (todas las
       series de la fase, también las que llegan del servidor); si no, del
       índice de la fase. */
    const jug = Array.isArray(o.jugados) ? o.jugados : jugadosDelIndice(o.idx);
    const cal = calendarioDeFase(calCompleto, o.fase, o.fases, { jugados: jug, equipos: o.equiposFase, hoy: hoy,
      torneo: o.torneoTramo });
    const todos = anotarFase(unir(cal, jug), o);
    const propio = o.equipo ? clave(o.equipo) : '';
    const mios = propio ? delEquipo(todos, propio) : [];

    /* LOS ATÍPICOS SE MUESTRAN PERO NO DECIDEN POR DÓNDE ABRIR. Medido en
       la Zona C: con las dos fechas cargadas en 2029, «el primer mes con
       actividad después de hoy» era mayo de 2029 y la sección abría
       justo en lo que está mal cargado. */
    const atipicos = aniosAtipicos(todos);
    const sanos = atipicos.length
      ? (propio ? mios : todos).filter(p => atipicos.indexOf(p) === -1
        && !atipicos.some(x => x.fecha === p.fecha && x.localClave === p.localClave))
      : (propio ? mios : todos);
    const porDefecto = mesPorDefecto(sanos.length ? sanos : (propio ? mios : todos), hoy);
    const mes = o.mes || porDefecto.mes;
    const ms = meses(propio ? mios : todos);

    const sig = propio ? proximo(mios, hoy) : null;
    let rival = null;
    if (sig) {
      const suyos = delEquipo(todos, sig.rivalClave);
      rival = {
        clave: sig.rivalClave, nombre: sig.rival,
        cruce: sig,
        anterior: anterior(suyos, hoy),
        siguiente: (suyos.filter(p => !p.jugado && p.fecha >= hoy)
          .find(p => p.rivalClave !== propio) || null),
      };
    }

    return {
      hoy: hoy,
      /* `declarados` distingue «el torneo no empezó» de «no hay fixture
         publicado»: son dos vacíos distintos y piden textos distintos. */
      declarados: cal.length, jugados: jug.length, total: todos.length,
      calendarioParcial: !(o.fuente && o.fuente.length)
        && !!(o.torneo && o.torneo.calendario && o.torneo.calendario.parcial),
      /* De donde salio el calendario: cambia lo que la pantalla promete. */
      envivo: !!(o.fuente && o.fuente.length),
      equipo: propio || null,
      partidos: todos, mios: mios,
      meses: ms, mes: mes, mesMotivo: o.mes ? 'elegido' : porDefecto.motivo,
      delMes: deMes(propio ? mios : todos, mes),
      proximo: sig, rival: rival,
      /* Fechas que el libro trae con un año que no es el de la temporada.
         Se muestran igual, con el aviso al lado (ver `aniosAtipicos`). */
      atipicos: atipicos,
      /* Para el empty state: el torneo declara cuándo arranca. */
      inicio: (o.torneo && o.torneo.formato && o.torneo.formato.inicio) || (ms.length ? null : null),
      /* La fase (punto 75): qué se está mostrando, qué quedó afuera por
         pertenecer a otra, y si lo programado se pudo separar o no. */
      fase: o.fase || null,
      faseSinVentanas: !!(o.fase && FASES() && FASES().tipoDe(o.fase, o.fases, o.torneoTramo) === 'eliminacion'
        && !FASES().tieneVentanas(o.fases)),
      deOtrasFases: calCompleto.length - cal.length,
      /* Las fases del torneo según la fuente (ver `estructuraTorneo`). */
      estructura: estructuraTorneo(todos, o.estructura, hoy),
      otrasFases: o.otrasFases || [],
    };
  }

  /* =====================================================================
     LA FASE DEL FIXTURE (punto 75)

     Lo JUGADO ya viene de la fase: el índice que se pasa es el de la fase
     entera. Lo que hay que partir es lo PROGRAMADO, que las fuentes
     publican sin instancia. Con las reglas del punto 18: la fecha asigna
     solo si cae en UNA ventana declarada, y lo que no se puede asignar se
     MUESTRA —marcado— en vez de esconderse.
     ===================================================================== */
  function FASES() { return (typeof SGADD_FASES !== 'undefined') ? SGADD_FASES : null; }

  /**
   * LO PROGRAMADO DE UNA ELIMINATORIA SIN VENTANAS. Sin fechas declaradas no
   * se puede partir el calendario por fecha, pero tampoco hace falta
   * esconderlo entero: un partido pertenece a la fase si sus DOS equipos
   * participan de ella (los de los cruces de la llave y los que ya jugaron
   * en su libro) y no es anterior a su primer partido —sin partidos jugados,
   * a hoy—. Así aparece el segundo partido de la serie y los de las otras
   * series, y los cruces de la fase regular entre los mismos equipos
   * quedan afuera. Sin equipos conocidos no se adivina: vacío, como antes.
   */
  function programadosDeEliminacion(cal, ctx) {
    const c = ctx || {};
    const eq = new Set((c.equipos || []).filter(Boolean));
    const jug = c.jugados || [];
    jug.forEach((p) => { if (p.localClave) eq.add(p.localClave); if (p.visitanteClave) eq.add(p.visitanteClave); });
    if (!eq.size) return [];
    const fechas = jug.map(p => p.fecha).filter(Boolean).sort();
    const piso = fechas.length ? fechas[0] : (fechaISO(c.hoy) || '');
    return cal.filter(p => p.fecha && p.fecha >= piso && eq.has(p.localClave) && eq.has(p.visitanteClave));
  }

  function calendarioDeFase(cal, fase, fases, ctx) {
    const F = FASES();
    if (!fase || !F) return cal;
    /* SIN VENTANAS NO SE PUEDE PARTIR LO PROGRAMADO. Se queda donde
       estuvo siempre —la fase de liga— y una fase de eliminación muestra
       solo lo que su libro dice que se jugó. Mostrar ahí el calendario
       entero haría pasar por «a jugarse» partidos de la fase regular que
       ya se jugaron. */
    const torneo = ctx && ctx.torneo;
    if (!F.tieneVentanas(fases)) {
      if (F.tipoDe(fase, fases, torneo) !== 'eliminacion') return cal;
      return programadosDeEliminacion(cal, ctx);
    }
    const v = String(fase).toUpperCase();
    return cal.filter((p) => {
      const r = F.faseDeFecha(p.fecha, fases);
      if (!r.fase) { p.sinFase = true; return true; }
      return r.fase.libro.indexOf(v) !== -1;
    });
  }

  /** El estado de la serie y si el cruce es interzonal, en cada partido. */
  function anotarFase(partidos, o) {
    const F = FASES();
    if (!F || !o.fase) return partidos;
    const eliminacion = F.tipoDe(o.fase, o.fases, o.torneoTramo) === 'eliminacion';
    const zonas = o.zonaDeEquipo || {};
    /* En un torneo de UNA zona todos los cruces son intrazonales: decirlo
       en cada fila es ruido (2026-11-07). */
    const variasZonas = new Set(Object.keys(zonas).map(k => zonas[k])).size > 1;
    let porPar = null;
    if (eliminacion) {
      const d = F.declaradaDe(o.fases, o.fase, o.torneoTramo);
      porPar = {};
      F.series(partidos, d ? d.mejorDe : null).forEach((s) => { porPar[s.clave] = s; });
    }
    partidos.forEach((p) => {
      const n = F.naturalezaPartido(p, zonas);
      /* «Intrazonal» en cada partido de una fase regular es ruido: ahí
         todos lo son. Se marca en las eliminatorias, o cuando es la
         excepción. */
      if (n && (n === 'interzonal' || (eliminacion && variasZonas))) p.naturaleza = n;
      if (porPar) {
        const s = porPar[[p.localClave, p.visitanteClave].sort().join('|')];
        if (s) p.serieTexto = F.resumen(s, p.localClave);
      }
    });
    return partidos;
  }

  /* =====================================================================
     UI
     ===================================================================== */

  const estado = { torneo: null, doc: null, pidiendo: null, error: '', mes: '',
    /* La lectura de la FUENTE EN VIVO (punto 70): los partidos de la zona,
       cuándo se leyeron y si lo que se sirve es la última copia buena. */
    vivo: null, vivoEstado: null, vivoPidiendo: null, vivoEstructura: null };

  /* La base del sitio, deducida del propio <script>: con una URL sin barra
     final, un fetch relativo se resuelve contra la raíz del dominio y da
     404 (la misma razón que en sgadd-club.js). */
  const BASE = (function () {
    try {
      const sc = (typeof document !== 'undefined') && (document.currentScript
        || Array.prototype.slice.call(document.getElementsByTagName('script'))
          .filter(x => /sgadd-fixture\.js/.test(x.src || '')).pop());
      if (sc && sc.src) return sc.src.replace(/js\/sgadd-fixture\.js.*$/, '');
    } catch (e) { /* cae a la relativa */ }
    return '';
  })();

  /** La planilla abierta, que es la que sabe a qué torneo pertenece. */
  function planillaActual() {
    try {
      const id = SGADD_APP.estado.planillaId;
      return SGADD.CATALOGO.planillas.find(p => p.id === id) || null;
    } catch (e) { return null; }
  }

  /**
   * Baja `torneos/<id>.json` una vez por torneo.
   *
   * Un 404 NO es un error del panel: un club puede no estar enganchado a
   * ningún torneo, y ahí la sección lo dice en vez de mostrar un fallo.
   */
  function cargarTorneo(id) {
    if (!id) return Promise.resolve(null);
    /* EN LA DEMO EL TORNEO ES DE MUESTRA y se arma en el momento: sus
       partidos son siempre de los próximos días. Un archivo estático
       quedaría vencido en una semana y el Fixture se vería abandonado. */
    if (id === 'demo' && typeof SGADD_DEMO !== 'undefined' && SGADD_DEMO.activo && SGADD_DEMO.activo()) {
      if (estado.torneo !== id || estado.doc === null) {
        estado.torneo = id; estado.doc = SGADD_DEMO.torneo(); estado.pidiendo = null; estado.error = '';
      }
      return Promise.resolve(estado.doc);
    }
    if (estado.torneo === id && estado.doc !== null) return Promise.resolve(estado.doc);
    if (estado.pidiendo && estado.pidiendo.id === id) return estado.pidiendo.promesa;
    const promesa = fetch(BASE + 'torneos/' + encodeURIComponent(id) + '.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : null))
      .then((doc) => {
        estado.torneo = id; estado.doc = doc; estado.pidiendo = null;
        estado.error = doc ? '' : 'No se encontró el fixture de este torneo.';
        return doc;
      })
      .catch((e) => {
        estado.torneo = id; estado.doc = null; estado.pidiendo = null;
        estado.error = e.message || 'No se pudo leer el fixture.';
        return null;
      });
    estado.pidiendo = { id: id, promesa: promesa };
    return promesa;
  }

  /**
   * Pide el fixture EN VIVO al backend.
   *
   * NUNCA lanza: un fallo deja `vivo` en null y la sección sigue con el
   * calendario declarado del archivo. Es lo que hace que la pantalla no
   * dependa de que una web de terceros esté arriba.
   */
  function cargarVivo(torneoId, zona) {
    if (typeof SGADD_DATA === 'undefined' || !SGADD_DATA.fixtureDeTorneo) return Promise.resolve(null);
    const ficha = torneoId + '|' + (zona || '');
    /* Con el pedido en vuelo se devuelve EL MISMO: el Resumen del equipo
       pide lo mismo que esta sección y no puede quedarse con un null. */
    if (estado.vivoPidiendo === ficha && !estado.vivoFallo) return estado.vivoPromesa || Promise.resolve(estado.vivo);
    estado.vivoPidiendo = ficha;
    estado.vivoFallo = false;
    estado.vivoPromesa = SGADD_DATA.fixtureDeTorneo(torneoId, zona).then((r) => {
      /* Se cambió de categoría mientras viajaba: no pisa lo de la nueva. */
      if (estado.vivoPidiendo !== ficha) return null;
      if (!r || !r.zonas) { estado.vivoEstado = null; estado.vivoFallo = true; return null; }
      const z = zona ? (r.zonas[zona] || null) : null;
      const partidos = z ? z.partidos
        : Object.keys(r.zonas).reduce((a2, k) => a2.concat(r.zonas[k].partidos || []), []);
      estado.vivo = (partidos && partidos.length) ? partidos : null;
      /* Las fases que la liga anunció con sus días (la nota de la ABB). */
      const zs = zona ? [r.zonas[zona]] : Object.keys(r.zonas).map(k => r.zonas[k]);
      estado.vivoEstructura = zs.reduce((a2, x) => a2.concat((x && x.estructura) || []), []);
      estado.vivoEstado = { actualizado: r.actualizado || null, stale: !!r.stale,
        aviso: r.aviso || null, fuente: r.fuente || null, fallaron: r.fallaron || [] };
      return estado.vivo;
    }).catch(() => {
      if (estado.vivoPidiendo !== ficha) return null;
      estado.vivoFallo = true;   // el próximo pedido vuelve a preguntar
      /* Se ANOTA que falló, para poder decirlo, y se sigue. */
      estado.vivoEstado = { actualizado: null, stale: true, fuente: null, fallaron: [],
        aviso: 'No se pudo consultar la fuente en vivo.' };
      return null;
    });
    return estado.vivoPromesa;
  }

  function escudo(nombre, px) {
    const t = px || 22;
    try {
      const url = LOGOS.getUrl(nombre);
      if (url) return '<img src="' + esc(url) + '" alt="" class="rounded-full object-cover shrink-0"'
        + ' style="width:' + t + 'px;height:' + t + 'px" loading="lazy">';
      return '<span class="fila-inicial shrink-0" style="width:' + t + 'px;height:' + t + 'px;font-size:'
        + Math.round(t * 0.42) + 'px">' + esc(LOGOS.iniciales(nombre)) + '</span>';
    } catch (e) {
      return '<span class="fila-inicial shrink-0" style="width:' + t + 'px;height:' + t + 'px"></span>';
    }
  }

  /** Una fila de partido. `propio` marca de qué lado mirar el marcador. */
  function filaPartido(p, propio) {
    const c = propio ? clave(propio) : '';
    const yoLocal = c && p.localClave === c;
    const yoVisita = c && p.visitanteClave === c;
    const res = c ? resultado(Object.assign({}, p, {
      ptsPropios: yoLocal ? p.ptsLocal : p.ptsVisitante,
      ptsRival: yoLocal ? p.ptsVisitante : p.ptsLocal,
    })) : null;
    const tono = res === 'GANADO' ? 'text-emerald-400' : res === 'PERDIDO' ? 'text-red-400' : 'text-ink';
    const marcador = p.jugado && p.ptsLocal != null
      ? '<span class="font-mono ' + tono + '">' + p.ptsLocal + ' – ' + p.ptsVisitante + '</span>'
      : '<span class="text-muted text-[11px]">' + (p.hora ? esc(p.hora) : 'a jugarse') + '</span>';
    const lado = (n, cl, fuerte) => '<span class="flex items-center gap-1.5 min-w-0 '
      + (fuerte ? 'text-ink font-medium' : 'text-ink') + '">' + escudo(n)
      + '<span class="truncate">' + esc(n) + '</span></span>';
    /* LO QUE FALTA JUGAR SE DISTINGUE DE LO JUGADO con una barra a la
       izquierda y «por jugar» escrito, no solo con color (punto 14). La
       ronda de la fuente va debajo de la fecha: es la que dice a qué fase
       pertenece el partido. La cancha, si la fuente la publica, en el
       `title` de la fila. */
    const porJugar = !p.jugado;
    return '<tr class="text-xs border-t border-hairline' + (porJugar ? ' fila-por-jugar' : '') + '"'
      + (p.sede ? ' title="' + esc('Cancha: ' + p.sede) + '"' : '') + '>'
      + '<td class="py-2 pr-3 text-muted whitespace-nowrap">' + esc(fechaLarga(p.fecha, true))
      + (p.ronda ? '<span class="block text-[10px] text-muted">' + esc(rondaCorta(p)) + '</span>' : '')
      + (porJugar ? '<span class="block text-[10px] font-display uppercase tracking-wider text-accent">por jugar</span>' : '')
      + '</td>'
      + '<td class="py-2 pr-3">' + lado(p.local, p.localClave, yoLocal) + '</td>'
      + '<td class="py-2 px-2 text-center whitespace-nowrap">' + marcador + '</td>'
      + '<td class="py-2 pr-3">' + lado(p.visitante, p.visitanteClave, yoVisita) + '</td>'
      + '<td class="py-2 text-[11px] text-muted whitespace-nowrap">'
      + (c ? (yoLocal ? 'Local' : 'Visitante') : (p.zona ? esc(p.zona) : ''))
      + chipEstado(p) + chipsFase(p) + '</td>'
      + '<td class="py-2 text-[11px]">' + transmisiones(p) + '</td>'
      + '</tr>';
  }

  /* La ronda corta: «Fecha 21» queda igual; «Torneo Apertura - LBB ORO -
     Cuartos de Final» se lee como su instancia y su etapa. */
  function rondaCorta(p) {
    const r = String(p.ronda || '');
    const i = p.instancia;
    if (r.length <= 24 || !i || i.id === 'OTRA') return r;
    return i.label + (i.etapa ? ' · ' + i.etapa : '');
  }

  /** El bloque «Estructura del torneo»: una fila por fase. */
  function bloqueEstructura(a) {
    const fs = a.estructura || [];
    if (!fs.length) return '';
    const rango = g => g.desde === g.hasta ? fechaLarga(g.desde, true)
      : fechaLarga(g.desde, true) + ' → ' + fechaLarga(g.hasta, true);
    const chip = (g) => g.estado === 'en-curso'
      ? ' <span class="fase-chip zona-exito zona-texto">en curso</span>'
      : g.estado === 'por-jugar' ? ' <span class="fase-chip zona-neutro zona-texto">por jugar</span>' : '';
    const filas = fs.map(g => '<tr class="text-xs border-t border-hairline' + (g.estado !== 'jugada' ? ' fila-por-jugar' : '') + '">'
      + '<td class="py-2 pr-3 text-ink">' + esc(g.label) + chip(g) + '</td>'
      + '<td class="py-2 pr-3 text-muted whitespace-nowrap">' + esc(rango(g)) + '</td>'
      + (g.anunciada
        ? '<td class="py-2 pr-3 text-muted" colspan="2">Cruces a definir · '
          + (g.dias ? g.dias.length + (g.dias.length === 1 ? ' día anunciado' : ' días anunciados') : '') + '</td>'
        : '<td class="py-2 pr-3 text-center font-mono">' + g.jugados + '</td>'
          + '<td class="py-2 pr-3 text-center font-mono">' + g.porJugar + '</td>')
      + '<td class="py-2 text-muted whitespace-nowrap">' + (g.mejorDe ? 'al mejor de ' + g.mejorDe : '—') + '</td>'
      + '</tr>').join('');
    return '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
      + '<h3 class="font-display uppercase tracking-wide text-sm text-ink">Estructura del torneo</h3>'
      + '<p class="text-[11px] text-muted mt-1">Las fases como las rotula la fuente del fixture. Las que la liga anunció '
      + 'sin cruces todavía van con sus días y «cruces a definir».</p>'
      + '<div class="scrollbox mt-3"><table class="w-full">'
      + '<thead><tr class="text-[10px] uppercase tracking-wider text-muted">'
      + '<th class="text-left pb-1 pr-3 font-display">Fase</th>'
      + '<th class="text-left pb-1 pr-3 font-display">Días</th>'
      + '<th class="pb-1 pr-3 font-display">Jugados</th>'
      + '<th class="pb-1 pr-3 font-display">Por jugar</th>'
      + '<th class="text-left pb-1 font-display">Serie</th>'
      + '</tr></thead><tbody>' + filas + '</tbody></table></div></div>';
  }

  /* La serie, si el cruce es interzonal y si la fecha no se pudo asignar a
     ninguna fase. Cada uno con TEXTO: ningún estado solo con color. */
  function chipsFase(p) {
    const F = FASES();
    return (p.serieTexto ? ' <span class="fase-chip zona-neutro zona-texto">' + esc(p.serieTexto) + '</span>' : '')
      + (p.naturaleza && F ? ' ' + F.chipNaturaleza(p.naturaleza) : '')
      + (p.sinFase ? ' <span class="fase-chip zona-aviso zona-texto" title="La fecha no cae en una sola ventana de fase declarada">sin fase</span>' : '');
  }

  /* EL ESTADO SOLO SE MUESTRA CUANDO DICE ALGO QUE LA FILA NO DICE YA.
     «Programado» al lado de una hora, o «Finalizado» al lado de un
     marcador, es repetir con otras palabras. Lo que importa es lo
     excepcional: suspendido, reprogramado, en juego. */
  const ESTADO_TONO = { EN_JUEGO: 'zona-exito', SUSPENDIDO: 'zona-peligro', OTRO: 'zona-aviso' };
  function chipEstado(p) {
    const e = p && p.estado;
    if (!e || e === 'PROGRAMADO' || e === 'FINALIZADO') return '';
    const txt = e === 'EN_JUEGO' ? 'En juego' : (p.estadoTexto || e.toLowerCase().replace(/_/g, ' '));
    return ' <span class="' + (ESTADO_TONO[e] || 'zona-aviso') + ' zona-texto font-display uppercase'
      + ' tracking-wider">' + esc(txt) + '</span>';
  }

  /* LA TRANSMISIÓN es el dato por el que el DT mira esta pantalla un
     viernes: por dónde ve al rival sin ir a la cancha. Va como link cuando
     la fuente lo trae, y como texto cuando no. */
  function transmisiones(p) {
    const ts = (p && p.transmision) || [];
    if (!ts.length) return '<span class="text-muted">—</span>';
    /* El link viene de un sitio ajeno (o de un archivo): fuera de http y https
       no se enlaza, que un `javascript:` en un `href` se ejecuta al tocarlo. */
    return ts.map(t => (/^https?:\/\//i.test(String(t.url || '').trim())
      ? '<a href="' + esc(t.url) + '" target="_blank" rel="noopener noreferrer"'
        + ' class="text-accent hover:underline whitespace-nowrap">▶ ' + esc(t.nombre) + '</a>'
      : '<span class="text-muted whitespace-nowrap">' + esc(t.nombre) + '</span>')).join(' · ');
  }

  function tabla(partidos, propio) {
    return '<div class="scrollbox"><table class="w-full">'
      + '<thead><tr class="text-[10px] uppercase tracking-wider text-muted">'
      + '<th class="text-left pb-1 pr-3 font-display">Fecha</th>'
      + '<th class="text-left pb-1 pr-3 font-display">Local</th>'
      + '<th class="pb-1 px-2 font-display">Marcador</th>'
      + '<th class="text-left pb-1 pr-3 font-display">Visitante</th>'
      + '<th class="text-left pb-1 pr-3 font-display">' + (propio ? 'Condición' : 'Zona') + '</th>'
      + '<th class="text-left pb-1 font-display">TV</th>'
      + '</tr></thead><tbody>'
      + partidos.map(p => filaPartido(p, propio)).join('')
      + '</tbody></table></div>';
  }

  /**
   * EMPTY STATE · dice QUÉ falta y POR QUÉ, nunca un contenedor vacío.
   *
   * Es la regla del punto 14 llevada al caso que más importa acá: antes de
   * que el torneo empiece, TODA la sección es un vacío, y un vacío sin
   * explicación se lee como que el panel está roto.
   */
  function vacio(titulo, detalle, accion) {
    return '<div class="rounded-lg border border-dashed border-hairline p-5 text-center">'
      + '<p class="font-display uppercase tracking-wide text-xs text-ink">' + esc(titulo) + '</p>'
      + '<p class="text-xs text-muted mt-1.5 max-w-lg mx-auto">' + detalle + '</p>'
      + (accion ? '<div class="mt-3">' + accion + '</div>' : '')
      + '</div>';
  }

  function selectorMes(a) {
    if (!a.meses.length) return '';
    const i = a.meses.indexOf(a.mes);
    const btn = (m, txt, hab) => '<button type="button" ' + (hab ? '' : 'disabled ')
      + 'onclick="SGADD_FIXTURE.irAMes(\'' + esc(m) + '\')" '
      + 'class="px-2 py-1.5 rounded-md border border-hairline text-[11px] font-display uppercase '
      + 'tracking-wider text-ink disabled:opacity-30">' + txt + '</button>';
    const prev = a.meses.filter(m => m < a.mes).pop();
    const sig = a.meses.find(m => m > a.mes);
    return '<div class="flex items-center gap-2 flex-wrap">'
      + btn(prev || a.mes, '←', !!prev)
      + '<span class="font-display uppercase tracking-wide text-sm text-ink px-1">'
      + esc(mesLargo(a.mes)) + '</span>'
      + btn(sig || a.mes, '→', !!sig)
      + '<span class="text-[11px] text-muted ml-2">'
      + (i === -1 ? 'sin partidos este mes' : (a.delMes.length + (a.delMes.length === 1 ? ' partido' : ' partidos')))
      + '</span></div>';
  }

  /** El aviso de por qué se abrió en un mes que no es el actual. */
  function avisoMes(a) {
    if (a.mesMotivo === 'proximo') {
      return '<p class="text-[11px] text-muted mt-1">En ' + esc(mesLargo(mesDe(a.hoy)))
        + ' no hay partidos, así que se abre en el primer mes con actividad.</p>';
    }
    if (a.mesMotivo === 'terminado') {
      return '<p class="text-[11px] text-muted mt-1">El calendario cargado ya terminó: '
        + 'se muestra el último mes con partidos.</p>';
    }
    return '';
  }

  function bloqueMes(a) {
    const cuerpo = a.delMes.length
      ? tabla(a.delMes, a.equipo)
      : (a.equipo
        ? vacio('Sin partidos en ' + mesLargo(a.mes),
          'Tu equipo no tiene partidos declarados este mes. Movete con las flechas para ver el resto del calendario.')
        : vacio('Sin partidos en ' + mesLargo(a.mes),
          'No hay partidos declarados en este mes del calendario.'));
    return '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
      + '<div class="flex items-baseline justify-between gap-3 flex-wrap mb-1">'
      + '<h3 class="font-display uppercase tracking-wide text-sm text-ink">'
      + (a.equipo ? 'Mis partidos' : 'Calendario de la zona') + '</h3>'
      + selectorMes(a) + '</div>' + avisoMes(a)
      + '<div class="mt-3">' + cuerpo + '</div></div>';
  }

  function miniPartido(rotulo, p, propio, vacioTxt) {
    const cuerpo = p
      ? '<div class="mt-2">' + tabla([p], propio) + '</div>'
      : '<p class="text-xs text-muted mt-2">' + esc(vacioTxt) + '</p>';
    /* `min-w-0` NO ES DECORATIVO: un item de grid tiene `min-width: auto`,
       así que se ensancha con su contenido y el `.scrollbox` de adentro
       nunca llega a scrollear — medido a 375px, la tabla del rival empujaba
       la página a 799px de ancho. Es el mismo motivo por el que las celdas
       de nombre llevan `min-w-0` en el resto del panel. */
    return '<div class="rounded-lg border border-hairline p-3 min-w-0">'
      + '<p class="text-[10px] uppercase tracking-wider text-muted font-display">' + esc(rotulo) + '</p>'
      + cuerpo + '</div>';
  }

  /* LO QUE VIENE SEGÚN LA LLAVE (2026-11-07). Cuando la liga todavía no
     publicó la fecha, el cruce igual se sabe: sale de la tabla y de la
     llave declarada en el Panel Master. Se muestra en una eliminatoria, o
     cuando no hay un próximo partido declarado, o cuando el cruce ya está
     definido (los dos lados resueltos): en plena fase regular, con su
     próximo partido a la vista, un cruce proyectado sería ruido. */
  function bloqueCamino(a, cam, enEliminacion) {
    const F = FASES();
    if (!F || !cam || (!cam.actual && !cam.anterior)) return '';
    const def = cam.actual && cam.actual.yo.estado === 'resuelto' && cam.actual.rival.estado === 'resuelto';
    if (!(enEliminacion || !a.proximo || def)) return '';
    return F.caminoHTML(cam, { escudo: n => escudo(n, 28), rivalViene: F.rivalVieneHTML(cam),
      nota: 'El cruce sale de la tabla y de la llave del torneo: aparece aunque la liga todavía no haya publicado la fecha.' });
  }

  function bloqueRival(a, cam) {
    if (!a.equipo) return '';
    /* Sin próximo partido declarado y con la llave diciendo lo que viene,
       la card del camino ya lo cuenta: el vacío «sin próximo partido» la
       contradiría. */
    if (!a.proximo && cam && (cam.actual || cam.anterior)) return '';
    if (!a.proximo) {
      return '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
        + '<h3 class="font-display uppercase tracking-wide text-sm text-ink mb-3">Próximo rival</h3>'
        + vacio('Sin próximo partido declarado',
          a.declarados
            ? 'Todos los partidos declarados de tu equipo ya se jugaron. Cuando se publique el resto del fixture aparece acá.'
            : 'El fixture de este torneo todavía no está publicado, así que no hay un próximo cruce que anticipar.')
        + '</div>';
    }
    const r = a.rival;
    const p = a.proximo;
    return '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
      + '<div class="flex items-baseline justify-between gap-3 flex-wrap mb-3">'
      + '<h3 class="font-display uppercase tracking-wide text-sm text-ink">Próximo rival</h3>'
      + '<span class="text-[11px] text-muted">' + esc(fechaLarga(p.fecha, true))
      + ' · ' + (p.esLocal ? 'de local' : 'de visitante') + '</span></div>'
      + '<div class="flex items-center gap-2 mb-3">' + escudo(r.nombre, 34)
      + '<span class="font-display uppercase tracking-wide text-base text-ink">' + esc(r.nombre) + '</span></div>'
      + '<div class="grid md:grid-cols-2 gap-3">'
      + miniPartido('Su partido anterior', r.anterior, r.clave,
        'Todavía no jugó ningún partido en este torneo.')
      + miniPartido('Su partido siguiente', r.siguiente, r.clave,
        'No tiene otro partido declarado después del tuyo.')
      + '</div>'
      + '<p class="text-[11px] text-muted mt-3">El marcador sale del libro de la categoría; '
      + 'la fecha y la hora, del calendario del torneo.</p>'
      + '</div>';
  }

  /**
   * De dónde salió el calendario y cuándo se leyó.
   *
   * CON DATOS VIEJOS SE DICE, y se dice CUÁNDO se leyeron: un horario de
   * anteayer presentado como el de hoy es peor que no tener horario. Es la
   * regla de siempre —un dato dudoso se muestra con su duda— aplicada a
   * una fuente que no controlamos.
   */
  /* La hora local de un instante ISO, `HH:mm`. Con `Date` está bien acá: se
     muestra la hora de LECTURA, no se la compara con una fecha de partido
     (que es donde la zona horaria muerde — ver `fechaLarga`). */
  function horaDe(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  /* El estado de la lectura entra como ARGUMENTO opcional, cayendo al del
     modulo: asi la funcion es pura y el test la puede ejercer sin tocar el
     estado global desde afuera. */
  function avisoFuente(a, vivoEstado) {
    const v = vivoEstado === undefined ? estado.vivoEstado : vivoEstado;
    if (!v) return '';
    /* EL NOMBRE DEL PROVEEDOR NO SE MUESTRA (punto 72, a pedido del club).
       Decía «en vivo desde apdeb» o «desde basket-club», y al DT eso no le
       dice nada: de qué sitio salió el horario es un detalle de
       implementación. Lo que sí necesita es CUÁNDO se leyó, para saber si
       puede confiar en el horario que está mirando. El nombre sigue
       viajando en `vivoEstado.fuente` para el diagnóstico. */
    if (v.stale) {
      return '<p class="text-xs mt-2 zona-aviso zona-texto">⚠ Horarios y transmisiones en vivo'
        + (v.actualizado
          ? ' (última actualización: ' + esc(fechaLarga(String(v.actualizado).slice(0, 10)))
            + (horaDe(v.actualizado) ? ' a las ' + esc(horaDe(v.actualizado)) : '') + ').'
          : ' (sin poder actualizar).')
        + ' La fuente no contestó recién, así que los horarios pueden haber cambiado.'
        + (v.aviso ? ' <span class="text-muted">(' + esc(v.aviso) + ')</span>' : '') + '</p>';
    }
    if (!a.envivo) return '';
    const hh = horaDe(v.actualizado);
    return '<p class="text-[11px] text-muted mt-2">Horarios y transmisiones en vivo'
      + (hh ? ', leídos a las ' + esc(hh) : '') + '.'
      + (v.fallaron && v.fallaron.length ? ' Alguna zona no se pudo refrescar.' : '') + '</p>';
  }

  function encabezado(a, doc, planilla) {
    const nombre = (doc && doc.nombre) || (planilla && planilla.label) || 'Fixture';
    const zona = estado.zonaLabel ? ' · ' + estado.zonaLabel : '';
    const partes = [];
    if (a.declarados) partes.push(a.declarados + ' partidos declarados');
    if (a.jugados) partes.push(a.jugados + ' jugados');
    return '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
      + '<div class="flex items-baseline justify-between gap-3 flex-wrap">'
      + '<h3 class="font-display uppercase tracking-wide text-sm text-ink">' + esc(nombre + zona) + '</h3>'
      + '<span class="font-mono text-[11px] text-muted">' + esc(partes.join(' · ') || 'sin partidos') + '</span></div>'
      + avisoFuente(a)
      + avisoFases(a)
      + (a.atipicos.length
        ? '<p class="text-xs mt-2 zona-aviso zona-texto">⚠ ' + a.atipicos.length
          + (a.atipicos.length === 1 ? ' partido viene' : ' partidos vienen')
          + ' con un año que no es el de la temporada ('
          + esc([...new Set(a.atipicos.map(p => String(p.fecha).slice(0, 4)))].join(', '))
          + '). Se muestran donde el libro los pone: la fecha se corrige en la planilla, '
          + 'no acá.</p>'
        : '')
      + (a.calendarioParcial
        ? '<p class="text-xs text-muted mt-2">El calendario publicado es PARCIAL: la liga anunció las primeras '
          + 'fechas y el resto se carga cuando salga. Lo que ya se jugó aparece igual, salga o no en el anuncio.</p>'
        : '')
      + '</div>';
  }

  /* LO QUE LA FASE ELEGIDA DEJA AFUERA SE DICE. Una agenda filtrada en
     silencio se lee como «no hay partidos», y el DT que abre el Fixture
     con la barra en la fase regular no vería los playoffs que se están
     jugando. */
  function avisoFases(a) {
    const partes = [];
    if (a.otrasFases && a.otrasFases.length) {
      partes.push('Esta vista muestra una sola fase. También hay partidos jugados de <b>'
        + a.otrasFases.map(esc).join('</b>, <b>') + '</b>: elegila en el selector Fase.');
    }
    if (a.faseSinVentanas) {
      partes.push('El torneo no declara las fechas de esta fase: lo programado entra cuando sus '
        + 'dos equipos ya están en los cruces de esta fase.');
    }
    return partes.length ? '<p class="text-xs text-muted mt-2">' + partes.join(' ') + '</p>' : '';
  }

  /* Las fases del libro que tienen partidos y no son la que se mira.
     Se nombran como en el selector (con el TORNEO: una carpeta al revés
     «PLAY IN - CLAUSURA» es el Play-In, no «CLAUSURA»), y las tramos de
     liga se dicen «Fase regular» una sola vez. */
  function otrasFasesConPartidos(hojas, fase, torneo) {
    try {
      if (!hojas || typeof SGADD === 'undefined') return [];
      const F = FASES();
      const vis = F ? F.visibles() : [];
      const tipo = (fs, tr) => (F ? F.tipoDe(fs, vis, tr) : 'liga');
      const actual = F ? F.declaradaDe(vis, fase, torneo) : null;
      const actualLiga = tipo(fase, torneo) !== 'eliminacion';
      const vistas = [];
      SGADD.combinacionesTorneoFase(hojas).forEach((t) => {
        if (!t.conPartidos || t.agregado || String(t.torneo || '').indexOf('*') === 0) return;
        const esLiga = tipo(t.fase, t.torneo) !== 'eliminacion';
        let label;
        if (esLiga) {
          if (actualLiga) return;
          label = 'Fase regular';
        } else {
          const d = F ? F.declaradaDe(vis, t.fase, t.torneo) : null;
          if (d && actual && d.id === actual.id) return;
          if (!d && t.fase === fase && (t.torneo || '') === (torneo || '')) return;
          label = d ? d.label : ((SGADD.FASES[t.fase] || {}).label || t.fase);
        }
        if (vistas.indexOf(label) === -1) vistas.push(label);
      });
      return vistas;
    } catch (e) { return []; }
  }

  /* LA FASE QUE MIRA EL FIXTURE, con su torneo: una eliminatoria trae su
     llave arriba y lo jugado de TODAS sus series. */
  function faseFixture() {
    const F = FASES();
    const st = (typeof SGADD_APP !== 'undefined') ? SGADD_APP.estado : null;
    if (!F || !st) return { elim: false, d: null };
    const fase = (st.tramoIndice && st.tramoIndice.fase) || st.fase;
    const torneo = (st.tramoIndice && st.tramoIndice.torneo) || st.torneo;
    if (F.esLlave(st.torneo)) return { elim: true, llave: true, d: null, fase: fase, torneo: torneo };
    const vis = F.visibles();
    const elim = F.tipoDe(fase, vis, torneo) === 'eliminacion';
    return { elim: elim, llave: false, d: elim ? F.declaradaDe(vis, fase, torneo) : null, fase: fase, torneo: torneo };
  }

  /** La barra de categoría y fase: el Fixture se lee por instancia. */
  function barraApp() {
    try { return (typeof SGADD_APP !== 'undefined' && SGADD_APP.barra) ? SGADD_APP.barra() : ''; }
    catch (e) { return ''; }
  }

  /** La sección entera. */
  function html() {
    /* En modo llave (punto 76) va primero la llave de ESA fase: es lo que
       el DT vino a ver. El calendario de su zona sigue debajo. */
    const F = FASES();
    const ff = faseFixture();
    /* La llave de la fase arriba: en modo llave (punto 76) y también en una
       eliminatoria con datos, que es lo que el DT vino a ver. */
    let llave = '';
    try { llave = (ff.llave || ff.d) && F ? '<div class="mt-5">' + F.fixtureDeLlave() + '</div>' : ''; }
    catch (e) { llave = ''; }
    return barraApp() + llave + '<div class="mt-5">' + cuerpo() + '</div>';
  }

  /* LA AGENDA DE LA CATEGORÍA ABIERTA, con la fase de la barra. La usan
     esta sección y el Resumen del equipo (punto 195): con dos armados del
     mismo pedido, cada pantalla mostraría un «próximo partido» distinto.
     `o`: { doc, equipo, mes, fuente, estructura }. */
  function agendaDeCategoria(planilla, o) {
    const st = (typeof SGADD_APP !== 'undefined') ? SGADD_APP.estado : null;
    /* LO JUGADO ES DE TODA LA FASE, no del torneo suelto de la barra: con
       Ida y Vuelta en la misma fase, mirar la Ida hacía que los partidos de
       la Vuelta aparecieran como «a jugarse». El Fixture se parte por
       instancia, no por torneo. */
    /* En modo llave (punto 76) la fase elegida no está en este libro: el
       calendario de abajo es el de la fase regular de la zona, y lo dice
       como tal. Sin esto mezclaba lo jugado de la regular con el rótulo
       de la fase entre zonas. */
    const fase = st ? ((st.tramoIndice && st.tramoIndice.fase) || st.fase) : null;
    const torneoTramo = st ? ((st.tramoIndice && st.tramoIndice.torneo) || st.torneo) : null;
    const idx = st ? ((FASES() && st.hojas && FASES().indicePara(st.hojas, fase)) || st.idx) : null;
    const ff = faseFixture();
    let jugadosFase = null;
    if (ff.d && !ff.llave) {
      try { jugadosFase = (FASES().contexto().partidosPorFase[ff.d.id] || []); } catch (e) { jugadosFase = null; }
    }

    return agenda({
      torneo: o.doc, zona: planilla && planilla.zonaId, idx: idx,
      equipo: o.equipo, mes: o.mes || null,
      fuente: o.fuente,
      estructura: o.estructura || [],
      fase: fase,
      torneoTramo: torneoTramo,
      jugados: jugadosFase,
      fases: FASES() ? FASES().visibles() : [],
      equiposFase: FASES() && FASES().equiposDeFase ? FASES().equiposDeFase() : [],
      zonaDeEquipo: FASES() ? FASES().zonasDeEquipos(o.doc) : {},
      otrasFases: st ? otrasFasesConPartidos(st.hojas, fase, torneoTramo) : [],
    });
  }

  /** La agenda de UN equipo de la categoría abierta. */
  function agendaDeEquipo(equipo, datos) {
    return agendaDeCategoria(planillaActual(), Object.assign({ equipo: equipo }, datos || {}));
  }

  function cuerpo() {
    const planilla = planillaActual();
    const torneoId = planilla && planilla.torneoId;
    if (!torneoId) {
      return '<div class="space-y-5">'
        + '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
        + '<h3 class="font-display uppercase tracking-wide text-sm text-ink mb-2">Fixture</h3>'
        + vacio('Esta categoría no está enganchada a un torneo',
          'El fixture sale del calendario del torneo, y esta categoría todavía no declara a cuál pertenece. '
          + 'Se engancha desde el Panel Master, en <strong>Torneos → Enganchar un cliente</strong>.')
        + '</div></div>';
    }
    if (estado.torneo !== torneoId || estado.doc === null) {
      if (estado.torneo === torneoId && estado.error) {
        return '<div class="space-y-5"><div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
          + '<h3 class="font-display uppercase tracking-wide text-sm text-ink mb-2">Fixture</h3>'
          + vacio('Todavía no hay fixture publicado',
            'El torneo está declarado pero su calendario no se pudo leer. Mientras tanto, los partidos '
            + 'que ya se jugaron se ven en <strong>Equipos → Partidos</strong> y en la tabla de posiciones.')
          + '</div></div>';
      }
      return (typeof SGADD_UI !== 'undefined' && SGADD_UI.cargando)
        ? SGADD_UI.cargando('Cargando el fixture…', 'el calendario del torneo')
        : '<p class="text-xs text-muted">Cargando…</p>';
    }

    const a = agendaDeCategoria(planilla, {
      doc: estado.doc, equipo: equipoPropio(), mes: estado.mes || null,
      fuente: estado.vivo, estructura: estado.vivoEstructura || [],
    });
    const ff = faseFixture();
    const cam = (FASES() && FASES().caminoDelEquipo && equipoPropio()) ? FASES().caminoDelEquipo(equipoPropio()) : null;

    if (!a.total) {
      return '<div class="space-y-5">' + encabezado(a, estado.doc, planilla)
        + '<div class="card rounded-xl p-4 sm:p-5 border border-hairline">'
        + vacio('El torneo todavía no empezó',
          'No hay partidos declarados ni jugados en ' + esc((estado.doc && estado.doc.nombre) || 'este torneo')
          + '. Cuando la liga publique el fixture, o cuando se juegue la primera fecha, aparecen acá.')
        + '</div></div>';
    }

    return '<div class="space-y-5">' + bloqueCamino(a, cam, ff.elim) + encabezado(a, estado.doc, planilla)
      + bloqueRival(a, cam) + bloqueEstructura(a) + bloqueMes(a) + '</div>';
  }

  /** El equipo del club, si la categoría abierta declara uno. */
  function equipoPropio() {
    try {
      const p = planillaActual();
      if (p && p.equipoPropio) return p.equipoPropio;
      if (typeof CLUB !== 'undefined' && CLUB.estado.cfg && CLUB.estado.cfg.equipoEscudo) {
        return CLUB.estado.cfg.equipoEscudo;
      }
    } catch (e) { /* sin equipo: se muestra el calendario entero */ }
    return '';
  }

  /* LO ÚLTIMO QUE SE ESCRIBIÓ. Entrando a la sección llegaban cinco
     pintados seguidos con el MISMO HTML, y cada uno tiraba y rearmaba el
     DOM entero. Se guarda el primer nodo que quedó: si otra sección pisó
     `#view-root`, ese nodo ya no está y se vuelve a escribir (sin comparar
     `innerHTML`, que el navegador reserializa). */
  let _escrito = null;

  function pintar() {
    const n = (typeof document !== 'undefined') ? document.getElementById('view-root') : null;
    if (!n) return;
    const nuevo = html();
    if (_escrito && _escrito.html === nuevo && _escrito.nodo && n.firstChild === _escrito.nodo) return;
    n.innerHTML = nuevo;
    _escrito = { html: nuevo, nodo: n.firstChild };
  }

  /* LOS REPINTADOS DE LAS PROMESAS SE JUNTAN EN UNO: con todo en caché
     resuelven en el mismo turno y cada `html()` rearma la llave y la tabla.
     El primer pintado y los gestos del usuario siguen siendo síncronos. */
  let _pedido = false;
  function pedirPintado() {
    if (_pedido) return;
    _pedido = true;
    const correr = () => { _pedido = false; if (vigente()) pintar(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(correr);
    else Promise.resolve().then(correr);
  }

  function irAMes(m) { estado.mes = m; pintar(); }

  /**
   * El punto de entrada de la sección.
   *
   * Se engancha a la promesa de `cargar()` igual que Equipos y Comparativa:
   * entrando antes de que baje la categoría, el hook de `onCambio` sería el
   * único que repinta y la vista quedaría clavada en «Cargando…».
   */
  function montar() {
    estado.mes = '';
    const planilla = planillaActual();
    const id = planilla && planilla.torneoId;
    estado.zonaLabel = (planilla && planilla.label) || '';
    estado.vivo = null; estado.vivoEstado = null; estado.vivoPidiendo = null; estado.vivoEstructura = null;
    pintar();
    if (id) {
      cargarTorneo(id).then(pedirPintado);
      /* LA FUENTE EN VIVO VA APARTE Y NO BLOQUEA: el calendario declarado
         se pinta apenas baja el archivo, y los horarios de hoy entran
         cuando llegan. Al revés, una fuente lenta dejaría la pantalla en
         blanco por algo que es una mejora. */
      cargarVivo(id, (planilla && planilla.zonaId) || '').then(pedirPintado);
    }
    if (typeof SGADD_APP !== 'undefined') {
      SGADD_APP.cargar().then(pedirPintado);
    }
  }

  /* Repintar solo si el DT sigue en la sección: dos cambios seguidos
     pintarían el fixture encima de otra pantalla. */
  function vigente() {
    try { return typeof currentSection === 'undefined' || currentSection === 'fixture'; }
    catch (e) { return true; }
  }

  return {
    /* motor */
    fechaISO, fechaLarga, mesLargo, mesDe, mesMas, claveCruce,
    normalizarCalendario, jugadosDelIndice, rivalDelTexto, unir, delEquipo, resultado,
    meses, mesPorDefecto, deMes, proximo, anterior, agenda, aniosAtipicos,
    mapaAlias, normalizarFuente, dedupFuente, sinEstructuralesCubiertos, estructuraTorneo,
    VENTANA_ESTRUCTURAL_DIAS, rondaCorta, bloqueEstructura, tabla, filaPartido,
    /* ui */
    html, pintar, montar, irAMes, agendaDeEquipo, cargarTorneo, cargarVivo, estado, vacio,
    chipEstado, transmisiones, avisoFuente, horaDe,
    calendarioDeFase, anotarFase, avisoFases, chipsFase,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_FIXTURE;
