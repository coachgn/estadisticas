/* =====================================================================
   test-diferidos.js · la CARGA A DEMANDA (js/sgadd-diferidos.js)

     node test-diferidos.js

   Lo que no puede pasar: que un módulo diferido se ejecute antes que su
   dependencia, que se baje dos veces, que un fallo deje la sección muerta
   hasta recargar, o que un módulo del arranque lo use sin preguntar.
   ===================================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');

let ok = 0, mal = 0;
function check(n, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + n); }
  else { mal++; console.log('  ✗ ' + n + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}
function seccion(t) { console.log('\n' + t); }

const INDEX = fs.readFileSync('index.html', 'utf8');
const TAGS = [];
INDEX.replace(/<script type="text\/plain" data-diferido="([^"]+)" src="([^"]+)"><\/script>/g,
  (_, g, src) => { TAGS.push({ grupos: g.split(' '), src, nombre: src.replace(/^js\/sgadd-|\.js.*$/g, '') }); return ''; });
const delGrupo = (g) => TAGS.filter((t) => t.grupos.indexOf(g) !== -1).map((t) => t.nombre);

/* Un documento de mentira: los tags declarados y los scripts que se van
   insertando, que el test resuelve o hace fallar a mano. */
function documento() {
  const insertados = [];
  const d = {
    querySelectorAll: (sel) => {
      const g = /data-diferido~="([^"]+)"/.exec(sel)[1];
      return TAGS.filter((t) => t.grupos.indexOf(g) !== -1).map((t) => ({ getAttribute: () => t.src }));
    },
    createElement: (tag) => ({ tag }),
    head: { appendChild: () => {} },
    body: { appendChild: (s) => { s.parentNode = d.body; insertados.push(s); }, removeChild: (s) => { s.quitado = true; } },
    insertados,
  };
  return d;
}
function nuevoModulo() {
  const d = documento();
  const ctx = { document: d, console, Promise, Map, Set, Array, Error, module: { exports: {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('js/sgadd-diferidos.js', 'utf8'), ctx);
  return { D: ctx.module.exports, d };
}
const tic = () => new Promise((r) => setImmediate(r));
const nombre = (s) => s.src.replace(/^js\/sgadd-|\.js.*$/g, '');
/* Resuelve los scripts de a uno, a medida que aparecen. */
async function resolverTodo(d, desde) {
  for (let i = desde || 0; i < 50; i++) {
    await tic();
    if (i >= d.insertados.length) return;
    d.insertados[i].onload();
  }
}

(async () => {
  seccion('1 · los grupos y su orden');
  check('admin, en orden de dependencia', delGrupo('admin').join() ===
    'encuesta-render,encuestas-admin,encuestas-resultados,encuestas-resultadosui,torneos,hub,configui', delGrupo('admin'));
  check('fichajes: el motor antes que la sección', delGrupo('fichajes').join() === 'mercado,fichajes');
  check('ciclos', delGrupo('ciclos').join() === 'ciclos,cicloinforme,ciclosui');
  check('comparativa trae su dependencia antes', delGrupo('comparativa').join() === 'ciclos,ciclosadmin');
  check('ningún diferido quedó además como <script> normal',
    TAGS.every((t) => INDEX.indexOf('<script src="js/sgadd-' + t.nombre + '.js') === -1));
  check('el cargador va antes que el primer diferido',
    INDEX.indexOf('<script src="js/sgadd-diferidos.js') !== -1
    && INDEX.indexOf('<script src="js/sgadd-diferidos.js') < INDEX.indexOf('src="' + TAGS[0].src + '"'));

  seccion('2 · una sola carga y de a uno');
  {
    const { D, d } = nuevoModulo();
    check('las secciones mapean a sus grupos', D.grupoDe('configuracion') === 'admin' && D.grupoDe('fichajes') === 'fichajes'
      && D.grupoDe('ciclos') === 'ciclos' && D.grupoDe('comparativa') === 'comparativa' && D.grupoDe('equipos') === null);
    check('sin cargar no está listo', !D.listo('ciclos'));
    const a = D.cargar('ciclos'), b = D.cargar('ciclos');
    check('dos pedidos, la misma promesa', a === b);
    await tic();
    check('solo se insertó el primero', d.insertados.length === 1 && nombre(d.insertados[0]) === 'ciclos');
    check('con async=false', d.insertados[0].async === false);
    await resolverTodo(d);
    await a;
    check('en el orden de la página', d.insertados.map(nombre).join() === 'ciclos,cicloinforme,ciclosui');
    check('y queda listo', D.listo('ciclos'));
    const c = D.cargar('comparativa');
    await resolverTodo(d, 3);
    await c;
    check('lo ya cargado por otro grupo no se vuelve a pedir', d.insertados.map(nombre).join() === 'ciclos,cicloinforme,ciclosui,ciclosadmin');
  }

  seccion('3 · un fallo limpia y deja reintentar');
  {
    const { D, d } = nuevoModulo();
    let error = null;
    const p = D.cargar('fichajes').catch((e) => { error = e; });
    await tic();
    d.insertados[0].onerror();
    await p;
    check('la promesa rechaza', !!error);
    check('el dependiente NO se ejecuta sin su dependencia', d.insertados.length === 1);
    check('el tag fallido se saca', d.insertados[0].quitado === true);
    check('no queda listo', !D.listo('fichajes'));
    const q = D.cargar('fichajes');
    await resolverTodo(d, 1);
    await q;
    check('el reintento vuelve a pedirlo y termina', D.listo('fichajes')
      && d.insertados.map(nombre).join() === 'mercado,mercado,fichajes');
  }

  seccion('4 · el router espera y no pisa otra sección');
  {
    const i = INDEX.indexOf('function esperarModulos(');
    const j = INDEX.indexOf('function renderSeccionCruda', i) === -1 ? INDEX.length : INDEX.indexOf('\n}', i) + 2;
    const fuente = INDEX.slice(i, j);
    const correr = async (cambia, falla, codigo, opcional) => {
      let soltar, romper, pintadas = [];
      const ctx = {
        currentSection: 'ciclos', avisadas: [], SGADD_UI: { cargando: () => 'ESPERA' },
        renderSection: (s) => pintadas.push(s),
        SGADD_DIFERIDOS: { grupoDe: () => 'ciclos', listo: () => false, omitir: () => !!opcional,
          avisoMostrado: (v) => { ctx.avisadas.push(v); },
          cargar: () => new Promise((r, m) => { soltar = r; romper = m; }) },
      };
      vm.createContext(ctx);
      vm.runInContext(fuente, ctx);
      const root = { innerHTML: '' };
      ctx.root = root;
      const tomo = vm.runInContext('esperarModulos("ciclos", root)', ctx);
      const antes = root.innerHTML;
      if (cambia) { ctx.currentSection = 'equipos'; root.innerHTML = 'EQUIPOS'; }
      if (falla) romper(Object.assign(new Error('x'), { codigo, version: 416 })); else soltar();
      await tic();
      return { tomo, antes, root, pintadas, avisadas: ctx.avisadas };
    };
    let r = await correr(false, false);
    check('muestra el cartel de espera y al llegar vuelve a renderizar', r.tomo === true && r.antes === 'ESPERA' && r.pintadas.join() === 'ciclos');
    r = await correr(true, false);
    check('si cambió la sección no renderiza', r.pintadas.length === 0 && r.root.innerHTML === 'EQUIPOS');
    r = await correr(false, true);
    check('si falla ofrece Reintentar', /Reintentar/.test(r.root.innerHTML));
    r = await correr(false, true, 'VERSION_NUEVA');
    check('con versión nueva avisa y ofrece Recargar, sin cargar',
      /versión nueva/.test(r.root.innerHTML) && /window\.location\.reload\(\)/.test(r.root.innerHTML) && !r.pintadas.length, r.root.innerHTML);
    check('ofrece «Abrir igual» y anota la versión avisada recién al mostrarlo',
      /renderSection\(currentSection\)">Abrir igual/.test(r.root.innerHTML) && r.avisadas.join() === '416', r.avisadas);
    r = await correr(true, true, 'VERSION_NUEVA');
    check('si ya se fue de la sección no la da por avisada', r.avisadas.length === 0);
    r = await correr(false, true, undefined, true);
    check('un grupo opcional que falla abre la sección igual', r.pintadas.join() === 'ciclos' && !/Reintentar/.test(r.root.innerHTML));
    r = await correr(true, true);
    check('y si ya se fue, no pisa la otra pantalla', r.root.innerHTML === 'EQUIPOS');
    const router = INDEX.slice(INDEX.indexOf('function renderSeccionCruda'), INDEX.indexOf('function navigate('));
    check('el router espera DESPUÉS del guard de permisos',
      router.indexOf('esperarModulos(section, root)') > router.indexOf('SGADD_AUTH.puedoAcceder(section)'));
  }

  seccion('5 · nadie del arranque usa un módulo diferido sin preguntar');
  {
    const sinComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ''))
      .replace(/(^|\s)\/\/[^\n]*/g, '$1');
    const nombres = [];
    TAGS.forEach((t) => {
      const src = sinComentarios(fs.readFileSync('js/sgadd-' + t.nombre + '.js', 'utf8'));
      const re = /^(?:const|let|var|async function|function)\s+([A-Za-z_$][\w$]*)/gm;
      let m;
      while ((m = re.exec(src))) nombres.push({ n: m[1], de: t });
    });
    check('se encontraron los nombres que declaran', nombres.length > 50, nombres.length);
    /* `encuesta-puerta.js` corre en encuesta.html, que carga el render derecho. */
    const diferidos = new Set(TAGS.map((t) => 'sgadd-' + t.nombre + '.js'));
    const arranque = fs.readdirSync('js').filter((f) => !diferidos.has(f) && f !== 'sgadd-encuesta-puerta.js')
      .map((f) => 'js/' + f).concat('index.html');
    check('encuesta.html carga el render sin diferirlo', /<script src="js\/sgadd-encuesta-render\.js/.test(fs.readFileSync('encuesta.html', 'utf8')));
    const sueltas = [];
    arranque.forEach((f) => {
      const lineas = sinComentarios(fs.readFileSync(f, 'utf8')).split('\n');
      lineas.forEach((l, i) => {
        nombres.forEach(({ n, de }) => {
          if (!new RegExp('(?<![\\w$.])' + n + '(?![\\w$-])').test(l)) return;
          /* En el router alcanza con estar detrás de `esperarModulos`. */
          if (f === 'index.html' && /case '(configuracion|ciclos)'|esperarModulos|SGADD_DIFERIDOS|SGADD_CICLOSUI\.pintar\(\)/.test(l)) return;
          const cerca = lineas.slice(Math.max(0, i - 3), i + 4).join('\n');
          if (cerca.indexOf('typeof ' + n) !== -1) return;
          sueltas.push(f + ':' + (i + 1) + ' ' + n + ' (' + de.nombre + ')');
        });
      });
    });
    check('cero referencias sin guarda', sueltas.length === 0, sueltas);
    const HUB = require('./js/sgadd-hub.js');
    const landing = fs.readFileSync('js/sgadd-landing.js', 'utf8');
    const resp = /SGADD_HUB\.PARTIDOS_POR_CICLO : (\d+)/.exec(landing);
    check('el respaldo de la landing (sin el hub) coincide con el hub', resp && Number(resp[1]) === HUB.PARTIDOS_POR_CICLO);
  }

  seccion('6 · la versión publicada se mira antes de cargar');
  {
    const conVersion = async (host, responder, almacen) => {
      const d = documento();
      const guardado = almacen || new Map();
      let pedidas = 0;
      const timers = [];
      const ctx = { document: d, console, Promise, Map, Set, Array, Error, module: { exports: {} },
        location: { hostname: host }, clearTimeout: () => {},
        sessionStorage: { getItem: (k) => (guardado.has(k) ? guardado.get(k) : null), setItem: (k, v) => guardado.set(k, v) },
        setTimeout: (f, ms) => { timers.push({ f, ms }); return 1; },
        SGADD_UI: { versionCargada: () => 415,
          comprobarVersionPublicada: (cb) => { pedidas++; if (responder) responder(cb); } } };
      vm.createContext(ctx);
      vm.runInContext(fs.readFileSync('js/sgadd-diferidos.js', 'utf8'), ctx);
      const D = ctx.module.exports;
      let error = null;
      D.cargar('fichajes').catch((e) => { error = e; });
      await tic();
      return { D, d, timers, guardado, pedidas: () => pedidas, error: () => error };
    };
    const mayor = (cb) => cb({ local: 415, remota: 416, atrasada: true });
    let r = await conVersion('motorstats.ar', mayor);
    check('versión MAYOR publicada: rechaza y no inserta ningún script',
      r.error() && r.error().codigo === 'VERSION_NUEVA' && r.error().version === 416
      && r.d.insertados.length === 0 && !r.D.listo('fichajes'));
    check('rechazar solo no la da por avisada', r.guardado.size === 0);
    r.D.avisoMostrado(416);
    r.D.cargar('fichajes');
    await tic();
    check('con el aviso ya mostrado, el segundo intento carga igual', r.d.insertados.length === 1);
    r = await conVersion('motorstats.ar', mayor, r.guardado);
    check('y después de recargar la pestaña tampoco vuelve a frenar (sin bucle)', !r.error() && r.d.insertados.length === 1);
    r = await conVersion('motorstats.ar', (cb) => cb({ local: 415, remota: 417, atrasada: true }), r.guardado);
    check('una versión todavía más nueva sí vuelve a avisar', r.error() && r.error().version === 417);
    r = await conVersion('motorstats.ar', (cb) => cb({ local: 415, remota: 414, atrasada: false }));
    check('una publicada MENOR no frena', !r.error() && r.d.insertados.length === 1);
    r = await conVersion('motorstats.ar', (cb) => cb({ local: 415, remota: 415, atrasada: false }));
    check('la misma versión: carga', r.d.insertados.length === 1 && r.pedidas() === 1);
    r = await conVersion('motorstats.ar', null);
    check('sin respuesta espera 1,5 s', r.d.insertados.length === 0 && r.timers[0] && r.timers[0].ms === 1500);
    r.timers[0].f();
    await tic();
    check('y al vencer carga igual', r.d.insertados.length === 1);
    for (const host of ['localhost', '127.0.0.1']) {
      r = await conVersion(host, mayor);
      check('en ' + host + ' no se mira', r.pedidas() === 0 && r.d.insertados.length === 1);
    }
    const { D } = nuevoModulo();
    check('solo Comparativa es opcional', D.omitir('comparativa') === true && D.omitir('admin') === false && D.omitir('ciclos') === false);
    check('omitido cuenta como listo, hasta reintentar', D.listo('comparativa') && (D.reintentar(), !D.listo('comparativa')));
    check('navegar desde el menú reintenta', /SGADD_DIFERIDOS\.reintentar\(\);\s*renderSection\(section\)/.test(INDEX));
    check('la pestaña de gestión de ciclos se esconde si su módulo no llegó',
      /t\.id !== 'ciclos' \|\| typeof SGADD_CICLOSADMIN !== 'undefined'/.test(fs.readFileSync('js/sgadd-comparativaui.js', 'utf8')));
    check('Fichajes no se baja al arrancar', !/cargar\('fichajes'\)/.test(INDEX));
    /* Sin `require`, como en el navegador: ahí manda el claim de admin del token. */
    const nav = {};
    nav.window = nav;
    vm.createContext(nav);
    vm.runInContext(fs.readFileSync('js/sgadd-core.js', 'utf8') + '\nthis.SGADD = SGADD;', nav);
    vm.runInContext(fs.readFileSync('js/sgadd-auth.js', 'utf8') + '\nthis.A = SGADD_AUTH;', nav);
    const AUTH = nav.A;
    AUTH.establecerSesion({ email: 'prueba@example.com', admin: true });
    check('y el admin ve igual el ítem del menú sin haberlo pedido', AUTH.puedoAcceder('fichajes').ok === true);
  }

  console.log('\n' + (mal ? '✗ HAY FALLAS · ' : '✓ TODO OK · ') + ok + ' pasaron, ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();
