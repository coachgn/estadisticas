/* =====================================================================
   Los handlers · lógica sin HTTP

   Cada uno recibe un objeto plano y devuelve `{status, body}`. No conocen
   Express, ni Vercel, ni `req`/`res`.

   Eso es lo que permite tres cosas:

     1. que el MISMO código corra en Express y en una función serverless,
        sin duplicar la lógica en dos envoltorios;
     2. que `test-backend.js` los ejerza SIN INSTALAR NADA ni levantar un
        servidor — la suite del proyecto corre con `node test-x.js` desde
        la raíz y esto no puede ser la excepción;
     3. que el filtrado se pueda testear contra el payload real que sale,
        y no contra lo que uno cree que sale.

   Es la misma separación que ya hace el frontend entre motor puro y UI.
   ===================================================================== */
'use strict';

const catalogo = require('../lib/catalogo.js');
const mutar = require('../lib/catalogo-mutar.js');
const admins = require('../lib/admins.js');
const clientes = require('../lib/clientes.js');
const intentos = require('../lib/intentos.js');
const revocados = require('../lib/revocados.js');
const AUTHS = require('../lib/auth.js');
const { verificarToken, tokenDeLaPeticion } = require('../lib/auth.js');
const reglas = require('../lib/reglas.js');
const alertas = require('../lib/alertas.js');
const sheets = require('../lib/google-sheets.js');
const etiquetas = require('../lib/etiquetas.js');
const MULTI = require('../lib/multilibro.js');
const PADRON_J = require('../lib/padron-j.js');
const PBP = require('./pbp.js');
const AUTH = require('../lib/compartido/sgadd-auth.js');
const NUCLEO = require('../lib/compartido/sgadd-core.js');

/* Los mensajes de error NO dicen de más. "La firma no valida" y "el token
   venció" son distintos para el usuario (uno pide un link nuevo, el otro
   avisa que algo raro pasa), pero ninguno describe el formato interno. */
const ERRORES = {
  SIN_TOKEN: 'Falta el token de acceso. Pedile al club el link de ingreso.',
  VENCIDO: 'El link de acceso venció. Pedí uno nuevo.',
  FIRMA_INVALIDA: 'El token de acceso no es válido.',
  PAYLOAD_INVALIDO: 'El token de acceso no es válido.',
  REVOCADO: revocados.MENSAJE,
};

function error(status, codigo, mensaje, extra) {
  return { status, body: Object.assign({ ok: false, codigo, mensaje }, extra || {}) };
}

/** Verifica el token una sola vez y arma el contexto de la petición. */
function contexto(peticion) {
  const token = tokenDeLaPeticion(peticion);
  const v = verificarToken(token);
  if (!v.ok) return { error: error(401, v.motivo, ERRORES[v.motivo] || ERRORES.FIRMA_INVALIDA) };
  /* DEFENSA EN PROFUNDIDAD: un token de cortesía que llega acá sin haber
     pasado por el guard central (`rutas/cortesias.js`) no se atiende. */
  if (v.cortesia && !(peticion && peticion.cortesia && peticion.cortesia.id === v.cortesia)) {
    return { error: error(403, 'CORTESIA_NO_INCLUYE', 'La muestra no incluye esto.') };
  }
  return { sesion: v.sesion, rol: v.rol, tokenClub: v.club, expiraEn: v.expiraEn,
    cortesia: (peticion && peticion.cortesia) || null };
}

/**
 * EL GUARD DE SUSCRIPCIÓN · un club pausado, dado de baja o vencido no
 * entrega datos.
 *
 * Va acá, en el servidor, y no en el frontend: el gate de interfaz del
 * punto 19 NO es seguridad —cualquiera con la consola se pone `rol:
 * ADMIN`— pero esto SÍ lo es, porque el que decide si las hojas salen de
 * Google es este proceso. Es la primera vez que el proyecto tiene una
 * restricción comercial que se puede hacer valer de verdad.
 *
 * EL ADMIN PASA IGUAL, y no es un agujero: es la condición para poder
 * arreglar. Si pausar un cliente también lo escondiera del admin, la única
 * forma de revisar por qué no anda sería reactivarlo — o sea darle el
 * servicio para poder mirar si hay que dárselo. La respuesta lleva el
 * estado para que el Panel Master lo pueda decir en pantalla.
 */
function guardSuscripcion(club, ctx) {
  const efectivo = mutar.estadoEfectivo(club);
  /* `prueba` recibe el servicio igual que `activo` (punto 60). */
  if (AUTH.tieneAcceso(efectivo)) return null;
  if (ctx.rol === AUTH.ROLES.ADMIN) return null;

  /* Tres mensajes distintos porque son tres situaciones distintas, y el
     que las recibe hace cosas distintas con cada una: renovar, llamar a
     comercial, o nada. Un "acceso denegado" genérico obliga a preguntar.

     Y SI LO QUE CORTA ES LA CATEGORÍA, SE DICE: el resto de sus categorías
     sigue andando, y un «este club está pausado» lo mandaría a reclamar
     por algo que no le pasa. */
  const deCategoria = club && club.estadoDe === 'categoria';
  const textos = {
    pausado: (deCategoria && club.pruebaVencida)
      /* La prueba de UNA categoría terminó sola por fecha (2026-09-13): no
         es un castigo ni una deuda, y decirlo así evita el reclamo. */
      ? 'La prueba de esta categoría terminó el ' + (club.vence || '—')
        + '. Tus otras categorías siguen disponibles. Hablá con el administrador para activarla.'
      : deCategoria
        ? 'El acceso a esta categoría está pausado. Tus otras categorías siguen disponibles.'
        : 'El acceso de este club está pausado. Hablá con el administrador para reactivarlo.',
    inactivo: deCategoria ? 'Esta categoría no tiene el servicio activo.' : 'Este club no tiene el servicio activo.',
    vencido: (deCategoria && club.venceDe === 'categoria')
      ? 'La suscripción de esta categoría venció el ' + (club.vence || '—')
        + '. Tus otras categorías siguen disponibles.'
      : 'La suscripción de este club venció el ' + (club.vence || '—')
        + '. Hablá con el administrador para renovarla.',
  };
  return error(403, 'SUSCRIPCION_' + efectivo.toUpperCase(),
    textos[efectivo] || 'Este club no tiene el servicio activo.',
    { estado: efectivo, vence: club.vence || null });
}

/**
 * LA SESIÓN CON EL EQUIPO DE LA CATEGORÍA PEDIDA (2026-09-13).
 *
 * El token lleva el equipo del CLUB («RECONQUISTA A») y la planilla de la
 * U23 lo escribe «RECONQUISTA»: recortar el libro con el del token le daba
 * al cliente una cáscara sin su propio equipo. Si la categoría declara el
 * suyo, rige ése.
 *
 * SOLO SE REEMPLAZA EL HEREDADO: si el acceso de ese mail se dio de alta
 * con un equipo propio distinto del club, es una decisión sobre ESE mail
 * y no se pisa. Y solo para el club del token: a otro club el guard
 * `OTRO_CLUB` ya le cerró la puerta, y no se le presta un equipo ajeno.
 */
function sesionDeCategoria(ctx, cat) {
  const s = ctx.sesion;
  if (!s || AUTH.sinRestricciones(s) || !cat || cat.equipoPropioDe !== 'categoria') return s;
  if (ctx.tokenClub && ctx.tokenClub !== cat.clubId) return s;
  const actual = s.equipoAsignado;
  const heredado = !actual || (!!cat.equipoPropioClub
    && NUCLEO.claveEquipo(actual) === NUCLEO.claveEquipo(cat.equipoPropioClub));
  if (!heredado) return s;
  return Object.assign({}, s, { equipoAsignado: cat.equipoPropio });
}

