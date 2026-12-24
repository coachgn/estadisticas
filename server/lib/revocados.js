/* =====================================================================
   REVOCADOS · cerrar las sesiones de un mail antes de que venzan

   El token es un JWT: firmado, sin estado, vive hasta 7 días. Dar de baja
   a un cliente no le cortaba nada, y cambiar la clave dejaba vivas las
   otras sesiones.

   ES UNA LISTA DE REVOCACIÓN Y NO «el mail tiene que estar en el padrón»:
   `bin/generar-link.js` emite links para mails que no están en el padrón,
   y esos tienen que seguir entrando.

   Un HASH de KV, `sgadd:revocados`: campo = sha256 del mail normalizado,
   valor = instante en ms. Todo token emitido ANTES de ese instante muere.

   TAMAÑO ESPERADO: un campo por mail que alguna vez se dio de baja o
   cambió la clave (no uno por evento, el HSET pisa). Con cientos de mails
   son decenas de KB, así que no se limpia.
   ===================================================================== */
'use strict';

const crypto = require('crypto');
const kv = require('./kv.js');
const AUTHS = require('./auth.js');
const AUTH = require('./compartido/sgadd-auth.js');

const CLAVE_KV = 'sgadd:revocados';
const MENSAJE = 'Tu sesión se cerró. Volvé a ingresar.';

/* Caché por instancia: sin esto cada pedido con token suma un viaje a KV.
   El costo es que otra instancia puede tardar hasta 60 s en enterarse. */
const CACHE_MS = 60 * 1000;
/* Con Upstash lento o caído, cada pedido con token pagaba la espera entera:
   se corta antes y el error se recuerda un rato. */
const CACHE_ERROR_MS = 5 * 1000;
const TIMEOUT_MS = 700;
const CACHE_MAX = 2000;
const cache = new Map();

/* Las puertas de entrada no miran el token viejo: si el navegador lo manda
   al volver a loguearse, rechazarlo ahí dejaría al usuario sin salida.

   Van con su MÉTODO: la ruta sola exceptuaba también el `GET /medicion`,
   que es de admin. */
const PUBLICAS = /^(GET \/api\/v1\/salud|POST \/api\/v1\/(login|clave|medicion|pase\/(consultar|canjear|solicitar)|encuesta\/(ver|responder)))\/?$/;

function campoDe(email) {
  return crypto.createHash('sha256').update(AUTH.normalizarEmail(email)).digest('hex');
}

function ahoraMs(deps) {
  return deps && deps.reloj ? new Date(deps.reloj()).getTime() : Date.now();
}

function ejecutar(partes, deps, soloLectura) {
  const almacen = (deps && deps.kv) || kv;
  return almacen.comando(partes, Object.assign({}, deps, { soloLectura: !!soloLectura }));
}

function recordar(campo, instante, hasta) {
  if (cache.size >= CACHE_MAX && !cache.has(campo)) {
    /* El Map conserva el orden de inserción: se va el más viejo. */
    cache.delete(cache.keys().next().value);
  }
  /* Una revocación solo avanza: una lectura que venía en vuelo no puede
     pisar con un valor más viejo una revocación recién hecha. */
  const previo = cache.get(campo);
  cache.set(campo, { instante: Math.max(instante, previo ? previo.instante : 0), hasta: hasta });
}

/**
 * Revoca los tokens emitidos hasta ahora. LANZA si no se pudo escribir.
 *
 * `opciones.baja` revoca hasta el SEGUNDO SIGUIENTE: `iat` viene en
 * segundos y, con la tolerancia del cambio de clave (que necesita que el
 * login del mismo segundo entre), un token emitido en el segundo de la
 * baja sobrevivía.
 */
async function revocar(email, deps, opciones) {
  const t = ahoraMs(deps);
  const campo = campoDe(email);
  let instante = opciones && opciones.baja ? (Math.floor(t / 1000) + 1) * 1000 : t;
  /* Nunca para atrás: el cambio de clave de un realta inmediato no puede
     revivir lo que la baja acaba de matar. */
  try { instante = Math.max(instante, Number(await ejecutar(['HGET', CLAVE_KV, campo], deps, true)) || 0); }
  catch (e) { /* sin lectura se escribe el de ahora */ }
  await ejecutar(['HSET', CLAVE_KV, campo, String(instante)], deps);
  recordar(campo, instante, t + CACHE_MS);
}

/**
 * El instante de revocación de un mail, o 0.
 *
 * FAIL-OPEN: si KV no contesta se devuelve 0. Cerrar en ese caso dejaría a
 * TODOS afuera cada vez que Upstash se cae, para cubrir el caso raro de
 * una baja reciente. El error se recuerda solo 5 s.
 */
async function instanteRevocado(email, deps) {
  const t = ahoraMs(deps);
  const campo = campoDe(email);
  const c = cache.get(campo);
  if (c && t < c.hasta) return c.instante;
  let crudo;
  try { crudo = await ejecutar(['HGET', CLAVE_KV, campo], Object.assign({ timeoutMs: TIMEOUT_MS }, deps), true); }
  catch (e) {
    /* Si ya se sabía de una revocación, se sigue aplicando. */
    recordar(campo, 0, t + CACHE_ERROR_MS);
    return cache.get(campo).instante;
  }
  recordar(campo, Number(crudo) || 0, t + CACHE_MS);
  return cache.get(campo).instante;
}

/** Middleware de Express: corta con 401 un token anterior a la revocación. */
function guard(deps) {
  return async function guardRevocados(req, res, next) {
    if (PUBLICAS.test(req.method + ' ' + String(req.path || req.url || '').split('?')[0])) return next();
    const token = AUTHS.tokenDeLaPeticion(req);
    if (!token) return next();
    let v;
    try { v = AUTHS.verificarToken(token); } catch (e) { return next(); }
    /* Los de cortesía tienen su propio guard, con su pase en KV. */
    if (!v.ok || v.cortesia) return next();
    const instante = await instanteRevocado(v.sesion.email, deps);
    /* `iat` viene en SEGUNDOS: se compara contra el segundo de la
       revocación para que un login en ese mismo segundo entre. */
    if (instante && v.iat < Math.floor(instante / 1000)) {
      return res.status(401).json({ ok: false, codigo: 'REVOCADO', mensaje: MENSAJE });
    }
    return next();
  };
}

function limpiarCache() { cache.clear(); }

module.exports = { revocar, instanteRevocado, guard, campoDe, limpiarCache,
  CLAVE_KV, MENSAJE, CACHE_MS, CACHE_ERROR_MS, TIMEOUT_MS, CACHE_MAX };
