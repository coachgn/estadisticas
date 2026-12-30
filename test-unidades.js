/* =====================================================================
   test-unidades.js · las unidades a elección de la card de Quintetos
   (punto 187, js/sgadd-unidades.js)

   Un paquete sintético de DOS partidos con las cuentas hechas a mano:
   cada número que se verifica sale de una suma que se puede rehacer con
   lápiz. Los nombres de equipo son reales (punto 1 de CLAUDE.md); los de
   jugador, descriptivos.
   ===================================================================== */
const fs = require('fs');
const U = require('./js/sgadd-unidades.js');
const P = require('./js/sgadd-pbp.js');

let ok = 0, mal = 0;
function check(nombre, cond, detalle) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); } else { mal++; console.log('  ✗ ' + nombre + (detalle !== undefined ? ' → ' + JSON.stringify(detalle) : '')); }
}
const cerca = (a, b, tol) => Math.abs(a - b) <= (tol || 0.05);

/* ids del paquete: 1-7 propios; r1-r5 rivales (índices 7-11 de `ids`). */
const RIV = [7, 8, 9, 10, 11];
const IDS = ['1', '2', '3', '4', '5', '6', '7', 'r1', 'r2', 'r3', 'r4', 'r5'];
function paquete(extra) {
  return Object.assign({
    esquema: 'motorstats-ingestion/analitica-pbp-web@3', equipo: 'NAUTICO ENSENADA', competencia: 'Prueba',
    partidos: { jugados: 2, validados: 2, conTiros: 2, parciales: [], excluidos: [] },
    jugadores: {
      1: { n: 'BASE, TITULAR', d: '4' }, 2: { n: 'ESCOLTA, TITULAR', d: '7' }, 3: { n: 'ALERO, TITULAR', d: '9' },
      4: { n: 'ALA, TITULAR', d: '11' }, 5: { n: 'PIVOT, TITULAR', d: '15' }, 6: { n: 'PIVOT, SUPLENTE', d: '20' }, 7: { n: 'BASE, SUPLENTE', d: '' },
    },
    umbrales: { 2: 60, 3: 40, 5: 15 },
    tiros: { detalle: { favor: {}, contra: {}, jugadores: [] } },
    quintetos: [], trios: [], duos: [],
    partidosPbp: [
      /* El más viejo, de visitante y perdido: el mismo quinteto los 40'. Sin
         ORTG por cuarto: las posesiones salen del ritmo (80 por 40' → 20 por cuarto). */
      { id: 'p2', fecha: '2026-09-20', rival: 'PLATENSE A', condicion: 'VISITANTE', final: [60, 70], ids: IDS,
        linea: [[0, 0, 0], [600, 15, 18], [1200, 30, 35], [1800, 45, 52], [2400, 60, 70]],
        juego: { 1: { ritmo: 80 }, 2: { ritmo: 80 }, 3: { ritmo: 80 }, 4: { ritmo: 80 } },
        tramos: [[0, 600, [0, 1, 2, 3, 4], RIV, 0, -3, 1], [600, 1200, [0, 1, 2, 3, 4], RIV, -3, -5, 2],
          [1200, 1800, [0, 1, 2, 3, 4], RIV, -5, -7, 3], [1800, 2400, [0, 1, 2, 3, 4], RIV, -7, -10, 4]] },
      /* El más nuevo, de local y ganado. Cuarto a cuarto: puntos / ORTG × 100. */
      { id: 'p1', fecha: '2026-10-01', rival: 'ATENAS A', condicion: 'LOCAL', final: [80, 70], ids: IDS,
        linea: [[0, 0, 0], [300, 10, 4], [600, 20, 10], [900, 24, 20], [1200, 40, 34], [1500, 50, 40], [1800, 60, 48], [2400, 80, 70]],
        juego: { 1: { ortg: 100, drtg: 50 }, 2: { ortg: 100, drtg: 100 }, 3: { ortg: 100, drtg: 70 }, 4: { ortg: 100, drtg: 110 } },
        tramos: [[0, 600, [0, 1, 2, 3, 4], RIV, 0, 10, 1], [600, 1200, [0, 1, 2, 3, 5], RIV, 10, 6, 2],
          [1200, 1800, [0, 1, 2, 3, 4], RIV, 6, 12, 3], [1800, 2400, [1, 2, 3, 5, 6], RIV, 12, 10, 4]] },
    ],
  }, extra || {});
}

