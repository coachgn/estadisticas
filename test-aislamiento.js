/* =====================================================================
   Aislamiento entre clientes

   Lo que un token de un club NO puede sacar de otro, y lo que un cliente
   no puede sacar de su propia liga. Sin red y sin instalar nada: Google
   y KV son de mentira, igual que en test-backend.js.
   ===================================================================== */
'use strict';

const HOJA = (slug) => 'SHEET_DE_PRUEBA_' + slug;
process.env.JWT_SECRET = 'secreto-de-prueba-de-mas-de-32-caracteres-1234567890';
process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = 'test@test.iam.gserviceaccount.com';
process.env.GOOGLE_PRIVATE_KEY = require('crypto')
  .generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' });
const club = (nombre, equipo, slug, extra) => ({
  nombre: nombre, liga: 'la-plata', equipoPropio: equipo, plan: 'ORO',
  categorias: { primera: Object.assign({ label: 'Primera', sheetId: HOJA(slug), laboratorio: ['pbp'] }, extra || {}) },
});
process.env.SGADD_CATALOGO = JSON.stringify({
  deportivo: club('Deportivo', 'DEPORTIVO LA PLATA', 'DEPORTIVO'),
  reconquista: club('Reconquista', 'RECONQUISTA A', 'RECONQUISTA'),
  pausado: club('Universal', 'UNIVERSAL', 'PAUSADO', { estado: 'pausado' }),
});

const jwtLib = require('./server/lib/jwt.js');
const auth = require('./server/lib/auth.js');
const sheets = require('./server/lib/google-sheets.js');
const intentos = require('./server/lib/intentos.js');
const catalogo = require('./server/lib/catalogo.js');
const handlers = require('./server/rutas/handlers.js');
const PBP = require('./server/rutas/pbp.js');
const VARA = require('./server/rutas/vara.js');
const FICHAJES = require('./server/rutas/fichajes.js');
const CICLOS = require('./server/rutas/ciclos.js');

let ok = 0, fail = 0;
const check = (n, c, d) => { if (c) { ok++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + d : '')); } };
const titulo = (t) => console.log('\n' + t + '\n' + '─'.repeat(70));

const LIBRO = {
  'PROMEDIOS E': [['EQUIPO', 'PTS'], ['DEPORTIVO LA PLATA - MM', 75], ['A. MAYO - MM', 71], ['EQUIPO TIPO', 70]],
  'PROMEDIOS J': [['NOMBRES', 'EQUIPO'], ['BOTTE, IGNACIO', 'DEPORTIVO LA PLATA - MM']],
  'Base Datos J': [['PARTIDO', 'NOMBRES', 'EQUIPO', 'ID_ARCHIVO'],
    ['x', 'PROPIO', 'DEPORTIVO LA PLATA - MM', 'id1'],
    ['x', 'RIVAL', 'A. MAYO - MM', 'id2'],
    ['y', 'AJENO', 'UNIVERSITARIO - MM', 'id3']],
};

let lecturasPadron = 0;
let respuestaPadron = 200;
function googleFalso(url) {
  const u = String(url);
  const json = (status, cuerpo) => Promise.resolve({ ok: status === 200, status: status,
    json: () => Promise.resolve(cuerpo) });
  if (u.indexOf('oauth2.googleapis.com') !== -1) return json(200, { access_token: 't', expires_in: 3600 });
  if (u.indexOf('batchGet') === -1) {
    lecturasPadron++;
    return json(respuestaPadron, { values: [['NOMBRES']] });
  }
  const nombres = u.split('ranges=').slice(1).map(x => decodeURIComponent(x.split('&')[0]));
  return json(200, { valueRanges: nombres.map(h => ({ range: h, values: LIBRO[h] || [] })) });
}
const DEPS = { fetch: googleFalso };

const tok = (d) => auth.firmarToken(d, { expiraEn: '1h' });
const ADMIN = tok({ email: 'freytesgn@gmail.com' });
const DT = tok({ email: 'dt@deportivo.com', club: 'deportivo', equipoAsignado: 'DEPORTIVO LA PLATA', plan: 'ORO' });
const SIN_CLUB = tok({ email: 'dt@suelto.com', equipoAsignado: 'DEPORTIVO LA PLATA', plan: 'ORO' });
const DT_PAUSADO = tok({ email: 'dt@pausado.com', club: 'pausado', equipoAsignado: 'UNIVERSAL', plan: 'ORO' });
const pedido = (token, params, query) => ({
  headers: token ? { authorization: 'Bearer ' + token } : {}, params: params || {}, query: query || {},
});
const CRUCE = { local: 'DEPORTIVO LA PLATA', visitante: 'A. MAYO' };
const jugadores = (r) => ((r.body.hojas || {})['Base Datos J'] || []).slice(1).map(f => f[1]).join(',');

