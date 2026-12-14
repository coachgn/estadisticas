/* =====================================================================
   SGADD · El render de la ENCUESTA, compartido (punto 189)

   Lo usan DOS páginas y por eso vive aparte: `encuesta.html` (la que abre
   el cliente desde WhatsApp) y la vista previa del Panel Master («Así lo
   ve el cliente»). Una sola función de render es lo que garantiza que la
   dirección previsualiza EXACTAMENTE lo que va a ver la persona.

   REGLAS QUE NO SE NEGOCIAN
   · Todo texto que viene del servidor (títulos, preguntas, opciones, el
     saludo con el nombre) entra por `textContent`. Nunca `innerHTML` con
     datos: la plantilla la edita una persona y el nombre lo tipea la
     dirección, y esta página la abre un tercero.
   · EL LINK DE EQUIPO (punto 190) agrega un paso 0, «¿Quién responde?»,
     con nombre y rol (lista cerrada que manda el servidor), antes de las
     preguntas. El borrador (nombre, rol y respuestas) sale por
     `opciones.alCambiar` y vuelve por `opciones.borrador`: quien guarda y
     dónde lo decide la puerta, este módulo no toca storage.
   · No depende de ningún otro módulo de la app: `encuesta.html` NO carga
     `sgadd-core.js` ni `sgadd-data.js` (ver su cabecera).
   · Los estilos van en un <style> propio con prefijo `enc-`: la vista
     previa vive dentro del panel y no puede pisar ni ser pisada por él.
   ===================================================================== */

