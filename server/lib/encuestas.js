/* =====================================================================
   LAS ENCUESTAS A CLIENTES · un link por persona que SOLO abre la encuesta
   (punto 189)

   La dirección edita dos plantillas, las previsualiza y le manda a cada
   persona (cliente actual o ex cliente) un link propio por WhatsApp. Ese
   link muestra la encuesta y acepta UNA respuesta. Nada más.

   LO QUE HAY QUE RESPETAR AL TOCARLO

   · EL CÓDIGO DEL LINK NUNCA SE CANJEA POR UN TOKEN. A diferencia de los
     pases de cortesía (`cortesias.js`), acá no hay JWT, cookie ni sesión:
     el código viaja en el CUERPO de dos POST públicos y cada uno devuelve
     solo la encuesta o el acuse. Un link filtrado (captura, reenvío) no
     puede abrir ningún otro endpoint porque no existe nada que reusar.
   · DEL CÓDIGO SE GUARDA LA HUELLA sha256, no el código (mismo criterio
     que los pases y las invitaciones). Para reenviar hay que regenerar, y
     el link viejo deja de servir.
   · UNA SOLA RESPUESTA POR LINK, con HSETNX: dos POST simultáneos no
     pueden escribir dos veces.
   · LA PLANTILLA SE CONGELA al generar el link: si la dirección edita la
     encuesta después, quien ya recibió el link ve lo que se le mandó, y
     la respuesta se valida contra ESA copia.
   · LO QUE VE QUIEN TIENE EL LINK ES LO MÍNIMO (`paraPuerta`): nunca el
     WhatsApp, la nota, la huella, el id interno ni respuestas.
   · NADA SE SIEMBRA EN UN GET: `asegurarPlantillas` solo corre desde la
     acción ADMIN «sembrar».
   ===================================================================== */
'use strict';

const kv = require('./kv.js');
const C = require('./cortesias.js');

const CLAVE_PLANTILLAS = 'sgadd:encuestas';
const CLAVE_LINKS = 'sgadd:encuestas:links';
const CLAVE_RESPUESTAS = 'sgadd:encuestas:respuestas';
/* Aperturas: campo = id del link, valor = fecha. Hash APARTE y con HSETNX para que
   `ver` (público, concurrente) nunca reescriba el link entero y deshaga un Revocar. */
const CLAVE_APERTURAS = 'sgadd:encuestas:aperturas';
/* Índice huella → id: la ruta pública resuelve un código con un HMGET y no
   lee todos los links (un script no quema cuota de Upstash). */
const CLAVE_HUELLAS = 'sgadd:encuestas:huellas';

const TIPOS = ['abierta', 'una', 'varias', 'escala', 'sino'];
const MAX_PREGUNTAS = 20;
const MAX_TEXTO = 300;
const MAX_OPCIONES = 12;
const MAX_ABIERTA = 1000;
const MAX_PLANTILLAS = 10;
const DIAS_MIN = 1;
const DIAS_MAX = 60;
const DIAS_DEFECTO = 14;
const ESTADOS = ['enviado', 'abierto', 'respondido', 'revocado'];
const ID_LINK = /^[a-z0-9]{10}$/;
const ID_PLANTILLA = /^[a-z0-9][a-z0-9-]{0,29}$/;
const ID_PREGUNTA = /^[a-z0-9][a-z0-9_-]{0,19}$/;
const FORMA_CODIGO = /^[A-Za-z0-9_-]{20,64}$/;
const BASE_ENCUESTA = 'https://motorstats.ar/encuesta.html';

function almacen(deps) { return (deps && deps.kv) || kv; }
function ahoraDe(o) { return (o && o.ahora) ? new Date(o.ahora) : new Date(); }

/** Texto sin control ni marcas de HTML, en un renglón. No corta: devuelve '' si
    no entra, para que el validador lo rechace en vez de truncar en silencio. */
