/* =====================================================================
   test-encuestas-resultados.js · LA VISTA DE RESPUESTAS (punto 191)

   El motor puro (js/sgadd-encuestas-resultados.js) y la sección del panel
   (js/sgadd-encuestas-resultadosui.js) contra un DOM falso mínimo. Node puro:
   sin red, sin KV y sin `server/` (un check lo verifica).

     node test-encuestas-resultados.js
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');

let ok = 0, mal = 0;
function check(nombre, cond, detalle) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (detalle !== undefined ? '  → ' + JSON.stringify(detalle) : '')); }
}
function seccion(t) { console.log('\n' + t + '\n' + '─'.repeat(70)); }
const leer = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

const M = require('./js/sgadd-encuestas-resultados.js');

/* ------------------------------------------------------------ FIXTURE */
const ROLES_P = ['Entrenador principal', 'Asistente', 'Analista', 'Coordinador', 'Dirigente', 'Otro'];
const SECC = ['Informe pre-partido', 'Post-partido', 'Equipos'];
const plantillaA = (textoP5) => ({ id: 'a', titulo: 'Probaste MotorStats', preguntas: [
  { id: 'p1', texto: '¿Qué rol tenés?', tipo: 'una', opciones: ROLES_P, obligatoria: true, rol: true },
  { id: 'p2', texto: '¿Qué esperabas?', tipo: 'abierta' },
  { id: 'p3', texto: '¿Qué secciones usaron?', tipo: 'varias', opciones: SECC },
  { id: 'p4', texto: '¿Qué tan útil?', tipo: 'escala' },
  { id: 'p5', texto: textoP5 || '¿Por qué no siguieron?', tipo: 'una', opciones: ['El precio', 'Sin tiempo', 'Otro'] },
  { id: 'p8', texto: '¿Podemos contactarte?', tipo: 'sino' },
] });
/* Un link viejo: se congeló antes de la marca `rol` (ninguna pregunta trae la propiedad). */
const plantillaViejaSinRol = () => {
  const p = plantillaA();
  p.preguntas = p.preguntas.map((q) => { const c = Object.assign({}, q); delete c.rol; return c; });
  return p;
};
const plantillaB = () => ({ id: 'b', titulo: 'Tu uso de MotorStats', preguntas: [
  { id: 'p1', texto: '¿Qué rol tenés?', tipo: 'una', opciones: ROLES_P, rol: true },
  { id: 'p2', texto: '¿Cuándo lo usás?', tipo: 'varias', opciones: ['Antes', 'Después'] },
  { id: 'p4', texto: '¿Qué tan útil?', tipo: 'escala' },
] });

const XSS = '<img src=x onerror=alert(1)>';
const links = [
  { id: 'l1', tipo: 'persona', nombre: 'Ana Pérez', plantillaId: 'a', plantilla: plantillaA() },
  { id: 'l2', tipo: 'persona', nombre: 'Beto', plantillaId: 'a', plantilla: plantillaViejaSinRol() },
  { id: 'l3', tipo: 'persona', nombre: 'Sin responder', plantillaId: 'a', plantilla: plantillaA() },
  { id: 'e1', tipo: 'equipo', nombre: 'Contacto Jujuy', clubId: 'jujuy', plantillaId: 'a', plantilla: plantillaA('¿Qué fue lo principal?'), respuestasEquipo: [
    { lugar: 1, nombre: 'Carlos', rol: 'DT principal', fecha: '2026-12-02T10:00:00Z', respuestas: { p2: 'Nada', p3: ['Equipos', 'Post-partido'], p4: 5, p5: 'El precio', p8: 'si' } },
    { lugar: 2, nombre: 'Dora', rol: 'Asistente', fecha: '2026-12-03T10:00:00Z', respuestas: { p2: XSS, p3: ['Equipos'], p4: 4, p5: 'Sin tiempo', p8: 'no' } },
  ] },
  { id: 'e2', tipo: 'equipo', nombre: 'Contacto Reco', clubId: 'reconquista', plantillaId: 'a', plantilla: plantillaA(), respuestasEquipo: [
    { lugar: 1, nombre: 'Eli', rol: 'Analista', fecha: '2026-12-04T10:00:00Z', respuestas: { p2: '=SUMA(1)', p3: ['Informe pre-partido'], p4: 2, p5: 'El precio', p8: 'si' } },
  ] },
  { id: 'b1', tipo: 'persona', nombre: 'Fede', plantillaId: 'b', plantilla: plantillaB() },
  { id: 'eb', tipo: 'equipo', nombre: 'Contacto B', clubId: 'jujuy', plantillaId: 'b', plantilla: plantillaB(), respuestasEquipo: [
    { lugar: 1, nombre: 'Gus', rol: 'DT principal', fecha: '2026-12-05T10:00:00Z', respuestas: { p2: ['Antes'], p4: 3 } },
  ] },
];
const respPersona = {
  l1: { fecha: '2026-12-01T10:00:00Z', respuestas: { p1: 'Entrenador principal', p2: 'Preparar "mejor" los partidos,\ncon video', p3: ['Equipos', 'Informe pre-partido'], p4: 4, p5: 'El precio', p8: 'si' } },
  l2: { fecha: '2026-12-06T10:00:00Z', respuestas: { p1: 'Analista', p2: '+1', p3: ['Equipos'], p4: 3, p5: 'Otro', p8: 'no' } },
  b1: { fecha: '2026-12-07T10:00:00Z', respuestas: { p1: 'Asistente', p2: ['Antes', 'Después'], p4: 5 } },
};

