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
const net = require('net');
const kv = require('./kv.js');

const PREFIJO = 'sgadd:intentos:';

/* EN IPv6 SE CUENTA LA RED /64, no la dirección: a una sola conexión le
   asignan un /64 entero, así que rotando direcciones el tope no llegaba
   nunca. IPv4 y lo que no sea una IP quedan como están. La IPv4
   mapeada (`::ffff:x.x.x.x`, o la misma en hexadecimal) es una IPv4: cuenta
   como tal, escrita de la primera forma. */
function redDe(v) {
  const s = String(v);
  if (!net.isIPv6(s) || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(s)) return s;
  let ip = s.split('%')[0];
  /* Una IPv4 al final son dos grupos. */
  ip = ip.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (m, a, b, c, d) =>
    (a * 256 + +b).toString(16) + ':' + (c * 256 + +d).toString(16));
  const partes = ip.split('::');
  const izq = partes[0] ? partes[0].split(':') : [];
  const der = partes[1] ? partes[1].split(':') : [];
  const ceros = partes.length > 1 ? new Array(Math.max(0, 8 - izq.length - der.length)).fill('0') : [];
  const g = izq.concat(ceros, der).map(x => parseInt(x, 16));
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) {
    return '::ffff:' + [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.');
  }
  return g.slice(0, 4).map(x => x.toString(16)).join(':') + '::/64';
}

/* La clave de KV nunca lleva el mail ni la IP en claro. El sujeto puede ser
   compuesto (`mail|ip`). */
function claveDe(tipo, sujeto) {
  return PREFIJO + tipo + ':'
    + crypto.createHash('sha256').update(String(sujeto).split('|').map(redDe).join('|')).digest('hex').slice(0, 32);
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

module.exports = { reservar, liberar, limitePorIp, claveDe, redDe, PREFIJO };
