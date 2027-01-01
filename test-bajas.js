/* test-bajas.js · las bajas del buzón en el Simulador (punto 172).

   Valor sobre reemplazo: las jugadas del ausente pasan a valer lo que
   rinde su reemplazo, sus minutos van a la rotación, el efecto se escala
   por la parte de los partidos que jugó y se calibra contra lo medido en
   partidos reales. El On/Off no entra en la cuenta. Corre sobre la demo (17 equipos) y sobre planteles armados a
   mano para los casos que la demo no tiene. */
const fs = require('fs');
const vm = require('vm');
global.SGADD = require('./js/sgadd-core.js');
const DEMO = require('./js/sgadd-demo.js');
const F = require('./js/sgadd-4factores.js');

let ok = 0, mal = 0;
const titulo = (t) => console.log('\n' + t);
function check(nombre, cond) { if (cond) { ok++; console.log('  ✓ ' + nombre); } else { mal++; console.log('  ✗ ' + nombre); } }
const cerca = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 1e-9 : tol);

const HOJAS = (r => r.hojas || r)(DEMO.rehidratar(JSON.parse(fs.readFileSync('./demo/datos-demo.json', 'utf8'))));
const TRAMO = SGADD.tramoPorDefecto(SGADD.combinacionesTorneoFase(HOJAS));
const IDX = SGADD.construirIndice(HOJAS, { fase: TRAMO.fase, torneo: TRAMO.torneo });
const EQ = IDX.lista();
const masUsado = (clave) => F.plantelDe(IDX, clave).sort((a, b) => b.usg * b.min - a.usg * a.min)[0];

/* Un plantel armado a mano: 9 jugadores, una estrella eficiente. */
function idxSintetico(opc) {
  const o = opc || {};
  const j = (n, min, usg, ppp, pj, extra) => Object.assign({ NOMBRES: n, EQUIPO: 'AZUL', MIN: min, 'USG%': usg, PPP: ppp, PLAYS: usg / 100 * min / 40 * 75, PJ: pj, PR: 1, TC: 0.2, RD: 3 }, extra || {});
  const pl = [
    j('ESTRELLA', 34, 30, 1.20, o.pjEstrella || 20),
    j('B', 30, 20, 0.95, 20), j('C', 28, 18, 0.92, 20), j('D', 26, 16, 0.90, 20), j('E', 24, 15, 0.90, 20),
    j('F', 20, 15, 0.85, 20), j('G', 16, 14, 0.82, 20), j('H', 12, 12, 0.80, 18), j('I', 10, 12, 0.78, 15),
  ];
  const banco = [];
  for (let k = 0; k < 10; k++) banco.push(Object.assign(j('BANCO' + k, 6, 12, 0.80, 10), { EQUIPO: 'OTRO' }));
  const e = { clave: 'AZUL', nombre: 'AZUL', pj: 20, promedios: { PLAYS: 80, RO: 10, PJ: 20 } };
  return { get: (c) => (c === 'AZUL' ? e : null), liga: { minJugador: 15, jugadores: pl.concat(banco), jugadoresPorEquipo: new Map([['AZUL', pl]]) } };
}

titulo('1 · Sin bajas, la proyección es la de siempre');
{
  const L = EQ[0].clave, V = EQ[1].clave;
  const a = F.simularEnfrentamiento(IDX, L, V);
  const b = F.simularEnfrentamiento(IDX, L, V, { bajasLocal: [], bajasVisitante: [] });
  check('mismo margen', a.margen === b.margen);
  check('misma probabilidad', a.confianza === b.confianza);
  check('bajas.aplicadas = false', a.bajas && a.bajas.aplicadas === false);
  check('margen sin y con bajas iguales', a.bajas.margenSinBajas === a.bajas.margenConBajas);
}

