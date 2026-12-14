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

   EL LINK DE EQUIPO (punto 190): «Generar link» elige entre «Una persona» y
   «Equipo del club». En equipo el nombre y el WhatsApp son del CONTACTO, el
   cupo se propone con los usuarios registrados del club (`staffPorClub`, solo
   cantidades) y es editable de 1 a 15. Crear, sumar lugares, cerrar y
   regenerar pasan por SGADD_CONFIRMAR; el recordatorio no escribe nada y por
   eso no confirma.
   ===================================================================== */

const SGADD_ENCUESTAS_ADMIN = (function () {
  'use strict';

  const TIPOS = [
    ['abierta', 'Texto libre'], ['una', 'Una opción'], ['varias', 'Varias opciones'], ['escala', 'Escala 1 a 5'], ['sino', 'Sí / No'],
  ];
  const DIAS = [7, 14, 30];
  const CUPO_MAX = 15, CUPO_DEFECTO = 3;

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const adm = { abierto: false, cargado: false, cargando: false, error: '', plantillas: [], links: [], respuestas: {},
    editId: '', borrador: null, envio: null, yendo: false, verId: '', sucio: false, errorCarga: false, copiado: '',
    staffPorClub: {}, recordatorio: null, copiadoRec: '', sumar: null, verResultados: false,
    f: { tipo: 'persona', plantillaId: '', nombre: '', whatsapp: '', dias: 14, nota: '', clubId: '', cupo: CUPO_DEFECTO } };

  /* ----------------------------------------------------------- PURAS */

  /** De la plantilla del servidor al borrador editable: las opciones pasan a un
      texto con una por línea. */
  function borradorDe(p) {
    if (!p) return null;
    return { id: p.id, titulo: p.titulo || '', intro: p.intro || '', gracias: p.gracias || '',
      preguntas: (p.preguntas || []).map(q => ({ id: q.id, texto: q.texto || '', tipo: q.tipo || 'abierta',
        obligatoria: q.obligatoria !== false, rol: !!q.rol, opcionesTxt: (q.opciones || []).join('\n') })) };
  }

  /** Del borrador a lo que se manda. El servidor valida igual y rechaza lo que no cierra. */
  function plantillaDe(b) {
    return { id: b.id, titulo: b.titulo, intro: b.intro, gracias: b.gracias,
      preguntas: b.preguntas.map((q) => {
        const o = { id: q.id, texto: q.texto, tipo: q.tipo, obligatoria: !!q.obligatoria };
        /* La marca de «pregunta del rol» tiene su control en el editor («Es la pregunta de
           rol»). Se manda SIEMPRE, también `false`: sin el false explícito el servidor
           volvería a aplicar el default de las plantillas viejas y la destildada no valdría. */
        o.rol = !!q.rol;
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

  /** La marca «es la pregunta de rol»: a lo sumo UNA por plantilla (el servidor también lo exige).
      Marcar una desmarca las demás. */
  function marcarRol(b, i, valor) {
    if (!b || !b.preguntas[i]) return;
    b.preguntas.forEach((q) => { q.rol = false; });
    if (valor) b.preguntas[i].rol = true;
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
    if (!String(f.nombre).trim()) out.push(f.tipo === 'equipo' ? 'el nombre del contacto' : 'el nombre');
    if (!String(f.whatsapp).trim()) out.push('el WhatsApp');
    if (f.tipo === 'equipo' && !cupoValido(f.cupo)) out.push('el cupo (de 1 a ' + CUPO_MAX + ')');
    return out;
  }
  function cupoValido(v) { const n = Number(v); return v !== '' && v != null && Number.isInteger(n) && n >= 1 && n <= CUPO_MAX; }
  /** El cupo que se propone al elegir un club: sus usuarios registrados (mínimo 1, tope
      15). Si el servidor no trajo el dato de ese club, 3. */
  function cupoPropuesto(clubId, staff) {
    const s = staff || {};
    if (!clubId || !Object.prototype.hasOwnProperty.call(s, clubId) || !Number.isFinite(Number(s[clubId]))) return CUPO_DEFECTO;
    return Math.min(CUPO_MAX, Math.max(1, Math.floor(Number(s[clubId]))));
  }
  /** Los clubes del catálogo que el panel ya tiene (no pide nada nuevo). */
  function clubesDelCatalogo() {
    const cs = (typeof SGADD_CLIENTES !== 'undefined' && SGADD_CLIENTES.estado && SGADD_CLIENTES.estado.clubes) || [];
    return cs.filter(c => c && c.id).map(c => ({ id: String(c.id), nombre: String(c.nombre || c.id) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }
  function notaLink() {
    return adm.f.tipo === 'equipo' ? 'Un solo link para todo el cuerpo técnico: cada uno responde con su nombre y rol, hasta el cupo.'
      : 'El link es propio de esa persona: acepta una sola respuesta.';
  }
  function chipEstado(l) {
    const t = { enviado: ['#7BB5DA', 'enviado'], abierto: ['#F8AC2F', 'abierto'], respondido: ['#4ade80', 'respondido'], completo: ['#4ade80', 'completo'],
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
      + '<label class="flex items-center gap-2 text-xs text-ink mt-2"><input type="checkbox" data-enc-campo="rol" data-i="' + i + '"' + (q.rol ? ' checked' : '') + '> Es la pregunta de rol (no se muestra en links de equipo)</label>'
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
    const eq = f.tipo === 'equipo';
    const clubes = clubesDelCatalogo();
    return '<div class="mt-6"><p class="font-display uppercase tracking-wide text-xs text-ink mb-2">Generar un link</p>'
      + '<div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">'
      + lab('Para', '<select data-enc-link="tipo" class="' + CL_INP + '"><option value="persona"' + (eq ? '' : ' selected') + '>Una persona</option>'
        + '<option value="equipo"' + (eq ? ' selected' : '') + '>Equipo del club</option></select>')
      + (eq ? lab('Cliente (propone el cupo)', '<select data-enc-link="clubId" class="' + CL_INP + '"><option value="">Sin elegir</option>'
          + clubes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === f.clubId ? ' selected' : '') + '>' + esc(c.nombre) + '</option>').join('') + '</select>')
        + lab('Cupo de respuestas (1 a ' + CUPO_MAX + ')', '<input type="number" min="1" max="' + CUPO_MAX + '" step="1" data-enc-link="cupo" value="' + esc(f.cupo) + '" class="' + CL_INP + '">') : '')
      + '</div>'
      + '<div class="grid grid-cols-1 md:grid-cols-3 gap-3">'
      + lab(eq ? 'Nombre del contacto' : 'Nombre', '<input type="text" data-enc-link="nombre" value="' + esc(f.nombre) + '" class="' + CL_INP + '" placeholder="Nombre y apellido">')
      + lab('WhatsApp (obligatorio)', '<input type="tel" data-enc-link="whatsapp" value="' + esc(f.whatsapp) + '" class="' + CL_INP + '" placeholder="221 555 1234">')
      + lab('Plantilla', '<select data-enc-link="plantillaId" class="' + CL_INP + '"><option value="">Elegir…</option>'
        + adm.plantillas.map(p => '<option value="' + esc(p.id) + '"' + (p.id === f.plantillaId ? ' selected' : '') + '>' + esc(p.id.toUpperCase() + ' · ' + p.titulo) + '</option>').join('') + '</select>')
      + '</div><div class="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 mt-3">'
      + lab('Nota interna (opcional)', '<input type="text" data-enc-link="nota" value="' + esc(f.nota) + '" class="' + CL_INP + '" placeholder="Quién es, de dónde lo conocemos…">')
      + lab('Vigencia', '<select data-enc-link="dias" class="' + CL_INP + '">' + DIAS.map(d => '<option value="' + d + '"' + (Number(f.dias) === d ? ' selected' : '') + '>' + d + ' días</option>').join('') + '</select>')
      + '</div><p id="encFalta" class="text-[11px] text-muted mt-3">' + (falta.length ? 'Falta ' + esc(falta.join(', ')) + '.' : esc(notaLink())) + '</p>'
      + '<button type="button" data-enc="crear-link" id="encCrear" class="bg-accent text-base font-semibold text-sm rounded-md px-4 py-2 mt-2 disabled:opacity-50"' + (falta.length || adm.yendo ? ' disabled' : '') + '>' + (adm.yendo ? 'Guardando…' : 'Generar el link') + '</button></div>';
  }

  function envioHtml() {
    const e = adm.envio;
    if (!e) return '';
    return '<div class="mt-4 rounded-lg border p-3" data-enc-envio="1" style="border-color:#1f5c43;background:rgba(74,222,128,.06)">'
      + (e.recordatorio
        ? '<p class="text-xs text-ink mb-2"><strong>Recordatorio para ' + esc(e.registro.nombre) + '</strong> · no lleva el link: se le pide que reenvíe el que ya tiene.</p>'
        : '<p class="text-xs text-ink mb-2"><strong>Link listo para ' + esc(e.registro.nombre) + '</strong> · vence el ' + esc(fechaCorta(e.registro.vence)) + '. Se muestra solo ahora: para volver a mandarlo, «Regenerar» crea uno nuevo.</p>')
      + '<div class="flex flex-wrap gap-2 items-center mb-2">'
      + (/^https:\/\/wa\.me\//.test(e.whatsappUrl) ? '<a href="' + esc(e.whatsappUrl) + '" target="_blank" rel="noopener" class="font-semibold text-sm rounded-md px-4 py-2" style="background:#25d366;color:#052e16">Enviar por WhatsApp</a>' : '')
      + '<button type="button" data-enc="copiar" class="text-xs border border-hairline rounded px-3 py-2 hover:bg-surface2">Copiar el mensaje</button>'
      + '<span id="encCopiado" class="text-xs text-muted" role="status">' + esc(adm.copiado) + '</span></div>'
      + '<textarea id="encMensaje" readonly rows="8" class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-xs" aria-label="Mensaje de invitación"></textarea></div>';
  }

  /** «Equipo · 2 de 3 respondieron». */
  function chipEquipo(l) {
    return '<span style="color:#7BB5DA;border:1px solid currentColor;border-radius:999px;padding:0 .45rem;font-size:11px;white-space:nowrap">Equipo · '
      + esc(l.respondidos || 0) + ' de ' + esc(l.cupo) + ' respondieron</span>';
  }

  /** El recordatorio vive APARTE del «Link listo»: no lo pisa. */
  function recordatorioHtml() {
    const e = adm.recordatorio;
    if (!e) return '';
    return '<div class="mt-4 rounded-lg border p-3" data-enc-rec="1" style="border-color:#1f5c43;background:rgba(74,222,128,.06)">'
      + '<p class="text-xs text-ink mb-2"><strong>Recordatorio para ' + esc(e.registro.nombre) + '</strong> · no lleva el link: se le pide que reenvíe el que ya tiene.</p>'
      + '<div class="flex flex-wrap gap-2 items-center mb-2">'
      + (/^https:\/\/wa\.me\//.test(e.whatsappUrl) ? '<a href="' + esc(e.whatsappUrl) + '" target="_blank" rel="noopener" class="font-semibold text-sm rounded-md px-4 py-2" style="background:#25d366;color:#052e16">Enviar por WhatsApp</a>' : '')
      + '<button type="button" data-enc="copiar-rec" class="text-xs border border-hairline rounded px-3 py-2 hover:bg-surface2">Copiar el mensaje</button>'
      + '<button type="button" data-enc="cerrar-rec" class="text-xs border border-hairline rounded px-3 py-2 hover:bg-surface2">Cerrar</button>'
      + '<span id="encCopiadoRec" class="text-xs text-muted" role="status">' + esc(adm.copiadoRec) + '</span></div>'
      + '<textarea id="encMensajeRec" readonly rows="6" class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-xs" aria-label="Mensaje del recordatorio"></textarea></div>';
  }
  /** El cupo nuevo de «Sumar lugares», en un campo del panel (no un window.prompt). */
  function sumarHtml() {
    const x = adm.sumar;
    if (!x) return '';
    const l = adm.links.find(k => k.id === x.id) || {};
    return '<div class="mt-4 rounded-lg border border-hairline p-3" data-enc-sumar-form="1">'
      + '<p class="text-xs text-ink mb-2"><strong>Sumar lugares a ' + esc(l.nombre || '') + '</strong> · cupo actual ' + esc(l.cupo) + ', hasta ' + CUPO_MAX + '. Solo se puede subir.</p>'
      + '<div class="flex flex-wrap gap-2 items-end">'
      + lab('Cupo nuevo', '<input type="number" min="' + esc(Number(l.cupo || 0) + 1) + '" max="' + CUPO_MAX + '" step="1" data-enc-sumar="valor" value="' + esc(x.valor) + '" class="' + CL_INP + '">')
      + '<button type="button" data-enc="sumar-ok" class="bg-accent text-base font-semibold text-sm rounded-md px-4 py-2">Revisar y sumar</button>'
      + '<button type="button" data-enc="sumar-cancelar" class="border border-hairline rounded-md px-3 py-2 text-sm hover:bg-surface2">Cancelar</button></div></div>';
  }

  function listaHtml() {
    if (adm.cargando && !adm.cargado) return '<p class="text-xs text-muted mt-4" role="status">Leyendo las encuestas…</p>';
    if (adm.errorCarga) return '<div class="mt-4" role="alert"><p class="text-sm" style="color:#f87171">No se pudieron leer las encuestas. ' + esc(adm.error) + '</p>'
      + '<button type="button" data-enc="reintentar" class="mt-2 bg-accent text-base font-semibold text-sm rounded-md px-4 py-2">Reintentar</button></div>';
    if (adm.error) return '<p class="text-xs mt-4" style="color:#f87171" role="alert">' + esc(adm.error) + '</p>';
    if (!adm.links.length) return '<p class="text-xs text-muted mt-4">Todavía no mandaste ningún link.</p>';
    return '<div class="scrollbox mt-4"><table class="w-full text-xs"><thead><tr><th>Persona</th><th>Plantilla</th><th>Estado</th><th>Creado</th><th>Vence</th><th></th></tr></thead><tbody>'
      + adm.links.map((l) => {
        const eq = l.tipo === 'equipo';
        const resp = eq ? (l.respondidos > 0) : adm.respuestas[l.id];
        const btn = (acc, txt) => '<button type="button" data-enc="' + acc + '" data-id="' + esc(l.id) + '" class="border border-hairline rounded px-2 py-1 hover:bg-surface2">' + txt + '</button> ';
        if (eq) {
          return '<tr><td>' + esc(l.nombre) + ' <span class="text-muted">(contacto)</span>' + (l.nota ? '<br><span class="text-muted">' + esc(l.nota) + '</span>' : '') + '</td>'
            + '<td>' + esc(String(l.plantillaId || '').toUpperCase()) + '</td><td>' + chipEquipo(l) + ' ' + chipEstado(l) + '</td>'
            + '<td>' + esc(fechaCorta(l.creado)) + '</td><td>' + esc(fechaCorta(l.vence)) + '</td>'
            + '<td class="whitespace-nowrap">'
            + (resp ? btn('ver', 'Ver respuestas') : '')
            /* Recordatorio solo si todavía se puede responder; sumar lugares también con el cupo
               lleno (es justo cuando se usa), pero no en un link vencido o cerrado. */
            + (['abierto', 'enviado'].indexOf(l.estadoEfectivo) !== -1 ? btn('recordatorio', 'Recordatorio') : '')
            + (['abierto', 'enviado', 'completo'].indexOf(l.estadoEfectivo) !== -1 ? btn('sumar-lugares', 'Sumar lugares') : '')
            + btn('regenerar', 'Regenerar')
            + (l.estadoEfectivo !== 'revocado' ? btn('revocar', 'Cerrar') : '')
            + '</td></tr>';
        }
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

  /** La vista de RESPUESTAS (punto 191): el botón vive acá; el contenido lo pinta
      `sgadd-encuestas-resultadosui.js` en #encResultados y no depende del «Ver respuesta» por link. */
  function resultadosHtml() {
    if (!adm.cargado || adm.errorCarga || !adm.links.length) return '';
    return '<div class="mt-6"><button type="button" data-enc="resultados" aria-expanded="' + (adm.verResultados ? 'true' : 'false') + '" class="border border-hairline rounded-md px-3 py-2 text-sm hover:bg-surface2 focus-visible:ring-2 focus-visible:ring-accent">'
      + (adm.verResultados ? 'Ocultar las respuestas' : 'Respuestas · resumen y por persona') + '</button>'
      + '<div id="encResultados" class="mt-3"></div></div>';
  }

  function adminHtml() {
    if (adm.abierto && !adm.cargado && !adm.cargando) setTimeout(cargar, 0);
    return '<details class="card hub-plegable rounded-xl border border-hairline" id="encDetails"' + (adm.abierto ? ' open' : '') + '>'
      + '<summary class="cursor-pointer p-4 sm:p-5"><span class="font-display uppercase tracking-wide text-sm text-ink">📝 Encuestas</span>'
      + '<span class="text-[11px] text-muted ml-2">un link por persona que solo abre la encuesta</span></summary>'
      + '<div class="px-4 sm:px-5 pb-4 sm:pb-5">' + (adm.abierto ? '<div id="encEditor">' + editorHtml() + '</div>' + formLinkHtml() + envioHtml() + recordatorioHtml() + sumarHtml() + listaHtml() + resultadosHtml() : '') + '</div></details>';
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
    const mr = document.getElementById('encMensajeRec');
    if (mr && adm.recordatorio) mr.value = adm.recordatorio.mensaje;
    pintarRespuesta();
    const rs = document.getElementById('encResultados');
    if (rs && adm.verResultados && typeof SGADD_ENCUESTAS_RESULTADOSUI !== 'undefined') SGADD_ENCUESTAS_RESULTADOSUI.montar(rs, adm.links, adm.respuestas);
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
    if (l && l.tipo === 'equipo') return pintarRespuestaEquipo(c, l);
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

  /** Las respuestas del equipo, agrupadas por rol: nombre, fecha y «mismo dispositivo»
      si dos lugares salieron del mismo celular (informativo, no bloquea). Todo por textContent. */
  function pintarRespuestaEquipo(c, l) {
    const lista = l.respuestasEquipo || [];
    const preguntas = ((l.plantilla && l.plantilla.preguntas) || []).filter(q => !q.rol);
    const tit = document.createElement('p');
    tit.className = 'font-display uppercase tracking-wide text-xs text-ink mb-2';
    tit.textContent = 'Respuestas del equipo de ' + l.nombre + ' · ' + lista.length + ' de ' + l.cupo;
    c.appendChild(tit);
    const roles = [];
    lista.forEach((x) => { if (roles.indexOf(x.rol) === -1) roles.push(x.rol); });
    roles.forEach((rol) => {
      const h = document.createElement('p');
      h.className = 'text-xs text-muted mt-3 mb-1 uppercase tracking-wide';
      h.textContent = rol;
      c.appendChild(h);
      lista.filter(x => x.rol === rol).forEach((x) => {
        const caja = document.createElement('div');
        caja.className = 'rounded-lg border border-hairline p-3 mb-2';
        const cab = document.createElement('p');
        cab.className = 'text-sm text-ink font-semibold';
        cab.textContent = x.nombre + ' · ' + fechaCorta(x.fecha) + (x.dispositivoRepetido ? ' · mismo dispositivo' : '');
        caja.appendChild(cab);
        preguntas.forEach((q) => {
          const v = (x.respuestas || {})[q.id];
          const p = document.createElement('p');
          p.className = 'text-xs text-muted mt-2';
          p.textContent = q.texto;
          const a = document.createElement('p');
          a.className = 'text-sm text-ink';
          a.style.whiteSpace = 'pre-wrap';
          a.textContent = v == null ? '(sin respuesta)' : (Array.isArray(v) ? v.join(' · ') : (v === 'si' ? 'Sí' : (v === 'no' ? 'No' : String(v))));
          caja.appendChild(p); caja.appendChild(a);
        });
        c.appendChild(caja);
      });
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
      adm.staffPorClub = r.staffPorClub || {};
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
        if ((pedido.accion === 'revocar' || pedido.accion === 'regenerar') && adm.recordatorio && adm.recordatorio.registro && adm.recordatorio.registro.id === pedido.id) adm.recordatorio = null;
        if (pedido.accion === 'sumarLugares') adm.sumar = null;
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
    if (f.tipo === 'equipo') {
      return hacer({ accion: 'crearLink', tipo: 'equipo', cupo: Number(f.cupo), clubId: f.clubId, plantillaId: f.plantillaId, nombre: f.nombre,
        whatsapp: f.whatsapp, dias: Number(f.dias), nota: f.nota }, [
        { label: 'Contacto', antes: '—', despues: f.nombre + ' · ' + f.whatsapp },
        { label: 'Link', antes: '—', despues: 'de equipo: un solo link para el cuerpo técnico, hasta ' + f.cupo + ' respuestas' },
        { label: 'Encuesta', antes: '—', despues: (f.plantillaId || '').toUpperCase() + ' · ' + (p.titulo || '') + ' (queda congelada tal como está hoy)' },
        { label: 'Vigencia', antes: '—', despues: f.dias + ' días' },
      ], 'Generar el link del equipo', 'Generar');
    }
    return hacer({ accion: 'crearLink', plantillaId: f.plantillaId, nombre: f.nombre, whatsapp: f.whatsapp, dias: Number(f.dias), nota: f.nota }, [
      { label: 'Persona', antes: '—', despues: f.nombre + ' · ' + f.whatsapp },
      { label: 'Encuesta', antes: '—', despues: (f.plantillaId || '').toUpperCase() + ' · ' + (p.titulo || '') + ' (queda congelada tal como está hoy)' },
      { label: 'Vigencia', antes: '—', despues: f.dias + ' días · una sola respuesta' },
    ], 'Generar el link de la encuesta', 'Generar');
  }
  function accionLink(accion, id) {
    const l = adm.links.find(x => x.id === id) || {};
    const eq = l.tipo === 'equipo';
    const t = { regenerar: ['Regenerar el link', 'Regenerar', [{ label: 'Link', antes: 'el actual', despues: eq ? 'uno nuevo (el actual deja de servir; el cupo y las respuestas se conservan)' : 'uno nuevo (el actual deja de servir)' }]],
      revocar: eq ? ['Cerrar el link del equipo', 'Cerrar', [{ label: 'Estado', antes: l.estadoEfectivo || 'activo', despues: 'cerrado (ya no recibe respuestas; las guardadas se conservan)' }]]
        : ['Revocar el link', 'Revocar', [{ label: 'Estado', antes: l.estadoEfectivo || 'activo', despues: 'revocado (ya no abre la encuesta)' }]] }[accion];
    if (!t) return null;
    /* Regenerar un equipo CERRADO lo reabre: se avisa en el modal. */
    if (accion === 'regenerar' && eq && l.estadoEfectivo === 'revocado') {
      t[2] = t[2].concat([{ label: 'Estado', antes: 'cerrado', despues: 'abierto otra vez: vuelve a recibir respuestas' }]);
    }
    return hacer({ accion: accion, id: id }, [{ label: 'Persona', antes: '—', despues: l.nombre || id }].concat(t[2]), t[0], t[1]);
  }

  /** Sumar lugares, paso 1: abre el campo del cupo nuevo dentro del panel. */
  function sumarLugares(id) {
    const l = adm.links.find(x => x.id === id) || {};
    adm.sumar = { id: id, valor: String(Math.min(CUPO_MAX, Number(l.cupo || 0) + 1)) };
    adm.error = '';
    repintar();
    return null;
  }
  /** Paso 2: valida (solo sube, hasta el tope) y lo confirma por SGADD_CONFIRMAR. */
  function confirmarSumar() {
    const x = adm.sumar;
    if (!x) return null;
    const l = adm.links.find(k => k.id === x.id) || {};
    const n = Number(x.valor);
    if (!Number.isInteger(n) || n <= Number(l.cupo) || n > CUPO_MAX) {
      adm.error = 'El cupo nuevo tiene que ser un número mayor que ' + l.cupo + ' y hasta ' + CUPO_MAX + '.';
      repintar();
      return null;
    }
    return hacer({ accion: 'sumarLugares', id: x.id, cupo: n }, [
      { label: 'Equipo', antes: '—', despues: l.nombre || x.id },
      { label: 'Cupo', antes: String(l.cupo), despues: String(n) },
    ], 'Sumar lugares al link del equipo', 'Sumar');
  }
  /** El recordatorio NO escribe nada en el servidor (solo arma el texto y el wa.me):
      por eso no pasa por el modal de confirmación, y no pisa el «Link listo». */
  function recordatorio(id) {
    const l = adm.links.find(x => x.id === id) || {};
    adm.error = '';
    return SGADD_DATA.guardarEncuesta({ accion: 'recordatorio', id: id }).then((r) => {
      adm.copiadoRec = '';
      adm.recordatorio = { registro: l, mensaje: r.mensaje, whatsappUrl: r.whatsappUrl };
      repintar();
    }).catch((e) => { adm.error = (e && e.message) || 'No se pudo armar el recordatorio.'; repintar(); });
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
    if (a === 'resultados') { adm.verResultados = !adm.verResultados; return repintar(); }
    if (a === 'ver') { adm.verId = t.getAttribute('data-id'); return pintarRespuesta(); }
    if (a === 'regenerar' || a === 'revocar') return void accionLink(a, t.getAttribute('data-id'));
    if (a === 'sumar-lugares') return void sumarLugares(t.getAttribute('data-id'));
    if (a === 'sumar-ok') return void confirmarSumar();
    if (a === 'sumar-cancelar') { adm.sumar = null; return repintar(); }
    if (a === 'cerrar-rec') { adm.recordatorio = null; return repintar(); }
    if (a === 'copiar-rec') {
      const decR = (txt) => { adm.copiadoRec = txt; const n = document.getElementById('encCopiadoRec'); if (n) n.textContent = txt; };
      try { navigator.clipboard.writeText(adm.recordatorio.mensaje).then(() => decR('Copiado'), () => decR('No se pudo copiar, seleccioná el texto.')); }
      catch (e) { decR('No se pudo copiar, seleccioná el texto.'); }
      return;
    }
    if (a === 'recordatorio') return void recordatorio(t.getAttribute('data-id'));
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
    if (n.getAttribute('data-enc-sumar') === 'valor' && adm.sumar) { adm.sumar.valor = n.value; return; }
    const campo = n.getAttribute('data-enc-campo');
    if (campo === 'rol' && adm.borrador) {
      if (ev.type !== 'change') return;
      marcarRol(adm.borrador, Number(n.getAttribute('data-i')), n.checked);
      adm.sucio = true;
      return repintar();
    }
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
      /* Tipo y cliente cambian qué campos hay (y el cupo propuesto): repintan, solo en
         `change` para no hacerlo dos veces. */
      if (lk === 'tipo' || lk === 'clubId') {
        if (ev.type !== 'change') return;
        adm.f[lk] = n.value;
        if (lk === 'clubId') adm.f.cupo = cupoPropuesto(n.value, adm.staffPorClub);
        return repintar();
      }
      adm.f[lk] = lk === 'dias' ? Number(n.value) : n.value;
      const falta = faltanLink();
      const b = document.getElementById('encCrear'), tx = document.getElementById('encFalta');
      if (b) b.disabled = !!falta.length || adm.yendo;
      if (tx) tx.textContent = falta.length ? 'Falta ' + falta.join(', ') + '.' : notaLink();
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

  return { adminHtml: adminHtmlMontar, borradorDe, plantillaDe, vistaDe, cambiosDe, faltanLink, chipEstado, chipEquipo,
    cupoPropuesto, cupoValido, sumarLugares, confirmarSumar, recordatorio, marcarRol, cargar, repintar, posPintado, accionLink, _adm: adm };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_ENCUESTAS_ADMIN;