console.log('\nLA MUESTRA');
const paq = paquete();
const todos = U.partidosConTramos(paq);
check('los partidos van del más nuevo al más viejo', todos.map(p => p.id).join() === 'p1,p2');
check('la ventana solo acepta Temporada · 4 · 6 · 10', U.filtro({ n: 3 }).n === 0 && U.filtro({ n: 4 }).n === 4);
check('de local queda el partido de local', U.partidosDelFiltro(paq, { cond: 'LOCAL' }).map(p => p.id).join() === 'p1');
check('perdidos, el perdido', U.partidosDelFiltro(paq, { res: 'P' }).map(p => p.id).join() === 'p2');
check('el rival se compara sin acentos ni mayúsculas', U.partidosDelFiltro(paq, { rival: 'atenas a' }).length === 1);
const rit = U.ritmoPorPeriodo(paq.partidosPbp[1]);
check('posesiones del cuarto = puntos / ORTG × 100 (1.º: 20 a favor, 20 en contra)', cerca(rit[1].f * 600, 20) && cerca(rit[1].c * 600, 20), rit[1]);
check('sin ORTG del cuarto, el ritmo (80 por 40\' → 20 por cuarto)', cerca(U.ritmoPorPeriodo(paq.partidosPbp[0])[2].f * 600, 20));
const mu = U.muestra(paq, {});
check('ocho tramos en la temporada', mu.tramos.length === 8, mu.tramos.length);
const t0 = mu.tramos.find(t => t.pp === 'p1' && t.desde === 0);
check('el tramo lleva sus puntos de la línea del marcador (20-10)', t0.pf === 20 && t0.pc === 10, t0);
check('la muestra se memoiza por paquete y recorte', U.muestra(paq, {}) === mu && U.muestra(paq, { n: 4 }) !== mu);

console.log('\nLAS UNIDADES');
const q5 = U.unidades(paq, mu, 5);
const titular = q5.find(u => u.ids.join() === '1,2,3,4,5');
check('tres quintetos distintos en la temporada', q5.length === 3 && q5.some(u => u.ids.join() === '2,3,4,6,7'), q5.map(u => u.ids.join()));
check('el titular: 60 minutos en 2 PJ', titular.min === 60 && titular.pj === 2, titular);
check('100 a favor y 94 en contra (20+20+60 · 10+14+70)', titular.pf === 100 && titular.pc === 94);
check('120 posesiones por lado', cerca(titular.posF, 120) && cerca(titular.posC, 120));
check('ORTG 83,3 · DRTG 78,3 · NetRtg +5,0', cerca(titular.ortg, 83.33) && cerca(titular.drtg, 78.33) && cerca(titular.net, 5));
check('sin el paquete, el titular es ESTIMADO', titular.exacta === false);
/* Conteo independiente: las combinaciones distintas de los tres quintetos. */
const distintas = (k) => { const s = new Set(); q5.forEach((u) => { const a = u.ids; const rec = (i, acc) => { if (acc.length === k) { s.add(acc.join()); return; } for (let j = i; j < a.length; j++) rec(j + 1, acc.concat([a[j]])); }; rec(0, []); }); return s.size; };
check('cada quinteto da diez tríos y diez dúos, sin repetir', U.unidades(paq, mu, 3).length === distintas(3) && U.unidades(paq, mu, 2).length === distintas(2) && distintas(3) === 22,
  [U.unidades(paq, mu, 3).length, U.unidades(paq, mu, 2).length]);

console.log('\nLOS NÚMEROS EXACTOS DEL MOTOR');
const conExacto = paquete({ quintetos: [{ ids: ['5', '4', '3', '2', '1'], min: 61, pj: 2, mm: 7, pf: 101, pc: 94, ortg: 90, drtg: 85, netPos: 5, efg: 50.5, efgC: 48.1, ok: true }] });
const muE = U.muestra(conExacto, {});
const ex = U.unidades(conExacto, muE, 5).find(u => u.ids.join() === '1,2,3,4,5');
check('en Temporada, la unidad del paquete va con sus números (sin importar el orden de los ids)', ex.exacta && ex.ortg === 90 && ex.efg === 50.5);
check('las posesiones exactas salen de puntos / rating', cerca(ex.posF, 101 * 100 / 90) && cerca(ex.posC, 94 * 100 / 85));
const exL = U.unidades(conExacto, U.muestra(conExacto, { cond: 'LOCAL' }), 5).find(u => u.ids.join() === '1,2,3,4,5');
check('con un recorte, la misma unidad vuelve a ser estimada (el paquete es de la temporada)', exL && !exL.exacta && !isFinite(exL.efg));
check('«Juntos» con la unidad exacta usa los números del motor', U.juntos(conExacto, muE, ['1', '2', '3', '4', '5']).exacta === true);

