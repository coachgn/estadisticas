/* =====================================================================
   El envoltorio Express

   Treinta líneas sobre los handlers de `api/handlers.js`, que son los que
   tienen la lógica. `api/index.js` hace lo mismo para Vercel.
   ===================================================================== */
'use strict';

const express = require('express');
const cors = require('cors');
const { entorno } = require('./lib/config.js');
const h = require('./rutas/handlers.js');

const { limitador } = require('./lib/limitador.js');
const intentos = require('./lib/intentos.js');
const revocados = require('./lib/revocados.js');

/* El dominio propio del panel (motorstats.ar, vía GitHub Pages). Va fijo en
   el código y no solo en ORIGENES_PERMITIDOS (variable de Vercel, que no se
   puede leer desde acá): así el cambio de dominio no depende de editarla. */
const ORIGENES_PROPIOS = ['https://motorstats.ar', 'https://www.motorstats.ar'];

function crearApp(opciones) {
  const o = opciones || {};
  const env = o.entorno || entorno();
  const app = express();

  /* Necesario para que `req.ip` sea la IP real detrás de Vercel o de
     cualquier proxy. Va con `1` y no con `true`: `true` confía en toda la
     cadena de `X-Forwarded-For`, que el cliente puede falsear para
     esquivar el rate limit. */
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  /* La API solo devuelve JSON: nada tiene que interpretarla como página,
     embeberla en un frame ni mandar su URL como `Referer`. Va primero para
     que también salga en los errores. */
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  /* CORS con LISTA DE PERMITIDOS, nunca `*`.

     El frontend (GitHub Pages) y el backend (Vercel) viven en dominios
     distintos, así que CORS hace falta sí o sí. Pero con `*` cualquier
     página podría hacer que el navegador de un cliente pida sus datos.

     `credentials: false` a propósito: el token va en el header
     `Authorization`, no en una cookie, así que no hace falta — y sin
     credenciales el navegador ni siquiera permite `*` combinado con
     cookies, que es la trampa clásica. */
  app.use(cors({
    origin: function (origen, cb) {
      /* Sin `Origin` son peticiones que no vienen de un navegador (curl,
         el propio servidor, un health check): se dejan pasar porque CORS
         no las protege de nada. Lo que protege el token es otra capa. */
      if (!origen) return cb(null, true);
      if (env.origenes.indexOf(origen) !== -1 || ORIGENES_PROPIOS.indexOf(origen) !== -1) return cb(null, true);
      return cb(new Error('Origen no permitido: ' + origen));
    },
    /* POST entra por el alta del Panel Master. Sin él, el preflight del
       navegador falla ANTES de la petición y el error que se ve no habla
       de CORS: habla de red. */
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    credentials: false,
    maxAge: 600,
  }));

  app.use(limitador(env.rateMax, env.rateVentanaMs));

  /* El cuerpo JSON, SOLO para el alta. El tope es chico a propósito: por
     acá entra un objeto de cinco campos, y aceptar megabytes sería regalar
     una forma de ocupar memoria a cualquiera que tenga un token. */
  /* Una sola excepción: cerrar un ciclo trae el informe armado (la foto de las 6
     secciones, ~400 KB de HTML). La ruta es solo de ADMIN y valida el tamaño. */
  const jsonChico = express.json({ limit: '16kb' }), jsonInforme = express.json({ limit: '4mb' });
  /* La respuesta de una encuesta (punto 189) puede llevar hasta 20 abiertas de
     1000 caracteres: 16 KB no alcanzan. Es una ruta pública, así que el tope
     sigue siendo chico. */
  const jsonEncuesta = express.json({ limit: '48kb' });
  const RUTA_CERRAR = /^\/api\/v1\/ciclos\/[^/]+\/[^/]+\/cerrar$/;
  /* El token se verifica ANTES de leer los 4 MB: sin un admin, el cuerpo ni
     se parsea y el 401/403 lo contesta la ruta. */
  const AUTHS = require('./lib/auth.js');
  const AUTH = require('./lib/compartido/sgadd-auth.js');
  const esAdmin = (req) => {
    try {
      const v = AUTHS.verificarToken(AUTHS.tokenDeLaPeticion(req));
      return !!(v && v.ok && v.rol === AUTH.ROLES.ADMIN);
    } catch (e) { return false; }
  };
  app.use((req, res, next) => {
    if (RUTA_CERRAR.test(req.path)) return esAdmin(req) ? jsonInforme(req, res, next) : next();
    return (req.path === '/api/v1/encuesta/responder' ? jsonEncuesta : jsonChico)(req, res, next);
  });
  /* La medición llega por sendBeacon como text/plain (punto 180). */
  app.use('/api/v1/medicion', express.text({ type: 'text/plain', limit: '4kb' }));

  /* EL GUARD DE LOS PASES DE CORTESÍA, antes de TODAS las rutas: un token
     de cortesía solo llega a las de la lista blanca, y con su pase vigente
     en KV. Ver rutas/cortesias.js. */
  const cortesias = require('./rutas/cortesias.js');
  /* Antes, las sesiones revocadas (baja o cambio de clave). */
  app.use(revocados.guard(o.deps));
  app.use(cortesias.guard(o.deps));

  /* Topes por IP de las rutas sin token, contados en KV (el limitador de
     arriba es por instancia). La encuesta va holgada: un club entero
     contesta desde el mismo wifi. La medición NO pasa por acá, para no
     gastar comandos de Upstash por cada visita. */
  const topeSolicitar = intentos.limitePorIp('pase-solicitar', { max: 10, ventanaSeg: 3600 }, o.deps);
  const topePase = intentos.limitePorIp('pase', { max: 30, ventanaSeg: 900 }, o.deps);
  const topeEncuesta = intentos.limitePorIp('encuesta', { max: 120, ventanaSeg: 900 }, o.deps);

  const responder = (fn) => async (req, res) => {
    try {
      const r = await fn(req, o.deps);
      res.status(r.status).json(r.body);
    } catch (e) {
      /* El stack se loguea, no se responde: un stack en el cuerpo expone
         rutas del servidor y versiones de dependencias. */
      console.error('[sgadd]', e && e.stack ? e.stack : e);
      res.status(500).json({ ok: false, codigo: 'INTERNO', mensaje: 'Error del servidor.' });
    }
  };

  app.get('/api/v1/salud', (req, res) => res.json({ ok: true, servicio: 'sgadd-api' }));
  app.get('/api/v1/catalogo', responder(h.manejarCatalogo));
  app.get('/api/v1/equipos/:clubId', responder(h.manejarEquipos));
  app.get('/api/v1/scouting/:clubId', responder(h.manejarScouting));
  /* La vara de jugadores de un período (punto 139, fase 3): números agregados, sin filas. */
  app.get('/api/v1/vara-jugadores/:clubId', responder(require('./rutas/vara.js').manejarVara));
  /* La ÚNICA ruta que escribe. Va separada del GET y no como un verbo
     dentro del mismo handler para que se vea de un vistazo cuál es la que
     puede romper a todos los clubes. */
  app.post('/api/v1/catalogo', responder(h.manejarCatalogoEscribir));
  /* Lee un libro y devuelve sus equipos, para el alta. NO escribe nada:
     va en su propio archivo justamente para que no se confunda con la de
     arriba. POST porque puede llevar el id de un libro nuevo, y un id en
     la query termina en los logs de acceso. */
  app.post('/api/v1/catalogo/equipos', responder(require('./rutas/libro.js').manejarEquiposDelLibro));

  /* Los estados de jugador del cuerpo técnico. En su propio archivo y en
     su propia clave de KV: lo que carga un usuario no comparte camino con
     el catálogo, así que ninguna escritura del catálogo lo puede pisar. */
  const estados = require('./rutas/estados.js');
  app.get('/api/v1/estados/:clubId/:categoria', responder(estados.manejarEstados));
  app.post('/api/v1/estados/:clubId/:categoria', responder(estados.manejarEstadosEscribir));
  /* El tablero del Resumen de cada persona, para que la siga entre
     dispositivos. Fuera de la lista blanca de cortesía, a propósito. */
  const tablero = require('./rutas/tablero.js');
  app.get('/api/v1/tablero/:clubId', responder(tablero.manejarTablero));
  app.post('/api/v1/tablero/:clubId', responder(tablero.manejarTableroEscribir));
  /* Los ciclos de 4 partidos sellados (Ciclos, fase 4). */
  const ciclos = require('./rutas/ciclos.js');
  app.get('/api/v1/ciclos/:clubId/:categoria', responder(ciclos.manejarCiclos));
  app.post('/api/v1/ciclos/:clubId/:categoria/sellar', responder(ciclos.manejarSellar));
  app.get('/api/v1/ciclos/:clubId/:categoria/paquete', responder(ciclos.manejarPaquete));
  app.get('/api/v1/ciclos/:clubId/:categoria/gestion', responder(ciclos.manejarGestion));
  app.post('/api/v1/ciclos/:clubId/:categoria/gestion', responder(ciclos.manejarGestionGuardar));
  app.post('/api/v1/ciclos/:clubId/:categoria/publicar', responder(ciclos.manejarPublicar));
  app.post('/api/v1/ciclos/:clubId/:categoria/cerrar', responder(ciclos.manejarCerrar));
  app.get('/api/v1/ciclos/:clubId/:categoria/publicados', responder(ciclos.manejarPublicados));
  app.get('/api/v1/ciclos/:clubId/:categoria/foto', responder(ciclos.manejarFoto));

  /* La analítica de play-by-play, capa de LABORATORIO (punto 62). Solo
     lee: la carga es del CLI (`server/bin/pbp.js`). */
  app.get('/api/v1/pbp/:clubId/:categoria', responder(require('./rutas/pbp.js').manejarPbp));

  /* El fixture en vivo de una fuente externa (punto 70). Solo LEE de la
     fuente y cachea en KV: no toca el catalogo ni ninguna otra clave. */
  app.get('/api/v1/fixture/:torneo', responder(require('./rutas/fixture.js').manejarFixture));

  /* La LLAVE de un torneo (punto 76): posiciones de cada zona y resultados
     de la postemporada, sin estadísticas. Es lo que resuelve un cruce
     interzonal sin entregarle a un cliente el libro de otra zona. */
  app.get('/api/v1/torneos/:torneo/llave', responder(require('./rutas/llave.js').manejarLlave));
  app.get('/api/v1/torneos/:torneo/rival', responder(require('./rutas/llave.js').manejarRival));

  /* EL MERCADO DE FICHAJES (punto 87): el libro SIN recorte de un torneo,
     solo para el admin y los mails del padrón de fichajes. En su propio
     archivo y con su propia clave de KV: no toca el catálogo ni el padrón
     de clientes. `padron` tiene un segmento y `:torneo/:zona` dos, así
     que no colisionan. */
  const fichajes = require('./rutas/fichajes.js');
  app.get('/api/v1/fichajes', responder(fichajes.manejarFichajes));
  app.get('/api/v1/fichajes/padron', responder(fichajes.manejarPadron));
  app.post('/api/v1/fichajes/padron', responder(fichajes.manejarPadronEscribir));
  app.get('/api/v1/fichajes/:torneo/:zona', responder(fichajes.manejarZona));
  app.get('/api/v1/fichajes/:torneo/:zona/tiros', responder(fichajes.manejarTirosZona));
  app.post('/api/v1/fichajes/:torneo/fichas', responder(fichajes.manejarFichasEscribir));

  /* Las fichas de los clientes y los mails institucionales (bienvenida y
     recordatorios de vencimiento). Solo ADMIN, salvo el cron, que se
     autentica con CRON_SECRET. En su propio archivo: no toca el catálogo. */
  const mails = require('./rutas/mails.js');
  app.get('/api/v1/fichas', responder(mails.manejarFichas));
  app.post('/api/v1/fichas', responder(mails.manejarFichasEscribir));
  app.get('/api/cron/recordatorios-vencimiento', responder(mails.manejarCronVencimientos));

  /* Las alertas de partido (-4 dias, 09:00 AR) en el Google Calendar del
     usuario. Se autentica con CRON_SECRET, igual que el cron de arriba. */
  app.get('/api/cron/alertas-partidos', responder(require('./rutas/alertas-partidos.js').manejarCronAlertasPartidos));

  /* La doble alerta de carga de los torneos manuales (previa y control). */
  app.get('/api/cron/carga-manual', responder(require('./rutas/carga-manual.js').manejarCronCargaManual));
  app.get('/api/cron/agenda', responder(require('./rutas/agenda.js').manejarAgenda));

  /* Lo simulado contra lo que pasó (punto 171): el cron congela la predicción
     de cada partido programado con HSETNX y el admin la lee para la calibración. */
  const predicciones = require('./rutas/predicciones.js');
  app.get('/api/cron/predicciones', responder(predicciones.manejarCronPredicciones));
  app.get('/api/v1/predicciones/:torneo/:zona', responder(predicciones.manejarPredicciones));

  /* LAS DOS RUTAS SIN TOKEN. Son las únicas: todo lo demás exige uno.
     `login` lo emite y `clave` lo fija por primera vez, así que exigirlo
     sería pedir la llave para entrar a buscar la llave. Lo que las cuida
     es el limitador, el bloqueo por intentos y el codigo de invitación. */
  app.post('/api/v1/login', responder(h.manejarLogin));
  /* El pase de cortesía se canjea sin token, igual que el login: el link
     trae un código de un uso por contacto y lo cuida el limitador. */
  app.post('/api/v1/pase/consultar', topePase, responder(cortesias.manejarPaseConsultar));
  app.post('/api/v1/pase/canjear', topePase, responder(cortesias.manejarPaseCanjear));
  /* Fase 2: la solicitud de la landing (sin token, con el limitador y el
     tope de pendientes) y la telemetría de la muestra (solo con el token
     de un pase: el guard la deja pasar y le pone `req.cortesia`). */
  app.post('/api/v1/pase/solicitar', topeSolicitar, responder(cortesias.manejarPaseSolicitar));
  app.post('/api/v1/pase/actividad', responder(cortesias.manejarPaseActividad));
  /* La medición después del clic (punto 180): el POST es público y solo
     suma contadores sin datos personales; leerla es de ADMIN. */
  const medicion = require('./rutas/medicion.js');
  app.post('/api/v1/medicion', responder(medicion.manejarMedicion));
  app.get('/api/v1/medicion', responder(medicion.manejarMedicionLeer));
  app.get('/api/v1/cortesias', responder(cortesias.manejarCortesias));
  app.post('/api/v1/cortesias', responder(cortesias.manejarCortesiasEscribir));
  app.post('/api/v1/clave', responder(h.manejarClave));

  /* LAS ENCUESTAS A CLIENTES (punto 189). `ver` y `responder` son PÚBLICAS y
     SIN TOKEN, como el login: el código del link viaja en el cuerpo y no se
     canjea por ninguna sesión, así que un link filtrado no abre nada más.
     Las otras dos son de ADMIN (el rol se re-deriva adentro). Ninguna de las
     cuatro está en la lista blanca de un pase de cortesía. */
  const encuestas = require('./rutas/encuestas.js');
  app.post('/api/v1/encuesta/ver', topeEncuesta, responder(encuestas.manejarEncuestaVer));
  app.post('/api/v1/encuesta/responder', topeEncuesta, responder(encuestas.manejarEncuestaResponder));
  app.get('/api/v1/encuestas', responder(encuestas.manejarEncuestas));
  app.post('/api/v1/encuestas', responder(encuestas.manejarEncuestasEscribir));

  /* Los accesos de cada club. Las dos con gate de ADMIN adentro del
     handler, re-derivado contra la lista del servidor. */
  app.get('/api/v1/clientes', responder(h.manejarClientes));
  /* El alta y la reinvitación mandan la bienvenida con el código adentro
     (`mails.js`), envolviendo al handler de accesos sin tocarlo. */
  app.post('/api/v1/clientes', responder((p, d) =>
    require('./rutas/mails.js').manejarClientesConBienvenida(p, d, h.manejarClientesEscribir)));

  app.use((req, res) => res.status(404).json({ ok: false, codigo: 'SIN_RUTA' }));

  /* El error de CORS llega acá como excepción del middleware: sin este
     handler, Express devuelve su página HTML de error y el fetch del
     navegador falla con un mensaje que no explica nada. */
  app.use((err, req, res, _next) => {
    if (err && /Origen no permitido/.test(err.message)) {
      return res.status(403).json({ ok: false, codigo: 'ORIGEN', mensaje: err.message });
    }
    console.error('[sgadd]', err && err.stack ? err.stack : err);
    res.status(500).json({ ok: false, codigo: 'INTERNO' });
  });

  return app;
}

module.exports = { crearApp };
