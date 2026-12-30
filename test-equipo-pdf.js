/* =====================================================================
   test-equipo-pdf.js · la exportación modular del informe del EQUIPO
   (2026-10-19, el mismo modelo que la ficha del jugador · punto 129)

     node test-equipo-pdf.js

   La lista de cards y sub-cards tiene que ser la del CÓDIGO de la vista:
   cada `data-subcard="equipo.…"` del render real (sgadd-equipos.js,
   sgadd-pbp.js y la ficha general de sgadd-informe.js) está declarado en
   `estructura()` y al revés. Después: la selección, los atajos, la poda
   sin huecos (también la del DOM, para lo que monta el play-by-play) y el
   armado de un informe con un índice real.
   ===================================================================== */
'use strict';
const fs = require('fs');
global.SGADD = require('./js/sgadd-core.js');
global.SGADD_FICHA = require('./js/sgadd-ficha.js');
const I = require('./js/sgadd-informe.js');

let ok = 0, mal = 0;
function check(n, c, d) {
  if (c) { ok++; console.log('  ✓ ' + n); }
  else { mal++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + JSON.stringify(d) : '')); }
}
function seccion(t) { console.log('\n' + t); }

const est = I.estructura();
const declarados = est.reduce((a, x) => a.concat(x.subs.map(y => y.id)), []);
/* Desde el punto 195 marcan también los módulos que arman un bloque propio
   adentro de una pestaña (diagnóstico, unidades, desvío, resumen). */
const ARCHIVOS = ['js/sgadd-equipos.js', 'js/sgadd-pbp.js', 'js/sgadd-informe.js', 'js/sgadd-conclusiones.js',
  'js/sgadd-unidades.js', 'js/sgadd-resumenui.js', 'js/sgadd-forma.js', 'js/sgadd-boxui.js'];
const fuente = ARCHIVOS.map(f => fs.readFileSync(f, 'utf8')).join('\n');

seccion('1 · La estructura sale del código de la vista');
{
  /* Dos formas de marcar: el atributo literal y, en las secciones del
     play-by-play que arma `seccion()`, la opción `subcard: '…'` (o el cuarto
     elemento de las piezas de `bloqueSecciones`). */
  const literales = (fuente.match(/data-subcard="(equipo\.[^"$]+)"/g) || []).map(m => m.slice(14, -1));
  const opciones = (fuente.match(/subcard: '(equipo\.[^']+)'/g) || []).map(m => m.slice(10, -1));
  const piezas = (fuente.match(/, '(equipo\.pbp\.[^']+)'\]/g) || []).map(m => m.slice(3, -2));
  const marcas = [...new Set(literales.concat(opciones, piezas))].sort();
  check('cada marca del render real está declarada en la estructura', marcas.every(m => declarados.indexOf(m) !== -1), marcas.filter(m => declarados.indexOf(m) === -1));
  check('y cada sub-card declarada tiene su marca en el render', declarados.every(d => marcas.indexOf(d) !== -1), declarados.filter(d => marcas.indexOf(d) === -1));
  /* «Todas las unidades» tiene dos renders que se excluyen: el de unidades y
     la tabla de siempre de un paquete sin tramos. */
  const repetidas = literales.filter((m, i) => literales.indexOf(m) !== i && m !== 'equipo.pbp.quintetos-todas');
  check('ninguna marca se repite en dos bloques distintos del render', !repetidas.length,
    repetidas);
  const grupos = (fuente.match(/data-subcard-de="(equipo\.[^"$]+)"/g) || []).map(m => m.slice(17, -1).split(/\s+/));
  check('cada grupo declara hijos que existen', grupos.length >= 8 && grupos.every(g => g.every(id => declarados.indexOf(id) !== -1)), grupos);
  check('todas las marcas del equipo llevan el prefijo «equipo.» y su sección', declarados.every(d => /^equipo\.[a-z0-9-]+\.[a-z0-9-]+$/.test(d)));
  const tabs = est.filter(x => x.tab).map(x => x.tab);
  const EQ = fs.readFileSync('js/sgadd-equipos.js', 'utf8');
  check('cada sección con tab apunta a una pestaña real de EQUIPOS_TABS', tabs.every(t => new RegExp("\\{ id: '" + t + "',").test(EQ)), tabs);
  check('no hay ids de sección repetidos', new Set(est.map(x => x.id)).size === est.length);
  check('Quintetos y Mapa de tiro van marcados como play-by-play', est.filter(x => x.pbp).map(x => x.id).join() === 'pbp,pbp-tiro');
  check('el insight de la Personalidad arranca destildado: el informe ya lo abre arriba',
    est.find(x => x.id === 'personalidad').subs.find(y => y.id === 'equipo.personalidad.insight').pre === false);
}

