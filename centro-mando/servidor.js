/* =====================================================================
   centro-mando/servidor.js · el Centro de Mando Editorial, LOCAL

     node centro-mando/servidor.js        →  http://127.0.0.1:8770

   Corre en la máquina de quien administra y en ningún otro lado: lee los
   libros con la credencial local (`server/.env`), igual que
   `generar-contenido.js`, y escucha SOLO en 127.0.0.1. No hay login
   porque no hay red: quien llega a este puerto ya está sentado en la
   máquina que tiene la credencial.

   No calcula nada: le pide los números a `generar-contenido.js` —por el
   mismo camino que verifica el anonimato— y las propuestas a `motor.js`.
   Lo que se exporta, la cola de Canva y el aprendizaje van a
   `contenido/`, que está en .gitignore.

   LO QUE ESTE SERVIDOR NO HACE: hablar con Canva. No tiene credencial de
   Canva ni dónde publicar el HTML para que Canva lo lea; deja cada pieza
   aprobada en una COLA (`cola-canva.json`) que se importa desde una
   sesión con el conector.
   ===================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const express = require('../server/node_modules/express');
/* La clave de Claude vive en centro-mando/.env; se carga ANTES de pedir el
   módulo de agentes, que lee el entorno. No pisa lo que ya esté definido. */
require('../server/lib/env.js').cargar(path.join(__dirname, '.env'));
require('../server/lib/env.js').cargar();
const GC = require('../generar-contenido.js');
const M = require('./motor.js');
const E = require('./explorador.js');
const LIBRE = require('./libre.js');
const LLM = require('./llm.js');
const SEG = require('./seguridad.js');

const RAIZ = path.join(__dirname, '..');
/* Lo que el Centro de Mando LEE del repo (torneos, escudos). Va con otro
   nombre a propósito: todo lo que se escribe sale de RAIZ y va a contenido/. */
const REPO = RAIZ;
/* Dónde se escribe. La variable existe para los tests, que no pueden
   tocar la bandeja ni el historial de verdad. */
const DATOS = process.env.CENTRO_MANDO_DATOS || path.join(RAIZ, 'contenido');
const SALIDA = path.join(DATOS, 'centro-mando');
const COLA = path.join(SALIDA, 'cola-canva.json');
const BANDEJA = path.join(SALIDA, 'bandeja.json');
const APRENDIZAJE = path.join(DATOS, 'aprendizaje.json');
const QUINCENA_MS = 14 * 24 * 60 * 60 * 1000;
const PUERTO = Number(process.env.CENTRO_MANDO_PUERTO) || Number(process.env.PORT) || 8770;
const TTL_INDICE = 10 * 60 * 1000;

/* El libro tarda segundos en bajar: se guarda diez minutos por zona. */
const indices = new Map();
async function indiceDe(p, refrescar) {
  const k = p.ligaId + '/' + p.zonaId;
  const c = indices.get(k);
  /* Releer el libro tarda segundos y cuota: una lectura de hace menos de 30 s se da por fresca. */
  if (c && Date.now() - c.t < (refrescar ? 30000 : TTL_INDICE)) return c;
  const idx = await GC.leerIndice(p.zona);
  await recordDeTabla(p, idx);
  const nuevo = { idx, t: Date.now() };
  indices.set(k, nuevo);
  return nuevo;
}

/**
 * EL RÉCORD OFICIAL · el % de victorias sale de la tabla de posiciones:
 * a los partidos del libro se les suman los que el club cargó a mano sin
 * estadísticas (punto 44), que viven en el catálogo. En la zona de un
 * torneo son la unión de lo que cargaron sus clientes (punto 102). Si el
 * catálogo no se puede leer, queda el récord del libro: es una mejora, no
 * una dependencia.
 */
async function recordDeTabla(p, idx) {
  try {
    const CAT = require('../server/lib/catalogo.js'), MUT = require('../server/lib/catalogo-mutar.js');
    const c = await CAT.cargar();
    E.conRecordDeTabla(idx, MUT.manualesDeZona(c.catalogo, p.zona.club, p.zona.categoria).mapa);
  } catch (e) { /* sin catálogo: el récord del libro */ }
  return idx;
}

function leerLista(archivo, clave) {
  try { const d = JSON.parse(fs.readFileSync(archivo, 'utf8')); return Array.isArray(d[clave]) ? d[clave] : []; }
  catch (e) { if (e.code === 'ENOENT') return []; throw new Error(path.basename(archivo) + ' no se puede leer: ' + e.message); }
}
function escribirLista(archivo, clave, lista) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, JSON.stringify({ [clave]: lista }, null, 2));
}
const leerAprendizaje = () => leerLista(APRENDIZAJE, 'registros');

/* Las Stories tienen su plantilla diseñada en `contenido/placas/`, que
   está fuera del repo: si no está en esta máquina, se cae a la genérica. */
function plantillaStories() {
  try { const g = require(path.join(RAIZ, 'contenido', 'placas', 'generar-stories.js')); return typeof g.html === 'function' ? g.html : null; }
  catch (e) { return null; }
}

