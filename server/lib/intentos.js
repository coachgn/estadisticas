/* =====================================================================
   INTENTOS · el tope de intentos, atómico y compartido

   POR QUÉ NO ALCANZABA LO QUE HABÍA:

     · `anotarFallo` lee el padrón ENTERO, suma uno y lo vuelve a escribir.
       Veinte intentos en paralelo leen todos `fallos = 0` y el tope no se
       dispara nunca. Y como lo dispara un anónimo, cada intento fallido
       reescribía el padrón y podía pisar un alta hecha al mismo tiempo.
     · `limitador.js` cuenta en la memoria de cada instancia: en serverless
       el límite real es (límite × instancias vivas).

   Acá el contador es un `INCR` de Redis, que es atómico y lo comparten
   todas las instancias. El intento se RESERVA antes de verificar la clave
   (así el paralelo queda acotado) y se libera al acertar.

   `reservar` LANZA si el contador no se puede usar. Qué hacer en ese caso
   lo decide quien llama: el login cae al contador del padrón, y los
   límites por IP de las rutas públicas dejan pasar.
   ===================================================================== */
'use strict';

const crypto = require('crypto');
const kv = require('./kv.js');

const PREFIJO = 'sgadd:intentos:';

/* La clave de KV nunca lleva el mail ni la IP en claro. */
function claveDe(tipo, sujeto) {
  return PREFIJO + tipo + ':'
    + crypto.createHash('sha256').update(String(sujeto)).digest('hex').slice(0, 32);
}

function ejecutar(partes, deps) {
  const almacen = (deps && deps.kv) || kv;
  return almacen.comando(partes, deps);
}

/**
 * Anota un intento y dice si entra en el tope.
 * @returns {Promise<{ok: boolean, esperaSeg: number}>}
 */
async function reservar(tipo, sujeto, tope, deps) {
  const clave = claveDe(tipo, sujeto);
  const ventana = tope.ventanaSeg;
  /* PRIMERO el `SET NX EX` y DESPUÉS el `INCR`: en ese orden la clave
     nace con vencimiento. Al revés, un corte entre los dos comandos deja
     un contador eterno y un bloqueo que no se levanta nunca. */
  await ejecutar(['SET', clave, '0', 'EX', String(ventana), 'NX'], deps);
  const n = Number(await ejecutar(['INCR', clave], deps));
  if (!Number.isFinite(n) || n < 1) {
    throw Object.assign(new Error('El contador de intentos no contestó un número'), { codigo: 'KV' });
  }
  if (n <= tope.max) return { ok: true, esperaSeg: 0 };

  let resta = ventana;
  try {
    const ttl = Number(await ejecutar(['TTL', clave], deps));
    if (ttl > 0) resta = ttl;
    /* La clave pudo vencer entre el SET y el INCR, y entonces el INCR la
       creó sin vencimiento: se le repone acá, que es donde molestaría. */
    else if (ttl === -1) await ejecutar(['EXPIRE', clave, String(ventana)], deps);
  } catch (e) { /* sin TTL se informa la ventana entera */ }
  return { ok: false, esperaSeg: resta };
}

async function liberar(tipo, sujeto, deps) {
  await ejecutar(['DEL', claveDe(tipo, sujeto)], deps);
}

/**
 * Middleware de Express: tope por IP para una ruta pública sin token.
 *
 * FAIL-OPEN a propósito: son el pase de cortesía y las encuestas, y con
 * Upstash caído es preferible atender (igual está el limitador general)
 * que dejar afuera a un club entero.
 */
function limitePorIp(tipo, tope, deps) {
  return async function limiteIp(req, res, next) {
    if (!req.ip) return next();
    let r;
    try { r = await reservar(tipo, req.ip, tope, deps); }
    catch (e) { return next(); }
    if (r.ok) return next();
    res.set('Retry-After', String(r.esperaSeg));
    return res.status(429).json({
      ok: false, codigo: 'DEMASIADAS_PETICIONES',
      mensaje: 'Demasiados intentos. Probá de nuevo en ' + Math.ceil(r.esperaSeg / 60) + ' minutos.',
    });
  };
}

module.exports = { reservar, liberar, limitePorIp, claveDe, PREFIJO };
