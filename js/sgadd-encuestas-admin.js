/* =====================================================================
   SGADD · El bloque «📝 Encuestas» del Panel Master (punto 189)

   SOLO ADMIN. La dirección edita las dos plantillas, las previsualiza con
   el MISMO render que ve el cliente (`sgadd-encuesta-render.js`), genera un
   link por persona y lo manda por WhatsApp. El gate de la UI no es
   seguridad (punto 19): el servidor re-deriva el rol en cada ruta.

   DECISIONES
   · NADA SE APLICA EN SILENCIO (punto 30): guardar una plantilla, generar,
     regenerar y revocar pasan por `SGADD_CONFIRMAR` con el diff.
   · SIN HANDLERS INLINE (punto 3 quinquies): un solo listener delegado en el
     `document`, con `data-enc`. El bloque se repinta entero con la pestaña y
     un listener puesto en su nodo se perdería.
   · EL CÓDIGO DEL LINK SE MUESTRA UNA SOLA VEZ (en el servidor queda solo la
     huella): `adm.envio` vive hasta el próximo repintado de esa acción.
   · Lo que viene del servidor y se muestra (respuestas, nombres) entra por
     `textContent`; el HTML armado solo lleva valores pasados por `esc`.
   ===================================================================== */

const SGADD_ENCUESTAS_ADMIN = (function () {
  'use strict';

  const TIPOS = [
    ['abierta', 'Texto libre'], ['una', 'Una opción'], ['varias', 'Varias opciones'], ['escala', 'Escala 1 a 5'], ['sino', 'Sí / No'],
  ];
  const DIAS = [7, 14, 30];

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const adm = { abierto: false, cargado: false, cargando: false, error: '', plantillas: [], links: [], respuestas: {},
    editId: '', borrador: null, envio: null, yendo: false, verId: '', sucio: false, errorCarga: false, copiado: '',
    f: { plantillaId: '', nombre: '', whatsapp: '', dias: 14, nota: '' } };

  /* ----------------------------------------------------------- PURAS */

  /** De la plantilla del servidor al borrador editable: las opciones pasan a un
      texto con una por línea. */
  function borradorDe(p) {
    if (!p) return null;
    return { id: p.id, titulo: p.titulo || '', intro: p.intro || '', gracias: p.gracias || '',
      preguntas: (p.preguntas || []).map(q => ({ id: q.id, texto: q.texto || '', tipo: q.tipo || 'abierta',
        obligatoria: q.obligatoria !== false, opcionesTxt: (q.opciones || []).join('\n') })) };
  }

  /** Del borrador a lo que se manda. El servidor valida igual y rechaza lo que no cierra. */
  function plantillaDe(b) {
    return { id: b.id, titulo: b.titulo, intro: b.intro, gracias: b.gracias,
      preguntas: b.preguntas.map((q) => {
        const o = { id: q.id, texto: q.texto, tipo: q.tipo, obligatoria: !!q.obligatoria };
        if (q.tipo === 'una' || q.tipo === 'varias') {
          o.opciones = String(q.opcionesTxt || '').split('\n').map(s => s.trim()).filter(Boolean);
        }
        return o;
      }) };
  }

  /** Lo que ve el cliente, armado desde el borrador: la misma forma que `paraPuerta`. */
  function vistaDe(b, nombre) {
    const p = plantillaDe(b);
    return { titulo: p.titulo, intro: p.intro, gracias: p.gracias, saludo: 'Hola, ' + (nombre || 'Nombre'),
      preguntas: p.preguntas.filter(q => q.texto).map(q => Object.assign({}, q, { opciones: q.opciones || undefined })) };
  }

  /** El diff para el modal de confirmación: campo por campo, antes y después. */
  function cambiosDe(antes, despues) {
    const out = [];
    const a = antes || { titulo: '', intro: '', gracias: '', preguntas: [] };
    [['titulo', 'Título'], ['intro', 'Introducción'], ['gracias', 'Agradecimiento']].forEach(([k, l]) => {
      if ((a[k] || '') !== (despues[k] || '')) out.push({ label: l, antes: a[k] || '—', despues: despues[k] || '—' });
    });
    const na = (a.preguntas || []).length, nd = despues.preguntas.length;
    if (na !== nd) out.push({ label: 'Cantidad de preguntas', antes: String(na), despues: String(nd) });
    const n = Math.max(na, nd);
    for (let i = 0; i < n; i++) {
      const x = (a.preguntas || [])[i], y = despues.preguntas[i];
      const fx = x ? [x.texto, x.tipo, x.obligatoria ? 'obligatoria' : 'opcional', (x.opciones || []).join(' | ')].join(' · ') : '—';
      const fy = y ? [y.texto, y.tipo, y.obligatoria ? 'obligatoria' : 'opcional', (y.opciones || []).join(' | ')].join(' · ') : '—';
      if (fx !== fy) out.push({ label: 'Pregunta ' + (i + 1), antes: fx, despues: fy });
    }
    return out;
  }

  function fechaCorta(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '—';
  }
  function faltanLink() {
    const f = adm.f, out = [];
    if (!f.plantillaId) out.push('la plantilla');
    if (!String(f.nombre).trim()) out.push('el nombre');
    if (!String(f.whatsapp).trim()) out.push('el WhatsApp');
    return out;
  }
  function chipEstado(l) {
    const t = { enviado: ['#7BB5DA', 'enviado'], abierto: ['#F8AC2F', 'abierto'], respondido: ['#4ade80', 'respondido'],
      vencido: ['#fbbf24', 'vencido'], revocado: ['#f87171', 'revocado'] }[l.estadoEfectivo] || ['#7BB5DA', l.estadoEfectivo];
    return '<span style="color:' + t[0] + ';border:1px solid currentColor;border-radius:999px;padding:0 .45rem;font-size:11px;white-space:nowrap">' + esc(t[1]) + '</span>';
  }

  /* ------------------------------------------------------------ HTML */

  const CL_INP = 'w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm';
  const lab = (txt, cuerpo) => '<label class="block"><span class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">' + esc(txt) + '</span>' + cuerpo + '</label>';

  function editorHtml() {
    if (adm.errorCarga) return '';
    if (!adm.plantillas.length) {
      return '<p class="text-xs text-muted">Todavía no hay plantillas. «Sembrar» crea las dos de arranque (A · probaron y no siguieron, B · clientes activos); nunca pisa lo que ya editaste.</p>'
        + '<button type="button" data-enc="sembrar" class="mt-2 bg-accent text-base font-semibold text-sm rounded-md px-4 py-2">Sembrar las plantillas A y B</button>';
    }
    const b = adm.borrador;
    const sel = '<select data-enc="elegir-plantilla" class="' + CL_INP + '" aria-label="Plantilla a editar">'
      + adm.plantillas.map(p => '<option value="' + esc(p.id) + '"' + (p.id === adm.editId ? ' selected' : '') + '>' + esc(p.id.toUpperCase() + ' · ' + p.titulo) + '</option>').join('') + '</select>';
    if (!b) return lab('Plantilla a editar', sel);
    const preg = b.preguntas.map((q, i) => '<div class="rounded-lg border border-hairline p-3 mt-3" data-enc-preg="' + i + '">'
      + '<div class="flex flex-wrap items-center gap-2 mb-2"><span class="font-display uppercase text-xs text-ink">Pregunta ' + (i + 1) + '</span>'
      + '<span class="ml-auto flex gap-1">'
      + '<button type="button" data-enc="subir" data-i="' + i + '" class="border border-hairline rounded px-2 py-1 text-xs hover:bg-surface2" aria-label="Subir la pregunta ' + (i + 1) + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>'
      + '<button type="button" data-enc="bajar" data-i="' + i + '" class="border border-hairline rounded px-2 py-1 text-xs hover:bg-surface2" aria-label="Bajar la pregunta ' + (i + 1) + '"' + (i === b.preguntas.length - 1 ? ' disabled' : '') + '>↓</button>'
      + '<button type="button" data-enc="borrar" data-i="' + i + '" class="border border-hairline rounded px-2 py-1 text-xs hover:bg-surface2" aria-label="Borrar la pregunta ' + (i + 1) + '">Borrar</button></span></div>'
      + '<div class="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">'
      + lab('Texto', '<input type="text" data-enc-campo="texto" data-i="' + i + '" maxlength="300" value="' + esc(q.texto) + '" class="' + CL_INP + '">')
      + lab('Tipo', '<select data-enc-campo="tipo" data-i="' + i + '" class="' + CL_INP + '">'
        + TIPOS.map(t => '<option value="' + t[0] + '"' + (t[0] === q.tipo ? ' selected' : '') + '>' + esc(t[1]) + '</option>').join('') + '</select>')
      + '</div>'
      + ((q.tipo === 'una' || q.tipo === 'varias')
        ? '<div class="mt-3">' + lab('Opciones (una por línea, de 2 a 12)', '<textarea rows="4" data-enc-campo="opcionesTxt" data-i="' + i + '" class="' + CL_INP + '">' + esc(q.opcionesTxt) + '</textarea>') + '</div>' : '')
      + '<label class="flex items-center gap-2 text-xs text-ink mt-3"><input type="checkbox" data-enc-campo="obligatoria" data-i="' + i + '"' + (q.obligatoria ? ' checked' : '') + '> Obligatoria</label>'
      + '</div>').join('');
    return lab('Plantilla a editar', sel)
      + '<div class="grid grid-cols-1 gap-3 mt-3">'
      + lab('Título', '<input type="text" data-enc-campo="titulo" maxlength="300" value="' + esc(b.titulo) + '" class="' + CL_INP + '">')
      + lab('Introducción', '<textarea rows="3" data-enc-campo="intro" class="' + CL_INP + '">' + esc(b.intro) + '</textarea>')
      + lab('Agradecimiento (al terminar)', '<input type="text" data-enc-campo="gracias" maxlength="300" value="' + esc(b.gracias) + '" class="' + CL_INP + '">')
      + '</div>' + preg
      + '<div class="flex flex-wrap gap-3 mt-3">'
      + '<button type="button" data-enc="agregar" class="border border-hairline rounded-md px-3 py-2 text-sm hover:bg-surface2"' + (b.preguntas.length >= 20 ? ' disabled' : '') + '>Agregar pregunta</button>'
      + '<button type="button" data-enc="guardar-plantilla" class="bg-accent text-base font-semibold text-sm rounded-md px-4 py-2"' + (adm.yendo ? ' disabled' : '') + '>Guardar plantilla</button></div>'
      + '<div class="mt-5"><p class="font-display uppercase tracking-wide text-xs text-ink mb-2">Así lo ve el cliente</p>'
      + '<div id="encVista" class="rounded-xl p-4" style="background:#0A1930;max-width:560px"></div></div>';
  }

  function formLinkHtml() {
    if (!adm.plantillas.length) return '';
    const f = adm.f, falta = faltanLink();
    return '<div class="mt-6"><p class="font-display uppercase tracking-wide text-xs text-ink mb-2">Generar un link para una persona</p>'
      + '<div class="grid grid-cols-1 md:grid-cols-3 gap-3">'
      + lab('Nombre', '<input type="text" data-enc-link="nombre" value="' + esc(f.nombre) + '" class="' + CL_INP + '" placeholder="Nombre y apellido">')
      + lab('WhatsApp (obligatorio)', '<input type="tel" data-enc-link="whatsapp" value="' + esc(f.whatsapp) + '" class="' + CL_INP + '" placeholder="221 555 1234">')
      + lab('Plantilla', '<select data-enc-link="plantillaId" class="' + CL_INP + '"><option value="">Elegir…</option>'
        + adm.plantillas.map(p => '<option value="' + esc(p.id) + '"' + (p.id === f.plantillaId ? ' selected' : '') + '>' + esc(p.id.toUpperCase() + ' · ' + p.titulo) + '</option>').join('') + '</select>')
      + '</div><div class="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 mt-3">'
      + lab('Nota interna (opcional)', '<input type="text" data-enc-link="nota" value="' + esc(f.nota) + '" class="' + CL_INP + '" placeholder="Quién es, de dónde lo conocemos…">')
      + lab('Vigencia', '<select data-enc-link="dias" class="' + CL_INP + '">' + DIAS.map(d => '<option value="' + d + '"' + (Number(f.dias) === d ? ' selected' : '') + '>' + d + ' días</option>').join('') + '</select>')
      + '</div><p id="encFalta" class="text-[11px] text-muted mt-3">' + (falta.length ? 'Falta ' + esc(falta.join(', ')) + '.' : 'El link es propio de esa persona: acepta una sola respuesta.') + '</p>'
      + '<button type="button" data-enc="crear-link" id="encCrear" class="bg-accent text-base font-semibold text-sm rounded-md px-4 py-2 mt-2 disabled:opacity-50"' + (falta.length || adm.yendo ? ' disabled' : '') + '>' + (adm.yendo ? 'Guardando…' : 'Generar el link') + '</button></div>';
  }

  function envioHtml() {
    const e = adm.envio;
    if (!e) return '';
    return '<div class="mt-4 rounded-lg border p-3" data-enc-envio="1" style="border-color:#1f5c43;background:rgba(74,222,128,.06)">'
      + '<p class="text-xs text-ink mb-2"><strong>Link listo para ' + esc(e.registro.nombre) + '</strong> · vence el ' + esc(fechaCorta(e.registro.vence)) + '. Se muestra solo ahora: para volver a mandarlo, «Regenerar» crea uno nuevo.</p>'
      + '<div class="flex flex-wrap gap-2 items-center mb-2">'
      + (/^https:\/\/wa\.me\//.test(e.whatsappUrl) ? '<a href="' + esc(e.whatsappUrl) + '" target="_blank" rel="noopener" class="font-semibold text-sm rounded-md px-4 py-2" style="background:#25d366;color:#052e16">Enviar por WhatsApp</a>' : '')
      + '<button type="button" data-enc="copiar" class="text-xs border border-hairline rounded px-3 py-2 hover:bg-surface2">Copiar el mensaje</button>'
      + '<span id="encCopiado" class="text-xs text-muted" role="status">' + esc(adm.copiado) + '</span></div>'
      + '<textarea id="encMensaje" readonly rows="8" class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-xs" aria-label="Mensaje de invitación"></textarea></div>';
  }

  function listaHtml() {
    if (adm.cargando && !adm.cargado) return '<p class="text-xs text-muted mt-4" role="status">Leyendo las encuestas…</p>';
    if (adm.errorCarga) return '<div class="mt-4" role="alert"><p class="text-sm" style="color:#f87171">No se pudieron leer las encuestas. ' + esc(adm.error) + '</p>'
      + '<button type="button" data-enc="reintentar" class="mt-2 bg-accent text-base font-semibold text-sm rounded-md px-4 py-2">Reintentar</button></div>';
    if (adm.error) return '<p class="text-xs mt-4" style="color:#f87171" role="alert">' + esc(adm.error) + '</p>';
    if (!adm.links.length) return '<p class="text-xs text-muted mt-4">Todavía no mandaste ningún link.</p>';
    return '<div class="scrollbox mt-4"><table class="w-full text-xs"><thead><tr><th>Persona</th><th>Plantilla</th><th>Estado</th><th>Creado</th><th>Vence</th><th></th></tr></thead><tbody>'
      + adm.links.map((l) => {
        const resp = adm.respuestas[l.id];
        return '<tr><td>' + esc(l.nombre) + (l.nota ? '<br><span class="text-muted">' + esc(l.nota) + '</span>' : '') + '</td>'
          + '<td>' + esc(String(l.plantillaId || '').toUpperCase()) + '</td><td>' + chipEstado(l) + '</td>'
          + '<td>' + esc(fechaCorta(l.creado)) + '</td><td>' + esc(fechaCorta(l.vence)) + '</td>'
          + '<td class="whitespace-nowrap">'
          + (resp ? '<button type="button" data-enc="ver" data-id="' + esc(l.id) + '" class="border border-hairline rounded px-2 py-1 hover:bg-surface2">Ver respuesta</button> ' : '')
          + (l.estadoEfectivo !== 'respondido' ? '<button type="button" data-enc="regenerar" data-id="' + esc(l.id) + '" class="border border-hairline rounded px-2 py-1 hover:bg-surface2">Regenerar</button> ' : '')
          + (l.estadoEfectivo !== 'respondido' && l.estadoEfectivo !== 'revocado' ? '<button type="button" data-enc="revocar" data-id="' + esc(l.id) + '" class="border border-hairline rounded px-2 py-1 hover:bg-surface2">Revocar</button>' : '')
          + '</td></tr>';
      }).join('') + '</tbody></table></div><div id="encRespuesta" class="mt-4"></div>';
  }

  function adminHtml() {
    if (adm.abierto && !adm.cargado && !adm.cargando) setTimeout(cargar, 0);
    return '<details class="card hub-plegable rounded-xl border border-hairline" id="encDetails"' + (adm.abierto ? ' open' : '') + '>'
      + '<summary class="cursor-pointer p-4 sm:p-5"><span class="font-display uppercase tracking-wide text-sm text-ink">📝 Encuestas</span>'
      + '<span class="text-[11px] text-muted ml-2">un link por persona que solo abre la encuesta</span></summary>'
      + '<div class="px-4 sm:px-5 pb-4 sm:pb-5">' + (adm.abierto ? '<div id="encEditor">' + editorHtml() + '</div>' + formLinkHtml() + envioHtml() + listaHtml() : '') + '</div></details>';
  }

  /* ------------------------------------------------------ DOM / estado */

  function raiz() { return typeof document !== 'undefined' ? document.getElementById('hubEncuestas') : null; }

  /** Después de repintar: lo que NO puede ir en un string (texto del servidor
      y la vista previa, que es el render real). */
  function posPintado() {
    if (typeof document === 'undefined') return;
    montarVista();
    const m = document.getElementById('encMensaje');
    if (m && adm.envio) m.value = adm.envio.mensaje;
    pintarRespuesta();
  }
  function montarVista() {
    const v = typeof document !== 'undefined' && document.getElementById('encVista');
    if (!v || !adm.borrador || typeof SGADD_ENCUESTA_RENDER === 'undefined') return;
    SGADD_ENCUESTA_RENDER.montar(v, vistaDe(adm.borrador, adm.f.nombre.split(' ')[0]), { vistaPrevia: true });
  }
  function pintarRespuesta() {
    const c = typeof document !== 'undefined' && document.getElementById('encRespuesta');
    if (!c) return;
    c.textContent = '';
    const l = adm.links.find(x => x.id === adm.verId), r = l && adm.respuestas[l.id];
    if (!l || !r) return;
    const tit = document.createElement('p');
    tit.className = 'font-display uppercase tracking-wide text-xs text-ink mb-2';
    tit.textContent = 'Respuesta de ' + l.nombre + ' · ' + fechaCorta(r.fecha);
    c.appendChild(tit);
    ((l.plantilla && l.plantilla.preguntas) || []).forEach((q) => {
      const v = (r.respuestas || {})[q.id];
      const caja = document.createElement('div');
      caja.className = 'rounded-lg border border-hairline p-3 mb-2';
      const p = document.createElement('p');
      p.className = 'text-xs text-muted';
      p.textContent = q.texto;
      const a = document.createElement('p');
      a.className = 'text-sm text-ink';
      a.style.whiteSpace = 'pre-wrap';
      a.textContent = v == null ? '(sin respuesta)' : (Array.isArray(v) ? v.join(' · ') : (v === 'si' ? 'Sí' : (v === 'no' ? 'No' : String(v))));
      caja.appendChild(p); caja.appendChild(a);
      c.appendChild(caja);
    });
  }

  function repintar() {
    const r = raiz();
    if (!r) return;
    r.innerHTML = adminHtml();
    posPintado();
  }

  function cargar() {
    adm.cargando = true; adm.error = ''; adm.errorCarga = false;
    return SGADD_DATA.encuestas().then((r) => {
      adm.plantillas = r.plantillas || []; adm.links = r.links || []; adm.respuestas = r.respuestas || {};
      adm.cargado = true; adm.cargando = false; adm.sucio = false;
      if (!adm.editId && adm.plantillas.length) elegirPlantilla(adm.plantillas[0].id, true);
      else if (adm.editId && !adm.plantillas.some(p => p.id === adm.editId)) { adm.editId = ''; adm.borrador = null; }
      if (!adm.f.plantillaId && adm.plantillas.length) adm.f.plantillaId = adm.plantillas[0].id;
      repintar();
    }).catch((e) => { adm.cargando = false; adm.cargado = true; adm.errorCarga = true; adm.error = (e && e.message) || ''; repintar(); });
  }

  function elegirPlantilla(id, sinRepintar) {
    const p = adm.plantillas.find(x => x.id === id);
    adm.editId = p ? p.id : '';
    adm.borrador = borradorDe(p);
    adm.sucio = false;
    if (!sinRepintar) repintar();
  }

  /* Nada se aplica en silencio (punto 30): cada acción pasa por el modal. */
  function hacer(pedido, cambios, titulo, confirmar) {
    const correr = () => {
      adm.yendo = true; adm.error = ''; repintar();
      return SGADD_DATA.guardarEncuesta(pedido).then((r) => {
        adm.yendo = false;
        /* Revocar o regenerar otro link: el «Link listo» de ESE ya no sirve. */
        if ((pedido.accion === 'revocar' || pedido.accion === 'regenerar') && adm.envio && adm.envio.registro && adm.envio.registro.id === pedido.id) adm.envio = null;
        if (pedido.accion === 'guardarPlantilla') adm.sucio = false;
        if (r.link) adm.copiado = '';
        if (r.link) adm.envio = { registro: r.registro, link: r.link, mensaje: r.mensaje, whatsappUrl: r.whatsappUrl };
        if (pedido.accion === 'crearLink') { adm.f.nombre = ''; adm.f.whatsapp = ''; adm.f.nota = ''; }
        return cargar();
      }).catch((e) => { adm.yendo = false; adm.error = (e && e.message) || 'No se pudo guardar.'; repintar(); });
    };
    if (typeof SGADD_CONFIRMAR !== 'undefined') {
      SGADD_CONFIRMAR.abrir({ titulo: titulo, confirmar: confirmar, cambios: cambios, alConfirmar: correr });
      return null;
    }
    return correr();
  }

  function guardarPlantilla() {
    if (!adm.borrador) return null;
    const nueva = plantillaDe(adm.borrador);
    const previa = adm.plantillas.find(p => p.id === nueva.id);
    return hacer({ accion: 'guardarPlantilla', plantilla: nueva }, cambiosDe(previa, nueva),
      'Guardar la plantilla ' + nueva.id.toUpperCase(), 'Guardar');
  }
  function crearLink() {
    if (faltanLink().length) return null;
    const f = adm.f, p = adm.plantillas.find(x => x.id === f.plantillaId) || {};
    return hacer({ accion: 'crearLink', plantillaId: f.plantillaId, nombre: f.nombre, whatsapp: f.whatsapp, dias: Number(f.dias), nota: f.nota }, [
      { label: 'Persona', antes: '—', despues: f.nombre + ' · ' + f.whatsapp },
      { label: 'Encuesta', antes: '—', despues: (f.plantillaId || '').toUpperCase() + ' · ' + (p.titulo || '') + ' (queda congelada tal como está hoy)' },
      { label: 'Vigencia', antes: '—', despues: f.dias + ' días · una sola respuesta' },
    ], 'Generar el link de la encuesta', 'Generar');
  }
  function accionLink(accion, id) {
    const l = adm.links.find(x => x.id === id) || {};
    const t = { regenerar: ['Regenerar el link', 'Regenerar', [{ label: 'Link', antes: 'el actual', despues: 'uno nuevo (el actual deja de servir)' }]],
      revocar: ['Revocar el link', 'Revocar', [{ label: 'Estado', antes: l.estadoEfectivo || 'activo', despues: 'revocado (ya no abre la encuesta)' }]] }[accion];
    if (!t) return null;
    return hacer({ accion: accion, id: id }, [{ label: 'Persona', antes: '—', despues: l.nombre || id }].concat(t[2]), t[0], t[1]);
  }

  function leerValor(n) { return n.type === 'checkbox' ? n.checked : n.value; }

  function enClick(ev) {
    const t = ev.target && ev.target.closest && ev.target.closest('#hubEncuestas [data-enc]');
    if (!t) return;
    const a = t.getAttribute('data-enc'), i = Number(t.getAttribute('data-i')), b = adm.borrador;
    if (a === 'sembrar') return void hacer({ accion: 'sembrar' }, [{ label: 'Plantillas', antes: 'ninguna', despues: 'A y B de arranque' }], 'Sembrar las plantillas', 'Sembrar');
    if (a === 'agregar' && b && b.preguntas.length < 20) {
      let n = b.preguntas.length + 1;
      while (b.preguntas.some(q => q.id === 'p' + n)) n++;
      b.preguntas.push({ id: 'p' + n, texto: '', tipo: 'abierta', obligatoria: false, opcionesTxt: '' });
      adm.sucio = true;
      return repintar();
    }
    if (a === 'borrar' && b) { b.preguntas.splice(i, 1); adm.sucio = true; return repintar(); }
    if (a === 'reintentar') { adm.errorCarga = false; adm.cargado = false; adm.error = ''; repintar(); return void cargar(); }
    if ((a === 'subir' || a === 'bajar') && b) {
      const j = a === 'subir' ? i - 1 : i + 1;
      if (j < 0 || j >= b.preguntas.length) return;
      const x = b.preguntas[i]; b.preguntas[i] = b.preguntas[j]; b.preguntas[j] = x;
      adm.sucio = true;
      return repintar();
    }
    if (a === 'guardar-plantilla') return void guardarPlantilla();
    if (a === 'crear-link') return void crearLink();
    if (a === 'copiar') {
      const dec = (txt) => { adm.copiado = txt; const n = document.getElementById('encCopiado'); if (n) n.textContent = txt; };
      const falla = () => dec('No se pudo copiar, seleccioná el texto.');
      try {
        navigator.clipboard.writeText(adm.envio.mensaje).then(() => dec('Copiado'), falla);
      } catch (e) { falla(); }
      return;
    }
    if (a === 'ver') { adm.verId = t.getAttribute('data-id'); return pintarRespuesta(); }
    if (a === 'regenerar' || a === 'revocar') return void accionLink(a, t.getAttribute('data-id'));
  }

  function enCambio(ev) {
    const n = ev.target;
    if (!n || !n.closest || !n.closest('#hubEncuestas')) return;
    /* Un select dispara input y change: la plantilla y el tipo actúan solo en
       `change` (un evento), así no se repinta ni se pregunta dos veces. */
    if (n.getAttribute('data-enc') === 'elegir-plantilla') {
      if (ev.type !== 'change') return;
      if (adm.sucio && typeof window !== 'undefined' && window.confirm
        && !window.confirm('Tenés cambios sin guardar en esta plantilla. Si cambiás de plantilla se pierden. ¿Cambiar igual?')) {
        n.value = adm.editId;
        return;
      }
      return elegirPlantilla(n.value);
    }
    const campo = n.getAttribute('data-enc-campo');
    if (campo && adm.borrador) {
      const i = n.getAttribute('data-i');
      const dest = i == null ? adm.borrador : adm.borrador.preguntas[Number(i)];
      if (!dest) return;
      if (campo === 'tipo' && ev.type !== 'change') return;
      dest[campo] = leerValor(n);
      adm.sucio = true;
      /* El tipo cambia qué campos hay (opciones): repinta. El resto solo
         actualiza la vista previa para no perder el foco al tipear. */
      if (campo === 'tipo') return repintar();
      return montarVista();
    }
    const lk = n.getAttribute('data-enc-link');
    if (lk && lk in adm.f) {
      adm.f[lk] = lk === 'dias' ? Number(n.value) : n.value;
      const falta = faltanLink();
      const b = document.getElementById('encCrear'), tx = document.getElementById('encFalta');
      if (b) b.disabled = !!falta.length || adm.yendo;
      if (tx) tx.textContent = falta.length ? 'Falta ' + falta.join(', ') + '.' : 'El link es propio de esa persona: acepta una sola respuesta.';
    }
  }

  let enganchado = false;
  function iniciar() {
    if (enganchado || typeof document === 'undefined') return;
    enganchado = true;
    document.addEventListener('click', enClick);
    document.addEventListener('input', enCambio);
    document.addEventListener('change', enCambio);
    /* `toggle` no burbujea: se captura. El plegado vive en el módulo y no en el
       DOM (punto 13): la pestaña se repinta entera y un `open` se perdería. */
    document.addEventListener('toggle', (ev) => {
      const d = ev.target;
      if (!d || d.id !== 'encDetails' || adm.abierto === d.open) return;
      adm.abierto = d.open;
      repintar();
    }, true);
  }

  /** El contenedor que monta el hub. Los listeners se enganchan una sola vez. */
  function adminHtmlMontar() {
    iniciar();
    return adminHtml();
  }

  return { adminHtml: adminHtmlMontar, borradorDe, plantillaDe, vistaDe, cambiosDe, faltanLink, chipEstado,
    cargar, repintar, posPintado, accionLink, _adm: adm };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_ENCUESTAS_ADMIN;