/** El HTML de las placas de una propuesta: el mismo para el visor y para exportar. */
function placas(p, gancho, contexto) {
  if (!p || !p.id || !p.ok) throw new Error('No hay una propuesta con datos.');
  const texto = gancho && typeof gancho === 'object' ? gancho.texto : gancho;
  const ctx = String(contexto || '').trim().slice(0, 600);
  if (p.id === 'STORIES' && p.datos && p.datos.meta && !p.datos.anonimo) {
    const html = plantillaStories();
    if (html) return { html: html({ meta: p.datos.meta, placas: p.datos.placas, formato: p.datos.formato }), plantilla: 'stories' };
  }
  return { html: M.placasHtml(p, texto, ctx), plantilla: 'generica' };
}

/** Lo que el pedido de la página se traduce a argumentos del generador. */
async function generar(b) {
  const x = b || {};
  const auto = x.formato === M.AUTO;
  const f = Object.prototype.hasOwnProperty.call(M.FORMATOS, x.formato) ? M.FORMATOS[x.formato] : null;
  if (!f && !auto) throw new Error('Elegí un formato.');
  const args = { liga: x.liga, zona: x.zona };
  /* El Nivel 1 de APdeB sale con nombres salvo que se pida anónimo; el
     Nivel 2 al revés. En «destacadas» cada nivel va con su regla por
     defecto. Fuera de APdeB, `resolverPedido` rechaza los nombres. */
  if (!auto && x.conNombres) args['con-nombres'] = true;
  else if (!auto && f.nivel === 1) args.anonimo = true;
  const p = GC.resolverPedido(args);
  const meta0 = { torneo: p.liga.torneo, zona: p.zona.label, liga: p.ligaId, zonaId: p.zonaId };
  const motivo = auto ? null : M.motivoSinFormato(x.formato, p.liga, p.zona);
  if (motivo) return { meta: meta0, propuestas: [], avisos: [motivo] };

  const { idx, t } = await indiceDe(p, !!x.refrescar);
  const salida = {}, avisos = [];
  if (auto || f.nivel === 2) {
    const piezas = auto ? Object.keys(M.PIEZAS) : M.piezasPara(x.formato, x.eje || null);
    if (!piezas.length) return { meta: meta0, propuestas: [], avisos: ['Ninguna pieza de ese formato mide ese eje.'] };
    const a2 = { liga: x.liga, zona: x.zona, piezas: piezas.join(',') };
    if (!auto && x.conNombres) a2['con-nombres'] = true;
    salida.nivel2 = GC.armarNivel2(a2, p, idx);
  }
  if (auto || f.nivel === 1) {
    ['desde', 'hasta'].forEach((k) => { if (/^\d{4}-\d{2}-\d{2}$/.test(String(x[k] || ''))) args[k] = x[k]; });
    if (Number(x.fechaN) > 0) args['fecha-n'] = String(Number(x.fechaN));
    const pq = GC.armarNivel1(args, p, idx);
    if (pq.ok) { salida.nivel1 = pq; if (x.formato !== 'stories') pq.avisos.forEach((a) => avisos.push(a)); }
    else if (!auto) return { meta: meta0, propuestas: [], avisos: pq.avisos };
    else avisos.push('Nivel 1: ' + pq.avisos.join(' '));
  }
  const pond = M.ponderaciones(leerAprendizaje());
  const anonimo = auto ? null : (f.nivel === 2 ? !(p.liga.nombres && x.conNombres) : !p.conNombres);
  return {
    meta: Object.assign(meta0, { tramo: idx.liga.torneo + '|' + idx.fase, anonimo, leido: new Date(t).toISOString() }),
    propuestas: M.propuestas(salida, { formato: x.formato, eje: auto ? null : (x.eje || null), stories: !!p.liga.nombres }, pond),
    avisos,
  };
}

/* --------------------------------------------------------------------
   EL EXPLORADOR
   -------------------------------------------------------------------- */
async function zonasDe(p, refrescar) {
  const ids = Object.keys(p.liga.zonas);
  const out = [];
  for (const z of ids) {
    const pz = GC.resolverPedido({ liga: p.ligaId, zona: z });
    try { out.push({ id: z, label: pz.zona.label || 'Única', idx: (await indiceDe(pz, refrescar)).idx }); }
    catch (e) { out.push({ id: z, label: pz.zona.label || z, error: e.message }); }
  }
  return out;
}

async function explorar(b) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  if (x.nivel === 'zonas') {
    const zs = await zonasDe(p, !!x.refrescar), buenas = zs.filter((z) => z.idx);
    if (buenas.length < 2) throw new Error('Para comparar zonas hacen falta al menos dos con libro: ' + p.liga.torneo + ' tiene ' + buenas.length + '.');
    const r = E.zonas(buenas, x);
    r.avisos = zs.filter((z) => z.error).map((z) => z.label + ': no se pudo leer (' + z.error + ').');
    return r;
  }
  const { idx } = await indiceDe(p, !!x.refrescar);
  return E.explorar(idx, x.nivel, x);
}