const fs0 = M.filas(links, respPersona);
const A = M.filtrar(fs0, { plantillaId: 'a' });
const B = M.filtrar(fs0, { plantillaId: 'b' });
const pregA = M.preguntasDe(A);
const porId = (id, texto) => pregA.find(q => q.id === id && (!texto || q.texto === texto));

/* ------------------------------------------------------------- FILAS */
seccion('1 · filas: una por respuesta, con el rol canónico');
check('cuenta las filas: 2 de persona con respuesta + 3 de equipo en A, 2 en B', A.length === 5 && B.length === 2 && fs0.length === 7, [A.length, B.length]);
check('el link de persona sin respuesta no genera fila', !fs0.some(x => x.linkId === 'l3'));
check('«Entrenador principal» (persona) y «DT principal» (equipo) cuentan juntos',
  A.filter(x => x.rol === 'DT principal').length === 2 && !fs0.some(x => x.rol === 'Entrenador principal'), A.map(x => x.rol));
check('rolCanonico no toca el resto de los roles', M.rolCanonico('Analista') === 'Analista' && M.rolCanonico('Entrenador principal') === 'DT principal');
check('el link de persona viejo (sin propiedad rol) toma el rol de la pregunta de roles', fs0.find(x => x.linkId === 'l2').rol === 'Analista');
check('la fila de equipo lleva club, nombre del lugar y tipo', (() => { const f = fs0.find(x => x.nombre === 'Carlos'); return f.clubId === 'jujuy' && f.tipo === 'equipo' && f.linkNombre === 'Contacto Jujuy'; })());
check('la fila de persona lleva su nombre, tipo y club vacío', (() => { const f = fs0.find(x => x.linkId === 'l1'); return f.nombre === 'Ana Pérez' && f.tipo === 'persona' && f.clubId === ''; })());
check('sin rol respondido → «Sin rol»', M.filas([{ id: 'x', tipo: 'persona', nombre: 'Z', plantillaId: 'a', plantilla: plantillaA() }], { x: { fecha: '2026-01-01', respuestas: { p2: 'hola' } } })[0].rol === 'Sin rol');

/* ----------------------------------------------------------- PREGUNTAS */
seccion('2 · preguntas: clave id + texto, la del rol afuera, texto cambiado = otra');
check('la pregunta del rol NO está entre las preguntas del resumen', !pregA.some(q => q.id === 'p1'));
check('el texto cambiado entre links son DOS preguntas (p5)', pregA.filter(q => q.id === 'p5').length === 2, pregA.filter(q => q.id === 'p5').map(q => q.texto));
check('las DOS variantes llevan la marca «texto distinto»; las demás preguntas no', pregA.filter(q => q.id === 'p5').every(q => q.textoDistinto === true) && pregA.filter(q => q.id !== 'p5').every(q => !q.textoDistinto && !q.tipoDistinto));
check('las demás preguntas aparecen una sola vez', ['p2', 'p3', 'p4', 'p8'].every(id => pregA.filter(q => q.id === id).length === 1));
check('A y B tienen preguntas distintas', M.preguntasDe(B).some(q => q.id === 'p2' && q.tipo === 'varias') && !M.preguntasDe(B).some(q => q.id === 'p8'));

/* ------------------------------------------------------------- AGREGAR */
seccion('3 · «una»: % y orden de mayor a menor; opciones sin votos en 0');
const p5a = M.agregar(A, porId('p5', '¿Por qué no siguieron?'));
check('n = los que respondieron esa pregunta (Ana, Beto y Eli: 3)', p5a.n === 3, p5a.n);
check('el más votado va primero y el % es sobre n', p5a.opciones[0].opcion === 'El precio' && p5a.opciones[0].conteo === 2 && p5a.opciones[0].pct === 66.7, p5a.opciones[0]);
check('orden de mayor a menor: El precio (2), Otro (1), Sin tiempo (0)', p5a.opciones.map(o => o.opcion).join('|') === 'El precio|Otro|Sin tiempo', p5a.opciones.map(o => o.opcion));
check('la opción sin votos («Sin tiempo») aparece con 0', p5a.opciones.length === 3 && p5a.opciones.some(o => o.conteo === 0));
check('la otra variante de p5 cuenta aparte (Carlos y Dora)', (() => { const x = M.agregar(A, porId('p5', '¿Qué fue lo principal?')); return x.n === 2 && x.opciones.find(o => o.opcion === 'El precio').conteo === 1; })());
check('muestraChica con n < 5', p5a.muestraChica === true && M.agregar(Array(5).fill(A[0]), porId('p8')).muestraChica === false);
check('«sino» sale como Sí / No, con su %', (() => { const x = M.agregar(A, porId('p8')); return x.n === 5 && x.opciones.map(o => o.opcion).sort().join() === 'No,Sí' && x.opciones.find(o => o.opcion === 'Sí').conteo === 3 && x.opciones[0].opcion === 'Sí' && x.opciones[0].pct === 60; })());
check('empate de «una»: gana el orden de las opciones', (() => {
  const q = { id: 'z', texto: 'Z', tipo: 'una', opciones: ['uno', 'dos', 'tres'] };
  const fl = [{ preguntas: [q], respuestas: { z: 'tres' }, rol: 'X' }, { preguntas: [q], respuestas: { z: 'dos' }, rol: 'X' }];
  return M.agregar(fl, q).opciones.map(o => o.opcion).join() === 'dos,tres,uno';
})());