/**
 * EL PLAN EFECTIVO · el del CLUB manda sobre el del token.
 *
 * El plan viajaba solo en el JWT, así que bajarle el plan a un cliente
 * obligaba a reemitir su link — y el viejo seguía firmado y válido hasta
 * vencer, o sea que el downgrade no tenía efecto hasta entonces. Con el
 * plan en el catálogo el cambio es inmediato.
 *
 * EL DEL CLUB GANA, EN LOS DOS SENTIDOS. Y esto estuvo al revés.
 *
 * La primera versión tomaba el MENOR de los dos —el club acotaba pero no
 * ampliaba— con el argumento de que el token es lo que el usuario aceptó.
 * Se vio en la verificación: con el club en ORO y un token emitido en PRO,
 * el plan efectivo salía PLATA y el distintivo de ORO no aparecía. O sea
 * que el cliente pagaba ORO y no lo veía hasta que alguien se acordara de
 * reemitirle el link.
 *
 * El argumento del tope solo vale para el DOWNGRADE, que es donde un token
 * viejo podría dar más de lo que se paga. Para el upgrade no protege nada:
 * el club es la entidad que contrata, y el plan del token es en realidad un
 * atributo del club que quedó horneado el día que se emitió el link.
 *
 * Este producto no tiene planes por usuario dentro de un mismo club —el
 * plan es comercial y por cliente— así que el token no aporta información
 * que el catálogo no tenga más fresca.
 *
 * SIN PLAN EN EL CLUB, depende de DE DÓNDE salió el catálogo:
 *
 *   · de KV —el que escribe el Panel Master— es BRONCE. El Panel Master
 *     pinta un plan vacío como Bronce, así que eso es lo que el admin ve
 *     y lo que se tiene que imponer. Antes mandaba el plan del token, y un
 *     club que el Panel Master mostraba en Bronce lucía el distintivo ORO
 *     del link del admin (medido en producción el 2026-09-11, con
 *     Universitario y Hogar Social recién dados de alta).
 *   · del RESPALDO (variable de entorno o código, cuando KV no contesta),
 *     el del link: esos catálogos no traen planes, y castigar a todos los
 *     clientes con Bronce por una caída de Upstash sería peor.
 */
/* El orden sale de `AUTH`, que es el mismo motor que usa el frontend: dos
   tablas de orden terminan discrepando y la que se relaja es siempre la
   del servidor, que es la que decide de verdad. */
const ORDEN_PLAN = AUTH.ORDEN_PLAN;

function planEfectivo(club, sesion, origen) {
  /* Se normaliza: el catalogo puede traer un nombre viejo (`PRO`) y sin
     pasarlo por el alias caeria a BRONCE, bajandole el plan al cliente sin
     que nadie lo haya tocado. */
  if (club && club.plan) return AUTH.normalizarPlan(club.plan);
  if (origen === 'kv') return AUTH.normalizarPlan('BRONCE');
  return AUTH.normalizarPlan(sesion && sesion.plan);
}

/**
 * El catálogo que el frontend SÍ puede conocer: slugs y etiquetas.
 * Sin un solo `sheetId` — es el objetivo entero del backend.
 */
async function manejarCatalogo(peticion, deps) {
  const ctx = contexto(peticion);
  if (ctx.error) return ctx.error;
  /* La cascada se resuelve UNA vez por request y queda cacheada. */
  const cat = await catalogo.cargar(deps);
  /* EL PLAN DEL USUARIO ES EL EFECTIVO DE SU CLUB, no el que quedó firmado
     en su link: el Panel Master lo pudo cambiar después. Es lo que el
     panel adopta para el menú, el guard y el pie (`adoptarPlanEfectivo`),
     así que tiene que ser el mismo que el servidor hace cumplir. El admin
     no tiene club en el token y conserva el suyo. */
  const clubDelToken = ctx.tokenClub ? (cat.catalogo || {})[ctx.tokenClub] : null;
  /* CON PLANES POR CATEGORÍA (punto 60) el plan del usuario es el de la
     categoría que el panel va a abrir: la primera con libro y con acceso,
     que es la misma que elige `SGADD_APP.inicializar`. Al cambiar de
     categoría el panel adopta el de la nueva —viaja en `categorias` y en
     `alcance.plan` de los datos—, así que esto solo fija el primer
     pintado del menú. */
  let planUsuario = ctx.sesion.plan;
  let equipoUsuario = ctx.sesion.equipoAsignado;
  /* EL PASE DE CORTESÍA ve un catálogo de UN club y UNA categoría. */
  if (ctx.cortesia) {
    return {
      status: 200,
      body: {
        ok: true,
        usuario: { email: ctx.sesion.email, rol: ctx.rol, plan: ctx.cortesia.plan || 'PLATA',
          equipoAsignado: ctx.cortesia.equipo, expiraEn: ctx.expiraEn,
          cortesia: { id: ctx.cortesia.id, vence: ctx.cortesia.vence } },
        clubes: catalogo.publicoCortesia(cat.catalogo, ctx.cortesia),
        origen: cat.origen,
        aviso: null,
      },
    };
  }
  if (clubDelToken) {
    const slugs = Object.keys(clubDelToken.categorias || {});
    const abre = slugs.filter(s => clubDelToken.categorias[s].sheetId
      && AUTH.suscripcionDeCategoria(clubDelToken, s).acceso)[0] || slugs[0];
    const r = abre ? catalogo.resolver(cat.catalogo, ctx.tokenClub, abre) : null;
    planUsuario = planEfectivo(r ? r.suscripcion : clubDelToken, ctx.sesion, cat.origen);
    /* Y el equipo de esa misma categoría, por lo mismo. */
    if (r) equipoUsuario = sesionDeCategoria(ctx, r).equipoAsignado;
  }
  return {
    status: 200,
    body: {
      ok: true,
      usuario: { email: ctx.sesion.email, rol: ctx.rol, plan: planUsuario,
        equipoAsignado: equipoUsuario, expiraEn: ctx.expiraEn },
      /* EL ESTADO COMERCIAL VA SOLO PARA EL ADMIN. `manejarCatalogo` no
         tiene gate de rol —cualquier usuario con token recibe la lista de
         clubes— así que mandarle plan y vencimiento a todos le contaría a
         cada cliente la situación de facturación de los demás. */
      clubes: catalogo.publico(cat.catalogo, { admin: ctx.rol === AUTH.ROLES.ADMIN,
        club: ctx.tokenClub || null, origen: cat.origen }),
      /* DE DÓNDE SALE, para el hub. Sin esto no hay forma de saber desde
         afuera si el catálogo viene de KV o del código, y esa es
         justamente la pregunta al dar de alta un cliente: un alta que
         escribe en KV no cambia nada si el servidor sigue leyendo del
         código. Es metadato de operación, no un dato del club. */
      origen: cat.origen,
      aviso: cat.aviso || null,
    },
  };
}

/**
 * GET /api/v1/equipos/:clubId
 *
 * Con `?equipo=` devuelve la ficha de UN equipo; sin él, el libro
 * recortado a lo que la sesión puede ver.
 */
