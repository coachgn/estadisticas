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

console.log(`\n${ok} pasan · ${fail} fallan`);
process.exit(fail ? 1 : 0);