function limpiar(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* --------------------------------------------------------------------
   LAS PLANTILLAS
   -------------------------------------------------------------------- */

/**
 * Valida y normaliza una plantilla. Los topes RECHAZAN, no recortan: una
 * pregunta cortada a media frase llegaría así a la persona que la contesta.
 */
function validarPlantilla(p) {
  const x = p || {};
  const id = String(x.id || '').trim().toLowerCase();
  if (!ID_PLANTILLA.test(id)) return { ok: false, mensaje: 'El id de la plantilla va en minúsculas, sin espacios.' };
  const titulo = limpiar(x.titulo), intro = limpiar(x.intro), gracias = limpiar(x.gracias);
  if (!titulo) return { ok: false, mensaje: 'Falta el título.' };
  if (titulo.length > MAX_TEXTO || intro.length > MAX_TEXTO || gracias.length > MAX_TEXTO) {
    return { ok: false, mensaje: 'El título, la intro y el agradecimiento van hasta ' + MAX_TEXTO + ' caracteres.' };
  }
  if (!Array.isArray(x.preguntas) || !x.preguntas.length) return { ok: false, mensaje: 'La encuesta necesita al menos una pregunta.' };
  if (x.preguntas.length > MAX_PREGUNTAS) return { ok: false, mensaje: 'Hasta ' + MAX_PREGUNTAS + ' preguntas.' };
  const vistos = {};
  const preguntas = [];
  for (let i = 0; i < x.preguntas.length; i++) {
    const q = x.preguntas[i] || {};
    const n = i + 1;
    const texto = limpiar(q.texto);
    if (!texto) return { ok: false, mensaje: 'La pregunta ' + n + ' no tiene texto.' };
    if (texto.length > MAX_TEXTO) return { ok: false, mensaje: 'La pregunta ' + n + ' pasa de ' + MAX_TEXTO + ' caracteres.' };
    const tipo = String(q.tipo || '');
    if (TIPOS.indexOf(tipo) === -1) return { ok: false, mensaje: 'La pregunta ' + n + ' tiene un tipo desconocido.' };
    let qid = String(q.id || ('p' + n)).trim().toLowerCase();
    if (!ID_PREGUNTA.test(qid) || vistos[qid]) qid = 'p' + n;
    if (vistos[qid]) return { ok: false, mensaje: 'La pregunta ' + n + ' repite su id.' };
    vistos[qid] = true;
    const out = { id: qid, texto: texto, tipo: tipo, obligatoria: q.obligatoria !== false && q.obligatoria !== 'false' && q.obligatoria !== 0 };
    if (tipo === 'una' || tipo === 'varias') {
      const opciones = [];
      (Array.isArray(q.opciones) ? q.opciones : []).forEach((o) => {
        const t = limpiar(o);
        if (t && opciones.indexOf(t) === -1) opciones.push(t);
      });
      if (opciones.length < 2) return { ok: false, mensaje: 'La pregunta ' + n + ' necesita al menos 2 opciones.' };
      if (opciones.length > MAX_OPCIONES) return { ok: false, mensaje: 'La pregunta ' + n + ' pasa de ' + MAX_OPCIONES + ' opciones.' };
      if (opciones.some(o => o.length > MAX_TEXTO)) return { ok: false, mensaje: 'Una opción de la pregunta ' + n + ' pasa de ' + MAX_TEXTO + ' caracteres.' };
      out.opciones = opciones;
    }
    preguntas.push(out);
  }
  return { ok: true, plantilla: { id: id, titulo: titulo, intro: intro, gracias: gracias, preguntas: preguntas } };
}

/* Las dos de arranque. El texto es el que decidió la dirección; sin nombres
   de clientes ni precios en la B. */
const ROLES = ['Entrenador principal', 'Asistente', 'Analista', 'Coordinador', 'Dirigente', 'Otro'];
const SECCIONES = ['Informe pre-partido', 'Post-partido', 'Equipos', 'Jugadores', 'Rankings', 'Clasificación y fixture', 'Alertas'];
const PLANTILLA_A = {
  id: 'a', titulo: 'Probaste MotorStats',
  intro: 'Gracias por haber probado la plataforma. Tu opinión nos sirve mucho, justamente porque decidieron no seguir. Son 8 preguntas, se contesta en 3 minutos y no hay respuestas incorrectas.',
  gracias: '¡Gracias! Tu respuesta ya nos llegó.',
  preguntas: [
    { id: 'p1', texto: '¿Qué rol tenés en el club?', tipo: 'una', opciones: ROLES, obligatoria: true },
    { id: 'p2', texto: '¿Qué esperabas resolver cuando lo probaron?', tipo: 'abierta', obligatoria: true },
    { id: 'p3', texto: '¿Qué secciones usaron?', tipo: 'varias', opciones: SECCIONES.concat(['Ninguna']), obligatoria: true },
    { id: 'p4', texto: 'Lo que más usaron, ¿qué tan útil les resultó para preparar los partidos?', tipo: 'escala', obligatoria: true },
    { id: 'p5', texto: '¿Qué fue lo principal por lo que no siguieron?', tipo: 'una', obligatoria: true,
      opciones: ['El precio', 'No tuvimos tiempo de usarlo', 'No nos aportó algo distinto de lo que ya hacíamos', 'Faltaba algo',
        'Terminó la competencia o hubo un parate', 'La decisión fue de otra persona del club', 'Otro'] },
    { id: 'p6', texto: '¿Qué tendría que tener o cambiar para que vuelvan a usarlo?', tipo: 'abierta', obligatoria: false },
    { id: 'p7', texto: '¿Qué modalidad les resultaría más cómoda?', tipo: 'una', obligatoria: true,
      opciones: ['Por mes', 'Por partido', 'Por temporada', 'Ninguna por ahora'] },
    { id: 'p8', texto: '¿Podemos volver a contactarte cuando haya novedades?', tipo: 'sino', obligatoria: true },
  ],
};
const PLANTILLA_B = {
  id: 'b', titulo: 'Tu uso de MotorStats',
  intro: 'Estoy armando las mejoras de la plataforma para lo que queda de la temporada y quiero priorizar lo que más le sirve al cuerpo técnico. Son 7 preguntas, 3 minutos.',
  gracias: '¡Gracias! Tu respuesta ya nos llegó.',
  preguntas: [
    { id: 'p1', texto: '¿Qué rol tenés?', tipo: 'una', opciones: ROLES, obligatoria: true },
    { id: 'p2', texto: '¿Cuándo lo usás, en general?', tipo: 'varias', obligatoria: true,
      opciones: ['Antes del partido', 'Después del partido', 'En el partido', 'En la semana para planificar', 'Casi no lo uso'] },
    { id: 'p3', texto: '¿Qué secciones usás más?', tipo: 'varias', obligatoria: true,
      opciones: SECCIONES.concat(['Informes de ciclo', 'Quintetos']) },
    { id: 'p4', texto: '¿Qué tan útil es para preparar los partidos?', tipo: 'escala', obligatoria: true },
    { id: 'p5', texto: '¿Cuánto tiempo por semana te ahorra, más o menos?', tipo: 'una', obligatoria: true,
      opciones: ['Nada', 'Menos de 1 h', '1 a 3 h', 'Más de 3 h'] },
    { id: 'p6', texto: '¿Qué es lo que menos usás o lo que te cuesta entender?', tipo: 'abierta', obligatoria: false },
    { id: 'p7', texto: 'Si pudieras pedir una sola mejora, ¿cuál sería?', tipo: 'abierta', obligatoria: false },
  ],
};
function plantillasDeArranque() {
  return [PLANTILLA_A, PLANTILLA_B].map(p => JSON.parse(JSON.stringify(p)));
}

async function listarPlantillas(deps) { return almacen(deps).leerHash(CLAVE_PLANTILLAS); }
async function guardarPlantilla(p, deps) {
  await almacen(deps).escribirCampos(CLAVE_PLANTILLAS, { [p.id]: p });
  return p;
}
/** Siembra A y B SOLO si la clave está vacía. Nunca pisa lo que la dirección editó. */
async function asegurarPlantillas(deps) {
  const hoy = await listarPlantillas(deps);
  if (Object.keys(hoy || {}).length) return { sembradas: 0, plantillas: hoy };
  const mapa = {};
  plantillasDeArranque().forEach((p) => { mapa[p.id] = p; });
  await almacen(deps).escribirCampos(CLAVE_PLANTILLAS, mapa);
  return { sembradas: Object.keys(mapa).length, plantillas: mapa };
}

/* --------------------------------------------------------------------
   EL LINK
   -------------------------------------------------------------------- */

function normalizarDias(v) {
  if (v == null || v === '') return DIAS_DEFECTO;
  const n = Number(v);
  return (Number.isInteger(n) && n >= DIAS_MIN && n <= DIAS_MAX) ? n : null;
}

/**
 * Arma el link de una persona contra una plantilla. Devuelve el registro para
 * guardar y el código (UNA vez: del código solo queda la huella).
 */
function armarLink(pedido, plantillas, opciones) {
  const p = pedido || {};
  const ahora = ahoraDe(opciones);
  const plantilla = (plantillas || {})[String(p.plantillaId || '')];
  if (!plantilla) return { ok: false, codigo: 'PLANTILLA', mensaje: 'Esa plantilla no existe.' };
  const nombre = limpiar(p.nombre).slice(0, 80);
  if (!nombre) return { ok: false, codigo: 'NOMBRE', mensaje: 'Falta el nombre de la persona.' };
  const whatsapp = C.normalizarWhatsapp(p.whatsapp);
  if (!whatsapp) return { ok: false, codigo: 'WHATSAPP', mensaje: 'Falta un WhatsApp válido.' };
  const dias = normalizarDias(p.dias);
  if (!dias) return { ok: false, codigo: 'DIAS', mensaje: 'La vigencia va de ' + DIAS_MIN + ' a ' + DIAS_MAX + ' días.' };
  /* La copia congelada pasa otra vez por el validador: si una plantilla vieja
     en KV quedó inválida, no se manda. */
  const v = validarPlantilla(plantilla);
  if (!v.ok) return { ok: false, codigo: 'PLANTILLA', mensaje: v.mensaje };
  const codigo = C.nuevoCodigo();
  const link = {
    id: nuevoId(),
    huella: C.huella(codigo),
    plantillaId: v.plantilla.id,
    plantilla: v.plantilla,
    nombre: nombre,
    whatsapp: whatsapp,
    nota: limpiar(p.nota).slice(0, 200),
    dias: dias,
    creado: ahora.toISOString(),
    vence: C.venceDe(dias, ahora),
    estado: 'enviado',
  };
  return { ok: true, link: link, codigo: codigo };
}

function nuevoId() {
  const abc = 'abcdefghijkmnopqrstuvwxyz23456789';
  const b = require('crypto').randomBytes(10);
  let s = '';
  for (let i = 0; i < 10; i++) s += abc[b[i] % abc.length];
  return s;
}

/** El estado que se hace valer. Revocado y respondido ganan sobre el vencimiento. */
function estadoEfectivo(link, opciones) {
  if (!link) return 'inexistente';
  const e = ESTADOS.indexOf(link.estado) !== -1 ? link.estado : 'revocado';
  if (e === 'revocado' || e === 'respondido') return e;
  return new Date(link.vence).getTime() <= ahoraDe(opciones).getTime() ? 'vencido' : e;
}

/**
 * Lo que ve QUIEN TIENE EL LINK. Lista cerrada de campos: lo que no se
 * nombra acá no sale (WhatsApp, nota, huella, id, fechas, otras personas).
 */
function paraPuerta(link) {
  const q = (link && link.plantilla) || {};
  const primero = String((link && link.nombre) || '').split(' ')[0];
  return {
    titulo: q.titulo || '',
    intro: q.intro || '',
    gracias: q.gracias || '',
    saludo: primero ? 'Hola, ' + primero : 'Hola',
    preguntas: (q.preguntas || []).map((x) => {
      const o = { id: x.id, texto: x.texto, tipo: x.tipo, obligatoria: !!x.obligatoria };
      if (x.opciones) o.opciones = x.opciones.slice();
      return o;
    }),
  };
}

/** Lo que ve el Panel Master: todo menos la huella. */
function paraAdmin(link, respuesta, opciones) {
  if (!link) return null;
  const out = Object.assign({}, link);
  delete out.huella;
  out.estadoEfectivo = respuesta && estadoEfectivo(link, opciones) !== 'revocado' ? 'respondido' : estadoEfectivo(link, opciones);
  return out;
}

/* --------------------------------------------------------------------
   LAS RESPUESTAS
   -------------------------------------------------------------------- */

function vacia(v) {
  return v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'string' && !v.trim());
}