async function manejarEquipos(peticion, deps) {
  const ctx = contexto(peticion);
  if (ctx.error) return ctx.error;

  const q = (peticion && peticion.query) || {};
  const params = (peticion && peticion.params) || {};
  const cascada = await catalogo.cargar(deps);
  const catBase = catalogo.resolver(cascada.catalogo, params.clubId, q.categoria);
  if (!catBase) return error(404, 'SIN_CATEGORIA', 'No existe esa categoría.');
  /* EL PASE DE CORTESÍA: la zona del torneo vale como una categoría en
     PRUEBA del Plan PLATA, con el play-by-play si el pase lo incluye. Lo
     que se recorta es lo de siempre: el libro con el equipo del token. */
  const cat = ctx.cortesia ? Object.assign({}, catBase, {
    suscripcion: Object.assign({}, catBase.suscripcion, { estado: 'prueba', plan: ctx.cortesia.plan || 'PLATA',
      vence: String(ctx.cortesia.vence || '').slice(0, 10) || null }),
    laboratorio: ctx.cortesia.pbp ? ['pbp'] : [],
  }) : catBase;

  /* EL TOKEN ESTÁ ATADO A UN CLUB. Sin esto, el token de un cliente de
     DEPORTIVO serviría para pedir el libro de Reconquista: su
     `equipoAsignado` no está ahí, así que el recorte por equipo le
     devolvería una cáscara vacía… pero con los encabezados, los partidos y
     la tabla de posiciones de un club que no contrató. */
  /* SIN SALVEDAD PARA EL TOKEN SIN CLUB: con `ctx.tokenClub && …`, un
     cliente sin club veía todos. El único que pasa sin club es el admin. */
  if (!AUTH.sinRestricciones(ctx.sesion) && ctx.tokenClub !== cat.clubId) {
    return error(403, 'OTRO_CLUB', 'Tu acceso no incluye ese club.');
  }

  /* La suscripción ANTES que el equipo: un club pausado no entrega datos
     ni siquiera de su propio equipo. */
  const bloqueo = guardSuscripcion(cat.suscripcion || {}, ctx);
  if (bloqueo) return bloqueo;

  /* El equipo de ESTA categoría, si declara uno (`sesionDeCategoria`). */
  const sesion = sesionDeCategoria(ctx, cat);

  /* EL 403 POR EQUIPO AJENO, que es el caso que pidió el PoC.

     Se responde 403 y no 404: en una liga la lista de equipos es pública
     —está en la tabla de posiciones— así que negar su existencia no
     protege nada y confunde al que se equivocó de link. */
  if (q.equipo && !reglas.puedeAnalizarEquipo(q.equipo, sesion)) {
    return error(403, AUTH.MOTIVOS.OTRO_EQUIPO,
      'Tu acceso cubre solo a ' + (sesion.equipoAsignado || 'tu equipo')
      + '. La tabla de posiciones y los rankings de liga sí están disponibles.',
      { disponible: ['clasificacion', 'rankings'] });
  }

  /* LAS FOTOS DE LOS JUGADORES (punto 95), del `PADRON J` del libro. Solo
     en las categorías de un TORNEO —su libro lo escribe la ingesta, la
     única que carga la pestaña—: pedirla en todos los libros sería una
     lectura fallida más por carga para cada club. Va en paralelo con el
     libro y un fallo deja `fotos` vacío: es una mejora, no un dato. */
  const clubCat = (cascada.catalogo || {})[cat.clubId] || {};
  const deTorneo = clubCat.tipo === 'torneo' || !!(((clubCat.categorias || {})[cat.slug] || {}).torneo);
  const pPadronJ = (deTorneo && cat.sheetId)
    ? sheets.obtenerDatosPlanilla(cat.sheetId, "'" + PADRON_J.HOJA + "'", deps, { cache: true })
      .then(r => (r && r.valores) || null).catch(() => null)
    : Promise.resolve(null);
  const pFotos = pPadronJ.then(v => PADRON_J.fotosDelPadron(v));
  /* Los dorsales (2026-10-08): la misma lectura, la misma clave. */
  const pDorsales = pPadronJ.then(v => PADRON_J.dorsalesDelPadron(v));

  /* La capa cuenta solo si hay paquetes (`capasConDatos`), en paralelo con el libro. */
  const pCapas = PBP.capasConDatos(cat.laboratorio, cascada.catalogo, cat.clubId, cat.slug, deps);

  let libro;
  try {
    libro = await sheets.obtenerLibro(cat.sheetId, deps);
    /* LOS LIBROS VINCULADOS DEL TORNEO (punto 77): de cada uno entran SOLO
       los partidos donde jugó el equipo de esta categoría, y se fusionan
       acá, antes de las alertas y del recorte por plan. */
    const vinc = MULTI.vinculadosDe(cascada.catalogo, cat.clubId, cat.slug);
    if (vinc.length) {
      const eq = ctx.cortesia ? ctx.cortesia.equipo
        : AUTH.equipoDeCategoria((cascada.catalogo || {})[cat.clubId] || {}, cat.slug).equipo;
      libro = await MULTI.leerVinculados(libro, vinc, eq ? NUCLEO.claveEquipo(eq) : null,
        (id) => sheets.obtenerLibro(id, deps));
    }
  } catch (e) {
    return fallaDeDatos(e);
  }

  /* Traducción de TORNEO/FASE, si esta categoría tiene alguna declarada.
     Va ACÁ, antes de las alertas y del recorte, para que todo lo de abajo
     —alertas, índice, tramos— vea el mismo par. Ver `lib/etiquetas.js`. */
  etiquetas.reetiquetar(libro, cat.slug);

  /* Se calculan sobre `libro` (completo) y NO sobre `rec` (recortado):
     el punto es justamente detectar a los jugadores que el recorte saca.

     El tramo llega del cliente porque una racha se cuenta DENTRO de una
     competencia: los mismos equipos en IDA y en VUELTA son dos torneos
     distintos y mezclarlos daría rachas inventadas (punto 3 ter). */
  let alertasDelTramo = { alertas: [], fase: null, torneo: null };
  try {
    /* LA CLAVE DEL CACHÉ LLEVA EL CLUB. Con el slug solo, dos clubes con
       una «primera» compartían entrada: el segundo en cargar recibía
       durante el TTL las alertas —nombres y equipos— de la liga del
       primero. Y los libros vinculados (punto 77) son por club, así que
       ni dos clubes de la misma liga arman el mismo libro. */
    alertasDelTramo = alertas.alertasDeLaLiga(libro,
      { fase: q.fase, torneo: q.torneo }, { claveCache: cat.clubId + ':' + cat.slug });
  } catch (e) {
    /* Un fallo del detector NO puede tumbar la carga de la categoría: el
       panel sin alertas sirve, el panel sin datos no. Se loguea y se
       sigue con la lista vacía. */
    console.error('[sgadd] alertas:', e && e.stack ? e.stack : e);
  }

  /* El box del rival en los partidos propios (punto 196), salvo en la muestra. */
  const rec = reglas.recortarLibro(libro, sesion, { boxRival: !ctx.cortesia });
  /* El plan que se hace valer, una sola vez: lo mira el panel para el
     distintivo y lo miden los bloques de abajo. */
  const planVigente = ctx.cortesia ? AUTH.normalizarPlan(ctx.cortesia.plan || 'PLATA')
    : planEfectivo(cat.suscripcion || {}, ctx.sesion, cascada.origen);
  return {
    status: 200,
    body: {
      ok: true,
      /* Se devuelven los SLUGS, nunca el sheetId. Hay un test que recorre
         el JSON entero y falla si aparece uno. */
      club: cat.clubId,
      categoria: cat.slug,
      label: cat.label,
      liga: cat.liga,
      alcance: {
        rol: ctx.rol,
        /* EL PLAN EFECTIVO, no el del token: es el que se hace valer, así
           que es el que el panel tiene que mostrar. Con el del token, un
           club bajado a Bronce seguiría luciendo el distintivo del plan
           que ya no tiene hasta que el link venciera. */
        plan: planVigente,
        /* QUÉ BLOQUES DE PANTALLA concede ese plan (`AUTH.BLOQUES`). Va
           con los DATOS y no solo en `/scouting` porque el panel pide el
           libro por acá y arma el informe en el navegador: declarado allá
           nada más, esto no tenía quién lo lea — medido en producción.

           Y hay que ser honesto sobre qué significa: la ficha por jugador
           se calcula desde las MISMAS filas que alimentan la tabla de
           jugadores clave, que sí viajan. O sea que no es retener datos
           —no se puede, sin romper lo que el plan sí incluye— sino que el
           servidor sea el que DECIDE, con el plan del catálogo y no con
           el del link que el cliente tenga guardado (punto 55). Es un
           gate de interfaz, y el punto 19 explica por qué vale igual. */
        bloques: AUTH.bloquesVigentes(Object.assign({}, ctx.sesion, { plan: planVigente })),
        /* El de la CATEGORÍA: el panel lo adopta al abrirla, y es el mismo
           con el que acá se recortó el libro. */
        equipoAsignado: sesion.equipoAsignado,
        /* El ciclo de informes del plan ORO, para el distintivo del
           encabezado. Van los contadores crudos: la posición depende de
           los partidos jugados, que los sabe el panel y no el catálogo. */
        cicloDesde: (cat.suscripcion || {}).cicloDesde || 0,
        informesEntregados: (cat.suscripcion || {}).informesEntregados || 0,
        /* LAS CAPAS DE LABORATORIO de la categoría (punto 62). El panel las
           mira para ofrecer los bloques de play-by-play, y `/api/v1/pbp`
           las hace cumplir: la pestaña es la vidriera, no el guard. */
        capas: await pCapas,
        /* El pase de cortesía, para la barra de la muestra y el Scouting
           híbrido (el rival sale de la demo, no de la liga). */
        cortesia: ctx.cortesia ? { id: ctx.cortesia.id, vence: ctx.cortesia.vence } : null,
        /* Se declara QUÉ se recortó. Un panel que recibe menos filas sin
           saberlo calcularía percentiles sobre una liga fantasma; y el DT
           tiene derecho a saber que está viendo un recorte. */
        hojasRecortadas: rec.recortadas,
        hojasCompletas: rec.completas,
      },
      /* EL PADRÓN va con el libro RECORTADO a propósito: se arma sobre
         `libro.hojas` (completo) y no sobre `rec.hojas`, porque el punto
         es justamente que traiga a los jugadores que el recorte sacó.
         Son dos columnas y ningún número — ver `reglas.js`. */
      padron: reglas.padronLiga(libro.hojas),
      /* Las fotos (punto 95): solo de los jugadores que viajan en el libro
         RECORTADO, con la ruta de la fuente tal cual. */
      fotos: PADRON_J.fotosDelLibro(await pFotos, rec.hojas),
      /* Los dorsales, con el mismo filtro: solo de quien viaja en el libro. */
      dorsales: PADRON_J.fotosDelLibro(await pDorsales, rec.hojas),
      /* Las titularidades (punto 97): [titular, partidos] del tramo de las
         alertas, contadas sobre el libro COMPLETO; viaja solo el conteo y
         solo de quien viaja en el libro recortado. */
      titulares: PADRON_J.fotosDelLibro(PADRON_J.titularesDelLibro(libro.hojas,
        { fase: alertasDelTramo.fase || q.fase, torneo: alertasDelTramo.torneo || q.torneo }), rec.hojas),
      /* LAS ALERTAS, YA CALCULADAS. El detector necesita el log partido a
         partido de cada jugador, que es justo lo que el recorte no manda:
         se corre acá, sobre el libro COMPLETO, y viaja solo el resultado.
         De un rival solo cruza la planilla de los partidos propios, en la
         pseudo-hoja `Box del rival` (punto 196), nunca su partido a partido. */
      alertas: alertasDelTramo.alertas,
      tramoAlertas: { fase: alertasDelTramo.fase, torneo: alertasDelTramo.torneo },
      faltantes: libro.faltantes,
      leidoEn: libro.leidoEn,
      /* Qué libros vinculados entraron y con cuántos partidos del equipo:
         etiqueta y rol, nunca el sheetId (punto 77). */
      vinculados: libro.vinculados || [],
      vinculadosCaidos: libro.vinculadosCaidos || [],
      hojas: rec.hojas,
      /* La segunda vista, en TEXTO, para la capa vieja de Principal. Va
       * recortada con los MISMOS índices que `hojas` — ver `reglas.js`. */
      hojasTexto: rec.hojasTexto,
    },
  };
}

