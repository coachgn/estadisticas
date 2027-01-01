/* =====================================================================
   test-forma.js · la forma contra lo proyectado (punto 185)

   Dos bases: una LIGA ARMADA a mano (ocho equipos con nombres de
   La Plata de verdad, 56 partidos, con el box de cada uno) para fijar
   cada regla con un caso exacto, y el snapshot de la demo para medir que
   el motor anda con datos que no inventamos.

     node test-forma.js
   ===================================================================== */
'use strict';
const fs = require('fs');
global.SGADD = require('./js/sgadd-core.js');
const DEMO = require('./js/sgadd-demo.js');
const F4 = require('./js/sgadd-4factores.js');
const FO = require('./js/sgadd-forma.js');

let ok = 0, mal = 0;
const titulo = (t) => console.log('\n' + t);
function check(nombre, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}
const cerca = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol);

/* Los emergentes de un HTML, decodificados como lo haría el navegador (entidades → JSON). */
const deco = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const pops = (h) => (h.match(/data-forma-pop="[^"]*"/g) || []).map(m => JSON.parse(deco(m.slice(16, -1))));
const textoPop = (h) => pops(h).map(it => it.map(x => x.t + '\n' + (x.d || '')).join('\n')).join('\n');

/* ---------------------------------------------------------------------
   LA LIGA ARMADA · ocho equipos, ida y vuelta (56 partidos, 14 fechas).
   Con 8 equipos hacen falta max(20, 16) = 20 partidos previos: se
   proyecta desde la fecha 5 (20 previos exactos), o sea 36 partidos.
   --------------------------------------------------------------------- */
const NOMBRES = ['ATENAS A', 'PLATENSE A', 'NAUTICO ENSENADA', 'UNIVERSAL', 'ASTILLERO', 'BANCO PROVINCIA', 'ATENAS B', 'DEPORTIVO LA PLATA'];
const JUGADORES = ['ALFA', 'BETA', 'GAMMA', 'DELTA', 'EPSILON', 'ZETA', 'ETA', 'THETA', 'IOTA'];
const MIN_BASE = [32, 30, 28, 26, 24, 14, 10, 8, 4];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Emparejamientos por fecha (método del círculo), ida y vuelta. */
function fixture(n) {
  const eq = Array.from({ length: n }, (_, i) => i), rondas = [];
  for (let r = 0; r < n - 1; r++) {
    const par = [];
    for (let i = 0; i < n / 2; i++) par.push([eq[i], eq[n - 1 - i]]);
    rondas.push(par);
    eq.splice(1, 0, eq.pop());
  }
  const vuelta = rondas.map(r => r.map(([a, b]) => [b, a]));
  return rondas.concat(vuelta);
}

/**
 * `cfg.sesgoDesde`: desde esa fecha (índice) los locales rinden +30 de ORTG
 * (sirve para probar que lo futuro no se filtra a lo anterior).
 * Devuelve el índice falso y las estructuras para poder mutarlas.
 */
function ligaArmada(cfg) {
  const c = cfg || {};
  const rnd = mulberry(c.semilla || 7);
  const fuerza = NOMBRES.map((_, i) => (i - 3.5) * 1.6);
  const equipos = NOMBRES.map(n => ({ clave: n, nombre: n, partidos: [], factoresPartido: [], partidosPorId: new Map() }));
  const cajas = new Map();   // id → { lados: [...] }
  const rondas = fixture(NOMBRES.length).slice(0, c.fechas || 14);
  const base = new Date(2026, 2, 1).getTime();
  rondas.forEach((par, r) => {
    const fechaDate = new Date(base + r * 7 * 86400000);
    par.forEach(([iL, iV]) => {
      const L = equipos[iL], V = equipos[iV];
      const id = fechaDate.toISOString().slice(0, 10) + '_' + L.clave + '-vs-' + V.clave;
      const sesgo = (c.sesgoDesde !== undefined && r >= c.sesgoDesde) ? 30 : 0;
      const pos = 70 + (rnd() - 0.5) * 6;
      const ortL = 100 + (fuerza[iL] - fuerza[iV]) * 0.6 + 2 + (rnd() - 0.5) * 14 + sesgo;
      const ortV = 100 + (fuerza[iV] - fuerza[iL]) * 0.6 + (rnd() - 0.5) * 14;
      const ptsL = Math.round(pos * ortL / 100), ptsV = Math.round(pos * ortV / 100);
      const lado = (E, R, propio, ortg, drtg, pts, opp, cond) => {
        const t3i = 18 + Math.round(rnd() * 6), t3c = Math.round(t3i * (0.30 + rnd() * 0.08));
        const fila = {
          FECHA: 'Date(' + fechaDate.getFullYear() + ',' + fechaDate.getMonth() + ',' + fechaDate.getDate() + ')',
          PARTIDO: L.clave + ' vs ' + V.clave, EQUIPO: E.clave, CONDICION: cond, PTS: pts, PTSopp: opp,
          RESULTADO: pts > opp ? 'GANADO' : 'PERDIDO', 'T3%': t3c / t3i, T3I: t3i, T3C: t3c,
          FASE: 'REGULAR', TORNEO: '',
          __id: id, __partido: L.clave + ' vs ' + V.clave, __fecha: fechaDate,
        };
        const fac = { FECHA: fila.FECHA, CONDICION: cond, PTS: pts, PTSopp: opp, 'RTNG OFF': ortg, 'RTNG DEF': drtg, 'NET RTNG': ortg - drtg,
          'eFG%': 0.5 + (rnd() - 0.5) * 0.1, 'eFG Opp%': 0.5 + (rnd() - 0.5) * 0.1, 'PP%': 0.15 + (rnd() - 0.5) * 0.04, 'PP Opp%': 0.15 + (rnd() - 0.5) * 0.04,
          'RO%': 0.28 + (rnd() - 0.5) * 0.06, 'RO Opp%': 0.28 + (rnd() - 0.5) * 0.06, 'RTL%': 0.2 + (rnd() - 0.5) * 0.06, 'RTL Opp%': 0.2 + (rnd() - 0.5) * 0.06,
          __id: id, __partido: fila.PARTIDO, __fecha: fechaDate };
        E.partidos.push(fila); E.factoresPartido.push(fac); E.partidosPorId.set(id, fila);
        const box = JUGADORES.map((j, k) => ({ NOMBRES: j + ' ' + E.clave.split(' ')[0], __clave: j + ' ' + E.clave, __equipo: E.clave,
          MIN: Math.max(1, MIN_BASE[k] + Math.round((rnd() - 0.5) * 4)) }));
        return { equipo: E, fila: fila, box: box };
      };
      const lL = lado(L, V, true, ortL, ortV, ptsL, ptsV, 'LOCAL');
      const lV = lado(V, L, false, ortV, ortL, ptsV, ptsL, 'VISITANTE');
      cajas.set(id, { id: id, lados: [lL, lV] });
    });
  });
  const idx = {
    lista: () => equipos, get: (k) => equipos.find(e => e.clave === k) || null,
    partido: (id) => cajas.get(id) || null,
  };
  return { idx: idx, equipos: equipos, cajas: cajas, fecha: (r) => base + r * 7 * 86400000 };
}

const filaDe = (res, clave, id) => res.porEquipo.get(clave).filas.find(f => f.id === id);
const idDe = (L, r, i) => Array.from(L.cajas.keys()).filter(k => k.startsWith(new Date(L.fecha(r)).toISOString().slice(0, 10)))[i];

/* ===================================================================== */
titulo('1 · las constantes y el piso de partidos previos');
{
  check('ventana de 4 y desvío grande por encima de 10', FO.VENTANA === 4 && FO.UMBRAL_GRANDE === 10);
  check('piso de 20 partidos con pocos equipos (8 equipos: 20)', FO.minPreviosDe(8) === 20 && FO.minPreviosDe(6) === 20);
  check('2 por equipo con muchos (17 equipos: 34)', FO.minPreviosDe(17) === 34);
  check('σ de la liga desde 10 filas, respaldo de 10', FO.MIN_FILAS_SIGMA === 10 && FO.SIGMA_RESPALDO === 10);
  check('cortes: previsible 0,6σ y montaña rusa 1,1σ', FO.K_PREVISIBLE === 0.6 && FO.K_MONTANA === 1.1);
}

/* ===================================================================== */
titulo('2 · la proyección sin trampa: signos, fecha por fecha y sin mirar adelante');
const L1 = ligaArmada();
const R1 = FO.deLiga(L1.idx);
{
  check('hay resumen para los ocho equipos', R1.porEquipo.size === 8 && R1.nEquipos === 8);
  check('el piso es el de 8 equipos', R1.minPrevios === 20);
  const f = R1.porEquipo.get('ATENAS A').filas;
  check('una fila por partido, 14, en orden cronológico', f.length === 14 && f.every((x, i) => i === 0 || x.fecha >= f[i - 1].fecha));
  check('los primeros partidos no se proyectan (menos de 20 previos)', f.slice(0, 5).every(x => x.proyectado === null && x.fuente === null && x.desvio === null && x.error === null));
  check('desde la fecha 5 (20 previos justos) sí, por backtest', f.slice(5).every(x => typeof x.proyectado === 'number' && x.fuente === 'backtest'));
  check('desvío = real − proyectado, error = su valor absoluto', f.slice(5).every(x => cerca(x.desvio, x.real - x.proyectado) && cerca(x.error, Math.abs(x.desvio))));

  /* Los dos lados del mismo partido son espejo: real, proyectado y desvío cambian de signo. */
  let espejo = true, vistos = 0;
  L1.cajas.forEach((cj, id) => {
    const a = filaDe(R1, cj.lados[0].equipo.clave, id), b = filaDe(R1, cj.lados[1].equipo.clave, id);
    if (a.proyectado === null) return;
    vistos++;
    if (!(cerca(a.real, -b.real) && cerca(a.proyectado, -b.proyectado) && cerca(a.desvio, -b.desvio) && a.condicion === 'L' && b.condicion === 'V')) espejo = false;
  });
  check('local y visitante son espejo (real, proyectado y desvío con el signo cambiado)', espejo && vistos === 36, vistos);

  /* El número, contra el cálculo a mano: modelo con lo jugado ANTES, predecirCruce desde el local. */
  const idPart = idDe(L1, 8, 2);
  const cj = L1.cajas.get(idPart), L = cj.lados[0].equipo.clave, V = cj.lados[1].equipo.clave;
  const fechaP = cj.lados[0].fila.__fecha.getTime();
  const previos = F4.extraerJuegos(L1.idx).filter(g => g.fecha < fechaP);
  const pred = F4.predecirCruce(F4.ajustarModelo(previos), L, V);
  check('el proyectado del local es el del modelo ajustado con lo anterior', cerca(filaDe(R1, L, idPart).proyectado, pred.margen));
  check('el del visitante es el mismo número con el signo cambiado', cerca(filaDe(R1, V, idPart).proyectado, -pred.margen));
  check('el real del local es PTS − PTSopp propios', filaDe(R1, L, idPart).real === cj.lados[0].fila.PTS - cj.lados[0].fila.PTSopp
    && filaDe(R1, V, idPart).real === cj.lados[1].fila.PTS - cj.lados[1].fila.PTSopp);
  check('cada partido proyectado del mismo día comparte modelo: 36 proyectados con 9 modelos', R1.nProyectados === 36 && R1.modelosAjustados === 9);
}
{
  /* WALK-FORWARD: si desde la fecha 9 el mundo cambia por completo, ninguna fila de la fecha 9 hacia atrás se mueve. */
  const A = ligaArmada(), B = ligaArmada({ sesgoDesde: 9 });
  const ra = FO.deLiga(A.idx), rb = FO.deLiga(B.idx);
  let iguales = true, movidas = 0;
  A.cajas.forEach((cj, id) => {
    const r = Array.from(A.cajas.keys()).indexOf(id) / 4 | 0;   // la fecha de este partido (4 por fecha)
    const x = filaDe(ra, cj.lados[0].equipo.clave, id), y = filaDe(rb, cj.lados[0].equipo.clave, id);
    if (r <= 9) { if (!(x.proyectado === y.proyectado || cerca(x.proyectado, y.proyectado))) iguales = false; }
    else if (x.proyectado !== null && !cerca(x.proyectado, y.proyectado, 1e-6)) movidas++;
  });
  check('cambiar lo jugado desde la fecha 9 NO mueve ninguna proyección de la 9 hacia atrás (ni la del mismo día)', iguales);
  check('y sí mueve las posteriores (el cambio existe, el test no es vacío)', movidas > 0, movidas);
}
{
  /* El modelo del Simulador no se toca. */
  const D = ligaArmada({ semilla: 11 });
  const firma = (m) => JSON.stringify({ s: m.sigma, h: m.hca, n: m.n, eq: Array.from(m.equipos.entries()).map(([k, e]) => [k, e.ortg, e.drtg, e.pos, e.z]) });
  const antes = firma(F4.modeloDe(D.idx));
  FO.deLiga(D.idx, { firma: 'a' });
  const despues = firma(F4.modeloDe(D.idx));
  const fresco = firma(F4.ajustarModelo(F4.extraerJuegos(D.idx)));
  check('SGADD_4F.modeloDe(idx) es idéntico antes y después de correr el motor', antes === despues);
  check('y sigue siendo el modelo ajustado con TODOS los partidos', antes === fresco);
}

/* ===================================================================== */
titulo('3 · la congelada le gana al backtest');
{
  const L = ligaArmada();
  const id8 = idDe(L, 8, 1), cj = L.cajas.get(id8), loc = cj.lados[0].equipo.clave, vis = cj.lados[1].equipo.clave;
  const f8 = cj.lados[0].fila.__fecha.getTime();
  const sin = FO.deLiga(L.idx, { firma: 'sin' });
  const con = FO.deLiga(L.idx, { firma: 'con', congeladas: [{ fecha: new Date(f8 + 2 * 86400000).toISOString().slice(0, 10), local: loc, visitante: vis, margen: 7.5 }] });
  const a = filaDe(con, loc, id8), b = filaDe(con, vis, id8);
  check('el local usa la congelada y lo dice', a.proyectado === 7.5 && a.fuente === 'congelada');
  check('el visitante la ve con el signo cambiado', b.proyectado === -7.5 && b.fuente === 'congelada');
  check('desvío del local = real − 7,5', cerca(a.desvio, a.real - 7.5));
  check('los demás partidos siguen por backtest', filaDe(con, loc, idDe(L, 9, 0) && L.cajas.get(idDe(L, 9, 0)).lados.some(l => l.equipo.clave === loc) ? idDe(L, 9, 0) : idDe(L, 9, 1)) !== undefined
    && con.porEquipo.get(loc).filas.filter(f => f.fuente === 'congelada').length === 1);
  check('sin la congelada era backtest y distinto de 7,5', filaDe(sin, loc, id8).fuente === 'backtest' && filaDe(sin, loc, id8).proyectado !== 7.5);
  const lejos = FO.deLiga(L.idx, { firma: 'lejos', congeladas: [{ fecha: f8 + 5 * 86400000, local: loc, visitante: vis, margen: 7.5 }] });
  check('a 5 días ya no es ese partido', filaDe(lejos, loc, id8).fuente === 'backtest');
  const alReves = FO.deLiga(L.idx, { firma: 'rev', congeladas: [{ fecha: f8, local: vis, visitante: loc, margen: 7.5 }] });
  check('con la localía al revés tampoco (es la vuelta)', filaDe(alReves, loc, id8).fuente === 'backtest');
  /* Un partido sin modelo (pocos previos) con congelada: la congelada le gana al «no hay». */
  const id2 = idDe(L, 2, 0), c2 = L.cajas.get(id2);
  const temprano = FO.deLiga(L.idx, { firma: 't', congeladas: [{ fecha: c2.lados[0].fila.__fecha.getTime(), local: c2.lados[0].equipo.clave, visitante: c2.lados[1].equipo.clave, margen: -3 }] });
  check('con pocos partidos previos la congelada igual proyecta', filaDe(temprano, c2.lados[0].equipo.clave, id2).proyectado === -3);
  /* Una congelada no se reparte entre dos partidos. */
  const inv = FO.deLiga(L.idx, { firma: 'inv', congeladas: [{ fecha: f8, local: loc, visitante: vis, margen: 1 }, { fecha: 'basura', local: loc, visitante: vis, margen: 2 }, null] });
  check('las congeladas inválidas se ignoran sin romper', filaDe(inv, loc, id8).proyectado === 1);

  /* El emparejamiento sale DESDE LA CONGELADA: dos partidos del mismo cruce y la misma localía a 2 días
     (dos manuales: no dependen del azar de la liga) y una sola congelada. */
  const dia = (d) => new Date(2026, 4, d).getTime();
  const iso = (d) => '2026-05-' + String(d).padStart(2, '0');
  const man2 = [{ fecha: iso(10), local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 80, puntosVisitante: 70 },
    { fecha: iso(12), local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 75, puntosVisitante: 77 }];
  const porDia = (r, d) => r.porEquipo.get('ATENAS A').filas.find(f => f.manual && f.fecha === dia(d));
  const cong = (d, margen, extra) => Object.assign({ fecha: iso(d), local: 'ATENAS A', visitante: 'UNIVERSAL', margen: margen }, extra || {});
  const rA = FO.deLiga(L.idx, { firma: 'm2a', manuales: man2, congeladas: [cong(12, 4.5)] });
  check('una congelada del 12 va al partido del 12 y NO al del 10 (aunque el del 10 venga primero)', porDia(rA, 12).proyectado === 4.5 && porDia(rA, 12).fuente === 'congelada'
    && porDia(rA, 10).fuente === 'backtest' && porDia(rA, 10).proyectado !== 4.5);
  const rB = FO.deLiga(L.idx, { firma: 'm2b', manuales: man2, congeladas: [cong(10, -2.5)] });
  check('una congelada del 10 va al partido del 10', porDia(rB, 10).proyectado === -2.5 && porDia(rB, 12).fuente === 'backtest');
  const rC = FO.deLiga(L.idx, { firma: 'm2c', manuales: man2, congeladas: [cong(11, 9)] });
  check('una congelada del 11 queda a la misma distancia de los dos: no se elige ninguno (como resultadoDe)', porDia(rC, 10).fuente === 'backtest' && porDia(rC, 12).fuente === 'backtest');
  const rD = FO.deLiga(L.idx, { firma: 'm2d', manuales: man2, congeladas: [cong(10, -2.5), cong(12, 4.5)] });
  check('cada una a su partido, sin repartirse', porDia(rD, 10).proyectado === -2.5 && porDia(rD, 12).proyectado === 4.5);
  const rE = FO.deLiga(L.idx, { firma: 'm2e', manuales: man2, congeladas: [cong(12, 4.5, { congeladaEl: '2026-05-11T11:00:00.000Z' })] });
  check('congelada el 11: sirve para el partido del 12', porDia(rE, 12).fuente === 'congelada');
  const rF = FO.deLiga(L.idx, { firma: 'm2f', manuales: man2, congeladas: [cong(10, -2.5, { congeladaEl: '2026-05-11T11:00:00.000Z' })] });
  check('congelada el 11 con fecha 10: NUNCA para el partido del 10 (todavía no existía); el del 12 está a 2 días y la toma', porDia(rF, 10).fuente === 'backtest' && porDia(rF, 12).proyectado === -2.5);
  const rG = FO.deLiga(L.idx, { firma: 'm2g', manuales: man2, congeladas: [cong(12, 4.5, { congeladaEl: '2026-05-13T11:00:00.000Z' })] });
  check('congelada el 13: ninguno de los dos partidos (ambos son anteriores)', porDia(rG, 10).fuente === 'backtest' && porDia(rG, 12).fuente === 'backtest');
  const rH = FO.deLiga(L.idx, { firma: 'm2h', manuales: man2, congeladas: [cong(12, 1), cong(12, 2)] });
  check('dos congeladas igual de cerca del mismo partido: ninguna', porDia(rH, 12).fuente === 'backtest');
}

/* ===================================================================== */
titulo('4 · sin proyección: el motivo, n = 0, n = 1 y n = 3');
{
  const f = R1.porEquipo.get('PLATENSE A').filas[0];
  check('la fila sin proyección lleva el motivo con el número de partidos previos', f.proyectado === null
    && /la liga tenía 0 partidos previos \(hacen falta 20\)/.test(f.motivo), f.motivo);
  const f4 = R1.porEquipo.get('PLATENSE A').filas[4];
  check('y el motivo cuenta los previos de ESA fecha', /la liga tenía 16 partidos previos/.test(f4.motivo), f4.motivo);
  check('las filas proyectadas no tienen motivo', R1.porEquipo.get('PLATENSE A').filas[10].motivo === null);

  const corta = ligaArmada({ fechas: 5 });   // 20 partidos: el 20.º ya tiene 16 previos
  const rc = FO.deLiga(corta.idx);
  const r0 = rc.porEquipo.get('UNIVERSAL');
  check('n = 0: sin forma, sin semáforo ni volatilidad, ventana incompleta', r0.ventana.n === 0 && r0.ventana.forma === null && r0.ventana.mae === null
    && r0.semaforo === null && r0.volatilidad === null && r0.ventana.incompleta === true);
  check('n = 0: la liga lo dice (σ de respaldo o del modelo, nada inventado)', rc.nProyectados === 0 && rc.sigmaFuente !== 'liga');

  const s = { sigma: 10, sigmaFuente: 'liga', cortes: FO.sigmaDe({ lista: () => [] }, []).cortes };
  const fil = (d, extra) => Object.assign({ id: 'x' + Math.random(), fecha: 1, rival: 'R', rivalNombre: 'R', condicion: 'L', real: d, proyectado: 0, fuente: 'backtest',
    desvio: d, error: Math.abs(d), grande: Math.abs(d) > 10, etiquetas: [], tercio: null }, extra || {});
  const r1 = FO.resumir([fil(5)], s);
  check('n = 1: hay forma y MAE pero NO semáforo ni volatilidad', r1.ventana.n === 1 && r1.ventana.forma === 5 && r1.semaforo === null && r1.volatilidad === null && r1.ventana.incompleta);
  const r3 = FO.resumir([fil(8), fil(6), fil(4)], s);
  check('n = 3: incompleta, con semáforo (alza: 6 ≥ 10/√3 = 5,77)', r3.ventana.n === 3 && r3.ventana.incompleta === true && r3.semaforo.id === 'alza');
  const r6 = FO.resumir([1, 2, 3, 4, 5, 6].map(d => fil(d)), s);
  check('con más de 4 la ventana son los ÚLTIMOS 4 (3, 4, 5, 6)', r6.ventana.n === 4 && !r6.ventana.incompleta && cerca(r6.ventana.forma, 4.5));
  const rsin = FO.resumir([fil(3), fil(null, { desvio: null, error: null, proyectado: null, fuente: null, real: 4 }), fil(5)], s);
  check('una fila sin proyección no entra en la ventana', rsin.ventana.n === 2 && rsin.filas.length === 3 && cerca(rsin.ventana.forma, 4));
}

/* ===================================================================== */
titulo('5 · los cortes son relativos al σ de la competencia');
{
  check('la misma forma (+3) es alza con σ = 4 y estable con σ = 12',
    FO.semaforoDe(3, 4, 4).id === 'alza' && FO.semaforoDe(3, 4, 12).id === 'estable');
  check('el corte es σ/√n: n = 4, σ = 10 → ±5', cerca(FO.semaforoDe(5, 4, 10).ee, 5) && FO.semaforoDe(5, 4, 10).id === 'alza' && FO.semaforoDe(4.9, 4, 10).id === 'estable');
  check('caída simétrica', FO.semaforoDe(-5, 4, 10).id === 'caida' && FO.semaforoDe(-4.9, 4, 10).id === 'estable');
  check('fuerte desde 2 errores estándar', FO.semaforoDe(10, 4, 10).fuerte === true && FO.semaforoDe(9.9, 4, 10).fuerte === false && FO.semaforoDe(1, 4, 10).fuerte === false);
  check('con n < 2 no hay semáforo', FO.semaforoDe(9, 1, 10) === null && FO.semaforoDe(9, 0, 10) === null && FO.semaforoDe(null, 4, 10) === null);
  check('el MISMO MAE de 8: normal con σ = 10, montaña rusa con σ = 6, previsible con σ = 16',
    FO.volatilidadDe(8, 4, 10).id === 'normal' && FO.volatilidadDe(8, 4, 6).id === 'montana' && FO.volatilidadDe(8, 4, 16).id === 'previsible');
  check('con σ ≈ 10 los cortes valen ≈ 6 y ≈ 11', cerca(FO.volatilidadDe(8, 4, 10).bajo, 6) && cerca(FO.volatilidadDe(8, 4, 10).alto, 11));
  check('volatilidad sin semáforo con n < 2', FO.volatilidadDe(8, 1, 10) === null);

  /* σ: la liga (RMSE de lo proyectado), el modelo, o el respaldo. */
  const con = Array.from({ length: 12 }, (_, i) => ({ margenLocal: 10, proy: { margen: i % 2 ? 0 : 20 } }));   // desvío ±10 → RMSE 10
  const sl = FO.sigmaDe({ lista: () => [] }, con);
  check('con 12 partidos proyectados σ es el RMSE de la liga, marcado «liga»', cerca(sl.sigma, 10) && sl.sigmaFuente === 'liga' && sl.nSigma === 12);
  check('y los cortes se exportan para el tooltip', cerca(sl.cortes.previsible, 6) && cerca(sl.cortes.montana, 11) && cerca(sl.cortes.esperado, 8));
  const pocos = con.slice(0, 9);
  const sm = FO.sigmaDe(L1.idx, pocos);
  check('con 9 usa el σ del modelo del Simulador, marcado «modelo»', sm.sigmaFuente === 'modelo' && sm.sigma === F4.modeloDe(L1.idx).sigma && sm.nSigma === 9);
  const sr = FO.sigmaDe({ lista: () => [] }, pocos);
  check('sin modelo, 10 de respaldo', sr.sigma === 10 && sr.sigmaFuente === 'respaldo');
  check('la liga armada tiene 36 proyectados: σ sale de ellos', R1.sigmaFuente === 'liga' && R1.nSigma === 36 && R1.sigma > 0 && cerca(R1.cortes.previsible, 0.6 * R1.sigma));
  const resumen = R1.porEquipo.get('ATENAS A');
  check('cada resumen trae el σ y los cortes con los que se juzgó', resumen.sigma === R1.sigma && resumen.cortes === R1.cortes);
}

/* ===================================================================== */
titulo('6 · el desvío grande (> 10)');
{
  const f = R1.porEquipo.get('ATENAS A').filas;
  check('grande = |desvío| > 10 en todas las filas', f.every(x => x.grande === (x.desvio !== null && Math.abs(x.desvio) > 10)));
  const s = { sigma: 10, cortes: {} };
  const fil = (d) => ({ id: 'g' + d, fecha: 1, condicion: 'L', real: d, proyectado: 0, desvio: d, error: Math.abs(d), grande: Math.abs(d) > 10, etiquetas: [] });
  check('10 justo NO es grande; 10,5 y −10,5 sí', !fil(10).grande && fil(10.5).grande && fil(-10.5).grande);
  const hay = Array.from(R1.porEquipo.values()).some(r => r.filas.some(x => x.grande)) && Array.from(R1.porEquipo.values()).some(r => r.filas.some(x => !x.grande && x.desvio !== null));
  check('en la liga armada hay de las dos clases', hay);
}

/* ===================================================================== */
titulo('7 · las etiquetas: triples, baja, rotación y sin estadísticas');
{
  const L = ligaArmada({ semilla: 3 });
  const equipo = 'UNIVERSAL';
  const ids = Array.from(L.cajas.keys()).filter(id => id.includes(equipo));
  const l0 = (id) => L.cajas.get(id).lados.find(l => l.equipo.clave === equipo);
  const otro = (id) => L.cajas.get(id).lados.find(l => l.equipo.clave !== equipo);
  const base = FO.deLiga(L.idx, { firma: 'base' }).porEquipo.get(equipo).filas;
  const sinTag = (f, t) => !f.etiquetas.some(e => e.id === t);

  /* 1) el rival tira de tres como nunca contra UNIVERSAL en la fecha 10. */
  const idT = ids[10];
  otro(idT).fila['T3I'] = 22; otro(idT).fila['T3C'] = 16; otro(idT).fila['T3%'] = 16 / 22;
  /* 2) un jugador de los 5 que más juegan no está en el box de la fecha 11. */
  const idB = ids[11];
  l0(idB).box = l0(idB).box.filter(b => b.NOMBRES.indexOf('BETA') !== 0);
  /* 3) rotación corta en la fecha 12: solo 5 jugadores con 8 minutos o más. */
  const idR = ids[12];
  l0(idR).box.forEach((b, i) => { b.MIN = i < 5 ? 36 : 3; });
  const r = FO.deLiga(L.idx, { firma: 'mutado' }).porEquipo.get(equipo).filas;
  const fT = r.find(f => f.id === idT);
  const tT = fT.etiquetas.find(e => e.id === 'triples');
  const sig = FO.deLiga(L.idx, { firma: 'mutado' }).sigma;
  check('triples (rival al 73 %): se marca SOLO si el desvío es negativo y llega a σ/2, con su porcentaje y la media',
    fT.desvio !== null && (!!tT === (fT.desvio < 0 && Math.abs(fT.desvio) >= sig / 2)) && (!tT || (/rival 73,0 %/.test(tT.texto) && /suele meter \d+,\d %/.test(tT.texto))), [fT.desvio, sig, fT.etiquetas]);
  check('triples: antes de tocar los datos ese partido no estaba marcado', sinTag(base.find(f => f.id === idT), 'triples'));

  /* Baja y rotación, con los lados reales de la liga mutada y el desvío FORZADO
     (así el caso no depende del azar de la liga armada). */
  /* Punto 196: de un box «del rival» no salen ni la baja ni la rotación. */
  {
    const delBox = (f) => f.etiquetas.some(e => e.id === 'baja' || e.id === 'rotacion');
    const L2 = ligaArmada({ semilla: 3 });
    const suyos = Array.from(L2.cajas.keys()).filter(id => id.includes(equipo))
      .map(id => L2.cajas.get(id).lados.find(l => l.equipo.clave === equipo));
    suyos.forEach((l, k) => { if (k % 3 === 0) l.box.forEach((j, i) => { j.MIN = i < 5 ? 36 : 3; }); });
    const de = (firma) => FO.deLiga(L2.idx, { firma: firma }).porEquipo.get(equipo).filas.filter(delBox).length;
    const propio = de('propio');
    suyos.forEach(l => { l.boxDelRival = true; });
    const ajeno = de('ajeno');
    check('boxDelRival: la forma no usa ese box', propio > 0 && ajeno === 0, [propio, ajeno]);
  }

  const ladosDe = (id) => {
    const pt = L.idx.partido(id);
    const mio = pt.lados.find(l => l.equipo.clave === equipo), otr = pt.lados.find(l => l !== mio);
    return { propio: mio.fila, rival: otr ? otr.fila : null, box: mio.box };
  };
  const E = (dv, sg) => FO.etiquetasDe(equipo, ids, ladosDe, () => dv, sg);
  const baja = (E(-12, 10).get(idB) || []).find(e => e.id === 'baja');
  check('baja: nombra al jugador ausente y cuánto promedia', !!baja && /BETA UNIVERSAL \(promedia \d+ min\)/.test(baja.texto), E(-12, 10).get(idB));
  check('baja: el resto de los partidos no la tiene', ids.filter(id => (E(-12, 10).get(id) || []).some(e => e.id === 'baja')).length === 1);
  check('baja: con desvío POSITIVO no se muestra (una baja con +12 no es la causa de nada)', !(E(12, 10).get(idB) || []).some(e => e.id === 'baja'));
  check('baja: con desvío negativo pero menor que σ/2 tampoco', !(E(-4, 10).get(idB) || []).some(e => e.id === 'baja') && (E(-5, 10).get(idB) || []).some(e => e.id === 'baja'));
  const rot = (E(-12, 10).get(idR) || []).find(e => e.id === 'rotacion');
  check('rotación: «rotación corta (5 jugadores…)»', !!rot && /rotación corta \(5 jugadores/.test(rot.texto), E(-12, 10).get(idR));
  check('rotación: solo ese partido, el resto está en la mediana de sus partidos previos', ids.filter(id => (E(-12, 10).get(id) || []).some(e => e.id === 'rotacion')).length === 1);
  check('rotación: con desvío positivo no se muestra', !(E(12, 10).get(idR) || []).some(e => e.id === 'rotacion'));
  check('rotación: walk-forward, con menos de 5 partidos previos no se marca', !(E(-12, 10).get(ids[3]) || []).some(e => e.id === 'rotacion'));
  check('ninguna etiqueta descarta el partido: la fila conserva su desvío', r.every(f => f.desvio !== null || f.proyectado === null));
  check('sin proyección (sin desvío) no hay etiquetas automáticas', ids.every(id => !(FO.etiquetasDe(equipo, ids, ladosDe, () => null, 10).get(id) || []).length));
  check('las etiquetas de la liga llevan |desvío| ≥ σ/2 y las de baja y rotación, desvío negativo',
    Array.from(FO.deLiga(L.idx, { firma: 'mutado' }).porEquipo.values()).every(rr => rr.filas.every(f => !f.etiquetas.length || f.manual
      || (Math.abs(f.desvio) >= sig / 2 && f.etiquetas.every(e => (e.id !== 'baja' && e.id !== 'rotacion') || f.desvio < 0)))));

  /* El sentido del desvío, con lados armados a mano: 12 partidos al 33 % y uno al 60 %. */
  {
    const ids12 = Array.from({ length: 13 }, (_, i) => 'p' + i);
    const lados = (id) => {
      const alto = id === 'p12';
      return { propio: { 'T3%': alto ? 0.60 : 0.33 + (id.length % 2 ? 0.01 : -0.01), T3I: 20 }, rival: { 'T3%': 0.33, T3I: 20 }, box: [] };
    };
    const conDesvio = (dv) => FO.etiquetasDe('X', ids12, lados, () => dv).get('p12');
    check('triples propios altos con desvío POSITIVO: marca (lo explica)', conDesvio(5) && /propio 60,0 %/.test(conDesvio(5)[0].texto));
    /* Escala 0–100 (Jujuy, liga-argentina): no se multiplica dos veces. */
    const ladosC = (id) => ({ propio: { 'T3%': 33, T3I: 20 }, rival: { 'T3%': id === 'p12' ? 50 : 34 + (id.length % 2 ? 0.4 : -0.4), T3I: 20 }, box: [] });
    const tC = (FO.etiquetasDe('X', ids12, ladosC, () => -5).get('p12') || [])[0];
    check('T3% en escala 0–100: la etiqueta dice «50,0 %» y la media, y nunca «5000»', !!tC && /rival 50,0 %/.test(tC.texto) && /\d\d,\d %/.test(tC.texto) && !/\d{4}/.test(tC.texto), tC);
    const tF = (FO.etiquetasDe('X', ids12, (id) => ({ propio: { 'T3%': 0.33, T3I: 20 }, rival: { 'T3%': id === 'p12' ? 0.5 : 0.34 + (id.length % 2 ? 0.004 : -0.004), T3I: 20 }, box: [] }), () => -5).get('p12') || [])[0];
    check('T3% en escala 0–1: también «50,0 %»', !!tF && /rival 50,0 %/.test(tF.texto), tF);
    check('triples propios altos con desvío NEGATIVO: no marca (iba en contra)', conDesvio(-5) === undefined);
    check('sin desvío (sin proyección) no hay nada que explicar: no marca', conDesvio(null) === undefined);
    const ladosR = (id) => ({ propio: { 'T3%': 0.33, T3I: 20 }, rival: { 'T3%': id === 'p12' ? 0.60 : 0.33 + (id.length % 2 ? 0.01 : -0.01), T3I: 20 }, box: [] });
    check('rival caliente: marca con desvío negativo, no con positivo',
      FO.etiquetasDe('X', ids12, ladosR, () => -5).get('p12') && FO.etiquetasDe('X', ids12, ladosR, () => 5).get('p12') === undefined);
    const ladosB = (id) => ({ propio: { 'T3%': 0.33, T3I: 20 }, rival: { 'T3%': id === 'p12' ? 0.10 : 0.33 + (id.length % 2 ? 0.01 : -0.01), T3I: 20 }, box: [] });
    check('rival frío: marca con desvío positivo (le tiraron mal), no con negativo',
      FO.etiquetasDe('X', ids12, ladosB, () => 5).get('p12') && FO.etiquetasDe('X', ids12, ladosB, () => -5).get('p12') === undefined);
    /* Baja walk-forward: el que juega 8 de 10 (80 %) cuenta; el que jugó 7 de 10 (70 %), no. */
    const box = (i) => ['A', 'B', 'C', 'D', 'E', 'F'].map((n, k) => ({ NOMBRES: n, __clave: n, MIN: n === 'F' ? 30 : (n === 'E' && i >= 7 ? 0 : 20 - k) }))
      .filter(b => !(b.NOMBRES === 'A' && i === 9) && !(b.NOMBRES === 'B' && (i === 9 || i < 3)));
    const ids = Array.from({ length: 10 }, (_, i) => 'q' + i);
    const r = FO.etiquetasDe('X', ids, (id) => ({ propio: { 'T3%': 0.33, T3I: 10 }, rival: null, box: box(+id.slice(1)) }));
    const t9 = (r.get('q9') || []).find(t => t.id === 'baja');
    check('baja: falta A, que jugó los 9 anteriores (≥ 75 %) y está entre los 5 de más minutos', !!t9 && /A \(promedia/.test(t9.texto), t9);
    check('baja: B jugó 6 de 9 anteriores (67 % < 75 %): no cuenta como baja', !t9 || !/B \(/.test(t9.texto));
    check('baja: con menos de 4 partidos previos no se marca nada', ['q0', 'q1', 'q2', 'q3'].every(i => !(r.get(i) || []).some(t => t.id === 'baja')));
  }

  /* Un T3% de 100 % con 2 intentos no es una noche anormal. */
  const L2 = ligaArmada({ semilla: 3 });
  const o2 = L2.cajas.get(Array.from(L2.cajas.keys()).filter(id => id.includes(equipo))[10]).lados.find(l => l.equipo.clave !== equipo);
  o2.fila['T3I'] = 2; o2.fila['T3C'] = 2; o2.fila['T3%'] = 1;
  const r2 = FO.deLiga(L2.idx, { firma: 'dos' }).porEquipo.get(equipo).filas;
  check('con 2 triples intentados, 100 % no marca (hacen falta 5 intentos)', r2.every(f => !f.etiquetas.some(e => e.id === 'triples' && /100 %/.test(e.texto))));

  /* Con menos de 5 partidos la distribución no alcanza. */
  const L3 = ligaArmada({ semilla: 3, fechas: 4 });
  const rr = FO.deLiga(L3.idx, { firma: 'c' });
  check('con 4 partidos no hay etiquetas de triples (mínimo 5)', Array.from(rr.porEquipo.values()).every(x => x.filas.every(f => !f.etiquetas.some(e => e.id === 'triples'))));

  /* El partido sin estadísticas. */
  const man = [{ fecha: '2026-05-20', local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 70, puntosVisitante: 80 }];
  const rm = FO.deLiga(L.idx, { firma: 'man', manuales: man });
  const fm = rm.porEquipo.get('UNIVERSAL').filas.find(f => f.manual);
  check('manual: entra como fila del equipo con real y proyección del modelo de esa fecha',
    !!fm && fm.real === 10 && fm.condicion === 'V' && fm.fuente === 'backtest' && typeof fm.proyectado === 'number' && cerca(fm.desvio, 10 - fm.proyectado));
  check('manual: lleva la etiqueta sin-estadisticas', fm.etiquetas.some(e => e.id === 'sin-estadisticas'));
  check('manual: el rival lo ve con el signo cambiado', (() => { const g = rm.porEquipo.get('ATENAS A').filas.find(f => f.manual); return g.real === -10 && cerca(g.proyectado, -fm.proyectado) && g.condicion === 'L'; })());
  check('manual: cae en su fecha (después de los de box score de esa fecha)', rm.porEquipo.get('UNIVERSAL').filas.every((f, i, a) => i === 0 || a[i - 1].fecha <= f.fecha));
  check('manual: no cambia la proyección de los partidos con box score', (() => {
    const sin = FO.deLiga(L.idx, { firma: 'base' }).porEquipo.get('UNIVERSAL').filas;
    const con = rm.porEquipo.get('UNIVERSAL').filas.filter(f => !f.manual);
    return sin.length === con.length && sin.every((f, i) => f.proyectado === con[i].proyectado);
  })());
  const rinv = FO.deLiga(L.idx, { firma: 'inv', manuales: [{ fecha: '2026-05-20', local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 70, puntosVisitante: 70 }, { local: '', visitante: 'X', puntosLocal: 1, puntosVisitante: 2 }, null] });
  check('manual inválido (empate, sin nombre, null) se ignora', rinv.porEquipo.get('UNIVERSAL').filas.every(f => !f.manual));
}

/* ===================================================================== */
titulo('8 · el tercio del rival al momento del cruce');
{
  check('17 equipos: puestos 1–6 alto, 7–12 medio, 13–17 bajo', FO.tercioDe(1, 17) === 'alto' && FO.tercioDe(6, 17) === 'alto'
    && FO.tercioDe(7, 17) === 'medio' && FO.tercioDe(12, 17) === 'medio' && FO.tercioDe(13, 17) === 'bajo' && FO.tercioDe(17, 17) === 'bajo');
  check('8 equipos: 1–3 alto, 4–6 medio, 7–8 bajo', FO.tercioDe(3, 8) === 'alto' && FO.tercioDe(4, 8) === 'medio' && FO.tercioDe(6, 8) === 'medio' && FO.tercioDe(7, 8) === 'bajo');
  check('sin datos no hay tercio', FO.tercioDe(null, 8) === null && FO.tercioDe(2, 0) === null);
  const t = FO.tercioDeInfo({ puesto: 2, de: 8, pjRival: 5, pjMediana: 5 });
  check('con 5 partidos jugados el tercio NO es provisorio', t.valor === 'alto' && t.provisorio === false && t.puesto === 2 && t.de === 8);
  check('provisorio si el rival tiene menos de 3 partidos', FO.tercioDeInfo({ puesto: 2, de: 8, pjRival: 2, pjMediana: 5 }).provisorio === true);
  check('provisorio si la mediana de la liga tiene menos de 3', FO.tercioDeInfo({ puesto: 2, de: 8, pjRival: 5, pjMediana: 2 }).provisorio === true);
  check('sin info, null', FO.tercioDeInfo(null) === null && FO.tercioDeInfo({ puesto: 1 }) === null);

  /* Lo inyectado manda: puestoAntes recibe la fecha y el rival, y se guarda lo que devuelve. */
  const llamadas = [];
  const L = ligaArmada();
  const rI = FO.deLiga(L.idx, { firma: 'tercio', puestoAntes: (f, rival) => { llamadas.push([f, rival]); return rival === 'UNIVERSAL' ? { puesto: 1, de: 8, pjRival: 1, pjMediana: 6 } : { puesto: 8, de: 8, pjRival: 9, pjMediana: 9 }; } });
  const filasAt = rI.porEquipo.get('ATENAS A').filas;
  const contraUni = filasAt.find(f => f.rival === 'UNIVERSAL');
  check('el tercio sale de lo inyectado: UNIVERSAL en el 1.º puesto es alto y provisorio (1 PJ)', contraUni.tercio.valor === 'alto' && contraUni.tercio.provisorio === true);
  check('y el resto, puesto 8, es bajo', filasAt.filter(f => f.rival !== 'UNIVERSAL').every(f => f.tercio.valor === 'bajo' && !f.tercio.provisorio));
  check('puestoAntes recibe la fecha del partido (ms) y la clave del rival', llamadas.length > 0 && llamadas.every(([f, c]) => typeof f === 'number' && NOMBRES.indexOf(c) !== -1));

  /* El respaldo puro: % de victorias con los partidos de ANTES. */
  const r0 = R1.porEquipo.get('ATENAS A').filas;
  check('en la primera fecha nadie jugó: sin tercio', r0[0].tercio === null);
  check('desde la segunda hay tercio, y es provisorio mientras la liga tiene menos de 3 PJ', r0[1].tercio && r0[1].tercio.provisorio === true && r0[3].tercio && r0[3].tercio.provisorio === false, [r0[1].tercio, r0[3].tercio]);
  const pa = FO.puestoPorVictorias([
    { fecha: 1, local: 'A', visitante: 'B', margenLocal: 5 }, { fecha: 2, local: 'A', visitante: 'C', margenLocal: 3 },
    { fecha: 3, local: 'B', visitante: 'C', margenLocal: 1 }, { fecha: 9, local: 'C', visitante: 'A', margenLocal: 50 }]);
  check('puestoPorVictorias: A 2-0 primero, B 1-1 segundo, C 0-2 tercero; la fecha 9 no cuenta', pa(5, 'A').puesto === 1 && pa(5, 'B').puesto === 2 && pa(5, 'C').puesto === 3 && pa(5, 'A').de === 3);
  check('y en la fecha del propio partido no cuenta ese día', pa(3, 'B').puesto === 2 && pa(3, 'B').pjRival === 1);
  check('un rival sin partidos previos no tiene puesto', pa(1, 'A') === null && pa(5, 'Z') === null && pa(null, 'A') === null);
}

/* ===================================================================== */
titulo('9 · local / visitante y el calendario de la ventana');
{
  const r = R1.porEquipo.get('ATENAS A');
  const con = r.filas.filter(f => f.desvio !== null);
  const L = con.filter(f => f.condicion === 'L'), V = con.filter(f => f.condicion === 'V');
  const m = (a) => a.reduce((s, x) => s + x.desvio, 0) / a.length;
  check('el desvío medio de local y de visitante, con su n', r.condicion.L.n === L.length && r.condicion.V.n === V.length && cerca(r.condicion.L.media, m(L)) && cerca(r.condicion.V.media, m(V)));
  check('local + visitante = todos los partidos con proyección', r.condicion.L.n + r.condicion.V.n === con.length && con.length === 9, con.length);
  const s = { sigma: 10, cortes: {} };
  const f = (d, cond, ter, real) => ({ id: 'c' + Math.random(), fecha: 1, rival: 'R', rivalNombre: 'R', condicion: cond, real: real, proyectado: real - d, fuente: 'backtest',
    desvio: d, error: Math.abs(d), grande: false, etiquetas: [], tercio: ter ? { valor: ter, puesto: 1, de: 8, provisorio: false } : null });
  const cal = FO.resumir([f(1, 'L', 'bajo', 3), f(2, 'V', 'alto', -4), f(3, 'V', 'alto', 6), f(4, 'V', 'medio', 2), f(5, 'L', null, -1)], s).ventana.calendario;
  check('calendario de los últimos 4: 3 de visitante y 1 de local', cal.n === 4 && cal.visitante === 3 && cal.local === 1);
  check('contra el tercio alto 2, medio 1, bajo 0 y uno sin tercio', cal.alto === 2 && cal.medio === 1 && cal.bajo === 0 && cal.sinTercio === 1);
  check('ganó 2 y perdió 2 de esos 4, y trae las 4 filas', cal.ganados === 2 && cal.perdidos === 2 && cal.filas.length === 4);
  const ra = R1.porEquipo.get('ATENAS A').ventana.calendario;
  check('en la liga armada la ventana tiene 4 filas con proyección', ra.n === 4 && ra.local + ra.visitante === 4 && ra.filas.every(x => x.proyectado !== null));
}

/* ===================================================================== */
titulo('10 · los textos: lectura de Conclusiones, tooltip y cabecera');
{

  const cortes = FO.sigmaDe({ lista: () => [] }, []).cortes;
  const res = (forma, n, extra) => {
    const filas = Array.from({ length: n }, (_, i) => ({ id: 'z' + i, fecha: 1, rival: 'R', rivalNombre: 'RIVAL', condicion: i < 3 ? 'V' : 'L', real: 5, proyectado: 5 - forma, fuente: 'backtest',
      desvio: forma, error: Math.abs(forma), grande: false, etiquetas: [], tercio: i < 2 ? { valor: 'alto', puesto: 1, de: 8, provisorio: false } : null }));
    if (extra) extra(filas);
    return FO.resumir(filas, { sigma: 10, sigmaFuente: 'liga', cortes: cortes });
  };
  const alza = res(6.1, 4, (f) => { f[1].etiquetas = [{ id: 'triples', texto: 'noche anormal de triples (rival 52 %, su media 33 %)' }]; });
  const t = FO.lectura(alza);
  check('alza: «el número de temporada subestima el momento» con la cifra, el calendario y el ⚑', /subestima el momento: \+6,1 sobre lo proyectado en los últimos 4, con 3 de visitante y 2 contra el tercio alto\./.test(t)
    && /Uno lleva ⚑ \(noche anormal de triples\): leelo con cuidado\./.test(t), t);
  const caida = FO.lectura(res(-6.1, 4));
  check('caída: sobrestima, con el menos de verdad y el matiz de calendario exigente', /sobrestima el momento: −6,1 contra lo proyectado/.test(caida) && /calendario exigente/.test(caida), caida);
  check('sin tono negativo hacia el equipo', !/(malo|desastre|horrible|pésim|fracaso)/i.test(caida));
  check('estable: no hay línea', FO.lectura(res(0.5, 4)) === null);
  check('con menos de 3 partidos: no hay línea aunque el semáforo marque', FO.lectura(res(9, 2)) === null && res(9, 2).semaforo.id === 'alza');
  check('con 3 sí', FO.lectura(res(9, 3)) !== null);
  check('sin resumen, null', FO.lectura(null) === null);
  check('una diferencia clara se dice «es clara: no es casualidad»', /La diferencia es clara: no es casualidad\./.test(FO.lectura(res(12, 4))));
  check('con calendario liviano y alza, pide confirmarlo', /calendario fue liviano/.test(FO.lectura(res(6, 4, (f) => f.forEach(x => { x.tercio = { valor: 'bajo', puesto: 8, de: 8, provisorio: false }; x.condicion = 'L'; })))));
  const dos = res(6.1, 4, (f) => { f[0].etiquetas = [{ id: 'baja', texto: 'x' }]; f[1].etiquetas = [{ id: 'rotacion', texto: 'y' }]; });
  check('con dos marcados dice «2 llevan ⚑» y los nombra', /2 llevan ⚑ \(una baja en la rotación, rotación corta\): leelos con cuidado/.test(FO.lectura(dos)));

  check('conSigno: signo de verdad y coma decimal', FO.conSigno(6.14) === '+6,1' && FO.conSigno(-6.14) === '−6,1' && FO.conSigno(0) === '0,0' && FO.conSigno(-0.02) === '0,0' && FO.conSigno(null) === '—');
  const eS = FO.explicaSemaforo(alza), eC = FO.explicaSemaforo(res(-6.1, 4)), eE = FO.explicaSemaforo(res(0.3, 4));
  check('explicaSemaforo: alza «levantada», estable «nivel que se espera», caída «bajón», y todas cierran «no un veredicto.»',
    /levantada/.test(eS) && /nivel que se espera/.test(eE) && /bajón/.test(eC) && [eS, eC, eE].every(x => /no un veredicto\.$/.test(x)), [eS, eC, eE]);
  check('explicaSemaforo: la subida fuerte dice que no es casualidad; el calendario de visitante entra en la caída',
    /no es casualidad de una noche/.test(FO.explicaSemaforo(res(12, 4))) && !/no es casualidad/.test(eS) && /Parte del bajón puede ser el calendario: 3 de visitante/.test(eC), eC);
  check('explicaRitmo: montaña rusa «no te podés relajar», previsible y parejo, con lo normal de la liga',
    (() => { const r0 = res(2, 4); const v = (id) => FO.explicaRitmo(Object.assign({}, r0, { volatilidad: { id: id } }));
      return /no te podés relajar/.test(v('montana')) && /Rival previsible/.test(v('previsible')) && /Ritmo parejo/.test(v('normal')) && /un equipo normal termina a unos \d+,\d pts de lo esperado/.test(v('montana')); })());
  const cab = FO.cabeceraHtml(alza, R1);
  check('cabecera: «Últimos 4 partidos:», «🟢 Por encima de lo esperado (+6,1)», «Ritmo parejo» o previsible y 4 badges', /Últimos 4 partidos:/.test(cab) && !/Forma \(últ\./.test(cab) && /🟢 <strong>Por encima de lo esperado<\/strong> \(\+6,1\)/.test(cab) && /Ritmo (parejo|previsible)|Montaña rusa/.test(cab) && (cab.match(/data-forma-badge/g) || []).length === 4, cab);
  check('cabecera: sin el MAE a la vista (va al emergente: «termina a X pts de lo esperado»)', !/MAE/.test(cab.replace(/data-forma-pop="[^"]*"/g, '')) && /en promedio termina a \d+,\d pts de lo esperado/.test(textoPop(cab)));
  check('cabecera: el emergente de la forma trae la lectura del momento', /Llega en levantada/.test(textoPop(cab)) && /pts por partido contra lo esperado \(últimos 4\)/.test(textoPop(cab)));
  check('cabecera: usa el marco de las cards de arriba (rend-ficha) con el tono del semáforo', /class="rend-ficha rend-t-pos"/.test(cab) && /class="rend-ficha rend-t-neg"/.test(FO.cabeceraHtml(res(-6, 4), R1)) && /class="rend-ficha rend-t-aviso"/.test(FO.cabeceraHtml(res(0.3, 4), R1)));
  const lin = (h) => { const m = /<div class="forma-linea"[^>]*>([\s\S]*)<\/div><\/div><\/div>$/.exec(h); return m ? m[1] : ''; };
  const cab2 = FO.cabeceraHtml(res(6.1, 4), R1);
  check('el rótulo está DENTRO de .forma-linea, como primer elemento, y no queda «Forma (últ.»',
    /^<span class="rend-ficha-l"[^>]*>Últimos 4 partidos:<\/span>/.test(lin(cab2)) && !/Forma \(últ\./.test(cab2) && (cab2.match(/rend-ficha-l/g) || []).length === 1);
  check('la fila es flex, centrada y con wrap', /class="forma-linea" style="display:flex;flex-wrap:wrap;align-items:center/.test(cab2));
  check('el «·» no va entre el rótulo y el semáforo ni entre el calendario y los badges', !/<\/span><span>[^<]*<span class="text-muted" aria-hidden="true">·<\/span>\s*<span class="forma-trigger"[^>]*>\s*<\/span>/.test(cab2)
    && !/Últimos 4 partidos:<\/span>\s*<span[^>]*>\s*·/.test(cab2) && !/·\s*<\/span><span class="forma-badges"/.test(cab2) && /<\/span><span class="forma-badges"/.test(cab2));
  const cabVacia = FO.cabeceraVacia('calculando');
  check('cabeceraVacia: rótulo y texto en la misma línea', /<div class="forma-linea"[^>]*><span class="rend-ficha-l"[^>]*>Últimos 4 partidos:<\/span><span class="text-muted">calculando<\/span>/.test(cabVacia));
  check('rotuloVentana con la ventana corta: «Últimos 4 partidos (3 de 4):»', FO.rotuloVentana(' (3 de 4)') === 'Últimos 4 partidos (3 de 4):');

  check('semáforo: estable «🟡 En lo esperado (0,3)», caída «🔴 Por debajo de lo esperado (−6,1)», fuerte «Claramente…»',
    /🟡 <strong>En lo esperado<\/strong> \(\+0,3\)/.test(FO.cabeceraHtml(res(0.3, 4), R1)) && /🔴 <strong>Por debajo de lo esperado<\/strong> \(−6,1\)/.test(FO.cabeceraHtml(res(-6.1, 4), R1))
    && /Claramente por encima de lo esperado/.test(FO.cabeceraHtml(res(12, 4), R1)) && /Claramente por debajo de lo esperado/.test(FO.cabeceraHtml(res(-12, 4), R1)));
  check('volatilidad: «Ritmo previsible», «Ritmo parejo», «🎢 Montaña rusa»', (() => {
    const v = (mae) => { const r0 = res(2, 4); return FO.cabeceraHtml(Object.assign({}, r0, { volatilidad: FO.volatilidadDe(mae, 4, 10), ventana: Object.assign({}, r0.ventana, { mae: mae }) }), R1); };
    return /Ritmo previsible/.test(v(3)) && /Ritmo parejo/.test(v(8)) && /🎢 Montaña rusa/.test(v(14)) && /Ritmo parejo · en promedio termina a 8,0 pts de lo esperado/.test(textoPop(v(8)));
  })());
  check('cabecera: «3L · 1V · 4G-0P» (L/V es la condición, G-P el resultado: «2V-2D» se confundía), sin «2× tercio alto»', /\d+L · \d+V · \d+G-\d+P/.test(cab) && !/\d+V-\d+D/.test(cab) && /1L · 3V|3L · 1V/.test(cab) && !/tercio alto<|× tercio/.test(cab), cab);
  /* Los badges: color = resultado, flecha = nivel del rival, borde amarillo = desvío grande. */
  const bd = (f) => FO.badgesHtml([Object.assign({ id: 'b', fecha: 1, rivalNombre: 'RIVAL', condicion: 'L', real: 5, proyectado: 0, desvio: 5, fuente: 'backtest', grande: false, etiquetas: [], tercio: null }, f)]);
  check('badge: verde si ganó, rojo si perdió', /data-res="G" data-tercio="" style="background:#22c55e"/.test(bd({})) && /data-res="P"[^>]*background:#ef4444/.test(bd({ real: -5 })));
  check('badge: ▲ tercio alto, ▬ medio, ▼ bajo, · sin tercio', />▲</.test(bd({ tercio: { valor: 'alto', puesto: 1, de: 8, provisorio: false } })) && />▬</.test(bd({ tercio: { valor: 'medio', puesto: 4, de: 8, provisorio: false } }))
    && />▼</.test(bd({ tercio: { valor: 'bajo', puesto: 8, de: 8, provisorio: false } })) && />·</.test(bd({})));
  check('badge: el desvío grande lleva borde amarillo; el normal no', /box-shadow:0 0 0 2px #fbbf24/.test(bd({ grande: true })) && !/box-shadow/.test(bd({})));
  check('badge: es un disparador accesible (tabindex, role, aria-label) y no usa title', /tabindex="0" role="button" aria-label="[^"]+"/.test(bd({})) && !/title=/.test(bd({})));
  check('badge: los 4 van juntos en un solo contenedor sin partirse', (cab.match(/<span class="forma-badges">/g) || []).length === 1 && /forma-badges[^>]*>(<span class="forma-badge"[\s\S]*?<\/span>){4}<\/span>/.test(cab));
  check('badge: el emergente trae fecha, rival, tercio y la fuente de la proyección', /vs RIVAL/.test(textoPop(bd({ tercio: { valor: 'alto', puesto: 1, de: 8, provisorio: false } }))) && /Rival: 1° de 8, zona alta de la tabla/.test(textoPop(bd({ tercio: { valor: 'alto', puesto: 1, de: 8, provisorio: false } }))) && /se esperaba/.test(textoPop(bd({}))));
  /* (los puntitos con title se reemplazaron por badges con emergente: ver arriba) */
  const cab3 = FO.cabeceraHtml(res(6, 3), R1);
  check('muestra incompleta: «(3 de 4)»', /\(3 de 4\)/.test(cab3));
  const vacia = FO.deLiga(ligaArmada({ fechas: 5 }).idx).porEquipo.get('UNIVERSAL');
  check('el empty state dice el motivo REAL: la liga no junta los partidos previos', /Sin proyección todavía \(la liga todavía no junta los 20 partidos previos/.test(FO.cabeceraHtml(vacia, R1)) && /data-forma-vacia/.test(FO.cabeceraHtml(vacia, R1)));
  check('con otro motivo (partido sin fecha) el empty state lo dice, no repite el de los 20 partidos', (() => {
    const h = FO.cabeceraHtml({ filas: [{ desvio: null, motivo: 'el partido no tiene fecha: no se puede proyectar sin mirar el futuro' }], ventana: { n: 0 } }, R1);
    return /no tiene fecha/.test(h) && !/20 partidos/.test(h);
  })());
  check('y un equipo que no está: «no tiene partidos en la temporada proyectada»', /no tiene partidos en la temporada/.test(FO.cabeceraHtml(null, R1)) && /no tiene partidos/.test(FO.condicionHtml(null, R1)));
  check('motivoVacio: la card Local/Visitante también', /la liga todavía no junta/.test(FO.condicionHtml(vacia, R1)));
  check('y sin resumen también', /Sin proyección todavía/.test(FO.cabeceraHtml(null, null)));
  check('los textos dicen «hasta la jornada anterior», no «el día anterior»', /jornada anterior/.test(FO.condicionHtml(R1.porEquipo.get('ATENAS A'), R1)) && !/día anterior/.test(FO.condicionHtml(R1.porEquipo.get('ATENAS A'), R1)));
  const cabUno = FO.cabeceraHtml(res(5, 1), R1);
  check('con un solo partido no hay semáforo y lo dice', /Sin semáforo todavía/.test(cabUno));
  const xss = res(3, 4, (f) => { f[0].rivalNombre = '<img onerror=1>'; f[0].etiquetas = [{ id: 'baja', texto: '"><script>' }]; });
  check('los nombres y las etiquetas se escapan', !/<img onerror|<script>/.test(FO.cabeceraHtml(xss, R1) + FO.condicionHtml(xss, R1) + FO.celdasPartidoHtml(xss.filas[0])));
  check('celdas de Partidos: proy., real y desvío; la fuente va al emergente del número (sin marca C/B suelta)', (() => {
    const h = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 8, proyectado: 2.4, fuente: 'congelada', desvio: 5.6, error: 5.6, grande: false, etiquetas: [] });
    return (h.match(/<td/g) || []).length === 3 && /\+2,4<\/span>/.test(h) && /\+8/.test(h) && /\+5,6/.test(h) && !/⚑/.test(h) && /Se esperaba un triunfo por 2,4 pts/.test(textoPop(h)) && !/congelada/.test(textoPop(h)) && !/>C</.test(h);
  })());
  check('Partidos: todas las filas de la misma altura: una sola línea por celda, sin texto chico debajo del desvío', (() => {
    const g = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 20, proyectado: 2, fuente: 'backtest', desvio: 18, error: 18, grande: true,
      etiquetas: [{ id: 'baja', titulo: '⚠️ Baja sensible', texto: 'x', detalle: 'Ausente: JUGADOR 3 (prom. 26 min)' }, { id: 'rotacion', titulo: '⚠️ Rotación corta', texto: 'y', detalle: '7 jugadores con 8 min o más' }] });
    return !/<div|<br/.test(g) && (g.match(/whitespace-nowrap/g) || []).length === 3 && /\+18,0 <span class="forma-bandera"/.test(g);
  })());
  check('⚑ con data-forma-pop: título corto en negrita y detalle; varias etiquetas, una debajo de otra', (() => {
    const g = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 20, proyectado: 2, fuente: 'backtest', desvio: 18, error: 18, grande: true,
      etiquetas: [{ id: 'baja', titulo: '⚠️ Baja sensible', texto: 'x', detalle: 'Ausente: JUGADOR 3 (prom. 26 min)' }, { id: 'triples', titulo: '⚠️ Noche anormal de 3P', texto: 'y', detalle: 'Rival 17 %, su media 35 %' }] });
    const h = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 20, proyectado: 11, fuente: 'backtest', desvio: 9, error: 9, grande: false, etiquetas: [] });
    const solo = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 20, proyectado: 2, fuente: 'backtest', desvio: 18, error: 18, grande: true, etiquetas: [] });
    const items = pops(g).filter(it => it.length === 2)[0];
    return /⚑/.test(g) && items && items[0].t === '⚠️ Baja sensible' && items[0].d === 'Ausente: JUGADOR 3 (prom. 26 min)' && items[1].t === '⚠️ Noche anormal de 3P'
      && !/⚑/.test(h) && /⚠️ Desvío grande/.test(textoPop(solo)) && /tabindex="0" role="button"/.test(g) && !/title=/.test(g);
  })());
  check('las etiquetas del motor traen título y detalle cortos (para el emergente)', (() => {
    const t = Array.from(R1.porEquipo.values()).flatMap(r => r.filas.flatMap(f => f.etiquetas));
    return t.every(e => e.titulo && e.detalle) || t.length === 0;
  })());
  check('celdas sin proyección: un «—» tenue en Proy. y en Desvío con el motivo en el emergente', (() => {
    const h = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 3, proyectado: null, desvio: null, etiquetas: [], motivo: 'la liga tenía 23 partidos previos (hacen falta 34)' });
    return (h.match(/forma-raya/g) || []).length === 2 && (h.match(/>—</g) || []).length === 2 && /Faltan partidos previos de la liga: 23 de 34/.test(textoPop(h)) && !/sin proyección</.test(h) && !/title=/.test(h);
  })());
  const cond = FO.condicionHtml(R1.porEquipo.get('ATENAS A'), R1);
  check('Local / Visitante: desvío medio de cada uno con su n y la tabla del calendario', /Desvío medio de local/.test(cond) && /Desvío medio de visitante/.test(cond) && /Calendario reciente/.test(cond) && (cond.match(/<tr/g) || []).length === 5);
  check('el tercio provisorio se dice en la tabla', /provisorio/.test(FO.condicionHtml(res(5, 4, (f) => { f[0].tercio = { valor: 'alto', puesto: 1, de: 8, provisorio: true }; }), R1)));
  check('Local / Visitante sin proyección: texto honesto', /Sin proyección todavía/.test(FO.condicionHtml(null, R1)));
}