/**
 * Valida las respuestas contra la plantilla CONGELADA del link: tipo, opción
 * existente, escala 1-5, obligatorias y abiertas con tope. Un id que la
 * plantilla no tiene se rechaza (no se guarda nada que no se haya preguntado).
 */
function validarRespuestas(plantilla, respuestas) {
  const r = respuestas;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, mensaje: 'Faltan las respuestas.' };
  const preguntas = (plantilla && plantilla.preguntas) || [];
  const ids = {};
  preguntas.forEach((q) => { ids[q.id] = q; });
  const extra = Object.keys(r).find(k => !Object.prototype.hasOwnProperty.call(ids, k));
  if (extra !== undefined) return { ok: false, mensaje: 'Hay una respuesta a una pregunta que no está en la encuesta.' };
  const out = {};
  for (let i = 0; i < preguntas.length; i++) {
    const q = preguntas[i];
    const v = r[q.id];
    if (vacia(v)) {
      if (q.obligatoria) return { ok: false, mensaje: 'Falta contestar: ' + q.texto, pregunta: q.id };
      continue;
    }
    if (q.tipo === 'abierta') {
      if (typeof v !== 'string') return { ok: false, mensaje: 'Respuesta inválida.', pregunta: q.id };
      const t = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
      if (t.length > MAX_ABIERTA) return { ok: false, mensaje: 'La respuesta pasa de ' + MAX_ABIERTA + ' caracteres.', pregunta: q.id };
      out[q.id] = t;
    } else if (q.tipo === 'una') {
      if (typeof v !== 'string' || q.opciones.indexOf(v) === -1) return { ok: false, mensaje: 'Opción inválida.', pregunta: q.id };
      out[q.id] = v;
    } else if (q.tipo === 'varias') {
      if (!Array.isArray(v) || v.some(o => typeof o !== 'string' || q.opciones.indexOf(o) === -1)) {
        return { ok: false, mensaje: 'Opción inválida.', pregunta: q.id };
      }
      const unicas = v.filter((o, k) => v.indexOf(o) === k);
      out[q.id] = unicas;
    } else if (q.tipo === 'escala') {
      const n = typeof v === 'number' ? v : (typeof v === 'string' && /^[1-5]$/.test(v) ? Number(v) : NaN);
      if (!Number.isInteger(n) || n < 1 || n > 5) return { ok: false, mensaje: 'La escala va de 1 a 5.', pregunta: q.id };
      out[q.id] = n;
    } else if (q.tipo === 'sino') {
      if (v !== 'si' && v !== 'no') return { ok: false, mensaje: 'Contestá sí o no.', pregunta: q.id };
      out[q.id] = v;
    }
  }
  return { ok: true, respuestas: out };
}