async function anomalias(b) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const { idx } = await indiceDe(p, !!x.refrescar);
  const v = GC.ventana(idx, {});
  const r = E.anomalias(idx, v ? GC.filasDeVentana(idx, v) : []);
  r.ventana = v ? { desde: v.desde, hasta: v.hasta } : null;
  r.zonas = [];
  if (Object.keys(p.liga.zonas).length > 1) {
    try { r.zonas = E.diferenciasEntreZonas((await zonasDe(p, false)).filter((z) => z.idx)); }
    catch (e) { r.avisoZonas = e.message; }
  }
  return r;
}

/**
 * La PREGUNTA TÁCTICA. Claude la traduce a un pedido del Explorador y el
 * Explorador local lo corre: el modelo no ve el libro ni devuelve datos.
 * Una condición que el modelo pidió y el catálogo no reconoce NO se
 * descarta en silencio —cambiaría la pregunta—: se rechaza la traducción.
 */
async function preguntar(b, deps) {
  const x = b || {};
  if (!deps && !LLM.disponible()) throw new Error('La IA está apagada. ' + LLM.motivoApagada());
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const r = await LLM.interpretar(x.pregunta, E.opciones(), deps);
  const c = r.consulta;
  if (!c.sePuede) return { sePuede: false, motivo: c.motivo || 'La pregunta pide algo que no está en los libros.', lectura: c.lectura, modelo: r.modelo };
  const crudo = { nivel: c.nivel, metricas: c.metricas, orden: c.orden, sentido: c.sentido === 'mejor' ? undefined : c.sentido, top: c.top, soloCalificados: c.soloCalificados,
    condiciones: c.nivel === 'zonas' ? [] : c.condiciones };
  const validado = E.pedido(c.nivel, crudo);
  const perdidas = crudo.condiciones.length - validado.condiciones.length;
  if (perdidas || validado.orden !== c.orden) {
    throw new Error('No pude traducir la pregunta con las métricas del libro (' + (perdidas ? perdidas + ' condición(es) usan una métrica que no existe en ese nivel' : 'la métrica de orden «' + c.orden + '» no existe en ese nivel') + '). Armala con los controles de abajo.');
  }
  if (c.nivel === 'zonas' && Object.keys(p.liga.zonas).length < 2) throw new Error('La pregunta compara zonas y ' + p.liga.torneo + ' tiene una sola.');
  const consulta = Object.assign({}, crudo, { metricas: validado.columnas, orden: validado.orden, liga: x.liga, zona: x.zona });
  return { sePuede: true, lectura: c.lectura, consulta, resultado: await explorar(consulta), modelo: r.modelo, uso: r.uso };
}

/* --------------------------------------------------------------------
   LA BANDEJA
   Una por liga y zona, en disco: lo que se propuso esta quincena y qué
   se hizo con cada pieza. Se arma al pedirla; nadie la arma de fondo.
   -------------------------------------------------------------------- */
function leerBandejas() {
  try { const d = JSON.parse(fs.readFileSync(BANDEJA, 'utf8')); return d && typeof d.bandejas === 'object' ? d.bandejas : {}; }
  catch (e) { if (e.code === 'ENOENT') return {}; throw new Error('bandeja.json no se puede leer: ' + e.message); }
}
function guardarBandeja(clave, b) {
  const todas = leerBandejas();
  todas[clave] = b;
  fs.mkdirSync(path.dirname(BANDEJA), { recursive: true });
  fs.writeFileSync(BANDEJA, JSON.stringify({ bandejas: todas }, null, 2));
  return b;
}
const claveBandeja = (p) => p.ligaId + '-' + p.zonaId;

async function bandeja(b) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const clave = claveBandeja(p);
  const previa = leerBandejas()[clave];
  const vencida = !previa || Date.now() - Date.parse(previa.generada) > QUINCENA_MS;
  if (previa && !x.rearmar && !vencida) return previa;
  const r = await generar({ liga: x.liga, zona: x.zona, formato: M.AUTO, refrescar: !!x.rearmar });
  const armada = M.armarBandeja(r.propuestas, Date.now().toString(36));
  /* Rearmar no se lleva puesto lo que se mandó desde el laboratorio y
     sigue pendiente: eso lo eligió alguien a mano. */
  const delLab = previa ? previa.items.filter((i) => i.estado === 'pendiente' && /^LAB-/.test(i.propuesta.id)) : [];
  return guardarBandeja(clave, Object.assign(armada, { items: delLab.concat(armada.items), clave, generada: new Date().toISOString(), meta: r.meta, avisos: r.avisos }));
}

async function accionDeBandeja(b) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const clave = claveBandeja(p);
  let actual = leerBandejas()[clave];
  if (!actual) throw new Error('No hay bandeja armada para esa zona.');
  let extra = {};
  if (x.accion === 'enfoque') actual = M.cambiarEnfoque(actual, x.uid);
  else if (x.accion === 'tono') actual = M.cambiarTono(actual, x.uid);
  else if (x.accion === 'descartar') actual = M.marcar(actual, x.uid, 'descartada');
  else if (x.accion === 'aprobar') {
    const item = actual.items.find((i) => i.uid === x.uid);
    if (!item) throw new Error('Esa propuesta ya no está en la bandeja.');
    const aviso = await verificarAprobacion({ propuesta: item.propuesta, gancho: x.gancho, liga: clave, meta: actual.meta });
    /* La bandeja se relee: la verificación esperó al libro. */
    actual = leerBandejas()[clave];
    extra = aprobar({ propuesta: item.propuesta, gancho: x.gancho, contexto: x.contexto, liga: clave, meta: actual.meta });
    if (aviso) extra.aviso = aviso;
    actual = M.marcar(actual, x.uid, 'aprobada');
  } else throw new Error('Esa acción no existe.');
  return Object.assign({ bandeja: guardarBandeja(clave, actual) }, extra);
}

