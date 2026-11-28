/* ARCHIVO GENERADO · NO EDITAR ACÁ.
 *
 * Copia mecánica de js/sgadd-clasificacion.js, que es la fuente de verdad.
 * Existe porque Vercel despliega con raíz en `server/` y no sube el
 * resto del repo. Para regenerar:
 *
 *     node server/bin/sincronizar-compartido.js
 *
 * `test-backend.js` falla si este archivo difiere del original.
 */
/* =====================================================================
   SGADD · Sección CLASIFICACIÓN

   Dos mitades, como el resto del proyecto:

     · `SGADD_CLASIF` es el motor PURO —arma la tabla desde el índice y
       le cuelga la zona de cada puesto— y se testea desde Node.
     · Abajo va la UI, que usa `document` y se verifica en el navegador.

   ---------------------------------------------------------------------
   POR QUÉ EXISTE ESTE MÓDULO

   La tabla de posiciones vivía en la capa de datos vieja del index, en
   DOS funciones que calculaban lo mismo desde la misma hoja con
   agregaciones distintas —`renderStandingsTable` y
   `renderFullStandingsTable`— y solo una pintaba zonas. Esas zonas
   estaban HARDCODEADAS:

       if (pos <= 8) verde; else if (pos <= 10) amarillo; else rojo;

   Ocho a playoffs para todos los clientes, todas las categorías y todos
   los torneos, con verdes de Tailwind que además no sobreviven al
   papel. Ahora los cortes salen de `sgadd-config.js` y el cálculo sale
   del ÍNDICE, que ya viene scopeado al tramo.
   ===================================================================== */
