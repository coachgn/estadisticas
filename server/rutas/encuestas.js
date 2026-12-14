/* =====================================================================
   LAS RUTAS DE LAS ENCUESTAS A CLIENTES (ver lib/encuestas.js · punto 189)

     POST /api/v1/encuesta/ver        sin token · { codigo } → la encuesta
     POST /api/v1/encuesta/responder  sin token · { codigo, respuestas } → el acuse
     GET  /api/v1/encuestas           ADMIN · plantillas, links y respuestas
     POST /api/v1/encuestas           ADMIN · { accion: guardarPlantilla | crearLink
                                                | regenerar | revocar | sembrar }

   LAS DOS PÚBLICAS NO EMITEN NINGÚN TOKEN. El código viaja en el cuerpo y
   solo devuelve la encuesta o el acuse: por construcción, un link filtrado
   no abre otro endpoint. Tampoco entran en la lista blanca de un pase de
   cortesía (`cortesias.rutaPermitida`): quedan cerradas para esos tokens.
   ===================================================================== */
'use strict';

const E = require('../lib/encuestas.js');
const AUTHS = require('../lib/auth.js');
const AUTH = require('../lib/compartido/sgadd-auth.js');
const WHATSAPP_MS = require('../lib/mail-plantillas.js').WHATSAPP;

function error(status, codigo, mensaje, extra) {
  return { status: status, body: Object.assign({ ok: false, codigo: codigo, mensaje: mensaje }, extra || {}) };
}

/* El ADMIN se re-deriva en el servidor desde el token (punto 19): el gate de
   la UI no es seguridad. */
function sesionAdmin(peticion) {
  const v = AUTHS.verificarToken(AUTHS.tokenDeLaPeticion(peticion));
  if (!v.ok) return { error: error(401, v.motivo, 'El token de acceso no es válido.') };
  if (v.rol !== AUTH.ROLES.ADMIN) return { error: error(403, 'SOLO_ADMIN', 'Las encuestas las gestiona el administrador.') };
  return { v: v };
}

/** Lo que el admin necesita para mandar el link: link, mensaje y wa.me. */
function envio(link, codigo) {
  const url = E.urlDelLink(codigo);
  const mensaje = E.mensajeInvitacion(link, url);
  return { link: url, mensaje: mensaje, whatsappUrl: E.urlWhatsapp(link.whatsapp, mensaje) };
}

/* ---------------------------------------------------- las dos públicas */

/**
 * Busca el link por su código y lo deja pasar solo si sirve. Todos los
 * motivos de rechazo contestan SIN datos del link; «no existe», «regenerado»
 * y «revocado» contestan lo mismo: no se le confirma a nadie qué códigos
 * existieron.
 */
async function buscar(codigo, deps) {
  let link;
  try { link = await E.porCodigo(codigo, deps); }
  catch (e) { return { error: error(503, 'KV', 'No se pudo verificar el link. Probá en un rato.') }; }
  /* Inventado, regenerado y revocado contestan EXACTAMENTE igual (status, body y
     código): quien tenga un código viejo no aprende si existió. VENCIDO y
     RESPONDIDO solo los ve quien tiene el código vigente, así que se distinguen. */
  const inexistente = error(404, 'ENCUESTA_INEXISTENTE', 'Este link no es válido o ya no está disponible.', { whatsapp: WHATSAPP_MS });
  if (!link) return { error: inexistente };
  const estado = E.estadoEfectivo(link);
  if (estado === 'revocado') return { error: inexistente };
  const yaRespondida = { error: error(409, 'ENCUESTA_RESPONDIDA', 'Esta encuesta ya fue respondida. ¡Gracias!', { whatsapp: WHATSAPP_MS }) };
  if (estado === 'respondido') return yaRespondida;
  /* «Respondido» se evalúa ANTES que «vencido»: quien contestó y reabre el link
     después del vencimiento tiene que leer «ya respondiste», no «venció». El
     estado sale de la respuesta guardada (el link no se reescribe al responder). */
  try {
    if (await E.leerRespuesta(link.id, deps)) return yaRespondida;
  } catch (e) { return { error: error(503, 'KV', 'No se pudo verificar el link. Probá en un rato.') }; }
  if (estado === 'vencido') return { error: error(410, 'ENCUESTA_VENCIDA', 'Este link venció. Escribinos y te mandamos uno nuevo.', { whatsapp: WHATSAPP_MS }) };
  return { link: link };
}