seccion('2 · La selección y los atajos');
{
  const s = I.seleccionPorDefecto(est);
  check('por defecto: las claves para scouting, y lo secundario destildado',
    ['ficha', 'insight', 'personalidad', '4factores', 'condicion', 'plantel', 'diagnostico'].every(id => s.secciones[id])
    && ['resumen', 'general', 'ofensiva', 'defensiva', 'pbp', 'pbp-tiro', 'partidos'].every(id => !s.secciones[id]));
  /* La casilla de sección es la suma de sus cards: por defecto, una sección
     destildada no puede mostrar cards tildadas (confundía). */
  check('la sección y sus cards dicen lo mismo al abrir',
    est.filter(x => x.subs.length).every(x => s.secciones[x.id] === x.subs.some(y => s.subs[y.id])));
  const dg = id => s.subs['equipo.diagnostico.' + id];
  check('del diagnóstico: ejes y dimensiones tildados, la matriz no',
    ['sostener', 'ajustes', 'quiebre', 'dimensiones'].every(dg) && !dg('matriz') && !s.subs['equipo.personalidad.insight']);
  const a = I.seleccionAtajo('tiro', est);
  check('«Solo Tiro / Mapa» deja Ofensiva y el Mapa de tiro, nada más',
    Object.keys(a.secciones).filter(k => a.secciones[k]).sort().join() === 'ofensiva,pbp-tiro');
  check('«Diagnóstico» y «Resumen» dejan solo su sección', ['diagnostico', 'resumen'].every(id =>
    Object.entries(I.seleccionAtajo(id, est).secciones).filter(p => p[1]).map(p => p[0]).join() === id));
  const q = I.seleccionAtajo('quintetos', est);
  check('«Solo Quintetos / Rotación» deja Quintetos y el plantel',
    Object.keys(q.secciones).filter(k => q.secciones[k]).sort().join() === 'pbp,plantel');
  const c = I.seleccionAtajo('completo', est);
  check('«Informe completo» tilda todas las secciones', est.every(x => c.secciones[x.id]));
  check('y no duplica el insight de la Personalidad', c.subs['equipo.personalidad.insight'] === false);
  check('los cinco atajos existen con su nombre', I.ATAJOS.map(x => x.label).join(' | ') === 'Informe completo | Solo Tiro / Mapa | Solo Quintetos / Rotación | Diagnóstico | Resumen');
  const s2 = I.seleccionPorDefecto(est);
  s2.subs['equipo.4factores.tablas-of'] = false;
  const act = I.activos(s2, est);
  check('una sub-card está activa si ella Y su sección están tildadas', act['equipo.4factores.radar-of'] && !act['equipo.4factores.tablas-of'] && !act['equipo.ofensiva.kpis']);
  const f4 = est.find(x => x.id === '4factores');
  check('una sección entra si tiene algo adentro', I.seccionEntra(f4, s2)
    && !I.seccionEntra(f4, Object.assign({}, s2, { subs: Object.fromEntries(declarados.map(d => [d, false])) })));
  check('una sección sin sub-cards entra con solo tildarla', I.seccionEntra(est.find(x => x.id === 'insight'), s2));
}

