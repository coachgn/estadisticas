/* =====================================================================
   SGADD · La puerta de la ENCUESTA (punto 189) · lo único que corre en
   `encuesta.html`.

   Lee el código del link, pide la encuesta y manda la respuesta. Nada más.

   POR QUÉ NO USA `sgadd-data.js` NI `sgadd-club.js`: esta página la abre
   un tercero con un link por persona, y no tiene que cargar ni un byte de
   la app (datos de clubes, sesión, Chart.js). Con menos código, un error o
   un link filtrado alcanzan a menos cosas. Por eso la base de la API se
   DUPLICA acá en vez de importar el módulo entero.

   SEGURIDAD
   · El código nunca se canjea por un token: viaja en el cuerpo de dos POST
     públicos (`/encuesta/ver` y `/encuesta/responder`).
   · EL CÓDIGO QUEDA EN LA URL, a propósito (decisión del líder): ni
     `replaceState` ni storage. El navegador interno de WhatsApp recarga la
     página al volver de segundo plano y «Abrir en Chrome» pasa la URL actual:
     sin el código en la barra caían en «Link incompleto» y se perdía lo
     contestado. El código ya está en el chat. Lo protegen
     `Referrer-Policy: no-referrer` (meta), el noindex, que el service worker
     no cachee `encuesta.html` (punto 4 de la revisión) y que el código solo
     sirve para ver y contestar SU encuesta.
   · Todo dato del servidor entra por `textContent` (ver el render).

   EL LINK DE EQUIPO (punto 190): lo único que se guarda en el dispositivo es
   el BORRADOR (nombre, rol y respuestas, bajo un hash del código, nunca
   bajo el código ni con el código adentro; vale también para persona) y un id aleatorio de dispositivo,
   que es solo informativo para el panel. Si el storage no está (modo privado)
   la encuesta funciona igual, sin borrador.
   ===================================================================== */
