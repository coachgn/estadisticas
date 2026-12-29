/* ARCHIVO GENERADO · NO EDITAR ACÁ.
 *
 * Copia mecánica de js/sgadd-data.js, que es la fuente de verdad.
 * Existe porque Vercel despliega con raíz en `server/` y no sube el
 * resto del repo. Para regenerar:
 *
 *     node server/bin/sincronizar-compartido.js
 *
 * `test-backend.js` falla si este archivo difiere del original.
 */
/* =====================================================================
   SGADD · De dónde salen los datos

   Un solo lugar decide si el libro se pide al BACKEND o a GViz, y adapta
   lo que llegue a la forma que el resto de la app ya consume.

   ---------------------------------------------------------------------
   POR QUÉ HAY DOS MODOS Y NO UNO

   El corte no es "el backend reemplaza a GViz" de un día para el otro:
   son tres clubes en producción y el backend tiene que estar desplegado y
   con tokens repartidos antes de que GViz deje de servir. Mientras dure
   la transición conviven:

     backend   hay token Y hay API configurada  → planillas privadas
     gviz      la planilla trae `sheetId`       → planillas públicas (legacy)
     ninguno   ni una cosa ni la otra           → se avisa, no se rompe

   El modo `gviz` está condenado: cuando los `clubes/*.json` dejaron de
   traer `sheetId` quedó sin combustible, y solo se puede activar con una
   config local. Se conserva mientras dure el corte y después se borra
   entero — no se deja "por las dudas": una vía alternativa a los datos
   privados es exactamente el agujero que el backend vino a cerrar.

   ---------------------------------------------------------------------
   LAS DOS FORMAS DEL DATO, Y POR QUÉ SIGUEN SIENDO DOS

   El panel tiene dos capas de datos (punto 3 de CLAUDE.md):

     índice     {cols, filas:[{COLUMNA: valor}]}    valores CRUDOS
     Principal  {cols, rows:[{values, formatted}]}  con el TEXTO de Sheets

   No se unificaron porque reproducir el `formatted` de Google del lado
   del cliente da 40% de precisión sobre 157.278 celdas: cada columna
   tiene su propio patrón en la planilla. Así que el backend manda las dos
   vistas (`hojas` y `hojasTexto`) y acá se arman las dos formas — sin
   inventar un solo formato.
   ===================================================================== */