/**
 * La IA REDACTA un ítem en su tono vigente. La guarda numérica ya corrió
 * adentro de `LLM.redactar`; acá se suma la del anonimato: si la pieza era
 * anónima, la redacción tiene que seguir siéndolo o se tira ENTERA.
 * La bandeja se relee DESPUÉS de esperar al modelo: varias redacciones
 * corren a la vez y cada una escribiría sobre una foto vieja.
 */
async function redactarItem(b, deps) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const clave = claveBandeja(p);
  const antes = (leerBandejas()[clave] || { items: [] }).items.find((i) => i.uid === x.uid);
  if (!antes) throw new Error('Esa propuesta ya no está en la bandeja.');
  const base = antes.base || antes.propuesta, tono = antes.propuesta.tono;
  let red;
  if (x.redaccion) {
    /* Una redacción que llega HECHA (la escribió una sesión de Claude Code
       con /agencia): pasa por la MISMA guarda numérica que la del servidor. */
    if (x.tono && x.tono !== tono) throw new Error('La pieza está en tono ' + tono + ': la redacción dice ' + x.tono + '.');
    red = Object.assign(LLM.filtrar(x.redaccion, LLM.piezaDe(base)), { modelo: 'sesión de Claude Code', motor: 'sesion' });
  } else {
    if (!deps && !LLM.disponible()) throw new Error('La IA está apagada. ' + LLM.motivoApagada());
    if ((antes.redacciones || {})[tono] && !x.rehacer) return { bandeja: leerBandejas()[clave], item: antes };
    red = await LLM.redactar(base, tono, deps);
  }
  const nombres = GC.nombresDelLibro((await indiceDe(p, false)).idx);
  const nombra = (v) => { try { GC.verificarAnonimo(v, nombres); return false; } catch (e) { return true; } };
  if (!nombra({ t: base.titulo, d: base.dato, g: base.guion, x: base.datos }) && nombra({ t: red.titulo, g: red.ganchos, l: red.guion, p: red.placas, c: red.copy })) {
    throw new Error('La redacción nombró a alguien del libro en una pieza anónima: se descartó entera.');
  }
  const actual = leerBandejas()[clave];
  const nueva = guardarBandeja(clave, M.guardarRedaccion(actual, x.uid, tono, { titulo: red.titulo, ganchos: red.ganchos, guion: red.guion, placas: red.placas, copy: red.copy, capas: red.capas, descartado: red.descartado, modelo: red.modelo }));
  return { bandeja: nueva, item: nueva.items.find((i) => i.uid === x.uid), descartado: red.descartado, uso: red.uso };
}

/**
 * Una tabla del Explorador → propuesta ANÓNIMA y verificada. El mismo
 * camino que el Nivel 2: anónima SIEMPRE, y verificada contra los nombres
 * de todos los libros que se leyeron. Lanza si el ángulo nombra a alguien.
 */
async function propuestaAnonima(p, nivel, res, angulo, sello) {
  const cruda = E.aPropuesta(res, angulo, sello);
  if (!cruda.ok) throw new Error(cruda.avisos[0]);
  const anon = GC.anonimizar(cruda);
  const nombres = { jugadores: [], equipos: [] };
  const zs = nivel === 'zonas' ? (await zonasDe(p, false)).filter((z) => z.idx) : [{ idx: (await indiceDe(p, false)).idx }];
  zs.forEach((z) => { const n = GC.nombresDelLibro(z.idx); nombres.jugadores = nombres.jugadores.concat(n.jugadores); nombres.equipos = nombres.equipos.concat(n.equipos); });
  GC.verificarAnonimo(anon, nombres);
  delete anon.anonimo;
  anon.ganchos = M.ganchos(anon.titulo, anon.dato, anon.guion);
  return anon;
}
function aLaBandeja(p, anon, sello) {
  const clave = claveBandeja(p);
  return guardarBandeja(clave, Object.assign({ clave, generada: new Date().toISOString(), meta: { torneo: p.liga.torneo, zona: p.zona.label, liga: p.ligaId, zonaId: p.zonaId } }, M.sumarABandeja(leerBandejas()[clave], anon, sello)));
}

/** Un hallazgo del Explorador → propuesta ANÓNIMA y verificada → bandeja. */
async function delLaboratorio(b) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const res = await explorar(x);
  const sello = Date.now().toString(36);
  const anon = await propuestaAnonima(p, x.nivel, res, x.angulo, sello);
  return { bandeja: aLaBandeja(p, anon, sello), id: anon.id };
}

