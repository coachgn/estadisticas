'use strict';
/* =====================================================================
   El tablero de la agencia (pestaña «Agencia»). Usa $, esc y api() de la
   página. Todo lo que muestra sale de /api/agencia; las acciones van a
   /api/agencia/*. Nada se publica desde acá.
   ===================================================================== */
const AG = { est: null, abiertas: new Set(), pleg: new Set(), vista: 'hoy', verTodas: false, verDec: false, enVuelo: new Set(), desdeElegido: {}, filtro: 'todos', temporizador: null, dlg: null, seq: 0, lect: 0, mut: 0, vivas: 0, descartada: false, respondidas: new Set(), proponiendo: false, errProp: '', editandoRegla: null, borrandoRegla: null, confirmaIgual: null, errRef: {}, propArchivos: [] };
/* Las referencias y los perfiles viajan DENTRO del estado (AG.est.refs): una sola lectura, y cada mutación del tablero las trae frescas. */
const refsAg = () => (AG.est && AG.est.refs) || null;
const ETIQ_REF = ['estilo', 'ritmo', 'tipografía', 'formato', 'otra'];
const ACEPTA_REF = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.webm,.pdf,.csv,.xlsx';
const TOPE_REF_BYTES = 50 * 1024 * 1024;
/* El pedido fijo con el que «Pedir que la completen» le habla al Content Manager: completa lo vacío según el criterio vigente. */
/* Misma regla que el servidor: sin el campo vale true; en historias nunca hay ejercicio. */
const conEjercicio = (i) => !!i && !!i.datos && i.datos.formato !== 'historias' && i.datos.conEjercicio !== false;
const PEDIDO_COMPLETAR_BASE = 'Esta idea la propuso la dirección y tiene campos vacíos. Completá el dolor del entrenador, el dato de MotorStats, la lectura táctica, el límite del dato{EJ}, respetando el criterio vigente. Dejá cada propuesta en «cambios»; si un dato no se puede verificar, decilo en la respuesta y no lo inventes.';
const pedidoCompletar = (i) => PEDIDO_COMPLETAR_BASE.replace('{EJ}', conEjercicio(i) ? ' y el ejercicio sugerido' : '');

(function estilos() {
  const s = document.createElement('style');
  s.textContent = `
  .ag-fila { display:flex; gap:12px; flex-wrap:wrap; align-items:center; }
  .ag-decide { border:2px solid var(--nar); background:rgba(245,166,35,.07); }
  a.btn { display:inline-flex; align-items:center; padding:8px 10px; min-height:40px; border:1px solid var(--borde); border-radius:6px; background:#0b1c35; color:var(--tinta); font-weight:600; text-decoration:none; margin:2px 4px 2px 0; }
  a.btn.pri { background: var(--cel); color:#08162b; border-color: var(--cel); }
  .ag-rank { font-size:22px; font-weight:800; color:var(--cel); min-width:38px; }
  .ag-prob { font-weight:700; min-width:48px; }
  .ag-btns { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; }
  .ag-btns button, #ag-raiz button.chico, #ag-raiz select { min-height:40px; padding:4px 12px; font-size:14px; }
  .ag-det { margin-top:8px; display:grid; gap:8px; }
  .ag-det p { margin:0; } .ag-det b { color:var(--tenue); font-size:12px; text-transform:uppercase; letter-spacing:.5px; display:block; }
  .ag-puertas { display:flex; gap:6px; flex-wrap:wrap; margin:8px 0; }
  .ag-pt { border:1px solid var(--borde); border-radius:8px; padding:3px 9px; font-size:13px; cursor:help; }
  .ag-pt.sup { color:var(--ver); border-color:var(--ver); border-style:dashed; }
  .ag-estado { font-size:13px; color:var(--tenue); padding:2px 2px 0; overflow-wrap:anywhere; } .ag-estado.frena { color:var(--roj); } .ag-estado.lista { color:var(--ver); }
  .ag-sup > summary, details.ag-mas > summary, .ag-plac-ed > summary { cursor:pointer; min-height:40px; display:flex; align-items:center; } .ag-sup > summary b { display:inline; }
  details.ag-mas { flex:1 1 100%; min-width:0; } details.ag-mas > .ag-btns { margin-top:0; }
  .ag-dir { border:1px solid var(--cel); border-radius:8px; padding:8px 10px; background:rgba(116,172,223,.07); min-width:0; overflow-wrap:anywhere; } .ag-dir p { margin:4px 0; } .ag-dir .ag-arco { margin:4px 0 0; padding-left:20px; } .ag-dir .ag-arco li { margin:2px 0; } .ag-dir button { min-height:40px; padding:4px 12px; font-size:13px; }
  .ag-avisos { margin:2px 0 0; font-size:12px; color:var(--tenue); min-width:0; } .ag-avisos > summary { cursor:pointer; min-height:40px; display:flex; align-items:center; } .ag-avisos ul { margin:2px 0 6px; padding-left:18px; } .ag-avisos li { overflow-wrap:anywhere; }
  .ag-brief { border:1px solid var(--cel); border-radius:8px; padding:8px 10px; min-width:0; overflow-wrap:anywhere; } .ag-brief p { margin:4px 0; } .ag-brief button, .ag-entendi button { min-height:40px; padding:4px 12px; }
  .ag-tope { display:block; font-size:12px; margin:0 0 4px; }
  .ag-entendi { margin:4px 0; min-width:0; overflow-wrap:anywhere; } .ag-entendi b { display:inline; text-transform:none; letter-spacing:0; font-size:13px; }
  #ag-prop .ag-guia { border:1px solid var(--borde); border-radius:8px; padding:6px 10px; min-width:0; } #ag-prop .ag-guia summary { cursor:pointer; font-weight:700; } #ag-prop .ag-guia ol { margin:6px 0 2px; padding-left:20px; display:grid; gap:4px; } #ag-prop .ag-ayuda { text-transform:none; letter-spacing:normal; display:grid; gap:4px; justify-items:start; font-weight:400; font-size:12px; color:var(--tenue); overflow-wrap:anywhere; border-left:2px solid var(--borde); padding:4px 8px; margin:2px 0 4px; } #ag-prop .ag-ayuda[hidden] { display:none; } #ag-prop .ag-ej { color:var(--texto, inherit); } #ag-prop .ag-tip { background:none; border:0; padding:0 4px; min-width:28px; min-height:28px; cursor:pointer; font-size:15px; line-height:1; } #ag-prop .ag-tip[aria-expanded="true"] { filter:drop-shadow(0 0 4px #F8AC2F); }
  #ag-prop .ag-brief-f { display:grid; gap:6px; border:1px dashed var(--borde); border-radius:8px; padding:8px 10px; min-width:0; } #ag-prop .ag-cap-q { display:grid; gap:4px; margin:2px 0 6px; min-width:0; } #ag-prop .ag-cap-q input { width:100%; box-sizing:border-box; min-width:0; max-width:100%; }
  .ag-ajuste { font-size:12px; color:var(--tenue); margin:2px 0; overflow-wrap:anywhere; } .ag-molde { margin-left:6px; }
  .ag-prev { width:100%; height:420px; max-height:70vh; border:1px solid var(--borde); border-radius:8px; background:#050912; }
  .ag-plac-ed .ag-plac { display:grid; gap:6px; margin:8px 0; min-width:0; } .ag-plac-ed input, .ag-plac-ed textarea { width:100%; box-sizing:border-box; min-width:0; max-width:100%; }
  .ag-sup { border:1px solid var(--nar); border-radius:8px; padding:8px 10px; background:rgba(245,166,35,.07); }
  .ag-sup ul, .ag-placas { margin:4px 0 0; padding-left:18px; } .ag-sup li, .ag-placas li { margin:4px 0; overflow-wrap:anywhere; }
  .ag-cancha { border-left:3px solid var(--cel); padding:4px 10px; background:rgba(116,172,223,.07); border-radius:0 6px 6px 0; }
  .ag-prin button[aria-disabled=true] { opacity:.5; cursor:progress; }
  .ag-prin button[data-ag="control-off"] { opacity:.45; filter:grayscale(1); border-style:dashed; cursor:default; background:transparent; color:var(--tenue); }
  .ag-costo { font-weight:400; opacity:.8; font-size:12px; }
  .ag-pt.ok { color:var(--ver); border-color:var(--ver); } .ag-pt.frena { color:var(--roj); border-color:var(--roj); font-weight:700; } .ag-pt.sin { color:var(--tenue); }
  .ag-nota { border-left:3px solid var(--cel); padding:6px 10px; margin:6px 0; background:rgba(116,172,223,.07); border-radius:0 6px 6px 0; font-size:14px; }
  .ag-nota small { color:var(--tenue); display:block; }
  .ag-cambios { background:var(--card); border:1px solid var(--borde); border-radius:6px; padding:6px 10px; margin:6px 0; text-align:left; white-space:pre-wrap; overflow-wrap:anywhere; }
  .ag-cambios small { display:inline; margin-right:6px; }
  .ag-nota.ag-dir { border-left:0; border-right:3px solid var(--nar); background:rgba(245,166,35,.07); border-radius:6px 0 0 6px; margin-left:18px; text-align:right; }
  .ag-nota.ag-error { border-left-color:var(--roj); background:rgba(220,60,60,.08); }
  .ag-espera { color:var(--tenue); font-size:13px; margin:4px 0; }
  .ag-regla { display:flex; gap:8px; align-items:flex-start; flex-wrap:wrap; padding:6px 0; border-bottom:1px solid var(--borde); }
  .ag-regla:last-child { border-bottom:0; } .ag-regla.off .ag-regla-t { color:var(--tenue); text-decoration:line-through; }
  .ag-regla-t { flex:1 1 200px; min-width:0; overflow-wrap:anywhere; padding:8px 0; }
  .ag-regla button, #ag-prop button { min-height:40px; min-width:40px; padding:4px 12px; font-size:13px; }
  .ag-regla textarea, #ag-prop textarea, #ag-prop input, #ag-prop select { width:100%; box-sizing:border-box; }
  #ag-prop { border:1px solid var(--cel); border-radius:10px; padding:10px 12px; margin:0 0 10px; }
  #ag-prop label { display:block; margin:6px 0; }
  /* El checkbox y su texto en una fila: sin esto #ag-prop input{width:100%} lo estira y el label global es grid. */
  #ag-prop label.ag-check, #ag-dlg label.ag-check { display:flex; align-items:center; flex-wrap:wrap; gap:8px; min-width:0; overflow-wrap:anywhere; }
  #ag-prop label.ag-check[hidden] { display:none; }
  #ag-prop label.ag-check input, #ag-dlg label.ag-check input { width:auto; min-width:20px; min-height:20px; margin:0; flex:none; }
  .ag-trab { font-size:13px; padding:4px 0; border-bottom:1px solid var(--borde); }
  .ag-refs { margin-top:8px; min-width:0; }
  .ag-ref { display:flex; gap:10px; flex-wrap:wrap; border:1px solid var(--borde); border-radius:8px; padding:8px; margin:6px 0; min-width:0; }
  .ag-th { width:96px; max-width:100%; height:72px; border-radius:6px; background:#06101f; flex:none; display:flex; align-items:center; justify-content:center; text-align:center; font-size:12px; color:var(--tinta); text-decoration:none; overflow:hidden; }
  img.ag-th { display:block; object-fit:cover; }
  .ag-th small { display:block; color:var(--tenue); }
  .ag-ref-inf { flex:1 1 220px; min-width:0; overflow-wrap:anywhere; font-size:14px; }
  .ag-ref-inf textarea, .ag-linkrow input, .ag-perfil-alta input, #ag-prop input[type=file] { width:100%; box-sizing:border-box; min-width:0; max-width:100%; }
  .ag-ref button, .ag-linkrow button, .ag-perfil-alta button, .ag-asoc button { min-height:40px; min-width:40px; padding:4px 12px; font-size:13px; }
  .ag-ref .ag-chips button[aria-pressed=true] { background:var(--cel); color:#08162b; border-color:var(--cel); }
  .ag-linkrow, .ag-asoc, .ag-perfil-alta { display:flex; gap:8px; flex-wrap:wrap; margin:6px 0; align-items:center; }
  .ag-linkrow input, .ag-perfil-alta input { flex:1 1 180px; min-height:40px; } .ag-asoc select { flex:1 1 180px; min-width:0; max-width:100%; }
  .ag-subir { display:block; min-height:40px; margin:6px 0; } .ag-subir input { max-width:100%; min-height:40px; }
  .ag-video video { max-width:100%; border-radius:6px; background:#000; } .ag-video figure { margin:6px 0; }
  .ag-archivos { margin:4px 0; padding:0; list-style:none; } .ag-archivos li { display:flex; gap:8px; align-items:center; flex-wrap:wrap; overflow-wrap:anywhere; min-width:0; }
  .ag-barra1 { display:flex; gap:10px; align-items:center; margin:0 0 10px; min-width:0; }
  @media (max-width: 700px) { .ag-barra1 { flex-wrap:wrap; } .ag-resumen { order:3; flex-basis:100%; } .ag-prin .ag-txt { display:none; } .ag-prin button, .ag-prin a.btn { min-width:40px; padding:4px 8px; } .ag-desp { padding-left:6px; } }
  .ag-resumen { flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--tenue); font-size:14px; }
  .ag-chico { min-height:40px; padding:4px 12px; font-size:13px; font-weight:500; flex:none; }
  .ag-kpis { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px; margin:0 0 14px; }
  @media (max-width: 700px) { .ag-kpis { grid-template-columns:repeat(2, minmax(0,1fr)); } }
  .ag-kpi { text-align:left; border:1px solid var(--borde); border-radius:10px; padding:8px 12px; background:#0b1c35; min-height:56px; min-width:0; font-weight:500; }
  .ag-kpi b { display:block; font-size:24px; line-height:1.1; } .ag-kpi.hay b { color:var(--nar); }
  .ag-kpi span { font-size:12px; color:var(--tenue); letter-spacing:.5px; text-transform:uppercase; } .ag-kpi small { display:block; color:var(--roj); font-size:12px; }
  .ag-kpi[aria-pressed=true] { outline:2px solid var(--cel); }
  .ag-grilla { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; align-items:start; }
  @media (min-width: 1000px) { .ag-grilla { grid-template-columns:2fr 1fr; } }
  .ag-princ, .ag-lado, .ag-abajo { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; min-width:0; } #ag-raiz label, #ag-raiz textarea, #ag-raiz select { min-width:0; max-width:100%; } #ag-raiz .grilla > * { min-width:0; } .ag-abajo { margin-top:14px; }
  .ag-card { min-width:0; } .ag-card h3 { margin:0 0 8px; font-size:15px; letter-spacing:.5px; }
  .ag-chips { display:flex; gap:6px; flex-wrap:wrap; margin:0 0 8px; }
  .ag-chips button { min-height:40px; padding:2px 10px; font-size:13px; font-weight:500; border-radius:20px; }
  .ag-chips button[aria-pressed=true] { background:var(--cel); color:#08162b; border-color:var(--cel); }
  .ag-fila1 { border-bottom:1px solid var(--borde); min-width:0; } .ag-fila1:last-child { border-bottom:0; }
  .ag-lin { display:flex; align-items:center; gap:8px; min-height:40px; min-width:0; }
  .ag-tog { flex:1 1 0; min-width:0; overflow:hidden; display:flex; align-items:center; gap:8px; text-align:left; background:transparent; border:0; padding:4px 2px; min-height:40px; font-weight:500; }
  .ag-tog:focus-visible, .ag-kpi:focus-visible, .ag-chips button:focus-visible { outline:2px solid var(--cel); outline-offset:2px; }
  .ag-tit { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1 1 0; display:block; }
  .ag-lin-dec, .ag-lin-dec .ag-tog { align-items:flex-start; } .ag-lin-dec .ag-tog { overflow:visible; } .ag-lin-dec .chip { align-self:flex-start; }
  .ag-btns button[aria-disabled=true] { opacity:.5; cursor:progress; }
  .ag-tit-dec { white-space:normal; overflow-wrap:anywhere; line-height:1.4; text-align:left; min-width:0; flex:1 1 0; display:block; max-width:80ch; padding:2px 0; }
  .ag-mini { width:48px; height:6px; border-radius:6px; background:#06101f; overflow:hidden; flex:none; } .ag-mini i { display:block; height:100%; }
  .ag-prin { flex:none; display:flex; gap:6px; } .ag-prin a.btn { justify-content:center; } .ag-prin button, .ag-prin a.btn { min-height:40px; padding:4px 12px; font-size:13px; margin:0; }
  .ag-desp { padding:2px 4px 10px 22px; } .ag-tog .chip { margin:0; flex:none; }
  .ag-tabla td { text-align:left; white-space:normal; padding:5px 6px; font-size:13px; } .ag-tabla td.chica { color:var(--tenue); font-size:12px; }
  details.ag-pleg > summary { min-height:40px; display:flex; align-items:center; cursor:pointer; }
  #ag-dlg { border:1px solid var(--borde); border-radius:12px; background:var(--card); color:var(--tinta); max-width:720px; width:92%; }
  #ag-dlg::backdrop { background:rgba(0,0,0,.6); }
  #ag-dlg label { margin:8px 0; }
  `;
  document.head.appendChild(s);
})();

const colorProb = (p) => (p >= 70 ? 'var(--ver)' : p >= 50 ? 'var(--cel)' : p >= 35 ? 'var(--nar)' : 'var(--roj)');
const fechaCorta = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }); };
const diaLindo = (d) => (d ? d.split('-').reverse().join('/') : '');

/* La carrera: una lectura (polling de 4 s o «Recargar») sale ANTES de una mutación y vuelve DESPUÉS. Con la decisión ya respondida,
   la lectura vieja traía la decisión todavía pendiente: pisaba AG.est, la repintaba abierta y, como «en vuelo» ya estaba vacío, se
   podía responder dos veces. Por eso toda mutación pasa por mutar() (AG.seq sube al empezar y al terminar) y una lectura solo se
   aplica si no hubo mutaciones desde que salió (seq) ni salió otra lectura más nueva (lect).
   Lo mismo entre mutaciones simultáneas (dc1 y dc2 en vuelo): si la de dc2 responde primero y la de dc1 después, la de dc1 trae dc2
   todavía pendiente. Cada mutación se numera (AG.mut) y su respuesta solo vale si es la última que salió; si no, mutar() devuelve
   el AG.est vigente (así `AG.est = await mutar(...)` queda como no-op) y, cuando no queda ninguna viva (AG.vivas), lanza UNA lectura
   para quedar con el estado real del servidor. */