seccion('4 · «varias»: % de personas, no suma 100');
const p3 = M.agregar(A, porId('p3'));
check('n = 5 personas y marca noSuman100', p3.n === 5 && p3.noSuman100 === true);
check('«Equipos» la marcaron 4 de 5 = 80 %', p3.opciones.find(o => o.opcion === 'Equipos').conteo === 4 && p3.opciones.find(o => o.opcion === 'Equipos').pct === 80);
check('los % de «varias» NO suman 100 (suman 140)', Math.round(p3.opciones.reduce((s, o) => s + o.pct, 0)) === 140, p3.opciones.map(o => o.pct));
check('la opción que nadie marcó figura con 0 y la más marcada va primero', p3.opciones[0].opcion === 'Equipos' && p3.opciones.some(o => o.opcion === 'Post-partido' && o.conteo === 1));

seccion('5 · «escala»: distribución, promedio y % de 4-5');
const p4 = M.agregar(A, porId('p4'));
check('distribución 1..5 con los conteos', p4.dist.map(d => d.conteo).join() === '0,1,1,2,1', p4.dist.map(d => d.conteo));
check('promedio con un decimal: (4+3+5+4+2)/5 = 3,6', p4.promedio === 3.6, p4.promedio);
check('% de 4-5 = 3 de 5 = 60', p4.pct45 === 60 && p4.n === 5);
check('una escala sin respuestas: promedio null y 0 %', (() => { const x = M.agregar([], porId('p4')); return x.promedio === null && x.pct45 === 0 && x.n === 0; })());
check('un valor fuera de 1-5 no entra', (() => {
  const q = { id: 'e', texto: 'E', tipo: 'escala' };
  return M.agregar([{ preguntas: [q], respuestas: { e: 9 }, rol: 'X' }, { preguntas: [q], respuestas: { e: 5 }, rol: 'X' }], q).n === 1;
})());

seccion('6 · «abierta»: más nuevas primero, sin vacíos, buscador sin tildes');
const p2 = M.agregar(A, porId('p2'));
check('lista con texto, rol, club, nombre y fecha', p2.abiertas.length === 5 && p2.abiertas[0].texto && 'rol' in p2.abiertas[0] && 'clubId' in p2.abiertas[0] && 'nombre' in p2.abiertas[0] && 'fecha' in p2.abiertas[0]);
check('las más nuevas primero', p2.abiertas[0].texto === '+1' && p2.abiertas[p2.abiertas.length - 1].nombre === 'Ana Pérez', p2.abiertas.map(a => a.nombre));
check('sin respuestas vacías', M.agregar([{ preguntas: [porId('p2')], respuestas: { p2: '   ' }, rol: 'X' }], porId('p2')).abiertas.length === 0);
check('buscar ignora tildes y mayúsculas', M.buscar(p2.abiertas, 'PREPARAR').length === 1 && M.buscar(p2.abiertas, 'prepará').length === 1 && M.buscar(p2.abiertas, 'pérez').length === 0 && M.buscar(p2.abiertas, '').length === 5);

seccion('7 · porRol y la card Rol');
const p5r = M.agregar(A, porId('p5', '¿Por qué no siguieron?'), { porRol: true });
check('porRol: cada opción con su desglose por rol', p5r.opciones[0].porRol['DT principal'] === 1 && p5r.opciones[0].porRol.Analista === 1, p5r.opciones[0].porRol);
check('sin porRol no hay desglose', p5a.opciones[0].porRol === undefined);
const rolC = M.agregarRol(A);
check('la card Rol cuenta DT principal 2, Analista 2 y Asistente 1 (solo los presentes)', rolC.n === 5 && rolC.opciones[0].opcion === 'DT principal' && rolC.opciones[0].conteo === 2 && rolC.opciones[1].conteo === 2 && rolC.opciones.length === 3, rolC.opciones);

/* ------------------------------------------------------------- FILTROS */
seccion('8 · filtros combinados; A y B nunca se mezclan');
check('sin plantilla no devuelve nada', M.filtrar(fs0, {}).length === 0 && M.filtrar(fs0, { clubId: 'jujuy' }).length === 0);
check('A y B no se mezclan ni con el mismo club', M.filtrar(fs0, { plantillaId: 'a', clubId: 'jujuy' }).every(x => x.plantillaId === 'a') && M.filtrar(fs0, { plantillaId: 'b', clubId: 'jujuy' }).length === 1);
check('plantilla + club', M.filtrar(fs0, { plantillaId: 'a', clubId: 'jujuy' }).length === 2);
check('«Sin club» deja las de persona', M.filtrar(fs0, { plantillaId: 'a', clubId: M.SIN_CLUB }).length === 2);
check('plantilla + link', M.filtrar(fs0, { plantillaId: 'a', linkId: 'e2' }).length === 1);
check('plantilla + rol (canónico: pedir «Entrenador principal» trae a los DT)', M.filtrar(fs0, { plantillaId: 'a', rol: 'Entrenador principal' }).length === 2 && M.filtrar(fs0, { plantillaId: 'a', rol: 'DT principal' }).length === 2);
check('plantilla + club + rol + opción', (() => {
  const r = M.filtrar(fs0, { plantillaId: 'a', clubId: 'jujuy', rol: 'DT principal', opcion: { clave: porId('p5', '¿Qué fue lo principal?').clave, valor: 'El precio' } });
  return r.length === 1 && r[0].nombre === 'Carlos';
})());
check('opción de «varias»: filtra por la que marcó', M.filtrar(fs0, { plantillaId: 'a', opcion: { clave: porId('p3').clave, valor: 'Post-partido' } }).length === 1);
check('opción de «sino» y de escala', M.filtrar(fs0, { plantillaId: 'a', opcion: { clave: porId('p8').clave, valor: 'no' } }).length === 2 && M.filtrar(fs0, { plantillaId: 'a', opcion: { clave: porId('p4').clave, valor: '4' } }).length === 2);
check('el texto cambiado no se cruza al filtrar por opción', M.filtrar(fs0, { plantillaId: 'a', opcion: { clave: porId('p5', '¿Qué fue lo principal?').clave, valor: 'El precio' } }).length === 1);
check('opción de la card Rol', M.filtrar(fs0, { plantillaId: 'a', opcion: { clave: M.CLAVE_ROL, valor: 'Analista' } }).length === 2);

