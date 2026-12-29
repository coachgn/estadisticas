/* =====================================================================
   EL TABLERO DEL RESUMEN SIGUE A LA PERSONA (punto 195)

   Dos mitades: la ruta `/api/v1/tablero/:clubId` con los handlers de
   verdad y un Upstash de mentira en memoria, y el almacén del navegador
   (cuenta que manda, copia local, pendientes) con dos «dispositivos»
   contra ese mismo servidor.
   ===================================================================== */
'use strict';
const fs = require('fs');
const vm = require('vm');
require('./server/lib/env.js').cargar();
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = require('crypto').randomBytes(48).toString('base64url');

let ok = 0, fail = 0;
const check = (n, c, d) => { if (c) { ok++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + JSON.stringify(d) : '')); } };
const titulo = (t) => console.log('\n' + t + '\n' + '─'.repeat(70));

const kv = require('./server/lib/kv.js');
const store = {}, hashes = {}, ops = [];
const falla = { leer: false, escribir: false };
kv.configurado = () => true;
kv.leer = async (k) => ({ valor: store[k] !== undefined ? JSON.parse(store[k]) : null, error: null });
kv.escribir = async (k, v) => { ops.push('SET ' + k); store[k] = JSON.stringify(v); };
kv.borrar = async (k) => { ops.push('DEL ' + k); };
kv.leerCampos = async (k, campos) => {
  if (falla.leer) throw new Error('caído');
  const out = {};
  campos.forEach(c => { if (hashes[k] && hashes[k][c] !== undefined) out[c] = JSON.parse(hashes[k][c]); });
  return out;
};
kv.escribirCampos = async (k, mapa) => {
  if (falla.escribir) throw new Error('caído');
  ops.push('HSET ' + k);
  hashes[k] = hashes[k] || {};
  Object.keys(mapa).forEach(c => { hashes[k][c] = JSON.stringify(mapa[c]); });
};
kv.tamanoHash = async (k) => Object.keys(hashes[k] || {}).length;

const auth = require('./server/lib/auth.js');
const catalogo = require('./server/lib/catalogo.js');
const T = require('./server/rutas/tablero.js');
const R = require('./js/sgadd-resumen.js');

const club = (nombre, estado) => ({ nombre: nombre, liga: 'la-plata', equipoPropio: nombre, estado: estado || 'activo', plan: 'ORO',
  categorias: { primera: { label: 'Primera', sheetId: 'X' } } });
store[catalogo.CLAVE_KV] = JSON.stringify({ alfa: club('ALFA'), beta: club('BETA'), cortado: club('CORTADO', 'pausado') });

const token = (email, c) => auth.firmarToken({ email: email, club: c || 'alfa', plan: 'ORO' });
const pedido = (tok, clubId, body) => ({ headers: { authorization: 'Bearer ' + tok }, params: { clubId: clubId || 'alfa' }, query: {}, body: body });
const leer = (tok, c) => T.manejarTablero(pedido(tok, c));
/* Las pruebas de la ruta escriben habiendo visto lo vigente; el conflicto se prueba aparte. */
const escribir = async (tok, body, c) => {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const actual = (await leer(tok, c)).body.tablero;
    body = Object.assign({ base: actual && actual.actualizado }, body);
  }
  return T.manejarTableroEscribir(pedido(tok, c, body));
};
const sinForzar = (tok, body) => T.manejarTableroEscribir(pedido(tok, 'alfa', body));
const tab = (...ids) => ({ orden: ids.map(id => ({ id: id, ancho: 6 })), propios: ['forma'] });
const ids = (r) => r.body.tablero.orden.map(x => x.id).join();

const DT = 'entrenador@muestra.test', OTRO = 'asistente@muestra.test';

