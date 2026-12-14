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

   EL LINK DE EQUIPO (punto 190)

   Un solo link por club con CUPO de respuestas: todo el cuerpo técnico
   contesta la misma encuesta, cada uno con su nombre y rol, sin que la
   dirección tenga el WhatsApp de cada uno. Se guarda aparte, en
   `sgadd:encuestas:equipo:<linkId>`, un hash POR LINK: lo que lee la puerta
   es solo SU hash (nunca un HGETALL global) y nadie ve lo de otro link.

   · LA RESERVA ES ATÓMICA Y SOLO CON HSETNX (como la respuesta única de
     persona): primero se reserva el nombre (`nombre:<normalizado>`), después
     se busca lugar con HSETNX `lugar:1..cupo`. Cada campo lo gana uno solo,
     así que con N respuestas simultáneas y cupo C quedan a lo sumo C
     lugares escritos, sin leer-y-escribir.
   · El nombre original va al registro (lo ve el admin); a la puerta, nunca.
   · Persona NO CAMBIA: un link sin `tipo` (los del punto 189) es persona.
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
/* Link de equipo (punto 190) */
const CLAVE_EQUIPO = 'sgadd:encuestas:equipo:';
const CUPO_MAX = 15;
const ROLES_EQUIPO = ['DT principal', 'Asistente', 'Preparador físico', 'Analista', 'Coordinador', 'Dirigente', 'Otro'];
const NOMBRE_MIN = 2;
const NOMBRE_MAX = 60;
const FORMA_DISPOSITIVO = /^[A-Za-z0-9_-]{16,40}$/;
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
  let conRol = false;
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
    /* `rol: true` marca la pregunta «¿qué rol tenés?»: en un link de EQUIPO el rol se
       pide antes de empezar, así que esa pregunta se omite. A lo sumo una por plantilla. */
    if (q.rol === true || q.rol === 'true') {
      if (conRol) return { ok: false, mensaje: 'Solo una pregunta puede ser la del rol.' };
      conRol = true;
      out.rol = true;
    } else if (q.rol === false || q.rol === 'false') {
      /* `rol:false` explícito se guarda: es lo que dice «el admin lo destildó». Sin esto
         rolPorDefecto volvía a marcar p1 al leer. */
      out.rol = false;
    }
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
    { id: 'p1', texto: '¿Qué rol tenés en el club?', tipo: 'una', opciones: ROLES, obligatoria: true, rol: true },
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
    { id: 'p1', texto: '¿Qué rol tenés?', tipo: 'una', opciones: ROLES, obligatoria: true, rol: true },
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

/**
 * La pregunta del rol de una plantilla GUARDADA ANTES del punto 190 no lleva `rol: true`.
 * Se resuelve AL LEER, en memoria: si ninguna pregunta tiene la marca y la primera es
 * una «una» con exactamente las opciones de rol de arranque, se la trata como la del rol.
 * NADA escribe en el KV para migrar: la marca se guarda recién cuando el admin guarda la
 * plantilla desde el editor (que tiene el control «Es la pregunta de rol»).
 */
function rolPorDefecto(plantilla) {
  const p = plantilla;
  if (!p || !Array.isArray(p.preguntas) || !p.preguntas.length) return p;
  /* El default es SOLO para las viejas: si alguna pregunta trae la propiedad `rol` definida
     (true o false), el admin ya decidió y no se le vuelve a marcar nada. */
  if (p.preguntas.some(q => q && typeof q.rol !== 'undefined')) return p;
  const q = p.preguntas[0];
  if (!q || q.tipo !== 'una' || !Array.isArray(q.opciones) || JSON.stringify(q.opciones) !== JSON.stringify(ROLES)) return p;
  return Object.assign({}, p, { preguntas: [Object.assign({}, q, { rol: true })].concat(p.preguntas.slice(1)) });
}