(async () => {
  titulo('OTRO CLUB');
  let r = await handlers.manejarEquipos(pedido(DT, { clubId: 'reconquista' }), DEPS);
  check('equipos de otro club: 403 OTRO_CLUB', r.status === 403 && r.body.codigo === 'OTRO_CLUB', r.status + ' ' + r.body.codigo);
  r = await handlers.manejarScouting(pedido(DT, { clubId: 'reconquista' }, CRUCE), DEPS);
  check('scouting de otro club: 403 OTRO_CLUB y sin hojas',
    r.status === 403 && r.body.codigo === 'OTRO_CLUB' && !r.body.hojas, r.status + ' ' + r.body.codigo);
  r = await handlers.manejarScouting(pedido(ADMIN, { clubId: 'reconquista' }), DEPS);
  check('el admin sigue entrando a cualquier club, sin cruce', r.status === 200, r.status);

  const TABLERO = require('./server/rutas/tablero.js');
  r = await TABLERO.manejarTablero(pedido(DT, { clubId: 'reconquista' }), DEPS);
  const r2 = await TABLERO.manejarTableroEscribir(Object.assign(pedido(DT, { clubId: 'reconquista' }), { body: { orden: null } }), DEPS);
  check('el tablero de otro club: 403 al leer y al guardar', r.status === 403 && r2.status === 403, r.status + ' ' + r2.status);
  r = await TABLERO.manejarTablero(pedido(SIN_CLUB, { clubId: 'deportivo' }), DEPS);
  check('el tablero con un token sin club: 401', r.status === 401, r.status);

  titulo('TOKEN SIN CLUB');
  const v = auth.verificarToken(SIN_CLUB);
  check('un token de cliente sin club no verifica', v.ok === false && v.motivo === 'PAYLOAD_INVALIDO');
  r = await handlers.manejarEquipos(pedido(SIN_CLUB, { clubId: 'reconquista' }), DEPS);
  check('y en equipos es 401', r.status === 401, r.status);
  check('el del admin sin club sí', auth.verificarToken(ADMIN).ok === true);
  let codigo = null;
  try { auth.generarLinkCliente({ base: 'https://x.com/', email: 'dt@suelto.com' }); } catch (e) { codigo = e.codigo; }
  check('no se genera un link de cliente sin club', codigo === 'SIN_CLUB', codigo);

  titulo('EL CRUCE DEL SCOUTING');
  r = await handlers.manejarScouting(pedido(DT, { clubId: 'deportivo' }), DEPS);
  check('sin cruce: 400 FALTA_CRUCE', r.status === 400 && r.body.codigo === 'FALTA_CRUCE', r.status);
  r = await handlers.manejarScouting(pedido(DT, { clubId: 'deportivo' }, { local: 'DEPORTIVO LA PLATA' }), DEPS);
  check('con un solo lado, también', r.status === 400, r.status);
  r = await handlers.manejarScouting(pedido(DT, { clubId: 'deportivo' }, CRUCE), DEPS);
  check('Base Datos J solo con los dos del cruce', r.status === 200 && jugadores(r) === 'PROPIO,RIVAL', jugadores(r));
  check('y sin ID_ARCHIVO', r.body.hojas['Base Datos J'][0].indexOf('ID_ARCHIVO') === -1);
  check('la tabla de la liga sigue entera', r.body.hojas['PROMEDIOS E'].length === 4);
  r = await handlers.manejarScouting(pedido(ADMIN, { clubId: 'deportivo' }, CRUCE), DEPS);
  check('el admin la recibe completa', jugadores(r) === 'PROPIO,RIVAL,AJENO', jugadores(r));

  titulo('PLAY-BY-PLAY SIN CICLOS');
  const paq = { equipo: 'DEPORTIVO LA PLATA', ciclos: { partidos: [1] }, liga: { ciclos: { x: 1 }, zonas: [] } };
  const kvPbp = { configurado: () => true, leerCampos: async (k, c) => ({ [c[0]]: paq }) };
  const depsPbp = { kv: kvPbp };
  const rutaPbp = { clubId: 'deportivo', categoria: 'primera' };
  r = await PBP.manejarPbp(pedido(DT, rutaPbp, { equipo: 'DEPORTIVO LA PLATA' }), depsPbp);
  check('al cliente no le llegan ni ciclos ni liga.ciclos',
    r.status === 200 && !('ciclos' in r.body.paquete) && !('ciclos' in r.body.paquete.liga)
    && Array.isArray(r.body.paquete.liga.zonas), r.status);
  check('sin tocar lo leído de KV', !!paq.ciclos && !!paq.liga.ciclos);
  r = await PBP.manejarPbp(pedido(ADMIN, rutaPbp, { equipo: 'DEPORTIVO LA PLATA' }), depsPbp);
  check('al admin sí', r.status === 200 && !!r.body.paquete.ciclos && !!r.body.paquete.liga.ciclos);

  catalogo.limpiarCache();
  const conZona = JSON.parse(process.env.SGADD_CATALOGO);
  conZona.tt = { nombre: 'Torneo', liga: 'la-plata', tipo: 'torneo', categorias: { z: { label: 'Z', sheetId: HOJA('TT') } } };
  const sinZona = process.env.SGADD_CATALOGO;
  process.env.SGADD_CATALOGO = JSON.stringify(conZona);
  const depsT = { kv: { configurado: () => true,
    leerCampos: async (k, x) => ({ [x[0]]: k === FICHAJES.PADRON ? { torneos: ['tt'] } : paq }) } };
  const tiros = (t) => FICHAJES.manejarTirosZona(pedido(t, { torneo: 'tt', zona: 'z' }, { equipo: 'A. MAYO' }), depsT);
  r = await tiros(DT);
  check('/tiros de fichajes: al cliente, sin ciclos',
    r.status === 200 && !('ciclos' in r.body.paquete) && !('ciclos' in r.body.paquete.liga), r.status + ' ' + r.body.codigo);
  r = await tiros(ADMIN);
  check('y al admin, entero', r.status === 200 && !!r.body.paquete.ciclos, r.status);
  process.env.SGADD_CATALOGO = sinZona;
  catalogo.limpiarCache();

  titulo('CICLOS · SOLO EL EQUIPO PROPIO');
  const sellos = { 'DEPORTIVO LA PLATA|c1': { de: 'propio' }, 'A. MAYO|c1': { de: 'rival' } };
  const gestion = { 'DEPORTIVO LA PLATA|c1': { estado: 'publicado' }, 'A. MAYO|c1': { estado: 'publicado' } };
  const depsC = { kv: { configurado: () => true, leerHash: async (k) => (/gestion/.test(k) ? gestion : sellos) } };
  r = await CICLOS.manejarCiclos(pedido(DT, rutaPbp), depsC);
  check('sin equipo, el cliente recibe solo sus sellos',
    r.status === 200 && r.body.sellados.length === 1 && r.body.sellados[0].de === 'propio', r.status);
  r = await CICLOS.manejarCiclos(pedido(DT, rutaPbp, { equipo: 'A. MAYO' }), depsC);
  check('pidiendo otro equipo: 403 OTRO_EQUIPO', r.status === 403 && r.body.codigo === 'OTRO_EQUIPO', r.status);
  r = await CICLOS.manejarCiclos(pedido(ADMIN, rutaPbp), depsC);
  check('el admin ve todos', r.body.sellados.length === 2);

  titulo('FICHAJES · LA SUSCRIPCIÓN');
  catalogo.limpiarCache();
  const depsF = { kv: { configurado: () => true, leerCampos: async (k, c) => ({ [c[0]]: { torneos: [] } }) } };
  r = await FICHAJES.manejarFichajes(pedido(DT_PAUSADO), depsF);
  check('sin torneos sigue siendo NO_HABILITADO', r.status === 403 && r.body.codigo === 'NO_HABILITADO');
  const conTorneo = JSON.parse(process.env.SGADD_CATALOGO);
  conTorneo.tc = { nombre: 'Torneo', liga: 'la-plata', tipo: 'torneo', categorias: { z: { label: 'Z', sheetId: HOJA('Z') } } };
  process.env.SGADD_CATALOGO = JSON.stringify(conTorneo);
  catalogo.limpiarCache();
  const depsF2 = { kv: { configurado: () => true, leerCampos: async (k, c) => ({ [c[0]]: { torneos: ['tc'] } }) } };
  r = await FICHAJES.manejarFichajes(pedido(DT_PAUSADO), depsF2);
  check('un club pausado no entra aunque esté en el padrón', r.status === 403 && r.body.codigo === 'SUSCRIPCION', r.status + ' ' + r.body.codigo);
  r = await FICHAJES.manejarFichajes(pedido(DT), depsF2);
  check('un club activo sí', r.status === 200, r.status + ' ' + (r.body.codigo || ''));

  titulo('PADRON J · UNA LECTURA');
  sheets.limpiarCache();
  lecturasPadron = 0;
  const leer = () => sheets.obtenerDatosPlanilla('s1', "'PADRON J'", DEPS, { cache: true });
  await Promise.all([leer(), leer(), leer()]);
  await leer();
  check('tres pedidos en paralelo y uno después: una sola lectura', lecturasPadron === 1, lecturasPadron);
  sheets.limpiarCache();
  await leer();
  check('limpiarCache la vuelve a pedir', lecturasPadron === 2, lecturasPadron);
  await sheets.obtenerDatosPlanilla('s1', "'PADRON J'", DEPS);
  check('sin la opción, se lee siempre', lecturasPadron === 3);
  sheets.limpiarCache();
  lecturasPadron = 0;
  respuestaPadron = 400;
  let fallos = 0;
  for (let i = 0; i < 2; i++) { try { await leer(); } catch (e) { fallos++; } }
  check('la ausencia de la hoja también se cachea', fallos === 2 && lecturasPadron === 1, lecturasPadron);
  sheets.limpiarCache();
  respuestaPadron = 500;
  lecturasPadron = 0;
  const ahoraReal = Date.now;
  try { await leer(); } catch (e) { /* esperado */ }
  try { await leer(); } catch (e) { /* esperado */ }
  Date.now = () => ahoraReal() + 31000;
  try { await leer(); } catch (e) { /* esperado */ }
  Date.now = ahoraReal;
  check('otro fallo dura unos 30 s', lecturasPadron === 2, lecturasPadron);
  respuestaPadron = 200;

  sheets.limpiarCache();
  let pedidos = 0;
  const colgado = { topeLecturaMs: 30, fetch: (url) => (String(url).indexOf('oauth2') !== -1
    ? googleFalso(url) : (pedidos++, new Promise(() => {}))) };
  const leerColgado = () => sheets.obtenerDatosPlanilla('s2', "'PADRON J'", colgado, { cache: true })
    .then(() => 'ok', e => e.codigo);
  const dos = await Promise.all([leerColgado(), leerColgado()]);
  check('una lectura colgada vence, para todos los que la esperan',
    dos.join() === 'GOOGLE_TIMEOUT,GOOGLE_TIMEOUT' && pedidos === 1, dos.join() + ' ' + pedidos);
  Date.now = () => ahoraReal() + 31000;
  await leerColgado();
  Date.now = ahoraReal;
  check('y después se vuelve a pedir', pedidos === 2, pedidos);

  titulo('LA CACHÉ DE LA VARA');
  VARA._cache.clear();
  for (let i = 0; i < VARA.TOPE_CACHE + 5; i++) VARA.guardarEnCache('k' + i, { venceEn: 1000 }, 0);
  check('tiene tope', VARA._cache.size === VARA.TOPE_CACHE, VARA._cache.size);
  check('y sale la más vieja', !VARA._cache.has('k0') && VARA._cache.has('k' + (VARA.TOPE_CACHE + 4)));
  VARA.guardarEnCache('nueva', { venceEn: 5000 }, 2000);
  check('las vencidas se borran', VARA._cache.size === 1, VARA._cache.size);

  titulo('INTENTOS · IPv6 POR /64');
  const c = (s) => intentos.claveDe('t', s);
  check('dos direcciones del mismo /64 cuentan juntas',
    c('2001:db8:1:2:aaaa::1') === c('2001:0db8:0001:0002:ffff:ffff:ffff:ffff'));
  check('otro /64, aparte', c('2001:db8:1:2::1') !== c('2001:db8:1:3::1'));
  check('también en la clave mail|ip', c('a@b.com|2001:db8::1') === c('a@b.com|2001:db8::2')
    && c('a@b.com|2001:db8::1') !== c('c@b.com|2001:db8::1'));
  check('IPv4 como siempre', c('10.0.0.1') !== c('10.0.0.2') && intentos.redDe('10.0.0.1') === '10.0.0.1');
  check('y la IPv4 mapeada también', intentos.redDe('::ffff:10.0.0.1') === '::ffff:10.0.0.1');
  check('la mapeada en hexadecimal es la misma IPv4', c('::ffff:0102:0304') === c('::ffff:1.2.3.4')
    && c('0:0:0:0:0:ffff:0102:0304') === c('::ffff:1.2.3.4') && c('::ffff:0102:0304') !== c('::ffff:0102:0305'));

  console.log('\n' + ok + ' ok · ' + fail + ' fallan');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