/**
 * «A MEDIDA», TEXTO LIBRE. El intérprete LOCAL lee lo que se escribió
 * contra el catálogo del libro de esa zona —sin modelo—, el Explorador
 * corre el pedido y sale una propuesta anónima. La respuesta trae qué se
 * entendió, qué se aproximó y qué no existe: nada se aproxima en silencio.
 * Con `aBandeja`, la propuesta queda arriba de la bandeja (que es donde
 * se redacta con IA).
 */
async function libre(b) {
  const x = b || {};
  const p = GC.resolverPedido({ liga: x.liga, zona: x.zona });
  const { idx } = await indiceDe(p, !!x.refrescar);
  const multi = Object.keys(p.liga.zonas).length > 1;
  const libro = p.liga.torneo + (p.zona.label ? ' · ' + p.zona.label : '');
  const lec = LIBRE.interpretarLibre(x.texto, E.catalogo(idx), { nivel: E.NIVELES[x.nivel] ? x.nivel : null, zonas: multi, libro });
  if (!lec.ok) return { ok: false, lectura: lec };
  const consulta = Object.assign({}, lec.consulta, { liga: x.liga, zona: x.zona });
  /* Lo que se elige a mano en la pantalla le gana a lo que leyó el texto. */
  if (x.escala === 'total' || x.escala === 'promedio') consulta.escala = x.escala;
  if (x.activos != null && x.activos !== '') consulta.activos = Number(x.activos) > 0 ? Number(x.activos) : 0;
  /* El grupo del cruce: el que se elige a mano le gana al que leyó el texto. */
  if (x.grupo && Object.prototype.hasOwnProperty.call(E.GRUPOS_CRUCE, x.grupo)) consulta.grupo = x.grupo;
  if (Number(x.top) > 0) consulta.top = Number(x.top);
  const resultado = await explorar(consulta);
  /* EL DIAGNÓSTICO DE CALIDAD se cierra acá: a lo que midió el Explorador
     se le suman los filtros que el texto pedía y el libro no puede cumplir. */
  const omitidos = (lec.omitidos || []).map((o) => o.texto);
  if (resultado.calidad) { resultado.calidad.filtros.omitidos = omitidos; E.certificar(resultado.calidad); }
  const sello = Date.now().toString(36);
  /* El título es lo que se escribió si entra entero; si no, su primera
     oración; y si tampoco, el que arma el generador. Nunca un texto cortado. */
  /* Con un filtro desactivado, el texto NO puede ser el título: prometería
     («los U23 que más anotan») lo que la tabla no cumple. */
  const titulo = omitidos.length ? '' : E.tituloDe(x.angulo || x.texto, 90);
  let propuesta = null;
  const avisos = [];
  /* SIN CERTIFICAR NO HAY PIEZA: si el texto pedía un filtro que el libro no
     trae, la tabla se muestra con su aviso y la propuesta no se arma hasta
     que quien opera acepte seguir sin ese filtro. */
  if (omitidos.length && !x.aceptarOmitidos) {
    return { ok: true, lectura: lec, consulta, resultado, propuesta: null, pideAceptar: true,
      avisos: ['No armé la propuesta: el texto pedía ' + (lec.omitidos.length === 1 ? 'un filtro' : lec.omitidos.length + ' filtros') + ' que este libro no puede cumplir (' + lec.omitidos.map((o) => o.variable).join(', ') + '). La tabla de abajo es SIN ese filtro. Si igual te sirve, tildá «Seguir sin los filtros desactivados» y volvé a buscar.'] };
  }
  const limites = (lec.avisos || []).filter((a) => /sin piso de intentos/.test(a));
  try { propuesta = await propuestaAnonima(p, consulta.nivel, resultado, titulo, sello); }
  catch (e) {
    /* El texto nombró a alguien del libro: la propuesta sale igual, con el
       título que arma el generador, y se dice por qué. */
    if (!/todavía nombra a/.test(e.message)) avisos.push(e.message);
    else {
      try { propuesta = await propuestaAnonima(p, consulta.nivel, resultado, '', sello); avisos.push('El texto nombra a alguien del libro y las propuestas del laboratorio salen anónimas: el título se armó sin él.'); }
      catch (e2) { avisos.push(e2.message); }
    }
  }
  /* Los límites de la lectura viajan CON la pieza: los ve quien aprueba y los lee la IA. */
  if (propuesta && (limites.length || omitidos.length)) propuesta.avisos = (propuesta.avisos || []).concat(limites, omitidos);
  const out = { ok: true, lectura: lec, consulta, resultado, propuesta, avisos };
  if (x.aBandeja) {
    if (!propuesta) throw new Error(avisos[0] || 'No hay una propuesta que mandar.');
    aLaBandeja(p, propuesta, sello);
    out.enBandeja = propuesta.id;
  }
  return out;
}

/** La liga de «apb-a» (o de la clave de una bandeja): la configuración es la que manda, no lo que diga el pedido. */
function ligaDe(v) {
  const s = String(v || '').toLowerCase();
  const id = Object.keys(GC.LIGAS).filter((k) => s === k || s.startsWith(k + '-')).sort((a, b) => b.length - a.length)[0];
  return id ? { id, liga: GC.LIGAS[id], zonaId: s.slice(id.length + 1) } : null;
}

