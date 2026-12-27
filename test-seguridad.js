/* =====================================================================
   SEGURIDAD DEL SERVIDOR · tope de intentos atómico, revocación de
   sesiones, lecturas en paralelo y cabeceras.

   Sin Express y sin red: los handlers se llaman directo contra un Upstash
   de mentira, con demora por comando para que el paralelo sea real (sin
   demora, todo se resolvería en orden y la carrera no se vería).
   ===================================================================== */
'use strict';

const fs = require('fs');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'prueba-prueba-prueba-prueba-prueba-prueba-1234';

const NL = '\n';
let ok = 0, fail = 0;
const check = (n, c, d) => {
  if (c) { ok++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + d : '')); }
};
const titulo = (t) => console.log(NL + t + NL + '─'.repeat(70));
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

/* ---------------------------------------------------------------- KV falso */
function crearKv() {
  const textos = {}, hashes = {}, vence = {};
  const f = {
    textos, hashes, vence, demora: 2, caido: false, sinContador: false,
    enVuelo: 0, maxEnVuelo: 0, comandos: [], escrituras: [], claves: [],
    configurado: () => true,
  };
  const h = (k) => (hashes[k] = hashes[k] || {});
  async function viaje() {
    f.enVuelo++; f.maxEnVuelo = Math.max(f.maxEnVuelo, f.enVuelo);
    await dormir(f.demora);
    f.enVuelo--;
    if (f.caido) throw Object.assign(new Error('caído'), { codigo: 'KV' });
  }
  f.opciones = {};
  f.comando = async (partes, opts) => {
    const [cmd, k, a, b] = partes;
    f.opciones[cmd] = opts || {};
    f.comandos.push(cmd); f.claves.push(partes.join(' '));
    await viaje();
    if (f.sinContador && ['SET', 'INCR', 'TTL', 'EXPIRE', 'DEL'].indexOf(cmd) !== -1) {
      throw new Error('comando no soportado');
    }
    if (cmd === 'SET') { if (partes.indexOf('NX') !== -1 && k in textos) return null; textos[k] = a; vence[k] = Number(partes[4]) || -1; return 'OK'; }
    if (cmd === 'INCR') { textos[k] = String(Number(textos[k] || 0) + 1); return Number(textos[k]); }
    if (cmd === 'TTL') return vence[k] || -1;
    if (cmd === 'EXPIRE') { vence[k] = Number(a); return 1; }
    if (cmd === 'DEL') { delete textos[k]; delete vence[k]; return 1; }
    if (cmd === 'HSET') { h(k)[a] = b; return 1; }
    if (cmd === 'HGET') return a in h(k) ? h(k)[a] : null;
    if (cmd === 'HGETALL') { const out = []; Object.keys(h(k)).forEach(x => out.push(x, h(k)[x])); return out; }
    if (cmd === 'HINCRBY') { h(k)[a] = String(Number(h(k)[a] || 0) + Number(b)); return Number(h(k)[a]); }
    /* El script de la medición: suma cada campo (el par es campo/respaldo). */
    if (cmd === 'EVAL') {
      const clave = partes[3], pares = partes.slice(6);
      for (let i = 0; i < pares.length; i += 2) h(clave)[pares[i]] = String(Number(h(clave)[pares[i]] || 0) + 1);
      return 1;
    }
    throw new Error('KV falso: comando ' + cmd);
  };
  f.leer = async (k) => {
    f.claves.push('GET ' + k);
    try { await viaje(); } catch (e) { return { valor: null, error: 'KV' }; }
    return { valor: textos[k] !== undefined ? JSON.parse(textos[k]) : null, error: null };
  };
  f.escribir = async (k, v) => { f.escrituras.push(k); await viaje(); textos[k] = JSON.stringify(v); };
  f.leerHash = async (k) => {
    f.claves.push('HGETALL ' + k); await viaje();
    const out = {}; Object.keys(h(k)).forEach(x => { out[x] = JSON.parse(h(k)[x]); }); return out;
  };
  f.leerCampos = async (k, campos) => {
    await viaje(); const out = {};
    campos.forEach(c => { if (c in h(k)) out[c] = JSON.parse(h(k)[c]); }); return out;
  };
  f.escribirCampos = async (k, m) => { await viaje(); Object.keys(m).forEach(x => { h(k)[x] = JSON.stringify(m[x]); }); };
  return f;
}

/* Los padrones van por el módulo real `kv.js`: se le cambian las funciones. */
const kv = require('./server/lib/kv.js');
const original = Object.assign({}, kv);
let F = crearKv();
function nuevoKv() {
  F = crearKv();
  ['configurado', 'comando', 'leer', 'escribir', 'leerHash', 'leerCampos', 'escribirCampos']
    .forEach(n => { kv[n] = F[n]; });
  return F;
}