/**
 * GET /api/v1/scouting/:clubId
 *
 * El bloque que separa Básico de Pro. Un Básico recibe 403 ANTES de que
 * el servidor toque Google: no hay dato que filtrar después, no viajó.
 */
async function manejarScouting(peticion, deps) {
  const ctx = contexto(peticion);
  if (ctx.error) return ctx.error;

  const q = (peticion && peticion.query) || {};
  const params = (peticion && peticion.params) || {};
  const cascada = await catalogo.cargar(deps);
  const cat = catalogo.resolver(cascada.catalogo, params.clubId, q.categoria);
  if (!cat) return error(404, 'SIN_CATEGORIA', 'No existe esa categoría.');

  /* EL CLUB DEL TOKEN, ANTES QUE TODO: sin esto, el token de un club abría
     el libro entero de otro. Va antes de la suscripción para no contarle a
     un ajeno si ese club está pausado o cuándo vence. */
  const esAdmin = AUTH.sinRestricciones(ctx.sesion);
  if (!esAdmin && ctx.tokenClub !== cat.clubId) {
    return error(403, 'OTRO_CLUB', 'Tu acceso no incluye ese club.');
  }

  /* LA SUSCRIPCIÓN ANTES QUE EL PLAN, y en ese orden: a un club pausado no
     se le contesta "tu plan no incluye esto" —lo mandaría a mejorar un
     plan que igual no le va a abrir nada— sino que está pausado.

     Y las dos comprobaciones van DESPUÉS de resolver la categoría porque
     el estado y el plan viven en el club, que sale del catálogo. */
  const bloqueoS = guardSuscripcion(cat.suscripcion || {}, ctx);
  if (bloqueoS) return bloqueoS;

  /* El plan que se hace valer es el EFECTIVO, no el del token: si el
     cliente bajó de Pro a Básico, el link que ya tiene deja de abrir el
     scouting sin esperar a que venza. */
  const sesionEfectiva = Object.assign({}, ctx.sesion,
    { plan: planEfectivo(cat.suscripcion || {}, ctx.sesion, cascada.origen) });
  const permiso = reglas.puedeBloque('scouting', sesionEfectiva);
  if (!permiso.ok) {
    return error(403, permiso.motivo,
      'El informe pre-partido está en el Plan Pro. Tu plan actual es '
      + AUTH.nombrePlan(sesionEfectiva.plan) + '.',
      { planRequerido: permiso.plan });
  }

  /* UN CRUCE A MEDIAS NO ALCANZA. `puedeScoutearCruce` lo da por bueno
     porque en la pantalla es un estado intermedio; acá era pedir la liga
     entera sin decir contra quién. */
  const lado = (v) => (typeof v === 'string' && v.trim() ? v : null);
  if (!esAdmin && !(lado(q.local) && lado(q.visitante))) {
    return error(400, 'FALTA_CRUCE', 'Elegí los dos equipos del cruce.');
  }

  /* LA REGLA DE ORO DEL SCOUTING, del lado del servidor: solo cruces donde
     juega su equipo. El frontend ya fuerza el otro lado del selector
     (punto 19), pero eso es una comodidad de UI — acá es lo que decide si
     los datos salen. */
  if (!AUTH.puedeScoutearCruce(q.local, q.visitante, sesionDeCategoria(ctx, cat))) {
    return error(403, 'CRUCE_AJENO',
      'El informe pre-partido prepara TUS cruces: uno de los dos equipos tiene que ser el tuyo.');
  }

  let libro;
  try {
    libro = await sheets.obtenerLibro(cat.sheetId, deps);
  } catch (e) {
    return fallaDeDatos(e);
  }

  /* Misma traducción que en `manejarEquipos`: el scouting lee las mismas
     matrices y tiene que ver el mismo tramo. Ver `lib/etiquetas.js`. */
  etiquetas.reetiquetar(libro, cat.slug);

  /* Para armar un informe pre-partido hacen falta los datos del RIVAL: es
     el objeto del informe. Lo que autoriza es el cruce, ya validado arriba,
     y por eso el log partido a partido se corta a los DOS equipos del cruce:
     con el de la liga entera, un solo cruce abría todos los planteles. */
  const datos = esAdmin ? libro
    : reglas.recortarCruce(libro.hojas, libro.hojasTexto, [q.local, q.visitante]);
  return {
    status: 200,
    body: {
      ok: true,
      club: cat.clubId,
      categoria: cat.slug,
      cruce: { local: q.local || null, visitante: q.visitante || null },
      /* El EFECTIVO, igual que en equipos: con el del token el panel
         mostraría un plan que el servidor no hace valer. Y los mismos
         bloques que declara `/equipos`: un solo mapa, una sola forma. */
      alcance: {
        rol: ctx.rol, plan: sesionEfectiva.plan,
        bloques: AUTH.bloquesVigentes(sesionEfectiva),
      },
      leidoEn: libro.leidoEn,
      /* Las columnas ocultas no salen: son ids de Drive que ninguna vista
         usa. */
      hojas: reglas.mapear(datos.hojas, reglas.sinColumnasOcultas),
      hojasTexto: reglas.mapear(datos.hojasTexto, reglas.sinColumnasOcultas),
    },
  };
}

/* Los errores de Google se traducen a algo que el DT pueda accionar. El
   detalle crudo se loguea del lado del servidor y no se propaga: puede
   traer el mail de la Service Account y el motivo exacto del rechazo. */
function fallaDeDatos(e) {
  const c = e && e.codigo;
  if (c === 'SIN_CREDENCIALES') {
    return error(500, c, 'El servidor no tiene configurada la cuenta de servicio.');
  }
  if (c === 'SIN_PERMISO_SHEET') {
    return error(502, c, 'La planilla no está compartida con la cuenta de servicio del panel.');
  }
  if (c === 'SIN_SHEET' || c === 'SIN_HOJA') {
    return error(502, c, 'La planilla de esa categoría no está disponible.');
  }
  return error(502, c || 'DATOS', 'No se pudieron leer los datos de la categoría.');
}

