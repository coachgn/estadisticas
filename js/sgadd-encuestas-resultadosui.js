/* =====================================================================
   SGADD · La sección «Respuestas» del bloque de Encuestas (punto 191)
   Resumen agregado + una tarjeta por persona + exportar a CSV. Todo en el
   cliente, con lo que el Panel Master ya cargó: no hay rutas nuevas.

   DECISIONES
   · TODO texto que viene de las respuestas o de las plantillas entra por
     `textContent` (helper `h`): nada de innerHTML con datos crudos.
   · El % se escribe SIEMPRE («6 de 10 · 60 %»): el color solo acompaña.
   · SIN HANDLERS INLINE (punto 3 quinquies): listeners delegados en el
     `document` con `data-encr`. Esta sección se repinta sola, sin repintar
     el bloque de Encuestas (que perdería el foco y el buscador).
   · Los colores van inline: son nodos inyectados y el JIT no los ve.
   ===================================================================== */

const SGADD_ENCUESTAS_RESULTADOSUI = (function () {
  'use strict';

  const M = (typeof SGADD_ENCUESTAS_RESULTADOS !== 'undefined') ? SGADD_ENCUESTAS_RESULTADOS
    : (typeof require !== 'undefined' ? require('./sgadd-encuestas-resultados.js') : null);

  const PALETA = ['#7BB5DA', '#F8AC2F', '#4ade80', '#c084fc', '#f87171', '#2dd4bf', '#fbbf24', '#94a3b8'];
  const CL_INP = 'bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm';
  const CL_BTN = 'border border-hairline rounded-md px-3 py-2 text-sm hover:bg-surface2 focus-visible:ring-2 focus-visible:ring-accent';

  const ui = { plantillaId: '', alcance: '', rol: '', partir: false, vista: 'resumen', opcion: null, idx: 0, busqueda: {} };
  let datos = { links: [], respuestas: {}, clubes: null };
  let cont = null;

  /** Un nodo con atributos y texto; los hijos son nodos o strings (que van como texto). */
  function h(tag, attrs, hijos) {
    const n = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => {
      const v = attrs[k];
      if (v === false || v == null) return;
      if (k === 'class') n.className = v;
      else if (k === 'style') n.setAttribute('style', v);
      else n.setAttribute(k, v === true ? '' : String(v));
    });
    (hijos == null ? [] : [].concat(hijos)).forEach((c) => {
      if (c == null || c === false) return;
      if (typeof c === 'string' || typeof c === 'number') n.appendChild(document.createTextNode(String(c)));
      else n.appendChild(c);
    });
    return n;
  }

  const fmtPct = (x) => String(x).replace('.', ',');
  /* En hora de Argentina (no UTC): lo decide el motor, que tiene su test. */
  const fechaCorta = (iso) => M.fechaAR(iso);

  /** id → nombre de los clientes del catálogo que el panel ya tiene (el mismo origen que
      `clubesDelCatalogo()` del bloque de Encuestas). Si no está, el id hace de nombre. */
  function mapaClubes() {
    if (datos.clubes) return datos.clubes;
    const cs = (typeof SGADD_CLIENTES !== 'undefined' && SGADD_CLIENTES.estado && SGADD_CLIENTES.estado.clubes) || [];
    const m = Object.create(null);
    cs.forEach((c) => { if (c && c.id) m[String(c.id)] = String(c.nombre || c.id); });
    return m;
  }
  const nombreClub = (id) => M.nombreClub(id, mapaClubes());
  /** «A · Probaste MotorStats»: el título sale de la plantilla CONGELADA en un link de esa plantilla. */
  function rotuloPlantilla(id) {
    const l = (datos.links || []).find(x => x.plantillaId === id && x.plantilla && x.plantilla.titulo);
    return id.toUpperCase() + (l ? ' · ' + l.plantilla.titulo : '');
  }

  /* ----------------------------------------------------------- DATOS */

  function todas() { return M.filas(datos.links, datos.respuestas); }

  function plantillasConRespuestas(fs) {
    const ids = [];
    fs.forEach((x) => { if (x.plantillaId && ids.indexOf(x.plantillaId) === -1) ids.push(x.plantillaId); });
    return ids.sort();
  }

  function filtroActual() {
    const f = { plantillaId: ui.plantillaId, rol: ui.rol || undefined, opcion: ui.opcion || undefined };
    if (ui.alcance.indexOf('c:') === 0) f.clubId = ui.alcance.slice(2) || M.SIN_CLUB;
    if (ui.alcance.indexOf('l:') === 0) f.linkId = ui.alcance.slice(2);
    return f;
  }
  /** Sin el filtro de rol ni de opción: de ahí salen las opciones de los selectores. */
  function deLaPlantilla(fs) { return M.filtrar(fs, { plantillaId: ui.plantillaId }); }
  function deAlcance(fs) {
    const f = filtroActual();
    return M.filtrar(fs, { plantillaId: f.plantillaId, clubId: f.clubId, linkId: f.linkId });
  }

  /* -------------------------------------------------------------- UI */

  function selector(etiqueta, f, opciones, valor) {
    return h('label', { class: 'block' }, [
      h('span', { class: 'block text-[10px] uppercase tracking-wider text-muted font-display mb-1' }, etiqueta),
      h('select', { 'data-encr-f': f, class: CL_INP + ' w-full' },
        opciones.map(o => h('option', { value: o[0], selected: o[0] === valor }, o[1]))),
    ]);
  }

  function filtrosUi(fs, plantillas) {
    const base = deLaPlantilla(fs);
    const clubes = [];
    base.forEach((x) => { const k = x.clubId || M.SIN_CLUB; if (clubes.indexOf(k) === -1) clubes.push(k); });
    const links = [];
    base.forEach((x) => { if (!links.some(l => l.id === x.linkId)) links.push({ id: x.linkId, nombre: x.linkNombre }); });
    const alcance = [['', 'Todas las respuestas']]
      .concat(clubes.sort().map(c => ['c:' + (c === M.SIN_CLUB ? '' : c), c === M.SIN_CLUB ? 'Sin club (links individuales)' : 'Club · ' + nombreClub(c)]))
      .concat(links.map(l => ['l:' + l.id, 'Link · ' + l.nombre]));
    const roles = M.rolesDe(deAlcance(fs));
    const quitarOpcion = ui.opcion ? h('p', { class: 'mt-3' }, [
      h('span', { class: 'text-xs text-ink border border-hairline rounded-full px-3 py-1 inline-flex items-center gap-2', 'data-encr-chip': '1', tabindex: '-1' }, [
        'Filtrado por: ' + ui.opcion.pregunta + ' = ' + ui.opcion.etiqueta + ' ',
        h('button', { type: 'button', 'data-encr': 'quitar-opcion', class: 'underline focus-visible:ring-2 focus-visible:ring-accent', 'aria-label': 'Quitar el filtro por opción' }, '✕'),
      ]),
    ]) : null;
    return h('div', null, [
      h('div', { class: 'grid grid-cols-1 sm:grid-cols-3 gap-3' }, [
        selector('Plantilla', 'plantilla', plantillas.map(p => [p, rotuloPlantilla(p)]), ui.plantillaId),
        selector('Alcance', 'alcance', alcance, ui.alcance),
        selector('Rol', 'rol', [['', 'Todos los roles']].concat(roles.map(r => [r, r])), ui.rol),
      ]),
      h('div', { class: 'flex flex-wrap items-center gap-3 mt-3' }, [
        h('label', { class: 'flex items-center gap-2 text-xs text-ink' }, [
          h('input', { type: 'checkbox', 'data-encr-f': 'partir', checked: ui.partir }), 'Partir por rol']),
        h('div', { role: 'group', class: 'flex gap-1', 'aria-label': 'Vista de las respuestas' }, [
          pestana('resumen', 'Resumen'), pestana('persona', 'Por persona')]),
        h('button', { type: 'button', 'data-encr': 'exportar', class: CL_BTN + ' ml-auto' }, 'Exportar CSV'),
      ]),
      quitarOpcion,
    ]);
  }
  function pestana(id, txt) {
    const on = ui.vista === id;
    return h('button', { type: 'button', 'data-encr': 'vista', 'data-v': id, 'aria-pressed': on ? 'true' : 'false',
      class: CL_BTN + (on ? ' font-semibold' : ''), style: on ? 'border-color:#F8AC2F;color:#F8AC2F' : null }, txt);
  }

  /** Una barra tocable: el texto con los números va siempre; el relleno solo acompaña. */
  function barra(card, o, colorDe, roles) {
    const aplicado = ui.opcion && ui.opcion.clave === card.clave && ui.opcion.valor === o.valor;
    const texto = o.conteo + ' de ' + card.n + ' · ' + fmtPct(o.pct) + ' %';
    let relleno, desglose = null;
    if (o.porRol && o.conteo) {
      /* El desglose ESCRITO bajo la barra: el color solo (y el title) no alcanza. */
      desglose = h('span', { class: 'block text-[11px] text-muted mt-1', 'data-encr-desglose': '1', style: 'overflow-wrap:anywhere' },
        roles.filter(r => o.porRol[r]).map(r => r + ' ' + o.porRol[r]).join(' · '));
      relleno = roles.filter(r => o.porRol[r]).map((r) => h('span', { style: 'display:block;height:100%;width:' + (o.porRol[r] * 100 / (card.n || 1)) + '%;background:' + colorDe(r),
        title: r + ': ' + o.porRol[r] }));
    } else {
      relleno = [h('span', { style: 'display:block;height:100%;width:' + Math.min(100, o.pct) + '%;background:#7BB5DA' })];
    }
    return h('button', { type: 'button', 'data-encr': 'opcion', 'data-clave': card.clave, 'data-valor': o.valor, 'data-etiqueta': o.opcion,
      'aria-pressed': aplicado ? 'true' : 'false', class: 'block w-full text-left rounded-md p-2 mb-1 hover:bg-surface2 focus-visible:ring-2 focus-visible:ring-accent',
      style: aplicado ? 'outline:2px solid #F8AC2F' : null }, [
      h('span', { class: 'flex justify-between gap-3 text-xs text-ink' }, [h('span', { style: 'overflow-wrap:anywhere' }, o.opcion), h('span', { class: 'whitespace-nowrap' }, texto)]),
      h('span', { style: 'display:flex;height:8px;margin-top:4px;background:#12294a;border-radius:4px;overflow:hidden' }, relleno),
      desglose,
    ]);
  }

  function cardUi(card, colorDe, roles) {
    const partes = [
      h('p', { class: 'font-display uppercase tracking-wide text-xs text-ink' }, card.texto),
      card.textoDistinto ? h('p', { class: 'text-[11px] mt-1', style: 'color:#fbbf24' }, 'Texto distinto: esta pregunta cambió de texto entre links, cada versión se cuenta aparte.') : null,
      card.tipoDistinto ? h('p', { class: 'text-[11px] mt-1', style: 'color:#fbbf24' }, 'Tipo distinto: esta pregunta cambió de tipo entre links, cada versión se cuenta aparte.') : null,
      h('p', { class: 'text-[11px] text-muted mb-2' }, card.n + (card.n === 1 ? ' respuesta' : ' respuestas')
        + (card.noSuman100 ? ' · se podía marcar más de una opción: los % no suman 100' : '')),
      card.muestraChica ? h('p', { class: 'text-[11px] mb-2', role: 'note', style: 'color:#fbbf24' }, 'Muestra chica (menos de 5 respuestas): leelo como una pista, no como una tendencia.') : null,
    ];
    if (card.tipo === 'abierta') {
      partes.push(h('input', { type: 'search', 'data-encr-buscar': card.clave, class: CL_INP + ' w-full mb-2', placeholder: 'Buscar en las respuestas', 'aria-label': 'Buscar en las respuestas de ' + card.texto,
        value: ui.busqueda[card.clave] || '' }));
      partes.push(h('ul', { 'data-encr-lista': card.clave }, listaAbiertas(card, ui.busqueda[card.clave] || '')));
    } else {
      (card.opciones || []).forEach((o) => { partes.push(barra(card, o, colorDe, roles)); });
      if (card.tipo === 'escala') {
        partes.push(h('p', { class: 'text-xs text-ink mt-2' }, 'Promedio ' + (card.promedio == null ? '—' : fmtPct(card.promedio)) + ' de 5 · ' + fmtPct(card.pct45) + ' % puso 4 o 5'));
      }
    }
    return h('div', { class: 'rounded-lg border border-hairline p-3', 'data-encr-card': card.clave }, partes);
  }

  function listaAbiertas(card, q) {
    const l = M.buscar(card.abiertas || [], q);
    if (!l.length) return [h('li', { class: 'text-xs text-muted' }, q ? 'Ninguna respuesta coincide con la búsqueda.' : 'Nadie respondió esta pregunta.')];
    return l.map(x => h('li', { class: 'rounded-md border border-hairline p-2 mb-2' }, [
      h('p', { class: 'text-sm text-ink', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, x.texto),
      h('p', { class: 'text-[11px] text-muted mt-1' }, [x.nombre, x.rol, x.club, fechaCorta(x.fecha)].filter(Boolean).join(' · ')),
    ]));
  }

  function resumenUi(rows) {
    if (!rows.length) return h('p', { class: 'text-xs text-muted mt-4' }, 'Ninguna respuesta con estos filtros.');
    const roles = M.rolesDe(rows);
    const colorDe = (r) => PALETA[Math.max(0, roles.indexOf(r)) % PALETA.length];
    const cards = [M.agregarRol(rows)].concat(M.preguntasDe(rows).map(q => M.agregar(rows, q, { porRol: ui.partir, clubes: mapaClubes() })));
    const nodos = [];
    if (ui.partir) {
      /* La leyenda lleva el NOMBRE del rol escrito: el color solo no alcanza (daltonismo, impresión). */
      nodos.push(h('div', { class: 'flex flex-wrap gap-3 mt-4', 'data-encr-leyenda': '1' }, [h('span', { class: 'text-[11px] text-muted' }, 'Colores por rol:')]
        .concat(roles.map(r => h('span', { class: 'text-[11px] text-ink inline-flex items-center gap-1' }, [
          h('span', { style: 'display:inline-block;width:10px;height:10px;border-radius:2px;background:' + colorDe(r) }), r])))));
    }
    nodos.push(h('div', { class: 'grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3' }, cards.map(c => cardUi(c, colorDe, roles))));
    return h('div', null, nodos);
  }

  function personaUi(rows) {
    if (!rows.length) return h('p', { class: 'text-xs text-muted mt-4' }, 'Ninguna respuesta con estos filtros.');
    if (ui.idx >= rows.length) ui.idx = rows.length - 1;
    if (ui.idx < 0) ui.idx = 0;
    const f = rows[ui.idx];
    const qr = M.preguntaRolDe(f.preguntas);
    const cuerpo = (f.preguntas || []).filter(q => q !== qr).map((q) => {
      const v = (f.respuestas || {})[q.id];
      const t = M.textoRespuesta(q, v);
      return h('div', { class: 'mb-3' }, [
        h('p', { class: 'text-xs text-muted' }, q.texto),
        h('p', { class: 'text-sm text-ink', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, t || '(sin respuesta)'),
      ]);
    });
    return h('div', { class: 'mt-4' }, [
      h('div', { class: 'flex items-center gap-2 mb-3' }, [
        h('button', { type: 'button', 'data-encr': 'anterior', class: CL_BTN, disabled: ui.idx === 0 }, 'Anterior'),
        h('span', { class: 'text-xs text-ink', role: 'status', 'data-encr-pos': '1', tabindex: '-1' }, (ui.idx + 1) + ' de ' + rows.length),
        h('button', { type: 'button', 'data-encr': 'siguiente', class: CL_BTN, disabled: ui.idx === rows.length - 1 }, 'Siguiente'),
      ]),
      h('div', { class: 'rounded-lg border border-hairline p-3', 'data-encr-persona': '1' }, [
        h('p', { class: 'text-sm text-ink font-semibold', style: 'overflow-wrap:anywhere' }, f.nombre || '(sin nombre)'),
        h('p', { class: 'text-[11px] text-muted mb-3', style: 'overflow-wrap:anywhere' },
          [f.rol, f.clubId ? nombreClub(f.clubId) : 'Sin club', fechaCorta(f.fecha), 'Link: ' + f.linkNombre + ' (' + f.tipo + ')'].join(' · ')),
      ].concat(cuerpo)),
    ]);
  }

  function render() {
    if (!cont) return;
    cont.textContent = '';
    const fs = todas();
    const plantillas = plantillasConRespuestas(fs);
    if (!plantillas.length) {
      cont.appendChild(h('p', { class: 'text-xs text-muted' }, 'Todavía no hay respuestas para mostrar.'));
      return;
    }
    if (plantillas.indexOf(ui.plantillaId) === -1) { ui.plantillaId = plantillas[0]; ui.alcance = ''; ui.rol = ''; ui.opcion = null; ui.idx = 0; }
    /* Un alcance o un rol que ya no existe (después de cambiar de plantilla) se descarta. */
    const base = deLaPlantilla(fs);
    if (ui.alcance && !M.filtrar(base, Object.assign({ plantillaId: ui.plantillaId }, filtroActual().clubId ? { clubId: filtroActual().clubId } : { linkId: filtroActual().linkId })).length) ui.alcance = '';
    if (ui.rol && M.rolesDe(deAlcance(fs)).indexOf(ui.rol) === -1) ui.rol = '';
    const filas = M.filtrar(fs, filtroActual());
    cont.appendChild(h('div', { class: 'rounded-xl border border-hairline p-3 sm:p-4', style: 'max-width:100%;overflow-wrap:anywhere' }, [
      h('p', { class: 'font-display uppercase tracking-wide text-xs text-ink mb-3' }, 'Respuestas · ' + filas.length + (filas.length === 1 ? ' respuesta' : ' respuestas')),
      filtrosUi(fs, plantillas),
      ui.vista === 'persona' ? personaUi(filas) : resumenUi(filas),
    ]));
  }

  /* ---------------------------------------------------------- ACCIONES */

  function hoyLocal() {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function exportar() {
    const filas = M.filtrar(todas(), filtroActual());
    const texto = M.csv(filas, M.preguntasDe(filas), mapaClubes());
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return texto;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
    a.download = 'encuestas-' + (ui.plantillaId || 'x') + '-' + hoyLocal() + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return texto;
  }

  /* EL FOCO: render() borra y rearma el DOM. Se guarda un selector estable del control que lo tenía
     (por sus data-*, no por el nodo) y se lo devuelve después; sin esto el teclado y las flechas de
     un select pierden el lugar en cada cambio. */
  const esc = (v) => String(v).replace(/["\\]/g, '\\$&');
  function selectorFoco(el) {
    if (!el || !el.getAttribute) return null;
    const at = (k) => el.getAttribute(k);
    if (at('data-encr-f') != null) return '[data-encr-f="' + esc(at('data-encr-f')) + '"]';
    if (at('data-encr') == null) return null;
    let q = '[data-encr="' + esc(at('data-encr')) + '"]';
    ['data-v', 'data-clave', 'data-valor'].forEach((k) => { if (at(k) != null) q += '[' + k + '="' + esc(at(k)) + '"]'; });
    return q;
  }
  const inhabilitado = (n) => !!(n.disabled || (n.getAttribute && n.getAttribute('disabled') != null));
  function enfocar(sel) {
    const n = sel && cont && cont.querySelector && cont.querySelector(sel);
    if (!n || !n.focus) return false;
    if (inhabilitado(n)) {
      /* «Siguiente» en la última o «Anterior» en la primera quedan disabled y un disabled no recibe foco:
         se pasa al botón opuesto y, si tampoco puede, al «1 de N» (tabindex -1). */
      const op = /"siguiente"/.test(sel) ? 'anterior' : (/"anterior"/.test(sel) ? 'siguiente' : '');
      const o = op && cont.querySelector('[data-encr="' + op + '"]');
      const alt = (o && !inhabilitado(o)) ? o : cont.querySelector('[data-encr-pos]');
      if (alt && alt.focus) alt.focus();
      return !!alt;
    }
    n.focus();
    return true;
  }

  function accion(a, p) {
    p = p || {};
    const foco = typeof document !== 'undefined' ? selectorFoco(document.activeElement) : null;
    if (a === 'vista') { ui.vista = p.v === 'persona' ? 'persona' : 'resumen'; ui.idx = 0; }
    else if (a === 'opcion') {
      const card = p.clave === M.CLAVE_ROL ? { texto: 'Rol' } : (M.preguntasDe(todas().filter(x => x.plantillaId === ui.plantillaId)).find(q => q.clave === p.clave) || {});
      ui.opcion = { clave: p.clave, valor: p.valor, etiqueta: p.etiqueta || p.valor, pregunta: card.texto || 'Pregunta' };
      ui.vista = 'persona'; ui.idx = 0;
    }
    else if (a === 'quitar-opcion') { ui.opcion = null; ui.idx = 0; }
    else if (a === 'anterior') ui.idx = Math.max(0, ui.idx - 1);
    else if (a === 'siguiente') ui.idx = ui.idx + 1;
    else if (a === 'exportar') return exportar();
    else if (a === 'plantilla') { ui.plantillaId = p.valor; ui.alcance = ''; ui.rol = ''; ui.opcion = null; ui.idx = 0; }
    else if (a === 'alcance') { ui.alcance = p.valor; ui.idx = 0; }
    else if (a === 'rol') { ui.rol = p.valor; ui.idx = 0; }
    else if (a === 'partir') ui.partir = !!p.valor;
    render();
    /* Tocar una barra salta a «Por persona»: el foco va al chip que explica el filtro. Quitar el chip
       lo deja sin nodo: el foco pasa a la pestaña activa. */
    if (a === 'opcion') enfocar('[data-encr-chip]');
    else if (a === 'quitar-opcion') enfocar('[data-encr="vista"][data-v="' + ui.vista + '"]');
    else enfocar(foco);
    return null;
  }

  function enClick(ev) {
    const t = ev.target && ev.target.closest && ev.target.closest('#encResultados [data-encr]');
    if (!t) return;
    accion(t.getAttribute('data-encr'), { v: t.getAttribute('data-v'), clave: t.getAttribute('data-clave'), valor: t.getAttribute('data-valor'), etiqueta: t.getAttribute('data-etiqueta') });
  }
  function enCambio(ev) {
    const n = ev.target;
    if (!n || !n.closest || !n.closest('#encResultados')) return;
    const f = n.getAttribute('data-encr-f');
    if (f && ev.type === 'change') return void accion(f, { valor: f === 'partir' ? n.checked : n.value });
    const b = n.getAttribute('data-encr-buscar');
    if (b != null && ev.type === 'input') {
      /* Solo se repinta la lista: un render entero le sacaría el foco al buscador mientras tipea. */
      ui.busqueda[b] = n.value;
      const card = n.closest('[data-encr-card]');
      const ul = card && card.querySelector('[data-encr-lista]');
      if (!ul) return;
      const cardDatos = M.agregar(M.filtrar(todas(), filtroActual()), M.preguntasDe(M.filtrar(todas(), filtroActual())).find(q => q.clave === b) || {}, { clubes: mapaClubes() });
      ul.textContent = '';
      listaAbiertas(cardDatos, n.value).forEach(li => ul.appendChild(li));
    }
  }

  let enganchado = false;
  function iniciar() {
    if (enganchado || typeof document === 'undefined' || !document.addEventListener) return;
    enganchado = true;
    document.addEventListener('click', enClick);
    document.addEventListener('change', enCambio);
    document.addEventListener('input', enCambio);
  }

  /** Lo llama el bloque de Encuestas cada vez que repinta: el estado de los filtros se conserva. */
  function montar(contenedor, links, respuestas, clubes) {
    iniciar();
    cont = contenedor;
    datos = { links: links || [], respuestas: respuestas || {}, clubes: clubes || null };
    render();
  }

  return { montar, accion, render, _ui: ui, _hoyLocal: hoyLocal };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_ENCUESTAS_RESULTADOSUI;