const auth = require('./server/lib/auth.js');
const H = require('./server/rutas/handlers.js');
const catalogo = require('./server/lib/catalogo.js');
const C = require('./server/lib/clientes.js');
const A = require('./server/lib/admins.js');
const I = require('./server/lib/intentos.js');
const R = require('./server/lib/revocados.js');
const M = require('./server/lib/medicion.js');
const E = require('./server/lib/encuestas.js');

/* De la lista y no escrito acá: el repo es público. */
const ADMIN = require('./server/lib/admins-lista.js')[0];
const CLIENTE = 'dt@club.com';
const CLAVE = 'una frase larga mia';
const CAT = {
  deportivo: {
    nombre: 'Deportivo La Plata', liga: 'la-plata', equipoPropio: 'DEPORTIVO LA PLATA',
    estado: 'activo', plan: 'ORO',
    categorias: { 'deportivo-primera': { label: 'Primera', sheetId: 'X' } },
  },
};

const tokAdmin = auth.firmarToken({ email: ADMIN }, { expiraEn: '1h' });
const comoAdmin = (body) => ({ body: body || {}, query: {}, headers: { authorization: 'Bearer ' + tokAdmin } });
const login = (email, clave, ip) => H.manejarLogin({ ip: ip, body: { email: email, clave: clave } });

/** Deja un KV limpio con un cliente que ya eligió su clave. */
async function sembrar() {
  nuevoKv();
  catalogo.limpiarCache(); R.limpiarCache();
  F.textos[catalogo.CLAVE_KV] = JSON.stringify(CAT);
  const alta = C.alta({}, CLIENTE, 'deportivo', { plan: 'ORO' });
  const fijada = await C.fijarClave(alta.padron, CLIENTE, alta.codigo, CLAVE);
  F.textos[C.CLAVE_KV] = JSON.stringify(fijada.padron);
  F.escrituras.length = 0;
}

/** Pasa un pedido por el guard de revocados, con un res de mentira. */
async function pasar(token, path, deps, method) {
  let cortado = null, siguio = false;
  const res = { status: (s) => ({ json: (b) => { cortado = { status: s, body: b }; } }) };
  await R.guard(deps)({ method: method || 'GET', path: path || '/api/v1/catalogo', headers: token ? { authorization: 'Bearer ' + token } : {}, query: {} },
    res, () => { siguio = true; });
  return { siguio, cortado };
}