async function mutar(ruta, cuerpo) {
  const mio = ++AG.mut; AG.vivas++; AG.seq++;
  try {
    const r = await api(ruta, cuerpo);
    if (mio !== AG.mut) { AG.descartada = true; return AG.est; }
    return r;
  } finally {
    AG.seq++; AG.vivas--;
    if (!AG.vivas && AG.descartada) { AG.descartada = false; cargarAgencia(); }
  }
}

async function cargarAgencia() {
  const miSeq = AG.seq, miLect = ++AG.lect;
  const vieja = () => AG.seq !== miSeq || miLect !== AG.lect;
  let est, consumo;
  try { est = await api('/api/agencia'); try { consumo = (await api('/api/agencia/consumo')).consumo; } catch (_) {} } catch (e) {
    /* Una lectura que falla NO corta el polling: con trabajo corriendo se reintenta cada 4 s (antes se cortaba). */
    if (!vieja()) AG.htmlPrevio = null;
    if (!vieja()) $('ag-raiz').innerHTML = '<div class="aviso error">No pude leer la agencia: ' + esc(e.message) + '</div>';
    return reprogramar();
  }
  if (!vieja()) { AG.est = est; if (consumo !== undefined) AG.consumo = consumo; podarRespondidas(est, false); pintarAgencia(); }
  reprogramar();
}
/* Videos procesándose o links bajándose: mientras haya alguno se sigue leyendo (el servidor ya marca «cortado» lo que no tiene proceso vivo). */
const refsEnProceso = () => !!(refsAg() && (refsAg().referencias || []).some((r) => (r.video && r.video.estado === 'procesando') || (r.descarga && r.descarga.estado === 'bajando')));
/* El polling no muere por descartar una lectura: se decide con el AG.est vigente. */
function reprogramar() {
  const corre = AG.est && (AG.est.trabajos.some((t) => t.estado === 'corriendo') || refsEnProceso());
  clearTimeout(AG.temporizador);
  if (corre) AG.temporizador = setTimeout(() => { if (TAB === 'agencia') cargarAgencia(); }, 4000);
}

