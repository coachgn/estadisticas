/* test-cicloinforme.js · el informe de ciclo nativo (js/sgadd-cicloinforme.js), la réplica del
   Artifact «Jujuy Básquet · Ciclo 0». Corre sobre el paquete REAL de LAB 2026-27 si está en la
   máquina (motorstats-ingestion) y, siempre, sobre piezas sintéticas de los cálculos puros. */
const fs = require('fs'), path = require('path');
global.SGADD_CICLOS = require('./js/sgadd-ciclos.js');
global.SGADD_CANCHA = require('./js/sgadd-cancha.js');
const CI = require('./js/sgadd-cicloinforme.js');
let ok = 0, fail = 0;
const t = (c, m) => { if (c) ok++; else { fail++; console.log('  ✗ ' + m); } };

/* 1 · la línea de tanteo: puntos dentro de un tramo (d, h] */
const linea = [[0, 0, 0], [10, 2, 0], [20, 2, 3], [30, 4, 3], [40, 4, 5]];
const pe = CI.puntosEntre(linea, 10, 30);
t(pe[0] === 2 && pe[1] === 3, 'puntos del tramo (10, 30]: 2 a favor y 3 en contra');

/* 2 · la rotación: on/off, dúos y quintetos desde los tramos */
const g = { id: 'a', linea: [[0, 0, 0], [100, 10, 4], [200, 14, 12]], ids: ['1', '2', '3', '4', '5', '6'],
  nombres: { 1: ['UNO, A', '1'], 2: ['DOS, B', '2'], 3: ['TRES, C', '3'], 4: ['CUATRO, D', '4'], 5: ['CINCO, E', '5'], 6: ['SEIS, F', '6'] },
  tramos: [[0, 100, [0, 1, 2, 3, 4], [0, 0, 0, 0, 0], 0, 6, 1], [100, 200, [0, 1, 2, 3, 5], [0, 0, 0, 0, 0], 6, 2, 3]] };
const R = CI.rotacion([g], { a: 50 });
t(R.quintetos.length === 2 && Math.abs(R.quintetos[0].min - 100 / 60) < 1e-9, 'dos quintetos con sus minutos');
const uno = R.on.find(j => j.nombre === 'Uno');
t(uno && Math.abs(uno.minOn - 200 / 60) < 1e-9 && uno.minOff === 0, 'on/off: el que jugó todo no tiene minutos off');
const cinco = R.on.find(j => j.nombre === 'Cinco');
t(cinco && esNum(cinco.dif), 'on/off: diferencia de NET calculada');
t(R.cuarto.get(1) && R.cuarto.get(3), 'combinaciones por cuarto');
const q1 = R.quintetos.find(q => q.nombres.includes('Cinco'));
t(q1 && q1.mm === 6 && Math.abs(q1.ortg - 100 * 10 / 25) < 1e-6, 'puntos y ORTG del quinteto con posesiones estimadas por el ritmo del partido');
function esNum(v) { return typeof v === 'number' && isFinite(v); }

/* 3 · el semáforo individual */
t(CI.semaforo({ ppp: 1.0, ts: 0.62, min: 20, PLAYS: 40 }, 0.94, 0.54).id === 'elite', 'élite: PPP y TS sobre la mediana con 15+ min');
t(CI.semaforo({ ppp: 0.94, ts: 0.5, min: 30, PLAYS: 40 }, 0.94, 0.54).id === 'cumplido', 'cumplido: en la mediana');
t(CI.semaforo({ ppp: 0.85, min: 30, PLAYS: 40 }, 0.94, 0.54).id === 'alerta', 'alerta: hasta 0,14 por debajo');
t(CI.semaforo({ ppp: 0.6, min: 30, PLAYS: 40 }, 0.94, 0.54).id === 'critico', 'crítico');
t(CI.semaforo({ ppp: 2, min: 3, PLAYS: 4 }, 0.94, 0.54).id === 'sin', 'sin muestra con pocas jugadas');
t(CI.corto('STEHLI, RAMIRO GERMAN') === 'Stehli' && CI.corto('TAMBUCCI YABEN, X') === 'Tambucci Yaben', 'el apellido, como en el Artifact');