/* --------------------------------------------------------------------
   EL MENSAJE
   -------------------------------------------------------------------- */

function urlDelLink(codigo, base) {
  const b = base || BASE_ENCUESTA;
  return b + (b.indexOf('?') === -1 ? '?' : '&') + 'e=' + encodeURIComponent(codigo);
}

/**
 * La invitación, con la voz de los pases: de persona a persona, dice cuánto
 * tarda, sin precios ni venta. El link va solo en su renglón.
 */
function mensajeInvitacion(link, url) {
  const nombre = String((link && link.nombre) || '').split(' ')[0];
  const n = (((link && link.plantilla) || {}).preguntas || []).length;
  return [
    'Hola' + (nombre ? ' ' + nombre : '') + ', ¿cómo andás? Te escribimos de MotorStats.',
    '',
    'Te pedimos una mano: una encuesta corta' + (n ? ' de ' + n + ' preguntas' : '') + ', se contesta en unos 3 minutos desde el celular. '
      + 'Lo que nos cuentes lo vamos a leer nosotros y nos sirve para mejorar la plataforma.',
    '',
    'Es un link propio, se responde una sola vez y está abierto hasta el ' + C.fechaCorta(link && link.vence) + ':',
    url,
    '',
    'Gracias por el tiempo.',
  ].join('\n');
}