async function manejarEncuestaVer(peticion, deps) {
  const b = (peticion && peticion.body) || {};
  const r = await buscar(b.codigo, deps);
  if (r.error) return r.error;
  const link = r.link;
  /* La primera apertura va a un hash aparte con HSETNX: reescribir el link
     entero acá podía deshacer un Revocar o un Regenerar concurrente. Si no se
     puede escribir, la encuesta se muestra igual (la marca es informativa). */
  try { await E.marcarApertura(link.id, deps); } catch (e) { /* informativa */ }
  return { status: 200, body: Object.assign({ ok: true }, E.paraPuerta(link)) };
}

async function manejarEncuestaResponder(peticion, deps) {
  const b = (peticion && peticion.body) || {};
  const r = await buscar(b.codigo, deps);
  if (r.error) return r.error;
  const link = r.link;
  const v = E.validarRespuestas(link.plantilla, b.respuestas);
  if (!v.ok) return error(400, 'RESPUESTAS', v.mensaje, v.pregunta ? { pregunta: v.pregunta } : null);
  const ahora = new Date().toISOString();
  let primera;
  try {
    primera = await E.guardarRespuestaUnica(link.id, { linkId: link.id, plantillaId: link.plantillaId, fecha: ahora, respuestas: v.respuestas }, deps);
  } catch (e) { return error(503, 'KV', 'No se pudo guardar tu respuesta. Probá en un rato.'); }
  if (!primera) return error(409, 'ENCUESTA_RESPONDIDA', 'Esta encuesta ya fue respondida. ¡Gracias!', { whatsapp: WHATSAPP_MS });
  /* El link NO se reescribe: el estado «respondido» sale de la respuesta guardada
     (`buscar` y el listado la leen), y reescribirlo podía pisar un Regenerar. */
  /* Solo el acuse y el agradecimiento de SU copia: nunca las respuestas. */
  return { status: 200, body: { ok: true, gracias: (link.plantilla && link.plantilla.gracias) || '' } };
}

/* ------------------------------------------------------------ el admin */

async function manejarEncuestas(peticion, deps) {
  const s = sesionAdmin(peticion);
  if (s.error) return s.error;
  let plantillas, links, respuestas;
  try {
    plantillas = await E.listarPlantillas(deps);
    links = await E.listarLinks(deps);
    respuestas = await E.listarRespuestas(deps);
  } catch (e) { return error(503, 'KV', 'No se pudieron leer las encuestas.'); }
  const lista = Object.keys(links).map(k => E.paraAdmin(links[k], respuestas[k]))
    .sort((a, b) => String(b.creado).localeCompare(String(a.creado)));
  return { status: 200, body: { ok: true,
    plantillas: Object.keys(plantillas).sort().map(k => plantillas[k]),
    links: lista, respuestas: respuestas, diasRapidos: [7, 14, 30], diasMax: E.DIAS_MAX } };
}