seccion('3 · La poda · lo destildado se quita, sin huecos');
{
  /* El grupo del reloj del Mapa de tiro, sobre un DOM mínimo. */
  function nodo(attrs, hijos) {
    const n = { attrs: attrs, hijos: hijos || [], padre: null };
    n.hijos.forEach(h => { h.padre = n; });
    n.getAttribute = k => (k in n.attrs ? n.attrs[k] : null);
    n.remove = () => { if (n.padre) n.padre.hijos = n.padre.hijos.filter(h => h !== n); n.padre = null; };
    n.querySelectorAll = (sel) => {
      const k = sel.slice(1, -1);
      const out = [];
      (function rec(x) { x.hijos.forEach(h => { if (k in h.attrs) out.push(h); rec(h); }); })(n);
      return { forEach: f => out.forEach(f) };
    };
    return n;
  }
  const ids = ['equipo.tiro.reloj', 'equipo.tiro.reloj-franjas', 'equipo.tiro.reloj-sintesis', 'equipo.tiro.tendencias'];
  const armarDom = () => nodo({}, [nodo({ 'data-subcard': 'equipo.tiro.mapa' }),
    nodo({ 'data-subcard-de': ids.join(' ') }, ids.map(id => nodo({ 'data-subcard': id })))]);
  const r1 = armarDom();
  SGADD_FICHA.podarDom(r1, Object.fromEntries(ids.map(id => [id, id === 'equipo.tiro.tendencias']).concat([['equipo.tiro.mapa', true]])));
  check('el DOM pierde la sub-card destildada y conserva la otra',
    r1.hijos.length === 2 && r1.hijos[1].hijos.map(h => h.attrs['data-subcard']).join() === 'equipo.tiro.tendencias');
  const r2 = armarDom();
  SGADD_FICHA.podarDom(r2, Object.fromEntries(ids.map(id => [id, false]).concat([['equipo.tiro.mapa', true]])));
  check('sin ninguna pieza del reloj se va el bloque entero: no queda el título suelto',
    r2.hijos.length === 1 && r2.hijos[0].attrs['data-subcard'] === 'equipo.tiro.mapa');

  /* La poda del HTML sobre el render REAL de una pestaña. */
  const EQ = fs.readFileSync('js/sgadd-equipos.js', 'utf8');
  const ini = EQ.indexOf('function equiposTab4F(idx, e)');
  const cuerpo = EQ.slice(ini, EQ.indexOf('\n}\n', ini));
  check('las tablas de 4 Factores conservan su data-hoja adentro del grupo de las dos',
    /<div data-subcard-de="equipo\.4factores\.tablas-of equipo\.4factores\.tablas-def">\s*<div class="grid[^"]*" data-hoja>/.test(cuerpo));
}

