/* =====================================================================
   test-encuestas.js · LAS ENCUESTAS A CLIENTES (punto 189)

   Un link por persona que SOLO abre la encuesta: el motor, las rutas con los
   handlers de verdad, que el código nunca se canjee por un token, la
   respuesta única, la plantilla congelada, la página `encuesta.html` y el
   render compartido. KV FALSO en todas las llamadas (`deps.kv`) y, además, el
   módulo `server/lib/kv.js` reemplazado: si algo toca el KV real, un check falla.

     node test-encuestas.js
   ===================================================================== */
'use strict';
require('./server/lib/env.js').cargar();
const fs = require('fs');
const path = require('path');
const http = require('http');

let ok = 0, mal = 0;
function check(nombre, cond, detalle) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (detalle !== undefined ? '  → ' + JSON.stringify(detalle) : '')); }
}
function seccion(t) { console.log('\n' + t + '\n' + '─'.repeat(70)); }
const leer = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

/* ------------------------------ el KV REAL, reemplazado: cualquier uso falla */
const kvReal = require('./server/lib/kv.js');
const usosReales = [];
['leer', 'escribir', 'borrar', 'leerHash', 'leerCampos', 'escribirCampos', 'comando'].forEach((fn) => {
  kvReal[fn] = async () => { usosReales.push(fn); return fn === 'leer' ? { valor: null, error: null } : (fn === 'leerHash' || fn === 'leerCampos' ? {} : null); };
});
kvReal.configurado = () => true;

const { kvMemoria } = require('./server/lib/kv-memoria.js');
const MEM = kvMemoria();
/* `padron`: el padrón de clientes lo lee `staffPorClub` con el kv REAL salvo que se
   inyecte (como `d.padron` en las rutas de ciclos): acá va vacío para que nada salga a Upstash. */
const deps = { kv: MEM, padron: {} };
/* OJO: acá NO se agrega ningún comando al KV falso. Si el código de encuestas usa uno que
   kv-memoria.js no implementa, el test tiene que romper (así se coló el HKEYS en la vuelta 1). */

const E = require('./server/lib/encuestas.js');
const C = require('./server/lib/cortesias.js');
const R = require('./server/rutas/encuestas.js');
const auth = require('./server/lib/auth.js');
const WHATSAPP_MS = require('./server/lib/mail-plantillas.js').WHATSAPP;

const tokAdmin = auth.firmarToken({ email: 'freytesgn@gmail.com' }, { expiraEn: '1h' });
const tokCliente = auth.firmarToken({ email: 'dt@ejemplo.com', club: 'boca', equipoAsignado: 'BOCA', plan: 'PLATA' }, { expiraEn: '1h' });
const pedido = (tok, body, query) => ({ headers: tok ? { authorization: 'Bearer ' + tok } : {}, params: {}, body: body || {}, query: query || {} });
const NUM = '5491100000000';

/* Ninguna llamada puede salir a Upstash: sin credenciales en el entorno,
   `configurado()` da false y `comando` (reemplazado arriba) no existe de verdad. */
Object.keys(process.env).filter(k => /UPSTASH|KV_REST/i.test(k)).forEach(k => { delete process.env[k]; });