/**
 * POST /api/v1/catalogo · alta y baja de clientes desde el Panel Master.
 *
 * ES LA ÚNICA RUTA QUE ESCRIBE, y la única cuyo mal uso rompe a TODOS los
 * clubes a la vez: KV le gana al código, así que un catálogo deteriorado
 * acá deja los libros en 502 sin que nadie haya tocado una planilla.
 *
 * Tres capas, en este orden:
 *
 *   1. SOLO ADMIN, re-derivado contra la lista del servidor. El `rol` del
 *      token no se cree por venir firmado: `verificarToken` lo recalcula
 *      contra `ADMINS`, así que un token viejo de alguien que dejó de ser
 *      admin no sirve.
 *   2. La mutación es QUIRÚRGICA. Nunca se acepta un catálogo entero desde
 *      el navegador: entra una intención («dar de alta esta categoría») y
 *      el servidor la aplica sobre lo que HAY. Aceptar el objeto completo
 *      convertiría cualquier bug del frontend en una pérdida de datos.
 *   3. Los guards de `catalogo-mutar`, que corren SIEMPRE — el validador
 *      de la cascada y el que impide que una categoría pierda su libro.
 */
async function manejarCatalogoEscribir(peticion, deps) {
  const ctx = contexto(peticion);
  if (ctx.error) return ctx.error;

  if (ctx.rol !== AUTH.ROLES.ADMIN) {
    /* Se dice que hace falta ser admin, NO que los datos están
       protegidos: es un permiso de operación, y confundirlos manda al
       cliente a pedir un plan que no le va a dar acceso (punto 19). */
    return error(403, 'SOLO_ADMIN', 'El catálogo lo edita un administrador.');
  }

  const cuerpo = (peticion && peticion.body) || {};
  const accion = String(cuerpo.accion || '');

  /* SI KV NO ESTÁ, NO SE FINGE QUE SE GUARDÓ. Sin credenciales la
     escritura es un no-op silencioso y el admin se iría convencido de que
     dio de alta un cliente — el mismo modo de fallar que el sembrado que
     no tuvo efecto porque Vercel no leía KV. */
  const kv = deps && deps.kv ? deps.kv : require('../lib/kv.js');
  if (!kv.configurado()) {
    return error(503, 'SIN_KV', 'El servidor no tiene Upstash configurado, '
      + 'así que no puede publicar el catálogo. Se puede dar de alta por CLI.');
  }

  /* LA MUTACIÓN VA SOBRE EL CATÁLOGO DE KV RECIÉN LEÍDO, no sobre el de
     `cargar()`: ése puede ser el respaldo (KV no contestó) o el caché de
     cinco minutos de esta instancia, y escribirlo entero pisaba los
     planes, las zonas y los partidos cargados a mano de todos los clubes.
     Si KV no se puede leer, no se escribe. Ver `cargarParaEscribir`. */
  let cascada;
  try {
    cascada = await catalogo.cargarParaEscribir(deps);
  } catch (e) {
    return error(503, e.codigo || 'KV_ILEGIBLE', e.message);
  }
  const r = mutar.aplicar(cascada.catalogo, accion, cuerpo, catalogo.validar);
  if (!r.ok) return error(400, 'CATALOGO_INVALIDO', r.motivo);

  try {
    await kv.escribir(catalogo.CLAVE_KV, r.catalogo);
  } catch (e) {
    return error(502, e.codigo || 'KV', 'No se pudo escribir el catálogo: ' + e.message);
  }
  catalogo.limpiarCache();

  /* SE DEVUELVE EL CATÁLOGO NUEVO, público. Así el hub repinta con lo que
     el servidor tiene de verdad y no con lo que el formulario creyó
     mandar: si un guard recortó algo, se ve. */
  return {
    status: 200,
    body: {
      ok: true,
      accion: accion,
      creoClub: !!r.creoClub,
      /* A QUIÉNES LLEGÓ el cambio y qué heredó el cliente nuevo, dichos
         por el servidor: calculados con la copia del catálogo que tiene la
         pantalla, podrían anunciar un alcance que no fue. */
      alcance: r.alcance || 'club',
      aplicadoA: r.aplicadoA || null,
      herencia: r.herencia || null,
      /* CON LA BANDERA DE ADMIN, igual que el GET. Sin ella la respuesta
         del guardado vuelve sin estado, plan ni vencimiento — y como el
         hub repinta la lista con LO QUE DEVOLVIO EL SERVIDOR, los
         controles de suscripcion desaparecian despues de cada accion.
         Acá siempre es admin: el handler ya rechazó a cualquier otro. */
      clubes: catalogo.publico(r.catalogo, { admin: true }),
      origen: 'kv',
      /* El caché vive por INSTANCIA y en Vercel hay muchas, así que el
         cambio puede tardar en verse en otra. Se dice, en vez de dejar al
         admin pensando que no tomó. */
      aviso: 'Guardado. Otras instancias del servidor pueden tardar hasta '
        + 'cinco minutos en verlo.',
    },
  };
}

/* =====================================================================
   INGRESO DE ADMINISTRADORES

   Reemplaza al link con token para los tres administradores. Los links
   firmados SIGUEN EXISTIENDO y son el mecanismo de los CLIENTES: un club
   no tiene por qué tener una cuenta, y pedirle que se registre para ver
   sus propios datos sería empeorarle el producto.

   Lo que cambia para el admin es que su acceso deje de depender de un
   link que circula por WhatsApp, que no se puede revocar y que caduca
   cuando menos conviene.
   ===================================================================== */

/* La sesión que devuelve el login dura MENOS que un link de cliente.

   Un link de cliente vive en el teléfono de un DT y renovarlo cuesta un
   mensaje; una sesión de admin se renueva escribiendo la clave, que es
   gratis. Doce horas cubre una jornada de trabajo entera y hace que un
   navegador prestado no sea un problema mañana. */
const SESION_ADMIN = '12h';

/* La del CLIENTE dura mas, y es a proposito: el DT abre el panel en el
   banco de suplentes y en el vestuario, muchas veces por semana, y
   hacerlo escribir la clave cada doce horas convierte la herramienta en
   un tramite. El riesgo tambien es menor — lo que ve es su propio club,
   que es lo mismo que ya veia con un link firmado que no se podia
   revocar. Siete dias es una semana de competencia. */
const SESION_CLIENTE = '7d';

/* Los topes de intentos de login y clave (comparten contador).

   El que frena de verdad es mail+IP: así un tercero que falla desde otra
   IP NO deja afuera al dueño. El de IP corta al que prueba muchos mails y
   el de mail global, más alto, al que reparte los intentos entre IPs. */
const TOPE_MAIL_IP = { max: admins.INTENTOS_MAX, ventanaSeg: admins.BLOQUEO_MS / 1000 };
const TOPE_IP = { max: 30, ventanaSeg: admins.BLOQUEO_MS / 1000 };
const TOPE_MAIL = { max: 50, ventanaSeg: 3600 };
/* El canje de un código de invitación va aparte: el código es un secreto de
   256 bits, así que no se adivina, y contarlo contra el mail dejaría sin
   poder canjearlo justo al que viene bloqueado. Solo se acota la IP. */
const TOPE_CODIGO_IP = { max: 30, ventanaSeg: admins.BLOQUEO_MS / 1000 };

async function reservarCodigo(peticion, email, deps) {
  const mail = AUTH.normalizarEmail(email);
  const ip = peticion && peticion.ip;
  /* Un canje logrado deja entrar en el acto: se limpian los contadores de
     login de ese mail, que es por lo que la persona venía a canjear. */
  const canje = {
    compartido: true,
    liberar: async () => {
      try {
        if (ip) await intentos.liberar('ingreso-mail-ip', mail + '|' + ip, deps);
        await intentos.liberar('ingreso-mail', mail, deps);
      } catch (e) { /* el contador vence solo */ }
    },
  };
  if (!ip) return canje;
  try {
    const r = await intentos.reservar('clave-codigo-ip', ip, TOPE_CODIGO_IP, deps);
    return r.ok ? canje : { compartido: true, esperaSeg: r.esperaSeg };
  } catch (e) { return canje; }
}

/** ¿Los dos registros guardan la misma clave? Sal y hash: cambiarla renueva los dos. */
function mismaClave(a, b) {
  const x = a && a.clave, y = b && b.clave;
  return !!(x && y && x.hash === y.hash && x.salt === y.salt);
}

