/* =====================================================================
   test-entradas.js · LO QUE ENTRA DE AFUERA

   Lo que escribe cualquiera (formulario público, link de cortesía, página
   de fixture ajena) no puede romper una pantalla, quedarse con un acceso,
   pisar datos ni golpear sin tope a KV o a la fuente.

     node test-entradas.js
   ===================================================================== */
'use strict';
require('./server/lib/env.js').cargar();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'prueba-prueba-prueba-prueba-prueba-prueba-1234';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');

let ok = 0, mal = 0;
function check(nombre, cond, detalle) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (detalle !== undefined ? '  → ' + JSON.stringify(detalle) : '')); }
}
function seccion(t) { console.log('\n' + t + '\n' + '─'.repeat(70)); }

/* El auditor lee estas variables al cargar: van ANTES de requerirlo. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'entradas-'));
process.env.ECOSISTEMA_MOTOR = path.join(TMP, 'motor');
process.env.ECOSISTEMA_INGESTA = path.join(TMP, 'ingesta');
process.env.ECOSISTEMA_LICENCIAS = 'licencias-de-prueba';

const kv = require('./server/lib/kv.js');
const sheets = require('./server/lib/google-sheets.js');
const catalogo = require('./server/lib/catalogo.js');
/* `obtenerDatosPlanilla` se desestructura al cargar el auditor. */
sheets.obtenerDatosPlanilla = async () => ({ valores: [['SPREADSHEET_ID', 'ESTADO', 'FECHA_VENCIMIENTO', 'CLIENTE']] });

const C = require('./server/lib/cortesias.js');
const R = require('./server/rutas/cortesias.js');
const M = require('./server/lib/medicion.js');
const F = require('./server/lib/fixture-fuentes.js');
const RF = require('./server/rutas/fixture.js');
const CM = require('./server/lib/carga-manual.js');
const AP = require('./server/lib/alertas-partidos.js');
const UIF = require('./js/sgadd-fixture.js');
const ECO = require('./server/bin/ecosistema.js');
const { kvMemoria } = require('./server/lib/kv-memoria.js');

/** El módulo del navegador, aislado. */
function panel() {
  const ctx = { console, setTimeout, URL, JSON, Promise, Date, Math, Number, String, encodeURIComponent };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'js', 'sgadd-cortesia.js'), 'utf8')
    + '\nthis.SGADD_CORTESIA = SGADD_CORTESIA;', ctx);
  return ctx.SGADD_CORTESIA;
}
const paseCon = (invitado, contactos) => ({ id: 'abcdefghij', torneo: 'lnb', zona: 'lnb-unica', equipo: 'QUIMSA',
  torneoNombre: 'Liga', zonaLabel: 'Única', plan: 'PLATA', estado: 'activo', estadoEfectivo: 'activo',
  vence: '2099-01-10T23:59:59.999-03:00', invitado: invitado, contactos: contactos, huella: C.huella('x'.repeat(32)) });