async function listarPlantillas(deps) {
  const h = await almacen(deps).leerHash(CLAVE_PLANTILLAS);
  Object.keys(h || {}).forEach((k) => { h[k] = rolPorDefecto(h[k]); });
  return h;
}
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
  const tipoPedido = p.tipo == null || p.tipo === '' ? 'persona' : p.tipo;
  if (tipoPedido !== 'persona' && tipoPedido !== 'equipo') return { ok: false, codigo: 'TIPO', mensaje: 'El tipo de link es «persona» o «equipo».' };
  let cupo = null, clubId = '';
  if (tipoPedido === 'equipo') {
    cupo = normalizarCupo(p.cupo);
    if (!cupo) return { ok: false, codigo: 'CUPO', mensaje: 'El cupo va de 1 a ' + CUPO_MAX + ' respuestas.' };
    const c = String(p.clubId == null ? '' : p.clubId).trim().toLowerCase();
    clubId = /^[a-z0-9_-]{1,40}$/.test(c) ? c : '';
  }
  /* La copia congelada pasa otra vez por el validador: si una plantilla vieja
     en KV quedó inválida, no se manda. */
  const v = validarPlantilla(plantilla);
  if (!v.ok) return { ok: false, codigo: 'PLANTILLA', mensaje: v.mensaje };
  const codigo = C.nuevoCodigo();
  const link = {
    id: nuevoId(),
    huella: C.huella(codigo),
    plantillaId: v.plantilla.id,
    plantilla: rolPorDefecto(v.plantilla),
    nombre: nombre,
    whatsapp: whatsapp,
    nota: limpiar(p.nota).slice(0, 200),
    dias: dias,
    creado: ahora.toISOString(),
    vence: C.venceDe(dias, ahora),
    estado: 'enviado',
  };
  /* Persona NO lleva `tipo`: queda byte a byte como los links del punto 189. */
  if (tipoPedido === 'equipo') { link.tipo = 'equipo'; link.cupo = cupo; if (clubId) link.clubId = clubId; }
  return { ok: true, link: link, codigo: codigo };
}

/** Cupo de un link de equipo: entero de 1 a CUPO_MAX, o null. */
function normalizarCupo(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return (Number.isInteger(n) && n >= 1 && n <= CUPO_MAX) ? n : null;
}
function esEquipo(link) { return !!link && link.tipo === 'equipo'; }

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
  if (esEquipo(link)) {
    /* Equipo: revocado > completo > vencido. «Completo» gana sobre «vencido» por lo
       mismo que respondido gana en persona. `opciones.ocupados` lo calcula quien leyó
       el hash del link (el link no se reescribe al responder). */
    if (e === 'revocado') return 'revocado';
    const cupoE = Number((opciones && opciones.cupo) || link.cupo || 0);
    if (Number((opciones && opciones.ocupados) || 0) >= cupoE) return 'completo';
    if (new Date(link.vence).getTime() <= ahoraDe(opciones).getTime()) return 'vencido';
    return e === 'respondido' ? 'abierto' : e;
  }
  if (e === 'revocado' || e === 'respondido') return e;
  return new Date(link.vence).getTime() <= ahoraDe(opciones).getTime() ? 'vencido' : e;
}

/**
 * Lo que ve QUIEN TIENE EL LINK. Lista cerrada de campos: lo que no se
 * nombra acá no sale (WhatsApp, nota, huella, id, fechas, otras personas).
 */
function paraPuerta(link, extra) {
  const equipo = esEquipo(link);
  /* Un link de equipo congelado antes del 190 tampoco tiene la marca: se resuelve acá. */
  const q = (equipo ? rolPorDefecto(link.plantilla) : (link && link.plantilla)) || {};
  /* El saludo con el nombre es del CONTACTO: a todo un cuerpo técnico no se lo saluda
     con el nombre de uno solo. */
  const primero = equipo ? '' : String((link && link.nombre) || '').split(' ')[0];
  const out = {
    titulo: q.titulo || '',
    intro: q.intro || '',
    gracias: q.gracias || '',
    saludo: primero ? 'Hola, ' + primero : 'Hola',
    preguntas: (q.preguntas || []).filter(x => !(equipo && x.rol)).map((x) => {
      const o = { id: x.id, texto: x.texto, tipo: x.tipo, obligatoria: !!x.obligatoria };
      if (x.opciones) o.opciones = x.opciones.slice();
      return o;
    }),
  };
  if (equipo) {
    /* Sin `linkId`: la lista de claves vuelve a ser la del 189 (+ tipo y roles). La
       página nombra su borrador con un hash del código. `lugaresLibres` solo avisa
       cuando quedan pocos. */
    out.tipo = 'equipo';
    out.roles = ROLES_EQUIPO.slice();
    const libres = Number((extra && extra.cupo) || link.cupo || 0) - Number((extra && extra.ocupados) || 0);
    if (libres >= 1 && libres <= 2) out.lugaresLibres = libres;
  }
  return out;
}