/* ===================================================================== */
titulo('11 · el termómetro: datos para el gráfico');
{
  const filas = [3, -2, 8, 1, -5].map((d, i) => ({ id: 'f' + i, fecha: 1000 + i, rivalNombre: 'R' + i, condicion: 'L', real: d, proyectado: 0, fuente: 'backtest', desvio: d, error: Math.abs(d), grande: Math.abs(d) > 10, etiquetas: [] }))
    .concat([{ id: 'sin', fecha: 9, condicion: 'L', real: 4, proyectado: null, desvio: null, etiquetas: [] }]);
  const t = FO.termometroDatos(filas, (f) => 'F' + f);
  check('solo las filas con desvío, en orden', t.n === 5 && t.labels.join() === 'F1000,F1001,F1002,F1003,F1004' && t.desvios.join() === '3,-2,8,1,-5');
  check('media móvil de 4 (con menos al principio)', cerca(t.movil[0], 3) && cerca(t.movil[1], 0.5) && cerca(t.movil[3], 2.5) && cerca(t.movil[4], (-2 + 8 + 1 - 5) / 4));
  check('banda = media móvil ± MAE móvil', cerca(t.arriba[3] - t.abajo[3], 2 * (3 + 2 + 8 + 1) / 4) && cerca((t.arriba[3] + t.abajo[3]) / 2, t.movil[3]));
  check('un título por punto, para el tooltip', t.titulos.length === 5 && /R2/.test(t.titulos[2]));
  check('sin filas, datos vacíos', FO.termometroDatos([]).n === 0 && FO.termometroDatos(null).n === 0);
}