/* La liga de la PIEZA (la de su `meta`), no la que quedó elegida en el selector. Si las dos vienen y no coinciden, se rechaza. */
function ligaDePieza(x) {
  const elegida = ligaDe(x.liga), meta = x.meta || {};
  if (!meta.liga) return elegida;
  const id = String(meta.liga).toLowerCase(), zonaId = meta.zonaId ? String(meta.zonaId).toLowerCase() : '';
  if (!Object.prototype.hasOwnProperty.call(GC.LIGAS, id) || (x.liga && (!elegida || elegida.id !== id || (zonaId && elegida.zonaId && elegida.zonaId !== zonaId)))) {
    throw new Error('La pieza es de ' + id + (zonaId ? '-' + zonaId : '') + ' y el pedido dice ' + x.liga + ': volvé a generarla.');
  }
  return { id, liga: GC.LIGAS[id], zonaId: zonaId || (elegida ? elegida.zonaId : '') };
}

/**
 * LA PIEZA LLEGA ENTERA DEL NAVEGADOR y va a una cola que publica: en una liga sin nombres se vuelve a verificar acá, contra los
 * nombres de todas sus zonas con libro. Lanza si nombra a alguien. Si el libro no se puede leer, NO frena: devuelve el aviso.
 * `contexto` no se mira: lo escribe el dueño a mano, y los nombres descriptivos están permitidos por decisión suya (2026-11-28).
 */
async function verificarAprobacion(b, deps) {
  const x = b || {}, l = ligaDePieza(x);
  if (!l) throw new Error('No reconozco la liga de la pieza.');
  if (l.liga.nombres) return null;
  const nombres = { jugadores: [], equipos: [] };
  let leidas = 0, sinLeer = null;
  for (const z of Object.keys(l.liga.zonas)) {
    let idx;
    try { idx = deps && deps.indice ? await deps.indice(l.id, z) : (await indiceDe(GC.resolverPedido({ liga: l.id, zona: z }), false)).idx; }
    catch (e) { if (z === l.zonaId) sinLeer = e.message; continue; }
    const n = GC.nombresDelLibro(idx);
    nombres.jugadores = nombres.jugadores.concat(n.jugadores); nombres.equipos = nombres.equipos.concat(n.equipos);
    leidas++;
  }
  const p = x.propuesta || {};
  GC.verificarAnonimo({ p, g: x.gancho }, nombres);
  /* `guion` se saltea porque es plantilla fija; el que redactó la IA no lo es. */
  if (p.redaccion === 'ia') GC.verificarAnonimo({ l: p.guion }, nombres);
  return sinLeer || !leidas ? 'No pude leer el libro para verificar el anonimato' + (sinLeer ? ' (' + sinLeer + ')' : '') + ': revisá la pieza antes de publicarla.' : null;
}

/**
 * APROBAR una pieza: escribe sus tres archivos, la deja en la cola de
 * Canva y la anota en el historial de aprendizaje, sin métricas.
 */
function aprobar(b) {
  const x = b || {}, p = x.propuesta;
  const pl = placas(p, x.gancho, x.contexto);
  const ahora = new Date();
  const liga = String(x.liga || 'liga').replace(/[^a-z0-9-]/gi, '');
  const base = [M.diaLocal(ahora), liga, String(p.id).replace(/[^A-Z0-9-]/gi, '')].join('_');
  fs.mkdirSync(SALIDA, { recursive: true });
  const escribir = (ext, v) => { const f = path.join(SALIDA, base + ext); fs.writeFileSync(f, v); return path.relative(RAIZ, f).replace(/\\/g, '/'); };
  const contexto = String(x.contexto || '').trim().slice(0, 600);
  const g = x.gancho && typeof x.gancho === 'object' ? x.gancho : { texto: x.gancho || null, estilo: null };
  const archivos = [
    escribir('.json', JSON.stringify({ meta: x.meta || null, gancho: g.texto, contexto: contexto || null, placas: M.placasDe(p, g.texto), copy: p.copy || M.copyPlantilla(p, g.texto), promptCopy: M.promptDeCopy(p, g.texto), propuesta: p }, null, 2)),
    escribir('.md', M.resumenMd(p, g.texto, contexto)),
    escribir('.html', pl.html),
  ];
  const reg = M.registroDeAprobacion(p, g, liga, ahora);
  /* Volver a aprobar la misma pieza el mismo día PISA sus archivos, así
     que también reemplaza su lugar en la cola y en el historial. */
  const mismo = (r) => r.pieza === reg.pieza && r.liga === reg.liga && r.fecha === reg.fecha;
  const registros = leerAprendizaje();
  const previo = registros.find((r) => mismo(r) && r.estado === 'aprobada');
  if (previo) Object.assign(previo, reg, { id: previo.id }); else registros.push(reg);
  escribirLista(APRENDIZAJE, 'registros', registros);
  const cola = leerLista(COLA, 'pendientes').filter((c) => !(c.pieza === reg.pieza && c.liga === liga && c.fecha === reg.fecha && c.estado === 'pendiente'));
  cola.push({ id: (previo || reg).id, estado: 'pendiente', fecha: reg.fecha, pieza: reg.pieza, liga, titulo: p.id + ' · ' + p.titulo, html: archivos[2], plantilla: pl.plantilla, conNombres: !!(ligaDePieza(x) || { liga: {} }).liga.nombres && (p.id === 'STORIES' || !!(x.meta && x.meta.anonimo === false)) });
  escribirLista(COLA, 'pendientes', cola);
  return { archivos, plantilla: pl.plantilla, registro: previo || reg, enCola: cola.filter((c) => c.estado === 'pendiente').length };
}