/* --------------------------------------------------------------------
   KV
   -------------------------------------------------------------------- */

async function leerLink(id, deps) {
  if (!ID_LINK.test(String(id || ''))) return null;
  const r = await almacen(deps).leerCampos(CLAVE_LINKS, [id]);
  return r[id] || null;
}
/** Los links con el estado «abierto» derivado del hash de aperturas. */
async function listarLinks(deps) {
  const links = await almacen(deps).leerHash(CLAVE_LINKS);
  let ap = {};
  try { ap = await almacen(deps).leerHash(CLAVE_APERTURAS) || {}; } catch (e) { ap = {}; }
  Object.keys(links).forEach((k) => {
    if (links[k] && links[k].estado === 'enviado' && ap[k]) links[k] = Object.assign({}, links[k], { estado: 'abierto', abierto: ap[k] });
  });
  return links;
}
async function guardarLink(link, deps) {
  if (!link || !ID_LINK.test(link.id)) throw new Error('link inválido');
  await almacen(deps).escribirCampos(CLAVE_LINKS, { [link.id]: link });
  if (link.huella) await almacen(deps).escribirCampos(CLAVE_HUELLAS, { [link.huella]: link.id });
  return link;
}
/** Saca del índice una huella que ya no sirve (regenerada o revocada). */
async function quitarHuella(huella, deps) {
  if (!huella) return;
  await almacen(deps).comando(['HDEL', CLAVE_HUELLAS, huella], deps);
}
/** La primera apertura, con HSETNX: no toca el link. 1 si quedó escrita ahora. */
async function marcarApertura(linkId, deps) {
  if (!ID_LINK.test(String(linkId || ''))) return false;
  const n = await almacen(deps).comando(['HSETNX', CLAVE_APERTURAS, linkId, JSON.stringify(new Date().toISOString())], deps);
  return Number(n) === 1;
}
async function quitarApertura(linkId, deps) {
  await almacen(deps).comando(['HDEL', CLAVE_APERTURAS, linkId], deps);
}
/** Busca el link de un código por su huella: HMGET del índice y un solo link.
    Se verifica la huella del link leído por si el índice quedó viejo. */
