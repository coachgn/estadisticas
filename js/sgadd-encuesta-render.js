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

  /**
   * Pinta la encuesta en `raiz`.
   *   opciones.vistaPrevia  true → sin envío (el botón queda apagado)
   *   opciones.onEnviar     async (respuestas) => ({ gracias }) ; si lanza, se muestra el mensaje
   *   opciones.doc          el document (por defecto el global)
   * Devuelve { respuestas, validar() } para poder mirar el estado.
   */
  function montar(raiz, enc, opciones) {
    const o = opciones || {};
    const doc = o.doc || (typeof document !== 'undefined' ? document : null);
    if (!raiz || !doc) return null;
    inyectarEstilos(doc);
    const respuestas = {};
    const preguntas = (enc && enc.preguntas) || [];
    raiz.textContent = '';
    const cont = crear(doc, 'div', 'enc');
    raiz.appendChild(cont);

    const cab = crear(doc, 'header', 'enc-cab');
    if (enc.saludo) cab.appendChild(crear(doc, 'p', 'enc-saludo', enc.saludo));
    cab.appendChild(crear(doc, 'h1', 'enc-titulo', enc.titulo));
    if (enc.intro) cab.appendChild(crear(doc, 'p', 'enc-intro', enc.intro));
    cont.appendChild(cab);

    const prog = crear(doc, 'div', 'enc-prog');
    const progTxt = crear(doc, 'p', 'enc-prog-txt', '');
    const pista = crear(doc, 'div', 'enc-prog-pista');
    pista.setAttribute('role', 'progressbar');
    pista.setAttribute('aria-valuemin', '0');
    pista.setAttribute('aria-valuemax', String(preguntas.length));
    const barra = crear(doc, 'div', 'enc-prog-barra');
    pista.appendChild(barra);
    prog.appendChild(progTxt);
    prog.appendChild(pista);
    cont.appendChild(prog);

    const bloques = {};
    function actualizar() {
      const n = contestadas(enc, respuestas);
      progTxt.textContent = n + ' de ' + preguntas.length + ' contestadas';
      barra.style.width = (preguntas.length ? Math.round(100 * n / preguntas.length) : 0) + '%';
      pista.setAttribute('aria-valuenow', String(n));
    }
    function poner(id, v) {
      if (vacia(v)) delete respuestas[id]; else respuestas[id] = v;
      if (bloques[id]) bloques[id].classList.remove('enc-falta');
      actualizar();
    }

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

      if (q.tipo === 'abierta') {
        const ta = crear(doc, 'textarea', 'enc-area');
        ta.maxLength = MAX_ABIERTA;
        ta.setAttribute('aria-label', q.texto);
        ta.addEventListener('input', () => poner(q.id, ta.value));
        fs.appendChild(ta);
      } else if (q.tipo === 'una' || q.tipo === 'varias' || q.tipo === 'sino') {
        const opts = q.tipo === 'sino' ? [{ v: 'si', t: 'Sí' }, { v: 'no', t: 'No' }]
          : (q.opciones || []).map(t => ({ v: t, t: t }));
        const marcadas = [];
        opts.forEach((op) => {
          const lab = crear(doc, 'label', 'enc-op');
          const inp = crear(doc, 'input');
          inp.type = q.tipo === 'varias' ? 'checkbox' : 'radio';
          inp.name = name;
          inp.value = op.v;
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
      cont.appendChild(fs);
    });

    const aviso = crear(doc, 'p', 'enc-aviso', '');
    aviso.setAttribute('role', 'status');
    aviso.setAttribute('aria-live', 'polite');
    const btn = crear(doc, 'button', 'enc-btn', o.vistaPrevia ? 'Vista previa · no se envía' : 'Enviar respuestas');
    btn.type = 'button';
    if (o.vistaPrevia || !o.onEnviar) btn.disabled = true;
    cont.appendChild(aviso);
    cont.appendChild(btn);

    function validar() {
      const f = faltantes(enc, respuestas);
      f.forEach(id => bloques[id] && bloques[id].classList.add('enc-falta'));
      if (f.length) {
        aviso.textContent = f.length === 1 ? 'Te falta una pregunta obligatoria (la marcada).' : 'Te faltan ' + f.length + ' preguntas obligatorias (las marcadas).';
        const b = bloques[f[0]];
        if (b && b.scrollIntoView) b.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return false;
      }
      aviso.textContent = '';
      return true;
    }

    function fin(texto) {
      raiz.textContent = '';
      const c = crear(doc, 'div', 'enc');
      const f = crear(doc, 'div', 'enc-fin');
      f.appendChild(crear(doc, 'h1', 'enc-titulo', texto || '¡Gracias!'));
      c.appendChild(f);
      raiz.appendChild(c);
    }

    btn.addEventListener('click', async () => {
      if (!o.onEnviar || o.vistaPrevia || !validar()) return;
      btn.disabled = true;
      aviso.textContent = 'Enviando…';
      try {
        const r = await o.onEnviar(Object.assign({}, respuestas));
        fin((r && r.gracias) || enc.gracias);
      } catch (e) {
        /* 409 / 410 / link ya no válido: estado final, no un botón que reintenta en vano. */
        if (e && o.alTerminar && ['ENCUESTA_RESPONDIDA', 'ENCUESTA_VENCIDA', 'ENCUESTA_INEXISTENTE'].indexOf(e.codigo) !== -1) return o.alTerminar(e);
        aviso.textContent = (e && e.message) || 'No se pudo enviar. Probá de nuevo.';
        btn.disabled = false;
      }
    });

    actualizar();
    return { respuestas: respuestas, validar: validar };
  }

  return { montar, faltantes, contestadas, inyectarEstilos, CSS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_ENCUESTA_RENDER;
