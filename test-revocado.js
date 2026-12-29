/* =====================================================================
   test-revocado.js · la sesión cerrada desde el servidor (401 REVOCADO)

     node test-revocado.js

   `sgadd-data.js` real en un `vm`: cualquier pedido con token que vuelva
   revocado sale de la sesión UNA vez y deja el aviso para el ingreso.
   ===================================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');

let ok = 0, mal = 0;
function check(n, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + n); }
  else { mal++; console.log('  ✗ ' + n + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}

const FUENTE = fs.readFileSync('js/sgadd-data.js', 'utf8');

function almacen(m) {
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k),
  };
}

function armar(respuesta) {
  const sesion = new Map([['sgadd.token', 't']]);
  const local = new Map();
  const memoria = { token: 't' };
  let salidas = 0, recargas = 0, soltar = null;
  const ctx = {
    console, Promise, JSON, Math, Date, Map, Set, Array, Object, String, Number, RegExp, Error, encodeURIComponent,
    sessionStorage: almacen(sesion),
    localStorage: almacen(local),
    window: { location: { reload: () => { recargas++; } } },
    SGADD_AUTH: { token: () => memoria.token, leerPayload: () => ({}) },
    /* Como el de verdad: borra las claves sgadd.* */
    SGADD_LOGIN: {
      salir: () => {
        salidas++;
        Array.from(sesion.keys()).filter((k) => k.indexOf('sgadd.') === 0).forEach((k) => sesion.delete(k));
      },
    },
    fetch: async () => {
      if (respuesta.demorar) await new Promise((r) => { soltar = r; });
      let leido = false;
      return {
        ok: respuesta.status < 400, status: respuesta.status,
        json: async () => { if (leido) throw new Error('cuerpo ya leído'); leido = true; return respuesta.cuerpo; },
      };
    },
  };
  vm.createContext(ctx);
  vm.runInContext(FUENTE + '\nthis.D = SGADD_DATA;', ctx);
  ctx.D.configurar('https://api.prueba');
  return { D: ctx.D, sesion, local, memoria, salidas: () => salidas, recargas: () => recargas, soltar: () => soltar() };
}

const REVOCADO = { status: 401, cuerpo: { ok: false, codigo: 'REVOCADO', mensaje: 'La sesión se cerró.' } };
const PEDIDOS = [
  ['planilla', (D) => D.cargarDelBackend('c', 's')],
  ['catálogo', (D) => D.catalogo()],
  ['estados', (D) => D.leerEstados('c', 's')],
  ['guardar estados (postConToken)', (D) => D.guardarEstados('c', 's', {})],
  ['leer el tablero', (D) => D.leerTablero('c')],
  ['guardar el tablero', (D) => D.guardarTablero('c', { orden: [] })],
  ['pbp', (D) => D.leerPbp('c', 's', 'E')],
  ['ciclos sellados', (D) => D.ciclosSellados('c', 's')],
  ['ciclos gestión', (D) => D.ciclosGestion('c', 's')],
  ['ciclos paquete', (D) => D.ciclosPaquete('c', 's', 'E')],
  ['ciclos publicados', (D) => D.ciclosPublicados('c', 's', 'E')],
  ['fixture', (D) => D.fixtureDeTorneo('t')],
  ['llave', (D) => D.llaveDeTorneo('t')],
  ['rival', (D) => D.rivalDeTorneo('t', 'E')],
  ['clientes', (D) => D.clientes()],
  ['guardar clientes', (D) => D.guardarClientes({})],
  ['fichas', (D) => D.fichas()],
  ['cortesías', (D) => D.cortesias()],
  ['encuestas', (D) => D.encuestas()],
  ['fichajes', (D) => D.fichajesTorneos()],
];
const correr = async (p) => { try { return { v: await p }; } catch (e) { return { e }; } };

