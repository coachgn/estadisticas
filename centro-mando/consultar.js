#!/usr/bin/env node
/* =====================================================================
   centro-mando/consultar.js · los números REALES de un libro, para la Agencia

   La Agencia armaba las piezas con lo que traía la idea (consigna, dato,
   capturas). Con esto puede pedir el número al libro de una liga, igual
   que «A medida» o el Explorador del Centro de Mando (2026-12-24, la
   dirección: «la Agencia debe tener acceso a la plataforma, más allá de
   la demo»). Solo lee: no escribe en el libro, ni en el catálogo, ni en KV.

     node centro-mando/consultar.js --ligas
         las ligas y zonas que hay, con su id
     node centro-mando/consultar.js --liga lnb --texto "los 5 mejores en TS% con más de 20 minutos"
         la misma pregunta en texto libre de «A medida» (dice qué entendió)
     node centro-mando/consultar.js --liga apb --zona a --nivel equipos --metricas ORTG,DRTG --top 17
         una tabla del Explorador (nivel: equipos | jugadores | partidos)

   La salida es JSON en una línea, con la fuente («libro») y el n a la vista:
   el borrador cita el número de acá y la placa lo lleva tal cual.
   ===================================================================== */
'use strict';

function args(argv) {
  const o = {};
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (!a.startsWith('--')) continue;
    const clave = a.slice(2), sig = argv[k + 1];
    if (sig === undefined || sig.startsWith('--')) o[clave] = true; else { o[clave] = sig; k++; }
  }
  return o;
}

/* PURO. Lo que se le pide al servidor, desde los argumentos. null = falta algo (se explica en `error`). */
function pedido(o) {
  if (o.ligas) return { tipo: 'ligas' };
  if (!o.liga || o.liga === true) return { error: 'Falta --liga (ver --ligas).' };
  const base = { liga: String(o.liga), zona: o.zona && o.zona !== true ? String(o.zona) : undefined };
  if (o.texto && o.texto !== true) return { tipo: 'libre', cuerpo: Object.assign(base, { texto: String(o.texto).slice(0, 400), top: Number(o.top) > 0 ? Number(o.top) : undefined }) };
  if (o.nivel && o.nivel !== true) {
    const metricas = o.metricas && o.metricas !== true ? String(o.metricas).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8) : undefined;
    return { tipo: 'explorar', cuerpo: Object.assign(base, { nivel: String(o.nivel), metricas, orden: o.orden && o.orden !== true ? String(o.orden) : undefined, top: Number(o.top) > 0 ? Number(o.top) : 20 }) };
  }
  return { error: 'Pedí --texto "…" o --nivel equipos|jugadores|partidos.' };
}

/* PURO. Recorta lo que vuelve para que entre en la conversación del borrador sin perder el n ni la fuente. */
function recortar(r, tope) {
  const t = JSON.stringify(r);
  if (t.length <= tope) return t;
  const x = Object.assign({}, r);
  if (Array.isArray(x.filas)) { const total = x.filas.length; while (JSON.stringify(x).length > tope && x.filas.length > 5) x.filas = x.filas.slice(0, Math.floor(x.filas.length * 0.7)); x.recortado = 'Se muestran ' + x.filas.length + ' de ' + total + ' filas: pedí --top más chico o menos métricas.'; }
  const t2 = JSON.stringify(x);
  return t2.length <= tope ? t2 : t2.slice(0, tope) + '…';
}

async function correr(argv) {
  const p = pedido(args(argv));
  if (p.error) return { ok: false, error: p.error };
  const S = require('./servidor.js');
  if (p.tipo === 'ligas') {
    const GC = require('../generar-contenido.js');
    return { ok: true, ligas: Object.keys(GC.LIGAS || {}).map((id) => ({ id, torneo: GC.LIGAS[id].torneo, zonas: Object.keys(GC.LIGAS[id].zonas) })) };
  }
  const r = p.tipo === 'libre' ? await S.libre(p.cuerpo) : await S.explorar(p.cuerpo);
  return Object.assign({ ok: r.ok !== false, fuente: 'libro de ' + p.cuerpo.liga + (p.cuerpo.zona ? '/' + p.cuerpo.zona : '') + ' (Centro de Mando, lectura del ' + new Date().toISOString().slice(0, 10) + ')' }, r);
}

if (require.main === module) {
  correr(process.argv.slice(2))
    .then((r) => { process.stdout.write(recortar(r, 12000) + '\n'); process.exit(r.ok === false ? 1 : 0); })
    .catch((e) => { process.stdout.write(JSON.stringify({ ok: false, error: String(e && e.message || e) }) + '\n'); process.exit(1); });
}

module.exports = { args, pedido, recortar, correr };