seccion('4 · El informe armado con un índice real');
{
  /* Lo mínimo del navegador para ejercer `armar()` sin pintar nada. */
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  global.SGADD_UI = { esc: esc, fechaHoy: () => '19/10/2026', pieInforme: f => 'MotorStats · ' + f,
    statCard: (r) => `<div class="kpi">${r ? esc(r.formateado) : '—'}</div>` };
  global.SGADD_APP = { planillaActual: () => ({ label: 'Primera' }) };
  global.equiposTabDisponible = () => true;
  global.equiposInsight = () => '<div class="insight">INSIGHT</div>';
  global.equiposTab = (idx, e, tab) => {
    if (tab === '4factores') {
      return '<div class="grid" data-subcard-de="equipo.4factores.radar-of equipo.4factores.radar-def">'
        + '<div data-subcard="equipo.4factores.radar-of">RADAR OF</div><div data-subcard="equipo.4factores.radar-def">RADAR DEF</div></div>'
        + '<div data-subcard="equipo.4factores.tablas-of"><div data-hoja>TABLAS</div></div>';
    }
    return '<div>TAB ' + tab + '</div>';
  };
  global.SGADD_PERSONALIDAD = { perfil: () => ({ arquetipo: { titulo: 'Equipo de transición', frase: 'Corre.' }, insight: { suficiente: true } }) };
  const idx = { liga: { n: 12 }, leer: () => ({ formateado: '1,0' }), ranking: () => null };
  const e = { clave: 'ATENAS A', nombre: 'ATENAS A', record: { ganados: 5, perdidos: 3 }, pj: 8 };

  const s = I.seleccionPorDefecto(est);
  s.subs['equipo.4factores.radar-of'] = false;
  s.subs['equipo.4factores.radar-def'] = false;
  s.subs['equipo.ficha.kpis'] = false;
  const html = I.armar(idx, e, 'PLATENSE', s);
  check('la portada va siempre, con el rival', /Informe pre-partido · ATENAS A vs PLATENSE/.test(html));
  check('la grilla de los radares se va entera: no queda el contenedor vacío', !/RADAR/.test(html) && !/radar-of/.test(html) && /TABLAS/.test(html));
  check('la ficha general sin los indicadores conserva el arquetipo', /Equipo de transición/.test(html) && !/equipo\.ficha\.kpis/.test(html));
  check('cada sección lleva su data-bloque', /data-bloque="4factores"/.test(html) && /data-bloque="ficha"/.test(html) && /data-bloque="insight"/.test(html));
  check('lo destildado no aparece: Ofensiva y Partidos fuera', !/TAB ofensiva/.test(html) && !/TAB partidos/.test(html) && /TAB plantel/.test(html));
  check('los div quedan balanceados', (html.match(/<div\b/g) || []).length === (html.match(/<\/div>/g) || []).length);
  s.subs['equipo.4factores.tablas-of'] = false;
  check('una sección con todo destildado no deja ni su título', !/data-bloque="4factores"/.test(I.armar(idx, e, '', s)));
  const sinPbp = I.armar(idx, e, '', I.seleccionAtajo('completo', est));
  global.equiposTabDisponible = (i, eq, tab) => tab !== 'pbp' && tab !== 'pbp-tiro';
  const conGuard = I.armar(idx, e, '', I.seleccionAtajo('completo', est));
  check('sin la capa de play-by-play, Quintetos y Mapa de tiro no entran aunque estén tildados',
    /TAB pbp/.test(sinPbp) && !/TAB pbp/.test(conGuard) && /TAB general/.test(conGuard));
  check('el pie de la firma cierra el informe', /<footer class="informe-pie">MotorStats · 19\/10\/2026<\/footer>$/.test(conGuard.trim()));
}