const SGADD_CLASIF = (function () {
  'use strict';

  /* Los criterios de desempate que `ordenTabla` puede nombrar. `dir` es
     el sentido: -1 ordena de mayor a menor. `PC` es el único al revés —
     recibir menos puntos es mejor. */
  const CRITERIOS = {
    PCT: { dir: -1, valor: (r) => r.pct },
    PG:  { dir: -1, valor: (r) => r.pg },
    DIF: { dir: -1, valor: (r) => r.dif },
    PF:  { dir: -1, valor: (r) => r.pf },
    PC:  { dir:  1, valor: (r) => r.pc },
    /* Puntos de tabla a la argentina: 2 por ganado, 1 por perdido. Es
       OPT-IN — un club lo usa declarando `ordenTabla: ["PTS", …]`. El
       default sigue siendo PCT, porque cambiarlo reordenaría la tabla de
       los tres clientes sin que nadie lo pidiera. */
    PTS: { dir: -1, valor: (r) => r.puntos },
    /* El procedimiento oficial FIBA (punto 132). No es un criterio de
       cascada: `ordenar` lo resuelve aparte y entero. Está acá para que
       `ordenTabla: ["FIBA"]` se reconozca como un nombre válido. */
    FIBA: { dir: -1, valor: (r) => r.puntos, fiba: true },
  };
  const ORDEN_POR_DEFECTO = ['PCT', 'DIF', 'PF'];

  /* Los puntos que reparte cada partido. Van acá y no en la vista para
     que la columna, el criterio de orden y el badge digan lo mismo. */
  const PUNTOS_GANADO = 2;
  const PUNTOS_PERDIDO = 1;
  function puntosDeTabla(pg, pp) { return pg * PUNTOS_GANADO + pp * PUNTOS_PERDIDO; }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

/* =====================================================================
   PARTIDOS SIN ESTADÍSTICAS · la carga manual

   Cuando GES no registra el box score, el partido existió igual: cuenta
   para la tabla y no puede faltar. Pero NO puede entrar por donde entran
   los demás.

   POR QUÉ NO VAN AL ÍNDICE. `construirIndice()` alimenta TODO: eFG%,
   PACE, percentiles, bandas z, arquetipos, el grupo de pares. Un partido
   del que solo se sabe el marcador metido ahí produciría un equipo con
   PJ mayor y los mismos totales de tiro — o sea eFG% y PACE diluidos, y
   un jugador con menos minutos por partido sin haber faltado a ninguno.
   Serían números plausibles y falsos, que es lo que este proyecto no
   hace.

   Por eso viven aparte y se fusionan SOLO acá, sobre las filas ya
   armadas de la tabla. Lo que tocan es exactamente: PJ, PG, PP, PF, PC
   y el split local/visitante — de donde salen PCT, DIF y los puntos de
   tabla. Nada más.

   EL SCOPE ES club + categoría + TRAMO. Sin el tramo, un partido de la
   IDA contaría también en la VUELTA: las claves de `porTramo` ya son
   `TORNEO|FASE` y acá se usa la misma (punto 32).
   ===================================================================== */

  /** Normaliza como el resto del proyecto, para que matchee con el índice. */
  /* EL NORMALIZADOR ES EL DEL NÚCLEO, también en Node (punto 68). El
     servidor arma con este motor la tabla de la otra zona (punto 76), y con
     el respaldo de `toUpperCase` un manual de «ATENAS 'A' - MM» no cruzaba
     con el «ATENAS A» del índice: el partido quedaba afuera de la tabla. */
  let _nucleoNode = null;
  function claveDe(nombre) {
    try {
      if (typeof SGADD !== 'undefined' && SGADD.claveEquipo) return SGADD.claveEquipo(nombre);
      if (typeof require === 'function') {
        _nucleoNode = _nucleoNode || require('./sgadd-core.js');
        return _nucleoNode.claveEquipo(nombre);
      }
    } catch (e) { /* el núcleo puede no haber cargado */ }
    return String(nombre || '').trim().toUpperCase();
  }

  /**
   * Los partidos manuales de UN tramo, ya validados.
   *
   * Se descarta lo que no se puede contar: sin los dos equipos o sin los
   * dos marcadores no hay resultado, y un empate no existe en básquet —
   * dejarlo pasar daría un partido que no suma ni a ganados ni a
   * perdidos y descuadraría PJ contra PG+PP.
   */
  const TOTAL = '*TOTAL*';
  const esTramoTotal = (t) => String(t || '').toUpperCase() === TOTAL;

  function manualValido(p) {
    if (!p || typeof p !== 'object') return false;
    const pl = Number(p.puntosLocal), pv = Number(p.puntosVisitante);
    return !!String(p.local || '').trim() && !!String(p.visitante || '').trim()
      && isFinite(pl) && isFinite(pv) && pl !== pv;
  }

  function manualesDelTramo(mapa, torneo, fase) {
    if (!mapa || typeof mapa !== 'object') return [];
    const f = String(fase || '').toUpperCase();

    /* EL TOTAL NO ES UNA LLAVE MÁS: ES LA SUMA DE SUS TORNEOS.

       Un partido manual se carga en un tramo donde SE JUEGA —IDA,
       VUELTA— porque el sintético no es un torneo sino la suma de los
       reales. Con una búsqueda por llave exacta ese partido quedaba
       invisible justo en la vista que el panel abre por defecto (punto
       3 ter), o sea que el DT cargaba un resultado y la tabla que ve al
       entrar seguía sin contarlo.

       Se juntan SOLO los de la MISMA FASE, por el mismo motivo que el
       TOTAL derivado del núcleo no mezcla fases: sumar una regular con
       unos playoffs no significa nada.

       La llave sintética se sigue leyendo por RETROCOMPATIBILIDAD: hubo
       una ventana en la que el formulario dejaba caer ahí un partido
       (el destino por defecto era el tramo abierto en la barra, y el
       panel abre en TOTAL). Descartarla ahora borraría de la tabla
       partidos que el club ya cargó. */
    const claves = esTramoTotal(torneo)
      ? Object.keys(mapa).filter(k => k.toUpperCase().split('|')[1] === f)
      : [String(torneo || '').toUpperCase() + '|' + f];

    /* Un mismo `id` no se cuenta dos veces: si alguna vez un partido
       quedara en dos llaves de la misma fase, el TOTAL lo sumaría
       duplicado y PJ dejaría de cuadrar contra PG+PP. */
    const vistos = {};
    const out = [];
    claves.forEach(k => {
      const lista = mapa[k];
      if (!Array.isArray(lista)) return;
      lista.forEach(p => {
        if (!manualValido(p)) return;
        const id = p.id ? String(p.id) : null;
        if (id) { if (vistos[id]) return; vistos[id] = true; }
        out.push(p);
      });
    });
    return out;
  }

  /** Una fila vacía, para el equipo que SOLO tiene partidos manuales. */
  function filaVacia(clave, nombre) {
    return {
      clave: clave, nombre: nombre || clave,
      pj: 0, pg: 0, pp: 0, pct: 0, pf: 0, pc: 0, dif: 0,
      pfProm: 0, pcProm: 0,
      local: { pg: 0, pp: 0 }, visitante: { pg: 0, pp: 0 },
      manuales: 0, detalleManual: [],
    };
  }

  /**
   * Fusiona los partidos manuales sobre las filas de la tabla.
   *
   * Devuelve filas NUEVAS: no muta las que vienen del índice, que las
   * usan otras pantallas.
   */
  function fusionarManuales(base, manuales) {
    const filas = (base || []).map(f => Object.assign({}, f, {
      local: Object.assign({}, f.local),
      visitante: Object.assign({}, f.visitante),
      manuales: 0, detalleManual: [],
    }));
    if (!manuales || !manuales.length) {
      filas.forEach(recalcular);
      return filas;
    }

    const porClave = new Map();
    filas.forEach(f => porClave.set(claveDe(f.clave), f));
    const traer = (nombre) => {
      const k = claveDe(nombre);
      if (!porClave.has(k)) {
        /* Un equipo que SOLO tiene partidos manuales igual va a la tabla:
           si no, desaparece del torneo por no tener box score. */
        const nueva = filaVacia(k, String(nombre || '').trim());
        porClave.set(k, nueva);
        filas.push(nueva);
      }
      return porClave.get(k);
    };

    manuales.forEach(p => {
      const pl = Number(p.puntosLocal), pv = Number(p.puntosVisitante);
      const fl = traer(p.local), fv = traer(p.visitante);
      const ganaLocal = pl > pv;

      [[fl, pl, pv, ganaLocal, 'local', p.visitante],
       [fv, pv, pl, !ganaLocal, 'visitante', p.local]].forEach(([f, pro, con, gano, rol, rival]) => {
        f.pj += 1;
        f.pf += pro;
        f.pc += con;
        if (gano) { f.pg += 1; f[rol === 'local' ? 'local' : 'visitante'].pg += 1; }
        else { f.pp += 1; f[rol === 'local' ? 'local' : 'visitante'].pp += 1; }
        f.manuales += 1;
        /* El desglose que pide el badge: fecha, rol, rival y resultado. */
        f.detalleManual.push({
          fecha: p.fecha || null,
          rol: rol === 'local' ? 'Local' : 'Visitante',
          rival: String(rival || '').trim(),
          puntosPropios: pro,
          puntosRival: con,
          gano: !!gano,
        });
      });
    });

    filas.forEach(recalcular);
    return filas;
  }

  /* Lo derivado se recalcula DESPUÉS de sumar, nunca se suma: un
     porcentaje o una diferencia acumulados darían cualquier cosa. */
  function recalcular(f) {
    f.dif = f.pf - f.pc;
    f.pct = f.pj > 0 ? f.pg / f.pj : 0;
    f.pfProm = f.pj > 0 ? f.pf / f.pj : 0;
    f.pcProm = f.pj > 0 ? f.pc / f.pj : 0;
    f.puntos = puntosDeTabla(f.pg, f.pp);
  }

  /**
   * Una fila por equipo, con todo lo que las dos tablas necesitaban.
   *
   * NO recalcula nada que el índice ya tenga: `e.record` trae el récord,
   * `e.totales` los puntos a favor y en contra, y `e.split` el desglose
   * de local y visitante. Las dos funciones viejas rehacían esas tres
   * sumas a mano sobre la hoja cruda, cada una a su manera.
   */
  function filas(idx) {
    if (!idx || typeof idx.lista !== 'function') return [];
    return idx.lista().map((e) => {
      const rec = e.record || { ganados: 0, perdidos: 0, pj: 0 };
      const tot = e.totales || { propio: {}, rival: {} };
      const pf = num(tot.propio && tot.propio['PTS']);
      const pc = num(tot.rival && tot.rival['PTS']);
      const pj = num(rec.pj);
      const L = (e.split && e.split.LOCAL) || { ganados: 0, perdidos: 0 };
      const V = (e.split && e.split.VISITANTE) || { ganados: 0, perdidos: 0 };
      return {
        clave: e.clave,
        nombre: e.nombre || e.clave,
        pj: pj,
        pg: num(rec.ganados),
        pp: num(rec.perdidos),
        /* Sin partidos el porcentaje es 0 y no NaN: un equipo dado de
           alta que todavía no jugó tiene que entrar a la tabla igual. */
        pct: pj > 0 ? num(rec.ganados) / pj : 0,
        pf: pf,
        pc: pc,
        dif: pf - pc,
        pfProm: pj > 0 ? pf / pj : 0,
        pcProm: pj > 0 ? pc / pj : 0,
        local: { pg: num(L.ganados), pp: num(L.perdidos) },
        visitante: { pg: num(V.ganados), pp: num(V.perdidos) },
      };
    });
  }

  /**
   * Ordena por la lista de criterios, en cascada.
   *
   * Las dos funciones viejas ordenaban SOLO por `pct`, así que dos
   * equipos empatados quedaban en el orden en que Object.keys los
   * devolvía — o sea que podían intercambiarse entre repintados sin que
   * cambiara un solo dato. Con un torneo que define descenso por
   * posición eso no es un detalle cosmético.
   *
   * El último desempate es el NOMBRE: alfabético es arbitrario, pero es
   * estable y auditable, que es lo que hace falta cuando dos equipos
   * empatan en todo.
   */
  /* =====================================================================
     DESEMPATE FIBA (Reglamento Oficial, Apéndice D) · punto 132

     Se pide declarando `ordenTabla: ["FIBA"]`. Es TERMINAL: si la lista lo
     nombra, manda entero y los demás criterios de la lista no se usan
     (mezclar una cascada propia con el procedimiento FIBA daría un orden
     que ningún reglamento declara).

       D.1  puntos de tabla: 2 por ganado, 1 por perdido. El perdido por
            incomparecencia (0) NO se aplica: ni el libro ni la carga manual
            traen ese dato, y no se inventa — un W.O. suma 1 como cualquier
            derrota hasta que el dato exista.
       D.2  entre los empatados, una MINI-TABLA con SOLO los partidos entre
            ellos: puntos → diferencia → puntos a favor. Con dos equipos es
            el duelo directo.
       D.3  si un paso separa al grupo en subgrupos, cada subgrupo que siga
            empatado VUELVE A EMPEZAR desde la mini-tabla, con solo sus
            partidos entre ellos.
       D.4  si la mini-tabla no separa a nadie, el cociente GENERAL PF/PC
            (todos los partidos). Lo que sigue igual va por nombre: FIBA
            sortea, y un sorteo no se puede reproducir; el nombre sí.

     Los partidos sin estadísticas (punto 44) cuentan para la mini-tabla
     igual que en la tabla: son resultados.
     ===================================================================== */
  const DESEMPATES_FIBA = [
    { id: 'pts', texto: 'puntos entre los empatados', valor: (m) => m.pts },
    { id: 'dif', texto: 'diferencia entre los empatados', valor: (m) => m.pf - m.pc },
    { id: 'pf', texto: 'puntos a favor entre los empatados', valor: (m) => m.pf },
  ];

  /* El cociente con PC = 0 no es NaN ni un error: sin puntos recibidos el
     cociente es el mejor posible, salvo que tampoco haya hecho ninguno. */
  function cociente(f) {
    const pf = num(f.pf), pc = num(f.pc);
    if (pc > 0) return pf / pc;
    return pf > 0 ? Infinity : 0;
  }

  /**
   * Los resultados que la tabla cuenta, como pares: del índice (las dos
   * filas de un mismo partido, emparejadas por `__id` = FECHA + PARTIDO,
   * como `rivalDe` del núcleo) y de los manuales. Un partido cuyo rival no
   * está en el libro no se puede leer como duelo y queda afuera.
   */
  function partidosDeTabla(idx, manuales) {
    const out = [];
    if (idx && typeof idx.lista === 'function') {
      const porId = new Map();
      idx.lista().forEach((e) => (e.partidos || []).forEach((p) => {
        if (!p || !p.__id) return;
        if (!porId.has(p.__id)) porId.set(p.__id, []);
        porId.get(p.__id).push({ clave: claveDe(e.clave), pts: p['PTS'] });
      }));
      porId.forEach((l) => {
        if (l.length !== 2 || l[0].clave === l[1].clave) return;
        const pa = Number(l[0].pts), pb = Number(l[1].pts);
        if (!isFinite(pa) || !isFinite(pb) || pa === pb) return;
        out.push({ a: l[0].clave, b: l[1].clave, pa: pa, pb: pb });
      });
    }
    (manuales || []).forEach((p) => {
      if (!manualValido(p)) return;
      out.push({ a: claveDe(p.local), b: claveDe(p.visitante),
        pa: Number(p.puntosLocal), pb: Number(p.puntosVisitante) });
    });
    return out;
  }

  /** La mini-tabla de un grupo: solo los partidos entre sus miembros. */
  function miniTabla(grupo, partidos) {
    const m = new Map();
    grupo.forEach((f) => m.set(claveDe(f.clave), { pts: 0, pf: 0, pc: 0, pj: 0 }));
    (partidos || []).forEach((p) => {
      const a = m.get(p.a), b = m.get(p.b);
      if (!a || !b || p.a === p.b) return;
      a.pj++; b.pj++;
      a.pf += p.pa; a.pc += p.pb; b.pf += p.pb; b.pc += p.pa;
      a.pts += p.pa > p.pb ? PUNTOS_GANADO : PUNTOS_PERDIDO;
      b.pts += p.pb > p.pa ? PUNTOS_GANADO : PUNTOS_PERDIDO;
    });
    return m;
  }

  /** Parte un grupo por un valor, de mayor a menor. */
  function partir(grupo, valor) {
    const porValor = new Map();
    grupo.forEach((f) => {
      const v = valor(f);
      const k = v === Infinity ? 'inf' : String(v);
      if (!porValor.has(k)) porValor.set(k, { v: v, filas: [] });
      porValor.get(k).filas.push(f);
    });
    return Array.from(porValor.values()).sort((x, y) => (y.v === x.v ? 0 : (y.v > x.v ? 1 : -1)))
      .map((x) => x.filas);
  }

  function marcar(subgrupos, texto) {
    subgrupos.forEach((s) => { if (s.length === 1) s[0].desempate = texto; });
  }

  /* D.2 a D.4 sobre UN grupo empatado en puntos de tabla. */
  function desempatarFiba(grupo, partidos) {
    if (grupo.length <= 1) return grupo;
    const mini = miniTabla(grupo, partidos);
    const de = (f) => mini.get(claveDe(f.clave));
    for (let i = 0; i < DESEMPATES_FIBA.length; i++) {
      const c = DESEMPATES_FIBA[i];
      const subs = partir(grupo, (f) => c.valor(de(f)));
      if (subs.length > 1) {
        const texto = grupo.length === 2 && c.id === 'pts' ? 'duelo directo' : c.texto;
        marcar(subs, texto);
        /* D.3: el subgrupo que sigue empatado vuelve a empezar, solo con
           sus partidos entre ellos. */
        return [].concat.apply([], subs.map((s) => desempatarFiba(s, partidos)));
      }
    }
    const porCociente = partir(grupo, cociente);
    if (porCociente.length > 1) {
      marcar(porCociente, 'cociente PF/PC general');
      return [].concat.apply([], porCociente.map((s) => desempatarFiba(s, partidos)));
    }
    return grupo.slice().sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)))
      .map((f) => { f.desempate = 'empate total · orden por nombre'; return f; });
  }

  /** El orden FIBA completo: D.1 y, dentro de cada empate, D.2-D.4. */
  function ordenarFiba(lista, partidos) {
    const copia = lista.slice();
    copia.forEach((f) => { delete f.desempate; });
    return [].concat.apply([], partir(copia, (f) => num(f.puntos))
      .map((g) => desempatarFiba(g, partidos)));
  }

  const usaFiba = (orden) => Array.isArray(orden)
    && orden.some((id) => String(id).toUpperCase() === 'FIBA');

  function ordenar(lista, orden, partidos) {
    if (usaFiba(orden)) return ordenarFiba(lista, partidos || []);
    const crits = (Array.isArray(orden) && orden.length ? orden : ORDEN_POR_DEFECTO)
      .map((id) => CRITERIOS[String(id).toUpperCase()])
      .filter(Boolean);
    const usar = crits.length ? crits : ORDEN_POR_DEFECTO.map((id) => CRITERIOS[id]);
    return lista.slice().sort((a, b) => {
      for (let i = 0; i < usar.length; i++) {
        const c = usar[i];
        const d = (c.valor(a) - c.valor(b)) * c.dir;
        if (d !== 0) return d;
      }
      return String(a.nombre).localeCompare(String(b.nombre));
    });
  }

  /* =====================================================================
     ARRASTRE DE PUNTOS · punto 133

     Un tramo puede arrancar con un porcentaje de los PUNTOS DE TABLA que
     cada equipo hizo en otro (la Clausura de Bahía Blanca arranca con el
     50 % de la fase regular del Apertura). El formato lo declara
     (`arrastre` en `SGADD_CONFIG`); acá solo se SUMA.

     Tres reglas:
       - el origen aporta SUS puntos propios (2 por ganado, 1 por perdido,
         con sus partidos manuales). Si el origen a su vez arrastraba de
         otro, eso NO se encadena: el reglamento habla de lo que se sumó
         en esa fase, no de lo que se arrastró a ella;
       - la tabla con arrastre se ordena por PUNTOS. Si el orden declarado
         no los nombra (ni PTS ni FIBA), se antepone PTS y la pantalla lo
         dice (`ordenConArrastre`): ordenar por porcentaje ignoraría el
         arrastre entero;
       - lo que NO cambia: PJ, PG, PP, PF, PC, la diferencia, el porcentaje
         y la mini-tabla FIBA, que son de los partidos de ESTE tramo. El
         arrastre entra solo al total de puntos (D.1).
     ===================================================================== */
  function redondear2(v) { return Math.round(v * 100) / 100; }

  /** `filasOrigen` (las de `tabla()` del tramo de origen) → el arrastre. */
  function puntosArrastre(filasOrigen, porcentaje, faseOrigen) {
    const pct = Number(porcentaje);
    const porClave = {};
    if (!isFinite(pct) || pct <= 0) return null;
    (filasOrigen || []).forEach((f) => {
      if (!f || f.sinPartidos) return;
      const base = puntosDeTabla(num(f.pg), num(f.pp));
      porClave[claveDe(f.clave)] = { base: base, puntos: redondear2(base * pct / 100),
        nombre: f.nombre || f.clave };
    });
    return { faseOrigen: faseOrigen || null, porcentaje: pct, porClave: porClave };
  }

  /** El orden que de verdad se usa con un arrastre activo. */
  function ordenConArrastre(orden, arrastre) {
    const o = Array.isArray(orden) && orden.length ? orden.slice() : ORDEN_POR_DEFECTO.slice();
    if (!arrastre || !arrastre.porClave) return o;
    const nombra = o.some((id) => ['PTS', 'FIBA'].indexOf(String(id).toUpperCase()) !== -1);
    return nombra ? o : ['PTS'].concat(o);
  }

  /** Suma el arrastre a filas YA fusionadas (copias). Los equipos que solo
      están en el origen entran con 0 PJ y sus puntos arrastrados. */
  function aplicarArrastre(filasT, arrastre) {
    if (!arrastre || !arrastre.porClave) return filasT;
    const porClave = new Map();
    filasT.forEach((f) => porClave.set(claveDe(f.clave), f));
    Object.keys(arrastre.porClave).forEach((k) => {
      if (porClave.has(k)) return;
      const nueva = filaVacia(k, arrastre.porClave[k].nombre);
      recalcular(nueva);
      nueva.soloArrastre = true;
      porClave.set(k, nueva);
      filasT.push(nueva);
    });
    filasT.forEach((f) => {
      const a = arrastre.porClave[claveDe(f.clave)];
      f.puntosPropios = f.puntos;
      f.arrastre = a ? a.puntos : 0;
      f.puntos = redondear2(f.puntosPropios + f.arrastre);
    });
    return filasT;
  }

  /**
   * La tabla completa: filas ordenadas, con puesto y zona.
   *
   * `formato` es lo que devuelve `SGADD_CONFIG.formatoDeTramo()`. Si
   * viene null —el club no configuró nada, o el tramo apaga las zonas—
   * la tabla sale igual, sin colores. Es la regla de siempre: la config
   * es opcional y su ausencia no puede dejar la pantalla vacía.
   */
  function tabla(idx, opciones) {
    const o = opciones || {};
    const orden = ordenConArrastre(o.orden || (o.config && o.config.ordenTabla) || ORDEN_POR_DEFECTO,
      o.arrastre);
    /* LOS MANUALES SE FUSIONAN ACÁ, y solo acá: es el único punto por el
       que pasan las dos tablas (la sección y el resumen de Principal),
       así que no pueden mostrar totales distintos. Sin `manuales` la
       fusión igual corre, porque es la que calcula `puntos`. */
    const conManuales = aplicarArrastre(fusionarManuales(filas(idx), o.manuales || []), o.arrastre);
    const filasOrdenadas = ordenar(conManuales, orden,
      usaFiba(orden) ? partidosDeTabla(idx, o.manuales || []) : null);
    const total = filasOrdenadas.length;
    const zonaDe = (typeof SGADD_CONFIG !== 'undefined' && o.formato)
      ? (p) => SGADD_CONFIG.zonaDePuesto(o.formato, p, total)
      : () => null;
    const conPuesto = filasOrdenadas.map((r, i) => {
      r.puesto = i + 1;
      r.zona = zonaDe(r.puesto);
      return r;
    });
    return conPuesto.concat(sinPartidos(conPuesto, o.inscriptos, total));
  }

  /* LOS INSCRIPTOS QUE NO DEBUTARON VAN AL PIE (punto 93).

     Con 0 PJ y en orden alfabético, DESPUÉS de los que jugaron: ordenados
     con los demás, un 0-0 con diferencia 0 quedaría arriba de un 0-3 y la
     tabla diría algo que no pasó. Las zonas y la leyenda se calculan
     sobre los que jugaron —igual que antes de este punto— y estas filas
     no llevan zona: pintar de «descenso» a un equipo que no jugó sería
     inventar un resultado. */
  function sinPartidos(conPuesto, inscriptos, total) {
    if (!Array.isArray(inscriptos) || !inscriptos.length) return [];
    const hay = new Set(conPuesto.map(f => claveDe(f.clave)));
    return inscriptos
      /* Un equipo que solo tiene partidos manuales ya está en la tabla, y
         puede estar con un alias: se mira contra todas sus claves. */
      .filter(i => i && i.nombre && ![i.clave || i.nombre].concat(i.claves || [])
        .some(k => hay.has(claveDe(k))))
      .map(i => Object.assign(filaVacia(claveDe(i.clave || i.nombre), i.nombre), { sinPartidos: true }))
      .map(f => { recalcular(f); return f; })
      .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)))
      .map((f, j) => { f.puesto = total + j + 1; f.zona = null; return f; });
  }

  /* =====================================================================
     EL PJ DE LA TABLA ES EL PJ DE TODA LA APP

     La tabla de posiciones suma los partidos sin estadísticas (`tabla` →
     `fusionarManuales`); la tarjeta de la sección Equipos mostraba el
     `pj` del ÍNDICE, que solo cuenta los partidos con box score. Mismo
     equipo, dos números: 7 PJ en la tabla y 6 en su tarjeta.

     El `pj` del índice NO se toca, y es a propósito: es el tamaño de
     muestra de los promedios, del PJ mediano y de la muestra suficiente
     (punto 4), y un partido del que solo se sabe el marcador no puede
     entrar ahí (punto 44). Lo que se unifica es lo que se MUESTRA como
     partidos jugados: sale de la misma fusión que la tabla, así que no
     pueden volver a divergir.
     ===================================================================== */

  /** Las filas de la tabla, con los manuales ya sumados, por equipo. */
  function filasPorEquipo(idx, manuales) {
    const m = new Map();
    fusionarManuales(filas(idx), manuales || []).forEach(f => m.set(f.clave, f));
    return m;
  }

  /**
   * La lista de equipos con el PJ de la tabla al lado (`pjTabla`) y los
   * partidos sin estadísticas de cada uno (`manuales`). Devuelve COPIAS:
   * el `pj` de cada equipo sigue siendo el del índice, que es la muestra.
   */
  function conPjDeTabla(lista, mapa) {
    return (lista || []).map((e) => {
      const f = mapa && e ? mapa.get(e.clave) : null;
      return f ? Object.assign({}, e, { pjTabla: f.pj, manuales: f.manuales || 0 }) : e;
    });
  }

  /**
   * El récord de local y de visitante con los partidos sin estadísticas,
   * igual que las columnas PG L / PP L / PG V / PP V de la tabla. Los
   * puntos del split son TOTALES (`agregarPartidos`), así que los del
   * partido manual se suman sin mezclar escalas.
   */
  function condicionConManuales(split, fila) {
    const base = (s) => ({
      ganados: num(s && s.ganados), perdidos: num(s && s.perdidos), pj: num(s && s.pj),
      ptsFavor: num(s && s.ptsFavor), ptsContra: num(s && s.ptsContra), manuales: 0,
    });
    const out = { LOCAL: base(split && split.LOCAL), VISITANTE: base(split && split.VISITANTE) };
    ((fila && fila.detalleManual) || []).forEach((d) => {
      const c = out[d.rol === 'Local' ? 'LOCAL' : 'VISITANTE'];
      c.pj += 1;
      c.manuales += 1;
      if (d.gano) c.ganados += 1; else c.perdidos += 1;
      c.ptsFavor += num(d.puntosPropios);
      c.ptsContra += num(d.puntosRival);
    });
    return out;
  }

  /* Una fecha `AAAA-MM-DD` como medianoche LOCAL: es como el núcleo lee
     las de la planilla (`Date(2026,4,5)`), y comparar una UTC contra una
     local correría un partido de día en la zona horaria de acá. */
  function aTiempo(f) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '').trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const t = Date.parse(f);
    return isFinite(t) ? t : null;
  }

  /**
   * LA RACHA CON LOS PARTIDOS SIN ESTADÍSTICAS.
   *
   * El núcleo la calcula sobre los partidos con box score (`e.racha`), así
   * que un partido cargado a mano no la cortaba ni la estiraba: la ficha
   * decía «2 ganados al hilo» con una derrota del sábado cargada a mano.
   *
   * Se ordena como el núcleo —por fecha, los partidos sin fecha al final
   * en su orden— y los manuales entran en SU fecha. Sin manuales da
   * exactamente la racha del núcleo. Con dos en el mismo día va primero
   * el que tiene box score.
   */
  function rachaConManuales(partidos, manuales) {
    const lista = [];
    (partidos || []).forEach((p, i) => {
      const r = String((p && p['RESULTADO']) || '').trim().toUpperCase();
      if (!r) return;
      const f = p.__fecha;
      const t = f instanceof Date ? f.getTime() : (f ? Number(f) : null);
      lista.push({ t: isFinite(t) ? t : null, k: 0, i: i, r: r });
    });
    (manuales || []).forEach((d, j) => {
      if (!d) return;
      lista.push({ t: aTiempo(d.fecha), k: 1, i: j, r: d.gano ? 'GANADO' : 'PERDIDO' });
    });
    lista.sort((a, b) => {
      if (a.t !== null && b.t !== null) return (a.t - b.t) || (a.k - b.k) || (a.i - b.i);
      if (a.t !== null) return -1;
      if (b.t !== null) return 1;
      return (a.k - b.k) || (a.i - b.i);
    });
    let n = 0, tipo = null;
    for (let x = lista.length - 1; x >= 0; x--) {
      if (tipo === null) { tipo = lista[x].r; n = 1; }
      else if (lista[x].r === tipo) n++;
      else break;
    }
    return tipo ? { tipo: tipo, n: n } : null;
  }

  /* =====================================================================
     EL MOVIMIENTO EN LA TABLA (2026-11-28) · ▲N / ▼N / –

     Contra QUÉ tabla: la del libro no trae número de fecha (PARTIDO es
     «A vs B»), así que «la fecha anterior» se define por calendario: la
     tabla con los partidos jugados hasta SEIS días antes del último
     partido del tramo. Con fechas semanales eso es la jornada anterior
     aunque se juegue de viernes a lunes (el lunes − 6 es martes); con dos
     partidos por semana es el movimiento de la última semana. La fecha de
     corte viaja al tooltip, así que siempre se sabe contra qué se compara.

     Se recalcula con las MISMAS reglas que la tabla de hoy (orden, FIBA,
     manuales y arrastre): un movimiento por cambio de criterio no sería
     un movimiento.

     Sin dato honesto no hay columna: si algún partido no tiene fecha, o si
     antes del corte no se jugó nada, devuelve null. Un equipo que antes
     del corte no había jugado queda sin movimiento (null), no con «–».
     ===================================================================== */
  const DIA = 24 * 60 * 60 * 1000;
  const DIAS_JORNADA = 6;

  function tiempoDe(f) {
    if (f instanceof Date) { const t = f.getTime(); return isFinite(t) ? t : null; }
    if (typeof f === 'number') return isFinite(f) ? f : null;
    return f ? aTiempo(f) : null;
  }

  /** Un índice mínimo (lo que leen `filas` y `partidosDeTabla`) con los
      partidos hasta `corte`. Los cortes salen del mismo `agregarPartidos`
      del núcleo, así que se suman igual que la tabla completa. */
  function idxHasta(idx, corte) {
    const cond = (p) => String((p && p['CONDICION']) || '').trim().toUpperCase();
    const lista = idx.lista().map((e) => {
      const ps = (e.partidos || []).filter((p) => tiempoDe(p.__fecha) <= corte);
      const a = idx.agregarPartidos(e.clave, ps);
      return {
        clave: e.clave, nombre: e.nombre, partidos: ps,
        record: { ganados: a.ganados, perdidos: a.perdidos, pj: a.pj },
        totales: { propio: a.propio, rival: a.rival },
        split: {
          LOCAL: idx.agregarPartidos(e.clave, ps.filter((p) => cond(p) === 'LOCAL')),
          VISITANTE: idx.agregarPartidos(e.clave, ps.filter((p) => cond(p) === 'VISITANTE')),
        },
      };
    }).filter((e) => e.partidos.length);
    return { lista: () => lista };
  }

  /**
   * El puesto de cada equipo en la tabla de la jornada anterior.
   * → { corte: Date, porClave: Map(claveDe → puesto) } o null.
   */
  function tablaPrevia(idx, opciones) {
    const o = opciones || {};
    if (!idx || typeof idx.lista !== 'function' || typeof idx.agregarPartidos !== 'function') return null;
    const manuales = o.manuales || [];
    let ultimo = null, sinFecha = false;
    const ver = (t) => { if (t === null) sinFecha = true; else if (ultimo === null || t > ultimo) ultimo = t; };
    idx.lista().forEach((e) => (e.partidos || []).forEach((p) => ver(tiempoDe(p && p.__fecha))));
    manuales.forEach((p) => { if (manualValido(p)) ver(tiempoDe(p.fecha)); });
    if (sinFecha || ultimo === null) return null;
    const corte = ultimo - DIAS_JORNADA * DIA;
    const previo = idxHasta(idx, corte);
    const manPrev = manuales.filter((p) => manualValido(p) && tiempoDe(p.fecha) <= corte);
    if (!previo.lista().length && !manPrev.length) return null;
    const filasPrev = tabla(previo, { orden: o.orden, config: o.config, manuales: manPrev,
      arrastre: o.arrastre });
    const porClave = new Map();
    /* Con arrastre, el que todavía no había jugado igual tenía puesto (sus
       puntos arrastrados): esa tabla es la que se vio, y contra ella se mide. */
    filasPrev.forEach((f) => { if (!f.sinPartidos) porClave.set(claveDe(f.clave), f.puesto); });
    if (!porClave.size) return null;
    return { corte: new Date(corte), porClave: porClave };
  }

  /**
   * Marca en cada fila (copia) `puestoPrevio` y `movimiento` (positivo =
   * subió). Sin tabla previa devuelve las filas tal cual y `null` en ambos.
   */
  function conMovimiento(filasHoy, previa) {
    return (filasHoy || []).map((f) => {
      const prev = previa && !f.sinPartidos ? previa.porClave.get(claveDe(f.clave)) : undefined;
      return Object.assign({}, f, {
        puestoPrevio: prev === undefined ? null : prev,
        movimiento: prev === undefined ? null : prev - f.puesto,
      });
    });
  }

  return { CRITERIOS, ORDEN_POR_DEFECTO, filas, ordenar, tabla,
           tablaPrevia, conMovimiento, idxHasta, DIAS_JORNADA,
           filasPorEquipo, conPjDeTabla, condicionConManuales, rachaConManuales,
           fusionarManuales, manualesDelTramo, puntosDeTabla, esTramoTotal,
           PUNTOS_GANADO, PUNTOS_PERDIDO,
           partidosDeTabla, miniTabla, ordenarFiba, usaFiba, cociente,
           puntosArrastre, ordenConArrastre, aplicarArrastre };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_CLASIF;


