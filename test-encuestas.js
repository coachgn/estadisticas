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
const deps = { kv: MEM };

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
  const rutas = app._router.stack.filter(l => l.route).map(l => ({ m: Object.keys(l.route.methods)[0].toUpperCase(), p: l.route.path }));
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
  check('el código no va a storage ni a cookies', !/localStorage|sessionStorage|document\.cookie|indexedDB/.test(puertaSinCom));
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
  check('el HTML de index.html carga el render antes del admin, con ?v=412', (() => { const x = leer('index.html'); const a = x.indexOf('sgadd-encuesta-render.js?v=412'), b = x.indexOf('sgadd-encuestas-admin.js?v=412'); return a > 0 && b > a; })());
  check('el hub monta #hubEncuestas junto a #hubCortesias', /id="hubEncuestas"/.test(leer('js/sgadd-hub.js')) && /SGADD_ENCUESTAS_ADMIN\.adminHtml\(\)/.test(leer('js/sgadd-hub.js')));
  check('index.html ya no tiene ?v=411', !/\?v=411/.test(leer('index.html')));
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
  check('ida y vuelta del borrador: la plantilla vuelve igual y valida', JSON.stringify(E.validarPlantilla(ida).plantilla) === JSON.stringify(E.validarPlantilla(A).plantilla));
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
  check('sin huecos', !/undefined|null|NaN/.test(link.mensaje));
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
  const todas2 = app2._router.stack.filter(l => l.route).map(l => ({ m: Object.keys(l.route.methods)[0].toUpperCase(), p: l.route.path }))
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

  /* ============================================================ el KV real */
  seccion('13 · El KV real no se tocó');
  check('ninguna llamada al módulo kv.js real', usosReales.length === 0, usosReales);
  check('todo fue a las tres claves de encuestas', Object.keys(MEM.hashes).every(k => /^sgadd:encuestas/.test(k)), Object.keys(MEM.hashes));

  console.log('\n' + (mal ? '✗ ' + mal + ' fallaron' : '✓ todo verde') + ' · ' + ok + ' checks');
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