(function () {
  'use strict';

  /* La MISMA base que `window.SGADD_API` del index.html y `sgadd-data.js`.
     Duplicada a propósito (ver arriba): si cambia el backend hay que tocarla
     acá también, y la CSP de `encuesta.html`. */
  const API_PRODUCCION = 'https://estadisticas-backend.vercel.app';

  /* `?api=` sirve para probar contra un servidor local. Solo se acepta si es
     localhost: aceptar cualquier host dejaría que un link armado a mano mande
     el código (y la respuesta) a un servidor ajeno. La CSP lo refuerza. */
  function baseApi(q) {
    const a = q.get('api');
    if (a && /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(a)) return a;
    return API_PRODUCCION;
  }

  const raiz = document.getElementById('encuesta-raiz');
  const params = new URLSearchParams(window.location.search);
  const codigo = (params.get('e') || '').trim();
  const api = baseApi(params);

  /* El MISMO número que `WHATSAPP` de mail-plantillas.js y la barra de cortesía
     (un test los ata). Es el de MotorStats: nunca el de otra persona. */
  const WHATSAPP_MS = '5492216143994';

  function nodo(tag, clase, texto) {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }

  /** Estado sin datos: cargando o error. `whatsapp` es el de MotorStats, y se
      valida como dígitos antes de armar el link. */
  function mensaje(titulo, texto, whatsapp) {
    raiz.textContent = '';
    const c = nodo('div', 'enc');
    const f = nodo('div', 'enc-fin');
    f.appendChild(nodo('h1', 'enc-titulo', titulo));
    if (texto) f.appendChild(nodo('p', 'enc-intro', texto));
    if (whatsapp && /^\d{8,15}$/.test(String(whatsapp))) {
      const a = nodo('a', 'enc-btn', 'Escribinos por WhatsApp');
      a.href = 'https://wa.me/' + String(whatsapp);
      a.rel = 'noopener noreferrer';
      a.style.cssText = 'display:flex;align-items:center;justify-content:center;text-decoration:none;margin-top:18px';
      f.appendChild(a);
    }
    c.appendChild(f);
    raiz.appendChild(c);
  }

  async function post(ruta, cuerpo) {
    let r;
    try {
      r = await fetch(api + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    } catch (e) {
      const err = new Error('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.');
      err.red = true;
      throw err;
    }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) {
      const err = new Error((j && j.mensaje) || 'No se pudo completar el pedido.');
      err.codigo = (j && j.codigo) || '';
      err.whatsapp = (j && j.whatsapp) || '';
      throw err;
    }
    return j;
  }

  const TITULOS_FINALES = { ENCUESTA_VENCIDA: 'Este link venció', ENCUESTA_RESPONDIDA: 'Ya respondiste', ENCUESTA_INEXISTENTE: 'Link no válido',
    ENCUESTA_COMPLETA: 'Encuesta completa' };

  /* ------------------------------------------------ storage (equipo) */
  const CLAVE_BORRADOR = 'sgadd.encuesta.borrador.';
  const CLAVE_DISPOSITIVO = 'sgadd.encuesta.dispositivo';

  function almacenLocal() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }
  /* La CLAVE del borrador sale de un SHA-256 del código (con un prefijo propio, para que no
     sea la huella que guarda el servidor): sirve para encontrar el borrador aunque `ver`
     falle (completo, vencido, inexistente), y el código mismo no se escribe en ningún lado. */
  async function claveDeBorrador(cod) {
    try {
      if (typeof crypto === 'undefined' || !crypto.subtle || typeof TextEncoder === 'undefined') return null;
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('borrador:' + cod));
      let hex = '';
      new Uint8Array(buf).forEach((b) => { hex += ('0' + b.toString(16)).slice(-2); });
      return CLAVE_BORRADOR + hex.slice(0, 32);
    } catch (e) { return null; }
  }
  function leerBorrador(clave) {
    const a = almacenLocal();
    if (!a || !clave) return null;
    try { const v = JSON.parse(a.getItem(clave)); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
  }
  function guardarBorrador(clave, b) {
    const a = almacenLocal();
    if (!a || !clave) return;
    try { a.setItem(clave, JSON.stringify({ nombre: b.nombre, rol: b.rol, respuestas: b.respuestas })); } catch (e) { /* sin lugar o bloqueado: sin borrador */ }
  }
  function borrarBorrador(clave) {
    const a = almacenLocal();
    if (!a || !clave) return;
    try { a.removeItem(clave); } catch (e) { /* nada */ }
  }
  /** Un id aleatorio por dispositivo (base64url, 24 caracteres). El panel lo usa para
      marcar «mismo dispositivo»; no bloquea nada, porque dos personas pueden usar un celular. */
  function idDispositivo() {
    const a = almacenLocal();
    try {
      const previo = a && a.getItem(CLAVE_DISPOSITIVO);
      if (previo && /^[A-Za-z0-9_-]{16,40}$/.test(previo)) return previo;
      const b = new Uint8Array(18);
      crypto.getRandomValues(b);
      let bin = '';
      for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
      const id = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (a) a.setItem(CLAVE_DISPOSITIVO, id);
      return id;
    } catch (e) { return ''; }
  }
  /** Compartir el MISMO link (el de la barra): el panel del dispositivo si existe, y si
      no, copiarlo. Devuelve el texto que se muestra debajo del botón. */
  async function compartirLink() {
    const url = window.location.href;
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title: 'Encuesta · MotorStats', url: url });
      return '';
    }
    await navigator.clipboard.writeText(url);
    return 'Link copiado: pegalo en el grupo del cuerpo técnico.';
  }

  async function arrancar() {
    if (!raiz) return;
    inyectar();
    if (!codigo) return mensaje('Link incompleto', 'Abrí el link tal cual te lo mandamos por WhatsApp.', WHATSAPP_MS);
    mensaje('Cargando…', '');
    const claveB = await claveDeBorrador(codigo);
    let enc;
    try { enc = await post('/api/v1/encuesta/ver', { codigo: codigo }); }
    catch (e) {
      const titulos = TITULOS_FINALES;
      /* Completo, vencido, respondido o inexistente: lo guardado ya no sirve para nada. */
      if (titulos[e.codigo]) borrarBorrador(claveB);
      return mensaje(titulos[e.codigo] || 'No pudimos abrir la encuesta', e.message, e.whatsapp || WHATSAPP_MS);
    }
    const equipo = enc.tipo === 'equipo';
    SGADD_ENCUESTA_RENDER.montar(raiz, enc, {
      alTerminar: (e) => { borrarBorrador(claveB); mensaje(TITULOS_FINALES[e.codigo], e.message, e.whatsapp || WHATSAPP_MS); },
      onEnviar: (respuestas, quien) => post('/api/v1/encuesta/responder', equipo
        ? { codigo: codigo, respuestas: respuestas, nombre: quien.nombre, rol: quien.rol, dispositivo: idDispositivo() }
        : { codigo: codigo, respuestas: respuestas }),
      borrador: leerBorrador(claveB),
      alCambiar: (b) => guardarBorrador(claveB, b),
      alEnviado: () => borrarBorrador(claveB),
      alBorrar: () => borrarBorrador(claveB),
      compartir: equipo ? compartirLink : null,
    });
  }

  function inyectar() {
    if (typeof SGADD_ENCUESTA_RENDER !== 'undefined') SGADD_ENCUESTA_RENDER.inyectarEstilos(document);
  }

  arrancar();
})();
