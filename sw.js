/* SGADD · Service Worker (PWA)

   Objetivo: que la app se instale y que abra sin red con lo último que se
   vio. NO es un modo offline de datos: la planilla y la API van por otro
   origen y nunca se tocan acá.

   Estrategia: RED PRIMERO, caché de respaldo. Con red siempre se sirve lo
   publicado —la trampa de este proyecto es la versión vieja que no se va—,
   y cada respuesta buena se guarda para cuando no haya red.

   LA EXCEPCIÓN son los archivos propios con `?v=`: esa URL no cambia de
   contenido (una entrega nueva sube el número y es otra URL), así que van
   CACHÉ PRIMERO y la segunda visita no vuelve a la red por ~60 scripts.
   `index.html`, que es quien dice qué `?v=` toca, sigue red primero. En
   localhost no: ahí se edita sin subir el número.
   Al guardar una versión se borran las ANTERIORES del mismo archivo, y subir
   VERSION limpia las cachés viejas.

   NINGUNA CREDENCIAL QUEDA EN LA CACHÉ. El link de ingreso, el de la
   bienvenida y el pase llevan el token o el código en la URL, y Cache
   Storage guardaba esa URL entera: en la computadora del club seguía ahí
   después de cerrar sesión. Se guarda bajo la URL sin esos parámetros. */
const VERSION = 'sgadd-pwa-v5';
const CREDENCIALES = ['access_token', 'token', 'pase', 'code', 'codigo', 'email', 'usuario', 'e'];
const CACHE = VERSION;
const BASE = new URL('./', self.location).pathname;
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].indexOf(self.location.hostname) !== -1;
const SHELL = ['./', 'index.html', 'sgadd.css', 'manifest.json', 'icons/app-192.png', 'icons/app-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // addAll falla entero si un archivo falla: se agregan de a uno.
      .then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('sgadd-pwa-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* La URL bajo la que se guarda: sin credenciales y sin hash. Con `?club=`
   y el resto intactos, para que el respaldo sin red siga encontrando lo
   último que se vio. */
function claveDe(url) {
  const u = new URL(url.href);
  CREDENCIALES.forEach((p) => u.searchParams.delete(p));
  u.hash = '';
  return u.href;
}

/* La respuesta guardada también recuerda la URL con la que se pidió
   (`Response.url`): si traía credenciales se rearma, que nace sin URL. */
async function paraGuardar(res, url) {
  if (!CREDENCIALES.some((p) => url.searchParams.has(p))) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

/* Guarda la respuesta y, si es un archivo con `?v=`, saca las otras
   versiones de la misma ruta: sin eso cada entrega dejaba la anterior para
   siempre. */
async function guardar(cache, res, url, versionado) {
  try {
    /* La clave es un texto y no el `Request`: el pedido arrastra el
       `referrer`, que puede ser la URL con el token. */
    const clave = claveDe(url);
    const copia = await paraGuardar(res, url);
    if (!versionado) { await cache.put(clave, copia); return; }
    /* Una pestaña vieja sigue pidiendo su `?v=` después de una entrega: ni
       borra la versión nueva ni deja guardada la suya (con contenido nuevo). */
    const v = Number(url.searchParams.get('v'));
    const otras = (await cache.keys()).map((k) => ({ k, u: new URL(k.url) }))
      .filter((x) => x.u.pathname === url.pathname && x.u.searchParams.has('v'));
    if (otras.some((x) => Number(x.u.searchParams.get('v')) > v)) return;
    await cache.put(clave, copia);
    await Promise.all(otras.filter((x) => Number(x.u.searchParams.get('v')) < v).map((x) => cache.delete(x.k)));
  } catch (err) { /* sin cuota: se sigue con la red */ }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Solo el propio sitio: la API del backend, GViz, Sheets y las tipografías
  // son de otro origen y siguen su camino.
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(BASE)) return;
  // La encuesta de un cliente (?e=<código>): ni se cachea ni cae al index.html
  // sin red (punto 189). El código no tiene que quedar en una caché.
  if (url.pathname.endsWith('/encuesta.html')) return;

  const versionado = url.searchParams.has('v') && req.mode !== 'navigate' && !/(\.html|\/)$/.test(url.pathname);

  /* El chequeo de versión pide `index.html?cb=<ahora>` con `no-store`: cada
     uno dejaba un index entero guardado bajo una URL que nadie vuelve a pedir. */
  const sinGuardar = url.searchParams.has('cb') || req.cache === 'no-store';

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (versionado && !LOCAL) {
      const guardado = await cache.match(req);
      if (guardado) return guardado;
    }
    try {
      const res = await fetch(req);
      /* Solo respuestas buenas: un 404 guardado caché primero no se iría más. */
      if (!sinGuardar && res && res.ok && res.type === 'basic') {
        const g = guardar(cache, res.clone(), url, versionado);
        if (e.waitUntil) e.waitUntil(g);
      }
      return res;
    } catch (err) {
      const hit = (await cache.match(req)) || (await cache.match(claveDe(url)));
      if (hit) return hit;
      // Navegación (cualquier ?club=, ?pwa=1 o hash): la app entera es index.html.
      if (req.mode === 'navigate') {
        const shell = (await cache.match('index.html')) || (await cache.match('./'));
        if (shell) return shell;
      }
      return new Response('Sin conexión y sin copia guardada de este archivo.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