titulo('2 · La baja del jugador clave cuesta margen');
{
  /* EL EQUIPO SE ELIGE POR LA PROPIEDAD, NO POR EL NOMBRE. La numeración de
     la demo es aleatoria con semilla fija (2026-11-13): «EQUIPO 5» dejó de
     ser siempre el mismo club. Lo que esta sección necesita es un equipo
     cuyo más usado SÍ le cuesta (ORTG y Net negativos). */
  const costoDe = (e) => { const t = masUsado(e.clave); return t ? F.impactoBajas(IDX, e.clave, [{ nombre: t.nombre }]) : null; };
  const eq = EQ.find(e => { const i = costoDe(e); return i && i.ok && i.ortg < 0 && i.net < 0 && i.net > -8; }) || EQ[3];
  const rival = EQ.find(e => e.clave !== eq.clave);
  const top = masUsado(eq.clave);
  const imp = F.impactoBajas(IDX, eq.clave, [{ nombre: top.nombre }]);
  check('impacto calculado', imp.ok);
  check('su ataque baja (ORTG negativo)', imp.ortg < 0);
  check('el Net del equipo baja', imp.net < 0);
  check('impacto acotado (menos de 8 por 100 posesiones)', imp.net > -8);
  const sin = F.simularEnfrentamiento(IDX, eq.clave, rival.clave);
  const con = F.simularEnfrentamiento(IDX, eq.clave, rival.clave, { bajasLocal: [{ nombre: top.nombre }] });
  check('con la baja del local, el margen del local baja', con.margen < sin.margen);
  check('bajas.aplicadas = true', con.bajas.aplicadas === true);
  check('el margen por jugador = posesiones × net / 100', cerca(con.bajas.local.jugadores[0].margen, con.paceEsperado * imp.net / 100, 1e-6));
  check('delta del margen ≈ el de su jugador', cerca(con.bajas.delta, con.bajas.local.margen, 1e-6));
  check('la probabilidad del local baja', con.confianza <= sin.confianza);
  const visit = F.simularEnfrentamiento(IDX, rival.clave, eq.clave, { bajasVisitante: [{ nombre: top.nombre }] });
  const visit0 = F.simularEnfrentamiento(IDX, rival.clave, eq.clave);
  check('con la baja del visitante, el margen del local sube', visit.margen > visit0.margen);
  check('el modelo ajustado no se tocó', cerca(F.simularEnfrentamiento(IDX, eq.clave, rival.clave).margen, sin.margen));
}

titulo('3 · Una baja nunca mejora al equipo');
{
  let peor = 0, todos = true, algunoSinCosto = false;
  EQ.forEach(e => {
    const top = masUsado(e.clave);
    if (!top) return;
    const imp = F.impactoBajas(IDX, e.clave, [{ nombre: top.nombre }]);
    if (!imp.ok) return;
    if (imp.net > 1e-9) todos = false;
    if (imp.jugadores[0].sinCosto) algunoSinCosto = true;
    peor = Math.min(peor, imp.net);
  });
  check('en los 17 equipos el net de la baja del más usado es ≤ 0', todos);
  check('el goleador de bajo PPP queda «sin costo», no mejora (EQUIPO 3)', algunoSinCosto);
  check('hay equipos donde la baja cuesta más de 2 por 100', peor < -2);
}

titulo('4 · Los minutos y las jugadas se reparten');
{
  const S = idxSintetico();
  const imp = F.impactoBajas(S, 'AZUL', [{ nombre: 'ESTRELLA' }]);
  check('impacto con una estrella de 1,20 PPP', imp.ok && imp.ortg < -3);
  const extra = imp.reemplazo.reduce((s, x) => s + x.minExtra, 0);
  check('los tres que más absorben se llevan una parte de sus 34 minutos', extra > 10 && extra <= 34 + 1e-6);
  check('absorbe más el banco que el titular de 30', imp.reemplazo[0].nombre !== 'B');
  const reparto = F.repartirUso([{ nombre: 'x', min: 40, usg: 50 }, { nombre: 'y', min: 40, usg: 50 }], 70);
  check('repartirUso: los usos suman las posesiones', cerca(reparto.jugadores.reduce((s, j) => s + j.plays, 0), 70, 1e-6));
}

titulo('5 · Se escala por los partidos que jugó');
{
  const lleno = F.impactoBajas(idxSintetico(), 'AZUL', [{ nombre: 'ESTRELLA' }]);
  const mitad = F.impactoBajas(idxSintetico({ pjEstrella: 10 }), 'AZUL', [{ nombre: 'ESTRELLA' }]);
  check('jugó 20 de 20: escala 1', cerca(lleno.jugadores[0].escala, 1));
  check('jugó 10 de 20: escala 0,5', cerca(mitad.jugadores[0].escala, 0.5));
  check('su ausencia pesa menos si ya faltó la mitad', Math.abs(mitad.net) < Math.abs(lleno.net));
}

titulo('6 · Dos bajas no se suman');
{
  const S = idxSintetico();
  const a = F.impactoBajas(S, 'AZUL', [{ nombre: 'ESTRELLA' }]);
  const b = F.impactoBajas(S, 'AZUL', [{ nombre: 'B' }]);
  const ab = F.impactoBajas(S, 'AZUL', [{ nombre: 'ESTRELLA' }, { nombre: 'B' }]);
  check('las dos juntas cuestan más que una', ab.net < a.net);
  check('pero no es la suma exacta (los reemplazos se pisan)', !cerca(ab.net, a.net + b.net, 1e-6));
  check('cada una conserva su propio número', ab.jugadores.length === 2);
}

