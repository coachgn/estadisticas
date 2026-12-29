/* =========================================================================
   SGADD · CONCLUSIONES CLÍNICAS PARA EL DT (punto 141)

   Una card arriba de la ficha del EQUIPO y del JUGADOR que le habla al
   cuerpo técnico en tres ejes:

     ▲ Lo que se hace bien y hay que sostener   tercio superior (P67 o más) contra la liga
     ● Ajustes alcanzables                       tercio medio (P34-P66), variables entrenables
     ▼ Puntos de quiebre                         tercio inferior (< P34), y los detectores del PBP

   Dos fuentes, y cada ítem dice cuál:
     · el BOX SCORE (el índice): síncrono, siempre;
     · el PLAY-BY-PLAY (el paquete de laboratorio): solo con la capa `pbp`,
       montado después por SGADD_PBP.montarPendientes.

   Lo que se tomó de las plataformas de referencia, y cómo:
     · Selección de tiro por ZONA (la idea del eFG% por ubicación): puntos
       por tiro de cada zona contra la liga EN ESA zona, ajustados por
       muestra; la trampa de media distancia sale de ahí.
     · Tipos de posesión (la idea de los play types): el play-by-play no
       registra el pick & roll, el aislamiento ni el poste. Registra el
       RELOJ y el ORIGEN, así que las situaciones son las que existen:
       transición (0-7 s), juego armado (8-17 s), final del reloj (18-24 s),
       segunda oportunidad tras rebote ofensivo y reinicio tras falta.
       Se califican de Excelente a Muy pobre por puntos por tiro contra la
       liga en esa misma situación.
     · Evaluar por ROL (la idea de los índices por función): las métricas
       que se juzgan de un jugador dependen de su función en cancha. A un
       ancla defensiva no se le pide crear.

   Motor PURO arriba (`equipo`, `jugador`, `pbpEquipo`, `pbpJugador`):
   entra el índice o el paquete, salen ítems. La vista abajo reusa la del
   Bento de Rendimiento (`SGADD_RENDIMIENTO.vista`).
   ========================================================================= */