/**
 * Relee el padrón DESPUÉS del scrypt y antes de anotar el ingreso: guardar
 * el que se leyó antes resucitaba a un mail dado de baja en el medio, y
 * seguir adelante daba sesión con una clave que ya no vale.
 *
 * Si la relectura falla por KV se entra igual (la clave ya se verificó),
 * pero sin padrón fresco no se escribe.
 *
 * @returns {Promise<{fresco: object|null, vale: boolean}>}
 */
async function releerIngreso(mod, verificado, email, deps) {
  let fresco;
  try { fresco = await mod.cargar(deps); }
  catch (e) { return { fresco: null, vale: true }; }
  return { fresco: fresco, vale: mismaClave(mod.registro(verificado, email), mod.registro(fresco, email)) };
}

/**
 * Lo que se guarda al fijar o cambiar la clave: SOLO el registro de ese
 * mail, aplicado sobre el padrón recién releído.
 *
 * Entre la primera lectura y acá pasan los scrypt. Guardar el padrón viejo
 * resucitaba a un mail dado de baja en el medio, pisaba las altas
 * simultáneas y dejaba canjear dos veces un código.
 *
 * @returns {{padron: object}|{motivo: string}}
 */
function aplicarClave(mod, fresco, viejo, hecho, email, conCodigo) {
  const e = AUTH.normalizarEmail(email);
  const antes = mod.registro(viejo, e) || {};
  const ahora = mod.registro(fresco, e);
  if (conCodigo) {
    if (!ahora || !ahora.invitacion) return { motivo: 'No hay una invitación pendiente para ese mail.' };
    if (ahora.invitacion.hash !== (antes.invitacion || {}).hash) {
      return { motivo: 'El código de invitación no es válido.' };
    }
  } else if (!mismaClave(antes, ahora)) {
    return { motivo: 'La clave actual no es correcta.' };
  }
  const nuevo = Object.assign({}, ahora,
    { clave: hecho[e].clave, fijadaEl: hecho[e].fijadaEl });
  delete nuevo.invitacion;
  if (conCodigo) { delete nuevo.fallos; delete nuevo.bloqueadoHasta; }
  return { padron: Object.assign({}, fresco, { [e]: nuevo }) };
}

/**
 * Reserva un intento ANTES de mirar la clave.
 *
 * `compartido: false` es «el contador de KV no está»: quien llama cae al
 * contador del padrón (`anotarFallo`), así nunca queda sin protección y el
 * login no se cae por culpa del contador.
 */
async function reservarIngreso(peticion, email, deps) {
  const mail = AUTH.normalizarEmail(email);
  const ip = peticion && peticion.ip;
  const porMail = ['ingreso-mail', mail, TOPE_MAIL];
  const porMailIp = ip ? ['ingreso-mail-ip', mail + '|' + ip, TOPE_MAIL_IP] : null;
  /* El orden importa: el que ya está frenado en su mail+IP no sigue
     gastando el cupo global del mail. */
  const lista = ip ? [porMailIp, ['ingreso-ip', ip, TOPE_IP], porMail] : [porMail];
  try {
    for (const [tipo, sujeto, tope] of lista) {
      const r = await intentos.reservar(tipo, sujeto, tope, deps);
      if (!r.ok) return { compartido: true, esperaSeg: r.esperaSeg };
    }
  } catch (e) {
    return { compartido: false, liberar: async () => {} };
  }
  return {
    compartido: true,
    /* Al acertar se devuelven los dos del mail; el de IP no, porque
       acertar una cuenta propia no habilita a seguir probando ajenas. */
    liberar: async () => {
      try {
        if (porMailIp) await intentos.liberar(porMailIp[0], porMailIp[1], deps);
        await intentos.liberar(porMail[0], porMail[1], deps);
      } catch (e) { /* el contador vence solo */ }
    },
  };
}

function bloqueadoPorIntentos(esperaSeg) {
  return error(429, 'BLOQUEADO', 'Demasiados intentos. Probá de nuevo en '
    + Math.ceil(esperaSeg / 60) + ' minutos.');
}

/**
 * POST /api/v1/login · mail + clave → token firmado.
 *
 * EL ROL NO SALE DE ACÁ. El token se firma sin rol, y `verificarToken` lo
 * re-deriva contra `ADMINS` en cada petición, como siempre. Así que este
 * endpoint no otorga privilegios: solo confirma que quien pide el token es
 * el dueño de un mail que la lista del código YA reconoce.
 */
async function manejarLogin(peticion, deps) {
  const cuerpo = (peticion && peticion.body) || {};
  const email = String(cuerpo.email || '');
  const clave = String(cuerpo.clave || '');

  if (!email || !clave) {
    return error(400, 'FALTAN_DATOS', 'Hacen falta el mail y la clave.');
  }

  /* SI EL PADRÓN NO SE PUEDE LEER, NO SE OPINA SOBRE LA CLAVE. Contestar
     «incorrecta» sería inventar un veredicto sobre algo que no se pudo
     mirar, y además manda a la rama de fallo, que ESCRIBE — y escribir un
     padrón vacío borraba las claves de los tres. */
  let padron;
  try { padron = await admins.cargar(deps); }
  catch (e) {
    return error(503, e.codigo || 'KV',
      'No se puede verificar la clave ahora mismo. Probá de nuevo en un minuto.');
  }
  const ingreso = await reservarIngreso(peticion, email, deps);
  if (ingreso.esperaSeg) return bloqueadoPorIntentos(ingreso.esperaSeg);

  const v = await admins.verificar(padron, email, clave);

  /* SI NO ES ADMINISTRADOR, SE PRUEBA COMO CLIENTE.

     Los dos padrones están separados a propósito (ver `clientes.js`): la
     lista de admins vive en el código y la de clientes en KV, porque una
     es una propiedad de seguridad y la otra es dato que el Panel Master
     edita todos los días.

     El orden importa poco pero no es arbitrario: un mail de `ADMINS` no
     puede estar en el padrón de clientes —el alta lo rechaza— así que no
     hay ambigüedad posible. Se prueba admin primero porque son tres y
     está en memoria.

     Y LOS DOS CAMINOS TARDAN LO MISMO: el que falla como admin igual
     derivó su hash contra el señuelo, y después deriva otro contra el
     padrón de clientes. Sin eso, la diferencia de tiempo diría de qué
     lado está cada mail. */
  let comoCliente = null;
  if (!v.ok && v.motivo !== 'BLOQUEADO') {
    let padronC;
    try { padronC = await clientes.cargar(deps); }
    catch (e) {
      return error(503, e.codigo || 'KV',
        'No se puede verificar la clave ahora mismo. Probá de nuevo en un minuto.');
    }
    const c = await clientes.verificar(padronC, email, clave);
    if (c.ok) {
      comoCliente = c;
      const releido = await releerIngreso(clientes, padronC, email, deps);
      if (!releido.vale) return error(401, 'CREDENCIALES', 'Mail o clave incorrectos.');
      await ingreso.liberar();
      if (releido.fresco) {
        try { await clientes.guardar(clientes.anotarExito(releido.fresco, email), deps); }
        catch (e) { /* que no se pueda anotar el ingreso no impide entrar */ }
      }
      return await tokenDeCliente(c, deps);
    }
    if (c.motivo === 'BLOQUEADO') {
      return error(429, 'BLOQUEADO', 'Demasiados intentos. Probá de nuevo en '
        + Math.ceil(c.esperaMs / 60000) + ' minutos.');
    }
    /* TIENE INVITACIÓN Y TODAVÍA NO FIJÓ SU CLAVE. Se distingue porque el
       mensaje genérico lo manda a pensar que le dieron mal el acceso,
       cuando lo que falta es un paso que él tiene que dar. No filtra el
       padrón: para llegar acá hay que traer el código, que es un secreto
       de 256 bits. */
    if (c.motivo === 'FALTA_CLAVE') {
      return error(409, 'FALTA_CLAVE',
        'Todavía no elegiste tu clave. Entrá con el código de invitación que te pasamos.');
    }
    /* Con el contador compartido, un fallo NO escribe el padrón. */
    if (!ingreso.compartido) {
      try { await clientes.guardar(clientes.anotarFallo(padronC, email), deps); }
      catch (e) { /* sin KV no hay contador, pero el login igual falló */ }
    }
  }

  if (!v.ok) {
    if (v.motivo === 'BLOQUEADO') {
      /* El bloqueo SÍ se distingue, y es el único caso: el dueño legítimo
         necesita saber por qué no entra con la clave correcta. */
      return error(429, 'BLOQUEADO', 'Demasiados intentos. Probá de nuevo en '
        + Math.ceil(v.esperaMs / 60000) + ' minutos.');
    }
    /* El fallo se anota ANTES de contestar. Si se anotara después, dos
       intentos en paralelo se pisarían y el contador nunca llegaría al
       tope. */
    if (!ingreso.compartido) {
      try { await admins.guardar(admins.anotarFallo(padron, email), deps); }
      catch (e) { /* sin KV no hay contador, pero el login igual falló */ }
    }
    /* MISMO MENSAJE PARA TODO: mail que no existe, clave incorrecta o
       admin que todavía no fijó su clave. Distinguirlos diría cuáles de
       los mails son administradores. */
    return error(401, 'CREDENCIALES', 'Mail o clave incorrectos.');
  }

  const releido = await releerIngreso(admins, padron, email, deps);
  if (!releido.vale) return error(401, 'CREDENCIALES', 'Mail o clave incorrectos.');
  await ingreso.liberar();
  if (releido.fresco) {
    try { await admins.guardar(admins.anotarExito(releido.fresco, email), deps); }
    catch (e) { /* que no se pueda anotar el ingreso no impide entrar */ }
  }

  const token = AUTHS.firmarToken({ email: v.email, plan: 'ORO' },
    { expiraEn: SESION_ADMIN });
  const datos = AUTHS.verificarToken(token);

  return {
    status: 200,
    body: {
      ok: true,
      token: token,
      /* Se devuelve el rol RE-DERIVADO, no el que pidió nadie: si el mail
         dejó de estar en la lista, el token sale como cliente y la
         pantalla lo va a mostrar así. */
      rol: datos.rol,
      email: v.email,
      expiraEn: datos.expiraEn,
    },
  };
}