/* =====================================================================
   UI · la sección Clasificación
   ===================================================================== */

/* El formato de competencia vigente para el tramo abierto. Un solo lugar
   lo resuelve: si cada consumidor volviera a leer el JSON del club y a
   componer la clave TORNEO|FASE, tarde o temprano uno se queda viejo. */
/* =====================================================================
   DE DÓNDE SALEN LOS PARTIDOS MANUALES

   Del catálogo publicado, con la misma cascada y el mismo scope que las
   zonas: club → categoría → tramo. Se resuelve en UN solo lugar porque
   lo consumen dos tablas —la sección y el resumen de Principal— y dos
   resolvedores darían dos totales para el mismo equipo.
   ===================================================================== */
/* `torneo` y `fase` son OPCIONALES y por defecto el tramo abierto: la
   llave de playoffs (sgadd-fases.js) necesita la tabla de la fase REGULAR
   con sus manuales mientras el DT mira los octavos. */
function clasifManualesVigentes(torneo, fase) {
  try {
    if (typeof SGADD_CLIENTES === 'undefined' || !SGADD_CLIENTES.estado) return [];
    const clubId = SGADD_CONFIG.clubActivo();
    const club = (SGADD_CLIENTES.estado.clubes || []).filter(c => c.slug === clubId || c.id === clubId)[0];
    if (!club || !club.partidosManuales) return [];
    /* Por el slug del catálogo o, de respaldo, por el id de planilla del
       JSON: son las dos claves con las que se guardaron (`deCategoria`). */
    const mapa = SGADD_CONFIG.deCategoria
      ? SGADD_CONFIG.deCategoria(club.partidosManuales)
      : club.partidosManuales[SGADD_CONFIG.categoriaActiva()];
    if (!mapa) return [];
    const st = SGADD_APP.estado;
    return SGADD_CLASIF.manualesDelTramo(mapa, torneo || st.torneo, fase || st.fase);
  } catch (e) { return []; }   // es una mejora, no una dependencia dura
}