/* ===================================================================== */
titulo('12 · el caché por índice');
{
  const L = ligaArmada();
  const a = FO.deLiga(L.idx);
  check('misma llamada, mismo objeto (no recalcula)', FO.deLiga(L.idx) === a);
  check('con otra firma recalcula', FO.deLiga(L.idx, { firma: 'otra' }) !== a);
  const o = { firma: 'x' };
  check('con la misma firma devuelve lo guardado', FO.deLiga(L.idx, o) === FO.deLiga(L.idx, { firma: 'x' }));
  check('deEquipo devuelve el resumen y null si no existe', FO.deEquipo(L.idx, 'ATENAS A', { firma: 'x' }) === FO.deLiga(L.idx, { firma: 'x' }).porEquipo.get('ATENAS A') && FO.deEquipo(L.idx, 'NO EXISTE') === null);
  const L2 = ligaArmada();
  check('deLigaCacheada no calcula: null antes, el resultado después', FO.deLigaCacheada(L2.idx, { firma: 'z' }) === null
    && (() => { const r = FO.deLiga(L2.idx, { firma: 'z' }); return FO.deLigaCacheada(L2.idx, { firma: 'z' }) === r && FO.deLigaCacheada(L2.idx, { firma: 'otra' }) === null; })());
  check('el tercio se calcula al leerlo (una sola vez) y se ve como propiedad normal', (() => {
    let llamadas = 0;
    const r = FO.deLiga(L2.idx, { firma: 'perezoso', puestoAntes: () => { llamadas++; return { puesto: 1, de: 8, pjRival: 9, pjMediana: 9 }; } });
    const antes = llamadas;
    const f = r.porEquipo.get('ATENAS A').filas[8];
    const t1 = f.tercio, t2 = f.tercio;
    return antes <= 4 * 8 && t1 === t2 && t1.valor === 'alto' && Object.keys(f).indexOf('tercio') !== -1 && JSON.parse(JSON.stringify(f)).tercio.valor === 'alto';
  })());
  check('sin índice no rompe', FO.deLiga(null) === null && FO.deEquipo(null, 'A') === null);
}

