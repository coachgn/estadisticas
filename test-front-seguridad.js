/* La seguridad del lado del navegador: la caché de la PWA sin credenciales,
   el `?api=` acotado, dónde queda el token y las actions fijadas por SHA. */
'use strict';
const fs = require('fs');
const vm = require('vm');

let ok = 0, mal = 0;
function check(nombre, cond, extra) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

function storage(inicial) {
  const m = Object.assign({}, inicial);
  Object.defineProperties(m, {
    getItem: { value: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null) },
    setItem: { value: (k, v) => { m[k] = String(v); } },
    removeItem: { value: (k) => { delete m[k]; } },
  });
  return m;
}

/* ---------------------------------------------------------- el service worker */
async function swSinCredenciales() {
  console.log('1 · la caché no guarda credenciales');
  const BASE = 'https://x.test/estadisticas/';
  const abs = (k) => new URL(typeof k === 'string' ? k : k.url, BASE).href;
  const entradas = new Map();
  const cache = {
    add: async (u) => { entradas.set(abs(u), new Response('shell')); },
    put: async (k, r) => { entradas.set(abs(k), r); },
    match: async (k) => { const r = entradas.get(abs(k)); return r ? r.clone() : undefined; },
    keys: async () => [...entradas.keys()].map((url) => ({ url })),
    delete: async (k) => entradas.delete(abs(k)),
  };
  let red = true;
  const listeners = {};
  vm.runInNewContext(fs.readFileSync('./sw.js', 'utf8'), {
    URL, Response, Promise,
    self: { location: new URL(BASE + 'sw.js'), addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    fetch: async (req) => {
      if (!red) throw new Error('sin red');
      /* Como la real: recuerda con qué URL se pidió. */
      const hacer = () => ({ ok: true, type: 'basic', status: 200, statusText: 'OK', headers: { 'Content-Type': 'text/html' },
        url: req.url, clone: hacer, blob: async () => new Blob(['pagina']), text: async () => 'pagina' });
      return hacer();
    },
  });
  async function pedir(url, mode) {
    let respuesta; const esperas = [];
    listeners.fetch({ request: { url, method: 'GET', mode, cache: 'default' }, respondWith: (p) => { respuesta = p; }, waitUntil: (p) => esperas.push(p) });
    const r = await respuesta;
    await Promise.all(esperas);
    return r;
  }

  const secreto = 'SECRETO123';
  const urls = ['access_token', 'token', 'pase', 'code', 'codigo', 'email', 'usuario', 'e']
    .map((p) => BASE + '?club=demo&' + p + '=' + secreto);
  for (const u of urls) await pedir(u + '#equipos', 'navigate');
  const claves = [...entradas.keys()];
  check('ninguna clave lleva una credencial', claves.every((k) => k.indexOf(secreto) === -1), claves);
  check('se guarda bajo la URL limpia, con el ?club= intacto', claves.indexOf(BASE + '?club=demo') !== -1, claves);
  check('la respuesta guardada tampoco recuerda la URL con la credencial',
    [...entradas.values()].every((r) => String(r.url || '').indexOf(secreto) === -1));

  red = false;
  const conToken = await pedir(BASE + '?club=demo&access_token=OTRO', 'navigate');
  check('sin red, el link con token abre lo último que se vio', conToken.status === 200 && await conToken.text() === 'pagina');
  const limpia = await pedir(BASE + '?club=demo', 'navigate');
  check('sin red, la URL limpia también', limpia.status === 200);
  await cache.add('index.html');
  const otra = await pedir(BASE + '?club=otro&pase=Z', 'navigate');
  check('sin red y sin copia propia, cae a index.html', otra.status === 200 && await otra.text() === 'shell');
}

/* ------------------------------------------------------------------ ?api= */
const PROD = 'https://estadisticas-backend.vercel.app';
const BUENAS = [PROD, PROD + '/', 'http://localhost:3000', 'http://127.0.0.1:8080', 'http://[::1]:3000', 'https://localhost'];
const MALAS = ['https://evil.com', 'https://localhost.evil.com', PROD + '.evil.com', 'http://user@evil.com',
  'http://localhost@evil.com', 'http://user@localhost', 'http://estadisticas-backend.vercel.app', '//evil.com', 'javascript:alert(1)'];

function cargarData(api, extra) {
  const ctx = Object.assign({
    URL, URLSearchParams, Map, fetch: undefined,
    window: { location: { search: api === null ? '' : '?api=' + encodeURIComponent(api) }, SGADD_API: PROD },
    SGADD_AUTH: { token: () => 'tok' },
    localStorage: storage(), sessionStorage: storage(),
  }, extra || {});
  vm.runInNewContext(fs.readFileSync('./js/sgadd-data.js', 'utf8') + '\n;this.DATA = SGADD_DATA;', ctx);
  return ctx;
}

async function baseDe(ctx, url) {
  let pedida = null;
  ctx.DATA.configurar(url);
  await ctx.DATA.catalogo({ forzar: true, fetch: async (u) => { pedida = u; return { ok: false, status: 500, json: async () => null }; } });
  return pedida;
}

async function apiAcotada() {
  console.log('2 · ?api= solo a producción o a la propia máquina');
  for (const a of BUENAS) {
    const p = await baseDe(cargarData(a), a);
    check('data acepta ' + a, p === a.replace(/\/+$/, '') + '/api/v1/catalogo', p);
  }
  for (const a of MALAS) {
    const p = await baseDe(cargarData(a), a);
    check('data ignora ' + a, p === PROD + '/api/v1/catalogo', p);
  }
  check('lo que configura el código (sin ?api=) no se filtra',
    await baseDe(cargarData(null), 'https://api.test') === 'https://api.test/api/v1/catalogo');

  const destino = (a) => {
    let pedida = null;
    const window = {
      location: { search: '?api=' + encodeURIComponent(a) }, SGADD_API: PROD, navigator: {}, sessionStorage: storage(),
      fetch: (u) => { pedida = u; return Promise.resolve(); },
    };
    vm.runInNewContext(fs.readFileSync('./js/sgadd-medicion.js', 'utf8'), { window, URL, URLSearchParams });
    window.SGADD_MEDICION.registrar('pedido_demo');
    return pedida;
  };
  check('medición acepta las buenas', BUENAS.every((a) => destino(a) === a.replace(/\/+$/, '') + '/api/v1/medicion'), BUENAS.map(destino));
  check('medición ignora las malas', MALAS.every((a) => destino(a) === PROD + '/api/v1/medicion'), MALAS.map(destino));
}

/* -------------------------------------------------------------- el token */
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (d) => b64({ alg: 'HS256' }) + '.' + b64(Object.assign({ exp: Math.floor(Date.now() / 1000) + 3600 }, d)) + '.firma';

function dondeQueda() {
  console.log('3 · dónde queda el token');
  /* Como el navegador: sin `require` no hay lista de admins y manda el claim. */
  const ctx = { URL, URLSearchParams, atob, escape, localStorage: storage(), sessionStorage: storage() };
  vm.runInNewContext(fs.readFileSync('./js/sgadd-auth.js', 'utf8') + '\n;this.AUTH = SGADD_AUTH;', ctx);
  const { AUTH: A, localStorage, sessionStorage } = ctx;
  const K = 'sgadd.token';
  const falsoAdmin = jwt({ email: 'alguien@ejemplo.test', adm: true });
  const admin = jwt({ email: 'otro@ejemplo.test', adm: true });
  const cliente = jwt({ email: 'club@ejemplo.test', plan: 'ORO', equipoAsignado: 'ATENAS A' });

  A.cargarSesion('?access_token=' + falsoAdmin);
  check('un token de la URL con adm:true va a la pestaña, no se persiste',
    sessionStorage.getItem(K) === falsoAdmin && localStorage.getItem(K) === null);
  A.cargarSesion('');
  check('y al recargar sigue sin persistirse', sessionStorage.getItem(K) === falsoAdmin && localStorage.getItem(K) === null);

  A.establecerToken(cliente);
  check('un ingreso nuevo pisa al anterior', sessionStorage.getItem(K) === cliente && localStorage.getItem(K) === null);
  A.establecerToken(admin);
  check('el admin que ingresa con clave se sigue persistiendo', localStorage.getItem(K) === admin && sessionStorage.getItem(K) === null);
  /* El admin abre un pase para mirarlo: esa pestaña ve el pase y su sesión sigue viva. */
  A.cargarSesion('?access_token=' + cliente);
  check('un link no le cierra la sesión al admin', localStorage.getItem(K) === admin && sessionStorage.getItem(K) === cliente);
  A.cargarSesion('');
  check('y en ESA pestaña manda el link', A.token() === cliente);
  const deDatos = fs.readFileSync('./js/sgadd-data.js', 'utf8').split('function otroGuardado(')[1].slice(0, 300);
  check('sgadd-data lee en el mismo orden', deDatos.indexOf('sessionStorage') < deDatos.indexOf('localStorage'));

  A.establecerToken(cliente);
  check('el ingreso siguiente limpia los DOS almacenes', sessionStorage.getItem(K) === cliente && localStorage.getItem(K) === null);

  A.cargarSesion('?token=basura');
  check('un token ilegible en la URL no pisa la sesión guardada', sessionStorage.getItem(K) === cliente);

  const vencido = jwt({ email: 'club@ejemplo.test', exp: 1 });
  for (const [que, malo] of [['vencido', vencido], ['ilegible', 'basura']]) {
    localStorage.setItem(K, admin);
    sessionStorage.setItem(K, malo);
    const s = A.cargarSesion('');
    check('un token ' + que + ' en la pestaña no se lleva el del admin',
      !!s && A.token() === admin && localStorage.getItem(K) === admin && sessionStorage.getItem(K) === null);
  }
  localStorage.setItem(K, vencido);
  sessionStorage.setItem(K, 'basura');
  A.limpiarSesion();
  A.cargarSesion('');
  check('con los dos inservibles se borran los dos', A.token() === null && localStorage.getItem(K) === null && sessionStorage.getItem(K) === null);

  /* El pase de cortesía canjeado en el navegador del admin. */
  const pase = jwt({ email: 'pase@ejemplo.test', cortesia: 'p1' });
  localStorage.setItem(K, admin);
  A.establecerToken(pase, 'url');
  A.limpiarToken();
  A.cargarSesion('');
  check('tras recargar la pestaña sigue viendo la muestra, con el admin intacto', A.token() === pase && localStorage.getItem(K) === admin);
  const cor = { URL, URLSearchParams, window: { sessionStorage, localStorage, location: {} }, SGADD_AUTH: A, localStorage, sessionStorage };
  const fuente = fs.readFileSync('./js/sgadd-cortesia.js', 'utf8');
  check('el canje del pase no persiste', /establecerToken\(r\.token, 'url'\)/.test(fuente));
  vm.runInNewContext(fuente + '\n;this.C = SGADD_CORTESIA;', cor);
  cor.C.salir();
  check('salir() cierra la muestra', sessionStorage.getItem(K) === null && A.token() === null && localStorage.getItem(K) === admin);
}

/* ------------------------------------------------------ el 401 del servidor */
async function rechazado(status, codigo, pase) {
  let salio = 0;
  const local = storage({ 'sgadd.token': 'tok' });
  const sesion = storage(pase ? { 'sgadd.pase': 'x'.repeat(24) } : {});
  let vivo = 'tok';
  const ctx = cargarData(null, {
    localStorage: local, sessionStorage: sesion,
    SGADD_AUTH: { token: () => vivo, limpiarToken: () => { vivo = null; }, limpiarSesion: () => {} },
    SGADD_LOGIN: { salir: () => { salio++; local.removeItem('sgadd.token'); } },
  });
  ctx.DATA.configurar(PROD);
  await ctx.DATA.catalogo({ fetch: async () => {
    if (!status) throw new Error('sin red');
    return { ok: false, status, json: async () => ({ ok: false, codigo }) };
  } });
  return { salio, queda: local.getItem('sgadd.token'), aviso: sesion.getItem('sgadd.avisoSesion'), pase: sesion.getItem('sgadd.pase') };
}

async function tokenInvalido() {
  console.log('4 · un token que el servidor no reconoce se descarta');
  for (const c of ['FIRMA_INVALIDA', 'PAYLOAD_INVALIDO', 'REVOCADO']) {
    const r = await rechazado(401, c);
    check('401 ' + c + ' borra el token y vuelve al ingreso', r.salio === 1 && r.queda === null && !!r.aviso, r);
  }
  for (const [s, c] of [[401, 'VENCIDO'], [403, 'FIRMA_INVALIDA'], [500, 'FIRMA_INVALIDA'], [0, null]]) {
    const r = await rechazado(s, c);
    check((s || 'sin red') + ' ' + (c || '') + ' no toca la sesión', r.salio === 0 && r.queda === 'tok', r);
  }
  const p = await rechazado(401, 'FIRMA_INVALIDA', true);
  check('con un pase por canjear se borra el token viejo y el pase queda', p.salio === 0 && p.queda === null && !!p.pase, p);
}

/* -------------------------------------------------------------- las actions */
function actionsFijadas() {
  console.log('5 · actions y dependabot');
  const dir = './.github/workflows/';
  const usos = fs.readdirSync(dir).flatMap((f) => fs.readFileSync(dir + f, 'utf8').split(/\r?\n/).filter((l) => /^\s*-?\s*uses:/.test(l)));
  check('hay actions que revisar', usos.length >= 4);
  const sueltas = usos.filter((l) => !/uses:\s*[\w./-]+@[0-9a-f]{40}\s+#\s*v\d/.test(l));
  check('ninguna queda por tag', sueltas.length === 0, sueltas);
  const yml = fs.readFileSync(dir + 'pages.yml', 'utf8');
  check('el checkout no deja credenciales', /persist-credentials: false/.test(yml));
  const dep = fs.readFileSync('./.github/dependabot.yml', 'utf8');
  check('dependabot cubre server, centro-mando y las actions',
    /directory: \/server/.test(dep) && /directory: \/centro-mando/.test(dep) && /github-actions/.test(dep));
}

(async () => {
  await swSinCredenciales();
  await apiAcotada();
  dondeQueda();
  await tokenInvalido();
  actionsFijadas();
  console.log('\n' + (mal ? '✗ HAY FALLOS' : '✓ TODO OK') + '   ' + ok + ' pasaron, ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