const SGADD_CONCLUSIONES = (function () {
  'use strict';

  /* Los cortes son los TERCIOS de la liga (punto 174): verde desde P67, rojo bajo P34. */
  const ESC = typeof SGADD_ESCALONES !== 'undefined' ? SGADD_ESCALONES : require('./sgadd-escalones.js');
  const VERDE = ESC.INICIO_SUPERIOR, ROJO = ESC.INICIO_MEDIO;
  const K = 20;                 // ajuste por muestra: tiros de la liga sumados
  const MIN_TIROS = 20;         // tiros mínimos de una situación para calificarla
  const MAX_ITEMS = 4;

  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const num = (v, d) => esNum(v) ? v.toFixed(d == null ? 1 : d).replace('.', ',') : '—';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** El semáforo clínico por tercios: verde desde P67, rojo bajo P34. */
  function tonoPct(p) {
    if (!esNum(p)) return null;
    return p >= VERDE ? 'pos' : (p < ROJO ? 'neg' : 'aviso');
  }

  /* ================================================== EQUIPO · BOX SCORE */

  /* Cada métrica que se JUZGA, con lo que el asistente le dice al DT en
     cada eje. `entrenable` marca las que se pueden mover en una semana de
     práctica: son las que entran a «Ajustes». El ritmo y el reparto del
     tiro no se juzgan (punto 4): describen, no califican. */
  const EQ = {
    'RTNG OFF': { bien: 'El ataque produce por encima de la liga por posesión. La estructura ofensiva funciona: no tocarla.',
      mal: 'El ataque no llega a la media de la liga por posesión.' },
    'RTNG DEF': { bien: 'La defensa concede menos que la liga por posesión. Es la base del equipo.',
      mal: 'La defensa concede más que la liga por posesión.' },
    'eFG%': { bien: 'Tira bien: la selección y la ejecución del tiro están por encima de la liga.',
      ajuste: 'Selección de tiro: cambiar dobles largos por aro y triple sube el eFG% sin tirar más.',
      mal: 'Tira mal para la liga: revisar desde dónde se toman los tiros.', entrenable: true },
    'PePP%': { bien: 'Cuida la pelota: pierde menos que la liga.',
      ajuste: 'Cuidado del balón: decisiones en el primer pase y no forzar el último contra la ayuda.',
      mal: 'Pierde demasiadas pelotas: cada pérdida es una posesión regalada y, si es viva, el contraataque del rival.', entrenable: true },
    'RO%': { bien: 'Gana el cristal ofensivo: segundas oportunidades que valen posesiones extra.',
      ajuste: 'Rebote ofensivo: mandar un segundo jugador al cristal en los tiros desde la media distancia.',
      mal: 'Casi no genera segundas oportunidades en ataque.', entrenable: true },
    'RD%': { bien: 'Cierra el rebote defensivo: el rival no tiene segundas oportunidades.',
      ajuste: 'Rebote defensivo: bloquear el cierre antes de ir a la pelota, los cinco.',
      mal: 'Concede el rebote defensivo: el rival vuelve a tirar.', entrenable: true },
    'RTL%': { bien: 'Va a la línea más que la liga: ataca con verticalidad.',
      ajuste: 'Ir más a la línea: atacar el aro de frente y no en paralelo a la línea de fondo.',
      mal: 'Casi no va a la línea: el ataque vive del tiro en suspensión.', entrenable: true },
    'T1%': { bien: 'Convierte los libres por encima de la liga.',
      ajuste: 'Libres: rutina fija y volumen de práctica, el punto más barato de recuperar.',
      mal: 'Pierde puntos en la línea.', entrenable: true },
    'AST-PP': { bien: 'Asiste mucho más de lo que pierde: el balón circula con criterio.',
      ajuste: 'Relación asistencias/pérdidas: buscar el pase extra antes que la penetración forzada.',
      mal: 'Pierde casi tanto como asiste.', entrenable: true },
    'eFG Opp%': { bien: 'El rival tira mal contra esta defensa: incomoda el tiro.',
      ajuste: 'Contestar el tiro: llegar con la mano arriba sin regalar el contacto.',
      mal: 'El rival tira cómodo: la defensa llega tarde al tiro.', entrenable: true },
    'PP Opp%': { bien: 'Fuerza pérdidas por encima de la liga.',
      ajuste: 'Presión al balón: negar el pase de entrada al lado fuerte para forzar más pérdidas.', entrenable: true },
    'RO Opp%': { bien: 'El rival casi no rebotea en ataque.',
      mal: 'El rival se queda con sus propios rebotes: segundas oportunidades en contra.', entrenable: true },
    'RTL Opp%': { bien: 'Defiende sin cometer faltas: concede pocos libres.',
      ajuste: 'Disciplina defensiva: defender con los pies y no con las manos para conceder menos libres.',
      mal: 'Concede demasiados libres: faltas evitables.', entrenable: true },
  };

  /** Las conclusiones del box score de un equipo. `idx.leer` ya trae el
      percentil con la dirección de cada métrica (más alto = mejor). */
  function equipo(idx, e, opciones) {
    /* `sinTope`: la lista entera, para quien tiene que descartar algunas y
       seguir con las siguientes (la pestaña Resumen, punto 195). */
    const tope = (opciones && opciones.sinTope) ? Infinity : MAX_ITEMS;
    const out = { fortalezas: [], ajustes: [], alertas: [], muestra: true };
    if (!idx || !e || typeof idx.leer !== 'function') return out;
    const filas = Object.keys(EQ).map((k) => {
      const r = idx.leer(e.clave, k);
      if (!r || !esNum(r.valor) || !esNum(r.percentil)) return null;
      if (r.muestraSuficiente === false) out.muestra = false;
      return { k, r, d: EQ[k] };
    }).filter(Boolean);
    const item = (f, texto, fuerte) => ({
      titulo: f.r.label, valor: f.r.formateado, texto,
      sub: 'percentil ' + Math.round(f.r.percentil) + ' · liga ' + f.r.tipoFormateado,
      tono: tonoPct(f.r.percentil), percentil: f.r.percentil, fuente: 'box', clave: f.k,
      delta: deltaDe(f.r), vsReg: lecturaVsReg(f.r, fuerte),
    });
    filas.filter(f => f.r.percentil >= VERDE && f.d.bien).sort((a, b) => b.r.percentil - a.r.percentil)
      .slice(0, tope).forEach(f => out.fortalezas.push(item(f, f.d.bien, true)));
    /* Ajustes: rango medio, solo lo entrenable, primero lo que más margen
       tiene (el percentil más bajo dentro del rango). */
    filas.filter(f => f.r.percentil >= ROJO && f.r.percentil < VERDE && f.d.entrenable && f.d.ajuste)
      .sort((a, b) => a.r.percentil - b.r.percentil).slice(0, tope === Infinity ? Infinity : 3).forEach(f => out.ajustes.push(item(f, f.d.ajuste, false)));
    filas.filter(f => f.r.percentil < ROJO && f.d.mal).sort((a, b) => a.r.percentil - b.r.percentil)
      .slice(0, tope).forEach(f => out.alertas.push(item(f, f.d.mal, false)));
    [out.fortalezas, out.ajustes, out.alertas].forEach(l => l.forEach(it => { it.dim = dimDe(it.clave, 'equipo'); }));
    out.dimensiones = dimensiones(idx, e, null);
    out.filosofia = DetectarFilosofiaDT(idx, e);
    out.proyeccion = proyeccionEquipo(idx, e);
    out.matriz = matrizEquipo(idx, e);
    return out;
  }

  /* ================================================== JUGADOR · POR ROL */

  /* Lo que se le pide a cada función en cancha (el eje del rol funcional,
     punto 46). Las métricas de otra función no se juzgan: a un ancla
     defensiva no se le pide crear, a un tirador de descarga no se le pide
     rebote ofensivo. Sin eje (los roles de respaldo) va la canasta base. */
  const POR_EJE = {
    creacion:     { label: 'creación', metricas: ['AST-PP', 'AST%', 'PePP%', 'PPP', 'TS%', 'T1%'] },
    defensa:      { label: 'defensa interior', metricas: ['RD%', 'PR', 'RO%', 'PPT2', 'T1%'] },
    finalizacion: { label: 'finalización cerca del aro', metricas: ['PPT2', 'T2%', 'TS%', 'RO%', 'RTL%', 'PePP%'] },
    cristal:      { label: 'rebote', metricas: ['RO%', 'RD%', 'PPT2', 'PePP%'] },
    tiro:         { label: 'tiro exterior', metricas: ['T3%', 'PPT3', 'eFG%', 'T1%', 'PePP%'] },
    penetracion:  { label: 'penetración', metricas: ['PPT2', 'RTL%', 'T1%', 'TS%', 'PePP%', 'AST-PP'] },
    base:         { label: 'su función', metricas: ['TS%', 'eFG%', 'PPP', 'PePP%', 'RD%'] },
  };
  const JUG = {
    'AST-PP': { bien: 'Asiste mucho más de lo que pierde.', ajuste: 'Relación asistencias/pérdidas: leer la ayuda antes de forzar el último pase.', mal: 'Pierde casi tanto como asiste.' },
    'AST%': { bien: 'Genera para los compañeros por encima de la liga.', ajuste: 'Encontrar al tirador abierto tras la ventaja.', mal: 'Genera poco para los demás.' },
    'PePP%': { bien: 'Cuida la pelota.', ajuste: 'Bajar las pérdidas: proteger el drible con el cuerpo y pasar antes del cierre.', mal: 'Pierde demasiadas pelotas para su volumen.' },
    'PPP': { bien: 'Produce por encima de la liga en cada jugada que termina.', mal: 'Termina sus jugadas con poco rédito.' },
    'TS%': { bien: 'Eficiencia de tiro real por encima de la liga.', ajuste: 'Selección: menos tiros contestados, más tiros de ventaja.', mal: 'Su eficiencia real de tiro está debajo de la liga.' },
    'eFG%': { bien: 'Tira bien de campo.', ajuste: 'Selección de tiro desde sus zonas fuertes.', mal: 'Tira mal de campo para la liga.' },
    'T1%': { bien: 'Seguro en la línea.', ajuste: 'Libres: rutina y volumen, el punto más barato de sumar.', mal: 'Pierde puntos en la línea.' },
    'RD%': { bien: 'Cierra el rebote defensivo.', ajuste: 'Bloquear antes de saltar.', mal: 'Pierde el rebote defensivo que le toca.' },
    'RO%': { bien: 'Gana segundas oportunidades.', ajuste: 'Ir al cristal ofensivo cuando el tiro sale de lejos.', mal: 'Casi no gana rebotes ofensivos para su función.' },
    'PR': { bien: 'Recupera balones por encima de la liga.', ajuste: 'Anticipar líneas de pase desde el lado débil.', mal: 'Recupera pocos balones.' },
    'PPT2': { bien: 'Rinde mucho en cada doble que intenta.', ajuste: 'Terminar con contacto y con la mano lejos del defensor.', mal: 'Rinde poco cerca del aro para su función.' },
    'T2%': { bien: 'Convierte sus dobles por encima de la liga.', ajuste: 'Mejorar la terminación: pies y hombros al aro.', mal: 'Convierte poco de dos.' },
    'RTL%': { bien: 'Va a la línea: castiga el contacto.', ajuste: 'Buscar el contacto en la penetración en vez del tiro flotado.', mal: 'Casi no va a la línea para alguien que ataca el aro.' },
    'T3%': { bien: 'Tirador de verdad: convierte de tres por encima de la liga.', ajuste: 'Triple en recepción: pies listos antes de que llegue el pase.', mal: 'Su triple no castiga para un tirador.' },
    'PPT3': { bien: 'Cada triple que intenta rinde por encima de la liga.', ajuste: 'Elegir triples de recepción y no de drible.', mal: 'Sus triples rinden poco.' },
  };

  function ejeDe(adn) {
    const e = adn && adn.rolFuncional && adn.rolFuncional.eje;
    return POR_EJE[e] ? e : 'base';
  }

  /** Las conclusiones de un jugador, medidas para SU función. */
  function jugador(idx, j, adn) {
    const eje = ejeDe(adn);
    const out = { fortalezas: [], ajustes: [], alertas: [], eje, ejeLabel: POR_EJE[eje].label,
      rol: adn && adn.rolFuncional ? adn.rolFuncional.label : null, califica: true };
    if (!idx || !j || typeof idx.leerJugador !== 'function') return out;
    const filas = POR_EJE[eje].metricas.map((k) => {
      const r = idx.leerJugador(j, k);
      if (!r || !esNum(r.valor)) return null;
      if (!esNum(r.percentil)) { out.califica = false; return null; }
      return { k, r, d: JUG[k] || {} };
    }).filter(Boolean);
    const item = (f, texto, fuerte) => ({ titulo: f.r.label, valor: f.r.formateado, texto,
      sub: 'percentil ' + Math.round(f.r.percentil) + (f.r.tipoFormateado ? ' · liga ' + f.r.tipoFormateado : ''),
      tono: tonoPct(f.r.percentil), percentil: f.r.percentil, fuente: 'box', clave: f.k,
      delta: deltaDe(f.r), vsReg: lecturaVsReg(f.r, fuerte) });
    filas.filter(f => f.r.percentil >= VERDE && f.d.bien).sort((a, b) => b.r.percentil - a.r.percentil)
      .slice(0, 3).forEach(f => out.fortalezas.push(item(f, f.d.bien, true)));
    filas.filter(f => f.r.percentil >= ROJO && f.r.percentil < VERDE && f.d.ajuste)
      .sort((a, b) => a.r.percentil - b.r.percentil).slice(0, 2).forEach(f => out.ajustes.push(item(f, f.d.ajuste, false)));
    filas.filter(f => f.r.percentil < ROJO && f.d.mal).sort((a, b) => a.r.percentil - b.r.percentil)
      .slice(0, 3).forEach(f => out.alertas.push(item(f, f.d.mal, false)));
    [out.fortalezas, out.ajustes, out.alertas].forEach(l => l.forEach(it => { it.dim = dimDe(it.clave, 'jugador'); }));
    out.dimensiones = dimensiones(idx, null, j);
    out.proyeccion = proyeccionJugador(idx, j, eje);
    out.matriz = matrizJugador(idx, j);
    return out;
  }

  /* ================================================== LA FILOSOFÍA DEL EQUIPO

     DetectarFilosofiaDT (2026-10-26): una etiqueta de identidad que sale de
     las dimensiones ya calculadas (ritmo, selección de tiro, agresividad
     física y disciplina), siempre en percentil contra la liga. Sirve para
     calibrar el TONO del texto, no para juzgar: ninguna filosofía es mejor
     que otra (punto 4) y no mueve ningún corte (los tercios). Pide una
     diferencia clara con la segunda, o dice que el equipo es equilibrado. */
  const FILOSOFIAS = {
    transicion: { label: 'Transición / Vértigo', frase: 'juega para correr y atacar antes de que la defensa se acomode',
      sostener: 'Para que el vértigo sea sostenible, cada posesión rápida tiene que terminar en un tiro de ventaja',
      costo: 'En un equipo que corre, la pérdida viva es una asistencia al contraataque rival' },
    set: { label: 'Set / Control', frase: 'busca el tiro dentro de su libreto, con posesiones largas y cuidadas',
      sostener: 'Para que el juego de media cancha sea sostenible, el libreto tiene que llegar al tiro con reloj de sobra',
      costo: 'En un equipo de set, cada pelota perdida corta una posesión que se construyó entera' },
    perimetro: { label: 'Perímetro / Analítica', frase: 'apuesta al triple y al espaciado como fuente principal de puntos',
      sostener: 'Para que el espaciado sea sostenible, el triple tiene que salir de recepción y con ventaja',
      costo: 'En un equipo de triples, el tiro que no entra también regala el rebote largo y la transición rival' },
    fisico: { label: 'Físico / Interior', frase: 'vive del cristal ofensivo y de ir a la línea, con juego cerca del aro',
      sostener: 'Para que el juego interior sea sostenible, el contacto tiene que convertirse en libres y rebotes sin faltas propias',
      costo: 'En un equipo físico, la falta innecesaria cuesta posesiones de las que más rinden' },
  };

  /** Los puntajes del box score (0-100, percentil contra la liga). */
  function puntajesBox(idx, e) {
    if (!idx || !e || typeof idx.leer !== 'function') return null;
    const p = (k) => { const r = idx.leer(e.clave, k); return r && esNum(r.percentil) ? r.percentil : null; };
    const prom = (ks) => { const v = ks.map(p).filter(esNum); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const pace = p('PACE'), cuida = p('PePP%');
    return {
      transicion: pace,
      set: pace == null ? null : (cuida == null ? 100 - pace : (100 - pace + cuida) / 2),
      perimetro: p('PT3%'),
      fisico: prom(['RO%', 'RTL%']),
    };
  }

  /* Una razón contra la liga (1 = igual) a la escala 0-100 de los
     percentiles: 1,4 veces la liga es 100, 0,6 veces es 0. */
  const escala = (r) => (esNum(r) && r > 0 ? Math.max(0, Math.min(100, 50 + 125 * (r - 1))) : null);
  const promN = (v) => { const x = v.filter(esNum); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };

  /** Las señales del play-by-play en la misma escala (PURA). Cada una se
      mide contra la liga del mismo paquete: ritmo (parte de los tiros en
      0-7 s), selección (parte de triples y de aro en el mapa), físico
      (aro, faltas que van a la línea y tapones) y disciplina (pérdidas
      castigadas en 7 s y cuartos en bonus contra el rival). Lo que el
      paquete no trae queda en null y no pesa. */
  function senalesPbp(paq) {
    if (!paq || !paq.liga) return null;
    const L = paq.liga, out = {};
    const rf = paq.reloj && paq.reloj.favor && paq.reloj.favor.f, lf = L.reloj && L.reloj.f;
    if (Array.isArray(rf) && Array.isArray(lf) && rf.length === 3 && lf.length === 3) {
      const t = rf.reduce((a, x) => a + (Array.isArray(x) ? x[0] : 0), 0), tl = lf.reduce((a, x) => a + (Array.isArray(x) ? x[0] : 0), 0);
      if (t >= 100 && tl && lf[0][0]) out.ritmo = escala((rf[0][0] / t) / (lf[0][0] / tl));
    }
    const zonas = paq.tiros && paq.tiros.zonas, zl = L.zonas;
    if (Array.isArray(zonas) && Array.isArray(zl)) {
      const suma = (lst, re) => lst.filter(z => re.test(z.zona)).reduce((a, z) => a + (z.i || 0), 0);
      const tot = suma(zonas, /^Z\d+$/), totL = suma(zl, /^Z\d+$/);
      if (tot >= 100 && totL) {
        const parte = (re) => (suma(zl, re) ? (suma(zonas, re) / tot) / (suma(zl, re) / totL) : null);
        out.triple = escala(parte(/^Z1[0-4]$/));
        out.aro = escala(parte(/^Z[1-4]$/));
      }
    }
    const R = paq.rendimiento && paq.rendimiento.jugadores;
    const C = L.rendimiento && L.rendimiento.cortes;
    if (R && C) {
      const js = Object.keys(R).map(k => R[k]).filter(Boolean);
      const sum = (f) => js.reduce((a, j) => a + (f(j) || 0), 0);
      const faltas = sum(j => (Array.isArray(j.fr) ? j.fr[0] - j.fr[8] : 0));
      const linea = sum(j => (Array.isArray(j.fr) ? j.fr[1] + j.fr[2] + j.fr[3] + j.fr[4] : 0));
      if (faltas >= 30 && C.linea && C.linea.p50 > 0) out.linea = escala((linea / faltas) / C.linea.p50);
      const perd = sum(j => (Array.isArray(j.pp) ? j.pp[0] : 0)), cast = sum(j => (Array.isArray(j.pp) ? j.pp[3] : 0));
      if (perd >= 30 && C.tcdp && C.tcdp.p50 > 0) out.cuida = escala(C.tcdp.p50 / Math.max(cast / perd, 0.01));
    }
    const fe = paq.rendimiento && paq.rendimiento.faltasEq;
    if (Array.isArray(fe) && fe[0] >= 20 && fe[3] > 0) out.bonus = escala(fe[3] / Math.max(fe[1], 1));
    return Object.keys(out).some(k => esNum(out[k])) ? out : null;
  }

  /** Los puntajes del play-by-play, en las mismas cuatro filosofías. */
  function puntajesPbp(sp) {
    if (!sp) return null;
    const disciplina = promN([sp.cuida, sp.bonus]);
    return {
      transicion: esNum(sp.ritmo) ? sp.ritmo : null,
      set: promN([esNum(sp.ritmo) ? 100 - sp.ritmo : null, disciplina]),
      perimetro: esNum(sp.triple) ? sp.triple : null,
      fisico: promN([sp.aro, sp.linea]),
    };
  }

  /** Elige la filosofía con los puntajes: la mayor si llega a 60 y le saca
      5 a la segunda; si no, Equilibrado. */
  function elegirFilosofia(puntajes, fuente, senales) {
    if (!puntajes) return null;
    const orden = Object.keys(puntajes).filter(k => esNum(puntajes[k])).sort((a, b) => puntajes[b] - puntajes[a]);
    if (!orden.length) return null;
    const [g, s2] = orden;
    const ventaja = s2 ? puntajes[g] - puntajes[s2] : puntajes[g];
    const claro = puntajes[g] >= 60 && ventaja >= 5;
    return Object.assign({ id: claro ? g : 'equilibrado', puntajes, ventaja: Math.round(ventaja), fuente, senales: senales || null },
      claro ? FILOSOFIAS[g] : { label: 'Equilibrado', frase: 'no se define por un estilo: ningún rasgo se separa claramente de la liga',
        sostener: 'Para que su sistema sea sostenible, conviene sostener lo que ya rinde', costo: 'Cada desvío se paga igual en cualquier estilo' });
  }

  /** Mezcla el box score con el play-by-play: promedio de los dos donde
      existen los dos; donde falta uno, el otro. Sin play-by-play, el box. */
  function filosofiaHibrida(box, paq) {
    const sp = senalesPbp(paq), pb = puntajesPbp(sp);
    if (!pb) return elegirFilosofia(box, 'box', null);
    if (!box) return elegirFilosofia(pb, 'pbp', sp);
    const out = {};
    Object.keys(FILOSOFIAS).forEach((k) => { out[k] = promN([box[k], pb[k]]); });
    return elegirFilosofia(out, 'hibrida', sp);
  }

  /** Etiqueta la filosofía de un equipo (`e`). Con el paquete del
      play-by-play (`paq`) cruza sus señales; sin él, solo el box score.
      Devuelve null sin datos, o `{ id: 'equilibrado' }` si ninguna se separa. */
  function DetectarFilosofiaDT(idx, e, paq) {
    return filosofiaHibrida(puntajesBox(idx, e), paq);
  }

  /** La línea de la filosofía en la card. Lleva los puntajes del box para
      que el montaje del play-by-play la refine sin volver a leer el índice. */
  function filosofiaHtml(f, conAlertas) {
    if (!f) return '';
    const fuente = f.fuente === 'hibrida' ? ' · box score + play-by-play' : f.fuente === 'pbp' ? ' · play-by-play' : '';
    const box = f.fuente === 'box' ? ` data-filosofia-box="${esc(JSON.stringify(f.puntajes))}"` : '';
    return `<p class="rend-pie-t" data-filosofia="${esc(f.id)}" data-filosofia-fuente="${esc(f.fuente)}"${box}${conAlertas ? ' data-filosofia-alertas="1"' : ''}>◆ <strong>${esc(f.label)}</strong>${esc(fuente)}: ${esc(f.frase)}. ${esc(f.sostener)}.${conAlertas ? ' ' + esc(f.costo) + '.' : ''}</p>`;
  }

  /** Refina la línea ya pintada con el paquete (la llama el montaje). */
  function refinarFilosofia(nodo, paq) {
    if (!nodo || typeof nodo.getAttribute !== 'function') return null;
    let box = null;
    try { box = JSON.parse(nodo.getAttribute('data-filosofia-box') || 'null'); } catch (e) { box = null; }
    const f = filosofiaHibrida(box, paq);
    if (!f || f.fuente === 'box') return f;
    nodo.outerHTML = filosofiaHtml(f, nodo.getAttribute('data-filosofia-alertas') === '1');
    return f;
  }

  /* ================================================== LAS CUATRO DIMENSIONES

     El diagnóstico se lee en cuatro dimensiones, ATAQUE y DEFENSA
     (2026-10-26): ritmo y transición, selección de tiro y espaciado,
     agresividad física y disciplina operativa. Cada lado resume sus
     métricas en el percentil promedio contra la liga, con la dirección de
     cada métrica ya dada vuelta (`idx.leer`). Lo descriptivo (el ritmo, el
     reparto del tiro, el uso) va en azul: dice cómo juega, no si está bien. */
  const DIMENSIONES = [
    { id: 'ritmo', label: 'Ritmo y transición',
      equipo: { ataque: ['PACE'], defensa: ['PP Opp%', 'PR'] },
      jugador: { ataque: ['USG%', 'PLAYS'], defensa: ['PR'] } },
    { id: 'seleccion', label: 'Selección de tiro y espaciado',
      equipo: { ataque: ['eFG%', 'PT3%'], defensa: ['eFG Opp%'] },
      jugador: { ataque: ['TS%', 'eFG%', 'PPP', 'PPT3', 'PPT2'], defensa: [] } },
    { id: 'fisica', label: 'Agresividad física',
      equipo: { ataque: ['RO%', 'RTL%'], defensa: ['RO Opp%', 'RD%'] },
      jugador: { ataque: ['RO%', 'RTL%'], defensa: ['RD%'] } },
    { id: 'disciplina', label: 'Disciplina operativa',
      equipo: { ataque: ['PePP%', 'AST-PP', 'T1%'], defensa: ['RTL Opp%'] },
      jugador: { ataque: ['PePP%', 'AST-PP', 'T1%'], defensa: [] } },
  ];
  const DESCRIPTIVAS = ['PACE', 'PT3%', 'PT2%', 'USG%', 'PLAYS'];
  function dimDe(clave, tipo) {
    const d = DIMENSIONES.find(x => ['ataque', 'defensa'].some(l => x[tipo][l].indexOf(clave) !== -1));
    if (!d) return null;
    return { id: d.id, label: d.label, lado: d[tipo].defensa.indexOf(clave) !== -1 ? 'defensa' : 'ataque' };
  }
  /** Las cuatro dimensiones de un equipo (`e`) o de un jugador (`j`). */
  function dimensiones(idx, e, j) {
    if (!idx) return [];
    const tipo = j ? 'jugador' : 'equipo';
    const leer = (k) => (j ? idx.leerJugador(j, k) : idx.leer(e.clave, k));
    return DIMENSIONES.map((d) => {
      const lados = ['ataque', 'defensa'].map((lado) => {
        const ms = d[tipo][lado].map((k) => {
          const r = leer(k);
          if (!r || !esNum(r.valor)) return null;
          return { clave: k, label: r.label, valor: r.formateado,
            percentil: esNum(r.percentil) ? r.percentil : null, info: DESCRIPTIVAS.indexOf(k) !== -1 };
        }).filter(Boolean);
        const evaluables = ms.filter(m => !m.info && esNum(m.percentil));
        const prom = evaluables.length ? evaluables.reduce((a, m) => a + m.percentil, 0) / evaluables.length : null;
        return { lado, metricas: ms, percentil: prom, tono: prom == null ? 'info' : tonoPct(prom) };
      }).filter(l => l.metricas.length);
      return { id: d.id, label: d.label, lados };
    }).filter(d => d.lados.length);
  }

  /* ================================================== PROYECCIÓN DE MEJORA

     El Bloque B: cuánto vale llevar cada métrica floja al escalón realista de su tercio de
     la liga, en PUNTOS por partido y en NET RATING (por 100 posesiones).
     No es una regresión: es la cuenta de posesiones con los datos reales
     del equipo (sus intentos, sus pérdidas, sus rebotes disponibles y lo
     que vale una jugada suya o del rival). Una métrica sin mecanismo
     directo a puntos (la relación asistencias/pérdidas) no se proyecta:
     inventarle un número sería peor que no darlo. Cada palanca se mide
     SOLA: no se suman, porque se pisan entre sí (una pérdida menos es
     también un tiro más). */
  /* El piso del tercio superior: desde acá se SOSTIENE, no se proyecta. */
  const OBJETIVO = ESC.INICIO_SUPERIOR;
  /** El valor de la liga en el percentil `pct` (por defecto el piso del tercio superior). */
  function valorObjetivo(dist, invertida, pct) {
    return ESC.valorEnPercentil(dist, invertida, pct || OBJETIVO);
  }
  const div = (a, b) => (esNum(a) && esNum(b) && b > 0 ? a / b : null);

  /* Cada palanca: cuántos puntos por partido vale mover `d` (objetivo menos
     valor, en la dirección buena). `P` son los promedios del equipo y `L`
     la fila TIPO de la liga. */
  const PALANCAS_EQ = {
    'eFG%': { lado: 'ataque', que: 'tiros de campo', pts: (d, P) => d * 2 * P.TCI },
    'PePP%': { lado: 'ataque', que: 'pérdidas', pts: (d, P) => d * P.PLAYS * div(P.PTS, P.PLAYS - P.PP) },
    'RO%': { lado: 'ataque', que: 'rebotes ofensivos', pts: (d, P) => d * (P.RO + P.RDopp) * P.PPP },
    'RTL%': { lado: 'ataque', que: 'viajes a la línea', pts: (d, P) => d * P.TCI * P['T1%'] },
    'T1%': { lado: 'ataque', que: 'libres', pts: (d, P) => d * P.T1I },
    'eFG Opp%': { lado: 'defensa', que: 'tiros del rival', pts: (d, P, L) => d * 2 * (L.TCI || P.TCI) },
    'PP Opp%': { lado: 'defensa', que: 'pérdidas forzadas', pts: (d, P) => d * P.PLAYSopp * div(P.PTSopp, P.PLAYSopp - P.PPopp) },
    'RO Opp%': { lado: 'defensa', que: 'segundas oportunidades del rival', pts: (d, P) => d * (P.ROopp + P.RD) * div(P.PTSopp, P.PLAYSopp) },
    'RTL Opp%': { lado: 'defensa', que: 'libres concedidos', pts: (d, P, L) => d * (L.TCI || P.TCI) },
  };

  /* El tono del asistente: identidad, sostenibilidad y costo de
     oportunidad. Audita el libreto, no lo reemplaza. */
  function textoPalanca(p, tipo) {
    const accion = (tipo === 'jugador' ? (JUG[p.clave] || {}) : (EQ[p.clave] || {})).ajuste || '';
    const quien = tipo === 'jugador' ? 'su rol' : 'la identidad del equipo';
    return 'Costo de oportunidad: hoy se dejan ' + num(p.pts, 1) + ' puntos por partido en ' + p.que + '. '
      + 'No pide cambiar ' + quien + ', pide sostenerla con menos desgaste'
      + (accion ? ': ' + accion.charAt(0).toLowerCase() + accion.slice(1) : '.');
  }

  /* El formato de una métrica del núcleo, con respaldo sin él. */
  function formato(k, v) {
    try {
      const S = typeof SGADD !== 'undefined' ? SGADD : require('./sgadd-core.js');
      if (S && S.formatear) return S.formatear(k, v);
    } catch (e) { /* sin núcleo */ }
    return num(v, 2);
  }

  /** La proyección de un equipo, ordenada por puntos que se recuperan. */
  function proyeccionEquipo(idx, e) {
    const out = { palancas: [], net: null };
    if (!idx || !e || !e.promedios || !idx.liga) return out;
    const P = e.promedios, L = idx.liga.tipo || {};
    const pos = esNum(P.POS) && P.POS > 0 ? P.POS : null;
    const netR = idx.leer(e.clave, 'NET RTNG');
    const tend = tendenciasLiga(idx);
    out.net = netR && esNum(netR.valor) ? { valor: netR.valor, formateado: netR.formateado } : null;
    Object.keys(PALANCAS_EQ).forEach((k) => {
      const r = idx.leer(e.clave, k);
      if (!r || !esNum(r.valor) || !esNum(r.percentil)) return;
      /* El escalón realista de SU tercio: nunca un salto de tercio y medio. */
      const pl = ESC.plan({ valor: r.valor, pct: r.percentil, dist: idx.liga.distribuciones[k], invertida: r.invertida });
      if (!pl || pl.tipo !== 'subir') return;
      const obj = pl.escalon.valor;
      const d = r.invertida ? r.valor - obj : obj - r.valor;
      const pts = PALANCAS_EQ[k].pts(d, P, L);
      if (!esNum(pts) || pts <= 0.05) return;
      const pal = { clave: k, label: r.label, lado: PALANCAS_EQ[k].lado, que: PALANCAS_EQ[k].que,
        actual: r.formateado, objetivo: formato(k, obj), percentil: r.percentil, pts,
        tercio: pl.tercio, escalonPct: pl.escalon.pct,
        net: pos ? 100 * pts / pos : null, dim: dimDe(k, 'equipo') };
      escalonar(pal, r, obj, d, dd => PALANCAS_EQ[k].pts(dd, P, L), idx.liga.distribuciones[k], pos,
        dd => tradeoffsDe(tend, k, dd, P, L), pl.escalon.pct);
      out.palancas.push(pal);
    });
    /* Ordena por lo que deja NETO del trade-off de la liga. */
    const netoDe = (x) => (x.umbral && esNum(x.umbral.neto) ? x.umbral.neto : x.pts);
    out.palancas.sort((a, b) => netoDe(b) - netoDe(a));
    /* El puesto en NET si se mueve SOLO esa palanca. */
    const dist = (idx.liga.distribuciones['NET RTNG'] || []).filter(esNum);
    const puesto = (v) => dist.filter(x => x > v).length + 1;
    out.palancas.forEach((p) => {
      if (out.net && esNum(p.net) && dist.length) {
        p.puestoAntes = puesto(out.net.valor); p.puestoDespues = puesto(out.net.valor + p.net); p.de = dist.length;
      }
      p.texto = textoPalanca(p, 'equipo');
    });
    return out;
  }

  /* Las del jugador: lo que sumaría él, en puntos por partido, y cuánto le
     movería al NET de su equipo (por 100 posesiones del equipo). Solo lo
     que se le pide a su función (`POR_EJE`). */
  const PALANCAS_J = {
    'TS%': { que: 'eficiencia de tiro', pts: (d, J) => d * 2 * (J.TCI + 0.44 * J.T1I) },
    'eFG%': { que: 'tiros de campo', pts: (d, J) => d * 2 * J.TCI },
    'T3%': { que: 'triples', pts: (d, J) => d * 3 * J.T3I },
    'PPT3': { que: 'triples', pts: (d, J) => d * J.T3I },
    'PPT2': { que: 'dobles', pts: (d, J) => d * J.T2I },
    'T2%': { que: 'dobles', pts: (d, J) => d * 2 * J.T2I },
    'T1%': { que: 'libres', pts: (d, J) => d * J.T1I },
    'PPP': { que: 'jugadas que termina', pts: (d, J) => d * J.PLAYS },
    'PePP%': { que: 'pérdidas', pts: (d, J, E) => d * J.PLAYS * div(E.PTS, E.PLAYS - E.PP) },
    'RO%': { que: 'rebotes ofensivos', pts: (d, J, E) => d * (E.RO + E.RDopp) * E.PPP },
    'RD%': { que: 'rebotes defensivos', pts: (d, J, E) => d * (E.RD + E.ROopp) * div(E.PTSopp, E.PLAYSopp) },
    'PR': { que: 'recuperos', pts: (d, J, E) => d * div(E.PTSopp, E.PLAYSopp) },
  };
  /* Las que miden lo mismo con otra vara no se cuentan dos veces: de cada
     familia queda la que más vale. */
  const FAMILIA_J = { 'TS%': 'tiro', 'eFG%': 'tiro', 'PPP': 'tiro', 'T3%': 'triple', 'PPT3': 'triple', 'PPT2': 'doble', 'T2%': 'doble' };

  function proyeccionJugador(idx, j, eje) {
    const out = { palancas: [], net: null };
    if (!idx || !j || !idx.liga || typeof idx.get !== 'function') return out;
    const eq = idx.get(j['EQUIPO']);
    const E = eq && eq.promedios;
    if (!E) return out;
    const pos = esNum(E.POS) && E.POS > 0 ? E.POS : null;
    const mejores = {};
    (POR_EJE[eje] || POR_EJE.base).metricas.forEach((k) => {
      const m = PALANCAS_J[k];
      const r = m ? idx.leerJugador(j, k) : null;
      if (!r || !esNum(r.valor) || !esNum(r.percentil)) return;
      const pl = ESC.plan({ valor: r.valor, pct: r.percentil, dist: (idx.liga.distribucionesJ || {})[k], invertida: r.invertida });
      if (!pl || pl.tipo !== 'subir') return;
      const obj = pl.escalon.valor;
      const d = r.invertida ? r.valor - obj : obj - r.valor;
      const pts = m.pts(d, j, E);
      if (!esNum(pts) || pts <= 0.05) return;
      const dim = dimDe(k, 'jugador');
      const p = { clave: k, label: r.label, que: m.que, actual: r.formateado, objetivo: formato(k, obj),
        percentil: r.percentil, pts, tercio: pl.tercio, escalonPct: pl.escalon.pct,
        net: pos ? 100 * pts / pos : null, dim, lado: dim ? dim.lado : 'ataque' };
      escalonar(p, r, obj, d, dd => m.pts(dd, j, E), (idx.liga.distribucionesJ || {})[k], pos, null, pl.escalon.pct);
      const fam = FAMILIA_J[k] || k;
      if (!mejores[fam] || mejores[fam].pts < pts) mejores[fam] = p;
    });
    out.palancas = Object.keys(mejores).map(k => mejores[k]).sort((a, b) => b.pts - a.pts);
    out.palancas.forEach((p) => { p.texto = textoPalanca(p, 'jugador'); });
    return out;
  }

  /* ================================================== TRADE-OFFS (Fase 3)
     Cuánto se mueve una métrica cuando se empuja otra. Se mide PARTIDO A
     PARTIDO y DENTRO de cada equipo (cada valor menos el promedio de su
     equipo): así no se confunde «los equipos rápidos pierden más» con «el
     mismo equipo, una noche más rápida, pierde más». Con ~30 partidos por
     equipo un coeficiente propio sería ruido: es UNA pendiente para toda la
     liga, y se rotula «tendencia de la liga». Es correlación, no causa. */
  const PARES_EQ = [
    { id: 'ritmo-perdidas', palanca: 'PACE', consecuencia: 'PePP%', paso: 3, pasoTxt: '+3 posesiones de ritmo' },
    { id: 'ritmo-rebote', palanca: 'PACE', consecuencia: 'RO%', paso: 3, pasoTxt: '+3 posesiones de ritmo' },
    { id: 'triple-rebote', palanca: 'PT3%', consecuencia: 'RO%', paso: 0.05, pasoTxt: '+5 pp de jugadas que terminan en triple' },
    { id: 'triple-linea', palanca: 'PT3%', consecuencia: 'RTL%', paso: 0.05, pasoTxt: '+5 pp de jugadas que terminan en triple' },
    { id: 'presion-libres', palanca: 'PP Opp%', consecuencia: 'RTL Opp%', paso: 0.02, pasoTxt: '+2 pp de pérdidas forzadas' },
    { id: 'presion-tiro', palanca: 'PP Opp%', consecuencia: 'eFG Opp%', paso: 0.02, pasoTxt: '+2 pp de pérdidas forzadas' },
    { id: 'cristal-transicion', palanca: 'RO%', consecuencia: 'eFG Opp%', paso: 0.03, pasoTxt: '+3 pp de rebote ofensivo' },
    { id: 'linea-perdidas', palanca: 'RTL%', consecuencia: 'PePP%', paso: 0.03, pasoTxt: '+3 pp de viajes a la línea' },
  ];
  /* El jugador: uso y selección de tiro contra su eficiencia, en su propio
     log (partidos de 8+ minutos). */
  const PARES_J = [
    { id: 'uso-eficiencia', palanca: 'USG%', consecuencia: 'TS%', paso: 0.05, pasoTxt: '+5 pp de uso' },
    { id: 'uso-perdidas', palanca: 'USG%', consecuencia: 'PePP%', paso: 0.05, pasoTxt: '+5 pp de uso' },
    { id: 'triple-eficiencia', palanca: 'PT3%', consecuencia: 'TS%', paso: 0.10, pasoTxt: '+10 pp de jugadas que terminan en triple' },
  ];
  const INVERTIDAS = { 'PePP%': true, 'eFG Opp%': true, 'RTL Opp%': true, 'RO Opp%': true };
  const ROTULO_TO = { PACE: 'Ritmo', 'PT3%': 'Volumen de triples', 'PP Opp%': 'Presión defensiva', 'RO%': 'Rebote ofensivo',
    'RTL%': 'Viajes a la línea', 'PePP%': 'Pérdidas', 'eFG Opp%': 'Acierto del rival', 'RTL Opp%': 'Libres concedidos',
    'USG%': 'Uso', 'TS%': 'True Shooting' };
  const T_FIRME = 2, T_DEBIL = 1, MIN_PARTIDOS_TENDENCIA = 60, MIN_PARTIDOS_GRUPO = 3, MIN_MIN_JUGADOR = 8;

  /** Pendiente dentro de cada grupo (efecto fijo por grupo). PURA. */
  function pendienteDentro(grupos) {
    let sxx = 0, sxy = 0, syy = 0, n = 0, k = 0;
    grupos.forEach((l) => {
      if (l.length < MIN_PARTIDOS_GRUPO) return;
      k++;
      const mx = l.reduce((s, p) => s + p[0], 0) / l.length, my = l.reduce((s, p) => s + p[1], 0) / l.length;
      l.forEach((p) => { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; n++; });
    });
    if (n - k - 1 < 3 || sxx <= 0 || syy <= 0) return { n, grupos: k, b: null, r: null, t: null, estado: 'nula' };
    const b = sxy / sxx, r = sxy / Math.sqrt(sxx * syy);
    const resid = Math.max(syy - b * sxy, 0) / (n - k - 1);
    const se = Math.sqrt(resid / sxx);
    const t = se > 0 ? b / se : 0;
    const estado = n >= MIN_PARTIDOS_TENDENCIA && Math.abs(t) >= T_FIRME ? 'firme' : (Math.abs(t) >= T_DEBIL ? 'debil' : 'nula');
    return { n, grupos: k, b, r, t, estado };
  }

  /* El valor de una métrica en UN partido de un equipo. */
  function valorPartido(a, k) {
    const y = a.propio || {}, rv = a.rival || {};
    if (k === 'PACE') {
      if (!a.partidosConRival || !esNum(y.PLAYS) || !esNum(rv.PLAYS)) return null;
      const pos = ((y.PLAYS - (y.RO || 0)) + (rv.PLAYS - (rv.RO || 0))) / 2;
      const min = esNum(y.MIN) && y.MIN > 0 ? y.MIN : 200;
      return pos * 200 / min;
    }
    if (k === 'PT3%') return div(y.T3I, y.PLAYS);
    const v = a.factores ? a.factores[k] : null;
    return esNum(v) ? v : null;
  }

  const _tendencias = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /** Las tendencias de la liga del índice, una vez por índice. */
  function tendenciasLiga(idx) {
    if (!idx || typeof idx.lista !== 'function' || typeof idx.agregarPartidos !== 'function') return null;
    if (_tendencias && _tendencias.has(idx)) return _tendencias.get(idx);
    const porEquipo = idx.lista().map(e => (e.partidos || []).map(p => idx.agregarPartidos(e.clave, [p])));
    const eq = {};
    PARES_EQ.forEach((par) => {
      const grupos = porEquipo.map(l => l.map(a => [valorPartido(a, par.palanca), valorPartido(a, par.consecuencia)])
        .filter(p => esNum(p[0]) && esNum(p[1])));
      eq[par.id] = Object.assign({ par }, pendienteDentro(grupos));
    });
    const jug = {};
    const jp = idx.liga && idx.liga.jugadorPartidos;
    const filasJ = jp && typeof jp.values === 'function' ? [].concat(...Array.from(jp.values())) : [];
    PARES_J.forEach((par) => {
      const g = {};
      filasJ.forEach((f) => {
        if (!(f.MIN >= MIN_MIN_JUGADOR) || !esNum(f[par.palanca]) || !esNum(f[par.consecuencia])) return;
        const c = (f.__clave || f.NOMBRES) + '|' + (f.__equipo || f.EQUIPO);
        (g[c] = g[c] || []).push([f[par.palanca], f[par.consecuencia]]);
      });
      jug[par.id] = Object.assign({ par }, pendienteDentro(Object.keys(g).map(c => g[c])));
    });
    const out = { equipo: eq, jugador: jug };
    if (_tendencias) _tendencias.set(idx, out);
    return out;
  }

  /* Puntos por partido que vale mover la consecuencia `dy` (crudo). */
  function ptsConsecuencia(k, dy, P, L, J) {
    const bueno = INVERTIDAS[k] ? -dy : dy;
    if (J) {
      if (k === 'TS%') return bueno * 2 * ((J.TCI || 0) + 0.44 * (J.T1I || 0));
      if (PALANCAS_J[k] && P) return PALANCAS_J[k].pts(bueno, J, P);
      return null;
    }
    return PALANCAS_EQ[k] ? PALANCAS_EQ[k].pts(bueno, P, L) : null;
  }

  /* Lo que vale empujar la palanca, sin el trade-off. PACE: más
     posesiones para los dos lados, al neto por posesión del equipo. PT3%:
     jugadas que pasan del doble al triple, a la diferencia de rédito. */
  function ptsPalanca(k, d, P, L, idx, e) {
    if (k === 'PACE') {
      const o = idx.leer(e.clave, 'RTNG OFF'), df = idx.leer(e.clave, 'RTNG DEF');
      return o && df && esNum(o.valor) && esNum(df.valor) ? d * (o.valor - df.valor) / 100 : null;
    }
    if (k === 'PT3%') {
      const p3 = div(3 * (P.T3C || 0), P.T3I), p2 = div(2 * (P.T2C || 0), P.T2I);
      return esNum(p3) && esNum(p2) && esNum(P.PLAYS) ? d * P.PLAYS * (p3 - p2) : null;
    }
    return PALANCAS_EQ[k] ? PALANCAS_EQ[k].pts(d, P, L) : null;
  }

  /* Cómo se dice el movimiento de una métrica. */
  function txtDelta(k, dy) {
    if (k === 'PACE') return (dy >= 0 ? '+' : '−') + num(Math.abs(dy), 1) + ' posesiones';
    return (dy >= 0 ? '+' : '−') + num(Math.abs(dy) * 100, 1) + ' pp';
  }

  /** Los trade-offs cuyo ORIGEN es `k`, para un empuje `d` (en la unidad
      cruda de `k`, en la dirección buena). Solo los firmes cuestan. */
  function tradeoffsDe(tend, k, d, P, L, J) {
    if (!tend) return [];
    const lista = J ? tend.jugador : tend.equipo;
    return Object.keys(lista || {}).map(id => lista[id]).filter(x => x.par.palanca === k && x.estado === 'firme' && esNum(x.b))
      .map((x) => {
        const dy = x.b * d;
        const pts = ptsConsecuencia(x.par.consecuencia, dy, P, L, J);
        return { id: x.par.id, consecuencia: x.par.consecuencia, label: ROTULO_TO[x.par.consecuencia] || x.par.consecuencia,
          dy, delta: txtDelta(x.par.consecuencia, dy), pts: esNum(pts) ? pts : null, r: x.r, n: x.n,
          costo: esNum(pts) && pts < 0 };
      });
  }

  /** La matriz de un equipo: cada par con lo que gana la palanca, lo que
      mueve en la otra métrica, sus puntos y el neto. */
  function matrizEquipo(idx, e) {
    const tend = tendenciasLiga(idx);
    if (!tend || !e || !e.promedios) return null;
    const P = e.promedios, L = (idx.liga && idx.liga.tipo) || {};
    const filas = PARES_EQ.map((par) => {
      const t = tend.equipo[par.id];
      const dy = esNum(t.b) ? t.b * par.paso : null;
      const gana = ptsPalanca(par.palanca, par.paso, P, L, idx, e);
      const pierde = esNum(dy) ? ptsConsecuencia(par.consecuencia, dy, P, L) : null;
      const cuenta = t.estado === 'firme' && esNum(pierde);
      return { id: par.id, palanca: par.palanca, consecuencia: par.consecuencia,
        palancaLabel: ROTULO_TO[par.palanca], consecuenciaLabel: ROTULO_TO[par.consecuencia], paso: par.pasoTxt,
        estado: t.estado, r: t.r, t: t.t, n: t.n, grupos: t.grupos, dy, delta: esNum(dy) ? txtDelta(par.consecuencia, dy) : null,
        gana: esNum(gana) ? gana : null, pierde: cuenta ? pierde : null,
        neto: esNum(gana) ? gana + (cuenta ? pierde : 0) : null };
    });
    return { tipo: 'equipo', filas, partidos: (filas[0] || {}).n || 0 };
  }

  /** La del jugador: solo la consecuencia (lo que gana su equipo con más
      uso depende de a quién se le saca, y eso no lo dice su log). */
  function matrizJugador(idx, j) {
    const tend = tendenciasLiga(idx);
    if (!tend || !j) return null;
    const eq = typeof idx.get === 'function' ? idx.get(j['EQUIPO']) : null;
    const E = eq && eq.promedios;
    const filas = PARES_J.map((par) => {
      const t = tend.jugador[par.id];
      const dy = esNum(t.b) ? t.b * par.paso : null;
      const pts = esNum(dy) ? ptsConsecuencia(par.consecuencia, dy, E, null, j) : null;
      return { id: par.id, palanca: par.palanca, consecuencia: par.consecuencia,
        palancaLabel: ROTULO_TO[par.palanca], consecuenciaLabel: ROTULO_TO[par.consecuencia], paso: par.pasoTxt,
        estado: t.estado, r: t.r, t: t.t, n: t.n, grupos: t.grupos, dy, delta: esNum(dy) ? txtDelta(par.consecuencia, dy) : null,
        gana: null, pierde: t.estado === 'firme' && esNum(pts) ? pts : null, neto: null };
    });
    return { tipo: 'jugador', filas, partidos: (filas[0] || {}).n || 0 };
  }

  /* El percentil de un valor en la distribución de la liga, con la
     dirección: el mismo criterio de `idx.leer`. */
  function percentilDe(dist, v, invertida) { return ESC.percentilDe(dist, v, invertida); }

  /** Las metas escalonadas de una palanca: hoy → próximo ciclo (la mitad
      del camino al escalón, la meta real que fija el informe de ciclo) → el
      ESCALÓN REALISTA del tercio (`escPct`: el techo del tercio actual o el
      inicio del que sigue). Cada escalón con sus puntos, su Net y el
      trade-off de la liga. `p.umbral` y `p.escalon` son el mismo objeto. */
  function escalonar(p, r, obj, d, ptsFn, dist, pos, tradeoffFn, escPct) {
    const paso = (frac) => {
      const dd = d * frac;
      const valor = r.invertida ? r.valor - dd : r.valor + dd;
      const pts = ptsFn(dd);
      const to = tradeoffFn ? tradeoffFn(dd) : [];
      const costo = to.reduce((s, x) => s + (x.costo ? x.pts : 0), 0);
      const neto = esNum(pts) ? pts + costo : null;
      return { valor, formateado: formato(p.clave, valor), percentil: frac === 1 ? (esNum(escPct) ? escPct : percentilDe(dist, valor, r.invertida)) : percentilDe(dist, valor, r.invertida),
        pts, tradeoffs: to, costo, neto, net: pos && esNum(neto) ? 100 * neto / pos : null };
    };
    p.ciclo = paso(ESC.FRACCION_CICLO);
    p.umbral = paso(1);
    p.escalon = p.umbral;
  }

  const ZONAS_MEDIA = ['Z5', 'Z6', 'Z7', 'Z8', 'Z9'];
  const ajustado = (pts, tiros, liga) => (pts + K * liga) / (tiros + K);

  /** La calificación de una situación por puntos por tiro contra la liga. */
  function calificar(delta) {
    if (!esNum(delta)) return null;
    if (delta >= 0.12) return { etiqueta: 'Excelente', tono: 'pos' };
    if (delta >= 0.06) return { etiqueta: 'Bueno', tono: 'pos' };
    if (delta <= -0.12) return { etiqueta: 'Muy pobre', tono: 'neg' };
    if (delta <= -0.06) return { etiqueta: 'Pobre', tono: 'neg' };
    return { etiqueta: 'Promedio', tono: 'aviso' };
  }

  /** Los tipos de posesión que registra el play-by-play, con su nota. */
  function tiposDePosesion(acc, liga) {
    if (!acc || !liga || !Array.isArray(acc.f) || !Array.isArray(liga.f)) return [];
    const sit = [
      { id: 'transicion', label: 'Transición · 0-7 s', c: acc.f[0], l: liga.f[0] },
      { id: 'armado', label: 'Juego armado · 8-17 s', c: acc.f[1], l: liga.f[1] },
      { id: 'final', label: 'Final del reloj · 18-24 s', c: acc.f[2], l: liga.f[2] },
      { id: 'segunda', label: 'Segunda oportunidad · tras rebote ofensivo', c: acc.ro, l: liga.ro },
      { id: 'reinicio', label: 'Reinicio · tras falta recibida', c: acc.fa, l: liga.fa },
    ];
    const total = sit.slice(0, 3).reduce((a, s) => a + (Array.isArray(s.c) ? s.c[0] : 0), 0);
    return sit.map((s) => {
      if (!Array.isArray(s.c) || !Array.isArray(s.l) || !s.c[0] || !s.l[0]) return null;
      const lppt = s.l[2] / s.l[0];
      const ppt = s.c[2] / s.c[0];
      const cal = s.c[0] >= MIN_TIROS ? calificar(ajustado(s.c[2], s.c[0], lppt) - lppt) : null;
      return { id: s.id, label: s.label, tiros: s.c[0], conv: s.c[1], ppt, liga: lppt,
        parte: total && s.id !== 'segunda' && s.id !== 'reinicio' ? 100 * s.c[0] / total : null,
        etiqueta: cal ? cal.etiqueta : 'Muestra corta', tono: cal ? cal.tono : null };
    }).filter(Boolean);
  }

  /** La trampa de la media distancia: mucho volumen de dobles largos con
      puntos por tiro debajo de la liga en esas zonas. */
  function mediaDistancia(zonasEq, zonasLiga) {
    if (!Array.isArray(zonasEq) || !Array.isArray(zonasLiga)) return null;
    const suma = (lista, filtro) => lista.filter(filtro).reduce((a, z) => [a[0] + (z.i || 0), a[1] + (z.c || 0)], [0, 0]);
    const esCampo = (z) => /^Z\d+$/.test(z.zona);
    const enMedia = (z) => ZONAS_MEDIA.indexOf(z.zona) !== -1;
    const tot = suma(zonasEq, esCampo)[0], totL = suma(zonasLiga, esCampo)[0];
    const m = suma(zonasEq, enMedia), mL = suma(zonasLiga, enMedia);
    if (!tot || !totL || !mL[0] || m[0] < 30) return null;
    const parte = 100 * m[0] / tot, parteL = 100 * mL[0] / totL;
    const ppt = 2 * m[1] / m[0], pptL = 2 * mL[1] / mL[0];
    const delta = ajustado(2 * m[1], m[0], pptL) - pptL;
    return { tiros: m[0], conv: m[1], parte, parteL, ppt, pptL, delta,
      trampa: parte >= 1.3 * parteL && delta <= -0.05,
      arma: delta >= 0.06 };
  }

  /** Lo que el play-by-play agrega a las conclusiones de un equipo. */
  function pbpEquipo(paq) {
    const out = { fortalezas: [], ajustes: [], alertas: [], tipos: [] };
    if (!paq || !paq.liga) return out;
    const L = paq.liga;
    const rl = L.reloj || null;
    if (paq.reloj && paq.reloj.favor && rl && Array.isArray(rl.f) && rl.f.length === 3) {
      out.tipos = tiposDePosesion(paq.reloj.favor, { f: rl.f, ro: rl.ro, fa: rl.fa });
      out.tipos.forEach((t) => {
        if (t.etiqueta === 'Excelente') out.fortalezas.push({ titulo: t.label, valor: num(t.ppt, 2) + ' pts/tiro', fuente: 'pbp', tono: 'pos',
          sub: 'liga ' + num(t.liga, 2) + ' · ' + t.tiros + ' tiros', texto: 'Excelente en esta situación: es un arma para buscar.' });
        if (t.etiqueta === 'Muy pobre') out.alertas.push({ titulo: t.label, valor: num(t.ppt, 2) + ' pts/tiro', fuente: 'pbp', tono: 'neg',
          sub: 'liga ' + num(t.liga, 2) + ' · ' + t.tiros + ' tiros', texto: 'Muy pobre en esta situación: hay que dejar de llegar ahí o cambiar quién la resuelve.' });
      });
    }
    const md = paq.tiros ? mediaDistancia(paq.tiros.zonas, L.zonas) : null;
    if (md && md.trampa) out.alertas.push({ titulo: 'Trampa de media distancia', valor: num(md.parte, 0) + ' % de sus tiros', fuente: 'pbp', tono: 'neg',
      sub: 'liga ' + num(md.parteL, 0) + ' % · ' + num(md.ppt, 2) + ' pts/tiro contra ' + num(md.pptL, 2),
      texto: 'Abusa del doble largo y le rinde menos que a la liga: cada uno de esos tiros es un triple o un ataque al aro que no se tomó.' });
    else if (md && md.arma) out.fortalezas.push({ titulo: 'Media distancia', valor: num(md.ppt, 2) + ' pts/tiro', fuente: 'pbp', tono: 'pos',
      sub: 'liga ' + num(md.pptL, 2) + ' · ' + md.tiros + ' tiros', texto: 'La media distancia le rinde por encima de la liga: es un recurso, no una trampa.' });
    /* Pérdidas vivas: lo que el rival castiga en 7 segundos. Sale de sumar
       las pérdidas de sus jugadores (rendimiento.jugadores[].pp). */
    const R = paq.rendimiento && paq.rendimiento.jugadores;
    const C = L.rendimiento && L.rendimiento.cortes;
    if (R && C && C.tcdp) {
      const pp = Object.keys(R).reduce((a, k) => {
        const x = R[k] && R[k].pp;
        return Array.isArray(x) ? [a[0] + x[0], a[1] + x[1], a[2] + x[3]] : a;
      }, [0, 0, 0]);
      if (pp[0] >= 30) {
        const tcdp = pp[2] / pp[0];
        const robadas = pp[1] / pp[0];
        if (tcdp >= C.tcdp.p75) out.alertas.push({ titulo: 'Hemorragia por pérdidas vivas', valor: num(100 * tcdp, 0) + ' %', fuente: 'pbp', tono: 'neg',
          sub: 'de sus ' + pp[0] + ' pérdidas terminan en puntos del rival en 7 s · ' + num(100 * robadas, 0) + ' % robadas',
          texto: 'La pérdida viva es la asistencia del contraataque rival: rompe el repliegue antes de que la defensa se arme.' });
        else if (tcdp <= C.tcdp.p25) out.fortalezas.push({ titulo: 'Repliegue tras pérdida', valor: num(100 * tcdp, 0) + ' %', fuente: 'pbp', tono: 'pos',
          sub: 'de sus pérdidas terminan en puntos del rival en 7 s', texto: 'Cuando pierde, vuelve rápido: el rival casi no la castiga en transición.' });
      }
    }
    const cl = paq.clutch && paq.clutch.equipo;
    if (cl && cl.partidos >= 5 && esNum(cl.masMenos)) {
      if (cl.masMenos >= 10) out.fortalezas.push({ titulo: 'Cierres ajustados', valor: (cl.masMenos > 0 ? '+' : '') + cl.masMenos, fuente: 'pbp', tono: 'pos',
        sub: cl.ganados + '-' + cl.perdidos + ' en ' + cl.partidos + ' finales cerrados', texto: 'Gana los finales: sostener a quienes cierran.' });
      if (cl.masMenos <= -10) out.alertas.push({ titulo: 'Cierres ajustados', valor: String(cl.masMenos), fuente: 'pbp', tono: 'neg',
        sub: cl.ganados + '-' + cl.perdidos + ' en ' + cl.partidos + ' finales cerrados', texto: 'Pierde los finales: revisar quién toma el último tiro y cómo se llega.' });
    }
    /* PRESCRIPCIONES DEL PLAY-BY-PLAY (Bloque B): con los tiros reales del
       mapa y del reloj, cuánto vale corregir la trampa. Por partido sobre
       los partidos con tiros ubicados. */
    out.proyecciones = [];
    const pj = paq.partidos && (paq.partidos.conTiros || paq.partidos.validados);
    if (md && md.trampa && pj) {
      const campo = (paq.tiros.zonas || []).filter(z => /^Z\d+$/.test(z.zona));
      const resto = campo.filter(z => ZONAS_MEDIA.indexOf(z.zona) === -1);
      const tot = campo.reduce((a, z) => a + (z.i || 0), 0);
      const rTiros = resto.reduce((a, z) => a + (z.i || 0), 0);
      const rPts = resto.reduce((a, z) => a + (z.c || 0) * (/^Z1[0-4]$/.test(z.zona) ? 3 : 2), 0);
      const exceso = md.tiros - tot * md.parteL / 100;
      const pptResto = rTiros ? rPts / rTiros : null;
      if (exceso > 0 && esNum(pptResto) && pptResto > md.ppt) {
        out.proyecciones.push({ titulo: 'Media distancia → aro y triple', fuente: 'pbp', tono: 'info',
          valor: '+' + num(exceso * (pptResto - md.ppt) / pj, 1) + ' pts/partido',
          sub: 'llevar ' + num(exceso / pj, 1) + ' dobles largos por partido a la parte de la liga (' + num(md.parteL, 0) + ' %), a ' + num(pptResto, 2) + ' pts/tiro de sus otras zonas',
          texto: 'Costo de oportunidad: cada doble largo de más es un tiro de ' + num(md.ppt, 2) + ' que pudo ser uno de ' + num(pptResto, 2) + '. No cambia el ritmo ni la identidad: cambia desde dónde termina la jugada.' });
      }
    }
    const fin = (out.tipos || []).find(t => t.id === 'final');
    const armado = (out.tipos || []).find(t => t.id === 'armado');
    if (fin && armado && pj && (fin.etiqueta === 'Pobre' || fin.etiqueta === 'Muy pobre') && armado.ppt > fin.ppt) {
      const mover = 0.25 * fin.tiros;
      out.proyecciones.push({ titulo: 'Final del reloj → juego armado', fuente: 'pbp', tono: 'info',
        valor: '+' + num(mover * (armado.ppt - fin.ppt) / pj, 1) + ' pts/partido',
        sub: 'resolver antes el 25 % de los ' + fin.tiros + ' tiros de 18-24 s, a los ' + num(armado.ppt, 2) + ' pts/tiro de su juego armado',
        texto: 'Sostenibilidad: el ataque que llega tarde vive de la inspiración. Un segundo pase antes del segundo 17 vale más que un tiro forzado al final.' });
    }
    const fe = paq.rendimiento && paq.rendimiento.faltasEq;
    if (Array.isArray(fe) && fe[0] >= 20 && fe[3] > 0 && fe[1] >= 1.25 * fe[3] && fe[1] - fe[3] >= 5) {
      out.ajustes.push({ titulo: 'Bonus de faltas', valor: fe[1] + ' cuartos', fuente: 'pbp', tono: 'aviso',
        sub: 'en bonus contra ' + fe[3] + ' del rival · ' + fe[2] + ' prematuros', texto: 'Llega al bonus antes que el rival: menos faltas lejos del aro en la primera mitad del cuarto.' });
    }
    return out;
  }

  /** Lo que el play-by-play agrega a las conclusiones de un jugador: las
      fichas de su card de Rendimiento con tono, en los tres ejes. */
  function pbpJugador(paq, nombre) {
    const out = { fortalezas: [], ajustes: [], alertas: [], tipos: [] };
    if (!paq || !nombre) return out;
    const R = (typeof SGADD_RENDIMIENTO !== 'undefined') ? SGADD_RENDIMIENTO
      : (function () { try { return require('./sgadd-rendimiento.js'); } catch (e) { return null; } })();
    if (!R || typeof R.analizar !== 'function') return out;
    let a = null;
    try { a = R.analizar(paq, nombre); } catch (e) { a = null; }
    if (!a || !Array.isArray(a.semaforo)) return out;
    const TEXTO = {
      'On/Off Net': { pos: 'El equipo rinde más con él en cancha que sin él.', neg: 'El equipo rinde menos con él en cancha que sin él.', aviso: 'Con y sin él en cancha el equipo rinde parecido.' },
      'Pts/tiro': { pos: 'Cada tiro suyo rinde por encima de la competencia.', neg: 'Sus tiros rinden debajo de la competencia.', aviso: 'Sus tiros rinden en el rango de la competencia.' },
      'TCDP': { pos: 'Cuando pierde, el rival casi no lo castiga en 7 segundos.', neg: 'Sus pérdidas terminan en puntos rápidos del rival: son la asistencia del contraataque.', aviso: 'El rival le castiga las pérdidas como al resto.' },
      'IDE': { neg: 'Después de un error propio comete faltas por frustración.' },
    };
    a.semaforo.forEach((c) => {
      const t = TEXTO[c.label] && TEXTO[c.label][c.tono];
      const it = { titulo: c.label, valor: c.valor, fuente: 'pbp', tono: c.tono, texto: t || '' };
      if (c.tono === 'pos') out.fortalezas.push(it);
      else if (c.tono === 'neg') out.alertas.push(it);
      else if (c.tono === 'aviso') out.ajustes.push(it);
    });
    return out;
  }

  /* ================================================== VISTA */

  function vista() {
    if (typeof SGADD_RENDIMIENTO !== 'undefined' && SGADD_RENDIMIENTO.vista) return SGADD_RENDIMIENTO.vista;
    try { return require('./sgadd-rendimiento.js').vista; } catch (e) { return null; }
  }

  /* `marca`: la sub-card del informe (solo en el diagnóstico de EQUIPO; literal
     para que el test la compare contra la estructura). */
  const MARCA_EJE = {
    fortalezas: ' data-subcard="equipo.diagnostico.sostener"',
    ajustes: ' data-subcard="equipo.diagnostico.ajustes"',
    alertas: ' data-subcard="equipo.diagnostico.quiebre"',
  };
  const EJES = [
    { id: 'fortalezas', titulo: 'Lo que se hace bien y hay que sostener', marca: '▲', tono: 'pos', vacio: 'Nada en el tercio superior (P67 o más) todavía.' },
    { id: 'ajustes', titulo: 'Ajustes alcanzables', marca: '●', tono: 'aviso', vacio: 'Sin ajustes de rango medio para priorizar.' },
    { id: 'alertas', titulo: 'Puntos de quiebre', marca: '▼', tono: 'neg', vacio: 'Sin puntos de quiebre: ninguna métrica en el tercio inferior (bajo P34).' },
  ];

  function itemHtml(it) {
    return `<li class="concl-item${(' rend-t-' + (it.tono || 'nulo'))}">
      <div class="concl-item-c"><b>${esc(it.titulo)}</b><span class="concl-valor">${esc(it.valor)}${it.delta ? ` <span class="delta-chip delta-${esc(it.delta.tono)}" title="${esc(it.delta.titulo || '')}">${esc(it.delta.texto)}</span>` : ''}</span></div>
      ${it.vsReg ? `<div class="concl-vsreg">${esc(it.vsReg)}</div>` : ''}
      ${it.sub ? `<div class="concl-sub">${esc(it.sub)}</div>` : ''}
      ${it.texto ? `<div class="concl-texto">${esc(it.texto)}</div>` : ''}
      ${it.fuente === 'pbp' ? '<span class="concl-fuente" title="Del play-by-play">PBP</span>' : ''}</li>`;
  }

  /** Los tres ejes, en columnas. `marcar`: una sub-card por eje. */
  function ejesHtml(c, marcar) {
    const grupo = marcar ? ' data-subcard-de="equipo.diagnostico.sostener equipo.diagnostico.ajustes equipo.diagnostico.quiebre"' : '';
    return `<div class="concl-ejes"${grupo}>${EJES.map((x) => {
      const lista = (c && c[x.id]) || [];
      return `<div class="concl-eje rend-t-${x.tono}"${marcar ? MARCA_EJE[x.id] : ''}>
        <div class="concl-eje-t"><span aria-hidden="true">${x.marca}</span> ${esc(x.titulo)}</div>
        ${lista.length ? `<ul class="concl-lista">${lista.map(itemHtml).join('')}</ul>` : `<p class="concl-vacio">${esc(x.vacio)}</p>`}
      </div>`;
    }).join('')}</div>`;
  }

  /* Las fichas Bento de un equipo (la cabecera y los indicadores de cada
     pestaña de Equipos): valor, liga, puesto y percentil, con el semáforo
     clínico. El ritmo y el reparto del tiro van en azul informativo: no
     tienen lado bueno (punto 4). Una muestra corta lleva `~` y sin color. */
  /* El delta contra la Regular de una lectura (null fuera de una fase de
     eliminación): el chip lo arma SGADD_MUESTRA, la misma pieza que statCard. */
  const MUESTRA = () => (typeof SGADD_MUESTRA !== 'undefined' ? SGADD_MUESTRA : require('./sgadd-muestra.js'));
  const NUCLEO = () => (typeof SGADD !== 'undefined' ? SGADD : require('./sgadd-core.js'));
  function deltaDe(r) {
    if (!r || !r.propio || !r.propio.rotulo) return null;
    return MUESTRA().chipDelta(r.propio, (d) => NUCLEO().formatear(r.clave, d));
  }
  /* «¿Nació en la fase o ya lo traía?», para un ítem del diagnóstico. */
  function lecturaVsReg(r, fuerte) {
    if (!r || !r.propio || !r.propio.rotulo) return '';
    return MUESTRA().lecturaDelta(r.propio, fuerte, (d) => NUCLEO().formatear(r.clave, d));
  }

  const INFORMATIVAS = ['PACE', 'PT3%', 'PT2%', 'PT1%', 'PLAYS', 'POS', 'T2I', 'T3I', 'T1I', 'T2C', 'T3C', 'T1C'];
  function fichaEquipo(idx, e, k) {
    const r = idx.leer(e.clave, k);
    if (!r) return null;
    const rk = typeof idx.ranking === 'function' ? idx.ranking(e.clave, k) : null;
    const info = r.descriptiva || INFORMATIVAS.indexOf(k) !== -1;
    const corta = r.muestraSuficiente === false;
    const tono = r.valor === null ? null : info ? 'info' : (corta ? null : tonoPct(r.percentil));
    const cd = deltaDe(r);
    const sub = [cd && cd.base ? 'Reg ' + cd.base : '',
      r.tipoFormateado && r.tipo !== null ? 'liga ' + r.tipoFormateado : '',
      rk ? rk.puesto + '° de ' + rk.de : '',
      esNum(r.percentil) && !info ? 'p' + Math.round(r.percentil) : ''].filter(Boolean).join(' · ');
    return { label: r.label, valor: r.formateado + (corta && !info ? ' ~' : ''), sub, tono, delta: cd };
  }
  function fichasEquipo(idx, e, claves) {
    const V = vista();
    if (!V || !idx || !e) return '';
    const fichas = (claves || []).map(k => fichaEquipo(idx, e, k)).filter(Boolean);
    return fichas.length ? `<div class="rend-raiz"><div class="rend-fichas concl-fichas">${fichas.map(V.ficha).join('')}</div></div>` : '';
  }

  /** Bloque A · las cuatro dimensiones, ataque y defensa, en micro-cards. */
  function dimensionesHtml(dims) {
    const V = vista();
    if (!V || !dims || !dims.length) return '';
    const lado = (l) => {
      const t = l.tono || 'info';
      const valor = l.percentil == null ? 'descriptivo' : 'p' + Math.round(l.percentil);
      const sub = l.metricas.map(m => m.label + ' ' + m.valor + (m.info || m.percentil == null ? '' : ' (p' + Math.round(m.percentil) + ')')).join(' · ');
      return V.ficha({ label: l.lado === 'defensa' ? 'Defensa' : 'Ataque', valor, sub, tono: t });
    };
    return `<div class="concl-dims" data-concl-dims="1"><div class="concl-eje-t">Las cuatro dimensiones · ataque y defensa contra la liga</div>
      <div class="concl-dims-grid">${dims.map(d => `<div class="rend-card concl-dim" data-dim="${esc(d.id)}">
        <div class="rend-card-t">${esc(d.label)}</div>
        <div class="rend-fichas">${d.lados.map(lado).join('')}</div></div>`).join('')}</div></div>`;
  }

  /** Bloque B · la proyección de umbrales de mejora: cada palanca medida
      SOLA, con lo que vale en puntos y en NET. La primera es la palanca. */
  function proyeccionHtml(p, tipo) {
    const V = vista();
    if (!V || !p) return '';
    const pal = (p.palancas || []).slice(0, 4);
    const cuerpo = pal.length ? pal.map((x, i) => `<div class="rend-card concl-palanca${i === 0 ? ' concl-palanca-1' : ''}" data-palanca="${esc(x.clave)}">
        <div class="rend-card-t">${i === 0 ? '◆ Palanca principal · ' : ''}${esc(x.label)}${x.dim ? ' · ' + esc(x.dim.label.toLowerCase()) + ' · ' + esc(x.lado) : ''}</div>
        <div class="rend-fichas">
          ${V.ficha({ label: 'Hoy', valor: x.actual, sub: 'percentil ' + Math.round(x.percentil), tono: tonoPct(x.percentil) })}
          ${x.ciclo ? V.ficha({ label: 'Próximo ciclo', valor: x.ciclo.formateado, sub: (esNum(x.ciclo.percentil) ? 'percentil ' + Math.round(x.ciclo.percentil) + ' · ' : '')
            + (esNum(x.ciclo.neto) ? (x.ciclo.neto >= 0 ? '+' : '−') + num(Math.abs(x.ciclo.neto), 1) + ' pts netos' : 'la mitad del camino'), tono: 'aviso' }) : ''}
          ${V.ficha({ label: 'Escalón realista', valor: x.objetivo, sub: 'percentil ' + Math.round(x.escalonPct) + ' · ' + (x.tercio === 'inferior' ? 'techo del tercio inferior' : 'techo del tercio medio'), tono: 'pos' })}
          ${V.ficha({ label: tipo === 'jugador' ? 'Suma él' : 'Recupera', valor: '+' + num(x.pts, 1) + ' pts', sub: 'por partido', tono: 'info' })}
          ${esNum(x.net) ? V.ficha({ label: 'Net Rating', valor: '+' + num(x.net, 1), sub: tipo === 'jugador' ? 'del equipo, por 100 posesiones'
            : (x.puestoAntes ? 'puesto ' + x.puestoAntes + '° → ' + x.puestoDespues + '° de ' + x.de : 'por 100 posesiones'), tono: 'info' }) : ''}
        </div>
        ${tradeoffAviso(x)}
        <p class="concl-texto">${esc(x.texto)}</p></div>`).join('')
      : `<p class="concl-vacio">Todas las palancas con mecanismo de puntos ya están en el tercio superior (P67 o más): el trabajo es sostener.</p>`;
    return `<div class="concl-proy" data-concl-proyeccion="1"><div class="concl-eje-t">📈 Proyección de umbrales de mejora</div>
      <p class="rend-pie-t">Cuánto vale llevar cada métrica al próximo escalón realista de su tercio de la liga (nunca un salto de tercio y medio), con los intentos, las pérdidas y los rebotes reales ${tipo === 'jugador' ? 'del jugador y de su equipo' : 'del equipo'}. Cada palanca se mide sola: no se suman.</p>
      <div class="concl-palancas">${cuerpo}</div>
      <details class="rend-detalle"><summary>Cómo se calcula</summary><ul>
        <li>Tiro: la diferencia de eFG% por dos por los tiros de campo por partido; los libres, por los intentos.</li>
        <li>Pérdidas: cada pérdida evitada vale lo que rinde una jugada que sí termina en tiro.</li>
        <li>Rebote: cada rebote ganado de los disponibles es una jugada más (o una menos del rival), al valor de la jugada.</li>
        <li>Net Rating: los puntos sobre las posesiones del equipo, por 100. El puesto es el que tendría moviendo SOLO esa palanca.</li>
        <li>Escalón realista: el techo del tercio en que está la métrica (P33 si está en el inferior, P66 en el medio), o el inicio del que sigue si le faltan menos de 5 puntos. Próximo ciclo: la mitad del camino a ese escalón, la misma meta real del informe de ciclo. Sus puntos ya descuentan el trade-off de la liga.</li>
        <li>La relación asistencias/pérdidas no se proyecta: no tiene un camino directo a puntos y no se le inventa uno.</li>
      </ul></details></div>`;
  }

  /* La advertencia de una palanca: lo que la liga proyecta que se pierde
     en otra métrica al buscar el umbral, y el neto. */
  function tradeoffAviso(x) {
    const u = x.umbral;
    if (!u || !u.tradeoffs || !u.tradeoffs.length) return '';
    const signo = (v) => (v >= 0 ? '+' : '−') + num(Math.abs(v), 1);
    return `<div class="concl-tradeoff" data-tradeoff="${esc(x.clave)}">${u.tradeoffs.map(t =>
      `<p>⚖ <b>Trade-off · tendencia de la liga:</b> si se busca el escalón en ${esc(x.label)}, la liga proyecta ${esc(t.delta)} en ${esc(t.label)}`
      + (esNum(t.pts) ? ' (' + signo(t.pts) + ' pts)' : '') + '.</p>').join('')}
      ${esNum(u.neto) ? '<p class="concl-tradeoff-neto">Neto en el marcador: ' + signo(u.neto) + ' pts por partido'
        + (esNum(u.net) ? ' · ' + signo(u.net) + ' de Net' : '') + '.</p>' : ''}</div>`;
  }

  const MARCA_TO = { firme: { m: '▲', t: 'tendencia firme' }, debil: { m: '●', t: 'señal débil' },
    nula: { m: '◆', t: 'sin tendencia clara' } };

  /** La matriz de trade-offs: qué se mueve en otra métrica cuando se
      empuja una, con su rédito, su costo y el neto. */
  function matrizHtml(mz) {
    const V = vista();
    if (!V || !mz || !mz.filas || !mz.filas.length) return '';
    const pts = (v) => (esNum(v) ? (v >= 0 ? '+' : '−') + num(Math.abs(v), 1) + ' pts' : '—');
    const eq = mz.tipo === 'equipo';
    const celdas = mz.filas.map((f) => {
      const m = MARCA_TO[f.estado] || MARCA_TO.nula;
      const firme = f.estado === 'firme';
      return `<div class="rend-card concl-to concl-to-${esc(f.estado)}" data-trade-off="${esc(f.id)}">
        <div class="rend-card-t">${esc(f.palancaLabel)} → ${esc(f.consecuenciaLabel)}</div>
        <p class="concl-to-paso">Si se busca ${esc(f.paso)}…</p>
        <div class="rend-fichas">
          ${V.ficha({ label: f.consecuenciaLabel, valor: f.delta || '—', sub: m.m + ' ' + m.t, tono: firme ? 'aviso' : 'info' })}
          ${eq ? V.ficha({ label: 'Rédito', valor: pts(f.gana), sub: 'lo que suma la palanca', tono: 'info' }) : ''}
          ${V.ficha({ label: 'Costo', valor: firme ? pts(f.pierde) : 'no se cuenta', sub: firme ? 'en esa otra métrica' : 'la liga no lo sostiene',
            tono: firme && esNum(f.pierde) && f.pierde < 0 ? 'neg' : 'info' })}
          ${eq ? V.ficha({ label: 'Neto', valor: pts(f.neto), sub: 'por partido', tono: esNum(f.neto) ? (f.neto >= 0 ? 'pos' : 'neg') : 'info' }) : ''}
        </div>
        <p class="rend-pie-t">r = ${num(f.r, 2)} sobre ${f.n} partidos${f.grupos ? ' de ' + f.grupos + (eq ? ' equipos' : ' jugadores') : ''}.</p>
      </div>`;
    }).join('');
    const quien = eq ? 'equipo' : 'jugador';
    return `<div class="concl-proy concl-matriz" data-concl-matriz="${esc(mz.tipo)}"><div class="concl-eje-t">⚖ Matriz de trade-offs · tendencias de la liga</div>
      <p class="rend-pie-t">Cuánto se mueve otra métrica cuando se empuja una, medido partido a partido y dentro de cada ${quien} de la liga. Solo las tendencias firmes se descuentan del neto.</p>
      <div class="concl-palancas">${celdas}</div>
      <details class="rend-detalle"><summary>Cómo se calcula</summary><ul>
        <li>Cada valor de un partido se compara con el promedio de ${eq ? 'su equipo' : 'ese jugador (partidos de 8 minutos o más)'}: la pendiente dice qué pasa cuando el MISMO ${quien} cambia, no cuando se comparan dos distintos.</li>
        <li>Es una sola pendiente para toda la liga: con unos 30 partidos por ${quien}, una propia sería ruido.</li>
        <li>Firme: la pendiente está a 2 errores estándar o más de cero, con 60 partidos o más. Señal débil: entre 1 y 2. Debajo, sin tendencia.</li>
        <li>Es una tendencia, no una causa: una noche con muchas pérdidas también termina posesiones antes y sube el ritmo.</li>
        ${eq ? '<li>El rédito del ritmo son las posesiones de más para los dos lados, al neto por posesión del equipo; el del triple, las jugadas que pasan del doble al triple, a la diferencia de rédito.</li>'
          : '<li>Al jugador no se le calcula rédito: lo que gana el equipo con más uso depende de a quién se le saca, y eso su log no lo dice.</li>'}
      </ul></details></div>`;
  }

  /** Las barras de los tipos de posesión. */
  function tiposHtml(tipos) {
    const V = vista();
    if (!V || !tipos || !tipos.length) return '';
    return `<div class="concl-tipos"><div class="concl-eje-t">Tipos de posesión · puntos por tiro contra la liga</div>
      <div class="rend-barras">${tipos.map(t => V.barra({
        label: t.label + ' · ' + t.etiqueta, tono: t.tono || 'info',
        sub: num(t.ppt, 2) + ' (liga ' + num(t.liga, 2) + ') · ' + t.conv + '/' + t.tiros + (t.parte != null ? ' · ' + num(t.parte, 0) + ' % de sus tiros' : ''),
        pct: Math.max(4, Math.min(100, 50 + 250 * (t.ppt - t.liga))),
      })).join('')}</div></div>`;
  }

  /** La card. `c` es el resultado de `equipo` o `jugador`; `ranura` es el
      lugar del play-by-play (vacío sin la capa). */
  function html(c, opciones) {
    const o = opciones || {};
    const resumen = [
      c.fortalezas.length + ' para sostener', c.ajustes.length + ' ajustes', c.alertas.length + ' puntos de quiebre',
    ].join(' · ');
    const filo = filosofiaHtml(c.filosofia, c.alertas.length > 0);
    const contexto = filo + (o.contexto ? `<p class="rend-pie-t">${esc(o.contexto)}</p>` : '');
    /* Sub-cards del informe (punto 195): solo el de equipo. Una pieza sin
       contenido no lleva marca, así el modal la puede deshabilitar. */
    const eq = (o.tipo || 'equipo') === 'equipo';
    const pieza = (abre, h) => (eq && h ? abre + h + '</div>' : h);
    const grupo = eq ? ' data-subcard-de="equipo.diagnostico.encabezado equipo.diagnostico.sostener equipo.diagnostico.ajustes equipo.diagnostico.quiebre equipo.diagnostico.dimensiones equipo.diagnostico.proyeccion equipo.diagnostico.matriz equipo.diagnostico.momentos equipo.diagnostico.tipos equipo.diagnostico.prescripciones"' : '';
    const encabezado = `<div class="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h4 class="rend-card-t" style="margin:0">🩺 Diagnóstico para el cuerpo técnico</h4>
        <span class="concl-resumen">${esc(resumen)}</span>
      </div>
      ${contexto}`;
    return `<section class="rend-raiz concl-card card rounded-xl p-4 sm:p-5 border border-hairline" data-conclusiones="${esc(o.tipo || 'equipo')}"${grupo}>
      ${pieza('<div data-subcard="equipo.diagnostico.encabezado">', encabezado)}
      ${ejesHtml(c, eq)}
      ${pieza('<div data-subcard="equipo.diagnostico.dimensiones">', dimensionesHtml(c.dimensiones))}
      ${pieza('<div data-subcard="equipo.diagnostico.proyeccion">', proyeccionHtml(c.proyeccion, o.tipo))}
      ${pieza('<div data-subcard="equipo.diagnostico.matriz">', matrizHtml(c.matriz))}
      ${o.ranura || ''}
      <details class="rend-detalle mt-2"><summary>Cómo se arma</summary><ul>
        <li>Por tercios de la liga: verde desde el percentil 67, ámbar entre 34 y 66, rojo debajo de 34. Siempre con la dirección de cada métrica: perder menos pelotas es estar arriba.</li>
        <li>Los ajustes son solo variables entrenables en el corto plazo, primero las que más margen tienen.</li>
        ${o.tipo === 'jugador' ? '<li>Al jugador se lo mide con las métricas de su función en cancha: no se le pide a cada rol lo que no le toca.</li>' : ''}
        <li>Lo marcado PBP sale del play-by-play: las situaciones de posesión, la media distancia, las pérdidas que el rival castiga en 7 segundos, los cierres ajustados y el bonus.</li>
      </ul></details>
    </section>`;
  }

  /** El bloque del play-by-play que se monta dentro de la card. */
  function pbpHtml(p, equipo) {
    if (!p) return '';
    const proy = p.proyecciones || [];
    const hay = p.fortalezas.length + p.ajustes.length + p.alertas.length + (p.tipos ? p.tipos.length : 0) + proy.length;
    if (!hay) return '';
    const pieza = (abre, h) => (equipo && h ? abre + h + '</div>' : h);
    const grupo = equipo ? ' data-subcard-de="equipo.diagnostico.momentos equipo.diagnostico.tipos equipo.diagnostico.prescripciones"' : '';
    const momentos = p.fortalezas.length + p.ajustes.length + p.alertas.length
      ? `<div class="concl-eje-t concl-pbp-t">Micro-momentos del play-by-play</div>${ejesHtml(p)}` : '';
    const prescripciones = proy.length ? `<div class="concl-proy" data-concl-proyeccion-pbp="1"><div class="concl-eje-t">📈 Prescripciones desde el mapa y el reloj</div>
        <ul class="concl-lista">${proy.map(itemHtml).join('')}</ul></div>` : '';
    return `<div class="concl-pbp"${grupo}>
      ${pieza('<div data-subcard="equipo.diagnostico.momentos">', momentos)}
      ${pieza('<div data-subcard="equipo.diagnostico.tipos">', tiposHtml(p.tipos))}
      ${pieza('<div data-subcard="equipo.diagnostico.prescripciones">', prescripciones)}</div>`;
  }

  return { DIMENSIONES, FILOSOFIAS, DetectarFilosofiaDT, puntajesBox, senalesPbp, puntajesPbp, filosofiaHibrida, filosofiaHtml, refinarFilosofia, dimensiones, dimDe, dimensionesHtml, valorObjetivo, proyeccionEquipo, proyeccionJugador, proyeccionHtml,
    PALANCAS_EQ, PALANCAS_J, OBJETIVO, PARES_EQ, PARES_J, pendienteDentro, valorPartido, tendenciasLiga, tradeoffsDe,
    matrizEquipo, matrizJugador, matrizHtml, percentilDe, escalonar,
    VERDE, ROJO, tonoPct, equipo, jugador, ejeDe, POR_EJE, EQ, JUG,
    calificar, tiposDePosesion, fichaEquipo, fichasEquipo, mediaDistancia, pbpEquipo, pbpJugador, html, pbpHtml, ejesHtml };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_CONCLUSIONES;