const SGADD_DATA = (function () {
  'use strict';

  /* En el navegador `SGADD_AUTH` es un global; desde Node hay que
     requerirlo. Mismo patrón que usa `sgadd-auth.js` para el núcleo — sin
     esto los tests verificarían el modo `ninguno` para siempre y no
     probarían nada. */
  const auth = (typeof SGADD_AUTH !== 'undefined') ? SGADD_AUTH
    : (typeof require !== 'undefined' ? require('./sgadd-auth.js') : null);

  /* La URL del backend. Se configura por `?api=` (para probar), por
     `window.SGADD_API` (un `<script>` de config en el deploy) o queda
     vacía. Vacía = no hay backend y el panel cae al modo que pueda. */
  let baseApi = '';

  /* `?api=` LO ARMA CUALQUIERA, y a esa base se le manda el token en cada
     pedido (y el mail con la clave en el ingreso): un link ajeno se llevaba
     las dos cosas. Desde la URL solo valen la API de producción y la propia
     máquina (para probar). Lo que configura el código no pasa por el
     filtro. La CSP del panel lo refuerza, pero no es la única puerta. */
  const API_PRODUCCION = 'https://estadisticas-backend.vercel.app';
  const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

  function apiAceptada(url) {
    try {
      const u = new URL(String(url));
      if (u.username || u.password) return false;
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
      return u.origin === API_PRODUCCION || LOOPBACK.indexOf(u.hostname) !== -1;
    } catch (e) { return false; }
  }

  /* El `?api=` de la barra, o null. Sin ventana (Node) no hay. */
  function apiDeLaUrl() {
    try { return new URLSearchParams(window.location.search).get('api'); }
    catch (e) { return null; }
  }

  function configurar(url) {
    let u = url;
    if (u && u === apiDeLaUrl() && !apiAceptada(u)) u = window.SGADD_API || '';
    baseApi = String(u || '').replace(/\/+$/, '');
  }

  function apiConfigurada() { return !!baseApi; }

  /** 'backend' | 'gviz' | 'ninguno' — de dónde van a salir los datos. */
  function origen(planilla) {
    const hayToken = !!(auth && auth.token());
    if (baseApi && hayToken) return 'backend';
    if (planilla && planilla.sheetId) return 'gviz';
    return 'ninguno';
  }

  /* --------------------------------------------------------------------
     ADAPTADORES

     El backend manda matrices crudas de Sheets: fila 0 = encabezados. Las
     dos funciones de abajo las llevan a las dos formas que el panel ya
     consume, y son PURAS para poder testearlas desde Node.
     -------------------------------------------------------------------- */

  /**
   * Matriz → `{cols, filas}`, la forma que consume el índice.
   *
   * Replica lo que hacía `parsearGviz`, incluido el descarte de las filas
   * enteramente vacías: Sheets devuelve filas cortas cuando las últimas
   * celdas están vacías, así que una fila puede tener menos elementos que
   * el encabezado y hay que rellenar.
   */
  function matrizAFilas(matriz) {
    const m = Array.isArray(matriz) ? matriz : [];
    if (!m.length) return { cols: [], filas: [] };
    const cols = (m[0] || []).map((c, k) => {
      const t = (c === null || c === undefined) ? '' : String(c).trim();
      return t || ('COL' + k);
    });
    const filas = [];
    for (let i = 1; i < m.length; i++) {
      const fila = m[i] || [];
      const o = {};
      let algo = false;
      for (let k = 0; k < cols.length; k++) {
        const v = fila[k];
        o[cols[k]] = (v === null || v === undefined) ? '' : v;
        if (o[cols[k]] !== '') algo = true;
      }
      /* Una fila enteramente vacía no es un dato: GViz ya las descartaba y
         si entraran, el índice contaría equipos y jugadores fantasma. */
      if (algo) filas.push(o);
    }
    return { cols, filas };
  }

  /**
   * Las dos matrices → `{cols, rows:[{values, formatted}]}`, la forma de
   * la capa vieja de Principal.
   *
   * `texto` puede faltar (una hoja que Principal no usa): ahí `formatted`
   * cae al valor crudo, que es EXACTAMENTE lo que hacía GViz cuando una
   * celda no traía `f`. No se inventa un formato.
   */
  function matrizALegacy(matriz, texto) {
    const m = Array.isArray(matriz) ? matriz : [];
    const t = Array.isArray(texto) ? texto : [];
    if (!m.length) return { cols: [], rows: [] };
    const etiquetas = (m[0] || []).map((c, k) => {
      const s = (c === null || c === undefined) ? '' : String(c).trim();
      return s || ('Columna ' + (k + 1));
    });
    const cols = etiquetas.map((label, k) => ({
      id: 'c' + k,
      label: label,
      /* El tipo se infiere de la primera fila con dato. Principal lo usa
         solo para alinear y para elegir formateador, así que una
         inferencia alcanza — GViz lo traía porque lo sabe la planilla. */
      type: tipoDeColumna(m, k),
    }));
    const rows = [];
    for (let i = 1; i < m.length; i++) {
      const fila = m[i] || [];
      const filaT = t[i] || [];
      const values = {};
      const formatted = {};
      let algo = false;
      for (let k = 0; k < etiquetas.length; k++) {
        const v = (fila[k] === undefined) ? null : fila[k];
        const f = (filaT[k] === undefined || filaT[k] === null) ? v : filaT[k];
        values[etiquetas[k]] = v;
        formatted[etiquetas[k]] = (f === null || f === undefined) ? '' : String(f);
        if (values[etiquetas[k]] !== null && values[etiquetas[k]] !== '') algo = true;
      }
      if (algo) rows.push({ values: values, formatted: formatted });
    }
    return { cols: cols, rows: rows };
  }

  function tipoDeColumna(m, k) {
    for (let i = 1; i < m.length && i < 30; i++) {
      const v = m[i] && m[i][k];
      if (v === null || v === undefined || v === '') continue;
      return typeof v === 'number' ? 'number' : 'string';
    }
    return 'string';
  }

  /* --------------------------------------------------------------------
     LA CARGA
     -------------------------------------------------------------------- */

  /* Caché por slug, igual que el de GViz: dos secciones que piden la misma
     categoría a la vez comparten un solo `fetch`. El persistente NO se
     reusa acá a propósito — lo que el backend devuelve depende de QUIÉN
     pregunta, así que guardarlo bajo una clave que no incluye la sesión
     serviría el recorte de un usuario a otro. */
  const _cache = new Map();

  function limpiarCache(slug) {
    if (slug) _cache.delete(slug); else _cache.clear();
  }

  /* --------------------------------------------------------------------
     LA SESIÓN CERRADA DESDE EL SERVIDOR

     Una baja o un cambio de clave revoca los tokens emitidos antes: el
     servidor contesta 401 `REVOCADO`. TODO pedido con token pasa por acá,
     así que se sale una sola vez, venga de donde venga. El aviso se deja
     DESPUÉS de `salir()`, que borra las claves `sgadd.*`.
     -------------------------------------------------------------------- */
  const AVISO_SESION = 'sgadd.avisoSesion';
  let _cerrando = false;

  /* La página se está yendo (por `salir()` o por la recarga): mientras tanto
     nadie consume el aviso ni abre el ingreso, o se lo lleva la página vieja
     y la nueva abre muda. */
  function cerrando() { return _cerrando; }

  /* El primer token guardado que NO sea `viejo`, con el mismo orden que
     `sgadd-auth.js`: el de la pestaña y después el persistente (admin). */
  function otroGuardado(viejo) {
    let t = null;
    [() => sessionStorage, () => localStorage].forEach((alm) => {
      try { const x = alm().getItem('sgadd.token'); if (!t && x && x !== viejo) t = x; } catch (e) { /* modo privado */ }
    });
    return t;
  }

  /* Saca ESE token de donde esté y deja vivo cualquier otro. */
  function olvidarGuardado(viejo) {
    [() => sessionStorage, () => localStorage].forEach((alm) => {
      try { if (alm().getItem('sgadd.token') === viejo) alm().removeItem('sgadd.token'); } catch (e) { /* modo privado */ }
    });
  }

  /* UNA RESPUESTA TARDÍA DE UN TOKEN VIEJO NO CIERRA LA SESIÓN NUEVA. Si ya
     se volvió a ingresar, `salir()` borraría el token recién emitido. */
  function sesionRevocada(delPedido) {
    if (_cerrando) return;
    /* El de memoria ya es otro: esa sesión vieja no le importa a nadie. */
    if (delPedido !== auth.token()) return;
    if (otroGuardado(delPedido)) {
      /* Se reingresó en otra pestaña: se recarga para tomar el nuevo. Una
         sola vez, porque después de recargar el de memoria es ese. El
         viejo se saca antes: si no, la recarga lo volvería a elegir. */
      olvidarGuardado(delPedido);
      _cerrando = true;
      try { window.location.reload(); } catch (e) { /* sin ventana */ }
      return;
    }
    if (typeof SGADD_LOGIN === 'undefined' || !SGADD_LOGIN.salir) return;
    _cerrando = true;
    SGADD_LOGIN.salir();
    try { sessionStorage.setItem(AVISO_SESION, 'Tu sesión se cerró. Volvé a ingresar.'); } catch (e) { /* modo privado */ }
  }

  /* UN TOKEN QUE EL SERVIDOR NO RECONOCE NO SIRVE MÁS (firma o contenido
     inválidos: `lib/auth.js` y `lib/jwt.js`). Guardado, volvía en cada carga
     y el panel pintaba una sesión que no existe. `VENCIDO` no entra: lo
     limpia `sgadd-auth.js` al arrancar. Un 403, un 5xx o la red caída
     tampoco: no dicen nada del token. */
  const TOKEN_INVALIDO = ['FIRMA_INVALIDA', 'PAYLOAD_INVALIDO'];

  /* Con un pase por canjear NO se pasa por `salir()`: borra las claves
     `sgadd.*` y se va a la raíz, así que la muestra se perdía por un token
     viejo que quedó en la pestaña. Se descarta ese token y nada más. */
  function descartarTokenViejo(delPedido) {
    let pase = null;
    try { pase = sessionStorage.getItem('sgadd.pase'); } catch (e) { /* modo privado */ }
    if (!pase) return false;
    if (delPedido !== auth.token()) return true;
    olvidarGuardado(delPedido);
    auth.limpiarToken();
    auth.limpiarSesion();
    return true;
  }

  async function conToken(traer, url, init) {
    const r = await traer(url, init);
    if (!r || r.status !== 401) return r;
    /* El cuerpo se lee una sola vez y se le devuelve ya leído al llamador. */
    const cuerpo = await r.json().catch(() => null);
    const codigo = cuerpo && cuerpo.codigo;
    const invalido = TOKEN_INVALIDO.indexOf(codigo) !== -1;
    if (codigo === 'REVOCADO' || invalido) {
      const delPedido = String((init && init.headers && init.headers.Authorization) || '').replace(/^Bearer /, '');
      if (!invalido || !descartarTokenViejo(delPedido)) sesionRevocada(delPedido);
    }
    return { ok: false, status: 401, json: async () => cuerpo };
  }

  /**
   * Pide una categoría al backend.
   * @returns {Promise<{hojas, hojasTexto, alcance, errores}>}
   */
  function cargarDelBackend(club, slug, opciones) {
    const o = opciones || {};
    const clave = club + '/' + slug;
    if (_cache.has(clave) && !o.forzar) return _cache.get(clave);

    const url = baseApi + '/api/v1/equipos/' + encodeURIComponent(club)
      + '?categoria=' + encodeURIComponent(slug);

    const traer = (typeof fetch !== 'undefined') ? fetch : (o.fetch);
    const tarea = conToken(traer, url, {
      /* El token va en el HEADER y no en el query string: en el query
         quedaría en los logs del servidor y del proxy. En la URL solo
         viaja la primera vez, en el link que abre el DT, y de ahí se saca
         enseguida (ver `sgadd-auth.js`). */
      headers: { Authorization: 'Bearer ' + auth.token() },
    }).then(async (r) => {
      let cuerpo = null;
      try { cuerpo = await r.json(); } catch (e) { cuerpo = null; }
      if (!r.ok) {
        const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
        e.status = r.status;
        e.codigo = cuerpo && cuerpo.codigo;
        avisarFinDeMuestra(e.codigo);
        throw e;
      }
      const hojas = {};
      const crudas = (cuerpo && cuerpo.hojas) || {};
      const textos = (cuerpo && cuerpo.hojasTexto) || {};
      Object.keys(crudas).forEach(h => { hojas[h] = matrizAFilas(crudas[h]); });
      return {
        hojas: hojas,
        crudas: crudas,
        textos: textos,
        alcance: (cuerpo && cuerpo.alcance) || null,
        /* El padrón de la liga: nombre y equipo de TODOS, sin una sola
           estadística. Lo consume el buzón para que el buscador global
           funcione aunque las filas de los rivales estén recortadas. */
        padron: (cuerpo && cuerpo.padron) || [],
        /* Las fotos de los jugadores del libro de un torneo (punto 95):
           clave `NOMBRES|EQUIPO` → ruta de la fuente. */
        fotos: (cuerpo && cuerpo.fotos) || {},
        /* Y sus dorsales (2026-10-08), con la misma clave. */
        dorsales: (cuerpo && cuerpo.dorsales) || {},
        /* Y sus titularidades (punto 97): [titular, partidos] del tramo. */
        titulares: (cuerpo && cuerpo.titulares) || {},
        /* La lista de alertas ya procesada. Texto y unos pocos números:
           ninguna fila del log de un rival viaja acá. */
        alertas: (cuerpo && cuerpo.alertas) || [],
        faltantes: (cuerpo && cuerpo.faltantes) || [],
        leidoEn: cuerpo && cuerpo.leidoEn,
        errores: ((cuerpo && cuerpo.faltantes) || []).map(h => ({
          nivel: 'error', hoja: h, mensaje: 'No se pudo leer: la hoja vino vacía',
        })),
      };
    });

    /* Un fracaso NO se cachea: si no, un error de red deja la categoría
       muerta hasta recargar la página. Es la misma regla que el caché de
       GViz (punto 6). */
    tarea.catch(() => _cache.delete(clave));
    _cache.set(clave, tarea);
    return tarea;
  }

  /**
   * El punto de entrada único. Decide el origen y devuelve siempre la
   * misma forma, para que `SGADD_APP.cargar()` no tenga que saber de dónde
   * salieron los datos.
   */
  async function cargarCategoria(planilla, opciones) {
    const o = opciones || {};
    const modo = origen(planilla);

    if (modo === 'backend') {
      const club = (typeof CLUB !== 'undefined' && CLUB.estado && CLUB.estado.id)
        ? CLUB.estado.id : 'reconquista';
      if (o.forzar) limpiarCache(club + '/' + planilla.slug);
      return cargarDelBackend(club, planilla.slug, o);
    }

    if (modo === 'gviz') {
      if (o.forzar) SGADD.limpiarCache(planilla.sheetId);
      const r = await SGADD.cargarCategoria(planilla.sheetId, o);
      /* Sin `padron`: en modo GViz el índice ya trae la liga entera
         porque no hay recorte, así que el buzón lo saca de ahí. */
      return { hojas: r.hojas, errores: r.errores || [], alcance: null, crudas: null, textos: null };
    }

    /* Ni token ni sheetId. El mensaje dice QUÉ falta y qué hacer: un
       "no se pudieron cargar los datos" manda al DT a reportar que el
       panel no anda. */
    const e = new Error(apiConfigurada()
      ? 'Hace falta un link de acceso para ver esta categoría. Pedíselo al club.'
      : 'Esta categoría no tiene libro conectado.');
    e.codigo = apiConfigurada() ? 'SIN_TOKEN' : 'SIN_LIBRO';
    throw e;
  }

  /* --------------------------------------------------------------------
     EL CATÁLOGO DE CLUBES

     Lo consume el selector de cliente del admin. Es la ÚNICA fuente de la
     lista: el proyecto no tiene un listado de clubes en ninguna parte
     —`?club=<id>` resuelve `clubes/<id>.json` por convención (punto 6)— y
     hardcodear uno acá sería la segunda fuente de verdad de siempre, la
     que se desincroniza el día que se da de alta un cliente.

     NUNCA LANZA: sin backend, sin token o con la red caída devuelve
     `null` y el selector simplemente no se dibuja. Es la misma regla que
     el resto del proyecto — un control que no se puede poblar es peor que
     no tenerlo.
     -------------------------------------------------------------------- */
  let _catalogo = null;

  function catalogo(opciones) {
    const o = opciones || {};
    if (_catalogo && !o.forzar) return _catalogo;
    if (!baseApi || !(auth && auth.token())) return Promise.resolve(null);

    const traer = o.fetch || ((typeof fetch !== 'undefined') ? fetch : null);
    if (!traer) return Promise.resolve(null);

    _catalogo = conToken(traer, baseApi + '/api/v1/catalogo', {
      headers: { Authorization: 'Bearer ' + auth.token() },
    }).then(async (r) => {
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok || !cuerpo || !cuerpo.ok) { avisarFinDeMuestra(cuerpo && cuerpo.codigo); return null; }
      return cuerpo;
    }).catch(() => null);

    /* Un fallo NO se cachea: el selector se puede volver a pedir cuando la
       red vuelva, igual que hace `cargarCategoria` con las hojas. */
    _catalogo = _catalogo.then((v) => { if (!v) _catalogo = null; return v; });
    return _catalogo;
  }

  /**
   * Escribe el catálogo · alta y baja de clientes desde el Panel Master.
   *
   * SE MANDA UNA INTENCIÓN, NO UN CATÁLOGO. El servidor la aplica sobre lo
   * que HAY y corre sus guards; mandar el objeto entero convertiría
   * cualquier bug de esta pantalla en una pérdida de datos de todos los
   * clubes a la vez.
   *
   * A DIFERENCIA DE `catalogo()`, ESTA SÍ LANZA. Un alta que falla en
   * silencio deja al admin creyendo que dio de alta un cliente — el modo
   * de fallar más caro de esta pantalla. El motivo del servidor viaja en
   * el error para poder mostrarlo tal cual: son mensajes escritos para que
   * el admin sepa qué corregir.
   */
  /* Un POST con el token de la sesión. LANZA con el motivo del servidor
     tal cual: son mensajes escritos para que el admin sepa qué corregir.
     Lo comparten el alta y la lectura de equipos, que es el mismo gesto
     de la misma pantalla: dos copias terminan tratando distinto un 403. */
  async function postConToken(ruta, cuerpoPedido, opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });

    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + ruta, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + auth.token(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(cuerpoPedido || {}),
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      avisarFinDeMuestra(e.codigo);
      throw e;
    }
    return cuerpo;
  }

  /**
   * El FIXTURE EN VIVO de un torneo con fuente externa (punto 70).
   *
   * Devuelve `{zonas, actualizado, stale, aviso}`. Sin backend o sin
   * sesion devuelve `null` en vez de lanzar: quien llama cae al
   * calendario declarado del archivo del torneo, que es lo que hace que
   * la seccion funcione igual en la demo y en GitHub Pages sin API.
   */
  async function fixtureDeTorneo(torneo, zona, opciones) {
    if (!baseApi || !auth || !auth.token()) return null;
    const o = opciones || {};
    /* El mismo patrón que el resto de los GET del módulo: `fetch` se toma
       de las opciones para poder testearlo, y nunca de una variable de
       arriba —`traer` es local a cada función y usarla acá daba
       «traer is not defined» en el navegador, con el panel cayendo al
       calendario declarado como si la fuente se hubiera caído. */
    const traerlo = o.fetch || fetch;
    /* `refrescar` (solo ADMIN en el servidor) es el «Probar» del Panel
       Master: baja la fuente en el acto en vez de servir el caché. */
    const qs = [zona ? 'zona=' + encodeURIComponent(zona) : '', o.refrescar ? 'refrescar=1' : ''].filter(Boolean);
    const url = baseApi + '/api/v1/fixture/' + encodeURIComponent(torneo) + (qs.length ? '?' + qs.join('&') : '');
    const r = await conToken(traerlo, url, { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo;
  }

  /**
   * La LLAVE de un torneo (punto 76): posiciones de cada zona y resultados
   * de la postemporada, sin una sola estadística. Es lo que resuelve un
   * cruce interzonal sin que el cliente reciba el libro de otra zona.
   * Sin backend devuelve null: la llave se arma con lo que haya.
   */
  async function llaveDeTorneo(torneo, opciones) {
    if (!baseApi || !auth || !auth.token()) return null;
    const o = opciones || {};
    const traerlo = o.fetch || fetch;
    const url = baseApi + '/api/v1/torneos/' + encodeURIComponent(torneo) + '/llave';
    const r = await conToken(traerlo, url, { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo;
  }

  /**
   * EL RIVAL DE LA LLAVE QUE JUEGA EN OTRA ZONA (punto 79): un solo equipo
   * de esa zona, serializado para `idx.injertarEquipo`. El servidor decide
   * si el cruce existe; acá solo se pide.
   */
  async function rivalDeTorneo(torneo, equipo, opciones) {
    if (!baseApi || !auth || !auth.token()) return null;
    const o = opciones || {};
    const traerlo = o.fetch || fetch;
    const url = baseApi + '/api/v1/torneos/' + encodeURIComponent(torneo) + '/rival?equipo=' + encodeURIComponent(equipo);
    const r = await conToken(traerlo, url, { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo;
  }

  async function guardarCatalogo(intencion, opciones) {
    const cuerpo = await postConToken('/api/v1/catalogo', intencion, opciones);
    /* El catálogo cacheado quedó viejo: lo que vale es lo que devolvió el
       servidor, que ya pasó por los guards. */
    _catalogo = Promise.resolve(cuerpo);
    return cuerpo;
  }

  /**
   * Qué equipos trae un libro · el paso del alta que antes pedía una
   * terminal (`probar-google.js`). Manda `{libroDe}` —un libro que el
   * catálogo ya tiene, sin que su id viaje— o `{sheetId}` de uno nuevo.
   * Devuelve `{equipos: [{clave, nombre, filas}], cuentaServicio}`.
   */
  function equiposDelLibro(intencion, opciones) {
    return postConToken('/api/v1/catalogo/equipos', intencion, opciones);
  }

  /* --------------------------------------------------------------------
     INGRESO DE ADMINISTRADORES

     Las dos únicas llamadas que van SIN token: `login` lo emite y
     `fijarClave` lo habilita por primera vez. Exigirlo sería pedir la
     llave para entrar a buscar la llave.

     LAS DOS LANZAN con el motivo del servidor tal cual. Están escritos
     para que la persona sepa qué corregir —"demasiados intentos, probá
     en 15 minutos"— y traducirlos acá los degradaría a un "no se pudo".
     -------------------------------------------------------------------- */
  async function postSinToken(ruta, cuerpo, opciones) {
    const o = opciones || {};
    if (!baseApi) {
      throw Object.assign(new Error('No hay backend configurado, así que no hay dónde ingresar.'),
        { codigo: 'SIN_API' });
    }
    const traer = o.fetch || fetch;
    const r = await traer(baseApi + ruta, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo || {}),
    });
    const b = await r.json().catch(() => null);
    if (!r.ok || !b || !b.ok) {
      const e = new Error((b && b.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (b && b.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return b;
  }

  /* =====================================================================
     LOS ACCESOS DE UN CLUB

     Van por su propio endpoint y no dentro del catalogo: el catalogo se
     sirve a cualquiera con token, asi que los mails de un club adentro le
     contarian a cada cliente quienes son los del resto. Las dos llamadas
     tienen gate de ADMIN del lado del servidor.
     ===================================================================== */

  /** Los mails y el cupo de un club, o de todos si no se pasa ninguno. */
  async function clientes(club, opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });
    const traer = o.fetch || fetch;
    const url = baseApi + '/api/v1/clientes' + (club ? '?club=' + encodeURIComponent(club) : '');
    const r = await conToken(traer, url, { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondio ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || 'HTTP_' + r.status;
      throw e;
    }
    return cuerpo;
  }

  /* LAS FICHAS DE LOS CLIENTES (contacto, mail institucional, alta,
     renovación y el log de avisos). Solo ADMIN: el servidor lo exige. */
  async function fichas(opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/fichas', { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || 'HTTP_' + r.status;
      throw e;
    }
    return cuerpo;
  }

  /** Guarda una ficha y, si se pide, manda la bienvenida. Devuelve {ficha, bienvenida}. */
  function guardarFicha(intencion, opciones) {
    return postConToken('/api/v1/fichas', intencion, opciones);
  }

  /** Alta, baja o reinvitacion de un mail. La mutacion es quirurgica. */
  async function guardarClientes(intencion, opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/clientes', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + auth.token(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(intencion || {}),
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondio ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || 'HTTP_' + r.status;
      throw e;
    }
    return cuerpo;
  }

  /* =====================================================================
     LOS ESTADOS DE JUGADOR · compartidos con el cuerpo técnico

     Un hash por club y categoría en el servidor (ver `server/rutas/estados.js`).
     Las dos LANZAN, y el buzón lo necesita: un «no se pudo leer» NO puede
     confundirse con «no hay nada guardado», o el navegador tomaría el vacío
     como la verdad. Ante el error se queda con su copia local.
     ===================================================================== */

  /** ¿Hay dónde compartirlos? Backend configurado y sesión con token. */
  /* Un pase de cortesía no comparte estados (el servidor no le abre la
     ruta): los que marque quedan en su navegador. */
  function estadosCompartibles() {
    if (!(baseApi && auth && auth.token())) return false;
    try { const p = auth.leerPayload(auth.token()); if (p && p.cortesia) return false; } catch (e) {}
    return true;
  }

  /* Backend y token, sin mirar si es un pase: el play-by-play SÍ lo pide un
     pase de cortesía (el de su equipo; el guard del servidor decide). Con
     `estadosCompartibles` acá el pase nunca pedía el paquete y la pantalla
     decía «sin backend o sin sesión» (v384). */
  function conSesion() { return !!(baseApi && auth && auth.token()); }

  /* Un pase que venció, se revocó o se convirtió deja de traer datos: el
     servidor contesta CORTESIA_<ESTADO> y la muestra muestra su cierre. */
  function avisarFinDeMuestra(codigo) {
    if (!/^CORTESIA_(VENCIDO|REVOCADO|CONVERTIDO|INEXISTENTE)$/.test(String(codigo || ''))) return;
    if (typeof SGADD_CORTESIA !== 'undefined' && SGADD_CORTESIA.terminar) { try { SGADD_CORTESIA.terminar(codigo); } catch (e) {} }
  }

  function rutaEstados(club, slug) {
    return '/api/v1/estados/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug);
  }

  async function leerEstados(club, slug, opciones) {
    const o = opciones || {};
    if (!estadosCompartibles()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + rutaEstados(club, slug), {
      headers: { Authorization: 'Bearer ' + auth.token() },
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo;
  }

  /** Manda `{clave: registro}`. El servidor escribe jugador por jugador y
      solo lo más nuevo; devuelve el mapa entero ya fusionado. */
  function guardarEstados(club, slug, cambios, opciones) {
    return postConToken(rutaEstados(club, slug), { cambios: cambios || {} }, opciones);
  }

  /* El tablero del Resumen es de la PERSONA del token (el servidor saca de
     ahí la identidad). Los mismos que no comparten estados, no lo suben. */
  async function leerTablero(club, opciones) {
    const o = opciones || {};
    if (!estadosCompartibles()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/tablero/' + encodeURIComponent(club), {
      headers: { Authorization: 'Bearer ' + auth.token() },
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo;
  }
  /* Propio y no `postConToken`: el 409 trae el tablero vigente, el estado
     HTTP decide si se reintenta, y `keepalive` deja que termine aunque la
     pestaña se esté yendo. El `fetch` sale antes del primer `await`, así
     que el token se lee aunque se cierre la sesión en el acto. */
  async function guardarTablero(club, tablero, opciones) {
    const o = opciones || {};
    if (!estadosCompartibles()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/tablero/' + encodeURIComponent(club), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + auth.token(), 'Content-Type': 'application/json' },
      body: JSON.stringify(tablero || {}),
      keepalive: !!o.keepalive,
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      e.status = r.status;
      e.tablero = cuerpo && cuerpo.tablero;
      throw e;
    }
    return cuerpo;
  }

  /* =====================================================================
     ANALÍTICA DE PLAY-BY-PLAY · capa de laboratorio (punto 62)

     Solo lectura. LANZA con el motivo del servidor: «no está habilitado»,
     «todavía no hay análisis» y «no se pudo leer» son tres cosas distintas
     y la pantalla las dice tal cual.
     ===================================================================== */
  async function leerPbp(club, slug, equipo, opciones) {
    const o = opciones || {};
    if (!conSesion()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/pbp/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug)
      + (equipo ? '?equipo=' + encodeURIComponent(equipo) : ''), {
      headers: { Authorization: 'Bearer ' + auth.token() },
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo;
  }

  /* =====================================================================
     LOS CICLOS SELLADOS (Ciclos, fase 4). Lanzan con el código del
     servidor, igual que `leerPbp`. Sellar es solo del admin y no se
     reemplaza: el servidor recalcula y contesta 409 si ya estaba.
     ===================================================================== */
  async function ciclosSellados(club, slug, equipo, opciones) {
    const o = opciones || {};
    if (!estadosCompartibles()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug)
      + (equipo ? '?equipo=' + encodeURIComponent(equipo) : ''), { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo.sellados || [];
  }
  function sellarCiclo(club, slug, equipo, criterio, opciones) {
    return postConToken('/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug) + '/sellar',
      { equipo: equipo, criterio: criterio }, opciones);
  }

  /** Gestión de ciclos (Fase 5, solo admin): los documentos y la máquina de estados. */
  async function ciclosGestion(club, slug, equipo, opciones) {
    const o = opciones || {};
    if (!estadosCompartibles()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug) + '/gestion'
      + (equipo ? '?equipo=' + encodeURIComponent(equipo) : ''), { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo.docs || [];
  }
  function ciclosGestionar(club, slug, pedido, opciones) {
    return postConToken('/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug) + '/gestion', pedido, opciones);
  }

  /** El paquete de ciclos de un equipo (plan ORO, sin la capa de laboratorio): solo lo que el motor de ciclos lee. */
  async function ciclosPaquete(club, slug, equipo, opciones) {
    const o = opciones || {};
    if (!estadosCompartibles()) throw Object.assign(new Error('Sin backend o sin sesión.'), { codigo: 'SIN_API' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + '/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug)
      + '/paquete?equipo=' + encodeURIComponent(equipo), { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      throw e;
    }
    return cuerpo.paquete;
  }

  /** Publicar y enviar el ciclo (fase 6): { equipo, criterio, ensayo?, reintentar? }. Lanza con el código del servidor. */
  function ciclosPublicar(club, slug, pedido, opciones) {
    return postConToken('/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug) + '/publicar', pedido, opciones);
  }

  /* =====================================================================
     EL MERCADO DE FICHAJES (punto 87)

     Todas LANZAN con el código del servidor: «no habilitado» (403
     NO_HABILITADO), «ese torneo no» (OTRO_TORNEO) y «no se pudo leer»
     (503) son tres cosas distintas y la pantalla las dice tal cual.
     ===================================================================== */
  async function getConToken(ruta, opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });
    const traer = o.fetch || fetch;
    const r = await conToken(traer, baseApi + ruta, { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || ('HTTP_' + r.status);
      e.status = r.status;
      throw e;
    }
    return cuerpo;
  }

  /* =====================================================================
     CERRAR UN CICLO Y LO QUE VE EL CUERPO TÉCNICO (2026-11-06)
     cerrarCiclo: { equipo, criterio, huella, foto, publicar, enviar } · solo admin.
     ciclosPublicados / cicloFoto: lo que se muestra al cliente, nada más.
     ===================================================================== */
  const rutaCiclos = (club, slug) => '/api/v1/ciclos/' + encodeURIComponent(club) + '/' + encodeURIComponent(slug);
  function cerrarCiclo(club, slug, pedido, opciones) { return postConToken(rutaCiclos(club, slug) + '/cerrar', pedido, opciones); }
  function ciclosPublicados(club, slug, equipo, opciones) {
    return getConToken(rutaCiclos(club, slug) + '/publicados?equipo=' + encodeURIComponent(equipo), opciones);
  }
  function cicloFoto(club, slug, equipo, clave, opciones) {
    return getConToken(rutaCiclos(club, slug) + '/foto?equipo=' + encodeURIComponent(equipo) + '&clave=' + encodeURIComponent(clave), opciones);
  }

  /* Lo simulado contra lo que pasó (punto 171): las predicciones congeladas
     de una zona de torneo. Solo ADMIN. */
  function prediccionesDeZona(torneo, zona, opciones) {
    return getConToken('/api/v1/predicciones/' + encodeURIComponent(torneo) + '/' + encodeURIComponent(zona), opciones);
  }

  function fichajesTorneos(opciones) { return getConToken('/api/v1/fichajes', opciones); }

  /* La vara de jugadores de un período (punto 139, fase 3): números
     agregados de la liga, para el cliente que recibe el log recortado. */
  function varaJugadores(club, slug, tramo, muestra, opciones) {
    const t = tramo || {};
    return getConToken('/api/v1/vara-jugadores/' + encodeURIComponent(club)
      + '?categoria=' + encodeURIComponent(slug)
      + '&torneo=' + encodeURIComponent(t.torneo || '') + '&fase=' + encodeURIComponent(t.fase || '')
      + '&muestra=' + encodeURIComponent(JSON.stringify(muestra || {})), opciones);
  }
  function fichajesZona(torneo, zona, opciones) {
    return getConToken('/api/v1/fichajes/' + encodeURIComponent(torneo) + '/' + encodeURIComponent(zona), opciones);
  }
  /* El paquete de play-by-play de un equipo de la zona, para el mapa de
     tiro de la Radiografía (punto 97). Autoriza el padrón de fichajes. */
  function fichajesTiros(torneo, zona, equipo, opciones) {
    return getConToken('/api/v1/fichajes/' + encodeURIComponent(torneo) + '/' + encodeURIComponent(zona)
      + '/tiros?equipo=' + encodeURIComponent(equipo), opciones);
  }
  function fichajesGuardarFichas(torneo, cambios, opciones) {
    return postConToken('/api/v1/fichajes/' + encodeURIComponent(torneo) + '/fichas', { cambios: cambios || {} }, opciones);
  }
  function fichajesPadron(opciones) { return getConToken('/api/v1/fichajes/padron', opciones); }
  function fichajesGuardarPadron(datos, opciones) { return postConToken('/api/v1/fichajes/padron', datos || {}, opciones); }

  function login(datos, opciones) { return postSinToken('/api/v1/login', datos, opciones); }

  /* LOS PASES DE CORTESÍA (punto 179). La puerta consulta y canjea SIN
     token —el link trae el código—; el admin los lista y los crea con el suyo. */
  function paseConsultar(codigo, opciones) { return postSinToken('/api/v1/pase/consultar', { codigo: codigo }, opciones); }
  function paseCanjear(codigo, contacto, opciones) {
    return postSinToken('/api/v1/pase/canjear', { codigo: codigo, contacto: contacto }, opciones);
  }
  async function cortesias(opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });
    const r = await conToken(o.fetch || fetch, baseApi + '/api/v1/cortesias', { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || 'HTTP_' + r.status;
      throw e;
    }
    return cuerpo;
  }
  function guardarCortesia(intencion, opciones) { return postConToken('/api/v1/cortesias', intencion, opciones); }
  /* LAS ENCUESTAS A CLIENTES (punto 189): solo el Panel Master las usa, con el
     token de ADMIN. La página que abre el cliente NO pasa por acá: no carga este
     módulo (ver `encuesta.html`). */
  async function encuestas(opciones) {
    const o = opciones || {};
    if (!baseApi) throw Object.assign(new Error('No hay backend configurado.'), { codigo: 'SIN_API' });
    if (!(auth && auth.token())) throw Object.assign(new Error('Falta el token.'), { codigo: 'SIN_TOKEN' });
    const r = await conToken(o.fetch || fetch, baseApi + '/api/v1/encuestas', { headers: { Authorization: 'Bearer ' + auth.token() } });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok || !cuerpo || !cuerpo.ok) {
      const e = new Error((cuerpo && cuerpo.mensaje) || ('El servidor respondió ' + r.status));
      e.codigo = (cuerpo && cuerpo.codigo) || 'HTTP_' + r.status;
      throw e;
    }
    return cuerpo;
  }
  function guardarEncuesta(pedido, opciones) { return postConToken('/api/v1/encuestas', pedido, opciones); }
  /* Fase 2: la solicitud de la landing (sin token) y la telemetría de la
     muestra (con el token del pase). */
  function paseSolicitar(datos, opciones) { return postSinToken('/api/v1/pase/solicitar', datos || {}, opciones); }
  function paseActividad(eventos, opciones) { return postConToken('/api/v1/pase/actividad', { eventos: eventos || [] }, opciones); }
  function fijarClave(datos, opciones) { return postSinToken('/api/v1/clave', datos, opciones); }

  return {
    configurar, apiConfigurada, origen, base: () => baseApi, cerrando,
    matrizAFilas, matrizALegacy, tipoDeColumna,
    cargarCategoria, cargarDelBackend, limpiarCache, catalogo, guardarCatalogo, equiposDelLibro,
    fixtureDeTorneo, llaveDeTorneo, rivalDeTorneo, prediccionesDeZona,
    login, fijarClave, paseConsultar, paseCanjear, paseSolicitar, paseActividad, cortesias, guardarCortesia, encuestas, guardarEncuesta, clientes, guardarClientes, fichas, guardarFicha,
    estadosCompartibles, conSesion, leerEstados, guardarEstados, leerTablero, guardarTablero, leerPbp, ciclosSellados, sellarCiclo, ciclosGestion, ciclosGestionar, ciclosPublicar, ciclosPaquete, cerrarCiclo, ciclosPublicados, cicloFoto,
    varaJugadores, fichajesTorneos, fichajesZona, fichajesTiros, fichajesGuardarFichas, fichajesPadron, fichajesGuardarPadron,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_DATA;