titulo('7 · La calibración escala y el On/Off no entra');
{
  const S = idxSintetico();
  const L = [{ nombre: 'ESTRELLA' }], dos = [{ nombre: 'ESTRELLA' }, { nombre: 'B' }];
  const cal = F.BAJAS.CALIBRACION;
  const con = F.impactoBajas(S, 'AZUL', L), conDos = F.impactoBajas(S, 'AZUL', dos);
  F.BAJAS.CALIBRACION = 1;
  const sin = F.impactoBajas(S, 'AZUL', L), sinDos = F.impactoBajas(S, 'AZUL', dos);
  F.BAJAS.CALIBRACION = cal;
  check('la calibración es 1,5', cal === 1.5);
  check('escala el ataque y la defensa de una baja', sin.net < 0 && cerca(con.ortg, sin.ortg * 1.5) && cerca(con.drtg, sin.drtg * 1.5));
  check('y una sola vez en varias juntas', cerca(conDos.ortg, sinDos.ortg * 1.5) && cerca(conDos.drtg, sinDos.drtg * 1.5));
  [20, -20, 3, 0].forEach((dif) => {
    const oo = F.impactoBajas(S, 'AZUL', [{ nombre: 'ESTRELLA', onOff: { dif: dif, minOn: 600, minOff: 400 } }]);
    check('un On/Off de ' + dif + ' no cambia el número', oo.ortg === con.ortg && oo.drtg === con.drtg && oo.jugadores[0].net === con.jugadores[0].net);
  });
}

titulo('8 · Lo que no se puede calcular se dice');
{
  const S = idxSintetico();
  const r = F.impactoBajas(S, 'AZUL', [{ nombre: 'NADIE' }]);
  check('un jugador sin minutos queda en omitidas', !r.ok && r.omitidas.length === 1);
  check('equipo inexistente: sin impacto', !F.impactoBajas(S, 'ROJO', [{ nombre: 'X' }]).ok);
  check('acentos y mayúsculas no importan', F.impactoBajas(S, 'AZUL', [{ nombre: 'estrella' }]).ok);
}

titulo('9 · La pantalla · el badge y las bajas del buzón');
{
  const src = fs.readFileSync('./js/sgadd-4factores.js', 'utf8');
  const estados = { 'ESTRELLA': { id: 'SUSPENSO', emoji: '🟡', label: 'Suspenso / Lesión' } };
  const ctx = { SGADD: global.SGADD, console, module: undefined,
    escapeHtml: (s) => String(s), escapeAttr: (s) => String(s),
    SGADD_BUZON: { estadoDe: (n) => estados[n] || { id: 'ACTIVO' } }, SGADD_PBP: undefined };
  vm.createContext(ctx);
  vm.runInContext(src + '\n;this.SIM = SIMULADOR; this.bajasDe = simuladorBajasDe; this.badge = simuladorBadgeBajas; this.F4 = SGADD_4F;', ctx);
  const S = idxSintetico();
  const lista = ctx.bajasDe(S, 'AZUL');
  check('el buzón marca la baja del SUSPENSO', lista.length === 1 && lista[0].nombre === 'ESTRELLA' && /Suspenso/.test(lista[0].motivo));
  estados.B = { id: 'ALTA', emoji: '🔵', label: 'Alta' };
  check('un ALTA no es baja', ctx.bajasDe(S, 'AZUL').length === 1);
  const r = { local: 'AZUL', visitante: 'OTRO', bajas: { aplicadas: true, local: Object.assign(ctx.F4.impactoBajas(S, 'AZUL', lista), { margen: -2 }), visitante: null, margenSinBajas: 3, margenConBajas: 1 } };
  r.bajas.local.jugadores = r.bajas.local.jugadores.map(j => Object.assign({}, j, { margen: -2.34 }));
  const html = ctx.badge(r, { local: lista, visitante: [] });
  check('el badge dice «Ajustado por baja de ESTRELLA»', /⚠️ Ajustado por baja de <b>ESTRELLA<\/b>/.test(html));
  check('con el margen en puntos', /−2,3 pts<\/span> en margen/.test(html));
  check('y el motivo del buzón', /Suspenso/.test(html));
  check('y a quién van sus minutos', /Sus minutos van a/.test(html));
  check('con el control para apagarlas', /simuladorAlternarBajas/.test(html));
  ctx.SIM.aplicarBajas = false;
  const apagado = ctx.badge(Object.assign({}, r, { bajas: Object.assign({}, r.bajas, { aplicadas: false }) }), { local: lista, visitante: [] });
  check('apagadas: dice que el buzón las marca y no ajusta', /Sin ajuste/.test(apagado) && !/Ajustado por baja/.test(apagado));
  check('sin bajas no hay badge', ctx.badge(r, { local: [], visitante: [] }) === '');
  check('ni el Simulador ni el Scouting piden el On/Off: no cambia el número', !/simuladorPedirOnOff\([^)]*(eqL|eqV)/.test(src) && !/simuladorPedirOnOff|onOff/.test(fs.readFileSync('./js/sgadd-scouting.js', 'utf8')));
}