(async () => {
  /* ===================================================== 1 · plantillas */
  seccion('1 · La validación de plantillas');
  const A = E.plantillasDeArranque()[0], B = E.plantillasDeArranque()[1];
  check('A es válida y tiene 8 preguntas', E.validarPlantilla(A).ok && A.preguntas.length === 8);
  check('B es válida y tiene 7 preguntas', E.validarPlantilla(B).ok && B.preguntas.length === 7);
  check('B no habla de precio ni de modalidad', !/precio|\$|modalidad/i.test(JSON.stringify(B)));
  check('A y B no llevan nombres de clientes ni números', !/\d{9,}/.test(JSON.stringify([A, B])));
  check('A conserva el texto exacto de la intro', A.intro.indexOf('Son 8 preguntas, se contesta en 3 minutos') !== -1);
  const base = { id: 'x', titulo: 'T', intro: '', gracias: 'G', preguntas: [{ id: 'p1', texto: 'Hola', tipo: 'abierta', obligatoria: true }] };
  const val = (cambios) => E.validarPlantilla(Object.assign({}, base, cambios));
  check('una plantilla mínima es válida', val({}).ok);
  check('sin título no', !val({ titulo: '' }).ok);
  check('sin preguntas no', !val({ preguntas: [] }).ok);
  check('21 preguntas no (tope 20)', !val({ preguntas: Array.from({ length: 21 }, (_, i) => ({ texto: 'q' + i, tipo: 'abierta' })) }).ok);
  check('20 preguntas sí', val({ preguntas: Array.from({ length: 20 }, (_, i) => ({ texto: 'q' + i, tipo: 'abierta' })) }).ok);
  check('un texto de 301 caracteres no (rechaza, no recorta)', !val({ preguntas: [{ texto: 'x'.repeat(301), tipo: 'abierta' }] }).ok);
  check('un texto de 300 sí', val({ preguntas: [{ texto: 'x'.repeat(300), tipo: 'abierta' }] }).ok);
  check('un tipo desconocido no', !val({ preguntas: [{ texto: 'q', tipo: 'magia' }] }).ok);
  check('«una» con 1 opción no', !val({ preguntas: [{ texto: 'q', tipo: 'una', opciones: ['solo'] }] }).ok);
  check('«varias» sin opciones no', !val({ preguntas: [{ texto: 'q', tipo: 'varias' }] }).ok);
  check('13 opciones no (tope 12)', !val({ preguntas: [{ texto: 'q', tipo: 'una', opciones: Array.from({ length: 13 }, (_, i) => 'o' + i) }] }).ok);
  check('12 opciones sí', val({ preguntas: [{ texto: 'q', tipo: 'una', opciones: Array.from({ length: 12 }, (_, i) => 'o' + i) }] }).ok);
  check('las opciones repetidas cuentan una vez', !val({ preguntas: [{ texto: 'q', tipo: 'una', opciones: ['a', 'a'] }] }).ok);
  check('las marcas de HTML se limpian del texto', val({ titulo: '<b>Hola</b>' }).plantilla.titulo.indexOf('<') === -1);
  check('un id de plantilla con espacios no', !val({ id: 'a b' }).ok);

  /* ============================================ 2 · crear link, huella */
  seccion('2 · Crear un link: huella, nunca el código');
  const sem = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'sembrar' }), deps);
  check('el admin siembra A y B', sem.status === 200 && sem.body.sembradas === 2, sem.body);
  const sem2 = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'sembrar' }), deps);
  check('sembrar otra vez no pisa nada', sem2.status === 200 && sem2.body.sembradas === 0);
  const crear = (x, tok) => R.manejarEncuestasEscribir(pedido(tok === undefined ? tokAdmin : tok, Object.assign({ accion: 'crearLink', plantillaId: 'a', nombre: 'Juan Prueba', whatsapp: NUM, dias: 14, nota: 'nota interna' }, x)), deps);
  check('sin nombre no hay link', (await crear({ nombre: '' })).status === 400);
  check('sin WhatsApp no hay link', (await crear({ whatsapp: '' })).status === 400);
  check('una plantilla inexistente no', (await crear({ plantillaId: 'zzz' })).status === 400);
  check('vigencia 0 y 61 no', (await crear({ dias: 0 })).status === 400 && (await crear({ dias: 61 })).status === 400);
  const cr = await crear({});
  check('el admin crea el link', cr.status === 200 && cr.body.link && cr.body.mensaje && cr.body.whatsappUrl, cr.body);
  const codigo = decodeURIComponent(/[?&]e=([^&]+)/.exec(cr.body.link)[1]);
  const id = cr.body.registro.id;
  check('el código tiene 32 o más caracteres', codigo.length >= 32, codigo.length);
  check('el link apunta a encuesta.html?e=<código>', /^https:\/\/[^/]+\/encuesta\.html\?e=/.test(cr.body.link) && cr.body.link.indexOf(codigo) !== -1);
  const todoKV = JSON.stringify(MEM.hashes);
  check('ningún valor del KV contiene el código', todoKV.indexOf(codigo) === -1);
  check('queda la huella sha256', todoKV.indexOf(E.huella(codigo)) !== -1 && /^[0-9a-f]{64}$/.test(E.huella(codigo)));
  check('la respuesta del admin no trae la huella', !('huella' in cr.body.registro));
  check('vence a las 23:59 de Argentina', /T23:59:59\.999-03:00$/.test(cr.body.registro.vence));
  check('vigencia por defecto de 14 días', E.normalizarDias(undefined) === 14 && E.normalizarDias(60) === 60 && !E.normalizarDias(61));
  check('la lista de admin trae el link con su estado', (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.some(l => l.id === id && l.estadoEfectivo === 'enviado'));
  check('la lista de admin no trae huellas', JSON.stringify((await R.manejarEncuestas(pedido(tokAdmin), deps)).body).indexOf(E.huella(codigo)) === -1);

  /* ==================================================== 3 · ver (puerta) */
  seccion('3 · «ver» devuelve solo lo mínimo');
  const ver = (c) => R.manejarEncuestaVer(pedido(null, { codigo: c }), deps);
  const v1 = await ver(codigo);
  check('con el código correcto: 200', v1.status === 200 && v1.body.ok === true, v1.body);
  const CLAVES = ['gracias', 'intro', 'ok', 'preguntas', 'saludo', 'titulo'];
  check('la lista EXACTA de claves', JSON.stringify(Object.keys(v1.body).sort()) === JSON.stringify(CLAVES), Object.keys(v1.body));
  check('saluda por el primer nombre', v1.body.saludo === 'Hola, Juan');
  const crudo = JSON.stringify(v1.body);
  check('sin WhatsApp, nota, huella, id interno ni respuestas', crudo.indexOf(NUM) === -1 && crudo.indexOf('nota interna') === -1
    && crudo.indexOf(E.huella(codigo)) === -1 && crudo.indexOf(id) === -1 && !/"(respuestas|huella|whatsapp|nombre|nota|linkId)":/.test(crudo));
  check('cada pregunta lleva solo id, texto, tipo, obligatoria y opciones', v1.body.preguntas.every(q => Object.keys(q).every(k => ['id', 'texto', 'tipo', 'obligatoria', 'opciones'].indexOf(k) !== -1)));
  const ab = (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.find(l => l.id === id);
  check('la primera apertura marca «abierto»', ab.estado === 'abierto' && !!ab.abierto);
  const t0 = ab.abierto;
  await ver(codigo);
  check('y se marca una sola vez', (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.find(l => l.id === id).abierto === t0);

  /* ================================================ 4 · códigos que no */
  seccion('4 · Códigos malos, vencidos, revocados y regenerados');
  const inex = await ver('x'.repeat(40));
  check('un código inventado: ENCUESTA_INEXISTENTE sin datos', inex.status === 404 && inex.body.codigo === 'ENCUESTA_INEXISTENTE' && !('titulo' in inex.body) && !('preguntas' in inex.body), inex.body);
  check('un código de forma inválida también', (await ver('corto')).body.codigo === 'ENCUESTA_INEXISTENTE' && (await ver(undefined)).body.codigo === 'ENCUESTA_INEXISTENTE');
  check('el error lleva el WhatsApp de MotorStats y nada más de contacto', inex.body.whatsapp === WHATSAPP_MS && JSON.stringify(inex.body).indexOf(NUM) === -1);
  /* vencido: se reescribe la fecha en el KV falso */
  const reg = (await E.leerLink(id, deps));
  await E.guardarLink(Object.assign({}, reg, { vence: '2020-01-01T23:59:59.999-03:00' }), deps);
  const venc = await ver(codigo);
  check('vencido: ENCUESTA_VENCIDA sin datos', venc.status === 410 && venc.body.codigo === 'ENCUESTA_VENCIDA' && !('titulo' in venc.body), venc.body);
  const rVenc = await R.manejarEncuestaResponder(pedido(null, { codigo: codigo, respuestas: {} }), deps);
  check('vencido: responder también lo corta', rVenc.status === 410);
  await E.guardarLink(reg, deps);
  check('con la fecha vuelta a la normalidad, abre', (await ver(codigo)).status === 200);
  const rev = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: id }), deps);
  check('el admin revoca', rev.status === 200 && rev.body.registro.estadoEfectivo === 'revocado');
  const vr = await ver(codigo);
  check('revocado: contesta como inexistente (no confirma que existió)', vr.status === 404 && vr.body.codigo === 'ENCUESTA_INEXISTENTE');
  const reg2 = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: id }), deps);
  const codigo2 = decodeURIComponent(/[?&]e=([^&]+)/.exec(reg2.body.link)[1]);
  check('regenerar devuelve un link y un código nuevos', reg2.status === 200 && codigo2 !== codigo && codigo2.length >= 32);
  check('el código viejo ya no sirve', (await ver(codigo)).body.codigo === 'ENCUESTA_INEXISTENTE');
  check('el nuevo sí', (await ver(codigo2)).status === 200);
  check('regenerar tampoco guarda el código', JSON.stringify(MEM.hashes).indexOf(codigo2) === -1);

  /* ========================================================= 5 · responder */
  seccion('5 · «responder»: valida, una sola vez');
  const resp = (c, r) => R.manejarEncuestaResponder(pedido(null, { codigo: c, respuestas: r }), deps);
  const buena = { p1: 'Analista', p2: 'Preparar rivales', p3: ['Equipos', 'Jugadores'], p4: 4, p5: 'El precio', p6: 'Más cosas', p7: 'Por mes', p8: 'si' };
  check('una opción inventada se rechaza', (await resp(codigo2, Object.assign({}, buena, { p1: 'Presidente' }))).status === 400);
  check('una escala de 6 se rechaza', (await resp(codigo2, Object.assign({}, buena, { p4: 6 }))).status === 400);
  check('una escala de 0 se rechaza', (await resp(codigo2, Object.assign({}, buena, { p4: 0 }))).status === 400);
  check('una obligatoria vacía se rechaza', (await resp(codigo2, Object.assign({}, buena, { p2: '' }))).status === 400);
  check('una obligatoria que falta se rechaza', (await resp(codigo2, (() => { const x = Object.assign({}, buena); delete x.p8; return x; })())).status === 400);
  check('un texto de 5000 caracteres se rechaza', (await resp(codigo2, Object.assign({}, buena, { p2: 'x'.repeat(5000) }))).status === 400);
  check('una opción inventada en «varias» se rechaza', (await resp(codigo2, Object.assign({}, buena, { p3: ['Equipos', 'Nada'] }))).status === 400);
  check('un «sí/no» raro se rechaza', (await resp(codigo2, Object.assign({}, buena, { p8: 'quizás' }))).status === 400);
  check('una pregunta que no existe se rechaza', (await resp(codigo2, Object.assign({}, buena, { p99: 'x' }))).status === 400);
  check('sin respuestas se rechaza', (await resp(codigo2, null)).status === 400);
  check('con todo lo rechazado, no se escribió nada', !MEM.hashes[E.CLAVE_RESPUESTAS] || !Object.keys(MEM.hashes[E.CLAVE_RESPUESTAS]).length);
  const primera = await resp(codigo2, buena);
  check('la primera respuesta válida: 200', primera.status === 200 && primera.body.ok === true, primera.body);
  check('el acuse no devuelve las respuestas', JSON.stringify(Object.keys(primera.body).sort()) === '["gracias","ok"]');
  const segunda = await resp(codigo2, buena);
  check('la segunda: 409 (HSETNX)', segunda.status === 409 && segunda.body.codigo === 'ENCUESTA_RESPONDIDA', segunda.body);
  check('se usó HSETNX', MEM.ops.indexOf('HSETNX') !== -1);
  const vOtra = await ver(codigo2);
  check('después, «ver» da ENCUESTA_RESPONDIDA sin datos', vOtra.status === 409 && vOtra.body.codigo === 'ENCUESTA_RESPONDIDA' && !('titulo' in vOtra.body));
  const guard = JSON.parse(MEM.hashes[E.CLAVE_RESPUESTAS][id]);
  check('quedó UNA respuesta, normalizada', Object.keys(MEM.hashes[E.CLAVE_RESPUESTAS]).length === 1 && guard.respuestas.p4 === 4 && guard.respuestas.p3.length === 2);
  /* dos a la vez */
  const c2 = (await crear({ nombre: 'Ana Doble' })).body;
  const cod2 = decodeURIComponent(/[?&]e=([^&]+)/.exec(c2.link)[1]);
  const [r1, r2] = await Promise.all([resp(cod2, buena), resp(cod2, buena)]);
  check('dos POST a la vez: uno 200 y el otro 409', [r1.status, r2.status].sort().join() === '200,409', [r1.status, r2.status]);
  check('un respondido no se regenera', (await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: c2.registro.id }), deps)).status === 409);
  const listaF = (await R.manejarEncuestas(pedido(tokAdmin), deps)).body;
  check('el admin ve el link como respondido y la respuesta', listaF.links.find(l => l.id === id).estadoEfectivo === 'respondido' && !!listaF.respuestas[id]);
  check('la respuesta del admin trae la plantilla congelada para leerla', listaF.links.find(l => l.id === id).plantilla.preguntas.length === 8);

  /* ============================================ 6 · plantilla congelada */
  seccion('6 · Editar la plantilla no cambia lo que ya se mandó');
  const c3 = (await crear({ nombre: 'Beto Congelado', plantillaId: 'b' })).body;
  const cod3 = decodeURIComponent(/[?&]e=([^&]+)/.exec(c3.link)[1]);
  const antes = (await ver(cod3)).body;
  const editada = JSON.parse(JSON.stringify(B));
  editada.titulo = 'OTRO TÍTULO'; editada.preguntas = editada.preguntas.slice(0, 2);
  const gp = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'guardarPlantilla', plantilla: editada }), deps);
  check('el admin guarda la plantilla editada', gp.status === 200);
  check('una plantilla inválida se rechaza', (await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'guardarPlantilla', plantilla: Object.assign({}, editada, { preguntas: [] }) }), deps)).status === 400);
  const despues = (await ver(cod3)).body;
  check('el link ya generado ve lo que se le mandó', despues.titulo === 'Tu uso de MotorStats' && despues.preguntas.length === 7 && JSON.stringify(antes) === JSON.stringify(despues));
  const nuevoLink = (await crear({ nombre: 'Carla Nueva', plantillaId: 'b' })).body;
  const vNuevo = await ver(decodeURIComponent(/[?&]e=([^&]+)/.exec(nuevoLink.link)[1]));
  check('un link nuevo ve la plantilla editada', vNuevo.body.titulo === 'OTRO TÍTULO' && vNuevo.body.preguntas.length === 2);
  const okCongelado = await resp(cod3, { p1: 'Analista', p2: ['Antes del partido'], p3: ['Equipos'], p4: 5, p5: 'Nada' });
  check('responde contra la copia congelada (7 preguntas)', okCongelado.status === 200, okCongelado.body);

  /* ======================================================== 7 · rutas admin */
  seccion('7 · Las rutas de admin exigen ADMIN');
  const GETs = [['GET', () => R.manejarEncuestas], ['POST', () => R.manejarEncuestasEscribir]];
  for (const [m, f] of GETs) {
    const h = f();
    const sin = await h(pedido(null, { accion: 'sembrar' }), deps);
    const cli = await h(pedido(tokCliente, { accion: 'sembrar' }), deps);
    const cod = await h(pedido(codigo2, { accion: 'sembrar' }), deps);
    check(m + ' sin token: 401', sin.status === 401);
    check(m + ' con token de cliente: 403', cli.status === 403);
    check(m + ' con el código de la encuesta como Bearer: 401', cod.status === 401);
  }
  check('un cliente no crea links', (await crear({}, tokCliente)).status === 403);
  check('una acción desconocida: 400', (await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'borrarTodo' }), deps)).status === 400);

  /* ======================================== 8 · el router: el código no abre nada */
  seccion('8 · Ninguna ruta acepta el código como Bearer');
  const { crearApp } = require('./server/app.js');
  const cfg = require('./server/lib/config.js').entorno();
  const app = crearApp({ entorno: Object.assign({}, cfg, { origenes: [], rateMax: 100000 }), deps: deps });
  const rutas = (app._router || app.router).stack.filter(l => l.route).map(l => ({ m: Object.keys(l.route.methods)[0].toUpperCase(), p: l.route.path }));
  const concreta = (p) => p.replace(/:[A-Za-z]+/g, 'x');
  const enc = rutas.filter(r => /encuesta/.test(r.p));
  check('hay exactamente 4 rutas de encuesta registradas', enc.length === 4, enc);
  /* Públicas de siempre: no exigen token (o son telemetría con efectos que este
     test no debe disparar). */
  const PUBLICAS = ['GET /api/v1/salud', 'POST /api/v1/login', 'POST /api/v1/clave', 'POST /api/v1/pase/consultar', 'POST /api/v1/pase/canjear',
    'POST /api/v1/pase/solicitar', 'POST /api/v1/pase/actividad', 'POST /api/v1/medicion', 'POST /api/v1/encuesta/ver', 'POST /api/v1/encuesta/responder'];
  const servidor = http.createServer(app);
  await new Promise(r => servidor.listen(0, '127.0.0.1', r));
  const puerto = servidor.address().port;
  const pegar = async (r, bearer) => {
    const res = await fetch('http://127.0.0.1:' + puerto + concreta(r.p), { method: r.m,
      headers: Object.assign({ 'Content-Type': 'application/json' }, bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      body: r.m === 'POST' ? JSON.stringify({ codigo: bearer || '', accion: 'sembrar' }) : undefined });
    return res.status;
  };
  let raros = [];
  for (const r of rutas) {
    const k = r.m + ' ' + r.p;
    if (PUBLICAS.indexOf(k) !== -1) continue;
    const conCodigo = await pegar(r, codigo2), sinToken = await pegar(r, null);
    /* Los crons se autentican con CRON_SECRET: sin él configurado contestan 503, cerrados igual. */
    const cerrada = [401, 403].indexOf(conCodigo) !== -1 || (/^\/api\/cron\//.test(r.p) && conCodigo === 503);
    if (!(cerrada && conCodigo === sinToken)) raros.push({ ruta: k, conCodigo: conCodigo, sinToken: sinToken });
  }
  check('con el código como Bearer, las ' + (rutas.length - PUBLICAS.length) + ' rutas restantes dan 401/403 (503 los crons sin secreto), igual que sin token', raros.length === 0, raros);
  const sinTokenEnc = {};
  for (const r of enc) sinTokenEnc[r.m + ' ' + r.p] = await pegar(r, null);
  const abiertas = Object.keys(sinTokenEnc).filter(k => [401, 403].indexOf(sinTokenEnc[k]) === -1).sort();
  check('las únicas rutas de encuesta sin token son «ver» y «responder»', JSON.stringify(abiertas) === JSON.stringify(['POST /api/v1/encuesta/responder', 'POST /api/v1/encuesta/ver']), sinTokenEnc);
  /* El código tampoco se vuelve una sesión: ver/responder nunca devuelven token. */
  const porHttp = await fetch('http://127.0.0.1:' + puerto + '/api/v1/encuesta/ver', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: codigo2 }) });
  check('«ver» por HTTP: sin Set-Cookie ni token en el cuerpo', !porHttp.headers.get('set-cookie') && !/token|jwt/i.test(await porHttp.text()));
  const largo = await fetch('http://127.0.0.1:' + puerto + '/api/v1/encuesta/responder', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo: 'x'.repeat(40), respuestas: { p2: 'y'.repeat(30000) } }) });
  check('«responder» acepta un cuerpo de hasta 48 KB (20 abiertas de 1000) y lo contesta el handler, no el parser', largo.status === 404, largo.status);
  servidor.close();
  /* El token de cortesía tampoco abre las rutas de encuesta (lista blanca) */
  const pase = { torneo: 'lnb', zona: 'lnb-unica', equipo: 'BOCA JUNIORS', pbp: true };
  check('un pase de cortesía no abre ninguna ruta de encuesta', !C.rutaPermitida('POST', '/api/v1/encuesta/ver', {}, pase)
    && !C.rutaPermitida('POST', '/api/v1/encuesta/responder', {}, pase) && !C.rutaPermitida('GET', '/api/v1/encuestas', {}, pase) && !C.rutaPermitida('POST', '/api/v1/encuestas', {}, pase));

  /* ============================================================ 9 · página */
  seccion('9 · encuesta.html, el render y la puerta');
  const html = leer('encuesta.html'), puerta = leer('js/sgadd-encuesta-puerta.js'), render = leer('js/sgadd-encuesta-render.js');
  check('no referencia los módulos de la app ni el panel ni Chart.js', !/sgadd-data|sgadd-core|sgadd-app|sgadd-club|index\.html|chart(\.js|\.umd)|tailwind/i.test(html));
  check('solo carga dos scripts propios', (html.match(/<script\b/g) || []).length === 2 && /sgadd-encuesta-render\.js/.test(html) && /sgadd-encuesta-puerta\.js/.test(html));
  check('no tiene scripts inline', !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
  const csp = (/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html) || [])[1] || '';
  check('tiene CSP por meta', !!csp);
  check('la CSP: default-src self, script-src self, sin unsafe-eval', /default-src 'self'/.test(csp) && /script-src 'self'(;|$)/.test(csp) && csp.indexOf('unsafe-eval') === -1 && !/script-src[^;]*unsafe-inline/.test(csp));
  check('la CSP: connect-src solo la API (y localhost)', /connect-src https:\/\/estadisticas-backend\.vercel\.app http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*(;|$)/.test(csp), csp);
  check('tiene noindex', /<meta name="robots" content="[^"]*noindex/.test(html));
  check('usa la paleta del logo (noche, panel, celeste, oro)', /#0A1930/i.test(html) && /#15315C/i.test(render) && /#7BB5DA/i.test(html) && /#F8AC2F/i.test(render));
  check('no usa naranja ni grises slate', !/orange|#f97316|slate|#64748b|#94a3b8/i.test(html + render));
  check('Barlow Condensed, el logo y @motorstats.ar', /Barlow\+Condensed/.test(html) && /motorlogo-128\.png/.test(html) && /@motorstats\.ar/.test(html));
  check('el logo y el ícono existen', fs.existsSync(path.join(__dirname, 'logos/motorlogo-128.png')) && fs.existsSync(path.join(__dirname, 'icons/app-192.png')));
  check('mobile first: viewport', /name="viewport"/.test(html));
  const puertaSinCom = puerta.replace(/\/\*[\s\S]*?\*\//g, '');
  check('el código QUEDA en la URL: no hay replaceState ni pushState (decisión: el navegador de WhatsApp recarga)', !/replaceState|pushState|location\.(replace|assign)/.test(puertaSinCom));
  /* Punto 190: la puerta SÍ usa localStorage, pero para el borrador del equipo y el id de dispositivo;
     el código nunca (ver la sección 17, que lo prueba corriendo la puerta). */
  check('el código no va a storage ni a cookies (storage solo para borrador y dispositivo; sin cookies, sessionStorage ni indexedDB)', !/sessionStorage|document\.cookie|indexedDB/.test(puertaSinCom) && (puertaSinCom.match(/(?:get|set|remove)Item\([^)]*\)/g) || []).every(c => !/codigo/i.test(c)));
  check('la página tiene Referrer-Policy no-referrer por meta', /<meta name="referrer" content="no-referrer"/.test(html));
  check('el motivo del código en la URL quedó comentado', /EL CÓDIGO QUEDA EN LA URL/.test(puerta) && /WhatsApp/.test(puerta));
  check('no hay canje por token: nunca lee ni manda Authorization', !/Authorization|Bearer|token/i.test(puerta.replace(/\/\*[\s\S]*?\*\//g, '')));
  check('?api= solo acepta localhost', /localhost\|127\\\.0\\\.0\\\.1/.test(puerta));
  check('la base de la API es la del panel', puerta.indexOf('https://estadisticas-backend.vercel.app') !== -1 && leer('index.html').indexOf('SGADD_API = "https://estadisticas-backend.vercel.app"') !== -1);
  const sinComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('el render: 0 usos de innerHTML / insertAdjacentHTML / document.write / eval', !/innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(sinComentarios(render)));
  check('la puerta: 0 usos de innerHTML / insertAdjacentHTML', !/innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(sinComentarios(puerta)));
  check('el render usa textContent', /textContent/.test(render));
  check('el render no depende de otros módulos', !/SGADD_(DATA|CORE|APP|UI|AUTH|CLUB)/.test(sinComentarios(render)));
  check('el wa.me de la puerta solo acepta dígitos', /\^\\d\{8,15\}\$/.test(puerta));
  check('el admin usa el MISMO render para la vista previa', /SGADD_ENCUESTA_RENDER\.montar\(v,/.test(leer('js/sgadd-encuestas-admin.js')) && /vistaPrevia: true/.test(leer('js/sgadd-encuestas-admin.js')));
  check('el HTML de index.html carga el render antes del admin, con ?v=435', (() => { const x = leer('index.html'); const a = x.indexOf('sgadd-encuesta-render.js?v=435'), b = x.indexOf('sgadd-encuestas-admin.js?v=435'); return a > 0 && b > a; })());
  check('el hub monta #hubEncuestas junto a #hubCortesias', /id="hubEncuestas"/.test(leer('js/sgadd-hub.js')) && /SGADD_ENCUESTAS_ADMIN\.adminHtml\(\)/.test(leer('js/sgadd-hub.js')));
  check('index.html ya no tiene ?v=411 ni ?v=412', !/\?v=41[12]/.test(leer('index.html')));
  const SD = require('./js/sgadd-data.js');
  check('sgadd-data expone encuestas() y guardarEncuesta()', typeof SD.encuestas === 'function' && typeof SD.guardarEncuesta === 'function');
  check('la página de encuesta no está en el servidor de la app', !/encuesta/i.test(fs.readFileSync(path.join(__dirname, 'server/lib/cortesias.js'), 'utf8')));

  /* El render con un DOM de mentira: lo del servidor entra por textContent. */
  seccion('10 · El render, contra un DOM de mentira');
  function nodoFalso(tag) {
    const n = { tag: tag, children: [], attrs: {}, listeners: {}, style: {}, _t: '', className: '', disabled: false,
      classList: { add: (c) => { n.className += ' ' + c; }, remove: (c) => { n.className = n.className.split(' ').filter(x => x !== c).join(' '); } },
      appendChild(c) { n.children.push(c); return c; }, setAttribute(k, v) { n.attrs[k] = v; },
      addEventListener(e, f) { (n.listeners[e] = n.listeners[e] || []).push(f); }, scrollIntoView() {} };
    Object.defineProperty(n, 'textContent', { get() { return n._t; }, set(v) { n._t = String(v); n.children = []; } });
    Object.defineProperty(n, 'innerHTML', { set() { throw new Error('innerHTML usado'); } });
    return n;
  }
  const docFalso = { createElement: nodoFalso, getElementById: () => null, head: nodoFalso('head'), documentElement: nodoFalso('html') };
  const RENDER = require('./js/sgadd-encuesta-render.js');
  const hostil = '<img src=x onerror=alert(1)>';
  const encHostil = { titulo: hostil, intro: hostil, gracias: 'Gracias', saludo: 'Hola, ' + hostil, preguntas: [
    { id: 'p1', texto: hostil, tipo: 'una', opciones: [hostil, 'b'], obligatoria: true },
    { id: 'p2', texto: 'Escala', tipo: 'escala', obligatoria: true },
    { id: 'p3', texto: 'Libre', tipo: 'abierta', obligatoria: false },
    { id: 'p4', texto: 'Varias', tipo: 'varias', opciones: ['x', 'y'], obligatoria: false }] };
  const recorrer = (n, f) => { f(n); n.children.forEach(c => recorrer(c, f)); };
  const raizF = nodoFalso('div');
  let enviado = null;
  const ctl = RENDER.montar(raizF, encHostil, { doc: docFalso, onEnviar: async (r) => { enviado = r; return { gracias: 'Listo' }; } });
  const textos = []; recorrer(raizF, n => { if (n._t) textos.push(n._t); });
  check('el texto hostil se pone como texto, tal cual', textos.filter(t => t === hostil).length >= 3 && textos.indexOf('Hola, ' + hostil) !== -1);
  check('hay una pregunta por bloque y una barra de progreso', (() => { let f = 0, p = 0; recorrer(raizF, n => { if (n.tag === 'div' && n.attrs.role === 'group') f++; if (n.attrs.role === 'progressbar') p++; }); return f === 4 && p === 1; })());
  /* V1: el contador va ANTES que el título, los dos dentro de la tarjeta; ningún <legend>. */
  check('V1: cada pregunta lleva «Pregunta N de M» antes del título (h2) dentro del bloque, y ningún legend/fieldset', (() => {
    let legend = 0, bloquesOk = 0;
    recorrer(raizF, n => {
      if (n.tag === 'legend' || n.tag === 'fieldset') legend++;
      if (n.tag === 'div' && n.attrs.role === 'group') {
        const iN = n.children.findIndex(c => c.className.indexOf('enc-n') !== -1 && /^Pregunta \d+ de 4$/.test(c._t));
        const iQ = n.children.findIndex(c => c.tag === 'h2' && c.className.indexOf('enc-q') !== -1);
        if (iN === 0 && iQ === 1 && n.attrs['aria-labelledby'] === n.children[iQ].id) bloquesOk++;
      }
    });
    return legend === 0 && bloquesOk === 4;
  })());
  check('las obligatorias sin contestar frenan', ctl.validar() === false && RENDER.faltantes(encHostil, {}).join() === 'p1,p2');
  check('lo opcional no frena', RENDER.faltantes(encHostil, { p1: 'b', p2: 3 }).length === 0);
  check('el progreso cuenta lo contestado', RENDER.contestadas(encHostil, { p1: 'b', p3: '  ', p4: [] }) === 1);
  let botón = null; recorrer(raizF, n => { if (n.tag === 'button') botón = n; });
  check('el botón de envío está activo con onEnviar', botón && !botón.disabled);
  const vista = nodoFalso('div'); RENDER.montar(vista, encHostil, { doc: docFalso, vistaPrevia: true });
  let botonV = null; recorrer(vista, n => { if (n.tag === 'button') botonV = n; });
  check('la vista previa tiene el botón apagado: no envía', botonV && botonV.disabled === true);

  /* El módulo del admin: lo puro */
  seccion('11 · El bloque del Panel Master (lo puro)');
  const ADM = require('./js/sgadd-encuestas-admin.js');
  const bor = ADM.borradorDe(A);
  check('el borrador pasa las opciones a una por línea', bor.preguntas[0].opcionesTxt.split('\n').length === 6);
  const ida = ADM.plantillaDe(bor);
  /* El editor manda `rol:false` explícito en las demás (hallazgo 2); es lo mismo que no tener la marca. */
  const sinRolFalso = (pl) => JSON.stringify(pl, (k, v) => (k === 'rol' && v === false ? undefined : v));
  check('ida y vuelta del borrador: la plantilla vuelve igual y valida', sinRolFalso(E.validarPlantilla(ida).plantilla) === sinRolFalso(E.validarPlantilla(A).plantilla));
  const mod = ADM.borradorDe(A); mod.titulo = 'Nuevo'; mod.preguntas.pop(); mod.preguntas[1].texto = 'Otra';
  const dif = ADM.cambiosDe(A, ADM.plantillaDe(mod));
  check('el diff dice título, cantidad y pregunta cambiada', dif.some(c => c.label === 'Título') && dif.some(c => c.label === 'Cantidad de preguntas' && c.antes === '8' && c.despues === '7') && dif.some(c => c.label === 'Pregunta 2')
    && !dif.some(c => c.label === 'Pregunta 1'));
  check('sin cambios, el diff queda vacío', ADM.cambiosDe(A, ADM.plantillaDe(ADM.borradorDe(A))).length === 0);
  const vp = ADM.vistaDe(bor, 'Marta');
  check('la vista previa tiene la forma de lo que devuelve el servidor', JSON.stringify(Object.keys(vp).sort()) === JSON.stringify(['gracias', 'intro', 'preguntas', 'saludo', 'titulo']) && vp.saludo === 'Hola, Marta');
  check('el chip de estado escapa lo que no es suyo', ADM.chipEstado({ estadoEfectivo: '<script>' }).indexOf('<script>') === -1);
  check('generar exige plantilla, nombre y WhatsApp', ADM.faltanLink().length >= 2);

  /* ====================================================== 10 · mensaje */
  seccion('12 · El mensaje de WhatsApp');
  const link = cr.body;
  check('lleva el link y el nombre', link.mensaje.indexOf(link.link) !== -1 && /Hola Juan/.test(link.mensaje));
  check('dice cuánto tarda y cuántas preguntas', /3 minutos/.test(link.mensaje) && /8 preguntas/.test(link.mensaje));
  check('sin precios, «$» ni venta', !/\$|precio|plan |pesos|USD|descuento|oferta/i.test(link.mensaje));
  /* Sin el link: su código es al azar y puede traer «NaN» entre las letras. */
  check('sin huecos', !/undefined|null|NaN/.test(link.mensaje.split(link.link).join('')), link.mensaje);
  check('el wa.me va al número del destinatario', link.whatsappUrl.indexOf('https://wa.me/' + NUM + '?text=') === 0);
  check('el texto del wa.me es el mensaje', decodeURIComponent(link.whatsappUrl.split('?text=')[1]) === link.mensaje);
  check('la regenerada tampoco lleva precios', !/\$|precio/i.test(reg2.body.mensaje));


  /* ================================ 14 · garantías del código en la URL */
  seccion('14 · Garantías del código en la URL');
  const cG = (await crear({ nombre: 'Gabi Garantia' })).body;
  const codG = decodeURIComponent(/[?&]e=([^&]+)/.exec(cG.link)[1]);
  const idG = cG.registro.id;
  const { crearApp: crearApp2 } = require('./server/app.js');
  const app2 = crearApp2({ entorno: Object.assign({}, require('./server/lib/config.js').entorno(), { origenes: [], rateMax: 100000 }), deps: deps });
  const srv2 = http.createServer(app2);
  await new Promise(r => srv2.listen(0, '127.0.0.1', r));
  const pto2 = srv2.address().port;
  const todas2 = (app2._router || app2.router).stack.filter(l => l.route).map(l => ({ m: Object.keys(l.route.methods)[0].toUpperCase(), p: l.route.path }))
    .filter(r => ['POST /api/v1/encuesta/ver', 'POST /api/v1/encuesta/responder'].indexOf(r.m + ' ' + r.p) === -1);
  const rutas2 = todas2;

  /* Estas rutas son públicas a propósito (no piden token): no devuelven 401/403 ni con
     ni sin código. Lo que se prueba es que el código como Bearer NO cambia nada: responden
     exactamente igual que sin token, o sea que no lo tratan como credencial. */
  const PUBLICAS2 = ['GET /api/v1/salud', 'POST /api/v1/login', 'POST /api/v1/clave', 'POST /api/v1/pase/consultar', 'POST /api/v1/pase/canjear', 'POST /api/v1/pase/solicitar', 'POST /api/v1/pase/actividad', 'POST /api/v1/medicion'];
  const rutasProtegidas = rutas2.filter(r => PUBLICAS2.indexOf(r.m + ' ' + r.p) === -1);
  const iguales2 = [];
  for (const r of rutas2.filter(r => PUBLICAS2.indexOf(r.m + ' ' + r.p) !== -1)) {
    const u = 'http://127.0.0.1:' + pto2 + r.p.replace(/:[A-Za-z]+/g, 'x');
    const lanzar = async (h) => { const x = await fetch(u, { method: r.m, headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: r.m === 'POST' ? '{}' : undefined }); const t = await x.text(); return x.status + ' ' + t.replace(/"(ts|hora|fecha|uptime)":[^,}]*/g, ''); };
    const sin = await lanzar({}), con = await lanzar({ 'Authorization': 'Bearer ' + codG });
    if (sin !== con) iguales2.push(r.m + ' ' + r.p + ' → ' + sin + ' vs ' + con);
  }
  const malos = [];
  for (const r of rutasProtegidas) {
    const ruta = r.p.replace(/:[A-Za-z]+/g, 'x');
    const base2 = 'http://127.0.0.1:' + pto2 + ruta;
    const variantes = [
      [base2, { 'Authorization': 'Bearer ' + codG }, null],
      [base2 + '?access_token=' + encodeURIComponent(codG), {}, null],
      [base2 + '?token=' + encodeURIComponent(codG), {}, null],
      [base2, {}, JSON.stringify({ codigo: codG, token: codG, access_token: codG, accion: 'sembrar' })],
    ];
    for (const [u, h, b] of variantes) {
      const res = await fetch(u, { method: r.m, headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: r.m === 'POST' ? (b || '{}') : undefined });
      const ok2 = [401, 403].indexOf(res.status) !== -1 || (/^\/api\/cron\//.test(r.p) && res.status === 503);
      if (!ok2) malos.push(r.m + ' ' + r.p + ' → ' + res.status);
    }
  }
  check('el código (Bearer, ?access_token=, ?token= o body) NO abre ninguna otra ruta: ' + rutasProtegidas.length + ' rutas, incluidas catálogo, clientes, cortesías y /encuestas', malos.length === 0 && rutasProtegidas.length > 10, malos);
  check('las rutas públicas a propósito (salud, login, clave, pase, medición) responden IGUAL con el código como Bearer que sin token', iguales2.length === 0 && todas2.length > rutasProtegidas.length, iguales2);
  const vG = (await ver(codG)).body;
  check('con el código en «ver»: solo SU encuesta, lista exacta de claves', JSON.stringify(Object.keys(vG).sort()) === JSON.stringify(CLAVES) && vG.titulo === 'Probaste MotorStats');
  check('«ver» no trae datos del cliente ni de otro link', JSON.stringify(vG).indexOf('Garantia') === -1 && JSON.stringify(vG).indexOf('Juan') === -1 && vG.saludo === 'Hola, Gabi' && JSON.stringify(vG).indexOf(NUM) === -1);
  const rG = await resp(codG, { p1: 'Analista', p2: 'x', p3: ['Equipos'], p4: 3, p5: 'El precio', p6: '', p7: 'Por mes', p8: 'no' });
  check('con el código en «responder»: solo el acuse (ok y gracias)', rG.status === 200 && JSON.stringify(Object.keys(rG.body).sort()) === '["gracias","ok"]', rG);
  /* vence por fecha y queda cerrado al responder */
  const cV = (await crear({ nombre: 'Vera Vence' })).body;
  const codV = decodeURIComponent(/[?&]e=([^&]+)/.exec(cV.link)[1]);
  const regV = await E.leerLink(cV.registro.id, deps);
  await E.guardarLink(Object.assign({}, regV, { vence: '2020-01-01T23:59:59.999-03:00' }), deps);
  const vv = await ver(codV), rv = await resp(codV, {});
  check('al pasar el «vence», «ver» y «responder» dan ENCUESTA_VENCIDA', vv.body.codigo === 'ENCUESTA_VENCIDA' && rv.body.codigo === 'ENCUESTA_VENCIDA' && vv.status === 410 && rv.status === 410);
  const vR = await ver(codG), rR = await resp(codG, { p1: 'Analista' });
  check('después de responder, «ver» y «responder» dan ENCUESTA_RESPONDIDA (409)', vR.body.codigo === 'ENCUESTA_RESPONDIDA' && rR.body.codigo === 'ENCUESTA_RESPONDIDA' && vR.status === 409 && rR.status === 409);
  /* inventado = viejo tras regenerar = revocado: IDÉNTICOS */
  const cX = (await crear({ nombre: 'Xeno Mismo' })).body;
  const codX = decodeURIComponent(/[?&]e=([^&]+)/.exec(cX.link)[1]);
  const cY = (await crear({ nombre: 'Yago Revocado' })).body;
  const codY = decodeURIComponent(/[?&]e=([^&]+)/.exec(cY.link)[1]);
  await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: cX.registro.id }), deps);
  await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: cY.registro.id }), deps);
  const iguales = async (fn) => { const a = await fn(x => ver(x), 'x'.repeat(40)), b = await fn(x => ver(x), codX), c = await fn(x => ver(x), codY); return [a, b, c]; };
  const [t1, t2, t3] = await iguales(async (f, c) => { const r = await f(c); return JSON.stringify([r.status, r.body]); });
  check('«ver»: inventado, viejo regenerado y revocado dan EXACTAMENTE lo mismo (status, body y codigo)', t1 === t2 && t2 === t3 && /ENCUESTA_INEXISTENTE/.test(t1), [t1, t2, t3]);
  const rs = [await resp('x'.repeat(40), {}), await resp(codX, {}), await resp(codY, {})].map(r => JSON.stringify([r.status, r.body]));
  check('«responder»: inventado, viejo regenerado y revocado dan EXACTAMENTE lo mismo', rs[0] === rs[1] && rs[1] === rs[2] && /ENCUESTA_INEXISTENTE/.test(rs[0]), rs);
  srv2.close();

  /* ============================== 15 · aperturas, índice y concurrencia */
  seccion('15 · «ver» no reescribe el link, el índice de huellas y la carrera con Revocar / Regenerar');
  const crearApertura = (await crear({ nombre: 'Rita Carrera' })).body;
  const codR = decodeURIComponent(/[?&]e=([^&]+)/.exec(crearApertura.link)[1]);
  const idR = crearApertura.registro.id;
  check('el índice tiene huella → id', JSON.parse(MEM.hashes[E.CLAVE_HUELLAS][E.huella(codR)]) === idR);
  /* un KV que deja correr un gancho justo después de que «ver» leyó el link */
  let gancho = null;
  const kvG = Object.create(MEM);
  kvG.leerCampos = async (clave, campos) => { const r = await MEM.leerCampos(clave, campos); if (clave === E.CLAVE_LINKS && gancho) { const g = gancho; gancho = null; await g(); } return r; };
  const depsG = { kv: kvG };
  const escritosLinks = [];
  const escOrig = MEM.escribirCampos;
  MEM.escribirCampos = async (clave, mapa) => { if (clave === E.CLAVE_LINKS) escritosLinks.push(Object.keys(mapa)); return escOrig.call(MEM, clave, mapa); };
  gancho = () => R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: idR }), deps);
  const durante = await R.manejarEncuestaVer(pedido(null, { codigo: codR }), depsG);
  check('«ver» concurrente con Revocar: ve la encuesta pero NO deshace el Revocar', durante.status === 200 && escritosLinks.length === 1, escritosLinks);
  check('el estado final sigue revocado', (await E.leerLink(idR, deps)).estado === 'revocado' && (await ver(codR)).body.codigo === 'ENCUESTA_INEXISTENTE');
  const c2R = (await crear({ nombre: 'Sol Regenera' })).body;
  const cod2R = decodeURIComponent(/[?&]e=([^&]+)/.exec(c2R.link)[1]);
  const id2R = c2R.registro.id;
  let nuevoCod = null;
  gancho = async () => { const r = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: id2R }), deps); nuevoCod = decodeURIComponent(/[?&]e=([^&]+)/.exec(r.body.link)[1]); };
  await R.manejarEncuestaVer(pedido(null, { codigo: cod2R }), depsG);
  check('«ver» concurrente con Regenerar: queda la huella NUEVA', (await E.leerLink(id2R, deps)).huella === E.huella(nuevoCod));
  check('el código nuevo abre y el viejo no', (await ver(nuevoCod)).status === 200 && (await ver(cod2R)).body.codigo === 'ENCUESTA_INEXISTENTE');
  MEM.escribirCampos = escOrig;
  check('la apertura vive en un hash aparte con HSETNX (campo = id)', !!MEM.hashes[E.CLAVE_APERTURAS] && Object.keys(MEM.hashes[E.CLAVE_APERTURAS]).indexOf(idR) !== -1);
  check('revocar no se pierde al listar: el link sigue «revocado» aunque tenga apertura', (await E.listarLinks(deps))[idR].estado === 'revocado');
  const cI = (await crear({ nombre: 'Ines Indice' })).body;
  const idI = cI.registro.id;
  check('un link sin abrir lista «enviado» y uno abierto lista «abierto»', (await E.listarLinks(deps))[idI].estado === 'enviado' && (await E.listarLinks(deps))[id2R].estado === 'abierto');
  /* regenerar: el índice se limpia */
  const hVieja = E.huella(cod2R);
  check('regenerar borra del índice la huella vieja y suma la nueva', !(hVieja in MEM.hashes[E.CLAVE_HUELLAS]) && E.huella(nuevoCod) in MEM.hashes[E.CLAVE_HUELLAS]);
  check('revocar borra la huella del índice', !(E.huella(codR) in MEM.hashes[E.CLAVE_HUELLAS]));
  /* nunca HGETALL de links en una ruta pública */
  const llamadas = [];
  const kvC = Object.create(MEM);
  kvC.leerHash = async (clave) => { llamadas.push(clave); return MEM.leerHash(clave); };
  const depsC = { kv: kvC };
  const cC = (await crear({ nombre: 'Cora Cuenta' })).body;
  const codC = decodeURIComponent(/[?&]e=([^&]+)/.exec(cC.link)[1]);
  await R.manejarEncuestaVer(pedido(null, { codigo: codC }), depsC);
  await R.manejarEncuestaResponder(pedido(null, { codigo: codC, respuestas: { p1: 'Analista', p2: 'a', p3: ['Equipos'], p4: 3, p5: 'El precio', p7: 'Por mes', p8: 'si' } }), depsC);
  await R.manejarEncuestaVer(pedido(null, { codigo: 'z'.repeat(40) }), depsC);
  check('«ver» y «responder» no hacen leerHash (HGETALL) de los links ni de nada', llamadas.length === 0, llamadas);

  /* ============================ 16 · el cliente de la encuesta y el panel */
  seccion('16 · Puerta, render y Panel Master (lo que cambió en la vuelta 2)');
  const adminSrc = leer('js/sgadd-encuestas-admin.js'), hubSrc = leer('js/sgadd-hub.js'), swSrc = leer('sw.js');
  check('la puerta ofrece WhatsApp en Link incompleto, error de red y 503 (cae al número de MotorStats)', /Link incompleto[^\n]*WHATSAPP_MS/.test(puerta) && /e\.whatsapp \|\| WHATSAPP_MS/.test(puerta));
  check('el número de la puerta es el de MotorStats (mail-plantillas y barra de cortesía)', puerta.indexOf("const WHATSAPP_MS = '" + WHATSAPP_MS + "'") !== -1 && leer('js/sgadd-cortesia.js').indexOf("WHATSAPP_MS = '" + WHATSAPP_MS + "'") !== -1);
  check('el render manda 409/410 a un estado final (alTerminar), no a un botón que reintenta', /alTerminar/.test(render) && /ENCUESTA_RESPONDIDA/.test(render) && /ENCUESTA_VENCIDA/.test(render) && /Ya respondiste/.test(puerta) && /Este link venció/.test(puerta));
  check('el hub llama a posPintado() después de repintar y el módulo lo exporta', /SGADD_ENCUESTAS_ADMIN\.posPintado\(\)/.test(hubSrc) && typeof ADM.posPintado === 'function');
  /* posPintado con un DOM de mentira: el mensaje recién creado y la respuesta vuelven */
  const ta = { value: '' };
  global.document = { getElementById: (id) => (id === 'encMensaje' ? ta : null) };
  ADM._adm.envio = { registro: { id: 'zzz', nombre: 'N' }, link: 'L', mensaje: 'MENSAJE DEL LINK', whatsappUrl: '' };
  ADM.posPintado();
  check('posPintado vuelve a poner el mensaje del link recién creado en el textarea', ta.value === 'MENSAJE DEL LINK');
  delete global.document;
  /* error de carga: Reintentar y sin «Sembrar» */
  ADM._adm.abierto = true; ADM._adm.cargado = true; ADM._adm.cargando = false; ADM._adm.plantillas = []; ADM._adm.errorCarga = true; ADM._adm.error = 'HTTP 401';
  const htmlErr = ADM.adminHtml();
  check('error de carga: mensaje claro y botón Reintentar, sin ofrecer «Sembrar»', /data-enc="reintentar"/.test(htmlErr) && !/data-enc="sembrar"/.test(htmlErr) && /No se pudieron leer las encuestas/.test(htmlErr));
  ADM._adm.errorCarga = false; ADM._adm.error = '';
  const htmlVacio = ADM.adminHtml();
  check('sin plantillas y sin error de carga, «Sembrar» sí se ofrece', /data-enc="sembrar"/.test(htmlVacio));
  ADM._adm.abierto = false;
  /* revocar / regenerar el link del recuadro «Link listo» lo cierra */
  global.SGADD_DATA = { guardarEncuesta: async () => ({ ok: true }), encuestas: async () => ({ plantillas: [], links: [], respuestas: {} }) };
  ADM._adm.envio = { registro: { id: 'abc1234567', nombre: 'N' }, link: 'L', mensaje: 'M', whatsappUrl: '' };
  await ADM.accionLink('revocar', 'abc1234567');
  check('revocar el link mostrado cierra «Link listo»', ADM._adm.envio === null);
  ADM._adm.envio = { registro: { id: 'abc1234567', nombre: 'N' }, link: 'L', mensaje: 'M', whatsappUrl: '' };
  await ADM.accionLink('revocar', 'otro123456');
  check('revocar OTRO link no lo cierra', ADM._adm.envio !== null);
  ADM._adm.envio = null; delete global.SGADD_DATA;
  check('cambiar de plantilla con cambios sin guardar pide confirmación, y un solo evento (change)', /adm\.sucio && typeof window/.test(adminSrc) && /window\.confirm/.test(adminSrc) && /ev\.type !== 'change'/.test(adminSrc));
  check('copiar usa la promesa: «Copiado» y aviso si falla', /writeText\([^)]*\)\.then\(/.test(adminSrc) && /'Copiado'/.test(adminSrc) && /No se pudo copiar, seleccioná el texto/.test(adminSrc));
  check('el service worker no intercepta encuesta.html y subió de versión', /endsWith\('\/encuesta\.html'\)\) return/.test(swSrc) && !/sgadd-pwa-v2'/.test(swSrc));

  /* ======================= 16 · vuelta 3: respondido antes que vencido, limpiezas, 409 */
  seccion('16 · Respondido antes que vencido, limpiezas best-effort, responder no toca los links y revocar con respuesta');
  const cM = (await crear({ nombre: 'Mora Tarde' })).body;
  const codM = decodeURIComponent(/[?&]e=([^&]+)/.exec(cM.link)[1]);
  const rM = await resp(codM, { p1: 'Analista', p2: 'x', p3: ['Equipos'], p4: 3, p5: 'El precio', p6: '', p7: 'Por mes', p8: 'no' });
  check('M2: se responde bien antes del vencimiento', rM.status === 200, rM);
  const regM = await E.leerLink(cM.registro.id, deps);
  await E.guardarLink(Object.assign({}, regM, { vence: '2020-01-01T23:59:59.999-03:00' }), deps);
  const vM = await ver(codM), rM2 = await resp(codM, { p1: 'Analista' });
  check('M2: respondido y con la fecha vencida, «ver» da ENCUESTA_RESPONDIDA (409), no VENCIDA', vM.status === 409 && vM.body.codigo === 'ENCUESTA_RESPONDIDA', vM);
  check('M2: y «responder» también', rM2.status === 409 && rM2.body.codigo === 'ENCUESTA_RESPONDIDA', rM2);

  /* M6: responder NO escribe en la clave de links */
  const cL = (await crear({ nombre: 'Lola Linkera' })).body;
  const codL = decodeURIComponent(/[?&]e=([^&]+)/.exec(cL.link)[1]);
  const escritosEnLinks = [];
  const escSave = MEM.escribirCampos, cmdSave = MEM.comando;
  MEM.escribirCampos = async (clave, mapa) => { if (clave === E.CLAVE_LINKS) escritosEnLinks.push(Object.keys(mapa)); return escSave.call(MEM, clave, mapa); };
  MEM.comando = async (partes, d) => { if (partes[1] === E.CLAVE_LINKS && /^(HSET|HSETNX|HMSET|HDEL|DEL)$/.test(partes[0])) escritosEnLinks.push(partes.join(' ')); return cmdSave.call(MEM, partes, d); };
  const rL = await resp(codL, { p1: 'Analista', p2: 'x', p3: ['Equipos'], p4: 3, p5: 'El precio', p6: '', p7: 'Por mes', p8: 'no' });
  MEM.escribirCampos = escSave; MEM.comando = cmdSave;
  check('M6: «responder» guarda la respuesta (200)', rL.status === 200, rL);
  check('M6: «responder» no escribió NADA en la clave de links (' + E.CLAVE_LINKS + ')', escritosEnLinks.length === 0, escritosEnLinks);

  /* M5: un KV que falla SOLO en HDEL */
  const kvHdel = Object.create(MEM);
  kvHdel.comando = async (partes, d) => { if (partes[0] === 'HDEL') throw new Error('HDEL caído'); return MEM.comando(partes, d); };
  const depsHdel = { kv: kvHdel };
  const avisos = []; const warnSave = console.warn; console.warn = (...a) => { avisos.push(a.join(' ')); };
  const cH = (await crear({ nombre: 'Hugo Hdel' })).body;
  const regH = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: cH.registro.id }), depsHdel);
  console.warn = warnSave;
  check('M5: regenerar con HDEL caído igual da 200 con link y código nuevos', regH.status === 200 && /[?&]e=/.test(regH.body.link || '') && regH.body.mensaje.indexOf(regH.body.link) !== -1, regH);
  check('M5: la falla de la limpieza se loguea', avisos.length >= 1 && avisos.some(a => /huella|apertura/.test(a)), avisos);
  const codH2 = decodeURIComponent(/[?&]e=([^&]+)/.exec(regH.body.link)[1]);
  check('M5: el código nuevo abre la encuesta', (await ver(codH2)).status === 200);
  check('M5: el código viejo no abre (aunque su huella quedó en el índice)', (await ver(decodeURIComponent(/[?&]e=([^&]+)/.exec(cH.link)[1]))).body.codigo === 'ENCUESTA_INEXISTENTE');
  const cH3 = (await crear({ nombre: 'Hilda Hdel' })).body;
  console.warn = () => {};
  const revH = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: cH3.registro.id }), depsHdel);
  console.warn = warnSave;
  check('M5: revocar con HDEL caído igual da 200 y el link queda revocado', revH.status === 200 && revH.body.registro.estadoEfectivo === 'revocado', revH);
  check('M5: y el código revocado no abre', (await ver(decodeURIComponent(/[?&]e=([^&]+)/.exec(cH3.link)[1]))).body.codigo === 'ENCUESTA_INEXISTENTE');

  /* M4: revocar un link con respuesta da 409 y no lo marca revocado */
  const revR = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: cL.registro.id }), deps);
  check('M4: revocar un link con respuesta da 409 ENCUESTA_RESPONDIDA', revR.status === 409 && revR.body.codigo === 'ENCUESTA_RESPONDIDA', revR);
  const lstL = (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.find(l => l.id === cL.registro.id);
  check('M4: el link con respuesta sigue «respondido» en el listado, no «revocado»', lstL.estadoEfectivo === 'respondido', lstL);
  check('M4: la rama muerta salió del servidor', !/link\.estado === 'respondido' \? 'respondido' : 'revocado'/.test(leer('server/rutas/encuestas.js')));

  /* M1: TODO lugar que pinta el hub de clientes llama a posPintado */
  const srcHub = leer('js/sgadd-hub.js'), srcCli = leer('js/sgadd-clientes.js'), srcCfg = leer('js/sgadd-configui.js'), srcIdx = leer('index.html');
  const sitios = [];
  [['hub', srcHub, /n\.innerHTML = (?:html|pantalla)\(\)/g, 'SGADD_ENCUESTAS_ADMIN.posPintado()'],
   ['clientes', srcCli, /n\.innerHTML = SGADD_HUB\.pantalla\(\)/g, 'SGADD_ENCUESTAS_ADMIN.posPintado()'],
   ['configui', srcCfg, /root\.innerHTML = buildConfiguracion\(\)/g, 'configPosPintado()'],
   ['index', srcIdx, /root\.innerHTML = buildConfiguracion\(\)/g, 'configPosPintado']].forEach(([nom, src, re, llamada]) => {
    let m; let n = 0;
    while ((m = re.exec(src))) { n++; const cola = src.slice(m.index, m.index + 700); if (cola.indexOf(llamada) === -1) sitios.push(nom + '@' + m.index); }
    if (!n) sitios.push(nom + ': sin sitios');
  });
  check('M1: cada pintado de pantalla() en #hubClientes (hub, clientes, configuración y su ruta) llama a posPintado', sitios.length === 0, sitios);
  check('M1: configPosPintado llama a SGADD_ENCUESTAS_ADMIN.posPintado con guarda de existencia', /function configPosPintado\(\)[\s\S]{0,260}typeof SGADD_ENCUESTAS_ADMIN !== 'undefined' && SGADD_ENCUESTAS_ADMIN\.posPintado\) SGADD_ENCUESTAS_ADMIN\.posPintado\(\)/.test(srcCfg));

  /* ================================ 17 · el link de EQUIPO (punto 190) */
  seccion('17 · El link de equipo: un link por club con cupo, nombre y rol');
  const codDe = (c) => decodeURIComponent(/[?&]e=([^&]+)/.exec(c.link)[1]);
  const crearEq = (x) => crear(Object.assign({ tipo: 'equipo', cupo: 3, nombre: 'Mario Contacto', clubId: 'club-ficticio' }, x || {}));
  const bueno = { p2: 'Preparar rivales', p3: ['Equipos', 'Jugadores'], p4: 4, p5: 'El precio', p7: 'Por mes', p8: 'si' };
  const respEq = (c, nombre, rol, extra) => R.manejarEncuestaResponder(pedido(null, Object.assign({ codigo: c, nombre: nombre, rol: rol || 'Analista', respuestas: bueno }, extra || {})), deps);
  const lugaresDeLink = (id) => Object.keys(MEM.hashes[E.claveEquipo(id)] || {}).filter(k => /^lugar:/.test(k));

  /* --- plantilla: la pregunta del rol */
  check('190 · A y B marcan la pregunta del rol (p1 con rol:true)', E.plantillasDeArranque().every(p => p.preguntas[0].rol === true && p.preguntas.filter(q => q.rol).length === 1));
  check('190 · validarPlantilla acepta rol:true y lo normaliza a booleano', E.validarPlantilla(Object.assign({}, base, { preguntas: [{ id: 'p1', texto: 'q', tipo: 'abierta', rol: 'true' }] })).plantilla.preguntas[0].rol === true);
  check('190 · y no inventa la marca donde no estaba', !('rol' in E.validarPlantilla(base).plantilla.preguntas[0]));
  check('190 · dos preguntas de rol en la misma plantilla no', !E.validarPlantilla(Object.assign({}, base, { preguntas: [{ texto: 'a', tipo: 'abierta', rol: true }, { texto: 'b', tipo: 'abierta', rol: true }] })).ok);
  check('190 · el editor del panel conserva la marca al guardar (si no, el equipo volvería a pedir el rol)', ADM.plantillaDe(ADM.borradorDe(A)).preguntas[0].rol === true && ADM.plantillaDe(ADM.borradorDe(A)).preguntas[1].rol === false);

  /* --- 1 · crear y ver */
  check('1 · sin cupo, o con cupo 0 / 16 / decimal, no hay link de equipo', (await crearEq({ cupo: undefined })).status === 400 && (await crearEq({ cupo: 0 })).status === 400
    && (await crearEq({ cupo: 16 })).status === 400 && (await crearEq({ cupo: 2.5 })).status === 400);
  check('1 · un tipo desconocido no', (await crear({ tipo: 'grupo' })).status === 400);
  const q1 = await crearEq({});
  check('1 · el admin crea el link de equipo con cupo 3', q1.status === 200 && q1.body.registro.tipo === 'equipo' && q1.body.registro.cupo === 3 && q1.body.registro.respondidos === 0, q1.body);
  const cEq = codDe(q1.body), idEq = q1.body.registro.id;
  check('1 · el mensaje de invitación es el del equipo: cada uno con su nombre y nadie ve lo de los demás', /cuerpo técnico/.test(q1.body.mensaje) && /nadie ve lo que contestan los demás/.test(q1.body.mensaje) && q1.body.mensaje.indexOf(q1.body.link) !== -1);
  const vEq = await ver(cEq);
  check('1 · ver: 200, tipo equipo y los roles de la lista cerrada', vEq.status === 200 && vEq.body.tipo === 'equipo' && JSON.stringify(vEq.body.roles) === JSON.stringify(E.ROLES_EQUIPO), vEq.body);
  check('1 · ver NO trae la pregunta del rol (p1) y sí las otras 7', !vEq.body.preguntas.some(q => q.id === 'p1') && vEq.body.preguntas.length === 7);
  check('1 · ver sin lugaresLibres cuando quedan 3 de 3', !('lugaresLibres' in vEq.body));
  check('14 · paraPuerta del equipo: la lista del 189 + tipo y roles, SIN linkId', JSON.stringify(Object.keys(vEq.body).sort()) === JSON.stringify(['gracias', 'intro', 'ok', 'preguntas', 'roles', 'saludo', 'tipo', 'titulo']), Object.keys(vEq.body));
  const crudoEq = JSON.stringify(vEq.body);
  check('14 · sin nombres, whatsapp, nota, clubId, huella ni respuestas; el saludo no usa el nombre del contacto',
    crudoEq.indexOf('Mario') === -1 && crudoEq.indexOf(NUM) === -1 && crudoEq.indexOf('nota interna') === -1 && crudoEq.indexOf('club-ficticio') === -1
    && crudoEq.indexOf(E.huella(cEq)) === -1 && !/"(respuestas|huella|whatsapp|nombre|nota|clubId|dispositivo)":/.test(crudoEq) && vEq.body.saludo === 'Hola');
  check('14 · el id interno del link no sale (ni el código): la clave del borrador es un hash del código', !('linkId' in vEq.body) && crudoEq.indexOf(idEq) === -1 && crudoEq.indexOf(cEq) === -1);
  check('1 · el código del equipo tampoco queda en el KV', JSON.stringify(MEM.hashes).indexOf(cEq) === -1 && JSON.stringify(MEM.hashes).indexOf(E.huella(cEq)) !== -1);

  /* --- 2 · tres entran, la cuarta no */
  const e1 = await respEq(cEq, 'Laura Gómez', 'DT principal', { dispositivo: 'AAAAAAAAAAAAAAAAAAAAAAAA' });
  check('2 · la primera persona: 200, con el acuse del equipo y sin datos de otros', e1.status === 200 && JSON.stringify(Object.keys(e1.body).sort()) === '["equipo","gracias","ok"]', e1.body);
  check('7 · con 2 lugares libres, ver los avisa', (await ver(cEq)).body.lugaresLibres === 2);
  check('2 · la segunda: 200', (await respEq(cEq, 'Pablo Ruiz', 'Asistente')).status === 200);
  check('7 · con 1 lugar libre, ver dice 1', (await ver(cEq)).body.lugaresLibres === 1);
  check('2 · la tercera: 200', (await respEq(cEq, 'Sofía Díaz', 'Analista')).status === 200);
  const e4 = await respEq(cEq, 'Cuarto Tarde', 'Otro');
  check('2 · la cuarta: 409 ENCUESTA_COMPLETA con el WhatsApp de MotorStats', e4.status === 409 && e4.body.codigo === 'ENCUESTA_COMPLETA' && e4.body.whatsapp === WHATSAPP_MS && /todo el cuerpo técnico/.test(e4.body.mensaje), e4.body);
  const vCompleta = await ver(cEq);
  check('2 · ver después de completo: 409 ENCUESTA_COMPLETA sin datos', vCompleta.status === 409 && vCompleta.body.codigo === 'ENCUESTA_COMPLETA' && !('titulo' in vCompleta.body), vCompleta.body);
  check('2 · quedaron exactamente 3 lugares y se usó HSETNX', lugaresDeLink(idEq).length === 3 && MEM.ops.indexOf('HSETNX') !== -1);
  const listaEq = (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.find(l => l.id === idEq);
  check('2 · el admin lo ve «completo», 3 de 3, con el nombre y el rol originales', listaEq.estadoEfectivo === 'completo' && listaEq.respondidos === 3 && listaEq.respuestasEquipo.length === 3
    && listaEq.respuestasEquipo[0].nombre === 'Laura Gómez' && listaEq.respuestasEquipo[0].rol === 'DT principal' && listaEq.respuestasEquipo[0].respuestas.p2 === 'Preparar rivales', listaEq);
  check('2 · el admin no recibe el id de dispositivo en crudo, solo la marca', !('dispositivo' in listaEq.respuestasEquipo[0]) && JSON.stringify(listaEq).indexOf('AAAAAAAAAAAAAAAAAAAAAAAA') === -1);

  /* --- 3 · la carrera */
  const qC = await crearEq({ nombre: 'Carrera Contacto' });
  const cC2 = codDe(qC.body), idC2 = qC.body.registro.id;
  const nombres = ['Ana Uno', 'Beto Dos', 'Cora Tres', 'Dani Cuatro', 'Eli Cinco', 'Fede Seis', 'Gabi Siete', 'Hugo Ocho'];
  const resultados = await Promise.all(nombres.map(n => respEq(cC2, n, 'Asistente')));
  const ok200 = resultados.filter(r => r.status === 200), c409 = resultados.filter(r => r.status === 409 && r.body.codigo === 'ENCUESTA_COMPLETA');
  check('3 · 8 respuestas simultáneas, cupo 3: exactamente 3 entran y 5 reciben ENCUESTA_COMPLETA', ok200.length === 3 && c409.length === 5, resultados.map(r => r.status + ':' + (r.body.codigo || '')));
  check('3 · exactamente 3 lugares escritos', lugaresDeLink(idC2).length === 3, lugaresDeLink(idC2));
  const hashC = MEM.hashes[E.claveEquipo(idC2)];
  const campoNombres = Object.keys(hashC).filter(k => /^nombre:/.test(k));
  check('3 · ningún «nombre:» huérfano en «reservando»: los que no entraron soltaron su nombre', campoNombres.length === 3 && campoNombres.every(k => /^\d+$/.test(hashC[k])), hashC);
  check('3 · cada lugar quedó con una persona distinta', new Set(lugaresDeLink(idC2).map(k => JSON.parse(hashC[k]).nombre)).size === 3);

  /* --- 4 · nombre repetido */
  const qN = await crearEq({ cupo: 5 });
  const cN = codDe(qN.body), idN = qN.body.registro.id;
  check('4 · «José Pérez» entra', (await respEq(cN, 'José Pérez', 'Analista')).status === 200);
  const rep1 = await respEq(cN, ' jose  perez ', 'Asistente');
  check('4 · « jose  perez » (otra grafía del mismo nombre): 409 NOMBRE_REPETIDO', rep1.status === 409 && rep1.body.codigo === 'NOMBRE_REPETIDO' && /agregá tu apellido/.test(rep1.body.mensaje), rep1.body);
  check('4 · «JOSÉ PÉREZ» también, y sin ocupar lugar', (await respEq(cN, 'JOSÉ PÉREZ', 'Otro')).body.codigo === 'NOMBRE_REPETIDO' && lugaresDeLink(idN).length === 1);
  check('4 · el nombre repetido NO revela quién respondió (no trae el nombre ni el rol del otro)', JSON.stringify(rep1.body).indexOf('Analista') === -1 && JSON.stringify(rep1.body).indexOf('José') === -1);
  check('4 · agregando el apellido entra', (await respEq(cN, 'José Pérez Lamas', 'Otro')).status === 200);

  /* --- 5 · dispositivo */
  const DISP = 'BBBBBBBBBBBBBBBBBBBBBBBB';
  check('5 · mismo dispositivo con dos nombres distintos: entran los dos', (await respEq(cN, 'Mara Celu', 'Asistente', { dispositivo: DISP })).status === 200 && (await respEq(cN, 'Nico Celu', 'Asistente', { dispositivo: DISP })).status === 200);
  check('5 · un id de dispositivo mal formado se descarta, no frena la respuesta', (await respEq(cN, 'Rita Rara', 'Otro', { dispositivo: '<script>' })).status === 200);
  const adminN = (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.find(l => l.id === idN);
  const dN = Object.fromEntries(adminN.respuestasEquipo.map(x => [x.nombre, x.dispositivoRepetido]));
  check('5 · el admin ve «mismo dispositivo» en los dos, y en nadie más', dN['Mara Celu'] === true && dN['Nico Celu'] === true && dN['José Pérez'] === false && dN['Rita Rara'] === false, dN);

  /* --- 6 · validaciones sin escribir */
  const qV = await crearEq({ cupo: 5 });
  const cV2 = codDe(qV.body), idV2 = qV.body.registro.id;
  const malos6 = [['', 'Analista'], ['A', 'Analista'], ['x'.repeat(61), 'Analista'], ['  ', 'Analista'], [undefined, 'Analista'], [123, 'Analista'], ['..', 'Analista'],
    ['Buen Nombre', 'Presidente'], ['Buen Nombre', undefined], ['Buen Nombre', 'dt principal']];
  const st6 = [];
  for (const [n, r] of malos6) st6.push((await R.manejarEncuestaResponder(pedido(null, { codigo: cV2, nombre: n, rol: r, respuestas: bueno }), deps)).status);
  check('6 · nombre vacío, de 1, de 61, solo espacios, sin texto, número o rol fuera de la lista: todo 400', st6.every(s => s === 400), st6);
  check('6 · una respuesta a la pregunta del rol (p1) se rechaza: no se acepta lo que no se preguntó', (await respEq(cV2, 'Buen Nombre', 'Analista', { respuestas: Object.assign({ p1: 'Analista' }, bueno) })).status === 400);
  check('6 · una obligatoria que falta también', (await respEq(cV2, 'Buen Nombre', 'Analista', { respuestas: { p2: '' } })).status === 400);
  check('6 · con todo rechazado, no se escribió NADA en el hash de ese link', !MEM.hashes[E.claveEquipo(idV2)] || Object.keys(MEM.hashes[E.claveEquipo(idV2)]).length === 0);
  check('6 · 60 caracteres justos sí entran', (await respEq(cV2, 'x'.repeat(60), 'Otro')).status === 200 && lugaresDeLink(idV2).length === 1);

  /* --- 8 · sumar lugares */
  const sumar = (id, cupo, tok) => R.manejarEncuestasEscribir(pedido(tok === undefined ? tokAdmin : tok, { accion: 'sumarLugares', id: id, cupo: cupo }), deps);
  check('8 · sumar a menos o igual: 400 (3 → 3 y 3 → 2)', (await sumar(idEq, 3)).status === 400 && (await sumar(idEq, 2)).status === 400);
  check('8 · sumar más de 15: 400, y un valor que no es número entero también', (await sumar(idEq, 16)).status === 400 && (await sumar(idEq, 'abc')).status === 400 && (await sumar(idEq, 4.5)).status === 400);
  check('8 · un cliente no suma lugares', (await sumar(idEq, 5, tokCliente)).status === 403 && (await sumar(idEq, 5, null)).status === 401);
  check('8 · sumar a un link de persona: 400; a uno que no existe: 404', (await sumar(id, 5)).status === 400 && (await sumar('noexiste00', 5)).status === 404);
  const s5 = await sumar(idEq, 5);
  check('8 · 3 → 5 después de completo: 200 y el panel lo ve abierto con 3 de 5', s5.status === 200 && s5.body.registro.cupo === 5 && s5.body.registro.respondidos === 3 && s5.body.registro.estadoEfectivo !== 'completo', s5.body);
  check('8 · el link vuelve a abrir', (await ver(cEq)).status === 200 && (await ver(cEq)).body.lugaresLibres === 2);
  check('8 · acepta 2 más', (await respEq(cEq, 'Cuarto Tarde', 'Otro')).status === 200 && (await respEq(cEq, 'Quinta Tarde', 'Otro')).status === 200);
  check('8 · y completa otra vez en 5', (await respEq(cEq, 'Sexto Tarde', 'Otro')).body.codigo === 'ENCUESTA_COMPLETA' && lugaresDeLink(idEq).length === 5);
  check('8 · las 3 respuestas de antes siguen en sus lugares', [1, 2, 3].every(n => JSON.parse(MEM.hashes[E.claveEquipo(idEq)]['lugar:' + n]).nombre === ['Laura Gómez', 'Pablo Ruiz', 'Sofía Díaz'][n - 1]));

  /* --- 15 · recordatorio y staffPorClub */
  const antesRec = JSON.stringify(MEM.hashes);
  const rec = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'recordatorio', id: idN }), deps);
  check('15 · recordatorio: 200 con mensaje y wa.me', rec.status === 200 && rec.body.mensaje && rec.body.whatsappUrl.indexOf('https://wa.me/' + NUM + '?text=') === 0, rec.body);
  check('15 · el recordatorio NO escribe en el KV', JSON.stringify(MEM.hashes) === antesRec);
  check('15 · el mensaje dice «ya respondieron 5 de 5» y no trae ninguna URL', /Ya respondieron 5 de 5/.test(rec.body.mensaje) && !/https?:|encuesta\.html|\?e=/.test(rec.body.mensaje), rec.body.mensaje);
  check('15 · el texto del wa.me es el mensaje', decodeURIComponent(rec.body.whatsappUrl.split('?text=')[1]) === rec.body.mensaje);
  check('15 · el recordatorio es solo ADMIN y solo de equipo', (await R.manejarEncuestasEscribir(pedido(tokCliente, { accion: 'recordatorio', id: idN }), deps)).status === 403
    && (await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'recordatorio', id: id }), deps)).status === 400);
  const depsP = { kv: MEM, padron: { 'a@ejemplo.com': { club: 'club-ficticio' }, 'b@ejemplo.com': { club: 'Club-Ficticio' }, 'c@ejemplo.com': { club: 'otro' }, 'd@ejemplo.com': {}, 'e@ejemplo.com': { club: 'club-ficticio', invitacion: { venceEn: Date.now() + 1e7 } }, 'f@ejemplo.com': { club: 'club-ficticio', bloqueadoHasta: Date.now() + 1e7 } } };
  const gP = (await R.manejarEncuestas(pedido(tokAdmin), depsP)).body;
  check('15 · staffPorClub: solo cantidades por club (sin mails ni nombres)', JSON.stringify(gP.staffPorClub) === JSON.stringify({ 'club-ficticio': 2, otro: 1 }) && JSON.stringify(gP.staffPorClub).indexOf('@') === -1 && Object.values(gP.staffPorClub).every(n => typeof n === 'number'), gP.staffPorClub);
  const padronRoto = new Proxy({}, { ownKeys() { throw new Error('padrón ilegible'); } });
  const gF = await R.manejarEncuestas(pedido(tokAdmin), { kv: MEM, padron: padronRoto });
  check('15 · si el padrón no se puede leer, staffPorClub es {} y el listado no se rompe', gF.status === 200 && JSON.stringify(gF.body.staffPorClub) === '{}' && gF.body.links.length > 0);
  check('15 · el padrón se LEE nada más: la ruta no lo escribe', !/CLIENTES\.guardar|clientes\.guardar/.test(leer('server/rutas/encuestas.js')));

  /* --- 9 · cerrar */
  const qK = await crearEq({ cupo: 3 });
  const cK = codDe(qK.body), idK = qK.body.registro.id;
  await respEq(cK, 'Kari Uno', 'Analista'); await respEq(cK, 'Kuki Dos', 'Asistente');
  const cerrar = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: idK }), deps);
  check('9 · cerrar un equipo con respuestas: 200 (en persona sería 409)', cerrar.status === 200 && cerrar.body.registro.estadoEfectivo === 'revocado', cerrar.body);
  const vK = await ver(cK), rK = await respEq(cK, 'Kira Tres', 'Otro');
  check('9 · el código del equipo cerrado da el MISMO 404 genérico que uno inventado (ver y responder)', JSON.stringify([vK.status, vK.body]) === JSON.stringify([inex.status, inex.body]) && JSON.stringify([rK.status, rK.body]) === JSON.stringify([inex.status, inex.body]));
  const adminK = (await R.manejarEncuestas(pedido(tokAdmin), deps)).body.links.find(l => l.id === idK);
  check('9 · las respuestas ya guardadas se conservan y se siguen viendo', adminK.respondidos === 2 && adminK.respuestasEquipo.length === 2 && adminK.estadoEfectivo === 'revocado');
  check('9 · cerrar también saca la huella del índice', !(E.huella(cK) in MEM.hashes[E.CLAVE_HUELLAS]));
  const cerrarCompleto = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: idEq }), deps);
  check('9 · y se puede cerrar uno ya completo', cerrarCompleto.status === 200);

  /* --- 10 · regenerar */
  const qG = await crearEq({ cupo: 4 });
  const cG1 = codDe(qG.body), idG1 = qG.body.registro.id;
  await respEq(cG1, 'Gala Uno', 'DT principal');
  const regen = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: idG1 }), deps);
  const cG2 = codDe(regen.body);
  check('10 · regenerar un equipo con respuestas: 200 y código nuevo (en persona sería 409)', regen.status === 200 && cG2 !== cG1 && regen.body.registro.cupo === 4 && regen.body.registro.respondidos === 1, regen.body);
  const vOld = await ver(cG1);
  check('10 · el código viejo da el 404 genérico, idéntico al inventado', JSON.stringify([vOld.status, vOld.body]) === JSON.stringify([inex.status, inex.body]));
  const vNew = await ver(cG2);
  check('10 · el nuevo abre y conserva el cupo', vNew.status === 200 && vNew.body.tipo === 'equipo');
  check('10 · y conserva las respuestas: el nombre ya usado sigue ocupado y quedan 2 lugares', (await respEq(cG2, 'Gala Uno', 'Otro')).body.codigo === 'NOMBRE_REPETIDO' && (await respEq(cG2, 'Gala Dos', 'Otro')).status === 200 && lugaresDeLink(idG1).length === 2);
  check('10 · el link regenerado tampoco guarda el código', JSON.stringify(MEM.hashes).indexOf(cG2) === -1);

  /* --- 11 · vencido */
  const qE = await crearEq({ cupo: 2 });
  const cE = codDe(qE.body), idE = qE.body.registro.id;
  const linkE = await E.leerLink(idE, deps);
  await E.guardarLink(Object.assign({}, linkE, { vence: '2020-01-01T23:59:59.999-03:00' }), deps);
  const vE = await ver(cE), rE = await respEq(cE, 'Eva Tarde', 'Otro');
  check('11 · equipo vencido: 410 ENCUESTA_VENCIDA en ver y en responder', vE.status === 410 && vE.body.codigo === 'ENCUESTA_VENCIDA' && rE.status === 410, [vE.status, rE.status]);
  await E.guardarLink(linkE, deps);
  await respEq(cE, 'Eva Uno', 'Otro'); await respEq(cE, 'Eva Dos', 'Otro');
  await E.guardarLink(Object.assign({}, linkE, { vence: '2020-01-01T23:59:59.999-03:00' }), deps);
  const vEC = await ver(cE);
  check('11 · completo + vencido: gana «completo» (409), como respondido gana a vencido en persona', vEC.status === 409 && vEC.body.codigo === 'ENCUESTA_COMPLETA', vEC.body);

  /* --- 12 · el código del equipo no abre NINGUNA otra ruta */
  const app3 = crearApp({ entorno: Object.assign({}, cfg, { origenes: [], rateMax: 100000 }), deps: deps });
  const srv3 = http.createServer(app3);
  await new Promise(r => srv3.listen(0, '127.0.0.1', r));
  const pto3 = srv3.address().port;
  const rutas3 = (app3._router || app3.router).stack.filter(l => l.route).map(l => ({ m: Object.keys(l.route.methods)[0].toUpperCase(), p: l.route.path }))
    .filter(r => ['POST /api/v1/encuesta/ver', 'POST /api/v1/encuesta/responder'].indexOf(r.m + ' ' + r.p) === -1 && PUBLICAS.indexOf(r.m + ' ' + r.p) === -1);
  const malos12 = [];
  for (const r of rutas3) {
    const base3 = 'http://127.0.0.1:' + pto3 + r.p.replace(/:[A-Za-z]+/g, 'x');
    for (const [u, h, b] of [[base3, { Authorization: 'Bearer ' + cG2 }, null], [base3 + '?token=' + encodeURIComponent(cG2), {}, null], [base3, {}, JSON.stringify({ codigo: cG2, nombre: 'X Y', rol: 'Otro', token: cG2, accion: 'sembrar' })]]) {
      const res = await fetch(u, { method: r.m, headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: r.m === 'POST' ? (b || '{}') : undefined });
      if ([401, 403].indexOf(res.status) === -1 && !(/^\/api\/cron\//.test(r.p) && res.status === 503)) malos12.push(r.m + ' ' + r.p + ' → ' + res.status);
    }
  }
  srv3.close();
  check('12 · el código de EQUIPO (Bearer, ?token= o body) no abre ninguna otra ruta: ' + rutas3.length + ' rutas', malos12.length === 0 && rutas3.length > 10, malos12);
  check('12 · siguen siendo 4 las rutas de encuesta: no se sumó ninguna nueva', rutas.filter(r => /encuesta/.test(r.p)).length === 4);
  check('12 · y el pase de cortesía no abre nada de esto', !C.rutaPermitida('POST', '/api/v1/encuestas', { accion: 'recordatorio' }, pase) && !C.rutaPermitida('POST', '/api/v1/encuesta/responder', {}, pase));

  /* --- 13 · retrocompatibilidad: un link SIN tipo es persona */
  const qP = (await crear({ nombre: 'Pedro Persona' })).body;
  const cP = codDe(qP);
  const linkP = await E.leerLink(qP.registro.id, deps);
  check('13 · un link de persona se guarda SIN campo tipo (la forma del punto 189, byte a byte)', !('tipo' in linkP) && !('cupo' in linkP) && !('clubId' in linkP) && !('tipo' in qP.registro));
  const vP = await ver(cP);
  check('13 · ver de persona: la lista de claves de siempre y SÍ trae la pregunta del rol', JSON.stringify(Object.keys(vP.body).sort()) === JSON.stringify(CLAVES) && vP.body.preguntas.some(q => q.id === 'p1') && vP.body.saludo === 'Hola, Pedro');
  check('13 · persona exige la pregunta del rol (p1) como siempre', (await resp(cP, bueno)).status === 400);
  check('13 · responde, y la segunda da ENCUESTA_RESPONDIDA', (await resp(cP, Object.assign({ p1: 'Analista' }, bueno))).status === 200 && (await resp(cP, Object.assign({ p1: 'Analista' }, bueno))).body.codigo === 'ENCUESTA_RESPONDIDA');
  check('13 · persona no escribe en ningún hash de equipo', !MEM.hashes[E.claveEquipo(qP.registro.id)]);
  check('13 · persona sigue sin poder revocarse si ya respondió, y no tiene sumarLugares', (await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'revocar', id: qP.registro.id }), deps)).status === 409
    && (await sumar(qP.registro.id, 5)).status === 400);
  const viejo = Object.assign({}, linkP, { id: 'viejo12345' });
  delete viejo.tipo;
  check('13 · un link guardado antes (sin tipo) se trata como persona', E.esEquipo(viejo) === false && E.estadoEfectivo(viejo) === 'enviado');

  /* --- 16 · la página: paso 0, borrador y «gracias» */
  seccion('17 · La página del equipo: paso 0, borrador que no guarda el código y «Pasales este mismo link»');
  const nodos = (raiz, pred) => { const out = []; recorrer(raiz, n => { if (pred(n)) out.push(n); }); return out; };
  const textoDe = (raiz) => nodos(raiz, n => n._t).map(n => n._t);
  const disparar = (n, ev) => (n.listeners[ev] || []).map(f => f());
  const encEq = { titulo: 'Tu uso de MotorStats', intro: 'Intro', gracias: 'Gracias fake', saludo: 'Hola', tipo: 'equipo', roles: E.ROLES_EQUIPO, lugaresLibres: 2,
    preguntas: [{ id: 'p2', texto: '¿Qué esperabas?', tipo: 'abierta', obligatoria: true }] };
  const raizE = nodoFalso('div');
  let envioEq = null; const cambios = [];
  const ctlE = RENDER.montar(raizE, encEq, { doc: docFalso, alCambiar: (b) => cambios.push(b), onEnviar: async (r, q) => { envioEq = { r: r, q: q }; return { gracias: 'Listo', equipo: true }; }, compartir: async () => 'Link copiado' });
  const inpNombre = nodos(raizE, n => n.tag === 'input' && n.id === 'enc-nombre')[0];
  check('16 · el paso 0 existe: «¿Quién responde?», nombre con autocomplete="name" y su label real', textoDe(raizE).indexOf('¿Quién responde?') !== -1 && !!inpNombre && inpNombre.attrs.autocomplete === 'name'
    && nodos(raizE, n => n.tag === 'label' && n.attrs.for === 'enc-nombre').length === 1 && inpNombre.maxLength === 60);
  check('16 · el rol es un radiogroup con los 7 roles de la lista', (() => { const g = nodos(raizE, n => n.attrs.role === 'radiogroup'); return g.length === 1 && nodos(g[0], n => n.tag === 'input' && n.type === 'radio').length === E.ROLES_EQUIPO.length; })());
  check('16 · «Quedan 2 lugares.» cuando viene lugaresLibres', textoDe(raizE).indexOf('Quedan 2 lugares.') !== -1);
  check('16 · antes de «Empezar» no hay ninguna pregunta en pantalla', nodos(raizE, n => n.attrs.role === 'group').length === 0);
  disparar(nodos(raizE, n => n.tag === 'button' && n._t === 'Empezar')[0], 'click');
  check('16 · «Empezar» sin nombre ni rol no avanza y marca los dos errores', nodos(raizE, n => n.attrs.role === 'group').length === 0 && textoDe(raizE).some(t => /Escribí tu nombre/.test(t)) && textoDe(raizE).indexOf('Elegí tu rol.') !== -1);
  inpNombre.value = '  Laura   Gómez '; disparar(inpNombre, 'input');
  const radAn = nodos(raizE, n => n.tag === 'input' && n.type === 'radio' && n.value === 'Analista')[0];
  radAn.checked = true; disparar(radAn, 'change');
  check('16 · el borrador sale por alCambiar con nombre y rol', cambios.length >= 2 && cambios[cambios.length - 1].rol === 'Analista' && /Laura/.test(cambios[cambios.length - 1].nombre));
  disparar(nodos(raizE, n => n.tag === 'button' && n._t === 'Empezar')[0], 'click');
  check('16 · con nombre y rol válidos, aparecen las preguntas (sin la del rol) y la identidad queda limpia', nodos(raizE, n => n.attrs.role === 'group').length === 1 && ctlE.ident.nombre === 'Laura Gómez' && ctlE.ident.rol === 'Analista');
  const taE = nodos(raizE, n => n.tag === 'textarea')[0];
  taE.value = 'quería ordenar la semana'; disparar(taE, 'input');
  await nodos(raizE, n => n.tag === 'button' && n._t === 'Enviar respuestas')[0].listeners.click[0]();
  check('16 · onEnviar recibe las respuestas y la identidad (nombre y rol)', envioEq && envioEq.r.p2 === 'quería ordenar la semana' && envioEq.q.nombre === 'Laura Gómez' && envioEq.q.rol === 'Analista', envioEq);
  check('16 · el «gracias» del equipo trae «Pasales este mismo link» y el botón Compartir', textoDe(raizE).some(t => /Pasales este mismo link/.test(t)) && textoDe(raizE).indexOf('Compartir') !== -1 && textoDe(raizE).indexOf('Listo') !== -1);
  check('16 · el «gracias» de PERSONA no lo trae', (() => {
    const rp = nodoFalso('div');
    const cp = RENDER.montar(rp, { titulo: 'T', gracias: 'G', preguntas: [{ id: 'p2', texto: 'q', tipo: 'abierta', obligatoria: false }] }, { doc: docFalso, onEnviar: async () => ({ gracias: 'G' }) });
    return !!cp && textoDe(rp).indexOf('Compartir') === -1 && !textoDe(rp).some(t => /Pasales/.test(t));
  })());
  /* el nombre repetido vuelve al paso 0 sin perder lo contestado */
  const raizR = nodoFalso('div');
  const ctlR = RENDER.montar(raizR, encEq, { doc: docFalso, borrador: { nombre: 'Repe Tido', rol: 'Otro', respuestas: { p2: 'contesté esto' } },
    onEnviar: async () => { throw Object.assign(new Error('Ya hay una respuesta con ese nombre. Si sos otra persona, agregá tu apellido.'), { codigo: 'NOMBRE_REPETIDO' }); } });
  check('16 · con un borrador completo el paso 0 se muestra SIEMPRE, precargado, con «Seguir como…»', nodos(raizR, n => n.attrs.role === 'group').length === 0 && nodos(raizR, n => n.id === 'enc-nombre')[0].value === 'Repe Tido' && textoDe(raizR).indexOf('Seguir como Repe Tido') !== -1);
  disparar(nodos(raizR, n => n.tag === 'button' && n._t === 'Seguir como Repe Tido')[0], 'click');
  check('16 · «Seguir como» pasa a las preguntas con lo contestado restaurado', nodos(raizR, n => n.attrs.role === 'group').length === 1 && nodos(raizR, n => n.tag === 'textarea')[0].value === 'contesté esto' && ctlR.respuestas.p2 === 'contesté esto');
  await nodos(raizR, n => n.tag === 'button' && n._t === 'Enviar respuestas')[0].listeners.click[0]();
  const inpR = nodos(raizR, n => n.tag === 'input' && n.id === 'enc-nombre')[0];
  check('16 · NOMBRE_REPETIDO vuelve al paso 0, con el mensaje junto al campo y SIN perder el borrador', !!inpR && inpR.value === 'Repe Tido' && textoDe(raizR).some(t => /agregá tu apellido/.test(t)) && ctlR.respuestas.p2 === 'contesté esto');
  check('16 · un borrador con un rol o una opción que ya no existe se descarta', (() => {
    const r2 = nodoFalso('div');
    const c2 = RENDER.montar(r2, encEq, { doc: docFalso, borrador: { nombre: 'Ok Nombre', rol: 'Presidente', respuestas: { p2: 5, zzz: 'x' } } });
    return c2.ident.rol === '' && !('p2' in c2.respuestas) && !('zzz' in c2.respuestas) && nodos(r2, n => n.tag === 'input' && n.id === 'enc-nombre').length === 1;
  })());
  let terminal = null;
  const raizT = nodoFalso('div');
  RENDER.montar(raizT, encEq, { doc: docFalso, borrador: { nombre: 'Tarde Gente', rol: 'Otro', respuestas: { p2: 'x' } }, alTerminar: (e) => { terminal = e.codigo; },
    onEnviar: async () => { throw Object.assign(new Error('Ya respondió todo el cuerpo técnico. ¡Gracias!'), { codigo: 'ENCUESTA_COMPLETA' }); } });
  disparar(nodos(raizT, n => n.tag === 'button' && n._t === 'Seguir como Tarde Gente')[0], 'click');
  await nodos(raizT, n => n.tag === 'button' && n._t === 'Enviar respuestas')[0].listeners.click[0]();
  check('16 · ENCUESTA_COMPLETA es un estado final (alTerminar), no un botón que reintenta', terminal === 'ENCUESTA_COMPLETA');

  /* la puerta de verdad, en un sandbox con localStorage falso */
  const vm = require('vm');
  const CODIGO_EQ = 'CodigoDeEquipoInventado_1234567890abcdef';
  const memStorage = () => {
    const d = {}; const log = [];
    return { d: d, log: log, getItem: (k) => (Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null),
      setItem: (k, v) => { d[k] = String(v); log.push([k, String(v)]); }, removeItem: (k) => { delete d[k]; } };
  };
  async function correrPuerta(storage, nav, opt) {
    const raizP = nodoFalso('div');
    const llamadas = [];
    const href = 'https://motorstats.ar/encuesta.html?e=' + CODIGO_EQ;
    const sb = { document: Object.assign({}, docFalso, { getElementById: (i) => (i === 'encuesta-raiz' ? raizP : null) }),
      window: { location: { search: '?e=' + CODIGO_EQ, href: href } }, localStorage: storage, crypto: require('crypto').webcrypto,
      btoa: (s) => Buffer.from(s, 'binary').toString('base64'), URLSearchParams: URLSearchParams, navigator: nav || {}, console: console, SGADD_ENCUESTA_RENDER: RENDER,
      Uint8Array: Uint8Array, JSON: JSON, TextEncoder: TextEncoder,
      fetch: async (url, init) => {
        const cuerpo = JSON.parse(init.body); llamadas.push({ url: url, cuerpo: cuerpo });
        if (/\/ver$/.test(url) && opt && opt.verError) return { ok: false, json: async () => ({ ok: false, codigo: opt.verError, mensaje: 'Estado final' }) };
        const j = /\/ver$/.test(url) ? Object.assign({ ok: true }, (opt && opt.enc) || encEq, { lugaresLibres: undefined }) : { ok: true, gracias: 'Gracias fake', equipo: true };
        return { ok: true, json: async () => j };
      } };
    global.document = sb.document;
    vm.runInNewContext(puerta, sb);
    await new Promise(r => setTimeout(r, 40));
    return { raizP: raizP, llamadas: llamadas, href: href };
  }
  const alm = memStorage();
  const p1 = await correrPuerta(alm);
  check('16 · la puerta pide /encuesta/ver con el código en el cuerpo y muestra el paso 0', p1.llamadas.length === 1 && /\/ver$/.test(p1.llamadas[0].url) && p1.llamadas[0].cuerpo.codigo === CODIGO_EQ
    && nodos(p1.raizP, n => n.tag === 'input' && n.id === 'enc-nombre').length === 1);
  const inP = nodos(p1.raizP, n => n.id === 'enc-nombre')[0]; inP.value = 'Laura Gómez'; disparar(inP, 'input');
  const rP = nodos(p1.raizP, n => n.tag === 'input' && n.value === 'Analista')[0]; rP.checked = true; disparar(rP, 'change');
  disparar(nodos(p1.raizP, n => n.tag === 'button' && n._t === 'Empezar')[0], 'click');
  const taP = nodos(p1.raizP, n => n.tag === 'textarea')[0]; taP.value = 'mi borrador'; disparar(taP, 'input');
  const claveB = Object.keys(alm.d).find(k => /^sgadd\.encuesta\.borrador\.[0-9a-f]{32}$/.test(k)) || 'sin-clave';
  check('16 · el borrador se guarda en el dispositivo bajo un hash del código (32 hex)', !!alm.d[claveB] && JSON.stringify(JSON.parse(alm.d[claveB])) === JSON.stringify({ nombre: 'Laura Gómez', rol: 'Analista', respuestas: { p2: 'mi borrador' } }), alm.d);
  check('16 · el borrador NO guarda el código: ni en la clave ni en ningún valor de lo que la puerta escribió', alm.log.length > 0 && alm.log.every(([k, v]) => k.indexOf(CODIGO_EQ) === -1 && v.indexOf(CODIGO_EQ) === -1 && v.indexOf('CodigoDeEquipo') === -1), alm.log);
  check('16 · hasta acá no se escribió el id de dispositivo (solo al responder)', !('sgadd.encuesta.dispositivo' in alm.d));
  /* volver a abrir: se restaura */
  const p2 = await correrPuerta(alm, { clipboard: { writeText: async (u) => { p2.copiado = u; } } });
  check('16 · al volver, el paso 0 sale precargado con «Seguir como Laura Gómez»', nodos(p2.raizP, n => n.id === 'enc-nombre')[0].value === 'Laura Gómez' && textoDe(p2.raizP).indexOf('Seguir como Laura Gómez') !== -1);
  disparar(nodos(p2.raizP, n => n.tag === 'button' && n._t === 'Seguir como Laura Gómez')[0], 'click');
  check('16 · y al seguir, las preguntas traen lo contestado', nodos(p2.raizP, n => n.tag === 'textarea')[0].value === 'mi borrador' && textoDe(p2.raizP).some(t => /Respondés como Laura Gómez · Analista/.test(t)));
  await nodos(p2.raizP, n => n.tag === 'button' && n._t === 'Enviar respuestas')[0].listeners.click[0]();
  const post2 = p2.llamadas.find(c => /\/responder$/.test(c.url));
  check('16 · al enviar manda nombre, rol, respuestas y un id de dispositivo con la forma que el servidor acepta', post2 && post2.cuerpo.nombre === 'Laura Gómez' && post2.cuerpo.rol === 'Analista' && post2.cuerpo.respuestas.p2 === 'mi borrador'
    && /^[A-Za-z0-9_-]{16,40}$/.test(post2.cuerpo.dispositivo) && E.dispositivoValido(post2.cuerpo.dispositivo) === post2.cuerpo.dispositivo, post2);
  check('16 · enviado bien, el borrador se borra y queda el id de dispositivo (no el código)', !(claveB in alm.d) && /^[A-Za-z0-9_-]{16,40}$/.test(alm.d['sgadd.encuesta.dispositivo'] || '')
    && Object.keys(alm.d).every(k => k.indexOf(CODIGO_EQ) === -1) && Object.values(alm.d).every(v => v.indexOf(CODIGO_EQ) === -1));
  check('16 · el «gracias» real trae «Pasales este mismo link»', textoDe(p2.raizP).some(t => /Pasales este mismo link/.test(t)));
  await nodos(p2.raizP, n => n.tag === 'button' && n._t === 'Compartir')[0].listeners.click[0]();
  check('16 · Compartir sin navigator.share copia el link actual (el mismo)', p2.copiado === p2.href);
  delete global.document;
  const puertaSolo = puerta.replace(/\/\*[\s\S]*?\*\//g, '');
  check('16 · la puerta escribe en storage solo borrador y dispositivo (nunca una variable del código)', (puertaSolo.match(/setItem\([^)]*\)/g) || []).every(c => !/codigo/i.test(c)) && /claveDeBorrador/.test(puertaSolo) && (puertaSolo.match(/(?:get|set|remove)Item\([^)]*\)/g) || []).every(c => !/\bcod(igo|e)?\b/i.test(c)));
  check('16 · sigue sin sessionStorage, cookies ni indexedDB, ni replaceState', !/sessionStorage|document\.cookie|indexedDB|replaceState|pushState/.test(puertaSolo));
  check('16 · con el storage bloqueado la puerta funciona igual (todo va en try/catch)', /function almacenLocal\(\)[\s\S]{0,200}catch/.test(puertaSolo));
  check('16 · el render sigue sin innerHTML con el paso 0', !/innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(sinComentarios(render)));
  check('16 · la CSP de encuesta.html sigue igual (no hace falta abrir nada para el equipo)', /connect-src https:\/\/estadisticas-backend\.vercel\.app http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*(;|$)/.test(csp) && csp.indexOf('unsafe-eval') === -1);

  /* --- el panel */
  seccion('17 · El panel: elegir «Equipo del club», el cupo propuesto y los botones');
  check('17 · cupoPropuesto: los usuarios del club (mínimo 1, tope 15); sin dato, 3', ADM.cupoPropuesto('x', { x: 4 }) === 4 && ADM.cupoPropuesto('x', { x: 0 }) === 1 && ADM.cupoPropuesto('x', { x: 40 }) === 15
    && ADM.cupoPropuesto('y', { x: 4 }) === 3 && ADM.cupoPropuesto('', { x: 4 }) === 3 && ADM.cupoPropuesto('x', {}) === 3 && ADM.cupoPropuesto('x', undefined) === 3);
  check('17 · el cupo editable va de 1 a 15', ADM.cupoValido(1) && ADM.cupoValido('15') && !ADM.cupoValido(0) && !ADM.cupoValido(16) && !ADM.cupoValido('') && !ADM.cupoValido(2.5));
  const f0 = Object.assign({}, ADM._adm.f);
  Object.assign(ADM._adm.f, { tipo: 'equipo', plantillaId: 'a', nombre: 'Contacto X', whatsapp: NUM, cupo: 0 });
  check('17 · generar un link de equipo exige un cupo válido', ADM.faltanLink().some(x => /cupo/.test(x)));
  ADM._adm.f.cupo = 4;
  check('17 · con cupo válido no falta nada', ADM.faltanLink().length === 0);
  const linksMock = [{ id: 'eq12345678', tipo: 'equipo', nombre: 'Contacto X', plantillaId: 'a', cupo: 3, respondidos: 2, estadoEfectivo: 'abierto', creado: '2026-12-13T10:00:00Z', vence: '2026-12-27T23:59:59Z', respuestasEquipo: [] },
    { id: 'eq00000000', tipo: 'equipo', nombre: 'Contacto Y', plantillaId: 'a', cupo: 3, respondidos: 1, estadoEfectivo: 'revocado', creado: '2026-12-13T10:00:00Z', vence: '2026-12-27T23:59:59Z', respuestasEquipo: [] },
    { id: 'pe12345678', nombre: 'Persona Z', plantillaId: 'a', estadoEfectivo: 'enviado', creado: '2026-12-13T10:00:00Z', vence: '2026-12-27T23:59:59Z' }];
  Object.assign(ADM._adm, { abierto: true, cargado: true, cargando: false, errorCarga: false, plantillas: [A], editId: '', borrador: null,
    staffPorClub: { 'club-ficticio': 4 }, links: linksMock, respuestas: {} });
  const htmlPanel = ADM.adminHtml();
  check('17 · el formulario ofrece «Una persona» / «Equipo del club» y, en equipo, el cupo editable', /data-enc-link="tipo"/.test(htmlPanel) && /Una persona/.test(htmlPanel) && /Equipo del club/.test(htmlPanel) && /data-enc-link="cupo"[^>]*value="4"/.test(htmlPanel) && /min="1" max="15"/.test(htmlPanel));
  check('17 · en equipo el nombre es el del CONTACTO', /Nombre del contacto/.test(htmlPanel));
  check('17 · la lista muestra el chip «Equipo · 2 de 3 respondieron»', /Equipo · 2 de 3 respondieron/.test(htmlPanel));
  const filas = htmlPanel.split('<tr>');
  const filaAbierta = filas.find(x => /eq12345678/.test(x)), filaCerrada = filas.find(x => /eq00000000/.test(x)), filaPersona = filas.find(x => /pe12345678/.test(x));
  check('17 · el equipo abierto tiene Recordatorio, Sumar lugares, Cerrar, Regenerar y Ver respuestas', ['recordatorio', 'sumar-lugares', 'revocar', 'regenerar', 'ver'].every(a => filaAbierta.indexOf('data-enc="' + a + '"') !== -1) && />Cerrar</.test(filaAbierta));
  check('17 · el equipo cerrado ya no ofrece Cerrar, Recordatorio ni Sumar lugares (sí Regenerar y Ver)', filaCerrada.indexOf('data-enc="revocar"') === -1 && filaCerrada.indexOf('data-enc="recordatorio"') === -1 && filaCerrada.indexOf('data-enc="sumar-lugares"') === -1 && filaCerrada.indexOf('data-enc="regenerar"') !== -1 && filaCerrada.indexOf('data-enc="ver"') !== -1);
  check('17 · la fila de persona no tiene botones de equipo', filaPersona.indexOf('recordatorio') === -1 && filaPersona.indexOf('sumar-lugares') === -1 && /data-enc="revocar"/.test(filaPersona));
  ADM._adm.f.tipo = 'persona';
  check('17 · en «Una persona» no aparece el cupo', !/data-enc-link="cupo"/.test(ADM.adminHtml()));
  /* acciones: confirmar o no */
  const confirmaciones = [], pedidosApi = [];
  global.SGADD_CONFIRMAR = { abrir: (o) => { confirmaciones.push(o); } };
  global.SGADD_DATA = { guardarEncuesta: async (p) => { pedidosApi.push(p); return p.accion === 'recordatorio' ? { ok: true, mensaje: 'MSJ', whatsappUrl: 'https://wa.me/' + NUM } : { ok: true }; },
    encuestas: async () => ({ plantillas: [A], links: linksMock, respuestas: {}, staffPorClub: {} }) };
  ADM.sumarLugares('eq12345678');
  ADM._adm.sumar.valor = '5';
  ADM.confirmarSumar();
  check('17 · Sumar lugares pasa por SGADD_CONFIRMAR (diff del cupo) y no escribe hasta confirmar', confirmaciones.length === 1 && /Sumar/.test(confirmaciones[0].confirmar) && confirmaciones[0].cambios.some(c => c.label === 'Cupo' && c.antes === '3' && c.despues === '5') && pedidosApi.length === 0);
  await confirmaciones[0].alConfirmar();
  check('17 · al confirmar manda {accion: sumarLugares, id, cupo}', pedidosApi.length === 1 && pedidosApi[0].accion === 'sumarLugares' && pedidosApi[0].cupo === 5 && pedidosApi[0].id === 'eq12345678');
  ADM.sumarLugares('eq12345678');
  ADM._adm.sumar.valor = '3';
  ADM.confirmarSumar();
  check('17 · un cupo nuevo menor o igual no llega ni al modal', confirmaciones.length === 1 && /mayor que 3/.test(ADM._adm.error));
  ADM._adm.error = ''; ADM._adm.sumar = null;
  await ADM.accionLink('revocar', 'eq12345678');
  check('17 · Cerrar pasa por SGADD_CONFIRMAR con el texto de cerrar', confirmaciones.length === 2 && confirmaciones[1].confirmar === 'Cerrar' && /se conservan/.test(JSON.stringify(confirmaciones[1].cambios)));
  await ADM.accionLink('regenerar', 'eq12345678');
  check('17 · Regenerar pasa por SGADD_CONFIRMAR y avisa que se conservan cupo y respuestas', confirmaciones.length === 3 && /se conservan/.test(JSON.stringify(confirmaciones[2].cambios)));
  await ADM.recordatorio('eq12345678');
  check('17 · el Recordatorio NO pasa por el modal (no escribe) y deja el mensaje para abrir wa.me', confirmaciones.length === 3 && pedidosApi[pedidosApi.length - 1].accion === 'recordatorio' && !!ADM._adm.recordatorio && ADM._adm.recordatorio.mensaje === 'MSJ');
  const srcAdm = leer('js/sgadd-encuestas-admin.js');
  check('17 · crear el link de equipo también va por hacer() → SGADD_CONFIRMAR', /return hacer\(\{ accion: 'crearLink', tipo: 'equipo'/.test(srcAdm));
  check('17 · el panel lee los clubes del catálogo que ya tiene (SGADD_CLIENTES), sin pedir nada nuevo', /SGADD_CLIENTES\.estado\.clubes/.test(srcAdm) && !/fetch\(/.test(srcAdm));
  delete global.SGADD_CONFIRMAR; delete global.SGADD_DATA; delete global.window;
  Object.assign(ADM._adm, { abierto: false, envio: null, recordatorio: null, sumar: null, plantillas: [], links: [], f: f0, staffPorClub: {} });
  /* respuestas del equipo, agrupadas por rol, por textContent */
  {
    const mk = (tag) => {
      const n = { tag: tag, children: [], style: {}, className: '', _t: '', appendChild(c) { n.children.push(c); return c; } };
      Object.defineProperty(n, 'textContent', { get() { return n._t; }, set(v) { n._t = String(v); } });
      Object.defineProperty(n, 'innerHTML', { set() { throw new Error('innerHTML usado'); } });
      return n;
    };
    const cajaR = mk('div');
    global.document = { getElementById: (i) => (i === 'encRespuesta' ? cajaR : null), createElement: mk };
    Object.assign(ADM._adm, { verId: 'eq1', links: [{ id: 'eq1', tipo: 'equipo', nombre: 'Contacto', cupo: 3, plantilla: { preguntas: [{ id: 'p1', texto: 'Rol', tipo: 'una', rol: true }, { id: 'p2', texto: 'Qué', tipo: 'abierta' }] },
      respuestasEquipo: [{ lugar: 1, nombre: '<b>Hostil</b>', rol: 'Analista', fecha: '2026-12-13T10:00:00Z', dispositivoRepetido: true, respuestas: { p2: 'x' } },
        { lugar: 2, nombre: 'Otro Analista', rol: 'Analista', fecha: '2026-12-13T10:00:00Z', dispositivoRepetido: false, respuestas: { p2: 'y' } },
        { lugar: 3, nombre: 'Un DT', rol: 'DT principal', fecha: '2026-12-13T10:00:00Z', dispositivoRepetido: false, respuestas: { p2: 'z' } }] }] });
    ADM.posPintado();
    const todo = []; (function rec(n) { todo.push(n._t); n.children.forEach(rec); })(cajaR);
    check('17 · Ver respuestas del equipo: agrupa por rol, con el nombre (como texto), «mismo dispositivo» y sin la pregunta del rol',
      todo.indexOf('Analista') !== -1 && todo.indexOf('DT principal') !== -1 && todo.some(t => /<b>Hostil<\/b> · 13\/12\/2026 · mismo dispositivo/.test(t)) && todo.indexOf('Rol') === -1 && todo.indexOf('Qué') !== -1 && todo.filter(t => /mismo dispositivo/.test(t)).length === 1, todo);
    delete global.document;
    Object.assign(ADM._adm, { verId: '', links: [] });
  }

  /* --- 17 · versiones y deriva */
  seccion('17 · ?v=435 uniforme');
  const versiones = new Set((leer('index.html').match(/\?v=\d+/g) || []));
  check('17 · index.html: TODAS las apariciones de ?v= son ?v=435', versiones.size === 1 && versiones.has('?v=435'), [...versiones]);
  /* encuesta.html va con la MISMA versión que la app: comparte el render, y el service worker sirve los `?v=` caché primero. */
  check('17 · encuesta.html pide sus módulos con la versión de index.html, y CLAUDE.md la dice', (() => {
    const v = [...versiones][0];
    const suyas = new Set(html.match(/\?v=\d+/g) || []);
    return suyas.size === 1 && suyas.has(v) && leer('CLAUDE.md').indexOf('Versión actual de assets: `' + v + '`') !== -1;
  })());

  /* ================================ 18 · vuelta 2 del punto 190 */
  seccion('18 · Con el kvMemoria REAL, sin parches: ningún comando que el KV en memoria no tenga');
  const KVR = kvMemoria();
  const dR = { kv: KVR, padron: {} };
  const admR = (b) => R.manejarEncuestasEscribir(pedido(tokAdmin, b), dR);
  const statusR = [];
  const anotar = (r) => { statusR.push(r.status); return r; };
  anotar(await admR({ accion: 'sembrar' }));
  const eqR = anotar(await admR({ accion: 'crearLink', tipo: 'equipo', cupo: 2, plantillaId: 'a', nombre: 'Contacto Real', whatsapp: NUM, dias: 14 }));
  const cRR = codDe(eqR.body), idRR = eqR.body.registro.id;
  const verRn = async (c) => anotar(await R.manejarEncuestaVer(pedido(null, { codigo: c }), dR));
  const respR = async (c, nombre) => anotar(await R.manejarEncuestaResponder(pedido(null, { codigo: c, nombre: nombre, rol: 'Analista', respuestas: bueno }), dR));
  check('18 · equipo / kvMemoria real: ver da 200', (await verRn(cRR)).status === 200);
  check('18 · responder 1 y 2 dan 200, con lugaresLibres 1 en el medio', (await respR(cRR, 'Real Uno')).status === 200 && (await verRn(cRR)).body.lugaresLibres === 1 && (await respR(cRR, 'Real Dos')).status === 200);
  check('18 · la tercera: 409 completa; ver: 409 completa', (await respR(cRR, 'Real Tres')).body.codigo === 'ENCUESTA_COMPLETA' && (await verRn(cRR)).body.codigo === 'ENCUESTA_COMPLETA');
  const listaR = anotar(await R.manejarEncuestas(pedido(tokAdmin), dR));
  const linkR = listaR.body.links.find(l => l.id === idRR);
  check('L2 · con el cupo lleno, el campo crudo `estado` del listado dice «completo», igual que estadoEfectivo', linkR.estado === 'completo' && linkR.estadoEfectivo === 'completo' && linkR.respondidos === 2, linkR);
  check('18 · el listado nunca expone el nonce de los lugares', JSON.stringify(listaR.body).indexOf('nonce') === -1);
  check('18 · sumarLugares, recordatorio, cerrar y regenerar andan sobre el kvMemoria real', anotar(await admR({ accion: 'sumarLugares', id: idRR, cupo: 4 })).status === 200
    && anotar(await admR({ accion: 'recordatorio', id: idRR })).status === 200 && anotar(await admR({ accion: 'regenerar', id: idRR })).status === 200 && anotar(await admR({ accion: 'revocar', id: idRR })).status === 200);
  const perR = anotar(await admR({ accion: 'crearLink', plantillaId: 'a', nombre: 'Per Real', whatsapp: NUM, dias: 14 }));
  const cPR = codDe(perR.body);
  check('18 · persona / kvMemoria real: ver 200, responder 200, la segunda 409', (await verRn(cPR)).status === 200
    && anotar(await R.manejarEncuestaResponder(pedido(null, { codigo: cPR, respuestas: Object.assign({ p1: 'Analista' }, bueno) }), dR)).status === 200
    && anotar(await R.manejarEncuestaResponder(pedido(null, { codigo: cPR, respuestas: Object.assign({ p1: 'Analista' }, bueno) }), dR)).status === 409);
  check('18 · NINGÚN 503 en todo el recorrido (un 503 sería un comando que el KV en memoria no implementa)', statusR.indexOf(503) === -1 && statusR.length > 14, statusR);
  {
    const fuente = leer('server/lib/encuestas.js') + '\n' + leer('server/rutas/encuestas.js');
    const comandos = [...new Set([...fuente.matchAll(/comando\(\[\s*'([A-Z]+)'/g)].map(m => m[1]))];
    const metodos = [...new Set([...fuente.matchAll(/(?:almacen\(deps\)|\ba)\.(comando|leer[A-Za-z]*|escribir[A-Za-z]*|borrar|tamano[A-Za-z]*)\(/g)].map(m => m[1]))];
    const noImpl = comandos.filter(c => ['HSETNX', 'HDEL'].indexOf(c) === -1);
    const sinMetodo = metodos.filter(m => typeof KVR[m] !== 'function');
    check('18 · cada comando literal (' + comandos.join(', ') + ') y cada método del KV que usa encuestas EXISTE en kv-memoria.js', noImpl.length === 0 && sinMetodo.length === 0, { noImpl, sinMetodo });
    check('18 · el código de encuestas ya no usa HKEYS ni HLEN', !/HKEYS|HLEN/.test(fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
  }

  /* --- la pregunta del rol de las plantillas YA guardadas: se resuelve al leer, sin escribir */
  seccion('18 · Plantillas guardadas antes del 190: el rol se resuelve AL LEER, sin escribir en el KV');
  const viejaA = JSON.parse(JSON.stringify(E.plantillasDeArranque()[0]));
  viejaA.preguntas.forEach((q) => { delete q.rol; });
  const KV3 = kvMemoria();
  KV3.hashes[E.CLAVE_PLANTILLAS] = { a: JSON.stringify(viejaA) };
  const deps3 = { kv: KV3, padron: {} };
  const opsAntes = KV3.ops.length;
  const leida = await E.listarPlantillas(deps3);
  check('18 · una plantilla sin marca, con p1 «una» y las opciones de rol de arranque: se trata como la de rol', leida.a.preguntas[0].rol === true && leida.a.preguntas.filter(q => q.rol).length === 1);
  check('18 · y SOLO en memoria: lo guardado en el KV no cambió', !('rol' in JSON.parse(KV3.hashes[E.CLAVE_PLANTILLAS].a).preguntas[0]));
  const aseg3 = await E.asegurarPlantillas(deps3);
  check('18 · asegurarPlantillas no migra ni escribe: 0 sembradas y lo guardado sigue igual', aseg3.sembradas === 0 && !('rol' in JSON.parse(KV3.hashes[E.CLAVE_PLANTILLAS].a).preguntas[0]) && KV3.ops.slice(opsAntes).every(o => o === 'HGETALL'), KV3.ops.slice(opsAntes));
  const otraOp = JSON.parse(JSON.stringify(viejaA)); otraOp.id = 'c'; otraOp.preguntas[0].opciones = ['Entrenador', 'Otro'];
  const yaMarca = JSON.parse(JSON.stringify(viejaA)); yaMarca.id = 'd'; yaMarca.preguntas[2].rol = true;
  const noUna = JSON.parse(JSON.stringify(viejaA)); noUna.id = 'e'; noUna.preguntas[0] = { id: 'p1', texto: 'x', tipo: 'abierta', obligatoria: false };
  KV3.hashes[E.CLAVE_PLANTILLAS].c = JSON.stringify(otraOp); KV3.hashes[E.CLAVE_PLANTILLAS].d = JSON.stringify(yaMarca); KV3.hashes[E.CLAVE_PLANTILLAS].e = JSON.stringify(noUna);
  const leida2 = await E.listarPlantillas(deps3);
  check('18 · con otras opciones, con otra pregunta ya marcada o con p1 que no es «una»: no se toca nada', !leida2.c.preguntas[0].rol && leida2.d.preguntas[0].rol !== true && leida2.d.preguntas[2].rol === true && !leida2.e.preguntas[0].rol);
  check('18 · sin una plantilla (o sin preguntas) rolPorDefecto no rompe', E.rolPorDefecto(undefined) === undefined && E.rolPorDefecto({ preguntas: [] }).preguntas.length === 0);
  const eqV = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'crearLink', tipo: 'equipo', cupo: 3, plantillaId: 'a', nombre: 'Contacto Viejo', whatsapp: NUM, dias: 14 }), deps3);
  const cV3 = codDe(eqV.body);
  const verV = await R.manejarEncuestaVer(pedido(null, { codigo: cV3 }), deps3);
  check('18 · un link de equipo armado desde la plantilla vieja NO pregunta el rol (p1 omitida)', verV.status === 200 && !verV.body.preguntas.some(q => q.id === 'p1') && verV.body.preguntas.length === 7);
  /* un link de equipo YA CONGELADO sin la marca (creado antes) */
  const linkV = await E.leerLink(eqV.body.registro.id, deps3);
  delete linkV.plantilla.preguntas[0].rol;
  await E.guardarLink(linkV, deps3);
  const verV2 = await R.manejarEncuestaVer(pedido(null, { codigo: cV3 }), deps3);
  const resV = await R.manejarEncuestaResponder(pedido(null, { codigo: cV3, nombre: 'Viejo Congelado', rol: 'Analista', respuestas: bueno }), deps3);
  check('18 · y uno YA congelado sin la marca tampoco: la puerta omite p1 y responder no la exige', !verV2.body.preguntas.some(q => q.id === 'p1') && resV.status === 200, resV.body);
  const perV = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'crearLink', plantillaId: 'a', nombre: 'Persona Vieja', whatsapp: NUM, dias: 14 }), deps3);
  check('18 · un link de PERSONA desde la plantilla vieja sigue preguntando el rol', (await R.manejarEncuestaVer(pedido(null, { codigo: codDe(perV.body) }), deps3)).body.preguntas.some(q => q.id === 'p1'));
  check('18 · todo lo de la plantilla vieja fue contra un KV en memoria (el real no se tocó)', usosReales.length === 0);

  /* --- el editor: el control de la pregunta de rol */
  seccion('18 · El editor del panel: «Es la pregunta de rol»');
  const bR = ADM.borradorDe(A);
  check('18 · marcarRol: a lo sumo UNA; marcar otra desmarca la anterior; desmarcar deja ninguna', (() => {
    const b = ADM.borradorDe(A);
    ADM.marcarRol(b, 2, true);
    const una = b.preguntas.filter(q => q.rol).length === 1 && b.preguntas[2].rol === true && !b.preguntas[0].rol;
    ADM.marcarRol(b, 2, false);
    return una && b.preguntas.every(q => !q.rol);
  })());
  check('18 · guardar la plantilla manda la marca (la de arranque, o la que el admin elija)', (() => { const b = ADM.borradorDe(A); ADM.marcarRol(b, 3, true); const p = ADM.plantillaDe(b); return p.preguntas[3].rol === true && p.preguntas.filter(q => q.rol).length === 1 && E.validarPlantilla(p).ok; })());
  Object.assign(ADM._adm, { abierto: true, cargado: true, cargando: false, errorCarga: false, plantillas: [A], editId: 'a', borrador: ADM.borradorDe(A), links: [], respuestas: {} });
  const htmlEd = ADM.adminHtml();
  const nCtl = (htmlEd.match(/data-enc-campo="rol"/g) || []).length;
  check('18 · el editor muestra un control por pregunta con el texto pedido, y p1 viene marcada', nCtl === 8 && htmlEd.indexOf('Es la pregunta de rol (no se muestra en links de equipo)') !== -1 && /data-enc-campo="rol" data-i="0" checked/.test(htmlEd) && !/data-enc-campo="rol" data-i="1" checked/.test(htmlEd));
  Object.assign(ADM._adm, { abierto: false, plantillas: [], editId: '', borrador: null });
  check('18 · dos preguntas de rol en una plantilla: el servidor la rechaza igual', !E.validarPlantilla(Object.assign({}, base, { preguntas: [{ texto: 'a', tipo: 'abierta', rol: true }, { texto: 'b', tipo: 'abierta', rol: true }] })).ok);

  /* --- destildar «Es la pregunta de rol» se respeta */
  seccion('18 · Hallazgo 2: destildar la pregunta de rol se respeta (rol:false explícito)');
  {
    check('18 · validarPlantilla conserva rol:false (y «false» como string) y no inventa la propiedad si no viene',
      E.validarPlantilla(Object.assign({}, base, { preguntas: [{ id: 'p1', texto: 'q', tipo: 'abierta', rol: false }] })).plantilla.preguntas[0].rol === false
      && E.validarPlantilla(Object.assign({}, base, { preguntas: [{ id: 'p1', texto: 'q', tipo: 'abierta', rol: 'false' }] })).plantilla.preguntas[0].rol === false
      && !('rol' in E.validarPlantilla(base).plantilla.preguntas[0]));
    const KVrol = kvMemoria();
    const dRol = { kv: KVrol, padron: {} };
    await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'sembrar' }), dRol);
    const bB = ADM.borradorDe(E.plantillasDeArranque()[1]);
    ADM.marcarRol(bB, 0, false);
    const pB = ADM.plantillaDe(bB);
    check('18 · el editor manda rol:false en p1 al destildar', pB.preguntas[0].rol === false && pB.preguntas.every(q => q.rol === false));
    const gB = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'guardarPlantilla', plantilla: pB }), dRol);
    const opsRol = KVrol.ops.length;
    const leidaB = await E.listarPlantillas(dRol);
    const lista2 = await R.manejarEncuestas(pedido(tokAdmin), dRol);
    check('18 · guardada la B con p1 destildada, al releer rol es false (no vuelve el default)', gB.status === 200 && leidaB.b.preguntas[0].rol === false && lista2.body.plantillas.find(x => x.id === 'b').preguntas[0].rol === false, leidaB.b.preguntas[0]);
    check('18 · y leer/listar no escribe nada en el KV (0 HSET)', KVrol.ops.slice(opsRol).every(o => !/^(HSET|HSETNX|HMSET|HDEL|DEL)$/.test(o)), KVrol.ops.slice(opsRol));
    const eqRol = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'crearLink', tipo: 'equipo', cupo: 3, plantillaId: 'b', nombre: 'Contacto Rol', whatsapp: NUM, dias: 14 }), dRol);
    const verRol = await R.manejarEncuestaVer(pedido(null, { codigo: codDe(eqRol.body) }), dRol);
    check('18 · la página del link de equipo NO saltea la p1 destildada', verRol.status === 200 && verRol.body.preguntas.some(q => q.id === 'p1') && verRol.body.preguntas.length === 7, verRol.body.preguntas && verRol.body.preguntas.map(q => q.id));
    const vieja = E.plantillasDeArranque()[1]; vieja.preguntas.forEach((q) => { delete q.rol; });
    check('18 · una plantilla vieja SIN la propiedad en ninguna pregunta sigue resolviendo el default', E.rolPorDefecto(vieja).preguntas[0].rol === true);
    const mixta = E.plantillasDeArranque()[1]; mixta.preguntas.forEach((q) => { delete q.rol; }); mixta.preguntas[3].rol = false;
    check('18 · con UNA pregunta que ya trae rol definido (aunque sea false) no se aplica el default', E.rolPorDefecto(mixta).preguntas[0].rol === undefined);
  }

  /* --- doble lugar por falla de red */
  seccion('18 · Un fallo de red DESPUÉS de escribir el lugar no deja a la persona en dos lugares');
  const qF = await crearEq({ cupo: 3 });
  const cF = codDe(qF.body), idF = qF.body.registro.id;
  let fallar = true;
  const kvF = Object.create(MEM);
  kvF.comando = async (partes, d) => {
    const r = await MEM.comando(partes, d);
    if (fallar && partes[0] === 'HSETNX' && /^lugar:/.test(partes[2])) { fallar = false; throw new Error('red caída después de escribir'); }
    return r;
  };
  const depsF = { kv: kvF, padron: {} };
  const rF1 = await R.manejarEncuestaResponder(pedido(null, { codigo: cF, nombre: 'Flor Red', rol: 'Analista', respuestas: bueno }), depsF);
  check('18 · el POST con el fallo da 503 y no deja lugar ni nombre trabados', rF1.status === 503 && lugaresDeLink(idF).length === 0 && !Object.keys(MEM.hashes[E.claveEquipo(idF)] || {}).some(k => /^nombre:/.test(k)), MEM.hashes[E.claveEquipo(idF)]);
  const rF2 = await respEq(cF, 'Flor Red', 'Analista');
  check('18 · el reintento entra y la persona queda en UN solo lugar', rF2.status === 200 && lugaresDeLink(idF).length === 1, lugaresDeLink(idF));
  check('18 · cada lugar lleva un nonce distinto y el admin no lo ve', JSON.parse(MEM.hashes[E.claveEquipo(idF)]['lugar:1']).nonce.length === 24 && JSON.stringify((await R.manejarEncuestas(pedido(tokAdmin), deps)).body).indexOf('nonce') === -1);
  /* el fallo cae en el paso 3: el lugar ya se escribió y falla el HSET del nombre */
  const qF2 = await crearEq({ cupo: 3 });
  const cF2 = codDe(qF2.body), idF2 = qF2.body.registro.id;
  let fallar2 = true;
  const kvF2 = Object.create(MEM);
  kvF2.escribirCampos = async (clave, mapa) => { if (fallar2 && clave === E.claveEquipo(idF2)) { fallar2 = false; throw new Error('HSET caído'); } return MEM.escribirCampos(clave, mapa); };
  const rG1 = await R.manejarEncuestaResponder(pedido(null, { codigo: cF2, nombre: 'Gaby Red', rol: 'Otro', respuestas: bueno }), { kv: kvF2, padron: {} });
  const rG2 = await respEq(cF2, 'Gaby Red', 'Otro');
  check('18 · si falla el HSET del nombre con el lugar ya escrito: 503, se suelta el lugar por su nonce y el reintento entra una sola vez', rG1.status === 503 && rG2.status === 200 && lugaresDeLink(idF2).length === 1, [rG1.status, rG2.status, lugaresDeLink(idF2)]);

  /* --- reserva huérfana */
  const qS = await crearEq({ cupo: 3 });
  const cS = codDe(qS.body), idS = qS.body.registro.id;
  MEM.hashes[E.claveEquipo(idS)] = { 'nombre:ana lopez': JSON.stringify({ reservando: Date.now() - 10 * 60 * 1000 }), 'nombre:eva reciente': JSON.stringify({ reservando: Date.now() }) };
  check('18 · un nombre en «reservando» hace más de 2 minutos se puede volver a tomar', (await respEq(cS, 'Ana López', 'Otro')).status === 200 && lugaresDeLink(idS).length === 1 && E.RESERVA_VENCE_MS === 120000);
  check('18 · uno reciente sigue ocupado (otro POST en curso)', (await respEq(cS, 'Eva Reciente', 'Otro')).body.codigo === 'NOMBRE_REPETIDO');

  /* --- hallazgo 1: dos POST a la vez sobre la MISMA reserva vieja */
  seccion('18 · Hallazgo 1: la retoma de una reserva vieja tiene candado');
  {
    const qC = await crearEq({ cupo: 3 });
    const cC = codDe(qC.body), idC = qC.body.registro.id;
    const claveC = E.claveEquipo(idC);
    MEM.hashes[claveC] = { 'nombre:rita carrera': JSON.stringify({ reservando: Date.now() - 10 * 60 * 1000 }) };
    /* El HDEL del nombre se demora: los dos POST leen la reserva vieja antes de que ninguno la borre. */
    const kvC = Object.create(MEM);
    kvC.comando = async (partes, d) => { if (partes[0] === 'HDEL' && /^nombre:/.test(partes[2])) await new Promise(r => setTimeout(r, 30)); return MEM.comando(partes, d); };
    const dC = { kv: kvC, padron: {} };
    const post = () => R.manejarEncuestaResponder(pedido(null, { codigo: cC, nombre: 'Rita Carrera', rol: 'Analista', respuestas: bueno }), dC);
    const [s1, s2] = await Promise.all([post(), post()]);
    const st = [s1.status, s2.status].sort();
    check('18 · dos POST simultáneos sobre la misma reserva vieja: exactamente un 200 y un 409 NOMBRE_REPETIDO', st[0] === 200 && st[1] === 409 && [s1, s2].some(x => x.body.codigo === 'NOMBRE_REPETIDO'), [s1.status, s2.status, s1.body, s2.body]);
    check('18 · y un solo lugar para ese nombre', lugaresDeLink(idC).length === 1, lugaresDeLink(idC));
    const lugOcup = await E.ocupacion({ id: idC, cupo: 3 }, deps);
    check('18 · el campo candado `retoma:*` no cuenta como lugar ni rompe ocupacion', Object.keys(MEM.hashes[claveC]).some(k => /^retoma:/.test(k)) && lugOcup.ocupados === 1 && lugOcup.cupo === 3);
    const listaC = await R.manejarEncuestas(pedido(tokAdmin), deps);
    const lkC = listaC.body.links.find(l => l.id === idC);
    check('18 · el admin cuenta 1 respuesta y no muestra el candado', lkC.respondidos === 1 && JSON.stringify(listaC.body).indexOf('retoma:') === -1 && (lkC.respuestasEquipo || []).length === 1, lkC);
  }

  /* --- hallazgo 1 y 4: el catch no suelta lo AJENO */
  seccion('18 · Hallazgos 1 y 4: el catch solo suelta lo que lleva SU nonce');
  {
    const qX = await crearEq({ cupo: 3 });
    const cX = codDe(qX.body), idX = qX.body.registro.id, claveX = E.claveEquipo(idX);
    const ajenoNombre = JSON.stringify({ reservando: Date.now(), nonce: 'ajeno-nombre' });
    const ajenoLugar = JSON.stringify({ nombre: 'Otra Persona', rol: 'Otro', nonce: 'ajeno-lugar', fecha: '2026-12-14' });
    let fallaX = true;
    const kvX = Object.create(MEM);
    /* Falla el HSET del nombre con NUESTRO lugar:1 ya escrito, y justo antes otro POST retomó el
       nombre (otro nonce) y ocupó el lugar:2. */
    kvX.escribirCampos = async (clave, mapa) => {
      if (fallaX && clave === claveX) {
        fallaX = false;
        MEM.hashes[claveX]['nombre:xavi ajeno'] = ajenoNombre;
        MEM.hashes[claveX]['lugar:2'] = ajenoLugar;
        throw new Error('HSET caído');
      }
      return MEM.escribirCampos(clave, mapa);
    };
    const rX = await R.manejarEncuestaResponder(pedido(null, { codigo: cX, nombre: 'Xavi Ajeno', rol: 'Otro', respuestas: bueno }), { kv: kvX, padron: {} });
    check('18 · el POST que falla da 503 y suelta SU lugar por nonce (lugar:1)', rX.status === 503 && !MEM.hashes[claveX]['lugar:1'], rX.status);
    check('18 · el catch NO borra el nombre si ya lo retomó otro (otro nonce)', MEM.hashes[claveX]['nombre:xavi ajeno'] === ajenoNombre);
    check('18 · el catch NO suelta un lugar AJENO ocupado al momento de la falla', MEM.hashes[claveX]['lugar:2'] === ajenoLugar);
  }

  /* --- sumar lugares con un Regenerar en el medio */
  const qMM = await crearEq({ cupo: 2 });
  const cMM = codDe(qMM.body), idMM = qMM.body.registro.id;
  await respEq(cMM, 'Mia Uno', 'Otro'); await respEq(cMM, 'Mia Dos', 'Otro');
  let ganchoM = null, codM2 = null;
  const kvM = Object.create(MEM);
  kvM.leerCampos = async (clave, campos) => { const r = await MEM.leerCampos(clave, campos); if (clave === E.CLAVE_LINKS && ganchoM) { const g = ganchoM; ganchoM = null; await g(); } return r; };
  ganchoM = async () => { const r = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'regenerar', id: idMM }), deps); codM2 = codDe(r.body); };
  const sM = await R.manejarEncuestasEscribir(pedido(tokAdmin, { accion: 'sumarLugares', id: idMM, cupo: 4 }), { kv: kvM, padron: {} });
  check('18 · sumarLugares con un Regenerar justo en el medio: 200 y el link NO vuelve a la huella vieja', sM.status === 200 && codM2 && (await E.leerLink(idMM, deps)).huella === E.huella(codM2), sM.body);
  check('18 · el código nuevo abre con el cupo nuevo (4) y el viejo da el 404 genérico', (await ver(codM2)).status === 200 && (await ver(codM2)).body.lugaresLibres === 2 && (await ver(cMM)).body.codigo === 'ENCUESTA_INEXISTENTE');
  check('18 · sumarLugares NO reescribe el link: el cupo vive en el hash del equipo', (await E.leerLink(idMM, deps)).cupo === 2 && JSON.parse(MEM.hashes[E.claveEquipo(idMM)].cupo) === 4);
  check('18 · y sumar de nuevo compara contra el cupo vigente (4 → 4 es 400)', (await sumar(idMM, 4)).status === 400 && (await sumar(idMM, 5)).status === 200);

  /* --- staffPorClub: sin bloqueados ni invitaciones pendientes */
  const dStaff = { kv: MEM, padron: { 'a@ejemplo.com': { club: 'club-x' }, 'b@ejemplo.com': { club: 'club-x', invitacion: { venceEn: Date.now() + 1e7 } },
    'c@ejemplo.com': { club: 'club-x', bloqueadoHasta: Date.now() + 1e7 }, 'd@ejemplo.com': { club: 'club-x', bloqueadoHasta: Date.now() - 1e3 } } };
  check('18 · staffPorClub no cuenta bloqueados vigentes ni invitaciones pendientes (sí al que ya se destrabó)', JSON.stringify((await R.manejarEncuestas(pedido(tokAdmin), dStaff)).body.staffPorClub) === '{"club-x":2}');

  /* --- la página: foco, ROL, AbortError, «Soy otra persona» */
  seccion('18 · La página: seguir como / soy otra persona, foco, error de rol y compartir');
  const focos = [];
  const docFoco = Object.assign({}, docFalso, { createElement: (t) => { const n = nodoFalso(t); n.focus = () => { focos.push(n); }; return n; } });
  const BOR = { nombre: 'Ana Test', rol: 'Otro', respuestas: { p2: 'x' } };
  async function llegarAlFin(op) {
    const r = nodoFalso('div');
    const c = RENDER.montar(r, encEq, Object.assign({ doc: docFoco, borrador: BOR }, op));
    return { r: r, c: c };
  }
  const bt = (raiz, txt) => nodos(raiz, n => n.tag === 'button' && n._t === txt)[0];
  {
    const borrados = [];
    const { r: rO, c: cO } = await llegarAlFin({ alBorrar: () => borrados.push(1), onEnviar: async () => ({}) });
    check('18 · con borrador: paso 0 SIEMPRE, precargado (nombre y rol), con «Seguir como Ana Test» y «Soy otra persona»', nodos(rO, n => n.attrs.role === 'group').length === 0
      && nodos(rO, n => n.id === 'enc-nombre')[0].value === 'Ana Test' && nodos(rO, n => n.tag === 'input' && n.value === 'Otro')[0].checked === true && !!bt(rO, 'Seguir como Ana Test') && !!bt(rO, 'Soy otra persona') && !bt(rO, 'Empezar'));
    disparar(bt(rO, 'Soy otra persona'), 'click');
    check('18 · «Soy otra persona» borra el borrador, vacía el formulario y las respuestas, y vuelve al «Empezar» normal', borrados.length === 1 && nodos(rO, n => n.id === 'enc-nombre')[0].value === ''
      && nodos(rO, n => n.tag === 'input' && n.type === 'radio').every(x => !x.checked) && Object.keys(cO.respuestas).length === 0 && !!bt(rO, 'Empezar') && !bt(rO, 'Seguir como Ana Test'));
  }
  {
    focos.length = 0;
    const { r: rS } = await llegarAlFin({ onEnviar: async () => ({}) });
    disparar(bt(rS, 'Seguir como Ana Test'), 'click');
    const ult = focos[focos.length - 1];
    check('18 · después del paso 0 el foco va a la primera pregunta (no queda en el body)', !!ult && ult.attrs.role === 'group' && ult.attrs.tabindex === '-1' && ult.attrs['aria-labelledby'] === 'enc-t-p2', ult && ult.attrs);
  }
  {
    focos.length = 0;
    const { r: rR } = await llegarAlFin({ onEnviar: async () => { throw Object.assign(new Error('Elegí tu rol de la lista.'), { codigo: 'ROL' }); } });
    disparar(bt(rR, 'Seguir como Ana Test'), 'click');
    await bt(rR, 'Enviar respuestas').listeners.click[0]();
    const errRol = nodos(rR, n => n.id === 'enc-err-rol')[0], errNom = nodos(rR, n => n.id === 'enc-err-nombre')[0], gr = nodos(rR, n => n.attrs.role === 'radiogroup')[0];
    check('18 · el error ROL va al radiogroup (no al campo nombre) y el foco al primer radio', errRol._t === 'Elegí tu rol de la lista.' && errNom._t === '' && focos[focos.length - 1].name === 'enc-rol');
    check('18 · el radiogroup apunta a su mensaje con aria-describedby', gr.attrs['aria-describedby'] === 'enc-err-rol' && errRol.attrs.role === 'alert');
  }
  {
    let m = 0;
    const { r: rA } = await llegarAlFin({ onEnviar: async () => ({ gracias: 'G', equipo: true }), compartir: async () => { m++; throw Object.assign(new Error('x'), { name: 'AbortError' }); } });
    disparar(bt(rA, 'Seguir como Ana Test'), 'click');
    await bt(rA, 'Enviar respuestas').listeners.click[0]();
    await bt(rA, 'Compartir').listeners.click[0]();
    check('18 · cerrar la hoja de compartir (AbortError) no muestra ningún error', m === 1 && textoDe(rA).every(t => !/No se pudo compartir/.test(t)));
    const { r: rB } = await llegarAlFin({ onEnviar: async () => ({ gracias: 'G', equipo: true }), compartir: async () => { throw new Error('otra cosa'); } });
    disparar(bt(rB, 'Seguir como Ana Test'), 'click');
    await bt(rB, 'Enviar respuestas').listeners.click[0]();
    await bt(rB, 'Compartir').listeners.click[0]();
    check('18 · un error real al compartir sí se avisa', textoDe(rB).some(t => /No se pudo compartir/.test(t)));
  }

  /* la puerta: borrar el borrador cuando ver da un estado final, «Soy otra persona» y el camino de persona */
  {
    const almX = memStorage();
    const pa = await correrPuerta(almX);
    const inA = nodos(pa.raizP, n => n.id === 'enc-nombre')[0]; inA.value = 'Lola Final'; disparar(inA, 'input');
    const rA2 = nodos(pa.raizP, n => n.tag === 'input' && n.value === 'Otro')[0]; rA2.checked = true; disparar(rA2, 'change');
    disparar(bt(pa.raizP, 'Empezar'), 'click');
    const claveX = Object.keys(almX.d).find(k => /^sgadd\.encuesta\.borrador\.[0-9a-f]{32}$/.test(k));
    check('18 · la clave del borrador es un hash de 32 hex (no el id del link ni el código)', !!claveX && claveX.indexOf(CODIGO_EQ) === -1);
    const pb = await correrPuerta(almX, null, { verError: 'ENCUESTA_COMPLETA' });
    check('18 · si ver da «completo» la puerta borra el borrador y muestra la pantalla final', !(claveX in almX.d) && textoDe(pb.raizP).indexOf('Encuesta completa') !== -1);
    for (const cod of ['ENCUESTA_VENCIDA', 'ENCUESTA_INEXISTENTE']) {
      almX.d[claveX] = JSON.stringify(BOR);
      await correrPuerta(almX, null, { verError: cod });
      check('18 · y con ' + cod + ' también', !(claveX in almX.d));
    }
    almX.d[claveX] = JSON.stringify(BOR);
    const pc = await correrPuerta(almX);
    disparar(bt(pc.raizP, 'Soy otra persona'), 'click');
    check('18 · «Soy otra persona» en la puerta borra la clave del dispositivo', !(claveX in almX.d) && nodos(pc.raizP, n => n.id === 'enc-nombre')[0].value === '');
    /* persona */
    const almP = memStorage();
    const encP = { titulo: 'T', intro: '', gracias: 'G', saludo: 'Hola, Ana', preguntas: [{ id: 'p2', texto: '¿Qué?', tipo: 'abierta', obligatoria: true }] };
    const pp = await correrPuerta(almP, null, { enc: encP });
    const taPP = nodos(pp.raizP, n => n.tag === 'textarea')[0]; taPP.value = 'respuesta persona'; disparar(taPP, 'input');
    check('18 · persona: también guarda borrador (solo respuestas) y NUNCA el código en la clave ni en el valor', almP.log.length > 0 && almP.log.every(([k, v]) => k.indexOf(CODIGO_EQ) === -1 && v.indexOf(CODIGO_EQ) === -1)
      && JSON.parse(Object.values(almP.d)[0]).respuestas.p2 === 'respuesta persona' && nodos(pp.raizP, n => n.id === 'enc-nombre').length === 0);
    await bt(pp.raizP, 'Enviar respuestas').listeners.click[0]();
    const postP = pp.llamadas.find(c => /\/responder$/.test(c.url));
    check('18 · persona: el envío no manda nombre, rol ni dispositivo, y borra el borrador; storage sin el código', postP && !('nombre' in postP.cuerpo) && !('rol' in postP.cuerpo) && !('dispositivo' in postP.cuerpo) && Object.keys(almP.d).length === 0
      && almP.log.every(([k, v]) => k.indexOf(CODIGO_EQ) === -1 && v.indexOf(CODIGO_EQ) === -1));
    const b64 = Buffer.from(CODIGO_EQ).toString('base64').replace(/=+$/, '');
    check('18 · ni el código en base64 aparece en lo que se escribió en storage (equipo y persona)', almP.log.concat(alm.log).every(([k, v]) => k.indexOf(b64) === -1 && v.indexOf(b64) === -1));
    delete global.document;
  }
  check('18 · la puerta no usa el id interno del link', !/linkId/.test(leer('js/sgadd-encuesta-puerta.js').replace(/\/\*[\s\S]*?\*\//g, '')));

  /* --- el panel: sumar lugares, recordatorio y botones por estado */
  seccion('18 · El panel: campo de cupo, recordatorio aparte y botones por estado');
  {
    const lk = (id, estado, extra) => Object.assign({ id: id, tipo: 'equipo', nombre: 'C ' + id, plantillaId: 'a', cupo: 3, respondidos: 1, estadoEfectivo: estado, creado: '2026-12-13T10:00:00Z', vence: '2026-12-27T23:59:59Z', respuestasEquipo: [] }, extra || {});
    Object.assign(ADM._adm, { abierto: true, cargado: true, cargando: false, errorCarga: false, plantillas: [A], editId: '', borrador: null, respuestas: {}, envio: null, recordatorio: null, sumar: null,
      links: [lk('eqabierto00', 'abierto'), lk('eqcomplet00', 'completo', { respondidos: 3 }), lk('eqvencido00', 'vencido'), lk('eqcerrado00', 'revocado')] });
    const filasB = ADM.adminHtml().split('<tr>');
    const fila = (id) => filasB.find(x => x.indexOf(id) !== -1);
    const tiene = (id, acc) => fila(id).indexOf('data-enc="' + acc + '"') !== -1;
    check('18 · abierto: Recordatorio y Sumar lugares', tiene('eqabierto00', 'recordatorio') && tiene('eqabierto00', 'sumar-lugares'));
    check('18 · completo: sin Recordatorio, pero SÍ Sumar lugares (es justo cuando se usa)', !tiene('eqcomplet00', 'recordatorio') && tiene('eqcomplet00', 'sumar-lugares'));
    check('18 · vencido y cerrado: sin Recordatorio ni Sumar lugares', !tiene('eqvencido00', 'recordatorio') && !tiene('eqvencido00', 'sumar-lugares') && !tiene('eqcerrado00', 'recordatorio') && !tiene('eqcerrado00', 'sumar-lugares'));
    const confs = [], api = [];
    global.SGADD_CONFIRMAR = { abrir: (o) => { confs.push(o); } };
    global.SGADD_DATA = { guardarEncuesta: async (p) => { api.push(p); return p.accion === 'recordatorio' ? { ok: true, mensaje: 'MSJ REC', whatsappUrl: 'https://wa.me/' + NUM } : { ok: true }; },
      encuestas: async () => ({ plantillas: [A], links: ADM._adm.links, respuestas: {}, staffPorClub: {} }) };
    const envioPrevio = { registro: { id: 'zzzzzzzzzz', nombre: 'Z' }, link: 'L', mensaje: 'LINK RECIEN GENERADO', whatsappUrl: '' };
    ADM._adm.envio = envioPrevio;
    await ADM.recordatorio('eqabierto00');
    check('18 · el Recordatorio no pisa el «Link listo» recién generado: queda en su propio bloque', ADM._adm.envio === envioPrevio && ADM._adm.recordatorio.mensaje === 'MSJ REC' && confs.length === 0);
    const htmlRec = ADM.adminHtml();
    check('18 · los dos bloques conviven en el panel', /data-enc-envio="1"/.test(htmlRec) && /data-enc-rec="1"/.test(htmlRec) && /id="encMensajeRec"/.test(htmlRec) && /id="encMensaje"/.test(htmlRec));
    ADM._adm.envio = null;
    ADM.sumarLugares('eqcomplet00');
    check('18 · Sumar lugares abre un campo DENTRO del panel (no window.prompt), con el cupo actual + 1, y no escribe nada', !!ADM._adm.sumar && ADM._adm.sumar.valor === '4' && /data-enc-sumar="valor"/.test(ADM.adminHtml()) && /Revisar y sumar/.test(ADM.adminHtml()) && confs.length === 0 && api.length === 1);
    check('18 · el panel ya no usa window.prompt', !/window\.prompt|\bprompt\(/.test(leer('js/sgadd-encuestas-admin.js').replace(/\/\*[\s\S]*?\*\//g, '')));
    ADM._adm.sumar.valor = '3'; ADM.confirmarSumar();
    check('18 · un cupo menor o igual al actual no llega al modal', confs.length === 0 && /mayor que 3/.test(ADM._adm.error));
    ADM._adm.error = ''; ADM._adm.sumar.valor = '6'; ADM.confirmarSumar();
    check('18 · el cupo válido pasa por SGADD_CONFIRMAR con el diff', confs.length === 1 && confs[0].cambios.some(c => c.label === 'Cupo' && c.antes === '3' && c.despues === '6'));
    await confs[0].alConfirmar();
    check('18 · al confirmar manda sumarLugares y el campo se cierra', api[api.length - 1].accion === 'sumarLugares' && api[api.length - 1].cupo === 6 && ADM._adm.sumar === null);
    await ADM.accionLink('regenerar', 'eqcerrado00');
    check('18 · Regenerar un equipo CERRADO avisa en el modal que lo reabre', confs.length === 2 && confs[1].cambios.some(c => /abierto otra vez/.test(c.despues)));
    await ADM.accionLink('regenerar', 'eqabierto00');
    check('18 · Regenerar uno abierto no lleva ese aviso', !confs[2].cambios.some(c => /abierto otra vez/.test(c.despues)));
    delete global.SGADD_CONFIRMAR; delete global.SGADD_DATA;
    Object.assign(ADM._adm, { abierto: false, envio: null, recordatorio: null, sumar: null, plantillas: [], links: [] });
  }

  /* ============================================================ el KV real */
  seccion('13 · El KV real no se tocó');
  check('ninguna llamada al módulo kv.js real', usosReales.length === 0, usosReales);
  check('todo fue a las tres claves de encuestas', Object.keys(MEM.hashes).every(k => /^sgadd:encuestas/.test(k)), Object.keys(MEM.hashes));

  /* Pages publica con LISTA BLANCA (.github/workflows/pages.yml): un archivo
     que no está en ella no sale, aunque esté en el repo. encuesta.html quedó
     afuera en el 189 y el link de WhatsApp daba 404 en producción. */
  seccion('19 · Pages publica encuesta.html');
  {
    const yml = require('fs').readFileSync(require('path').join(__dirname, '.github/workflows/pages.yml'), 'utf8');
    const arch = (yml.match(/ARCHIVOS="([^"]*)"/) || [])[1] || '';
    check('19 · encuesta.html está en la lista blanca de Pages', arch.split(/\s+/).includes('encuesta.html'), arch);
    check('19 · y en los indispensables que frenan la publicación si faltan', yml.split('\n').some((l, i, ls) => /^\s*for f in .*\bencuesta\.html\b/.test(l) && /test -f "_site\/\$f"/.test(ls[i + 1] || '')));
  }

  console.log('\n' + (mal ? '✗ ' + mal + ' fallaron' : '✓ todo verde') + ' · ' + ok + ' checks');
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