(async () => {
  titulo('1 · La ruta');
  const movil = token(DT), compu = token('  Entrenador@Muestra.test ');
  check('sin nada guardado: tablero null', (await leer(movil)).body.tablero === null);
  const g = await escribir(movil, tab('tiro', 'forma'));
  check('guardar pone la hora del servidor', g.status === 200 && g.body.tablero.actualizado > 0, g.body);
  check('dos sesiones del mismo mail ven lo mismo', ids(await leer(compu)) === 'tiro,forma');
  await escribir(token(OTRO), tab('cruce'));
  check('dos mails del mismo club no se mezclan', ids(await leer(movil)) === 'tiro,forma' && ids(await leer(token(OTRO))) === 'cruce');
  /* El mail de admin sale de la lista del código: acá no se escribe ninguno. */
  const admin = auth.firmarToken({ email: require('./js/sgadd-auth.js').ADMINS[0] });
  const ra = await leer(admin);
  check('el admin entra a cualquier club y tiene el suyo, no el del DT', ra.status === 200 && ra.body.tablero === null, ra.status);
  const todo = JSON.stringify(hashes) + JSON.stringify((await leer(movil)).body) + JSON.stringify(g.body);
  check('el mail no está en KV ni en la respuesta', !/muestra\.test|entrenador/i.test(todo));
  check('solo HSET sobre la clave propia', ops.every(o => o === 'HSET sgadd:tableros:alfa'), ops);
  check('otro club: 403', (await leer(movil, 'beta')).status === 403 && (await escribir(movil, tab('forma'), 'beta')).status === 403);
  check('sin token: 401', (await leer('')).status === 401);
  check('un código de encuesta no es un token', (await leer('Ab3dEf6hIj9kLm2nOp5qRs8t')).status === 401);
  const pase = auth.firmarToken({ email: 'pase@muestra.test', club: 'alfa', plan: 'ORO', cortesia: 'abc', equipoAsignado: 'ALFA' });
  check('un pase de cortesía no entra a la ruta', (await leer(pase)).status === 403 && (await escribir(pase, tab('forma'))).status === 403);
  const C = require('./server/lib/cortesias.js');
  check('y la lista blanca del guard no la incluye', !C.rutaPermitida('GET', '/api/v1/tablero/alfa', {}, { torneo: 'alfa' }) && !C.rutaPermitida('POST', '/api/v1/tablero/alfa', {}, { torneo: 'alfa' }));
  check('suscripción pausada: 403', (await leer(token(DT, 'cortado'), 'cortado')).status === 403);
  check('un club que no existe: 404', (await leer(token(DT, 'fantasma'), 'fantasma')).status === 404);
  check('la identidad no sale del cuerpo', (await escribir(token(OTRO), Object.assign(tab('descanso'), { email: DT, campo: T.campoDe(DT) }))).status === 200 && ids(await leer(movil)) === 'tiro,forma');

  titulo('2 · Lo que llega mal');
  for (const malo of [undefined, null, 'x', [], {}, { orden: 'todo' }, { orden: {} }]) {
    const r = await escribir(movil, malo);
    check('400 y no pisa: ' + JSON.stringify(malo), r.status === 400 && ids(await leer(movil)) === 'tiro,forma', r.status);
  }
  const gigante = { orden: [{ id: '<img src=x>', ancho: 6 }, { id: 'a'.repeat(500), ancho: 6 }, { id: 'forma', ancho: 999, extra: 'z' },
    { id: 'forma', ancho: 6 }, null, { id: '__proto__.x.y.z.w', ancho: 6 }].concat(Array.from({ length: 500 }, (_, i) => ({ id: 'w' + i, ancho: 12 }))),
    propios: ['<script>', 'forma'], basura: 'x'.repeat(5000) };
  const gr = await escribir(movil, gigante);
  const o = gr.body.tablero.orden;
  check('máximo MAX_WIDGETS, sin repetidos ni ids raros, ancho de la lista', o.length === R.MAX_WIDGETS && o[0].id === 'forma' && o[0].ancho === 6 && !/[<>]|aaaa|basura|extra/.test(JSON.stringify(gr.body)), o.slice(0, 3));
  check('los anchos de fábrica (3 y 5) se conservan', R.paraGuardar(R.tableroInicial()).orden.map(x => x.ancho).join() === R.tableroInicial().orden.map(x => x.ancho).join());
  check('«volver al original» es orden null, no un borrado', (await escribir(movil, { orden: null })).status === 200 && (await leer(movil)).body.tablero.orden === null);
  const antes = (await leer(movil)).body.tablero.actualizado;
  check('la hora del servidor siempre avanza', (await escribir(movil, tab('forma'))).body.tablero.actualizado > antes);

  titulo('2b · Versiones y sesiones revocadas');
  const v1 = (await escribir(movil, tab('forma'))).body.tablero.actualizado;
  const v2 = (await sinForzar(movil, Object.assign(tab('tiro'), { base: v1 }))).body.tablero.actualizado;
  const viejo = await sinForzar(movil, Object.assign(tab('cruce'), { base: v1 }));
  check('sobre una versión vieja: 409 con el vigente y sin escribir', viejo.status === 409 && viejo.body.codigo === 'CONFLICTO' && viejo.body.tablero.actualizado === v2 && ids(await leer(movil)) === 'tiro');
  check('sin haber leído nunca (base null) y con algo en la cuenta: 409', (await sinForzar(movil, Object.assign(tab('cruce'), { base: null }))).status === 409);
  check('no hay forma de saltearlo (un `forzar` se ignora)', (await sinForzar(movil, Object.assign(tab('cruce'), { base: v1, forzar: true }))).status === 409);
  check('habiendo visto el vigente: se escribe', (await sinForzar(movil, Object.assign(tab('cruce'), { base: v2 }))).status === 200 && ids(await leer(movil)) === 'cruce');
  const revocados = require('./server/lib/revocados.js');
  const marcas = {};
  const deps = { kv: { comando: async (p) => (p[0] === 'HSET' ? (marcas[p[2]] = p[3]) : marcas[p[2]] || null) }, reloj: () => Date.now() + 5000 };
  revocados.limpiarCache();
  await revocados.revocar(DT, deps, { baja: true });
  let estadoHttp = 0, codigo = '';
  await revocados.guard(deps)({ method: 'GET', path: '/api/v1/tablero/alfa', headers: { authorization: 'Bearer ' + movil }, query: {} },
    { status: (s) => { estadoHttp = s; return { json: (b) => { codigo = b.codigo; } }; } }, () => {});
  check('un token revocado no llega a la ruta', estadoHttp === 401 && codigo === 'REVOCADO', estadoHttp);
  revocados.limpiarCache();

  titulo('3 · KV caído');
  falla.leer = true;
  const c1 = await leer(movil);
  check('leer: 503, nunca un tablero vacío', c1.status === 503 && !('tablero' in c1.body));
  check('escribir: 503', (await escribir(movil, tab('forma'))).status === 503);
  falla.leer = false; falla.escribir = true;
  check('falla la escritura: 503', (await escribir(movil, tab('forma'))).status === 503);
  falla.escribir = false;
  kv.configurado = () => false;
  check('sin KV: 503', (await leer(movil)).status === 503);
  kv.configurado = () => true;

  titulo('4 · El navegador: la cuenta manda');
  Object.keys(hashes).forEach(k => delete hashes[k]);
  /* Un «dispositivo»: su localStorage y su sesión, contra el mismo servidor. */
  const red = { caida: false, pedidos: 0, subidas: 0, opciones: null };
  function dispositivo(guardado) {
    const d = { guardado: guardado || {}, sesion: null, relojes: [], estado: null };
    const ctx = vm.createContext({
      console: { warn: () => {}, log: console.log }, Date: Date,
      setTimeout: (f) => { d.relojes.push(f); return d.relojes.length; }, clearTimeout: (i) => { if (i) d.relojes[i - 1] = null; },
      localStorage: { getItem: k => (k in d.guardado ? d.guardado[k] : null), setItem: (k, v) => { d.guardado[k] = String(v); }, removeItem: k => { delete d.guardado[k]; } },
      CLUB: { estado: { id: 'alfa' } },
      SGADD_AUTH: { token: () => d.sesion, leerPayload: t => JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString()) },
      SGADD_DATA: {
        estadosCompartibles: () => !!d.sesion,
        leerTablero: async (c) => { red.pedidos++; if (red.caida) throw Object.assign(new Error('x'), { codigo: 'HTTP_503' }); return (await leer(d.sesion, c)).body; },
        guardarTablero: async (c, t, o) => {
          red.subidas++;
          red.opciones = o || null;
          if (red.caida) throw Object.assign(new Error('x'), { codigo: red.codigo || 'HTTP_503', status: red.status || 503 });
          const r = await sinForzar(d.sesion, JSON.parse(JSON.stringify(t)));
          if (red.sinRespuesta) throw Object.assign(new Error('x'), { codigo: 'HTTP_504', status: 504 });
          if (r.status !== 200) throw Object.assign(new Error('x'), { codigo: r.body.codigo, status: r.status, tablero: r.body.tablero });
          /* Un servidor con un tope menor devuelve menos de lo mandado. */
          if (red.tope) r.body.tablero.orden = r.body.tablero.orden.slice(0, red.tope);
          return r.body;
        },
      },
    });
    ['./js/sgadd-resumen.js', './js/sgadd-resumenui.js'].forEach(f => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx));
    d.en = (s) => vm.runInContext(s, ctx);
    d.a = d.en('SGADD_RESUMENUI.almacen');
    d.orden = () => { const t = d.a.leer(); return t ? t.orden.map(x => x.id).join() : null; };
    d.poner = (...l) => d.a.escribir({ v: 1, orden: l.map(id => ({ id: id, ancho: 6 })), propios: [] });
    return d;
  }

  const tel = dispositivo(), pc = dispositivo();
  tel.sesion = token(DT); pc.sesion = token(DT);
  tel.poner('tiro', 'forma');
  check('pendiente hasta que sube, y lo dice', tel.a.estado() === 'Guardando en tu cuenta…' && tel.relojes.length === 1, tel.a.estado());
  await tel.a.subir();
  check('subido: «Guardado en tu cuenta»', tel.a.estado() === 'Guardado en tu cuenta.', tel.a.estado());
  await pc.a.pedir();
  check('la compu lo recibe', pc.orden() === 'tiro,forma', pc.orden());
  const n = red.pedidos;
  await pc.a.pedir(); await pc.a.pedir(true);
  check('una vez por sesión, y al volver no más de una por minuto', red.pedidos === n);

  red.caida = true;
  pc.poner('cruce');
  await pc.a.subir();
  check('sin conexión: queda en el dispositivo y se reintenta', pc.a.estado() === 'Guardado en este dispositivo, se reintenta.' && pc.relojes.some(Boolean), pc.a.estado());
  red.caida = false;
  const otra = dispositivo(pc.guardado); otra.sesion = pc.sesion;
  await otra.a.pedir();
  check('lo pendiente no se pisa con lo de la cuenta', otra.orden() === 'cruce');
  await otra.a.subir();
  check('y al volver sube', ids(await leer(token(DT))) === 'cruce' && otra.a.estado() === 'Guardado en tu cuenta.');

  /* `tel` quedó con la copia vieja. */
  const antesSubidas = red.subidas;
  await tel.a.subir();
  const tel2 = dispositivo(tel.guardado); tel2.sesion = tel.sesion;
  await tel2.a.pedir();
  check('la copia local vieja no pisa la cuenta', red.subidas === antesSubidas && tel2.orden() === 'cruce' && ids(await leer(token(DT))) === 'cruce', tel2.orden());

  tel2.a.borrar(); await tel2.a.subir();
  const pc2 = dispositivo(pc.guardado); pc2.sesion = pc.sesion; await pc2.a.pedir();
  check('«volver al original» también viaja', tel2.orden() === null && pc2.orden() === null);

  {
    red.tope = 1;
    const viejo = dispositivo(); viejo.sesion = token(DT);
    await viejo.a.pedir();
    viejo.poner('tiro', 'forma', 'cruce');
    await viejo.a.subir();
    check('el servidor guarda menos de lo mandado: no dice «Guardado» y conserva lo local',
      /La cuenta guardó solo 1 de 3 widgets/.test(viejo.a.estado()) && viejo.orden() === 'tiro,forma,cruce', viejo.a.estado());
    red.tope = 0;
    viejo.poner('tiro', 'forma');
    await viejo.a.subir();
    check('y con un tablero que entra, vuelve a estar guardado', viejo.a.estado() === 'Guardado en tu cuenta.', viejo.a.estado());
  }

  titulo('4b · Dos versiones: nada se pisa sin elegir');
  Object.keys(hashes).forEach(k => delete hashes[k]);
  const cel = dispositivo(), escr = dispositivo();
  cel.sesion = token(DT); escr.sesion = token(DT);
  cel.poner('forma'); await cel.a.subir();
  await escr.a.pedir();
  red.caida = true; cel.poner('cruce'); await cel.a.subir(); red.caida = false;   // el teléfono, sin señal
  escr.poner('tiro', 'forma'); await escr.a.subir();                              // mientras, en la compu
  await cel.a.subir();
  check('el teléfono viejo no pisa: queda lo de la cuenta', ids(await leer(token(DT))) === 'tiro,forma' && cel.orden() === 'tiro,forma', cel.orden());
  check('y lo suyo queda a un botón', cel.a.conflicto() === 'aplicado');
  cel.a.elegir('este'); await new Promise(o => setImmediate(o));
  check('«usar el de este dispositivo» sube sobre lo que se vio', ids(await leer(token(DT))) === 'cruce' && cel.orden() === 'cruce' && cel.a.conflicto() === null);

  const lento = dispositivo(); lento.sesion = token(DT);
  lento.en('SGADD_RESUMENUI.almacen');
  await escr.a.pedir(true);
  lento.poner('descanso');                                                        // editó antes de que llegara el GET
  lento.en('SGADD_RESUMENUI.personalizar()');
  await lento.a.pedir();
  check('GET lento mientras edita: no se toca lo suyo, se pregunta', lento.orden() === 'descanso' && lento.a.conflicto() === 'editando' && /elegí/.test(lento.a.estado()), [lento.orden(), lento.a.conflicto()]);
  const antesS = red.subidas;
  await lento.a.subir();
  check('sin elegir no sube nada', red.subidas === antesS);
  lento.a.elegir('este'); await new Promise(o => setImmediate(o));
  check('«quedarme con este» sube sobre lo que se vio', ids(await leer(token(DT))) === 'descanso' && lento.a.conflicto() === null);
  await escribir(token(DT), tab('forma'));
  lento.poner('aciertos'); await lento.a.subir();
  check('editando, el 409 también pregunta', lento.a.conflicto() === 'editando' && lento.orden() === 'aciertos' && ids(await leer(token(DT))) === 'forma');
  lento.a.elegir('cuenta');
  check('«usar el de la cuenta» lo toma', lento.orden() === 'forma' && lento.a.conflicto() === null);
  await escribir(token(DT), tab('tiro'));
  lento.poner('cruce'); await lento.a.subir();
  lento.en('SGADD_RESUMENUI.personalizar()');
  check('salir de editar sin elegir: la cuenta, con lo propio a un botón', lento.orden() === 'tiro' && lento.a.conflicto() === 'aplicado');

  const oculto = dispositivo(); oculto.sesion = token(OTRO);
  oculto.poner('forma'); await oculto.a.subirYa();
  check('al ocultar o salir sube ya, con keepalive', red.opciones && red.opciones.keepalive === true && ids(await leer(token(OTRO))) === 'forma');
  red.caida = true; red.status = 401; red.codigo = 'VENCIDO';
  oculto.poner('tiro'); oculto.relojes.length = 0; await oculto.a.subir();
  check('sesión vencida: no reintenta', !oculto.relojes.some(Boolean) && oculto.a.estado() === 'Guardado en este dispositivo.');
  red.status = 503; red.codigo = null;
  oculto.poner('cruce');
  const demoras = [];
  oculto.en('var setTimeout = function (f, ms) { DEMORAS.push(ms); return 1; }; var DEMORAS = [];');
  for (let i = 0; i < 6; i++) await oculto.a.subir();
  check('con el servidor caído la espera crece hasta 5 minutos', oculto.en('DEMORAS.join()') === '30000,60000,120000,300000,300000,300000', oculto.en('DEMORAS.join()'));
  red.caida = false; red.status = 0;

  titulo('4c · Elegir sin señal y respuesta perdida');
  Object.keys(hashes).forEach(k => delete hashes[k]);
  const tn = dispositivo(), pn = dispositivo();
  tn.sesion = token(DT); pn.sesion = token(DT);
  tn.poner('forma'); await tn.a.subir(); await pn.a.pedir();
  red.caida = true; tn.poner('cruce'); await tn.a.subir(); red.caida = false;
  pn.poner('tiro'); await pn.a.subir();
  await tn.a.subir();                                    // 409: queda el aviso
  red.caida = true; tn.a.elegir('este'); await new Promise(o => setImmediate(o)); red.caida = false;
  pn.poner('descanso'); await pn.a.subir();              // otra versión, sin que el teléfono la haya visto
  await tn.a.subir();
  check('elegir sin señal no pisa lo que se guardó después: 409 y vuelve a preguntar', ids(await leer(token(DT))) === 'descanso' && tn.a.conflicto() === 'aplicado' && tn.orden() === 'descanso', [tn.orden(), tn.a.conflicto()]);
  tn.a.elegir('este'); await new Promise(o => setImmediate(o));
  check('y eligiendo de nuevo, ahora sí', ids(await leer(token(DT))) === 'cruce' && tn.a.conflicto() === null);

  Object.keys(hashes).forEach(k => delete hashes[k]);
  const solo = dispositivo(); solo.sesion = token(DT);
  solo.poner('forma'); await solo.a.subir();
  solo.en('SGADD_RESUMENUI.personalizar()');
  red.sinRespuesta = true;
  solo.poner('tiro'); await solo.a.subir();              // llegó, la respuesta no
  solo.poner('cruce'); await solo.a.subir();             // 409 contra lo propio → se sube solo
  red.sinRespuesta = false;
  solo.poner('descanso'); await solo.a.subir();
  check('respuesta perdida y sigue editando: sin aviso y queda lo último', solo.a.conflicto() === null && ids(await leer(token(DT))) === 'descanso' && solo.a.estado() === 'Guardado en tu cuenta.', [solo.a.conflicto(), solo.a.estado()]);
  red.sinRespuesta = true; solo.poner('aciertos'); await solo.a.subir(); red.sinRespuesta = false;
  solo.poner('forma');
  const n2 = red.subidas;
  await solo.a.subir();
  check('un solo reenvío automático, sin bucle', red.subidas === n2 + 2 && ids(await leer(token(DT))) === 'forma' && solo.a.conflicto() === null, red.subidas - n2);

  titulo('5 · Máquina compartida, demo y pase');
  const comun = dispositivo(); comun.sesion = token(DT);
  comun.poner('forma');                       // pendiente del DT
  comun.sesion = token(OTRO);
  const subidas = red.subidas;
  await comun.a.subir();
  check('el pendiente de uno no sube con la sesión de otro', red.subidas === subidas && comun.orden() === null);
  check('cada uno con su clave, sin el mail escrito', Object.keys(comun.guardado).length === 1 && !/muestra\.test|entrenador/.test(Object.keys(comun.guardado)[0] + comun.a.clave()));
  comun.sesion = null;
  comun.poner('tiro'); await comun.a.subir(); await comun.a.pedir();
  check('sin sesión: solo el navegador', red.subidas === subidas && /solo en este navegador/.test(comun.a.estado()));
  comun.sesion = pase; await comun.a.subir();
  check('con pase: solo el navegador', red.subidas === subidas && /solo en este navegador/.test(comun.a.estado()));
  comun.sesion = token(DT); comun.en('var SGADD_DEMO = { activo: function () { return true; } }'); await comun.a.subir(); await comun.a.pedir();
  check('en la demo: solo el navegador', red.subidas === subidas && /solo en este navegador/.test(comun.a.estado()));

  console.log('\n' + '═'.repeat(70));
  console.log((fail ? '✗ HAY FALLAS' : '✓ TODO OK') + '   ' + ok + ' pasaron, ' + fail + ' fallaron');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log(e.stack); process.exit(1); });