/* ===================================================================== */
titulo('13 · la demo (17 equipos, 272 partidos)');
{
  const HOJAS = (r => r.hojas || r)(DEMO.rehidratar(JSON.parse(fs.readFileSync('./demo/datos-demo.json', 'utf8'))));
  const TRAMO = SGADD.tramoPorDefecto(SGADD.combinacionesTorneoFase(HOJAS));
  const IDX = SGADD.construirIndice(HOJAS, { fase: TRAMO.fase, torneo: TRAMO.torneo });
  const firma = (m) => JSON.stringify({ s: m.sigma, h: m.hca, eq: Array.from(m.equipos.entries()).map(([k, e]) => [k, e.ortg, e.drtg]) });
  const antes = firma(F4.modeloDe(IDX));
  const t0 = Date.now();
  const R = FO.deLiga(IDX);
  const ms = Date.now() - t0;
  console.log('    (deLiga sobre la demo: ' + ms + ' ms · σ = ' + R.sigma.toFixed(2) + ' · ' + R.nProyectados + ' de ' + R.nPartidos + ' proyectados · ' + R.modelosAjustados + ' modelos)');
  check('17 equipos, 272 partidos (el de la fecha corrida entre lados se reúne), piso de 34 previos', R.nEquipos === 17 && R.nPartidos === 272 && R.minPrevios === 34);
  check('σ sale de la liga y es del orden del error del Simulador (7–15)', R.sigmaFuente === 'liga' && R.sigma > 7 && R.sigma < 15 && R.nSigma === R.nProyectados);
  check('el modelo del Simulador no cambió', antes === firma(F4.modeloDe(IDX)));
  check('un modelo por jornada: bastantes menos que las 107 fechas distintas', R.modelosAjustados < 40, R.modelosAjustados);
  check('todos los equipos con ventana de 4 y las proyecciones desde el piso', Array.from(R.porEquipo.values()).every(r => r.ventana.n === 4 && !r.ventana.incompleta));
  check('ninguna fila proyectada usa su propia fecha: el modelo previo tiene ≥ 34 partidos', Array.from(R.porEquipo.values()).every(r => r.filas.every(f => f.proyectado === null || f.fuente === 'backtest')));
  const nProy = Array.from(R.porEquipo.values()).reduce((s, r) => s + r.filas.filter(f => f.proyectado !== null).length, 0);
  check('cada partido proyectado aparece en las filas de sus dos equipos', nProy === 2 * R.nProyectados);
  check('espejo en la liga entera: la suma de desvíos de todos los equipos es 0', cerca(Array.from(R.porEquipo.values()).reduce((s, r) => s + r.filas.reduce((a, f) => a + (f.desvio || 0), 0), 0), 0, 1e-6));
  const sems = {}; R.porEquipo.forEach(r => { sems[r.semaforo.id] = (sems[r.semaforo.id] || 0) + 1; });
  check('los semáforos no son todos del mismo color (los cortes separan)', Object.keys(sems).length >= 2, sems);
  const eq = IDX.lista()[0].clave, rr = R.porEquipo.get(eq);
  console.log('    (ejemplo ' + eq + ': forma ' + rr.ventana.forma.toFixed(2) + ' · MAE ' + rr.ventana.mae.toFixed(2) + ' · ' + rr.semaforo.id + ' · ' + rr.volatilidad.id + ' · calendario ' + JSON.stringify({ L: rr.ventana.calendario.local, V: rr.ventana.calendario.visitante, alto: rr.ventana.calendario.alto, medio: rr.ventana.calendario.medio, bajo: rr.ventana.calendario.bajo }) + ')');
  check('las filas de la demo tienen los campos del contrato', Object.keys(rr.filas[20]).concat([]).length > 0 && ['id', 'fecha', 'rival', 'rivalNombre', 'condicion', 'real', 'proyectado', 'fuente', 'desvio', 'error', 'grande', 'etiquetas', 'tercio'].every(k => k in rr.filas[20]));
  check('el tercio de la demo trae puesto y de', rr.filas.slice(-4).every(f => f.tercio && f.tercio.de === 17 && f.tercio.puesto >= 1));
}