/* LAS FILAS DE LA TABLA DEL TRAMO ABIERTO, por equipo. La usan la
   sección Equipos (tarjetas, ficha, local/visitante), el picker de
   Jugadores y los rankings, para mostrar el MISMO PJ que la tabla. */
function clasifFilasVigentes(idx) {
  /* En una MUESTRA (punto 139) los partidos sin estadísticas no se suman:
     son de la temporada y el recorte no sabe cuáles caen en la ventana. */
  try { return SGADD_CLASIF.filasPorEquipo(idx, (idx && idx.__muestra) ? [] : clasifManualesVigentes()); }
  catch (e) { return new Map(); }
}

function clasifFilaDe(idx, clave) {
  return clasifFilasVigentes(idx).get(clave) || null;
}

/** La lista para un picker de equipos, con el PJ de la tabla. */
function clasifConPjDeTabla(idx, lista) {
  return SGADD_CLASIF.conPjDeTabla(lista, clasifFilasVigentes(idx));
}

/** La racha de un equipo con los partidos sin estadísticas del tramo. */
function clasifRachaDe(idx, e) {
  if (!e) return null;
  const f = clasifFilaDe(idx, e.clave);
  return SGADD_CLASIF.rachaConManuales(e.partidos, f ? f.detalleManual : []);
}