(async () => {

  titulo('TOPE DE INTENTOS · en paralelo');
  await sembrar();
  const veinte = await Promise.all(Array.from({ length: 20 }, () => login(CLIENTE, 'mal mal mal mal', '1.1.1.1')));
  const miradas = veinte.filter(r => r.status === 401).length;
  check('20 logins fallidos EN PARALELO: solo 8 llegan a mirar la clave', miradas === 8 && A.INTENTOS_MAX === 8, miradas);
  check('el resto contesta 429 BLOQUEADO con los minutos',
    veinte.filter(r => r.status === 429 && r.body.codigo === 'BLOQUEADO' && /en 15 minutos/.test(r.body.mensaje)).length === 12);
  check('un fallo NO escribe ningún padrón', F.escrituras.length === 0, F.escrituras.join(','));
  check('y con la clave correcta desde esa IP sigue frenado',
    (await login(CLIENTE, CLAVE, '1.1.1.1')).status === 429);
  const otra = await login(CLIENTE, CLAVE, '2.2.2.2');
  check('el dueño entra desde OTRA IP', otra.status === 200, otra.status);
  check('al acertar se libera el contador global del mail',
    F.textos[I.claveDe('ingreso-mail', CLIENTE)] === undefined);
  check('ninguna clave de KV del contador lleva el mail ni la IP en claro',
    !F.claves.filter(c => /sgadd:intentos/.test(c)).some(c => c.indexOf(CLIENTE) !== -1 || c.indexOf('1.1.1.1') !== -1)
    && F.claves.some(c => /sgadd:intentos:ingreso-mail-ip:/.test(c)));
  check('el contador nace con vencimiento', Object.keys(F.textos)
    .filter(k => /sgadd:intentos/.test(k)).every(k => F.vence[k] > 0));

  await sembrar();
  const muchos = await Promise.all(Array.from({ length: 60 }, (_, i) => login(CLIENTE, 'mal mal mal mal', '10.0.0.' + i)));
  check('repartido entre IPs, el tope global del mail es 50',
    muchos.filter(r => r.status === 401).length === 50);

  await sembrar();
  const porIp = [];
  for (let i = 0; i < 34; i++) porIp.push(await login('x' + i + '@y.com', 'mal mal mal', '3.3.3.3'));
  check('una IP que prueba muchos mails se frena a los 30',
    porIp.filter(r => r.status === 401).length === 30, porIp.filter(r => r.status === 401).length);

  titulo('/clave CON claveActual TAMBIÉN CUENTA');
  await sembrar();
  const cambio = (actual, ip) => H.manejarClave({ ip: ip, body: { email: CLIENTE, claveActual: actual, claveNueva: 'otra frase bien larga' } });
  const oraculo = await Promise.all(Array.from({ length: 12 }, () => cambio('mal mal mal mal', '4.4.4.4')));
  check('solo 8 llegan a comparar la clave', oraculo.filter(r => r.status === 400).length === 8);
  check('las demás son 429', oraculo.filter(r => r.status === 429).length === 4);
  check('comparte contador con el login', (await login(CLIENTE, CLAVE, '4.4.4.4')).status === 429);

  titulo('SIN CONTADOR COMPARTIDO SE CAE AL CAMINO DE SIEMPRE');
  await sembrar();
  F.sinContador = true;
  const viejo = await login(CLIENTE, 'mal mal mal mal', '5.5.5.5');
  check('el login contesta igual (401)', viejo.status === 401, viejo.status);
  check('y el fallo se anota en el padrón', JSON.parse(F.textos[C.CLAVE_KV])[CLIENTE].fallos === 1);
  await cambio('mal mal mal mal', '5.5.5.5');
  check('también el fallo de /clave', JSON.parse(F.textos[C.CLAVE_KV])[CLIENTE].fallos === 2);
  for (let i = 0; i < A.INTENTOS_MAX; i++) await login(CLIENTE, 'mal mal mal mal', '5.5.5.5');
  check('y el bloqueo del padrón se sigue aplicando', (await login(CLIENTE, CLAVE, '5.5.5.5')).status === 429);
  F.sinContador = false;
  check('un bloqueo ya grabado se respeta con el contador andando',
    (await login(CLIENTE, CLAVE, '6.6.6.6')).status === 429);

  titulo('TOPE POR IP DE LAS RUTAS PÚBLICAS');
  await sembrar();
  const mw = I.limitePorIp('pase', { max: 3, ventanaSeg: 900 });
  const pedir = async (ip) => {
    let st = 200;
    await mw({ ip }, { set() {}, status(s) { st = s; return { json() {} }; } }, () => {});
    return st;
  };
  const cinco = await Promise.all([1, 2, 3, 4, 5].map(() => pedir('7.7.7.7')));
  check('pasan 3 y el resto 429', cinco.filter(s => s === 200).length === 3 && cinco.filter(s => s === 429).length === 2, cinco.join(','));
  F.caido = true;
  check('con KV caído deja pasar', (await pedir('7.7.7.7')) === 200);
  F.caido = false;
  const app = fs.readFileSync('./server/app.js', 'utf8');
  check('solicitar, consultar, canjear, ver y responder lo tienen',
    ["pase/solicitar', topeSolicitar", "pase/consultar', topePase", "pase/canjear', topePase",
      "encuesta/ver', topeEncuesta", "encuesta/responder', topeEncuesta"].every(t => app.indexOf(t) !== -1));
  check('la medición no gasta comandos en eso', /app\.post\('\/api\/v1\/medicion', responder\(/.test(app));

  titulo('REVOCACIÓN DE SESIONES');
  await sembrar();
  const viejoTok = (await login(CLIENTE, CLAVE, '8.8.8.8')).body.token;
  const suelto = auth.firmarToken({ email: 'sin-padron@club.com', club: 'deportivo' }, { expiraEn: '1h' });
  check('verificarToken devuelve iat', auth.verificarToken(viejoTok).iat > 0);
  check('antes de la baja el token pasa', (await pasar(viejoTok)).siguio);
  await dormir(1100);
  F.caido = false;
  const comandoOk = kv.comando;
  kv.comando = async (p, o) => { if (p[0] === 'HSET') throw new Error('sin KV'); return comandoOk(p, o); };
  F.escrituras.length = 0;
  const falla = await H.manejarClientesEscribir(comoAdmin({ accion: 'baja', email: CLIENTE, club: 'deportivo' }));
  check('si la revocación falla: 502', falla.status === 502, falla.status);
  check('y la baja NO se guarda', F.escrituras.length === 0 && !!JSON.parse(F.textos[C.CLAVE_KV])[CLIENTE]);
  kv.comando = comandoOk;

  const baja = await H.manejarClientesEscribir(comoAdmin({ accion: 'baja', email: CLIENTE, club: 'deportivo' }));
  check('con KV sano la baja sale', baja.status === 200, baja.status);
  const tras = await pasar(viejoTok);
  check('el token viejo: 401 REVOCADO', !tras.siguio && tras.cortado.status === 401
    && tras.cortado.body.codigo === 'REVOCADO' && /Volvé a ingresar/.test(tras.cortado.body.mensaje));
  check('pero el token viejo no traba el login', (await pasar(viejoTok, '/api/v1/login', null, 'POST')).siguio);
  check('un link de un mail fuera del padrón sigue entrando', (await pasar(suelto)).siguio);
  const realta = await H.manejarClientesEscribir(comoAdmin({ accion: 'alta', email: CLIENTE, club: 'deportivo' }));
  await H.manejarClave({ body: { email: CLIENTE, codigo: realta.body.codigo, claveNueva: CLAVE } });
  await dormir(1100);
  const nuevoTok = (await login(CLIENTE, CLAVE, '8.8.8.8')).body.token;
  check('realta inmediata: el token del segundo siguiente entra', (await pasar(nuevoTok)).siguio);
  check('y el viejo sigue muerto', !(await pasar(viejoTok)).siguio);

  await sembrar();
  const sesionA = (await login(CLIENTE, CLAVE, '9.9.9.9')).body.token;
  await dormir(1100);
  await H.manejarClave({ ip: '9.9.9.9', body: { email: CLIENTE, claveActual: CLAVE, claveNueva: 'otra frase bien larga' } });
  check('cambiar la clave cierra la sesión anterior', !(await pasar(sesionA)).siguio);

  R.limpiarCache(); F.caido = true;
  let reloj = Date.now();
  const conReloj = { reloj: () => reloj };
  check('KV caído: fail-open', (await pasar(sesionA, null, conReloj)).siguio);
  check('el HGET va con timeout de 700 ms', F.opciones.HGET.timeoutMs === 700, F.opciones.HGET.timeoutMs);
  F.caido = false; F.comandos.length = 0;
  check('el error se recuerda: no se reintenta en cada pedido',
    (await pasar(sesionA, null, conReloj)).siguio && F.comandos.length === 0, F.comandos.join(','));
  reloj += R.CACHE_ERROR_MS + 1;
  check('a los 5 s reintenta y corta', !(await pasar(sesionA, null, conReloj)).siguio);
  F.comandos.length = 0;
  await pasar(sesionA, null, conReloj);
  check('la segunda consulta sale de la caché', F.comandos.length === 0, F.comandos.join(','));
  F.caido = true; reloj += R.CACHE_MS + 1;
  check('con la caché vencida y KV caído, la revocación ya sabida se mantiene',
    !(await pasar(sesionA, null, conReloj)).siguio);
  F.caido = false; reloj += R.CACHE_MS + 1; F.comandos.length = 0;
  await pasar(sesionA, null, { reloj: () => reloj });
  check('a los 60 s vuelve a leer', F.comandos.indexOf('HGET') !== -1);
  F.comandos.length = 0;
  await pasar(null);
  await pasar('basura', '/api/v1/salud');
  check('sin token no se lee KV', F.comandos.length === 0);
  check('el guard está antes que el de cortesías',
    app.indexOf('revocados.guard(') > 0 && app.indexOf('revocados.guard(') < app.indexOf('cortesias.guard('));
  check('REVOCADO está en ERRORES', !!H.ERRORES.REVOCADO);

  titulo('QUÉ RUTAS NO MIRAN EL TOKEN · método + ruta');
  await sembrar();
  const muerta = auth.firmarToken({ email: CLIENTE, club: 'deportivo' }, { expiraEn: '1h' });
  await R.revocar(CLIENTE, null, { baja: true });
  const cortadas = ['GET /api/v1/medicion', 'GET /api/v1/catalogo', 'GET /api/v1/clientes', 'POST /api/v1/clientes',
    'POST /api/v1/catalogo', 'GET /api/v1/encuestas', 'POST /api/v1/encuestas', 'GET /api/v1/cortesias',
    'POST /api/v1/pase/actividad', 'GET /api/v1/login', 'GET /api/v1/clave', 'GET /api/v1/pase/consultar',
    'GET /api/v1/encuesta/ver', 'POST /api/v1/salud', 'GET /api/v1/fichajes'];
  const libres = ['GET /api/v1/salud', 'POST /api/v1/login', 'POST /api/v1/clave', 'POST /api/v1/medicion',
    'POST /api/v1/pase/consultar', 'POST /api/v1/pase/canjear', 'POST /api/v1/pase/solicitar',
    'POST /api/v1/encuesta/ver', 'POST /api/v1/encuesta/responder'];
  const probar = (r) => { const [m, p] = r.split(' '); return pasar(muerta, p, null, m); };
  for (const r of cortadas) check(r + ' corta', !(await probar(r)).siguio);
  for (const r of libres) check(r + ' pasa', (await probar(r)).siguio);

  titulo('LA BAJA · el mismo segundo y el login en vuelo');
  await sembrar();
  const delSegundo = auth.firmarToken({ email: CLIENTE, club: 'deportivo' }, { expiraEn: '1h' });
  const enEseSegundo = { reloj: () => auth.verificarToken(delSegundo).iat * 1000 + 500 };
  await R.revocar(CLIENTE, enEseSegundo);
  check('cambio de clave: el token del mismo segundo entra', (await pasar(delSegundo)).siguio);
  await R.revocar(CLIENTE, enEseSegundo, { baja: true });
  check('baja: el token del mismo segundo muere', !(await pasar(delSegundo)).siguio);
  await R.revocar(CLIENTE, enEseSegundo);
  check('un cambio de clave posterior no lo revive', !(await pasar(delSegundo)).siguio);

  await sembrar();
  let cmdOk = kv.comando, escritas = 0;
  const cuenta = (falla) => async (p, o) => {
    if (p[0] === 'HSET' && p[1] === R.CLAVE_KV) {
      escritas++;
      if (escritas === falla) throw new Error('sin KV');
      if (escritas === 2) check('la segunda revocación va DESPUÉS de guardar',
        !JSON.parse(F.textos[C.CLAVE_KV])[CLIENTE]);
    }
    return cmdOk(p, o);
  };
  kv.comando = cuenta(0);
  await H.manejarClientesEscribir(comoAdmin({ accion: 'baja', email: CLIENTE, club: 'deportivo' }));
  check('la baja revoca dos veces', escritas === 2, escritas);
  await sembrar(); cmdOk = kv.comando; escritas = 0; kv.comando = cuenta(2);
  const callar = console.error; console.error = () => {};
  const medio = await H.manejarClientesEscribir(comoAdmin({ accion: 'baja', email: CLIENTE, club: 'deportivo' }));
  console.error = callar;
  check('si falla la segunda, la baja sale igual', medio.status === 200, medio.status);

  await sembrar();
  let leerOk = kv.leer, lecturas = 0;
  kv.leer = async (k) => {
    if (k === C.CLAVE_KV && ++lecturas === 2) F.textos[C.CLAVE_KV] = '{}';   // baja en el medio
    return leerOk(k);
  };
  const fantasma = await login(CLIENTE, CLAVE, '11.1.1.1');
  check('dado de baja durante el login: CREDENCIALES y sin token', fantasma.status === 401
    && fantasma.body.codigo === 'CREDENCIALES' && !fantasma.body.token, fantasma.status);
  check('y no lo resucita', F.textos[C.CLAVE_KV] === '{}' && F.escrituras.length === 0, F.textos[C.CLAVE_KV]);
  await sembrar(); leerOk = kv.leer; lecturas = 0;
  kv.leer = async (k) => (k === C.CLAVE_KV && ++lecturas === 2) ? { valor: null, error: 'KV' } : leerOk(k);
  const sinRelectura = await login(CLIENTE, CLAVE, '11.1.1.1');
  check('si la relectura falla, entra pero no escribe', sinRelectura.status === 200
    && F.escrituras.length === 0, sinRelectura.status + ' ' + F.escrituras.join());

  titulo('LOGIN · LA CLAVE QUE CAMBIA MIENTRAS CORRE EL SCRYPT');
  const sembrarAdmin = async () => {
    await sembrar();
    const i = A.invitar({}, ADMIN, 7);
    F.textos[A.CLAVE_KV] = JSON.stringify((await A.fijarClave(i.padron, ADMIN, i.codigo, CLAVE)).padron);
  };
  /* Toca el padrón justo antes de la segunda lectura de esa clave de KV. */
  const loginConCambio = async (claveKv, mail, enElMedio) => {
    const leer = kv.leer;
    let n = 0;
    kv.leer = async (k) => {
      if (k === claveKv && ++n === 2) {
        const x = JSON.parse(F.textos[k]);
        enElMedio(x);
        F.textos[k] = JSON.stringify(x);
      }
      return leer(k);
    };
    F.escrituras.length = 0;
    const r = await login(mail, CLAVE, '15.1.1.1');
    kv.leer = leer;
    return r;
  };
  const rechazado = (r) => r.status === 401 && r.body.codigo === 'CREDENCIALES' && !r.body.token
    && F.escrituras.length === 0;
  const otraClave = (mail) => (x) => { x[mail].clave = Object.assign({}, x[mail].clave, { hash: 'b3RybyBoYXNo' }); };

  await sembrarAdmin();
  const revocado = await loginConCambio(A.CLAVE_KV, ADMIN, (x) => { delete x[ADMIN]; });
  check('admin revocado en el medio: CREDENCIALES, sin escribir ni token', rechazado(revocado), revocado.status);
  check('y no lo resucita', F.textos[A.CLAVE_KV] === '{}', F.textos[A.CLAVE_KV]);
  await sembrarAdmin();
  const adminCambiado = await loginConCambio(A.CLAVE_KV, ADMIN, otraClave(ADMIN));
  check('admin con la clave cambiada en el medio: rechazado', rechazado(adminCambiado), adminCambiado.status);
  await sembrar();
  const clienteCambiado = await loginConCambio(C.CLAVE_KV, CLIENTE, otraClave(CLIENTE));
  check('cliente con la clave cambiada en el medio: rechazado', rechazado(clienteCambiado), clienteCambiado.status);

  await sembrarAdmin();
  const normalAdmin = await login(ADMIN, CLAVE, '15.1.1.1');
  check('login normal de admin entra y anota el ingreso', normalAdmin.status === 200 && !!normalAdmin.body.token
    && !!JSON.parse(F.textos[A.CLAVE_KV])[ADMIN].ultimoIngreso, normalAdmin.status);
  const normalCliente = await login(CLIENTE, CLAVE, '15.1.1.1');
  check('login normal de cliente entra y anota el ingreso', normalCliente.status === 200 && !!normalCliente.body.token
    && !!JSON.parse(F.textos[C.CLAVE_KV])[CLIENTE].ultimoIngreso, normalCliente.status);
  await sembrarAdmin();
  const leerAdm = kv.leer;
  let lect = 0;
  kv.leer = async (k) => (k === A.CLAVE_KV && ++lect === 2) ? { valor: null, error: 'KV' } : leerAdm(k);
  F.escrituras.length = 0;
  const adminSinRelectura = await login(ADMIN, CLAVE, '15.1.1.1');
  kv.leer = leerAdm;
  check('admin con la relectura caída: entra sin escribir', adminSinRelectura.status === 200
    && F.escrituras.length === 0, adminSinRelectura.status + ' ' + F.escrituras.join());

  titulo('EL CANJE CON CÓDIGO · su propio tope');
  await sembrar();
  const contador = (tipo, sujeto) => F.textos[I.claveDe(tipo, sujeto)];
  const canje = (codigo, ip) => H.manejarClave({ ip: ip, body: { email: CLIENTE, codigo: codigo, claveNueva: 'otra frase bien larga' } });
  const codigos = [];
  for (let i = 0; i < 32; i++) codigos.push((await canje('inventado', '12.1.1.1')).status);
  check('30 canjes por IP y después 429', codigos.filter(s => s === 400).length === 30
    && codigos.filter(s => s === 429).length === 2, codigos.join());
  check('sin tocar los contadores de la clave', contador('ingreso-mail', CLIENTE) === undefined
    && contador('ingreso-mail-ip', CLIENTE + '|12.1.1.1') === undefined);
  for (let i = 0; i < 10; i++) await login(CLIENTE, 'mal mal mal mal', '13.1.1.1');
  const inv = await H.manejarClientesEscribir(comoAdmin({ accion: 'reinvitar', email: CLIENTE, club: 'deportivo' }));
  check('reinvitar limpia el contador global del mail', inv.status === 200
    && contador('ingreso-mail', CLIENTE) === undefined, contador('ingreso-mail', CLIENTE));
  check('el bloqueado en su mail+IP igual canjea el código',
    (await canje(inv.body.codigo, '13.1.1.1')).status === 200);
  check('el canje libera mail+IP y mail', contador('ingreso-mail', CLIENTE) === undefined
    && contador('ingreso-mail-ip', CLIENTE + '|13.1.1.1') === undefined);
  const despues = await login(CLIENTE, 'otra frase bien larga', '13.1.1.1');
  check('y el login siguiente desde esa IP entra', despues.status === 200, despues.status);

  titulo('/clave · SE RELEE EL PADRÓN ANTES DE GUARDAR');
  /* `enElMedio` toca el padrón justo antes de la segunda lectura: lo que
     pasaría mientras corre el scrypt. */
  const conCambioEnElMedio = async (enElMedio, cuerpo) => {
    await sembrar();
    const p = JSON.parse(F.textos[C.CLAVE_KV]);
    const inv2 = C.reinvitar(p, CLIENTE);
    F.textos[C.CLAVE_KV] = JSON.stringify(inv2.padron);
    const leer = kv.leer;
    let n = 0;
    kv.leer = async (k) => {
      if (k === C.CLAVE_KV && ++n === 2) {
        const x = JSON.parse(F.textos[k]);
        enElMedio(x);
        F.textos[k] = JSON.stringify(x);
      }
      return leer(k);
    };
    const r = await H.manejarClave({ body: Object.assign({ email: CLIENTE, claveNueva: 'otra frase bien larga' }, cuerpo(inv2.codigo)) });
    return { r, padron: JSON.parse(F.textos[C.CLAVE_KV]) };
  };
  for (const [via, cuerpo] of [['código', (c) => ({ codigo: c })], ['clave actual', () => ({ claveActual: CLAVE })]]) {
    const baja = await conCambioEnElMedio((x) => { delete x[CLIENTE]; }, cuerpo);
    check(via + ': dado de baja en el medio, no se guarda ni resucita', baja.r.status === 400
      && !baja.padron[CLIENTE] && F.escrituras.length === 0, baja.r.status);
    const alta = await conCambioEnElMedio((x) => { x['otro@club.com'] = { club: 'deportivo' }; }, cuerpo);
    check(via + ': un alta simultánea no se pisa', alta.r.status === 200
      && !!alta.padron['otro@club.com'] && !!alta.padron[CLIENTE].clave, alta.r.status);
  }
  const reinv = await conCambioEnElMedio((x) => { x[CLIENTE].invitacion.hash = 'otro'; }, (c) => ({ codigo: c }));
  check('reinvitado en el medio: el código anterior se rechaza', reinv.r.status === 400
    && /código/.test(reinv.r.body.mensaje) && F.escrituras.length === 0, reinv.r.body.mensaje);
  const doble = await conCambioEnElMedio((x) => { delete x[CLIENTE].invitacion; }, (c) => ({ codigo: c }));
  check('canje doble: el segundo se rechaza', doble.r.status === 400 && F.escrituras.length === 0, doble.r.status);

  titulo('AL ACERTAR SE LIBERA');
  await sembrar();
  for (let i = 0; i < 3; i++) await login(CLIENTE, 'mal mal mal mal', '14.1.1.1');
  const okClave = await H.manejarClave({ ip: '14.1.1.1', body: { email: CLIENTE, claveActual: CLAVE, claveNueva: 'otra frase bien larga' } });
  check('/clave correcta libera mail+IP y mail', okClave.status === 200
    && contador('ingreso-mail', CLIENTE) === undefined
    && contador('ingreso-mail-ip', CLIENTE + '|14.1.1.1') === undefined);
  const invA = A.invitar({}, ADMIN, 7);
  const fijadaA = await A.fijarClave(invA.padron, ADMIN, invA.codigo, CLAVE);
  F.textos[A.CLAVE_KV] = JSON.stringify(fijadaA.padron);
  for (let i = 0; i < 3; i++) await login(ADMIN, 'mal mal mal mal', '14.1.1.1');
  check('el contador del admin sube', contador('ingreso-mail', ADMIN) === '3', contador('ingreso-mail', ADMIN));
  const okAdmin = await login(ADMIN, CLAVE, '14.1.1.1');
  check('login de admin correcto libera mail+IP y mail', okAdmin.status === 200
    && contador('ingreso-mail', ADMIN) === undefined
    && contador('ingreso-mail-ip', ADMIN + '|14.1.1.1') === undefined);

  await sembrar();
  F.sinContador = true;
  const conBloqueo = JSON.parse(F.textos[C.CLAVE_KV]);
  conBloqueo[CLIENTE].bloqueadoHasta = Date.now() + 60000;
  F.textos[C.CLAVE_KV] = JSON.stringify(conBloqueo);
  await H.manejarClave({ body: { email: CLIENTE, claveActual: 'mal mal mal mal', claveNueva: 'otra frase bien larga' } });
  check('/clave sobre un bloqueado no suma fallos ni escribe',
    F.escrituras.length === 0 && !JSON.parse(F.textos[C.CLAVE_KV])[CLIENTE].fallos, F.escrituras.join());
  F.sinContador = false;

  titulo('CLI · admins.js revocar (contra un KV falso)');
  const hijo = require('child_process').spawnSync(process.execPath, ['-e', [
    "const kv = require('./server/lib/kv.js');",
    "kv.configurado = () => true;",
    "kv.leer = async () => ({ valor: { '" + ADMIN + "': { clave: {} } }, error: null });",
    "kv.escribir = async () => console.log('ESCRIBE padron');",
    "kv.comando = async (p, o) => { if (p[0] === 'HSET') console.log('HSET ' + p[1] + ' ' + (o.soloLectura ? 'lectura' : 'escritura')); return null; };",
    "process.argv = ['node', 'admins', 'revocar', '--email', '" + ADMIN + "'];",
    "require('./server/bin/admins.js');",
  ].join(NL)], { cwd: __dirname, encoding: 'utf8' });
  const pasos = (hijo.stdout || '').split(NL).filter(l => /^(HSET|ESCRIBE)/.test(l)).join(' | ');
  check('revoca, guarda el padrón y revoca otra vez, con el token de escritura',
    pasos === 'HSET sgadd:revocados escritura | ESCRIBE padron | HSET sgadd:revocados escritura', pasos || hijo.stderr);
  check('ya no manda a rotar JWT_SECRET', !/rotar JWT_SECRET/.test(fs.readFileSync('./server/bin/admins.js', 'utf8')));

  titulo('LA APP DE VERDAD, POR HTTP');
  let crearApp = null;
  try { crearApp = require('./server/app.js').crearApp; }
  catch (e) {
    if (!/Cannot find module '(express|cors)'/.test(e.message)) throw e;
    console.log('  ⚠ SALTEADO: falta express/cors. Corré «npm install» en server/ para verificar esto.');
  }
  if (crearApp) {
    await sembrar();
    const srv = crearApp({ entorno: Object.assign(require('./server/lib/config.js').entorno(),
      { origenes: ['https://panel.test'], rateMax: 1000 }) }).listen(0);
    await new Promise(r => srv.once('listening', r));
    const base = 'http://127.0.0.1:' + srv.address().port + '/api/v1';
    const http = (ruta, opts) => fetch(base + ruta, opts);
    const conTok = (t) => ({ headers: { authorization: 'Bearer ' + t } });
    const cabeceras = (r) => r.headers.get('x-content-type-options') === 'nosniff'
      && r.headers.get('referrer-policy') === 'no-referrer'
      && r.headers.get('content-security-policy') === "default-src 'none'; frame-ancestors 'none'"
      && r.headers.get('x-frame-options') === 'DENY';
    const adm = auth.firmarToken({ email: ADMIN }, { expiraEn: '1h' });
    const r200 = await http('/clientes', conTok(adm));
    check('200 con cabeceras', r200.status === 200 && cabeceras(r200), r200.status);
    const r401 = await http('/clientes');
    check('401 con cabeceras', r401.status === 401 && cabeceras(r401), r401.status);
    const r404 = await http('/no-existe');
    check('404 con cabeceras', r404.status === 404 && cabeceras(r404), r404.status);
    const pre = await http('/clientes', { method: 'OPTIONS', headers: {
      origin: 'https://panel.test', 'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type' } });
    check('el preflight CORS sigue andando', pre.status === 204
      && pre.headers.get('access-control-allow-origin') === 'https://panel.test'
      && /Authorization/i.test(pre.headers.get('access-control-allow-headers') || '') && cabeceras(pre), pre.status);
    await R.revocar(ADMIN, null, { baja: true });
    for (const ruta of ['/catalogo', '/clientes', '/medicion']) {
      const r = await http(ruta, conTok(adm));
      const b = await r.json();
      check('token revocado: GET ' + ruta + ' da 401 REVOCADO', r.status === 401 && b.codigo === 'REVOCADO' && cabeceras(r), r.status);
    }
    const entra = await http('/login', { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + adm },
      body: JSON.stringify({ email: CLIENTE, clave: CLAVE }) });
    check('y POST /login entra aunque mande el token revocado', entra.status === 200, entra.status);
    srv.close();
  }

  titulo('LECTURAS EN PARALELO');
  const medir = async (fn) => { const t = Date.now(); F.maxEnVuelo = 0; const r = await fn(); return { ms: Date.now() - t, max: F.maxEnVuelo, r }; };
  nuevoKv(); F.demora = 20;
  const dias = M.diasEntre('2026-11-01', '2026-11-30');
  dias.forEach((d, i) => { F.hashes[M.PREFIJO + d] = { 'landing|a|b|c|d': String(i + 1) }; });
  const serie = await medir(async () => { for (const d of dias) await M.leerDia(d); });
  const Med = require('./server/rutas/medicion.js');
  const par = await medir(() => Med.manejarMedicionLeer(Object.assign(comoAdmin(), { query: { desde: '2026-11-01', hasta: '2026-11-30' } })));
  console.log('    medición, 30 días a 20 ms: en serie ' + serie.ms + ' ms · ahora ' + par.ms + ' ms');
  check('30 días en tandas de 10', par.r.status === 200 && par.max === 10 && par.ms < serie.ms / 3, par.max + ' / ' + par.ms);
  check('y en orden', Object.keys(par.r.body.dias).join() === dias.join() && par.r.body.total.landing === 465);
  const sumar = await medir(() => M.registrar(Array.from({ length: 10 }, () => ({ evento: 'landing', utm: M.limpiarUtm({}) }))));
  console.log('    registrar 10 eventos: antes ~200 ms (en serie) · ahora ' + sumar.ms + ' ms');
  check('los contadores van en un solo comando y no se pierde ninguno', sumar.max === 1
    && Object.values(F.hashes[M.PREFIJO + M.diaAR()])[0] === '10');

  nuevoKv(); F.demora = 20;
  F.hashes['sgadd:encuestas:links'] = {};
  for (let i = 0; i < 25; i++) {
    const id = 'l' + String(i).padStart(2, '0');
    F.hashes['sgadd:encuestas:links'][id] = JSON.stringify({ id, tipo: 'equipo', cupo: 3, plantilla: { preguntas: [] }, creado: '2026-11-' + String(i + 1).padStart(2, '0') });
  }
  const leerEquipo = E.leerEquipo, ids = [];
  E.leerEquipo = async (id, d) => { ids.push(id); await F.comando(['HGETALL', 'equipo:' + id]); return {}; };
  const antes = await medir(async () => { for (let i = 0; i < 25; i++) await F.comando(['HGETALL', 'x']); });
  const Enc = require('./server/rutas/encuestas.js');
  const enc = await medir(() => Enc.manejarEncuestas(comoAdmin()));
  E.leerEquipo = leerEquipo;
  console.log('    25 equipos a 20 ms: en serie ' + antes.ms + ' ms solo los equipos · ahora ' + enc.ms + ' ms el listado entero');
  check('los equipos se leen de a 10', enc.r.status === 200 && enc.max === 10 && ids.length === 25, enc.r.status + ' ' + enc.max + ' ' + ids.length);

  titulo('CABECERAS');
  ["'X-Content-Type-Options', 'nosniff'", "'Referrer-Policy', 'no-referrer'",
    "\"default-src 'none'; frame-ancestors 'none'\"", "'X-Frame-Options', 'DENY'"]
    .forEach(t => check(t, app.indexOf(t) !== -1));

  Object.assign(kv, original);
  console.log(NL + ok + ' pasan · ' + fail + ' fallan');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(NL + 'La suite explotó: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