const SGADD_ENCUESTA_RENDER = (function () {
  'use strict';

  const ESCALA = [1, 2, 3, 4, 5];
  const MAX_ABIERTA = 1000;

  /* Paleta del logo: noche, panel, celeste y oro. Sin naranja ni grises azulados genéricos. */
  const CSS = `
.enc{--noche:#0A1930;--panel:#15315C;--celeste:#7BB5DA;--oro:#F8AC2F;--texto:#EAF2FA;--tenue:#A9BFD6;
  font-family:'Barlow',system-ui,sans-serif;color:var(--texto);line-height:1.45}
.enc *{box-sizing:border-box}
.enc-preg{min-width:0}
.enc-cab{margin:0 0 18px}
.enc-saludo{font-family:'Barlow Condensed',system-ui,sans-serif;font-weight:600;font-size:15px;letter-spacing:.08em;
  text-transform:uppercase;color:var(--celeste);margin:0 0 4px}
.enc-titulo{font-family:'Barlow Condensed',system-ui,sans-serif;font-weight:800;font-size:30px;line-height:1.1;margin:0 0 8px;color:#fff}
.enc-intro{margin:0;color:var(--tenue);font-size:16px}
.enc-prog{position:sticky;top:0;z-index:2;background:var(--noche);padding:10px 0 12px;margin:0 0 6px}
.enc-prog-txt{font-size:13px;color:var(--tenue);margin:0 0 6px}
.enc-prog-pista{height:8px;border-radius:99px;background:var(--panel);overflow:hidden}
.enc-prog-barra{height:100%;width:0;background:var(--oro);border-radius:99px;transition:width .25s ease}
.enc-preg{background:var(--panel);border:1px solid rgba(123,181,218,.25);border-radius:14px;padding:16px;margin:0 0 12px}
.enc-preg.enc-falta{border-color:var(--oro);box-shadow:0 0 0 2px rgba(248,172,47,.35)}
.enc-n{font-family:'Barlow Condensed',system-ui,sans-serif;font-weight:700;font-size:13px;letter-spacing:.08em;
  color:var(--celeste);text-transform:uppercase;margin:0 0 4px}
.enc-q{font-size:18px;font-weight:600;margin:0 0 12px;color:#fff;border:0;padding:0}
.enc-op{display:flex;align-items:center;gap:12px;min-height:48px;padding:10px 12px;margin:0 0 8px;border-radius:10px;
  border:1px solid rgba(123,181,218,.35);background:var(--noche);cursor:pointer;font-size:16px}
.enc-op:hover{border-color:var(--celeste)}
.enc-op input{width:22px;height:22px;flex:none;accent-color:var(--oro);margin:0}
.enc-op:has(input:checked){border-color:var(--oro);background:rgba(248,172,47,.12)}
.enc-op:has(input:focus-visible){outline:3px solid var(--celeste);outline-offset:2px}
.enc-esc{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.enc-esc label{position:relative;display:flex;align-items:center;justify-content:center;min-height:52px;border-radius:10px;
  border:1px solid rgba(123,181,218,.35);background:var(--noche);cursor:pointer;font-weight:700;font-size:20px}
.enc-esc input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.enc-esc label:has(input:checked){background:var(--oro);color:var(--noche);border-color:var(--oro)}
.enc-esc label:has(input:focus-visible){outline:3px solid var(--celeste);outline-offset:2px}
.enc-esc-ref{display:flex;justify-content:space-between;font-size:12px;color:var(--tenue);margin:6px 2px 0}
.enc-area{width:100%;min-height:110px;padding:12px;border-radius:10px;border:1px solid rgba(123,181,218,.35);
  background:var(--noche);color:var(--texto);font:inherit;font-size:16px;resize:vertical}
.enc-area:focus-visible{outline:3px solid var(--celeste);outline-offset:2px}
.enc-obl{color:var(--oro);font-weight:700}
.enc-aviso{min-height:20px;margin:6px 0 10px;font-size:14px;color:var(--oro)}
.enc-btn{display:block;width:100%;min-height:52px;border:0;border-radius:12px;background:var(--oro);color:var(--noche);
  font-family:'Barlow Condensed',system-ui,sans-serif;font-weight:800;font-size:20px;letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.enc-btn:disabled{opacity:.55;cursor:not-allowed}
.enc-btn:focus-visible{outline:3px solid var(--celeste);outline-offset:3px}
.enc-lab{display:block;font-size:15px;font-weight:600;color:#fff;margin:0 0 6px}
.enc-inp{display:block;width:100%;min-height:48px;padding:10px 12px;margin:0 0 4px;border-radius:10px;border:1px solid rgba(123,181,218,.35);
  background:var(--noche);color:var(--texto);font:inherit;font-size:16px}
.enc-inp:focus-visible{outline:3px solid var(--celeste);outline-offset:2px}
.enc-cupo{margin:0 0 12px;color:var(--oro);font-weight:600;font-size:15px}
.enc-nota{margin:14px 0 0;color:var(--tenue);font-size:15px}
.enc-fin{text-align:center;padding:36px 8px}
.enc-fin .enc-titulo{font-size:34px}
`;

  /* ------------------------------------------------------------ helpers */
  function crear(doc, tag, clase, texto) {
    const n = doc.createElement(tag);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = String(texto);
    return n;
  }

  /** Mete la hoja de estilos una sola vez por documento. */
  function inyectarEstilos(doc) {
    if (!doc || doc.getElementById('enc-estilos')) return;
    const s = doc.createElement('style');
    s.id = 'enc-estilos';
    s.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(s);
  }

  function vacia(v) {
    return v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'string' && !v.trim());
  }

  /**
   * Qué obligatorias faltan. PURA: la validación del cliente es una ayuda
   * (el servidor valida de nuevo contra la plantilla congelada).
   */
  function faltantes(enc, respuestas) {
    const r = respuestas || {};
    return ((enc && enc.preguntas) || []).filter(q => q.obligatoria && vacia(r[q.id])).map(q => q.id);
  }
  function contestadas(enc, respuestas) {
    const r = respuestas || {};
    return ((enc && enc.preguntas) || []).filter(q => !vacia(r[q.id])).length;
  }

  /* ------------------------------------------------------------- render */

  const TERMINALES = ['ENCUESTA_RESPONDIDA', 'ENCUESTA_VENCIDA', 'ENCUESTA_INEXISTENTE', 'ENCUESTA_COMPLETA'];
  /* Errores que se arreglan volviendo al paso 0 (el nombre ya está, o no valió). */
  const VUELVE_AL_PASO0 = ['NOMBRE_REPETIDO', 'NOMBRE', 'ROL'];
  const NOMBRE_MIN = 2, NOMBRE_MAX = 60;

  /** Un valor que viene de un borrador guardado en el dispositivo solo vuelve si
      todavía es una respuesta posible de esa pregunta (la plantilla es la del link). */
  function valorRestaurable(q, v) {
    if (vacia(v)) return false;
    if (q.tipo === 'abierta') return typeof v === 'string' && v.length <= MAX_ABIERTA;
    if (q.tipo === 'una') return typeof v === 'string' && (q.opciones || []).indexOf(v) !== -1;
    if (q.tipo === 'varias') return Array.isArray(v) && v.every(x => typeof x === 'string' && (q.opciones || []).indexOf(x) !== -1);
    if (q.tipo === 'escala') return Number.isInteger(v) && v >= 1 && v <= 5;
    if (q.tipo === 'sino') return v === 'si' || v === 'no';
    return false;
  }
  function nombreLimpio(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }

  /**
   * Pinta la encuesta en `raiz`.
   *   opciones.vistaPrevia  true → sin envío (el botón queda apagado)
   *   opciones.onEnviar     async (respuestas, identidad) => ({ gracias }) ; si lanza, se muestra el mensaje
   *                         (`identidad` = { nombre, rol } solo en el link de equipo)
   *   opciones.borrador     { nombre, rol, respuestas } guardado antes en el dispositivo
   *   opciones.alCambiar    (borrador) => void : cada vez que cambia algo
   *   opciones.alEnviado    () => void : se envió bien (la puerta borra el borrador)
   *   opciones.alBorrar     () => void : «Soy otra persona»: la puerta borra el borrador
   *   opciones.compartir    async () => texto : el botón «Compartir» del agradecimiento de equipo
   *   opciones.doc          el document (por defecto el global)
   * Devuelve { respuestas, ident, validar() } para poder mirar el estado.
   */
  function montar(raiz, enc, opciones) {
    const o = opciones || {};
    const doc = o.doc || (typeof document !== 'undefined' ? document : null);
    if (!raiz || !doc) return null;
    inyectarEstilos(doc);
    const equipo = !!enc && enc.tipo === 'equipo' && !o.vistaPrevia;
    const roles = (enc && Array.isArray(enc.roles)) ? enc.roles : [];
    const respuestas = {};
    const ident = { nombre: '', rol: '' };
    const preguntas = (enc && enc.preguntas) || [];

    const bor = o.borrador && typeof o.borrador === 'object' ? o.borrador : null;
    if (bor) {
      if (equipo) {
        const n = nombreLimpio(typeof bor.nombre === 'string' ? bor.nombre : '');
        if (n.length <= NOMBRE_MAX) ident.nombre = n;
        if (typeof bor.rol === 'string' && roles.indexOf(bor.rol) !== -1) ident.rol = bor.rol;
      }
      const rs = bor.respuestas && typeof bor.respuestas === 'object' && !Array.isArray(bor.respuestas) ? bor.respuestas : {};
      preguntas.forEach((q) => { if (valorRestaurable(q, rs[q.id])) respuestas[q.id] = rs[q.id]; });
    }
    /* Con un borrador de identidad válida, el paso 0 se muestra SIEMPRE, precargado y con
       «Seguir como…» / «Soy otra persona»: en un celular compartido, el que viene después
       no puede terminar enviando las respuestas de otro a su nombre sin darse cuenta. */
    let restaurado = equipo && ident.nombre.length >= NOMBRE_MIN && roles.indexOf(ident.rol) !== -1;
    function guardarBorrador() {
      if (o.alCambiar && !o.vistaPrevia) o.alCambiar({ nombre: ident.nombre, rol: ident.rol, respuestas: Object.assign({}, respuestas) });
    }

    raiz.textContent = '';
    const cont = crear(doc, 'div', 'enc');
    raiz.appendChild(cont);

    const cab = crear(doc, 'header', 'enc-cab');
    if (enc.saludo) cab.appendChild(crear(doc, 'p', 'enc-saludo', enc.saludo));
    cab.appendChild(crear(doc, 'h1', 'enc-titulo', enc.titulo));
    if (enc.intro) cab.appendChild(crear(doc, 'p', 'enc-intro', enc.intro));
    cont.appendChild(cab);
    /* Debajo de la cabecera vive el paso 0 o las preguntas: se repinta SOLO este nodo. */
    const cuerpo = crear(doc, 'div', '');
    cont.appendChild(cuerpo);

    let bloques = {}, progTxt = null, pista = null, barra = null, aviso = null;
    function actualizar() {
      if (!progTxt) return;
      const n = contestadas(enc, respuestas);
      progTxt.textContent = n + ' de ' + preguntas.length + ' contestadas';
      barra.style.width = (preguntas.length ? Math.round(100 * n / preguntas.length) : 0) + '%';
      pista.setAttribute('aria-valuenow', String(n));
    }
    function poner(id, v) {
      if (vacia(v)) delete respuestas[id]; else respuestas[id] = v;
      if (bloques[id]) bloques[id].classList.remove('enc-falta');
      actualizar();
      guardarBorrador();
    }
    function enfocar(n) { if (n && typeof n.focus === 'function') n.focus(); }

    /* ------------------------------------------------ paso 0 (solo equipo) */
    function mostrarPaso0(errorNombre, errorRol) {
      cuerpo.textContent = '';
      bloques = {}; progTxt = pista = barra = aviso = null;
      const caja = crear(doc, 'div', 'enc-preg');
      caja.appendChild(crear(doc, 'p', 'enc-n', 'Antes de empezar'));
      caja.appendChild(crear(doc, 'h2', 'enc-q', '¿Quién responde?'));
      if (enc.lugaresLibres != null) {
        const n = Number(enc.lugaresLibres);
        caja.appendChild(crear(doc, 'p', 'enc-cupo', n === 1 ? 'Queda 1 lugar.' : 'Quedan ' + n + ' lugares.'));
      }
      const labN = crear(doc, 'label', 'enc-lab', 'Tu nombre y apellido');
      labN.setAttribute('for', 'enc-nombre');
      const inp = crear(doc, 'input', 'enc-inp');
      inp.type = 'text'; inp.id = 'enc-nombre'; inp.name = 'nombre'; inp.maxLength = NOMBRE_MAX; inp.value = ident.nombre;
      inp.setAttribute('autocomplete', 'name');
      inp.setAttribute('aria-describedby', 'enc-err-nombre');
      const errN = crear(doc, 'p', 'enc-aviso', errorNombre || '');
      errN.id = 'enc-err-nombre'; errN.setAttribute('role', 'alert');
      inp.addEventListener('input', () => { ident.nombre = inp.value; errN.textContent = ''; guardarBorrador(); });
      caja.appendChild(labN); caja.appendChild(inp); caja.appendChild(errN);

      const labR = crear(doc, 'p', 'enc-lab', 'Tu rol');
      labR.id = 'enc-t-rol';
      const grupo = crear(doc, 'div', '');
      grupo.setAttribute('role', 'radiogroup');
      grupo.setAttribute('aria-labelledby', 'enc-t-rol');
      const errR = crear(doc, 'p', 'enc-aviso', errorRol || '');
      errR.id = 'enc-err-rol'; errR.setAttribute('role', 'alert');
      grupo.setAttribute('aria-describedby', 'enc-err-rol');
      let primerRadio = null;
      roles.forEach((r) => {
        const lab = crear(doc, 'label', 'enc-op');
        const rad = crear(doc, 'input');
        rad.type = 'radio'; rad.name = 'enc-rol'; rad.value = r; rad.checked = ident.rol === r;
        if (!primerRadio) primerRadio = rad;
        rad.addEventListener('change', () => { ident.rol = r; errR.textContent = ''; guardarBorrador(); });
        lab.appendChild(rad);
        lab.appendChild(crear(doc, 'span', '', r));
        grupo.appendChild(lab);
      });
      caja.appendChild(labR); caja.appendChild(grupo); caja.appendChild(errR);
      cuerpo.appendChild(caja);

      /* Valida y pasa a las preguntas; los dos botones (Empezar / Seguir como) lo comparten. */
      const avanzar = () => {
        const n = nombreLimpio(inp.value);
        let primero = null;
        if (n.length < NOMBRE_MIN || n.length > NOMBRE_MAX) {
          errN.textContent = 'Escribí tu nombre y apellido (de ' + NOMBRE_MIN + ' a ' + NOMBRE_MAX + ' caracteres).';
          primero = inp;
        }
        if (roles.indexOf(ident.rol) === -1) { errR.textContent = 'Elegí tu rol.'; if (!primero) primero = primerRadio; }
        if (primero) return enfocar(primero);
        ident.nombre = n;
        restaurado = false;
        guardarBorrador();
        mostrarPreguntas(true);
      };
      if (restaurado) {
        const seguir = crear(doc, 'button', 'enc-btn', 'Seguir como ' + ident.nombre);
        seguir.type = 'button';
        seguir.addEventListener('click', avanzar);
        inp.addEventListener('input', () => { seguir.textContent = 'Seguir como ' + (nombreLimpio(inp.value) || '…'); });
        const otra = crear(doc, 'button', 'enc-btn', 'Soy otra persona');
        otra.type = 'button';
        otra.style.cssText = 'margin-top:10px;background:transparent;color:var(--celeste);border:1px solid var(--celeste)';
        otra.addEventListener('click', () => {
          if (o.alBorrar) o.alBorrar();
          ident.nombre = ''; ident.rol = '';
          Object.keys(respuestas).forEach((k) => { delete respuestas[k]; });
          restaurado = false;
          mostrarPaso0('');
        });
        cuerpo.appendChild(seguir);
        cuerpo.appendChild(otra);
      } else {
        const empezar = crear(doc, 'button', 'enc-btn', 'Empezar');
        empezar.type = 'button';
        empezar.addEventListener('click', avanzar);
        cuerpo.appendChild(empezar);
      }
      if (errorRol) enfocar(primerRadio);
      else       if (errorNombre) enfocar(inp);
    }

    /* ----------------------------------------------------------- preguntas */
    function mostrarPreguntas(desdePaso0) {
      cuerpo.textContent = '';
      bloques = {};
      if (equipo) {
        const quien = crear(doc, 'p', 'enc-nota', 'Respondés como ' + ident.nombre + ' · ' + ident.rol + '. ');
        const cambiar = crear(doc, 'button', 'enc-btn', 'Cambiar');
        cambiar.type = 'button';
        cambiar.style.cssText = 'display:inline-block;width:auto;min-height:36px;padding:0 12px;font-size:14px;margin-left:6px';
        cambiar.addEventListener('click', () => mostrarPaso0(''));
        quien.appendChild(cambiar);
        cuerpo.appendChild(quien);
      }

      const prog = crear(doc, 'div', 'enc-prog');
      progTxt = crear(doc, 'p', 'enc-prog-txt', '');
      pista = crear(doc, 'div', 'enc-prog-pista');
      pista.setAttribute('role', 'progressbar');
      pista.setAttribute('aria-valuemin', '0');
      pista.setAttribute('aria-valuemax', String(preguntas.length));
      barra = crear(doc, 'div', 'enc-prog-barra');
      pista.appendChild(barra);
      prog.appendChild(progTxt);
      prog.appendChild(pista);
      cuerpo.appendChild(prog);

      preguntas.forEach((q, i) => {
        /* Un div con role=group y un título propio, NO fieldset/legend: el legend
           se monta sobre el borde de la tarjeta y deja el título fuera del padding. */
        const fs = crear(doc, 'div', 'enc-preg');
        fs.setAttribute('role', 'group');
        bloques[q.id] = fs;
        fs.appendChild(crear(doc, 'p', 'enc-n', 'Pregunta ' + (i + 1) + ' de ' + preguntas.length));
        const leg = crear(doc, 'h2', 'enc-q', q.texto);
        leg.id = 'enc-t-' + q.id;
        fs.setAttribute('aria-labelledby', leg.id);
        if (q.obligatoria) { const s = crear(doc, 'span', 'enc-obl', ' *'); s.setAttribute('aria-label', 'obligatoria'); leg.appendChild(s); }
        fs.appendChild(leg);
        const name = 'enc-' + q.id;
        const previo = respuestas[q.id];

        if (q.tipo === 'abierta') {
          const ta = crear(doc, 'textarea', 'enc-area');
          ta.maxLength = MAX_ABIERTA;
          ta.setAttribute('aria-label', q.texto);
          if (typeof previo === 'string') ta.value = previo;
          ta.addEventListener('input', () => poner(q.id, ta.value));
          fs.appendChild(ta);
        } else if (q.tipo === 'una' || q.tipo === 'varias' || q.tipo === 'sino') {
          const opts = q.tipo === 'sino' ? [{ v: 'si', t: 'Sí' }, { v: 'no', t: 'No' }]
            : (q.opciones || []).map(t => ({ v: t, t: t }));
          const marcadas = q.tipo === 'varias' && Array.isArray(previo) ? previo.slice() : [];
          opts.forEach((op) => {
            const lab = crear(doc, 'label', 'enc-op');
            const inp = crear(doc, 'input');
            inp.type = q.tipo === 'varias' ? 'checkbox' : 'radio';
            inp.name = name;
            inp.value = op.v;
            inp.checked = q.tipo === 'varias' ? marcadas.indexOf(op.v) !== -1 : previo === op.v;
            inp.addEventListener('change', () => {
              if (q.tipo === 'varias') {
                const k = marcadas.indexOf(op.v);
                if (inp.checked && k === -1) marcadas.push(op.v);
                if (!inp.checked && k !== -1) marcadas.splice(k, 1);
                poner(q.id, marcadas.slice());
              } else poner(q.id, op.v);
            });
            lab.appendChild(inp);
            lab.appendChild(crear(doc, 'span', '', op.t));
            fs.appendChild(lab);
          });
        } else if (q.tipo === 'escala') {
          const fila = crear(doc, 'div', 'enc-esc');
          ESCALA.forEach((n) => {
            const lab = crear(doc, 'label', '');
            const inp = crear(doc, 'input');
            inp.type = 'radio'; inp.name = name; inp.value = String(n);
            inp.checked = previo === n;
            inp.setAttribute('aria-label', String(n));
            inp.addEventListener('change', () => poner(q.id, n));
            lab.appendChild(inp);
            lab.appendChild(crear(doc, 'span', '', n));
            fila.appendChild(lab);
          });
          fs.appendChild(fila);
          const ref = crear(doc, 'div', 'enc-esc-ref');
          ref.appendChild(crear(doc, 'span', '', '1 · Nada'));
          ref.appendChild(crear(doc, 'span', '', '5 · Muchísimo'));
          fs.appendChild(ref);
        }
        cuerpo.appendChild(fs);
      });

      aviso = crear(doc, 'p', 'enc-aviso', '');
      aviso.setAttribute('role', 'status');
      aviso.setAttribute('aria-live', 'polite');
      const btn = crear(doc, 'button', 'enc-btn', o.vistaPrevia ? 'Vista previa · no se envía' : 'Enviar respuestas');
      btn.type = 'button';
      if (o.vistaPrevia || !o.onEnviar) btn.disabled = true;
      cuerpo.appendChild(aviso);
      cuerpo.appendChild(btn);

      btn.addEventListener('click', async () => {
        if (!o.onEnviar || o.vistaPrevia || !validar()) return;
        btn.disabled = true;
        aviso.textContent = 'Enviando…';
        try {
          const r = equipo ? await o.onEnviar(Object.assign({}, respuestas), { nombre: ident.nombre, rol: ident.rol })
            : await o.onEnviar(Object.assign({}, respuestas));
          if (o.alEnviado) o.alEnviado();
          fin((r && r.gracias) || enc.gracias, equipo || !!(r && r.equipo));
        } catch (e) {
          /* 409 / 410 / link ya no válido: estado final, no un botón que reintenta en vano. */
          if (e && o.alTerminar && TERMINALES.indexOf(e.codigo) !== -1) return o.alTerminar(e);
          /* El nombre repetido o inválido se arregla en el paso 0, sin perder lo contestado. */
          if (equipo && e && VUELVE_AL_PASO0.indexOf(e.codigo) !== -1) return e.codigo === 'ROL' ? mostrarPaso0('', e.message) : mostrarPaso0(e.message);
          aviso.textContent = (e && e.message) || 'No se pudo enviar. Probá de nuevo.';
          btn.disabled = false;
        }
      });
      actualizar();
      /* Después del paso 0 el foco va a la primera pregunta: si no, queda en el <body>. */
      if (desdePaso0 && preguntas.length && bloques[preguntas[0].id]) {
        const b0 = bloques[preguntas[0].id];
        b0.setAttribute('tabindex', '-1');
        enfocar(b0);
      }
    }

    function validar() {
      const f = faltantes(enc, respuestas);
      f.forEach(id => bloques[id] && bloques[id].classList.add('enc-falta'));
      if (!aviso) return f.length === 0;
      if (f.length) {
        aviso.textContent = f.length === 1 ? 'Te falta una pregunta obligatoria (la marcada).' : 'Te faltan ' + f.length + ' preguntas obligatorias (las marcadas).';
        const b = bloques[f[0]];
        if (b && b.scrollIntoView) b.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return false;
      }
      aviso.textContent = '';
      return true;
    }

    function fin(texto, esEquipo) {
      raiz.textContent = '';
      const c = crear(doc, 'div', 'enc');
      const f = crear(doc, 'div', 'enc-fin');
      f.appendChild(crear(doc, 'h1', 'enc-titulo', texto || '¡Gracias!'));
      if (esEquipo) {
        /* El link es de todo el cuerpo técnico: quien terminó lo puede pasar. */
        f.appendChild(crear(doc, 'p', 'enc-intro', '¿Alguien más del cuerpo técnico? Pasales este mismo link.'));
        if (o.compartir) {
          const nota = crear(doc, 'p', 'enc-nota', '');
          nota.setAttribute('role', 'status');
          const b = crear(doc, 'button', 'enc-btn', 'Compartir');
          b.type = 'button';
          b.style.cssText = 'margin-top:16px';
          b.addEventListener('click', async () => {
            try { const m = await o.compartir(); if (typeof m === 'string') nota.textContent = m; }
            catch (e) {
              /* Cerrar la hoja de compartir no es un error. */
              if (e && e.name === 'AbortError') return; nota.textContent = 'No se pudo compartir: copiá el link de la barra del navegador.'; }
          });
          f.appendChild(b);
          f.appendChild(nota);
        }
      }
      c.appendChild(f);
      raiz.appendChild(c);
    }

    if (equipo) mostrarPaso0(''); else mostrarPreguntas();
    return { respuestas: respuestas, ident: ident, validar: validar };
  }

  return { montar, faltantes, contestadas, inyectarEstilos, CSS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_ENCUESTA_RENDER;