/* =====================================================================
   LOS MAILS DE CADA CLUB · gestión desde el Panel Master

   SOLO ADMIN, y re-derivado contra la lista del servidor: el `rol` del
   token no se cree por venir firmado.

   NUNCA SALE UN HASH NI UN CÓDIGO GUARDADO. El código de invitación se
   devuelve UNA vez, en la respuesta del alta, y después no hay forma de
   recuperarlo — si se pudiera leer, KV pasaría a ser suficiente para
   entrar como cualquier cliente. Es el mismo criterio que los admins.
   ===================================================================== */

/** GET /api/v1/clientes?club=… · quiénes pueden entrar, y cuánto cupo queda. */
async function manejarClientes(peticion, deps) {
  const ctx = contexto(peticion);
  if (ctx.error) return ctx.error;
  if (ctx.rol !== AUTH.ROLES.ADMIN) {
    return error(403, 'SOLO_ADMIN', 'Los accesos de un club los administra un administrador.');
  }

  let padron;
  try { padron = await clientes.cargar(deps); }
  catch (e) { return error(503, e.codigo || 'KV', 'No se pudo leer el padrón de clientes.'); }

  const cat = await catalogo.cargar(deps);
  /* EL CATÁLOGO ES UN MAPA POR ID, no una lista: `publico()` es la que lo
     aplana, y es la misma vista que ya consume el Panel Master. Se pide
     con `admin: true` porque acá hace falta el PLAN — es lo que decide el
     cupo — y este handler ya tiene su gate de rol arriba. */
  const todos = catalogo.publico(cat.catalogo, { admin: true });
  const pedido = String((peticion && peticion.query && peticion.query.club) || '').trim().toLowerCase();
  const clubes = todos.filter(c => !pedido || c.id === pedido);

  return {
    status: 200,
    body: {
      ok: true,
      clubes: clubes.map(c => ({
        /* EL CUPO ES DEL CLUB y se mide contra lo mejor que tiene
           contratado y activo (punto 60): los accesos son los mismos para
           todas sus categorías. */
        id: c.id, nombre: c.nombre, plan: AUTH.normalizarPlan(AUTH.planDelClub(cat.catalogo[c.id])),
        cupo: clientes.cupo(padron, c.id, AUTH.planDelClub(cat.catalogo[c.id])),
        mails: clientes.delClub(padron, c.id),
      })),
    },
  };
}

/**
 * POST /api/v1/clientes · alta, baja y reinvitación.
 *
 * La mutación es QUIRÚRGICA, igual que la del catálogo: entra una
 * intención («dar de alta este mail en este club») y el servidor la
 * aplica sobre lo que hay. Aceptar el padrón entero desde el navegador
 * convertiría cualquier bug del frontend en una pérdida de accesos.
 */
async function manejarClientesEscribir(peticion, deps) {
  const ctx = contexto(peticion);
  if (ctx.error) return ctx.error;
  if (ctx.rol !== AUTH.ROLES.ADMIN) {
    return error(403, 'SOLO_ADMIN', 'Los accesos de un club los administra un administrador.');
  }

  const cuerpo = (peticion && peticion.body) || {};
  const accion = String(cuerpo.accion || '').trim().toLowerCase();
  const email = String(cuerpo.email || '');
  const clubId = String(cuerpo.club || '').trim().toLowerCase();

  const kvm = deps && deps.kv ? deps.kv : require('../lib/kv.js');
  if (!kvm.configurado()) {
    /* Sin KV no se puede guardar, y decir que sí dejaría al admin
       creyendo que dio de alta a alguien. Mismo criterio que el catálogo. */
    return error(503, 'SIN_KV', 'El servidor no puede guardar los accesos ahora mismo.');
  }

  let padron;
  try { padron = await clientes.cargar(deps); }
  catch (e) { return error(503, e.codigo || 'KV', 'No se pudo leer el padrón de clientes.'); }

  let r = null, extra = {};

  if (accion === 'alta') {
    /* EL PLAN SALE DEL CATÁLOGO, no del cuerpo del pedido: si lo mandara
       el navegador, el cupo lo decidiría quien lo quiere saltear. */
    const cat = await catalogo.cargar(deps);
    const club = (cat.catalogo || {})[clubId];
    if (!club) return error(404, 'CLUB', 'Ese club no está en el catálogo.');
    /* Un TORNEO no tiene accesos (punto 67): el que quiera verlo entra por
       el club que se enganchó a una de sus zonas. */
    if (club.tipo === 'torneo') {
      return error(400, 'TORNEO', 'Es un torneo, no un cliente: los accesos se dan en el club enganchado a una zona.');
    }
    r = clientes.alta(padron, email, clubId, {
      plan: AUTH.planDelClub(club),
      equipoAsignado: cuerpo.equipoAsignado ? String(cuerpo.equipoAsignado) : null,
      dias: cuerpo.dias,
      nombre: cuerpo.nombre,
    });
    if (r.ok) extra = { codigo: r.codigo, venceEn: r.venceEn, cupo: r.cupo };
  } else if (accion === 'baja') {
    r = clientes.baja(padron, email);
  } else if (accion === 'reinvitar') {
    r = clientes.reinvitar(padron, email, cuerpo.dias, cuerpo.nombre);
    if (r.ok) extra = { codigo: r.codigo, venceEn: r.venceEn };
  } else {
    return error(400, 'ACCION', 'Acción desconocida: ' + (accion || '(vacía)') + '.');
  }

  if (!r.ok) return error(400, 'CLIENTES', r.motivo);

  /* LA BAJA PRIMERO CIERRA LAS SESIONES y después se guarda. Si no se
     puede revocar no se guarda nada: un «dado de baja» con el token vivo
     le haría creer al admin que cortó el acceso. */
  if (accion === 'baja') {
    try { await revocados.revocar(email, deps, { baja: true }); }
    catch (e) {
      return error(502, e.codigo || 'KV',
        'No se pudieron cerrar las sesiones de ese mail, así que no se dio de baja. Probá de nuevo.');
    }
  }

  try { await clientes.guardar(r.padron, deps); }
  catch (e) { return error(502, e.codigo || 'KV', 'No se pudieron guardar los accesos.'); }

  /* Otra vez DESPUÉS de guardar: un login que ya había leído el padrón pudo
     emitir un token entre la primera revocación y el guardado. */
  if (accion === 'baja') {
    try { await revocados.revocar(email, deps, { baja: true }); }
    catch (e) { console.error('[sgadd] no se pudo repetir la revocación de la baja:', e && e.codigo); }
  }
  /* Reinvitar es el admin destrabando a esa persona: se le limpia el tope
     global del mail, que un tercero pudo haber llenado. */
  if (accion === 'reinvitar') {
    try { await intentos.liberar('ingreso-mail', AUTH.normalizarEmail(email), deps); }
    catch (e) { /* vence solo en una hora */ }
  }

  /* Se devuelve el estado NUEVO del club, para que la pantalla no tenga
     que volver a pedirlo y no pueda quedar mostrando el anterior — el
     mismo motivo por el que el POST del catálogo devuelve el catálogo. */
  const cat2 = await catalogo.cargar(deps);
  const id2 = clubId || r.club || '';
  const club2 = (cat2.catalogo || {})[id2];
  return {
    status: 200,
    body: Object.assign({
      ok: true,
      club: id2 || null,
      mails: club2 ? clientes.delClub(r.padron, id2) : [],
      cupoActual: club2 ? clientes.cupo(r.padron, id2, AUTH.planDelClub(club2)) : null,
    }, extra),
  };
}