/**
 * LOS CONECTORES LOCALES · de qué vive el Centro de Mando, y si está.
 * No lee un solo libro: comprueba que cada pieza del proyecto de la que
 * depende exista y se pueda leer AHORA. Es el diagnóstico de treinta
 * segundos antes de culpar a los datos.
 */
async function conectores(deps) {
  const out = [];
  const poner = (nombre, ok, detalle) => out.push({ nombre, ok, detalle });
  const leerJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  let cat = null;
  try {
    /* `deps.catalogo` es para los tests, que no salen a la red. */
    const c = deps && deps.catalogo ? deps.catalogo : await require('../server/lib/catalogo.js').cargar();
    cat = c.catalogo;
    poner('Catálogo de clubes y torneos', c.origen === 'kv', (c.origen === 'kv' ? 'Leído de Upstash' : 'RESPALDO (' + c.origen + '): Upstash no contestó, así que no hay planes ni partidos cargados a mano') + ' · ' + Object.keys(cat).length + ' entradas.' + (c.aviso ? ' ' + c.aviso : ''));
  } catch (e) { poner('Catálogo de clubes y torneos', false, e.message); }
  Object.keys(GC.LIGAS).forEach((l) => {
    const liga = GC.LIGAS[l];
    Object.keys(liga.zonas).forEach((z) => {
      const zona = liga.zonas[z], quien = liga.torneo + (zona.label ? ' · ' + zona.label : '');
      const k = cat && cat[zona.club] && cat[zona.club].categorias && cat[zona.club].categorias[zona.categoria];
      poner('Libro · ' + quien, !!(k && k.sheetId), !cat ? 'Sin catálogo no se puede saber.' : !k ? 'El catálogo no tiene ' + zona.club + '/' + zona.categoria + '.' : k.sheetId ? 'Conectado (' + zona.club + '/' + zona.categoria + ').' : zona.club + '/' + zona.categoria + ' existe y todavía no tiene libro.');
      const tid = k && (k.torneo || (cat[zona.club].tipo === 'torneo' ? zona.club : null));
      if (tid) { const f = path.join(REPO, 'torneos', tid + '.json'); try { const t = leerJson(f); poner('Torneo · ' + quien, true, 'torneos/' + tid + '.json · ' + Object.keys(t.zonas || {}).length + ' zona(s).'); } catch (e) { poner('Torneo · ' + quien, false, 'torneos/' + tid + '.json no se puede leer: ' + e.message); } }
      if (zona.pbp) { const dir = GC.carpetaPbp({}, zona); let n = 0; try { n = fs.readdirSync(dir).filter((x) => /\.json$/.test(x)).length; } catch (e) { n = 0; } poner('Play-by-play · ' + quien, n > 0, n ? n + ' paquete(s) en ' + dir : 'No hay paquetes en ' + dir + ': los reels de esta zona no salen.'); }
    });
    const man = path.join(REPO, 'logos', liga.logos, 'index.json');
    try { poner('Escudos · ' + liga.torneo, true, 'logos/' + liga.logos + '/index.json · ' + Object.keys(leerJson(man)).length + ' entradas.'); } catch (e) { poner('Escudos · ' + liga.torneo, false, 'logos/' + liga.logos + '/index.json no se puede leer.'); }
  });
  try {
    const cola = leerLista(COLA, 'pendientes'), pend = cola.filter((c) => c.estado === 'pendiente');
    const huerfanos = pend.filter((c) => !c.html || !fs.existsSync(path.join(RAIZ, c.html)));
    poner('Cola de Canva', !huerfanos.length, pend.length + ' pendiente(s) de ' + cola.length + ' en contenido/centro-mando/cola-canva.json.' + (huerfanos.length ? ' ' + huerfanos.length + ' apuntan a un HTML que ya no está: ' + huerfanos.map((c) => c.pieza).join(', ') + '.' : ''));
  } catch (e) { poner('Cola de Canva', false, e.message); }
  try { const b = leerBandejas(); poner('Bandeja', true, Object.keys(b).length + ' zona(s) con bandeja armada.'); } catch (e) { poner('Bandeja', false, e.message); }
  try { const r = leerAprendizaje(); poner('Historial de aprendizaje', true, r.length + ' registro(s), ' + r.filter((x) => x.alcance).length + ' con métricas.'); } catch (e) { poner('Historial de aprendizaje', false, e.message); }
  poner('Plantilla diseñada de Stories', !!plantillaStories(), plantillaStories() ? 'contenido/placas/generar-stories.js' : 'No está en esta máquina: las Stories salen con la plantilla genérica.');
  poner('Redacción con IA', LLM.disponible(), LLM.disponible() ? (LLM.motor() === 'api' ? 'API de Claude (pago por uso).' : 'Claude Code, con tu sesión.') : LLM.motivoApagada());
  const ahora = Date.now();
  const libros = Array.from(indices.keys()).map((k2) => k2 + ' (hace ' + Math.round((ahora - indices.get(k2).t) / 60000) + ' min)');
  return { conectores: out, bien: out.filter((x) => x.ok).length, total: out.length, librosEnMemoria: libros, nota: 'Los libros se releen de Google cada ' + (TTL_INDICE / 60000) + ' minutos o con «Volver a leer el libro»; la cola, la bandeja y el historial se leen del disco en cada pedido. Qué liga usa qué libro está escrito en generar-contenido.js (LIGAS): una liga nueva se agrega ahí.' };
}