console.log('\nLOS TRAMOS CON SU PRODUCCIÓN (ingesta del 2026-12-05)');
/* El mismo paquete, con [7] pf · [8] pc · [9] posF · [10] posC en cada tramo.
   Las posesiones NO son las del ritmo del cuarto: así se nota cuál manda. */
const conProd = (() => {
  const q = paquete();
  q.partidosPbp.forEach(pp => pp.tramos.forEach((t, i) => { t.push(10 + i, 8 + i, 22 + i, 21); }));
  return q;
})();
const muP = U.muestra(conProd, {});
check('con la producción en el tramo, la muestra es exacta', muP.exactos === true && muP.tramos.every(t => t.exacta), muP.tramos[0]);
const tP = muP.tramos.find(t => t.pp === 'p1' && t.desde === 0);
check('los puntos y las posesiones son los del tramo, no los de la línea ni el ritmo', tP.pf === 10 && tP.pc === 8 && tP.posF === 22 && tP.posC === 21, tP);
const tiP = U.unidades(conProd, muP, 5).find(u => u.ids.join() === '1,2,3,4,5');
/* p2: los cuatro tramos (10..13 / 8..11 / 22..25); p1: tramos 0 y 2 (10+12 / 8+10 / 22+24). */
check('el titular suma los tramos: 68 a favor, 56 en contra, 140 posesiones de ataque', tiP.pf === 68 && tiP.pc === 56 && cerca(tiP.posF, 140) && cerca(tiP.posC, 126), tiP);
check('y es EXACTO aunque el paquete no lo traiga en su lista', tiP.exacta === true);
const muPL = U.muestra(conProd, { cond: 'LOCAL' });
const locP = U.unidades(conProd, muPL, 5).find(u => u.ids.join() === '1,2,3,4,5');
check('con un recorte (de local) sigue exacto: 22 a favor en 46 posesiones', locP.exacta && locP.pf === 22 && cerca(locP.posF, 46), locP);
check('«Juntos» también exacto con un recorte', U.juntos(conProd, muPL, ['1']).exacta === true);
const mezcla = paquete();
mezcla.partidosPbp[0].tramos.forEach(t => t.push(10, 8, 22, 21));
check('si un partido viene viejo (sin producción), la muestra entera vuelve a ser estimada', U.muestra(mezcla, {}).exactos === false);
const vP = U.html(conProd, { cond: 'LOCAL' }, {});
check('la nota dice que los números son exactos en cualquier muestra, y no hay ≈', /exactos en cualquier muestra/.test(vP.unidades) && !/uni-aprox/.test(vP.unidades));
check('con un paquete viejo, la nota sigue explicando la estimación', /posesiones son <b>estimadas<\/b>/.test(U.html(paq, { cond: 'LOCAL' }, {}).unidades));

console.log('\nJUNTOS EN CANCHA');
const j1 = U.juntos(paq, mu, ['1']);
check('el base titular: 70 minutos en cualquier quinteto', j1.min === 70 && j1.pj === 2, j1);
check('estuvo en 2 quintetos distintos', j1.unidades === 2);
const j67 = U.juntos(paq, mu, ['6', '7']);
check('los dos suplentes coinciden solo el 4.º del partido ganado (10\')', j67.min === 10 && j67.pj === 1 && j67.pf === 20 && j67.pc === 22, j67);
check('nunca juntos: el panel lo dice en vez de inventar', U.juntos(paq, mu, ['1', '7']).vacio === true);
check('sin elección no hay panel', U.juntos(paq, mu, []) === null);