/**
 * El token de un CLIENTE que acaba de autenticarse.
 *
 * EL PLAN Y EL EQUIPO SALEN DEL CATÁLOGO, no del padrón ni de lo que pida
 * nadie: el plan es la condición comercial vigente y el equipo propio es
 * del club. Guardarlos en el registro del mail los congelaría el día del
 * alta, y un upgrade de plan no le llegaría a quien ya estaba dado de
 * alta — que es justo el caso que más importa que ande.
 *
 * Un club que no está en el catálogo NO recibe token: el mail quedó
 * apuntando a un club que se dio de baja, y darle una sesión que después
 * no puede cargar nada es peor que decírselo acá.
 */
async function tokenDeCliente(c, deps) {
  let cat;
  try { cat = await catalogo.cargar(deps); }
  catch (e) { cat = null; }
  const club = cat && (cat.catalogo || {})[c.club];
  if (!club) {
    return error(403, 'CLUB_INEXISTENTE',
      'Tu acceso apunta a un club que ya no está disponible. Escribinos.');
  }

  /* EL GUARD DE SUSCRIPCIÓN TAMBIÉN ACÁ, y no solo al pedir datos: dejarlo
     entrar para que después cada pantalla le diga que no, es peor que
     decírselo en la puerta. */
  const veto = guardSuscripcion(club, { rol: AUTH.ROLES.CLIENTE });
  if (veto) return veto;
  /* Y SI NINGUNA DE SUS CATEGORÍAS TIENE ACCESO, tampoco: el club puede
     estar activo con todas sus categorías pausadas una por una, y entraría
     a un panel en el que cada selector le dice que no. */
  const slugs = Object.keys(club.categorias || {});
  if (slugs.length && !slugs.some(s => AUTH.suscripcionDeCategoria(club, s).acceso)) {
    return error(403, 'SUSCRIPCION_CATEGORIAS',
      'Ninguna de las categorías de tu club tiene el servicio activo. Hablá con el administrador.');
  }

  const token = AUTHS.firmarToken({
    email: c.email,
    club: c.club,
    equipoAsignado: c.equipoAsignado || club.equipoPropio || null,
    /* El plan que se FIRMA es el del club como titular —el más alto que
       tiene activo—. No decide nada por categoría: eso lo hace el catálogo
       en cada pedido (`planEfectivo`). */
    plan: AUTH.normalizarPlan(AUTH.planDelClub(club)),
  }, { expiraEn: SESION_CLIENTE });
  const datos = AUTHS.verificarToken(token);

  return {
    status: 200,
    body: {
      ok: true,
      token: token,
      rol: datos.rol,
      email: c.email,
      /* EL CLUB VIAJA EN LA RESPUESTA para que la pantalla sepa a dónde
         mandarlo sin tener que abrir el token. */
      club: c.club,
      plan: AUTH.normalizarPlan(AUTH.planDelClub(club)),
      expiraEn: datos.expiraEn,
    },
  };
}

/**
 * POST /api/v1/clave · fijar la primera clave, o cambiar la que hay.
 *
 * Con `codigo` es un alta (primera vez); con `claveActual` es un cambio.
 * NUNCA se inventa una clave provisoria: el administrador elige la suya y
 * el código de invitación muere al usarse. Así la clave no existe en texto
 * plano en ningún momento — ni en el código, ni en un chat, ni en la
 * cabeza de quien la generó.
 */
async function manejarClave(peticion, deps) {
  const cuerpo = (peticion && peticion.body) || {};
  const email = String(cuerpo.email || '');
  const nueva = String(cuerpo.claveNueva || '');

  if (!email || !nueva) return error(400, 'FALTAN_DATOS', 'Hacen falta el mail y la clave nueva.');

  /* Igual que en el login: sin padrón legible no se puede saber si hay
     invitación pendiente, y decir que no la hay mandaría a pedir otra por
     un problema que no es ese. */
  let padron;
  try { padron = await admins.cargar(deps); }
  catch (e) {
    return error(503, e.codigo || 'KV',
      'No se puede guardar la clave ahora mismo. Probá de nuevo en un minuto.');
  }
  /* SI NO ES ADMINISTRADOR, SE INTENTA COMO CLIENTE. El flujo es el mismo
     —código de invitación de un solo uso, o clave actual— y por eso vale
     la pena que la pantalla sea una sola: el cliente no tiene por qué
     saber en qué padrón está. */
  const esAdm = AUTH.esAdmin(email);
  const mod = esAdm ? admins : clientes;

  let padronC = padron;
  if (!esAdm) {
    try { padronC = await clientes.cargar(deps); }
    catch (e) {
      return error(503, e.codigo || 'KV',
        'No se puede guardar la clave ahora mismo. Probá de nuevo en un minuto.');
    }
  }

  /* Mismo contador que el login: probar `claveActual` acá era un oráculo
     de la clave sin ningún límite. Con `codigo`, solo el tope por IP. */
  const ingreso = cuerpo.codigo
    ? await reservarCodigo(peticion, email, deps)
    : await reservarIngreso(peticion, email, deps);
  if (ingreso.esperaSeg) return bloqueadoPorIntentos(ingreso.esperaSeg);

  const r = cuerpo.codigo
    ? await mod.fijarClave(padronC, email, String(cuerpo.codigo), nueva)
    : await mod.cambiarClave(padronC, email, String(cuerpo.claveActual || ''), nueva);

  if (!r.ok) {
    /* Sin contador compartido, el fallo de `claveActual` se anota en el
       padrón, como en el login. */
    if (!ingreso.compartido && r.motivo === 'La clave actual no es correcta.'
        && !mod.bloqueado(mod.registro(padronC, email))) {
      const anotado = mod.anotarFallo(padronC, email);
      if (anotado !== padronC) {
        try { await mod.guardar(anotado, deps); }
        catch (e) { /* sin KV no hay contador, pero el cambio igual falló */ }
      }
    }
    return error(400, 'CLAVE', r.motivo);
  }

  const kvm = deps && deps.kv ? deps.kv : require('../lib/kv.js');
  if (!kvm.configurado()) {
    /* Sin KV no se puede guardar, y decir que sí dejaría al admin
       creyendo que ya tiene clave. Es el mismo criterio del catálogo. */
    return error(503, 'SIN_KV', 'El servidor no puede guardar la clave ahora mismo.');
  }
  let fresco;
  try { fresco = await mod.cargar(deps); }
  catch (e) {
    return error(503, e.codigo || 'KV',
      'No se puede guardar la clave ahora mismo. Probá de nuevo en un minuto.');
  }
  const final = aplicarClave(mod, fresco, padronC, r.padron, email, !!cuerpo.codigo);
  if (final.motivo) return error(400, 'CLAVE', final.motivo);
  try { await mod.guardar(final.padron, deps); }
  catch (e) { return error(502, e.codigo || 'KV', 'No se pudo guardar la clave.'); }
  await ingreso.liberar();

  /* La clave nueva cierra las sesiones abiertas con la anterior. Si falla,
     la clave YA quedó guardada: se avisa en el log y no se le miente al
     usuario con un error. */
  try { await revocados.revocar(email, deps); }
  catch (e) { console.error('[sgadd] no se pudieron revocar las sesiones:', e && e.codigo); }

  return { status: 200, body: { ok: true, mensaje: 'Clave guardada. Ya podés ingresar.' } };
}

module.exports = { manejarCatalogo, manejarCatalogoEscribir, manejarEquipos,
  manejarClientes, manejarClientesEscribir,
  manejarScouting, manejarLogin, manejarClave, guardSuscripcion, planEfectivo, ERRORES };