/* ----------------------------------------------------------------- CSV */
seccion('9 · CSV: BOM, comillas, saltos, fórmulas y columnas');
const csvA = M.csv(A, pregA);
const lineas = csvA.slice(1).split('\r\n');
check('empieza con BOM UTF-8', csvA.charCodeAt(0) === 0xFEFF);
check('separador «;» (Excel es-AR) y CRLF entre filas: encabezado + 5', lineas.length === 6 && !/(^|[^\r])\n[^"]*$/.test(lineas[0]));
check('columnas fijas + una por pregunta', lineas[0].startsWith('"Fecha";"Nombre";"Rol";"Club";"Link";"Tipo";"¿Qué esperabas?"') && lineas[0].split('";"').length === 6 + pregA.length, lineas[0]);
check('todo campo entre comillas y las dobles escapadas duplicándolas', csvA.indexOf('"Preparar ""mejor"" los partidos,\ncon video"') !== -1);
check('el salto de línea dentro de una respuesta queda dentro de comillas (no parte la fila)', csvA.indexOf('partidos,\ncon video') !== -1);
check('=SUMA(1) neutralizada con apóstrofo', csvA.indexOf('"\'=SUMA(1)"') !== -1 && csvA.indexOf('"=SUMA(1)"') === -1);
check('+1 neutralizada', csvA.indexOf('"\'+1"') !== -1 && csvA.indexOf('"+1"') === -1);
check('-1 y @x neutralizadas (en nombres también)', (() => {
  const f = [{ fecha: '2026-01-01', nombre: '@x', rol: '-1', clubId: '', linkNombre: '\t=1', tipo: 'persona', preguntas: [], respuestas: {} }];
  const c = M.csv(f, []).slice(1);
  return c.indexOf('"\'@x"') !== -1 && c.indexOf('"\'-1"') !== -1 && c.indexOf('"\'\t=1"') !== -1;
})());
check('«sino» como Sí/No y «varias» unidas con «; »', csvA.indexOf('"Equipos; Informe pre-partido"') !== -1 && csvA.indexOf('"Sí"') !== -1 && csvA.indexOf('"No"') !== -1);
check('la celda de una pregunta que el link de esa fila no tenía queda vacía', (() => {
  const c = M.csv(fs0.filter(x => x.linkId === 'e1'), [porId('p5', '¿Por qué no siguieron?')]).slice(1).split('\r\n');
  return c[1].endsWith(';""') && c[2].endsWith(';""');
})());
check('sin filas: solo el encabezado', M.csv([], pregA).slice(1).split('\r\n').length === 1);


seccion('9b · clave con el TIPO, nombre del club y fecha en hora de Argentina');
const filaTipo = (q, v) => ({ preguntas: [q], respuestas: { z: v }, rol: 'X', clubId: '', plantillaId: 'a' });
check('el mismo id y texto con otro TIPO son dos preguntas (una → varias)', (() => {
  const qu = { id: 'z', texto: 'Z', tipo: 'una', opciones: ['x', 'y'] }, qv = { id: 'z', texto: 'Z', tipo: 'varias', opciones: ['x', 'y'] };
  const ps = M.preguntasDe([filaTipo(qu, 'x'), filaTipo(qv, ['x', 'y'])]);
  const cu = M.agregar([filaTipo(qu, 'x'), filaTipo(qv, ['x', 'y'])], ps[0]), cv = M.agregar([filaTipo(qu, 'x'), filaTipo(qv, ['x', 'y'])], ps[1]);
  return ps.length === 2 && ps.every(q => q.tipoDistinto) && !ps.some(q => q.textoDistinto) && cu.n === 1 && cv.n === 1 && cu.opciones.length === 2 && cv.opciones.length === 2 && cu.opciones.find(o => o.opcion === 'x').conteo === 1 && cv.opciones.find(o => o.opcion === 'y').conteo === 1;
})());
check('escala → una: la escala no mete su número como opción fantasma en la «una»', (() => {
  const qe = { id: 'z', texto: 'Z', tipo: 'escala' }, qu = { id: 'z', texto: 'Z', tipo: 'una', opciones: ['a', 'b'] };
  const fl = [filaTipo(qe, 4), filaTipo(qu, 'a')];
  const ps = M.preguntasDe(fl), cu = M.agregar(fl, ps.find(q => q.tipo === 'una')), ce = M.agregar(fl, ps.find(q => q.tipo === 'escala'));
  return ps.length === 2 && cu.opciones.map(o => o.opcion).sort().join() === 'a,b' && cu.n === 1 && ce.n === 1 && ce.promedio === 4;
})());
check('sino → una: el «si» del sino no aparece como opción de la «una»', (() => {
  const qs = { id: 'z', texto: 'Z', tipo: 'sino' }, qu = { id: 'z', texto: 'Z', tipo: 'una', opciones: ['a', 'b'] };
  const fl = [filaTipo(qs, 'si'), filaTipo(qu, 'a')];
  const ps = M.preguntasDe(fl), cu = M.agregar(fl, ps.find(q => q.tipo === 'una')), cs = M.agregar(fl, ps.find(q => q.tipo === 'sino'));
  return cu.opciones.map(o => o.opcion).sort().join() === 'a,b' && cu.n === 1 && cs.n === 1 && cs.opciones.map(o => o.opcion).sort().join() === 'No,Sí';
})());
check('filtrar por opción respeta el tipo: el «a» de la «una» no trae la fila de la «varias»', (() => {
  const qu = { id: 'z', texto: 'Z', tipo: 'una', opciones: ['a', 'b'] }, qv = { id: 'z', texto: 'Z', tipo: 'varias', opciones: ['a', 'b'] };
  const fl = [filaTipo(qu, 'a'), filaTipo(qv, ['a'])];
  return M.filtrar(fl, { plantillaId: 'a', opcion: { clave: M.claveDe(qu), valor: 'a' } }).length === 1;
})());
check('fechaAR: 2026-12-14T01:30Z es 13/12 en Argentina (no 14)', M.fechaAR('2026-12-14T01:30:00Z') === '13/12/2026', M.fechaAR('2026-12-14T01:30:00Z'));
check('fechaAR: a mediodía UTC sigue siendo el mismo día; una fecha sin hora no se corre; inválida → —', M.fechaAR('2026-12-14T12:00:00Z') === '14/12/2026' && M.fechaAR('2026-12-14') === '14/12/2026' && M.fechaAR('') === '—' && M.fechaAR('basura') === '—');
const NOMBRES = { jujuy: 'Jujuy Básquet' };
check('nombreClub: el del catálogo, el id de respaldo y vacío sin club', M.nombreClub('jujuy', NOMBRES) === 'Jujuy Básquet' && M.nombreClub('reconquista', NOMBRES) === 'reconquista' && M.nombreClub('', NOMBRES) === '' && M.nombreClub('jujuy') === 'jujuy');
check('el CSV lleva el NOMBRE del club (y el id si no está en el catálogo)', (() => {
  const c = M.csv(A, pregA, NOMBRES);
  return c.indexOf(';"Jujuy Básquet";') !== -1 && c.indexOf(';"reconquista";') !== -1 && c.indexOf(';"jujuy";') === -1 && M.csv(A, pregA).indexOf(';"jujuy";') !== -1;
})());
check('un clubId «constructor» (o «__proto__») sale tal cual, no una función del prototipo', M.nombreClub('constructor', NOMBRES) === 'constructor' && M.nombreClub('constructor', {}) === 'constructor' && M.nombreClub('__proto__', {}) === '__proto__' && M.nombreClub('toString', NOMBRES) === 'toString');
check('CSV: el encabezado distingue las preguntas que se cuentan aparte (tipo y versión del texto)', (() => {
  const cab = M.csv(A, pregA).slice(1).split('\r\n')[0];
  const qu = { id: 'z', texto: 'Z', tipo: 'una', opciones: ['x', 'y'] }, qv = { id: 'z', texto: 'Z', tipo: 'varias', opciones: ['x', 'y'] };
  const cab2 = M.csv([], M.preguntasDe([filaTipo(qu, 'x'), filaTipo(qv, ['x'])])).slice(1);
  return cab.indexOf('"¿Por qué no siguieron? (versión 1)"') !== -1 && cab.indexOf('"¿Qué fue lo principal? (versión 2)"') !== -1
    && cab2.indexOf('"Z (una)"') !== -1 && cab2.indexOf('"Z (varias)"') !== -1 && cab.indexOf('"¿Qué esperabas?";') !== -1;
})());
check('CSV: la fecha va en hora de Argentina (13/12/2026), no en ISO UTC', (() => {
  const f = [{ fecha: '2026-12-14T01:30:00Z', nombre: 'N', rol: 'R', clubId: '', linkNombre: 'L', tipo: 'persona', preguntas: [], respuestas: {} }];
  const c = M.csv(f, []).slice(1);
  return c.indexOf('\r\n"13/12/2026";"N"') !== -1 && c.indexOf('T01:30') === -1;
})());
check('las abiertas traen el nombre del club, y el filtro sigue siendo por ID', (() => {
  const ab = M.agregar(A, porId('p2'), { clubes: NOMBRES }).abiertas;
  return ab.find(x => x.nombre === 'Carlos').club === 'Jujuy Básquet' && ab.find(x => x.nombre === 'Eli').club === 'reconquista' && ab.find(x => x.nombre === 'Ana Pérez').club === ''
    && M.filtrar(fs0, { plantillaId: 'a', clubId: 'jujuy' }).length === 2 && M.filtrar(fs0, { plantillaId: 'a', clubId: 'Jujuy Básquet' }).length === 0;
})());

/* -------------------------------------------------------- DOM FALSO + UI */
seccion('10 · la sección «Respuestas» contra un DOM falso: arma Resumen y Por persona, y escapa');
const descargas = [], focos = [];
class Nodo {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this._t = ''; this.className = ''; this.parentNode = null; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter(x => x !== c); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener() {}
  focus() { if ('disabled' in this.attrs) return; docFalso.activeElement = this; focos.push(this); }
  querySelector(sel) {
    const pares = [...sel.matchAll(/\[([\w-]+)="((?:[^"\\]|\\.)*)"\]|\[([\w-]+)\]/g)].map(m => [m[1] || m[3], m[2] === undefined ? undefined : m[2].replace(/\\(.)/g, '$1')]);
    let hallado = null;
    this.recorrer((n) => { if (!hallado && n !== this && n.tag !== '#text' && pares.every(([k, v]) => k in n.attrs && (v === undefined || n.attrs[k] === v))) hallado = n; });
    return hallado;
  }
  click() { descargas.push({ nombre: this.download, href: this.href }); }
  set textContent(v) { this.children = []; this._t = String(v); }
  get textContent() { return this._t + this.children.map(c => c.textContent).join(''); }
  recorrer(fn) { fn(this); this.children.forEach(c => c.recorrer(fn)); }
}
class Texto extends Nodo { constructor(t) { super('#text'); this._t = t; } }
const docFalso = { activeElement: null, createElement: (t) => new Nodo(t), createTextNode: (t) => new Texto(t), addEventListener() {}, body: new Nodo('body'), getElementById: () => null };
global.document = docFalso;
const UI = require('./js/sgadd-encuestas-resultadosui.js');
const cont = new Nodo('div');
let lanzo = null;
try { UI.montar(cont, links, respPersona); } catch (e) { lanzo = e; }
check('montar con el fixture no lanza', lanzo === null, lanzo && lanzo.stack);
const tags = (n) => { const l = []; n.recorrer(x => l.push(x.tag)); return l; };
const etiquetas = (n) => { const l = []; n.recorrer(x => { if (x.tag !== '#text') l.push(x); }); return l; };
check('el resumen arma la card «Rol» primero y una card por pregunta', (() => {
  const cards = etiquetas(cont).filter(x => 'data-encr-card' in x.attrs);
  return cards.length === 1 + pregA.length && cards[0].attrs['data-encr-card'] === M.CLAVE_ROL;
})());
check('la plantilla por defecto es la que tiene respuestas (A)', UI._ui.plantillaId === 'a');
check('los números salen ESCRITOS («2 de 5 · 40 %»)', /2 de 5 · 40 %/.test(cont.textContent), cont.textContent.slice(0, 200));
check('las barras son botones con aria-pressed', (() => { const b = etiquetas(cont).filter(x => x.attrs['data-encr'] === 'opcion'); return b.length > 5 && b.every(x => x.tag === 'button' && x.attrs['aria-pressed'] === 'false'); })());
check('aviso de muestra chica visible (todas tienen n < 5 salvo alguna)', /Muestra chica/.test(cont.textContent));
check('la abierta con <img onerror> NO produce un elemento img', !tags(cont).includes('img'));
check('el texto crudo aparece como TEXTO', cont.textContent.indexOf(XSS) !== -1);
check('XSS en el nombre y en el link tampoco crea elementos', (() => {
  const l2 = [{ id: 'x', tipo: 'persona', nombre: '<script>alert(1)</script>', plantillaId: 'a', plantilla: plantillaA() }];
  const c2 = new Nodo('div');
  UI.accion('vista', { v: 'resumen' });
  UI.montar(c2, l2, { x: { fecha: '2026-01-01T00:00:00Z', respuestas: { p1: 'Otro', p2: XSS } } });
  UI.accion('vista', { v: 'persona' });
  const t = tags(c2);
  return !t.includes('img') && !t.includes('script') && c2.textContent.indexOf('<script>alert(1)</script>') !== -1;
})());
UI.montar(cont, links, respPersona);
UI.accion('vista', { v: 'persona' });
check('Por persona: «1 de 5», Anterior deshabilitado y la tarjeta con nombre y club', (() => {
  const pos = etiquetas(cont).find(x => 'data-encr-pos' in x.attrs);
  const ant = etiquetas(cont).find(x => x.attrs['data-encr'] === 'anterior');
  return pos && pos.textContent === '1 de 5' && 'disabled' in ant.attrs && etiquetas(cont).some(x => 'data-encr-persona' in x.attrs);
})());
UI.accion('siguiente');
check('Siguiente avanza: «2 de 5»', etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '2 de 5');
for (let i = 0; i < 10; i++) UI.accion('siguiente');
check('no pasa del último', etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '5 de 5');
UI.accion('vista', { v: 'resumen' });
UI.accion('partir', { valor: true });
check('«Partir por rol» arma la leyenda con el nombre de cada rol escrito', (() => {
  const l = etiquetas(cont).find(x => 'data-encr-leyenda' in x.attrs);
  return l && /DT principal/.test(l.textContent) && /Analista/.test(l.textContent);
})());
UI.accion('partir', { valor: false });
UI.accion('opcion', { clave: porId('p8').clave, valor: 'no', etiqueta: 'No' });
check('tocar una barra filtra y salta a «Por persona», con el chip y sus filas', (() => {
  const chip = etiquetas(cont).find(x => 'data-encr-chip' in x.attrs);
  return UI._ui.vista === 'persona' && chip && /Filtrado por: ¿Podemos contactarte\? = No/.test(chip.textContent)
    && etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '1 de 2';
})());
UI.accion('quitar-opcion');
check('el chip se quita y vuelven todas', UI._ui.opcion === null && etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '1 de 5');
UI.accion('plantilla', { valor: 'b' });
UI.accion('vista', { v: 'resumen' });
check('cambiar a la plantilla B muestra solo lo de B', (() => {
  const cards = etiquetas(cont).filter(x => 'data-encr-card' in x.attrs);
  return cards.length === 1 + M.preguntasDe(B).length && /2 respuestas/.test(cont.textContent);
})());
check('sin respuestas: empty state, sin lanzar', (() => { const c3 = new Nodo('div'); UI.montar(c3, [], {}); return /Todavía no hay respuestas/.test(c3.textContent); })());
check('exportar baja el CSV de lo filtrado con el nombre encuestas-<plantilla>-<fecha>.csv', (() => { UI.montar(cont, links, respPersona); UI.accion('plantilla', { valor: 'a' }); const t = UI.accion('exportar'); return typeof t === 'string' && t.charCodeAt(0) === 0xFEFF && t.split('\r\n').length === 6 && descargas.length === 1 && /^encuestas-a-\d{4}-\d{2}-\d{2}\.csv$/.test(descargas[0].nombre); })());
check('el nombre del archivo lleva la fecha local AAAA-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(UI._hoyLocal()) && /'encuestas-' \+ \(ui\.plantillaId \|\| 'x'\) \+ '-' \+ hoyLocal\(\) \+ '\.csv'/.test(leer('js/sgadd-encuestas-resultadosui.js')));

seccion('10b · club con nombre, rótulos, foco, pestañas y la hora de Argentina');
const CLUBES = { jujuy: 'Jujuy Básquet' };
const todosLosNodos = () => etiquetas(cont);
const sel = (f) => todosLosNodos().find(x => x.tag === 'select' && x.attrs['data-encr-f'] === f);
UI.montar(cont, links, respPersona, CLUBES);
UI.accion('plantilla', { valor: 'a' }); UI.accion('vista', { v: 'resumen' });
const opts = (f) => sel(f).children.map(o => o.textContent);
check('Alcance: «Club · <nombre>» con el nombre del catálogo, el id de respaldo y «Sin club (links individuales)»', (() => {
  const o = opts('alcance');
  return o.includes('Club · Jujuy Básquet') && o.includes('Club · reconquista') && o.includes('Sin club (links individuales)') && o[0] === 'Todas las respuestas';
})());
check('el valor del Alcance sigue siendo el ID (el filtro no cambia)', sel('alcance').children.some(o => o.attrs.value === 'c:jujuy') && !sel('alcance').children.some(o => /Básquet/.test(o.attrs.value)));
check('Plantilla: «A · <título de la plantilla congelada>»', opts('plantilla').join('|') === 'A · Probaste MotorStats|B · Tu uso de MotorStats', opts('plantilla'));
check('las pestañas son dos botones con aria-pressed, sin role tab ni tablist', (() => {
  const v = todosLosNodos().filter(x => x.attrs['data-encr'] === 'vista');
  return v.length === 2 && v.every(x => x.tag === 'button' && 'aria-pressed' in x.attrs && !('role' in x.attrs) && !('aria-selected' in x.attrs))
    && v.find(x => x.attrs['data-v'] === 'resumen').attrs['aria-pressed'] === 'true' && !todosLosNodos().some(x => x.attrs.role === 'tablist' || x.attrs.role === 'tab');
})());
UI.accion('partir', { valor: true });
check('«Partir por rol»: el desglose ESCRITO bajo la barra («DT principal 1 · Asistente 1»)', (() => {
  const d = todosLosNodos().filter(x => 'data-encr-desglose' in x.attrs).map(x => x.textContent);
  return d.includes('DT principal 1 · Asistente 1') && d.every(t => /\d/.test(t));
})());
check('la leyenda de colores por rol aparece UNA sola vez, arriba del Resumen', todosLosNodos().filter(x => 'data-encr-leyenda' in x.attrs).length === 1);
UI.accion('partir', { valor: false });
check('el desglose no aparece sin «Partir por rol»', !todosLosNodos().some(x => 'data-encr-desglose' in x.attrs));
check('las abiertas muestran el club por nombre', /Carlos · DT principal · Jujuy Básquet · 02\/12\/2026/.test(cont.textContent));
check('las dos variantes del texto cambiado llevan el aviso «Texto distinto»', (cont.textContent.match(/Texto distinto/g) || []).length === 2, (cont.textContent.match(/Texto distinto/g) || []).length);
UI.accion('vista', { v: 'persona' });
for (let i = 0; i < 2; i++) UI.accion('siguiente');
check('Por persona: club con nombre y fecha en hora argentina', (() => {
  UI.accion('alcance', { valor: 'c:jujuy' });
  const c2 = new Nodo('div');
  UI.montar(c2, [{ id: 'q', tipo: 'persona', nombre: 'Noche', clubId: 'jujuy', plantillaId: 'a', plantilla: plantillaA() }], { q: { fecha: '2026-12-14T01:30:00Z', respuestas: { p1: 'Otro' } } }, CLUBES);
  UI.accion('alcance', { valor: '' }); UI.accion('vista', { v: 'persona' });
  const t = c2.textContent;
  UI.montar(cont, links, respPersona, CLUBES);
  return /Otro · Jujuy Básquet · 13\/12\/2026/.test(t);
})());
UI.montar(cont, links, respPersona, CLUBES);
UI.accion('alcance', { valor: '' }); UI.accion('plantilla', { valor: 'a' }); UI.accion('vista', { v: 'resumen' });
check('FOCO: cambiar un select repinta y el foco vuelve a ESE select', (() => {
  const viejo = sel('alcance'); viejo.focus();
  UI.accion('alcance', { valor: 'c:jujuy' });
  const nuevo = sel('alcance');
  return nuevo !== viejo && docFalso.activeElement === nuevo && nuevo.attrs['data-encr-f'] === 'alcance';
})());
UI.accion('alcance', { valor: '' });
check('FOCO: el checkbox «Partir por rol» y el select de rol conservan el foco', (() => {
  const c = todosLosNodos().find(x => x.attrs['data-encr-f'] === 'partir'); c.focus();
  UI.accion('partir', { valor: true });
  const ok1 = docFalso.activeElement && docFalso.activeElement.attrs['data-encr-f'] === 'partir' && docFalso.activeElement !== c;
  UI.accion('partir', { valor: false });
  sel('rol').focus(); UI.accion('rol', { valor: 'Asistente' });
  const ok2 = docFalso.activeElement === sel('rol'); UI.accion('rol', { valor: '' });
  return ok1 && ok2;
})());
check('FOCO: tocar una barra salta a «Por persona» y el foco va al chip «Filtrado por…»', (() => {
  const b = todosLosNodos().find(x => x.attrs['data-encr'] === 'opcion' && x.attrs['data-clave'] === porId('p8').clave && x.attrs['data-valor'] === 'no'); b.focus();
  UI.accion('opcion', { clave: b.attrs['data-clave'], valor: 'no', etiqueta: 'No' });
  return UI._ui.vista === 'persona' && 'data-encr-chip' in docFalso.activeElement.attrs && docFalso.activeElement.attrs.tabindex === '-1';
})());
check('FOCO: «Siguiente» no pierde el foco al repintar', (() => {
  UI.accion('quitar-opcion');
  const sg = todosLosNodos().find(x => x.attrs['data-encr'] === 'siguiente'); sg.focus();
  UI.accion('siguiente');
  const n = docFalso.activeElement;
  return n !== sg && n.attrs['data-encr'] === 'siguiente' && etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '2 de 5';
})());
check('FOCO: quitar el chip deja el foco en la pestaña activa', (() => {
  UI.accion('opcion', { clave: porId('p8').clave, valor: 'si', etiqueta: 'Sí' });
  UI.accion('quitar-opcion');
  return docFalso.activeElement.attrs['data-encr'] === 'vista' && docFalso.activeElement.attrs['data-v'] === 'persona';
})());
check('FOCO: «Siguiente» en la última pasa a «Anterior» y «Anterior» en la primera pasa a «Siguiente» (un disabled no recibe foco)', (() => {
  UI.montar(cont, links, respPersona, CLUBES);
  UI.accion('alcance', { valor: '' }); UI.accion('plantilla', { valor: 'a' }); UI.accion('vista', { v: 'persona' });
  const nodo = (a) => etiquetas(cont).find(x => x.attrs['data-encr'] === a);
  for (let i = 0; i < 3; i++) UI.accion('siguiente');
  nodo('siguiente').focus();
  UI.accion('siguiente');
  const enUltima = etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '5 de 5' && 'disabled' in nodo('siguiente').attrs && docFalso.activeElement === nodo('anterior');
  for (let i = 0; i < 3; i++) UI.accion('anterior');
  nodo('anterior').focus();
  UI.accion('anterior');
  const enPrimera = etiquetas(cont).find(x => 'data-encr-pos' in x.attrs).textContent === '1 de 5' && 'disabled' in nodo('anterior').attrs && docFalso.activeElement === nodo('siguiente');
  return enUltima && enPrimera;
})());
check('FOCO: con una sola respuesta los dos botones quedan disabled y el foco va al «1 de 1»', (() => {
  etiquetas(cont).find(x => x.attrs['data-encr'] === 'siguiente').focus();
  UI.accion('alcance', { valor: 'l:e2' });
  const pos = etiquetas(cont).find(x => 'data-encr-pos' in x.attrs);
  const ok = pos.textContent === '1 de 1' && docFalso.activeElement === pos && pos.attrs.tabindex === '-1';
  UI.accion('alcance', { valor: '' });
  return ok;
})());
delete global.document;

/* ------------------------------------------------------------- CABLEADO */
seccion('11 · cableado, aislamiento y reglas del repo');
const idx = leer('index.html');
const iAdm = idx.indexOf('sgadd-encuestas-admin.js?v=416'), iMot = idx.indexOf('sgadd-encuestas-resultados.js?v=416'), iUi = idx.indexOf('sgadd-encuestas-resultadosui.js?v=416');
check('index.html carga el motor y la UI después del admin, con ?v=416', iAdm > 0 && iMot > iAdm && iUi > iMot);
check('el motor es PURO: sin document, window, fetch ni require', !/\b(document|window|fetch|require)\b/.test(leer('js/sgadd-encuestas-resultados.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
const srcUi = leer('js/sgadd-encuestas-resultadosui.js').replace(/\/\*[\s\S]*?\*\//g, '');
check('la UI no arma HTML con datos: ni innerHTML ni insertAdjacentHTML ni document.write', !/innerHTML|insertAdjacentHTML|document\.write/.test(srcUi));
check('la UI no usa handlers inline (onclick=) ni window.prompt', !/\bon[a-z]+\s*=\s*["']/.test(srcUi) && !/prompt\(/.test(srcUi));
check('el bloque de Encuestas tiene el botón «Respuestas» y no rompe «Ver respuesta»', /data-enc="resultados"/.test(leer('js/sgadd-encuestas-admin.js')) && /data-enc="ver"/.test(leer('js/sgadd-encuestas-admin.js')));
check('este test no requiere server/ ni toca red ni KV', !/require\(['"]\.\/server/.test(leer('test-encuestas-resultados.js').split('\n').filter(l => !/^\s*check\(/.test(l)).join('\n')));
check('el punto 191 está en CLAUDE.md y en su doc', /191/.test(leer('CLAUDE.md')) && /test-encuestas-resultados\.js/.test(leer('CLAUDE.md')) && /191/.test(leer('docs/claude/auth-landing-demo.md')));

console.log('\n' + '═'.repeat(70));
console.log(mal ? '✗ ' + mal + ' FALLARON de ' + (ok + mal) : '✓ ' + ok + ' tests · todos verdes');
process.exit(mal ? 1 : 0);