console.log('\nEL MÍNIMO, EL MEJOR Y EL MÁS USADO');
check('pasa el mínimo con minutos y 10 posesiones por lado', U.pasa({ min: 6, posF: 12, posC: 11 }, 5) && !U.pasa({ min: 6, posF: 12, posC: 9 }, 5) && !U.pasa({ min: 4, posF: 12, posC: 12 }, 5));
check('al renglón final: menos de 1 minuto o sin posesión en un lado', U.residual({ min: 0.5, posF: 3, posC: 3 }) && U.residual({ min: 3, posF: 0, posC: 3 }) && !U.residual({ min: 3, posF: 1, posC: 1 }));
const d = U.destacadas(q5, 5, U.umbral(paq, mu, 5));
check('el umbral del motor se escala a los partidos de la ventana (15\' · 2 de 2)', U.umbral(paq, mu, 5) === 15 && U.umbral(paq, U.muestra(paq, { cond: 'LOCAL' }), 5) === 7.5);
check('el más usado es el de más minutos', d.masUsada.ids.join() === '1,2,3,4,5');
check('el mejor tiene que llegar al umbral: el quinteto de 10\' no puede ser «mejor»', d.mejor.ids.join() === '1,2,3,4,5' && !d.mejorSinMinimo);
const dChica = U.destacadas([{ ids: ['a'], min: 3, net: 40, posF: 6, posC: 6 }, { ids: ['b'], min: 2, net: -5, posF: 4, posC: 4 }], 5, 15);
check('si ninguno llega, el mejor con 1 minuto y la tarjeta lo avisa', dChica.mejor.ids[0] === 'a' && dChica.mejorSinMinimo);
const pl = U.plantel(mu);
check('el plantel va del que más jugó al que menos', pl[0].id === '2' && pl[0].min === 80 && pl[pl.length - 1].id === '7', pl.map(x => x.id + ':' + x.min));
const so = U.socios(paq, mu, ['1'], pl.map(x => x.id));
check('NetRtg del compañero: el base con cada uno, sin él mismo ni el que nunca coincidió', so['2'] !== undefined && so['1'] === undefined && so['7'] === undefined, so);

console.log('\nLAS ROTACIONES');
const r = U.rotaciones(paq, mu);
const base = r.jugadores.find(x => x.id === '1'), sup = r.jugadores.find(x => x.id === '7');
check('el base estuvo el minuto 1 en los dos partidos (100 %)', base.pres[0] === 1);
check('y el último cuarto, solo en uno (50 %)', base.pres[35] === 0.5);
check('el suplementario no estira el eje: 40 minutos', base.pres.length === 40);
check('el suplente: 10\' por partido jugado', cerca(sup.minProm, 10) && sup.pj === 1);
check('el +/- del minuto es el de su equipo mientras estuvo', base.mm[0] === 0 && r.jugadores.find(x => x.id === '2').mm[39] !== 0);