/* ===================================================================== */
titulo('14 · el cableado: registrado, versionado y con su estructura');
{
  const html = fs.readFileSync('./index.html', 'utf8');
  const v = (html.match(/sgadd-4factores\.js\?v=(\d+)/) || [])[1];
  check('index.html carga sgadd-forma.js con el mismo ?v= que el resto', new RegExp('sgadd-forma\\.js\\?v=' + v + '"').test(html), v);
  const orden = (n) => html.indexOf('js/' + n + '.js');
  check('después de sgadd-4factores y de sgadd-clasificacion', orden('sgadd-forma') > orden('sgadd-4factores') && orden('sgadd-forma') > orden('sgadd-clasificacion'));
  const I = require('./js/sgadd-informe.js');
  const subs = I.estructura().reduce((a, s) => a.concat(s.subs.map(x => x.id)), []);
  check('el informe PDF conoce las sub-cards nuevas (el desvío, en sus dos piezas)', subs.indexOf('equipo.general.termometro') !== -1 && ['equipo.condicion.desvio-condicion', 'equipo.condicion.desvio-calendario'].every(id => subs.indexOf(id) !== -1));
  const ch = require('./js/sgadd-charts.js');
  check('SGADD_CHARTS exporta la fábrica del termómetro', typeof ch.termometro === 'function');
  const eqSrc = fs.readFileSync('./js/sgadd-equipos.js', 'utf8');
  check('la cabecera, la pestaña Partidos y las conclusiones usan SGADD_FORMA', /SGADD_FORMA\.cabeceraHtml/.test(eqSrc) && /SGADD_FORMA\.celdasPartidoHtml/.test(eqSrc) && /SGADD_FORMA\.lectura/.test(eqSrc));
  check('el primer cálculo no bloquea el render: «calculando» y repintado con setTimeout; el PDF lo pide sincrónico',
    /equiposFormaCalculando/.test(eqSrc) && /setTimeout\(\(\) => \{[\s\S]{0,700}equiposPintar\(\)/.test(eqSrc)
    && /equiposFormaLiga\(idx, true\)/.test(fs.readFileSync('./js/sgadd-informe.js', 'utf8')));
  check('el modelo se reajusta por JORNADA (los días de la tabla de posiciones), no por fecha', FO.DIAS_JORNADA === require('./js/sgadd-clasificacion.js').DIAS_JORNADA);
  check('sin SGADD_FORMA la sección Equipos sigue andando (todo guardado por typeof)', /typeof SGADD_FORMA/.test(eqSrc));
}

/* ===================================================================== */
titulo('15 · el modelo del Simulador no se contamina: copias, y cada bloque contra un ajuste fresco');
{
  const Lx = ligaArmada({ semilla: 21 });
  const ext = F4.extraerJuegos, aj = F4.ajustarModelo;
  const originales = [], pasadas = [];
  F4.extraerJuegos = (i) => { const r = ext(i); originales.push(r); return r; };
  F4.ajustarModelo = (j) => { pasadas.push(j); return aj(j); };
  let Rx;
  try { Rx = FO.deLiga(Lx.idx, { firma: 'espia' }); } finally { F4.extraerJuegos = ext; F4.ajustarModelo = aj; }
  const filasOrig = new Set(); originales.forEach(a => a.forEach(g => filasOrig.add(g)));
  check('se ajustó un modelo por jornada, no por fecha', pasadas.length === Rx.modelosAjustados && pasadas.length > 0 && pasadas.length <= 10, pasadas.length);
  check('al ajuste le llegan COPIAS: ninguna fila es la de extraerJuegos', pasadas.every(a => a.every(g => !filasOrig.has(g))));
  check('y las filas originales quedan sin tocar (ajustarModelo les pone `peso`, `adj` y `resid` a las que recibe)',
    Array.from(filasOrig).every(g => !('peso' in g) && !('adj' in g) && !('resid' in g)));
  /* Dos jornadas, contra un ajuste fresco (extraerJuegos nuevo, ajustarModelo nuevo) con lo anterior al primer día del bloque. */
  const ancla = Lx.fecha(0), DJ = FO.DIAS_JORNADA * 86400000;
  const ok2 = [7, 12].every((r) => {
    const cj = Lx.cajas.get(idDe(Lx, r, 0)), L = cj.lados[0].equipo.clave, V = cj.lados[1].equipo.clave;
    const f = Lx.fecha(r), inicio = ancla + Math.floor((f - ancla) / DJ) * DJ;
    const fresco = F4.predecirCruce(F4.ajustarModelo(F4.extraerJuegos(Lx.idx).filter(g => g.fecha < inicio)), L, V).margen;
    return cerca(filaDe(Rx, L, idDe(Lx, r, 0)).proyectado, fresco);
  });
  check('la proyección de dos jornadas distintas es la de un ajuste fresco con lo anterior al bloque', ok2);
  check('modeloDe(idx) sigue siendo el ajuste con TODO (nadie le tocó las filas)', (() => {
    const f = (m) => JSON.stringify([m.sigma, m.hca, Array.from(m.equipos.entries()).map(([k, e]) => [k, e.ortg, e.drtg])]);
    return f(F4.modeloDe(Lx.idx)) === f(F4.ajustarModelo(F4.extraerJuegos(Lx.idx)));
  })());
}

/* ===================================================================== */
titulo('16 · un partido con una fecha distinta en cada lado (el libro corrido)');
{
  const A = ligaArmada({ semilla: 5 }), B = ligaArmada({ semilla: 5 });
  const id = idDe(B, 9, 1), cj = B.cajas.get(id);
  const [lL, lV] = cj.lados, Lc = lL.equipo.clave, Vc = lV.equipo.clave;
  /* El lado visitante pasa a otro id y un día después. */
  const idV = id + '-v', f1 = new Date(lV.fila.__fecha.getTime() + 86400000);
  lV.fila.__id = idV; lV.fila.__fecha = f1;
  const fac = lV.equipo.factoresPartido.find(x => x.__id === id); fac.__id = idV; fac.__fecha = f1;
  lV.equipo.partidosPorId.delete(id); lV.equipo.partidosPorId.set(idV, lV.fila);
  B.cajas.set(id, { id: id, lados: [lL] }); B.cajas.set(idV, { id: idV, lados: [lV] });
  const rA = FO.deLiga(A.idx, { firma: 'a' }), rB = FO.deLiga(B.idx, { firma: 'b' });
  check('se reúnen: la liga tiene los mismos partidos que sin el desfasaje', rB.nPartidos === rA.nPartidos && rB.nProyectados >= rA.nProyectados - 1, [rA.nPartidos, rB.nPartidos]);
  const fl = rB.porEquipo.get(Lc).filas.find(f => f.id === id), fv = rB.porEquipo.get(Vc).filas.find(f => f.id === idV);
  check('cada equipo conoce el partido por SU id', !!fl && !!fv && fl.rival === Vc && fv.rival === Lc);
  check('la fecha del partido es la MÁXIMA de las dos', fl.fecha === f1.getTime() && fv.fecha === f1.getTime());
  check('mismo partido: real, proyectado y desvío espejo', fl.proyectado !== null && cerca(fl.real, -fv.real) && cerca(fl.proyectado, -fv.proyectado) && cerca(fl.desvio, -fv.desvio));
  check('el equipo visitante lo ve en SU fila (la pestaña Partidos lo busca por su id)', fv.condicion === 'V' && fl.condicion === 'L');
}

/* ===================================================================== */
titulo('17 · el tercio: la REGULAR de ese torneo, y null con motivo si no se puede determinar');
{
  const Lx = ligaArmada({ semilla: 9 });
  /* La última fecha pasa a CUARTOS: ningún total junta instancias de postemporada. */
  const ult = Array.from(Lx.cajas.keys()).slice(-4);
  ult.forEach(id => Lx.cajas.get(id).lados.forEach(l => { l.fila.FASE = 'CUARTOS'; }));
  const sinFase = Array.from(Lx.cajas.keys()).slice(-8, -7)[0];
  Lx.cajas.get(sinFase).lados.forEach(l => { l.fila.FASE = ''; });
  const Rx = FO.deLiga(Lx.idx, { firma: 'fase' });
  const fPost = Rx.porEquipo.get(Lx.cajas.get(ult[0]).lados[0].equipo.clave).filas.slice(-1)[0];
  check('un partido de CUARTOS tiene tercio: sale de la tabla de la regular', fPost.tercio && fPost.tercio.de === 8 && fPost.tercioMotivo === null, [fPost.tercio, fPost.tercioMotivo]);
  const fSin = Rx.porEquipo.get(Lx.cajas.get(sinFase).lados[0].equipo.clave).filas.find(f => f.id === sinFase);
  check('sin fase no se puede determinar: tercio null y el motivo', fSin.tercio === null && /no se pudo determinar la fase/.test(fSin.tercioMotivo), fSin.tercioMotivo);
  check('el motivo aparece en el title del partido', /Puesto del rival: sin dato \(no se pudo determinar la fase/.test(FO.tituloFila(fSin)));
  /* La función inyectada recibe la fase y el torneo del partido. */
  let ctx = null;
  const R2 = FO.deLiga(Lx.idx, { firma: 'ctx', puestoAntes: (f, r, c) => { ctx = c; return { puesto: 1, de: 8, pjRival: 9, pjMediana: 9 }; } });
  R2.porEquipo.get('ATENAS A').filas[9].tercio;
  check('puestoAntes recibe { fase, torneo } del partido', ctx && ctx.fase === 'REGULAR' && ctx.torneo === '', ctx);
  /* El respaldo puro: la postemporada no suma a la tabla. */
  const pp = FO.puestoPorVictorias([
    { fecha: 1, local: 'A', visitante: 'B', margenLocal: 5, fase: 'REGULAR', torneo: '' },
    { fecha: 2, local: 'B', visitante: 'A', margenLocal: 5, fase: 'CUARTOS', torneo: '' },
    { fecha: 3, local: 'B', visitante: 'A', margenLocal: 5, fase: 'REGULAR', torneo: 'CLAUSURA' }]);
  const r1 = pp(10, 'A', { fase: 'REGULAR', torneo: '' });
  check('cuenta TODA la regular (sin importar el torneo) y no la postemporada: A 1-0 y B 1-1', r1.pjRival === 2 && r1.de === 2, r1);
  /* El caso SP. SUARDI: IDA para todos y el partido evaluado es de la VUELTA. */
  const ppIV = FO.puestoPorVictorias([
    { fecha: 1, local: 'A', visitante: 'S', margenLocal: 5, fase: 'REGULAR', torneo: 'IDA' },
    { fecha: 2, local: 'S', visitante: 'B', margenLocal: 5, fase: 'REGULAR', torneo: 'IDA' },
    { fecha: 3, local: 'S', visitante: 'A', margenLocal: 5, fase: 'REGULAR', torneo: 'VUELTA' },
    { fecha: 4, local: 'S', visitante: 'B', margenLocal: 5, fase: 'CUARTOS', torneo: 'VUELTA' }]);
  const rv1 = ppIV(3, 'S', { fase: 'REGULAR', torneo: 'VUELTA' });
  check('primer partido de la VUELTA: el rival tiene puesto con sus partidos de IDA', rv1 && !rv1.motivo && rv1.pjRival === 2, rv1);
  const rv2 = ppIV(10, 'S', { fase: 'REGULAR', torneo: 'VUELTA' });
  check('segundo de la VUELTA: suma IDA + VUELTA previos y NO el playoff', rv2.pjRival === 3, rv2);
  check('un rival que no jugó ninguna regular antes: motivo', /todavía no había jugado/.test(pp(10, 'Z', { fase: 'REGULAR', torneo: '' }).motivo)
    && /no se pudo determinar/.test(pp(10, 'A', { fase: '', torneo: '' }).motivo));
}

/* ===================================================================== */
titulo('18 · el color de la card Local/Visitante, la fila sin proyección y la firma');
{
  const res = (media, n) => ({ filas: [], sigma: 10, condicion: { L: { media: media, n: n }, V: { media: 9, n: 4 } },
    ventana: { n: 4, forma: 0, mae: 5, incompleta: false, calendario: { n: 0, filas: [], local: 0, visitante: 0, alto: 0, medio: 0, bajo: 0, sinTercio: 0, ganados: 0, perdidos: 0 } } });
  const h = FO.condicionHtml(res(-1.2, 15), { minPrevios: 20 });
  const colores = (h.match(/text-2xl leading-tight" style="color:#[0-9a-f]{6}/g) || []).map(x => x.slice(-7));
  check('−1,2 con 15 partidos (σ/√n = 2,6) va en gris; +9 con 4 (σ/√4 = 5) en verde', colores.join() === '#9ca3af,#22c55e', colores);
  const h2 = FO.condicionHtml(res(-6, 15), { minPrevios: 20 });
  check('−6 con 15 partidos, fuera de ±2,6: rojo', /color:#ef4444"[^>]*>−6,0/.test(h2));
  const sin = FO.celdasPartidoHtml(undefined, 'el rival no está en el libro');
  check('la fila que el modelo no tiene lleva el motivo en el emergente de sus dos celdas', (sin.match(/forma-raya/g) || []).length === 2 && /Sin proyección\nEl rival no está en el libro/.test(textoPop(sin)), textoPop(sin));
  check('y sin motivo dice qué pasa', /El partido no está en el modelo/.test(textoPop(FO.celdasPartidoHtml(undefined))));
  const conF = FO.celdasPartidoHtml({ id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 3, proyectado: null, desvio: null, etiquetas: [], motivo: 'la liga tenía 6 partidos previos (hacen falta 34)' });
  check('la fila sin proyección con motivo lo lleva en el emergente', /Faltan partidos previos de la liga: 6 de 34/.test(textoPop(conF)));
  check('hashDe: mismo texto, mismo hash; cambia con cualquier cambio de contenido', FO.hashDe('a|b|3') === FO.hashDe('a|b|3') && FO.hashDe('a|b|3') !== FO.hashDe('a|b|4') && FO.hashDe('x') !== FO.hashDe('y'));
}

/* ===================================================================== */
titulo('19 · el pegamento de Equipos: render diferido, fallo por índice, firma por contenido e impresión');
{
  const vm = require('vm');
  const timers = [], oyentes = [];
  let imprimiendo = false, manualesVigentes = [], pintadas = 0, idxTemp = null;
  const EQ = fs.readFileSync('./js/sgadd-equipos.js', 'utf8');
  const sandbox = {
    SGADD, SGADD_FORMA: FO, SGADD_CHARTS: require('./js/sgadd-charts.js'), console: { error: () => {}, log: () => {} },
    SGADD_UI: { esc: (v) => String(v) }, escapeHtml: (v) => String(v), escapeAttr: (v) => String(v),
    setTimeout: (f) => { timers.push(f); return timers.length; },
    window: { addEventListener: (n, f) => oyentes.push([n, f]), removeEventListener: (n, f) => { const i = oyentes.findIndex(o => o[1] === f); if (i >= 0) oyentes.splice(i, 1); } },
    document: { body: { classList: { contains: (c) => imprimiendo && c === 'modo-impresion' } }, getElementById: () => ({}) },
    SGADD_APP: { idxTemporada: () => ({ idx: idxTemp }), estado: { fase: 'REGULAR' } },
    clasifManualesVigentes: () => manualesVigentes,
    clasifReglasDeTramo: () => ({ orden: ['pts'], arrastre: null }),
  };
  vm.createContext(sandbox);
  vm.runInContext(EQ, sandbox);
  vm.runInContext('equiposPintar = function () { globalThis.__pintadas = (globalThis.__pintadas || 0) + 1; }; EQUIPOS.equipo = "atenas-a";', sandbox);
  const ctx = (c) => vm.runInContext(c, sandbox);
  const pintadasAhora = () => ctx('globalThis.__pintadas || 0');
  const vaciar = () => { while (timers.length) timers.shift()(); };

  const L1x = ligaArmada({ semilla: 31 });
  idxTemp = L1x.idx;
  check('la primera vez NO calcula: devuelve null y deja «calculando»', ctx('equiposFormaLiga')(L1x.idx) === null && ctx('equiposFormaCalculando')() === true && timers.length === 1);
  check('una segunda llamada no programa otro cálculo', (ctx('equiposFormaLiga')(L1x.idx), timers.length === 1));
  check('la cabecera dice «calculando…»', /Calculando…/.test(ctx('equiposFormaCabecera')(L1x.idx, { clave: 'ATENAS A', nombre: 'ATENAS A' })));
  vaciar();
  check('al terminar: ya no calcula, repinta una vez y el dato está en el caché', ctx('equiposFormaCalculando')() === false && pintadasAhora() === 1 && ctx('equiposFormaLiga')(L1x.idx) !== null);

  /* Imprimiendo: no repinta en medio del papel, pero sí al terminar. */
  const L2x = ligaArmada({ semilla: 32 });
  idxTemp = L2x.idx; imprimiendo = true;
  ctx('equiposFormaLiga')(L2x.idx);
  const antes = pintadasAhora();
  vaciar();
  check('con el papel en marcha no repinta', pintadasAhora() === antes && oyentes.some(o => o[0] === 'afterprint'));
  imprimiendo = false;
  oyentes.filter(o => o[0] === 'afterprint').forEach(o => o[1]());
  check('en afterprint repinta (la ficha no queda en «calculando…»)', pintadasAhora() === antes + 1 && !oyentes.some(o => o[0] === 'afterprint'));

  /* Fallo por índice. */
  const La = ligaArmada({ semilla: 33 }), Lb = ligaArmada({ semilla: 34 });
  const deLigaReal = FO.deLiga;
  FO.deLiga = (i, o) => { if (i === La.idx) throw new Error('boom'); return deLigaReal(i, o); };
  try {
    idxTemp = La.idx; ctx('equiposFormaLiga')(La.idx); vaciar();
    check('un cálculo que falla se registra para ESE índice', ctx('equiposFormaFallo')(La.idx) === true && ctx('equiposFormaCalculando')() === false);
    check('y no se reintenta (ni repinta en bucle): no programa otro', (ctx('equiposFormaLiga')(La.idx), timers.length === 0));
    check('la cabecera lo dice, no queda en «calculando…»', /no se pudo calcular/i.test(ctx('equiposFormaCabecera')(La.idx, { clave: 'ATENAS A' })));
    idxTemp = Lb.idx;   // OTRO índice con la misma firma (mismos manuales, reglas y congeladas)
    check('otro club/categoría con la misma firma NO queda bloqueado', ctx('equiposFormaFallo')(Lb.idx) === false && (ctx('equiposFormaLiga')(Lb.idx), timers.length === 1));
    vaciar();
    /* El PDF (síncrono) que falla también lo registra. */
    const Lc = ligaArmada({ semilla: 35 });
    FO.deLiga = () => { throw new Error('boom2'); };
    idxTemp = Lc.idx;
    check('PDF síncrono con fallo: devuelve null', ctx('equiposFormaLiga')(Lc.idx, true) === null);
    check('y lo registra: el papel no sale «calculando»', ctx('equiposFormaFallo')(Lc.idx) === true && ctx('equiposFormaCalculando')() === false
      && (ctx('equiposFormaLiga')(Lc.idx), timers.length === 0)
      && /no se pudo calcular/i.test(ctx('equiposFormaCabecera')(Lc.idx, { clave: 'ATENAS A' })));
  } finally { FO.deLiga = deLigaReal; }

  /* La firma es del CONTENIDO. */
  const Lf = ligaArmada({ semilla: 36 });
  idxTemp = Lf.idx;
  const firma = () => ctx('equiposFormaOpciones')(Lf.idx).opciones.firma;
  manualesVigentes = [{ fecha: '2026-05-10', local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 80, puntosVisitante: 70 }];
  const f0 = firma();
  manualesVigentes = [{ fecha: '2026-05-10', local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 81, puntosVisitante: 70 }];
  check('un manual con el mismo largo y OTRO tanteo cambia la firma', firma() !== f0);
  manualesVigentes = [{ fecha: '2026-05-10', local: 'ATENAS A', visitante: 'UNIVERSAL', puntosLocal: 80, puntosVisitante: 70 }];
  check('el mismo contenido da la misma firma', firma() === f0);
  const orden0 = sandbox.clasifReglasDeTramo;
  sandbox.clasifReglasDeTramo = () => ({ orden: ['dif'], arrastre: null });
  check('otro orden de desempate cambia la firma', firma() !== f0);
  sandbox.clasifReglasDeTramo = () => ({ orden: ['pts'], arrastre: { porClave: { 'ATENAS A': { base: 10, puntos: 5 } } } });
  const fa = firma();
  sandbox.clasifReglasDeTramo = () => ({ orden: ['pts'], arrastre: { porClave: { 'ATENAS A': { base: 10, puntos: 6 } } } });
  check('un arrastre editado (claves y puntos) cambia la firma', fa !== f0 && firma() !== fa);
  sandbox.clasifReglasDeTramo = orden0;
  /* Las congeladas con su congeladaEl llegan al motor. */
  sandbox.simuladorPrediccionesCargadas = () => [{ fecha: '2026-05-12', localClave: 'ATENAS A', visitanteClave: 'UNIVERSAL', margen: 3, congeladaEl: '2026-05-11T11:00:00.000Z' }];
  const oc = ctx('equiposFormaOpciones')(Lf.idx).opciones;
  check('la congelada llega con su `congeladaEl`', oc.congeladas.length === 1 && oc.congeladas[0].congeladaEl === '2026-05-11T11:00:00.000Z');
  const f1 = firma();
  sandbox.simuladorPrediccionesCargadas = () => [{ fecha: '2026-05-12', localClave: 'ATENAS A', visitanteClave: 'UNIVERSAL', margen: 4, congeladaEl: '2026-05-11T11:00:00.000Z' }];
  check('y otro margen en el mismo cupo cambia la firma', firma() !== f1);

  /* La tabla del tercio se corta a la REGULAR (todos sus torneos). */
  const filtrado = ctx('equiposFormaSoloRegular')({ lista: () => [{ clave: 'A', partidos: [{ FASE: 'REGULAR', TORNEO: '' }, { FASE: 'CUARTOS', TORNEO: '' }, { FASE: 'REGULAR', TORNEO: 'CLAUSURA' }] }, { clave: 'B', partidos: [{ FASE: 'CUARTOS', TORNEO: '' }] }],
    agregarPartidos: () => null }, new Map());
  check('equiposFormaSoloRegular: toda la regular (IDA+VUELTA, cualquier torneo), sin postemporada y sin los equipos que no la jugaron', filtrado.lista().length === 1 && filtrado.lista()[0].partidos.length === 2);
  const fv = ctx('equiposFormaSoloRegular')({ lista: () => [{ clave: 'S', partidos: [{ FASE: 'REGULAR', TORNEO: 'IDA' }, { FASE: 'REGULAR', TORNEO: 'VUELTA' }, { FASE: 'REGULAR', TORNEO: 'IDA' }] }], agregarPartidos: () => null }, new Map());
  check('con el partido de la VUELTA el rival conserva sus partidos de IDA', fv.lista().length === 1 && fv.lista()[0].partidos.length === 3);
  check('sin fase, puestoAntes devuelve el motivo y no inventa una tabla', /no se pudo determinar la fase/.test(ctx('equiposFormaPuestoAntes')({ lista: () => [], agregarPartidos: () => null }, null, [])(1, 'A', { fase: '', torneo: '' }).motivo));
}

/* ===================================================================== */
titulo('20 · el emergente (data-forma-pop): escapado, apertura por mouse, foco y toque, y que no se salga de 375 px');
{
  /* El contenido de un partido con un nombre «malvado»: comilla simple, comilla doble, «<» y «&». */
  const raro = 'O\'BRIEN "EL <B>JEFE</B>" & CÍA';
  const f = { id: 'x', fecha: 1, condicion: 'L', rivalNombre: raro, real: 20, proyectado: 2, fuente: 'backtest', desvio: 18, error: 18, grande: true,
    tercio: { valor: 'alto', puesto: 1, de: 8, provisorio: false },
    etiquetas: [{ id: 'baja', titulo: '⚠️ Baja sensible', texto: 'x', detalle: 'Ausente: ' + raro + ' (prom. 26 min)' }] };
  const html = FO.celdasPartidoHtml(f) + FO.badgesHtml([f]) + FO.condicionHtml(Object.assign({}, R1.porEquipo.get('ATENAS A'), { ventana: Object.assign({}, R1.porEquipo.get('ATENAS A').ventana, { calendario: Object.assign({}, R1.porEquipo.get('ATENAS A').ventana.calendario, { filas: [f] }) }) }), R1);
  const valores = (html.match(/data-forma-pop="[^"]*"/g) || []);
  check('hay emergentes y ningún valor trae comillas, «<» ni «>» sin escapar', valores.length >= 4 && valores.every(v => !/[<>]/.test(v.slice(16, -1)) && !/"/.test(v.slice(16, -1))), valores.length);
  check('y el HTML en sí no contiene el nombre sin escapar (ni «<B>» ni la comilla suelta dentro de un atributo)', !/<B>JEFE/.test(html) && !/O'BRIEN/.test(html));
  check('al decodificarlo, el nombre vuelve idéntico (JSON ↔ entidades sin pérdida)', pops(html).some(it => it.some(x => (x.d || '').indexOf(raro) !== -1 || x.t.indexOf(raro) !== -1)));
  check('todos los disparadores son accesibles: tabindex="0", role="button" y aria-label, y ninguno usa title', (html.match(/data-forma-pop=/g) || []).length === (html.match(/tabindex="0" role="button" aria-label="/g) || []).length && !/title=/.test(FO.celdasPartidoHtml(f) + FO.badgesHtml([f])));

  /* Un DOM mínimo para el nodo flotante: lo que el navegador haría con los eventos. */
  const oyentes = {};
  let ahora = 1000;
  const realNow = Date.now; Date.now = () => ahora;
  const hijos = [];
  const mk = (tag) => { const n = { tag: tag, style: {}, children: [], attrs: {}, className: '', _t: '', offsetWidth: 280, offsetHeight: 60,
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; },
    set textContent(v) { this._t = v; if (v === '') this.children = []; }, get textContent() { return this._t; } };
    Object.defineProperty(n, 'innerHTML', { set() { throw new Error('innerHTML: el contenido del emergente nunca se interpreta como HTML'); } });
    return n; };
  global.document = { addEventListener: (t, f2) => { (oyentes[t] = oyentes[t] || []).push(f2); }, createElement: mk,
    body: { appendChild: (n) => { hijos.push(n); } }, documentElement: { clientWidth: 375, clientHeight: 600 } };
  global.window = { addEventListener: (t, f2) => { (oyentes['w' + t] = oyentes['w' + t] || []).push(f2); } };
  const disparar = (t, e) => (oyentes[t] || []).forEach(h => h(e));
  const disp = (rect, items) => { const el = { getAttribute: () => JSON.stringify(items || [{ t: '⚠️ Baja sensible', d: 'Ausente: ' + raro }]), getBoundingClientRect: () => rect,
    contains: (x) => x === el, closest: (sel) => (sel === '[data-forma-pop]' ? el : null) }; return el; };
  FO.iniciarPop();
  check('el emergente se instala UNA vez (un segundo iniciarPop no duplica los oyentes)', (FO.iniciarPop(), (oyentes.mouseover || []).length === 1));
  const el1 = disp({ left: 150, right: 170, top: 300, bottom: 320, width: 20 });
  disparar('mouseover', { target: el1 });
  const nodo = hijos[0];
  check('mouseover abre: un solo nodo flotante, visible, con título en negrita y detalle debajo', hijos.length === 1 && nodo.style.display === 'block' && nodo.style.visibility === 'visible'
    && nodo.children[0].className === 'forma-pop-t' && nodo.children[0].textContent === '⚠️ Baja sensible' && nodo.children[1].className === 'forma-pop-d' && nodo.children[1].textContent === 'Ausente: ' + raro);
  check('el nombre con «<» y comillas entra como TEXTO (textContent), no como HTML', nodo.children[1].textContent.indexOf('<B>JEFE</B>') !== -1);
  check('arriba del disparador cuando hay lugar', parseFloat(nodo.style.top) === 300 - 60 - 8);
  disparar('mouseover', { target: disp({ left: 4, right: 24, top: 5, bottom: 25, width: 20 }) });
  check('abajo cuando arriba no entra', parseFloat(nodo.style.top) === 25 + 8);
  check('pegado al borde izquierdo: nunca se sale (≥ 6 px) en 375 px', parseFloat(nodo.style.left) >= 6);
  disparar('mouseover', { target: disp({ left: 355, right: 375, top: 300, bottom: 320, width: 20 }) });
  check('pegado al borde derecho: left + ancho ≤ 375 − 6', parseFloat(nodo.style.left) + 280 <= 375 - 6 + 0.001, nodo.style.left);
  disparar('keydown', { key: 'Escape' });
  check('ESC lo cierra', nodo.style.display === 'none');
  const el2 = disp({ left: 100, right: 120, top: 300, bottom: 320, width: 20 });
  disparar('focusin', { target: el2 });
  check('el foco abre', nodo.style.display === 'block');
  disparar('focusout', { target: el2 });
  check('y al salir del foco cierra', nodo.style.display === 'none');
  disparar('mouseover', { target: el2 }); disparar('scroll', {});
  check('scroll cierra', nodo.style.display === 'none');
  disparar('mouseover', { target: el2 }); disparar('mouseout', { target: el2, relatedTarget: null });
  check('mouseleave cierra', nodo.style.display === 'none');
  /* Toque: el celular dispara mouseover y después click; el click inmediato no puede cerrarlo. */
  ahora = 5000; disparar('mouseover', { target: el2 }); ahora = 5050; disparar('click', { target: el2 });
  check('toque: el mouseover emulado abre y el click inmediato NO lo cierra', nodo.style.display === 'block');
  ahora = 6000; disparar('click', { target: el2 });
  check('otro toque sobre el mismo disparador lo cierra', nodo.style.display === 'none');
  ahora = 7000; disparar('click', { target: el2 }); check('un toque en frío abre', nodo.style.display === 'block');
  /* El globo se puede recorrer: entrar, tocar y deslizar no lo cierran. */
  const dentro = { closest: () => null };
  nodo.contains = (x) => x === dentro;
  const esperas = [];
  const realT = global.setTimeout, realC = global.clearTimeout;
  global.setTimeout = (f3) => { esperas.push(f3); return esperas.length; };
  global.clearTimeout = (k) => { if (k) esperas[k - 1] = null; };
  const correr = () => esperas.splice(0).forEach(f3 => f3 && f3());
  disparar('mouseout', { target: el2, relatedTarget: {} }); disparar('mouseover', { target: dentro }); correr();
  check('pasar del botón al globo no lo cierra', nodo.style.display === 'block');
  disparar('click', { target: dentro }); disparar('scroll', { target: dentro });
  check('tocar o deslizar el globo no lo cierra', nodo.style.display === 'block');
  disparar('mouseout', { target: dentro, relatedTarget: {} }); correr();
  check('al salir del globo, cierra', nodo.style.display === 'none');
  global.setTimeout = realT; global.clearTimeout = realC;
  disparar('click', { target: { closest: () => null } });
  check('un toque afuera lo cierra', nodo.style.display === 'none');
  disparar('mouseover', { target: el2 }); (oyentes.wresize || []).forEach(h => h());
  check('resize cierra', nodo.style.display === 'none');
  disparar('mouseover', { target: disp({ left: 1, right: 2, top: 1, bottom: 2, width: 1 }, [{ t: 'A', d: '' }, { t: 'B', d: 'x' }]) });
  check('varias etiquetas: una debajo de otra (título, detalle, título, detalle)', nodo.children.map(c => c.className).join() === 'forma-pop-t,forma-pop-t,forma-pop-d');
  Date.now = realNow; delete global.document; delete global.window;

  const css = fs.readFileSync('./index.html', 'utf8');
  check('estilos a mano en el index: el nodo, el badge y el ocultar en impresión', /\.forma-pop \{ position: fixed;/.test(css) && /\.forma-badge \{ display: inline-flex;/.test(css) && /@media print \{ \.forma-pop \{ display: none !important; \}/.test(css));
  check('el emergente tiene borde amarillo suave y no se sale de la pantalla (max-width contra el viewport)', /rgba\(251, 191, 36, \.55\)/.test(css) && /max-width: min\(300px, calc\(100vw - 12px\)\)/.test(css));
  check('los badges llevan su color también en papel (print-color-adjust)', /\.forma-badge \{[^}]*print-color-adjust: exact/.test(css));
}

/* ===================================================================== */
titulo('21 · el termómetro con escudos en el eje X');
{
  const ch = fs.readFileSync('./js/sgadd-charts.js', 'utf8');
  check('pluginEscudosRival acepta { dataset, eje } y su uso de la evolución del jugador sigue igual (dataset 2, sobre el dato)',
    /function pluginEscudosRival\(rivales, atipicos, opciones\)/.test(ch) && /op\.dataset === undefined \? 2 : op\.dataset/.test(ch) && /plugins: conEscudos \? \[pluginEscudosRival\(rivales, atipicos\)\] : \[\]/.test(ch));
  check('el termómetro lo usa con eje: true, sin fechas en el eje X cuando hay escudos, con lugar debajo', /pluginEscudosRival\(d\.rivales, d\.anillos \|\| \[\], \{ dataset: 2, eje: true \}\)/.test(ch)
    && /padding: \{ top: 14, bottom: conEscudos \? 30 : 0 \}/.test(ch) && /display: !conEscudos/.test(ch));
  const iT = ch.indexOf('function termometro('), fnT = ch.slice(iT, ch.indexOf('function scatterUsoEficiencia'));
  check('el termómetro: barras con ancho máximo, margen en dos líneas punteadas sin relleno y plugin de valores',
    /maxBarThickness: 56/.test(fnT) && /borderDash: \[4, 4\]/.test(fnT) && !/fill: '\+1'/.test(fnT) && /pluginValoresTermometro\(fmt\)/.test(fnT) && /function pluginValoresTermometro/.test(ch));
  const t = FO.termometroDatos([{ id: 'a', fecha: 1, rivalNombre: 'UNIVERSAL', condicion: 'L', real: 20, proyectado: 2, desvio: 18, error: 18, grande: true, etiquetas: [], tercio: null },
    { id: 'b', fecha: 2, rivalNombre: 'ATENAS A', condicion: 'V', real: -3, proyectado: -1, desvio: -2, error: 2, grande: false, etiquetas: [], tercio: null }], (x) => 'F' + x);
  check('los datos traen el rival de cada barra y el signo del desvío grande para el anillo', t.rivales.join() === 'UNIVERSAL,ATENAS A' && t.anillos.join() === '1,0');
  check('la fecha y el rival quedan en el tooltip (el título de cada partido)', /F1 · Local vs UNIVERSAL/.test(t.titulos[0]));
  check('sin LOGOS (Node) el eje X conserva las fechas', !/typeof LOGOS === 'undefined'\s*&&\s*d\.rivales/.test(ch) && /typeof LOGOS !== 'undefined'/.test(ch));
}

/* ===================================================================== */
titulo('22 · la cabecera en una sola línea y el botón ? de ayuda (patrón reutilizable)');
{
  const b = FO.botonAyudaHtml('Mi "card" <b>', [{ t: 'x</script><img onerror=1>', d: 'y', m: { k: 'linea', c: '#fff' } }]);
  check('botonAyudaHtml: <button class="card-ayuda" data-no-print> con el emergente único, sin tabindex ni role duplicados',
    /^<button type="button" class="card-ayuda" data-no-print data-forma-pop="/.test(b) && />\?<\/button>$/.test(b) && !/tabindex|role=/.test(b));
  check('botonAyudaHtml escapa el JSON y el título: ningún < ni " crudo en los atributos', !/<img|<b>/.test(b) && /&lt;img/.test(b) && /aria-label="Guía rápida: Mi &quot;card&quot; &lt;b&gt;"/.test(b));
  const it = JSON.parse(/data-forma-pop="([^"]*)"/.exec(b)[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
  check('el primer ítem es «Guía rápida del gráfico», sin muestra', it[0].t === 'Guía rápida del gráfico' && !it[0].m && it.length === 2);

  check('muestraDe: color #hex y tipo de la lista blanca → clase y estilo', (() => { const m = FO.muestraDe({ k: 'borde', c: '#fbbf24' }); return m && m.clase === 'forma-pop-m forma-pop-m-borde' && /#fbbf24/.test(m.estilo); })());
  check('muestraDe: punteada con hex válido lleva border-top-color; sin hex válido se descarta', (() => { const m = FO.muestraDe({ k: 'punteada', c: '#9ca3af' }); return m && m.clase === 'forma-pop-m forma-pop-m-punteada' && /border-top-color:#9ca3af/.test(m.estilo) && FO.muestraDe({ k: 'punteada', c: 'gris' }) === null; })());
  check('muestraDe: un color malicioso se descarta', FO.muestraDe({ k: 'linea', c: 'red;background:url(x)' }) === null && FO.muestraDe({ k: 'linea', c: '#fff"onload="x' }) === null && FO.muestraDe({ k: 'linea', c: 'javascript:1' }) === null);
  check('muestraDe: un tipo desconocido o sin objeto se descarta', FO.muestraDe({ k: '"><img>', c: '#fff' }) === null && FO.muestraDe({ k: 'otro', c: '#fff' }) === null && FO.muestraDe(null) === null && FO.muestraDe('x') === null);
  check('muestraDe barra: dos mitades; un c2 malicioso cae al primer color', /#22c55e 50%,#ef4444 50%/.test(FO.muestraDe({ k: 'barra', c: '#22c55e', c2: '#ef4444' }).estilo) && !/url/.test(FO.muestraDe({ k: 'barra', c: '#22c55e', c2: 'url(x)' }).estilo));

  const css2 = fs.readFileSync('./index.html', 'utf8');
  check('estilos del botón a mano: círculo 22px, colores, hover/foco en amarillo, foco solo en screen y oculto al imprimir',
    /\.card-ayuda \{[^}]*width: 22px; height: 22px/.test(css2) && /rgba\(255,255,255,\.06\)/.test(css2) && /color: #94a3b8/.test(css2) && /\.card-ayuda:hover[^{]*\{ color: #eab308/.test(css2)
    && /@media screen \{ \.card-ayuda:focus-visible/.test(css2) && /@media print \{ \.card-ayuda \{ display: none !important; \} \}/.test(css2) && /\.forma-badges \{ display: inline-flex; align-items: center/.test(css2));

  const vm2 = require('vm');
  const sb = { SGADD, SGADD_FORMA: FO, SGADD_CHARTS: require('./js/sgadd-charts.js'), console: { error: () => {}, log: () => {} },
    SGADD_UI: { esc: (v) => String(v) }, escapeHtml: (v) => String(v), escapeAttr: (v) => String(v), setTimeout: () => 0,
    window: { addEventListener() {}, removeEventListener() {} }, document: { body: { classList: { contains: () => false } }, getElementById: () => ({}) },
    SGADD_APP: { idxTemporada: () => ({ idx: null }), estado: { fase: 'REGULAR' } }, clasifManualesVigentes: () => [], clasifReglasDeTramo: () => ({ orden: ['pts'], arrastre: null }) };
  vm2.createContext(sb); vm2.runInContext(fs.readFileSync('./js/sgadd-equipos.js', 'utf8'), sb);
  check('equiposPanel sin 4º parámetro: exactamente el HTML de antes', vm2.runInContext("equiposPanel('T', '<i>c</i>', '<p>n</p>')", sb)
    === '<div>\n    <h5 class="font-display uppercase tracking-wide text-xs text-accent mb-2">T</h5>\n    <i>c</i><p>n</p>\n  </div>');
  const conAyuda = vm2.runInContext("equiposPanel('T', 'c', '', '<button class=\"card-ayuda\">?</button>')", sb);
  check('equiposPanel con ayuda: el h5 y el botón en un flex justify-between items-center', /<div class="flex justify-between items-center[^"]*"[^>]*><h5[^>]*>T<\/h5><button class="card-ayuda">\?<\/button><\/div>/.test(conAyuda));
  const src = fs.readFileSync('./js/sgadd-equipos.js', 'utf8');
  check('el termómetro ya no lleva la nota «Barra verde:» y la sub-card se retitula', !/Barra verde:/.test(src) && /Evolución de forma · rendimiento vs\. pronóstico/.test(src) && !/Termómetro · desvío/.test(src)
    && /data-subcard="equipo\.general\.termometro"/.test(src) && /Evolución de forma · rendimiento vs\. pronóstico/.test(fs.readFileSync('./js/sgadd-informe.js', 'utf8')));
  const Lx = ligaArmada({ semilla: 41 });
  sb.SGADD_APP.idxTemporada = () => ({ idx: Lx.idx });
  const rt = vm2.runInContext("equiposFormaTermometro", sb);
  const guia = FO.botonAyudaHtml('x', []);
  check('la ayuda del termómetro (si hay datos) trae las 4 muestras y el renglón de escudos; sin datos no hay botón', (() => {
    const fuente = /botonAyudaHtml\('Evolución de forma', \[([\s\S]*?)\]\);/.exec(src);
    return !!fuente && /k: 'linea'/.test(fuente[1]) && /k: 'barra'/.test(fuente[1]) && /k: 'borde'/.test(fuente[1]) && /k: 'punteada'/.test(fuente[1]) && /Líneas punteadas/.test(fuente[1]) && /escudo de cada rival/.test(fuente[1]) && typeof rt === 'function' && guia.length > 0;
  })());
  const guiaSrc = /botonAyudaHtml\('Evolución de forma', \[([\s\S]*?)\]\);/.exec(src)[1];
  check('la guía del gráfico habla en lenguaje de cuerpo técnico: sin σ, MAE, error típico ni backtest',
    !/σ|√|backtest|MAE|error absoluto|error típico|RMSE|congelada/i.test(guiaSrc) && /Hacia dónde va el equipo/.test(guiaSrc) && /Noche atípica/.test(guiaSrc) && /Cuánto confiar en sus números/.test(guiaSrc)
    && !/const sigma/.test(src.slice(src.indexOf('function equiposFormaTermometro'), src.indexOf('function equiposFormaTermometro') + 1500)));
  check('el th «Proy.» ya no muestra «C: congelada · B: backtest»', !/C: congelada|B: backtest/.test(src) && /Lo que se esperaba antes del partido/.test(src));
}

/* ===================================================================== */
titulo('19 · el cuerpo técnico lee lenguaje de básquet: ningún popover ni title con jerga estadística');
{
  const PROHIBIDO = /σ|√|backtest|MAE|error absoluto|error típico|RMSE|congelada|cortes/i;
  const Lm = ligaArmada({ semilla: 5 });
  const Rm = FO.deLiga(Lm.idx, { firma: 'lenguaje' });
  const cortes = FO.sigmaDe({ lista: () => [] }, []).cortes;
  const fila = (d, cond, ter) => ({ id: 'w' + Math.random(), fecha: 1, rival: 'R', rivalNombre: 'RIVAL', condicion: cond, real: 5, proyectado: 5 - d, fuente: 'backtest',
    desvio: d, error: Math.abs(d), grande: false, etiquetas: [], tercio: ter });
  const arma = (forma, n, mae) => { const r = FO.resumir(Array.from({ length: n }, (_, i) => fila(forma, i < 3 ? 'V' : 'L', i < 2 ? { valor: 'alto', puesto: 2, de: 8, provisorio: false } : null)), { sigma: 10, sigmaFuente: 'liga', cortes: cortes });
    if (mae !== undefined) { r.volatilidad = FO.volatilidadDe(mae, n, 10); r.ventana.mae = mae; } return r; };
  const casos = { alza: arma(6, 4), estable: arma(0.2, 4), caida: arma(-6, 4), previsible: arma(2, 4, 2), montana: arma(2, 4, 15), sinSemaforo: arma(5, 1) };
  const textos = [];
  Object.keys(casos).forEach(k => { const r = casos[k]; textos.push(textoPop(FO.cabeceraHtml(r, Rm)), textoPop(FO.condicionHtml(r, Rm)), (FO.condicionHtml(r, Rm).match(/title="[^"]*"/g) || []).join(' '), FO.cabeceraHtml(r, Rm).replace(/data-forma-pop="[^"]*"/g, '')); });
  textos.push(FO.explicaSemaforo(casos.alza), FO.explicaSemaforo(casos.caida), FO.explicaRitmo(casos.montana), FO.explicaRitmo(casos.previsible));
  textos.push(textoPop(FO.badgesHtml(casos.alza.ventana.calendario.filas)));
  const conProy = { id: 'a', fecha: 1, condicion: 'L', rivalNombre: 'R', real: 8, proyectado: 2.4, fuente: 'congelada', desvio: 5.6, error: 5.6, grande: true, etiquetas: [] };
  textos.push(textoPop(FO.celdasPartidoHtml(conProy)), textoPop(FO.celdasPartidoHtml(Object.assign({}, conProy, { fuente: 'backtest' }))), textoPop(FO.celdasPartidoHtml(Object.assign({}, conProy, { desvio: null, proyectado: null, motivo: 'la liga tenía 3 partidos previos (hacen falta 20)' }))));
  textos.push(FO.tituloFila(conProy), FO.tituloFila(Object.assign({}, conProy, { proyectado: null, desvio: null, fuente: null, motivo: 'sin factores' })), FO.lectura(casos.alza), FO.lectura(arma(12, 4)), FO.lectura(arma(-12, 4)));
  const sinJerga = textos.filter(t => PROHIBIDO.test(t));
  check('ningún texto visible (popovers, titles, cabecera, lectura) lleva σ, √, backtest, MAE, error típico, RMSE ni congelada', sinJerga.length === 0 && textos.length > 20, sinJerga.slice(0, 2));

  const tf = (extra) => FO.tituloFila(Object.assign({ id: 'q', fecha: 1, condicion: 'L', rivalNombre: 'RIVAL', real: 2, proyectado: 1.3, desvio: 0.7, fuente: 'backtest', etiquetas: [] }, extra));
  check('tituloFila: gana por 2, se esperaba un triunfo por 1,3 y rindió 0,7 por encima', /Ganó por 2 pts; se esperaba un triunfo por 1,3 pts\./.test(tf({})) && /Rindió 0,7 pts por encima de lo esperado\./.test(tf({})), tf({}));
  check('tituloFila: perdió por 10, se esperaba una derrota por 4,0 y rindió por debajo', /Perdió por 10 pts; se esperaba una derrota por 4,0 pts\./.test(tf({ real: -10, proyectado: -4, desvio: -6 })) && /Rindió 6,0 pts por debajo de lo esperado\./.test(tf({ real: -10, proyectado: -4, desvio: -6 })));
  check('tituloFila: proyectado 0,2 es «partido parejo»; empate y desvío mínimo, «justo lo esperado»', /se esperaba un partido parejo/.test(tf({ proyectado: 0.2 })) && /Empató/.test(tf({ real: 0 })) && /Rindió justo lo esperado\./.test(tf({ desvio: 0.2 })));
  check('tituloFila: puesto del rival «2° de 8, zona alta de la tabla», provisorio y sin dato', /Rival: 2° de 8, zona alta de la tabla/.test(tf({ tercio: { valor: 'alto', puesto: 2, de: 8, provisorio: false } }))
    && /zona baja de la tabla \(tabla todavía provisoria\)/.test(tf({ tercio: { valor: 'bajo', puesto: 8, de: 8, provisorio: true } })) && /Puesto del rival: sin dato \(no hay tabla\)/.test(tf({ tercioMotivo: 'no hay tabla' })));
  check('tituloFila: sin proyección dice «Sin pronóstico para este partido» y no inventa el desvío', /Sin pronóstico para este partido: Faltan partidos previos de la liga: 3 de 20/.test(tf({ proyectado: null, desvio: null, motivo: 'la liga tenía 3 partidos previos (hacen falta 20)' })) && !/Rindió/.test(tf({ proyectado: null, desvio: null })));
  check('tituloFila: la fecha y la condición en la primera línea, sin la fuente de la proyección', /^.* · Local vs RIVAL\n/.test(tf({})) && !/fuente|proyección/i.test(tf({})));
  check('el título del semáforo y del ritmo, en lenguaje natural', /pts por partido contra lo esperado \(últimos 4\)/.test(textoPop(FO.cabeceraHtml(casos.alza, Rm))) && /Montaña rusa · en promedio termina a 15,0 pts de lo esperado/.test(textoPop(FO.cabeceraHtml(casos.montana, Rm)))
    && /Todavía no hay lectura del momento/.test(textoPop(FO.cabeceraHtml(casos.sinSemaforo, Rm))));
  check('la caja Local/Visitante: title natural', /En verde o rojo solo cuando la diferencia es clara/.test(FO.condicionHtml(casos.alza, Rm)));
}

console.log('\n' + (mal === 0 ? '✅' : '❌') + ' ' + ok + ' ok · ' + mal + ' mal');
process.exit(mal === 0 ? 0 : 1);