/* 4 · el paquete real de LAB 2026-27 (si está en la máquina) */
const f = path.join(__dirname, '..', 'motorstats-ingestion', 'salida', 'lab-2026-27-norte', 'web', 'jujuy-basquet.json');
if (fs.existsSync(f)) {
  const paq = JSON.parse(fs.readFileSync(f, 'utf8'));
  const c = SGADD_CICLOS.armarCiclo(paq, 0);
  t(c && c.resultados.record.g === 0 && c.resultados.record.p === 4, 'Ciclo 0 real: 0-4');
  /* `partidosPbp` trae solo los últimos TOPE_PARTIDOS (10) de la ingesta: cuando la temporada avanza,
     los partidos del Ciclo 0 salen de la ventana (2026-12-22: quedaban 2 de 4 y el test dio rojo sin
     ningún cambio de código). Lo que se mide sobre el play-by-play —tramos, reloj, tiros, ritmo—
     corre entonces sobre el último ciclo cerrado que siga entero en la ventana; lo demás del Ciclo 0
     sale del bloque `ciclos`, que no se recorta, y se sigue verificando contra sus números fijos. */
  const pbpDe = (k) => (paq.partidosPbp || []).filter(x => k.resultados.partidos.some(p => String(p.id) === String(x.id)));
  const entero = (k) => k && k.resultados.partidos.length === 4 && pbpDe(k).length === 4;
  let cp = entero(c) ? c : null;
  if (!cp) {
    for (let n = 1; ; n++) { const k = SGADD_CICLOS.armarCiclo(paq, n); if (!k) break; if (entero(k)) cp = k; }
    console.log('  (el play-by-play del Ciclo 0 salió de la ventana del paquete: tramos, reloj y tiros se verifican sobre el Ciclo ' + (cp ? cp.meta.numero : '—') + ')');
  }
  t(cp, 'hay un ciclo cerrado con sus 4 partidos en la ventana de play-by-play');
  const g8 = cp ? pbpDe(cp) : [];
  const rr = CI.rotacion(g8, {});
  t(rr.quintetos.length > 0 && rr.on.length >= 8, 'rotación real: quintetos y on/off');
  const tot = rr.total.pf, real = cp ? cp.resultados.puntos.favor : NaN;
  t(Math.abs(tot - real) <= 2, 'los puntos de los tramos suman el marcador real del ciclo (±2) · ' + tot + ' vs ' + real);
  const rl = CI.relojDelCiclo(g8);
  t(rl.con === 4 && rl.favor.f[1][0] > 0, 'reloj del ciclo: los 4 partidos');
  const m = CI.armar({ idx: { lista: () => [], liga: {} }, paq, ciclo: c });
  const mp = cp === c ? m : CI.armar({ idx: { lista: () => [], liga: {} }, paq, ciclo: cp || c });
  t(m.ok, 'armar no falla sin índice del libro');
  ['principal', 'equipos', 'jugadores', 'clasificacion', 'fixture', 'plan'].forEach((s) => {
    const h = CI.html(m, s);
    t(h.indexOf('ci-card') >= 0 && !/undefined|NaN/.test(h), 'la sección ' + s + ' pinta sin undefined ni NaN');
  });
  /* El 4.º cuarto sin el suplementario: el bloque `ciclos` lo suma al 4.º; la línea del play-by-play lo separa. */
  const suardi = pbpDe(c).find(g => g.fecha === '2026-11-02');  /* un solo partido del Ciclo 0: corre mientras siga en la ventana */
  if (suardi) {
    const per = CI.porPeriodo(suardi);
    t(per.length === 5 && per[3][0] === 12 && per[3][1] === 12 && per[4][0] === 7, 'el suplementario va aparte del 4.º cuarto (12-12 y 7-11)');
    t(m.contexto.cuartos[3].parcial.favor === 70 && m.contexto.cuartos[3].parcial.contra === 76, '4.º cuarto del ciclo: 70 a favor y 76 en contra, sin el suplementario');
  }
  /* Los escenarios con la tabla de la temporada anterior: puesto y zona de cada récord. */
  const filasAnt = [['SAN ISIDRO', 23], ['AMANCAY (LR)', 23], ['BARRIO PARQUE', 21], ['SP. SUARDI', 20], ['SANTA PAULA (G)', 19], ['COMUNICACIONES', 18], ['SALTA BASKET', 18], ['JUJUY BASQUET', 17],
    ['VILLA SAN MARTIN', 16], ['ESTUDIANTES (T)', 16], ['BOCHAS (CC)', 15], ['INDEPENDIENTE (SDE)', 14], ['RIVADAVIA (MZA)', 13], ['COLON (SF)', 11], ['HINDU (C)', 11], ['FUSION RIOJANA', 11], ['HURACAN (LH)', 6]]
    .map(([nombre, pg], i) => ({ nombre, pg, pp: 32 - pg, puesto: i + 1 }));
  const doc = JSON.parse(fs.readFileSync(path.join(__dirname, 'torneos', 'liga-argentina-2026-27.json'), 'utf8'));
  const idxE = { lista: () => [{ nombre: 'JUJUY BASQUET', clave: 'JUJUY BASQUET', partidos: [] }], liga: {}, get: () => null, leer: () => null };
  const me = CI.armar({ idx: idxE, paq, ciclo: c, doc, anterior: { label: 'Conferencia Norte 2025-26', temporada: '2025-26', filas: filasAnt } });
  const he = CI.html(me, 'clasificacion');
  t(/17 de 28/.test(he) && /20-12/.test(he) && /entre 13\.º y 14\.º/.test(he), 'escenarios con la tabla anterior: 17 de 28, 20-12 y «entre 13.º y 14.º»');
  t(/Para terminar como el año pasado hay que ganar 17 de los 28/.test(he) && /50 % de victorias/.test(he), 'la conclusión de los escenarios');
  t(/temporadaAnterior/.test(JSON.stringify(Object.keys(doc))) && doc.temporadaAnterior.categoriaPorClub.jujuy === 'jujuy-primera', 'el torneo declara la temporada anterior por club (sin sheetId)');
  /* El tirador y la franja de cada tiro (ingesta del 06/11): quién tira y los mapas salen solo del ciclo. */
  if (g8.every(x => x.tiros && x.tiros.favor.every(p => p.length >= 6))) {
    const D = CI.detalleDe(mp.contexto);
    const tirosC = g8.reduce((a, x) => a + x.tiros.favor.length, 0);
    t(D.delCiclo && D.puntos.favor.length === tirosC, 'el detalle del ciclo: los tiros propios de los 4 partidos (' + tirosC + ')');
    t(D.jugadores.reduce((a, j) => a + j.i, 0) === D.puntos.favor.filter(p => p[4] >= 0).length && D.jugadores.every(j => j.pj >= 1 && j.pj <= 4), 'cada tiro con tirador cuenta una vez y nadie suma más de 4 partidos');
    const hj = CI.html(mp, 'jugadores');
    t(/4 partidos del ciclo/.test(hj) && !/temporada \(/.test(hj), 'Jugadores dice que los mapas son de los partidos del ciclo');
    const r3 = CI.ritmoCuarto(mp.contexto, 3);
    t(esNum(r3) && r3 > 60 && r3 < 100, 'el ritmo del 3.er cuarto del ciclo (' + (esNum(r3) ? r3.toFixed(1) : r3) + ')');
    /* Un paquete viejo (tiro sin tirador) vuelve al detalle de temporada. */
    const viejo = JSON.parse(JSON.stringify(paq)); viejo.partidosPbp.forEach(x => { x.tiros.favor = x.tiros.favor.map(p => p.slice(0, 4)); delete x.juego; });
    const mv = CI.armar({ idx: { lista: () => [], liga: {} }, paq: viejo, ciclo: cp || c });
    t(!CI.detalleDe(mv.contexto).delCiclo && CI.ritmoCuarto(mv.contexto, 3) === null, 'paquete viejo: detalle de temporada y sin ritmo por cuarto');
  }
  const hp = CI.html(me, 'plan');
  t(/Elaborado con los datos de MotorStats AR al 03\/11\/2026/.test(hp), 'la firma con la fecha de los datos: el día siguiente al cierre');
  /* Evolución (2026-11-08): las metas del Ciclo 0, congeladas y evaluadas. */
  const MZ = CI.metasDelCiclo(me);
  t(MZ && MZ.metas.length >= 6 && MZ.resultado.g === 0 && MZ.resultado.p === 4 && MZ.ciclo.numero === 0, 'el Ciclo 0 congela sus metas y su resultado (' + (MZ && MZ.metas.length) + ' metas)');
  t(MZ.metas.every(x => typeof x.base === 'number' && typeof x.meta === 'number' && x.secciones.length && (x.dir === 1 || x.dir === -1)), 'cada meta trae base, meta, dirección y en qué secciones aparece');
  t(new Set(MZ.metas.map(x => x.id)).size === MZ.metas.length, 'un indicador no se repite entre secciones (la fuga y el tablero son la misma meta)');
  t(['principal', 'equipos', 'plan', 'clasificacion'].every(sc => MZ.metas.some(x => x.secciones.includes(sc))), 'hay metas de Principal, Equipos, Clasificación y Plan');
  t(!CI.html(me, 'evolucion'), 'sin ciclo anterior no hay sección Evolución');
  const mEv = CI.armar({ idx: idxE, paq, ciclo: c, doc, anterior: { label: 'x', temporada: '2025-26', filas: filasAnt }, previo: Object.assign({}, MZ, { reconstruidas: true }) });
  const hEv = CI.html(mEv, 'evolucion');
  t(/de \d+ metas cumplidas/.test(hEv) && /Metas reconstruidas/.test(hEv) && !/undefined|NaN/.test(hEv), 'la sección Evolución pinta el veredicto, rotula las reconstruidas y no deja undefined ni NaN');
} else console.log('  (sin el paquete real de la ingesta: se saltean las verificaciones del Ciclo 0)');

/* 4 bis · Evolución con un ciclo de mentira: los cinco veredictos y el sostener */
{
  const X = { metricas: { 'T3%': { valor: 0.36 }, 'PePP%': { valor: 0.18 }, 'eFG%': { valor: 0.50 }, 'RO%': { valor: 0.30 } }, c: { resultados: { record: { g: 2, p: 2 } }, zonas: { favor: [], contra: [] } }, jug: [], n: 4 };
  const P = { metas: [
    { id: 'm:T3%', tipo: 'mejorar', dir: 1, base: 0.30, meta: 0.35 },
    { id: 'm:PePP%', tipo: 'mejorar', dir: -1, base: 0.20, meta: 0.16 },
    { id: 'm:eFG%', tipo: 'mejorar', dir: 1, base: 0.49, meta: 0.53 },
    { id: 'm:RO%', tipo: 'mejorar', dir: 1, base: 0.33, meta: 0.36 },
    { id: 'zona:Z13', tipo: 'mejorar', dir: 1, base: 0.5, meta: 0.7 },
    { id: 'victorias', tipo: 'sostener', dir: 1, base: 0.6, meta: 0.5 },
    { id: 'm:eFG%', tipo: 'sostener', dir: 1, base: 0.55, meta: 0.52 }] };
  const E = CI.evaluar(P, X), v = E.map(e => e.veredicto);
  t(v[0] === 'cumplida' && Math.round(E[0].pct) === 120, 'superar la meta = cumplida (120 % del camino)');
  t(v[1] === 'medias' && Math.round(E[1].pct) === 50, 'en una métrica invertida, bajar las pérdidas cuenta como avance (50 %: a medias)');
  t(v[2] === 'no' && Math.round(E[2].pct) === 25, 'menos del 40 % del camino = no cumplida');
  t(v[3] === 'retrocedio', 'peor que la base = retrocedió');
  t(v[4] === 'sin' && E[4].pct === null, 'sin muestra en el ciclo = sin dato, no se juzga');
  t(v[5] === 'sin' || v[5] === 'cumplida', 'el % de victorias se mide sobre el récord del ciclo');
  t(v[6] === 'retrocedio', 'una fortaleza que cae bajo su piso no se sostuvo');

  /* Evolución en balas (2026-12-04): sin % fuera de 0-100, la bala y lo cumplido plegado. */
  const mk = (o) => Object.assign({ label: 'T3%', unidad: 'pct', dir: 1, tipo: 'mejorar', base: 0.30, meta: 0.31 }, o);
  const cum = CI.lecturaMeta(mk({ veredicto: 'cumplida', pct: 318, valor: 0.3318 }));
  t(!/(\d{3,}|\b(10[1-9]|1[1-9]\d)\b) ?%/.test(cum.texto) && /mejor que la meta/.test(cum.texto) && /2,2 pp/.test(cum.texto), 'cumplida con 318 %: dice «2,2 pp mejor que la meta», sin porcentaje (' + cum.texto + ')');
  const ret = CI.lecturaMeta(mk({ veredicto: 'retrocedio', pct: -406, valor: 0.2594 }));
  t(/peor que la base/.test(ret.texto) && !/-406|−406/.test(ret.texto) && /4,1 pp/.test(ret.texto), 'retrocedió con −406 %: «peor que la base», sin el número (' + ret.texto + ')');
  const med = CI.lecturaMeta(mk({ veredicto: 'medias', pct: 67, meta: 0.36, valor: 0.33 }));
  t(/67 % del camino/.test(med.texto) && /faltó 3,0 pp/.test(med.texto), 'a medias conserva «67 % del camino» y cuánto faltó (' + med.texto + ')');
  t(CI.lecturaMeta(mk({ veredicto: 'sin', pct: null, valor: null })).texto === '◆ sin dato', 'sin dato se queda como «◆ sin dato»');
  t(/justo en la meta/.test(CI.lecturaMeta(mk({ veredicto: 'cumplida', pct: 100, valor: 0.31 })).texto), 'cumplida clavada en la meta: «justo en la meta»');
  t(/2,0 pp mejor que el piso/.test(CI.lecturaMeta(mk({ veredicto: 'cumplida', tipo: 'sostener', dir: -1, meta: 0.20, valor: 0.18, pct: 100 })).texto), 'sostener con dir −1: «mejor que el piso»');
  const XC = Object.assign({}, X, { c: { meta: { numero: 1 }, resultados: { record: { g: 2, p: 2 }, puntos: { favorPP: 70, contraPP: 68, dif: 8 } }, zonas: { favor: [], contra: [] } }, R: {},
    previo: { ciclo: { numero: 0 }, resultado: { g: 1, p: 3, difPP: -2 }, metas: [
      { id: 'm:T3%', label: 'T3%', unidad: 'pct', tipo: 'mejorar', dir: 1, base: 0.349, meta: 0.351, secciones: ['plan'] },
      { id: 'm:RO%', label: 'RO%', unidad: 'pct', tipo: 'mejorar', dir: 1, base: 0.33, meta: 0.36, secciones: ['plan'] },
      { id: 'm:PePP%', label: 'PePP%', unidad: 'pct', tipo: 'mejorar', dir: -1, base: 0.20, meta: 0.16, secciones: ['plan'] }] } });
  const hc = CI.cardEvolucion(XC);
  t(/class="ci-bala"/.test(hc) && /<details class="ci-evok"/.test(hc) && !/\d{3,} % del camino/.test(hc) && /primero lo que quedó abierto/.test(hc), 'la card trae balas, las cumplidas plegadas y ningún «NNN % del camino»');
  t(/<details class="ci-evok">/.test(hc), 'con metas abiertas el details de las cumplidas va cerrado');
  t(/aria-label="[^"]*base[^"]*meta[^"]*real/.test(hc), 'la bala dice base, meta y real en texto');
  const dm = CI.lecturaMeta(mk({ veredicto: 'cumplida', pct: 250, dir: -1, base: 0.20, meta: 0.16, valor: 0.14 }));
  t(/2,0 pp mejor que la meta/.test(dm.texto), 'con dir −1 cumplida dice «mejor que la meta» (' + dm.texto + ')');
  t(/peor que la meta \(meta igual a la base\)/.test(CI.lecturaMeta(mk({ veredicto: 'cumplida', pct: 100, base: 0.3, meta: 0.3, valor: 0.28 })).texto), 'base == meta con el valor peor: no dice «justo en la meta»');
  t(/justo en el piso/.test(CI.lecturaMeta(mk({ veredicto: 'cumplida', tipo: 'sostener', meta: 0.3, valor: 0.3, pct: 100 })).texto), 'sostener clavado en el piso: «justo en el piso»');
  const m997 = CI.lecturaMeta(mk({ veredicto: 'medias', pct: 99.7, meta: 0.40, base: 0.30, valor: 0.3997 }));
  t(/99 % del camino/.test(m997.texto) && !/100 %/.test(m997.texto) && !/faltó/.test(m997.texto), 'pct 99,7 no dice «100 %» y sin brecha no dice «faltó» (' + m997.texto + ')');
  const xe = (metas, valores) => Object.assign({}, XC, { previo: { ciclo: { numero: 0 }, resultado: { g: 1, p: 3, difPP: -2 }, metas }, metricas: valores });
  const mt = (id, o) => Object.assign({ id, label: id, unidad: 'pct', tipo: 'mejorar', dir: 1, secciones: ['plan'] }, o);
  const hTodas = CI.cardEvolucion(xe([mt('m:T3%', { base: 0.30, meta: 0.35 })], { 'T3%': { valor: 0.36 } }));
  t(/<details class="ci-evok" open>/.test(hTodas), 'todas cumplidas: el details sale abierto');
  t(/<details class="ci-evok">/.test(CI.cardEvolucion(xe([mt('m:T3%', { base: 0.30, meta: 0.35 }), mt('m:RO%', { base: 0.33, meta: 0.36 })], { 'T3%': { valor: 0.36 }, 'RO%': { valor: 0.30 } }))), 'con una abierta: el details sale cerrado');
  const hD = CI.cardEvolucion(xe([mt('m:PePP%', { dir: -1, base: 0.20, meta: 0.16 })], { 'PePP%': { valor: 0.14 } }));
  const xs = ['ci-bpunto', 'ci-bmeta', 'ci-bbase'].map(c => Number((new RegExp('class="' + c + '" style="--x:([0-9.]+)%').exec(hD) || [])[1]));
  t(xs.every(Number.isFinite) && xs[0] > xs[1] && xs[1] > xs[2], 'dir −1: el eje se invierte (punto > meta > base): ' + xs.join(' > '));
  const hI = CI.cardEvolucion(xe([mt('m:T3%', { base: 0.30, meta: 0.30 })], { 'T3%': { valor: 0.30 } }));
  t(!/NaN|undefined/.test(hI) && /ci-bala/.test(hI), 'base == meta == valor: sin NaN ni undefined');
  t(!/flex:0 0 var\(--w\)[^}]*\}\.ci-rD|\.ci-r[AD]\{flex:0 0 var\(--w\)/.test(CI.CSS) && /\.ci-rA\{flex:var\(--g\) 1 0/.test(CI.CSS), '.ci-rA/.ci-rD ya no usan flex:0 0 var(--w): reparten con --g sin pasarse');
  t(/\.ci-evh\{[^}]*flex-wrap:wrap/.test(CI.CSS) && !/\.ci-evh b\{[^}]*white-space:nowrap/.test(CI.CSS), 'el encabezado de la meta envuelve: .ci-evh con flex-wrap y su <b> sin nowrap');
}
const ui2 = fs.readFileSync(path.join(__dirname, 'js', 'sgadd-ciclosui.js'), 'utf8');
t(/idxPrevio\(/.test(ui2) && /pedirAnterior\(/.test(ui2), 'la sección mide la liga al cierre del ciclo y pide la tabla anterior');

/* 5 · cableado: el panel carga el módulo antes de la sección */
const idxHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
t(idxHtml.indexOf('sgadd-cicloinforme.js') >= 0 && idxHtml.indexOf('sgadd-cicloinforme.js') < idxHtml.indexOf('sgadd-ciclosui.js'), 'index.html carga el informe antes de la sección');
const ui = fs.readFileSync(path.join(__dirname, 'js', 'sgadd-ciclosui.js'), 'utf8');
t(/CIN\.armar\(/.test(ui) && /CIN\.html\(/.test(ui),'la sección Ciclos pinta con el informe nuevo');

/* 5 bis · las casillas que vienen no heredan la .jug de la landing: ahí es grilla de
   2 columnas con padding (rompía las casillas azules) y display:none al imprimir. */
{
  const fuente = fs.readFileSync(path.join(__dirname, 'js', 'sgadd-cicloinforme.js'), 'utf8');
  t(!/'jug'/.test(fuente) && /'ci-vfut'/.test(fuente), 'Ventanas: la casilla futura usa ci-vfut, no la clase global jug');
  const reglasJug = idxHtml.match(/[^\n{}]*\.jug\s*[{,][^\n]*/g) || [];
  t(reglasJug.length >= 3 && reglasJug.every(r => /ol\.jug/.test(r)), 'index.html: toda regla .jug de la landing va acotada a ol.jug');
}

/* 6 · Baches y ráfagas del ciclo (punto 194): los números son los del post-partido; la card
   solo lista y suma. Nombres inventados. */
{
  const P = require('./js/sgadd-pbp.js');
  const ids = [], nombres = {};
  for (let i = 0; i < 12; i++) { ids.push(String(100 + i)); nombres[String(100 + i)] = [(i < 6 ? 'PROPIO' : 'AJENO') + i + ', X', String(i + 4)]; }
  const paq = { equipo: 'PROPIO', jugadores: {}, liga: {} };
  const cons = (p, o) => Object.assign({ p, sig: p.length ? 'PTS' : 'SIN', r: -1, tap: 0, s: p.length ? 4 : null }, o);
  /* un tramo: finales [tipo, puntos que siguieron, extra] y sueltos [motivo, puntos] */
  const tramo = (lado, t0, dur, finales, sueltos, o) => {
    const puntos = [], fin = [], suelto = [];
    finales.forEach(([tipo, pts, extra]) => {
      const p = []; if (pts) { p.push(puntos.length); puntos.push([lado === 'propio' ? 6 : 0, pts, null, -1, null]); }
      fin.push([tipo, lado === 'propio' ? 0 : 6, -1, cons(p, extra)]);
    });
    (sueltos || []).forEach(([motivo, pts]) => {
      suelto.push(motivo === 'CANASTA' ? [puntos.length, motivo, fin.length, 0, '2P'] : [puntos.length, motivo, fin.length]);
      puntos.push([lado === 'propio' ? 6 : 0, pts, null, -1, null]);
    });
    const pts = puntos.reduce((a, q) => a + q[1], 0);
    return Object.assign({ lado, t0, t1: t0 + dur, pts, fuerte: pts >= 10, largo: dur >= 180 ? 1 : 0, fin, puntos, suelto, tiros: null, tm: [],
      corte: { k: 1, pts: 2, t: t0 + dur, tipo: '2P', origen: 'RD', s: 3, fam: null, kAst: -1 } }, o);
  };
  const campo = (lista) => ({ v: 1, cons: 1, corte: { seg: 180, pts: 8, ptsFuerte: 10 },
    partido: { favor: { pp: 9, t3: 9, t2: 9, tt: 0, tl: 0 }, contra: { pp: 9, t3: 9, t2: 9, tt: 0, tl: 0 } }, lista });
  const juego = (id, lista, o) => Object.assign({ id, ids, nombres, rival: 'R' + id, periodos: [[1, 0], [4, 1800]], linea: [[0, 0, 0]], tiros: { favor: [], contra: [] },
    tramos: [[0, 2400, [0, 1, 2, 3, 4], [6, 7, 8, 9, 10], 0, 0, 1]], baches: campo(lista) }, o);
  const partido = (id, n) => ({ id, fecha: '2026-03-0' + n, rival: 'R' + id, condicion: 'LOCAL', final: [70, 60], resultado: 'G', dif: 10 });
  const X = (juegos, partidos) => ({ paq, g8: juegos, c: { resultados: { partidos: partidos || juegos.map((g, i) => partido(g.id, i + 1)) } } });
  const cuatroPartidos = (cuantos) => CI.cardBaches(X([juego('q', Array.from({ length: cuantos }, (v, i) => tramo('propio', 100 + 200 * i, 60, [['PP', 9]])))]));
  const plano = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const fichas = (h) => (h.match(/<div class="ci-bf [a-z]+">[\s\S]*?<\/div>/g) || []).map(plano);

  const a = juego('a', [
    tramo('propio', 100, 200, [['PP', 3], ['PP', 3], ['PP', 0], ['T3', 3]]),                        // bache 0-9
    tramo('propio', 700, 60, [['T2', 2], ['T3', 2]], [['SIN', 4]]),                                  // ráfaga rival: el suelto pesa más
    tramo('rival', 900, 100, [['PP', 3, { vivo: 1, r: 1 }], ['PP', 3, { vivo: 1, r: 1 }], ['T2', 2, { r: 2 }]], [['CANASTA', 2]])]); // nuestra 10-0
  const b = juego('b', [
    tramo('propio', 300, 240, [['PP', 4], ['T3', 4]], [['TECNICA', 2]]),                             // bache fuerte 0-10, empate arriba
    tramo('propio', 800, 50, [['PP', 3], ['T3', 3], ['T2', 3]]),                                     // tres empatados
    tramo('propio', 1500, 40, [['PP', 9]]),
    tramo('propio', 2300, 250, [['T2', 8]])], { periodos: [[1, 0], [5, 2400]] });                    // cruza al suplementario
  const x = X([a, b]);
  const h = CI.cardBaches(x);
  const todos = [a, b].reduce((l, g) => l.concat(P.parcialesDeBaches(paq, g).lista), []);
  const tileDe = (rotulo) => { const m = new RegExp(rotulo + '<\\/div>[\\s\\S]*?<\\/span>(\\d+)<\\/div><div class="ci-ts">(\\d+) punto').exec(h); return m && m.slice(1).map(Number); };
  const esperado = (tipo) => { const l = todos.filter(q => q.tipo === tipo); return [l.length, l.reduce((s, q) => s + q.pts, 0)]; };
  t(JSON.stringify([tileDe('Ráfagas nuestras'), tileDe('Baches'), tileDe('Ráfagas del rival')]) === JSON.stringify([esperado('nuestra'), esperado('bache'), esperado('rival')])
    && esperado('bache')[0] === 3, 'los tiles suman los parciales del post-partido de cada partido · ' + JSON.stringify([tileDe('Ráfagas nuestras'), tileDe('Baches'), tileDe('Ráfagas del rival')]));
  const claves = P.clavesDeParciales(todos.map(q => q.tramo));
  t(claves.length === 2 && claves.every(f => h.includes('<p class="ci-lee">' + f + '</p>')) && /en los 6 parciales del rival/.test(claves[0]), 'las dos frases suman todo el ciclo con la regla del post-partido · ' + claves.join(' | '));
  const F = fichas(h);
  t(F.map(f => f.split(' · ')[0]).join() === 'Bache fuerte 0-10,Bache 0-9,Bache 0-8,Ráfaga del rival 0-9,Ráfaga del rival 0-9,Ráfaga del rival 0-8,Ráfaga nuestra fuerte 10-0', 'orden: baches, después fuertes, después puntos; y lo que nos frenó antes · ' + F.map(f => f.split(' · ')[0]).join());
  t(/<summary>Ver los otros 3<\/summary>/.test(h) && (h.split('<details')[0].match(/class="ci-bf /g) || []).length === 3, 'tres a la vista y el resto plegado');
  const de = (arranque) => F.find(f => f.startsWith(arranque));
  t(/1 pérdida y 1 triple errado → 4 de los 10 puntos del rival cada uno Propio0/.test(de('Bache fuerte 0-10')), 'causa principal con empate de dos: se nombran las dos · ' + de('Bache fuerte 0-10'));
  t(/3 pérdidas → 6 de los 9 puntos del rival/.test(de('Bache 0-9')), 'causa principal con su consecuencia y el total del parcial · ' + de('Bache 0-9'));
  t(/1 pérdida, 1 triple errado y 1 doble errado → 3 de los 9 puntos del rival cada uno/.test(h), 'tres empatados: las tres');
  t(/1 triple errado y 1 doble errado → 2 de los 8 puntos del rival cada uno ·\s4 sin acción atribuible/.test(h), 'un motivo suelto que suma más que la causa va después, sin taparla');
  t(/2 robos → 6 de los 10 puntos Propio0/.test(de('Ráfaga nuestra')) && !/del rival|canasta/.test(de('Ráfaga nuestra')) && /lo cortó #5 Propio1/.test(de('Ráfaga nuestra')), 'ráfaga nuestra: la vía con sus puntos; un suelto menor no se agrega · ' + de('Ráfaga nuestra'));
  t(/Propio0, Propio1, Propio2, Propio3, Propio4 \(3:20\); lo destrabó #5 Propio1/.test(de('Bache 0-9')), 'quinteto con su tiempo y quién lo destrabó · ' + de('Bache 0-9'));
  {
    const de_ = (finales, sueltos) => CI.causaDeParcial(P.parcialesDeBaches(paq, juego('k', [tramo('propio', 100, 200, finales, sueltos)])).lista[0]);
    const cuatro = de_([['PP', 2], ['T3', 2], ['T2', 2], ['TL', 2]]);
    t(cuatro === '2 de los 8 puntos del rival cada uno: pérdidas, triples errados, dobles errados y viajes de libres errados', 'más de tres empatadas: las que son, corto · ' + cuatro);
    const solos = de_([['PP', 0]], [['CANASTA', 6], ['TECNICA', 2]]);
    t(solos === '6 de los 8 después de canasta nuestra ·\u00a02 de los 8 de técnica', 'solo sueltos: cada motivo con su «N de los M» · ' + solos);
    const chica = de_([['PP', 2]], [['CANASTA', 6]]);
    t(chica === '1 pérdida → 2 de los 8 puntos del rival ·\u00a06 después de canasta nuestra', 'la causa con puntos se dice siempre · ' + chica);
  }
  /* despegar: fuerte, después puntos, después el orden en que pasó (un largo no se adelanta) */
  const nuestra = (t0, dur, pts) => tramo('rival', t0, dur, [['PP', pts, { vivo: 1 }]]);
  const hn = CI.cardBaches(X([juego('n', [nuestra(100, 200, 8), nuestra(500, 60, 9)]), juego('m', [nuestra(50, 60, 12), nuestra(900, 60, 9)])]));
  const orden = fichas(hn).map(f => f.split(' · ')[0].split(' ').pop() + ' ' + f.split(' · ')[1].split(',')[0]);
  t(orden.join(' | ') === '12-0 02/03 Rm | 9-0 01/03 Rn | 9-0 02/03 Rm | 8-0 01/03 Rn', 'despegar: fuerte, puntos y orden cronológico · ' + orden.join(' | '));
  t(/En los 2 partidos|No hubo parciales de 0-8 del rival\./.test(hn) && !/con dato/.test(hn), 'con todos los partidos, la columna vacía se dice a secas');
  const anon = CI.cardBaches(X([juego('s', [tramo('propio', 100, 200, [['PP', 9]], [], { corte: { k: -1, pts: 2, t: 300, tipo: '2P', origen: 'RD', s: 3, fam: null, kAst: -1 } }),
    tramo('rival', 900, 60, [['PP', 9, { vivo: 1 }]], [], { corte: { k: -1, pts: 2, t: 960, tipo: '2P', origen: 'RD', s: 3, fam: null, kAst: -1 } })])]));
  t(/; lo destrabó un jugador sin identificar/.test(anon) && /; lo cortó un jugador sin identificar/.test(anon) && !/sin jugador/.test(anon), 'sin el jugador que cortó: «un jugador sin identificar»');
  t(!/ ·<\/|· <span/.test(h), 'ningún «·» queda antes de un corte de renglón posible');
  t(/\.ci-bley \.ci-lg\.pos\{background:var\(--ci-pos\)\}\.ci-bley \.ci-lg\.neg\{background:var\(--ci-neg\)\}/.test(CI.CSS), 'la leyenda usa los mismos colores que los bloques');
  t(/\.ci-bb\.nuestra,\.ci-bb\.bache\{[^}]*border-left:2px solid var\(--ci-card\)/.test(CI.CSS), 'dos parciales pegados se ven como dos bloques');
  t(/ci-bcard ci-bchica/.test(cuatroPartidos(8)) && !/ci-bchica/.test(cuatroPartidos(9)) && /\.ci-card\.ci-bcard\.ci-bchica\{break-inside:avoid\}/.test(CI.CSS), 'hasta 8 parciales la card no se parte en papel');
  t(/4\.º c\. 1:40 → supl\. 2:30 \(4:10\)/.test(h) && />S1</.test(h) && /class="ci-bpst" style="--d:88\.89%"/.test(h) && /class="ci-bpst" style="--d:100\.00%"/.test(h), 'suplementario: entra en la tira y los 40 minutos de los demás quedan a la misma escala');
  {
    /* La tira del partido de 40 minutos ya mide 88,89 %: el bloque va en % de SU partido y el número en % de la fila.
       Dividir los dos por el total del ciclo corría el bloque (el número quedaba al lado). */
    const tira = h.split('class="ci-bpst"')[1].split('</div>')[0], cab = h.split('class="ci-bpst"')[0];
    const b0 = /--a:([\d.]+)%;--w:([\d.]+)%/.exec(tira.split('ci-bb nuestra')[1]);
    const centro = (Number(b0[1]) + Number(b0[2]) / 2) * 2400 / 2700;
    const rotulo = Number(/class="pos" style="--x:([\d.]+)%;--f:0">10-0/.exec(cab)[1]);
    t(Math.abs(centro - rotulo) < 0.1 && /ci-bq" style="--x:25\.00%/.test(tira), 'con un suplementario en el ciclo, el número cae sobre su bloque y el 1.º cuarto mide un cuarto de la tira · ' + centro.toFixed(2) + ' = ' + rotulo);
  }
  t(/aria-label="01\/03 Ra, ganado 70-60: bache 0-9, 1\.º c\. 8:20 → 5:00; /.test(h), 'la tira dice lo mismo en texto para el lector de pantalla');
  const clases = new Set([].concat(...(h.match(/class="[^"]*"/g) || []).map(c => c.slice(7, -1).split(' '))).filter(Boolean));
  const sueltas = [...clases].filter(c => !/^ci(-|$)/.test(c) && !['pos', 'neg', 'info', 'nuestra', 'bache', 'rival', 'arriba', 'abajo', 'hueco'].includes(c));
  t(!sueltas.length && !/onclick|<script/.test(h) && !/undefined|NaN/.test(h), 'solo clases .ci-, sin scripts ni onclick · ' + sueltas.join());
  t(/ci-card ci-bcard/.test(h) && /\.ci-bf\{[^}]*break-inside:avoid/.test(CI.CSS) && /\.ci-card\.ci-bcard\{break-inside:auto\}/.test(CI.CSS), 'en papel la card se parte entre fichas, nunca adentro de una');
  const foto = require('./server/lib/ciclos-foto.js').documento({ titulo: 'x', estilo: CI.CSS, secciones: { principal: h } }, {});
  t(/<details open class="ci-bvm">/.test(foto), 'en el PDF del mail el «Ver los otros» sale abierto');

  const viejo = juego('v', []); delete viejo.baches.cons;
  const h2 = CI.cardBaches(X([a, viejo], [partido('a', 1), partido('v', 2), partido('z', 3)]));
  t(/Sin dato de 02\/03 Rv y 03\/03 Rz: no cuentan como cero\./.test(h2) && /en el partido con dato, no un rasgo/.test(h2), 'paquete viejo o sin play-by-play: el partido se nombra');
  const h5 = CI.cardBaches(X([juego('e', [tramo('propio', 100, 200, [['PP', 9]])]), viejo], [partido('e', 1), partido('v', 2), partido('z', 3)]));
  t((h2.match(/puntos? ·\s1 de 3 partidos/g) || []).length === 3 && /En el partido con dato no hubo parciales de 8-0 nuestros\./.test(h5) && !/>No hubo parciales/.test(h5), 'con partidos faltantes, los tiles y la columna vacía hablan solo de los que tienen dato');
  const h3 = CI.cardBaches(X([a, b, viejo], [partido('a', 1), partido('b', 2), partido('v', 3)]));
  const h4 = CI.cardBaches(X([juego('c', []), juego('d', [])], [partido('c', 1), partido('d', 2), partido('z', 3)]));
  t(/En los 2 partidos con dato no hubo|En los 2 partidos con dato, no un rasgo|en los 2 partidos con dato, no un rasgo/.test(h3) && /2 de 3 partidos/.test(h4), 'en plural: «los 2 partidos con dato»');
  t(CI.cardBaches(X([viejo, juego('r', [], { baches: { v: 1, cons: 1 } })])) === '' && CI.cardBaches(X([], [partido('z', 1)])) === '', 'sin ningún partido con dato (viejo, roto o sin pbp) no hay card');
  const cero = CI.cardBaches(X([juego('c', [])]));
  t((cero.match(/class="ci-tile info"/g) || []).length === 3 && /Sin parciales de 8-0/.test(cero) && !/Para el video|ci-bcols|ci-lee/.test(cero), 'todo en cero: tiles neutros y la línea, sin columnas vacías');
  const malo = Object.assign({}, nombres, { 101: ['<img src=x onerror=1>, Z', '9'] });
  const hm = CI.cardBaches(X([juego('a', a.baches.lista, { nombres: malo })], [Object.assign(partido('a', 1), { rival: '"><b>R</b>' })]));
  t(!/<img src=x|<b>R<\/b>/i.test(hm) && /&lt;img/i.test(hm), 'todo texto del paquete va escapado');

  /* Ciclos reales de LAB Norte y Sur (si la ingesta está en la máquina). */
  ['norte', 'sur'].forEach((zona) => {
    const dir = path.join(__dirname, '..', 'motorstats-ingestion', 'salida', 'lab-2026-27-' + zona, 'web');
    if (!fs.existsSync(dir)) { console.log('  (sin LAB ' + zona + ': se saltean los ciclos reales de baches)'); return; }
    let cards = 0, mal = 0;
    fs.readdirSync(dir).filter(n => n.endsWith('.json') && n !== 'indice.json').forEach((nombre) => {
      const p = JSON.parse(fs.readFileSync(path.join(dir, nombre), 'utf8'));
      for (let n = 0; ; n++) {
        const c = SGADD_CICLOS.armarCiclo(p, n); if (!c) break;
        const g8 = c.resultados.partidos.map(q => (p.partidosPbp || []).find(g => String(g.id) === String(q.id))).filter(Boolean);
        const hc = CI.cardBaches({ paq: p, g8, c });
        if (!hc) continue;
        cards++;
        const tramos = g8.reduce((s, g) => s + ((P.parcialesDeBaches(p, g) || {}).lista || []).length, 0);
        if (/undefined|NaN/.test(hc) || (hc.match(/class="ci-bf /g) || []).length !== tramos || (hc.match(/class="ci-bb /g) || []).length !== tramos) mal++;
        /* La causa que más puntos dio nunca se omite. */
        g8.forEach(g => ((P.parcialesDeBaches(p, g) || {}).lista || []).forEach((q) => {
          const max = Math.max(0, ...q.causas.map(k => k.pts)), linea = CI.causaDeParcial(q);
          if (max && (!linea.includes(max + ' de los ' + q.pts + ' puntos') || !q.causas.filter(k => k.pts === max).every(k => linea.includes(k.uno) || linea.includes(k.varios)))) mal++;
        }));
      }
    });
    t(cards > 0 && !mal, 'LAB ' + zona + ': una ficha y un bloque por cada parcial del post-partido, sin undefined ni NaN (' + cards + ' ciclos, ' + mal + ' mal)');
  });
}

console.log(`\n${ok} pasan · ${fail} fallan`);
process.exit(fail ? 1 : 0);