seccion('5 · El modal y la impresión');
{
  const IN = fs.readFileSync('js/sgadd-informe.js', 'utf8');
  const e3 = [{ id: 'x', label: 'Equis', subs: [{ id: 'x.a', label: 'A' }, { id: 'x.b', label: 'B' }] }, { id: 'y', label: 'Ye', pbp: true, subs: [] }];
  const arbol = I.arbolInforme({ secciones: { x: true, y: false }, subs: { 'x.a': true, 'x.b': false } }, e3, { y: 'sin <la capa>' });
  check('el árbol: sección plegable, una casilla por card y el motivo del deshabilitado, escapado',
    /data-sec="x"/.test(arbol) && /data-sub="x\.a"[^>]*checked/.test(arbol) && !/data-sub="x\.b"[^>]*checked/.test(arbol)
    && /inf-abrir/.test(arbol) && /disabled/.test(arbol) && /sin &lt;la capa&gt;/.test(arbol) && !/<la capa>/.test(arbol));
  check('la casilla de sección tiene tercer estado', /indeterminate/.test(IN));
  check('y ofrece los atajos', /atajosVisibles\(\)\.map\(a => `<button type="button"[^`]*onclick="SGADD_INFORME\.atajo\('\$\{a\.id\}'\)"/.test(IN));
  const marca = (id, texto) => ({ getAttribute: () => id, textContent: texto, querySelector: () => null, querySelectorAll: () => [] });
  const vac = I.vaciosDe({ querySelectorAll: () => [marca('x.a', 'Tiene dato')] }, e3);
  check('lo que este equipo no tiene se deshabilita con su motivo', !vac['x.a'] && vac['x.b'] === 'sin datos de este equipo', vac);
  check('las ayudas de pantalla no van al papel, la lectura sí',
    I.sinAyudas('\n   Clic en cualquier fila para ver el detalle. Orden cronológico.').trim() === 'Orden cronológico.'
    && I.sinAyudas('Rating por 100. Tocá un encabezado para ordenar.') === 'Rating por 100. '
    && I.sinAyudas('Los que están en el gráfico: pasá el cursor por cualquiera.') === 'Los que están en el gráfico.'
    && I.sinAyudas('Gana el 60% de los clics.') === 'Gana el 60% de los clics.');
  check('la poda es UNA para las dos exportaciones: la de sgadd-ficha.js', /SGADD_FICHA\.podarHtml\(html, act\)/.test(IN) && /SGADD_FICHA\.podarDom\(raiz, act\)/.test(IN));
  const g = IN.slice(IN.indexOf('function generar()'), IN.indexOf('function limpiar()'));
  check('lo del play-by-play se poda DESPUÉS de montarlo y antes de embeber e imprimir',
    g.indexOf('montarPendientes(salida)') < g.indexOf('podarDom(salida, act)')
    && g.indexOf('podarDom(salida, act)') < g.indexOf("embeberImagenes('#informeSalida')")
    && g.indexOf("embeberImagenes('#informeSalida')") < g.indexOf('window.print()'));
  check('va en la tabla firmada (encabezado y pie en cada hoja)', /SGADD_UI\.inyectarPieDeHoja\('informeSalida'[,)]/.test(IN));
  check('un ítem deshabilitado dice por qué: el play-by-play no es «sin datos»', /sin la capa de play-by-play/.test(IN) && /sin datos de este equipo/.test(IN));
  check('«Cómo se calcula» se abre antes de imprimir: cerrado dejaba una hoja en blanco', /querySelectorAll\('details'\)\.forEach\(\(d\) => \{ d\.open = true; \}\)/.test(IN));
}