async function porCodigo(codigo, deps) {
  if (!FORMA_CODIGO.test(String(codigo || ''))) return null;
  const h = C.huella(codigo);
  const r = await almacen(deps).leerCampos(CLAVE_HUELLAS, [h]);
  const id = r[h];
  if (!id) return null;
  const link = await leerLink(id, deps);
  return link && link.huella === h ? link : null;
}

async function leerRespuesta(linkId, deps) {
  if (!ID_LINK.test(String(linkId || ''))) return null;
  const r = await almacen(deps).leerCampos(CLAVE_RESPUESTAS, [linkId]);
  return r[linkId] || null;
}
async function listarRespuestas(deps) { return almacen(deps).leerHash(CLAVE_RESPUESTAS); }
/** HSETNX: 1 si quedó escrita ahora, 0 si ya había una. Es lo que hace que un
    segundo POST (o dos a la vez) no pise ni duplique. */
async function guardarRespuestaUnica(linkId, registro, deps) {
  const n = await almacen(deps).comando(['HSETNX', CLAVE_RESPUESTAS, linkId, JSON.stringify(registro)], deps);
  return Number(n) === 1;
}

module.exports = {
  CLAVE_PLANTILLAS, CLAVE_LINKS, CLAVE_RESPUESTAS, CLAVE_APERTURAS, CLAVE_HUELLAS, TIPOS, MAX_PREGUNTAS, MAX_TEXTO, MAX_OPCIONES, MAX_ABIERTA,
  MAX_PLANTILLAS, DIAS_MIN, DIAS_MAX, DIAS_DEFECTO, ESTADOS, BASE_ENCUESTA,
  validarPlantilla, plantillasDeArranque, listarPlantillas, guardarPlantilla, asegurarPlantillas,
  normalizarDias, armarLink, estadoEfectivo, paraPuerta, paraAdmin, validarRespuestas,
  urlDelLink, mensajeInvitacion, urlWhatsapp: C.urlWhatsapp, huella: C.huella, nuevoCodigo: C.nuevoCodigo,
  leerLink, listarLinks, guardarLink, quitarHuella, marcarApertura, quitarApertura, porCodigo, leerRespuesta, listarRespuestas, guardarRespuestaUnica,
};