/**
 * El badge amarillo de «partidos sin registro de estadísticas».
 *
 * Va en la fila de la tabla y en la ficha del equipo. El desglose
 * —fecha, rol, rival y resultado— viaja en el `title` para que también
 * se lea con el teclado y en el papel, donde no hay hover.
 */
function clasifBadgeManual(fila) {
  const n = (fila && fila.manuales) || 0;
  if (!n) return '';
  const det = (fila.detalleManual || []).map(d =>
    (d.fecha ? SGADD_UI.esc(String(d.fecha)) + ' · ' : '')
    + d.rol + ' vs ' + SGADD_UI.esc(d.rival)
    + ' · ' + d.puntosPropios + '-' + d.puntosRival
    + ' (' + (d.gano ? 'ganado' : 'perdido') + ')').join('\n');
  const texto = 'Este equipo cuenta con ' + n + ' partido'
    + (n === 1 ? '' : 's') + ' sin registro de estadísticas.';
  return '<span class="badge-manual" title="' + SGADD_UI.esc(texto + '\n\n' + det) + '"'
    + ' tabindex="0" role="note" aria-label="' + SGADD_UI.esc(texto) + '">⚠ ' + n + '</span>';
}

/** El banner, para la ficha del equipo (donde hay lugar para la frase). */
function clasifBannerManual(fila) {
  const n = (fila && fila.manuales) || 0;
  if (!n) return '';
  const filas = (fila.detalleManual || []).map(d => `<li>
      <span class="font-mono">${d.fecha ? SGADD_UI.esc(String(d.fecha)) : '—'}</span>
      · ${d.rol} vs <b>${SGADD_UI.esc(d.rival)}</b>
      · <span class="font-mono">${d.puntosPropios}-${d.puntosRival}</span>
      ${d.gano ? '✓' : '✗'}</li>`).join('');
  return `<details class="aviso-manual rounded-lg px-3 py-2 mb-4 text-xs">
    <summary class="cursor-pointer">⚠ Este equipo cuenta con ${n} partido${n === 1 ? '' : 's'}
      sin registro de estadísticas.</summary>
    <p class="mt-2 opacity-80">Cuentan para la tabla —resultado, diferencia y puntos— pero
      no para las métricas: no tienen box score, así que no entran a eFG%, PACE ni a nada
      de jugadores.</p>
    <ul class="mt-2 space-y-1">${filas}</ul>
  </details>`;
}

function clasifFormatoVigente(torneo, fase) {
  if (typeof SGADD_CONFIG === 'undefined') return { config: null, formato: null, origen: 'ninguno' };
  const cfgClub = (typeof CLUB !== 'undefined' && CLUB.cfg) ? CLUB.cfg : null;
  const st = torneo || fase ? { torneo: torneo || SGADD_APP.estado.torneo, fase: fase || SGADD_APP.estado.fase }
    : SGADD_APP.estado;
  /* `resolver()` y NO `parsear()`: el segundo se come el override local
     y la tabla seguiría pintando el corte viejo después de que el DT lo
     cambió desde Configuración, sin ningún síntoma. */
  return SGADD_CONFIG.resolver(cfgClub, st.torneo, st.fase);
}

/* =====================================================================
   LAS REGLAS DE UN TRAMO, EN UN SOLO LUGAR (punto 133)

   Formato (zonas), orden de desempate y arrastre de puntos. Las usan la
   sección, el resumen de Principal y la llave de playoffs (que necesita
   la tabla de la Clausura CON su arrastre para saber quién es el 7°).

   EL ORDEN ES EL DEL BLOQUE QUE MANDA EN LA CATEGORÍA. Antes se leía
   `config.ordenTabla`, el del CLUB: con el desempate FIBA publicado
   «solo para esta categoría» (`porCategoria`), la tabla seguía ordenando
   por porcentaje, sin ningún síntoma. `resolver()` ya devolvía el bloque
   correcto; faltaba leerlo.
   ===================================================================== */
const _clasifIndices = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
/** El índice de UN tramo del libro abierto, cacheado por hojas. */
function clasifIndiceDeTramo(torneo, fase) {
  const st = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) || {};
  const hojas = st.hojas;
  const k = String(torneo || '').toUpperCase() + '|' + String(fase || '').toUpperCase();
  if (st.idx && String(st.torneo || '').toUpperCase() + '|' + String(st.fase || '').toUpperCase() === k) return st.idx;
  if (!hojas || typeof SGADD === 'undefined') return null;
  let mapa = _clasifIndices ? _clasifIndices.get(hojas) : null;
  if (!mapa) { mapa = {}; if (_clasifIndices) _clasifIndices.set(hojas, mapa); }
  if (mapa[k] !== undefined) return mapa[k];
  const existe = SGADD.combinacionesTorneoFase(hojas)
    .some(t => (t.torneo || '') + '|' + t.fase === k && !t.agregado);
  mapa[k] = existe ? SGADD.construirIndice(hojas, { fase: String(fase).toUpperCase(),
    torneo: String(torneo).toUpperCase() }) : null;
  return mapa[k];
}