/* Desde qué puerta correr: solo se ofrecen las que tienen todas las anteriores en «ok» (el servidor lo vuelve a exigir). */
function selectorDesde(i) {
  const pt = i.puertas || {}, ops = [];
  for (const k of AG.est.puertas) { ops.push(k); if (!pt[k] || !(pt[k].estado === 'ok' || pt[k].estado === 'supuestos')) break; }
  const sug = ops[ops.length - 1];
  return '<label class="tenue" style="font-size:12px">desde <select data-ag-desde="' + esc(i.id) + '">' + ops.map((k) => '<option' + (k === sug ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></label>' +
    (i.ultimaCorrida ? '<span class="tenue" style="font-size:12px"> · última corrida: ' + esc(i.ultimaCorrida.turnos || '?') + ' turnos, leyó ' + i.ultimaCorrida.leidos.length + ' de ' + (i.ultimaCorrida.leidos.length + i.ultimaCorrida.faltan.length) + ' archivos</span>' : '');
}

/* Las observaciones de las puertas que pasan «con supuestos»: dentro de un <details> cerrado, no como un muro de avisos. */
function notasDePuertas(i) {
  const pt = i.puertas || {}, ks = AG.est.puertas.filter((k) => pt[k] && pt[k].estado === 'supuestos');
  if (!ks.length) return '';
  return '<details class="ag-pleg" data-pleg="notas-' + esc(i.id) + '"' + abiertoSi('notas-' + i.id) + '><summary>' + ks.length + (ks.length === 1 ? ' nota' : ' notas') + ' de las puertas</summary>' +
    ks.map((k) => '<div class="aviso">' + k + ' pasa con supuestos: ' + esc((pt[k].observacion || pt[k].correccion || pt[k].veredicto || '')) + '</div>').join('') + '</details>';
}

function chipsPuertas(i) {
  const pt = i.puertas || {};
  if (!Object.keys(pt).length) return '';
  return '<div class="ag-puertas">' + AG.est.puertas.map((k) => {
    const x = pt[k]; if (!x) return '<span class="ag-pt sin" title="No se revisó">○ ' + k + '</span>';
    const c = x.estado === 'ok' ? 'ok' : x.estado === 'frena' ? 'frena' : x.estado === 'supuestos' ? 'sup' : 'sin';
    /* «supuestos» PASA: se pinta como pasada (✓), con sus notas a mano pero sin la alarma de un ⚠ que asustaba por nada. */
    const ic = x.estado === 'ok' ? '✓' : x.estado === 'frena' ? '✋' : x.estado === 'supuestos' ? '✓' : '○';
    const obs = x.estado === 'supuestos' ? (x.observacion || x.correccion || '') : (x.correccion || '');
    return '<span class="ag-pt ' + c + '" title="' + esc((x.veredicto || '') + (obs ? (x.estado === 'supuestos' ? ' · Observación: ' : ' · Corregir: ') + obs : '')) + '">' + ic + ' ' + k + (x.estado === 'supuestos' ? ' · 1 nota' : '') + '</span>';
  }).join('') + '</div>' + notasDePuertas(i) + (i.frenaEn ? '<div class="aviso error">Frena en ' + esc(i.frenaEn) + ': ' + esc(((pt[i.frenaEn] || {}).veredicto || '') + ((pt[i.frenaEn] || {}).correccion ? ' · Corregir: ' + pt[i.frenaEn].correccion : '')) + '</div>' : '');
}

/* El hilo de la idea: las notas en orden cronológico (el servidor las agrega al final). La dirección a un lado, el agente al otro.
   El índice k es el de i.notas: «Aplicar» sigue yendo por índice. */
/* Los pedidos de la dirección a un agente, separados en dos listas de agentes (cada uno una vez):
   · pend: sin respuesta y con su trabajo todavía en la lista (o un pedido viejo, sin id de trabajo).
   · huerf: el pedido guardó el id de su trabajo y ese trabajo ya no existe (el servidor se reinició: los trabajos viven en memoria) y nadie contestó.
   Cada espera se cierra con SU respuesta (mismo `trabajo`); una nota del agente sin `trabajo` (hilos viejos) cierra por agente, como antes.
   Un pedido posterior al mismo agente reemplaza al huérfano: volver a pedirlo es justo lo que el aviso indica. */
function pedidosDe(i) {
  const ns = i.notas || [], vivos = new Set(((AG.est && AG.est.trabajos) || []).map((t) => t.id)), pend = [], huerf = [];
  ns.forEach((n, k) => {
    if (!(n.quien === 'dirección' && n.para)) return;
    const resto = ns.slice(k + 1);
    if (resto.some((m) => m.quien === n.para && (!m.trabajo || m.trabajo === n.trabajo))) return;
    if (n.trabajo && !vivos.has(n.trabajo)) { if (!resto.some((m) => m.quien === 'dirección' && m.para === n.para) && !huerf.includes(n.para)) huerf.push(n.para); return; }
    if (!pend.includes(n.para)) pend.push(n.para);
  });
  return { pend, huerf };
}
const pedidosSinRespuesta = (i) => pedidosDe(i).pend;
const trabajaAgente = (i, a) => AG.est.trabajos.some((t) => t.estado === 'corriendo' && t.idea === i.id && t.agente === a);
/* Lo que se va a escribir, a la vista ANTES de apretar: el texto lo propuso un modelo. Mismos campos que aplica el servidor. */
function cambiosDe(c, conEj) {
  const filas = ['titulo', 'dolor', 'dato', 'lectura', 'limite'].filter((k) => typeof c[k] === 'string' && c[k].trim()).map((k) => [k, c[k]]);
  if (conEj && c.ejercicio && typeof c.ejercicio === 'object') for (const [k, v] of Object.entries(c.ejercicio)) if (v) filas.push(['ejercicio · ' + k, v]);
  return '<div class="ag-cambios">' + filas.map(([k, v]) => '<div><small>' + esc(k) + '</small> ' + esc(String(v)) + '</div>').join('') + '</div>';
}
function notasDe(i, corre) {
  const ns = i.notas || [], ag = (AG.est && AG.est.agentes) || {};
  const quien = (n) => (n.quien === 'dirección' ? 'Vos' + (n.para ? ' → ' + (ag[n.para] || n.para) : '') : n.quien === 'borrador' ? 'Borrador' : (ag[n.quien] || n.quien));
  const hilo = ns.map((n, k) => '<div class="ag-nota' + (n.quien === 'dirección' ? ' ag-dir' : '') + (n.error ? ' ag-error' : '') + '"><small>' + esc(quien(n)) + ' · ' + fechaCorta(n.cuando) + '</small>' + esc(n.texto) +
    (n.necesitaDecision ? '<div class="aviso">❓ ' + esc(n.necesitaDecision) + '</div>' : '') +
    (n.cambios && !n.aplicado && i.estado !== 'aprobada' && i.estado !== 'descartada' ? cambiosDe(n.cambios, conEjercicio(i)) + '<div class="ag-btns"><button class="chico" data-ag="aplicar" data-id="' + esc(i.id) + '" data-k="' + k + '">Aplicar el cambio propuesto</button></div>' : '') +
    (n.aplicado ? '<small>Cambio aplicado</small>' : '') + '</div>').join('');
  /* La espera sale de CADA pedido sin respuesta de su agente (una nota del agente posterior, incluida la de error, la cierra); «esperando» solo si ese agente tiene un trabajo corriendo. */
  const pd = pedidosDe(i);
  const espera = pd.huerf.map((a) => '<div class="ag-espera">Se cortó (se reinició el servidor): volvé a pedirlo a ' + esc(ag[a] || a) + '.</div>').join('') + pd.pend.map((a) => (trabajaAgente(i, a) ? '<div class="ag-espera">⏳ esperando a ' + esc(ag[a] || a) + '…</div>' : '<div class="ag-espera">Sin respuesta todavía de ' + esc(ag[a] || a) + ': mirá «Trabajos de los agentes».</div>')).join('');
  return hilo + espera;
}
/* De quién es una idea propuesta (2026-12-24): con el socio entrando por Tailscale, «Tuya» solo si la propuso quien está mirando. */
const deQuien = (i) => { const q = (AG.est && AG.est.quienMira) || null, a = i.autor || null; return a === q ? 'Tuya' : a ? 'De ' + a : 'De la dirección'; };
const faltaCompletar = (i) => { const d = i.datos || {}, e = d.ejercicio || {}; return i.origen === 'direccion' && !(d.dolor && d.dato && d.lectura && d.limite && (e.descripcion || !conEjercicio(i))); };
/* Lo que cargó la dirección en una propuesta: consigna, postura y referencias (texto escapado; solo http(s) es enlace). */
function propuestaDe(i) {
  const d = i.datos || {};
  if (i.origen !== 'direccion') return '';
  /* Un banco editado a mano puede traer las referencias como texto: es una sola referencia, no una lista (y no rompe la pestaña). */
  const refs = Array.isArray(d.referencias) ? d.referencias : (d.referencias ? [d.referencias] : []);
  const ref = (r) => (/^https?:\/\//i.test(String(r)) ? '<a href="' + esc(r) + '" target="_blank" rel="noopener" style="color:var(--cel)">' + esc(r) + '</a>' : esc(r));
  return '<div class="ag-det"><p><b>Tu consigna</b>' + esc(d.consigna || '') + '</p>' + (d.postura ? '<p><b>Tu postura</b>' + esc(d.postura) + '</p>' : '') +
    (refs.length ? '<p><b>Referencias</b>' + refs.map(ref).join('<br>') + '</p>' : '') + '</div>';
}

/* Lo medido (dato o proxy) y el criterio de cancha van SEPARADOS: lo primero se puede auditar, lo segundo es la lectura del entrenador. */
function supuestosDe(i) {
  const ss = Array.isArray(i.supuestos) ? i.supuestos : [];
  if (!ss.length) return '';
  return '<details class="ag-sup" id="ag-sup-' + esc(i.id) + '" data-pleg="sup-' + esc(i.id) + '"' + abiertoSi('sup-' + i.id) + '><summary><b>Supuestos / datos a validar · ' + ss.length + '</b></summary><ul>' + ss.map((s) =>
    '<li><span class="chip">' + esc(s.tipo || 'proxy') + '</span> ' + esc(s.que) + (s.valor ? ' → <b style="display:inline;text-transform:none;font-size:inherit;color:inherit">' + esc(s.valor) + '</b>' : '') + (s.porQue ? ' <span class="tenue">(' + esc(s.porQue) + ')</span>' : '') +
    ' <span class="tenue" style="font-size:12px">· ' + esc(s.estado || 'a-validar') + (s.origen ? ' · ' + esc(s.origen) : '') + '</span></li>').join('') + '</ul></details>';
}
function placasDe(i) {
  const ps = Array.isArray((i.datos || {}).placas) ? i.datos.placas : [];
  if (!ps.length) return '';
  return '<p><b>Esquema de placas · ' + ps.length + '</b></p><ol class="ag-placas">' + ps.map((p) => '<li>' + (p.rol ? '<span class="chip">' + esc(p.rol) + '</span> ' : '') + (p.formatoVisual ? '<span class="chip">' + esc(p.formatoVisual) + '</span> ' : '') + (p.titulo ? '<b style="display:inline;text-transform:none;font-size:inherit;color:inherit">' + esc(p.titulo) + '</b> · ' : '') + esc(p.texto) + '</li>').join('') + '</ol>';
}
const hayPlacasDe = (i) => Array.isArray((i.datos || {}).placas) && i.datos.placas.some((p) => p && (p.titulo || p.texto));
/* Misma regla que el servidor para aprobar: el control en «ok», o las puertas P3 y P5 pasadas, ninguna frenando y SOBRE ESTA
   versión (sinCambios = la huella de las puertas es la actual; si se aplicó algo después, las puertas ya no la cubren). */
const pasaPuerta = (p) => !!p && (p.estado === 'ok' || p.estado === 'supuestos');
/* El servidor decide si un «frena» de puerta todavía bloquea (frenaPuertaManda: misma función que usa aprobar). */
const puertaFrenaVigente = (i) => i.frenaPuertaManda === true;
function puedeAprobar(i) {
  const pt = i.puertas || {};
  /* Un «frena» vigente (del control, o de una puerta que ningún control posterior levantó) manda sobre cualquier «ok»: privacidad primero. */
  if ((i.control && i.control.estado === 'frena') || puertaFrenaVigente(i)) return false;
  return (!!i.control && i.control.estado === 'ok') || (i.sinCambios === true && pasaPuerta(pt.P3) && pasaPuerta(pt.P5));
}
/* Qué confirma «Lo revisé» según lo que frenó el control local (el texto del motivo): números, tono, menores o privacidad. Vacío si no se sabe. */
function queConfirma(i) {
  const m = String((i && i.control && i.control.motivo) || ''), c = i && i.control;
  if (!c || c.local !== true || c.estado !== 'frena' || c.revisable !== true) return '';
  const q = [];
  if (/N[uú]mero sin fuente/i.test(m)) q.push('los números');
  if (/Tono negativo/i.test(m)) q.push('el tono');
  if (/Menores|formativa/i.test(m)) q.push('que no hay menores');
  if (/privacidad/i.test(m)) q.push('la privacidad');
  return q.join(' y ');
}
/* UNA línea que dice en qué paso está la idea. Todo lo que viene de la idea o del agente va escapado. */
function lineaEstado(i) {
  const corriendo = (tipo) => AG.est.trabajos.some((t) => t.estado === 'corriendo' && t.idea === i.id && t.tipo === tipo) || AG.enVuelo.has('v' + tipo + i.id);
  const falta = Array.isArray(i.faltaBorrador) ? i.faltaBorrador : [];
  let txt, cls = '';
  const conf = queConfirma(i);
  if (i.estado === 'descartada') return '';
  if (i.estado === 'aprobada') txt = '✅ Aprobada';
  else if (corriendo('borrador')) txt = '⏳ Armando borrador…';
  else if (corriendo('control')) txt = '⏳ Controlando…';
  else if (falta.length) txt = 'Falta el borrador';
  else if (i.control && i.control.estado === 'frena') { txt = '🔴 Frenada: ' + String(i.control.motivo || 'sin motivo').split('\n')[0].slice(0, 200) + (conf ? ' · «Lo revisé» confirma ' + conf : ''); cls = ' frena'; }
  else if (puertaFrenaVigente(i)) { txt = '🔴 Frenada en una puerta (' + Object.keys(i.puertas).filter((k) => i.puertas[k] && i.puertas[k].estado === 'frena').join(', ') + ')'; cls = ' frena'; }
  else if (puedeAprobar(i)) { txt = '🟢 Lista para aprobar' + (i.control && i.control.local === true ? ' · control local' : '') + (i.minutosHastaLista != null && isFinite(Number(i.minutosHastaLista)) ? ' · ' + Number(i.minutosHastaLista) + ' min' : ''); cls = ' lista'; }
  /* Puertas que pasaron pero sobre otra versión: decirlo, si no parece que las puertas en ok no sirvieron para nada. */
  else if (pasaPuerta((i.puertas || {}).P3) && pasaPuerta((i.puertas || {}).P5)) txt = 'Las puertas son de otra versión · falta controlar';
  else txt = 'Borrador listo · falta controlar';
  /* Un brief guardado DESPUÉS de armar el borrador no lo tomó: se sugiere rehacerlo (el servidor marca `briefNuevo`). */
  const rehacerBrief = i.briefNuevo && !falta.length && i.estado !== 'aprobada' ? '<div class="ag-estado">📝 Brief nuevo: «Rehacer borrador» para que el director lo tome.</div>' : '';
  return '<div class="ag-estado' + cls + '">' + esc(txt) + '</div>' + rehacerBrief + avisosDe(i);
}
/* Los avisos del control local (no frenan): en un <details> cerrado, escapados. */
function avisosDe(i) {
  const av = i.control && i.control.local === true && Array.isArray(i.control.avisos) ? i.control.avisos.filter((x) => typeof x === 'string' && x) : [];
  if (!av.length || i.estado === 'aprobada' || i.estado === 'descartada') return '';
  return '<details class="ag-pleg ag-avisos" data-pleg="avi-' + esc(i.id) + '"' + abiertoSi('avi-' + i.id) + '><summary>' + av.length + (av.length === 1 ? ' aviso' : ' avisos') + ' del control local</summary><ul>' + av.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></details>';
}
/* Hasta cuánto pinta la plantilla de la bajada de una placa (y de la placa entera): los MISMOS números del servidor (`est.topes`, de topesPlaca y TOPE_CARACTERES); sin ellos, los de siempre. */
function topesBajada(p) {
  const t = (AG.est && AG.est.topes) || {}, m = p && p.molde;
  const rico = !!m && m !== 'texto' && m !== 'pregunta', liviano = !m || ['texto', 'pregunta', 'captura', 'mockup'].includes(m);
  return { texto: Number(rico ? t.bajadaMolde : t.bajadaTexto) || (rico ? 160 : 400), total: Number(liviano ? t.caracteres : t.caracteresMolde) || (liviano ? 240 : 150) };
}
/* Titular y bajada de cada placa, editables y gratis (no gasta IA): se ven corregidos al recargar la pieza. */
function editorPlacas(i) {
  const ps = Array.isArray((i.datos || {}).placas) ? i.datos.placas : [];
  if (!ps.length || i.estado === 'aprobada' || i.estado === 'descartada') return '';
  const dd = pesadaIdea(i) ? DIS_OCUPADA : '';
  return '<details class="ag-pleg ag-plac-ed" data-pleg="ped-' + esc(i.id) + '"' + abiertoSi('ped-' + i.id) + '><summary>Corregir las placas (gratis, sin IA)</summary>' + ps.map((p) => {
    const n = esc(p.n), k = esc(i.id) + '-' + n, tb = topesBajada(p);
    return '<div class="ag-plac"><b>Placa ' + n + (p.rol ? ' · ' + esc(p.rol) : '') + '<span class="chip ag-molde">' + esc(p.molde || 'texto') + '</span></b>' +
      '<input id="ag-pt-' + k + '" data-ped="1"' + dd + ' maxlength="120" value="' + esc(p.titulo || '') + '" aria-label="Titular de la placa ' + n + '">' +
      '<input id="ag-pk-' + k + '" data-ped="1"' + dd + ' maxlength="40" value="' + esc(p.clave || '') + '" placeholder="Palabra clave (va en celeste)" aria-label="Palabra clave de la placa ' + n + '">' +
      '<textarea id="ag-px-' + k + '" data-ped="1"' + dd + ' maxlength="' + tb.texto + '" aria-label="Bajada de la placa ' + n + '">' + esc(p.texto || '') + '</textarea>' +
      '<span class="tenue ag-tope">La plantilla pinta hasta ' + tb.texto + ' caracteres de bajada' + (p.molde && p.molde !== 'texto' && p.molde !== 'pregunta' ? ' en una placa con molde «' + esc(p.molde) + '»' : '') + ' y ' + tb.total + ' entre titular, bajada y molde: lo que pasa se recorta al pintar.</span>' +
      '<div class="ag-btns" style="margin-top:0"><button data-ag="placa-guardar" data-id="' + esc(i.id) + '" data-n="' + n + '"' + dd + '>Guardar la placa ' + n + '</button></div></div>';
  }).join('') + '</details>';
}
/* La pieza armada con la plantilla fija, embebida: sandbox allow-same-origin (el navegador bloquea el iframe con sandbox vacío) y NUNCA con permiso para scripts (la pieza no los lleva y el servidor lo exige con su CSP). */
function vistaPrevia(i) {
  if (!hayPlacasDe(i)) return '';
  return '<iframe class="ag-prev" title="Vista previa de la pieza" sandbox="allow-same-origin" loading="lazy" src="/agencia/plantilla/' + encodeURIComponent(i.id) + '"></iframe>';
}
/* Tipo y palabra clave de una idea de historias (todo escapado; sin nowrap, así no desborda a 375 px). */
function etiquetaHistorias(d) {
  return (d.tipoHistoria ? ' · tipo ' + esc(d.tipoHistoria) : '') + (d.palabraClave ? ' · palabra clave ' + esc(d.palabraClave) : '');
}
/* Lo primero que se ve al abrir una idea: en qué paso está, la pieza armada y dónde corregirla. */
/* La tarjeta del Director: el sentido de la pieza, su tono, serie, pie y el arco (placa · molde · para qué). Editable salvo aprobada o descartada. Todo escapado. */
function tarjetaDirector(i) {
  const dr = (i.datos || {}).direccion;
  if (!dr || typeof dr !== 'object') return '';
  const arco = Array.isArray(dr.arco) ? dr.arco : [];
  const editable = i.estado !== 'aprobada' && i.estado !== 'descartada';
  return '<div class="ag-dir" data-dir="' + esc(i.id) + '"><b>Director</b>' + (dr.sentido ? '<p>' + esc(dr.sentido) + '</p>' : '<p class="tenue">Sin sentido definido.</p>') +
    (dr.entendi ? '<p class="ag-entendi"><b>El director entendió:</b> ' + esc(dr.entendi) + (editable ? ' <button data-ag="dir-editar" data-id="' + esc(i.id) + '"' + (pesadaIdea(i) ? DIS_OCUPADA : '') + '>Corregir</button>' : '') + '</p>' : '') +
    '<p class="tenue">' + [dr.tono ? 'Tono: ' + esc(dr.tono) : '', dr.serie ? 'Serie: ' + esc(dr.serie) : '', dr.pie ? 'Pie: ' + esc(dr.pie) : ''].filter(Boolean).join(' · ') + '</p>' +
    (arco.length ? '<ol class="ag-arco">' + arco.map((a) => '<li>' + esc(a.n) + ' · ' + esc(a.molde) + (a.para ? ' · ' + esc(a.para) : '') + '</li>').join('') + '</ol>' : '') +
    (editable ? '<div class="ag-btns" style="margin-top:6px"><button data-ag="dir-editar" data-id="' + esc(i.id) + '"' + (pesadaIdea(i) ? DIS_OCUPADA : '') + '>✏️ Editar la dirección</button></div>' : '') + '</div>';
}
/* Lo que el servidor arregló solo (por ejemplo, la captura que ninguna placa usaba): se dice, en chico. */
function notaAjustes(i) {
  const a = Array.isArray(i.ajustesAutomaticos) ? i.ajustesAutomaticos : [];
  return a.length ? '<div class="ag-ajuste">' + a.map((t) => 'Ajuste automático: ' + esc(t)).join('<br>') + '</div>' : '';
}
/* El brief de la idea: lo que pidió la dirección (mensaje, público, tipo, cierre, qué mirar de cada captura). Editable y gratis. Todo escapado. */
const TIPOS_BRIEF_UI = [['', 'Sin tipo'], ['tactica', 'Táctica'], ['plataforma', 'Plataforma'], ['formativa', 'Formativa']];
function tarjetaBrief(i) {
  const br = (i.datos || {}).brief;
  const editable = i.estado !== 'aprobada' && i.estado !== 'descartada';
  const sinBorrador = Array.isArray(i.faltaBorrador) && i.faltaBorrador.length > 0;
  /* «＋ Agregar brief» se ofrece también con borrador (no aprobada, editable): es el caso de rehacer con brief. */
  if (!br || typeof br !== 'object') return editable ? '<div class="ag-brief"><b>Brief</b><p class="tenue">Sin brief: el director decide solo.' + (sinBorrador ? '' : ' Agregalo y rehacé el borrador para que lo tome.') + '</p><div class="ag-btns" style="margin-top:6px"><button data-ag="brief-editar" data-id="' + esc(i.id) + '"' + (pesadaIdea(i) ? DIS_OCUPADA : '') + '>＋ Agregar brief</button></div></div>' : '';
  const caps = br.capturas && typeof br.capturas === 'object' ? Object.keys(br.capturas) : [];
  const tipo = (TIPOS_BRIEF_UI.find((t) => t[0] === br.tipo) || ['', ''])[1];
  return '<div class="ag-brief" data-brief="' + esc(i.id) + '"><b>Brief</b>' + (br.mensaje ? '<p>' + esc(br.mensaje) + '</p>' : '') +
    '<p class="tenue">' + [br.publico ? 'Público: ' + esc(br.publico) : '', tipo && br.tipo ? 'Tipo: ' + esc(tipo) : '', br.cta ? 'Cierre: ' + esc(br.cta) : ''].filter(Boolean).join(' · ') + '</p>' +
    (caps.length ? '<ul class="ag-placas">' + caps.map((k) => '<li>' + esc(k) + ': ' + esc(br.capturas[k]) + '</li>').join('') + '</ul>' : '') +
    (editable ? '<div class="ag-btns" style="margin-top:6px"><button data-ag="brief-editar" data-id="' + esc(i.id) + '"' + (pesadaIdea(i) ? DIS_OCUPADA : '') + '>✏️ Editar el brief</button></div>' : '') + '</div>';
}
function arribaDe(i) { return '<div class="ag-det">' + lineaEstado(i) + tarjetaDirector(i) + tarjetaBrief(i) + vistaPrevia(i) + notaAjustes(i) + editorPlacas(i) + '</div>'; }
/* TODO el texto largo (consigna, postura, hilo, dolor, dato, lectura, límite, supuestos, esquema, fuentes, puertas) en un <details> cerrado. */
function completoDe(i, corre, extra) {
  return '<details class="ag-pleg ag-completo" data-pleg="det-' + esc(i.id) + '"' + abiertoSi('det-' + i.id) + '><summary>Detalle completo</summary>' + extra + '</details>';
}
function detalle(i) {
  const d = i.datos || {}, e = d.ejercicio || {};
  return '<div class="ag-det">' +
    (d.formato === 'historias' ? '<p><b>Historias</b>' + (d.tipoHistoria ? 'Tipo: ' + esc(d.tipoHistoria) : 'Sin tipo') + ' · Palabra clave: ' + esc(d.palabraClave || '—') + '</p>' : '') +
    (d.gancho ? '<p><b>Gancho</b>' + esc(d.gancho) + '</p>' : '') +
    '<p><b>Por qué esta probabilidad</b>' + esc(d.porQue || '') + '</p>' +
    '<p><b>Dolor del entrenador</b>' + esc(d.dolor || '') + '</p>' +
    '<p><b>Dato de MotorStats</b>' + esc(d.dato || '') + '</p>' +
    '<p><b>Lectura táctica</b>' + esc(d.lectura || '') + '</p>' +
    (!conEjercicio(i) && d.formato !== 'historias' ? '<p><b>Ejercicio sugerido</b><span class="tenue">sin ejercicio</span></p>' : '<p><b>Ejercicio sugerido · ' + esc(e.formato || '') + '</b>' + esc(e.descripcion || '') + (e.variable ? ' <span class="tenue">(variable: ' + esc(e.variable) + ')</span>' : '') + '</p>') +
    '<p><b>Límite del dato</b>' + esc(d.limite || '') + '</p>' +
    (d.criterioCancha ? '<div class="ag-cancha"><b>Criterio de cancha (lectura del entrenador, no medido)</b>' + esc(d.criterioCancha) + '</div>' : '') +
    supuestosDe(i) + placasDe(i) +
    '<p><b>Fuentes</b>' + esc((d.fuentes || []).join(' · ')) + '</p>' +
    '<p><b>Puertas que debería pasar</b>' + esc((d.puertas || []).join(' → ')) + '</p></div>';
}

/* ------------------------- filas de una línea (patrón de la Mesa) -------------------------
   Antes eran ~10 tarjetas apiladas con 4 botones por idea. Ahora cada idea es UNA línea (rank, título, %, puertas,
   botón principal) y el resto vive al desplegar: se lee el tablero entero de un vistazo y se baja solo por lo que importa. */
const AG_TOPE = 8;
const AG_VISTAS = [['hoy', 'Hoy'], ['curso', 'En trabajo'], ['aprobadas', 'Aprobadas'], ['anteriores', 'Anteriores'], ['banco', 'Banco']];
const AG_FILTROS = [['todos', 'Todo'], ['alta', 'Importante'], ['competencia', 'Competencia'], ['fuente', 'Fuentes'], ['plataforma', 'Plataforma'], ['mercado', 'Mercado']];
const abiertoSi = (k) => (AG.pleg.has(k) ? ' open' : '');

function listaDeVista(e, v) {
  if (v === 'curso') return { lista: e.enCurso, modo: 'curso' };
  if (v === 'aprobadas') return { lista: e.aprobadas, modo: 'aprobada' };
  if (v === 'anteriores') return { lista: e.anteriores, modo: 'nueva' };
  if (v === 'banco') return { lista: e.banco, modo: 'banco' };
  return { lista: e.ideasHoy.filter((i) => i.estado === 'nueva'), modo: 'nueva' };
}

function chipPuertasCorto(i) {
  const pt = i.puertas || {};
  if (!Object.keys(pt).length) return '';
  if (i.frenaEn) return '<span class="ag-pt frena" title="Frena en ' + esc(i.frenaEn) + '">' + esc(i.frenaEn) + ' ✋</span>';
  const ok = AG.est.puertas.filter((k) => pt[k] && pt[k].estado === 'ok').length, sup = AG.est.puertas.filter((k) => pt[k] && pt[k].estado === 'supuestos').length;
  if (sup) return '<span class="ag-pt ok" title="Puertas que pasan: ' + sup + ' con notas a la vista">' + (ok + sup) + '/' + AG.est.puertas.length + ' ✓</span>';
  return '<span class="ag-pt ok" title="Puertas aprobadas">' + ok + '/' + AG.est.puertas.length + ' ✓</span>';
}

/* El costo que dice cada botón pesado: el promedio de las últimas corridas de ese tipo, o «sin historial». */
function costoTxt(tipo) {
  const c = ((AG.est && AG.est.costos) || {})[tipo];
  return c && c.n && isFinite(c.usd) ? '~' + Number(c.usd).toFixed(2).replace('.', ',') + ' USD' : 'sin historial';
}
/* Una tarea pesada por idea (el servidor lo vuelve a exigir): borrador, puertas o producción corriendo, o el POST en vuelo. */
const TIPOS_PESADOS = ['borrador', 'puertas', 'control', 'produccion', 'video'];
/* `disabled` de verdad (no solo aria): corregir la idea a mano mientras una tarea la reescribe se pisaría; el motivo va en el title. */
const DIS_OCUPADA = ' disabled title="Hay una tarea corriendo en esta idea: esperá que termine"';
const pesadaIdea = (i) => AG.est.trabajos.some((t) => t.estado === 'corriendo' && t.idea === i.id && TIPOS_PESADOS.includes(t.tipo)) || AG.enVuelo.has('p' + i.id);

function botonesDe(i, modo) {
  const id = esc(i.id), b = (a, t, pri) => '<button' + (pri ? ' class="pri"' : '') + ' data-ag="' + a + '" data-id="' + id + '">' + t + '</button>';
  /* El principal va en la fila: a 375 px el texto se oculta (queda el ícono) y el nombre accesible vive en aria-label y title. */
  const bp = (a, ico, t) => '<button class="pri" data-ag="' + a + '" data-id="' + id + '" aria-label="' + esc(t) + '" title="' + esc(t) + '">' + ico + '<span class="ag-txt"> ' + esc(t) + '</span></button>';
  const arch = (i.pieza && i.pieza.archivos) || [];
  const enl = (f, t, pri) => '<a class="btn' + (pri ? ' pri' : '') + '" target="_blank" href="/agencia/piezas/' + id + '/' + f + '">' + t + '</a>';
  const enlp = (f, ico, t) => '<a class="btn pri" target="_blank" href="/agencia/piezas/' + id + '/' + f + '" aria-label="' + esc(t) + '" title="' + esc(t) + '">' + ico + '<span class="ag-txt"> ' + esc(t) + '</span></a>';
  /* Con un trabajo corriendo para la idea, un pedido sin respuesta o el POST en vuelo no se ofrece: dos clics eran dos corridas de Claude. */
  const ocupadaIdea = AG.est.trabajos.some((t) => t.estado === 'corriendo' && t.idea === i.id) || pedidosSinRespuesta(i).length > 0 || AG.enVuelo.has('c' + i.id);
  const completar = faltaCompletar(i) && !ocupadaIdea ? b('completar', '🧩 Pedir que la completen') : '';
  /* Las tres tareas pesadas (borrador, puertas, producir): una por idea. Con una corriendo salen aria-disabled (no disabled: pierde el foco). */
  const pesada = pesadaIdea(i);
  const dis = pesada ? ' aria-disabled="true" title="Ya hay una tarea corriendo en esta idea"' : '';
  const costo = (tipo) => ' <span class="ag-costo">' + esc(costoTxt(tipo)) + '</span>';
  const bpp = (a, ico, t, tipo) => '<button class="pri" data-ag="' + a + '" data-id="' + id + '" aria-label="' + esc(t) + '"' + (dis || ' title="' + esc(t) + '"') + '>' + ico + '<span class="ag-txt"> ' + esc(t) + costo(tipo) + '</span></button>';
  const bpg = (a, t, tipo) => '<button data-ag="' + a + '" data-id="' + id + '"' + dis + '>' + t + costo(tipo) + '</button>';
  const bEd = (t) => '<button data-ag="editar" data-id="' + id + '"' + (pesada ? DIS_OCUPADA : '') + '>' + t + '</button>';
  const falta = Array.isArray(i.faltaBorrador) ? i.faltaBorrador : [];
  const sinCambios = i.sinCambios === true && !falta.length;
  const aviso = falta.length ? '<span class="tenue" style="font-size:12px">Falta el borrador: ' + esc(falta.join(', ')) + '</span>' : '';
  /* «Revisar puertas» según el estado: sin borrador no se ofrece (se ofrece armarlo); sin cambios sale apagado y «Revisar igual» pide dos pasos. */
  const botonPuertas = (etiqueta, ico, principalSi) => {
    if (falta.length) return principalSi ? bpp('borrador', '📝', 'Armar borrador', 'borrador') : bpg('borrador', '📝 Armar borrador', 'borrador');
    if (sinCambios) return principalSi ? '<button class="pri" data-ag="puertas-off" data-id="' + id + '" aria-disabled="true" aria-label="' + esc(etiqueta) + ': sin cambios desde la última revisión" title="Sin cambios desde la última revisión">' + ico + '<span class="ag-txt"> sin cambios desde la última revisión</span></button>' : '<button data-ag="puertas-off" data-id="' + id + '" aria-disabled="true" title="Sin cambios desde la última revisión">' + etiqueta + ' · sin cambios desde la última revisión</button>';
    return principalSi ? bpp('puertas', ico, etiqueta, 'puertas') : bpg('puertas', etiqueta, 'puertas');
  };
  const igual = sinCambios && !pesada ? (AG.confirmaIgual === i.id
    ? '<span class="aviso">¿Revisar igual? Gasta otra corrida de puertas. <button class="pri" data-ag="igual-ok" data-id="' + id + '">Sí, revisar igual</button> <button data-ag="igual-no" data-id="' + id + '">No</button></span>'
    : '<button data-ag="igual" data-id="' + id + '">Revisar igual</button>') : '';
  const rehacer = !falta.length ? bpg('borrador', '📝 Rehacer borrador', 'borrador') : '';
  /* «Producir video» solo con el borrador completo (el servidor lo vuelve a exigir) y pide confirmar el gasto en un segundo paso. */
  /* En historias, sin ninguna historia de video no hay qué producir (el servidor también lo rechaza). */
  const sinClips = (i.datos || {}).formato === 'historias' && !(Array.isArray(i.datos.placas) && i.datos.placas.some((p) => p && p.formatoVisual === 'video'));
  const video = !falta.length && !sinClips ? bpg('producir-video', '🎬 Producir video', 'producir-video') : '';
  let principal = '', resto = '';
  /* El flujo en 4 pasos: Armar borrador → Controlar → Aprobar (no publica). El botón principal es SIEMPRE el paso que toca;
     las diez puertas, rehacer, producir con IA y el resto viven en «Más». */
  const hayPlacas = hayPlacasDe(i);
  const verPieza = hayPlacas ? '<a class="btn" target="_blank" rel="noopener" href="/agencia/plantilla/' + esc(encodeURIComponent(i.id)) + '?visor=1" aria-label="Ver la pieza (se abre en una pestaña nueva)" title="Ver la pieza (se abre en una pestaña nueva)">👁<span class="ag-txt"> Ver la pieza</span></a>' : '';
  const sinCambiosControl = i.controlSinCambios === true;
  const paso = () => {
    if (falta.length) return bpp('borrador', '📝', 'Armar borrador', 'borrador');
    /* Con una tarea pesada corriendo, «Aprobar» sale apagado (el servidor también lo rechaza): un borrador o un control en vuelo
       reescribiría la pieza ya aprobada. */
    if (puedeAprobar(i)) return pesada ? '<button class="pri" data-ag="aprobar" data-id="' + id + '" aria-label="Aprobar (no publica)"' + dis + '>✅<span class="ag-txt"> Aprobar (no publica)</span></button>' : bp('aprobar', '✅', 'Aprobar (no publica)');
    if (sinCambiosControl) return '<button class="pri" data-ag="control-off" data-id="' + id + '" aria-disabled="true" aria-label="Controlar: sin cambios desde el último control" title="Sin cambios desde el último control">⏸<span class="ag-txt"> sin cambios desde el último control</span></button>';
    /* El control local frenó: lo que sigue es corregir las placas (gratis), no pagar otra corrida. */
    /* El botón dice QUÉ se confirma (números, tono, menores, privacidad) según lo que frenó. */
    /* Con una tarea corriendo, «Corregir» y «Lo revisé» salen con disabled REAL (corregir a mano mientras algo reescribe la idea se pisaría). «Lo revisé» sale siempre que el control local
       frena (todo freno es revisable: números, tono, menores, privacidad; el servidor lo marca `revisable`): es la salida gratis cuando la dirección confirma que está bien. */
    if (i.control && i.control.local === true && i.control.estado === 'frena') {
      const corregir = '<button class="pri" data-ag="corregir" data-id="' + id + '" aria-label="Corregir"' + (pesada ? DIS_OCUPADA : ' title="Corregir"') + '>✏️<span class="ag-txt"> Corregir</span></button>';
      const conf = queConfirma(i);
      const revisado = i.control.revisable === true ? '<button data-ag="revisado" data-id="' + id + '" aria-label="Lo revisé, está bien"' + (pesada ? DIS_OCUPADA : ' title="Confirmás que revisaste ' + esc(conf || 'estas placas') + ': levanta el freno, gratis. Si cambiás una placa o el brief, vuelve a frenar."') + '>✔<span class="ag-txt"> Lo revisé' + (conf ? ': ' + esc(conf) : ', está bien') + '</span></button>' : '';
      return corregir + revisado;
    }
    return bpp('control', '🔍', 'Controlar', 'control');
  };
  /* El control con IA ya no es el paso: es opcional y vive en «Más» (el local corre solo al armar el borrador). */
  const controlIA = !falta.length && i.control && i.control.local === true ? bpg('control', '🤖 Controlar con IA (opcional)', 'control') : '';
  const controlIgual = sinCambiosControl && !pesada && !falta.length ? '<button data-ag="control-forzar" data-id="' + id + '">Controlar igual</button>' : '';
  if (modo === 'nueva') { principal = paso() + verPieza; resto = aviso + controlIA + controlIgual + (falta.length ? '' : botonPuertas('Revisión completa (10 puertas)', '', false)) + igual + rehacer + video + completar + bEd('✏️ Modificar') + b('hablar', '💬 Pedir algo a un agente') + b('descartar', '🗑 Descartar (al banco)'); }
  else if (modo === 'curso') { principal = paso() + verPieza; resto = aviso + controlIA + controlIgual + completar + botonPuertas('🔁 Volver a pasar por las puertas', '🔁', false) + igual + (falta.length ? '' : selectorDesde(i)) + rehacer + video + bEd('✏️ Modificar') + b('hablar', '💬 Pedir algo a un agente') + b('descartar', '🗑 Descartar'); }
  else if (modo === 'banco') { principal = bp('restaurar', '↩️', 'Restaurar'); resto = b('hablar', '💬 Pedir algo a un agente'); }
  else if (modo === 'aprobada') {
    const enlPlantilla = '<a class="btn' + '" target="_blank" rel="noopener" href="/agencia/plantilla/' + esc(encodeURIComponent(i.id)) + '?visor=1">👁 Ver la pieza (plantilla)</a>';
    if (arch.length) {
      principal = arch.includes('carrusel.html') ? enlp('carrusel.html', '👁', 'Ver la pieza') : bpp('producir', '▶', 'Producir de nuevo', 'producir');
      resto = (hayPlacas ? enlPlantilla : '') + (arch.includes('copy.md') ? enl('copy.md', '📝 Copy') : '') + (arch.includes('notas.md') ? enl('notas.md', '🔎 Cómo se validó') : '') + (arch.includes('carrusel.html') ? bpg('producir', '🔁 Producir de nuevo', 'producir') : '');
    } else if (hayPlacas) {
      /* La pieza ya existe en la plantilla (gratis): «Producir con IA» es opcional y vive en «Más». */
      principal = verPieza.replace('class="btn"', 'class="btn pri"');
      resto = bpg('producir', '▶ Producir con IA (opcional)', 'producir');
    } else principal = bpp('producir', '▶', 'Producir la pieza', 'producir');
    resto += video + b('devolver', '↩️ Devolver a trabajo');
  }
  return { principal, resto };
}

/* Todo lo que no es el paso que toca vive en «Más» (cerrado por defecto; el estado abierto se recuerda en AG.pleg). */
function masDe(i, resto) {
  return '<details class="ag-pleg ag-mas" data-pleg="mas-' + esc(i.id) + '"' + abiertoSi('mas-' + i.id) + '><summary>Más</summary><div class="ag-btns">' + resto + '</div></details>';
}
function filaIdea(i, modo) {
  const d = i.datos || {}, p = Number(d.probabilidad);
  const abierta = AG.abiertas.has(i.id);
  const corre = AG.est.trabajos.some((t) => t.estado === 'corriendo' && t.idea === i.id);
  const bt = botonesDe(i, modo);
  const titulo = d.titulo || '';
  /* La línea de estado va SIEMPRE una vez: sobre la fila cerrada, o al principio del detalle si está abierta. */
  return '<div class="ag-fila1">' + (abierta ? '' : lineaEstado(i)) +
    '<div class="ag-lin"><button class="ag-tog" data-ag="tog" data-id="' + esc(i.id) + '" aria-expanded="' + abierta + '" aria-controls="ag-desp-' + esc(i.id) + '" title="' + esc(titulo) + '">' +
    (i.origen === 'direccion' ? '<span class="chip" title="Quién la propuso">' + esc(deQuien(i)) + '</span>' : '<span class="ag-rank">#' + esc(i.rank) + '</span>') + '<span class="ag-tit">' + esc(titulo) + '</span>' +
    (d.probabilidad != null && isFinite(p) ? '<span class="ag-prob" style="color:' + colorProb(p) + '" title="Probabilidad estimada de que funcione">' + p + ' %</span><span class="ag-mini" aria-hidden="true"><i style="width:' + Math.max(2, Math.min(100, p)) + '%;background:' + colorProb(p) + '"></i></span>' : '') +
    chipPuertasCorto(i) + (corre ? '<span title="Un agente trabaja en esta idea">⏳</span>' : '') + '</button>' +
    '<span class="ag-prin">' + bt.principal + '</span></div>' +
    (abierta ? '<div class="ag-desp" id="ag-desp-' + esc(i.id) + '">' + arribaDe(i) +
      (corre ? '<div class="aviso">⏳ Los agentes están trabajando en esta idea…</div>' : '') +
      completoDe(i, corre, '<p style="margin:0 0 6px">' + esc(d.dolor || '') + '</p>' + chipsPuertas(i) + propuestaDe(i) + notasDe(i, corre) +
      '<div class="tenue" style="font-size:13px">' + diaLindo(i.dia) + ' · ' + esc(d.formato || '') + (d.formato === 'historias' ? etiquetaHistorias(d) : '') + ' · ' + (conEjercicio(i) ? esc((d.ejercicio || {}).formato || '') : (d.formato === 'historias' ? '' : 'sin ejercicio')) + '</div>' +
      detalle(i) + referenciasDe(i) + videoDe(i)) + masDe(i, bt.resto) + '</div>' : '') + '</div>';
}

/* ------------------------- referencias de la dirección (imágenes, videos, links) -------------------------
   Todo texto de la dirección o del servidor pasa por esc(); los href salen del servidor (carpeta y nombre ya saneados) o de un link
   http(s) validado en el servidor, y aun así se vuelve a chequear acá. */
const urlRef = (r, nombre, cuadro) => '/agencia/referencias/' + encodeURIComponent(r.carpeta) + (cuadro ? '/cuadros/' : '/') + encodeURIComponent(nombre);
const mmss = (s) => { const n = Math.round(Number(s) || 0); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
const archivoDe = (r) => (r.tipo === 'archivo' ? r.archivo : (r.descarga && r.descarga.estado === 'lista' ? r.descarga.archivo || '' : ''));
/* El tipo de documento de una referencia: el que guardó el servidor o, si falta, el de la extensión del archivo (nunca de un link). */
const docDe = (r) => (r.tipo === 'archivo' && ['pdf', 'csv', 'xlsx'].includes(r.documento) ? r.documento : (String(archivoDe(r) || '').match(/.(pdf|csv|xlsx)$/i) || [])[1] || '').toLowerCase();
function miniRef(r) {
  const arch = archivoDe(r), v = r.video, doc = docDe(r);
  if (doc) return '<a class="ag-th" href="' + esc(urlRef(r, arch)) + '" target="_blank" rel="noopener" aria-label="Abrir ' + esc(r.nombre || arch) + '">📄<small>' + esc(doc.toUpperCase()) + '</small></a>';
  if (r.sheets) return '<span class="ag-th" aria-hidden="true">📊<small>Sheets</small></span>';
  if (!arch) return '<span class="ag-th" aria-hidden="true">🔗</span>';
  if (!v) return '<a href="' + esc(urlRef(r, arch)) + '" target="_blank" rel="noopener" aria-label="Abrir ' + esc(r.nombre || arch) + '"><img class="ag-th" loading="lazy" src="' + esc(urlRef(r, arch)) + '" alt="' + esc(r.nombre || arch) + '"></a>';
  const dur = v.duracion ? ' · ' + mmss(v.duracion) : '';
  const cuadro = (v.cuadros || [])[0];
  if (v.estado === 'listo' && cuadro) return '<a class="ag-th" href="' + esc(urlRef(r, arch)) + '" target="_blank" rel="noopener" aria-label="Ver el video"><img class="ag-th" loading="lazy" src="' + esc(urlRef(r, String(cuadro).split('/').pop(), true)) + '" alt="Primer cuadro del video"><small>▶' + esc(dur) + '</small></a>';
  const txt = v.estado === 'procesando' ? 'procesando…' : v.estado === 'sin-ffmpeg' ? 'sin ffmpeg' : 'error';
  return '<a class="ag-th" href="' + esc(urlRef(r, arch)) + '" target="_blank" rel="noopener" title="' + esc(v.error || '') + '">🎬<small>' + esc(txt + dur) + '</small></a>';
}
/* ctx: el id de la idea donde se pinta la tarjeta, o «bib» en la biblioteca (para que los ids del DOM no se repitan). */
function tarjetaRef(r, ctx, ideaId) {
  const id = esc(r.id), k = esc(ctx), nombre = r.tipo === 'link' ? r.url : (r.nombre || r.archivo);
  const etq = ETIQ_REF.map((e) => '<button class="ag-chico" data-ag="ref-etq" data-id="' + id + '" data-e="' + esc(e) + '" aria-pressed="' + ((r.etiquetas || []).includes(e)) + '">' + esc(e) + '</button>').join('');
  const des = r.descarga || {};
  const baja = r.tipo === 'link'
    ? (r.sheets ? '<span class="tenue">Google Sheets · queda como link, no se descarga</span>' : des.estado === 'bajando' ? '<span class="tenue">⏳ bajando el video…</span>' : des.estado === 'lista' ? '<span class="tenue">✓ descargado</span>' : '<button data-ag="ref-bajar" data-id="' + id + '" title="Baja el video con yt-dlp a esta PC (hasta 200 MB)">⬇ Descargar</button>' + (des.estado === 'error' ? ' <span class="tenue">' + esc(des.error || 'falló') + '</span>' : ''))
    : '';
  const doc = docDe(r);
  const enlace = r.tipo === 'link' ? (/^https?:\/\//i.test(String(r.url)) ? '<a href="' + esc(r.url) + '" target="_blank" rel="' + (r.sheets ? 'noopener noreferrer' : 'noopener') + '" style="color:var(--cel)">' + esc(r.url) + '</a>' : esc(r.url))
    : doc && r.archivo ? '<span class="tenue">' + esc(doc.toUpperCase()) + '</span> <a href="' + esc(urlRef(r, r.archivo)) + '" target="_blank" rel="noopener" style="color:var(--cel)">' + esc(nombre) + '</a>' : esc(nombre);
  const quitar = ideaId && r.biblioteca ? '<button data-ag="ref-desasociar" data-id="' + id + '" data-k="' + esc(ideaId) + '">Quitar de la idea</button>' : '<button data-ag="ref-borrar" data-id="' + id + '">' + (ctx === 'bib' ? 'Borrar de la biblioteca' : 'Quitar') + '</button>';
  const asociar = ctx === 'bib' ? '<div class="ag-asoc"><select id="ag-asoc-' + id + '" data-persist="1" aria-label="Idea a la que asociar">' + ideasAsociables().map((x) => '<option value="' + esc(x.id) + '">' + esc(String((x.datos || {}).titulo || x.id).slice(0, 60)) + '</option>').join('') + '</select><button data-ag="ref-asoc" data-id="' + id + '">Asociar a la idea</button></div>' + ((r.ideas || []).length ? '<span class="tenue" style="font-size:12px">Asociada a ' + r.ideas.length + (r.ideas.length === 1 ? ' idea' : ' ideas') + '</span>' : '') : '';
  return '<div class="ag-ref">' + miniRef(r) + '<div class="ag-ref-inf"><div>' + (r.sheets ? '<span class="tenue">Google Sheets</span> ' : r.tipo === 'link' ? '🔗 ' : '') + enlace + ' ' + baja + '</div>' +
    '<div class="ag-chips" role="group" aria-label="Etiquetas de la referencia">' + etq + '</div>' +
    '<label>Nota (qué te gusta de esta referencia)<textarea id="ag-rn-' + k + '-' + id + '" data-persist="1" maxlength="500" rows="2">' + esc(r.nota || '') + '</textarea></label>' +
    '<div class="ag-btns"><button data-ag="ref-nota" data-id="' + id + '" data-k="' + k + '">Guardar nota</button>' + quitar + '</div>' + asociar + '</div></div>';
}
function ideasAsociables() {
  const e = AG.est || {};
  return [].concat(e.ideasHoy || [], e.enCurso || [], e.anteriores || [], e.aprobadas || [], e.banco || []).filter((v, k, a) => a.findIndex((z) => z.id === v.id) === k);
}
function referenciasDe(i) {
  const idq = esc(i.id), errR = AG.errRef[i.id] ? '<div class="aviso error" role="alert">' + esc(AG.errRef[i.id]) + '</div>' : '';
  const usadas = Array.isArray(i.referenciasUsadas) && i.referenciasUsadas.length ? '<p><b>Qué toma el borrador de cada referencia</b></p><ul class="ag-placas">' + i.referenciasUsadas.map((x) => '<li><b style="display:inline;text-transform:none;font-size:inherit;color:inherit">' + esc(x.id) + '</b> · toma: ' + esc(x.toma || '—') + ' · NO toma: ' + esc(x.noToma || '—') + '</li>').join('') + '</ul>' : '';
  if (!refsAg()) return '<div class="ag-refs">' + (AG.est.errRefs ? '<div class="aviso error">No pude leer las referencias: ' + esc(AG.est.errRefs) + '</div>' : '') + '</div>';
  const todas = refsAg().referencias || [];
  const mias = todas.filter((r) => (r.ideas || []).includes(i.id));
  const bib = todas.filter((r) => r.biblioteca && !(r.ideas || []).includes(i.id));
  return '<div class="ag-refs" id="ag-refs-' + idq + '"><p><b>Referencias de la dirección · ' + mias.length + '</b></p>' + usadas +
    (mias.length ? mias.map((r) => tarjetaRef(r, i.id, i.id)).join('') : '<p class="tenue">Sin referencias todavía: subí imágenes, videos o documentos (PDF, CSV, XLSX), o pegá un link. Los agentes las miran antes de armar el borrador y de revisar el arte.</p>') + errR +
    '<label class="ag-subir">Subir imágenes, videos o documentos (PDF, CSV, XLSX) (hasta 10 archivos, 50 MB c/u)<input type="file" multiple accept="' + ACEPTA_REF + '" data-ag-subir="' + idq + '"></label>' +
    '<div class="ag-linkrow"><input id="ag-link-' + idq + '" data-persist="1" maxlength="500" placeholder="https://… (link de referencia)" aria-label="Link de referencia" autocomplete="off"><button data-ag="ref-link" data-id="' + idq + '">Agregar link</button></div>' +
    (bib.length ? '<div class="ag-asoc"><select id="ag-bib-' + idq + '" data-persist="1" aria-label="Referencia de la biblioteca">' + bib.map((r) => '<option value="' + esc(r.id) + '">' + esc(String(r.tipo === 'link' ? r.url : (r.nombre || r.archivo)).slice(0, 60)) + '</option>').join('') + '</select><button data-ag="ref-asoc-idea" data-id="' + idq + '">Asociar de la biblioteca</button></div>' : '') + '</div>';
}
function videoDe(i) {
  const v = i.video, fs = v && Array.isArray(v.archivos) ? v.archivos : [];
  if (!fs.length) return '';
  return '<div class="ag-video"><p><b>Video producido · ' + fechaCorta(v.fecha) + ' · nada se publicó</b></p>' + fs.map((f) => '<figure><video controls preload="metadata" src="/agencia/piezas/' + encodeURIComponent(i.id) + '/video/' + encodeURIComponent(f.ruta) + '"></video><figcaption class="tenue">' + esc(f.ruta) + (f.duracion ? ' · ' + esc(f.duracion) + ' s' : '') + (f.resolucion ? ' · ' + esc(f.resolucion) : '') + '</figcaption></figure>').join('') +
    ((v.pendientes || []).length ? '<ul class="ag-placas">' + v.pendientes.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '</div>';
}

/* «Proponer»: una idea propia de la dirección entra al mismo circuito (elegir → puertas → producir → aprobar). */
/* LA GUÍA DE LA IDEA (2026-12-24, la dirección: «un paso a paso para saber qué completar en cada parte»). Es el resumen de contenido/memoria/GUIA_IDEA.md:
   lo mismo que lee la Agencia antes de armar, así quien propone y quien arma siguen el mismo método. */
/* Cada paso: el campo, de qué trata, un ejemplo (el de la pieza modelo «Qué ves en 30 segundos») y, si se puede, el id del campo que el ejemplo completa
   (2026-12-24, la dirección: «un pequeño emoji que al tocarlo te diga la sugerencia y un ejemplo ya autocompletado»). `valor`: lo que toma un select. */
const GUIA_IDEA = [
  { k: 'Consigna', ayuda: 'De qué trata y qué tiene que entender el entrenador. Si es de una liga real, nombrá la liga y la zona: la Agencia saca los números del libro, no de la demo.', ej: 'Mostrar qué ves en los primeros 30 segundos al entrar a MotorStats: el resumen, los líderes, la tabla y el mapa de ataque y defensa.', campo: 'ag-p-consigna' },
  { k: 'Formato', ayuda: 'Carrusel para explicar paso a paso; reel para mostrar movimiento; historias para algo corto del día.', ej: 'Carrusel', campo: 'ag-p-formato', valor: 'carrusel' },
  { k: 'Mensaje', ayuda: 'UNA frase: lo que tiene que quedar dicho aunque nadie lea el resto.', ej: 'La primera pantalla te dice en 30 segundos dónde estás parado en la liga.', campo: 'ag-p-b-mensaje' },
  { k: 'Público', ayuda: 'A quién le hablás: entrenador de primera, asistente, coordinador de formativas.', ej: 'Entrenador o coordinador de un club amateur, con poco tiempo para analizar', campo: 'ag-p-b-publico' },
  { k: 'Tipo', ayuda: 'Táctica (con datos de una liga), plataforma (qué muestra MotorStats) o formativa (sin nombres ni caras de menores).', ej: 'Plataforma', campo: 'ag-p-b-tipo', valor: 'plataforma' },
  { k: 'Cierre', ayuda: 'Lo que tiene que hacer al final. La última placa lo usa.', ej: 'Pedí la demo y mirá tu liga en la portada', campo: 'ag-p-b-cta' },
  { k: 'Postura', ayuda: 'Tu mirada de entrenador, no datos: qué opinás y qué no querés que diga.', ej: 'Anotar más no es rendir más: quiero que se note esa diferencia. Que no parezca que la plataforma es solo para el scouting.', campo: 'ag-p-postura' },
  { k: 'Capturas', ayuda: 'Solo el panel, entero, sin la barra de la demo ni el menú lateral. En «qué mirar» contá el recorrido: primero el general, después cada bloque, y para qué sirve cada uno. Si hay varios pasos (abrir la campanita), decí el orden.', ej: 'tabla.png → primero la tabla entera, después el texto que explica cada zona, después cada zona del 1 al 17 y qué son las flechas (▲ verde subió, ▼ roja bajó, – gris igual). Para qué sirve: saber qué zona te jugás.' },
  { k: 'Después', ayuda: 'Armar borrador (unos 0,5 USD y 2 minutos) → Ver la pieza → corregí con el chat o el brief → Aprobar (no publica nada).' },
];
const guiaIdeaHtml = () => '<details class="ag-guia"><summary>📋 Cómo completar una idea, paso a paso</summary><ol>' + GUIA_IDEA.map((g) => '<li><b>' + esc(g.k) + ':</b> ' + esc(g.ayuda) + (g.ej ? ' <i class="tenue">Ej.: ' + esc(g.ej) + '</i>' : '') + '</li>').join('') + '</ol></details>';
/* El 💡 de cada campo: abre (sin repintar) la sugerencia y el ejemplo; «Usar el ejemplo» lo escribe en el campo, que se puede seguir editando. */
const ayuda = (k) => {
  const n = GUIA_IDEA.findIndex((x) => x.k === k), g = GUIA_IDEA[n];
  if (!g) return '';
  return ' <button type="button" class="ag-tip" data-ag="tip" data-k="' + n + '" aria-expanded="false" aria-controls="ag-tip-' + n + '" aria-label="Qué va en ' + esc(k) + ' y un ejemplo">💡</button>' +
    '<span class="ag-ayuda" id="ag-tip-' + n + '" hidden>' + esc(g.ayuda) + (g.ej ? '<span class="ag-ej"><b>Ejemplo:</b> ' + esc(g.ej) + '</span>' : '') +
    (g.campo ? '<button type="button" class="ag-chico" data-ag="tip-usar" data-k="' + n + '">Usar el ejemplo</button>' : '') + '</span>';
};
function formProponer() {
  if (!AG.proponiendo) return '';
  return '<form id="ag-prop" onsubmit="return false" aria-label="Proponer una idea">' + guiaIdeaHtml() + '<label>Título (opcional)<input id="ag-p-titulo" maxlength="120" autocomplete="off"></label>' +
    '<label>Consigna (de qué querés que trate)' + ayuda('Consigna') + '<textarea id="ag-p-consigna" maxlength="1500" rows="3" required></textarea></label>' +
    '<label>Formato' + ayuda('Formato') + '<select id="ag-p-formato"><option value="carrusel">Carrusel</option><option value="reel">Reel</option><option value="ambos">Ambos</option><option value="historias">Historias</option></select></label>' +
    /* Solo con formato «Historias»: la UI lo muestra al elegirlo (change) y el servidor ignora el tipo con otro formato. */
    '<label id="ag-p-tipo-l" hidden>Tipo de historia<select id="ag-p-tipo"><option value="nutricion">Nutrición</option><option value="venta">Venta</option><option value="conexion">Conexión</option></select></label>' +
    '<label id="ag-p-ej-l" class="ag-check"><input type="checkbox" id="ag-p-ej" checked> Incluir ejercicio sugerido</label>' +
    '<div class="ag-brief-f"><b>Brief (opcional): lo que pide la dirección manda sobre lo que arme el agente</b>' +
    '<label>Mensaje: qué tiene que quedar dicho' + ayuda('Mensaje') + '<textarea id="ag-p-b-mensaje" maxlength="200" rows="2"></textarea></label>' +
    '<label>Público' + ayuda('Público') + '<input id="ag-p-b-publico" maxlength="120" autocomplete="off"></label>' +
    '<label>Tipo' + ayuda('Tipo') + '<select id="ag-p-b-tipo">' + TIPOS_BRIEF_UI.map((t) => '<option value="' + esc(t[0]) + '">' + esc(t[1]) + '</option>').join('') + '</select></label>' +
    '<label>Cierre (la última placa lo usa)' + ayuda('Cierre') + '<input id="ag-p-b-cta" maxlength="120" autocomplete="off"></label></div>' +
    '<label>Tu postura (opcional)' + ayuda('Postura') + '<textarea id="ag-p-postura" maxlength="800" rows="2"></textarea></label>' +
    '<label>Referencias (opcional, una por línea, hasta 10: links o rutas; no se abren desde acá)<textarea id="ag-p-refs" rows="3"></textarea></label>' +
    '<label>Imágenes, videos o documentos (PDF, CSV, XLSX) de referencia (opcional, hasta 10, 50 MB c/u)' + ayuda('Capturas') + '<input type="file" id="ag-p-archivos" multiple accept="' + ACEPTA_REF + '"></label>' +
    (AG.propArchivos.length ? '<ul class="ag-archivos">' + AG.propArchivos.map((f, k) => '<li>' + esc(f.name) + ' <span class="tenue">(' + Math.max(1, Math.round(f.size / 1024)) + ' KB)</span> <button type="button" class="ag-chico" data-ag="prop-quitar" data-k="' + k + '" aria-label="Quitar ' + esc(f.name) + '">✕</button><label class="ag-cap-q">Qué mirar en esta captura<input id="ag-p-cap-' + k + '" maxlength="160" autocomplete="off" value="' + esc((AG.propQue || {})[f.name] || '') + '" data-cap-nombre="' + esc(f.name) + '"></label></li>').join('') + '</ul>' : '') +
    '<label>Links de referencia para guardar (opcional, uno por línea, hasta 10; después se pueden bajar con yt-dlp)<textarea id="ag-p-links" rows="3"></textarea></label>' +
    (AG.errProp ? '<div class="aviso error" role="alert">' + esc(AG.errProp) + '</div>' : '') +
    '<div class="ag-btns"><button type="button" class="pri" data-ag="proponer-enviar">Proponer</button><button type="button" data-ag="proponer-cerrar">Cancelar</button></div></form>';
}

function panelIdeas(e) {
  const cuentas = {}; AG_VISTAS.forEach(([v]) => { cuentas[v] = listaDeVista(e, v).lista.length; });
  if (AG.vista !== 'hoy' && !cuentas[AG.vista]) AG.vista = 'hoy';
  const tabs = AG_VISTAS.filter(([v]) => v === 'hoy' || cuentas[v]).map(([v, t]) => '<button data-ag="vista" data-v="' + v + '" aria-pressed="' + (AG.vista === v) + '">' + t + ' · ' + cuentas[v] + '</button>').join('');
  const { lista, modo } = listaDeVista(e, AG.vista);
  const vis = AG.verTodas ? lista : lista.slice(0, AG_TOPE);
  const intro = AG.vista === 'aprobadas' ? '<p class="tenue" style="margin:0 0 8px">Al aprobar, los agentes producen la pieza solos (tarda unos minutos). No se publica ni se programa nada: la revisás acá y la publicás vos.</p>' : AG.vista === 'banco' ? '<p class="tenue" style="margin:0 0 8px">Lo que descartás no se pierde: queda acá para cuando las ideas nuevas no funcionen.</p>' : '';
  const vacio = AG.vista === 'hoy' ? (e.ideasHoy.length ? 'Ya resolviste todas las ideas de hoy.' : 'Sin ideas todavía.') + ' Las de mañana llegan solas.' : 'Nada en esta lista.';
  return '<div class="card ag-card" id="ag-ideas"><h3>Ideas</h3><div class="ag-chips" role="group" aria-label="Qué ideas ver">' + tabs + '</div>' +
    (AG.vista === 'hoy' ? '<div class="ag-btns" style="margin:0 0 8px"><button class="ag-chico" data-ag="proponer-abrir" aria-expanded="' + AG.proponiendo + '">＋ Proponer una idea</button></div>' + formProponer() : '') + intro +
    (vis.length ? vis.map((i) => filaIdea(i, modo)).join('') : '<p class="tenue">' + vacio + '</p>') +
    (lista.length > vis.length ? '<button class="ag-chico" data-ag="vermas" style="margin-top:8px">Ver ' + (lista.length - vis.length) + ' más</button>' : '') + '</div>';
}

/* UNA fila por decisión: chip + pregunta COMPLETA (multilínea, sin ellipsis) en la columna principal. La recomendación y los
   botones Sí / No / Después viven al desplegar: con 23 decisiones, mostrar todo junto era una cascada. */
const AG_TOPE_DEC = 5;
/* Decisiones respondidas «si» o «no» cuya respuesta OK ya llegó: se ocultan aunque el AG.est vigente (porque la respuesta quedó vieja
   frente a otra mutación en vuelo) todavía las traiga pendientes; si no, volvían con los botones activos y se podían responder dos veces.
   «despues» NO entra: la decisión sigue pendiente en el servidor. */
const decVisibles = (e) => e.decisiones.filter((d) => !AG.respondidas.has(d.id));
/* Con un estado del servidor: se sueltan las que ya no vienen y, sin mutaciones vivas, también las que siguen (manda el servidor). */
function podarRespondidas(e, soloAusentes) {
  const vienen = new Set(e.decisiones.map((d) => d.id));
  AG.respondidas.forEach((id) => { if (!vienen.has(id) || (!soloAusentes && AG.vivas === 0)) AG.respondidas.delete(id); });
}
function panelDecisiones(e) {
  const todas = decVisibles(e);
  const vis = AG.verDec ? todas : todas.slice(0, AG_TOPE_DEC);
  const fila = (d) => {
    const clave = 'd' + d.id, ab = AG.abiertas.has(clave), idd = esc(d.id), dis = AG.enVuelo.has(d.id) ? ' aria-disabled="true"' : '';
    return '<div class="ag-fila1"' + (dis ? ' aria-busy="true"' : '') + '><div class="ag-lin ag-lin-dec"><button class="ag-tog" data-ag="tog" data-id="' + esc(clave) + '" aria-expanded="' + ab + '" aria-controls="ag-desp-' + esc(clave) + '"><span class="chip">' + esc(d.tipo) + '</span><span class="ag-tit-dec">' + esc(d.texto) + '</span></button></div>' +
      (ab ? '<div class="ag-desp" id="ag-desp-' + esc(clave) + '">' + (d.recomendacion ? '<div class="tenue">Recomendación de los agentes: ' + esc(d.recomendacion) + '</div>' : '') +
        '<div class="ag-btns"><button class="pri" data-ag="decidir" data-id="' + idd + '" data-r="si"' + dis + '>Sí</button><button data-ag="decidir" data-id="' + idd + '" data-r="no"' + dis + '>No</button><button data-ag="decidir" data-id="' + idd + '" data-r="despues"' + dis + '>Después</button></div></div>' : '') + '</div>';
  };
  return '<div class="card ag-card ag-decide" id="ag-decisiones"><h3 id="ag-dec-tit" tabindex="-1">Decisiones para vos <span class="chip">' + todas.length + '</span></h3>' +
    (vis.length ? vis.map(fila).join('') : '<p class="tenue">No hay decisiones pendientes.</p>') +
    (todas.length > vis.length ? '<button class="ag-chico" data-ag="vermasdec" style="margin-top:8px">Ver ' + (todas.length - vis.length) + ' más</button>' : '') + '</div>';
}

function filaTrabajo(t) {
  const e = AG.est;
  return '<tr><td>' + (t.estado === 'corriendo' ? '⏳' : t.estado === 'listo' ? '✅' : '⚠️') + ' <b>' + esc(t.tipo === 'puertas' ? 'Puertas' : t.tipo === 'borrador' ? 'Borrador' : t.tipo === 'produccion' ? 'Producción' : t.tipo === 'video' ? 'Video' : t.tipo === 'control' ? 'Control' : t.tipo === 'aprender' ? 'Aprendizaje' : t.tipo === 'rutina' ? 'Rutina diaria' : (e.agentes[t.agente] || 'Agente')) + '</b></td><td class="chica">' + fechaCorta(t.inicio) + '</td><td class="chica">' + esc(t.estado === 'corriendo' ? 'trabajando…' : (t.error || t.resumen || 'listo')) + '</td></tr>';
}
function panelTrabajos(e) {
  const todos = e.trabajos.slice().reverse(); // el servidor los entrega del más viejo al más nuevo
  const tabla = (xs) => '<div class="scroll"><table class="ag-tabla"><tbody>' + xs.map(filaTrabajo).join('') + '</tbody></table></div>';
  return '<div class="card ag-card"><h3>Trabajos de los agentes <span class="chip">' + todos.length + '</span></h3>' +
    (todos.length ? tabla(todos.slice(0, 5)) + (todos.length > 5 ? '<details class="ag-pleg" data-pleg="trab-resto"' + abiertoSi('trab-resto') + '><summary>Ver los otros ' + (todos.length - 5) + '</summary>' + tabla(todos.slice(5)) + '</details>' : '') : '<p class="tenue">Ningún agente trabajó todavía.</p>') + '</div>';
}

/* Clave estable del hallazgo: tipo + título sin tildes ni signos. Por índice, un hallazgo nuevo corría la lista y abría otro. */
const claveHallazgo = (x) => 'h-' + String((x.tipo || '') + ' ' + (x.titulo || '')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/* El href sale de un texto que escribió un agente leyendo la web: solo http(s). Con «javascript:» el clic ejecutaría código en la página. */
const enlaceSeguro = (u) => (/^https?:\/\//i.test(String(u)) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener" style="color:var(--cel)">abrir</a>' : '<span class="tenue" title="No es un enlace web">' + esc(u) + '</span>');

function panelHallazgos(e) {
  const pasa = (x, f) => f === 'todos' || x.tipo === f || (f === 'alta' && x.relevancia === 'alta');
  const chips = AG_FILTROS.map(([v, t]) => '<button data-ag="filtro" data-f="' + v + '" aria-pressed="' + (AG.filtro === v) + '">' + t + ' · ' + e.hallazgos.filter((x) => pasa(x, v)).length + '</button>').join('');
  const hall = e.hallazgos.map((x, k) => ({ x, k })).filter((o) => pasa(o.x, AG.filtro));
  const fila = (o) => {
    const x = o.x, clave = claveHallazgo(o.x), ab = AG.abiertas.has(clave);
    return '<div class="ag-fila1"><div class="ag-lin"><button class="ag-tog" data-ag="tog" data-id="' + clave + '" aria-expanded="' + ab + '" aria-controls="ag-desp-' + clave + '" title="' + esc(x.titulo) + '"><span class="chip ' + (x.relevancia === 'alta' ? 'id' : '') + '">' + esc(x.tipo) + '</span><span class="ag-tit">' + esc(x.titulo) + '</span></button></div>' +
      (ab ? '<div class="ag-desp" id="ag-desp-' + clave + '"><div style="font-size:14px">' + esc(x.detalle) + '</div>' + (x.accionSugerida ? '<div class="aviso" style="font-size:13px">➜ ' + esc(x.accionSugerida) + '</div>' : '') +
        '<div class="tenue" style="font-size:12px">' + esc(x.fuente || '') + (x.fecha ? ' · ' + esc(x.fecha) : '') + (x.url ? ' · ' + enlaceSeguro(x.url) : '') + '</div></div>' : '') + '</div>';
  };
  return '<div class="card ag-card"><h3>Qué encontraron hoy <span class="chip">' + e.hallazgos.length + '</span></h3><div class="ag-chips" role="group" aria-label="Filtrar hallazgos">' + chips + '</div>' +
    (hall.length ? hall.map(fila).join('') : '<p class="tenue">Nada para mostrar con este filtro.</p>') +
    (e.noPudeVer.length ? '<details class="ag-pleg" data-pleg="nopude"' + abiertoSi('nopude') + '><summary>Lo que no pudieron ver (' + e.noPudeVer.length + ')</summary><ul>' + e.noPudeVer.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></details>' : '') + '</div>';
}

/* «Mi criterio»: las reglas vigentes (con interruptor) y, aparte, el historial de decisiones y respuestas. Todo por mutar(). */
function filaRegla(r) {
  const id = esc(r.id), ed = AG.editandoRegla === r.id, bo = AG.borrandoRegla === r.id;
  if (ed) {
    return '<div class="ag-regla"><label style="flex:1 1 100%">Editar la regla<textarea id="ag-c-ed-' + id + '" maxlength="600" rows="3">' + esc(r.texto) + '</textarea></label>' +
      '<button class="pri" data-ag="crit-guardar" data-id="' + id + '">Guardar</button><button data-ag="crit-cancelar" data-id="' + id + '">Cancelar</button></div>';
  }
  return '<div class="ag-regla' + (r.activa ? '' : ' off') + '"><button data-ag="crit-tog" data-id="' + id + '" aria-pressed="' + !!r.activa + '" aria-label="Regla: ' + esc(String(r.texto == null ? "" : r.texto).slice(0, 60)) + '" title="' + (r.activa ? 'Activa: se desactiva con un clic' : 'Desactivada: se activa con un clic') + '">' + (r.activa ? '● Activa' : '○ Inactiva') + '</button>' +
    '<span class="ag-regla-t">' + esc(r.texto) + '</span>' +
    (bo ? '<span class="aviso">¿Borrar esta regla? <button class="pri" data-ag="crit-borrar-ok" data-id="' + id + '">Sí, borrar</button> <button data-ag="crit-borrar-no" data-id="' + id + '">No</button></span>'
      : '<button data-ag="crit-ed" data-id="' + id + '">Editar</button><button data-ag="crit-borrar" data-id="' + id + '">Borrar</button>') + '</div>';
}
function panelCriterio(e) {
  const reglas = (e.criterio && e.criterio.reglas) || [], hist = e.historial || e.instrucciones || [];
  const act = reglas.filter((r) => r.activa).length;
  return '<details class="ag-pleg ag-card card" id="ag-criterio" data-pleg="criterios"' + abiertoSi('criterios') + '><summary>Mi criterio · ' + act + ' activas de ' + reglas.length + '</summary>' +
    '<p class="tenue" style="margin-top:0">Las reglas activas llegan a todos los agentes y a la rutina diaria, y mandan sobre cualquier otra pauta si chocan.</p>' +
    (reglas.length ? reglas.map(filaRegla).join('') : '<p class="tenue">No hay reglas vigentes.</p>') +
    '<label style="margin-top:8px">Agregar una regla<textarea id="ag-c-nueva" maxlength="600" rows="2" placeholder="Ej.: Nunca más de una cifra grande por placa."></textarea></label>' +
    '<div class="ag-btns"><button class="pri" data-ag="crit-agregar">Agregar la regla</button></div></details>' +
    '<details class="ag-pleg ag-card card" data-pleg="historial"' + abiertoSi('historial') + '><summary>Historial de decisiones y respuestas · ' + hist.length + '</summary>' +
    (hist.length ? hist.map((x, k) => '<div class="ag-trab"><span class="tenue">' + fechaCorta(x.cuando) + ' · ' + esc(x.de) + '</span> — ' + esc(x.texto) +
      (x.de === 'dirección' ? ' <button class="ag-chico" data-ag="crit-conv" data-k="' + k + '">Convertir en regla</button>' : '') + '</div>').join('') : '<p class="tenue">Todavía no hay historial.</p>') + '</details>';
}

/* El panel de Aprendizaje: cuánto corrigió la dirección desde la última destilación, el botón que lo destila y las reglas que propone el director. Nada entra al criterio sin Aceptar. */
function panelAprendizaje(e) {
  const a = e.aprendizaje || { correcciones: 0, descartes: 0, aprobadas: 0, pendientes: 0, propuestas: [], nuevasDesdeDestilacion: 0 };
  const prop = Array.isArray(a.propuestas) ? a.propuestas : [];
  const corre = (e.trabajos || []).some((t) => t.estado === 'corriendo' && t.tipo === 'aprender') || AG.enVuelo.has('aprender');
  return '<details class="ag-pleg ag-card card" id="ag-aprende" data-pleg="aprende"' + abiertoSi('aprende') + '><summary>Aprendizaje · ' + esc(a.nuevasDesdeDestilacion) + ' novedades' + (prop.length ? ' · ' + prop.length + ' regla(s) por decidir' : '') + '</summary>' +
    '<p class="tenue" style="margin-top:0">Cada corrección, descarte y aprobación tuya vuelve como contexto a los agentes. «Aprender» le pide al director que destile reglas generales: quedan acá pendientes y no tocan «Mi criterio» hasta que las aceptes.</p>' +
    '<p>' + esc(a.correcciones) + ' correcciones · ' + esc(a.descartes) + ' descartes · ' + esc(a.aprobadas) + ' aprobadas registradas.</p>' +
    '<div class="ag-btns"><button class="pri" data-ag="aprender"' + (corre ? ' disabled title="Ya se está destilando: esperá que termine"' : '') + '>🧠 Aprender de lo corregido</button></div>' +
    (AG.avisoAprender ? '<p class="tenue" role="status">' + esc(AG.avisoAprender) + '</p>' : '') +
    prop.map((p) => '<div class="ag-regla"><span class="ag-regla-t">' + esc(p.texto) + (p.porQue ? '<br><small class="tenue">Por qué: ' + esc(p.porQue) + '</small>' : '') + (p.evidencia ? '<br><small class="tenue">Evidencia: ' + esc(p.evidencia) + '</small>' : '') + '</span>' +
      '<button class="pri" data-ag="apr-aceptar" data-id="' + esc(p.id) + '">Aceptar</button><button data-ag="apr-rechazar" data-id="' + esc(p.id) + '">Rechazar</button></div>').join('') + '</details>';
}
/* Cerrados por defecto: son consulta, no decisión. Solo se abren si el usuario los abrió (AG.pleg) o si pidió hablar desde una fila. */
function plegables(e) {
  const todas = e.ideasHoy.concat(e.enCurso, e.anteriores, e.banco).filter((v, k, a) => a.findIndex((z) => z.id === v.id) === k);
  const cs = AG.consumo || [];
  return '<details class="ag-pleg ag-card card" id="ag-hablar" data-pleg="hablar"' + abiertoSi('hablar') + '><summary>Hablar con los agentes</summary><p class="tenue" style="margin-top:0">Pedile, recomendá o corregí. El agente responde con criterio de su rol y, si propone un cambio, vos decidís si lo aplicás. No publican nada.</p>' +
    '<div class="grilla"><label>Agente<select id="ag-agente">' + Object.keys(e.agentes).map((k) => '<option value="' + k + '">' + esc(e.agentes[k]) + '</option>').join('') + '</select></label>' +
    '<label>Sobre qué idea<select id="ag-sobre"><option value="">Ninguna en particular</option>' + todas.map((i) => '<option value="' + esc(i.id) + '">' + (i.origen === 'direccion' ? esc(deQuien(i)) : '#' + i.rank) + ' · ' + esc(String((i.datos || {}).titulo || '').slice(0, 70)) + '</option>').join('') + '</select></label></div>' +
    '<label style="margin-top:8px">Qué querés<textarea id="ag-texto" maxlength="1500" placeholder="Ej.: Revisá si esta idea no expone a ningún club cliente. / Proponé otro juego reducido. / Recomiendo que la serie arranque con el reloj de posesión."></textarea></label>' +
    '<div class="ag-btns"><button class="pri" data-ag="enviar">Enviar al agente</button><button data-ag="instruccion" title="Se suma a «Mi criterio» como regla vigente: llega a todos los agentes y a la rutina diaria">📌 Dejar como regla vigente</button></div></details>' + panelAprendizaje(e) + panelCriterio(e) + panelBiblioteca() + panelPerfiles() +
    '<details class="ag-pleg ag-card card" data-pleg="consumo"' + abiertoSi('consumo') + '><summary>Consumo de la rutina (plan de Claude)</summary>' + (cs.length ? cs.map((c) => '<div class="ag-fila"><b>' + esc(c.fecha) + '</b> · ' + esc(c.tipo) + ' · ' + esc(c.modelo || '') + ' · ' + Math.round((Number(c.entrada || 0) + Number(c.cacheLeido || 0) + Number(c.cacheEscrito || 0) + Number(c.salida || 0)) / 1000) + ' mil tokens · ' + Math.round(Number(c.segundos || 0) / 60) + ' min</div>').join('') : '<p>Todavía no hay corridas registradas con el ejecutor nuevo.</p>') + '<p style="margin:6px 0 0">Sola corre una vez por día (la semanal, los lunes). Repetirla el mismo día pide confirmación.</p></details>' +
    '<details class="ag-pleg ag-card card" data-pleg="informes"' + abiertoSi('informes') + '><summary>Informes completos · ' + e.informes.length + '</summary>' + (e.informes.length ? '<p class="tenue" style="font-size:12px">En contenido/vigilancia/: ' + e.informes.map(esc).join(' · ') + '</p>' : '<p class="tenue">Sin informes todavía.</p>') + '</details>';
}

/* La biblioteca general (referencias que sirven para varias ideas) y los perfiles que los agentes tienen en cuenta. Cerrados por defecto. */
function panelBiblioteca() {
  if (!refsAg()) return AG.est.errRefs ? '<div class="aviso error">No pude leer las referencias: ' + esc(AG.est.errRefs) + '</div>' : '';
  const bib = (refsAg().referencias || []).filter((r) => r.biblioteca);
  return '<details class="ag-pleg ag-card card ag-refs" id="ag-biblioteca" data-pleg="biblioteca"' + abiertoSi('biblioteca') + '><summary>Biblioteca de referencias · ' + bib.length + '</summary>' +
    '<p class="tenue" style="margin-top:0">Material que sirve para más de una idea. Subilo una vez, ponele etiquetas y una nota, y asocialo a las ideas que quieras. Se queda en esta PC: nada se publica.</p>' +
    (bib.length ? bib.map((r) => tarjetaRef(r, 'bib', null)).join('') : '<p class="tenue">La biblioteca está vacía.</p>') +
    (AG.errRef._biblioteca ? '<div class="aviso error" role="alert">' + esc(AG.errRef._biblioteca) + '</div>' : '') +
    '<label class="ag-subir">Subir imágenes, videos o documentos (PDF, CSV, XLSX) (50 MB c/u)<input type="file" multiple accept="' + ACEPTA_REF + '" data-ag-subir="_biblioteca"></label>' +
    '<div class="ag-linkrow"><input id="ag-link-bib" data-persist="1" maxlength="500" placeholder="https://… (link de referencia)" aria-label="Link para la biblioteca" autocomplete="off"><button data-ag="ref-link" data-id="_biblioteca">Agregar link</button></div></details>';
}
function panelPerfiles() {
  if (!refsAg()) return '';
  const pf = refsAg().perfiles || [];
  return '<details class="ag-pleg ag-card card" id="ag-perfiles" data-pleg="perfiles"' + abiertoSi('perfiles') + '><summary>Perfiles a tener en cuenta · ' + pf.length + '</summary>' +
    '<p class="tenue" style="margin-top:0">Cuentas de referencia que los agentes consideran al armar el borrador y revisar el arte.' + (refsAg().perfilesPorDefecto ? ' Hoy es la lista fija de la rutina de Instagram: la primera vez que la cambies queda guardada acá.' : '') + '</p>' +
    (pf.length ? pf.map((x) => '<div class="ag-regla"><span class="ag-regla-t">@' + esc(x.usuario) + (x.nota ? ' <span class="tenue">· ' + esc(x.nota) + '</span>' : '') + (refsAg().perfilesPorDefecto ? ' <span class="chip">lista fija</span>' : '') + '</span>' +
      '<button data-ag="perfil-nota" data-id="' + esc(x.usuario) + '">Nota</button><button data-ag="perfil-baja" data-id="' + esc(x.usuario) + '">Quitar</button></div>').join('') : '<p class="tenue">No hay perfiles.</p>') +
    '<div class="ag-perfil-alta"><input id="ag-perfil-u" data-persist="1" maxlength="31" placeholder="@usuario" aria-label="Usuario del perfil" autocomplete="off"><input id="ag-perfil-n" data-persist="1" maxlength="200" placeholder="Nota (opcional)" aria-label="Nota del perfil" autocomplete="off"><button class="pri" data-ag="perfil-alta">Agregar el perfil</button></div></details>';
}

function kpiAg(v, titulo, n, extra, activo) {
  return '<button class="ag-kpi' + (n ? ' hay' : '') + '" data-ag="kpi" data-v="' + v + '" aria-pressed="' + activo + '"><b>' + n + '</b><span>' + titulo + '</span>' + (extra ? '<small>' + esc(extra) + '</small>' : '') + '</button>';
}

/* El polling de 4 s repinta con innerHTML: sin esto se perdía lo que el usuario estaba escribiendo, las selecciones y el foco.
   El «desde» de cada idea se guarda SOLO si el usuario lo eligió (AG.desdeElegido, por el evento change): si no, se congelaba la
   sugerencia vieja (P1) cuando las puertas avanzaban y la sugerida pasaba a P3. */
const escCss = (x) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(x) : String(x).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c));
function selectorDeFoco(el) {
  if (!el || !el.dataset) return '';
  if (el.id) return '#' + escCss(el.id);
  if (el.dataset.agDesde) return '[data-ag-desde="' + el.dataset.agDesde + '"]';
  if (!el.dataset.ag) return '';
  return '[data-ag="' + el.dataset.ag + '"]' + ['id', 'v', 'f', 'r', 'e', 'k', 'n'].filter((k) => el.dataset[k]).map((k) => '[data-' + k + '="' + el.dataset[k] + '"]').join('');
}
/* Un valor solo se restaura si la opción sigue existiendo: si no, el select quedaba en blanco y mandaba desde = ''. */
const tieneOpcion = (el, v) => !el.options || Array.prototype.some.call(el.options, (o) => o.value === v);
function guardarForm() {
  const act = document.activeElement;
  const g = { campos: {}, foco: selectorDeFoco(act), sel: null };
  ['ag-texto', 'ag-sobre', 'ag-agente', 'ag-c-nueva', 'ag-p-titulo', 'ag-p-consigna', 'ag-p-formato', 'ag-p-tipo', 'ag-p-postura', 'ag-p-refs', 'ag-p-links'].concat(AG.editandoRegla ? ['ag-c-ed-' + AG.editandoRegla] : []).forEach((id) => { const el = $(id); if (el) g.campos[id] = el.value; });
  /* Notas, links y selects de referencias/perfiles: marcados con data-persist, también sobreviven al repintado del polling. */
  document.querySelectorAll('#ag-raiz [data-persist]').forEach((el) => { if (el.id) g.campos[el.id] = el.value; });
  /* El editor de placas: solo lo que el usuario TOCÓ (distinto del valor con que se pintó). Si no, un control que corrige una placa
     quedaría pisado por el valor viejo del campo. */
  document.querySelectorAll('#ag-raiz [data-ped]').forEach((el) => { if (el.id && el.value !== el.defaultValue) g.campos[el.id] = el.value; });
  const ej = $('ag-p-ej'); if (ej) g.ej = ej.checked; /* un checkbox no se guarda por .value */
  if (act && act.id === 'ag-texto' && act.selectionStart != null) g.sel = [act.selectionStart, act.selectionEnd];
  return g;
}
function restaurarForm(g) {
  Object.keys(g.campos).forEach((id) => { const el = $(id); if (el && tieneOpcion(el, g.campos[id])) el.value = g.campos[id]; });
  document.querySelectorAll('select[data-ag-desde]').forEach((el) => { const v = AG.desdeElegido[el.dataset.agDesde]; if (v != null && tieneOpcion(el, v)) el.value = v; });
  /* El `hidden` del tipo no es un valor: el HTML nuevo lo trae oculto y hay que alinearlo con el formato ya restaurado. */
  const f = $('ag-p-formato'), l = $('ag-p-tipo-l'); if (f && l) l.hidden = f.value !== 'historias';
  const ej = $('ag-p-ej'), lej = $('ag-p-ej-l');
  if (ej && g.ej != null) ej.checked = g.ej;
  if (f && lej) lej.hidden = f.value === 'historias'; /* en historias no hay ejercicio */
}

function pintarAgencia(foco) {
  const guardado = guardarForm();
  const e = AG.est, nd = e.necesitaTuDecision;
  const resumen = e.resumen || (e.dia ? '' : 'Todavía no hay un informe estructurado. Corré la rutina para generar las primeras 5 ideas.');
  const frenan = e.enCurso.filter((i) => i.frenaEn).length;
  const h = '<div class="ag-barra1"><b>Agencia' + (e.dia ? ' · ' + esc(diaLindo(e.dia).slice(0, 5)) : '') + '</b><span class="ag-resumen" title="' + esc(resumen) + '">' + esc(resumen) + '</span>' +
    '<button class="ag-chico" data-ag="recargar">↻ Recargar</button><button class="pri ag-chico" data-ag="correr" title="Corre la rutina completa ahora (tarda unos 15 a 25 minutos). Sola corre todos los días a las 8:06.">▶ Correr la rutina</button></div>' +
    '<div class="ag-kpis">' + kpiAg('hoy', 'Ideas por elegir', nd.ideas, '', AG.vista === 'hoy') + kpiAg('decisiones', 'Decisiones', Math.max(0, nd.decisiones - (e.decisiones.length - decVisibles(e).length)), '', false) +
      kpiAg('curso', 'En trabajo', e.enCurso.length, frenan ? frenan + (frenan === 1 ? ' frena en una puerta' : ' frenan en una puerta') : '', AG.vista === 'curso') + kpiAg('p11', 'Por aprobar (P11)', nd.p11, '', false) + '</div>' +
    '<div class="ag-grilla"><div class="ag-princ">' + panelIdeas(e) + panelDecisiones(e) + '</div><div class="ag-lado">' + panelTrabajos(e) + panelHallazgos(e) + '</div></div>' +
    '<div class="ag-abajo">' + plegables(e) + '</div>';
  /* Reasignar innerHTML recrea el iframe de la vista previa (recarga, parpadeo, pierde el scroll). Si nada cambió desde el último
     pintado y hay una vista previa, no se toca el DOM: la pieza solo se recarga cuando cambia el HTML (o sea, la idea). */
  const sinCambioVisible = h === AG.htmlPrevio && h.indexOf('<iframe') !== -1;
  AG.htmlPrevio = h;
  if (!sinCambioVisible) {
    $('ag-raiz').innerHTML = h;
    restaurarForm(guardado);
    document.querySelectorAll('#ag-raiz details[data-pleg]').forEach((d) => d.addEventListener('toggle', () => { d.open ? AG.pleg.add(d.dataset.pleg) : AG.pleg.delete(d.dataset.pleg); }));
  }
  /* Repintar destruye el botón apretado: el foco vuelve al equivalente en vez de caer en el body. */
  const aFoco = foco || guardado.foco;
  if (aFoco) {
    try {
      const el = document.querySelector(aFoco);
      if (el) { el.focus(); if (!foco && guardado.sel && el.setSelectionRange) el.setSelectionRange(guardado.sel[0], guardado.sel[1]); }
    } catch (_) { /* un selector inválido no puede cortar el polling */ }
  }
}

function dialogoEdicion(i) {
  const d = i.datos || {}, e = d.ejercicio || {};
  if (!AG.dlg) { AG.dlg = document.createElement('dialog'); AG.dlg.id = 'ag-dlg'; document.body.appendChild(AG.dlg); }
  const campo = (k, t, grande) => '<label>' + t + (grande ? '<textarea id="ed-' + k + '">' : '<input id="ed-' + k + '" value="') + esc(d[k] || '') + (grande ? '</textarea>' : '">') + '</label>';
  const hist = d.formato === 'historias';
  const tipos = [['nutricion', 'Nutrición'], ['venta', 'Venta'], ['conexion', 'Conexión']];
  const extraHist = hist ? '<label>Tipo de historia<select id="ed-tipo"><option value="">(sin tipo)</option>' + tipos.map((t) => '<option value="' + t[0] + '"' + (d.tipoHistoria === t[0] ? ' selected' : '') + '>' + t[1] + '</option>').join('') + '</select></label>' + campo('palabraClave', 'Palabra clave (una, en mayúsculas)') : '';
  /* En historias no hay ejercicio de cancha: ni se pinta ni se manda (mandarlo grababa «juego reducido» y cambiaba la huella de las puertas). */
  const conEj = !hist && d.conEjercicio !== false;
  const bloqueEj = hist ? '' : '<label class="ag-check"><input type="checkbox" id="ed-conej"' + (conEj ? ' checked' : '') + '> Incluir ejercicio sugerido</label><div id="ed-ej-campos"' + (conEj ? '' : ' hidden') + '><label>Ejercicio sugerido<select id="ed-ef"><option' + (/reducido/.test(e.formato || '') ? ' selected' : '') + '>juego reducido</option><option' + (e.formato === 'juego completo' ? ' selected' : '') + '>juego completo</option></select></label>' +
    '<label>Variable que se manipula<input id="ed-ev" value="' + esc(e.variable || '') + '"></label><label>Descripción del ejercicio<textarea id="ed-ed">' + esc(e.descripcion || '') + '</textarea></label></div>';
  AG.dlg.innerHTML = '<h3>Modificar la idea</h3>' + campo('titulo', 'Título') + extraHist + campo('dolor', 'Dolor del entrenador', true) + campo('dato', 'Dato de MotorStats', true) + campo('lectura', 'Lectura táctica', true) + campo('limite', 'Límite del dato', true) +
    bloqueEj + '<div id="ed-err" class="aviso error" role="alert" hidden></div>' +
    '<div class="ag-btns"><button class="pri" id="ed-ok">Guardar los cambios</button><button id="ed-no">Cancelar</button></div>';
  AG.dlg.showModal();
  $('ed-no').onclick = () => AG.dlg.close();
  const chEj = $('ed-conej'); if (chEj) chEj.onchange = () => { const cj = $('ed-ej-campos'); if (cj) cj.hidden = !chEj.checked; };
  $('ed-ok').onclick = async () => {
    const c = { titulo: $('ed-titulo').value, dolor: $('ed-dolor').value, dato: $('ed-dato').value, lectura: $('ed-lectura').value, limite: $('ed-limite').value };
    /* Desmarcado: no se manda el ejercicio (el servidor lo conserva por si se vuelve a marcar). */
    const chk = $('ed-conej'), conEjDlg = !hist && (chk ? chk.checked : conEj);
    if (!hist && chk) c.conEjercicio = chk.checked;
    if (conEjDlg) c.ejercicio = { formato: $('ed-ef').value, variable: $('ed-ev').value, descripcion: $('ed-ed').value };
    if (hist) {
      c.tipoHistoria = $('ed-tipo').value; c.palabraClave = $('ed-palabraClave').value.trim().toUpperCase();
      /* La misma regla que el servidor: se dice acá, con el diálogo abierto, en vez de descartarla en silencio. */
      if (c.palabraClave && !/^[A-ZÁÉÍÓÚÑ0-9]{2,20}$/.test(c.palabraClave)) { const er = $('ed-err'); er.textContent = 'La palabra clave es una sola palabra, de 2 a 20 letras o números, sin espacios.'; er.hidden = false; return; }
    }
    try {
      const r = await mutar('/api/agencia/accion', { id: i.id, accion: 'editar', cambios: c }); AG.est = r; AG.dlg.close(); pintarAgencia();
      if (r && r.ignorados && r.ignorados.length) alert('No se guardó: ' + r.ignorados.join(', ') + ' (valor inválido).');
    } catch (err) { alert(err.message); }
  };
}

/* La dirección corrigiendo al director: sentido, tono, serie y pie. Se guarda con «editar» (no invalida el control) y queda en lo aprendido. */
function dialogoDireccion(i) {
  const dr = (i.datos || {}).direccion || {};
  if (!AG.dlg) { AG.dlg = document.createElement('dialog'); AG.dlg.id = 'ag-dlg'; document.body.appendChild(AG.dlg); }
  const campo = (k, t, max, grande) => '<label>' + t + (grande ? '<textarea id="dr-' + k + '" maxlength="' + max + '">' : '<input id="dr-' + k + '" maxlength="' + max + '" value="') + esc(dr[k] || '') + (grande ? '</textarea>' : '">') + '</label>';
  AG.dlg.innerHTML = '<h3>Dirección de la pieza</h3>' + campo('sentido', 'Sentido: qué cambia para el entrenador', 300, true) + campo('tono', 'Tono', 200) + campo('serie', 'Serie (el rótulo de arriba)', 40) + campo('pie', 'Pie (contexto y muestra)', 160) + campo('entendi', 'Lo que el director entendió (corregilo si no es lo que pediste)', 200, true) +
    '<div class="ag-btns"><button class="pri" id="dr-ok">Guardar</button><button id="dr-no">Cancelar</button></div>';
  AG.dlg.showModal();
  $('dr-no').onclick = () => AG.dlg.close();
  $('dr-ok').onclick = async () => {
    const direccion = { sentido: $('dr-sentido').value, tono: $('dr-tono').value, serie: $('dr-serie').value, pie: $('dr-pie').value, entendi: $('dr-entendi').value };
    try { AG.est = await mutar('/api/agencia/accion', { id: i.id, accion: 'editar', cambios: { direccion } }); AG.dlg.close(); pintarAgencia(); } catch (err) { alert(err.message); }
  };
}
/* «Qué mirar» de cada captura adjunta: se guarda por nombre antes de repintar el form (si no, agregar o quitar un archivo borra lo tipeado). */
function guardarQue() {
  AG.propQue = AG.propQue || {};
  document.querySelectorAll('#ag-prop [data-cap-nombre]').forEach((e) => { AG.propQue[e.dataset.capNombre] = e.value; });
}
/* El brief de la idea: se edita acá y se guarda con «editar» (gratis; el servidor re-corre el control local). Las capturas, una por línea: «nombre = qué mirar». */
function dialogoBrief(i) {
  const br = (i.datos || {}).brief || {};
  if (!AG.dlg) { AG.dlg = document.createElement('dialog'); AG.dlg.id = 'ag-dlg'; document.body.appendChild(AG.dlg); }
  const caps = br.capturas && typeof br.capturas === 'object' ? Object.keys(br.capturas).map((k) => k + ' = ' + br.capturas[k]).join('\n') : '';
  AG.dlg.innerHTML = '<h3>Brief de la idea</h3>' +
    '<label>Mensaje: qué tiene que quedar dicho<textarea id="br-mensaje" maxlength="200">' + esc(br.mensaje || '') + '</textarea></label>' +
    '<label>Público<input id="br-publico" maxlength="120" value="' + esc(br.publico || '') + '"></label>' +
    '<label>Tipo<select id="br-tipo">' + TIPOS_BRIEF_UI.map((t) => '<option value="' + esc(t[0]) + '"' + (t[0] === (br.tipo || '') ? ' selected' : '') + '>' + esc(t[1]) + '</option>').join('') + '</select></label>' +
    '<label>Cierre (la última placa lo usa)<input id="br-cta" maxlength="120" value="' + esc(br.cta || '') + '"></label>' +
    '<label>Qué mirar en cada captura (una por línea: nombre = qué mirar)<textarea id="br-caps" rows="3">' + esc(caps) + '</textarea></label>' +
    '<div class="ag-btns"><button class="pri" id="br-ok">Guardar</button><button id="br-no">Cancelar</button></div>';
  AG.dlg.showModal();
  $('br-no').onclick = () => AG.dlg.close();
  $('br-ok').onclick = async () => {
    const capturas = {};
    $('br-caps').value.split(/\r?\n/).forEach((l) => { const k = l.indexOf('='); if (k > 0) { const n = l.slice(0, k).trim(), q = l.slice(k + 1).trim(); if (n && q) capturas[n] = q; } });
    const brief = { mensaje: $('br-mensaje').value, publico: $('br-publico').value, tipo: $('br-tipo').value, cta: $('br-cta').value, capturas };
    try { AG.est = await mutar('/api/agencia/accion', { id: i.id, accion: 'editar', cambios: { brief } }); AG.dlg.close(); pintarAgencia(); } catch (err) { alert(err.message); }
  };
}
/* El servidor recorta una regla a 600 caracteres: mejor decirlo que cortarla en silencio. */
const REGLA_MAX = 600;
function reglaLarga(t) {
  if (String(t).length <= REGLA_MAX) return false;
  alert('La regla tiene ' + String(t).length + ' caracteres y el máximo es ' + REGLA_MAX + ': acortala (se perdería el final).');
  return true;
}
const ideaPorId = (id) => [].concat(AG.est.ideasHoy, AG.est.enCurso, AG.est.anteriores, AG.est.banco, AG.est.aprobadas).find((i) => i.id === id);

/* Las mutaciones de referencias devuelven el estado de las referencias: se guarda aparte de AG.est. Si mutar() devolvió el AG.est vigente (respuesta vieja), no trae `referencias` y se ignora. */
async function mutarRefs(ruta, cuerpo) {
  const r = await mutar(ruta, cuerpo);
  if (r && Array.isArray(r.referencias) && AG.est) AG.est.refs = r;
  return r;
}
/* La subida es la única llamada con cuerpo crudo (el archivo tal cual, application/octet-stream): no pasa por api(), que manda JSON.
   Igual que mutar(), sube AG.seq al empezar y al terminar para que una lectura que salió antes no pise lo que vuelve. */
async function subirArchivo(destino, file) {
  if (file.size > TOPE_REF_BYTES) throw new Error(file.name + ': pesa más de 50 MB.');
  AG.seq++; AG.vivas++;
  try {
    const r = await fetch('/api/agencia/referencias/subir?destino=' + encodeURIComponent(destino) + '&nombre=' + encodeURIComponent(file.name), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    let j = {}; try { j = await r.json(); } catch (_) { /* un 413 de Express no trae JSON */ }
    if (!r.ok) throw new Error(file.name + ': ' + (j.error || (r.status === 413 ? 'pesa más de 50 MB.' : 'el servidor contestó ' + r.status)));
    if (Array.isArray(j.referencias) && AG.est) AG.est.refs = j;
    return j;
  } finally { AG.seq++; AG.vivas--; }
}
/* Un error por archivo, a la vista, sin cortar los demás. */
async function subirVarios(destino, lista) {
  const errores = [];
  for (const f of Array.from(lista || [])) { try { await subirArchivo(destino, f); } catch (e) { errores.push(e.message); } }
  AG.errRef[destino] = errores.join(' · ');
  if (errores.length && destino !== '_biblioteca') AG.abiertas.add(destino);
  return cargarAgencia();
}
async function subirPropuesta(idea, archivos, links) {
  const errores = [];
  for (const f of archivos) { try { await subirArchivo(idea, f); } catch (e) { errores.push(e.message); } }
  for (const u of links) { try { await mutarRefs('/api/agencia/referencias/link', { destino: idea, url: u }); } catch (e) { errores.push(u.slice(0, 60) + ': ' + e.message); } }
  AG.errRef[idea] = errores.join(' · ');
  if (errores.length) AG.abiertas.add(idea);
}
const refPorId = (id) => ((refsAg() && refsAg().referencias) || []).find((r) => r.id === id);

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-ag]'); if (!b || !AG.est) return;
  const a = b.dataset.ag, id = b.dataset.id;
  try {
    if (a === 'recargar') return cargarAgencia();
    /* Tareas pesadas: una por idea. Se ignora el clic si ya hay una corriendo o en vuelo (el servidor también lo rechaza). */
    const clave = 'p' + id, ocupadaPesada = () => AG.est.trabajos.some((t) => t.estado === 'corriendo' && t.idea === id && TIPOS_PESADOS.includes(t.tipo)) || AG.enVuelo.has(clave);
    if (a === 'producir') { if (ocupadaPesada()) return; AG.enVuelo.add(clave); try { AG.est = await mutar('/api/agencia/producir', { id }); } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); } return pintarAgencia(); }
    if (a === 'producir-video') {
      if (ocupadaPesada()) return;
      AG.enVuelo.add(clave);
      try {
        /* Dos pasos: el primero solo pregunta (el servidor devuelve el costo y no lanza nada); el segundo, ya confirmado, produce. */
        let r = await mutar('/api/agencia/producir-video', { idea: id });
        if (r && r.necesitaConfirmar) {
          const c = r.costo && isFinite(r.costo.usd) ? '~' + Number(r.costo.usd).toFixed(2).replace('.', ',') + ' USD' : 'sin historial de costo';
          if (confirm('Producir el video gasta tokens de tu plan de Claude (' + c + ') y puede tardar hasta 40 minutos. NO publica nada. ¿Producir?')) await mutar('/api/agencia/producir-video', { idea: id, confirmar: true });
        }
      } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); }
      return cargarAgencia();
    }
    if (a === 'borrador') { if (ocupadaPesada()) return; AG.enVuelo.add(clave); AG.enVuelo.add('vborrador' + id); try { AG.est = await mutar('/api/agencia/borrador', { idea: id }); } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); AG.enVuelo.delete('vborrador' + id); } return cargarAgencia(); }
    /* El control único: una sola corrida (no las diez puertas). «Controlar igual» pide confirmar, porque gasta otra corrida sin que haya cambios. */
    if (a === 'control' || a === 'control-forzar') {
      if (ocupadaPesada()) return;
      if (a === 'control-forzar' && !confirm('No hay cambios desde el último control: controlar igual gasta otra corrida de IA. ¿Controlar igual?')) return;
      AG.enVuelo.add(clave); AG.enVuelo.add('vcontrol' + id);
      try { AG.est = await mutar('/api/agencia/control', a === 'control-forzar' ? { id, forzar: true } : { id }); } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); AG.enVuelo.delete('vcontrol' + id); }
      return cargarAgencia();
    }
    if (a === 'control-off') return;
    /* «Corregir»: abre el editor de placas de esa idea (gratis); al guardar, el servidor vuelve a correr el control local. */
    if (a === 'corregir') { AG.abiertas.add(id); AG.pleg.add('ped-' + id); return pintarAgencia(); }
    /* «Lo revisé, está bien»: gratis y local. El servidor guarda la huella de las placas de hoy y re-corre el control local. */
    if (a === 'revisado') { if (ocupadaPesada()) return; try { AG.est = await mutar('/api/agencia/accion', { id, accion: 'revisado' }); } catch (err) { alert(err.message); return; } return pintarAgencia(); }
    /* Corregir una placa: local y gratis. Los inputs se leen por id (ag-pt-<idea>-<n> el titular, ag-px-<idea>-<n> la bajada). */
    if (a === 'placa-guardar') {
      const n = b.dataset.n, ti = $('ag-pt-' + id + '-' + n), tx = $('ag-px-' + id + '-' + n), kl = $('ag-pk-' + id + '-' + n);
      if (!ti || !tx) return;
      try { AG.est = await mutar('/api/agencia/accion', Object.assign({ id, accion: 'placa', n: Number(n), titulo: ti.value, texto: tx.value }, kl ? { clave: kl.value } : {})); } catch (err) { alert(err.message); return; }
      return pintarAgencia();
    }
    if (a === 'igual') { AG.confirmaIgual = id; return pintarAgencia('[data-ag="igual-ok"][data-id="' + escCss(id) + '"]'); }
    if (a === 'igual-no') { AG.confirmaIgual = null; return pintarAgencia('[data-ag="igual"][data-id="' + escCss(id) + '"]'); }
    if (a === 'puertas-off') return;
    if (a === 'correr') { if (!confirm('Corre la rutina completa ahora: lee Instagram, YouTube y los sitios, y arma 5 ideas nuevas. Tarda entre 15 y 25 minutos. ¿Seguimos?')) return; try { await mutar('/api/agencia/correr', {}); } catch (err) { if (!/ya corri/.test(err.message)) { alert(err.message); return; } if (!confirm(err.message)) return; try { await mutar('/api/agencia/correr', { forzar: true }); } catch (e2) { alert(e2.message); return; } } return cargarAgencia(); }
    if (a === 'puertas' || a === 'igual-ok') {
      if (ocupadaPesada()) return;
      const forzar = a === 'igual-ok'; AG.confirmaIgual = null;
      const sel = document.querySelector('[data-ag-desde="' + id + '"]'); const desde = sel ? sel.value : 'P1';
      AG.enVuelo.add(clave);
      try { await mutar('/api/agencia/puertas', forzar ? { id, desde, forzar: true } : { id, desde }); delete AG.desdeElegido[id]; } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); }
      return cargarAgencia();
    }
    if (a === 'descartar') { const m = prompt('¿Por qué la descartás? (opcional, queda anotado en el banco)', ''); if (m === null) return; AG.est = await mutar('/api/agencia/accion', { id, accion: 'descartar', texto: m }); return pintarAgencia(); }
    if (a === 'restaurar' || a === 'devolver') { AG.est = await mutar('/api/agencia/accion', { id, accion: a }); return pintarAgencia(); }
    if (a === 'aprobar') { if (ocupadaPesada()) return; if (!confirm('Vas a aprobar esta pieza (puerta P11). Eso NO la publica ni la programa: solo deja constancia de tu aprobación. ¿Aprobar?')) return; AG.est = await mutar('/api/agencia/accion', { id, accion: 'aprobar' }); return pintarAgencia(); }
    if (a === 'editar') return dialogoEdicion(ideaPorId(id));
    if (a === 'dir-editar') { const x = ideaPorId(id); return x ? dialogoDireccion(x) : undefined; }
    if (a === 'brief-editar') { const x = ideaPorId(id); return x ? dialogoBrief(x) : undefined; }
    if (a === 'aprender') {
      if (AG.enVuelo.has('aprender')) return;
      AG.enVuelo.add('aprender'); AG.avisoAprender = '';
      try { const r = await mutar('/api/agencia/aprender', {}); if (r && r.aviso) AG.avisoAprender = r.aviso; } catch (err) { alert(err.message); } finally { AG.enVuelo.delete('aprender'); }
      AG.pleg.add('aprende');
      return cargarAgencia();
    }
    if (a === 'apr-aceptar' || a === 'apr-rechazar') {
      const clave = 'apr' + id; if (AG.enVuelo.has(clave)) return;
      AG.enVuelo.add(clave);
      try { AG.est = await mutar('/api/agencia/aprender/decidir', { id, decision: a === 'apr-aceptar' ? 'aceptar' : 'rechazar' }); } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); }
      return pintarAgencia();
    }
    if (a === 'hablar') { const d = $('ag-hablar'); if (d) d.open = true; AG.pleg.add('hablar'); $('ag-sobre').value = id;
      /* Seguir la conversación: el agente por defecto es el último con el que se habló en esa idea. */
      const idea = ideaPorId(id), ult = idea && (idea.notas || []).slice().reverse().find((n) => n.quien === 'dirección' && n.para); if (ult && tieneOpcion($('ag-agente'), ult.para)) $('ag-agente').value = ult.para; $('ag-texto').focus(); $('ag-texto').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (a === 'tog') { AG.abiertas.has(id) ? AG.abiertas.delete(id) : AG.abiertas.add(id); return pintarAgencia('[data-ag="tog"][data-id="' + id + '"]'); }
    if (a === 'vista') { AG.vista = b.dataset.v; AG.verTodas = false; return pintarAgencia('[data-ag="vista"][data-v="' + b.dataset.v + '"]'); }
    if (a === 'vermas') { const l = listaDeVista(AG.est, AG.vista).lista; AG.verTodas = true; return pintarAgencia(l[AG_TOPE] ? '[data-ag="tog"][data-id="' + l[AG_TOPE].id + '"]' : ''); }
    if (a === 'vermasdec') { AG.verDec = true; const d = decVisibles(AG.est)[AG_TOPE_DEC]; return pintarAgencia(d ? '[data-ag="tog"][data-id="d' + d.id + '"]' : ''); }
    if (a === 'filtro') { AG.filtro = b.dataset.f; return pintarAgencia('[data-ag="filtro"][data-f="' + b.dataset.f + '"]'); }
    if (a === 'kpi') {
      if (b.dataset.v === 'decisiones') { const d = $('ag-decisiones'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      AG.vista = b.dataset.v === 'p11' ? 'curso' : b.dataset.v; AG.verTodas = false; return pintarAgencia('[data-ag="kpi"][data-v="' + b.dataset.v + '"]');
    }
    if (a === 'decidir') {
      /* La fila se cierra SOLO si la API respondió: si falla, sigue abierta con sus botones y el foco vuelve al apretado.
         Mientras la llamada está en vuelo los botones salen aria-disabled (NO disabled: un botón disabled pierde el foco y cae en body)
         y un segundo clic se ignora por el guard: dos respuestas distintas a la misma decisión no pueden salir. */
      if (AG.enVuelo.has(id) || AG.respondidas.has(id)) return;
      const selBtn = '[data-ag="decidir"][data-id="' + escCss(id) + '"][data-r="' + escCss(b.dataset.r) + '"]';
      try {
        AG.enVuelo.add(id); pintarAgencia(selBtn);
        const antes = decVisibles(AG.est).findIndex((d) => d.id === id);
        try { AG.est = await mutar('/api/agencia/decision', { id, respuesta: b.dataset.r }); } catch (err) {
          AG.enVuelo.delete(id); AG.abiertas.add('d' + id); // la fila reabre aunque el usuario la haya cerrado durante la espera
          pintarAgencia(selBtn); alert(err.message);
          return;
        }
        AG.enVuelo.delete(id); AG.abiertas.delete('d' + id);
        if (b.dataset.r !== 'despues') AG.respondidas.add(id);
        podarRespondidas(AG.est, true);
        /* El botón apretado desaparece: el foco va al toggle de la decisión que quedó en ese lugar o, si no hay, al título. */
        const sig = antes >= 0 ? decVisibles(AG.est)[antes] : null, visible = sig && (AG.verDec || antes < AG_TOPE_DEC);
        return pintarAgencia(visible ? '[data-ag="tog"][data-id="' + escCss('d' + sig.id) + '"]' : '#ag-dec-tit');
      } finally { AG.enVuelo.delete(id); }
    }
    if (a === 'aplicar') { AG.est = await mutar('/api/agencia/aplicar', { idea: id, indice: b.dataset.k }); return pintarAgencia(); }
    if (a === 'enviar') { const t = $('ag-texto').value.trim(); if (!t) return alert('Escribí qué querés pedirle al agente.'); await mutar('/api/agencia/agente', { agente: $('ag-agente').value, idea: $('ag-sobre').value || null, texto: t }); $('ag-texto').value = ''; return cargarAgencia(); }
    if (a === 'instruccion') {
      const t = $('ag-texto').value.trim(); if (!t) return alert('Escribí la regla.');
      if (reglaLarga(t)) return;
      if (AG.enVuelo.has('instruccion')) return;
      AG.enVuelo.add('instruccion');
      try { AG.est = await mutar('/api/agencia/criterio', { accion: 'agregar', texto: t }); } finally { AG.enVuelo.delete('instruccion'); }
      const n = $('ag-texto'); if (n) n.value = ''; /* se relee: el repintado del polling reemplazó el nodo de antes del await */
      return pintarAgencia();
    }
    if (a === 'completar') {
      const clave = 'c' + id; if (AG.enVuelo.has(clave)) return;
      AG.enVuelo.add(clave);
      try { await mutar('/api/agencia/agente', { agente: 'mkt-content-manager', idea: id, texto: pedidoCompletar(ideaPorId(id)) }); } catch (err) { alert(err.message); } finally { AG.enVuelo.delete(clave); }
      return cargarAgencia();
    }
    if (a === 'proponer-abrir') { AG.proponiendo = !AG.proponiendo; AG.errProp = ''; return pintarAgencia(AG.proponiendo ? '#ag-p-titulo' : '[data-ag="proponer-abrir"]'); }
    if (a === 'tip') { const p = $('ag-tip-' + b.dataset.k); if (!p) return; p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); return; }
    if (a === 'tip-usar') { const g = GUIA_IDEA[Number(b.dataset.k)], el = g && g.campo && $(g.campo); if (!el) return; el.value = g.valor || g.ej; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); el.focus(); return; }
    if (a === 'proponer-cerrar') { AG.proponiendo = false; AG.errProp = ''; return pintarAgencia('[data-ag="proponer-abrir"]'); }
    if (a === 'proponer-enviar') {
      const v = (k) => ($(k) ? $(k).value : ''), consigna = v('ag-p-consigna').trim();
      const refs = v('ag-p-refs').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      const links = v('ag-p-links').split(/\r?\n/).map((x) => x.trim()).filter(Boolean), archivos = AG.propArchivos.slice();
      const falla = !consigna ? 'Escribí la consigna.' : refs.length > 10 ? 'Máximo 10 referencias, una por línea.' : links.length > 10 ? 'Máximo 10 links de referencia, uno por línea.' : archivos.length > 10 ? 'Máximo 10 archivos de referencia.' : archivos.some((f) => f.size > TOPE_REF_BYTES) ? 'Un archivo pesa más de 50 MB.' : '';
      if (falla) { AG.errProp = falla; return pintarAgencia(!consigna ? '#ag-p-consigna' : '#ag-p-refs'); }
      /* El brief: solo viaja si trae algo. «Qué mirar» se manda por nombre de archivo (el servidor lo resuelve a la referencia). */
      const capturas = {};
      archivos.forEach((f, k) => { const q = v('ag-p-cap-' + k).trim(); if (q) capturas[f.name] = q; });
      const brief = { mensaje: v('ag-p-b-mensaje').trim(), publico: v('ag-p-b-publico').trim(), tipo: v('ag-p-b-tipo'), cta: v('ag-p-b-cta').trim(), capturas };
      const conBrief = !!(brief.mensaje || brief.publico || brief.tipo || brief.cta || Object.keys(capturas).length);
      if (AG.enVuelo.has('proponer')) return;
      AG.enVuelo.add('proponer');
      try { AG.est = await mutar('/api/agencia/proponer', Object.assign({ titulo: v('ag-p-titulo').trim(), consigna, formato: v('ag-p-formato') || 'carrusel', tipoHistoria: v('ag-p-formato') === 'historias' ? v('ag-p-tipo') : '', conEjercicio: v('ag-p-formato') === 'historias' || !$('ag-p-ej') ? true : !!$('ag-p-ej').checked, postura: v('ag-p-postura').trim(), referencias: refs.join('\n') }, conBrief ? { brief } : {})); AG.proponiendo = false; AG.errProp = ''; AG.vista = 'hoy'; AG.verTodas = false; AG.propArchivos = []; AG.propQue = {}; }
      catch (err) { AG.errProp = err.message; return pintarAgencia('#ag-p-consigna'); } finally { AG.enVuelo.delete('proponer'); }
      /* Archivos y links de la propuesta: a la idea recién creada (el servidor devuelve su id). */
      const idNueva = AG.est && AG.est.idNueva;
      if (idNueva && (archivos.length || links.length)) { try { await subirPropuesta(idNueva, archivos, links); } finally { await cargarAgencia(); } return; }
      return pintarAgencia('[data-ag="proponer-abrir"]');
    }
    if (a === 'prop-quitar') { guardarQue(); AG.propArchivos.splice(Number(b.dataset.k), 1); return pintarAgencia('#ag-p-archivos'); }
    if (a === 'crit-tog') { const r = ((AG.est.criterio || {}).reglas || []).find((x) => x.id === id); if (!r) return; AG.est = await mutar('/api/agencia/criterio', { accion: r.activa ? 'desactivar' : 'activar', id }); return pintarAgencia('[data-ag="crit-tog"][data-id="' + escCss(id) + '"]'); }
    if (a === 'crit-ed') { AG.editandoRegla = id; AG.borrandoRegla = null; return pintarAgencia('#ag-c-ed-' + escCss(id)); }
    if (a === 'crit-cancelar') { AG.editandoRegla = null; return pintarAgencia('[data-ag="crit-ed"][data-id="' + escCss(id) + '"]'); }
    if (a === 'crit-guardar') {
      const el = $('ag-c-ed-' + id), t = el ? el.value.trim() : ''; if (!t) return alert('Escribí la regla.');
      if (reglaLarga(t)) return;
      AG.est = await mutar('/api/agencia/criterio', { accion: 'editar', id, texto: t }); AG.editandoRegla = null;
      return pintarAgencia('[data-ag="crit-ed"][data-id="' + escCss(id) + '"]');
    }
    if (a === 'crit-borrar') { AG.borrandoRegla = id; AG.editandoRegla = null; return pintarAgencia('[data-ag="crit-borrar-ok"][data-id="' + escCss(id) + '"]'); }
    if (a === 'crit-borrar-no') { AG.borrandoRegla = null; return pintarAgencia('[data-ag="crit-borrar"][data-id="' + escCss(id) + '"]'); }
    if (a === 'crit-borrar-ok') { AG.est = await mutar('/api/agencia/criterio', { accion: 'borrar', id }); AG.borrandoRegla = null; return pintarAgencia('#ag-c-nueva'); }
    if (a === 'crit-agregar') {
      const el = $('ag-c-nueva'), t = el ? el.value.trim() : ''; if (!t) return alert('Escribí la regla.');
      if (reglaLarga(t)) return;
      if (AG.enVuelo.has('crit-agregar')) return; /* doble clic o repintado: una sola regla */
      AG.enVuelo.add('crit-agregar');
      try { AG.est = await mutar('/api/agencia/criterio', { accion: 'agregar', texto: t }); } finally { AG.enVuelo.delete('crit-agregar'); }
      const n = $('ag-c-nueva'); if (n) n.value = ''; /* se relee: el nodo de antes del await pudo ser reemplazado por un repintado */
      return pintarAgencia('#ag-c-nueva');
    }
    if (a === 'crit-conv') {
      const x = (AG.est.historial || [])[Number(b.dataset.k)]; if (!x) return;
      if (String(x.texto).length > REGLA_MAX) {
        /* Más de 600: no se manda ni se corta; el texto pasa al campo de «Agregar una regla» para que la dirección lo acorte ahí. */
        alert('La entrada tiene ' + String(x.texto).length + ' caracteres y el máximo de una regla es ' + REGLA_MAX + ': la copié en «Agregar una regla» para que la acortes.');
        const n = $('ag-c-nueva'); if (n) n.value = x.texto;
        AG.pleg.add('criterios');
        return pintarAgencia('#ag-c-nueva');
      }
      const clave = 'crit-conv' + b.dataset.k; if (AG.enVuelo.has(clave)) return; /* doble clic: una sola regla */
      AG.enVuelo.add(clave);
      try { AG.est = await mutar('/api/agencia/criterio', { accion: 'agregar', texto: x.texto }); } finally { AG.enVuelo.delete(clave); }
      return pintarAgencia();
    }
    if (a === 'ref-etq') {
      const r = refPorId(id); if (!r) return;
      const e = b.dataset.e, ya = (r.etiquetas || []).includes(e), etiquetas = ya ? r.etiquetas.filter((x) => x !== e) : (r.etiquetas || []).concat(e);
      await mutarRefs('/api/agencia/referencias/editar', { id, etiquetas });
      return pintarAgencia('[data-ag="ref-etq"][data-id="' + escCss(id) + '"][data-e="' + escCss(e) + '"]');
    }
    if (a === 'ref-nota') { const el = $('ag-rn-' + b.dataset.k + '-' + id); if (!el) return; await mutarRefs('/api/agencia/referencias/editar', { id, nota: el.value }); return pintarAgencia('[data-ag="ref-nota"][data-id="' + escCss(id) + '"]'); }
    if (a === 'ref-borrar') { if (!confirm('¿Borrar esta referencia y su archivo de esta PC? No se puede deshacer.')) return; await mutarRefs('/api/agencia/referencias/borrar', { id }); return pintarAgencia(); }
    if (a === 'ref-desasociar') { await mutarRefs('/api/agencia/referencias/asociar', { id, idea: b.dataset.k, quitar: true }); return pintarAgencia(); }
    if (a === 'ref-asoc') { const el = $('ag-asoc-' + id); if (!el || !el.value) return alert('Elegí una idea.'); await mutarRefs('/api/agencia/referencias/asociar', { id, idea: el.value }); return pintarAgencia('[data-ag="ref-asoc"][data-id="' + escCss(id) + '"]'); }
    if (a === 'ref-asoc-idea') { const el = $('ag-bib-' + id); if (!el || !el.value) return; await mutarRefs('/api/agencia/referencias/asociar', { id: el.value, idea: id }); return pintarAgencia(); }
    if (a === 'ref-link') {
      const el = $('ag-link-' + (id === '_biblioteca' ? 'bib' : id)), url = el ? el.value.trim() : ''; if (!url) return alert('Pegá el link.');
      if (AG.enVuelo.has('link' + id)) return;
      AG.enVuelo.add('link' + id);
      try { await mutarRefs('/api/agencia/referencias/link', { destino: id, url }); const n = $('ag-link-' + (id === '_biblioteca' ? 'bib' : id)); if (n) n.value = ''; AG.errRef[id] = ''; } finally { AG.enVuelo.delete('link' + id); }
      return pintarAgencia();
    }
    if (a === 'ref-bajar') {
      if (!confirm('Se baja el video de este link con yt-dlp (hasta 200 MB) a esta PC. Nada se publica. ¿Seguimos?')) return;
      await mutarRefs('/api/agencia/referencias/descargar', { id });
      return cargarAgencia();
    }
    if (a === 'perfil-alta') {
      const u = $('ag-perfil-u'), n = $('ag-perfil-n'), usuario = u ? u.value.trim() : ''; if (!usuario) return alert('Escribí el usuario.');
      await mutarRefs('/api/agencia/perfiles', { accion: 'alta', usuario, nota: n ? n.value.trim() : '' });
      const u2 = $('ag-perfil-u'), n2 = $('ag-perfil-n'); if (u2) u2.value = ''; if (n2) n2.value = '';
      return pintarAgencia('#ag-perfil-u');
    }
    if (a === 'perfil-baja') { if (!confirm('¿Sacar a @' + id + ' de los perfiles a tener en cuenta?')) return; await mutarRefs('/api/agencia/perfiles', { accion: 'baja', usuario: id }); return pintarAgencia('#ag-perfil-u'); }
    if (a === 'perfil-nota') { const x = ((refsAg() && refsAg().perfiles) || []).find((p) => p.usuario === id), t = prompt('Nota para @' + id + ' (hasta 200 caracteres)', x ? x.nota || '' : ''); if (t === null) return; await mutarRefs('/api/agencia/perfiles', { accion: 'nota', usuario: id, nota: t }); return pintarAgencia('[data-ag="perfil-nota"][data-id="' + escCss(id) + '"]'); }
  } catch (err) { alert(err.message); }
});

document.addEventListener('change', (ev) => {
  const t = ev.target; if (!t || !t.dataset) return;
  if (t.dataset.agDesde) AG.desdeElegido[t.dataset.agDesde] = t.value;
  if (t.id === 'ag-p-formato') { const l = $('ag-p-tipo-l'); if (l) l.hidden = t.value !== 'historias'; const le = $('ag-p-ej-l'); if (le) le.hidden = t.value === 'historias'; }
  /* Los archivos elegidos para una propuesta se guardan en AG (el input se vacía y el repintado del polling lo borraría). */
  if (t.id === 'ag-p-archivos' && t.files) { guardarQue(); AG.propArchivos = AG.propArchivos.concat(Array.from(t.files)); t.value = ''; pintarAgencia('#ag-p-archivos'); }
  if (t.dataset.agSubir && t.files && t.files.length) { const lista = Array.from(t.files), destino = t.dataset.agSubir; t.value = ''; subirVarios(destino, lista).catch((e) => alert(e.message)); }
});