function registrar(b) {
  const x = b || {};
  let registros = leerAprendizaje();
  if (x.id) {
    const r = M.medir(registros, String(x.id), x);
    if (!r.ok) throw new Error(r.error);
    registros = r.registros;
  } else {
    const v = M.normalizarRegistro(x);
    if (!v.ok) throw new Error(v.error);
    registros.push(Object.assign({ id: Date.now().toString(36) + '-m', estado: 'medida', cargado: new Date().toISOString() }, v.registro));
  }
  escribirLista(APRENDIZAJE, 'registros', registros);
  return registros;
}

function app() {
  const a = express();
  /* ANTES que todo: ni el cuerpo se lee de un pedido que no puede venir. */
  a.use((req, res, next) => {
    const motivo = SEG.motivoDeRechazo(req.method, req.path, req.headers, process.env.CENTRO_MANDO_HOSTS);
    if (motivo) return res.status(403).json({ error: motivo });
    next();
  });
  a.use(express.json({ limit: '2mb' }));
  const ruta = (f) => async (req, res) => {
    try { res.json(await f(req)); }
    catch (e) { res.status(400).json({ error: e.message }); }
  };
  a.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
  a.get('/api/opciones', ruta(() => Object.assign(M.opciones(GC.LIGAS), { explorador: E.opciones(),
    ia: { activa: LLM.disponible(), motor: LLM.motor(), modelo: LLM.motor() === 'api' ? LLM.MODELO : null, motivo: LLM.motivoApagada() } })));
  a.get('/api/cola', ruta(() => ({ pendientes: leerLista(COLA, 'pendientes') })));
  a.post('/api/preguntar', ruta((req) => preguntar(req.body)));
  a.post('/api/bandeja/redactar', ruta((req) => redactarItem(req.body)));
  a.post('/api/explorar', ruta((req) => explorar(req.body)));
  a.post('/api/anomalias', ruta((req) => anomalias(req.body)));
  a.post('/api/bandeja', ruta((req) => bandeja(req.body)));
  a.post('/api/bandeja/accion', ruta((req) => accionDeBandeja(req.body)));
  a.post('/api/laboratorio', ruta((req) => delLaboratorio(req.body)));
  a.post('/api/libre', ruta((req) => libre(req.body)));
  a.post('/api/generar', ruta((req) => generar(req.body)));
  a.post('/api/placas', ruta((req) => placas(req.body.propuesta, req.body.gancho, req.body.contexto)));
  /* El copy y el prompt alternativo de una propuesta, con el gancho elegido. Sin modelo: los arma el motor. */
  a.post('/api/copy', ruta((req) => { const p = req.body.propuesta || {}, g = req.body.gancho && req.body.gancho.texto; return { copy: p.copy || M.copyPlantilla(p, g), deIa: !!p.copy, prompt: M.promptDeCopy(p, g), placas: M.placasDe(p, g), autochequeo: M.autochequeo(p) }; }));
  a.get('/api/conectores', ruta(() => conectores()));
  require('./agencia.js').montar(a, ruta);
  require('./mesa.js').montar(a, ruta);
  a.post('/api/aprobar', ruta(async (req) => { const aviso = await verificarAprobacion(req.body); const r = aprobar(req.body); return aviso ? Object.assign(r, { aviso }) : r; }));
  const aprendizaje = () => { const r = leerAprendizaje(); return { registros: r, ponderaciones: M.ponderaciones(r), cola: leerLista(COLA, 'pendientes').filter((c) => c.estado === 'pendiente') }; };
  a.get('/api/aprendizaje', ruta(aprendizaje));
  a.post('/api/aprendizaje', ruta((req) => { registrar(req.body); return aprendizaje(); }));
  return a;
}

if (require.main === module) {
  app().listen(PUERTO, '127.0.0.1', () => console.log('Centro de Mando Editorial · http://127.0.0.1:' + PUERTO));
}

module.exports = { app, generar, placas, aprobar, registrar, explorar, anomalias, bandeja, accionDeBandeja, delLaboratorio, libre, verificarAprobacion, ligaDe, conectores, preguntar, redactarItem, indices, PUERTO };