/** El arrastre de un tramo, ya calculado sobre la tabla de su origen, o
    `{ declarado, sinOrigen }` si el libro todavía no trae el origen. */
function clasifArrastreDeTramo(bloque, torneo, fase) {
  if (typeof SGADD_CONFIG === 'undefined' || !SGADD_CONFIG.arrastreDeTramo || !bloque) return null;
  const decl = SGADD_CONFIG.arrastreDeTramo(bloque, torneo, fase);
  if (!decl) return null;
  const partes = decl.faseOrigen.split('|');
  const idxO = clasifIndiceDeTramo(partes[0], partes[1]);
  if (!idxO) return { declarado: decl, sinOrigen: true, porClave: null };
  /* El origen aporta los puntos que SUMÓ JUGANDO, con sus partidos
     manuales y SIN su propio arrastre: no se encadena. */
  const filasO = SGADD_CLASIF.tabla(idxO, { manuales: clasifManualesVigentes(partes[0], partes[1]) });
  return Object.assign(SGADD_CLASIF.puntosArrastre(filasO, decl.porcentaje, decl.faseOrigen) || {},
    { declarado: decl });
}

function clasifReglasDeTramo(torneo, fase) {
  const r = clasifFormatoVigente(torneo, fase);
  const st = (typeof SGADD_APP !== 'undefined' && SGADD_APP.estado) || {};
  const t = torneo || st.torneo, f = fase || st.fase;
  const bloque = (r && (r.bloque || r.config)) || null;
  const arrastre = clasifArrastreDeTramo(bloque, t, f);
  const base = (bloque && bloque.ordenTabla) || SGADD_CLASIF.ORDEN_POR_DEFECTO;
  return {
    formato: (r && r.formato) || null,
    config: (r && r.config) || null,
    bloque: bloque,
    arrastre: arrastre,
    orden: SGADD_CLASIF.ordenConArrastre(base, arrastre && arrastre.porClave ? arrastre : null),
    ordenDeclarado: base,
    /* De dónde salieron las reglas: 'local' es un borrador guardado en
       ESTE navegador, que le gana a lo publicado (ver `clasifAvisoBorrador`). */
    origen: (r && r.origen) || 'ninguno',
  };
}

/** La tabla de UN tramo con todas sus reglas: la misma de Clasificación. */
function clasifTablaDeTramo(torneo, fase) {
  const idx = clasifIndiceDeTramo(torneo, fase);
  if (!idx) return null;
  const r = clasifReglasDeTramo(torneo, fase);
  return SGADD_CLASIF.tabla(idx, { orden: r.orden, formato: r.formato,
    manuales: clasifManualesVigentes(torneo, fase),
    arrastre: r.arrastre && r.arrastre.porClave ? r.arrastre : null });
}

function clasifCartel(txt, tono) {
  const c = tono === 'error' ? 'text-red-400' : 'text-muted';
  return `<div class="card rounded-xl p-8 border border-hairline text-center ${c} text-sm">${SGADD_UI.esc(txt)}</div>`;
}

/* EL ESCUDO DE LA TABLA DE POSICIONES.

   Va entre el puesto y el nombre, dentro de la MISMA celda del nombre y
   no en una columna propia: una columna mas empuja la tabla a lo ancho, y
   en celular la tabla ya scrollea. Asi el escudo viaja pegado al nombre y
   la cantidad de columnas no cambia.

   SIN ESCUDO RESUELTO VAN LAS INICIALES, no un hueco. Es lo que pasa
   siempre que el manifiesto de logos no se pueda leer —abriendo el panel
   como `file://`, por ejemplo— y es la misma decision que ya tomaron el
   scouting y el scatter de Principal (punto 7.5).

   El tamaño es chico a proposito: la tabla tiene doce filas y el escudo
   es una ayuda para encontrar la propia, no el protagonista. */
function clasifEscudo(nombre) {
  const url = (typeof LOGOS !== 'undefined' && LOGOS.getUrl) ? LOGOS.getUrl(nombre) : null;
  if (url) {
    return '<img src="' + SGADD_UI.esc(url) + '" alt="" loading="lazy" ' +
      'class="w-5 h-5 object-contain shrink-0">';
  }
  /* Las iniciales salen de LOGOS, no de una fórmula propia: es la misma
     insignia que ya usan el scouting, el scatter y los PDF, y dos
     implementaciones terminan dando insignias distintas para el mismo
     club. */
  const ini = (typeof LOGOS !== 'undefined' && LOGOS.iniciales)
    ? LOGOS.iniciales(nombre)
    : String(nombre || '?').trim().slice(0, 2).toUpperCase();
  return '<span class="w-5 h-5 shrink-0 rounded-full bg-surface2 text-muted ' +
    'text-[9px] font-display inline-flex items-center justify-center">' +
    SGADD_UI.esc(ini) + '</span>';
}

/**
 * La tabla, en HTML. La usan la sección y el resumen de Principal.
 *
 * `columnas` decide el ancho del cuadro: 'completa' trae el desglose de
 * local y visitante, 'resumida' se queda con lo que entra en la pantalla
 * de entrada sin scrollear. Es la única diferencia entre las dos vistas
 * que antes justificaba tener dos funciones enteras duplicadas.
 */
