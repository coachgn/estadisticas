/* =====================================================================
   test-conquien.js · «Con quién se ganó y con quién se perdió»
   (punto 197, js/sgadd-conquien.js)
   Fixtures INVENTADAS: ningún nombre ni número sale de un partido real.
   ===================================================================== */
const fs = require('fs');
const C = require('./js/sgadd-conquien.js');
const P = require('./js/sgadd-pbp.js');

let ok = 0, mal = 0;
function check(nombre, cond, extra) {
  if (cond) { ok++; console.log('  ✔ ' + nombre); }
  else { mal++; console.log('  ✘ ' + nombre + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}

const NOMBRES = { 1: ['ALFA, ANA', 4], 2: ['BRAVO, BETO', 5], 3: ["D'CHARLIE, CARLOS", 6], 4: ['DELTA, DARIO', 7],
  5: ['ECO, EMILIO', 8], 6: ['FOXTROT, FEDE', 9], 7: ['GOLF, GASTON', 10], 8: ['<b>HOTEL</b>, HUGO', 11], 9: ['RIVAL, UNO', 1] };
const IDS = Object.keys(NOMBRES);
const k = (id) => IDS.indexOf(String(id));

/**
 * Un partido armado por bloques [desde, hasta, cinco, pf, pc, posF, posC].
 * La línea se arma repartiendo cada bloque en dobles, un triple y libres.
 */
function partido(bloques, extra) {
  const linea = [[0, 0, 0]];
  let a = 0, b = 0;
  const tramos = [];
  /* Ningún tramo cruza un período: el bloque que cruza se parte, con los puntos en el primer pedazo. */
  const bordes = [600, 1200, 1800, 2400, 2700];
  const partidos = [];
  bloques.forEach(([desde, hasta, cinco, pf, pc, posF, posC]) => {
    const cortes = [desde].concat(bordes.filter(t => t > desde && t < hasta), [hasta]);
    cortes.slice(1).forEach((h, i) => {
      const d = cortes[i], parte = (h - d) / (hasta - desde);
      partidos.push([d, h, cinco, i ? 0 : pf, i ? 0 : pc, posF * parte, posC * parte]);
    });
  });
  partidos.forEach(([desde, hasta, cinco, pf, pc, posF, posC]) => {
    const periodo = desde < 2400 ? Math.floor(desde / 600) + 1 : 5 + Math.floor((desde - 2400) / 300);
    const x = [desde, hasta, cinco.map(k), [8, 8, 8, 8, 8], a - b, 0, periodo, pf, pc, posF, posC];
    const saltos = (n) => { const l = []; let r = n; if (r >= 3) { l.push(3); r -= 3; } while (r >= 2) { l.push(2); r -= 2; } if (r) l.push(1); return l; };
    let t = desde;
    const paso = (hasta - desde) / 60;
    saltos(pf).forEach((s) => { t += paso; a += s; linea.push([Math.min(hasta, t), a, b]); });
    saltos(pc).forEach((s) => { t += paso; b += s; linea.push([Math.min(hasta, t), a, b]); });
    x[5] = a - b;
    tramos.push(x);
  });
  return Object.assign({ id: 'p1', fecha: '2026-01-10', rival: 'VISITA', condicion: 'LOCAL', final: [a, b], linea: linea,
    ids: IDS, nombres: NOMBRES, quintetos: {}, tramos: tramos }, extra || {});
}

const A = [1, 2, 3, 4, 5], B = [1, 2, 6, 7, 8], D = [3, 4, 5, 6, 7];
/* 40 minutos: 1 y 2 juntos en A y B. */
const base = () => partido([
  [0, 420, A, 20, 10, 12, 12],
  [420, 600, D, 4, 8, 6, 6],
  [600, 900, A, 12, 6, 8, 8],       // toca el corte de cuarto con el tramo anterior
  [900, 1200, D, 6, 14, 9, 9],
  [1200, 1500, B, 10, 7, 8, 8],
  [1500, 1800, D, 8, 16, 9, 9],
  [1800, 2400, D, 14, 20, 18, 18],
]);

console.log('\nEL MOTOR · la suma');
const pp = base();
check('la cancha está completa', C.completo(pp) === true);
const r = C.resumen(pp, ['1', '2']);
check('con + resto = el partido exacto en puntos', r.con.pf + r.resto.pf === pp.final[0] && r.con.pc + r.resto.pc === pp.final[1], [r.con.pf, r.resto.pf, pp.final]);
check('y en segundos y posesiones', r.con.seg + r.resto.seg === 2400 && Math.abs(r.con.posF + r.resto.posF - 70) < 1e-9 && Math.abs(r.con.posC + r.resto.posC - 70) < 1e-9);
check('juntos: 42-23 en 17 minutos', r.con.pf === 42 && r.con.pc === 23 && r.con.seg === 1020 && r.con.dif === 19, r.con);
const tot = C.resumen(pp, []);
['triplesF', 'doblesF', 'triplesC', 'doblesC'].forEach((c) => check(c + ': con + resto = todo el partido', r.con[c] + r.resto[c] === tot.resto[c] && tot.resto[c] > 0, [r.con[c], r.resto[c], tot.resto[c]]));
check('los triples salen de los saltos de 3 de la línea', r.con.triplesF === 3 && r.con.triplesC === 3, [r.con.triplesF, r.con.triplesC]);
const cierra = (e) => 3 * e.triplesF + 2 * e.doblesF + e.libresF === e.pf && 3 * e.triplesC + 2 * e.doblesC + e.libresC === e.pc;
check('3·T + 2·D + libres = puntos, con ellos y en el resto', cierra(r.con) && cierra(r.resto));
check('ORTG y DRTG cada 100 posesiones', Math.abs(r.con.ortg - 150) < 0.01 && Math.abs(r.con.drtg - 100 * 23 / 28) < 0.01);

console.log('\nLAS FRANJAS');
check('los ratos seguidos se fusionan y se cortan en cada período', r.franjas.length === 3 && r.franjas.map(f => f.desde + '-' + f.hasta).join() === '0-420,600-900,1200-1500', r.franjas);
const pc = partido([[0, 300, A, 4, 2, 5, 5], [300, 600, B, 6, 0, 5, 5], [600, 900, A, 2, 5, 5, 5], [900, 2400, D, 20, 20, 30, 30]]);
const fr = C.resumen(pc, ['1', '2']).franjas;
check('contiguos a través del cuarto: dos franjas, no una', fr.length === 2 && fr[0].desde === 0 && fr[0].hasta === 600 && fr[0].dif === 8 && fr[1].dif === -3, fr);

console.log('\nLOS PUNTOS SALEN DE [7] Y [8]');
const libres = base(); libres.tramos.forEach((x) => { x[4] = 99; x[5] = -99; });
check('aunque las columnas de diferencia no cierren', C.resumen(libres, ['1', '2']).con.dif === 19 && C.completo(libres));

console.log('\nTIROS EN EL SEGUNDO DE UN CAMBIO');
/* En el 600 entra el quinteto D: el libre es del que sale y el triple y el doble, del que entra. */
const cambio = {
  id: 'c1', final: [8, 3], ids: IDS, nombres: NOMBRES, quintetos: {},
  linea: [[0, 0, 0], [300, 2, 0], [600, 3, 0], [600, 6, 0], [600, 6, 3], [900, 8, 3]],
  tramos: [[0, 600, A.map(k), [], 0, 0, 1, 3, 0, 12, 12], [600, 1200, D.map(k), [], 0, 0, 2, 5, 3, 12, 12],
    [1200, 1800, D.map(k), [], 0, 0, 3, 0, 0, 12, 12], [1800, 2400, D.map(k), [], 0, 0, 4, 0, 0, 12, 12]],
};
const rc = C.resumen(cambio, ['1']);
check('la canasta va al quinteto que dicen los puntos, no al del reloj', rc.con.triplesF === 0 && rc.con.doblesF === 1 && rc.con.libresF === 1
  && rc.resto.triplesF === 1 && rc.resto.doblesF === 1 && rc.resto.triplesC === 1, [rc.con, rc.resto]);
check('e invariante en los dos', cierra(rc.con) && cierra(rc.resto));
const noReparte = Object.assign({}, cambio, { linea: [[0, 0, 0], [300, 2, 0], [600, 5, 0], [600, 5, 3], [900, 8, 3]] });
const rn = C.resumen(noReparte, ['1']);
check('si la línea no cierra tramo a tramo, ese lado queda sin tiros', rn.con.triplesF === null && rn.resto.doblesF === null && rn.resto.triplesC === 1 && rn.con.pf === 3, [rn.con, rn.resto]);
const hn = C.html({ equipo: 'X', jugadores: {}, partidosPbp: [noReparte] }, noReparte, { equipo: 'SIN TIROS' });
check('y en la card sale «—», no un número', /Metimos: — triples · — dobles/.test(hn) && /Nos metieron: \d+ triples?/.test(hn), hn.match(/Metimos[^<]*/g));

console.log('\nLAS PAREJAS');
const p = C.parejas(pp);
check('mejor: la de mayor parcial con 8 minutos y 10 posesiones', !!p && p.mejor.ids.join() === '1,2' && p.mejor.dif === 19 && p.mejor.seg === 1020, p && p.mejor);
check('peor: la de menor parcial', !!p && p.peor.dif < 0 && p.peor.dif <= p.mejor.dif, p && p.peor);
/* Tres grupos empatados en +5: gana el que más minutos tiene (3+4+5). */
const emp = partido([[0, 600, A, 10, 5, 12, 12], [600, 1500, D, 5, 10, 12, 12], [1500, 2400, D, 10, 5, 12, 12]]);
const pe = C.parejas(emp);
check('empate de parcial: la de más minutos', pe.mejor.dif === 5 && pe.mejor.seg === 2400, pe.mejor);
const corto = C.parejas(partido([[0, 470, A, 30, 0, 12, 12], [470, 2400, D, 20, 30, 40, 40]]));
check('con menos de 8 minutos no entra, por grande que sea el parcial', corto.mejor.seg >= 480 && corto.mejor.ids.indexOf('1') === -1, corto.mejor);
check('sin posesiones por lado no hay parejas destacadas', C.parejas(partido([[0, 2400, A, 80, 70, 5, 5]])) === null);

console.log('\nLA LECTURA · todas las ramas');
const lado = (seg, pf, pc, posF, posC) => ({ seg, pf, pc, dif: pf - pc, posF, posC, ortg: posF ? 100 * pf / posF : null, drtg: posC ? 100 * pc / posC : null });
const caso = (con, resto, noms) => C.lectura({ con, resto }, noms || ['Alfa', 'Bravo'], 'LOCAL FC');
const resto = lado(1560, 30, 36, 30, 30);   // 100 y 120
const l1 = caso(lado(840, 45, 20, 30, 30), resto);
check('parcial de los dos lados', l1.indexOf('Con Alfa + Bravo juntos, LOCAL FC ganó por 25 en 14 minutos. En los otros 26, perdió por 6.') === 0, l1);
check('los dos lados', /La diferencia estuvo en los dos lados: hizo 150 puntos cada 100 posesiones, contra 100 en el resto, y recibió 67, contra 120\.$/.test(l1), l1);
check('solo la defensa', /La diferencia estuvo en la defensa: recibió 67 puntos cada 100 posesiones, contra 120 en el resto\.$/.test(caso(lado(840, 31, 20, 30, 30), resto)));
check('solo el ataque', /La diferencia estuvo en el ataque: hizo 150 puntos cada 100 posesiones, contra 100 en el resto\.$/.test(caso(lado(840, 45, 36, 30, 30), resto)));
check('parecido', /El ataque y la defensa rindieron parecido con y sin ellos\.$/.test(caso(lado(840, 31, 35, 30, 30), resto)));
check('parecido, un jugador: sin género', /parecido con o sin su presencia\.$/.test(caso(lado(840, 31, 35, 30, 30), resto, ['Alfa'])));
check('ningún lado solo: mejor', /Ningún lado solo lo explica: sumando ataque y defensa, el equipo rindió 23 puntos cada 100 posesiones mejor que en el resto\.$/.test(caso(lado(840, 34, 33, 30, 30), resto)), caso(lado(840, 34, 33, 30, 30), resto));
check('ningún lado solo: peor', /rindió 23 puntos cada 100 posesiones peor que en el resto\.$/.test(caso(lado(840, 32, 33, 30, 30), lado(1560, 36, 30, 30, 30))));
const op = caso(lado(840, 45, 48, 30, 30), resto);
check('sentidos opuestos: defensa peor, ataque mejor', /Con ellos la defensa fue peor \(recibió 160 cada 100 posesiones, contra 120\) y el ataque, mejor \(hizo 150, contra 100\)\.$/.test(op), op);
const op2 = caso(lado(840, 20, 18, 30, 30), resto, ['Alfa']);
check('y su espejo, en singular', /Con su presencia el ataque fue peor \(hizo 67 cada 100 posesiones, contra 100\) y la defensa, mejor \(recibió 60, contra 120\)\.$/.test(op2), op2);
const cien = lado(1560, 100, 120, 100, 100);
check('justo 15 señala el lado', /estuvo en el ataque/.test(caso(lado(840, 115, 120, 100, 100), cien)));
check('8 en contra ya son sentidos opuestos', /fue peor/.test(caso(lado(840, 115, 128, 100, 100), cien)));
check('7 en contra, no', /estuvo en el ataque/.test(caso(lado(840, 115, 127, 100, 100), lado(840, 100, 120, 100, 100))));
check('opuestos entre 8 y 15: no dice «parecido»', /Un lado mejoró y el otro empeoró, pero poco/.test(caso(lado(840, 114, 129, 100, 100), cien)));
check('opuestos por menos de 8 sí es parecido', /rindieron parecido/.test(caso(lado(840, 107, 127, 100, 100), cien)));
const ritmo = caso(lado(840, 30, 28, 30, 40), lado(1560, 30, 20, 30, 20));
check('si el lado señalado va contra el parcial por minuto, no se señala', /no coinciden: no alcanza/.test(ritmo) && !/estuvo en/.test(ritmo), ritmo);
check('sin «Lo marcó»', [l1, op, op2, ritmo].every(t => !/Lo marc/.test(t)));
const poco = 'Son pocos minutos: alcanza para ver qué pasó, no por qué.';
const pocoResto = 'El resto del partido son pocos minutos: no alcanza para comparar.';
check('menos de 5 min juntos', caso(lado(240, 20, 2, 12, 12), resto).indexOf(poco) !== -1);
check('menos de 10 posesiones juntos', caso(lado(840, 20, 2, 9, 30), resto).indexOf(poco) !== -1);
check('menos de 5 min de resto', caso(lado(2200, 60, 50, 60, 60), lado(200, 2, 9, 12, 12)).indexOf(pocoResto) !== -1);
check('menos de 10 posesiones en el resto', caso(lado(840, 20, 2, 30, 30), lado(1560, 2, 9, 30, 9)).indexOf(pocoResto) !== -1);
const todo = caso(lado(2400, 70, 60, 70, 70), lado(0, 0, 0, 0, 0), ['Alfa']);
check('jugó los 40: no hay resto', todo === 'Con Alfa en cancha, LOCAL FC ganó por 10 en 40 minutos. Estuvo en cancha todo el partido: no hay resto con qué comparar.', todo);
check('plural: «Estuvieron»', /Estuvieron en cancha todo el partido/.test(caso(lado(2400, 70, 60, 70, 70), lado(0, 0, 0, 0, 0))));
check('nunca coincidieron', caso(lado(0, 0, 0, 0, 0), resto) === 'Alfa + Bravo no coincidieron en la cancha.');
check('empate y un minuto', /empató en 1 minuto\. En los otros 39, /.test(caso(lado(60, 2, 2, 2, 2), lado(2340, 50, 50, 60, 60))));

console.log('\n40 MINUTOS, PAQUETE VIEJO, SIN TRAMOS Y SUPLEMENTARIO');
const siempre = partido([[0, 600, A, 10, 8, 12, 12], [600, 2400, B, 30, 28, 40, 40]]);
const rs = C.resumen(siempre, ['1']);
check('quien jugó todo no tiene resto', rs.resto.seg === 0 && rs.con.seg === 2400 && /no hay resto/.test(C.lectura(rs, ['Alfa'], 'X')));
const viejo = base(); viejo.tramos = viejo.tramos.map(x => x.slice(0, 7));
const paq = { esquema: 'analitica-pbp-web@3', equipo: 'LOCAL FC', jugadores: {}, partidosPbp: [pp] };
check('paquete sin las columnas 7-10: no hay card', C.completo(viejo) === false && C.html(paq, viejo, {}) === null);
check('sin tramos no hay card', C.html(paq, Object.assign({}, pp, { tramos: undefined }), {}) === null && C.html(paq, null, {}) === null);
check('un partido parcial (pierde un cambio) no tiene card', C.html(paq, Object.assign({}, pp, { quintetos: null }), {}) === null);
const hueco = base(); hueco.tramos.splice(2, 1);
check('con un hueco en la cancha, tampoco', C.completo(hueco) === false);
/* El hueco no tiene puntos: los totales cierran igual y solo lo ve la continuidad. */
const mudo = partido([[0, 600, A, 20, 18, 12, 12], [600, 700, D, 0, 0, 2, 2], [700, 2400, B, 30, 30, 40, 40]]);
check('mudo: completo antes de sacar el tramo', C.completo(mudo) === true);
mudo.tramos = mudo.tramos.filter(x => !(x[0] === 600 && x[1] === 700));
check('un hueco SIN puntos tampoco pasa', C.completo(mudo) === false);
const menos = partido([[0, 600, A, 20, 18, 12, 12], [600, 2300, B, 30, 30, 40, 40]]);
check('un partido de menos de 40 minutos no tiene card', C.completo(menos) === false && C.html(paq, menos, {}) === null);
const cuatro = base(); cuatro.tramos[0][2] = cuatro.tramos[0][2].slice(1);
check('con cuatro en un tramo, tampoco', C.completo(cuatro) === false);
const noCierra = base(); noCierra.final = [noCierra.final[0] + 1, noCierra.final[1]];
check('si los puntos no cierran con el final, tampoco', C.completo(noCierra) === false);
check('la sección se quita: el aviso es el de «sin datos»', /data-pbp-vacio/.test(P.conQuienPartido(paq, null, 'X')));
const supl = partido([[0, 600, A, 14, 10, 12, 12], [600, 2400, D, 40, 44, 50, 50], [2400, 2700, A, 9, 4, 8, 8]]);
supl.tramos[2][6] = 5;
const rsu = C.resumen(supl, ['1', '2']);
const hsu = C.html(Object.assign({}, paq, { partidosPbp: [supl] }), supl, { equipo: 'LOCAL SUPL' });
check('suplementario: 45 minutos, su franja y «S1» en el eje', C.completo(supl) && rsu.con.seg === 900 && rsu.franjas[1].periodo === 5 && />S1</.test(hsu) && /S1 5:00–0:00/.test(hsu), rsu.franjas);
check('la escala del eje es la de la pista (% del total)', /class="cq-franja[^"]*" style="left:88\.89%;width:11\.11%/.test(hsu) && /<span style="left:88\.89%;width:11\.11%">S1</.test(hsu), hsu.match(/cq-eje[\s\S]{0,400}/));

console.log('\nLA VISTA');
const h = C.html(paq, pp, { equipo: 'LOCAL FC' });
check('título y `?` de SGADD_FORMA', h.indexOf(C.TITULO) !== -1 && /class="card-ayuda" data-no-print data-forma-pop=/.test(h));
const pop = JSON.parse(h.match(/data-forma-pop="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
const textos = ['Dice qué lado marcó la diferencia y con qué tiros anotó el rival. No dice si fue por una ayuda, una rotación o un tiro abierto errado: eso se ve en el video.',
  'Es un partido. Sirve para saber qué revisar y volver a probar, no para concluir que esa pareja siempre defiende así.',
  'Con pocos minutos, la card muestra el parcial y avisa que no alcanza para decir el porqué.'];
textos.forEach((t, i) => check('el `?` lleva el texto ' + (i + 1), pop.some(x => x.d === t)));
check('y no se repiten como párrafos en la card', textos.every(t => h.replace(/data-forma-pop="[^"]*"/, '').indexOf(t.slice(0, 40)) === -1));
check('botones «Mejor parcial» y «Peor parcial»', /cq-par-k">Mejor parcial</.test(h) && /cq-par-k">Peor parcial</.test(h) && !/se ganó<|menos (perdió|sumó)|se perdió<\/span>/.test(h));
/* Solo 1+2 juntan 8 minutos con 10 posesiones: en el resto no se cuentan. */
const unaSola = partido([[0, 250, A, 10, 5, 6, 6], [250, 500, B, 8, 6, 6, 6], [500, 2400, D, 30, 30, 0, 0]]);
const pu = C.parejas(unaSola);
check('con una sola pareja posible, un solo botón', !!pu && pu.mejor.ids.join() === '1,2' && pu.peor.ids.join() === '1,2'
  && (C.html(paq, unaSola, { equipo: 'UNA' }).match(/data-cq-par=/g) || []).length === 1, pu);
const barras = (x) => (x.match(/style="width:[\d.]+%"><\/i>/g) || []).map(t => parseFloat(t.slice(13)));
const anchos = barras(h);
const rm = C.resumen(pp, p.mejor.ids), crudos = [rm.con.ortg, rm.con.drtg, rm.resto.ortg, rm.resto.drtg];
check('las barras de los dos paneles usan la misma escala', anchos.length === 4 && anchos.every((w, i) => Math.abs(w - 100 * crudos[i] / Math.max(...crudos)) < 0.11), [anchos, crudos]);
check('cada panel tiene cabeza y cuerpo, en filas compartidas', (h.match(/data-cq-panel="\w+">\s*<div>/g) || []).length === 2
  && /\.cq-panel \{ display: grid; grid-row: span 2; grid-template-rows: subgrid/.test(fs.readFileSync('index.html', 'utf8')));
check('abre con la mejor pareja elegida', /data-cq-par="mejor" aria-pressed="true"/.test(h) && /data-cq-par="peor" aria-pressed="false"/.test(h));
check('los chips llevan aria-pressed y van por minutos', (h.match(/data-cq-jug="\d+" aria-pressed="(true|false)"/g) || []).length === 8);
check('la lectura es aria-live', /data-cq-lectura="1" aria-live="polite">Con /.test(h));
check('dos paneles y la línea', /data-cq-panel="con"/.test(h) && /data-cq-panel="resto"/.test(h) && /data-cq-linea/.test(h));
check('chips, botones y `?` no van al PDF', /data-cq-controles="1" data-no-print/.test(h) && !/data-conquien="1"[^>]*data-no-print/.test(h));
check('nombres escapados (apóstrofe y etiquetas)', /D&#39;Charlie/.test(h) && !/<b>[Hh]otel/.test(h) && /&lt;b&gt;/i.test(h));
check('sin «Dif.», sin titularidad, sin NaN', !/Dif\.|titular|suplente|NaN|undefined/i.test(h.replace(/data-forma-pop="[^"]*"/, '')));

console.log('\nLA SELECCIÓN');
let sel = [];
[1, 2, 3, 4, 5, 6].forEach((id) => { sel = C.aplicar(pp, sel, { tipo: 'jug', valor: String(id) }); });
check('tope de 5', sel.length === 5 && sel.indexOf('6') === -1);
check('tocar de nuevo lo saca', C.aplicar(pp, sel, { tipo: 'jug', valor: '1' }).length === 4);
check('limpiar', C.aplicar(pp, sel, { tipo: 'limpiar' }).length === 0);
check('el botón de la peor pone esa pareja', C.aplicar(pp, sel, { tipo: 'par', valor: 'peor' }).join() === p.peor.ids.join());

/* Con el tope lleno. */
function montarLleno() {
  const lleno = base(); lleno.id = 'p9';
  const mm = montar('LLENO', lleno);
  mm.tocar('data-cq-limpiar', '1');
  ['1', '2', '3', '4', '5'].forEach(id => mm.tocar('data-cq-jug', id));
  return mm.partes['[data-cq-controles]'].innerHTML;
}

/* Un DOM mínimo para `manejar`. */
function montar(equipo, partidoX) {
  const partes = {}, attrs = { 'data-cq-equipo': equipo, 'data-cq-partido': partidoX.id };
  const raiz = {
    getAttribute: (a) => attrs[a], removeAttribute: (a) => { delete attrs[a]; }, setAttribute: (a, v) => { attrs[a] = v; },
    querySelector: (s) => (partes[s] = partes[s] || { innerHTML: '', focus() { foco.push(s); } }),
  };
  const foco = [];
  const nodo = { contains: () => true, querySelector: () => raiz };
  const tocar = (a, v) => {
    const el = { getAttribute: (x) => (x === a ? v : null) };
    return C.manejar({ type: 'click', target: { closest: () => el } }, nodo, () => Object.assign({}, paq, { partidosPbp: [partidoX] }));
  };
  return { tocar, partes, attrs, foco };
}
const otro = Object.assign(base(), { id: 'p2' });
const m = montar('LOCAL FC', pp);
check('el toque se atiende y repinta adentro', m.tocar('data-cq-limpiar', '1') === true && m.partes['[data-cq-datos]'].innerHTML === '' && /Tocá a los jugadores/.test(m.partes['[data-cq-lectura]'].innerHTML));
check('sin elegidos, la card no sale en el PDF', m.attrs['data-no-print'] === '');
check('«Limpiar» sobrevive al repintado entero', C.seleccionDe('LOCAL FC', pp).length === 0);
m.tocar('data-cq-jug', '7');
check('y vuelve al PDF al elegir', C.seleccionDe('LOCAL FC', pp).join() === '7' && !('data-no-print' in m.attrs));
check('no se fuga a otro partido', C.seleccionDe('LOCAL FC', otro).join() === p.mejor.ids.join());
check('ni a otro equipo', C.seleccionDe('OTRO EQUIPO', pp).join() === p.mejor.ids.join());
const fx = montar('FOCO', pp);
fx.tocar('data-cq-jug', '7');
check('el foco vuelve al jugador tocado', fx.foco.join() === '[data-cq-jug="7"]', fx.foco);
fx.tocar('data-cq-par', 'peor');
check('o al botón de pareja', fx.foco[1] === '[data-cq-par="peor"]', fx.foco);
fx.tocar('data-cq-limpiar', '1');
check('y «Limpiar» (apagado) lo pasa al primer jugador', fx.foco[2] === '[data-cq-jug]', fx.foco);
fx.tocar('data-cq-jug', '999');
fx.tocar('data-cq-jug', '2');
check('un elegido que no está en el partido se descarta', C.seleccionDe('FOCO', pp).join() === '2', C.seleccionDe('FOCO', pp));
check('y no rompe el motor', C.resumen(pp, ['999']).con.seg === 0);
const hl = montarLleno();
check('con 5: los demás aria-disabled y atenuados, y el contador lo dice', (hl.match(/aria-disabled="true"/g) || []).length === 3
  && (hl.match(/uni-jug pl-poco/g) || []).length === 3 && /5 de 5 elegidos · soltá uno para cambiar/.test(hl), hl.match(/de 5 elegidos[^<]*/));
check('sin el tope, ninguno apagado', !/aria-disabled/.test(h));
check('un clic ajeno no se toma', C.manejar({ type: 'click', target: { closest: () => null } }, {}, () => paq) === false);

console.log('\nEL CABLEADO');
const eq = fs.readFileSync('js/sgadd-equipos.js', 'utf8');
const det = eq.slice(eq.indexOf('function equiposDetallePartido'));
/* Desde el punto 198 el orden lo pone la vista: Momentum (bloque 1), Con quién (3) y Rotaciones (su detalle). */
const vistaPP = fs.readFileSync('js/sgadd-postpartido.js', 'utf8').replace(/\r/g, '');
const armado = vistaPP.slice(vistaPP.indexOf('function vista(o)'));
const iM = armado.indexOf('s.momentum'), iC = armado.indexOf('s.conQuien'), iR = armado.indexOf('s.rotaciones');
check('la sección va después de Momentum y antes de Rotaciones', iM > 0 && iC > iM && iR > iC && /conQuien: conQuien, rotaciones: rotaciones/.test(det), [iM, iC, iR]);
check('solo con la capa de play-by-play', /const conQuien = conPbp \? `/.test(det) && /'partido-conquien', ctxPbp\)/.test(det));
check('espacioPartido reconoce el tipo', /data-pbp-tipo="partido-conquien"/.test(P.espacioPartido('X', {}, 'partido-conquien')));
const src = fs.readFileSync('js/sgadd-pbp.js', 'utf8');
check('el despacho y los handlers de activar', /tipo === 'partido-conquien' \? conQuienPartido/.test(src) && /C\.manejar\(ev, nodo, paqueteDe\)/.test(src));
const html = fs.readFileSync('index.html', 'utf8');
const i1 = html.indexOf('js/sgadd-unidades.js?v='), i2 = html.indexOf('js/sgadd-conquien.js?v='), i3 = html.indexOf('js/sgadd-pbp.js?v=');
check('index.html lo carga entre unidades y pbp', i1 > 0 && i2 > i1 && i3 > i2);
check('el PDF no parte la card', /#conQuienPartido \{ break-inside: avoid/.test(html));
check('el verde y el rojo del parcial sobreviven al papel', /body\.modo-partido-print #detallePartido \.cq-raiz \.uni-pos \{ color: #15803d !important/.test(html)
  && /body\.modo-partido-print #detallePartido \.cq-raiz \.uni-neg \{ color: #b91c1c !important/.test(html));

console.log('\n' + '═'.repeat(70));
console.log(`  ${ok} ok · ${mal} mal`);
process.exit(mal ? 1 : 0);