(async () => {
  console.log('1 · cada camino con token sale de la sesión');
  for (const [nombre, pedir] of PEDIDOS) {
    const a = armar(REVOCADO);
    await correr(pedir(a.D));
    check(nombre, a.salidas() === 1 && a.sesion.get('sgadd.avisoSesion') === 'Tu sesión se cerró. Volvé a ingresar.'
      && !a.sesion.has('sgadd.token'), a.salidas());
  }

  console.log('\n2 · una sola vez, y solo por REVOCADO');
  {
    const a = armar(REVOCADO);
    await Promise.all(PEDIDOS.slice(0, 6).map(([, p]) => correr(p(a.D))));
    check('seis pedidos a la vez: un solo salir()', a.salidas() === 1, a.salidas());
  }
  {
    const a = armar({ status: 401, cuerpo: { ok: false, codigo: 'TOKEN_VENCIDO', mensaje: 'Venció' } });
    const r = await correr(a.D.leerEstados('c', 's'));
    check('otro 401 no cierra nada y el motivo llega entero',
      a.salidas() === 0 && r.e.codigo === 'TOKEN_VENCIDO' && r.e.message === 'Venció');
  }
  {
    const a = armar(REVOCADO);
    await correr(a.D.login({ email: 'prueba@example.com', clave: 'x' }));
    check('el login, que va sin token, no pasa por el filtro', a.salidas() === 0);
  }

  console.log('\n2b · una respuesta tardía de un token viejo');
  const tardia = () => armar(Object.assign({ demorar: true }, REVOCADO));
  const conRespuesta = async (a, cambiar) => {
    const p = correr(a.D.leerEstados('c', 's'));
    await new Promise((r) => setImmediate(r));
    cambiar(a);
    a.soltar();
    await p;
  };
  {
    const a = tardia();
    await conRespuesta(a, (x) => { x.memoria.token = 'nuevo'; x.sesion.set('sgadd.token', 'nuevo'); });
    check('reingreso en ESTA pestaña: se ignora, el token nuevo sigue',
      a.salidas() === 0 && a.recargas() === 0 && a.sesion.get('sgadd.token') === 'nuevo' && !a.D.cerrando());
  }
  {
    const a = tardia();
    await conRespuesta(a, (x) => { x.local.set('sgadd.token', 'nuevo'); });
    check('reingreso en OTRA pestaña: recarga y no borra el token nuevo',
      a.salidas() === 0 && a.recargas() === 1 && a.local.get('sgadd.token') === 'nuevo'
      && !a.sesion.has('sgadd.avisoSesion') && a.D.cerrando());
    await conRespuesta(a, () => {});
    check('y recarga una sola vez', a.recargas() === 1);
  }
  {
    const a = tardia();
    await conRespuesta(a, () => {});
    check('con el mismo token guardado, sí se cierra', a.salidas() === 1 && a.recargas() === 0);
  }

  console.log('\n2c · el aviso lo muestra la página NUEVA, no la que se va');
  {
    /* Los dos módulos REALES: el 401 llega y la página vieja sigue en su
       init(), que intenta abrir el ingreso. */
    const sesion = new Map([['sgadd.token', 't']]);
    const slot = { innerHTML: '' };
    const pagina = (conToken) => {
      const ctx = {
        console, Promise, JSON, Math, Date, Map, Set, Array, Object, String, Number, RegExp, Error, URL, URLSearchParams,
        encodeURIComponent, setTimeout: () => 0, clearTimeout: () => {},
        sessionStorage: almacen(sesion), localStorage: almacen(new Map()),
        window: { location: { href: 'https://x.test/?club=c', search: '?club=c', reload: () => {} } },
        document: { getElementById: (id) => (id === 'loginSlot' ? slot : null), activeElement: null },
        SGADD_AUTH: { token: () => (conToken ? 't' : null), limpiarToken() {}, limpiarSesion() {}, leerPayload: () => ({}) },
        fetch: async () => ({ ok: false, status: 401, json: async () => REVOCADO.cuerpo }),
      };
      /* `salir()` borra por prefijo con Object.keys sobre el almacén. */
      ctx.Object = Object.assign(function () {}, { keys: (o) => (o === ctx.sessionStorage ? [...sesion.keys()] : []), assign: Object.assign });
      vm.createContext(ctx);
      vm.runInContext(fs.readFileSync('js/sgadd-login.js', 'utf8') + '\nthis.L = SGADD_LOGIN;', ctx);
      vm.runInContext(FUENTE + '\nthis.D = SGADD_DATA;', ctx);
      ctx.D.configurar('https://api.prueba');
      return ctx;
    };
    const vieja = pagina(true);
    await correr(vieja.D.leerEstados('c', 's'));
    check('salir() real borró el token y quedó el aviso', !sesion.has('sgadd.token') && sesion.has('sgadd.avisoSesion'));
    check('la página que se va no lo ve', vieja.D.cerrando() && vieja.L.hayAviso() === false);
    vieja.L.abrir('ingresar');
    check('ni lo consume ni abre el ingreso, aunque init() lo pida', sesion.has('sgadd.avisoSesion') && slot.innerHTML === '');
    const nueva = pagina(false);
    check('la página nueva lo encuentra', nueva.L.hayAviso() === true);
    nueva.L.abrir('ingresar');
    check('lo muestra en el ingreso y lo borra',
      slot.innerHTML.indexOf('Tu sesión se cerró. Volvé a ingresar.') !== -1 && !sesion.has('sgadd.avisoSesion'));
  }

  console.log('\n3 · nada con token se escapa del filtro');
  {
    const cuerpo = FUENTE.replace(/\/\*[\s\S]*?\*\//g, '');
    const conEncabezado = (cuerpo.match(/['"]?Authorization['"]?\s*:/g) || []).length;
    const filtrados = (cuerpo.match(/conToken\((traer|traerlo|o\.fetch \|\| fetch)\b/g) || []).length - 1;
    check('tantos pedidos filtrados como encabezados Authorization', conEncabezado === filtrados,
      { conEncabezado, filtrados });
    const otros = fs.readdirSync('js').filter((f) => f !== 'sgadd-data.js'
      && /['"]?Authorization['"]?\s*:/.test(fs.readFileSync('js/' + f, 'utf8')));
    check('ningún otro módulo manda el token por su cuenta', otros.length === 0
      && !/Authorization\s*:/.test(fs.readFileSync('index.html', 'utf8')), otros);
    check('y el panel abre el ingreso solo cuando hay aviso',
      /SGADD_LOGIN\.hayAviso\(\)\) \{[\s\S]{0,200}SGADD_LOGIN\.abrir\('ingresar'\)/.test(fs.readFileSync('index.html', 'utf8')));
  }

  console.log('\n' + (mal ? '✗ HAY FALLAS · ' : '✓ TODO OK · ') + ok + ' pasaron, ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();