/** Los lugares ocupados de un hash de equipo, en orden de lugar. */
function lugaresDe(hash) {
  return Object.keys(hash || {}).filter(k => /^lugar:\d+$/.test(k))
    .map(k => Object.assign({ lugar: Number(k.slice(6)) }, hash[k]))
    .sort((a, b) => a.lugar - b.lugar);
}

/** Lo que ve el Panel Master: todo menos la huella. */
function paraAdmin(link, respuesta, opciones, hashEquipo) {
  if (!link) return null;
  const out = Object.assign({}, link);
  delete out.huella;
  if (esEquipo(link)) {
    const lugares = lugaresDe(hashEquipo);
    const conteo = {};
    lugares.forEach((l) => { if (l.dispositivo) conteo[l.dispositivo] = (conteo[l.dispositivo] || 0) + 1; });
    /* El cupo vigente puede haber subido (campo `cupo` del hash del equipo): así sumar
       lugares no reescribe el link entero desde una lectura vieja. */
    const extraCupo = Number(hashEquipo && hashEquipo.cupo);
    const cupo = (Number.isInteger(extraCupo) && extraCupo > link.cupo && extraCupo <= CUPO_MAX) ? extraCupo : link.cupo;
    out.cupo = cupo;
    out.respondidos = lugares.length;
    out.respuestasEquipo = lugares.map(l => ({ lugar: l.lugar, nombre: l.nombre, rol: l.rol, fecha: l.fecha,
      dispositivoRepetido: !!(l.dispositivo && conteo[l.dispositivo] > 1), respuestas: l.respuestas }));
    out.estadoEfectivo = estadoEfectivo(link, Object.assign({ ocupados: lugares.length, cupo: cupo }, opciones || {}));
    /* El campo crudo `estado` también dice «completo» con el cupo lleno. */
    if (out.estadoEfectivo === 'completo') out.estado = 'completo';
    return out;
  }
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
function validarRespuestas(plantilla, respuestas, opciones) {
  const r = respuestas;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, mensaje: 'Faltan las respuestas.' };
  /* En un link de equipo la pregunta del rol no se hace (ya se pidió antes de empezar):
     ni es obligatoria ni se acepta una respuesta para ella. */
  const base = (opciones && opciones.equipo) ? rolPorDefecto(plantilla) : plantilla;
  const preguntas = ((base && base.preguntas) || []).filter(q => !(opciones && opciones.equipo && q.rol));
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
  if (esEquipo(link)) {
    const nombreE = String((link && link.nombre) || '').split(' ')[0];
    return [
      'Hola' + (nombreE ? ' ' + nombreE : '') + ', ¿cómo andás? Te escribimos de MotorStats.',
      '',
      'Te paso el link para el cuerpo técnico: cada uno responde con su nombre, son 3 minutos y nadie ve lo que contestan los demás. '
        + 'Está abierto hasta el ' + C.fechaCorta(link && link.vence) + ':',
      url,
      '',
      'Gracias por el tiempo.',
    ].join('\n');
  }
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

/**
 * El recordatorio al contacto de un link de equipo. SIN URL, a propósito: el código
 * no se guarda (solo la huella), así que no hay link que repetir; se le pide que
 * reenvíe el que ya tiene. No escribe nada.
 */
function mensajeRecordatorio(link, respondidos) {
  const nombre = String((link && link.nombre) || '').split(' ')[0];
  return [
    'Hola' + (nombre ? ' ' + nombre : '') + ', ¿cómo andás? Te escribimos de MotorStats.',
    '',
    'Ya respondieron ' + Number(respondidos || 0) + ' de ' + Number((link && link.cupo) || 0) + ' del cuerpo técnico. '
      + 'A los que faltan, pasales el mismo link que te mandamos.',
    '',
    'Gracias por la ayuda.',
  ].join('\n');
}

/* --------------------------------------------------------------------
   EL EQUIPO · nombre, rol y reserva de lugar (punto 190)
   -------------------------------------------------------------------- */

/**
 * Valida y normaliza el nombre de quien responde por el equipo. El original va al
 * registro; el normalizado (sin tildes, minúsculas, espacios colapsados) es la
 * clave que impide que «José Pérez» y « jose  perez » cuenten como dos personas.
 */
function normalizarNombreEquipo(v) {
  if (typeof v !== 'string') return { ok: false, mensaje: 'Escribí tu nombre y apellido.' };
  const original = limpiar(v);
  if (original.length < NOMBRE_MIN || original.length > NOMBRE_MAX) {
    return { ok: false, mensaje: 'Tu nombre va de ' + NOMBRE_MIN + ' a ' + NOMBRE_MAX + ' caracteres.' };
  }
  const norm = original.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  if (norm.length < NOMBRE_MIN) return { ok: false, mensaje: 'Escribí tu nombre y apellido.' };
  return { ok: true, original: original, norm: norm };
}
function rolValido(r) { return typeof r === 'string' && ROLES_EQUIPO.indexOf(r) !== -1; }
/** El id del dispositivo es INFORMATIVO (el admin ve «mismo dispositivo»): si no
    tiene la forma esperada se descarta, no se rechaza la respuesta. */
function dispositivoValido(d) { return typeof d === 'string' && FORMA_DISPOSITIVO.test(d) ? d : ''; }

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

function claveEquipo(linkId) { return CLAVE_EQUIPO + linkId; }

/** Cuánto pasa el link de equipo: el cupo VIGENTE y los lugares ocupados. Solo HMGET (el
    campo `cupo` y `lugar:1..15`), un comando que ya tienen kv.js y kv-memoria.js; nada
    de HKEYS ni HLEN, que el KV en memoria de los tests no implementa. */
async function ocupacion(link, deps) {
  if (!link || !ID_LINK.test(String(link.id || ''))) return { cupo: 0, ocupados: 0, lugares: {} };
  const campos = ['cupo'];
  for (let i = 1; i <= CUPO_MAX; i++) campos.push('lugar:' + i);
  const r = await almacen(deps).leerCampos(claveEquipo(link.id), campos);
  const extra = Number(r.cupo);
  const cupo = (Number.isInteger(extra) && extra > link.cupo && extra <= CUPO_MAX) ? extra : link.cupo;
  let ocupados = 0;
  for (let i = 1; i <= cupo; i++) if (r['lugar:' + i]) ocupados++;
  return { cupo: cupo, ocupados: ocupados, lugares: r };
}
/** El hash de respuestas de un link de equipo, parseado (solo el panel de admin). */
async function leerEquipo(linkId, deps) {
  if (!ID_LINK.test(String(linkId || ''))) return {};
  return almacen(deps).leerHash(claveEquipo(linkId));
}
/** Sube el cupo en el hash del equipo (el link NO se reescribe). */
async function guardarCupo(linkId, cupo, deps) {
  await almacen(deps).escribirCampos(claveEquipo(linkId), { cupo: cupo });
}

/* Una reserva de nombre que quedó en «reservando» más de esto (la función murió entre el
   HSETNX y el HDEL) se puede volver a tomar. */
const RESERVA_VENCE_MS = 2 * 60 * 1000;

/**
 * Reserva un lugar para una persona del equipo, SOLO con HSETNX:
 *   1. el nombre (`nombre:<norm>`): si ya estaba, es el mismo nombre → 'NOMBRE'
 *      (salvo una reserva «reservando» de más de 2 minutos, que se retoma);
 *   2. el primer `lugar:<n>` (1..cupo) que dé 1 → ese es el lugar;
 *   3. si no hay ninguno, se suelta el nombre → 'COMPLETA'.
 * Cada campo lo gana un solo POST, así que con N a la vez y cupo C quedan a lo sumo C.
 * El registro lleva un NONCE: si la respuesta de red se pierde DESPUÉS de que el lugar
 * se escribió, el catch lo busca por nonce y lo suelta, así el reintento no deja a la
 * misma persona en dos lugares.
 */
async function reservarLugar(link, cupo, norm, registro, deps) {
  const a = almacen(deps);
  const clave = claveEquipo(link.id), campoNombre = 'nombre:' + norm;
  /* El nonce va también en la marca del nombre: es lo que permite, en el catch, soltar SOLO
     el nombre que es nuestro y no uno que otro POST retomó mientras tanto. */
  const nonce = require('crypto').randomBytes(12).toString('hex');
  const marca = () => JSON.stringify({ reservando: Date.now(), nonce: nonce });
  let n = await a.comando(['HSETNX', clave, campoNombre, marca()], deps);
  if (Number(n) !== 1) {
    const actual = (await a.leerCampos(clave, [campoNombre]))[campoNombre];
    const vieja = actual && typeof actual === 'object' && Number(actual.reservando) > 0 && Date.now() - Number(actual.reservando) > RESERVA_VENCE_MS;
    if (!vieja) return { ok: false, motivo: 'NOMBRE' };
    /* Retoma con CANDADO: sin él, dos POST que leen la misma reserva vieja hacen los dos
       HDEL + HSETNX y ganan ambos (dos lugares para el mismo nombre). El candado es un campo
       derivado del VALOR viejo (su marca de tiempo): HSETNX lo gana uno solo, y como cada
       reserva nueva tiene otra marca, el candado de una reserva ya retomada no se reutiliza.
       No se borra a propósito: borrarlo dejaría que un lector atrasado lo vuelva a ganar y
       pise la reserva nueva. Es un campo `retoma:*` que ninguna vista lee (ocupacion lee
       campos explícitos; lugaresDe solo toma `lugar:`). */
    const candado = 'retoma:' + norm + ':' + Number(actual.reservando);
    const g = await a.comando(['HSETNX', clave, candado, '1'], deps);
    if (Number(g) !== 1) return { ok: false, motivo: 'NOMBRE' };
    await a.comando(['HDEL', clave, campoNombre], deps);
    n = await a.comando(['HSETNX', clave, campoNombre, marca()], deps);
    if (Number(n) !== 1) return { ok: false, motivo: 'NOMBRE' };
  }
  const mio = Object.assign({}, registro, { nonce: nonce });
  let lugar = 0;
  try {
    for (let i = 1; i <= cupo; i++) {
      const g = await a.comando(['HSETNX', clave, 'lugar:' + i, JSON.stringify(mio)], deps);
      if (Number(g) === 1) { lugar = i; break; }
    }
    if (lugar) await a.escribirCampos(clave, { [campoNombre]: lugar });
  } catch (e) {
    /* Un fallo de red puede haber dejado el lugar escrito sin que nos enteráramos: se
       busca el que tiene NUESTRO nonce y se suelta, y también el nombre. */
    try {
      const campos = [];
      for (let i = 1; i <= cupo; i++) campos.push('lugar:' + i);
      const hay = await a.leerCampos(clave, campos);
      for (const k of Object.keys(hay)) {
        if (hay[k] && hay[k].nonce === nonce) await a.comando(['HDEL', clave, k], deps);
      }
    } catch (e2) { /* best-effort */ }
    /* El nombre se suelta solo si sigue siendo NUESTRO (marca con nuestro nonce, o el número
       de nuestro lugar si el HSET llegó a escribirse). Queda una ventana mínima entre la
       lectura y el HDEL: sin Lua en el KV no hay compare-and-delete atómico. */
    try {
      const v = (await a.leerCampos(clave, [campoNombre]))[campoNombre];
      const mioNombre = v && ((typeof v === 'object' && v.nonce === nonce) || (lugar && v === lugar));
      if (mioNombre) await a.comando(['HDEL', clave, campoNombre], deps);
    } catch (e2) { /* best-effort */ }
    throw e;
  }
  if (lugar) return { ok: true, lugar: lugar };
  try { await a.comando(['HDEL', clave, campoNombre], deps); } catch (e) { /* best-effort: queda reservando, y el nombre no entró */ }
  return { ok: false, motivo: 'COMPLETA' };
}

module.exports = {
  CLAVE_EQUIPO, CUPO_MAX, ROLES_EQUIPO, NOMBRE_MIN, NOMBRE_MAX, esEquipo, normalizarCupo, lugaresDe,
  mensajeRecordatorio, normalizarNombreEquipo, rolValido, dispositivoValido, claveEquipo, ocupacion, leerEquipo, guardarCupo, reservarLugar, rolPorDefecto, RESERVA_VENCE_MS,
  CLAVE_PLANTILLAS, CLAVE_LINKS, CLAVE_RESPUESTAS, CLAVE_APERTURAS, CLAVE_HUELLAS, TIPOS, MAX_PREGUNTAS, MAX_TEXTO, MAX_OPCIONES, MAX_ABIERTA,
  MAX_PLANTILLAS, DIAS_MIN, DIAS_MAX, DIAS_DEFECTO, ESTADOS, BASE_ENCUESTA,
  validarPlantilla, plantillasDeArranque, listarPlantillas, guardarPlantilla, asegurarPlantillas,
  normalizarDias, armarLink, estadoEfectivo, paraPuerta, paraAdmin, validarRespuestas,
  urlDelLink, mensajeInvitacion, urlWhatsapp: C.urlWhatsapp, huella: C.huella, nuevoCodigo: C.nuevoCodigo,
  leerLink, listarLinks, guardarLink, quitarHuella, marcarApertura, quitarApertura, porCodigo, leerRespuesta, listarRespuestas, guardarRespuestaUnica,
};