console.log('\nLA VISTA');
const v = U.html(paq, {}, { equipo: 'NAUTICO ENSENADA' });
check('sin tramos no hay vista: la card sigue con las tablas del paquete', U.html(paquete({ partidosPbp: [] }), {}) === null);
check('arranca con la barra de muestra: Temporada · Últimos 4 · 6 · 10', /data-uni-ventana="0"[^>]*aria-pressed="true"/.test(v.unidades) && /Últimos 10/.test(v.unidades));
check('las dos tarjetas: mejor y más usado', /data-uni-destacada="mejor"/.test(v.unidades) && /data-uni-destacada="usada"/.test(v.unidades));
check('el selector 5 · tríos · dúos', ['5', '3', '2'].every(t => v.unidades.indexOf('data-uni-tam="' + t + '"') !== -1));
check('las fotos para tocar, con el dorsal de respaldo', (v.unidades.match(/data-uni-jug="/g) || []).length === 7 && /#4</.test(v.unidades));
check('los cuatro botones de la referencia', ['mejor', 'masusada', 'socios', 'limpiar'].every(a => v.unidades.indexOf('data-uni-accion="' + a + '"') !== -1));
check('el mínimo de 5 minutos a la vista y la casilla de «todas»', /data-uni-minimo="1"/.test(v.unidades) && /value="5"/.test(v.unidades) && /data-uni-todas="1"/.test(v.unidades));
check('la tabla se ordena por encabezado, anunciado con aria-sort', /aria-sort="descending"/.test(v.unidades) && /data-uni-orden="net"/.test(v.unidades));
check('la nota explica NetRtg y el mínimo', /NetRtg es ORTG menos DRTG, por cada 100 posesiones/.test(v.unidades) && /10 posesiones en cada lado/.test(v.unidades));
check('las rotaciones van en su bloque, con presencia y +/-', /data-uni-rot="pres"/.test(v.rotaciones) && /data-uni-rot="mm"/.test(v.rotaciones) && (v.rotaciones.match(/class="uni-rc/g) || []).length === 40 * 7);
const vSel = U.html(paq, { sel: ['6'] }, {});
check('los elegidos se resaltan en la tabla', /uni-nom-on/.test(vSel.unidades) && /uni-jug uni-jug-on/.test(vSel.unidades) && /uni-rf uni-rf-on/.test(vSel.rotaciones));
check('elegir 4 en dúos dice por qué la tabla queda vacía', /ningún dúo los tiene a todos/.test(U.html(paq, { tam: 2, sel: ['1', '2', '3', '4'] }, {}).unidades));
check('un recorte sin partidos lo dice', /Ningún partido cumple el recorte/.test(U.html(paq, { rival: 'UNIVERSAL' }, {}).unidades));
const vTodas = U.html(paq, { todas: true, tam: 2, minimo: 0 }, {});
check('con «todas», sin mínimo: todos los dúos', (vTodas.unidades.match(/data-uni-fila=/g) || []).length === distintas(2));
check('se escapa lo que viene del paquete', /&lt;b&gt;/.test(U.html(paquete({ jugadores: Object.assign({}, paquete().jugadores, { 1: { n: '<b>MAL, NOMBRE', d: '4' } }) }), {}, {}).unidades));

console.log('\nLAS FOTOS');
const gd = paquete({ fuente: 'Gesdeportiva · play-by-play oficial de cada partido' });
check('con el play-by-play de Gesdeportiva, la foto sale del id de la liga sin esperar al archivo del torneo',
  U.fotoDe(gd, '223375', 'JUJUY BASQUET') === 'https://www.laliganacional.com.ar/fotos/223375');
const conFoto = U.html(gd, {}, { equipo: 'JUJUY BASQUET' }).unidades;
check('y llega a las fotos del plantel', (conFoto.match(/<img src="https:\/\/www\.laliganacional\.com\.ar\/fotos\/\d+"/g) || []).length === 7);
check('si la imagen no carga queda el dorsal (onerror la saca, el respaldo está debajo)', /onerror="this\.remove\(\)"/.test(conFoto) && /uni-avatar-txt/.test(conFoto));
check('un id que no es de la liga no inventa URL', U.fotoDe(gd, 'r1', 'X') === null);
check('sin Gesdeportiva y sin padrón, el dorsal', U.fotoDe(paq, '1', 'NAUTICO ENSENADA') === null && !/<img/.test(U.html(paq, {}, {}).unidades));
global.torneoFotoJugador = (n, e) => (n === 'BASE, TITULAR' && e === 'JUJUY BASQUET' ? 'https://ejemplo.com.ar/fotos/1' : null);
check('la del padrón manda cuando existe', U.fotoDe(gd, '1', 'JUJUY BASQUET') === 'https://ejemplo.com.ar/fotos/1');
delete global.torneoFotoJugador;
/* El círculo que comparte con las cuentas de box score (punto 196): sin paquete. */
check('avatarHtml: dorsal o inicial, la foto encima y todo escapado', /#7</.test(U.avatarHtml('PEREZ, ANA', '7', null)) && />A</.test(U.avatarHtml('PEREZ, ANA', '', null))
  && /<img src="x&quot;y"/.test(U.avatarHtml('PEREZ, ANA', '', 'x"y')));

console.log('\nLA INTERACCIÓN');
let e = U.estadoNormal({});
e = U.aplicar(paq, e, { tipo: 'jug', valor: '6' });
check('tocar un jugador lo elige', e.sel.join() === '6');
e = U.aplicar(paq, e, { tipo: 'jug', valor: '6' });
check('y volver a tocarlo lo saca', e.sel.length === 0);
['1', '2', '3', '4', '5', '6'].forEach((id) => { e = U.aplicar(paq, e, { tipo: 'jug', valor: id }); });
check('nunca más de cinco', e.sel.length === 5);
e = U.aplicar(paq, e, { tipo: 'limpiar' });
e = U.aplicar(paq, e, { tipo: 'masusada' });
check('«Más usado» elige a sus cinco', e.sel.slice().sort().join() === '1,2,3,4,5');
e = U.aplicar(paq, e, { tipo: 'orden', valor: 'min' });
check('tocar el encabezado activo da vuelta el orden', e.orden === 'min' && e.dir === 1);
e = U.aplicar(paq, e, { tipo: 'orden', valor: 'net' });
check('y otro encabezado arranca de mayor a menor', e.orden === 'net' && e.dir === -1);
e = U.aplicar(paq, e, { tipo: 'minimo', valor: -3 });
check('un mínimo negativo vuelve al de defecto', e.minimo === 5);
const fake = (attrs, extra) => Object.assign({ getAttribute: k => (k in attrs ? attrs[k] : null), tagName: 'BUTTON' }, extra || {});
check('el clic se traduce en acción', U.accionDe(fake({ 'data-uni-tam': '3' })).valor === 3 && U.accionDe(fake({ 'data-uni-jug': '7' })).valor === '7');
check('y el cambio de un control también', U.accionDe(fake({ 'data-uni-todas': '1' }, { tagName: 'INPUT', checked: true })).valor === true);
U.guardar('Náutico Ensenada', { tam: 3 });
check('el estado de cada equipo sobrevive a repintar', U.estadoDe('NAUTICO ENSENADA').tam === 3);

console.log('\nLA CARD DE QUINTETOS');
const h = P.html(paq, { contexto: 'equipo', equipo: 'NAUTICO ENSENADA' });
check('la card de Equipos arranca con las unidades', /data-unidades="1"/.test(h) && h.indexOf('data-pbp-seccion="quintetos"') < h.indexOf('data-pbp-seccion="clave"'));
check('abiertas, con la marca del PDF', /data-pbp-seccion="quintetos"[^>]* open/.test(h) && /data-subcard="equipo\.pbp\.quintetos-destacados"/.test(h) && /data-subcard="equipo\.pbp\.quintetos-todas"/.test(h) && /data-pbp-seccion="rotaciones" data-subcard="equipo.pbp.rotaciones" open/.test(h));
check('no se pierde nada: inicial y cierre, cuartos, clutch y motor táctico siguen', ['clave', 'cuartos', 'clutch', 'tactico'].every(s => h.indexOf('data-pbp-seccion="' + s + '"') !== -1));
const viejo = P.html(paquete({ partidosPbp: [] }), { contexto: 'equipo' });
{
  const D = require('./test-fixtures/dom-minimo.js');
  const est = require('./js/sgadd-informe.js').estructura();
  const r = D.marcasSolas(h, est.reduce((a, s) => a.concat(s.subs.map(x => x.id)), []), require('./js/sgadd-ficha.js').podarDom);
  check('cada tilde de la card, solo, deja únicamente lo suyo (incluido «Mejor y más usado»)',
    r.fallan.length === 0 && r.todas.indexOf('equipo.pbp.quintetos-destacados') !== -1, r.fallan.slice(0, 3));
}
check('un paquete sin tramos sigue con las tablas de siempre', /Quintetos con más minutos/.test(viejo) && !/data-unidades/.test(viejo));
check('Scouting no cambia', !/data-unidades/.test(P.html(paq, { contexto: 'scouting' })));

console.log('\nLA FICHA DEL JUGADOR · LA MISMA LÓGICA QUE EQUIPOS');
/* El suplente '7' jugó solo el 4.º del partido ganado, en el quinteto 2-3-4-6-7. */
const sin7 = U.sinJugador(mu, '7');
check('sin él: todos los tramos en que no estuvo (70\' en 2 PJ)', sin7.min === 70 && sin7.pj === 2, sin7);
const vJ = U.html(paq, {}, { equipo: 'NAUTICO ENSENADA', fijo: '7' });
check('la vista lleva al jugador fijo en la raíz (el clic lo encuentra)', /data-unidades="1" data-uni-equipo="NAUTICO ENSENADA" data-uni-fijo="7"/.test(vJ.unidades));
check('las tarjetas son las unidades CON ÉL: «Mejor 5 con él» y el más usado con él', /Mejor 5 con él/.test(vJ.unidades) && /Más usado · 5 con él/.test(vJ.unidades));
check('la tabla solo trae las unidades que lo incluyen', U.listaDe(paq, mu, U.estadoNormal({ fijo: '7' })).every(u => u.ids.indexOf('7') !== -1)
  && U.listaDe(paq, mu, U.estadoNormal({ fijo: '7', tam: 2 })).length === 4);
check('él va primero en las fotos y no se puede tocar; los demás sí', /data-uni-fijo-jug="7"/.test(vJ.unidades) && !/data-uni-jug="7"/.test(vJ.unidades)
  && vJ.unidades.indexOf('data-uni-fijo-jug="7"') < vJ.unidades.indexOf('data-uni-jug="'));
check('con él contra sin él, y la diferencia de la ventana', /data-uni-consin="1"/.test(vJ.unidades) && /data-uni-juntos="con"/.test(vJ.unidades) && /data-uni-juntos="sin"/.test(vJ.unidades) && /su On\/Off de la ventana/.test(vJ.unidades));
check('el botón de limpiar dice «Solo él»', /data-uni-accion="limpiar"[^>]*>Solo él</.test(vJ.unidades));
check('en las rotaciones su fila va arriba y resaltada', /uni-rf uni-rf-on/.test(vJ.rotaciones)
  && vJ.rotaciones.indexOf('uni-rf uni-rf-on') < vJ.rotaciones.indexOf('class="uni-rf" data-pbp-fila'));
let eJ = U.estadoNormal({ fijo: '7' });
check('el estado arranca con él elegido', eJ.sel.join() === '7');
eJ = U.aplicar(paq, eJ, { tipo: 'jug', valor: '7' });
check('tocarlo no lo saca', eJ.sel.join() === '7');
eJ = U.aplicar(paq, eJ, { tipo: 'jug', valor: '6' });
check('tocar un compañero lo suma a él', eJ.sel.join() === '7,6');
eJ = U.aplicar(paq, eJ, { tipo: 'limpiar' });
check('«Solo él» vuelve a él', eJ.sel.join() === '7');
eJ = U.aplicar(paq, eJ, { tipo: 'masusada' });
check('«Más usado con él» elige su quinteto', eJ.sel.slice().sort().join() === '2,3,4,6,7');
U.guardar('NAUTICO ENSENADA', { tam: 2 }, '7');
check('la ficha guarda su estado aparte del de la card del equipo', U.estadoDe('NAUTICO ENSENADA', '7').tam === 2 && U.estadoDe('NAUTICO ENSENADA').tam === 3);
const vJ2 = U.html(paq, { sel: ['6'] }, { fijo: '7' });
check('con un compañero elegido, el panel dice «Con … y …»', /Con BASE y|Con [^<]* y [^<]*· NetRtg/.test(vJ2.unidades), (vJ2.unidades.match(/Con [^<]*· NetRtg/) || [])[0]);
const hq7 = P.quintetosJugador(paq, 'BASE, SUPLENTE', 'NAUTICO ENSENADA');
check('Jugadores · Quintetos usa la misma card, con su marca de PDF', /data-subcard="quintetos.jugador"/.test(hq7) && /data-uni-fijo="7"/.test(hq7)
  && /data-pbp-seccion="q-jugador"[^>]* open/.test(hq7) && /data-pbp-seccion="rot-jugador"/.test(hq7));
const hqViejo = P.quintetosJugador(paquete({ partidosPbp: [], quintetos: [{ ids: ['7', '2', '3', '4', '6'], min: 10, pj: 1, pf: 20, pc: 22, ortg: 90, drtg: 95, netPos: -5 }] }), 'BASE, SUPLENTE', 'X');
check('sin tramos, la ficha sigue con las tablas de siempre', /Quintetos con él en cancha/.test(hqViejo) && !/data-unidades/.test(hqViejo));

console.log('\nEL CABLEADO');
const html = fs.readFileSync('index.html', 'utf8');
const iU = html.indexOf('js/sgadd-unidades.js?v='), iP = html.indexOf('js/sgadd-pbp.js?v=');
check('index.html carga sgadd-unidades.js antes que sgadd-pbp.js', iU > 0 && iU < iP);
check('con la misma versión que el resto', html.slice(iU, iU + 40).match(/v=(\d+)/)[1] === html.slice(iP, iP + 40).match(/v=(\d+)/)[1]);
const src = fs.readFileSync('js/sgadd-pbp.js', 'utf8');
check('el montaje le pasa el equipo (las fotos) y los handlers de activar atienden las unidades', /equipo: nodo\.getAttribute\('data-pbp-equipo'\)/.test(src) && /U\.manejar\(ev, nodo, paqueteDe\)/.test(src) && !/U\.activar/.test(src));
check('las clases de la card están en el <style> (se inyectan dinámicas, punto 12)', /\.uni-card-net \{/.test(html) && /\.uni-rf \{/.test(html));

console.log('\n' + '═'.repeat(70));
console.log(`  ${ok} ok · ${mal} mal`);
process.exit(mal ? 1 : 0);