seccion('6 · El papel · sin hojas huérfanas (medido en el PDF real)');
{
  const css = fs.readFileSync('index.html', 'utf8');
  check('la SECCIÓN del informe se parte: una sección larga no salta entera dejando la hoja anterior vacía',
    /body\.modo-impresion #informeSalida \.informe-bloque \{ page-break-inside: auto; break-inside: auto; \}/.test(css));
  check('lo que no se parte es cada sub-card (salvo las del play-by-play, que traen sus piezas)',
    /#informeSalida \[data-bloque\]:not\(\[data-bloque\^="pbp"\]\) \[data-subcard\] \{\s*page-break-inside: avoid; break-inside: avoid;/.test(css));
  check('la ficha general y el insight siguen sin partirse', /\[data-bloque="ficha"\],\s*body\.modo-impresion #informeSalida \[data-bloque="insight"\] \{ page-break-inside: avoid/.test(css));
  check('la tabla de Partidos se parte por filas: el título ya no queda solo en una hoja',
    /\[data-bloque="partidos"\] table \{ page-break-inside: auto !important/.test(css));
  check('la pregunta de la sección no se despega de su primer bloque', /#informeSalida \.informe-pregunta \{ page-break-after: avoid/.test(css));
  check('los dos radares de 4 Factores van juntos', /\[data-subcard-de="equipo\.4factores\.radar-of equipo\.4factores\.radar-def"\] \{\s*page-break-inside: avoid/.test(css));
  check('el radar de la Personalidad entra en la hoja de la identidad: se comprimen sus aires y su caja',
    /\[data-subcard="equipo\.personalidad\.rasgos"\] > div \{ padding: 2mm 3mm !important; \}/.test(css)
    && /\[data-subcard="equipo\.personalidad\.radar"\] \.chart-box \{\s*height: 82mm !important/.test(css));
  check('«Cómo ataca» y «Dónde gana» siguen abriendo hoja (pedido del club)',
    (fs.readFileSync('js/sgadd-equipos.js', 'utf8').match(/data-hoja/g) || []).length === 3);
}

seccion('7 · Los canvas del informe no chocan con los de la pantalla (2026-12-05)');
{
  const tabAnt = global.equiposTab;
  global.equiposTab = (idx, e, tab) => (tab === 'general'
    ? '<div class="chart-box"><canvas id="chEvolucion"></canvas></div><div class="chart-box"><canvas id="chTermometro" class="x"></canvas></div>'
    : '<div>TAB ' + tab + '</div>');
  global.equiposTabDisponible = () => true;
  const idx = { liga: { n: 12 }, leer: () => ({ formateado: '1,0' }), ranking: () => null };
  const e = { clave: 'ATENAS A', nombre: 'ATENAS A', record: { ganados: 5, perdidos: 3 }, pj: 8 };
  const html = I.armar(idx, e, '', I.seleccionAtajo('completo', est));
  const ids = [...html.matchAll(/<canvas\b[^>]*?\sid="([^"]+)"/g)].map(m => m[1]);
  check('General aporta sus dos canvas', ids.length >= 2, ids.join(','));
  check('ningún <canvas id="ch..."> queda sin el prefijo del informe', !/<canvas\b[^>]*?\sid="ch/.test(html) && ids.every(i => i.indexOf(I.PREFIJO_CANVAS) === 0));
  check('chTermometro y chEvolucion salen prefijados', ids.includes('inf-chTermometro') && ids.includes('inf-chEvolucion'));
  check('prefijarCanvas no toca otros atributos ni otros ids', I.prefijarCanvas('<div id="a"></div><canvas class="c" id="z"></canvas>', 'p-') === '<div id="a"></div><canvas class="c" id="p-z"></canvas>');
  const IN = fs.readFileSync('js/sgadd-informe.js', 'utf8');
  const cuerpoArmar = IN.slice(IN.indexOf('function armar('), IN.indexOf('/* `SECCIONES`'));
  check('armar encola con SGADD_CHARTS.conPrefijo (ficha general y tabs) y prefija el HTML final',
    /SGADD_CHARTS\.conPrefijo\(PREFIJO_CANVAS/.test(IN) && /conCharts\(\(\) => fichaGeneral/.test(cuerpoArmar)
    && /conCharts\(\(\) => sinPartidoAbierto\(\(\) => comoHoja\(\(\) => equiposTab/.test(cuerpoArmar) && /return prefijarCanvas\(bloques\.join\(''\), PREFIJO_CANVAS\)/.test(cuerpoArmar));
  global.equiposTab = tabAnt;
}

seccion('8 · Personalidad abre hoja en el papel');
{
  const css = fs.readFileSync('index.html', 'utf8');
  check('existe el salto antes de data-bloque="personalidad" dentro de modo-impresion',
    /body\.modo-impresion #informeSalida \.informe-bloque\[data-bloque="personalidad"\] \{\s*break-before: page; page-break-before: always;/.test(css));
  check('pegada a la portada no deja una hoja casi vacía',
    /\.informe-cabecera \+ \.informe-bloque\[data-bloque="personalidad"\] \{\s*break-before: auto/.test(css));
}

seccion('9 · El papel del informe replica la grilla de pantalla (v408)');
{
  const css = fs.readFileSync('index.html', 'utf8');
  const raiz = 'body\\.modo-impresion #informeSalida';
  const R = (cls, n) => new RegExp(raiz + ' \\.' + cls + '.:grid-cols-' + n + ' \\{ display: grid !important; grid-template-columns: repeat\\(' + n + ', minmax').test(css);
  check('md:grid-cols-2, lg:grid-cols-2 y xl:grid-cols-2 tienen sus columnas en el informe', R('md', 2) && R('lg', 2) && R('xl', 2));
  check('sm:grid-cols-3 y lg:grid-cols-4 también', R('sm', 3) && R('lg', 4));
  check('el informe ya NO aplana .lg:grid-cols-2 sin data-hoja',
    !/#informeSalida \.lg.:grid-cols-2 \{ display: block/.test(css) && !/#informeSalida \.lg.:grid-cols-2 > \* \+ \*/.test(css));
  check('sigue aplanando la grilla que contiene un data-hoja',
    /#informeSalida \.grid:has\(> \[data-hoja\]\) \{\s*display: block !important;/.test(css));
  check('.uni-cards (2), .rend-grid (2) y .concl-ejes (3) van en columnas en @media print (valen también en el informe)',
    /\.uni-cards \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important/.test(css)
    && /\.rend-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important/.test(css)
    && /\.concl-ejes \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important/.test(css));
  check('las cards hijas no se parten, salvo las tablas de Partidos (punto 65)',
    new RegExp(raiz + ' \\[class\\*="lg:grid-cols-"\\] > \\*').test(css)
    && /\[data-bloque="partidos"\] \[class\*="grid-cols-"\] > \* \{\s*page-break-inside: auto !important/.test(css));
}

seccion('10 · La racha («Últimos 4 partidos») va en la ficha del PDF (v409)');
{
  const css = fs.readFileSync('index.html', 'utf8');
  const idx = { liga: { n: 12 }, leer: () => ({ formateado: '1,0' }), ranking: () => null };
  const e = { clave: 'ATENAS A', nombre: 'ATENAS A', record: { ganados: 5, perdidos: 3 }, pj: 8 };
  const FORMA = '<div class="rend-raiz"><div class="rend-ficha rend-t-aviso" data-forma-cabecera>ULTIMOS 4 PARTIDOS</div></div>';
  global.equiposTabDisponible = () => true;
  global.equiposTab = (i, eq, tab) => '<div>TAB ' + tab + '</div>';
  global.equiposFormaCabecera = () => FORMA;
  const s = I.seleccionPorDefecto(est);
  const html = I.armar(idx, e, '', s);
  const m = html.match(/<div data-subcard="equipo\.ficha\.kpis">([\s\S]*?data-forma-cabecera[\s\S]*?)<\/div><\/div><\/div>/);
  check('la ficha del informe imprime la línea de forma', /data-forma-cabecera/.test(html));
  check('y va DENTRO de la sub-card equipo.ficha.kpis, después de los indicadores', !!m && m[1].indexOf('class="kpi"') !== -1 && m[1].indexOf('class="kpi"') < m[1].indexOf('data-forma-cabecera'));
  s.subs['equipo.ficha.kpis'] = false;
  check('al desmarcar los indicadores la línea se va con ellos (poda)', !/data-forma-cabecera/.test(I.armar(idx, e, '', s)));
  global.equiposFormaCabecera = () => '<div data-forma-cabecera data-forma-vacia>Calculando…</div>';
  const vacia = I.armar(idx, e, '', I.seleccionPorDefecto(est));
  check('sin forma calculada no se imprime «Calculando…» en papel', !/data-forma-cabecera|Calculando/.test(vacia) && /class="kpi"/.test(vacia));
  delete global.equiposFormaCabecera;
  check('sin la función (módulo no cargado) el informe sigue armando', /class="kpi"/.test(I.armar(idx, e, '', I.seleccionPorDefecto(est))));
  check('el CSS de impresión fuerza los colores exactos de la línea', /#informeSalida \[data-forma-cabecera\],\s*body\.modo-impresion #informeSalida \[data-forma-cabecera\] \* \{\s*-webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;/.test(css));
  check('texto oscuro, sin partirse', /#informeSalida \[data-forma-cabecera\] \{\s*color: #111 !important; break-inside: avoid !important/.test(css));
  check('sin el subrayado punteado del disparador en papel', /\[data-forma-cabecera\] \.forma-trigger \{ text-decoration: none !important/.test(css));
}

seccion('11 · Lo deshabilitado no va, «Preparando…» y la matriz al final (punto 195)');
{
  const e3 = [{ id: 'x', subs: [{ id: 'x.a' }, { id: 'x.b' }] }, { id: 'insight', subs: [] }];
  const recordada = { secciones: { x: true, insight: true }, subs: { 'x.a': true, 'x.b': true } };
  const copia = I.paraImprimir(recordada, ['x.b', 'insight']);
  check('lo deshabilitado sale en false en la copia', copia.subs['x.a'] && !copia.subs['x.b'] && !copia.secciones.insight && !I.seccionEntra(e3[1], copia));
  check('y la recordada queda como estaba', recordada.subs['x.b'] && recordada.secciones.insight);
  check('con la sección entera deshabilitada no entra', !I.seccionEntra(e3[0], I.paraImprimir(recordada, ['x', 'x.a', 'x.b'])));
  const boton = {}, linea = {};
  const modal = { dataset: { preparando: '1' }, querySelectorAll: () => [{ querySelectorAll: () => [], querySelector: () => ({ checked: true }) }],
    querySelector: s => (s === '[data-inf-generar]' ? boton : linea) };
  modal.querySelectorAll = () => [{ querySelectorAll: () => [], querySelector: () => ({ checked: true, disabled: false }) }];
  I.sincronizarArbol(modal);
  check('mientras la sonda trabaja no se puede generar', boton.disabled === true && boton.textContent === 'Preparando…');
  delete modal.dataset.preparando;
  I.sincronizarArbol(modal);
  check('y después sí', boton.disabled === false && boton.textContent === 'Generar');
  const IN = fs.readFileSync('js/sgadd-informe.js', 'utf8');
  check('generar imprime la copia, y lo vacío se poda con su encabezado',
    /const sel = paraImprimir\(/.test(IN) && /armar\(idx, e, rival, sel\)/.test(IN) && /Object\.keys\(vaciosDe\(salida, est\)\)\.forEach\(\(id\) => \{ act\[id\] = false; \}\)/.test(IN));
  check('el aviso se ve hasta que abre la impresión', /aviso\(true\);/.test(IN) && IN.indexOf('aviso(false);\n      window.print()') !== IN.indexOf('window.print()') && /aviso\(false\);\s*window\.print\(\);/.test(IN));
  check('«Insight clave» sin patrón se deshabilita con su motivo', /m\.insight = m\['equipo\.personalidad\.insight'\] = MOTIVO_SIN_PATRON/.test(IN));
  check('en papel la matriz va al final del Diagnóstico', /card\.insertBefore\(matriz, card\.querySelector\(':scope > details'\)\)/.test(IN));
}

/* Punto 196 · el informe de una cuenta sin la capa. */
{
  const antes = global.SGADD_PBP;
  let capa = true;
  global.SGADD_PBP = { activa: () => capa };
  const ids = () => I.estructuraVisible().map(x => x.id);
  check('CON la capa: Quintetos y Mapa de tiro, y ninguna de box score', ids().indexOf('pbp') !== -1 && ids().indexOf('plantel') !== -1 && ids().indexOf('tiro') === -1, ids());
  const subsCapa = I.estructuraVisible().find(x => x.id === 'diagnostico').subs.length;
  capa = false;
  check('SIN la capa: Tiro en su lugar y los minutos en Plantel', ids().indexOf('plantel') !== -1 && ids().indexOf('rotacion') === -1 && ids().indexOf('tiro') !== -1 && ids().indexOf('pbp') === -1 && ids().indexOf('pbp-tiro') === -1, ids());
  const diag = I.estructuraVisible().find(x => x.id === 'diagnostico').subs;
  check('y las piezas de la capa del Diagnóstico no se listan', diag.length === subsCapa - 3 && diag.every(s => !s.pbp), diag.length);
  check('los atajos son «Solo Tiro» y «Solo Plantel»', Object.values(I.atajosVisibles()).length > 0 && /Solo Tiro/.test(JSON.stringify(I.atajosVisibles())) && /Solo Plantel/.test(JSON.stringify(I.atajosVisibles())), I.atajosVisibles());
  global.SGADD_PBP = antes;
}

console.log('\n' + (mal ? '✗ HAY FALLAS   ' : '✓ TODO OK   ') + ok + ' pasaron, ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