(async () => {
  seccion('1 · «constructor» no es una liga, una sección ni un estado');
  const P = panel();
  const clubes = [{ id: 'lnb', tipo: 'torneo', nombre: 'Liga', categorias: [{ slug: 'u', activo: true, equipos: [{ nombre: 'QUIMSA' }] }] }];
  let sug, error = null;
  try { sug = P.sugerirEquipo({ datos: { club: 'Quimsa', liga: 'constructor' } }, clubes); }
  catch (e) { error = e.message; }
  check('una solicitud con liga «constructor» no rompe la pantalla del admin', !error && sug && sug.equipo === 'QUIMSA', error);
  const act = C.sumarActividad(null, [{ tipo: 'vista', dato: 'constructor' }, { tipo: 'export', dato: '__proto__' }]);
  check('la telemetría cuenta «constructor» como un nombre más', act.secciones.constructor === 1 && Object.getPrototypeOf(act.exportes) === Object.prototype, act);
  check('y el panel lo muestra como texto', P.resumen(act).secciones[0].nombre === 'Constructor');
  const E = require('./js/sgadd-estados.js');
  check('un estado «constructor» no existe', E.POR_ID.constructor === undefined && E.estado('constructor').id === E.DEFECTO);

  seccion('2 · El mail que tipeó quien usó el link no recibe el acceso');
  const contacto = [{ nombre: 'Otro', whatsapp: '5492215550000', email: 'ajeno@x.com', ultimoIngreso: '2026-12-01' }];
  const sinMail = paseCon({ nombre: 'DT', whatsapp: '5492214440000' }, contacto);
  const conv = C.datosDeConversion(sinMail, {});
  check('el motor no convierte con el mail del contacto', !conv.ok && conv.codigo === 'EMAIL', conv);
  check('con el mail en el pedido, sí', C.datosDeConversion(sinMail, { email: 'dt@club.com' }).email === 'dt@club.com');
  check('con el del alta del pase, sí', C.datosDeConversion(paseCon({ email: 'alta@club.com' }, contacto), {}).email === 'alta@club.com');
  check('el aviso de vencimiento sigue pudiendo usar el del contacto', C.emailDelPase(sinMail) === 'ajeno@x.com');

  const MEM = kvMemoria();
  const deps = { kv: MEM };
  await C.guardar(sinMail, deps);
  const admin = require('./server/lib/auth.js').firmarToken({ email: 'freytesgn@gmail.com' }, { expiraEn: '1h' });
  const resp = await R.manejarCortesiasEscribir({ headers: { authorization: 'Bearer ' + admin },
    body: { accion: 'convertir', id: sinMail.id } }, deps);
  check('el servidor pide el mail', resp.status === 400 && resp.body.codigo === 'EMAIL', resp.body);

  P._adm.pases = [sinMail]; P._adm.cargado = true; P._adm.abierto = true;
  const cv = P.adminConvertir(sinMail.id);
  const html = P.adminConvHtml();
  check('el panel deja el mail vacío', cv.email === '' && !cv.mailDelPase);
  check('y lo sugiere con nombre y WhatsApp, «sin verificar»', /sin verificar/.test(html) && /Otro/.test(html)
    && /5492215550000/.test(html) && /ajeno@x\.com/.test(html));
  P.adminConvSugerido(0);
  check('elegirlo es un gesto del admin', P._adm.conv.email === 'ajeno@x.com');

  seccion('3 · Una solicitud repetida no pisa lo cargado');
  const previa = { id: 's', estado: 'pendiente', veces: 1, datos: { whatsapp: '549221', club: 'Boca', email: 'a@b.com', ciudad: '' } };
  const s = C.sumarSolicitud({ s: previa }, { whatsapp: '549221', club: 'Trucho', email: 'malo@x.com', ciudad: 'La Plata' });
  check('lo cargado queda y lo vacío se completa', s.solicitud.datos.club === 'Boca' && s.solicitud.datos.email === 'a@b.com'
    && s.solicitud.datos.ciudad === 'La Plata' && s.solicitud.veces === 2, s.solicitud.datos);

  seccion('4 · El canje no revive un pase');
  const codigo = 'y'.repeat(32);
  const canjear = async (cambio) => {
    const mem = kvMemoria();
    const base = Object.assign(paseCon({ nombre: 'DT', whatsapp: '5492214440000' }, []), { huella: C.huella(codigo) });
    await C.guardar(base, { kv: mem });
    /* El cambio entra entre la primera lectura y la escritura. */
    const leerHash = mem.leerHash;
    mem.leerHash = async (k) => { const r = await leerHash(k); await C.guardar(Object.assign({}, base, cambio), { kv: mem }); return r; };
    const r = await R.manejarPaseCanjear({ headers: {}, body: { codigo: codigo, contacto: { nombre: 'A', whatsapp: '2216143994' } } }, { kv: mem });
    return { r: r, pase: await C.leer(base.id, { kv: mem }) };
  };
  const rev = await canjear({ estado: 'revocado' });
  check('revocado en el medio: sin token y sigue revocado', rev.r.status === 404 && !rev.r.body.token && rev.pase.estado === 'revocado', rev.r.body);
  const reg = await canjear({ huella: C.huella('z'.repeat(32)) });
  check('regenerado en el medio: el link viejo no entra', reg.r.status === 404 && reg.pase.huella === C.huella('z'.repeat(32)));
  const bien = await canjear({ nota: 'otra cosa' });
  check('sin revocar, entra y no pisa el cambio', bien.r.status === 200 && bien.pase.nota === 'otra cosa' && bien.pase.usos === 1);

  seccion('5 · La medición, acotada');
  const muchos = Array.from({ length: 30 }, () => ({ evento: 'landing' }));
  check('cuatro eventos por pedido', M.normalizarPedido({ eventos: muchos }).length === 4);
  const comandos = [];
  await M.registrar(M.normalizarPedido({ eventos: muchos }), { kv: { comando: async (c) => { comandos.push(c); } } });
  const c = comandos[0];
  check('un solo comando KV por pedido', comandos.length === 1 && c[0] === 'EVAL');
  check('con tope de 500 campos y 400 días de vida', c[4] === '500' && c[5] === String(400 * 86400)
    && /HLEN/.test(c[1]) && /EXPIRE/.test(c[1]));
  check('lo que sobra conserva el evento en «otros»', c[7] === 'landing|otros|otros|otros|otros');
  check('y el embudo lo cuenta', M.resumen({ d: { 'landing|otros|otros|otros|otros': 3 } }).total.landing === 3);

  seccion('6 · Cerrar un ciclo: el cuerpo grande, solo con token de admin');
  const app = require('./server/app.js').crearApp({ deps: { kv: kvMemoria() } });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const mandar = (tok, largo) => new Promise((resolver) => {
    const cuerpo = JSON.stringify({ x: 'a'.repeat(largo) });
    const req = http.request({ host: '127.0.0.1', port: srv.address().port, method: 'POST', path: '/api/v1/ciclos/c/k/cerrar',
      headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(cuerpo) },
        tok ? { Authorization: 'Bearer ' + tok } : {}) }, (res) => {
      let t = ''; res.on('data', d => { t += d; }); res.on('end', () => resolver({ status: res.statusCode, body: t }));
    });
    req.on('error', e => resolver({ status: 0, body: e.message }));
    req.end(cuerpo);
  });
  const anonimo = await mandar(null, 100000);
  check('sin token, 401 sin parsear el cuerpo', anonimo.status === 401, anonimo);
  const conAdmin = await mandar(admin, 100000);
  check('con admin el cuerpo de 100 KB entra', conAdmin.status !== 401 && conAdmin.status !== 413 && !/INTERNO/.test(conAdmin.body), conAdmin);
  srv.close();
  seccion('7 · El arranque local');
  check('el arranque local escucha solo en 127.0.0.1', /listen\(env\.puerto, '127\.0\.0\.1'/.test(fs.readFileSync('./server/index.js', 'utf8')));

  seccion('8 · El fixture de un sitio ajeno');
  const li = (href) => '<ul><li class="flex items-center gap-1"><div class="w-20 sm:w-32"><span>20/09/2026</span><span>21:00</span></a>'
    + '<a href="https://x.com/equipos/uno" alt="Uno"></a><a href="https://x.com/equipos/dos" alt="Dos"></a>'
    + '<a href="' + href + '" title="TV" aria-label="Ver por TV"></a></li></ul>';
  const url = (h) => F.parsearBasketClub(li(h), { hoy: '2026-09-01' }).partidos[0].transmision[0].url;
  check('el parser acepta https y descarta javascript:', url('https://youtu.be/1') === 'https://youtu.be/1' && url('javascript:alert(1)') === '');
  const vista = UIF.transmisiones({ transmision: [{ nombre: 'A', url: 'javascript:alert(1)' }, { nombre: 'B', url: 'http://b.com' }] });
  check('el panel no enlaza otro esquema', !/javascript:/.test(vista) && /href="http:\/\/b\.com"/.test(vista) && />A</.test(vista), vista);
  const grande = 'x'.repeat(F.MAX_ENTRADA + 10);
  check('una página enorme se recorta y se avisa', F.adaptador('jornadas').parsear(grande, {}).avisos.some(a => /demasiado grande/.test(a)));
  const t0 = Date.now();
  F.adaptador('volcala').parsear('<script>self.__next_f.push([1,' + JSON.stringify('"matches":['.repeat(20000)) + '])</script>', {});
  check('un payload de arreglos sin cerrar no se vuelve cuadrático', Date.now() - t0 < 2000, Date.now() - t0);

  const trozo = new Uint8Array(1024 * 1024);
  let leidos = 0, cortado = false;
  const infinito = async () => ({ ok: true, headers: { get: () => null }, body: { getReader: () => ({
    read: async () => { leidos++; return { done: false, value: trozo }; }, cancel: async () => { cortado = true; } }) } });
  const err = await RF.bajar('https://x.com', { fetch: infinito }).catch(e => e);
  check('la bajada corta a los 5 MB', err.codigo === 'MUY_GRANDE' && cortado && leidos === 6, { leidos: leidos });
  const conCuerpo = await RF.bajar('https://x.com', { fetch: async () => new Response('hola ñ') });
  check('una respuesta real se lee igual', conCuerpo === 'hola ñ');

  const guardadoKv = {};
  kv.configurado = () => true;
  kv.leer = async (k) => ({ valor: guardadoKv[k] || null, error: null });
  kv.escribir = async (k, v) => { guardadoKv[k] = v; };
  const cargar = catalogo.cargar;
  catalogo.cargar = async () => ({ origen: 'kv', catalogo: { lnb: { tipo: 'torneo',
    fixture: { adaptador: 'jornadas', zonas: { a: 'https://x.com/f' } } } } });
  guardadoKv['sgadd:fixture:lnb'] = { actualizado: '2020-01-01T00:00:00Z', zonas: { a: { partidos: [{ local: 'U' }] } } };
  let golpes = 0;
  const caida = { fetch: async () => { golpes++; return { ok: false, status: 500 }; } };
  const pedir = () => RF.manejarFixture({ headers: { authorization: 'Bearer ' + admin }, params: { torneo: 'lnb' }, query: {} }, caida);
  RF.limpiarFallos();
  const f1 = await pedir(), f2 = await pedir();
  check('tras un fallo no se vuelve a golpear la fuente', golpes === 1, golpes);
  check('y se sirve la última lectura buena', f1.body.stale && f2.status === 200 && f2.body.stale
    && f2.body.zonas.a.partidos.length === 1 && /500/.test(f2.body.aviso), f2.body);
  const ahora = Date.now;
  Date.now = () => ahora() + RF.ESPERA_FALLO_MS + 1;
  await pedir();
  Date.now = ahora;
  check('pasado el minuto, se reintenta', golpes === 2, golpes);
  catalogo.cargar = cargar;

  seccion('9 · Texto ajeno en un evento de Calendar');
  const malo = '<a href="https://malo">Club</a>';
  const prev = CM.planificarPrevia([{ torneo: 'T', zona: 'a', partidos: [{ fecha: '2026-12-01', estado: 'PROGRAMADO',
    local: '&lt;b&gt;X', visitante: malo }] }], Date.parse('2026-12-01T10:00:00Z'));
  check('la carga manual escapa las marcas', !/[<>]/.test(prev.evento.description) && /&lt;b&gt;X/.test(prev.evento.description), prev.evento.description);
  const perfil = AP.PERFILES[0];
  const plan = AP.planificar([{ fecha: '2026-12-20', estado: 'PROGRAMADO', local: 'JUJUY BASQUET', visitante: malo, sede: '<img src=x>' }],
    perfil, Date.parse('2026-12-01T10:00:00Z'));
  check('las alertas de partido también', plan.alertas.length === 2 && plan.alertas.every(a => !/[<>]/.test(a.description)));

  seccion('10 · La clave de Gmail no se redibuja');
  const smtp = fs.readFileSync('./server/bin/configurar-smtp.js', 'utf8');
  check('readline no escribe nada mientras se tipea', /_writeToOutput = function \(\) \{\};/.test(smtp) && /process\.stdout\.write\(pregunta\)/.test(smtp));

  seccion('11 · El auditor tapa los ids');
  const ID = 'ABCD1234567890abcdefghijklmnopqrstWXYZ';
  catalogo.cargar = async () => ({ origen: 'kv', catalogo: { boca: { liga: 'x', categorias: { p: { sheetId: ID } } } } });
  const salida = async (ids) => (await ECO.auditar({ 'sin-scripts': true, licencias: true, ids: ids }))
    .map(h => h.arreglo || '').join('\n');
  const tapado = await salida(false);
  check('por defecto el comando sugerido no lleva el id entero', tapado.indexOf(ID) === -1 && /plan-alta --sheet ABCD…WXYZ/.test(tapado), tapado.slice(0, 200));
  check('con --ids, completo', (await salida(true)).indexOf('plan-alta --sheet ' + ID) !== -1);
  catalogo.cargar = cargar;

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('\n' + (mal ? '✗ ' + mal + ' FALLARON' : '✓ todos') + ' · ' + ok + ' ok');
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
