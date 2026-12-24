/* SGADD · CARGA A DEMANDA de los módulos que no hacen falta hasta entrar.

   El Panel Master, Fichajes y Ciclos eran cientos de KB que todo cliente
   bajaba y compilaba antes de ver su primera tabla. En `index.html` esos
   `<script>` van como `type="text/plain" data-diferido="<grupo>"`: el
   navegador NO los baja, pero siguen en su lugar y en su orden (y el
   reemplazo de `?v=` y los tests los siguen viendo). Este módulo los
   convierte en scripts de verdad la primera vez que alguien los pide.

   Un tag puede declarar varios grupos separados por espacio: así
   `sgadd-ciclos.js` sirve a `ciclos` y a `comparativa` y se baja una vez.

   UNO DETRÁS DE OTRO, a propósito. Con varios insertados a la vez (incluso
   con `async=false`) la falla de uno no frena a los siguientes: se
   ejecutarían sin su dependencia, el `const` de nivel superior quedaría
   inutilizable y «Reintentar» no podría arreglarlo sin recargar. La
   descarga igual va en paralelo, con `preload`. */
const SGADD_DIFERIDOS = (function () {
  'use strict';

  /* Qué grupo necesita cada sección del router. */
  const GRUPO_DE_SECCION = {
    configuracion: 'admin', fichajes: 'fichajes', ciclos: 'ciclos', comparativa: 'comparativa',
  };

  /* Sin estos, la sección igual sirve: Comparativa solo pierde su pestaña
     de gestión de ciclos. */
  const OPCIONALES = ['comparativa'];
  const ESPERA_VERSION_MS = 1500;
  const omitidos = new Set();

  /* La versión por la que ya se mostró el aviso en esta pestaña. Va en
     sessionStorage para que sobreviva a «Recargar»: si el CDN sigue sirviendo
     el index viejo, no se entra en un bucle de avisos. */
  const CLAVE_AVISADA = 'sgadd.versionAvisada';
  let avisada = null;
  function yaAvisada(v) {
    let t = avisada;
    try { t = sessionStorage.getItem(CLAVE_AVISADA) || t; } catch (e) { /* modo privado */ }
    return String(t) === String(v);
  }
  function avisoMostrado(v) {
    avisada = v;
    try { sessionStorage.setItem(CLAVE_AVISADA, String(v)); } catch (e) { /* modo privado */ }
  }

  const porSrc = new Map();    // src -> promesa de ESE archivo (deduplica entre grupos)
  const porGrupo = new Map();  // grupo -> promesa única del grupo
  const cargados = new Set();  // src ya ejecutados

  function doc() { return typeof document !== 'undefined' ? document : null; }

  function grupoDe(seccion) { return GRUPO_DE_SECCION[seccion] || null; }

  /** Los `src` de un grupo, en el orden en que están escritos en la página. */
  function fuentes(grupo) {
    const d = doc();
    if (!d) return [];
    return Array.from(d.querySelectorAll('script[data-diferido~="' + grupo + '"]'))
      .map((s) => s.getAttribute('src')).filter(Boolean);
  }

  /** ¿Ya se puede usar el grupo? Sin tags declarados no hay nada que esperar. */
  function listo(grupo) {
    return omitidos.has(grupo) || fuentes(grupo).every((src) => cargados.has(src));
  }

  /** Da por perdido un grupo opcional, hasta `reintentar()`. */
  function omitir(grupo) {
    if (OPCIONALES.indexOf(grupo) === -1) return false;
    omitidos.add(grupo);
    return true;
  }
  function reintentar() { omitidos.clear(); }

  /* UNA PESTAÑA VIEJA AVISA ANTES DE CARGAR MÓDULOS NUEVOS: después de una entrega, la
     URL con el `?v=` viejo devuelve el archivo NUEVO, que no tiene por qué
     encajar con los módulos que ya están en memoria. Antes del primer pedido
     de cada grupo se mira qué versión hay publicada (el mismo chequeo del
     pie). Sin respuesta en 1,5 s, o sin poder saberlo, se carga igual. En
     localhost no: ahí se edita sin subir el número. Solo frena si la publicada
     es MAYOR, y una vez por sesión y versión: después se carga igual. */
  function revisarVersion() {
    const host = (typeof location !== 'undefined' && location.hostname) || '';
    if (['localhost', '127.0.0.1', '[::1]'].indexOf(host) !== -1) return Promise.resolve();
    if (typeof SGADD_UI === 'undefined' || !SGADD_UI.comprobarVersionPublicada) return Promise.resolve();
    if (SGADD_UI.versionCargada && SGADD_UI.versionCargada() == null) return Promise.resolve();
    return new Promise((ok, mal) => {
      const techo = setTimeout(ok, ESPERA_VERSION_MS);
      SGADD_UI.comprobarVersionPublicada((d) => {
        clearTimeout(techo);
        if (!d.atrasada || yaAvisada(d.remota)) return ok();
        const e = new Error('Hay una versión nueva publicada');
        e.codigo = 'VERSION_NUEVA';
        e.version = d.remota;
        mal(e);
      });
    });
  }

  function insertar(src) {
    let p = porSrc.get(src);
    if (p) return p;
    p = new Promise((ok, mal) => {
      const d = doc();
      const s = d.createElement('script');
      s.async = false;
      s.onload = () => { cargados.add(src); ok(); };
      s.onerror = () => {
        porSrc.delete(src);                       // el próximo intento vuelve a pedirlo
        if (s.parentNode) s.parentNode.removeChild(s);
        mal(new Error('No se pudo cargar ' + src));
      };
      s.src = src;
      d.body.appendChild(s);
    });
    porSrc.set(src, p);
    return p;
  }

  function precargar(src) {
    try {
      const d = doc();
      if (!d.head || cargados.has(src) || porSrc.has(src)) return;
      const l = d.createElement('link');
      l.rel = 'preload'; l.as = 'script'; l.href = src;
      d.head.appendChild(l);
    } catch (e) { /* adelantar la descarga es una mejora */ }
  }

  function cargar(grupo) {
    let p = porGrupo.get(grupo);
    if (p) return p;
    const lista = fuentes(grupo);
    const pedir = () => {
      lista.forEach(precargar);
      return lista.reduce((antes, src) => antes.then(() => insertar(src)), Promise.resolve());
    };
    p = lista.every((src) => cargados.has(src)) ? Promise.resolve() : revisarVersion().then(pedir);
    p = p.catch((e) => { porGrupo.delete(grupo); throw e; });
    porGrupo.set(grupo, p);
    return p;
  }

  return { GRUPO_DE_SECCION, grupoDe, fuentes, listo, cargar, omitir, reintentar, avisoMostrado };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_DIFERIDOS;