async function manejarEncuestasEscribir(peticion, deps) {
  const s = sesionAdmin(peticion);
  if (s.error) return s.error;
  const b = (peticion && peticion.body) || {};
  const accion = String(b.accion || '');

  if (accion === 'sembrar') {
    try { const r = await E.asegurarPlantillas(deps); return { status: 200, body: { ok: true, sembradas: r.sembradas } }; }
    catch (e) { return error(503, 'KV', 'No se pudieron sembrar las plantillas.'); }
  }

  if (accion === 'guardarPlantilla') {
    const v = E.validarPlantilla(b.plantilla);
    if (!v.ok) return error(400, 'PLANTILLA', v.mensaje);
    try {
      const hoy = await E.listarPlantillas(deps);
      if (!hoy[v.plantilla.id] && Object.keys(hoy).length >= E.MAX_PLANTILLAS) {
        return error(400, 'PLANTILLA', 'Hay demasiadas plantillas: editá una de las existentes.');
      }
      await E.guardarPlantilla(v.plantilla, deps);
    } catch (e) { return error(503, 'KV', 'No se pudo guardar la plantilla.'); }
    return { status: 200, body: { ok: true, plantilla: v.plantilla } };
  }

  if (accion === 'crearLink') {
    let plantillas;
    try { plantillas = await E.listarPlantillas(deps); }
    catch (e) { return error(503, 'KV', 'No se pudieron leer las plantillas.'); }
    const r = E.armarLink(b, plantillas);
    if (!r.ok) return error(400, r.codigo, r.mensaje);
    try { await E.guardarLink(r.link, deps); }
    catch (e) { return error(503, 'KV', 'No se pudo guardar el link.'); }
    /* El código sale ACÁ y una sola vez: en KV queda la huella. */
    return { status: 200, body: Object.assign({ ok: true, registro: E.paraAdmin(r.link) }, envio(r.link, r.codigo)) };
  }

  if (accion === 'regenerar' || accion === 'revocar') {
    let link;
    try { link = await E.leerLink(b.id, deps); }
    catch (e) { return error(503, 'KV', 'No se pudo leer el link.'); }
    if (!link) return error(404, 'SIN_LINK', 'Ese link no existe.');
    let ya;
    try { ya = await E.leerRespuesta(link.id, deps); } catch (e) { return error(503, 'KV', 'No se pudo leer la respuesta.'); }
    if (ya || link.estado === 'respondido') {
      return error(409, 'ENCUESTA_RESPONDIDA', accion === 'revocar'
        ? 'Esa persona ya respondió: el link no se puede revocar.' : 'Esa persona ya respondió: no hace falta un link nuevo.');
    }
    if (accion === 'revocar') {
      /* No se borra: queda el registro. */
      const nuevo = Object.assign({}, link, { estado: 'revocado', revocado: new Date().toISOString() });
      try { await E.guardarLink(nuevo, deps); } catch (e) { return error(503, 'KV', 'No se pudo guardar.'); }
      /* Best-effort: el link ya quedó revocado; la huella vieja sin quitar no abre nada
         (porCodigo verifica la huella contra el link leído). */
      try { await E.quitarHuella(link.huella, deps); } catch (e) { console.warn('encuestas: no se pudo quitar la huella', e && e.message); }
      return { status: 200, body: { ok: true, registro: E.paraAdmin(nuevo) } };
    }
    const dias = E.normalizarDias(b.dias == null ? link.dias : b.dias);
    if (!dias) return error(400, 'DIAS', 'La vigencia va de ' + E.DIAS_MIN + ' a ' + E.DIAS_MAX + ' días.');
    const codigo = E.nuevoCodigo();
    const ahora = new Date();
    const C = require('../lib/cortesias.js');
    const nuevo = Object.assign({}, link, { huella: E.huella(codigo), estado: 'enviado', dias: dias, vence: C.venceDe(dias, ahora),
      regenerado: ahora.toISOString() });
    delete nuevo.abierto; delete nuevo.revocado;
    try { await E.guardarLink(nuevo, deps); } catch (e) { return error(503, 'KV', 'No se pudo guardar el link.'); }
    /* Limpiezas best-effort: el link nuevo ya está guardado y el código solo sale
       acá; devolver 503 lo perdería. Si fallan, se loguea y se sigue. */
    try { await E.quitarHuella(link.huella, deps); } catch (e) { console.warn('encuestas: no se pudo quitar la huella', e && e.message); }
    try { await E.quitarApertura(link.id, deps); } catch (e) { console.warn('encuestas: no se pudo quitar la apertura', e && e.message); }
    return { status: 200, body: Object.assign({ ok: true, registro: E.paraAdmin(nuevo) }, envio(nuevo, codigo)) };
  }

  return error(400, 'ACCION', 'Acción desconocida.');
}

module.exports = { manejarEncuestaVer, manejarEncuestaResponder, manejarEncuestas, manejarEncuestasEscribir };
