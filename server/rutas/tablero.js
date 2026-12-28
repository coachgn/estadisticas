/* =====================================================================
   /api/v1/tablero/:clubId · el tablero del Resumen de CADA PERSONA

     GET    { tablero: null | { v, orden, propios, actualizado } }
     POST   { orden: [{id, ancho}] | null, propios: [id], base }
            409 { tablero } si la cuenta cambió después de `base`

   Pedido del usuario (2026-12-28): el entrenador arma su Resumen en un
   dispositivo y lo tiene en todos. La cuenta manda; el navegador guarda
   una copia.

   UN HASH POR CLUB (`sgadd:tableros:<club>`) Y UN CAMPO POR PERSONA. El
   campo es un HMAC del mail: el mail no se guarda, no se devuelve y no se
   loguea, y la identidad sale SOLO del token (nada del cuerpo ni de la
   URL la puede cambiar). Con HSET campo por campo: ningún camino hace DEL
   ni SET, y «volver al original» guarda `orden: null`.

   Los pases de cortesía no llegan acá (la lista blanca del guard no los
   deja) y la ruta además los rechaza.
   ===================================================================== */
'use strict';

const crypto = require('crypto');
const kv = require('../lib/kv.js');
const catalogo = require('../lib/catalogo.js');
const mutar = require('../lib/catalogo-mutar.js');
const { verificarToken, tokenDeLaPeticion } = require('../lib/auth.js');
const { entorno } = require('../lib/config.js');
const AUTH = require('../lib/compartido/sgadd-auth.js');
const RESUMEN = require('../lib/compartido/sgadd-resumen.js');

const PREFIJO = 'sgadd:tableros:';
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
/* Personas con tablero por club: un cuerpo técnico son unas pocas. */
const MAX_PERSONAS = 500;

const claveKV = (clubId) => PREFIJO + clubId;
/* El prefijo separa este uso del secreto de los otros (firmar tokens). */
const campoDe = (email) => crypto.createHmac('sha256', entorno().jwtSecret)
  .update('tablero:v1:' + AUTH.normalizarEmail(email)).digest('hex');

function error(status, codigo, mensaje) {
  return { status: status, body: { ok: false, codigo: codigo, mensaje: mensaje } };
}

async function resolver(peticion, deps) {
  const v = verificarToken(tokenDeLaPeticion(peticion));
  if (!v.ok) return { error: error(401, v.motivo, 'El token de acceso no es válido.') };
  if (v.cortesia) return { error: error(403, 'CORTESIA_RUTA', 'La muestra guarda el tablero en este navegador.') };

  const clubId = String(((peticion && peticion.params) || {}).clubId || '').toLowerCase();
  if (!SLUG.test(clubId)) return { error: error(400, 'RUTA_INVALIDA', 'Falta el club.') };
  const esAdmin = v.rol === AUTH.ROLES.ADMIN;
  if (!esAdmin && v.club !== clubId) return { error: error(403, 'OTRO_CLUB', 'Ese tablero es de otro club.') };

  const cascada = await catalogo.cargar(deps);
  const club = cascada.catalogo && cascada.catalogo[clubId];
  if (!club || !club.categorias) return { error: error(404, 'SIN_CLUB_CATALOGO', 'Ese club no existe.') };
  /* El tablero es del club entero: alcanza con una categoría activa. */
  const activo = Object.keys(club.categorias).some(slug =>
    AUTH.tieneAcceso(mutar.estadoEfectivo(catalogo.resolver(cascada.catalogo, clubId, slug).suscripcion)));
  if (!esAdmin && !activo) return { error: error(403, 'SUSCRIPCION', 'El acceso no está activo.') };
  return { clave: claveKV(clubId), campo: campoDe(v.sesion.email) };
}

const sinKV = () => error(503, 'SIN_KV', 'El servidor no tiene dónde guardar el tablero: queda en este navegador.');

/* Lo leído también se valida: un campo roto es como no tener ninguno. */
function limpio(r) {
  const t = r && RESUMEN.paraGuardar(r);
  return t ? { v: RESUMEN.VERSION_TABLERO, orden: t.orden, propios: t.propios, actualizado: Number(r.actualizado) || 0 } : null;
}

async function manejarTablero(peticion, deps) {
  const ctx = await resolver(peticion, deps);
  if (ctx.error) return ctx.error;
  const almacen = (deps && deps.kv) || kv;
  if (!almacen.configurado()) return sinKV();
  try {
    const r = await almacen.leerCampos(ctx.clave, [ctx.campo]);
    return { status: 200, body: { ok: true, tablero: limpio(r[ctx.campo]) } };
  } catch (e) {
    /* NUNCA «no hay nada»: el navegador lo tomaría como la verdad. */
    return error(503, 'KV_ILEGIBLE', 'No se pudo leer el tablero guardado.');
  }
}

async function manejarTableroEscribir(peticion, deps) {
  const ctx = await resolver(peticion, deps);
  if (ctx.error) return ctx.error;
  const almacen = (deps && deps.kv) || kv;
  if (!almacen.configurado()) return sinKV();

  const t = RESUMEN.paraGuardar(peticion && peticion.body);
  if (!t) return error(400, 'SIN_TABLERO', 'No llegó ningún tablero para guardar.');
  try {
    const previo = (await almacen.leerCampos(ctx.clave, [ctx.campo]))[ctx.campo];
    if (!previo && (await almacen.tamanoHash(ctx.clave)) >= MAX_PERSONAS) {
      return error(413, 'DEMASIADOS', 'El club ya tiene demasiados tableros guardados.');
    }
    /* `base` es la versión sobre la que se hizo el cambio (null: nunca la
       leyó). Algo más nuevo en la cuenta se hizo sin verlo: no se pisa. No
       hay forma de saltearlo: elegir «lo mío» es mandar como `base` la
       versión que se vio, y si después hubo otra se vuelve a preguntar.

       VENTANA CONOCIDA: entre esta lectura y la escritura, otra petición de
       la misma persona puede colarse y queda la última. Cerrarla pide un
       comando atómico de KV (EVAL) que hoy no se usa; son milisegundos
       entre dos dispositivos de una sola persona. */
    const actual = limpio(previo);
    const cuerpo = peticion.body;
    if (actual && actual.actualizado > (Number(cuerpo.base) || 0)) {
      return { status: 409, body: { ok: false, codigo: 'CONFLICTO', mensaje: 'El tablero cambió en otro dispositivo.', tablero: actual } };
    }
    /* La hora la pone el SERVIDOR y siempre avanza: con eso se decide cuál
       es el más nuevo, no con el reloj de cada teléfono. */
    const actualizado = Math.max(Date.now(), ((previo && Number(previo.actualizado)) || 0) + 1);
    const nuevo = { v: RESUMEN.VERSION_TABLERO, orden: t.orden, propios: t.propios, actualizado: actualizado };
    await almacen.escribirCampos(ctx.clave, { [ctx.campo]: nuevo });
    return { status: 200, body: { ok: true, tablero: nuevo } };
  } catch (e) {
    return error(503, 'KV_ESCRITURA', 'No se pudo guardar el tablero: queda en este navegador y se reintenta solo.');
  }
}

module.exports = { manejarTablero, manejarTableroEscribir, claveKV, campoDe, PREFIJO, MAX_PERSONAS };
