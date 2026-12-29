/* =====================================================================
   SGADD · Pantalla de ingreso de administradores

   LOS CLIENTES NO PASAN POR ACÁ, y es deliberado. Un club entra por su
   link firmado, como siempre: pedirle a un cuerpo técnico que se registre
   para ver sus propios datos sería empeorarle el producto por una comodidad
   nuestra. Esta pantalla es para los tres administradores, cuyo acceso sí
   convenía sacar de un link que circula por WhatsApp y no se puede revocar.

   POR ESO NO ES UN MURO. El panel sigue abriendo sin sesión —ese es el rol
   `ABIERTO` del punto 19— y esta pantalla es una puerta que se toca, no una
   que se cruza obligatoriamente. Convertirla en un gate dejaría afuera a
   los tres clubes que hoy usan el panel sin token, y no protegería nada
   nuevo: lo que decide si los datos salen es el backend.

   LA CLAVE NUNCA SE GUARDA NI SE RECUERDA. Va del input al servidor y se
   descarta; lo que queda es el token firmado, en `sessionStorage`, igual
   que el de un link.
   ===================================================================== */

const SGADD_LOGIN = (function () {
  'use strict';

  const esc = (v) => (typeof SGADD_UI !== 'undefined' && SGADD_UI.esc)
    ? SGADD_UI.esc(v) : String(v == null ? '' : v);

  /* Los dos ojos, en SVG inline. No hay librería de iconos en el proyecto y
     un emoji cambia de dibujo en cada sistema. */
  const OJO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'
    + '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/>'
    + '<circle cx="12" cy="12" r="2.8"/></svg>';
  const OJO_TACHADO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'
    + '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/>'
    + '<circle cx="12" cy="12" r="2.8"/><path d="M4 20 20 4"/></svg>';

  const estado = {
    abierto: false,
    modo: 'ingresar',        // 'ingresar' | 'fijar'
    email: '',
    yendo: false,
    aviso: '',
    error: '',
    ok: '',
    disparador: null,
    /* Qué campo de clave se está mostrando. Por campo y no global: en el
       alta conviven el código y la clave nueva. */
    verClave: {},
  };

  /* =====================================================================
     MOTOR · puro
     ===================================================================== */

  /**
   * A dónde va el admin después de entrar.
   *
   * AL PANEL MASTER, que es lo que pidió el producto y además es lo que
   * tiene sentido: quien entra con clave está administrando, no mirando un
   * partido. Se arma con la ruta y no con un `location.reload()` para no
   * perder la planilla y el tramo que ya estaban abiertos.
   */
  /**
   * A dónde va cada uno después de entrar. LO DECIDE EL ROL.
   *
   * El admin entra para administrar: su primera pantalla es el Panel
   * Master, donde están los clientes. El cliente entra a mirar SU equipo,
   * así que va a Principal — mandarlo a una pantalla de gestión que no
   * puede usar sería peor que no redirigir.
   *
   * El rol se pregunta DESPUÉS de guardar el token, nunca antes: `rol()`
   * lo re-deriva del mail contra `ADMINS`, así que sin token en memoria
   * contesta `ABIERTO` y todos irían a Principal.
   */
  function destino() {
    try {
      /* `rol()` devuelve el string, no un objeto: `rol().rol` da `undefined`
         y el try/catch ni se entera — todos iban a Principal, callado. */
      /* El link del mail de un ciclo manda a Ciclos (al que sea: admin o cliente). */
      if (typeof CLUB !== 'undefined' && CLUB.cicloPendiente && CLUB.cicloPendiente()) return 'ciclos';
      return (SGADD_AUTH.rol() === 'ADMIN') ? 'configuracion' : 'principal';
    } catch (e) { return 'principal'; }
  }

  /** Qué falta para poder enviar. En castellano y ANTES de apretar. */
  function faltantes(d) {
    const v = d || {};
    const f = [];
    if (!v.email) f.push('el mail');
    if (v.modo === 'fijar') {
      if (!v.codigo) f.push('el código de invitación');
      if (!v.claveNueva) f.push('la clave nueva');
    } else if (!v.clave) f.push('la clave');
    return f;
  }

  /* El mismo mínimo que exige el servidor. Se repite acá SOLO para avisar
     antes de mandar: el que decide es el servidor, y si divergieran el
     usuario vería un rechazo que la pantalla no anticipó. Hay un test que
     compara los dos números. */
  const LARGO_MINIMO = 12;

  function claveCorta(c) { return String(c || '').length < LARGO_MINIMO; }

  /* =====================================================================
     UI
     ===================================================================== */

  const campos = { email: '', clave: '', codigo: '', claveNueva: '' };

  function html() {
    const f = faltantes({ modo: estado.modo, email: campos.email, clave: campos.clave,
      codigo: campos.codigo, claveNueva: campos.claveNueva });
    const corta = estado.modo === 'fijar' && campos.claveNueva && claveCorta(campos.claveNueva);

    /* EL OJO NO ES UN LUJO: la clave se elige una vez, a ciegas, y después
       hay que reproducirla exacta. Un espacio de más al final o una letra
       cambiada dejan a la persona afuera de su propia cuenta sin forma de
       darse cuenta — el servidor contesta lo mismo para «clave incorrecta»
       que para «mail que no existe», a propósito.

       Arranca OCULTA: mostrarla por defecto la pondría en pantalla delante
       de quien esté al lado. */
    const input = (id, etiqueta, tipo, ayuda) => {
      const esClave = (tipo === 'password');
      const visible = !!estado.verClave[id];
      const tipoReal = esClave && visible ? 'text' : tipo;
      return `<label class="block mb-3">
      <span class="block text-[10px] uppercase tracking-wider text-muted font-display mb-1">${esc(etiqueta)}</span>
      <span class="login-campo">
        <input type="${tipoReal}" value="${esc(campos[id])}" id="login_${id}"
          autocomplete="${esClave ? (estado.modo === 'fijar' ? 'new-password' : 'current-password') : 'email'}"
          oninput="SGADD_LOGIN.campo('${id}', this.value)"
          onkeydown="if(event.key==='Enter')SGADD_LOGIN.enviar()"
          class="w-full bg-surface2 border border-hairline rounded-md px-3 py-2 text-sm text-ink${esClave ? ' pr-10' : ''}">
        ${esClave ? `<button type="button" class="login-ojo" tabindex="0"
          onclick="SGADD_LOGIN.verClave('${id}')"
          aria-pressed="${visible}"
          aria-label="${visible ? 'Ocultar la clave' : 'Mostrar la clave'}"
          title="${visible ? 'Ocultar la clave' : 'Mostrar la clave'}">${visible ? OJO_TACHADO : OJO}</button>` : ''}
      </span>
      ${ayuda ? `<span class="block text-[10px] text-muted mt-1">${ayuda}</span>` : ''}
    </label>`;
    };

    return `<div class="login-fondo" onclick="if(event.target===this)SGADD_LOGIN.cerrar()">
      <div class="login-caja card rounded-xl p-5 border border-hairline" role="dialog"
           aria-modal="true" aria-labelledby="loginTitulo">
        <h2 id="loginTitulo" class="font-display uppercase tracking-wide text-sm text-ink mb-1">
          ${estado.modo === 'fijar' ? 'Fijá tu clave' : 'Ingreso a plataforma MotorStats'}</h2>
        <p class="text-xs text-muted mb-4">
          ${estado.modo === 'fijar'
            ? 'Con el código que te llegó en el mail de bienvenida, elegí tu propia clave. El código sirve una sola vez.'
            : 'Sitio web dedicado al análisis estadístico.'}
        </p>

        ${estado.aviso ? `<p class="text-xs zona-texto zona-aviso mb-3" role="status">${esc(estado.aviso)}</p>` : ''}

        ${input('email', 'mail', 'email')}
        ${estado.modo === 'fijar'
          ? input('codigo', 'código de invitación', 'text', 'Te llegó en el mail de bienvenida. Sirve una sola vez y vence.')
            + input('claveNueva', 'tu clave nueva', 'password',
                'Mínimo ' + LARGO_MINIMO + ' caracteres. Una frase de tres o cuatro palabras '
                + 'es más fácil de recordar y más difícil de romper que ocho caracteres raros.')
          : input('clave', 'clave', 'password')}

        ${corta ? `<p class="text-xs zona-texto zona-aviso mb-2">La clave necesita al menos ${LARGO_MINIMO} caracteres.</p>` : ''}
        ${estado.error ? `<p class="text-xs zona-texto zona-peligro mb-2">${esc(estado.error)}</p>` : ''}
        ${estado.ok ? `<p class="text-xs zona-texto zona-exito mb-2">${esc(estado.ok)}</p>` : ''}

        <div class="flex items-center gap-3 flex-wrap mt-4">
          <button id="loginEnviar" onclick="SGADD_LOGIN.enviar()" ${estado.yendo || f.length || corta ? 'disabled' : ''}
            class="px-3 py-2 rounded-md text-xs font-display uppercase tracking-wider
                   bg-accent text-base hover:opacity-90 disabled:opacity-40">
            ${estado.yendo ? 'Un momento…' : (estado.modo === 'fijar' ? 'Guardar y entrar' : 'Entrar')}</button>
          <button onclick="SGADD_LOGIN.alternar()"
            class="text-[11px] text-accent hover:underline">
            ${estado.modo === 'fijar' ? '← Ya tengo clave' : 'Tengo un código de invitación →'}</button>
          <button onclick="SGADD_LOGIN.cerrar()" class="text-[11px] text-muted hover:text-ink ml-auto">Cerrar</button>
        </div>

        ${f.length && !estado.yendo
          ? `<p class="text-[11px] text-muted mt-3">Falta ${esc(f.join(', '))}.</p>` : ''}
      </div>
    </div>`;
  }

  function pintar() {
    const s = document.getElementById('loginSlot');
    if (!s) return;
    s.innerHTML = estado.abierto ? html() : '';
    if (estado.abierto) {
      /* El foco va al PRIMER campo vacío: con el mail y el código que trajo
         el link de la bienvenida, eso es directamente la clave nueva. */
      const orden = estado.modo === 'fijar' ? ['email', 'codigo', 'claveNueva'] : ['email', 'clave'];
      const primero = orden.find(k => !campos[k]) || orden[orden.length - 1];
      const foco = document.getElementById('login_' + primero);
      if (foco) foco.focus();
    }
  }

  /* Tipear NO repinta: le sacaría el foco al input y haría imposible
     escribir una frase larga. Solo se repinta cuando cambia algo que la
     pantalla tiene que reflejar — el modo, un error, el estado de envío. */
  function campo(id, v) {
    if (!(id in campos)) return;
    campos[id] = String(v == null ? '' : v);
    /* El botón se habilita o no según los faltantes, así que hay que
       refrescarlo; se toca SOLO el botón, no el formulario.

       SE BUSCA POR ID Y NO POR `.login-caja button`.

       Ese selector devolvía el PRIMER botón de la caja, y con la llegada
       del ojo ese dejó de ser el de enviar: al tipear la clave se
       deshabilitaba el OJO, que después no respondía al clic. El síntoma
       era desconcertante —el ojo andaba perfecto hasta que escribías algo,
       o sea siempre que hacía falta— y no dejaba ningún error en consola.

       Un selector posicional se rompe callado en cuanto alguien agrega un
       elemento antes; el id dice cuál es. */
    const b = document.getElementById('loginEnviar');
    if (b) {
      const f = faltantes({ modo: estado.modo, email: campos.email, clave: campos.clave,
        codigo: campos.codigo, claveNueva: campos.claveNueva });
      b.disabled = !!(estado.yendo || f.length ||
        (estado.modo === 'fijar' && campos.claveNueva && claveCorta(campos.claveNueva)));
    }
  }

  /**
   * Muestra u oculta la clave.
   *
   * REPINTA Y DEVUELVE EL FOCO AL INPUT, con el cursor al final. El
   * `type` de un input no se puede cambiar sin recrear el nodo en el
   * markup de esta pantalla, y sin reponer el foco la persona queda
   * escribiendo en el vacío justo después de tocar el ojo.
   */
  function verClave(id) {
    estado.verClave[id] = !estado.verClave[id];
    pintar();
    const el = document.getElementById('login_' + id);
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {}
    }
  }

  /**
   * Llena el mail y el código que trajo el link de la bienvenida
   * (`CLUB.accesoDeUrl()`). Solo pisa lo que viene: un campo vacío del
   * link no borra lo que el usuario ya haya escrito.
   */
  function prellenar(d) {
    const v = d || {};
    if (v.email) campos.email = String(v.email);
    if (v.codigo) campos.codigo = String(v.codigo);
    if (estado.abierto) pintar();
  }

  /* El aviso que deja `sgadd-data.js` cuando el servidor cerró la sesión. */
  const CLAVE_AVISO = 'sgadd.avisoSesion';
  /* Con la sesión cerrándose, esta página ya se está yendo: el aviso es
     para la que viene. */
  function saliendo() {
    return typeof SGADD_DATA !== 'undefined' && !!SGADD_DATA.cerrando && SGADD_DATA.cerrando();
  }
  function hayAviso() {
    if (saliendo()) return false;
    try { return !!sessionStorage.getItem(CLAVE_AVISO); } catch (e) { return false; }
  }
  function tomarAviso() {
    if (saliendo()) return '';
    try {
      const t = sessionStorage.getItem(CLAVE_AVISO) || '';
      sessionStorage.removeItem(CLAVE_AVISO);
      return t;
    } catch (e) { return ''; }
  }

  function abrir(modo) {
    if (saliendo()) return;
    estado.aviso = tomarAviso();
    estado.abierto = true;
    estado.modo = modo || 'ingresar';
    estado.error = ''; estado.ok = '';
    try { estado.disparador = document.activeElement; } catch (e) { estado.disparador = null; }
    pintar();
  }

  function cerrar() {
    estado.abierto = false;
    estado.aviso = '';
    /* La clave se borra del estado al cerrar. No se guarda ni se recuerda:
       lo único que sobrevive a esta pantalla es el token firmado. */
    campos.clave = ''; campos.claveNueva = ''; campos.codigo = '';
    /* Y se vuelve a ocultar: la próxima vez que se abra el modal no tiene
       por qué heredar que alguien decidió mostrarla. */
    estado.verClave = {};
    pintar();
    try { if (estado.disparador && estado.disparador.focus) estado.disparador.focus(); } catch (e) {}
  }

  function alternar() {
    estado.modo = (estado.modo === 'fijar') ? 'ingresar' : 'fijar';
    estado.error = ''; estado.ok = '';
    pintar();
  }

  function enviar() {
    if (estado.yendo) return;
    const f = faltantes({ modo: estado.modo, email: campos.email, clave: campos.clave,
      codigo: campos.codigo, claveNueva: campos.claveNueva });
    if (f.length) return;

    estado.yendo = true; estado.error = ''; estado.ok = '';
    pintar();

    const p = (estado.modo === 'fijar')
      ? SGADD_DATA.fijarClave({ email: campos.email, codigo: campos.codigo, claveNueva: campos.claveNueva })
          .then(() => {
            /* Fijada la clave, se entra de una: pedirle que la escriba otra
               vez sería un paso de más justo después de haberla elegido. */
            return SGADD_DATA.login({ email: campos.email, clave: campos.claveNueva });
          })
      : SGADD_DATA.login({ email: campos.email, clave: campos.clave });

    p.then((r) => {
      estado.yendo = false;
      campos.clave = ''; campos.claveNueva = ''; campos.codigo = '';
      cerrar();
      entrar(r);
    }).catch((e) => {
      estado.yendo = false;
      /* EL QUE TODAVÍA NO ELIGIÓ SU CLAVE VA DERECHO A ELEGIRLA.

         El servidor lo distingue con `FALTA_CLAVE` justamente para que la
         pantalla pueda hacer esto: sin el salto, el cliente recién
         invitado lee «todavía no elegiste tu clave», mira el formulario
         que le pide una clave que no tiene, y concluye que le dieron mal
         el acceso. Se le cambia el modo y se le deja el mail escrito. */
      if (e.codigo === 'FALTA_CLAVE') {
        estado.modo = 'fijar';
        estado.error = '';
        estado.ok = 'Elegí tu clave con el código que te pasamos.';
        campos.clave = '';
        pintar();
        return;
      }
      estado.error = e.message || 'No se pudo ingresar.';
      pintar();
    });
  }

  /**
   * Aplica la sesión y va al Panel Master.
   *
   * Se recarga la página con `?club=` y sin token en la URL: el token ya
   * quedó en `sessionStorage`, y ponerlo en el query string lo dejaría en
   * el historial — que es de lo que `sacarTokenDeLaUrl()` lo saca.
   */
  function entrar(r) {
    if (!r || !r.token) return;
    SGADD_AUTH.establecerToken(r.token);

    /* HAY QUE VOLVER A BAJAR LOS DATOS, y esto faltaba.

       El panel arrancó SIN token, así que `SGADD_DATA.origen()` dio
       `ninguno` y la carga falló con "hace falta un link de acceso". Ese
       fallo queda cacheado y en pantalla: poner el token después no lo
       reintenta solo, así que el admin entraba bien y seguía viendo el
       cartel de que no tiene acceso. Medido en producción.

       Se limpian los DOS cachés —el del adaptador y el de la capa vieja de
       Principal— porque los dos guardaron el fallo. */
    try { SGADD_DATA.limpiarCache(); } catch (e) {}
    try { if (typeof SGADD !== 'undefined') SGADD.limpiarCache(); } catch (e) {}

    /* UN CLIENTE VUELVE CON SU `?club=` EN LA URL.

       Su token dice a qué club está atado, y sin ese parámetro el panel
       cargaría el club por defecto —que no es el suyo— y le mostraría
       otra planilla. Se recarga en vez de navegar: `?club=` decide de qué
       libro se baja todo, y eso se resuelve una sola vez en el arranque
       (`resolverClubYPlanilla`).

       El ADMIN no lleva club: el Panel Master es de todos los clientes y
       ahí elige a cuál entrar. */
    /* EL CLUB SALE DE LA RESPUESTA y, si no vino, del token. El servidor
       lo manda aparte para que la pantalla no tenga que abrir el JWT, y
       el respaldo cubre al que entra por un link firmado. */
    let club = r.club || null;
    if (!club) { try { club = SGADD_AUTH.clubDelToken(); } catch (e) {} }
    let enUrl = null;
    try { enUrl = new URLSearchParams(window.location.search).get('club'); } catch (e) {}
    /* DESDE LA PUERTA DE INGRESO SE RECARGA SIEMPRE, aunque el club sea el
       mismo de la URL: ese arranque fue el de la landing (sin JSON, sin
       catálogo, sin libro), y repintar encima dejaría la vista sin datos.
       El admin, que no lleva club en el token, cae en el club del link. */
    let enPuerta = false;
    try { enPuerta = typeof CLUB !== 'undefined' && !!(CLUB.estado && CLUB.estado.puerta); } catch (e) {}
    if ((club && club !== enUrl) || enPuerta) {
      const u = new URL(window.location.href);
      if (club) u.searchParams.set('club', club);
      u.searchParams.delete('access_token');   // el token ya está guardado
      u.searchParams.delete('ingreso');
      u.hash = '';
      window.location.href = u.toString();
      return;
    }

    if (typeof navigate === 'function') {
      try { navigate(destino()); } catch (e) {}
    }
    /* El nav y el selector de cliente dependen del rol, que recién ahora
       existe. */
    if (typeof aplicarPermisosNav === 'function') { try { aplicarPermisosNav(); } catch (e) {} }

    /* `forzar` es obligatorio: sin él, `cargar()` ve que ya intentó y sale
       por el atajo del caché. */
    if (typeof SGADD_APP !== 'undefined') {
      try { SGADD_APP.cargar(true); } catch (e) {}
    }
    /* Y la capa vieja de Principal, que no pasa por `SGADD_APP`. */
    if (typeof refreshData === 'function') { try { refreshData(); } catch (e) {} }

    if (typeof SGADD_CLIENTES !== 'undefined') { try { SGADD_CLIENTES.iniciar(); } catch (e) {} }
  }

  /**
   * Cerrar sesión.
   *
   * SE RECARGA LA PÁGINA en vez de repintar. Al salir hay que soltar el
   * índice, los cachés de las dos capas de datos y el catálogo de clientes;
   * ese camino ya existe y está probado — es el mismo que usa el cambio de
   * club (punto 6). Reproducirlo acá sería una segunda limpieza de las que
   * se olvidan un paso, y la que se olvida deja datos de un club en
   * pantalla después de salir.
   */
  function salir() {
    /* Lo que el tablero del Resumen no llegó a subir sale ahora, sin esperar
       la respuesta: abajo se borra la copia local. */
    try { if (typeof SGADD_RESUMENUI !== 'undefined') SGADD_RESUMENUI.antesDeSalir(); } catch (e) {}
    try { SGADD_AUTH.limpiarToken(); } catch (e) {}
    try { SGADD_AUTH.limpiarSesion(); } catch (e) {}

    /* Y TODO LO DEMÁS QUE HAYA QUEDADO DE ESA SESIÓN.

       Los estados de jugador, el override de configuración y el caché de
       hojas quedan bajo claves `sgadd.*`. Salir dejándolos deja el trabajo
       de un club en la máquina del siguiente que entre, que en la
       computadora del club puede ser cualquiera.

       Se borra por PREFIJO y no una por una: la lista de claves crece
       —estados, config, caché, token, sesión— y la que se olvida es
       siempre la que se agregó después. */
    [((typeof localStorage !== 'undefined') ? localStorage : null),
     ((typeof sessionStorage !== 'undefined') ? sessionStorage : null)]
      .forEach((alm) => {
        if (!alm) return;
        try {
          Object.keys(alm).filter(k => k.indexOf('sgadd.') === 0)
            .forEach(k => alm.removeItem(k));
        } catch (e) { /* modo privado */ }
      });

    /* SE VA A LA RAÍZ, SIN `?club=`. Con el club puesto, salir volvía a
       cargar los datos de ese cliente — que es exactamente lo que no
       tiene que pasar al cerrar sesión. Sin él, el panel abre en su vista
       neutra. */
    try {
      const u = new URL(window.location.href);
      u.search = '';
      u.hash = '';
      window.location.href = u.toString();
    } catch (e) {
      try { window.location.href = window.location.pathname; } catch (e2) {}
    }
  }
  return {
    destino, faltantes, claveCorta, LARGO_MINIMO,
    abrir, hayAviso, prellenar, cerrar, alternar, enviar, campo, verClave, pintar, salir, estado,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_LOGIN;