titulo('Agregar una baja nunca mejora al equipo (todos los pares y tríos de la demo)');
{
  const net = (clave, l) => {
    const r = F.impactoBajas(IDX, clave, l.map(j => ({ nombre: j.nombre })));
    return r.ok ? r : null;
  };
  /* On/Off de signo mezclado y fijo: ya no entra, así que no puede mover nada. */
  const conOnOff = (j) => ({ nombre: j.nombre, onOff: { dif: (j.nombre.length % 3 - 1) * 9, minOn: 400, minOff: 300 } });
  let pares = 0, malPares = 0, trios = 0, malTrios = 0, noCierra = 0, malP = 0, probs = 0, movidos = 0;
  EQ.forEach((e, iE) => {
    const pl = F.plantelDe(IDX, e.clave);
    const solo = pl.map(j => net(e.clave, [j]));
    const rival = EQ.find(x => x.clave !== e.clave);
    const p = (l) => F.simularEnfrentamiento(IDX, e.clave, rival.clave, { bajasLocal: l.map(j => ({ nombre: j.nombre })) }).bajas.margenConBajas;
    const margenSolo = iE < 6 ? pl.map(j => p([j])) : null;
    for (let a = 0; a < pl.length; a++) for (let b = a + 1; b < pl.length; b++) {
      const r = net(e.clave, [pl[a], pl[b]]);
      pares++;
      if (!r || r.net > Math.min(solo[a].net, solo[b].net, 0) + 1e-9) malPares++;
      if (F.impactoBajas(IDX, e.clave, [conOnOff(pl[a]), conOnOff(pl[b])]).net !== r.net) movidos++;
      /* Con un solo ausente con costo, el total es el suyo: el desglose cierra. */
      const caro = r.jugadores.filter(x => !x.sinCosto);
      if (caro.length === 1 && !cerca(r.net, caro[0].net, 1e-9)) noCierra++;
      if (!caro.length && r.net !== 0) noCierra++;
      if (margenSolo) { probs++; if (p([pl[a], pl[b]]) > Math.min(margenSolo[a], margenSolo[b]) + 1e-9) malP++; }
      for (let c = b + 1; c < pl.length; c += 4) {
        const t = net(e.clave, [pl[a], pl[b], pl[c]]);
        trios++;
        if (!t || [[a, b], [a, c], [b, c]].some(([x, y]) => t.net > net(e.clave, [pl[x], pl[y]]).net + 1e-9)) malTrios++;
      }
    }
  });
  check('ningún par mejora respecto de cada una de sus bajas: ' + pares, pares > 500 && malPares === 0);
  check('ningún trío mejora respecto de sus pares: ' + trios, trios > 500 && malTrios === 0);
  check('el margen del cruce tampoco mejora: ' + probs, probs > 200 && malP === 0);
  check('con un solo ausente con costo, el total es el suyo', noCierra === 0);
  check('en ningún par de la demo el On/Off mueve el número', movidos === 0);
  /* Los minutos son de todos los ausentes, también de los «sin costo». */
  const e = EQ.find(x => F.plantelDe(IDX, x.clave).some(j => F.impactoBajas(IDX, x.clave, [{ nombre: j.nombre }]).jugadores[0].sinCosto));
  const pl = F.plantelDe(IDX, e.clave);
  const neutro = pl.find(j => F.impactoBajas(IDX, e.clave, [{ nombre: j.nombre }]).jugadores[0].sinCosto);
  const caro = pl.find(j => !F.impactoBajas(IDX, e.clave, [{ nombre: j.nombre }]).jugadores[0].sinCosto);
  const r = F.impactoBajas(IDX, e.clave, [{ nombre: neutro.nombre }, { nombre: caro.nombre }]);
  check('el ausente sin costo no figura absorbiendo minutos', !r.reparto.some(x => x.nombre === neutro.nombre || x.nombre === caro.nombre));
}

console.log('\n' + (mal ? '✗ HAY FALLAS' : '✓ Todo en verde') + ` · ${ok} OK · ${mal} FALLARON`);
if (mal) process.exit(1);