/** «15/11», la fecha de corte del movimiento, en hora local. */
function clasifFechaCorta(d) {
  if (!(d instanceof Date) || !isFinite(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0');
  return dd + '/' + mm;
}

function clasifTablaHTML(idx, opciones) {
  const o = opciones || {};
  /* El formato y el orden se resuelven UNA vez arriba y bajan por
     `opciones`. Si cada consumidor los volviera a resolver, el resumen de
     Principal y la seccion podrian ordenar distinto y mostrar dos tablas
     que se contradicen. */
  const vig = (o.formato !== undefined || o.orden !== undefined)
    ? { formato: o.formato || null, orden: null, arrastre: null } : clasifReglasDeTramo();
  const formato = o.formato !== undefined ? o.formato : vig.formato;
  const orden = o.orden || vig.orden || null;
  /* El arrastre (punto 133): si el que llama no lo pasa, se resuelve con
     el resto de las reglas del tramo abierto. */
  const arrastre = o.arrastre !== undefined ? o.arrastre
    : (vig.arrastre && vig.arrastre.porClave ? vig.arrastre : null);
  /* Si el que llama no los pasa, se resuelven acá: así el resumen de
     Principal y la sección muestran lo mismo sin que cada uno se acuerde. */
  const manuales = o.manuales !== undefined ? o.manuales : clasifManualesVigentes();
  /* Los inscriptos que no debutaron (punto 93), con el mismo criterio: si
     el que llama no los pasa, se resuelven acá. */
  const inscriptos = o.inscriptos !== undefined ? o.inscriptos
    : (typeof inscriptosFaltantes === 'function' ? inscriptosFaltantes(idx) : []);
  const filasBase = SGADD_CLASIF.tabla(idx, { formato: formato, orden: orden, manuales: manuales,
    inscriptos: inscriptos, arrastre: arrastre });
  /* EL MOVIMIENTO (2026-11-28): contra la tabla de la jornada anterior,
     con las mismas reglas. Sin dato honesto (`null`) no hay columna. */
  let previa = null;
  if (o.movimiento !== false) {
    try { previa = SGADD_CLASIF.tablaPrevia(idx, { orden: orden, manuales: manuales, arrastre: arrastre }); }
    catch (e) { previa = null; }
  }
  const filas = previa ? SGADD_CLASIF.conMovimiento(filasBase, previa) : filasBase;
  /* SIN FILAS, el empty state DESCRIBE por qué (punto 68): antes de que el
     torneo empiece la tabla está vacía a propósito, y «sin partidos
     cargados» se lee como que algo falló al cargar. El de pretemporada
     manda al fixture, que sí tiene algo que mostrar. */
  /* Con solo inscriptos sin partidos, la sección muestra la tabla en 0
     (los 18 desde el día uno) y el resumen recortado de Principal sigue
     con el cartel: cinco filas en 0 ahí no dicen nada. */
  const jugaron = filas.some(f => !f.sinPartidos);
  if (!jugaron && (!filas.length || o.limite)) {
    return (typeof SGADD_UI !== 'undefined' && SGADD_UI.sinDatosTodavia)
      ? SGADD_UI.sinDatosTodavia({
        detalle: 'La tabla de posiciones se arma con los partidos jugados, y en este tramo todavía '
          + 'no hay ninguno. Aparece sola con el primer resultado.',
        fixture: !!(typeof SGADD_APP !== 'undefined' && SGADD_APP.planillaActual()
          && SGADD_APP.planillaActual().torneoId),
      })
      : clasifCartel('Sin partidos cargados en este tramo.');
  }

  const completa = o.columnas === 'completa';
  const recorte = o.limite ? filas.slice(0, o.limite) : filas;

  /* =====================================================================
     QUE DICE CADA COLUMNA

     Va como `data-glosa` y NO como `data-metrica`, y esa es la decision
     que importa: la misma sigla no significa lo mismo en todas las
     tablas. Aca `PP` es «Partidos Perdidos»; en el glosario del motor
     `PP` es «Perdidas», que es cierto en el box score y falso en esta
     pantalla. Un tooltip que dice algo verdadero en otro lado es peor que
     no decir nada.

     Por lo mismo NO se agregan al glosario: ahi `PP` ya esta, y ocupado.
     ===================================================================== */
  const GLOSA = {
    'Pos': 'Posicion en la tabla',
    'PJ': 'Partidos Jugados',
    'PG': 'Partidos Ganados',
    'PP': 'Partidos Perdidos',
    'PG L': 'Partidos Ganados de Local',
    'PP L': 'Partidos Perdidos de Local',
    'PG V': 'Partidos Ganados de Visitante',
    'PP V': 'Partidos Perdidos de Visitante',
    'PF': 'Puntos a Favor',
    'PC': 'Puntos en Contra',
    'Dif': 'Diferencia de Puntos (PF menos PC)',
    'PCT%': 'Porcentaje de Victorias',
    'PF/P': 'Puntos a Favor por Partido',
    'PC/P': 'Puntos en Contra por Partido',
    'Pts': 'Puntos de tabla: 2 por ganado, 1 por perdido',
    'Arr.': 'Puntos arrastrados de otra fase (ya incluidos en Pts)',
  };
  /* LOS PUNTOS SE VEN cuando ordenan (punto 133): con FIBA, PTS o un
     arrastre, la tabla sin la columna de puntos no se podía auditar. */
  const conPts = SGADD_CLASIF.usaFiba(orden || [])
    || (orden || []).some(x => String(x).toUpperCase() === 'PTS') || !!arrastre;
  const conArr = !!arrastre;
  const fmtPts = (v) => String(Math.round(Number(v) * 100) / 100).replace('.', ',');

  /* EL ENCABEZADO SE ALINEA COMO SU COLUMNA.

     Los valores van centrados y los titulos iban todos a la izquierda:
     en columnas de tres caracteres el titulo quedaba colgado del borde y
     no se leia sobre su propia columna.

     Las dos primeras se quedan a la izquierda —el puesto y el nombre del
     equipo— porque ahi es lo correcto: un nombre centrado en una columna
     de ancho variable baila de fila en fila. */
  const thBase = 'px-3 py-2.5 text-[10px] uppercase tracking-wider text-muted ' +
    'whitespace-nowrap font-display font-semibold border-b border-hairline bg-surface2/50';
  const th = thBase + ' text-left';
  const td = 'px-3 py-2.5 whitespace-nowrap text-sm border-b border-hairline/40 ' +
    'text-white font-mono tabular-nums';

  const extra = (conPts ? ['Pts'] : []).concat(conArr ? ['Arr.'] : []);
  const inicio = previa ? ['Pos', 'Mov', 'Equipo'] : ['Pos', 'Equipo'];
  const cabeceras = completa
    ? inicio.concat(extra, ['PJ', 'PG', 'PP', 'PG L', 'PP L', 'PG V', 'PP V', 'PF', 'PC', 'Dif', 'PCT%', 'PF/P', 'PC/P'])
    : inicio.concat(extra, ['PJ', 'PG', 'PP', 'PCT%', 'Dif', 'PF/P', 'PC/P']);
  const corteTxt = previa ? clasifFechaCorta(previa.corte) : '';
  if (previa) GLOSA['Mov'] = 'Movimiento: puestos que subió (▲) o bajó (▼) respecto de la tabla al '
    + corteTxt + ', la jornada anterior (6 días antes del último partido)';
  /* La celda del movimiento: vacía si no hay columna, «sin dato» si el
     equipo no había jugado antes del corte. */
  const celdaMov = (r) => {
    if (!previa) return '';
    const m = r.movimiento;
    let pill = '', txt;
    if (m === null || m === undefined) {
      txt = 'Sin tabla anterior: no había jugado al ' + corteTxt;
    } else if (m > 0) {
      txt = 'Subió ' + m + (m === 1 ? ' puesto' : ' puestos') + ' (era ' + r.puestoPrevio + '° al ' + corteTxt + ')';
      pill = `<span class="mov-tabla mov-sube"><span aria-hidden="true">▲</span>${m}</span>`;
    } else if (m < 0) {
      txt = 'Bajó ' + (-m) + (m === -1 ? ' puesto' : ' puestos') + ' (era ' + r.puestoPrevio + '° al ' + corteTxt + ')';
      pill = `<span class="mov-tabla mov-baja"><span aria-hidden="true">▼</span>${-m}</span>`;
    } else {
      txt = 'Mantiene el puesto respecto del ' + corteTxt;
      pill = '<span class="mov-tabla mov-igual"><span aria-hidden="true">–</span></span>';
    }
    return `<td class="${td.replace('px-3', 'px-1')} text-center" data-mov="${m === null || m === undefined ? '' : m}" title="${SGADD_UI.esc(txt)}" aria-label="${SGADD_UI.esc(txt)}">${pill}</td>`;
  };
  const valoresExtra = (r) => (conPts ? [fmtPts(r.puntos)] : [])
    .concat(conArr ? [r.arrastre ? '+' + fmtPts(r.arrastre) : '0'] : []);

  const cuerpo = recorte.map((r) => {
    /* La clase de zona va en el <tr> y la barra la pinta el <td>: en una
       tabla el fondo de la celda tapa el de la fila (punto 14). */
    const zc = r.zona ? ' zona-' + SGADD_UI.esc(r.zona.tono) : '';
    const titulo = r.zona ? ` title="${SGADD_UI.esc(r.zona.label)}"` : '';
    /* SIN PARTIDOS: los conteos en 0 y los cocientes en raya. Un 0.0% o
       un PF/P 0.0 se leerían como un resultado, y no hubo partido. */
    if (r.sinPartidos) {
      const raya = '—';
      const vals = (conPts ? [0] : []).concat(conArr ? [0] : [], completa
        ? [0, 0, 0, 0, 0, 0, 0, 0, 0, raya, raya, raya, raya]
        : [0, 0, 0, raya, raya, raya, raya]);
      return `<tr class="fila-sin-partidos opacity-70" title="Sin partidos jugados">
      <td class="${td} font-bold text-muted">—</td>${celdaMov(r)}
      <td class="${td.replace('font-mono tabular-nums', 'font-body font-medium')} text-ink">
        <span class="inline-flex items-center gap-2">${clasifEscudo(r.nombre)}${SGADD_UI.esc(r.nombre)}
          <span class="text-[10px] uppercase tracking-wider text-muted border border-hairline rounded px-1.5 py-0.5">Sin partidos jugados</span></span>
      </td>
      ${vals.map(v => `<td class="${td}">${SGADD_UI.esc(String(v))}</td>`).join('')}
    </tr>`;
    }
    const cols = valoresExtra(r).concat(completa
      ? [r.pj, r.pg, r.pp, r.local.pg, r.local.pp, r.visitante.pg, r.visitante.pp,
         r.pf, r.pc, (r.dif > 0 ? '+' : '') + r.dif,
         (r.pct * 100).toFixed(1) + '%', r.pfProm.toFixed(1), r.pcProm.toFixed(1)]
      : [r.pj, r.pg, r.pp, (r.pct * 100).toFixed(1) + '%',
         (r.dif > 0 ? '+' : '') + r.dif, r.pfProm.toFixed(1), r.pcProm.toFixed(1)]);
    /* Qué decidió el puesto, cuando lo decidió un desempate FIBA: viaja en
       el `title` de la fila (teclado y papel) y como marca junto al puesto. */
    const porDesempate = r.desempate ? 'Desempate: ' + r.desempate : '';
    const tituloFila = (r.zona || porDesempate)
      ? ` title="${SGADD_UI.esc([r.zona ? r.zona.label : '', porDesempate].filter(Boolean).join(' · '))}"` : '';
    return `<tr class="hover:bg-surface2/40 transition-colors${zc}"${tituloFila}>
      <td class="${td} font-bold">${r.puesto}${r.desempate ? '<sup class="text-muted" aria-hidden="true">*</sup>' : ''}</td>${celdaMov(r)}
      <td class="${td.replace('font-mono tabular-nums', 'font-body font-medium')} text-ink">
        <span class="inline-flex items-center gap-2">${clasifEscudo(r.nombre)}${SGADD_UI.esc(r.nombre)}${clasifBadgeManual(r)}</span>
      </td>
      ${cols.map(v => `<td class="${td}">${SGADD_UI.esc(String(v))}</td>`).join('')}
    </tr>`;
  }).join('');

  return `<div class="scrollbox rounded-lg border border-hairline/50 overflow-hidden">
      <table class="w-full border-collapse tabla-rank${previa ? ' con-mov' : ''}">
        <thead><tr>${cabeceras.map((h, i) => {
          const g = GLOSA[h];
          /* `Equipo` no lleva glosa: no es una sigla y explicarla seria
             ruido. Sin `data-glosa` el tooltip ni siquiera la considera. */
          /* Las dos primeras a la izquierda; el resto, centradas sobre
             sus numeros. `i` y no el nombre de la columna: el juego de
             cabeceras cambia entre la tabla completa y la resumida. */
          /* Por nombre y no por índice: la columna del movimiento corre el
             índice de Equipo cuando aparece. */
          const cls = thBase + (h === 'Pos' || h === 'Equipo' ? ' text-left' : ' text-center');
          /* El movimiento no lleva título visible (la pastilla se explica
             sola, como en cualquier tabla de liga); el lector de pantalla
             y el tooltip sí lo nombran. */
          if (h === 'Mov') return `<th class="${cls.replace('px-3', 'px-1')}" data-glosa="${SGADD_UI.esc(g)}" aria-label="Movimiento"><span class="sr-only">Movimiento</span></th>`;
          return `<th class="${cls}"${g ? ` data-glosa="${SGADD_UI.esc(g)}"` : ''}>${SGADD_UI.esc(h)}</th>`;
        }).join('')}</tr></thead>
        <tbody>${cuerpo}</tbody>
      </table>
    </div>`;
}

/**
 * La leyenda de zonas, calculada sobre los equipos REALES.
 *
 * No sobre `equiposEsperados`: es la única forma de que el DT vea dónde
 * caen los cortes de verdad y no dónde deberían caer si el libro
 * trajera la cantidad declarada.
 */
function clasifLeyendaHTML(formato, total) {
  if (typeof SGADD_CONFIG === 'undefined' || !formato) return '';
  const zonas = SGADD_CONFIG.leyenda(formato, total);
  if (!zonas.length) return '';
  return `<div class="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3">
    ${zonas.map(z => `<span class="flex items-center gap-2 zona-${SGADD_UI.esc(z.tono)}">
        <span class="zona-punto shrink-0"></span>
        <span class="font-mono text-[11px] text-muted">${z.desde}–${z.hasta}</span>
        <span class="text-[11px] zona-texto">${SGADD_UI.esc(z.label)}</span>
      </span>`).join('')}
  </div>`;
}

/** LAS REGLAS DE UN BORRADOR LOCAL SE DICEN.

    `vigente()` le da prioridad a lo «Guardado en este navegador» sobre lo
    publicado, y es lo correcto mientras el admin prueba un corte. Pero un
    borrador viejo tapa lo que se publicó después —medido en Bahía: la
    Clausura sin el arrastre del 50 %— y la tabla no daba ningún indicio.
    Ahora lo dice, con la salida: publicar (que lo descarta) o volver a lo
    publicado desde Configuración. */
function clasifAvisoBorrador(reglas) {
  if (!reglas || reglas.origen !== 'local') return '';
  return '<p class="text-[11px] text-amber-400 mb-2" role="note">⚠ Esta tabla usa las zonas y el desempate '
    + '<b>guardados en este navegador</b>, no los publicados para el cliente. Si ya publicaste, entrá a '
    + 'Configuración y tocá «Volver al JSON del club» (o publicá de nuevo) para ver lo que ve el cliente.</p>';
}

/** Qué dice el arrastre, arriba de la tabla: de dónde, cuánto y que la
    tabla pasó a ordenarse por puntos. Nada en silencio. */
function clasifAvisoArrastre(arr, reglas) {
  if (!arr || !arr.declarado) return '';
  const d = arr.declarado;
  const orig = d.faseOrigen.split('|').map(x => x.charAt(0) + x.slice(1).toLowerCase()).join(' - ');
  if (arr.sinOrigen) {
    return '<p class="text-[11px] zona-aviso zona-texto mt-3">Este tramo arrastra el ' + d.porcentaje
      + ' % de los puntos de ' + SGADD_UI.esc(orig) + ', que el libro todavía no trae: por ahora no se suma nada.</p>';
  }
  const antepuso = reglas && reglas.ordenDeclarado && reglas.orden[0] === 'PTS'
    && String(reglas.ordenDeclarado[0]).toUpperCase() !== 'PTS';
  return '<p class="text-[11px] text-muted mt-3">Incluye el <b class="text-ink">' + d.porcentaje
    + ' % de los puntos</b> de ' + SGADD_UI.esc(orig) + ' (columna Arr.). PJ, PG, PP y la diferencia son solo de este tramo.'
    + (antepuso ? ' Con arrastre la tabla se ordena por puntos.' : '') + '</p>';
}

function buildClasificacion() {
  const st = SGADD_APP.estado;
  if (!st.idx) {
    return SGADD_APP.barra() + SGADD_UI.cargando('Cargando la categoría…',
      (SGADD_APP.planillaActual() || {}).label);
  }
  /* En modo llave (punto 76) el índice es el de la fase regular de la
     zona, y su tabla se pinta con el formato de ESE tramo. */
  /* EN UNA ELIMINATORIA LA TABLA DE ABAJO ES LA DE LA QUE SALEN LOS
     PUESTOS (2026-11-07), no una «tabla» armada con los partidos de la
     llave: con el Play-In del Clausura de Bahía abierto se mostraba un
     ranking de cuatro equipos que no significa nada. Se usa la regular del
     torneo de esa fase («CLAUSURA|REGULAR»), con sus zonas, su arrastre y
     su desempate: la misma que ve el DT en esa fase regular. */
  let ti = st.tramoIndice;
  let idxTabla = st.idx;
  let rotuloRef = '';
  const refK = (typeof SGADD_FASES !== 'undefined' && SGADD_FASES.tablaDeReferenciaActiva)
    ? SGADD_FASES.tablaDeReferenciaActiva() : null;
  if (refK) {
    const pr = refK.split('|');
    const idxR = clasifIndiceDeTramo(pr[0], pr[1]);
    if (idxR) {
      ti = { torneo: pr[0], fase: pr[1] };
      idxTabla = idxR;
      rotuloRef = pr.map(x => x.charAt(0) + x.slice(1).toLowerCase()).join(' · ');
    }
  }
  const reglas = ti ? clasifReglasDeTramo(ti.torneo, ti.fase) : clasifReglasDeTramo();
  const formato = reglas.formato;
  const orden = reglas.orden;
  const arr = reglas.arrastre;
  const total = idxTabla.lista().length;
  /* La leyenda de zonas sigue sobre los que jugaron (`total`); el rótulo
     cuenta también a los inscriptos sin partidos (punto 93). */
  const nSin = (typeof inscriptosFaltantes === 'function') ? inscriptosFaltantes(idxTabla).length : 0;
  const rotuloEquipos = nSin ? (total + nSin) + ' equipos · ' + nSin + ' sin partidos' : total + ' equipos';

  /* UNA FASE DE ELIMINACIÓN SE LEE EN UNA LLAVE, NO EN UNA TABLA (punto
     75). Una tabla de todos contra todos sobre unos octavos ordena por
     porcentaje a equipos que jugaron dos partidos cada uno contra rivales
     distintos: no significa nada. La tabla NO se saca —es un dato del
     libro y hay quien la mira—, pero va plegada debajo de la llave. */
  const llave = (typeof SGADD_FASES !== 'undefined') ? SGADD_FASES.seccionLlave() : '';

  const sinFormato = (formato || llave) ? '' : SGADD_UI.aviso('Sin formato de competencia',
    'Este club no declara zonas para el tramo abierto, así que la tabla sale sin ' +
    'colores de clasificación ni descenso. Se configura en el JSON del club (bloque ' +
    '"competencia") y el Diagnóstico lo audita.');

  const cuerpoTabla = `
        ${clasifAvisoBorrador(reglas)}
        ${clasifLeyendaHTML(formato, total)}
        ${clasifAvisoArrastre(arr, reglas)}
        <div class="mt-4">${clasifTablaHTML(idxTabla, { columnas: 'completa', formato: formato, orden: orden,
          manuales: ti ? clasifManualesVigentes(ti.torneo, ti.fase) : undefined,
          arrastre: arr && arr.porClave ? arr : null })}</div>`;

  const tabla = llave
    ? `<details class="card hub-plegable rounded-xl border border-hairline" ${CLASIF_TABLA_ABIERTA ? 'open' : ''}
         ontoggle="CLASIF_TABLA_ABIERTA = this.open">
        <summary class="cursor-pointer p-4 sm:p-5 flex items-baseline justify-between gap-3 flex-wrap">
          <span class="font-display uppercase tracking-wide text-sm text-ink">${rotuloRef
            ? 'Tabla de la que salen los puestos · ' + SGADD_UI.esc(rotuloRef)
            : (ti ? 'Tabla de la fase regular de tu zona' : 'Tabla de la fase · todos los partidos')}</span>
          <span class="text-[11px] text-muted font-mono">${rotuloEquipos}</span>
        </summary>
        <div class="px-4 sm:px-5 pb-4 sm:pb-5">${cuerpoTabla}</div>
      </details>`
    : `<div class="card rounded-xl p-4 sm:p-5 border border-hairline">
        <div class="flex items-baseline justify-between gap-3 flex-wrap">
          <h2 class="font-display uppercase tracking-wide text-sm text-ink">Tabla de posiciones</h2>
          <span class="text-[11px] text-muted font-mono">${rotuloEquipos} · orden ${
            SGADD_UI.esc(orden.join(' › '))}</span>
        </div>
        ${cuerpoTabla}
      </div>`;

  return SGADD_APP.barra() + `
    <section class="space-y-5 mt-5">
      ${sinFormato}
      ${llave}
      ${tabla}
    </section>`;
}

/* El plegado de la tabla debajo de la llave vive ACÁ y no en el DOM: la
   sección se repinta sola cuando llegan escudos, y un `open` en el nodo
   se perdería en cada repintado (la trampa del punto 13). */
var CLASIF_TABLA_ABIERTA = false;
