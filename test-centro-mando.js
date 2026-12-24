/* =====================================================================
   test-centro-mando.js · centro-mando/motor.js y su servidor local

   Lo que se fija: las propuestas salen de lo que arma el generador y no
   de un número propio, una pieza sin datos se muestra sin datos, el
   play-by-play no se presta entre ligas, el aprendizaje reordena sin
   filtrar y no opina con menos de tres publicaciones, y el servidor
   escucha solo en la máquina local.

   Corre sobre el snapshot de la demo, igual que test-contenido.js.
   ===================================================================== */
'use strict';

const fs = require('fs');
const NL = '\n';
let ok = 0, fail = 0;
const check = (n, c, d) => {
  if (c) { ok++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + (d !== undefined ? '  → ' + d : '')); }
};
const titulo = (t) => console.log(NL + t + NL + '─'.repeat(70));

const SGADD = require('./js/sgadd-core.js');
const DEMO = require('./js/sgadd-demo.js');
const GC = require('./generar-contenido.js');
/* El servidor escribe la bandeja, la cola y el historial: en los tests van
   a una carpeta temporal, nunca a contenido/. Y sin clave: la IA se ejerce
   con un cliente simulado. */
const DATOS_TMP = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'cm-'));
process.env.CENTRO_MANDO_DATOS = DATOS_TMP;
/* Ningún test puede levantar un «claude -p» de verdad ni gastar del plan. */
process.env.CENTRO_MANDO_MOTOR = 'no';
delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
const M = require('./centro-mando/motor.js');

const hojas = DEMO.rehidratar(require('./demo/datos-demo.json'));
/* La demo ya llama «JUGADOR 45» a su gente, que es el rótulo que pone la
   anonimización: se renombran para que una fuga se pueda ver (igual que
   en test-contenido.js). Las filas TIPO no llevan número y no se tocan. */
Object.keys(hojas).forEach((h) => hojas[h].filas.forEach((fila) => Object.keys(fila).forEach((k) => {
  if (typeof fila[k] !== 'string') return;
  fila[k] = fila[k].replace(/JUGADOR (\d+)/g, 'PEREZ$1, JUAN').replace(/EQUIPO (\d+)/g, 'CLUB$1 ATLETICO');
})));
const idx = SGADD.construirIndice(hojas, { fase: 'REGULAR', torneo: SGADD.TORNEO_TOTAL });

/* -------------------------------------------------------------------- */
titulo('El catálogo de piezas');
{
  check('cada receta del generador tiene su ficha, y al revés',
    Object.keys(GC.RECETAS).sort().join() === Object.keys(M.PIEZAS).sort().join());
  check('las de libro son carruseles y las de play-by-play, reels',
    Object.keys(GC.RECETAS).every((id) => (GC.RECETAS[id].fuente === 'pbp') === (M.PIEZAS[id].formato === 'reel')));
  check('todo eje declarado tiene nombre', Object.keys(M.PIEZAS).every((id) => !!M.EJES[M.PIEZAS[id].eje]));
  check('adentro de un formato, un eje nombra UNA pieza',
    ['carrusel', 'reel'].every((f) => { const e = M.piezasPara(f).map((id) => M.PIEZAS[id].eje); return new Set(e).size === e.length; }));
  check('un eje filtra', M.piezasPara('carrusel', 'falta').join() === 'CR-03' && M.piezasPara('reel', 'falta').length === 0);

  const o = M.opciones(GC.LIGAS);
  check('las opciones no llevan club, categoría ni carpeta', !/reconquista|deportivo-primera|conferencia-norte|jujuy/.test(JSON.stringify(o.ligas)));
  check('dicen qué zona tiene play-by-play', o.ligas.find((l) => l.id === 'apb').zonas.every((z) => z.pbp === false) &&
    o.ligas.find((l) => l.id === 'lab25').zonas[0].pbp === true);
}

/* -------------------------------------------------------------------- */
titulo('Qué formato se puede pedir');
{
  const apb = GC.LIGAS.apb, lnb = GC.LIGAS.lnb;
  check('un reel de APdeB se rechaza con el motivo literal', M.motivoSinFormato('reel', apb, apb.zonas.b) === GC.SIN_PBP);
  check('un reel de una liga con play-by-play pasa', M.motivoSinFormato('reel', lnb, lnb.zonas.unica) === null);
  check('las Stories solo salen de una liga con nombres', /solo se publican de APdeB/.test(M.motivoSinFormato('stories', lnb, lnb.zonas.unica)) &&
    M.motivoSinFormato('stories', apb, apb.zonas.a) === null);
  check('un carrusel se puede pedir de cualquiera', Object.keys(GC.LIGAS).every((l) => M.motivoSinFormato('carrusel', GC.LIGAS[l], {}) === null));
  check('un formato que no existe se rechaza', !!M.motivoSinFormato('tiktok', apb, apb.zonas.a));
}

/* -------------------------------------------------------------------- */
titulo('Los ganchos');
{
  const g = M.ganchos('El titular', 'Primer dato de 7 equipos. Segundo dato.', ['Portada', '¿Con qué vara medís? + demo']);
  check('salen tres, uno por estilo', g.map((x) => x.estilo).join() === 'dato,titular,pregunta');
  check('el de dato es la PRIMERA oración del dato', g[0].texto === 'Primer dato de 7 equipos.');
  check('la pregunta sale del guion, sin el resto de la línea', g[2].texto === '¿Con qué vara medís?');
  check('sin pregunta en el guion, ese estilo no se inventa', M.ganchos('T', 'D.', ['Portada']).length === 2);
  check('dos ganchos iguales no se repiten', M.ganchos('Igual.', 'Igual.', []).length === 1);

  const n2 = GC.nivel2(idx, [], { nivel: 'LIGA_ARGENTINA' });
  const props = n2.piezas.map(M.deReceta);
  const conDatos = props.filter((p) => p.ok);
  check('hay propuestas con datos', conDatos.length >= 3, conDatos.length);
  const numeros = (t) => String(t).match(/\d+(?:[.,]\d+)?/g) || [];
  check('NINGÚN gancho trae un número que no esté en la receta', conDatos.every((p) => {
    const r = n2.piezas.find((x) => x.id === p.id), fuente = [r.titulo, r.dato].concat(r.guion).join(' ');
    return p.ganchos.every((gg) => numeros(gg.texto).every((n) => fuente.indexOf(n) !== -1));
  }));
  check('la propuesta lleva los datos de la receta sin tocarlos',
    conDatos.every((p) => JSON.stringify(p.datos) === JSON.stringify(n2.piezas.find((x) => x.id === p.id).datos)));
  const sin = props.filter((p) => !p.ok);
  check('las de play-by-play, sin paquetes, quedan SIN DATOS y con el motivo',
    sin.filter((p) => p.formato === 'reel').length === 4 && sin.filter((p) => p.formato === 'reel').every((p) => p.avisos[0] === GC.SIN_PBP && !p.ganchos));
}

/* -------------------------------------------------------------------- */
titulo('El Nivel 1');
{
  const pq = GC.paquete(idx, { torneo: 'TORNEO', zona: 'ZONA X' });
  const st = M.propuestas({ nivel1: pq }, { formato: 'stories' });
  check('las Stories son UNA propuesta con sus placas', st.length === 1 && st[0].id === 'STORIES' && st[0].datos.placas.length === pq.stories.placas.length);
  const fd = M.propuestas({ nivel1: pq }, { formato: 'feed' });
  check('el feed trae la elegida y las alternativas', fd.length === 1 + pq.feed.alternativas.length && fd[0].id === pq.feed.elegida);
  check('la elegida lo dice', /mayor contraste/.test(fd[0].avisos[0]) && fd.slice(1).every((p) => !p.avisos.length));
  check('cada posteo de feed tiene eje', fd.every((p) => !!M.EJES[p.eje]));
  const soloTiro = M.propuestas({ nivel1: pq }, { formato: 'feed', eje: 'tiro' });
  check('el eje filtra el feed', soloTiro.length > 0 && soloTiro.length < fd.length && soloTiro.every((p) => p.eje === 'tiro'));
  check('pedir Stories no arrastra el feed, ni al revés', st.every((p) => p.formato === 'stories') && fd.every((p) => p.formato === 'feed'));
}

/* -------------------------------------------------------------------- */
titulo('El aprendizaje');
{
  const r = (o) => Object.assign({ pieza: 'CR-01', formato: 'carrusel', estilo: 'dato', alcance: 1000, guardados: 0, compartidos: 0, comentarios: 0, likes: 0 }, o);
  check('el puntaje pondera compartidos > guardados > comentarios > me gusta',
    M.puntaje(r({ compartidos: 10 })) === 4 && M.puntaje(r({ guardados: 10 })) === 3 && M.puntaje(r({ comentarios: 10 })) === 2 && M.puntaje(r({ likes: 10 })) === 1);
  check('sin alcance no hay puntaje', M.puntaje(r({ alcance: 0 })) === null && M.puntaje(null) === null);

  check('sin publicaciones, todo pesa 1', M.ponderaciones([]).publicaciones === 0 && Object.keys(M.ponderaciones([]).formato).length === 0);
  const dos = M.ponderaciones([r({ guardados: 90 }), r({ guardados: 90 }), r({ formato: 'reel', pieza: 'RL-01', guardados: 1 })]);
  check('con menos de tres publicaciones un grupo NO opina', dos.formato.carrusel.confiable === false && dos.formato.carrusel.peso === 1 && dos.formato.reel.peso === 1);

  const regs = [1, 2, 3].map(() => r({ estilo: 'pregunta', guardados: 60 })).concat([1, 2, 3].map(() => r({ formato: 'reel', pieza: 'RL-01', estilo: 'dato', guardados: 10 })));
  const w = M.ponderaciones(regs);
  check('con tres, el que rinde más pesa más que 1 y el otro menos', w.formato.carrusel.peso > 1 && w.formato.reel.peso < 1 && w.estilo.pregunta.peso > w.estilo.dato.peso);
  check('el peso queda acotado', [50, 500, 5000].every((g) => {
    const x = M.ponderaciones([1, 2, 3].map(() => r({ guardados: g })).concat([1, 2, 3].map(() => r({ formato: 'reel', guardados: 1 }))));
    return x.formato.carrusel.peso <= M.TECHO && x.formato.reel.peso >= M.PISO;
  }));

  const props = [
    { id: 'RL-01', ok: true, formato: 'reel', ganchos: [{ estilo: 'dato', texto: 'a' }, { estilo: 'pregunta', texto: 'b' }] },
    { id: 'RL-09', ok: false, formato: 'reel', avisos: ['x'] },
    { id: 'CR-01', ok: true, formato: 'carrusel', ganchos: [{ estilo: 'dato', texto: 'a' }, { estilo: 'pregunta', texto: 'b' }] },
  ];
  const sinApr = M.ordenar(props, M.ponderaciones([]));
  check('sin aprendizaje, el orden es el del generador', sinApr.map((p) => p.id).join() === 'RL-01,CR-01,RL-09' && sinApr[0].ganchos[0].estilo === 'dato');
  const conApr = M.ordenar(props, w);
  check('con aprendizaje, sube el formato que rindió', conApr.map((p) => p.id).join() === 'CR-01,RL-01,RL-09');
  check('y adentro, el estilo de gancho que rindió', conApr[0].ganchos[0].estilo === 'pregunta');
  check('reordena, NO filtra: no se pierde ninguna', conApr.length === props.length);
  check('la que no tiene datos va última, siempre', conApr[2].ok === false && sinApr[2].ok === false);
  check('no muta lo que recibe', props[0].ganchos[0].estilo === 'dato' && !('peso' in props[0]));

  check('un registro bueno pasa', M.normalizarRegistro({ pieza: 'cr-01', formato: 'carrusel', estilo: 'dato', alcance: '1200', guardados: '30' }).registro.pieza === 'CR-01');
  const mal = (o) => M.normalizarRegistro(Object.assign({ pieza: 'CR-01', formato: 'carrusel', alcance: 100 }, o));
  check('sin alcance se rechaza', mal({ alcance: 0 }).ok === false && /alcance/.test(mal({ alcance: '' }).error));
  check('un formato o un estilo inventados se rechazan', mal({ formato: 'tiktok' }).ok === false && mal({ estilo: 'gritado' }).ok === false);
  check('un número negativo o con letras se rechaza', mal({ guardados: -1 }).ok === false && mal({ likes: 'muchos' }).ok === false);
  check('lo que no se carga vale cero, no nulo', mal({}).registro.compartidos === 0);
  check('no guarda campos de más', !('basura' in mal({ basura: 1 }).registro));
}

/* -------------------------------------------------------------------- */
titulo('La exportación');
{
  const p = { id: 'CR-01', ok: true, formato: 'carrusel', formatoLabel: 'Carrusel 3:4', titulo: 'Título <b>', dato: 'Dato & más', guion: ['Uno', 'Dos <script>'] };
  const h = M.placasHtml(p, 'Mi "gancho"', 'Contexto a mano');
  check('gancho, cierre y la placa de contexto', (h.match(/data-document-role="page"/g) || []).length === 3);
  check('todo lo que entra se escapa', h.indexOf('<script>') === -1 && h.indexOf('Título <b>') === -1 && h.indexOf('&quot;gancho&quot;') !== -1);
  check('las imágenes van por URL pública, no en data URI', !/data:image/.test(h) && /https:\/\/motorstats\.ar/.test(h));
  check('el carrusel es 3:4 y el reel 9:16', /height:1350px/.test(h) && /height:1920px/.test(M.placasHtml(Object.assign({}, p, { formato: 'reel' }))));
  check('sin contexto no hay placa de contexto', (M.placasHtml(p, 'g').match(/data-document-role="page"/g) || []).length === 2);
  const md = M.resumenMd(p, 'Gancho elegido', 'Contexto');
  check('el resumen dice el gancho elegido y que el contexto es manual', /\*\*Gancho:\*\* Gancho elegido/.test(md) && /cargado a mano/.test(md));
}

/* -------------------------------------------------------------------- */
titulo('El servidor local y el generador');
{
  const src = fs.readFileSync('centro-mando/servidor.js', 'utf8');
  const codigo = src.replace(/\/\*[\s\S]*?\*\//g, '');
  check('escucha SOLO en 127.0.0.1', /\.listen\(PUERTO, '127\.0\.0\.1'/.test(codigo) && !/0\.0\.0\.0/.test(codigo));
  check('arma las piezas por el camino que verifica el anonimato', /GC\.armarNivel2\(/.test(codigo) && /GC\.armarNivel1\(/.test(codigo) &&
    !/GC\.nivel2\(|GC\.paquete\(/.test(codigo));
  check('no calcula: no lee el núcleo ni los motores', !/sgadd-core|sgadd-scouting|sgadd-jugadores/.test(codigo));
  check('todo lo que escribe va a contenido/', (codigo.match(/path\.join\(RAIZ, '([^']+)'/g) || []).every((m) => /'contenido'/.test(m)));
  check('el servidor no llama a nadie por su cuenta: la única salida es el módulo de agentes', !/fetch\(|https?:\/\/(?!127\.0\.0\.1)/.test(codigo) && /require\('\.\/llm\.js'\)/.test(codigo));

  const gc = fs.readFileSync('generar-contenido.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const cuerpo = (n) => { const a = gc.indexOf('function ' + n + '('); return gc.slice(a, gc.indexOf('\nfunction ', a + 10)); };
  check('`armarNivel2` anonimiza y verifica antes de devolver', cuerpo('armarNivel2').indexOf('verificarAnonimo(') !== -1 &&
    cuerpo('armarNivel2').indexOf('verificarAnonimo(') < cuerpo('armarNivel2').lastIndexOf('return n2'));
  check('`armarNivel1` también', /anonimizar\(pq\);\s*verificarAnonimo\(/.test(cuerpo('armarNivel1')));
  check('la línea de comandos usa esas mismas dos', /armarNivel1\(args, p, idx\)/.test(cuerpo('principal')) && /armarNivel2\(args, p, idx\)/.test(cuerpo('escribirNivel2')));

  /* El armado en memoria, ejercido: anónimo y sin play-by-play ajeno. */
  const p = GC.resolverPedido({ liga: 'apb', zona: 'b' });
  const previo = process.env.MOTORSTATS_INGESTION;
  process.env.MOTORSTATS_INGESTION = __dirname + '/no-existe';
  const n2 = GC.armarNivel2({ piezas: 'CR-01,RL-01' }, p, idx);
  if (previo === undefined) delete process.env.MOTORSTATS_INGESTION; else process.env.MOTORSTATS_INGESTION = previo;
  check('el Nivel 2 en memoria sale anónimo', n2.anonimo === true);
  check('y su reel de APdeB, sin datos de PBP', n2.piezas[1].ok === false && n2.piezas[1].avisos[0] === GC.SIN_PBP);

  const html = fs.readFileSync('centro-mando/index.html', 'utf8');
  check('la página no se indexa', /name="robots" content="noindex/.test(html));
  check('y no trae un sheetId ni un mail', !/[A-Za-z0-9_-]{40,}/.test(html.replace(/https?:\/\/\S+/g, '')) && !/@gmail/.test(html));
}

/* -------------------------------------------------------------------- */
titulo('Destacadas de la fecha, el visor y la aprobación');
{
  const pq = GC.paquete(idx, { torneo: 'TORNEO', zona: 'ZONA X' });
  const n2 = GC.nivel2(idx, [], { nivel: 'LIGA_ARGENTINA' });
  const auto = M.propuestas({ nivel1: pq, nivel2: n2 }, { formato: M.AUTO, stories: true });
  const feeds = auto.filter((p) => p.formato === 'feed');
  const conAnomalia = [pq.feed.posteo].concat(pq.feed.alternativas).filter((x) => x.contraste > 0).length;
  check('«destacadas» junta Nivel 1 y Nivel 2', auto.some((p) => p.formato === 'carrusel') && auto.some((p) => p.id === 'STORIES'));
  check('del feed entra SOLO el que encontró una anomalía', feeds.length === conAnomalia && feeds.length < 1 + pq.feed.alternativas.length, feeds.length + ' de ' + (1 + pq.feed.alternativas.length));
  check('y van del mayor contraste al menor', feeds.every((p, i) => !i || feeds[i - 1].muestra.contraste >= p.muestra.contraste));
  check('una liga sin nombres no recibe Stories en «destacadas»', !M.propuestas({ nivel1: pq, nivel2: n2 }, { formato: M.AUTO, stories: false }).some((p) => p.id === 'STORIES'));
  check('las diez piezas de Nivel 2 están, con o sin datos', auto.filter((p) => M.PIEZAS[p.id]).length === 10);
  check('«destacadas» se ofrece primero y no es un formato de publicación', M.opciones(GC.LIGAS).formatos[0].id === M.AUTO && !M.FORMATOS[M.AUTO]);

  const p = auto.find((x) => x.ok && x.formato === 'carrusel');
  const t0 = new Date('2026-10-12T15:00:00Z');
  const reg = M.registroDeAprobacion(p, p.ganchos[0], 'apb-b', t0);
  check('aprobar anota pieza, formato, estilo y gancho', reg.pieza === p.id && reg.formato === 'carrusel' && reg.estilo === p.ganchos[0].estilo && reg.gancho === p.ganchos[0].texto && reg.estado === 'aprobada');
  check('la fecha es la del día LOCAL, también de noche', M.registroDeAprobacion(p, null, 'x', new Date(2026, 9, 12, 22, 30)).fecha === '2026-10-12' && M.diaLocal(new Date(2026, 0, 5, 23, 59)) === '2026-01-05');
  check('ni el motor ni el servidor fechan con toISOString', [fs.readFileSync('centro-mando/motor.js', 'utf8'), fs.readFileSync('centro-mando/servidor.js', 'utf8')].every((x) => x.indexOf('toISOString().slice(0, 10)') === -1));
  check('y NO inventa métricas', !('alcance' in reg) && !('guardados' in reg) && !('likes' in reg));
  check('una aprobada sin métricas no mueve las ponderaciones', M.ponderaciones([reg, reg, reg]).publicaciones === 0);
  const med = M.medir([reg], reg.id, { alcance: 2000, guardados: 40, pieza: 'OTRA', formato: 'reel' });
  check('cargarle las métricas la vuelve «medida»', med.ok && med.registros[0].estado === 'medida' && med.registros[0].alcance === 2000 && M.puntaje(med.registros[0]) === 6);
  check('sin dejar cambiarle la pieza ni el formato', med.registros[0].pieza === p.id && med.registros[0].formato === 'carrusel' && med.registros[0].id === reg.id);
  check('no muta el historial que recibe', !('alcance' in reg));
  check('medir sin alcance, o una que no está, se rechaza', M.medir([reg], reg.id, { alcance: 0 }).ok === false && M.medir([reg], 'no-esta', { alcance: 10 }).ok === false);

  const S = require('./centro-mando/servidor.js');
  const st = auto.find((x) => x.id === 'STORIES');
  const v1 = S.placas(p, p.ganchos[0], ''), v2 = S.placas(p, p.ganchos[1], '');
  check('el visor recibe una página por placa', (v1.html.match(/data-document-role="page"/g) || []).length === M.placasDe(p).length && M.placasDe(p).length === p.guion.length && v1.plantilla === 'generica');
  check('cambiar el gancho cambia la portada', v1.html !== v2.html && /<h1 class="\w+">/.test(v1.html));
  check('las Stories anónimas no usan la plantilla con nombres', S.placas(Object.assign({}, st, { datos: Object.assign({}, st.datos, { anonimo: true }) }), null, '').plantilla === 'generica');
  check('una propuesta sin datos no tiene placas', (() => { try { S.placas({ id: 'RL-01', ok: false }); return false; } catch (e) { return /sin|No hay/.test(e.message); } })());

  const src = fs.readFileSync('centro-mando/servidor.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const aprobar = src.slice(src.indexOf('function aprobar('), src.indexOf('function registrar('));
  check('aprobar escribe con el MISMO html que muestra el visor', /const pl = placas\(p, x\.gancho, x\.contexto\)/.test(aprobar) && /escribir\('\.html', pl\.html\)/.test(aprobar));
  check('aprobar anota el historial y la cola', /registroDeAprobacion\(/.test(aprobar) && /escribirLista\(APRENDIZAJE/.test(aprobar) && /escribirLista\(COLA/.test(aprobar));
  check('el servidor no tiene credencial ni llamada a Canva', !/canva\.com|CANVA_|api\.instagram|graph\.facebook/i.test(src));

  const html = fs.readFileSync('centro-mando/index.html', 'utf8');
  check('la página tiene el visor adentro de cada propuesta, aislado', /class="visor"/.test(html) && /<iframe[^>]* sandbox>/.test(html) && /srcdoc = /.test(html));
  check('elegir liga o zona carga la pestaña abierta sin tocar un botón', /addEventListener\('change', cambioDeZona\)/.test(html) && (() => { const i = html.indexOf('function cambioDeZona()'); return i !== -1 && html.slice(i, html.indexOf('\n}', i)).indexOf('cargarTab(true)') !== -1; })());
  check('una respuesta vieja no pisa a la nueva, en las tres pestañas', ['turnoB', 'turnoX', 'turnoM'].every((t) => html.indexOf('if (yo !== ' + t + ') return;') !== -1));
  check('la página dice que la importación a Canva no sale de ella', /La importación no sale de esta página/.test(html) && /esta página no lee Instagram/.test(html));
}

/* -------------------------------------------------------------------- */
titulo('El Explorador táctico');
{
  const E = require('./centro-mando/explorador.js');
  const o = E.opciones();
  check('los cuatro niveles', Object.keys(o.niveles).join() === 'jugadores,equipos,zonas,partidos');
  check('lo que no está en ningún libro se DICE y no se ofrece', o.noDisponibles.some((x) => /tras pérdida/.test(x)) &&
    !Object.keys(o.metricas).some((n) => o.metricas[n].some((m) => /p[eé]rdida/i.test(m.nombre) && /tras/i.test(m.nombre))));

  /* El ejemplo del pedido: los mejores de tres con menos de 15 minutos. */
  const q = { metricas: ['T3%', 'MIN'], orden: 'T3%', condiciones: [{ metrica: 'MIN', op: '<', valor: 15 }, { metrica: 'T3I', op: '>=', valor: 1 }], top: 5 };
  const r = E.explorar(idx, 'jugadores', q);
  const todos = idx.liga.jugadores;
  const aMano = todos.filter((j) => typeof j['T3%'] === 'number' && typeof j.MIN === 'number' && typeof j.T3I === 'number' && j.MIN < 15 && j.T3I >= 1);
  check('cuenta los que cumplen igual que contándolos a mano', r.cumplen === aMano.length && r.universo === todos.length, r.cumplen + ' vs ' + aMano.length);
  check('todas las filas cumplen las condiciones', r.filas.every((f) => f.valores.MIN < 15 && f.valores.T3I >= 1));
  check('van de mayor a menor por la métrica de orden', r.filas.every((f, i, a) => !i || a[i - 1].valores['T3%'] >= f.valores['T3%']));
  check('el primero es el máximo de los que cumplen', r.filas[0].valores['T3%'] === Math.max.apply(null, aMano.map((j) => j['T3%'])));
  check('el porcentaje no viaja solo: T3I entra a las columnas aunque no se haya marcado', r.columnas.map((c) => c.id).join() === 'T3%,T3I,MIN');
  check('toda efectividad de la tabla lleva su volumen en la columna de al lado, no solo la que ordena', (() => {
    const x = E.explorar(idx, 'jugadores', { metricas: ['PTS', 'eFG%', 'T3%', 'PePP%'], orden: 'PTS' }).columnas;
    return x.map((c) => c.id).join() === 'PTS,eFG%,TCI,T3%,T3I,PePP%,PLAYS' && x.find((c) => c.id === 'TCI').volumenDe.join() === 'eFG%' && x.find((c) => c.id === 'PTS').volumenDe.length === 0;
  })());
  check('si el volumen ya estaba pedido, no se repite', E.explorar(idx, 'jugadores', { metricas: ['T3I', 'T3%'], orden: 'T3%' }).columnas.map((c) => c.id).join() === 'T3I,T3%');
  check('entre zonas el volumen no se cuela como una «diferencia»', E.zonas([{ id: 'a', label: 'A', idx }, { id: 'b', label: 'B', idx }], { metricas: ['PACE', 'eFG%', 'PePP%'], orden: 'PACE' }).diferencias.every((d) => ['TCI', 'PLAYS'].indexOf(d.metrica) === -1));
  check('el valor es el del libro, sin tocar', r.filas.every((f) => { const j = todos.find((x) => x.NOMBRES === f.jugador); return j && j['T3%'] === f.valores['T3%']; }));
  check('el que no tiene el dato queda afuera y se cuenta', r.sinDato === todos.filter((j) => typeof j['T3%'] !== 'number' || typeof j.MIN !== 'number' || typeof j.T3I !== 'number').length && r.sinDato > 0);
  check('respeta el tope', r.filas.length === 5 && E.explorar(idx, 'jugadores', { top: 999 }).filas.length === 50);
  check('un porcentaje se compara como se escribe: 35 es 35 %', E.explorar(idx, 'jugadores', { metricas: ['T3%'], condiciones: [{ metrica: 'T3%', op: '>=', valor: 35 }], top: 50 }).filas.every((f) => f.valores['T3%'] >= 0.35));
  check('una métrica que no es de ese nivel se descarta', E.pedido('equipos', { metricas: ['USG%', 'PACE'] }).columnas.join() === 'PACE');
  check('una condición sin valor o con operador inventado se descarta', E.pedido('jugadores', { condiciones: [{ metrica: 'MIN', op: '<', valor: '' }, { metrica: 'MIN', op: '!=', valor: 3 }] }).condiciones.length === 0);
  check('un nivel que no existe se rechaza', (() => { try { E.explorar(idx, 'arbitros', {}); return false; } catch (e) { return true; } })());

  const eq = E.explorar(idx, 'equipos', { metricas: ['RTNG DEF', 'RTNG OFF'], orden: 'RTNG DEF', top: 3 });
  check('equipos · una métrica invertida ordena «el mejor primero» de menor a mayor', eq.sentido === 'asc' && eq.filas[0].valores['RTNG DEF'] <= eq.filas[1].valores['RTNG DEF']);
  check('equipos · el valor es el que da el índice (por posesión)', eq.filas.every((f) => { const e = idx.lista().find((x) => x.nombre === f.equipo); return idx.leer(e.clave, 'RTNG DEF').valor === f.valores['RTNG DEF']; }));
  check('equipos · trae el percentil', eq.filas.every((f) => typeof f.percentil['RTNG OFF'] === 'number'));
  const pa = E.explorar(idx, 'partidos', { metricas: ['PTS'], orden: 'PTS', top: 3 });
  check('partidos · cada fila es un equipo en una noche', pa.universo === idx.lista().reduce((a, e) => a + e.partidos.length, 0) && !!pa.filas[0].fecha);

  /* Entre zonas: dos índices con el ritmo corrido a propósito. */
  const lento = SGADD.construirIndice(JSON.parse(JSON.stringify(hojas)), { fase: 'REGULAR', torneo: SGADD.TORNEO_TOTAL });
  const z1 = E.zonas([{ id: 'a', label: 'ZONA A', idx }, { id: 'b', label: 'ZONA B', idx }], { metricas: ['PACE', 'eFG%'] });
  check('zonas · una fila por zona, con la mediana de sus equipos', z1.filas.length === 2 && z1.filas[0].valores.PACE === SGADD.mediana(idx.lista().map((e) => idx.leer(e.clave, 'PACE').valor)));
  check('zonas · dos zonas iguales no tienen brecha', z1.diferencias.every((d) => d.brecha === 0) && E.diferenciasEntreZonas([{ id: 'a', label: 'A', idx }, { id: 'b', label: 'B', idx: lento }]).length === 0);
  check('zonas · con una sola no hay diferencias que mostrar', E.diferenciasEntreZonas([{ id: 'a', label: 'A', idx }]).length === 0);

  const v = GC.ventana(idx, {});
  const an = E.anomalias(idx, GC.filasDeVentana(idx, v));
  check('anomalías · todo punto alto pasa el piso de su métrica y el de minutos', an.altos.every((x) => x.valor >= E.PISO_NOCHE[x.metrica] && x.z >= E.Z_ATIPICO));
  const ruido = E.anomalias(idx, [{ NOMBRES: idx.liga.jugadores[0].NOMBRES, EQUIPO: 'X', MIN: 30, T3C: 1, PTS: 3, AST: 0, RO: 0, RD: 0 }]);
  check('anomalías · un triple suelto NO es un pico, por alto que dé su desvío', ruido.altos.length === 0);
  check('anomalías · una noche sin minutos no entra', E.anomalias(idx, [{ NOMBRES: idx.liga.jugadores[0].NOMBRES, MIN: 4, PTS: 40 }]).altos.length === 0);
  check('fugas · solo equipos con una métrica en el percentil 25 o menos, de peor a mejor', an.fugas.every((f, i, a) => f.percentil <= E.FUGA_PERCENTIL && (!i || a[i - 1].percentil <= f.percentil)));
  check('fugas · la métrica es de la lista declarada y trae la referencia de la liga', an.fugas.every((f) => E.METRICAS_FUGA.indexOf(f.metrica) !== -1 && !!f.liga));
  check('rachas · de tres o más', an.rachas.every((x) => x.n >= 3));

  const p = E.aPropuesta(r, '¿Quién tira mejor con pocos minutos?', 't1');
  check('la propuesta lleva el ángulo como título', p.ok && p.titulo === '¿Quién tira mejor con pocos minutos?' && p.id === 'LAB-T1');
  const nombres = GC.nombresDelLibro(idx);
  const lanza = (f) => { try { f(); return null; } catch (e) { return e.message; } };
  check('su texto no nombra a nadie', lanza(() => GC.verificarAnonimo({ titulo: p.titulo, dato: p.dato, guion: p.guion }, nombres)) === null);
  check('cruda, sus filas SÍ nombran: por eso pasa por el anonimizador', /todavía nombra/.test(lanza(() => GC.verificarAnonimo(p, nombres)) || ''));
  const anon = GC.anonimizar(p);
  check('anonimizada, no queda un nombre', lanza(() => GC.verificarAnonimo(anon, nombres)) === null && /^Jugador 1$/.test(anon.datos.filas[0].jugador));
  check('y los números no se tocan', JSON.stringify(anon.datos.filas.map((f) => f.texto)) === JSON.stringify(r.filas.map((f) => f.texto)));
  check('el dato cita cuántos cumplen y el universo', p.dato.indexOf(String(r.cumplen)) !== -1 && p.dato.indexOf(String(r.universo)) !== -1);
  check('una propuesta de partidos no arrastra la fecha ni el resultado', E.aPropuesta(pa, '', 'x').datos.filas.every((f) => !('fecha' in f) && !('resultado' in f)));
  check('sin filas no hay propuesta', E.aPropuesta({ filas: [] }, 'x').ok === false);
  check('el enfoque sale de la métrica de orden', E.enfoqueDe('RTNG DEF') === 'defensa' && E.enfoqueDe('T1%') === 'faltas' && E.enfoqueDe('eFG%') === 'ataque');
  check('su placa trae la tabla', /<table/.test(M.placasHtml(anon, anon.titulo)) && /Jugador 1/.test(M.placasHtml(anon, anon.titulo)));

  titulo('El catálogo completo del libro');
  const cat = E.catalogo(idx);
  check('contiene la lista corta y la supera', ['jugadores', 'equipos', 'partidos'].every((n) => E.METRICAS[n].every((k) => cat[n].indexOf(k) !== -1) && cat[n].length > E.METRICAS[n].length), cat.jugadores.length + '/' + cat.equipos.length + '/' + cat.partidos.length);
  check('toda métrica que ofrece tiene dato en ese nivel', cat.jugadores.every((k) => idx.liga.jugadores.some((j) => typeof j[k] === 'number')) &&
    cat.equipos.every((k) => E.EXTRAS[k] || idx.lista().some((e) => typeof idx.leer(e.clave, k).valor === 'number')));
  /* LAS MÉTRICAS DE RESULTADO */
  const wn = E.explorar(idx, 'equipos', { metricas: ['WIN%', 'NET RTNG'], orden: 'WIN%', top: 50 });
  check('el % de victorias está en el catálogo de equipos, y solo ahí', cat.equipos.indexOf('WIN%') !== -1 && cat.zonas.indexOf('WIN%') !== -1 && cat.jugadores.indexOf('WIN%') === -1 && cat.partidos.indexOf('WIN%') === -1 && E.METRICAS.equipos.indexOf('NET RTNG') !== -1);
  check('sale del récord del índice: ganados sobre partidos con box score', wn.filas.length === idx.lista().length && wn.filas.every((x) => { const e = idx.lista().find((y) => y.nombre === x.equipo); return x.valores['WIN%'] === e.record.ganados / e.record.pj; }));
  check('se escribe como porcentaje, con coma', wn.filas.every((x) => /^\d+,\d%$/.test(x.texto['WIN%'])) && E.definicion('WIN%').formato === 'pct' && E.rotulo('WIN%') === '% Victorias');
  check('un 55 es 55 %: la condición se compara como se escribe', E.explorar(idx, 'equipos', { metricas: ['WIN%'], condiciones: [{ metrica: 'WIN%', op: '>=', valor: 55 }], top: 50 }).filas.every((x) => x.valores['WIN%'] >= 0.55));
  check('el núcleo no se tocó: WIN% no está en su registro', !SGADD.metrica('WIN%'));
  check('VAL y +/- no se ofrecen: el panel no ordena por ninguna', ['jugadores', 'equipos', 'partidos'].every((n) => cat[n].indexOf('VAL') === -1 && cat[n].indexOf('+/-') === -1));
  check('una métrica fuera de la lista corta se explora si el libro la trae', E.METRICAS.equipos.indexOf('eFG Opp%') === -1 && E.explorar(idx, 'equipos', { metricas: ['eFG Opp%'], orden: 'eFG Opp%' }).columnas[0].id === 'eFG Opp%');
  check('y la que no es de ese nivel se sigue descartando', E.explorar(idx, 'equipos', { metricas: ['USG%', 'PACE'] }).columnas.map((c) => c.id).join() === 'PACE');

  titulo('El cruce de dos métricas');
  const cz = E.explorar(idx, 'jugadores', { cruce: ['USG%', 'TS%'], soloCalificados: true, top: 50 });
  const cal = idx.liga.jugadores.filter((j) => j.__califica && typeof j['USG%'] === 'number' && typeof j['TS%'] === 'number');
  const mu = SGADD.mediana(cal.map((j) => j['USG%'])), mt = SGADD.mediana(cal.map((j) => j['TS%']));
  const enGrupo = cal.filter((j) => j['USG%'] >= mu && j['TS%'] < mt).length, Q = cz.cruce.cuadrantes;
  check('los cuatro grupos suman a todos los que cumplen', Q.altoAlto + Q.altoBajo + Q.bajoAlto + Q.bajoBajo === cal.length && cz.cruce.n === cal.length && cz.cumplen === cal.length);
  check('el grupo se cuenta igual que contándolo a mano contra las medianas', Q.altoBajo === enGrupo && cz.cruce.enGrupo === enGrupo, Q.altoBajo + ' vs ' + enGrupo);
  check('la tabla es SOLO ese grupo, ordenada por la primera métrica', cz.filas.length === Math.min(50, enGrupo) && cz.filas.every((x, i, a) => x.valores['USG%'] >= mu && x.valores['TS%'] < mt && (!i || a[i - 1].valores['USG%'] >= x.valores['USG%'])));
  check('otro grupo, otra tabla', E.explorar(idx, 'jugadores', { cruce: ['USG%', 'TS%'], soloCalificados: true, grupo: 'bajoAlto', top: 50 }).filas.every((x) => x.valores['USG%'] < mu && x.valores['TS%'] >= mt));
  const pearson = (() => { const a = cal.map((j) => j['USG%']), b = cal.map((j) => j['TS%']), n = a.length, pa = a.reduce((t, v) => t + v, 0) / n, pb = b.reduce((t, v) => t + v, 0) / n;
    let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - pa) * (b[i] - pb); aa += (a[i] - pa) * (a[i] - pa); bb += (b[i] - pb) * (b[i] - pb); } return Math.round(ab / Math.sqrt(aa * bb) * 100) / 100; })();
  check('la correlación es la de Pearson, a dos decimales', cz.cruce.r === pearson && cz.cruce.rTexto === pearson.toFixed(2).replace('.', ','), cz.cruce.r + ' vs ' + pearson);
  const quinto = idx.liga.jugadores.map((j) => j.PTS).filter((v) => typeof v === 'number').sort((a, b) => b - a)[4];
  const pocos = E.explorar(idx, 'jugadores', { cruce: ['USG%', 'TS%'], condiciones: [{ metrica: 'PTS', op: '>=', valor: quinto }] });
  check('con menos de ' + E.MIN_CRUCE + ' casos no se informa la correlación', pocos.cruce.n < E.MIN_CRUCE && pocos.cruce.r === null && /no alcanza/.test(E.aPropuesta(pocos, '', 'p').dato));
  check('no cruza una métrica consigo misma, ni de otro nivel, ni entre zonas', E.pedido('equipos', { cruce: ['PACE', 'PACE'] }).cruce === null && E.pedido('equipos', { cruce: ['PACE', 'USG%'] }).cruce === null && E.pedido('zonas', { cruce: ['PACE', 'eFG%'] }).cruce === null);
  check('sin cruce, la tabla es la de siempre', E.explorar(idx, 'jugadores', q).cruce === null && JSON.stringify(E.explorar(idx, 'jugadores', q).filas) === JSON.stringify(r.filas));
  const pc = E.aPropuesta(cz, '', 'c1');
  check('la propuesta cuenta el grupo, las medianas, el n y la relación', pc.ok && pc.dato.indexOf(' ' + enGrupo + ' quedan altos en USG% y bajos en TS%') !== -1 && pc.dato.indexOf('r = ' + cz.cruce.rTexto + ' sobre ' + cal.length + ' casos') !== -1 && pc.datos.cruce.n === cal.length && /no dice cuál causa al otro/.test(pc.guion.join(' ')));
  /* Cuánto tiene de la segunda cada mitad de la primera. */
  const medB = (alto) => SGADD.mediana(cal.filter((j) => (j['USG%'] >= mu) === alto).map((j) => j['TS%']));
  check('cada mitad de la primera, con su mediana de la segunda, contada a mano', cz.cruce.altosA + cz.cruce.bajosA === cal.length && cz.cruce.altosA === Q.altoAlto + Q.altoBajo &&
    cz.cruce.medianaBEnAltosA === SGADD.formatear('TS%', medB(true)) && cz.cruce.medianaBEnBajosA === SGADD.formatear('TS%', medB(false)) && pc.dato.indexOf(cz.cruce.medianaBEnAltosA + ' en TS%') !== -1);
  const tod = E.explorar(idx, 'equipos', { cruce: ['RO%', 'WIN%'], grupo: 'todos', top: 50 });
  check('«todos» no es un cuadrante: la tabla entera, ordenada por la primera', tod.filas.length === idx.lista().length && tod.cruce.enGrupo === idx.lista().length && tod.filas.every((x, i, a) => !i || a[i - 1].valores['RO%'] >= x.valores['RO%']) && /también quedan? sobre la mediana de % Victorias/.test(E.aPropuesta(tod, '', 't').dato));
  /* LA CONCORDANCIA: el número manda sobre el verbo y el adjetivo. */
  const uno = { n: 12, altosA: 6, bajosA: 6, labelA: 'RO%', labelB: '% Victorias', medianaA: '23,3%', medianaB: '50,0%', medianaBEnAltosA: '54,5%', medianaBEnBajosA: '45,5%', cuadrantes: { altoAlto: 5, altoBajo: 1, bajoAlto: 1, bajoBajo: 5 }, grupo: 'altoBajo', enGrupo: 1, grupoTextoN: 'alto en RO% y bajo en % Victorias', r: 0.4, rTexto: '0,40', fuerza: 'moderada', sentido: 'directa' };
  const dUno = E.datoDeCruce(uno, 'equipos', '');
  check('con uno solo: «1 queda alto», nunca «1 quedan altos»', /\b1 queda alto en RO% y bajo en % Victorias/.test(dUno) && !/1 quedan/.test(dUno) && !/\b1 [a-záéíóú]+ altos\b/.test(dUno));
  check('y con uno solo en el universo: «De 1 equipo»', /^De 1 equipo,/.test(E.datoDeCruce(Object.assign({}, uno, { n: 1, altosA: 1, bajosA: 0, medianaBEnBajosA: null, r: null }), 'equipos', '')) && /el que está sobre la mediana de RO% \(23,3%\) tiene 54,5%/.test(E.datoDeCruce(Object.assign({}, uno, { n: 1, altosA: 1, bajosA: 0, r: null }), 'equipos', '')) && /Con 1 caso no alcanza/.test(E.datoDeCruce(Object.assign({}, uno, { n: 1, altosA: 1, bajosA: 0, r: null }), 'equipos', '')));
  check('el grupo real de cada cruce también concuerda', ['altoBajo', 'altoAlto', 'bajoAlto', 'bajoBajo'].every((g) => { const x = E.explorar(idx, 'equipos', { cruce: ['RO%', 'WIN%'], grupo: g, top: 50 }); const d = E.aPropuesta(x, '', 'g'); return !d.ok || (x.cruce.enGrupo === 1 ? /\b1 queda (alto|bajo) en/.test(d.dato) : new RegExp(' ' + x.cruce.enGrupo + ' quedan (altos|bajos) en').test(d.dato)); }));
  /* NINGÚN TEXTO SE CORTA A MITAD DE PALABRA */
  const larga = '¿Por qué o cómo influye el RO% en las victorias y qué tan decisivo es? Tener en cuenta aquellos equipos que dominan el cristal en toda la liga y cómo influye en el % de victorias.';
  check('un título que no entra se queda con su primera oración, entera', E.tituloDe(larga, 90) === '¿Por qué o cómo influye el RO% en las victorias y qué tan decisivo es?');
  check('si tampoco entra la primera oración, no hay título cortado: lo arma el generador', E.tituloDe('una frase larguísima sin un solo punto que sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y no termina', 90) === '' && /qué dice el cruce$/.test(E.aPropuesta(tod, 'una frase larguísima sin un solo punto que sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y sigue y no termina nunca', 't').titulo));
  check('un texto que entra no se toca', E.tituloDe('  USG%   contra TS% ', 90) === 'USG% contra TS%');
  check('recortar corta en el fin de una oración o de una palabra', M.recortar('Una frase entera. Otra frase que ya no entra del todo acá', 22) === 'Una frase entera.' && M.recortar('palabra1 palabra2 palabra3 palabra4', 20) === 'palabra1 palabra2…' && M.recortar('corto', 20) === 'corto' && !/\S…\S/.test(M.recortar(larga, 100)) && M.recortar(larga, 100).length <= 100);
  check('y anonimizada no nombra a nadie', lanza(() => GC.verificarAnonimo(GC.anonimizar(pc), nombres)) === null);

  titulo('«A medida» · el intérprete local del texto libre');
  const LB = require('./centro-mando/libre.js');
  const li = (t, o) => LB.interpretarLibre(t, cat, o || {});
  const a1 = li('ritmo contra rebote ofensivo');
  check('dos conceptos de cancha → un cruce', a1.ok && a1.nivel === 'equipos' && a1.consulta.cruce.join() === 'PACE,RO%' && a1.entendido.every((e) => e.por === 'concepto'));
  const a2 = li('USG% vs TS% con al menos 20 minutos');
  check('las siglas de la planilla se leen tal cual, y la condición con su número', a2.nivel === 'jugadores' && a2.consulta.cruce.join() === 'USG%,TS%' &&
    JSON.stringify(a2.consulta.condiciones) === JSON.stringify([{ metrica: 'MIN', op: '>=', valor: 20 }]) && a2.consulta.soloCalificados === false && a2.entendido[0].por === 'sigla');
  check('una sigla fuera de la lista corta entra igual', li('eFG Opp% de los equipos').consulta.orden === 'eFG Opp%' && li('drtg').consulta.orden === 'RTNG DEF');
  check('una hipótesis entera, con sus palabras', li('¿Los equipos que más tiran de tres son los que peor defienden?').consulta.cruce.join() === 'T3I,RTNG DEF');
  check('la hipótesis elige el grupo del cruce: «más» y «peor», con la dirección de cada métrica', li('jugadores con más uso y peor true shooting').consulta.grupo === 'altoBajo' && li('los jugadores con más uso y más pérdidas').consulta.grupo === 'altoAlto' &&
    li('¿Los equipos que más tiran de tres son los que peor defienden?').consulta.grupo === 'altoAlto' && li('equipos con poco ritmo y mejor defensa').consulta.grupo === 'bajoBajo' && !li('ritmo contra rebote ofensivo').consulta.grupo);
  check('«corren» es ritmo', li('¿Los equipos que más cargan el rebote ofensivo son los que más corren?').consulta.cruce.join() === 'RO%,PACE');
  const a3 = li('puntos de segunda oportunidad contra eficiencia');
  check('lo que no está se APROXIMA con lo más cercano, y se dice', a3.consulta.cruce.join() === 'RO%,RTNG OFF' && a3.aproximaciones.length === 1 && /no están en el libro/.test(a3.aproximaciones[0]) && a3.entendido[0].por === 'aproximacion');
  check('el mismo concepto es otra métrica según el nivel', li('eficiencia de los jugadores').consulta.orden === 'PPP' && li('eficiencia de los equipos').consulta.orden === 'RTNG OFF');
  const a4 = li('altura de los pivotes');
  check('lo que no existe no se inventa: sin métrica, no hay pedido', a4.ok === false && /altura/i.test(a4.motivo) && !a4.consulta);
  check('pero no frena lo que sí se puede', (() => { const x = li('triples y altura'); return x.ok && x.noExiste.length === 1 && x.consulta.orden === 'T3%'; })());
  check('por parecido de palabra, y lo declara', (() => { const x = li('los reboteadores que más pierden la pelota'); const e = x.entendido.find((y) => y.frase === 'reboteadores'); return x.nivel === 'jugadores' && !!e && e.por === 'parecido' && /rebote/.test(e.como); })());
  check('«peores» respeta la dirección de la métrica, y lee el tope', (() => { const x = li('los 5 peores equipos en pérdidas'); return x.consulta.top === 5 && x.consulta.sentido === 'desc' && x.consulta.orden === 'PePP%' && !x.consulta.cruce; })());
  check('los decimales se escriben con coma', li('tiro libre con más de 3,5 libres intentados en jugadores').consulta.condiciones[0].valor === 3.5);
  check('el nivel se puede forzar', li('ritmo', { nivel: 'partidos' }).nivel === 'partidos');
  check('entre zonas, sin dos libros, compara equipos y avisa', (() => { const x = li('ritmo entre zonas'); return x.nivel === 'equipos' && x.avisos.some((a) => /una sola zona/.test(a)) && li('ritmo entre zonas', { zonas: true }).nivel === 'zonas'; })());
  check('en jugadores el piso lo pone el Explorador: el intérprete lo pide y respeta los minutos que se filtraron a mano', (() => { const x = li('triples con menos de 15 minutos'); return x.consulta.condiciones.length === 1 && x.consulta.condiciones[0].metrica === 'MIN' && x.consulta.pisoAuto.minutos === false &&
    li('triples de los jugadores').consulta.pisoAuto.minutos === true && !li('triples de los equipos').consulta.pisoAuto; })());
  check('en un partido no hay piso de liga: se avisa cómo pedirlo', li('triples en un partido').avisos.some((a) => /sin piso de intentos/.test(a)));
  check('«suplentes» no afirma titularidad: usa minutos y lo dice', (() => { const x = li('recuperos de los suplentes'); return x.nivel === 'jugadores' && x.consulta.soloCalificados === false && x.consulta.orden === 'PR' && x.aproximaciones.some((a) => /no dice quién arranca/.test(a)); })());
  check('una condición sin métrica cerca no se aplica, y se dice', (() => { const x = li('más de 3 en general, y bastante más lejos en la frase aparece el ritmo de los equipos'); return x.ok && x.consulta.condiciones.length === 0 && x.avisos.some((a) => /no dice de qué métrica/.test(a)); })());
  check('sin ninguna métrica, dice cómo escribirlo', li('hola qué tal').ok === false && /No reconocí/.test(li('hola qué tal').motivo));
  check('todo lo que resuelve existe en el catálogo de ese nivel', ['ritmo contra rebote ofensivo', 'uso y true shooting', 'presión defensiva de los suplentes', 'peso del triple, PACE y eFG permitido en equipos', 'contraataque en un partido', 'tapas y faltas'].every((t) => {
    const x = li(t); return x.ok && x.consulta.metricas.concat(x.consulta.condiciones.map((c) => c.metrica)).every((k) => cat[x.nivel].indexOf(k) !== -1); }));
  check('todo candidato del vocabulario es una métrica del registro del núcleo o de resultado', LB.CONCEPTOS.every((c) => c.m.every((k) => !!SGADD.metrica(k) || !!E.EXTRAS[k])));
  /* LA PRUEBA DE FUEGO que trajo el club (2026-10-13). */
  const fuego = li(larga);
  check('la pregunta del cristal y las victorias: RO% contra % de victorias, en equipos', fuego.ok && fuego.nivel === 'equipos' && fuego.consulta.cruce.join() === 'RO%,WIN%' && fuego.consulta.metricas.join() === 'RO%,WIN%');
  check('una pregunta de influencia pide la tabla entera, no una esquina', fuego.consulta.grupo === 'todos' && /influencia/.test(fuego.lectura) && li('rebote ofensivo y victorias').consulta.grupo === undefined);
  check('victorias, net rating y pérdidas, como se escriben', li('PACE contra win%').consulta.cruce.join() === 'PACE,WIN%' && li('eFG% vs %V').consulta.cruce.join() === 'eFG%,WIN%' && li('TOV% contra netrtg').consulta.cruce.join() === 'PePP%,NET RTNG' && li('los equipos que más ganan').consulta.orden === 'WIN%');
  check('a nivel jugadores no hay victorias, y se dice', li('jugadores: uso contra victorias').fuera.some((x) => /victorias/.test(x)));
  check('lo que pide lo corre el Explorador sin perder nada', ['USG% vs TS% con al menos 20 minutos', 'los 5 peores equipos en pérdidas', 'triples con menos de 15 minutos'].every((t) => {
    const x = li(t), res = E.explorar(idx, x.nivel, x.consulta); return res.orden === x.consulta.orden && res.condiciones.filter((y) => !y.auto).length === x.consulta.condiciones.length && !!res.cruce === !!x.consulta.cruce && res.filas.length > 0; }));
  const fuenteLibre = fs.readFileSync('centro-mando/libre.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('es local y puro: ni red, ni disco, ni modelo, ni reloj', !/require\('fs'\)|fetch\(|llm\.js|child_process|Date\.now|Math\.random/.test(fuenteLibre));

  const fuente = fs.readFileSync('centro-mando/explorador.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('el Explorador es puro: ni red, ni disco, ni reloj', !/require\('fs'\)|fetch\(|Date\.now\(\)(?!\.toString)/.test(fuente.replace(/sello \|\| Date\.now\(\)/, '')));
  const srv = fs.readFileSync('centro-mando/servidor.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /* El CUERPO de cada función, no una ventana de caracteres (punto 43). */
  const cuerpo = (n) => { const i = srv.indexOf(n); return i === -1 ? '' : srv.slice(i, srv.indexOf('\n}', i)); };
  const pan = cuerpo('async function propuestaAnonima(');
  check('lo que sale del laboratorio se anonimiza y se verifica ANTES de guardarse', pan.indexOf('GC.anonimizar(') !== -1 && pan.indexOf('GC.verificarAnonimo(') > pan.indexOf('GC.anonimizar(') && pan.indexOf('guardarBandeja(') === -1 &&
    ['async function delLaboratorio(', 'async function libre('].every((n) => { const c = cuerpo(n); return c.indexOf('propuestaAnonima(') !== -1 && c.indexOf('propuestaAnonima(') < c.indexOf('aLaBandeja(') && c.indexOf('guardarBandeja(') === -1; }));
}

/* -------------------------------------------------------------------- */
titulo('La bandeja · enfoque, tono y aprobación');
{
  const pq = GC.paquete(idx, { torneo: 'TORNEO', zona: 'ZONA X' });
  const n2 = GC.nivel2(idx, [], { nivel: 'LIGA_ARGENTINA' });
  const todas = M.propuestas({ nivel1: pq, nivel2: n2 }, { formato: M.AUTO, stories: true });
  const b = M.armarBandeja(todas, 'q');
  const conEnfoque = b.items.filter((i) => i.propuesta.enfoque);
  check('toda pieza con datos tiene enfoque, salvo el resumen de la fecha', todas.filter((p) => p.ok && !p.enfoque).every((p) => p.id === 'STORIES'));
  check('entran las Stories y hasta ' + M.MAX_BANDEJA + ' piezas', b.items[0].propuesta.id === 'STORIES' && conEnfoque.length <= M.MAX_BANDEJA && conEnfoque.length > 0);
  check('las piezas se reparten: ningún enfoque con datos queda afuera', Object.keys(M.ENFOQUES).every((e) => !todas.some((p) => p.ok && p.enfoque === e) || conEnfoque.some((i) => i.propuesta.enfoque === e)));
  check('nada con datos se pierde: va a la bandeja o a la reserva', b.items.length + b.reserva.length === todas.filter((p) => p.ok).length);
  check('lo que no tiene datos se lista aparte, con su motivo', b.sinDatos.length === todas.filter((p) => !p.ok).length && b.sinDatos.every((s) => s.avisos.length));
  check('todas arrancan pendientes y en tono táctico', b.items.every((i) => i.estado === 'pendiente' && i.propuesta.tono === 'tactico'));

  const it = conEnfoque[0];
  const t1 = M.cambiarTono(b, it.uid), p1 = t1.items.find((i) => i.uid === it.uid).propuesta;
  check('cambiar el tono pasa al siguiente y pone su gancho primero', p1.tono === 'polemico' && p1.ganchos[0].estilo === M.TONOS.polemico.estilo);
  check('el tono NO toca el texto: mismos ganchos, mismo dato', p1.dato === it.propuesta.dato && p1.ganchos.map((g) => g.texto).sort().join() === it.propuesta.ganchos.map((g) => g.texto).sort().join());
  check('la píldora de la portada es la del tono', M.placasHtml(p1, 'g').indexOf(M.TONOS.polemico.pildora) !== -1);
  check('tres cambios de tono vuelven al principio', M.cambiarTono(M.cambiarTono(t1, it.uid), it.uid).items.find((i) => i.uid === it.uid).propuesta.tono === 'tactico');
  check('no muta la bandeja que recibe', b.items.find((i) => i.uid === it.uid).propuesta.tono === 'tactico');

  if (b.reserva.length) {
    const e1 = M.cambiarEnfoque(t1, it.uid), nueva = e1.items.find((i) => i.uid === it.uid).propuesta;
    check('cambiar el enfoque trae OTRA pieza, de la reserva', nueva.id !== it.propuesta.id && b.reserva.some((p) => p.id === nueva.id));
    check('la que salió vuelve a la reserva', e1.reserva.some((p) => p.id === it.propuesta.id) && e1.reserva.length === b.reserva.length);
    check('y conserva el tono elegido', nueva.tono === 'polemico');
  }
  const sinReserva = Object.assign({}, b, { reserva: [] });
  check('sin reserva, cambiar el enfoque lo dice en vez de inventar', (() => { try { M.cambiarEnfoque(sinReserva, it.uid); return false; } catch (e) { return /reserva/.test(e.message); } })());
  check('las Stories no cambian de enfoque', (() => { try { M.cambiarEnfoque(b, b.items[0].uid); return false; } catch (e) { return /no tiene enfoque/.test(e.message); } })());
  check('una propuesta que ya no está se rechaza', (() => { try { M.cambiarTono(b, 'no-esta'); return false; } catch (e) { return true; } })());
  check('marcar cambia solo ese ítem', M.marcar(b, it.uid, 'aprobada').items.filter((i) => i.estado === 'aprobada').length === 1);

  const reg = M.registroDeAprobacion(p1, p1.ganchos[0], 'apb-b', new Date(2026, 9, 12, 10));
  check('aprobar anota el enfoque y el tono', reg.enfoque === it.propuesta.enfoque && reg.tono === 'polemico');
  const medidas = [1, 2, 3].map((n) => Object.assign({}, reg, { id: 'a' + n, alcance: 1000, guardados: 60 })).concat([1, 2, 3].map((n) => Object.assign({}, reg, { id: 'b' + n, tono: 'educativo', alcance: 1000, guardados: 10 })));
  check('y el aprendizaje los agrupa', M.ponderaciones(medidas).tono.polemico.peso > 1 && M.ponderaciones(medidas).tono.educativo.peso < 1 && !!M.ponderaciones(medidas).enfoque[reg.enfoque]);
  const lab = M.sumarABandeja(b, { id: 'LAB-X', ok: true, enfoque: 'ataque', ganchos: [], guion: [] }, 's');
  check('lo del laboratorio entra arriba de todo, sin sacar nada', lab.items[0].propuesta.id === 'LAB-X' && lab.items.length === b.items.length + 1);

  const srv = fs.readFileSync('centro-mando/servidor.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const acc = srv.slice(srv.indexOf('async function accionDeBandeja('), srv.indexOf('async function delLaboratorio('));
  check('aprobar desde la bandeja usa el MISMO «aprobar» (archivos, cola e historial)', /extra = aprobar\(\{ propuesta: item\.propuesta/.test(acc) && /M\.marcar\(actual, x\.uid, 'aprobada'\)/.test(acc));
  check('la bandeja se rearma sola a los 14 días, no antes', /QUINCENA_MS = 14 \* 24 \* 60 \* 60 \* 1000/.test(srv) && /if \(previa && !x\.rearmar && !vencida\) return previa;/.test(srv));
  const html = fs.readFileSync('centro-mando/index.html', 'utf8');
  check('la página tiene los tres botones de la bandeja', ['data-accion="enfoque"', 'data-accion="tono"', 'data-accion="aprobar"'].every((x) => html.indexOf(x) !== -1));
  check('y dice lo que el tono y el ángulo NO hacen', /los números son siempre los del libro/.test(html) && /los números los lee el Explorador del libro, no el modelo/.test(html) && /no hay un proceso corriendo de fondo/.test(html));
}

/* -------------------------------------------------------------------- */
titulo('Los agentes con Claude · la guarda numérica');
(async () => {
  const L = require('./centro-mando/llm.js');
  const S = require('./centro-mando/servidor.js');
  const E = require('./centro-mando/explorador.js');
  const lanza = (f) => { try { f(); return null; } catch (e) { return e.message; } };
  const lanzaA = async (f) => { try { await f(); return null; } catch (e) { return e.message; } };

  check('un número que está en la fuente pasa, con coma o con punto', L.numerosAjenos('7 de 12 equipos (58%) rinden 7,20', '7 de 12 (58%) 7.2').length === 0);
  check('uno que no está se detecta', L.numerosAjenos('6 de cada 10 equipos', '7 de 12 (58%)').join() === '6,10');
  check('redondear es inventar: 58,3 no es 58', L.numerosAjenos('58%', 'el 58,3%').join() === '58' && L.numerosAjenos('casi 60', '58').join() === '60');
  check('lee los números de un objeto, no solo de un texto', L.numerosAjenos('102,4 y 88', { a: 102.4, b: [{ c: 88 }] }).length === 0);
  check('un texto sin números siempre pasa', L.numerosAjenos('La tabla está mal ordenada', '').length === 0);

  const pieza = { id: 'CR-01', titulo: 'La tabla de ataque está mal ordenada', dato: '7 de 12 equipos (58%) cambian de puesto.', guion: ['Portada: el dato', 'Jugada no es posesión', '¿Con qué vara medís? + demo'], numeros: { cambian: 7, equipos: 12 } };
  const buena = { titulo: 'Tu tabla de ataque miente', ganchos: [{ estilo: 'dato', texto: '7 de 12 equipos cambian de puesto' }, { estilo: 'titular', texto: 'El ranking que mirás está mal' }, { estilo: 'pregunta', texto: '¿Con qué vara medís tu ataque?' }],
    guion: ['Portada: 7 de 12', 'Una jugada no es una posesión', '¿Cómo lo medís vos? Probá la demo'], placas: [], copy: '' };
  const f1 = L.filtrar(buena, pieza);
  check('una redacción fiel pasa entera', f1.titulo === buena.titulo && f1.ganchos.length === 3 && f1.guion.length === 3 && f1.descartado.length === 0);
  check('los ganchos quedan marcados como de la IA', f1.ganchos.every((g) => g.ia === true));
  const mala = { titulo: 'El 60% de la liga mide mal', ganchos: [{ estilo: 'dato', texto: '6 de cada 10 equipos cambian' }, { estilo: 'titular', texto: 'El ranking que mirás está mal' }, { estilo: 'titular', texto: 'Otro titular' }, { estilo: 'grito', texto: 'x' }],
    guion: ['Portada', 'En 2019 pasaba igual', 'Cierre'], placas: [], copy: '' };
  const f2 = L.filtrar(mala, pieza);
  check('el título con un número ajeno se descarta', f2.titulo === null);
  check('el gancho con un número ajeno se descarta, y los demás quedan', f2.ganchos.map((g) => g.estilo).join() === 'titular');
  check('un estilo repetido o inventado no entra', f2.ganchos.length === 1);
  check('UNA línea del guion con un número ajeno tira el guion entero', f2.guion === null);
  check('y dice qué descartó y por qué', f2.descartado.some((d) => d.campo === 'título' && /60/.test(d.motivo)) && f2.descartado.some((d) => /línea 2/.test(d.campo) && /2019/.test(d.motivo)));
  check('un guion con otra cantidad de líneas se descarta', L.filtrar(Object.assign({}, buena, { guion: ['una sola'] }), pieza).guion === null);

  /* El cliente simulado: devuelve lo que se le diga y guarda lo que recibió. */
  const fake = (salida, extra) => { const c = { pedidos: [], beta: { messages: { parse: async (params) => { c.pedidos.push(params); return Object.assign({ parsed_output: salida, stop_reason: 'end_turn', model: 'simulado', usage: { input_tokens: 1, output_tokens: 1 } }, extra); } } } }; return c; };

  titulo('Los agentes con Claude · redactar');
  const p = M.conTono(M.deReceta(Object.assign({ ok: true, formato: 'Carrusel 3:4', datos: pieza.numeros }, pieza)), 'polemico');
  const c1 = fake(buena);
  const r1 = await L.redactar(p, 'polemico', { cliente: c1 });
  const ped = c1.pedidos[0];
  check('pide con el modelo por defecto y salida estructurada', ped.model === 'claude-opus-5-6' && ped.output_config.format.type === 'json_schema' && ped.output_config.effort === 'low');
  check('con el respaldo ante una declinación', ped.fallbacks === 'default' && ped.betas.indexOf('server-side-fallback-2026-07-01') !== -1);
  check('no manda parámetros que este modelo rechaza', !('temperature' in ped) && !('thinking' in ped) && !('tool_choice' in ped));
  check('el sistema lleva la regla de los números', /no sos la fuente de ningún número/.test(ped.system));
  check('el tono va en el mensaje', /POLÉMICO/.test(ped.messages[0].content) && ped.messages[0].role === 'user');
  check('devuelve la redacción ya filtrada', r1.ganchos.length === 3 && r1.tono === 'polemico' && r1.descartado.length === 0);
  const r2 = await L.redactar(p, 'tactico', { cliente: fake(mala) });
  check('lo que inventa el modelo NO llega: la guarda corre después de la respuesta', r2.titulo === null && r2.guion === null && r2.ganchos.length === 1);
  check('un tono inventado se rechaza sin llamar', /tono/.test(await lanzaA(() => L.redactar(p, 'gritado', { cliente: fake(buena) }))));
  check('una pieza sin datos no se redacta', /sin|No hay/.test(await lanzaA(() => L.redactar({ ok: false }, 'tactico', { cliente: fake(buena) }))));
  check('una declinación del modelo se dice', /declinó/.test(await lanzaA(() => L.redactar(p, 'tactico', { cliente: fake(null, { stop_reason: 'refusal', stop_details: { explanation: 'x' } }) }))));
  check('una respuesta sin la forma pedida se dice', /forma pedida/.test(await lanzaA(() => L.redactar(p, 'tactico', { cliente: fake(null) }))));

  const ap = M.aplicarRedaccion(p, r1);
  check('aplicada: título y guion de la IA, el DATO intacto', ap.titulo === buena.titulo && ap.guion[1] === buena.guion[1] && ap.dato === p.dato && ap.redaccion === 'ia');
  check('el gancho del estilo del tono va primero', ap.ganchos[0].estilo === M.TONOS.polemico.estilo && ap.ganchos[0].ia === true);
  check('la redacción REEMPLAZA: los ganchos de plantilla se van de la tarjeta', ap.ganchos.length === 3 && ap.ganchos.every((g) => g.ia));
  check('salvo que la guarda haya tirado todos los de la IA: ahí quedan los del generador', (() => { const x = M.aplicarRedaccion(M.conTono(p, 'tactico'), { titulo: 't', ganchos: [], guion: null, placas: null, copy: null, descartado: [] }); return x.ganchos.length === p.ganchos.length && x.ganchos.every((g) => !g.ia); })());
  const ap2 = M.aplicarRedaccion(p, r2);
  check('lo que la guarda descartó vuelve a ser lo del generador', ap2.titulo === p.titulo && ap2.guion === p.guion && ap2.redaccionDescartada === r2.descartado.length);
  check('los datos de la pieza no los toca nadie', JSON.stringify(ap.datos) === JSON.stringify(p.datos) && JSON.stringify(ap.muestra) === JSON.stringify(p.muestra));
  check('el historial anota si fue IA o plantilla', M.registroDeAprobacion(ap, ap.ganchos[0], 'x').redaccion === 'ia' && M.registroDeAprobacion(p, p.ganchos[0], 'x').redaccion === 'plantilla');

  let b = M.armarBandeja([p, Object.assign({}, p, { id: 'CR-02', enfoque: 'defensa' })], 'q');
  const uid = b.items[0].uid;
  b = M.guardarRedaccion(b, uid, 'tactico', r1);
  check('guardar una redacción conserva la pieza del generador como base', b.items[0].base.titulo === p.titulo && b.items[0].propuesta.redaccion === 'ia');
  const pol = M.cambiarTono(b, uid).items[0];
  check('cambiar a un tono sin redactar vuelve a la plantilla, no arrastra la anterior', pol.propuesta.tono === 'polemico' && pol.propuesta.redaccion !== 'ia' && pol.propuesta.titulo === p.titulo);
  const vuelta = M.cambiarTono(M.cambiarTono(M.cambiarTono(b, uid), uid), uid).items[0];
  check('y volver a un tono ya redactado lo repone sin pedirlo de nuevo', vuelta.propuesta.tono === 'tactico' && vuelta.propuesta.redaccion === 'ia' && vuelta.propuesta.titulo === buena.titulo);
  check('una redacción de otro tono no pisa la pieza vigente', M.guardarRedaccion(b, uid, 'educativo', r1).items[0].propuesta.tono === 'tactico');

  titulo('Los agentes con Claude · la pregunta táctica');
  S.indices.set('lnb/unica', { idx, t: Date.now() });
  const consulta = { sePuede: true, motivo: '', nivel: 'jugadores', metricas: ['T3%', 'MIN'], orden: 'T3%', sentido: 'mejor', top: 5, soloCalificados: false,
    condiciones: [{ metrica: 'MIN', op: '<', valor: 15 }, { metrica: 'T3I', op: '>=', valor: 1 }], lectura: 'Los mejores de tres con menos de 15 minutos.' };
  const cq = fake(consulta);
  const rp = await S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: '¿Quiénes tiran mejor de tres con menos de 15 minutos?' }, { cliente: cq });
  const directo = E.explorar(idx, 'jugadores', { metricas: ['T3%', 'MIN'], orden: 'T3%', top: 5, condiciones: consulta.condiciones });
  check('la respuesta es la del Explorador local, fila por fila', rp.sePuede && JSON.stringify(rp.resultado.filas) === JSON.stringify(directo.filas) && rp.resultado.cumplen === directo.cumplen);
  check('devuelve la consulta para volcarla en los controles', rp.consulta.nivel === 'jugadores' && rp.consulta.orden === 'T3%' && rp.consulta.condiciones.length === 2 && !!rp.lectura);
  check('al modelo NO le viaja un solo dato del libro', (() => { const t = JSON.stringify(cq.pedidos[0]); return GC.nombresDelLibro(idx).jugadores.slice(0, 40).every((n) => t.indexOf(n) === -1) && !/PEREZ\d+|CLUB\d+/.test(t); })());
  check('le viaja el catálogo de métricas y lo que NO existe', /T3% = /.test(cq.pedidos[0].system) && /tras pérdida/.test(cq.pedidos[0].system) && cq.pedidos[0].output_config.effort === 'low');
  const noSe = await S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: '¿Quién anota más tras pérdida del rival?' }, { cliente: fake(Object.assign({}, consulta, { sePuede: false, motivo: 'No hay puntos tras pérdida.' })) });
  check('lo que no está en los libros se dice, sin tabla', noSe.sePuede === false && /tras pérdida/.test(noSe.motivo) && !noSe.resultado);
  const malaCond = Object.assign({}, consulta, { condiciones: [{ metrica: 'ALTURA', op: '>', valor: 190 }] });
  check('una condición con una métrica inventada NO se descarta en silencio: se rechaza la traducción',
    /No pude traducir/.test(await lanzaA(() => S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: 'los más altos que tiran bien' }, { cliente: fake(malaCond) }))));
  check('una métrica de orden inventada también', /No pude traducir/.test(await lanzaA(() => S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: 'los de mejor PER de la liga' }, { cliente: fake(Object.assign({}, consulta, { orden: 'PER' })) }))));
  check('comparar zonas en una liga de una sola se rechaza', /una sola/.test(await lanzaA(() => S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: 'compará el ritmo de las zonas' }, { cliente: fake(Object.assign({}, consulta, { nivel: 'zonas', metricas: ['PACE'], orden: 'PACE', condiciones: [] })) }))));
  check('una pregunta de dos letras no se manda', /completa/.test(await lanzaA(() => L.interpretar('t3', E.opciones(), { cliente: fake(consulta) }))));
  check('sin clave y sin cliente, la IA se declara apagada', L.disponible() === false && /apagada/.test(await lanzaA(() => S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: 'una pregunta cualquiera' }))));

  titulo('Los agentes con Claude · redactar un ítem de la bandeja');
  const fsx = require('fs'), pth = require('path');
  const anon = GC.anonimizar(GC.nivel2(idx, [], { nivel: 'LIGA_NACIONAL', piezas: ['CR-01'] })).piezas.map(M.deReceta);
  const arm = Object.assign(M.armarBandeja(anon, 't'), { clave: 'lnb-unica', generada: new Date().toISOString(), meta: {} });
  fsx.mkdirSync(pth.join(DATOS_TMP, 'centro-mando'), { recursive: true });
  const escribir = (x) => fsx.writeFileSync(pth.join(DATOS_TMP, 'centro-mando', 'bandeja.json'), JSON.stringify({ bandejas: { 'lnb-unica': x } }));
  escribir(arm);
  const u = arm.items[0].uid, base = arm.items[0].propuesta;
  const fiel = { titulo: 'La tabla miente', ganchos: [{ estilo: 'titular', texto: 'Tu ranking de ataque está mal' }], guion: base.guion.map((g) => 'Reescrita: ' + g.replace(/\d/g, '')), placas: [], copy: '' };
  const ri = await S.redactarItem({ liga: 'lnb', zona: 'unica', uid: u }, { cliente: fake(fiel) });
  check('redacta el ítem y lo guarda en la bandeja', ri.item.propuesta.redaccion === 'ia' && ri.item.propuesta.titulo === 'La tabla miente' && JSON.parse(fsx.readFileSync(pth.join(DATOS_TMP, 'centro-mando', 'bandeja.json'), 'utf8')).bandejas['lnb-unica'].items[0].redacciones.tactico.titulo === 'La tabla miente');
  const otra = fake(fiel);
  await S.redactarItem({ liga: 'lnb', zona: 'unica', uid: u }, { cliente: otra });
  check('un tono ya redactado NO se vuelve a pedir (no se paga dos veces)', otra.pedidos.length === 0);
  escribir(arm);
  /* Un club cuyo número YA está en la pieza: si no, lo frena antes la
     guarda numérica y este test no probaría la del anonimato. */
  const enPieza = L.numerosDe({ t: base.titulo, d: base.dato, g: base.guion, x: base.datos, m: base.muestra, id: base.id });
  const nombre = GC.nombresDelLibro(idx).equipos.find((n) => enPieza.has((n.match(/\d+/) || [''])[0]));
  check('la fixture tiene un club con el que probar la fuga', !!nombre, [...enPieza].join());
  const fuga = Object.assign({}, fiel, { titulo: 'Lo que hace ' + nombre });
  check('si la IA nombra a un club del libro en una pieza anónima, se descarta entera',
    /nombró a alguien/.test(await lanzaA(() => S.redactarItem({ liga: 'lnb', zona: 'unica', uid: u }, { cliente: fake(fuga) }))) &&
    !JSON.parse(fsx.readFileSync(pth.join(DATOS_TMP, 'centro-mando', 'bandeja.json'), 'utf8')).bandejas['lnb-unica'].items[0].redacciones);
  check('nada de esto tocó contenido/', !fsx.existsSync(pth.join(DATOS_TMP, '..', 'no')) && fsx.existsSync(pth.join(DATOS_TMP, 'centro-mando', 'bandeja.json')));

  const src = fs.readFileSync('centro-mando/llm.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('usa el SDK oficial, no HTTP a mano', /require\('@anthropic-ai\/sdk'\)/.test(src) && !/fetch\(|api\.anthropic\.com/.test(src));
  check('la clave sale del entorno: no hay ninguna escrita', !/sk-ant-/.test(src) && !/apiKey:/.test(src));
  check('la clave y las dependencias no van al repo', /^centro-mando\/\.env\s*$/m.test(fs.readFileSync('.gitignore', 'utf8')) && /^centro-mando\/node_modules\/\s*$/m.test(fs.readFileSync('.gitignore', 'utf8')));
  check('el ejemplo de .env no trae una clave', /^ANTHROPIC_API_KEY=\s*$/m.test(fs.readFileSync('centro-mando/.env.ejemplo', 'utf8')));

  titulo('Claude Code como motor · sin clave');
  const cli = (respuesta, extra) => { const c = { llamadas: [], ejecutar: async (args, entrada) => { c.llamadas.push({ args, entrada }); return Object.assign({ codigo: 0, error: '', salida: typeof respuesta === 'string' ? respuesta : JSON.stringify(respuesta) }, extra); } }; return c; };
  const okCli = (so) => ({ is_error: false, subtype: 'success', result: JSON.stringify(so), structured_output: so, modelUsage: { 'claude-sonnet-5': {} }, usage: { input_tokens: 5, output_tokens: 7 }, duration_ms: 18142 });
  const c2 = cli(okCli(buena));
  const rc = await L.redactar(p, 'polemico', { ejecutar: c2.ejecutar });
  const a = c2.llamadas[0].args, arg = (k) => a[a.indexOf(k) + 1];
  check('redacta por Claude Code y dice con qué motor y modelo', rc.motor === 'claude-code' && rc.modelo === 'claude-sonnet-5' && rc.ganchos.length === 3);
  check('lo llama en modo no interactivo, con salida JSON y sin guardar la sesión', a[0] === '-p' && arg('--output-format') === 'json' && a.indexOf('--no-session-persistence') !== -1);
  check('SIN herramientas, sin configuración del usuario y sin conectores', arg('--tools') === '' && a.indexOf('--safe-mode') !== -1 && a.indexOf('--strict-mcp-config') !== -1);
  check('nunca saltea permisos', !a.some((x) => /dangerously|bypassPermissions/.test(x)));
  check('el esquema viaja como JSON Schema', JSON.parse(arg('--json-schema')).required.join() === 'titulo,ganchos,placas,guion,copy,capas');
  check('la regla de los números va en el sistema y la pieza por la entrada estándar', /no sos la fuente de ningún número/.test(arg('--system-prompt')) && /POLÉMICO/.test(c2.llamadas[0].entrada) && !a.some((x) => /POLÉMICO/.test(x)));
  const rm = await L.redactar(p, 'tactico', { ejecutar: cli(okCli(mala)).ejecutar });
  check('LA MISMA GUARDA numérica corre sobre lo que devuelve Claude Code', rm.titulo === null && rm.guion === null && rm.ganchos.length === 1 && rm.descartado.length > 0);
  check('el límite del plan o un error se dice, y manda a las plantillas', /plantillas/.test(await lanzaA(() => L.redactar(p, 'tactico', { ejecutar: cli({ is_error: true, subtype: 'error_during_execution', result: 'usage limit reached' }).ejecutar }))));
  check('una salida que no es JSON se dice', /legible/.test(await lanzaA(() => L.redactar(p, 'tactico', { ejecutar: cli('no anda', { error: 'claude: command not found' }).ejecutar }))));
  check('una respuesta a la que le falta un campo se rechaza', /forma pedida/.test(await lanzaA(() => L.redactar(p, 'tactico', { ejecutar: cli(okCli({ titulo: 'x' })).ejecutar }))));
  const rq = await S.preguntar({ liga: 'lnb', zona: 'unica', pregunta: '¿Quiénes tiran mejor de tres con menos de 15 minutos?' }, { ejecutar: cli(okCli(consulta)).ejecutar });
  check('la pregunta táctica por Claude Code da la tabla del Explorador local', rq.sePuede && JSON.stringify(rq.resultado.filas) === JSON.stringify(directo.filas));
  const { z } = require('./centro-mando/node_modules/zod');
  const campos = (j) => Object.keys(j.properties).sort().join();
  check('los esquemas del CLI nombran los mismos campos que los del SDK', campos(L.ESQUEMAS_JSON.consulta) === campos(z.toJSONSchema(L.EsquemaConsulta)) && campos(L.ESQUEMAS_JSON.redaccion) === campos(z.toJSONSchema(L.EsquemaRedaccion)) &&
    L.ESQUEMAS_JSON.consulta.required.length === Object.keys(L.ESQUEMAS_JSON.consulta.properties).length);

  const env = (k, v, f) => { const prev = process.env[k]; if (v == null) delete process.env[k]; else process.env[k] = v; try { return f(); } finally { if (prev == null) delete process.env[k]; else process.env[k] = prev; } };
  check('apagada a propósito, no hay motor', L.motor() === null && L.disponible() === false && /a propósito/.test(L.motivoApagada()));
  check('forzar la API sin clave no la enciende', env('CENTRO_MANDO_MOTOR', 'api', () => L.motor()) === null);
  check('con clave, manda la API; sin clave, nunca', env('CENTRO_MANDO_MOTOR', null, () => env('ANTHROPIC_API_KEY', 'x', () => L.motor())) === 'api');
  check('forzar el CLI lo usa aunque haya clave, si está instalado', env('CENTRO_MANDO_MOTOR', 'cli', () => env('ANTHROPIC_API_KEY', 'x', () => L.motor())) === (L.cliDisponible() ? 'claude-code' : null));
  const fuenteL = fs.readFileSync('centro-mando/llm.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('las llamadas a Claude Code van de a una', /return enFila\(\(\) => pedirPorCli\(ejecutarClaude/.test(fuenteL));
  check('corre en una carpeta vacía, no en el repo', /cwd = path\.join\(os\.tmpdir\(\)/.test(fuenteL) && !/cwd: __dirname|cwd: process\.cwd/.test(fuenteL));

  titulo('La redacción que llega hecha (/agencia)');
  escribir(arm);
  const hecha = await S.redactarItem({ liga: 'lnb', zona: 'unica', uid: u, tono: 'tactico', redaccion: Object.assign({}, fiel, { ganchos: [{ estilo: 'titular', texto: 'Tu ranking de ataque está mal' }, { estilo: 'dato', texto: 'El 99,9% de la liga mide mal' }] }) });
  check('se guarda sin llamar a ningún modelo', hecha.item.propuesta.redaccion === 'ia' && hecha.item.propuesta.titulo === 'La tabla miente');
  check('y pasa por LA MISMA guarda numérica: el gancho con un número ajeno no entra', hecha.descartado.some((d) => /99/.test(d.motivo)) && !hecha.item.propuesta.ganchos.some((g) => /99/.test(g.texto)));
  check('una redacción para otro tono se rechaza', /tono/.test(await lanzaA(() => S.redactarItem({ liga: 'lnb', zona: 'unica', uid: u, tono: 'polemico', redaccion: fiel }))));
  escribir(arm);
  check('si nombra a un club del libro en una pieza anónima, se descarta entera', /nombró a alguien/.test(await lanzaA(() => S.redactarItem({ liga: 'lnb', zona: 'unica', uid: u, redaccion: fuga }))));
  const cmd = fs.readFileSync('.claude/skills/agencia/SKILL.md', 'utf8');
  check('/agencia exige confirmación antes de publicar e importar', /sin un «sí» del usuario/.test(cmd) && /Pedí confirmación/.test(cmd) && /preguntá cuáles aprobar/.test(cmd));
  // El \s+ es a propósito: la skill parte «Hacelo siempre» en dos líneas.
  check('/agencia no edita la bandeja a mano y borra siempre las placas temporales', /No edites .bandeja\.json. ni .aprendizaje\.json. a mano/.test(cmd) && /Hacelo\s+siempre/.test(cmd));
  check('/agencia usa las rutas que el servidor tiene', ['/api/bandeja', '/api/bandeja/accion', '/api/bandeja/redactar', '/api/aprendizaje', '/api/opciones'].every((r) => cmd.indexOf(r) !== -1 && fs.readFileSync('centro-mando/servidor.js', 'utf8').indexOf("'" + r + "'") !== -1));
  const hp = M.placasHtml(Object.assign({}, p, { guion: ['portada', 'corta', 'x'.repeat(400), 'fin'] }), 'g');
  check('un texto largo baja de cuerpo en la placa', /class="baj gr">corta/.test(hp) && /class="baj ch">x{400}/.test(hp));

  titulo('La narrativa de referente · placas, copy y prompt alternativo');
  const P = (rol, texto, titulo, destacado) => ({ rol, texto, titulo: titulo || '', destacado: destacado || '' });
  const serie = [P('gancho', 'Lo que la tabla no te muestra', '¿Tu ranking de ataque *miente*?'), P('evidencia', '7 de 12 equipos cambian de puesto', 'El dato'), P('evidencia', 'Una jugada no es una posesión', 'Por qué pasa'),
    P('propuesta', 'Medí por posesión antes de armar el plan', 'Qué te pide en cancha', 'El rebote ofensivo cambia la cuenta'), P('cierre', '¿Con qué vara medís tu ataque?', 'La tabla depende de la vara')];
  check('la estructura buena pasa', M.estructuraDePlacas(serie) === null);
  check('la cantidad de placas es libre entre el mínimo y el máximo', M.estructuraDePlacas(serie.slice(0, 1).concat(serie.slice(2))) === null && M.MIN_PLACAS === 4 && M.MAX_PLACAS === 10 &&
    /entre/.test(M.estructuraDePlacas(serie.slice(0, 3))) && /entre/.test(M.estructuraDePlacas(serie.slice(0, 1).concat(Array(10).fill(serie[1]), serie.slice(3)))));
  check('sin gancho al principio o sin cierre al final, no', /primera/.test(M.estructuraDePlacas(serie.slice(1).concat(serie[4]))) && /última/.test(M.estructuraDePlacas(serie.slice(0, 4).concat(serie[3]))));
  check('sin evidencia o sin propuesta, no', /evidencia/.test(M.estructuraDePlacas([serie[0], serie[3], serie[3], serie[4]])) && /propuesta/.test(M.estructuraDePlacas([serie[0], serie[1], serie[2], serie[4]])));
  check('el orden es gancho, evidencia, propuesta, cierre', /orden/.test(M.estructuraDePlacas([serie[0], serie[3], serie[1], serie[4]])));
  check('un rol inventado, no', /rol/.test(M.estructuraDePlacas([serie[0], serie[1], P('opinion', 'x'), serie[3], serie[4]])));

  const conPlacas = Object.assign({}, buena, { placas: serie, guion: [], copy: 'Tu ranking de ataque puede estar mal: 7 de 12 equipos cambian de puesto.\n\n¿Con qué vara medís?\n\n#MotorStatsAR #Pace' });
  const fp = L.filtrar(conPlacas, pieza);
  check('una redacción con placas fieles pasa entera, con su copy', fp.placas.length === 5 && /7 de 12/.test(fp.copy) && fp.descartado.length === 0);
  check('en un carrusel, el guion vacío no es un error', fp.guion === null && !fp.descartado.some((d) => d.campo === 'guion'));
  const unaMala = serie.slice(); unaMala[2] = P('evidencia', 'En 2019 la liga corría a 80 posesiones', 'Antes');
  const fm = L.filtrar(Object.assign({}, conPlacas, { placas: unaMala }), pieza);
  check('la placa del medio con un número ajeno se saca, y las demás quedan', fm.placas.length === 4 && !fm.placas.some((x) => /2019/.test(x.texto)) && fm.descartado.some((d) => /placa 3/.test(d.campo) && /2019/.test(d.motivo)));
  const sinEvidencia = [serie[0], P('evidencia', 'El 99% mide mal'), serie[3], serie[3], serie[4]];
  check('si al sacarla se rompe la estructura, se descartan todas', L.filtrar(Object.assign({}, conPlacas, { placas: sinEvidencia }), pieza).placas === null);
  const ganchoMalo = serie.slice(); ganchoMalo[0] = P('gancho', 'El 99% de los rankings está mal', 'Mirá');
  check('si el que falla es el gancho, se descartan todas', (() => { const r = L.filtrar(Object.assign({}, conPlacas, { placas: ganchoMalo }), pieza); return r.placas === null && r.descartado.some((d) => /gancho no pasó/.test(d.motivo)); })());
  const tituloMalo = serie.slice(); tituloMalo[1] = P('evidencia', 'Texto limpio', 'Los 45 mejores');
  check('el TÍTULO y el DESTACADO de una placa pasan por la misma guarda', L.filtrar(Object.assign({}, conPlacas, { placas: tituloMalo }), pieza).placas.length === 4);
  const marcas = L.filtrar(Object.assign({}, conPlacas, { placas: [P('gancho', 'Lo que *la tabla* no muestra', 'Tu ranking *miente*')].concat(serie.slice(1)), copy: '*7 de 12* equipos cambian', ganchos: [{ estilo: 'dato', texto: '*7 de 12* cambian' }] }), pieza);
  check('el resaltado *así* se conserva solo en el título de una placa', marcas.placas[0].titulo === 'Tu ranking *miente*' && marcas.placas[0].texto === 'Lo que la tabla no muestra' && marcas.copy === '7 de 12 equipos cambian\n\n' + M.HASHTAGS && marcas.ganchos[0].texto === '7 de 12 cambian');
  check('un copy con un número ajeno se descarta entero', (() => { const r = L.filtrar(Object.assign({}, conPlacas, { copy: 'El 83% de los equipos…' }), pieza); return r.copy === null && r.descartado.some((d) => d.campo === 'copy'); })());

  const pIa = M.aplicarRedaccion(p, fp);
  check('aplicadas: la pieza lleva las placas y el copy de la IA, y el DATO intacto', pIa.placas.length === 5 && pIa.copy === fp.copy && pIa.dato === p.dato && pIa.guion.length === 5);
  check('las placas que se dibujan son las de la IA', M.placasDe(pIa).length === 5 && M.placasDe(pIa)[3].destacado === 'El rebote ofensivo cambia la cuenta');
  check('el gancho elegido en pantalla va a la portada', M.placasDe(pIa, 'Otro gancho')[0].titulo === 'Otro gancho' && M.placasDe(pIa)[0].titulo === serie[0].titulo);
  const der = M.placasDe(p);
  check('sin IA, las placas salen del guion repartido en los cuatro momentos, sin una palabra nueva', M.estructuraDePlacas(Object.assign([], der)) === null || der.length < 4 ? der[0].rol === 'gancho' && der[der.length - 1].rol === 'cierre' && der.slice(1, -1).every((x) => p.guion.indexOf(x.texto) !== -1) : false);

  const hIa = M.placasHtml(pIa, null, '');
  check('una página por placa', (hIa.match(/data-document-role="page"/g) || []).length === 5);
  check('la línea gráfica de la cuenta: píldora, barra celeste, isotipo de fondo, pie y flecha', /class="pildora"/.test(hIa) && /class="barra"/.test(hIa) && /class="agua"/.test(hIa) && /Link en Bio \| @motorstats\.ar/.test(hIa) && /class="sig"/.test(hIa));
  check('Barlow Condensed en títulos y Barlow en el cuerpo; azul noche, celeste y naranja', /Barlow\+Condensed/.test(hIa) && /font-family:Barlow,/.test(hIa) && /#0a1930/.test(hIa) && /#74acdf/.test(hIa) && /#f5a623/.test(hIa));
  check('*así* en un título sale resaltado, ya escapado', /<span class="nar">miente<\/span>/.test(hIa) && M.placasHtml(Object.assign({}, pIa, { placas: [P('gancho', 't', '<u>*x*</u>')].concat(serie.slice(1)) })).indexOf('<u>') === -1);
  check('el cierre lleva el llamado a comentar, y la última placa no lleva flecha', hIa.indexOf(M.CTA_COMENTARIO.replace(/«/g, '«')) !== -1 && (hIa.match(/class="sig"/g) || []).length === 4);
  check('el destacado de la propuesta va en su tarjeta', /class="tarj v">El rebote ofensivo cambia la cuenta/.test(hIa));

  const cp = M.copyPlantilla(p, p.ganchos[0].texto);
  check('sin IA hay copy igual: frases de la pieza, llamado a comentar y hashtags', cp.indexOf(p.dato) !== -1 && cp.indexOf(M.CTA_COMENTARIO) !== -1 && /#MotorStatsAR/.test(cp));
  check('y no trae un número que no esté en la pieza', L.numerosAjenos(cp, L.piezaDe(p)).length === 0);
  const pr = M.promptDeCopy(pIa);
  check('el prompt alternativo lleva la pieza, las placas y la regla de los números', pr.indexOf(pIa.dato) !== -1 && /REGLA QUE NO SE NEGOCIA/.test(pr) && /\[Evidencia\]/.test(pr) && /\[Propuesta\]/.test(pr) && /referente/.test(pr));
  check('lo arma el código: no trae un número ajeno a la pieza (salvo las consignas de formato)', L.numerosAjenos(pr.split('TÍTULO:')[1], { p: L.piezaDe(pIa), x: pIa.placas }).length === 0);
  check('el prompt de una pieza anónima no nombra a nadie del libro', lanza(() => GC.verificarAnonimo({ t: M.promptDeCopy(M.deReceta(GC.anonimizar(GC.nivel2(idx, [], { nivel: 'LIGA_NACIONAL', piezas: ['CR-02'] })).piezas[0])) }, GC.nombresDelLibro(idx))) === null);
  const md = M.resumenMd(pIa, null, '');
  check('el resumen exportado trae placas, copy y prompt', /## Placas/.test(md) && /## Copy sugerido para Instagram/.test(md) && /## Prompt alternativo para el copy/.test(md) && md.indexOf(fp.copy) !== -1);
  check('el sistema del redactor pide la voz de referente y los cuatro momentos', /REFERENTE/.test(L.SISTEMA_REDACCION) && ['GANCHO', 'EVIDENCIA', 'PROPUESTA', 'CIERRE'].every((x) => L.SISTEMA_REDACCION.indexOf(x) !== -1) && /NO es fija/.test(L.SISTEMA_REDACCION));
  check('y deja la lectura táctica como lectura, sin hechos inventados', /no como un hecho medido/.test(L.SISTEMA_REDACCION) && /no inventes hechos sobre equipos, jugadores, planteles, canchas/.test(L.SISTEMA_REDACCION));

  titulo('«A medida» · la idea libre, de punta a punta');
  const enBandeja = () => { try { return JSON.parse(fs.readFileSync(require('path').join(DATOS_TMP, 'centro-mando', 'bandeja.json'), 'utf8')).bandejas['lnb-unica'].items; } catch (e) { return []; } };
  const antesL = enBandeja().length;
  const lb = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'USG% contra TS% con al menos 20 minutos' });
  check('devuelve qué entendió, la tabla y una propuesta', lb.ok && lb.lectura.ok && lb.lectura.entendido.length === 3 && !!lb.resultado.cruce && !!lb.propuesta && /^LAB-/.test(lb.propuesta.id));
  check('la tabla es la del Explorador local, fila por fila', JSON.stringify(lb.resultado.filas) === JSON.stringify(E.explorar(idx, 'jugadores', lb.consulta).filas));
  check('la tabla va con nombres y la propuesta sale anónima y verificada', lb.resultado.filas.some((x) => /PEREZ/.test(x.jugador)) && lanza(() => GC.verificarAnonimo(lb.propuesta, GC.nombresDelLibro(idx))) === null && /Jugador 1/.test(JSON.stringify(lb.propuesta.datos)));
  check('el título es lo que se escribió, y trae ganchos', lb.propuesta.titulo === 'USG% contra TS% con al menos 20 minutos' && lb.propuesta.ganchos.length >= 2);
  const larga2 = '¿Por qué o cómo influye el RO% en las victorias y qué tan decisivo es? Tener en cuenta aquellos equipos que dominan el cristal en toda la liga y cómo influye en el % de victorias.';
  const lf = await S.libre({ liga: 'lnb', zona: 'unica', texto: larga2 });
  check('la prueba de fuego, de punta a punta: cruce con victorias, título entero y ganchos sin cortar', lf.ok && lf.resultado.cruce.b === 'WIN%' && lf.resultado.filas.length === idx.lista().length && lf.propuesta.titulo === '¿Por qué o cómo influye el RO% en las victorias y qué tan decisivo es?' &&
    [lf.propuesta.titulo, lf.propuesta.dato].concat(lf.propuesta.ganchos.map((g) => g.texto)).every((t) => /[.?!]$/.test(t)) && !/\b1 quedan\b/.test(lf.propuesta.dato));
  check('y sus placas de plantilla tampoco traen un texto cortado', M.placasDe(lf.propuesta, lf.propuesta.ganchos[0].texto).every((x) => !/[a-záéíóúñ]$/.test(x.titulo || '.') || x.titulo === lf.propuesta.ganchos[0].texto));
  check('todo número de la propuesta sale del cruce o del texto', L.numerosAjenos(lb.propuesta.dato, { c: lb.resultado.cruce, t: lb.propuesta.titulo, x: lb.resultado.condicionesTexto }).length === 0);
  check('buscar no toca la bandeja', !lb.enBandeja && enBandeja().length === antesL);
  const lb2 = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'USG% contra TS% con al menos 20 minutos', aBandeja: true });
  check('mandarla la deja arriba de la bandeja, pendiente', !!lb2.enBandeja && enBandeja().length === antesL + 1 && enBandeja()[0].propuesta.id === lb2.enBandeja && enBandeja()[0].estado === 'pendiente');
  const club = idx.lista()[0].nombre;
  const lb3 = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'ritmo de ' + club + ' contra rebote ofensivo' });
  check('un texto que nombra a un club no llega al título: sale el del generador, y se avisa', !!lb3.propuesta && lb3.propuesta.titulo.toUpperCase().indexOf(club.toUpperCase()) === -1 && lb3.avisos.some((a) => /anónimas/.test(a)), club);
  const lb4 = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'altura de los pivotes' });
  check('lo que no existe vuelve sin tabla ni propuesta, con el motivo', lb4.ok === false && !lb4.resultado && !lb4.propuesta && /altura/i.test(lb4.lectura.motivo));
  check('el grupo del cruce y el tope se pueden elegir', (await S.libre({ liga: 'lnb', zona: 'unica', texto: 'USG% contra TS%', grupo: 'altoAlto', top: 3 })).resultado.cruce.grupo === 'altoAlto' &&
    (await S.libre({ liga: 'lnb', zona: 'unica', texto: 'USG% contra TS%', grupo: 'altoAlto', top: 3 })).resultado.filas.length === 3);
  check('el nivel forzado manda sobre el texto', (await S.libre({ liga: 'lnb', zona: 'unica', texto: 'ritmo y pérdidas', nivel: 'partidos' })).resultado.nivel === 'partidos');
  check('la página tiene la idea libre y dice qué entendió antes que la tabla', /id="l-texto"/.test(fs.readFileSync('centro-mando/index.html', 'utf8')) && /api\('\/api\/libre'/.test(fs.readFileSync('centro-mando/index.html', 'utf8')) && /Aproximación · /.test(fs.readFileSync('centro-mando/index.html', 'utf8')));

  titulo('El buscador · una variable que el libro no trae');
  {
    const LB2 = require('./centro-mando/libre.js');
    const cat2 = E.catalogo(idx);
    const li2 = (t, o) => LB2.interpretarLibre(t, cat2, Object.assign({ libro: 'LIGA DE PRUEBA' }, o || {}));
    const u23 = li2('jugadores U23 con más puntos');
    check('un filtro por edad no se ignora en silencio: se desactiva y se dice, con el nombre del libro', u23.ok && u23.omitidos.length === 1 && u23.omitidos[0].variable === 'EDAD' &&
      u23.omitidos[0].texto.indexOf('⚠️ El libro actual de LIGA DE PRUEBA no contiene la variable EDAD. Se desactiva este filtro para evitar datos engañosos.') === 0);
    const menos23 = li2('puntos de jugadores de menos de 23 años');
    check('el número de una variable que falta NO se le pasa a la métrica de al lado', menos23.consulta.condiciones.length === 0 && menos23.consulta.orden === 'PTS' && /«menos de 23» era sobre EDAD: no se aplicó/.test(menos23.omitidos[0].texto));
    const varios = li2('extranjeros con más de 1,95 de altura que más anotan');
    check('altura y nacionalidad, cada una con su aviso; y son de personas', varios.omitidos.map((x) => x.variable).sort().join() === 'ALTURA,NACIONALIDAD' && varios.consulta.condiciones.length === 0 && varios.nivel === 'jugadores');
    check('posición, cuartos, clutch y zona de tiro también se avisan', ['los bases que más asisten', 'puntos en el último cuarto', 'triples desde la esquina', 'uso en el clutch'].every((t) => li2(t).omitidos.length === 1));
    check('una variable que falta se avisa una sola vez', li2('juveniles u21 y u23 con más puntos').omitidos.length === 1 && li2('juveniles u21 y u23 con más puntos').omitidos[0].frases.length === 3);
    check('lo que el panel no usa (+/-) no es una variable que falte', (() => { const x = li2('uso y +/- de los jugadores'); return x.omitidos.length === 0 && x.noExiste.length === 1; })());
    check('una consulta sin variables faltantes no avisa nada', li2('uso contra true shooting').omitidos.length === 0);
    const ru = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'jugadores U23 con más puntos' });
    check('con un filtro desactivado NO se arma la pieza: se muestra la tabla y se pide aceptar', ru.ok && ru.propuesta === null && ru.pideAceptar === true && ru.resultado.filas.length > 0 && ru.resultado.calidad.certificado === false && ru.resultado.calidad.filtros.omitidos.length === 1 && /LIGA NACIONAL/.test(ru.resultado.calidad.filtros.omitidos[0]));
    check('y no se puede mandar a la bandeja sin aceptar', (await S.libre({ liga: 'lnb', zona: 'unica', texto: 'jugadores U23 con más puntos', aBandeja: true })).enBandeja === undefined);
    const ra = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'jugadores U23 con más puntos', aceptarOmitidos: true });
    check('aceptando, la pieza sale SIN prometer el filtro: otro título, y el aviso adentro', !!ra.propuesta && !/u23/i.test(ra.propuesta.titulo) && ra.propuesta.avisos.some((a) => /no contiene la variable EDAD/.test(a)) && L.piezaDe(ra.propuesta).limites.some((a) => /EDAD/.test(a)) && ra.propuesta.datos.calidad.certificado === false);

    titulo('El buscador · tabla multivariable e índice combinado');
    const multi = li2('minutos, uso, plays y puntos de los jugadores');
    check('más de dos métricas no se fuerzan a un cruce: tabla con todas, ordenada por la primera', !multi.consulta.cruce && multi.consulta.metricas.join() === 'MIN,USG%,PLAYS,PTS' && multi.consulta.orden === 'MIN' && multi.consulta.top === 50);
    const rm2 = E.explorar(idx, 'jugadores', multi.consulta);
    check('salen todas las columnas pedidas, ordenadas por la líder', ['MIN', 'USG%', 'PLAYS', 'PTS'].every((k) => rm2.columnas.some((x) => x.id === k)) && rm2.cruce === null && rm2.filas.every((x, i, a) => !i || a[i - 1].valores.MIN >= x.valores.MIN));
    check('dos métricas sin «contra» tampoco se cruzan; con «contra», sí', !li2('minutos y puntos de los jugadores').consulta.cruce && li2('minutos contra puntos de los jugadores').consulta.cruce.join() === 'MIN,PTS');
    const ind = li2('minutos, uso, plays y puntos de los jugadores, índice combinado');
    const ri = E.explorar(idx, 'jugadores', ind.consulta);
    check('con «índice combinado» se ordena por el índice, que va primero y dice cómo se armó', ind.consulta.indice.length === 4 && ri.orden === 'INDICE' && ri.columnas[0].id === 'INDICE' && /promedio de los percentiles/.test(ri.columnas[0].nombre) && ri.filas.every((x, i, a) => !i || a[i - 1].valores.INDICE >= x.valores.INDICE));
    check('el índice es el promedio de los percentiles entre los que cumplen, a mano', (() => {
      const pasan = idx.liga.jugadores.filter((j) => j.__califica && ['MIN', 'USG%', 'PLAYS', 'PTS'].every((k) => typeof j[k] === 'number'));
      const pct = (k, v) => { let m = 0, ig = 0; pasan.forEach((j) => { if (j[k] < v) m++; else if (j[k] === v) ig++; }); return (m + 0.5 * ig) / pasan.length * 100; };
      const j0 = pasan.find((j) => j.NOMBRES === ri.filas[0].jugador);
      return ri.cumplen === pasan.length && ri.filas[0].valores.INDICE === Math.round(['MIN', 'USG%', 'PLAYS', 'PTS'].reduce((t, k) => t + pct(k, j0[k]), 0) / 4 * 10) / 10;
    })());
    check('en una métrica donde menos es mejor, el índice se da vuelta', (() => { const x = E.explorar(idx, 'equipos', { indice: ['PePP%', 'RTNG DEF'], top: 50 }); const peor = x.filas[x.filas.length - 1], mejor = x.filas[0]; return mejor.valores['PePP%'] + mejor.valores['RTNG DEF'] / 1000 < peor.valores['PePP%'] + peor.valores['RTNG DEF'] / 1000 || mejor.valores['RTNG DEF'] < peor.valores['RTNG DEF']; })());
    check('un índice que no entra entero en la vista NO certifica la muestra', ri.cumplen > 50 && ri.calidad.muestra.ok === false && /VISTA RECORTADA/.test(ri.calidad.muestra.texto));

    titulo('El buscador · por partido contra totales');
    const tj = E.explorar(idx, 'jugadores', { metricas: ['PTS', 'T3I', 'T3%'], orden: 'PTS', escala: 'total', top: 50 });
    const j1 = idx.liga.jugadores.find((j) => j.NOMBRES === tj.filas[0].jugador);
    const log1 = idx.liga.jugadorPartidos.get(SGADD.clavePersona(j1.NOMBRES)).filter((r) => r.__equipo === SGADD.claveEquipo(j1.EQUIPO));
    check('el total de un jugador es la SUMA de su partido a partido, no el promedio por los partidos', tj.filas[0].valores.PTS === log1.reduce((t, r) => t + (r.PTS || 0), 0) && tj.filas[0].valores.PTS > j1.PTS * 3);
    check('aunque el promedio de la hoja diga otra cosa: el total no se arma multiplicándolo', (() => {
      /* Un libro con el promedio de un jugador mal cargado: su total tiene que seguir siendo lo que sumó. */
      const idxT = SGADD.construirIndice(JSON.parse(JSON.stringify(hojas)), { fase: 'REGULAR', torneo: SGADD.TORNEO_TOTAL });
      const jt = idxT.liga.jugadores.find((j) => j.NOMBRES === j1.NOMBRES && j.EQUIPO === j1.EQUIPO);
      jt.PTS = 99;
      const fila = E.explorar(idxT, 'jugadores', { metricas: ['PTS'], orden: 'PTS', escala: 'total', top: 50 }).filas.find((x) => x.jugador === j1.NOMBRES);
      return fila.valores.PTS === log1.reduce((t, r) => t + (r.PTS || 0), 0) && fila.valores.PTS !== 99 * jt.PJ;
    })());
    check('las cuentas van rotuladas «tot.» y las tasas no cambian', tj.columnas.find((x) => x.id === 'PTS').label === 'PTS tot.' && tj.columnas.find((x) => x.id === 'PTS').escala === 'total' && tj.columnas.find((x) => x.id === 'T3%').escala === 'tasa' && tj.filas[0].valores['T3%'] === j1['T3%'] && tj.escala === 'total' && /TOTALES/.test(tj.calidad.escala));
    check('por defecto es por partido, y lo dice', (() => { const x = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS' }); return x.escala === 'promedio' && x.columnas[0].label === 'PTS' && /PROMEDIOS por partido/.test(x.calidad.escala) && x.filas[0].valores.PTS === Math.max.apply(null, idx.liga.jugadores.map((j) => j.PTS || 0)); })());
    check('el total de un equipo es el de sus partidos', (() => { const x = E.explorar(idx, 'equipos', { metricas: ['PTS'], orden: 'PTS', escala: 'total', top: 50 }); return x.filas.every((y) => { const e = idx.lista().find((z) => z.nombre === y.equipo); return y.valores.PTS === e.totales.propio.PTS; }); })());
    check('el orden por total no es el orden por promedio', (() => { const a = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS', top: 20 }).filas.map((x) => x.jugador).join('|'), b = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS', escala: 'total', top: 20 }).filas.map((x) => x.jugador).join('|'); return a !== b; })());
    check('«totales» pide la escala; «rebotes totales» es una métrica, no una escala', li2('puntos totales de los jugadores').consulta.escala === 'total' && !li2('rebotes totales y puntos de los equipos').consulta.escala && li2('rebotes totales y puntos de los equipos').consulta.metricas[0] === 'RT%');
    check('un partido no tiene total', E.explorar(idx, 'partidos', { metricas: ['PTS'], orden: 'PTS', escala: 'total' }).escala === 'promedio');

    titulo('El buscador · el piso de volumen automático');
    const pt = E.explorar(idx, 'jugadores', li2('triples de los jugadores').consulta);
    const califPj = idx.liga.jugadores.filter((j) => j.__califica && !(j.PJ < 3));
    const corte = (() => { const o = califPj.map((j) => j.T3I).filter((v) => typeof v === 'number').sort((a, b) => a - b); return Math.round(o[Math.floor((o.length - 1) * 0.25)] * 10) / 10; })();
    check('ordenar por una efectividad aplica el piso con números de ESTA liga', pt.calidad.piso.aplicado === true && pt.condiciones.some((x) => x.metrica === 'PJ' && x.valor === 3 && x.auto) && pt.condiciones.some((x) => x.metrica === 'T3I' && x.valor === corte && x.auto), JSON.stringify(pt.condiciones) + ' corte ' + corte);
    check('y lo informa en el encabezado, pieza por pieza', new RegExp('MIN ≥ ' + SGADD.formatear('MIN', idx.liga.minJugador).replace('.', '\\.')).test(pt.calidad.piso.texto) && /PJ ≥ 3/.test(pt.calidad.piso.texto) && /T3I ≥ /.test(pt.calidad.piso.texto) && /cuartil más bajo/.test(pt.calidad.piso.texto));
    check('todas las filas lo cumplen', pt.filas.every((x) => x.valores.T3I >= corte && x.valores.PJ >= 3 && x.califica));
    check('el primero ya no es un 1 de 1', pt.filas[0].valores['T3%'] < 1 && E.explorar(idx, 'jugadores', { metricas: ['T3%'], orden: 'T3%' }).filas[0].valores['T3%'] > pt.filas[0].valores['T3%']);
    check('un piso pedido a mano no se pisa', (() => { const x = E.explorar(idx, 'jugadores', li2('triples con al menos 4 t3i en jugadores').consulta); return x.condiciones.filter((y) => y.metrica === 'T3I').length === 1 && x.condiciones.find((y) => y.metrica === 'T3I').valor === 4 && /el piso que pediste/.test(x.calidad.piso.texto); })());
    check('si se filtró por minutos a propósito, no se exige el umbral de la liga', (() => { const x = E.explorar(idx, 'jugadores', li2('triples con menos de 15 minutos').consulta); return x.filas.every((y) => y.valores.MIN < 15) && /minutos: los que pediste/.test(x.calidad.piso.texto) && x.filas.length > 0; })());
    check('lo que no es una efectividad no lleva piso', E.explorar(idx, 'jugadores', li2('puntos de los jugadores').consulta).calidad.piso.aplicado === false && E.explorar(idx, 'jugadores', li2('puntos de los jugadores').consulta).calidad.piso.ok === true);
    check('en equipos no hace falta: la temporada entera', (() => { const x = E.explorar(idx, 'equipos', li2('eFG% de los equipos').consulta).calidad.piso; return x.ok && !x.aplicado && /temporada entera/.test(x.texto); })());
    check('sin piso automático ni manual, el diagnóstico lo denuncia', (() => { const x = E.explorar(idx, 'jugadores', { metricas: ['T3%'], orden: 'T3%' }).calidad; return x.piso.ok === false && /SIN PISO/.test(x.piso.texto) && x.certificado === false; })());

    titulo('El buscador · solo activos');
    const todos = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS', top: 50 });
    const act = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS', top: 50, activos: 4 });
    const activoAMano = (j, n) => { const e = idx.lista().find((x) => x.clave === SGADD.claveEquipo(j.EQUIPO)); const ult = new Set(e.partidos.slice().sort((a, b) => a.__fecha - b.__fecha).slice(-n).map((p) => p.__id)); return (idx.liga.jugadorPartidos.get(SGADD.clavePersona(j.NOMBRES)) || []).some((r) => r.__equipo === e.clave && ult.has(r.__id) && r.MIN > 0); };
    const inact = idx.liga.jugadores.filter((j) => typeof j.PTS === 'number' && !activoAMano(j, 4)).length;
    check('saca a los que no sumaron minutos en las últimas 4 fechas de su equipo, contados a mano', act.inactivos === inact && inact > 0 && act.cumplen === todos.cumplen - inact, act.inactivos + ' vs ' + inact);
    check('y lo dice entre los filtros aplicados', act.calidad.filtros.aplicados.some((a) => new RegExp('últimas 4 fechas de su equipo\\. ' + inact + ' quedaron afuera').test(a)));
    check('con más fechas de margen quedan afuera menos', E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS', activos: 10 }).inactivos <= act.inactivos);
    check('sin pedirlo no se saca a nadie', todos.inactivos === 0 && !todos.calidad.filtros.aplicados.some((a) => /activos/.test(a)));
    check('«activos» y «últimas N fechas» se leen del texto', li2('puntos de los jugadores activos').consulta.activos === E.FECHAS_ACTIVO && li2('puntos de los jugadores activos en las últimas 6 fechas').consulta.activos === 6 && !li2('puntos de los jugadores').consulta.activos);
    check('no aplica a equipos', E.explorar(idx, 'equipos', { metricas: ['PTS'], activos: 4 }).inactivos === 0);

    titulo('El buscador · el diagnóstico de calidad');
    const cz2 = E.explorar(idx, 'equipos', { cruce: ['RO%', 'WIN%'], grupo: 'todos', top: 50 }).calidad;
    check('los tres puntos y la escala, siempre', ['muestra', 'filtros', 'piso', 'escala', 'certificado'].every((k) => k in cz2) && Array.isArray(cz2.filtros.aplicados) && Array.isArray(cz2.filtros.omitidos));
    check('un cruce de equipos entero queda certificado', cz2.certificado === true && cz2.muestra.ok && cz2.muestra.n === idx.lista().length && /sin recortes/.test(cz2.muestra.texto));
    check('un ranking no es un recorte: sus 10 primeros son lo pedido', (() => { const x = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS' }).calidad.muestra; return x.ok === true && x.ranking === true && /RANKING: los 10 primeros de/.test(x.texto); })());
    check('un cruce que no entra entero NO se certifica', (() => { const x = E.explorar(idx, 'jugadores', { cruce: ['USG%', 'TS%'], grupo: 'todos', top: 50 }).calidad; return x.muestra.ok === false && x.certificado === false && /las medianas se calcularon sobre todos/.test(x.muestra.texto); })());
    check('la N del diagnóstico es la de la tabla', (() => { const x = E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS', soloCalificados: true }); return x.calidad.muestra.n === x.cumplen && x.calidad.filtros.aplicados.some((a) => /califican por minutos/.test(a)); })());
    check('un filtro desactivado quita el certificado', E.certificar({ muestra: { ok: true }, piso: { ok: true }, filtros: { aplicados: [], omitidos: ['x'] } }).certificado === false && E.certificar({ muestra: { ok: true }, piso: { ok: true }, filtros: { aplicados: [], omitidos: [] } }).certificado === true);
    check('el diagnóstico viaja en la pieza: lo lee la IA', (() => { const x = E.aPropuesta(E.explorar(idx, 'equipos', { cruce: ['RO%', 'WIN%'], grupo: 'todos', top: 50 }), '', 'q'); return L.piezaDe(x).numeros.calidad.certificado === true && L.piezaDe(x).numeros.escala === 'promedio'; })());
    const htmlQ = fs.readFileSync('centro-mando/index.html', 'utf8');
    check('la pantalla lo muestra ANTES de la tabla, y tiene la escala, los activos y el permiso para seguir', /return calidad \+ cab \+ cruce/.test(htmlQ) && /Datos certificados para redactar/.test(htmlQ) && /id="l-escala"/.test(htmlQ) && /id="l-activos"/.test(htmlQ) && /id="l-aceptar"/.test(htmlQ) && /Desactivados por falta de columna/.test(htmlQ));
  }

  titulo('Lo que se ve es lo que se cuenta');
  {
    const N = idx.lista().length;
    const lt = await S.libre({ liga: 'lnb', zona: 'unica', texto: '¿Cómo influye el RO% en las victorias de los equipos?' });
    const R = lt.resultado, K = R.cruce;
    check('un cruce de equipos muestra a TODOS: las filas son la N del resumen', R.filas.length === N && K.n === N && R.enTabla === N && lt.propuesta.datos.filas.length === N, R.filas.length + ' de ' + N);
    check('dice sobre cuántos se calculó la mediana', K.base === 'Medianas calculadas sobre N = ' + N + ' equipos del libro, todos los que tienen las dos métricas.');
    check('cada fila dice de qué lado de cada mediana cae, y contarlas da el resumen', R.filas.filter((x) => x.sobreA).length === K.altosA && R.filas.filter((x) => x.sobreA && x.sobreB).length === K.cuadrantes.altoAlto && R.filas.filter((x) => !x.sobreA && x.sobreB).length === K.cuadrantes.bajoAlto);
    check('la tabla va ordenada por la primera: la mediana la parte en un solo lugar', R.filas.every((x, i, a) => !i || !(x.sobreA && !a[i - 1].sobreA)));
    check('lo que lee la IA son esas mismas filas, con sus marcas', (() => { const pz = L.piezaDe(lt.propuesta); return pz.numeros.filas.length === N && pz.numeros.filas.every((x, i) => x.sobreA === R.filas[i].sobreA && x.sobreB === R.filas[i].sobreB && x.texto['WIN%'] === R.filas[i].texto['WIN%']) && pz.numeros.cruce.n === N; })());
    const hp = M.placasHtml(Object.assign({}, lt.propuesta, { datos: Object.assign({}, lt.propuesta.datos, { filas: lt.propuesta.datos.filas.slice(0, 12) }), muestra: Object.assign({}, lt.propuesta.muestra, { filasDelGrupo: 12 }) }), lt.propuesta.titulo, '');
    check('la placa de la tabla trae la línea de la mediana, las marcas y la N', /<tr class="med">/.test(hp) && /▲/.test(hp) && /▼/.test(hp) && new RegExp('N = ' + N + ' · ▲▼ contra la mediana de % Victorias').test(hp) && !/se muestran/.test(hp));
    const hpT = M.placasHtml(lt.propuesta, lt.propuesta.titulo, '');
    check('y si no entran todas, lo dice: nunca una tabla recortada en silencio', N <= M.FILAS_EN_PLACA ? !/se muestran/.test(hpT) : new RegExp('se muestran ' + M.FILAS_EN_PLACA + ' de ' + N).test(hpT));
    const lj = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'USG% contra TS% en jugadores', grupo: 'todos' });
    check('con más casos que el tope, la tabla dice cuántas muestra de cuántas, y la pieza lo lleva como límite', lj.resultado.enTabla > 50 && lj.resultado.filas.length === 50 && lj.propuesta.avisos.some((a) => new RegExp('La tabla muestra 50 de ' + lj.resultado.enTabla).test(a)) && L.piezaDe(lj.propuesta).limites.length >= 1);
    check('un ranking sigue saliendo de a 10, y lo dice', (() => { const x = E.aPropuesta(E.explorar(idx, 'jugadores', { metricas: ['PTS'], orden: 'PTS' }), '', 'r'); return x.datos.filas.length === 10 && x.muestra.filasDelGrupo > 10 && x.avisos.some((a) => /La tabla muestra 10 de/.test(a)); })());
    const html2 = fs.readFileSync('centro-mando/index.html', 'utf8');
    check('la pantalla pinta la línea de la mediana, las marcas, «se muestran X de Y» y el volumen al lado', /class="med"/.test(html2) && /Se muestran las /.test(html2) && /Se muestran ' \+ r\.filas\.length \+ ' de '/.test(html2) && /volumenDe/.test(html2) && /esc\(k\.base\)/.test(html2));

    titulo('El autochequeo de cada pieza');
    const ac = (p) => { const o = {}; M.autochequeo(p).forEach((x) => { o[x.id] = x; }); return o; };
    const a1 = ac(lt.propuesta);
    check('son tres preguntas, siempre', M.autochequeo(lt.propuesta).length === 3 && M.autochequeo({ ok: true, id: 'CR-01', datos: { cambian: 7 } }).length === 3);
    check('1 · filas: con las ' + N + ' a la vista' + (N <= M.FILAS_EN_PLACA ? ' pasa' : ' en pantalla y ' + M.FILAS_EN_PLACA + ' en la placa, avisa'), a1.filas.ok === (N <= M.FILAS_EN_PLACA));
    check('1 · filas: una tabla que muestra 50 de más, NO pasa y dice cuántas', (() => { const x = ac(lj.propuesta).filas; return x.ok === false && /se muestran 50/.test(x.detalle); })());
    check('1 · filas: una receta sin tabla no aplica', ac({ ok: true, id: 'CR-01', datos: { cambian: 7 } }).filas.ok === null);
    check('2 · volumen: en equipos el volumen es la temporada, y pasa si está a la vista', ac((await S.libre({ liga: 'lnb', zona: 'unica', texto: 'eFG% contra victorias en equipos' })).propuesta).volumen.ok === true);
    const sinPiso = await S.libre({ liga: 'lnb', zona: 'unica', texto: 'triples con menos de 15 minutos' });
    check('2 · volumen: un T3% de jugadores sale con su piso automático, y pasa', (() => { const x = ac(sinPiso.propuesta).volumen; return x.ok === true && /un piso de/.test(x.detalle) && sinPiso.resultado.calidad.piso.aplicado === true; })());
    check('2 · volumen: sin piso (una tabla armada a mano en el laboratorio) NO pasa', (() => { const x = ac(E.aPropuesta(E.explorar(idx, 'jugadores', { metricas: ['T3%'], orden: 'T3%' }), '', 'v')).volumen; return x.ok === false && /no tiene un piso de T3I/.test(x.detalle); })());
    check('2 · volumen: con el piso pedido, pasa', ac((await S.libre({ liga: 'lnb', zona: 'unica', texto: 'triples con menos de 15 minutos y al menos 2 t3i' })).propuesta).volumen.ok === true);
    check('2 · volumen: lo que no es una efectividad pasa sin más', ac((await S.libre({ liga: 'lnb', zona: 'unica', texto: 'ritmo de los equipos' })).propuesta).volumen.ok === true);
    check('3 · copy: sin redactar, todavía no aplica', a1.copy.ok === null && /plantilla/.test(a1.copy.detalle));
    const P1 = 'Cargar el cristal no gana solo. Con estos equipos la relación es débil, y eso ya es una postura: el que arma su plan alrededor del rebote ofensivo está apostando a una variable que explica poco de lo que pasa.';
    const P2 = 'Detrás de este número hay una tensión de la cancha: mandar jugadores al rebote ofensivo te saca gente del balance defensivo, y el rival sale de contraataque con ventaja antes de que llegues al retroceso.';
    const P3 = 'El que no lo mide decide la charla técnica a ciegas y regala posesiones en el cierre. El que lo cruza con sus pérdidas y su tiro sabe a qué rival apretar en el cristal y contra cuál conviene volver a defender.';
    const Q3 = '¿Sabés cuántos contraataques concediste por ir al rebote?\n¿Quién de los tuyos vuelve primero a defender?\n¿Cuándo mediste por última vez tu balance defensivo?';
    const copyOk = [P1, P2, P3, Q3, 'Comentá CONTEXTO.'].join('\n\n') + '\n\n' + M.HASHTAGS;
    const capasOk = { porQue: 'mandar jugadores al rebote ofensivo te saca gente del balance defensivo', dolor: 'El que no lo mide decide la charla técnica a ciegas y regala posesiones en el cierre.', beneficio: 'sabe a qué rival apretar en el cristal y contra cuál conviene volver a defender' };
    const red = (copy, capas) => Object.assign({}, lt.propuesta, { redaccion: 'ia', copy, capas });
    check('3 · copy: tres párrafos, tres preguntas y las tres capas señaladas, pasa', ac(red(copyOk, capasOk)).copy.ok === true && ac(red(copyOk, capasOk)).copy.capas.dolor === capasOk.dolor);
    check('3 · copy: con dos párrafos no pasa', (() => { const x = ac(red([P1, P2, Q3].join('\n\n'), capasOk)).copy; return x.ok === false && /párrafo/.test(x.detalle); })());
    check('3 · copy: con dos preguntas no pasa', (() => { const x = ac(red([P1, P2, P3, '¿Sabés cuántos contraataques concediste?\n¿Quién vuelve primero a defender?'].join('\n\n'), capasOk)).copy; return x.ok === false && /pregunta/.test(x.detalle); })());
    check('3 · copy: sin una capa señalada no pasa, y dice cuál', (() => { const x = ac(red(copyOk, { porQue: capasOk.porQue, dolor: null, beneficio: capasOk.beneficio })).copy; return x.ok === false && /el dolor/.test(x.detalle) && !/el beneficio/.test(x.detalle); })());
    check('3 · copy: si copia el dato del generador palabra por palabra, no pasa', (() => { const x = ac(red(copyOk.replace(P1, P1 + ' ' + lt.propuesta.dato), capasOk)).copy; return x.ok === false && /palabra por palabra/.test(x.detalle); })());
    check('3 · copy: las capas como rótulo no pasan', ac(red(copyOk.replace(P3, 'El dolor de no verlo: ' + P3), capasOk)).copy.ok === false);

    titulo('Las capas que señala la IA se verifican contra el copy');
    const baseC = { id: 'X', titulo: 't', dato: 'd', guion: [], numeros: {} };
    const salidaC = (capas) => ({ titulo: 't', ganchos: [], guion: [], placas: [], copy: [P1, P2, P3, Q3].join('\n\n') + '\n\n#uno #dos', capas });
    const fc = L.filtrar(salidaC(capasOk), baseC);
    check('una cita que está en el copy vale', fc.capas.porQue === capasOk.porQue && fc.capas.dolor === capasOk.dolor && fc.capas.beneficio === capasOk.beneficio);
    check('una cita que NO está en el copy no vale: el modelo no puede decir que cumplió sin haberlo escrito', L.filtrar(salidaC(Object.assign({}, capasOk, { dolor: 'Perdés partidos por no medir esto, y lo sabés.' })), baseC).capas.dolor === null);
    check('ni la misma oración para dos capas, ni una cita de tres palabras', (() => { const x = L.filtrar(salidaC({ porQue: capasOk.porQue, dolor: capasOk.porQue, beneficio: 'sabe a qué rival' }), baseC).capas; return x.porQue === capasOk.porQue && x.dolor === null && x.beneficio === null; })());
    check('sin copy no hay capas, y una redacción sin el campo no se rechaza', L.filtrar({ titulo: 't', ganchos: [], guion: [], placas: [], copy: '' }, baseC).capas.dolor === null &&
      (await L.redactar(p, 'tactico', { ejecutar: cli(okCli(buena)).ejecutar })).capas.porQue === null);
    check('el prompt pide el autochequeo y el volumen antes que el adjetivo', /TU AUTOCHEQUEO/.test(L.SISTEMA_REDACCION) && /copiadas TEXTUALES/.test(L.SISTEMA_REDACCION) && /EL VOLUMEN ANTES QUE EL ADJETIVO/.test(L.SISTEMA_REDACCION) && /no hables de filas que la pieza no trae/.test(L.SISTEMA_REDACCION));
    check('la tarjeta muestra el autochequeo y las citas, y el copy de la IA reemplaza al de plantilla', /r\.autochequeo/.test(html2) && /blockquote/.test(html2) && /reemplazó al de plantilla/.test(html2));

    titulo('Los conectores locales');
    /* Un catálogo de mentira: los tests no salen a la red. */
    const catF = { catalogo: { 'liga-nacional-2026-27': { tipo: 'torneo', categorias: { 'lnb-2026-27': { sheetId: 'x' } } }, deportivo: { categorias: { 'deportivo-primera': { sheetId: 'y', torneo: 'apb-2026-masculino', zona: 'b' } } }, jujuy: { categorias: { 'jujuy-primera': {} } } }, origen: 'kv', aviso: null };
    const cx = await S.conectores({ catalogo: catF });
    check('un libro conectado, uno sin libro y uno que el catálogo no tiene, cada uno con su motivo', (() => { const l = (n) => cx.conectores.find((x) => x.nombre.indexOf('Libro · ') === 0 && x.detalle.indexOf(n) !== -1); return l('deportivo/deportivo-primera').ok === true && l('jujuy/jujuy-primera').ok === false && /todavía no tiene libro/.test(l('jujuy/jujuy-primera').detalle) && l('reconquista/reconquista-primera').ok === false; })());
    check('lee el archivo del torneo de la zona enganchada y el del torneo mismo', cx.conectores.filter((x) => x.nombre.indexOf('Torneo · ') === 0 && x.ok).length === 2 && cx.conectores.some((x) => /torneos\/apb-2026-masculino\.json/.test(x.detalle)));
    check('con el catálogo de respaldo, lo dice', (await S.conectores({ catalogo: { catalogo: {}, origen: 'codigo', aviso: null } })).conectores[0].ok === false);
    const de = (n) => cx.conectores.filter((x) => x.nombre.indexOf(n) === 0);
    check('revisa el catálogo, un libro por zona, los torneos, los escudos, la cola, la bandeja y el historial', de('Catálogo').length === 1 && de('Libro · ').length === Object.keys(GC.LIGAS).reduce((a, l) => a + Object.keys(GC.LIGAS[l].zonas).length, 0) && de('Escudos · ').length === Object.keys(GC.LIGAS).length && de('Cola de Canva').length === 1 && de('Bandeja').length === 1 && de('Historial').length === 1);
    check('los escudos de cada liga están en el repo', de('Escudos · ').every((x) => x.ok), de('Escudos · ').filter((x) => !x.ok).map((x) => x.detalle).join(' | '));
    check('cada conector dice si está y por qué; ninguno lleva un sheetId', cx.conectores.every((x) => typeof x.ok === 'boolean' && x.detalle.length > 5) && !/[A-Za-z0-9_-]{40,}/.test(JSON.stringify(cx)) && cx.total === cx.conectores.length);
    const colaRota = await (async () => {
      const colaF = require('path').join(DATOS_TMP, 'centro-mando', 'cola-canva.json'), previa = fs.existsSync(colaF) ? fs.readFileSync(colaF, 'utf8') : null;
      fs.writeFileSync(colaF, JSON.stringify({ pendientes: [{ id: 'x', estado: 'pendiente', pieza: 'CR-99', html: 'contenido/centro-mando/no-existe.html' }] }));
      const y = await S.conectores({ catalogo: catF });
      if (previa == null) fs.unlinkSync(colaF); else fs.writeFileSync(colaF, previa);
      return y.conectores.find((x) => x.nombre === 'Cola de Canva');
    })();
    check('una pieza de la cola cuyo HTML ya no está se denuncia, y dice cuál', colaRota.ok === false && /CR-99/.test(colaRota.detalle));
    check('la página tiene el panel de conectores', /id="conectores"/.test(html2) && /api\('\/api\/conectores'\)/.test(html2));
  }

  titulo('El % de victorias es el de la tabla de posiciones');
  {
    const idx2 = SGADD.construirIndice(JSON.parse(JSON.stringify(hojas)), { fase: 'REGULAR', torneo: SGADD.TORNEO_TOTAL });
    const A = idx2.lista()[0], B = idx2.lista()[1];
    const win = (i) => { const r = E.explorar(i, 'equipos', { metricas: ['WIN%'], top: 50 }); const m = {}; r.filas.forEach((x) => { m[x.equipo] = x.valores['WIN%']; }); m.__v = r.victorias; return m; };
    const libro = win(idx2);
    check('sin la tabla, sale del libro y lo dice', libro.__v.fuente === 'box' && libro[A.nombre] === A.record.ganados / A.record.pj);
    E.conRecordDeTabla(idx2, {});
    const sinM = win(idx2);
    check('con la tabla y sin partidos cargados a mano, da lo mismo que el libro', sinM.__v.fuente === 'tabla' && sinM.__v.manuales === 0 && idx2.lista().every((e) => sinM[e.nombre] === libro[e.nombre]));
    E.conRecordDeTabla(idx2, { ['IDA|' + idx2.fase]: [{ id: 'm1', fecha: '2026-01-01', local: A.nombre, visitante: B.nombre, puntosLocal: 80, puntosVisitante: 70 }], 'IDA|PLAYOFF': [{ id: 'm2', fecha: '2026-05-01', local: B.nombre, visitante: A.nombre, puntosLocal: 90, puntosVisitante: 60 }] });
    const conM = win(idx2);
    check('un partido sin estadísticas suma al récord: el que ganó y el que perdió', conM[A.nombre] === (A.record.ganados + 1) / (A.record.pj + 1) && conM[B.nombre] === B.record.ganados / (B.record.pj + 1) && conM.__v.manuales === 1, conM[A.nombre] + ' / ' + conM[B.nombre]);
    check('el de otra fase no entra', conM.__v.manuales === 1);
    check('los promedios y el récord del índice no se tocan', idx2.leer(A.clave, 'RTNG OFF').valor === idx.leer(idx.lista()[0].clave, 'RTNG OFF').valor && A.record.pj === idx.lista()[0].record.pj && A.pj === idx.lista()[0].pj);
    check('el cruce usa ese mismo récord', E.explorar(idx2, 'equipos', { cruce: ['RO%', 'WIN%'], grupo: 'todos', top: 50 }).filas.find((x) => x.equipo === A.nombre).valores['WIN%'] === conM[A.nombre]);
    const srv2 = fs.readFileSync('centro-mando/servidor.js', 'utf8');
    const ci = srv2.indexOf('async function indiceDe('), cuerpoI = srv2.slice(ci, srv2.indexOf('\n}', ci));
    check('el servidor lo cuelga de cada índice que lee, con los manuales de la zona', cuerpoI.indexOf('GC.leerIndice(') !== -1 && cuerpoI.indexOf('recordDeTabla(') > cuerpoI.indexOf('GC.leerIndice(') && /MUT\.manualesDeZona\(/.test(srv2));
  }

  titulo('La guarda de números en letras');
  check('orden y prioridad', ['prioridad número uno', 'el primero de la tabla', 'en segundo lugar', 'Top tres del torneo', 'quedó en primer puesto'].every((t) => L.numerosEnLetras(t).length === 1));
  check('cantidades de la liga y fracciones', ['seis equipos ganan', 'tres de cada cinco', 'doce puntos de diferencia', 'la mitad de la liga', 'un tercio de sus jugadas'].every((t) => L.numerosEnLetras(t).length === 1));
  check('el léxico del juego no se toca', ['segunda oportunidad y tiro de tres', 'uno contra uno', 'el segundo tiro', 'la primera línea de pase', 'vale dos puntos'].every((t) => L.numerosEnLetras(t).length === 0));
  check('ni los giros que no cuentan nada', ['las dos métricas, dos decisiones', 'los cuatro grupos', 'primero mirá el número', 'los de la mitad de arriba en RO%', 'pagás dos veces', 'cada uno de tus jugadores', 'un equipo y una posesión'].every((t) => L.numerosEnLetras(t).length === 0));
  check('con o sin acentos y mayúsculas', L.numerosEnLetras('PRIORIDAD NUMERO UNO').length === 1 && L.numerosEnLetras('El Séptimo de la tabla').length === 1);
  check('un texto con un número en letras se descarta, como uno con una cifra ajena', (() => {
    const base = { id: 'X', titulo: 't', dato: '7 de 12 equipos', guion: [], numeros: {} };
    const pl3 = (rol, texto) => ({ rol, titulo: '', texto, destacado: '' });
    const r3 = L.filtrar({ titulo: 't', ganchos: [{ estilo: 'dato', texto: 'Seis equipos lo hacen mal' }, { estilo: 'titular', texto: 'Tu prioridad está mal puesta' }], guion: [], copy: 'La mitad de la liga se equivoca.',
      placas: [pl3('gancho', 'g'), pl3('evidencia', '7 de 12'), pl3('evidencia', 'Lo ponés como prioridad número uno'), pl3('propuesta', 'Pagás dos veces la misma jugada'), pl3('cierre', 'c')] }, base);
    return r3.ganchos.length === 1 && r3.ganchos[0].estilo === 'titular' && r3.copy === null && r3.placas.length === 4 && r3.placas.some((x) => /dos veces/.test(x.texto)) && r3.descartado.filter((d) => /números en letras/.test(d.motivo)).length === 3;
  })());

  titulo('La voz de entrenador-analista');
  check('términos exactos de cancha, no metáforas', /TÉRMINOS EXACTOS, no metáforas/.test(L.SISTEMA_REDACCION) && ['contraataque rival', 'balance defensivo', 'puntos de transición'].every((w) => L.SISTEMA_REDACCION.indexOf(w) !== -1) && /nunca una zona de la cancha/.test(L.SISTEMA_REDACCION) && /TÉRMINOS EXACTOS/.test(pr));
  check('ningún número en letras, y dice qué sí va en letras', /NINGÚN NÚMERO EN LETRAS/.test(L.SISTEMA_REDACCION) && /prioridad número uno/.test(L.SISTEMA_REDACCION) && /Lo único que se escribe en letras es el léxico del juego/.test(L.SISTEMA_REDACCION));
  const SR = L.SISTEMA_REDACCION;
  check('pide interpretar el número, no describirlo', /ENTRENADOR-ANALISTA/.test(SR) && /NO es describir el número: es INTERPRETARLO/.test(SR) && /no leés tablas: leés DINÁMICAS DE JUEGO/.test(SR));
  check('la tesis de vestuario va en la placa 1, y dice qué NO es una tesis', /LA TESIS DE VESTUARIO/.test(SR) && /La placa 1 no presenta el tema/.test(SR) && /NO es una tesis/.test(SR));
  check('el dolor se dice en la moneda del juego, sin números inventados', /puntos por posesión que se dejan en la cancha/.test(SR) && /desgaste de defender dos veces/.test(SR) && /golpe anímico/.test(SR) && /sin números inventados/.test(SR));
  check('punch: títulos cortos y léxico de cancha rioplatense', /hasta ocho palabras/.test(SR) && ['cancha', 'cristal', 'pintura', 'balance defensivo', 'segunda oportunidad', 'rotación'].every((w) => SR.indexOf(w) !== -1));
  check('el copy es un artículo de opinión: tres párrafos y tres preguntas de auditoría', /ARTÍCULO DE OPINIÓN TÁCTICA/.test(SR) && /TRES párrafos/.test(SR) && /TRES preguntas de auditoría incisivas/.test(SR) && /ARTÍCULO DE OPINIÓN TÁCTICA/.test(pr));
  check('un dato flojo no se infla: la postura es esa', /no lo infles/.test(SR));
  check('lo que la IA manda de más se corta en una palabra, no a mitad', (() => {
    const base = { id: 'X', titulo: 't', dato: 'd', guion: [], numeros: {} };
    const largo = 'palabra '.repeat(80).trim();
    const pl2 = (rol, texto) => ({ rol, titulo: '', texto, destacado: '' });
    const r2 = L.filtrar({ titulo: 't', ganchos: [{ estilo: 'titular', texto: largo }], guion: [], copy: '', placas: [pl2('gancho', 'g'), pl2('evidencia', largo), pl2('propuesta', 'p'), pl2('cierre', 'c')] }, base);
    return r2.ganchos[0].texto.length <= 200 && /palabra…$/.test(r2.ganchos[0].texto) && r2.placas[1].texto.length <= 420 && /palabra…$/.test(r2.placas[1].texto);
  })());
  check('las capas: por qué, dolor, beneficio, otra mirada y preguntas de auditoría', ['EL POR QUÉ', 'EL DOLOR', 'EL BENEFICIO', 'LA OTRA MIRADA', 'LAS PREGUNTAS DISPARADORAS'].every((x) => SR.indexOf(x) !== -1) && /AUDITORÍA/.test(SR));
  check('cada capa tiene su lugar en la narrativa', /después EL POR QUÉ, en su propia placa/.test(SR) && /EL DOLOR de no verlo, EL BENEFICIO de dominarlo y LA OTRA MIRADA/.test(SR) && /pregunta disparadora de auditoría/.test(SR));
  check('prohíbe el tono robótico o académico, con ejemplos', /robótico o académico/.test(SR) && /cabe destacar/.test(SR));
  check('y que las capas se anuncien como rótulos', /no se anuncian/.test(SR) && /no las uses de rótulo/.test(SR));
  check('la profundidad no abre la puerta a números nuevos ni a hechos inventados', /La profundidad se gana con lectura, no con números nuevos/.test(SR) && /una correlación no es una causa/.test(SR) && /lecturas GENERALES del juego/.test(SR));
  check('el copy va más hondo que las placas y trae preguntas para auditar', /más profundo que las placas/.test(SR) && /TRES preguntas de auditoría/.test(SR));
  check('el prompt alternativo habla con la MISMA voz que el redactor', M.VOZ.concat(M.CAPAS, M.ESTILO).every((l) => pr.indexOf(l) !== -1 && SR.indexOf(l) !== -1));
  check('los hashtags los pone el código: los del modelo se sacan y van los de la cuenta', (() => {
    const base = { id: 'X', titulo: 't', dato: '7 de 12', guion: [], numeros: {} };
    const c = L.filtrar({ titulo: 't', ganchos: [], guion: [], placas: [], copy: 'Mirá esto.\n\n¿Lo medís?\n\n#basquetfemenino #basquetprofesional #x1' }, base).copy;
    return c.indexOf('#basquetfemenino') === -1 && c.indexOf('#basquetprofesional') === -1 && c.slice(-M.HASHTAGS.length) === M.HASHTAGS && c.indexOf('¿Lo medís?') !== -1 && /NO escribas hashtags/.test(SR);
  })());
  check('una pregunta de gancho que quedó sin cerrar se cierra, no se tira', (() => {
    const base = { id: 'X', titulo: 't', dato: 'd', guion: [], numeros: {} };
    const g = L.filtrar({ titulo: 't', ganchos: [{ estilo: 'pregunta', texto: '¿Con qué vara medís' }, { estilo: 'titular', texto: 'Ya está bien.' }], guion: [], placas: [], copy: '' }, base).ganchos;
    return g[0].texto === '¿Con qué vara medís?' && g[1].texto === 'Ya está bien.';
  })());
  check('los decimales se piden con coma, y la guarda los toma como el mismo número', /Los decimales van con COMA/.test(SR) && L.numerosAjenos('salta de 83,2 a 95,2', { a: 83.2, b: 95.2 }).length === 0);
  check('los tres tonos dicen qué capa pesa más', Object.keys(L.TONOS).every((t) => /Lo que más pesa/.test(L.TONOS[t])));
  check('la guarda sigue igual con la voz nueva: un «por qué» con un número ajeno se descarta', (() => {
    const base = { id: 'X', titulo: 't', dato: '7 de 12 equipos', guion: ['a', 'b', 'c'], numeros: { a: 7, b: 12 } };
    const pl = (rol, texto, destacado) => ({ rol, titulo: '', texto, destacado: destacado || '' });
    const r1x = L.filtrar({ titulo: 't', ganchos: [], guion: [], copy: 'El 7 de 12. ¿Sabés cuántas de las tuyas?', placas: [pl('gancho', 'g'), pl('evidencia', '7 de 12'), pl('evidencia', 'Pasa en el 40 % de los casos'), pl('propuesta', 'El que no lo mide decide a ciegas', '¿Quién de los tuyos lo hace?'), pl('cierre', 'c')] }, base);
    return r1x.placas.length === 4 && r1x.placas.every((x) => !/40/.test(x.texto)) && r1x.placas[2].destacado === '¿Quién de los tuyos lo hace?' && r1x.descartado.some((d) => /40/.test(d.motivo));
  })());

  titulo('La Mesa de control · solo lectura');
  {
    const MS = require('./centro-mando/mesa.js');
    const pth = require('path'), osx = require('os');
    const AHORA = new Date('2026-11-27T12:00:00Z');
    const base = fs.mkdtempSync(pth.join(osx.tmpdir(), 'mesa-'));
    const mk = (...p) => { const d = pth.join(base, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
    const todos = (r) => r.decidiHoy.concat(r.correSolo, r.datos);
    /* NINGUNA llamada de esta sección sale a Upstash: servidor.js cargó server/.env y kv.configurado() lee process.env,
       así que sin un kv inyectado la fuente «ciclos» leía el catálogo REAL (313 ítems, minutos de red). `mesaT` inyecta
       un kv de guardia; si alguna lectura lo toca para leer, lanza. */
    /* La guardia deja huella propia: cuenta cuántas veces se la consultó (usos) y lanza GUARDIA si alguien le LEE algo. Un KV real sin configurar daría el
       mismo error de «KV no configurado» pero NO sumaría usos: por eso el check final compara los usos contra las llamadas, y ningún error de fuente puede decir GUARDIA. */
    const guardia = { usos: 0, configurado() { guardia.usos++; return false; }, leerHash: async () => { throw new Error('GUARDIA: se leyó el KV real'); }, leerCampos: async () => { throw new Error('GUARDIA: se leyó el KV real'); } };
    const resultadosMesa = [];
    /* Todas las llamadas a mesa() pasan por mesaW (incluida la lectura en vuelo): registra el resultado y devuelve LA MISMA promesa, así que dos pedidos compartidos
       cuentan UNA lectura (se deduplica por identidad del resultado). */
    const mesaW = (d, o, usa) => { const p = MS.mesa(d, o); const g = usa === undefined ? (!d || !d.kv || d.kv === guardia) : usa; p.then((r) => { resultadosMesa.push({ usaGuardia: g, r }); }, () => {}); return p; };
    const mesaT = (d, o) => mesaW(Object.assign({ kv: guardia }, d), o, !d || !d.kv || d.kv === guardia);

    /* A · el auditor */
    const inf = [{ nivel: 'ERROR', area: 'escudos', sujeto: 'club-x', texto: 'falta el escudo', arreglo: 'node server/bin/x.js' }, { nivel: 'AVISO', area: 'fechas', sujeto: 'torneo-y', texto: 'fecha rara', arreglo: null }];
    const aN = MS.itemsAuditor(inf, '2026-11-25', AHORA);
    check('A · el ERROR va a «Decidí hoy» como «rompe» y el arreglo viaja como comando', aN.decidiHoy.length === 1 && aN.decidiHoy[0].gravedad === 'rompe' && aN.decidiHoy[0].comando === 'node server/bin/x.js');
    check('A · el AVISO va a «Datos» como riesgo y sin comando si el arreglo es null', aN.datos.length === 1 && aN.datos[0].gravedad === 'riesgo' && !('comando' in aN.datos[0]));
    const aV = MS.itemsAuditor(inf, '2026-10-15', AHORA);
    check('A · un informe de más de 7 días suma el ítem «es del 15/10/2026» con «npm run auditar» en «Decidí hoy», como riesgo', aV.decidiHoy.some((i) => /es del 15\/10\/2026/.test(i.titulo) && i.comando === 'npm run auditar' && i.gravedad === 'riesgo'));
    check('A · un ERROR de informe viejo lleva la fecha en el título («[15/10] …») y NO es «rompe»', aV.decidiHoy.concat(aV.datos).filter((i) => /escudos · club-x/.test(i.titulo)).length === 1 && aV.decidiHoy.concat(aV.datos).filter((i) => /escudos · club-x/.test(i.titulo)).every((i) => /^\[15\/10\] /.test(i.titulo) && i.gravedad === 'riesgo') && !aV.decidiHoy.some((i) => i.gravedad === 'rompe'));
    check('A · un ERROR de informe nuevo sí es «rompe» y su título no lleva fecha', aN.decidiHoy[0].gravedad === 'rompe' && !/^\[/.test(aN.decidiHoy[0].titulo));
    check('A · uno nuevo no lo suma', !aN.decidiHoy.concat(aN.datos).some((i) => /último informe/.test(i.titulo)));
    const dA = mk('a-vacio'); const rA = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{}' }), env: {}, sinCache: true, ahora: () => AHORA });
    check('A · sin ningún informe, la fuente cae diciendo por qué y no rompe', rA.fuentes.auditor.ok === false && /auditor/.test(rA.fuentes.auditor.error));

    /* B · tareas */
    const T = (resultado) => [{ nombre: 'MotorStats Agencia Semanal', estado: 'Ready', ultima: '2026-11-24T09:30:00', resultado, proxima: '2026-12-01T09:30:00' }];
    const b0 = MS.itemsTareas(T(0), AHORA), bc = MS.itemsTareas(T(3221225786), AHORA), b1 = MS.itemsTareas(T(1), AHORA);
    check('B · resultado 0: solo «Corre solo», sin alarma', b0.correSolo.length === 1 && b0.decidiHoy.length === 0 && b0.datos.length === 0);
    check('B · 3221225786 (0xC000013A): «se cerró con la sesión», info y sin alarma', bc.decidiHoy.length === 0 && bc.datos.length === 1 && bc.datos[0].gravedad === 'info' && /se cerró con la sesión/.test(bc.datos[0].titulo));
    check('B · cualquier otro resultado: «terminó con error» en «Decidí hoy» como riesgo, con la fecha', b1.decidiHoy.length === 1 && b1.decidiHoy[0].gravedad === 'riesgo' && /Agencia Semanal terminó con error el 2026-11-24/.test(b1.decidiHoy[0].titulo));
    check('B · 267009 es «corriendo», no un error', MS.interpretarResultado(267009) === 'corriendo' && MS.itemsTareas(T(267009), AHORA).decidiHoy.length === 0);
    const rutas = { agencia: pth.join('/x', 'ag'), ingesta: pth.join('/x', 'ing') };
    check('B · el log de la Agencia Semanal es <AGENCIA_DATOS>/logs/AAAA-MM-DD_semanal.log con la fecha de la última corrida', MS.logDeTarea({ nombre: 'MotorStats Agencia Semanal', ultima: '2026-11-24T09:30:00' }, rutas) === pth.join('/x', 'ag', 'logs', '2026-11-24_semanal.log') && MS.logDeTarea({ nombre: 'MotorStats Agencia Diaria', ultima: '2026-11-25T09:30:00' }, rutas) === pth.join('/x', 'ag', 'logs', '2026-11-25_diaria.log'));
    check('B · el Vigía apunta a salida/vigia/AAAA-MM-DD.log y una tarea desconocida no inventa ningún log', MS.logDeTarea({ nombre: 'MotorStats Vigia', ultima: '2026-11-25T09:30:00' }, rutas) === pth.join('/x', 'ing', 'salida', 'vigia', '2026-11-25.log') && MS.logDeTarea({ nombre: 'MotorStats Otra', ultima: '2026-11-25T09:30:00' }, rutas) === null);
    check('B · el ítem con error nombra el log real y ya no manda a automatizacion/', (() => { const x = MS.itemsTareas(T(1), AHORA, rutas).decidiHoy[0]; return x.detalle.includes('2026-11-24_semanal.log') && !/automatizacion/.test(x.detalle); })());
    let comandoPs = null;
    const exB = async (cmd, args) => { if (cmd === 'powershell') { comandoPs = args.join(' '); return { stdout: JSON.stringify(T(1)[0]) }; } return { stdout: '{"cantidad":0}' }; };
    const rB = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'win32', exec: exB, env: {}, sinCache: true, ahora: () => AHORA });
    check('B · con PowerShell que devuelve UN solo objeto (no lista) igual se lee', rB.fuentes.tareas.ok === true && rB.decidiHoy.some((i) => i.origen === 'tareas'));
    check('B · el PowerShell solo lee: Get-ScheduledTask sin Set/Start/Register/Unregister', /Get-ScheduledTask/.test(comandoPs) && !/Set-|Start-|Register-|Unregister-|Stop-|Disable-|Enable-/.test(comandoPs));
    check('B · sin tareas MotorStats el Get-ScheduledTask no tira error (SilentlyContinue) y la lista queda vacía', /-ErrorAction SilentlyContinue/.test(MS.PS_TAREAS) && (await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'win32', exec: async (c) => (c === 'powershell' ? { stdout: '' } : { stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA })).fuentes.tareas.ok === true);
    const rBl = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: exB, env: {}, sinCache: true, ahora: () => AHORA });
    check('B · fuera de Windows: fuentes.tareas = { ok:false, error:"solo Windows" }', rBl.fuentes.tareas.ok === false && rBl.fuentes.tareas.error === 'solo Windows');

    /* B bis · el latido del vigía (2026-12-11): la tarea decía «Ready» con el vigía muerto */
    const TV = { nombre: 'MotorStats Vigia', estado: 'Ready', ultima: '2026-11-25T23:28:00', resultado: 3221225786, proxima: null };
    const latAl = (minAtras, espera) => ({ pid: 1, ultima: new Date(AHORA - minAtras * 60000).toISOString(), proxima: new Date(AHORA - minAtras * 60000 + espera * 60000).toISOString(), enSeguimiento: 2 });
    const vVivo = MS.itemsVigia(latAl(5, 10), AHORA, TV);
    check('B bis · latido al día: «Vigía vivo» en Corre solo, sin alarma, con la próxima mirada', vVivo.decidiHoy.length === 0 && vVivo.correSolo.length === 1 && /Vigía vivo · miró hace 5 min/.test(vVivo.correSolo[0].titulo) && /2 partido/.test(vVivo.correSolo[0].detalle));
    const vBorde = MS.itemsVigia(latAl(10 + MS.MARGEN_LATIDO_MIN, 10), AHORA, TV), vMuerto = MS.itemsVigia(latAl(10 + MS.MARGEN_LATIDO_MIN + 1, 10), AHORA, TV);
    check('B bis · el margen se respeta: justo en el borde sigue vivo, un minuto después está muerto', vBorde.decidiHoy.length === 0 && vMuerto.decidiHoy.length === 1);
    check('B bis · muerto: riesgo en Decidí hoy con la hora del último latido y el comando para reanimarlo', vMuerto.decidiHoy[0].gravedad === 'riesgo' && /no da señales desde/.test(vMuerto.decidiHoy[0].titulo) && /Start-ScheduledTask -TaskName 'MotorStats Vigia'/.test(vMuerto.decidiHoy[0].comando));
    check('B bis · sin latido o ilegible: también es riesgo', MS.itemsVigia(null, AHORA, TV).decidiHoy.length === 1 && MS.itemsVigia({ ilegible: true }, AHORA, TV).decidiHoy.length === 1);
    check('B bis · deshabilitado a propósito: solo un dato, sin alarma', (() => { const v = MS.itemsVigia(null, AHORA, Object.assign({}, TV, { estado: 'Disabled' })); return v.decidiHoy.length === 0 && v.datos.length === 1; })());
    const dLat = mk('lat', 'salida', 'vigia');
    fs.writeFileSync(pth.join(dLat, 'latido.json'), JSON.stringify(latAl(3, 30)));
    const exV = async (cmd) => (cmd === 'powershell' ? { stdout: JSON.stringify([TV]) } : { stdout: '{"cantidad":0}' });
    const rV = await mesaT({ datos: dA, agencia: dA, ingesta: pth.dirname(pth.dirname(dLat)), plataforma: 'win32', exec: exV, env: {}, sinCache: true, ahora: () => AHORA });
    check('B bis · la mesa lee salida/vigia/latido.json de la ingesta cuando el vigía está registrado', rV.correSolo.some((i) => /Vigía vivo/.test(i.titulo)));
    const rVsin = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'win32', exec: exV, env: {}, sinCache: true, ahora: () => AHORA });
    check('B bis · vigía registrado sin latido: la mesa avisa', rVsin.decidiHoy.some((i) => /vigía no dejó ningún latido/.test(i.titulo)));
    check('B bis · sin la tarea del vigía no se dice nada del latido', !rB.decidiHoy.concat(rB.correSolo).some((i) => /latido|Vigía vivo/.test(i.titulo)));

    /* C · candado */
    const cSin = MS.itemsCandado(null, AHORA), cFresco = MS.itemsCandado(AHORA.getTime() - 20 * 60000, AHORA), cViejo = MS.itemsCandado(AHORA.getTime() - 90 * 60000, AHORA);
    check('C · sin candado: «sin corrida en curso» en «Corre solo»', cSin.correSolo.length === 1 && /Sin corrida/.test(cSin.correSolo[0].titulo) && cSin.decidiHoy.length === 0);
    check('C · candado de 20 min: «en curso», no hay que subir a mano', cFresco.correSolo.length === 1 && /en curso/.test(cFresco.correSolo[0].titulo) && cFresco.decidiHoy.length === 0);
    check('C · candado de 90 min: «colgado» como riesgo en «Decidí hoy» y dice que no se borra', cViejo.decidiHoy.length === 1 && cViejo.decidiHoy[0].gravedad === 'riesgo' && /colgado/.test(cViejo.decidiHoy[0].titulo) && /no lo borra/.test(cViejo.decidiHoy[0].detalle));

    /* D · cola de Canva */
    const dd = MS.itemsCola([{ id: 'p1', titulo: 'Pieza uno', estado: 'pendiente' }, { id: 'p2', estado: 'importada' }]);
    check('D · solo las pendientes, con «/agencia canva» de comando', dd.decidiHoy.length === 1 && /Pieza uno/.test(dd.decidiHoy[0].titulo) && dd.decidiHoy[0].comando === '/agencia canva');

    /* E · banco */
    const ee = MS.itemsBanco({ ideas: [{ estado: 'nueva' }, { estado: 'nueva' }, { estado: 'elegida' }, { estado: 'en-curso' }, { estado: 'descartada' }] }, [{ rank: 1, titulo: 'Idea A' }, { rank: 2, titulo: 'Idea B' }], '2026-11-27');
    check('E · cuenta nueva / elegida / en curso en «Datos» y deja afuera lo descartado', ee.datos.length === 3 && ee.datos.some((i) => /^2 ideas nuevas/.test(i.titulo)) && !ee.datos.some((i) => /descartada/.test(i.titulo)));
    check('E · las ideas nuevas del último día piden decisión', ee.decidiHoy.length === 2 && ee.decidiHoy.every((i) => i.gravedad === 'info'));
    const e2 = MS.itemsBanco({ ideas: [{ estado: 'elegida', datos: { titulo: ' idea a ' } }] }, [{ rank: 1, titulo: 'Idea A' }], '2026-11-27');
    check('E · una idea del día que ya se decidió en el banco no se vuelve a pedir', e2.decidiHoy.length === 0);

    /* F · ciclos con stub del motor, para fijar el criterio sin armar un paquete entero */
    const STUB = {
      ventanas: () => [{ numero: 0, cerrado: true, desde: '2026-10-01', hasta: '2026-10-20' }, { numero: 1, cerrado: true, desde: '2026-10-21', hasta: '2026-11-10' }, { numero: 2, cerrado: true, desde: '2026-11-11', hasta: '2026-11-25' }, { numero: 3, cerrado: false, n: 4, partidos: 2, desde: '2026-11-26', hasta: '2026-11-26' }],
      armarVentana: (p, c) => ({ meta: { tipo: 'ciclo', numero: c.numero, n: 4 }, num: c.numero }),
      claveSello: (m) => 'c' + m.numero + 'n' + m.n,
      auditar: (ciclo) => (ciclo.num === 2 ? { apto: false, items: [{ nivel: 'error', texto: 'Faltan los parciales por cuarto.' }] } : { apto: true, items: [] }),
    };
    const f = MS.itemsCiclosEquipo(STUB, {}, { 'eq-x|c1n4': { huella: 'h' } }, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('F · cerrado + apto + sin sello: «listo para cerrar» con «/cerrar-ciclo <club> <cat> <equipo> <N>»', f.decidiHoy.length === 1 && f.decidiHoy[0].comando === '/cerrar-ciclo club1 cat1 "EQ X" 0');
    check('F · el ciclo ya sellado no aparece en ningún lado', !todos(f).some((i) => / 1 de /.test(i.titulo)));
    check('F · cerrado pero NO apto: «Datos» como riesgo con el motivo de la auditoría', f.datos.length === 1 && f.datos[0].gravedad === 'riesgo' && /parciales por cuarto/.test(f.datos[0].detalle));
    check('F · el ciclo abierto (3 de 4) no se ofrece', !todos(f).some((i) => / 3 de /.test(i.titulo)));
    /* Un catálogo con: un cliente con equipo propio, una categoría sin equipo propio, una entrada tipo «torneo» y un equipo AJENO en el mismo paquete. */
    const leidosF = [], leidosS = [];
    const paqF = (eq) => ({ equipo: eq, ciclos: { partidos: [{ fecha: '2026-11-01' }] } });
    const kvF = { configurado: () => true,
      leerCampos: async (k, campos) => { leidosF.push(k + '#' + campos.join(',')); const h = { 'eq-x': paqF('EQ X'), 'eq-ajeno': paqF('EQ AJENO') }; const o = {}; campos.forEach((c) => { if (h[c]) o[c] = h[c]; }); return o; },
      leerHash: async (k) => { throw new Error('NO se lee ningún hash entero (' + k + '): ni el paquete ni los sellos'); } };
    const leerCamposPbp = kvF.leerCampos;
    kvF.leerCampos = async (k, campos) => {
      if (!/^sgadd:ciclos:/.test(k)) return leerCamposPbp(k, campos);
      leidosS.push(k + '#' + campos.join(','));
      const h = { 'eq-x|c0n4': { huella: 'h' } }, o = {}; campos.forEach((c) => { if (h[c]) o[c] = h[c]; }); return o;
    };
    const catF = { cargar: async () => ({ catalogo: { club1: { categorias: { cat1: { plan: 'ORO' }, cat2: {}, cat3: { plan: 'ORO' } } }, torneo1: { tipo: 'torneo', categorias: { zona: {} } } } }),
      resolver: (c, club, slug) => ({ laboratorio: (slug === 'cat1' || slug === 'cat3' || slug === 'zona') ? ['pbp'] : [], equipoPropio: slug === 'cat1' ? 'EQ X' : (slug === 'zona' ? 'EQ ZONA' : '') }) };
    const pbpF = { claveDeDatos: (c, club, slug) => 'sgadd:pbp:' + club + ':' + slug, CAMPO_INDICE: '__indice', campoDeEquipo: (n) => String(n).toLowerCase().replace(/ /g, '-') };
    const rF = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA, kv: kvF, catalogo: catF, pbp: pbpF, ciclos: STUB });
    check('F · de punta a punta con KV falso: solo el equipo propio, un campo por lectura (sin HGETALL) y respeta el sello', rF.fuentes.ciclos.ok === true && rF.decidiHoy.filter((i) => i.origen === 'ciclos').map((i) => i.comando).join('|') === '/cerrar-ciclo club1 cat1 "EQ X" 1' && leidosF.length > 0 && leidosF.every((l) => /#eq-x$/.test(l)));
    check('F · el equipo AJENO del mismo paquete no aparece en ningún lado', !todos(rF).some((i) => /AJENO/i.test(i.titulo + i.detalle + (i.comando || ''))));
    check('F · la entrada tipo «torneo» se saltea: no se lee su clave ni su equipo', !leidosF.some((l) => /torneo1|zona/.test(l)) && !todos(rF).some((i) => /ZONA/.test(i.titulo + (i.comando || ''))));
    const sinEq = rF.datos.filter((i) => i.origen === 'ciclos' && /equipo propio/.test(i.titulo));
    check('F · las categorías sin equipo propio salen en UN solo ítem «datos» que las lista', sinEq.length === 1 && sinEq[0].gravedad === 'info' && /club1\/cat3/.test(sinEq[0].detalle) && !/club1\/cat2/.test(sinEq[0].detalle));
    check('F · «Decidí hoy» no se llena con ítems de equipos: un solo ciclo listo en todo el catálogo de prueba', rF.decidiHoy.filter((i) => i.origen === 'ciclos').length === 1);
    /* F bis · solo los clientes con ORO activo (2026-11-28): la temporada pasada y los sin plan no inundan «Decidí hoy» */
    const catO = { cargar: async () => ({ catalogo: {
        oro: { categorias: { a: { plan: 'ORO' } } },
        bronce: { categorias: { a: { plan: 'BRONCE' } } },
        pausa: { categorias: { a: { plan: 'ORO', estado: 'pausado' } } },
        vence: { categorias: { a: { plan: 'ORO', vence: '2020-01-01' } } },
        sinplan: { categorias: { a: {} } } } }),
      resolver: () => ({ laboratorio: ['pbp'], equipoPropio: 'EQ X' }) };
    const kvO = { configurado: () => true, leerCampos: async (k, campos) => { const o = {}; campos.forEach((c) => { if (c === 'eq-x') o[c] = paqF('EQ X'); }); return o; } };
    const rO = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA, kv: kvO, catalogo: catO, pbp: pbpF, ciclos: STUB });
    const cicDecidi = rO.decidiHoy.filter((i) => i.origen === 'ciclos');
    check('F bis · solo la categoría ORO activa aparece en «Decidí hoy»', cicDecidi.length === 1 && /^\/cerrar-ciclo oro a /.test(cicDecidi[0].comando));
    const itSin = rO.datos.filter((i) => i.origen === 'ciclos' && /sin plan ORO activo/.test(i.titulo));
    check('F bis · las salteadas salen en UN ítem de Datos con club/slug y su plan o estado', itSin.length === 1 && /^4 categorías/.test(itSin[0].titulo) && /bronce\/a \(BRONCE\)/.test(itSin[0].detalle) && /pausa\/a \(pausado\)/.test(itSin[0].detalle) && /vence\/a \(vencido\)/.test(itSin[0].detalle) && /sinplan\/a \(sin plan\)/.test(itSin[0].detalle) && !/oro\/a/.test(itSin[0].detalle) && /solo ORO/.test(itSin[0].detalle));
    const cs = rO.correSolo.filter((i) => i.origen === 'ciclos');
    check('F bis · «en curso» en correSolo: «EQ X · ciclo 3 en curso: 2 de 4 partidos» y solo del equipo ORO', cs.length === 1 && cs[0].titulo === 'EQ X · ciclo 3 en curso: 2 de 4 partidos' && /partido 4/.test(cs[0].detalle) && /26\/11/.test(cs[0].detalle));
    const STUB3 = Object.assign({}, STUB, { ventanas: () => [{ numero: 0, cerrado: false, n: 4, partidos: 3, desde: '2026-10-01', hasta: '2026-10-20' }] });
    const f3 = MS.itemsCiclosEquipo(STUB3, {}, {}, 'eq-x', 'club1', 'cat1', 'JUJUY BASQUET');
    check('F bis · «JUJUY BASQUET · ciclo 0 en curso: 3 de 4 partidos» con el último cargado', f3.correSolo.length === 1 && /^JUJUY BASQUET · ciclo 0 en curso: 3 de 4 partidos$/.test(f3.correSolo[0].titulo) && /\(último cargado: 20\/10\)/.test(f3.correSolo[0].detalle) && f3.decidiHoy.length === 0);
    const STUBc = Object.assign({}, STUB, { ventanas: () => [{ numero: 0, cerrado: true, n: 4, partidos: 4, desde: '2026-10-01', hasta: '2026-10-20' }] });
    const fc = MS.itemsCiclosEquipo(STUBc, {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('F bis · con la última ventana cerrada no hay «en curso» y el detalle dice «4 de 4 partidos» y «sin publicar»', fc.correSolo.length === 0 && /4 de 4 partidos/.test(fc.decidiHoy[0].detalle) && /sin publicar/.test(fc.decidiHoy[0].detalle) && !/sin sello/.test(fc.decidiHoy[0].detalle));
    const catH = { cargar: async () => ({ catalogo: {
        heredaOro: { plan: 'ORO', categorias: { a: {} } },
        clubPausado: { plan: 'ORO', estado: 'pausado', categorias: { a: { plan: 'ORO' } } } } }),
      resolver: () => ({ laboratorio: ['pbp'], equipoPropio: 'EQ X' }) };
    const rH = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA, kv: kvO, catalogo: catH, pbp: pbpF, ciclos: STUB });
    const cicH = rH.decidiHoy.filter((i) => i.origen === 'ciclos');
    const sinH = rH.datos.filter((i) => i.origen === 'ciclos' && /sin plan ORO activo/.test(i.titulo));
    check('F bis · herencia: una categoría sin plan en un club ORO ENTRA; el club pausado con categoría ORO queda AFUERA y listado', cicH.length === 1 && /^\/cerrar-ciclo heredaOro a /.test(cicH[0].comando) && sinH.length === 1 && /clubPausado\/a \(pausado\)/.test(sinH[0].detalle) && !/heredaOro/.test(sinH[0].detalle));
    const rF2 = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA, kv: { configurado: () => false }, catalogo: catF, pbp: pbpF, ciclos: STUB });
    check('F · sin KV configurado: fuentes.ciclos = { ok:false, error }', rF2.fuentes.ciclos.ok === false && /KV/.test(rF2.fuentes.ciclos.error) && /server\/\.env/.test(rF2.fuentes.ciclos.error));

    /* G · manuales */
    const g = MS.itemsManuales({ cantidad: 2, fechaRevisada: '2026-11-26', fallaron: [{ zona: 'zona-q' }] });
    check('G · cantidad 2: «2 partidos del 26/11/2026 por cargar» con «/fecha-manual»', g.decidiHoy.length === 1 && /^2 partidos del 26\/11\/2026/.test(g.decidiHoy[0].titulo) && g.decidiHoy[0].comando === '/fecha-manual');
    check('G · «fallaron» no vacío: «Datos» como riesgo', g.datos.length === 1 && g.datos[0].gravedad === 'riesgo' && /zona-q/.test(g.datos[0].detalle));
    let llamadaG = null;
    const exG = async (cmd, args, o) => { llamadaG = { cmd, args, o }; return { stdout: 'ruido\n' + JSON.stringify({ ok: true, cantidad: 2, fechaRevisada: '2026-11-26', fallaron: [] }) }; };
    const rG = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: exG, env: {}, sinCache: true, ahora: () => AHORA });
    check('G · con exec falso devuelve la cantidad parseada', rG.fuentes.manuales.ok === true && rG.decidiHoy.some((i) => i.origen === 'manuales'));
    check('G · el comando armado NUNCA lleva --real, --forzar ni --confirmar', llamadaG && llamadaG.cmd === process.execPath && llamadaG.args.join(' ') === 'server/bin/carga-manual.js control' && !llamadaG.args.some((x) => /^--/.test(x)));
    const rGe = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => { throw new Error('boom'); }, env: {}, sinCache: true, ahora: () => AHORA });
    check('G · si el control falla, la fuente lo dice y las demás siguen', rGe.fuentes.manuales.ok === false && /boom/.test(rGe.fuentes.manuales.error) && rGe.fuentes.candado.ok === true);

    const gF = MS.itemsManuales({ cantidad: 0, fallaron: [{ zona: 'zona-q', mensaje: 'no contesta' }] });
    check('G · «fallaron» incluye el mensaje de cada zona', /zona-q: no contesta/.test(gF.datos[0].detalle));
    const exGe = async () => { const e = new Error('salió 1'); e.stdout = 'ruido\n' + JSON.stringify({ ok: false, codigo: 'SIN_TORNEOS_MANUALES', mensaje: 'No hay torneos manuales cargados.' }); throw e; };
    const rGx = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: exGe, env: {}, sinCache: true, ahora: () => AHORA });
    check('G · si el control sale con error pero trae {codigo, mensaje}, es un ítem «datos» y la fuente no cae', rGx.fuentes.manuales.ok === true && rGx.datos.some((i) => i.origen === 'manuales' && /SIN_TORNEOS_MANUALES/.test(i.titulo) && /No hay torneos/.test(i.detalle)));

    /* H · cerebro */
    const md = ['# Pendientes', '', '| Qué | De quién depende | Desde |', '|---|---|---|', '| Revisar el contrato | La dirección | 2026-11-20 |', '| Subir la foto | Un tercero | 2026-11-22 |'].join('\n');
    const h = MS.itemsCerebro(md);
    check('H · una fila por pendiente, salteando encabezado y separador', h.datos.length === 2 && h.datos[0].titulo === 'Revisar el contrato' && /La dirección/.test(h.datos[0].detalle));
    const rH0 = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{}' }), env: {}, sinCache: true, ahora: () => AHORA });
    check('H · sin MESA_CEREBRO: { ok:false, error:"MESA_CEREBRO sin configurar" }', rH0.fuentes.cerebro.ok === false && rH0.fuentes.cerebro.error === 'MESA_CEREBRO sin configurar');
    const dC = mk('cerebro'); fs.writeFileSync(pth.join(dC, 'pendientes.md'), md);
    const rH1 = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{}' }), env: { MESA_CEREBRO: dC }, sinCache: true, ahora: () => AHORA });
    check('H · con MESA_CEREBRO lee el archivo real', rH1.fuentes.cerebro.ok === true && rH1.datos.filter((i) => i.origen === 'cerebro').length === 2);

    /* Las fuentes de archivo, de punta a punta sobre una carpeta real */
    const dD = mk('todo');
    fs.mkdirSync(pth.join(dD, 'auto-process')); fs.writeFileSync(pth.join(dD, 'auto-process', '2026-11-26_auditoria.json'), JSON.stringify(inf));
    fs.mkdirSync(pth.join(dD, 'centro-mando')); fs.writeFileSync(pth.join(dD, 'centro-mando', 'cola-canva.json'), JSON.stringify({ pendientes: [{ id: 'p1', estado: 'pendiente' }] }));
    const ag = mk('ag', 'agencia'); fs.mkdirSync(pth.join(ag, 'ideas')); fs.writeFileSync(pth.join(ag, 'banco.json'), JSON.stringify({ ideas: [{ estado: 'nueva' }], decisiones: [] }));
    fs.writeFileSync(pth.join(ag, 'ideas', '2026-11-26.json'), JSON.stringify({ ideas: [{ rank: 1, titulo: 'Idea del día' }] }));
    const ing = mk('ing', 'salida'); const lock = pth.join(ing, '.corrida.lock'); fs.writeFileSync(lock, ''); fs.utimesSync(lock, new Date(AHORA - 10 * 60000), new Date(AHORA - 10 * 60000));
    const depsReales = { kv: guardia, datos: dD, agencia: pth.join(base, 'ag'), ingesta: pth.join(base, 'ing'), plataforma: 'linux', exec: async () => ({ stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA };
    const rR = await mesaT(depsReales);
    check('con carpetas reales, las fuentes de archivo (auditor, cola, banco, candado) responden ok', ['auditor', 'cola', 'banco', 'candado'].every((k) => rR.fuentes[k].ok === true) && rR.fuentes.auditor.actualizado === '2026-11-26');
    check('la forma de la respuesta: generado, deCache, tres columnas y las ocho fuentes', typeof rR.generado === 'string' && rR.deCache === false && Array.isArray(rR.decidiHoy) && Array.isArray(rR.correSolo) && Array.isArray(rR.datos) && ['auditor', 'tareas', 'candado', 'cola', 'banco', 'ciclos', 'manuales', 'cerebro'].every((k) => k in rR.fuentes));
    check('cada ítem trae origen, titulo, detalle y una gravedad válida', todos(rR).every((i) => i.origen && i.titulo && 'detalle' in i && ['rompe', 'riesgo', 'info'].includes(i.gravedad)));
    check('«Decidí hoy» sale ordenado: rompe, después riesgo, después info', rR.decidiHoy.map((i) => i.gravedad).join(',') === rR.decidiHoy.map((i) => i.gravedad).slice().sort((x, y) => ({ rompe: 0, riesgo: 1, info: 2 }[x] - { rompe: 0, riesgo: 1, info: 2 }[y])).join(',') && rR.decidiHoy[0].gravedad === 'rompe');
    check('el orden no cambia el relativo de dos ítems de la misma gravedad', MS.ordenar([{ gravedad: 'info', titulo: 'a' }, { gravedad: 'rompe', titulo: 'b' }, { gravedad: 'info', titulo: 'c' }]).map((x) => x.titulo).join('') === 'bac');

    /* Una fuente que lanza no rompe, y la caché */
    const rL = await mesaT(Object.assign({}, depsReales, { datos: pth.join(base, 'no-existe'), fs: Object.assign({}, fs, { readdirSync: () => { throw new Error('disco roto'); } }) }));
    check('una fuente que lanza queda como { ok:false, error } y las demás siguen', rL.fuentes.auditor.ok === false && /auditor|informe/.test(rL.fuentes.auditor.error) && rL.fuentes.candado.ok === true && rL.fuentes.cola.ok === true);
    MS.vaciarCache();
    let leidas = 0; const dCache = { kv: guardia, datos: dD, agencia: pth.join(base, 'ag'), ingesta: pth.join(base, 'ing'), plataforma: 'linux', exec: async () => { leidas++; return { stdout: '{"cantidad":0}' }; }, env: {} };
    const c1 = await mesaT(Object.assign({}, dCache, { ahora: () => AHORA }));
    const c2 = await mesaT(Object.assign({}, dCache, { ahora: () => new Date(AHORA.getTime() + 60000) }));
    check('la caché: la segunda lectura a 1 min sale marcada deCache y no vuelve a leer', c1.deCache === false && c2.deCache === true && leidas === 1);
    const c3 = await mesaT(Object.assign({}, dCache, { ahora: () => new Date(AHORA.getTime() + 60000) }), { fresco: true });
    check('?fresco=1 saltea la caché', c3.deCache === false && leidas === 2);
    const c4 = await mesaT(Object.assign({}, dCache, { ahora: () => new Date(AHORA.getTime() + 6 * 60000) }));
    check('pasados 5 minutos la caché vence', c4.deCache === false && leidas === 3);
    MS.vaciarCache();
    let lectBloq = 0, soltar; const traba = new Promise((r) => { soltar = r; });
    const dVuelo = Object.assign({}, dCache, { exec: async () => { lectBloq++; await traba; return { stdout: '{"cantidad":0}' }; }, ahora: () => AHORA });
    const v1 = mesaW(dVuelo), v2 = mesaW(dVuelo, { fresco: true });
    soltar(); const [rv1, rv2] = await Promise.all([v1, v2]);
    check('una lectura en vuelo se comparte: dos pedidos a la vez devuelven la misma promesa y leen UNA vez', v1 === v2 && rv1 === rv2 && lectBloq === 1);
    /* ===== Fase 2 · preparar sin ejecutar ===== */
    const ARM = (r) => todos(r).filter((i) => i.operacion);
    const unSeguro = ['JUJUY BASQUET', 'San Martín (C)', "D'Alessandro", 'Peñarol', 'Equipo 2.0-B_x'];
    check('nombreSeguro acepta «JUJUY BASQUET», «San Martín (C)» y «D\'Alessandro» (y ñ, dígitos, . - _)', unSeguro.every((n) => MS.nombreSeguro(n)));
    const raros = ['a"b', 'a$b', 'a`b', 'a;b', 'a|b', 'a&b', 'a>b', 'a<b', 'a\nb', 'a\rb', 'x'.repeat(61), '', 'a\\b', null, 5];
    check('nombreSeguro rechaza " $ ` ; | & > < , saltos de línea, el vacío, más de 60 caracteres y lo que no es texto', raros.every((n) => MS.nombreSeguro(n) === false));
    check('nombreSeguro acepta exactamente 60 caracteres', MS.nombreSeguro('x'.repeat(60)) === true);

    const HOY = new Date('2026-11-27T12:00:00Z'); // 09:00 en Argentina
    const en = (hAR, m) => new Date(Date.UTC(2026, 10, 27, hAR + 3, m)); // hora AR → UTC
    const gs = (c, a) => MS.guardasIngesta(c, a);
    const estados = (c, a) => gs(c, a).map((g) => g.estado).join(',');
    check('guardasIngesta · sin candado y a las 09:00 AR: todo ok', estados(null, HOY) === 'ok,ok');
    check('guardasIngesta · candado fresco (20 min): bloquea', gs({ mtimeMs: HOY.getTime() - 20 * 60000 }, HOY)[0].estado === 'bloquea' && /en curso/.test(gs({ mtimeMs: HOY.getTime() - 20 * 60000 }, HOY)[0].texto));
    check('guardasIngesta · candado colgado (90 min): mirar, no bloquea', gs({ mtimeMs: HOY.getTime() - 90 * 60000 }, HOY)[0].estado === 'mirar' && /colgado/.test(gs({ mtimeMs: HOY.getTime() - 90 * 60000 }, HOY)[0].texto));
    check('guardasIngesta · 01:50 AR (a 10 min de las 02:00): mirar', estados(null, en(1, 50)) === 'ok,mirar');
    check('guardasIngesta · 09:50 AR (a 10 min de las 10:00): mirar', estados(null, en(9, 50)) === 'ok,mirar');
    check('guardasIngesta · 12:00 AR: ok', estados(null, en(12, 0)) === 'ok,ok');
    check('guardasIngesta · el borde de 15 min entra y el de 16 no (02:15 sí, 02:16 no)', estados(null, en(2, 15)) === 'ok,mirar' && estados(null, en(2, 16)) === 'ok,ok');
    check('guardasIngesta · usa la hora de Argentina (UTC-3), no la UTC: a las 02:00 UTC (23:00 AR) está ok', estados(null, new Date('2026-11-27T02:00:00Z')) === 'ok,ok');

    const CTX = { candado: null, ahora: HOY };
    const dCic = { club: 'club1', categoria: 'cat1', equipo: 'EQ X', ciclo: 1 };
    const oC = MS.operacion('ciclo', dCic, CTX);
    check('operacion(ciclo) · ensayo con informe y publicar (sin --enviar), --ciclo con el MISMO número que la mesa', oC.pasos[0].comando === 'node server/bin/ciclos.js informe --club club1 --categoria cat1 --equipo "EQ X" --ciclo 1 --salida contenido/ciclos-informes' && oC.pasos[1].comando === 'node server/bin/ciclos.js publicar --club club1 --categoria cat1 --equipo "EQ X" --ciclo 1' && !oC.pasos[0].escribe && !oC.pasos[1].escribe);
    check('operacion(ciclo) · el paso real es el modal del panel: escribe, sin comando de shell y avisa que sellar no se deshace', oC.pasos[2].escribe === true && oC.pasos[2].comando === '' && /NO se deshace/.test(oC.pasos[2].nota) && /Sellar, publicar y enviar/.test(oC.pasos[2].nota));
    check('operacion(ciclo) · trae la skill sugerida y la guarda «el OK para sellar no es OK para mandar»', oC.skill === '/cerrar-ciclo club1 cat1 "EQ X" 1' && oC.guardas.some((g) => /OK para sellar no es el OK para mandar/.test(g.texto)));
    const oCb = MS.operacion('ciclo', dCic, { candado: { mtimeMs: HOY.getTime() - 10 * 60000 }, ahora: HOY });
    check('operacion(ciclo) · con una corrida de ingesta en curso hay una guarda que bloquea', oCb.guardas.some((g) => g.estado === 'bloquea'));
    check('operacion(ciclo) · cada paso lleva etiqueta, comando, escribe y nota; cada guarda, texto y estado válido', oC.pasos.every((p) => typeof p.etiqueta === 'string' && 'comando' in p && typeof p.escribe === 'boolean' && 'nota' in p) && oC.guardas.every((g) => g.texto && ['ok', 'bloquea', 'mirar'].includes(g.estado)) && ['id', 'titulo', 'queHace', 'pasos', 'guardas', 'skill'].every((k) => k in oC));
    const oRaro = MS.operacion('ciclo', Object.assign({}, dCic, { equipo: 'EQ"; calc & echo $(x)' }), CTX);
    check('operacion(ciclo) con un nombre raro: SIN pasos de shell y con una guarda que bloquea, y el nombre no aparece en ningún lado', oRaro.pasos.length === 0 && oRaro.guardas.some((g) => g.estado === 'bloquea' && /caracteres raros/.test(g.texto)) && !JSON.stringify(oRaro).includes('calc'));
    check('operacion(ciclo) · club o categoría raros también cortan, y un ciclo no entero también', MS.operacion('ciclo', Object.assign({}, dCic, { club: 'a b;c' }), CTX).pasos.length === 0 && MS.operacion('ciclo', Object.assign({}, dCic, { categoria: '$(x)' }), CTX).pasos.length === 0 && MS.operacion('ciclo', Object.assign({}, dCic, { ciclo: '1; ls' }), CTX).pasos.length === 0);


    /* ===== Vuelta 2 · nombres, agrupado, guardas frescas ===== */
    const enNFD = 'Mart' + 'i\u0301' + 'n';
    check('nombreSeguro rechaza el guion inicial: «--enviar» y «-x» serían banderas del script', MS.nombreSeguro('--enviar') === false && MS.nombreSeguro('-x') === false && MS.nombreSeguro('EQ-X') === true);
    const sinPasos = (o) => o.pasos.length === 0 && o.guardas.some((g) => g.estado === 'bloquea');
    check('operacion(ciclo) · equipo «--enviar» o «-x»: sin pasos de shell y con guarda que bloquea', sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { equipo: '--enviar' }), CTX)) && sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { equipo: '-x' }), CTX)));
    check('operacion(ciclo) · club «--enviar» o «-x»: sin pasos de shell y con guarda que bloquea', sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { club: '--enviar' }), CTX)) && sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { club: '-x' }), CTX)));
    check('operacion(ciclo) · categoría «--enviar» o «-x»: sin pasos de shell y con guarda que bloquea', sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { categoria: '--enviar' }), CTX)) && sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { categoria: '-x' }), CTX)));
    check('operacion(ciclo) · club «San (Get-Date)» y «a b»: sin pasos de shell y con guarda que bloquea (van sin comillas)', sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { club: 'San (Get-Date)' }), CTX)) && sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { club: 'a b' }), CTX)));
    check('operacion(ciclo) · categoría «San (Get-Date)» y «a b»: sin pasos de shell y con guarda que bloquea', sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { categoria: 'San (Get-Date)' }), CTX)) && sinPasos(MS.operacion('ciclo', Object.assign({}, dCic, { categoria: 'a b' }), CTX)));
    check('slugSeguro: acepta «jujuy», «u21», «liga-argentina»; rechaza mayúsculas, espacios, paréntesis, guion inicial y más de 60', ['jujuy', 'u21', 'liga-argentina'].every((x) => MS.slugSeguro(x)) && ['Jujuy', 'a b', 'a(b)', '-x', '--enviar', '', 'a'.repeat(61), null].every((x) => MS.slugSeguro(x) === false));
    check('nombreSeguro acepta «Martín» en NFD (y es el mismo nombre que en NFC)', enNFD !== 'Martín' && MS.nombreSeguro(enNFD) === true);
    const oNfd = MS.operacion('ciclo', Object.assign({}, dCic, { equipo: enNFD }), CTX);
    check('operacion(ciclo) · el equipo en NFD sale en NFC en el comando y en la skill (no se usa el valor sin normalizar)', oNfd.pasos.length === 3 && oNfd.pasos[1].comando.includes('"Martín"') && !oNfd.pasos[1].comando.includes(enNFD) && oNfd.skill.includes('"Martín"') && !oNfd.skill.includes(enNFD));
    check('operacion(ciclo) · informe con --salida a la carpeta que git ignora y nota que lo dice', /--salida contenido\/ciclos-informes$/.test(oC.pasos[0].comando) && /contenido\/ciclos-informes/.test(oC.pasos[0].nota) && /git ignora/.test(oC.pasos[0].nota) && oC.pasos[0].escribe === false && /no toca KV ni manda nada/i.test(oC.pasos[0].nota));
    check('operacion(ciclo) · el ensayo de publicar avisa de SIN_GESTION (guardar y auditar en Comparativa) y de que imprime mails: no compartirlos', /SIN_GESTION/.test(oC.pasos[1].nota) && /Comparativa → Ciclos · gestión/.test(oC.pasos[1].nota) && /mails de los destinatarios/.test(oC.pasos[1].nota) && /no los compartas ni los pegues en un chat/.test(oC.pasos[1].nota));
    check('el informe de ciclos no escribe en la raíz del repo: la carpeta de --salida está en el .gitignore', (() => { try { return /ciclos-informes|^contenido\/?$/m.test(fs.readFileSync('.gitignore', 'utf8')); } catch (e) { return false; } })());

    /* Agrupado: UNA fila por equipo */
    const stubN = (n) => ({
      ventanas: () => Array.from({ length: n }, (_, i) => ({ numero: i, cerrado: true, desde: '2026-10-' + String(i + 1).padStart(2, '0'), hasta: '2026-10-' + String(i + 2).padStart(2, '0') })),
      armarVentana: (p, c) => ({ meta: { tipo: 'ciclo', numero: c.numero, n: 4 }, num: c.numero }),
      claveSello: (m) => 'c' + m.numero + 'n' + m.n,
      auditar: () => ({ apto: true, items: [] }),
    });
    const g1 = MS.itemsCiclosEquipo(stubN(1), {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('agrupado · con UN solo ciclo listo el título es el de siempre', g1.decidiHoy.length === 1 && g1.decidiHoy[0].titulo === 'Ciclo 0 de EQ X listo para cerrar');
    const g10 = MS.itemsCiclosEquipo(stubN(10), {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('agrupado · diez ciclos listos son UNA fila: «EQ X · 10 ciclos listos para cerrar (0 a 9)»', g10.decidiHoy.length === 1 && g10.decidiHoy[0].titulo === 'EQ X · 10 ciclos listos para cerrar (0 a 9)');
    MS.armarOperaciones(g10.decidiHoy, CTX);
    check('agrupado · la operación es la del ciclo MÁS VIEJO sin sello y el detalle lista los números y las fechas del primero', g10.decidiHoy[0].operacion.pasos[1].comando.endsWith('--ciclo 0') && /Ciclos 0, 1, 2, 3, 4, 5, 6, 7, 8, 9/.test(g10.decidiHoy[0].detalle) && /01\/10\/2026 al 02\/10\/2026/.test(g10.decidiHoy[0].detalle) && g10.decidiHoy[0].comando === '/cerrar-ciclo club1 cat1 "EQ X" 0');
    const gSel = MS.itemsCiclosEquipo(stubN(10), {}, { 'eq-x|c0n4': 1, 'eq-x|c1n4': 1, 'eq-x|c2n4': 1 }, 'eq-x', 'club1', 'cat1', 'EQ X');
    MS.armarOperaciones(gSel.decidiHoy, CTX);
    check('agrupado · con los tres primeros sellados, la fila dice «7 ciclos (3 a 9)» y prepara el 3', gSel.decidiHoy.length === 1 && /7 ciclos listos para cerrar \(3 a 9\)/.test(gSel.decidiHoy[0].titulo) && gSel.decidiHoy[0].operacion.pasos[1].comando.endsWith('--ciclo 3'));
    const gA = MS.itemsCiclosEquipo(stubN(3), {}, {}, 'eq-a', 'club1', 'cat1', 'EQ A'), gB = MS.itemsCiclosEquipo(stubN(5), {}, {}, 'eq-b', 'club1', 'cat2', 'EQ B');
    check('agrupado · dos equipos son dos filas, cada una con su operación', gA.decidiHoy.length === 1 && gB.decidiHoy.length === 1 && /EQ A · 3 ciclos/.test(gA.decidiHoy[0].titulo) && /EQ B · 5 ciclos/.test(gB.decidiHoy[0].titulo));
    const stubNo = Object.assign(stubN(4), { auditar: (c) => (c.num === 1 ? { apto: false, items: [{ nivel: 'error', texto: 'Falta algo.' }] } : { apto: true, items: [] }) });
    const gN = MS.itemsCiclosEquipo(stubNo, {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('agrupado · el «cerrado pero NO apto» sigue individual en Datos y no entra en la cuenta del grupo', gN.datos.length === 1 && /Ciclo 1 de EQ X cerrado pero NO apto/.test(gN.datos[0].titulo) && gN.decidiHoy.length === 1 && /3 ciclos listos para cerrar \(0, 2 y 3\)/.test(gN.decidiHoy[0].titulo) && !/0 a 3/.test(gN.decidiHoy[0].titulo));
    check('agrupado · un no apto POSTERIOR al preparado pero por DEBAJO del último apto (el medio de la serie) se dice en el título y en el detalle: ya no «todos aptos»', /\(0, 2 y 3\) · el 1 NO apto$/.test(gN.decidiHoy[0].titulo) && /El ciclo 1 está cerrado pero no es apto: ver Datos\. Para cerrar el 2 hay que resolver antes el 1\./.test(gN.decidiHoy[0].detalle) && !/todos aptos/.test(gN.decidiHoy[0].detalle) && !/sigue abierto/.test(gN.decidiHoy[0].detalle) && /el más viejo, el 0/.test(gN.decidiHoy[0].detalle) && gN.decidiHoy[0].comando === '/cerrar-ciclo club1 cat1 "EQ X" 0');
    const stubNoSet = (noaptos, n) => Object.assign(stubN(n), { auditar: (c) => (noaptos.includes(c.num) ? { apto: false, items: [] } : { apto: true, items: [] }) });
    const gDos = MS.itemsCiclosEquipo(stubNoSet([1, 2], 4), {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('varios no aptos en el medio (aptos 0 y 3; no aptos 1 y 2): título «· los 1 y 2 NO aptos» y el detalle los nombra a TODOS con la misma lista, un solo «ver Datos»', gDos.decidiHoy[0].titulo === 'EQ X · 2 ciclos listos para cerrar (0 y 3) · los 1 y 2 NO aptos' && /Los ciclos 1 y 2 están cerrados pero no son aptos: ver Datos\. Para cerrar el 3 hay que resolver antes el 1 y el 2\./.test(gDos.decidiHoy[0].detalle) && (gDos.decidiHoy[0].detalle.match(/ver Datos/g) || []).length === 1 && !/1, 2/.test(gDos.decidiHoy[0].detalle));
    const gAnt = MS.itemsCiclosEquipo(stubNoSet([0, 2], 4), {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('un no apto ANTES del preparado y otro en el medio (aptos 1 y 3; no aptos 0 y 2): un solo texto («cerrado pero no es apto», un «ver Datos», sin «sigue abierto») y la consecuencia nombra los que traban al 3', gAnt.decidiHoy[0].titulo === 'EQ X · 2 ciclos listos para cerrar (1 y 3) · los 0 y 2 NO aptos' && /Los ciclos 0 y 2 están cerrados pero no son aptos: ver Datos\. Para cerrar el 3 hay que resolver antes el 0 y el 2\./.test(gAnt.decidiHoy[0].detalle) && (gAnt.decidiHoy[0].detalle.match(/ver Datos/g) || []).length === 1 && !/sigue abierto/.test(gAnt.decidiHoy[0].detalle) && gAnt.decidiHoy[0].comando === '/cerrar-ciclo club1 cat1 "EQ X" 1');
    const stubMed = Object.assign(stubN(3), { auditar: (c) => (c.num === 1 ? { apto: false, items: [{ nivel: 'error', texto: 'Falta algo.' }] } : { apto: true, items: [] }) });
    const gM = MS.itemsCiclosEquipo(stubMed, {}, {}, 'eq-x', 'club1', 'cat1', 'JUJUY');
    check('agrupado · aptos 0 y 2 con el 1 NO apto: «JUJUY · 2 ciclos listos para cerrar (0 y 2) · el 1 NO apto», y el no apto queda en Datos como riesgo', gM.decidiHoy.length === 1 && gM.decidiHoy[0].titulo === 'JUJUY · 2 ciclos listos para cerrar (0 y 2) · el 1 NO apto' && gM.datos.length === 1 && /Ciclo 1 de JUJUY cerrado pero NO apto/.test(gM.datos[0].titulo) && gM.datos[0].gravedad === 'riesgo');
    const stubUlt = Object.assign(stubN(3), { auditar: (c) => (c.num === 2 ? { apto: false, items: [] } : { apto: true, items: [] }) });
    const gU = MS.itemsCiclosEquipo(stubUlt, {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('regresión · un no apto POSTERIOR al último apto no cambia nada: título y detalle idénticos a los de siempre', gU.decidiHoy[0].titulo === 'EQ X · 2 ciclos listos para cerrar (0 a 1)' && /^Ciclos 0, 1, todos aptos y sin publicar\. Se prepara el más viejo, el 0 \(4 partidos, [^)]*\)\.$/.test(gU.decidiHoy[0].detalle));
    const stubUno = Object.assign(stubN(2), { auditar: (c) => (c.num === 0 ? { apto: false, items: [] } : { apto: true, items: [] }) });
    const gUno = MS.itemsCiclosEquipo(stubUno, {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    check('un solo listo con un no apto anterior: mismo texto único («cerrado pero no es apto: ver Datos.») y el título también lo dice', gUno.decidiHoy[0].titulo === 'Ciclo 1 de EQ X listo para cerrar · el 0 NO apto' && /El ciclo 0 está cerrado pero no es apto: ver Datos\.$/.test(gUno.decidiHoy[0].detalle) && !/sigue abierto/.test(gUno.decidiHoy[0].detalle));
    const stubNo0 = Object.assign(stubN(4), { auditar: (c) => (c.num === 0 ? { apto: false, items: [{ nivel: 'error', texto: 'Falta algo.' }] } : { apto: true, items: [] }) });
    const gN0 = MS.itemsCiclosEquipo(stubNo0, {}, {}, 'eq-x', 'club1', 'cat1', 'EQ X');
    MS.armarOperaciones(gN0.decidiHoy, CTX);
    check('agrupado · con un no apto ANTERIOR al preparado: título «(1 a 3) · el 0 NO apto», prepara el 1 y el detalle dice «El ciclo 0 está cerrado pero no es apto: ver Datos.» (sin consecuencia: nada en el medio)', gN0.decidiHoy.length === 1 && gN0.decidiHoy[0].titulo === 'EQ X · 3 ciclos listos para cerrar (1 a 3) · el 0 NO apto' && /El ciclo 0 está cerrado pero no es apto: ver Datos\.$/.test(gN0.decidiHoy[0].detalle) && gN0.decidiHoy[0].operacion.pasos[1].comando.endsWith('--ciclo 1') && gN0.datos.length === 1);

    const oM = MS.operacion('manuales', {}, CTX);
    check('operacion(manuales) · ensayo = el control en simulación; después publicar desde el Panel Master y, aparte, la alerta real', oM.pasos[0].comando === 'node server/bin/carga-manual.js control' && !oM.pasos[0].escribe && oM.pasos[1].escribe && oM.pasos[1].comando === '' && /Panel Master/.test(oM.pasos[1].nota) && oM.pasos[2].comando === 'node server/bin/carga-manual.js control --real' && oM.pasos[2].escribe && /Calendar/.test(oM.pasos[2].nota));
    check('operacion(manuales) · guardas: publicar reemplaza la lista entera; sin empates y nombres idénticos', oM.guardas.some((g) => /reemplaza la lista entera/.test(g.texto)) && oM.guardas.some((g) => /empates/.test(g.texto) && /idénticos/.test(g.texto)) && oM.skill === '/fecha-manual');
    const oK = MS.operacion('cola', {}, CTX);
    check('operacion(cola) · ensayo «importar --ensayo», real «npm run canva» y la guarda del commit y push al repo público', oK.pasos[0].comando === 'node centro-mando/canva.js importar --ensayo' && !oK.pasos[0].escribe && oK.pasos[1].comando === 'npm run canva' && oK.pasos[1].escribe && oK.guardas.some((g) => /commit y push de placas-tmp/.test(g.texto) && g.estado !== 'ok'));
    const oA = MS.operacion('auditor-viejo', {}, CTX);
    check('operacion(auditor viejo) · un solo paso «npm run auditar» que no escribe y no hay paso real', oA.pasos.length === 1 && oA.pasos[0].comando === 'npm run auditar' && oA.pasos[0].escribe === false && /un minuto/.test(oA.pasos[0].nota));
    const oR = MS.operacion('arreglo', { comando: 'node server/bin/x.js --fix' }, CTX);
    check('operacion(arreglo) · el arreglo tal cual, como paso que escribe, con la guarda que remite a OPERACION_ECOSISTEMA.md', oR.pasos.length === 1 && oR.pasos[0].comando === 'node server/bin/x.js --fix' && oR.pasos[0].escribe === true && oR.guardas.some((g) => /OPERACION_ECOSISTEMA\.md/.test(g.texto)));
    check('operacion · un tipo desconocido o un arreglo sin comando devuelve null', MS.operacion('inventado', {}, CTX) === null && MS.operacion('arreglo', {}, CTX) === null);

    /* Una mesa de fixture con las cinco operaciones, armadas por mesa() con el candado real de la carpeta (10 min: fresco) */
    const exOps = async () => ({ stdout: JSON.stringify({ cantidad: 2, fechaRevisada: '2026-11-26', fallaron: [] }) });
    const depsOps = Object.assign({}, depsReales, { exec: exOps, kv: kvF, catalogo: catF, pbp: pbpF, ciclos: STUB });
    const rOps = await mesaT(depsOps);
    const rOpsV = await mesaT(Object.assign({}, depsOps, { ahora: () => new Date('2026-12-20T12:00:00Z') }));
    const opsTodas = ARM(rOps).concat(ARM(rOpsV)).map((i) => i.operacion);
    const idsOps = Array.from(new Set(opsTodas.map((o) => o.id))).sort().join(',');
    check('mesa() arma operaciones de los cinco tipos (ciclo, manuales, cola, auditor viejo y arreglo)', idsOps === 'arreglo,auditor,ciclo,cola,manuales');
    check('el ítem accionable conserva su comando de siempre y suma operacion', ARM(rOps).every((i) => i.comando) && ARM(rOps).every((i) => typeof i.operacion.titulo === 'string'));
    const ensayos = opsTodas.flatMap((o) => o.pasos).filter((p) => p.escribe === false);
    check('NINGÚN paso de ensayo (de todas las operaciones armadas) lleva --real, --confirmar, --enviar ni --reintentar', ensayos.length >= 7 && ensayos.every((p) => !/--(real|confirmar|enviar|reintentar)\b/.test(p.comando)));
    check('los pasos que escriben quedan marcados escribe:true: «--real» solo aparece en uno que escribe', opsTodas.flatMap((o) => o.pasos).filter((p) => /--real/.test(p.comando)).every((p) => p.escribe === true));
    const opCicloMesa = ARM(rOps).find((i) => i.origen === 'ciclos').operacion;
    check('el candado de la carpeta (10 min) llega a las guardas del ciclo: bloquea', opCicloMesa.guardas.some((g) => g.estado === 'bloquea') && opCicloMesa.pasos[0].comando.includes('--ciclo 1'));
    const rSinLock = await mesaT(Object.assign({}, depsOps, { ingesta: pth.join(base, 'ing-no-existe') }));
    const gCic = (r) => ARM(r).find((i) => i.origen === 'ciclos').operacion.guardas;
    check('carpeta de la ingesta AUSENTE: no es «sin corrida» (ok): la guarda pasa a «mirar» y nombra la carpeta', !gCic(rSinLock).some((g) => g.estado === 'bloquea') && gCic(rSinLock)[0].estado === 'mirar' && /No encontré la carpeta de la ingesta \(.*ing-no-existe\): no puedo saber si hay una corrida\./.test(gCic(rSinLock)[0].texto));
    check('carpeta ausente: la fuente «candado» lo dice como riesgo, no «Sin corrida»', rSinLock.fuentes.candado.ok === true && !JSON.stringify(rSinLock).includes('Sin corrida de ingesta') && todos(rSinLock).some((i) => i.origen === 'candado' && i.gravedad === 'riesgo' && /ing-no-existe/.test(i.detalle)));
    mk('ing-vacia', 'salida');
    const rVacia = await mesaT(Object.assign({}, depsOps, { ingesta: pth.join(base, 'ing-vacia') }));
    check('carpeta presente y sin lock (ENOENT): ahí sí «sin corrida», guarda ok', gCic(rVacia)[0].estado === 'ok' && /No hay una corrida/.test(gCic(rVacia)[0].texto) && rVacia.correSolo.some((i) => i.origen === 'candado' && /Sin corrida/.test(i.titulo)));
    const fsEperm = Object.assign({}, fs, { statSync: (p, ...r) => { if (/\.corrida\.lock$/.test(String(p))) { const e = new Error('EPERM: sin permiso'); e.code = 'EPERM'; throw e; } return fs.statSync(p, ...r); } });
    const rEperm = await mesaT(Object.assign({}, depsOps, { ingesta: pth.join(base, 'ing-vacia'), fs: fsEperm }));
    check('un error distinto de ENOENT (EPERM) con la carpeta presente: guarda «mirar», nunca ok', gCic(rEperm)[0].estado === 'mirar' && /no puedo saber/.test(gCic(rEperm)[0].texto) && !rEperm.correSolo.some((i) => /Sin corrida/.test(i.titulo)));
    check('sin candado (carpeta presente), las guardas del ciclo no bloquean', !gCic(rVacia).some((g) => g.estado === 'bloquea'));
    let statsLock = 0;
    const fsContando = Object.assign({}, fs, { statSync: (p, ...r) => { if (/\.corrida\.lock$/.test(String(p))) statsLock++; return fs.statSync(p, ...r); } });
    await mesaT(Object.assign({}, depsOps, { fs: fsContando }));
    check('el candado se lee UNA sola vez por lectura de la mesa (la fuente y las guardas comparten el dato)', statsLock === 1);
    check('el JSON de la mesa no arrastra el pedido interno (_op) de las operaciones', !JSON.stringify(rOps).includes('_op'));
    const kvRaro = { configurado: () => true, leerHash: kvF.leerHash, leerCampos: async (k, campos) => { const o = {}; if (!/^sgadd:ciclos:/.test(k)) campos.forEach((c) => { o[c] = paqF('RARO'); }); return o; } };
    const rRaro = await mesaT(Object.assign({}, depsOps, { kv: kvRaro, catalogo: { cargar: catF.cargar, resolver: (c, club, slug) => Object.assign(catF.resolver(c, club, slug), { equipoPropio: slug === 'cat1' ? 'EQ"; boom' : '' }) } }));
    const opRaro = ARM(rRaro).find((i) => i.origen === 'ciclos');
    check('de punta a punta: un equipo con nombre raro en el catálogo sale con la operación sin pasos de shell y con guarda que bloquea', opRaro && opRaro.operacion.pasos.length === 0 && opRaro.operacion.guardas.some((g) => g.estado === 'bloquea'));
    /* Guardas frescas aunque el resto venga de caché */
    {
      const ingC = mk('ing-cache', 'salida'); const lockC = pth.join(ingC, '.corrida.lock');
      const dCa = Object.assign({}, depsOps, { sinCache: false, ingesta: pth.join(base, 'ing-cache') });
      MS.vaciarCache();
      const rC1 = await mesaT(dCa);
      const opC1 = ARM(rC1).find((i) => i.origen === 'ciclos').operacion;
      fs.writeFileSync(lockC, ''); fs.utimesSync(lockC, new Date(AHORA - 5 * 60000), new Date(AHORA - 5 * 60000));
      const rC2 = await mesaT(dCa);
      const opC2 = ARM(rC2).find((i) => i.origen === 'ciclos').operacion;
      check('guardas frescas · la primera lectura (sin candado) no bloquea', rC1.deCache === false && !opC1.guardas.some((g) => g.estado === 'bloquea'));
      check('guardas frescas · con caché válida y el candado que aparece después, la segunda lectura trae la guarda que bloquea', rC2.deCache === true && opC2.guardas.some((g) => g.estado === 'bloquea'));
      check('guardas frescas · la caché misma no se contamina (la copia cambia, el original no) y trae «guardasA» para el cartel del panel', !ARM(rC1).find((i) => i.origen === 'ciclos').operacion.guardas.some((g) => g.estado === 'bloquea') && typeof rC2.guardasA === 'string' && !isNaN(new Date(rC2.guardasA)) && typeof rC1.guardasA === 'string');
      const candC2 = rC2.correSolo.filter((i) => i.origen === 'candado'), candC1 = rC1.correSolo.filter((i) => i.origen === 'candado');
      check('candado fresco · con caché válida, el ítem «candado» de Corre solo también se actualiza (en curso) y no queda el viejo', rC2.deCache === true && candC2.length === 1 && /en curso/.test(candC2[0].titulo) && !rC2.correSolo.some((i) => /Sin corrida/.test(i.titulo)));
      check('candado fresco · la caché no se muta: la primera respuesta sigue con «Sin corrida»', candC1.length === 1 && /Sin corrida/.test(candC1[0].titulo));
      fs.rmSync(lockC, { force: true });
      const rC3 = await mesaT(dCa);
      check('guardas frescas · si el candado desaparece, la lectura de caché vuelve a no bloquear', rC3.deCache === true && !ARM(rC3).find((i) => i.origen === 'ciclos').operacion.guardas.some((g) => g.estado === 'bloquea'));
      {
        /* El ítem del candado se reemplaza EN SU LUGAR: la lectura de caché ordena igual que una fresca con ese mismo candado. */
        const titulos = (r) => ['decidiHoy', 'correSolo'].map((c) => r[c].map((i) => i.origen + ':' + i.titulo).join('|')).join('##');
        const dFr = Object.assign({}, depsOps, { sinCache: true, ingesta: pth.join(base, 'ing-cache') });
        MS.vaciarCache();
        const rK0 = await mesaT(dCa);
        const rKf0 = await mesaT(dFr);
        const rK1 = await mesaT(dCa);
        check('candado en caché · misma mesa fresca y desde caché (mismo candado): mismo orden de títulos en decidiHoy y correSolo', rK0.deCache === false && rK1.deCache === true && titulos(rK1) === titulos(rKf0) && rK1.correSolo.some((i) => i.origen === 'candado') && rK1.correSolo.length > 1);
        fs.writeFileSync(lockC, ''); const viejo = new Date(AHORA - 3 * 3600 * 1000); fs.utimesSync(lockC, viejo, viejo);
        const rK2 = await mesaT(dCa), rKf2 = await mesaT(dFr);
        check('candado en caché · el candado pasa de correSolo («sin corrida») a decidiHoy («colgado»): el orden de las dos columnas coincide con una lectura fresca', rK2.deCache === true && rK2.decidiHoy.some((i) => i.origen === 'candado' && /colgado/.test(i.titulo)) && !rK2.correSolo.some((i) => i.origen === 'candado') && titulos(rK2) === titulos(rKf2));
        fs.rmSync(lockC, { force: true });
        const rK3 = await mesaT(dCa), rKf3 = await mesaT(dFr);
        check('candado en caché · de vuelta sin candado el ítem reaparece en su lugar y el orden coincide con la lectura fresca', rK3.deCache === true && titulos(rK3) === titulos(rKf3));
        /* La lectura fresca sale en el orden de FUENTES aunque una fuente temprana (tareas) llegue DESPUÉS de las demás. */
        const tareaOk = [{ nombre: 'MotorStats Agencia Semanal', estado: 'Ready', ultima: '2026-11-24T09:30:00', resultado: 0, proxima: '2026-12-01T09:30:00' }];
        const exDem = (ms) => async (cmd, args, o) => { if (cmd === 'powershell') { await new Promise((r) => setTimeout(r, ms)); return { stdout: JSON.stringify(tareaOk) }; } return exOps(cmd, args, o); };
        const orig = (r) => r.correSolo.map((i) => i.origen).join(',');
        const rPron = await mesaT(Object.assign({}, dFr, { plataforma: 'win32', exec: exDem(0) })), rTard = await mesaT(Object.assign({}, dFr, { plataforma: 'win32', exec: exDem(60) }));
        const iT = rTard.correSolo.findIndex((i) => i.origen === 'tareas');
        check('lectura fresca determinista · con «tareas» demorada el orden de Corre solo es el mismo y respeta FUENTES (tareas antes que candado)', orig(rPron) === orig(rTard) && iT >= 0 && iT < rTard.correSolo.findIndex((i) => i.origen === 'candado'));
        /* Gravedad: el candado «desconocido» (riesgo) tiene que caer donde caería en una lectura fresca, mirando gravedad y fuente. */
        MS.vaciarCache();
        const dCb = Object.assign({}, dCa, { plataforma: 'win32', exec: exDem(0) });
        const salida = pth.join(base, 'ing-cache', 'salida'), salidaX = pth.join(base, 'ing-cache', 'salida-x');
        await mesaT(dCb);
        fs.renameSync(salida, salidaX);
        let rG5, rGf5;
        try { rG5 = await mesaT(dCb); rGf5 = await mesaT(Object.assign({}, dCb, { sinCache: true })); } finally { fs.renameSync(salidaX, salida); }
        check('candado en caché · cuando pasa a «no puedo saber» (riesgo) el orden de decidiHoy y correSolo coincide con la lectura fresca, mirando gravedad', rG5.deCache === true && rG5.decidiHoy.some((i) => i.origen === 'candado') && titulos(rG5) === titulos(rGf5));
      }
      MS.vaciarCache();
    }


    /* los 3 menores de la Fase 1 */
    check('menor B.2 · un 502 del fixture con «fallaron» no descarta la lista: va al detalle y el ítem es riesgo', await (async () => {
      const ex502 = async () => { const e = new Error('salió 1'); e.stdout = JSON.stringify({ ok: false, codigo: 'FIXTURE_502', mensaje: 'La fuente contestó 502.', fallaron: [{ zona: 'zona-q', mensaje: 'no contesta' }, 'zona-r'] }); throw e; };
      const r = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: ex502, env: {}, sinCache: true, ahora: () => AHORA });
      const it = r.datos.find((i) => i.origen === 'manuales');
      return r.fuentes.manuales.ok === true && it && it.gravedad === 'riesgo' && /FIXTURE_502/.test(it.titulo) && /zona-q: no contesta/.test(it.detalle) && /zona-r/.test(it.detalle);
    })());
    check('menor B.2 · sin «fallaron» el aviso sigue siendo info', await (async () => {
      const r = await mesaT({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: exGe, env: {}, sinCache: true, ahora: () => AHORA });
      return r.datos.find((i) => i.origen === 'manuales').gravedad === 'info';
    })());
    check('menor B.3 · los sellos se leen con leerCampos y SOLO los campos de los ciclos cerrados del equipo (sin el abierto), una lectura por categoría', leidosS.length > 0 && leidosS.every((l) => l === 'sgadd:ciclos:club1:cat1#eq-x|c0n4,eq-x|c1n4,eq-x|c2n4'));
    check('menor B.3 · camposSellos devuelve un campo por ciclo cerrado: `<campo>|<claveSello>`', MS.camposSellos(STUB, {}, 'eq-x', AHORA).join(',') === 'eq-x|c0n4,eq-x|c1n4,eq-x|c2n4');
    check('menor B.3 · el KV falso lanza si se lee un hash entero: con leerHash la fuente «ciclos» habría caído', rF.fuentes.ciclos.ok === true && !/NO se lee/.test(rF.fuentes.ciclos.error || ''));

    MS.vaciarCache();
    const sinKvPropio =resultadosMesa.filter((x) => x.usaGuardia);
    check('NINGUNA llamada a mesa() de esta sección usó el Upstash real: cada una sin kv propio consultó la guardia (usos = llamadas) y ningún error de fuente dice GUARDIA', resultadosMesa.length > 15 && guardia.usos === new Set(sinKvPropio.filter((x) => !x.r.deCache).map((x) => x.r)).size /* lecturas reales distintas, incluida la en vuelo (una sola para dos pedidos) */ && resultadosMesa.every((x) => Object.keys(x.r.fuentes).every((k) => !/GUARDIA/.test(String(x.r.fuentes[k].error || '')))));
    {
      /* El check de arriba tiene que FALLAR si la guardia se activa: con una guardia que dice «configurado» y un catálogo falso, la lectura del KV delata GUARDIA. */
      const kvViva = Object.assign({}, guardia, { configurado: () => true });
      const rG2 = await MS.mesa({ datos: dA, agencia: dA, ingesta: dA, plataforma: 'linux', exec: async () => ({ stdout: '{"cantidad":0}' }), env: {}, sinCache: true, ahora: () => AHORA, kv: kvViva, catalogo: catF, pbp: pbpF, ciclos: STUB });
      check('menor B.1 · la guardia delata el uso del KV: si se la fuerza a «configurada», fuentes.ciclos.error dice GUARDIA', rG2.fuentes.ciclos.ok === false && /GUARDIA/.test(rG2.fuentes.ciclos.error));
    }

    /* Solo lectura, privacidad y el cableado */
    const srcMesa = fs.readFileSync('centro-mando/mesa.js', 'utf8'), srcUi = fs.readFileSync('centro-mando/mesa-ui.js', 'utf8'), srcSrv = fs.readFileSync('centro-mando/servidor.js', 'utf8');
    const docMesa = fs.readFileSync('docs/claude/centro-mando-y-contenido.md', 'utf8');
    /* El bloque <operaciones> es lo único que nombra banderas de escritura (son TEXTO para copiar); el resto del fuente no puede. */
    const srcMesaSinOps = srcMesa.replace(/\/\* <operaciones> \*\/[\s\S]*?\/\* <\/operaciones> \*\//, '');
    check('el bloque <operaciones> existe y se recorta del fuente (si no, el check de abajo no vigilaría nada)', srcMesa.length - srcMesaSinOps.length > 1000);
    check('mesa.js no escribe: sin writeFile, appendFile, escribir(, HSET, --real, --confirmar, --enviar, unlink ni rm (fuera del bloque de operaciones)', !/writeFile|appendFile|escribir\(|HSET|--real|--confirmar|--enviar|unlink|\brm\b|rmSync/.test(srcMesaSinOps));
    check('mesa.js: el bloque de operaciones no ejecuta nada ni toca el disco (sin exec, spawn, fs ni require)', (() => { const b = srcMesa.slice(srcMesa.indexOf('/* <operaciones> */'), srcMesa.indexOf('/* </operaciones> */')); return !/exec|spawn|\bfs\.|require\(|fetch|process\./.test(b); })());
    check('mesa.js: el único exec de la mesa sigue siendo el control de manuales (ARGS_MANUALES) y PowerShell', (srcMesa.match(/D\.exec\(/g) || []).length === 2 && /D\.exec\(process\.execPath, ARGS_MANUALES/.test(srcMesa) && /D\.exec\('powershell'/.test(srcMesa) && JSON.stringify(MS.ARGS_MANUALES) === '["server/bin/carga-manual.js","control"]');
    check('mesa.js no registra ninguna ruta POST y solo expone /api/mesa y /mesa-ui.js', !/\.post\(|\.put\(|\.delete\(|\.patch\(/.test(srcMesa) && /a\.get\('\/api\/mesa'/.test(srcMesa) && !/\/api\/mesa[^']*'.*post/i.test(srcSrv));
    check('el servidor monta la mesa junto a la agencia', /require\('\.\/mesa\.js'\)\.montar\(a, ruta\)/.test(srcSrv));
    const repoPrivado = new RegExp(['motorstats', 'cerebro'].join('-'), 'i');
    const sec183 = docMesa.slice(docMesa.indexOf('## 183'));
    check('ni mesa.js, ni mesa-ui.js, ni la doc nueva nombran el repo privado del cerebro', !repoPrivado.test(srcMesa) && !repoPrivado.test(srcUi) && docMesa.indexOf('## 183') >= 0 && !repoPrivado.test(sec183));
    check('mesa-ui.js pasa por esc() el título, el detalle, el comando, las guardas y las notas', /esc\(it\.titulo\)/.test(srcUi) && /esc\(it\.detalle\)/.test(srcUi) && /esc\(p\.comando\)/.test(srcUi) && /esc\(g\.texto\)/.test(srcUi) && /esc\(p\.nota\)/.test(srcUi) && /esc\(p\.etiqueta\)/.test(srcUi) && /esc\(op\.skill\)/.test(srcUi) && !/innerHTML[^;]*\+\s*(it|p|g|op)\.(titulo|detalle|comando|texto|nota|skill)\b/.test(srcUi));
    check('mesa-ui.js no ejecuta ni escribe: sin fetch(, sin api() con cuerpo (POST), sin eval ni new Function, y el único pedido es GET /api/mesa', !/fetch\(/.test(srcUi) && !/api\([^)]*,/.test(srcUi) && !/\beval\(|new Function|method\s*:\s*['"]POST/i.test(srcUi) && (srcUi.match(/\bawait api\(/g) || []).length === 1 && /await api\('\/api\/mesa'/.test(srcUi) && /\?fresco=1/.test(srcUi));
    check('mesa-ui.js: el panel «Preparar» es un diálogo modal con el aviso «no ejecuta nada», foco al abrir y Esc', /setAttribute\('role', 'dialog'\)/.test(srcUi) && /setAttribute\('aria-modal', 'true'\)/.test(srcUi) && /Este panel no ejecuta nada/.test(srcUi) && /\$\('ms-cerrar'\)\.focus\(\)/.test(srcUi) && /'Escape'/.test(srcUi));
    check('mesa-ui.js: los pasos se rotulan «Ensayo · no escribe» y «Escribe · espera tu OK», con copiar por clipboard y respaldo', /Ensayo · no escribe/.test(srcUi) && /Escribe · espera tu OK/.test(srcUi) && /navigator\.clipboard\.writeText/.test(srcUi) && /selectNodeContents/.test(srcUi) && /Bloqueado: /.test(srcUi));
    check('mesa-ui.js: «Datos» son <details> sin open, «Decidí hoy» corta en 8 con «Ver N más» y la grilla es 2fr 1fr desde 1000 px', /<details class="ms-grupo">/.test(srcUi) && !/<details[^>]*\bopen\b/.test(srcUi) && /MS_TOPE = 8/.test(srcUi) && /slice\(0, MS_TOPE\)/.test(srcUi) && /Ver ' \+ esc\(lista\.length - vis\.length\) \+ ' más/.test(srcUi) && /min-width: 1000px[^}]*2fr 1fr/.test(srcUi));
    check('mesa-ui.js: KPIs Rompe, Riesgo, Para decidir y Rutinas, con el filtro que se quita con otro clic', /msKpi\('rompe'/.test(srcUi) && /msKpi\('riesgo'/.test(srcUi) && /msKpi\('info', 'Para decidir'/.test(srcUi) && />Rutinas</.test(srcUi) && /MS\.filtro === b\.dataset\.kpi \? null/.test(srcUi));
    check('mesa-ui.js: los comandos ya no van sueltos en las filas (msFila no los pinta)', (() => { const fn = srcUi.slice(srcUi.indexOf('function msFila'), srcUi.indexOf('function msKpi')); return !/comando/.test(fn) && /data-prep/.test(fn); })());
    check('mesa-ui.js: targets táctiles de 40 px en Preparar y en las filas', /\.ms-prep \{[^}]*min-height:40px/.test(srcUi) && /\.ms-linea \{[^}]*min-height:40px/.test(srcUi));

    check('mesa-ui.js: los títulos se cortan con ellipsis a 375 px: min-width:0 en .ms-fila, .ms-linea, .ms-tog y .ms-tit', ['\\.ms-fila', '\\.ms-linea', '\\.ms-tog', '\\.ms-tit'].every((c) => new RegExp(c + ' \\{[^}]*min-width:0').test(srcUi)) && /\.ms-tog \{[^}]*overflow:hidden/.test(srcUi) && /\.ms-tit \{[^}]*text-overflow:ellipsis/.test(srcUi));
    const minH = (re) => { const m = srcUi.match(re); return m ? Number(m[1]) : 0; };
    check('mesa-ui.js: targets de 40 px también en los chips de origen, «Copiar», «Ver N más» y los KPIs (selectores de la mesa)', minH(/\.ms-chips button \{[^}]*min-height:(\d+)px/) >= 40 && minH(/#ms-raiz \.ms-chico, #ms-drawer \.ms-chico \{[^}]*min-height:(\d+)px/) >= 40 && minH(/\.ms-kpi \{[^}]*min-height:(\d+)px/) >= 40 && /data-vermas="1"/.test(srcUi) && /class="ms-chico" data-vermas/.test(srcUi) && /class="ms-chico" data-copiar/.test(srcUi));
    check('mesa-ui.js no toca el .chico global de index.html (lo usan otras pestañas): ni lo define ni lo usa en la mesa', !/\.chico\b/.test(srcUi.replace(/\.ms-chico/g, '')) && !/class="chico"/.test(srcUi) && /button\.chico \{ min-height: 32px/.test(fs.readFileSync('centro-mando/index.html', 'utf8')));
    check('mesa-ui.js: el panel dice «Guardas calculadas a las HH:MM» con la hora de guardasA', /Guardas calculadas a las /.test(srcUi) && /MS\.m\.guardasA/.test(srcUi));
    {
      /* pintarMesa en la vm con un DOM mínimo: el foco se verifica en document.activeElement, no con un regex sobre el fuente. */
      const vmf = require('vm');
      const tro = srcUi.slice(srcUi.indexOf('const MS_ROTULO'), srcUi.indexOf('/* Tras «Actualizar»'));
      const mkEl = (attrs) => { const e = { dataset: attrs || {}, focus() { doc.activeElement = e; } }; return e; };
      const doc = { activeElement: null, els: [] };
      const raiz = { set innerHTML(h) { this._h = h; const els = []; const re = /<button[^>]*data-(kpi|origen|tog)="([^"]*)"/g; let x; while ((x = re.exec(h))) els.push(mkEl({ [x[1]]: x[2] })); this.els = els; doc.els = els; doc.actualizar = mkEl({}); } };
      doc.querySelector = (s) => { const m = s.match(/data-kpi="(\w+)"/); return m ? doc.els.find((e) => e.dataset.kpi === m[1]) || null : null; };
      doc.querySelectorAll = (s) => (/data-origen/.test(s) ? doc.els.filter((e) => e.dataset.origen) : doc.els.filter((e) => e.dataset.tog));
      const sandF = { document: doc, MS: { m: null, filtro: null, filtroOrigen: null, verTodas: false, ops: [], pasos: [] }, MS_TOPE: 8, Array, Object, Number, String, Math, isNaN, Date,
        $: (id) => (id === 'ms-raiz' ? raiz : id === 'ms-actualizar' ? doc.actualizar : null), esc: (x) => String(x == null ? '' : x) };
      vmf.runInNewContext(tro + '\nsandF_pintar = pintarMesa;', sandF);
      const mm = { generado: '2026-11-28T12:00:00Z', fuentes: {}, correSolo: [], datos: [],
        decidiHoy: Array.from({ length: 10 }, (_, i) => ({ origen: i % 2 ? 'ciclos' : 'tareas', gravedad: 'info', titulo: 'T' + i, detalle: '' })) };
      sandF.sandF_pintar(mm, { kpi: 'info' });
      const fKpi = doc.activeElement && doc.activeElement.dataset.kpi === 'info';
      doc.activeElement = null; sandF.sandF_pintar(mm, { origen: 'ciclos' });
      const fOri = doc.activeElement && doc.activeElement.dataset.origen === 'ciclos';
      doc.activeElement = null; sandF.MS.verTodas = true; sandF.sandF_pintar(mm, { nueva: 8 });
      const fMas = doc.activeElement === doc.els.filter((e) => e.dataset.tog)[8];
      doc.activeElement = null; sandF.sandF_pintar(mm, { actualizar: true });
      const fAct = doc.activeElement === doc.actualizar;
      doc.activeElement = null; sandF.sandF_pintar(mm);
      check('mesa-ui.js · foco real (pintarMesa en la vm): tras filtrar por KPI, por origen y tras «Ver N más» el foco cae en el botón equivalente / la fila nueva', !!fKpi && !!fOri && fMas);
      check('mesa-ui.js · foco real: tras «Actualizar» (cargarMesa) el foco va a #ms-actualizar, y un pintado sin foco no roba el foco', fAct && doc.activeElement === null && /pintarMesa\(m, fresco \? \{ actualizar: true \}/.test(srcUi));
    }
    {
      /* «Actualizar» que falla: el cartel trae «Reintentar», con el foco si venía de un Actualizar, y un clic vuelve a pedir ?fresco=1. */
      const vmr = require('vm');
      const trR = srcUi.slice(srcUi.indexOf('async function cargarMesa'));
      const pedidos = []; let activo = null;
      const btnR = { focus() { activo = btnR; } };
      const raizR = { set innerHTML(h) { this._h = h; this.tieneBtn = /id="ms-reintentar"/.test(h) && /class="ms-chico"/.test(h); }, get innerHTML() { return this._h; } };
      const sandR = { api: async (ruta) => { pedidos.push(ruta); throw new Error('caído <b>x</b>'); }, msSanear() {}, pintarMesa() {}, esc: (x) => String(x == null ? '' : x).replace(/</g, '&lt;'),
        $: (id) => (id === 'ms-raiz' ? raizR : id === 'ms-reintentar' && raizR.tieneBtn ? btnR : null) };
      vmr.runInNewContext(trR + '\nsandR_c = cargarMesa;', sandR);
      await sandR.sandR_c(true);
      const focoFresco = activo === btnR;
      check('mesa-ui.js · cargarMesa(true) que falla: el cartel trae #ms-reintentar (ms-chico), el mensaje va escapado y el foco cae en «Reintentar»', raizR.tieneBtn && focoFresco && /No pude leer la mesa: caído &lt;b>x/.test(raizR._h) && !/<b>x/.test(raizR._h));
      btnR.onclick && btnR.onclick();
      await new Promise((r) => setTimeout(r, 5));
      check('mesa-ui.js · un clic en «Reintentar» vuelve a pedir /api/mesa?fresco=1', pedidos.length === 2 && pedidos[1] === '/api/mesa?fresco=1');
      activo = null; await sandR.sandR_c(false);
      check('mesa-ui.js · si el error vino de la carga inicial (no fresco) el botón está pero no roba el foco', raizR.tieneBtn && activo === null);
      check('mesa-ui.js · «Reintentar» respeta los 40 px: usa la misma clase ms-chico', /id="ms-reintentar" class="ms-chico"/.test(srcUi) && minH(/#ms-raiz \.ms-chico, #ms-drawer \.ms-chico \{[^}]*min-height:(\d+)px/) >= 40);
    }
    {
      /* Encabezado a 375 px: solo dentro de una media query, escritorio intacto. Se parsean las reglas (sin depender de la sangría ni del orden). */
      const html = fs.readFileSync('centro-mando/index.html', 'utf8');
      const ini = html.search(/@media\s*\(max-width:\s*700px\)\s*\{/);
      let prof = 0, fin = -1;
      for (let k = html.indexOf('{', ini); k < html.length; k++) { if (html[k] === '{') prof++; else if (html[k] === '}' && --prof === 0) { fin = k; break; } }
      const cuerpo = ini >= 0 ? html.slice(html.indexOf('{', ini) + 1, fin) : '';
      const reglas = (txt) => { const o = []; txt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, dec) => { o.push({ sels: sel.split(',').map((x) => x.trim().replace(/\s+/g, ' ')), dec: dec.replace(/\s+/g, ' ') }); return m; }); return o; };
      const rm = reglas(cuerpo), rf = reglas(ini >= 0 ? html.slice(0, ini) + html.slice(fin + 1) : html);
      const de = (rs, sel, re) => rs.some((r) => r.sels.includes(sel) && re.test(r.dec));
      check('index.html · ≤ 700px: el header deja de ser sticky, achica el padding y oculta el subtítulo', de(rm, 'header', /position:\s*static/) && de(rm, 'header', /padding:\s*\d+px 16px/) && de(rm, 'header h1 small', /display:\s*none/));
      check('index.html · ≤ 700px: Liga y Zona en dos columnas (flex 140px, min-width 0) con los selects al 100 %', de(rm, 'header label', /flex:\s*1 1 140px/) && de(rm, 'header label', /min-width:\s*0/) && de(rm, 'header select', /width:\s*100%/) && de(rm, 'header select', /min-width:\s*0/));
      /* `button.chico` vale (0,1,1) y `header button` (0,0,2): perdía y los botones quedaban en 32 px. El selector tiene que ganarle: header + button.chico. */
      check('index.html · ≤ 700px: los botones del header (.chico) llegan a 40 px con un selector que le gana a «button.chico» («header button.chico»), no con «header button» a secas', de(rm, 'header button.chico', /min-height:\s*(4\d|[5-9]\d)px/) && !rm.some((r) => r.sels.includes('header button') && /min-height/.test(r.dec)));
      check('index.html · ≤ 700px: todos los controles del header siguen en el HTML y ninguna regla de la media query oculta otra cosa que el subtítulo', ['id="conectores"', 'id="ia"', 'id="liga"', 'id="zona"', 'id="releer"'].every((x) => html.includes(x)) && !rm.some((r) => /display:\s*none/.test(r.dec) && r.sels.some((x) => x !== 'header h1 small')));
      check('index.html · regresión: en escritorio el header sigue sticky y el .chico global sigue en 32 px', de(rf, 'header', /position:\s*sticky/) && de(rf, 'button.chico', /min-height:\s*32px/));
    }
    {
      const vmx = require('vm');
      const trozo = srcUi.slice(srcUi.indexOf('function msSanear'), srcUi.indexOf('/* ------------------------- el panel'));
      const sand = { MS: { filtroOrigen: 'tareas', filtro: 'rompe' } };
      vmx.runInNewContext(trozo + '\nsand_f = msSanear;', Object.assign(sand, {}));
      const mA = { decidiHoy: [{ origen: 'ciclos', gravedad: 'info' }] };
      sand.sand_f(mA);
      const quedo = [sand.MS.filtroOrigen, sand.MS.filtro];
      sand.MS.filtroOrigen = 'ciclos'; sand.MS.filtro = 'info'; sand.sand_f(mA);
      check('mesa-ui.js · msSanear: tras Actualizar, el filtro por origen o gravedad que ya no tiene ítems se pone en null; el que sigue vigente se conserva', quedo[0] === null && quedo[1] === null && sand.MS.filtroOrigen === 'ciclos' && sand.MS.filtro === 'info');
      check('mesa-ui.js: cargarMesa sanea el filtro antes de pintar', /msSanear\(m\); pintarMesa\(m[,)]/.test(srcUi));
      {
        const trCS = srcUi.slice(srcUi.indexOf('function msCorreSolo'), srcUi.indexOf('const MS_GRUPO'));
        const sandCS = { esc: (x) => String(x == null ? '' : x), msCorto: (x) => x, Array, String, sandCS_f: null };
        vmx.runInNewContext(trCS + '\nsandCS_f = msCorreSolo;', sandCS);
        const hCS = sandCS.sandCS_f({ correSolo: [{ origen: 'tareas', gravedad: 'info', titulo: 'Tarea uno', detalle: 'última corrida ayer · próxima mañana · resultado 0' }, { origen: 'ciclos', gravedad: 'info', titulo: 'EQ · ciclo 1 en curso: 3 de 4 partidos', detalle: 'Se puede cerrar cuando se juegue el partido 4' }] });
        const hCS2 = sandCS.sandCS_f({ correSolo: [{ origen: 'ciclos', gravedad: 'info', titulo: 'Solo ciclo', detalle: 'D' }] });
        check('mesa-ui.js · «Corre solo»: la tabla Rutina/Última/Próxima es solo de tareas; los ciclos y el candado van en filas compactas debajo, sin esos encabezados', hCS.indexOf('Tarea uno') < hCS.indexOf('</table>') && hCS.indexOf('ciclo 1 en curso') > hCS.indexOf('</table>') && (hCS.match(/<th>/g) || []).length === 3 && !/<table/.test(hCS2) && /Solo ciclo/.test(hCS2));
      }
    }
    {
      /* Agencia sin cascada (2026-11-28): fuente y pintarAgencia en una vm con un DOM mínimo */
      const srcAg = fs.readFileSync('centro-mando/agencia-ui.js', 'utf8');
      check('agencia-ui.js: franja de 4 KPIs con aria-pressed y la grilla 2fr 1fr desde 1000 px', /ag-kpis/.test(srcAg) && ['Ideas por elegir', 'Decisiones', 'En trabajo', 'Por aprobar (P11)'].every((t) => srcAg.indexOf(t) !== -1) && /aria-pressed="' \+ activo/.test(srcAg) && /min-width: 1000px[^}]*2fr 1fr/.test(srcAg));
      check('agencia-ui.js: corte de 8 con «Ver N más», filas con aria-expanded y ellipsis', /AG_TOPE = 8/.test(srcAg) && /slice\(0, AG_TOPE\)/.test(srcAg) && /Ver ' \+ \(lista\.length - vis\.length\) \+ ' más/.test(srcAg) && /aria-expanded="' \+ abierta/.test(srcAg) && /\.ag-tit \{[^}]*text-overflow:ellipsis/.test(srcAg));
      check('agencia-ui.js: los <details> de abajo no llevan open fijo en el fuente', !/<details[^>]*\bopen\b/.test(srcAg) && /data-pleg="hablar"/.test(srcAg));
      /* Una sola excepción a «sin fetch(»: la subida de archivos (cuerpo crudo, que api() no sabe mandar), en subirArchivo, a la ruta de subida. */
      check('agencia-ui.js: ningún endpoint fuera de /api/agencia, el único fetch( es el de la subida de archivos, sin eval ni new Function', (srcAg.match(/\bfetch\(/g) || []).length === 1 && /async function subirArchivo[^]*?await fetch\('\/api\/agencia\/referencias\/subir\?destino='/.test(srcAg) && !/\beval\(|new Function/.test(srcAg) && (srcAg.match(/'\/api\/[^']*'/g) || []).every((x) => /^'\/api\/agencia/.test(x)));
      check('agencia-ui.js: siguen los confirm de correr y de aprobar (P11)', /confirm\('Corre la rutina completa ahora/.test(srcAg) && /confirm\('Vas a aprobar esta pieza \(puerta P11\)/.test(srcAg));
      const vmA = require('vm');
      const mkD = () => ({ nodos: [], createElement: () => ({}), head: { appendChild() {} }, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null });
      const docA = mkD();
      /* Los elementos del formulario: tras repintar, el DOM «nuevo» trae los valores por defecto (como con innerHTML real). */
      const elsA = { 'ag-texto': { id: 'ag-texto', dataset: {}, value: '', selectionStart: 0, selectionEnd: 0 }, 'ag-sobre': { value: '', options: [{ value: '' }, { value: 'i3' }] }, 'ag-agente': { value: 'a', options: [{ value: 'a' }, { value: 'b' }] } };
      const desdeA = [{ dataset: { agDesde: 'i20' }, value: 'P3', options: [{ value: 'P1' }, { value: 'P2' }, { value: 'P3' }] }];
      const raizA = { set innerHTML(h) { this.h = h; elsA['ag-texto'].value = ''; elsA['ag-sobre'].value = ''; elsA['ag-agente'].value = 'a'; desdeA[0].value = 'P3'; } };
      let enfocado = null;
      docA.querySelectorAll = (q) => (/ag-desde/.test(q) ? desdeA : []);
      let selRest = null, qsFalla = false;
      docA.querySelector = (q) => { if (qsFalla) throw new Error('selector inválido'); return { focus() { enfocado = q; }, setSelectionRange(a, b) { selRest = [a, b]; } }; };
      const listenersA = {}; docA.addEventListener = (t, f) => { listenersA[t] = f; };
      const sA = { sA_AG: null, sA_pintar: null, sA_clave: null, sA_enlace: null, sA_cargar: null, document: docA, $: (id) => (id === 'ag-raiz' ? raizA : (elsA[id] || null)), esc: (x) => String(x == null ? '' : x).replace(/</g, '&lt;'), api: async () => ({}), TAB: 'agencia', setTimeout, clearTimeout, confirm() {}, alert() {}, prompt() {}, Date, Math, Object, Array, Number, String, isFinite };
      vmA.runInNewContext(srcAg + '\nsA_AG = AG; sA_pintar = pintarAgencia; sA_clave = claveHallazgo; sA_enlace = enlaceSeguro; sA_cargar = cargarAgencia;', sA);
      const idea = (n, extra) => Object.assign({ id: 'i' + n, rank: n, estado: 'nueva', dia: '2026-11-28', datos: { titulo: 'Idea ' + n + ' <x>', probabilidad: 60, dolor: 'DOLOR' + n, ejercicio: {} }, puertas: {}, notas: [] }, extra || {});
      sA.sA_AG.est = { dia: '2026-11-28', resumen: 'R', necesitaTuDecision: { ideas: 10, decisiones: 1, p11: 1 }, decisiones: [{ id: 'd1', tipo: 'x', texto: 'Texto' }],
        ideasHoy: Array.from({ length: 10 }, (_, k) => idea(k + 1)), enCurso: [idea(20, { puertas: { P1: { estado: 'ok' }, P4: { estado: 'frena' } }, frenaEn: 'P4', control: { estado: 'ok' } })], anteriores: [], banco: [], aprobadas: [],
        hallazgos: [{ tipo: 'competencia', relevancia: 'alta', titulo: 'H1', detalle: 'DETALLEH' }], noPudeVer: [], trabajos: [{ id: 't', tipo: 'rutina', estado: 'listo', inicio: '2026-11-28T10:00:00Z' }], instrucciones: [], informes: [], agentes: { a: 'A' }, puertas: ['P1', 'P2', 'P3', 'P4'] };
      sA.sA_pintar();
      const hA = raizA.h;
      check('agencia-ui.js · pintarAgencia: una fila por idea cortada en 8, «Ver 2 más» y el detalle (dolor) NO está hasta desplegar', (hA.match(/data-ag="tog" data-id="i\d+"/g) || []).length === 8 && /Ver 2 más/.test(hA) && !/DOLOR1</.test(hA));
      check('agencia-ui.js · pintarAgencia: barra de una línea, 4 KPIs, «En trabajo» avisa la que frena y el título se escapa', /<b>Agencia · 28\/11<\/b>/.test(hA) && (hA.match(/<button class="ag-kpi[ "]/g) || []).length === 4 && /1 frena en una puerta/.test(hA) && /Idea 1 &lt;x>/.test(hA) && !/Idea 1 <x>/.test(hA));
      check('agencia-ui.js · pintarAgencia: los 4 plegables de abajo y los demás <details> salen cerrados', ['hablar', 'criterios', 'consumo', 'informes'].every((k) => new RegExp('<details[^>]*data-pleg="' + k + '"[^>]*>').test(hA)) && !/<details[^>]*\bopen\b/.test(hA) && /id="ag-agente"/.test(hA) && /id="ag-sobre"/.test(hA) && /id="ag-texto"/.test(hA));
      sA.sA_AG.abiertas.add('i1'); sA.sA_AG.pleg.add('hablar'); sA.sA_AG.vista = 'curso'; sA.sA_pintar();
      check('agencia-ui.js · pintarAgencia: la vista «En trabajo» pinta «P4 ✋» y «Aprobar»; un plegable abierto por el usuario se recuerda', /P4 ✋/.test(sA.sA_AG.est && raizA.h) && /data-ag="aprobar"/.test(raizA.h) && /data-pleg="hablar" open/.test(raizA.h));
      sA.sA_AG.vista = 'hoy'; sA.sA_pintar();
      check('agencia-ui.js · pintarAgencia: la fila abierta despliega el dolor y el resto de los botones (mismos data-ag)', /DOLOR1</.test(raizA.h) && /data-ag="editar"/.test(raizA.h) && /data-ag="descartar"/.test(raizA.h) && /aria-expanded="true"/.test(raizA.h));
      /* vuelta 2 */
      check('agencia-ui.js · enlace de hallazgo: solo http(s); «javascript:» sale como texto escapado, sin href', !/href="javascript/i.test(sA.sA_enlace('javascript:alert(1)')) && /alert\(1\)/.test(sA.sA_enlace('javascript:alert(1)')) && !/<a /.test(sA.sA_enlace('javascript:alert(1)')) && /<a href="https:\/\/x\.test\/a"/.test(sA.sA_enlace('https://x.test/a')) && !/<a /.test(sA.sA_enlace('data:text/html,x')));
      const hAb = { tipo: 'competencia', relevancia: 'alta', titulo: 'Título Ñandú', detalle: 'DETALLEH', url: 'javascript:alert(1)' };
      const hOtro = { tipo: 'mercado', relevancia: 'baja', titulo: 'Otro', detalle: 'DETALLEO' };
      sA.sA_AG.est.hallazgos = [hOtro, hAb]; sA.sA_AG.abiertas.add(sA.sA_clave(hAb)); sA.sA_pintar();
      check('agencia-ui.js · pintarAgencia: el hallazgo abierto se identifica por tipo+título, no por posición, y el href peligroso no sale', /DETALLEH/.test(raizA.h) && !/DETALLEO/.test(raizA.h) && !/href="javascript/i.test(raizA.h));
      sA.sA_AG.est.hallazgos = [{ tipo: 'fuente', relevancia: 'baja', titulo: 'Nuevo', detalle: 'DN' }, hOtro, hAb]; sA.sA_pintar();
      check('agencia-ui.js · pintarAgencia: un hallazgo nuevo arriba no abre otro: sigue abierto el mismo', /DETALLEH/.test(raizA.h) && !/DETALLEO/.test(raizA.h) && !/>DN</.test(raizA.h));
      sA.sA_AG.est.hallazgos = [];
      /* El polling repinta: nada de lo que escribe el usuario se pierde */
      elsA['ag-texto'].value = 'lo que estoy escribiendo'; elsA['ag-sobre'].value = 'i3'; elsA['ag-agente'].value = 'b'; desdeA[0].value = 'P2'; listenersA.change({ target: desdeA[0] });
      docA.activeElement = { dataset: { ag: 'tog', id: 'i1' } };
      sA.sA_pintar();
      check('agencia-ui.js · repintar (polling de 4 s) conserva el texto, el agente, la idea elegida y el «desde» de cada idea', elsA['ag-texto'].value === 'lo que estoy escribiendo' && elsA['ag-sobre'].value === 'i3' && elsA['ag-agente'].value === 'b' && desdeA[0].value === 'P2');
      check('agencia-ui.js · repintar devuelve el foco al elemento que lo tenía', enfocado === '[data-ag="tog"][data-id="i1"]');
      docA.activeElement = { id: 'ag-texto', dataset: {} }; enfocado = null; sA.sA_pintar();
      check('agencia-ui.js · el foco en el textarea se restaura por id', enfocado === '#ag-texto');
      /* vuelta 3 */
      desdeA[0].value = 'P1'; sA.sA_AG.desdeElegido = {}; // el usuario NO tocó el select: tras repintar manda la sugerencia nueva (P3 en el DOM nuevo)
      sA.sA_pintar();
      check('agencia-ui.js · el «desde» que el usuario no tocó NO se congela: tras repintar queda la sugerencia nueva', desdeA[0].value === 'P3');
      listenersA.change({ target: Object.assign({}, desdeA[0], { value: 'P2' }) }); sA.sA_pintar();
      check('agencia-ui.js · el «desde» elegido por el usuario (evento change) sobrevive al repintado', desdeA[0].value === 'P2' && sA.sA_AG.desdeElegido.i20 === 'P2');
      sA.sA_AG.desdeElegido.i20 = 'P9'; desdeA[0].value = 'P3'; sA.sA_pintar();
      check('agencia-ui.js · si la opción elegida ya no existe, el select NO queda en blanco (conserva la sugerida)', desdeA[0].value === 'P3');
      sA.sA_AG.desdeElegido = {};
      elsA['ag-sobre'].value = 'zzz'; elsA['ag-agente'].value = 'zzz'; sA.sA_pintar();
      check('agencia-ui.js · ag-sobre y ag-agente solo se restauran si la opción sigue existiendo', elsA['ag-sobre'].value === '' && elsA['ag-agente'].value === 'a');
      elsA['ag-texto'].selectionStart = 3; elsA['ag-texto'].selectionEnd = 7; docA.activeElement = elsA['ag-texto']; selRest = null; sA.sA_pintar();
      check('agencia-ui.js · si el foco estaba en el textarea se restaura también la selección', selRest && selRest[0] === 3 && selRest[1] === 7);
      qsFalla = true; let corto = false; try { sA.sA_pintar(); } catch (_) { corto = true; } qsFalla = false; docA.activeElement = null;
      check('agencia-ui.js · un error al devolver el foco no corta el repintado (el polling sigue)', corto === false);
      sA.sA_AG.est.decisiones = [{ id: 'dz', tipo: 't', texto: 'T', recomendacion: 'R' }]; sA.sA_AG.abiertas.add('ddz');
      check('agencia-ui.js · el repintado escapa el selector del foco y lo protege con try; decidir usa escCss, no CSS.escape directo (fuente)', /escCss\('d' \+ sig\.id\)/.test(srcAg) && !/CSS\.escape\(id\)/.test(srcAg) && /try \{[^]*document\.querySelector\(aFoco\)/.test(srcAg));
      sA.sA_AG.est.decisiones = []; sA.sA_AG.abiertas.delete('ddz');
      docA.activeElement = null;
      sA.sA_AG.abiertas.add('i1'); sA.sA_pintar();
      check('agencia-ui.js · filas desplegables: aria-controls apunta al panel con id ag-desp-<id>', /aria-controls="ag-desp-i1"/.test(raizA.h) && /id="ag-desp-i1"/.test(raizA.h) && /aria-controls="ag-desp-i2"/.test(raizA.h) && !/id="ag-desp-i2"/.test(raizA.h));
      sA.sA_AG.abiertas.delete('i1');
      /* decisiones: una fila cada una */
      sA.sA_AG.est.decisiones = Array.from({ length: 23 }, (_, k) => ({ id: 'dc' + k, tipo: 'criterio', texto: 'Decisión ' + k, recomendacion: 'RECO' + k }));
      sA.sA_pintar();
      const filasDec = (raizA.h.match(/data-ag="tog" data-id="ddc\d+"/g) || []);
      check('agencia-ui.js · 23 decisiones: 5 filas, «Ver 18 más», sin recomendación ni botones Sí/No/Después hasta desplegar', filasDec.length === 5 && /Ver 18 más/.test(raizA.h) && !/RECO0/.test(raizA.h) && !/data-ag="decidir"/.test(raizA.h) && /<span class="ag-tit-dec">Decisión 0<\/span>/.test(raizA.h));
      /* El layout: las decisiones van en la columna principal (2fr) debajo de las ideas, no en la angosta; el texto sale entero */
      const iPrinc = raizA.h.indexOf('<div class="ag-princ">'), iLado = raizA.h.indexOf('<div class="ag-lado">'), iDec = raizA.h.indexOf('id="ag-decisiones"'), iIdeas = raizA.h.indexOf('data-id="i1"');
      check('agencia-ui.js · «Decisiones para vos» vive en la columna principal, debajo de Ideas, y fuera de .ag-lado', iPrinc !== -1 && iLado !== -1 && iIdeas > iPrinc && iIdeas < iDec && iDec < iLado);
      const reglaDec = (srcAg.match(/\.ag-tit-dec \{([^}]*)\}/) || [])[1] || '';
      check('agencia-ui.js · el texto de la decisión es multilínea: white-space:normal, sin nowrap ni ellipsis, y .ag-tit de ideas conserva el ellipsis', /white-space:normal/.test(reglaDec) && !/nowrap|ellipsis|overflow:hidden/.test(reglaDec) && /max-width:80ch/.test(reglaDec) && /\.ag-lin-dec \.ag-tog \{[^}]*overflow:visible/.test(srcAg) && /\.ag-lin-dec, \.ag-lin-dec \.ag-tog \{ align-items:flex-start/.test(srcAg) &&/\.ag-tit \{[^}]*text-overflow:ellipsis/.test(srcAg) && /<span class="ag-tit">Idea 1 /.test(raizA.h));
      sA.sA_AG.abiertas.add('ddc0'); sA.sA_pintar();
      check('agencia-ui.js · decisión desplegada: recomendación, aria-expanded y los tres data-ag="decidir" (si / no / despues)', /RECO0/.test(raizA.h) && !/RECO1</.test(raizA.h) && ['si', 'no', 'despues'].every((r) => raizA.h.indexOf('data-ag="decidir" data-id="dc0" data-r="' + r + '"') !== -1) && /aria-expanded="true" aria-controls="ag-desp-ddc0"/.test(raizA.h));
      /* Menores: la fila se cierra y el «desde» se descarta SOLO si la API respondió */
      const orig = { alert: sA.alert, CSS: sA.CSS, api: sA.api };
      const alertas = []; sA.alert = (m) => alertas.push(m); sA.CSS = { escape: (s) => String(s) };
      const clic = (ds) => { const btn = { dataset: ds }; btn.closest = () => btn; return listenersA.click({ target: btn }); };
      const estSin = (id) => Object.assign({}, sA.sA_AG.est, { decisiones: sA.sA_AG.est.decisiones.filter((d) => d.id !== id) });
      const apiOk = async (ruta) => (/decision/.test(ruta) ? estSin('dc0') : sA.sA_AG.est);
      sA.api = async (ruta) => { if (/decision/.test(ruta)) throw new Error('API caída'); return {}; };
      enfocado = null;
      await clic({ ag: 'decidir', id: 'dc0', r: 'si' });
      check('agencia-ui.js · decidir con la API caída: la fila sigue abierta, se avisa con alert y el foco vuelve al botón apretado', sA.sA_AG.abiertas.has('ddc0') && alertas.length === 1 && /API caída/.test(alertas[0]) && enfocado === '[data-ag="decidir"][data-id="dc0"][data-r="si"]' && sA.sA_AG.enVuelo.size === 0);
      sA.api = apiOk; enfocado = null;
      await clic({ ag: 'decidir', id: 'dc0', r: 'si' });
      check('agencia-ui.js · decidir con la API respondiendo: se borra la clave d<id> y el foco va al toggle de la decisión que quedó en ese lugar', !sA.sA_AG.abiertas.has('ddc0') && enfocado === '[data-ag="tog"][data-id="ddc1"]');
      /* decisión en vuelo: botones disabled, un segundo clic no llama otra vez a la API y se limpia al responder */
      sA.sA_AG.abiertas.add('ddc1'); sA.sA_pintar();
      let llamadas = 0, liberar = null; sA.api = () => { llamadas++; return new Promise((r) => { liberar = r; }); };
      enfocado = null;
      const p1 = clic({ ag: 'decidir', id: 'dc1', r: 'si' });
      const focoEnVuelo = enfocado; // el repintado «en vuelo» devuelve el foco al botón apretado (con disabled caía en body)
      sA.sA_pintar(); // el polling repinta con la llamada pendiente
      const deshab = (raizA.h.match(/data-ag="decidir" data-id="dc1" data-r="(si|no|despues)" aria-disabled="true"/g) || []).length;
      const p2 = clic({ ag: 'decidir', id: 'dc1', r: 'no' });
      check('agencia-ui.js · decisión en vuelo: Sí/No/Después salen aria-disabled (no disabled) tras un repintado y un segundo clic no vuelve a llamar a la API', deshab === 3 && !/data-ag="decidir"[^>]* disabled/.test(raizA.h) && /aria-busy="true"/.test(raizA.h) && llamadas === 1 && sA.sA_AG.enVuelo.has('dc1'));
      check('agencia-ui.js · en vuelo el foco sigue en el botón apretado tras el repintado', focoEnVuelo === '[data-ag="decidir"][data-id="dc1"][data-r="si"]');
      enfocado = null; liberar(estSin('dc1')); await p1; await p2;
      check('agencia-ui.js · al responder se limpia el «en vuelo» y el HTML repintado no deja botones aria-disabled', sA.sA_AG.enVuelo.size === 0 && llamadas === 1 && !/data-ag="decidir"[^>]*aria-disabled="true"/.test(raizA.h));
      /* falla con la fila cerrada durante la espera: reabre */
      sA.sA_AG.abiertas.add('ddc2'); sA.sA_pintar(); let rechaza = null; sA.api = () => new Promise((r, rj) => { rechaza = rj; });
      const p3 = clic({ ag: 'decidir', id: 'dc2', r: 'no' });
      sA.sA_AG.abiertas.delete('ddc2'); rechaza(new Error('cayó')); await p3;
      check('agencia-ui.js · si la API falla y el usuario cerró la fila durante la espera, la fila reabre con sus botones', sA.sA_AG.abiertas.has('ddc2') && /data-ag="decidir" data-id="dc2" data-r="no"/.test(raizA.h) && !/aria-disabled="true"/.test(raizA.h));
      /* un repintado que tira no deja el id colgado en «en vuelo» */
      const escOk = sA.esc; let tiro = false; sA.esc = (x) => { if (!tiro) { tiro = true; throw new Error('render roto'); } return escOk(x); };
      sA.api = async () => sA.sA_AG.est; await clic({ ag: 'decidir', id: 'dc2', r: 'si' }); sA.esc = escOk;
      check('agencia-ui.js · si pintarAgencia tira, el id se borra de «en vuelo» igual (try/finally)', tiro && sA.sA_AG.enVuelo.size === 0);
      sA.sA_AG.abiertas.delete('ddc2');
      /* sin decisión siguiente: el foco va al título «Decisiones para vos» (tabindex -1) */
      sA.sA_AG.est.decisiones = [{ id: 'dq', tipo: 't', texto: 'Q' }]; sA.sA_AG.abiertas.add('ddq'); sA.api = async () => Object.assign({}, sA.sA_AG.est, { decisiones: [] }); enfocado = null;
      await clic({ ag: 'decidir', id: 'dq', r: 'si' });
      check('agencia-ui.js · si no queda otra decisión, el foco va al título «Decisiones para vos» (tabindex="-1")', enfocado === '#ag-dec-tit' && /<h3 id="ag-dec-tit" tabindex="-1">/.test(raizA.h));
      sA.sA_AG.est.decisiones = [];
      sA.sA_AG.desdeElegido = { i20: 'P2' }; alertas.length = 0;
      const est0 = sA.sA_AG.est;
      sA.api = async (ruta) => { if (/puertas/.test(ruta)) throw new Error('puertas caídas'); if (/consumo/.test(ruta)) return {}; return est0; };
      await clic({ ag: 'puertas', id: 'i20' });
      check('agencia-ui.js · puertas con la API caída: el «desde» elegido se conserva, se avisa y el select repintado queda en P2', sA.sA_AG.desdeElegido.i20 === 'P2' && alertas.some((m) => /puertas caídas/.test(m)) && desdeA[0].value === 'P2');
      sA.api = async (ruta) => (/puertas|consumo/.test(ruta) ? {} : est0);
      await clic({ ag: 'puertas', id: 'i20' });
      check('agencia-ui.js · puertas con la API respondiendo: el «desde» elegido se descarta', sA.sA_AG.desdeElegido.i20 === undefined);
      sA.alert = orig.alert; sA.CSS = orig.CSS; sA.api = orig.api; sA.sA_AG.desdeElegido = {};
      sA.sA_AG.abiertas.delete('ddc0'); sA.sA_AG.est.decisiones = [];
      /* textos de las vistas Aprobadas y Banco */
      sA.sA_AG.est.aprobadas = [idea(30, { estado: 'aprobada' })]; sA.sA_AG.est.banco = [idea(31, { estado: 'banco' })];
      sA.sA_AG.vista = 'aprobadas'; sA.sA_pintar();
      const hApr = raizA.h; sA.sA_AG.vista = 'banco'; sA.sA_pintar();
      check('agencia-ui.js · vistas Aprobadas y Banco vuelven con su texto tenue (no se publica / no se pierde)', /la publicás vos/.test(hApr) && /Lo que descartás no se pierde/.test(raizA.h) && /data-ag="producir"/.test(hApr) && /data-ag="restaurar"/.test(raizA.h));
      sA.sA_AG.vista = 'hoy'; sA.sA_AG.est.aprobadas = []; sA.sA_AG.est.banco = [];
      sA.sA_pintar();
      /* La lectura que llega tarde no pisa (2026-11-28): api falso con promesas que el test resuelve a mano */
      {
        const o2 = { api: sA.api, alert: sA.alert, CSS: sA.CSS, confirm: sA.confirm, prompt: sA.prompt, setTimeout: sA.setTimeout, clearTimeout: sA.clearTimeout };
        const mk = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); p.res = res; p.rej = rej; return p; };
        let pend = {}, llam = [];
        sA.alert = () => {}; sA.CSS = { escape: (x) => String(x) }; sA.confirm = () => true; sA.prompt = () => '';
        sA.api = (ruta, cuerpo) => { llam.push({ ruta, cuerpo }); if (ruta === '/api/agencia/consumo') return Promise.resolve({ consumo: [] }); const d = mk(); (pend[ruta] = pend[ruta] || []).push(d); return d; };
        const dcs = (...ids) => ids.map((id) => ({ id, tipo: 't', texto: 'Texto ' + id, recomendacion: 'R' }));
        const baseE = (extra) => Object.assign({}, est0, { decisiones: [], trabajos: [], enCurso: [], aprobadas: [], resumen: 'R' }, extra || {});
        const reset = () => { pend = {}; llam = []; docA.activeElement = null; sA.sA_AG.enVuelo.clear(); sA.sA_AG.abiertas.clear(); };
        reset();
        /* a) decidir mientras una lectura está en camino */
        sA.sA_AG.est = baseE({ decisiones: dcs('dc1') }); sA.sA_AG.abiertas.add('ddc1'); sA.sA_pintar();
        const pL = sA.sA_cargar(); const pD = clic({ ag: 'decidir', id: 'dc1', r: 'si' });
        pend['/api/agencia/decision'][0].res(baseE()); await pD;
        pend['/api/agencia'][0].res(baseE({ decisiones: dcs('dc1') })); await pL;
        check('agencia-ui.js · una lectura que salió antes de decidir y vuelve después NO resucita la decisión respondida', sA.sA_AG.est.decisiones.length === 0 && !/data-id="ddc1"/.test(raizA.h) && /No hay decisiones pendientes/.test(raizA.h));
        /* b) otra mutación: aprobar */
        reset(); sA.sA_AG.est = baseE({ enCurso: [idea(20)] }); sA.sA_pintar();
        const pL2 = sA.sA_cargar(); const pAp = clic({ ag: 'aprobar', id: 'i20' });
        pend['/api/agencia/accion'][0].res(baseE({ aprobadas: [idea(20, { estado: 'aprobada' })] })); await pAp;
        pend['/api/agencia'][0].res(baseE({ enCurso: [idea(20)] })); await pL2;
        check('agencia-ui.js · lo mismo con aprobar: la lectura vieja no devuelve la idea a «en trabajo»', sA.sA_AG.est.enCurso.length === 0 && sA.sA_AG.est.aprobadas.length === 1);
        /* c) dos lecturas superpuestas: la vieja llega después */
        reset(); sA.sA_AG.est = baseE();
        const l1 = sA.sA_cargar(), l2 = sA.sA_cargar();
        pend['/api/agencia'][1].res(baseE({ resumen: 'NUEVA' })); await l2;
        pend['/api/agencia'][0].res(baseE({ resumen: 'VIEJA' })); await l1;
        check('agencia-ui.js · dos lecturas superpuestas: la más vieja que llega después no pisa a la más nueva', sA.sA_AG.est.resumen === 'NUEVA' && /NUEVA/.test(raizA.h));
        /* d) lectura descartada con trabajo corriendo: el polling sigue */
        reset(); sA.sA_AG.est = baseE({ enCurso: [idea(20)] });
        const plazos = []; sA.setTimeout = (f, ms) => { plazos.push(ms); return 1; }; sA.clearTimeout = () => {};
        const l3 = sA.sA_cargar(); const pAp2 = clic({ ag: 'aprobar', id: 'i20' });
        pend['/api/agencia/accion'][0].res(baseE({ trabajos: [{ id: 't1', tipo: 'rutina', estado: 'corriendo', inicio: '2026-11-28T10:00:00Z' }] })); await pAp2;
        plazos.length = 0; pend['/api/agencia'][0].res(baseE()); await l3;
        check('agencia-ui.js · una lectura descartada no corta el polling: con trabajo corriendo se reprograma a 4 s', plazos.length === 1 && plazos[0] === 4000 && sA.sA_AG.est.trabajos.length === 1);
        sA.setTimeout = o2.setTimeout; sA.clearTimeout = o2.clearTimeout;
        /* e) regresión: sin mutación en el medio se aplica */
        reset(); sA.sA_AG.est = baseE();
        sA.sA_AG.consumo = null; const l4 = sA.sA_cargar(); pend['/api/agencia'][0].res(baseE({ resumen: 'FRESCA' })); await l4;
        check('agencia-ui.js · una lectura sin mutación en el medio se aplica y repinta (y trae el consumo)', sA.sA_AG.est.resumen === 'FRESCA' && /FRESCA/.test(raizA.h) && Array.isArray(sA.sA_AG.consumo));
        check('agencia-ui.js · toda mutación pasa por mutar() (fuente): ningún api() con cuerpo fuera del helper', (srcAg.match(/\bapi\(\s*['"`][^'"`]*['"`]/g) || []).map((x) => x.replace(/^api\(\s*['"`]|['"`]$/g, '')).filter((r) => r !== '/api/agencia' && r !== '/api/agencia/consumo').length === 0 && /async function mutar\(ruta, cuerpo\)[^]*AG\.seq\+\+[^]*finally \{\s*AG\.seq\+\+/.test(srcAg));
        /* g) dos mutaciones simultáneas con las respuestas desordenadas */
        reset(); sA.sA_AG.est = baseE({ decisiones: dcs('dc1', 'dc2') }); sA.sA_AG.abiertas.add('ddc1'); sA.sA_AG.abiertas.add('ddc2'); sA.sA_pintar();
        const m1 = clic({ ag: 'decidir', id: 'dc1', r: 'si' }); const m2 = clic({ ag: 'decidir', id: 'dc2', r: 'si' });
        pend['/api/agencia/decision'][1].res(baseE()); await m2;
        pend['/api/agencia/decision'][0].res(baseE({ decisiones: dcs('dc2') })); await m1;
        check('agencia-ui.js · mutaciones simultáneas desordenadas: la respuesta vieja de dc1 (que trae dc2 pendiente) no resucita a dc2', sA.sA_AG.est.decisiones.length === 0 && !/data-id="ddc2"/.test(raizA.h) && /No hay decisiones pendientes/.test(raizA.h));
        check('agencia-ui.js · si una respuesta quedó vieja, al no quedar mutaciones vivas se lanza UNA sola lectura para quedar con el estado real', (pend['/api/agencia'] || []).length === 1 && sA.sA_AG.vivas === 0);
        pend['/api/agencia'][0].res(baseE({ resumen: 'REAL' })); await new Promise((r) => setImmediate(r));
        check('agencia-ui.js · esa lectura final se aplica (no hubo mutaciones después)', sA.sA_AG.est.resumen === 'REAL');
        /* g2) dc2 responde primero con dc1 todavía pendiente (el servidor no la había procesado) y después responde dc1, ya vieja */
        reset(); sA.sA_AG.est = baseE({ decisiones: dcs('dc1', 'dc2') }); sA.sA_AG.abiertas.add('ddc1'); sA.sA_AG.abiertas.add('ddc2'); sA.sA_pintar();
        const r1 = clic({ ag: 'decidir', id: 'dc1', r: 'si' }); const r2 = clic({ ag: 'decidir', id: 'dc2', r: 'no' });
        pend['/api/agencia/decision'][1].res(baseE({ decisiones: dcs('dc1') })); await r2;
        pend['/api/agencia/decision'][0].res(baseE({ decisiones: dcs('dc2') })); await r1;
        const nDec = llam.filter((x) => x.ruta === '/api/agencia/decision').length;
        const hayDc1 = /data-id="d?dc1"/.test(raizA.h) && /data-ag="decidir" data-id="dc1"/.test(raizA.h);
        clic({ ag: 'decidir', id: 'dc1', r: 'no' }); await new Promise((r) => setImmediate(r)); // sin await: con el bug la llamada queda colgada
        check('agencia-ui.js · respuesta vieja que aún trae la decisión: ANTES de la lectura final dc1 no se pinta (ni sus botones) y su KPI se descuenta', !hayDc1 && !/data-id="d?dc1"/.test(raizA.h) && /data-id="ddc2"/.test(raizA.h) === false && sA.sA_AG.respondidas.has('dc1') && /No hay decisiones pendientes/.test(raizA.h));
        check('agencia-ui.js · un clic en dc1 ya respondida (aunque el estado vigente la traiga) no vuelve a llamar a la API', llam.filter((x) => x.ruta === '/api/agencia/decision').length === nDec);
        pend['/api/agencia'][0].res(baseE()); await new Promise((r) => setImmediate(r));
        check('agencia-ui.js · tras la lectura final todo cuadra y AG.respondidas queda vacío', sA.sA_AG.est.decisiones.length === 0 && sA.sA_AG.respondidas.size === 0 && sA.sA_AG.vivas === 0);
        /* «Después» no oculta */
        reset(); sA.sA_AG.est = baseE({ decisiones: dcs('dc1') }); sA.sA_AG.abiertas.add('ddc1'); sA.sA_pintar();
        const rd = clic({ ag: 'decidir', id: 'dc1', r: 'despues' }); pend['/api/agencia/decision'][0].res(baseE({ decisiones: dcs('dc1') })); await rd;
        check('agencia-ui.js · responder «Después» NO oculta la decisión: sigue pendiente y AG.respondidas queda vacío', sA.sA_AG.respondidas.size === 0 && /data-ag="tog" data-id="ddc1"/.test(raizA.h));
        /* h) la rama de error de la lectura */
        reset(); sA.sA_AG.est = null;
        const lE = sA.sA_cargar(); pend['/api/agencia'][0].rej(new Error('boom')); await lE;
        check('agencia-ui.js · la primera carga que falla pinta el cartel «No pude leer la agencia» con el motivo', /No pude leer la agencia: boom/.test(raizA.h));
        reset(); sA.sA_AG.est = baseE({ enCurso: [idea(20)] }); sA.sA_pintar();
        const lD = sA.sA_cargar(); const pA3 = clic({ ag: 'aprobar', id: 'i20' });
        pend['/api/agencia/accion'][0].res(baseE()); await pA3;
        pend['/api/agencia'][0].rej(new Error('tarde')); await lD;
        check('agencia-ui.js · una lectura descartada que además falla NO pinta el cartel de error', !/No pude leer/.test(raizA.h) && !/tarde/.test(raizA.h));
        reset(); sA.sA_AG.est = baseE({ trabajos: [{ id: 't1', tipo: 'rutina', estado: 'corriendo', inicio: '2026-11-28T10:00:00Z' }] });
        const plz = []; sA.setTimeout = (f, ms) => { plz.push(ms); return 1; }; sA.clearTimeout = () => {};
        const lF = sA.sA_cargar(); pend['/api/agencia'][0].rej(new Error('cayó')); await lF;
        check('agencia-ui.js · una lectura que falla con trabajo corriendo sigue el polling cada 4 s (y avisa)', plz.length === 1 && plz[0] === 4000 && /No pude leer la agencia: cayó/.test(raizA.h));
        sA.setTimeout = o2.setTimeout; sA.clearTimeout = o2.clearTimeout;
        /* f) dos decisiones abiertas, dc1 en vuelo */
        reset(); sA.sA_AG.est = baseE({ decisiones: dcs('dc1', 'dc2') }); sA.sA_AG.abiertas.add('ddc1'); sA.sA_AG.abiertas.add('ddc2'); sA.sA_pintar();
        enfocado = null; const q1 = clic({ ag: 'decidir', id: 'dc1', r: 'si' });
        docA.activeElement = { dataset: { ag: 'decidir', id: 'dc1', r: 'si' } }; enfocado = null; sA.sA_pintar();
        const botones = (id) => raizA.h.match(new RegExp('<button[^>]*data-ag="decidir" data-id="' + id + '" data-r="(si|no|despues)"[^>]*>', 'g')) || [];
        check('agencia-ui.js · dos decisiones abiertas con dc1 en vuelo: dc1 con sus 3 botones aria-disabled y dc2 con sus 3 sin aria-disabled',
          botones('dc1').length === 3 && botones('dc1').every((x) => /aria-disabled="true"/.test(x)) && botones('dc2').length === 3 && botones('dc2').every((x) => !/aria-disabled/.test(x)));
        check('agencia-ui.js · el foco tras repintar con dc1 en vuelo queda en el botón apretado de dc1 y no salta a dc2', enfocado === '[data-ag="decidir"][data-id="dc1"][data-r="si"]');
        await clic({ ag: 'decidir', id: 'dc1', r: 'no' });
        const q2 = clic({ ag: 'decidir', id: 'dc2', r: 'no' });
        const dec = llam.filter((x) => x.ruta === '/api/agencia/decision');
        check('agencia-ui.js · un clic en dc1 (en vuelo) no llama a la API y uno en dc2 sí, con el id dc2', dec.length === 2 && dec[0].cuerpo.id === 'dc1' && dec[1].cuerpo.id === 'dc2' && dec[1].cuerpo.respuesta === 'no');
        pend['/api/agencia/decision'][0].res(baseE({ decisiones: dcs('dc2') })); await q1;
        check('agencia-ui.js · al resolver dc1, dc2 sigue abierta (AG.abiertas conserva ddc2) y en vuelo', sA.sA_AG.abiertas.has('ddc2') && !sA.sA_AG.abiertas.has('ddc1') && sA.sA_AG.enVuelo.has('dc2') && !sA.sA_AG.enVuelo.has('dc1'));
        pend['/api/agencia/decision'][1].res(baseE()); await q2; pend['/api/agencia'][0].res(baseE()); await new Promise((r) => setImmediate(r));
        reset(); sA.sA_AG.est = baseE(); sA.sA_pintar();
        sA.api = o2.api; sA.alert = o2.alert; sA.CSS = o2.CSS; sA.confirm = o2.confirm; sA.prompt = o2.prompt; sA.setTimeout = o2.setTimeout; sA.clearTimeout = o2.clearTimeout;
      }
      check('agencia-ui.js · el botón principal lleva aria-label y title (a 375 px queda solo el ícono): el paso que toca es «Controlar»', /<button class="pri" data-ag="control" data-id="i1" aria-label="Controlar" title="Controlar">🔍<span class="ag-txt">/.test(raizA.h) && /max-width: 700px\) \{.*\.ag-prin \.ag-txt \{ display:none; \}/.test(srcAg));
      check('agencia-ui.js · «Ver N más» manda el foco a la primera fila oculta; sin estilos muertos y con targets de 40 px y minmax(0,1fr)', /l\[AG_TOPE\]\.id/.test(srcAg) && !/\.ag-(idea|num|cont|hall)\b|\.ag-barra \{|\.ag-dec \{/.test(srcAg) && /\.ag-btns button[^{]*\{ min-height:40px/.test(srcAg) && /\.ag-grilla \{[^}]*minmax\(0,1fr\)/.test(srcAg));
      /* Agencia viva (2026-11-28): «Mi criterio», «Proponer» y el hilo por idea, en la misma vm */
      {
        const o3 = { api: sA.api, alert: sA.alert, CSS: sA.CSS, confirm: sA.confirm, prompt: sA.prompt };
        const llamU = [], alertasU = []; let respU = null;
        sA.alert = (m) => alertasU.push(m); sA.CSS = { escape: (x) => String(x) }; sA.confirm = () => true;
        sA.prompt = () => { throw new Error('el criterio no usa prompt()'); };
        sA.api = (ruta, cuerpo) => { llamU.push({ ruta, cuerpo }); if (ruta === '/api/agencia/consumo') return Promise.resolve({ consumo: [] }); return Promise.resolve(typeof respU === 'function' ? respU(ruta, cuerpo) : respU); };
        const clicU = (ds) => { const btn = { dataset: ds }; btn.closest = () => btn; return listenersA.click({ target: btn }); };
        const reglasU = [{ id: 'c-1', texto: 'Regla <uno>', activa: true }, { id: 'c-2', texto: 'Regla dos', activa: true }, { id: 'c-3', texto: 'Regla tres', activa: false }];
        const notaDir = { cuando: '2026-11-28T10:00:00Z', quien: 'dirección', para: 'mkt-cmo', texto: 'PEDIDO_DIR' };
        const notaAg = { cuando: '2026-11-28T10:01:00Z', quien: 'mkt-cmo', texto: 'RESP_AGENTE', cambios: { dolor: 'D' } };
        const propU = (extra) => Object.assign({ id: '2026-11-28-p1', rank: 0, origen: 'direccion', estado: 'nueva', dia: '2026-11-20', datos: { titulo: 'Mi propuesta', consigna: 'CONS <x>', postura: 'POSTURA_U', referencias: ['https://x.test/r', 'ruta/local.md'], dolor: '', dato: '', lectura: '', limite: '', ejercicio: { formato: '', variable: '', descripcion: '' } }, puertas: {}, notas: [] }, extra || {});
        const estU = (extra) => Object.assign({ dia: '2026-11-28', resumen: 'R', necesitaTuDecision: { ideas: 1, decisiones: 0, p11: 0 }, decisiones: [], ideasHoy: [propU()], enCurso: [], anteriores: [], banco: [], aprobadas: [], hallazgos: [], noPudeVer: [], trabajos: [], instrucciones: [], informes: [], consumo: [],
          agentes: { 'mkt-cmo': 'Director de Marketing', 'mkt-content-manager': 'Content Manager' }, puertas: ['P1', 'P2'], criterio: { reglas: reglasU }, historial: [{ cuando: '2026-11-28T09:00:00Z', de: 'dirección', texto: 'HIST_DIR' }, { cuando: '2026-11-28T08:00:00Z', de: 'mkt-cmo', texto: 'HIST_AGENTE' }] }, extra || {});
        const reponer = () => { llamU.length = 0; alertasU.length = 0; docA.activeElement = null; sA.sA_AG.abiertas.clear(); sA.sA_AG.enVuelo.clear(); sA.sA_AG.vista = 'hoy'; sA.sA_AG.proponiendo = false; sA.sA_AG.errProp = ''; sA.sA_AG.editandoRegla = null; sA.sA_AG.borrandoRegla = null; sA.sA_AG.pleg.add('criterios'); sA.sA_AG.pleg.add('historial'); };
        reponer(); sA.sA_AG.est = estU(); sA.sA_pintar();

        /* Mi criterio */
        const hC = raizA.h;
        const togs = hC.match(/<button[^>]*data-ag="crit-tog"[^>]*>/g) || [];
        check('agencia-ui.js · «Mi criterio» reemplaza al plegable viejo y cuenta «2 activas de 3»', /Mi criterio · 2 activas de 3/.test(hC) && !/Criterios y decisiones recientes/.test(hC) && /data-pleg="criterios"/.test(hC));
        check('agencia-ui.js · cada regla lleva su interruptor con aria-pressed (true, true, false) y el texto escapado', togs.length === 3 && /aria-pressed="true"/.test(togs[0]) && /aria-pressed="true"/.test(togs[1]) && /aria-pressed="false"/.test(togs[2]) && /Regla &lt;uno>/.test(hC) && !/Regla <uno>/.test(hC));
        check('agencia-ui.js · el historial va en su propio plegable y «Convertir en regla» solo en lo que dijo la dirección', /data-pleg="historial"/.test(hC) && (hC.match(/data-ag="crit-conv"/g) || []).length === 1 && hC.indexOf('HIST_DIR') < hC.indexOf('crit-conv') && hC.indexOf('crit-conv') < hC.indexOf('HIST_AGENTE'));
        respU = estU({ criterio: { reglas: [Object.assign({}, reglasU[0], { activa: false }), reglasU[1], reglasU[2]] } });
        await clicU({ ag: 'crit-tog', id: 'c-1' });
        check('agencia-ui.js · el interruptor de una regla activa manda /api/agencia/criterio con «desactivar» y el id', llamU[0].ruta === '/api/agencia/criterio' && llamU[0].cuerpo.accion === 'desactivar' && llamU[0].cuerpo.id === 'c-1' && /Mi criterio · 1 activas de 3/.test(raizA.h));
        llamU.length = 0; respU = estU();
        await clicU({ ag: 'crit-tog', id: 'c-3' });
        check('agencia-ui.js · el de una regla inactiva manda «activar»', llamU[0].ruta === '/api/agencia/criterio' && llamU[0].cuerpo.accion === 'activar' && llamU[0].cuerpo.id === 'c-3');
        /* agregar */
        elsA['ag-c-nueva'] = { id: 'ag-c-nueva', dataset: {}, value: '  Regla nueva  ' };
        llamU.length = 0; respU = estU();
        await clicU({ ag: 'crit-agregar' });
        check('agencia-ui.js · agregar una regla manda «agregar» con el texto del campo y deja el campo vacío', llamU[0].ruta === '/api/agencia/criterio' && llamU[0].cuerpo.accion === 'agregar' && llamU[0].cuerpo.texto === 'Regla nueva' && elsA['ag-c-nueva'].value === '');
        /* editar inline (sin prompt) */
        llamU.length = 0; respU = estU();
        await clicU({ ag: 'crit-ed', id: 'c-2' });
        check('agencia-ui.js · «Editar» abre un textarea en la fila (sin prompt()) con Guardar y Cancelar', /<textarea id="ag-c-ed-c-2"[^>]*>Regla dos<\/textarea>/.test(raizA.h) && /data-ag="crit-guardar" data-id="c-2"/.test(raizA.h) && /data-ag="crit-cancelar" data-id="c-2"/.test(raizA.h));
        elsA['ag-c-ed-c-2'] = { id: 'ag-c-ed-c-2', dataset: {}, value: 'Regla dos editada' };
        await clicU({ ag: 'crit-guardar', id: 'c-2' });
        check('agencia-ui.js · Guardar manda «editar» con el id y el texto, y cierra la edición', llamU[0].cuerpo.accion === 'editar' && llamU[0].cuerpo.id === 'c-2' && llamU[0].cuerpo.texto === 'Regla dos editada' && sA.sA_AG.editandoRegla === null && !/ag-c-ed-c-2/.test(raizA.h));
        delete elsA['ag-c-ed-c-2'];
        /* borrar en dos pasos */
        llamU.length = 0;
        await clicU({ ag: 'crit-borrar', id: 'c-3' });
        check('agencia-ui.js · «Borrar» pide confirmación inline y todavía NO llama a la API', llamU.length === 0 && /¿Borrar esta regla\?/.test(raizA.h) && /data-ag="crit-borrar-ok" data-id="c-3"/.test(raizA.h) && /data-ag="crit-borrar-no" data-id="c-3"/.test(raizA.h));
        await clicU({ ag: 'crit-borrar-no', id: 'c-3' });
        check('agencia-ui.js · «No» cancela el borrado sin llamar a la API', llamU.length === 0 && !/¿Borrar esta regla\?/.test(raizA.h));
        await clicU({ ag: 'crit-borrar', id: 'c-3' }); respU = estU();
        await clicU({ ag: 'crit-borrar-ok', id: 'c-3' });
        check('agencia-ui.js · «Sí, borrar» manda «borrar» con el id', llamU.length === 1 && llamU[0].cuerpo.accion === 'borrar' && llamU[0].cuerpo.id === 'c-3' && sA.sA_AG.borrandoRegla === null);
        llamU.length = 0; respU = estU(); sA.sA_AG.est = estU(); sA.sA_pintar();
        await clicU({ ag: 'crit-conv', k: '0' });
        check('agencia-ui.js · «Convertir en regla» agrega como regla el texto de esa entrada del historial', llamU.length === 1 && llamU[0].ruta === '/api/agencia/criterio' && llamU[0].cuerpo.accion === 'agregar' && llamU[0].cuerpo.texto === 'HIST_DIR');
        elsA['ag-texto'].value = 'Texto de la caja'; llamU.length = 0; respU = estU();
        await clicU({ ag: 'instruccion' });
        check('agencia-ui.js · «Dejar como regla vigente» agrega una REGLA (no una instrucción vieja)', llamU.length === 1 && llamU[0].ruta === '/api/agencia/criterio' && llamU[0].cuerpo.accion === 'agregar' && llamU[0].cuerpo.texto === 'Texto de la caja' && !llamU.some((x) => x.ruta === '/api/agencia/instruccion'));

        /* Proponer */
        reponer(); sA.sA_AG.est = estU({ ideasHoy: [] }); sA.sA_pintar();
        check('agencia-ui.js · la vista «Hoy» ofrece «Proponer una idea» y el formulario NO está hasta abrirlo', /data-ag="proponer-abrir"/.test(raizA.h) && !/id="ag-p-consigna"/.test(raizA.h));
        await clicU({ ag: 'proponer-abrir' });
        check('agencia-ui.js · abrir el formulario lo pinta con título, consigna, 3 formatos, postura y referencias, y manda el foco al primer campo', ['ag-p-titulo', 'ag-p-consigna', 'ag-p-formato', 'ag-p-postura', 'ag-p-refs'].every((k) => raizA.h.indexOf('id="' + k + '"') !== -1) && ['carrusel', 'reel', 'ambos'].every((k) => raizA.h.indexOf('<option value="' + k + '">') !== -1) && enfocado === '#ag-p-titulo');
        elsA['ag-p-consigna'] = { id: 'ag-p-consigna', dataset: {}, value: '   ' }; elsA['ag-p-titulo'] = { id: 'ag-p-titulo', dataset: {}, value: '' }; elsA['ag-p-formato'] = { id: 'ag-p-formato', dataset: {}, value: 'reel', options: [{ value: 'carrusel' }, { value: 'reel' }, { value: 'ambos' }] };
        elsA['ag-p-postura'] = { id: 'ag-p-postura', dataset: {}, value: '' }; elsA['ag-p-refs'] = { id: 'ag-p-refs', dataset: {}, value: '' };
        llamU.length = 0;
        await clicU({ ag: 'proponer-enviar' });
        check('agencia-ui.js · sin consigna no se llama a la API: se avisa en el formulario (role="alert") y el foco va a la consigna', llamU.length === 0 && /role="alert">Escribí la consigna/.test(raizA.h) && enfocado === '#ag-p-consigna');
        elsA['ag-p-consigna'].value = 'Mi consigna'; elsA['ag-p-titulo'].value = 'Mi título'; elsA['ag-p-postura'].value = 'Mi postura'; elsA['ag-p-refs'].value = 'https://a.test\n\nruta/b.md\n';
        respU = estU({ ideasHoy: [propU()] });
        await clicU({ ag: 'proponer-enviar' });
        check('agencia-ui.js · «Proponer» hace POST a /api/agencia/proponer con título, consigna, formato, postura y referencias', llamU.length === 1 && llamU[0].ruta === '/api/agencia/proponer' && llamU[0].cuerpo.consigna === 'Mi consigna' && llamU[0].cuerpo.titulo === 'Mi título' && llamU[0].cuerpo.formato === 'reel' && llamU[0].cuerpo.postura === 'Mi postura' && llamU[0].cuerpo.referencias === 'https://a.test\nruta/b.md');
        check('agencia-ui.js · al proponer se cierra el formulario, la idea aparece con la etiqueta «Tuya» y el foco vuelve al botón', !/id="ag-p-consigna"/.test(raizA.h) && /<span class="chip" title="Quién la propuso">Tuya<\/span>/.test(raizA.h) && /Mi propuesta/.test(raizA.h) && enfocado === '[data-ag="proponer-abrir"]');
        /* el servidor rechaza: el formulario queda abierto con el motivo */
        await clicU({ ag: 'proponer-abrir' }); elsA['ag-p-consigna'].value = 'Otra';
        respU = () => { throw new Error('Máximo 10 referencias, una por línea.'); }; llamU.length = 0;
        await clicU({ ag: 'proponer-enviar' });
        check('agencia-ui.js · si el servidor rechaza, el formulario sigue abierto con el motivo y lo escrito', /id="ag-p-consigna"/.test(raizA.h) && /Máximo 10 referencias/.test(raizA.h) && sA.sA_AG.proponiendo === true && elsA['ag-p-consigna'].value === 'Otra');
        await clicU({ ag: 'proponer-cerrar' });
        check('agencia-ui.js · «Cancelar» cierra el formulario y devuelve el foco al botón «Proponer»', !/id="ag-p-consigna"/.test(raizA.h) && enfocado === '[data-ag="proponer-abrir"]');
        /* Historias (2026-12-08): el select de formato la ofrece, el de tipo aparece solo con ella y la fila muestra tipo y palabra clave escapados */
        await clicU({ ag: 'proponer-abrir' });
        check('agencia-ui.js · historias: el formulario ofrece «Historias» y el select de tipo (nutrición / venta / conexión) sale oculto', /<option value="historias">Historias<\/option>/.test(raizA.h) && /id="ag-p-tipo-l" hidden/.test(raizA.h) && ['nutricion', 'venta', 'conexion'].every((k) => raizA.h.indexOf('<option value="' + k + '">') !== -1));
        elsA['ag-p-tipo-l'] = { id: 'ag-p-tipo-l', dataset: {}, hidden: true }; elsA['ag-p-tipo'] = { id: 'ag-p-tipo', dataset: {}, value: 'venta' };
        elsA['ag-p-formato'].value = 'historias'; listenersA.change({ target: elsA['ag-p-formato'] });
        const visibleConHistorias = elsA['ag-p-tipo-l'].hidden === false;
        elsA['ag-p-formato'].value = 'carrusel'; listenersA.change({ target: elsA['ag-p-formato'] });
        check('agencia-ui.js · historias: el select de tipo se muestra solo con formato «historias» (y se oculta con otro)', visibleConHistorias && elsA['ag-p-tipo-l'].hidden === true);
        elsA['ag-p-consigna'].value = 'Historias de venta'; elsA['ag-p-formato'].value = 'historias'; respU = estU({ ideasHoy: [propU()] }); llamU.length = 0;
        await clicU({ ag: 'proponer-enviar' });
        const cuHist = llamU[0] && llamU[0].cuerpo;
        await clicU({ ag: 'proponer-abrir' }); elsA['ag-p-consigna'].value = 'Reel'; elsA['ag-p-formato'].value = 'reel'; llamU.length = 0;
        await clicU({ ag: 'proponer-enviar' });
        check('agencia-ui.js · historias: «Proponer» manda tipoHistoria con formato historias y lo deja vacío con otro formato', cuHist && cuHist.formato === 'historias' && cuHist.tipoHistoria === 'venta' && llamU[0].cuerpo.formato === 'reel' && llamU[0].cuerpo.tipoHistoria === '');
        ['ag-p-consigna', 'ag-p-titulo', 'ag-p-formato', 'ag-p-postura', 'ag-p-refs', 'ag-c-nueva', 'ag-p-tipo', 'ag-p-tipo-l'].forEach((k) => { delete elsA[k]; });
        reponer(); sA.sA_AG.abiertas.add('h1');
        sA.sA_AG.est = estU({ ideasHoy: [idea(7, { id: 'h1', datos: { titulo: 'Hist', dolor: 'D', formato: 'historias', tipoHistoria: 'venta', palabraClave: 'KEY<X', ejercicio: {}, placas: [{ n: 1, rol: 'gancho', formatoVisual: 'captura', texto: 'T1' }] } })] }); sA.sA_pintar();
        check('agencia-ui.js · historias: la fila abierta y el detalle muestran el tipo y la palabra clave, escapados, y el formato visual de cada historia', /tipo venta/.test(raizA.h) && /palabra clave KEY&lt;X/.test(raizA.h) && /Palabra clave: KEY&lt;X/.test(raizA.h) && !/KEY<X/.test(raizA.h) && /<span class="chip">captura<\/span>/.test(raizA.h));
        sA.sA_AG.est = estU({ ideasHoy: [idea(8, { id: 'h2', datos: { titulo: 'Car', dolor: 'D', formato: 'carrusel', tipoHistoria: 'venta', palabraClave: 'NOSE', ejercicio: {} } })] }); sA.sA_AG.abiertas.add('h2'); sA.sA_pintar();
        check('agencia-ui.js · historias: una idea de otro formato no muestra tipo ni palabra clave', !/palabra clave/i.test(raizA.h) && !/Palabra clave/.test(raizA.h));
        ['ag-p-consigna', 'ag-p-titulo', 'ag-p-formato', 'ag-p-postura', 'ag-p-refs', 'ag-c-nueva'].forEach((k) => { delete elsA[k]; });
        /* Historias · vuelta 2: el repintado conserva el tipo y su visibilidad; «Producir video» solo con alguna historia de video; el diálogo de edición */
        const histVideo = (placas) => idea(9, { id: 'h3', faltaBorrador: [], datos: { titulo: 'HV', dolor: 'D', formato: 'historias', tipoHistoria: 'venta', palabraClave: 'KEY', ejercicio: {}, placas } });
        reponer(); sA.sA_AG.abiertas.add('h3'); sA.sA_AG.est = estU({ ideasHoy: [histVideo([{ n: 1, rol: 'gancho', formatoVisual: 'captura', texto: 'T' }])] }); sA.sA_pintar();
        const sinBoton = !/data-ag="producir-video"/.test(raizA.h);
        sA.sA_AG.est = estU({ ideasHoy: [histVideo([{ n: 1, rol: 'gancho', formatoVisual: 'video', texto: 'T' }])] }); sA.sA_pintar();
        check('agencia-ui.js · historias: «Producir video» se oculta si ninguna historia es de video y aparece si alguna lo es', sinBoton && /data-ag="producir-video" data-id="h3"/.test(raizA.h));
        /* el diálogo «Modificar» en el harness: un <dialog> falso y los campos ed-* */
        const dlgF = { innerHTML: '', showModal() { this.abierto = true; }, close() { this.abierto = false; }, abierto: false };
        docA.createElement = () => dlgF; docA.body = { appendChild() {} };
        const edEls = () => { ['titulo', 'dolor', 'dato', 'lectura', 'limite', 'ef', 'ev', 'ed', 'tipo', 'palabraClave'].forEach((k) => { elsA['ed-' + k] = { id: 'ed-' + k, dataset: {}, value: '' }; }); elsA['ed-tipo'].value = 'venta'; elsA['ed-palabraClave'].value = 'plan'; elsA['ed-ok'] = { id: 'ed-ok' }; elsA['ed-no'] = { id: 'ed-no' }; elsA['ed-err'] = { id: 'ed-err', hidden: true, textContent: '' }; };
        sA.sA_AG.est = estU({ ideasHoy: [histVideo([{ n: 1, rol: 'gancho', formatoVisual: 'captura', texto: 'T' }])] }); sA.sA_pintar();
        edEls(); await clicU({ ag: 'editar', id: 'h3' }); const htmlDlgH = dlgF.innerHTML; llamU.length = 0; respU = estU({ ideasHoy: [] });
        await elsA['ed-ok'].onclick();
        check('agencia-ui.js · historias: el diálogo «Modificar» no pinta el ejercicio, muestra tipo y palabra clave, y no manda «ejercicio» (solo palabraClave y tipoHistoria)', dlgF.abierto === false && !/id="ed-ef"|id="ed-ev"|id="ed-ed"/.test(htmlDlgH) && /id="ed-tipo"/.test(htmlDlgH) && /id="ed-palabraClave"/.test(htmlDlgH) && llamU.length === 1 && llamU[0].ruta === '/api/agencia/accion' && llamU[0].cuerpo.accion === 'editar' && !('ejercicio' in llamU[0].cuerpo.cambios) && llamU[0].cuerpo.cambios.palabraClave === 'PLAN' && llamU[0].cuerpo.cambios.tipoHistoria === 'venta');
        sA.sA_AG.est = estU({ ideasHoy: [idea(5, { id: 'c5' })] }); sA.sA_pintar();
        edEls(); await clicU({ ag: 'editar', id: 'c5' }); const htmlDlgC = dlgF.innerHTML; llamU.length = 0; respU = estU({ ideasHoy: [] });
        await elsA['ed-ok'].onclick();
        check('agencia-ui.js · en un carrusel el diálogo sigue con el ejercicio, lo manda y no trae tipo ni palabra clave', /id="ed-ef"/.test(htmlDlgC) && !/id="ed-tipo"/.test(htmlDlgC) && llamU.length === 1 && 'ejercicio' in llamU[0].cuerpo.cambios && !('palabraClave' in llamU[0].cuerpo.cambios));
        sA.sA_AG.est = estU({ ideasHoy: [histVideo([{ n: 1, rol: 'gancho', formatoVisual: 'captura', texto: 'T' }])] }); sA.sA_pintar();
        edEls(); elsA['ed-palabraClave'].value = 'dos palabras'; await clicU({ ag: 'editar', id: 'h3' }); llamU.length = 0;
        await elsA['ed-ok'].onclick();
        check('agencia-ui.js · historias: una palabra clave inválida se frena en el cliente, se dice en el diálogo (ed-err) y el diálogo sigue abierto sin llamar a la API', llamU.length === 0 && dlgF.abierto === true && elsA['ed-err'].hidden === false && /palabra clave/i.test(elsA['ed-err'].textContent));
        sA.sA_AG.est = estU({ ideasHoy: [histVideo([{ n: 1, rol: 'gancho', formatoVisual: 'captura', texto: 'T' }])] });
        ['titulo', 'dolor', 'dato', 'lectura', 'limite', 'ef', 'ev', 'ed', 'tipo', 'palabraClave', 'err'].forEach((k) => { delete elsA['ed-' + k]; }); delete elsA['ed-ok']; delete elsA['ed-no'];
        reponer(); sA.sA_AG.est = estU({ ideasHoy: [] }); sA.sA_pintar(); await clicU({ ag: 'proponer-abrir' });
        elsA['ag-p-consigna'] = { id: 'ag-p-consigna', dataset: {}, value: 'Cons' }; elsA['ag-p-titulo'] = { id: 'ag-p-titulo', dataset: {}, value: '' }; elsA['ag-p-postura'] = { id: 'ag-p-postura', dataset: {}, value: '' }; elsA['ag-p-refs'] = { id: 'ag-p-refs', dataset: {}, value: '' };
        elsA['ag-p-formato'] = { id: 'ag-p-formato', dataset: {}, value: 'historias' }; elsA['ag-p-tipo'] = { id: 'ag-p-tipo', dataset: {}, value: 'venta' }; elsA['ag-p-tipo-l'] = { id: 'ag-p-tipo-l', dataset: {}, hidden: false };
        /* el HTML nuevo (como con innerHTML real) vuelve a los valores por defecto: formato carrusel, tipo nutrición, tipo oculto */
        const descRaiz = Object.getOwnPropertyDescriptor(raizA, 'innerHTML');
        Object.defineProperty(raizA, 'innerHTML', { configurable: true, set(h) { descRaiz.set.call(this, h); elsA['ag-p-formato'].value = 'carrusel'; elsA['ag-p-tipo'].value = 'nutricion'; elsA['ag-p-tipo-l'].hidden = true; } });
        sA.sA_pintar();
        const tipoTrasRepintar = { v: elsA['ag-p-tipo'].value, oculto: elsA['ag-p-tipo-l'].hidden, f: elsA['ag-p-formato'].value };
        respU = estU({ ideasHoy: [propU()] }); llamU.length = 0; await clicU({ ag: 'proponer-enviar' });
        Object.defineProperty(raizA, 'innerHTML', descRaiz);
        check('agencia-ui.js · historias: repintar el formulario (polling, adjuntar, envío fallido) conserva el tipo elegido y lo deja visible; al enviar viaja «venta»', tipoTrasRepintar.f === 'historias' && tipoTrasRepintar.v === 'venta' && tipoTrasRepintar.oculto === false && llamU[0] && llamU[0].cuerpo.formato === 'historias' && llamU[0].cuerpo.tipoHistoria === 'venta');
        ['ag-p-consigna', 'ag-p-titulo', 'ag-p-formato', 'ag-p-postura', 'ag-p-refs', 'ag-p-tipo', 'ag-p-tipo-l'].forEach((k) => { delete elsA[k]; });

        /* ===== El ejercicio sugerido es opcional (2026-12-09): UI ===== */
        {
          const fs_ui = fsx.readFileSync('centro-mando/agencia-ui.js', 'utf8');
          const dEj = { titulo: 'SinEj', formato: 'carrusel', dolor: 'D', dato: 'D', lectura: 'L', limite: 'L', conEjercicio: false, ejercicio: { formato: 'juego completo', variable: 'VVV', descripcion: 'DESC_CONSERVADA' } };
          sA.sA_AG.est = estU({ ideasHoy: [idea(6, { id: 'c6', datos: dEj })] }); sA.sA_pintar();
          edEls(); elsA['ed-conej'] = { id: 'ed-conej', checked: false, dataset: {} }; await clicU({ ag: 'editar', id: 'c6' }); const htmlSinEj = dlgF.innerHTML; llamU.length = 0; respU = estU({ ideasHoy: [] });
          await elsA['ed-ok'].onclick();
          check('ejercicio opcional · UI: «Modificar» con conEjercicio:false pinta el checkbox desmarcado y los campos ocultos, y NO manda el ejercicio (manda conEjercicio:false)', /id="ed-conej"(?! checked)/.test(htmlSinEj) && /id="ed-ej-campos" hidden/.test(htmlSinEj) && llamU.length === 1 && llamU[0].cuerpo.cambios.conEjercicio === false && !('ejercicio' in llamU[0].cuerpo.cambios));
          sA.sA_AG.est = estU({ ideasHoy: [idea(5, { id: 'c5' })] }); sA.sA_pintar();
          edEls(); elsA['ed-conej'] = { id: 'ed-conej', checked: true, dataset: {} }; await clicU({ ag: 'editar', id: 'c5' }); const htmlConEj = dlgF.innerHTML; llamU.length = 0; respU = estU({ ideasHoy: [] });
          await elsA['ed-ok'].onclick();
          check('ejercicio opcional · UI: «Modificar» con el campo ausente (idea vieja) sale marcado y manda el ejercicio y conEjercicio:true', /id="ed-conej" checked/.test(htmlConEj) && !/id="ed-ej-campos" hidden/.test(htmlConEj) && llamU[0].cuerpo.cambios.conEjercicio === true && 'ejercicio' in llamU[0].cuerpo.cambios);
          sA.sA_AG.est = estU({ ideasHoy: [histVideo([{ n: 1, rol: 'gancho', formatoVisual: 'captura', texto: 'T' }])] }); sA.sA_pintar();
          edEls(); await clicU({ ag: 'editar', id: 'h3' }); const htmlHisEj = dlgF.innerHTML;
          check('ejercicio opcional · UI: en historias el diálogo no ofrece el checkbox', !/ed-conej/.test(htmlHisEj));
          delete elsA['ed-conej'];
          const dProp = Object.assign({}, propU().datos, { dolor: 'D', dato: 'D', lectura: 'L', limite: 'L' });
          sA.sA_AG.est = estU({ ideasHoy: [propU({ id: 'p-sin', datos: Object.assign({}, dProp, { conEjercicio: false }) }), propU({ id: 'p-con', datos: Object.assign({}, dProp) })] }); sA.sA_AG.abiertas.add('p-sin'); sA.sA_AG.abiertas.add('p-con'); sA.sA_pintar();
          const hEj = raizA.h;
          check('ejercicio opcional · UI: una propuesta completa sin ejercicio no pide «completar» (con el campo ausente sí), la fila dice «sin ejercicio» y el detalle no muestra el formato vacío', !/data-ag="completar" data-id="p-sin"/.test(hEj) && /data-ag="completar" data-id="p-con"/.test(hEj) && /sin ejercicio/.test(hEj));
          /* por comportamiento: el pedido que viaja al agente */
          const pedidoDe = async (id, datos) => { sA.sA_AG.est = estU({ ideasHoy: [propU({ id, datos })] }); sA.sA_AG.abiertas.add(id); sA.sA_pintar(); llamU.length = 0; respU = estU(); await clicU({ ag: 'completar', id }); return (llamU.find((x) => x.ruta === '/api/agencia/agente') || { cuerpo: {} }).cuerpo.texto || ''; };
          const pSinEj = await pedidoDe('p-ped-sin', Object.assign({}, propU().datos, { conEjercicio: false })), pConEj = await pedidoDe('p-ped-con', Object.assign({}, propU().datos));
          check('ejercicio opcional · UI: el pedido «completar» que viaja al agente no menciona el ejercicio cuando la idea no lo lleva (y sí cuando lo lleva o el campo falta)', /límite del dato, respetando/.test(pSinEj) && !/ejercicio/i.test(pSinEj) && /límite del dato y el ejercicio sugerido, respetando/.test(pConEj));
          const cssUi = fs_ui.slice(fs_ui.indexOf('#ag-prop label {'), fs_ui.indexOf('#ag-prop label {') + 700);
          check('ejercicio opcional · UI: la clase ag-check de los dos checkboxes tiene estilo (fila con flex, input sin width:100%, [hidden] respetado) y no desborda', (fs_ui.match(/class="ag-check"/g) || []).length === 2 && /label\.ag-check, #ag-dlg label\.ag-check \{ display:flex;[^}]*flex-wrap:wrap/.test(cssUi) && /label\.ag-check input[^{]*\{ width:auto/.test(cssUi) && /label\.ag-check\[hidden\] \{ display:none/.test(cssUi) && /overflow-wrap:anywhere/.test(cssUi));
          /* el checkbox de Proponer: presente, oculto en historias, sobrevive al repintado y viaja al enviar */
          reponer(); sA.sA_AG.est = estU({ ideasHoy: [] }); sA.sA_pintar(); await clicU({ ag: 'proponer-abrir' });
          const hProp = raizA.h;
          check('ejercicio opcional · UI: Proponer trae «Incluir ejercicio sugerido» marcado por defecto', /<input type="checkbox" id="ag-p-ej" checked> Incluir ejercicio sugerido/.test(hProp) && /id="ag-p-ej-l"/.test(hProp));
          elsA['ag-p-consigna'] = { id: 'ag-p-consigna', dataset: {}, value: 'Cons' }; elsA['ag-p-titulo'] = { id: 'ag-p-titulo', dataset: {}, value: '' }; elsA['ag-p-postura'] = { id: 'ag-p-postura', dataset: {}, value: '' }; elsA['ag-p-refs'] = { id: 'ag-p-refs', dataset: {}, value: '' };
          elsA['ag-p-formato'] = { id: 'ag-p-formato', dataset: {}, value: 'carrusel' }; elsA['ag-p-tipo'] = { id: 'ag-p-tipo', dataset: {}, value: 'venta' }; elsA['ag-p-tipo-l'] = { id: 'ag-p-tipo-l', dataset: {}, hidden: true };
          elsA['ag-p-ej'] = { id: 'ag-p-ej', dataset: {}, checked: false }; elsA['ag-p-ej-l'] = { id: 'ag-p-ej-l', dataset: {}, hidden: false };
          const descRaiz2 = Object.getOwnPropertyDescriptor(raizA, 'innerHTML');
          Object.defineProperty(raizA, 'innerHTML', { configurable: true, set(h) { descRaiz2.set.call(this, h); elsA['ag-p-ej'].checked = true; elsA['ag-p-ej-l'].hidden = false; elsA['ag-p-formato'].value = 'carrusel'; } });
          sA.sA_pintar();
          const trasRepintar = elsA['ag-p-ej'].checked;
          respU = estU({ ideasHoy: [propU()] }); llamU.length = 0; await clicU({ ag: 'proponer-enviar' });
          const enviado = llamU[0] && llamU[0].cuerpo;
          check('ejercicio opcional · UI: el checkbox desmarcado sobrevive al repintado (guardarForm/restaurarForm) y al enviar viaja conEjercicio:false', trasRepintar === false && enviado && enviado.conEjercicio === false);
          elsA['ag-p-ej'].checked = true; elsA['ag-p-formato'].value = 'historias'; elsA['ag-p-ej-l'].hidden = false;
          Object.defineProperty(raizA, 'innerHTML', { configurable: true, set(h) { descRaiz2.set.call(this, h); elsA['ag-p-ej-l'].hidden = false; elsA['ag-p-formato'].value = 'carrusel'; } });
          sA.sA_pintar();
          const ocultoHist = elsA['ag-p-ej-l'].hidden;
          respU = estU({ ideasHoy: [propU()] }); llamU.length = 0; elsA['ag-p-ej'].checked = false; await clicU({ ag: 'proponer-enviar' });
          Object.defineProperty(raizA, 'innerHTML', descRaiz2);
          check('ejercicio opcional · UI: con formato historias la opción sale oculta y al enviar viaja conEjercicio:true (en historias no hay ejercicio que decidir)', ocultoHist === true && llamU[0] && llamU[0].cuerpo.formato === 'historias' && llamU[0].cuerpo.conEjercicio === true);
          ['ag-p-consigna', 'ag-p-titulo', 'ag-p-formato', 'ag-p-postura', 'ag-p-refs', 'ag-p-tipo', 'ag-p-tipo-l', 'ag-p-ej', 'ag-p-ej-l'].forEach((k) => { delete elsA[k]; });
          ['titulo', 'dolor', 'dato', 'lectura', 'limite', 'ef', 'ev', 'ed', 'tipo', 'palabraClave', 'err'].forEach((k) => { delete elsA['ed-' + k]; }); delete elsA['ed-ok']; delete elsA['ed-no'];
        }
        /* La propuesta: su ficha y «Pedir que la completen» */
        reponer(); sA.sA_AG.abiertas.add('2026-11-28-p1'); sA.sA_AG.est = estU(); sA.sA_pintar();
        check('agencia-ui.js · la propuesta abierta muestra consigna, postura y referencias (escapadas; solo http(s) es enlace)', /CONS &lt;x>/.test(raizA.h) && /POSTURA_U/.test(raizA.h) && /<a href="https:\/\/x\.test\/r"/.test(raizA.h) && /ruta\/local\.md/.test(raizA.h) && !/<a href="ruta/.test(raizA.h));
        check('agencia-ui.js · con campos vacíos ofrece «Pedir que la completen»; una idea del corredor no', /data-ag="completar" data-id="2026-11-28-p1"/.test(raizA.h) && !/data-ag="completar"/.test((sA.sA_AG.est = estU({ ideasHoy: [idea(1)] }), sA.sA_pintar(), raizA.h)));
        sA.sA_AG.est = estU(); sA.sA_AG.abiertas.add('2026-11-28-p1'); sA.sA_pintar(); llamU.length = 0; respU = estU();
        await clicU({ ag: 'completar', id: '2026-11-28-p1' });
        const lc = llamU.find((x) => x.ruta === '/api/agencia/agente');
        check('agencia-ui.js · «Pedir que la completen» habla con el Content Manager sobre esa idea con el pedido fijo (dolor, dato, lectura, límite, ejercicio)', lc && lc.cuerpo.agente === 'mkt-content-manager' && lc.cuerpo.idea === '2026-11-28-p1' && /dolor/.test(lc.cuerpo.texto) && /dato/.test(lc.cuerpo.texto) && /lectura/.test(lc.cuerpo.texto) && /límite/.test(lc.cuerpo.texto) && /ejercicio/.test(lc.cuerpo.texto) && /criterio vigente/.test(lc.cuerpo.texto));

        /* El hilo */
        reponer(); sA.sA_AG.abiertas.add('2026-11-28-p1');
        sA.sA_AG.est = estU({ ideasHoy: [propU({ notas: [notaDir, notaAg] })] }); sA.sA_pintar();
        const hH = raizA.h;
        check('agencia-ui.js · el hilo pinta la dirección y el agente en orden, con quién y a quién, y el estilo de cada lado', hH.indexOf('PEDIDO_DIR') !== -1 && hH.indexOf('PEDIDO_DIR') < hH.indexOf('RESP_AGENTE') && /class="ag-nota ag-dir"><small>Vos → Director de Marketing/.test(hH) && /class="ag-nota"><small>Director de Marketing/.test(hH));
        check('agencia-ui.js · «Aplicar» sigue yendo por el índice de la nota del agente (data-k="1")', /data-ag="aplicar" data-id="2026-11-28-p1" data-k="1"/.test(hH) && !/data-ag="aplicar"[^>]*data-k="0"/.test(hH));
        sA.sA_AG.est = estU({ ideasHoy: [propU({ notas: [notaDir] })], trabajos: [{ id: 't1', tipo: 'agente', idea: '2026-11-28-p1', agente: 'mkt-cmo', estado: 'corriendo', inicio: '2026-11-28T10:00:00Z' }] }); sA.sA_pintar();
        check('agencia-ui.js · un pedido sin respuesta con el agente trabajando se ve «esperando a <agente>…»', /esperando a Director de Marketing…/.test(raizA.h));
        sA.sA_AG.est = estU({ ideasHoy: [propU({ notas: [notaDir] })] }); sA.sA_pintar();
        check('agencia-ui.js · sin trabajo vivo no se queda «esperando» para siempre: avisa que no hubo respuesta', !/esperando a/.test(raizA.h) && /Sin respuesta todavía/.test(raizA.h));
        elsA['ag-texto'].focus = () => {}; elsA['ag-texto'].scrollIntoView = () => {};
        elsA['ag-agente'].options = [{ value: 'a' }, { value: 'b' }, { value: 'mkt-cmo' }];
        await clicU({ ag: 'hablar', id: '2026-11-28-p1' });
        check('agencia-ui.js · seguir la conversación reusa el formulario «Enviar al agente» con la idea y el último agente ya elegidos', elsA['ag-sobre'].value === '2026-11-28-p1' && elsA['ag-agente'].value === 'mkt-cmo');

        /* Vuelta 2 de la revisión */
        const POST_CRIT = () => llamU.filter((x) => x.ruta === '/api/agencia/criterio');
        /* · doble clic en «Agregar la regla»: una sola regla, y el campo que se limpia es el de DESPUÉS del repintado */
        reponer(); sA.sA_AG.est = estU(); sA.sA_pintar();
        elsA['ag-c-nueva'] = { id: 'ag-c-nueva', dataset: {}, value: 'Regla doble' };
        let nodoC = null; respU = () => { nodoC = { id: 'ag-c-nueva', dataset: {}, value: 'Regla doble' }; elsA['ag-c-nueva'] = nodoC; return estU(); };
        const cd1 = clicU({ ag: 'crit-agregar' }), cd2 = clicU({ ag: 'crit-agregar' }); await cd1; await cd2;
        check('agencia-ui.js · doble clic en «Agregar la regla»: un solo POST (guarda AG.enVuelo) y se libera al volver', POST_CRIT().length === 1 && !sA.sA_AG.enVuelo.has('crit-agregar'));
        check('agencia-ui.js · «Agregar la regla» limpia el campo RELEÍDO después del await (no el nodo viejo que el repintado reemplazó)', nodoC && nodoC.value === '');
        /* · lo mismo en «Dejar como regla vigente» (📌) */
        const textoOrig = elsA['ag-texto'];
        elsA['ag-texto'] = Object.assign({}, textoOrig, { value: 'Texto doble' }); llamU.length = 0;
        let nodoT = null; respU = () => { nodoT = Object.assign({}, textoOrig, { value: 'Texto doble' }); elsA['ag-texto'] = nodoT; return estU(); };
        const id1 = clicU({ ag: 'instruccion' }), id2 = clicU({ ag: 'instruccion' }); await id1; await id2;
        check('agencia-ui.js · doble clic en 📌 «Dejar como regla vigente»: un solo POST y limpia el campo releído', POST_CRIT().length === 1 && nodoT && nodoT.value === '' && !sA.sA_AG.enVuelo.has('instruccion'));
        elsA['ag-texto'] = textoOrig; delete elsA['ag-c-nueva'];
        /* · el recorte a 600: se avisa en vez de cortar en silencio (y no se llama a la API) */
        reponer(); sA.sA_AG.est = estU({ historial: [{ cuando: '2026-11-28T09:00:00Z', de: 'dirección', texto: 'y'.repeat(700) }] }); sA.sA_pintar();
        elsA['ag-texto'].value = 'x'.repeat(601); llamU.length = 0; alertasU.length = 0; respU = estU();
        await clicU({ ag: 'instruccion' });
        check('agencia-ui.js · «Dejar como regla vigente» con más de 600 caracteres avisa y NO manda nada', llamU.length === 0 && alertasU.length === 1 && /601/.test(alertasU[0]) && /600/.test(alertasU[0]));
        await clicU({ ag: 'crit-conv', k: '0' });
        check('agencia-ui.js · «Convertir en regla» con una entrada de más de 600 caracteres avisa y NO manda nada', llamU.length === 0 && alertasU.length === 2 && /700/.test(alertasU[1]));
        elsA['ag-c-nueva'] = { id: 'ag-c-nueva', dataset: {}, value: 'z'.repeat(650) };
        await clicU({ ag: 'crit-agregar' });
        check('agencia-ui.js · «Agregar la regla» con más de 600 caracteres avisa y NO manda nada', llamU.length === 0 && alertasU.length === 3 && !sA.sA_AG.enVuelo.has('crit-agregar'));
        delete elsA['ag-c-nueva']; elsA['ag-texto'].value = '';
        /* · el aria-label de la regla: fijo, y el recorte a 60 es del TEXTO (no parte una entidad ya escapada) */
        reponer(); const larga = 'a'.repeat(58) + '<<xyz';
        sA.sA_AG.est = estU({ criterio: { reglas: [{ id: 'c-1', texto: larga, activa: true }, { id: 'c-2', texto: 'Otra', activa: false }] } }); sA.sA_pintar();
        check('agencia-ui.js · el aria-label de la regla es «Regla: …» con el texto recortado ANTES de escapar (sin «&l» a medias)', raizA.h.indexOf('aria-label="Regla: ' + 'a'.repeat(58) + '&lt;&lt;"') !== -1);
        check('agencia-ui.js · el aria-label NO cambia con el estado (lo dice aria-pressed): activa e inactiva llevan «Regla: …»', !/aria-label="Regla (activa|desactivada)/.test(raizA.h) && /aria-label="Regla: Otra"/.test(raizA.h) && /aria-pressed="false"/.test(raizA.h));
        /* · «hablar» con un agente que ya no está en el select: no lo deja en blanco */
        reponer(); sA.sA_AG.abiertas.add('2026-11-28-p1');
        sA.sA_AG.est = estU({ ideasHoy: [propU({ notas: [Object.assign({}, notaDir, { para: 'mkt-fantasma' })] })] }); sA.sA_pintar();
        elsA['ag-agente'].value = 'b';
        await clicU({ ag: 'hablar', id: '2026-11-28-p1' });
        check('agencia-ui.js · seguir la conversación con un agente que no está en la lista deja el select como estaba (no en blanco)', elsA['ag-agente'].value === 'b');
        /* · el hilo con dos pedidos: la espera sale de cada agente, y una nota de error la cierra */
        reponer(); sA.sA_AG.abiertas.add('2026-11-28-p1');
        const pedCm = { cuando: '2026-11-28T10:01:00Z', quien: 'dirección', para: 'mkt-content-manager', texto: 'PEDIDO_CM' };
        const errCm = { cuando: '2026-11-28T10:02:00Z', quien: 'mkt-content-manager', error: true, texto: 'No respondió: boom' };
        const jobCmo = { id: 't1', tipo: 'agente', idea: '2026-11-28-p1', agente: 'mkt-cmo', estado: 'corriendo', inicio: '2026-11-28T10:00:00Z' };
        sA.sA_AG.est = estU({ ideasHoy: [propU({ notas: [notaDir, pedCm, errCm] })], trabajos: [jobCmo] }); sA.sA_pintar();
        check('agencia-ui.js · con dos pedidos a agentes distintos se ve «esperando» solo al que sigue pendiente (el otro ya cerró con un error)', /esperando a Director de Marketing…/.test(raizA.h) && !/esperando a Content Manager/.test(raizA.h) && !/Sin respuesta todavía de Content Manager/.test(raizA.h));
        check('agencia-ui.js · la nota de error se muestra como error en el hilo, con su motivo y sin «Aplicar»', /class="ag-nota ag-error"><small>Content Manager/.test(raizA.h) && /No respondió: boom/.test(raizA.h) && !/data-ag="aplicar"/.test(raizA.h));
        sA.sA_AG.est = estU({ ideasHoy: [propU({ notas: [notaDir, pedCm] })], trabajos: [jobCmo] }); sA.sA_pintar();
        check('agencia-ui.js · el pedido sin respuesta de un agente SIN trabajo corriendo avisa «Sin respuesta todavía de <agente>» (el otro sigue «esperando»)', /Sin respuesta todavía de Content Manager/.test(raizA.h) && /esperando a Director de Marketing…/.test(raizA.h));
        /* · «Pedir que la completen» no se ofrece mientras haya trabajo o un pedido sin respuesta */
        const hayCompletar = (extra) => { sA.sA_AG.est = estU(extra); sA.sA_pintar(); return /data-ag="completar"/.test(raizA.h); };
        check('agencia-ui.js · «Pedir que la completen» se ofrece sin pedidos ni trabajos', hayCompletar({ ideasHoy: [propU()] }) === true);
        check('agencia-ui.js · «Pedir que la completen» NO se ofrece con un trabajo corriendo para esa idea', hayCompletar({ ideasHoy: [propU()], trabajos: [jobCmo] }) === false);
        check('agencia-ui.js · «Pedir que la completen» NO se ofrece con un pedido de la dirección sin respuesta', hayCompletar({ ideasHoy: [propU({ notas: [notaDir] })] }) === false);
        check('agencia-ui.js · «Pedir que la completen» vuelve cuando el agente contestó', hayCompletar({ ideasHoy: [propU({ notas: [notaDir, notaAg] })] }) === true);
        sA.sA_AG.enVuelo.add('c2026-11-28-p1');
        check('agencia-ui.js · «Pedir que la completen» NO se ofrece mientras su POST está en vuelo', hayCompletar({ ideasHoy: [propU()] }) === false);
        sA.sA_AG.enVuelo.clear();

        /* · pedido huérfano tras un reinicio: el trabajo ya no está en la lista y nadie contestó */
        const pedT = (t, para) => ({ cuando: '2026-11-28T10:00:00Z', quien: 'dirección', para: para || 'mkt-cmo', trabajo: t, texto: 'PEDIDO_' + t });
        const resT = (t, quien) => ({ cuando: '2026-11-28T10:05:00Z', quien: quien || 'mkt-cmo', trabajo: t, texto: 'RESP_' + t });
        const jobT = (id, agente) => ({ id, tipo: 'agente', idea: '2026-11-28-p1', agente: agente || 'mkt-cmo', estado: 'corriendo', inicio: '2026-11-28T10:00:00Z' });
        sA.sA_AG.abiertas.add('2026-11-28-p1');
        check('agencia-ui.js · pedido huérfano (su trabajo ya no existe): «Pedir que la completen» sigue ofrecido', hayCompletar({ ideasHoy: [propU({ notas: [pedT('agente-viejo')] })], trabajos: [] }) === true);
        check('agencia-ui.js · pedido huérfano: el hilo avisa «Se cortó (se reinició el servidor): volvé a pedirlo» y no dice «esperando» ni «Sin respuesta todavía»', /Se cortó \(se reinició el servidor\): volvé a pedirlo a Director de Marketing/.test(raizA.h) && !/esperando a|Sin respuesta todavía/.test(raizA.h));
        check('agencia-ui.js · pedido con su trabajo todavía corriendo: no es huérfano, se ve «esperando» y «completar» se bloquea', hayCompletar({ ideasHoy: [propU({ notas: [pedT('agente-vivo')] })], trabajos: [jobT('agente-vivo')] }) === false && /esperando a Director de Marketing/.test(raizA.h) && !/Se cortó/.test(raizA.h));
        check('agencia-ui.js · pedido huérfano pero con su respuesta: nada que avisar', (() => { hayCompletar({ ideasHoy: [propU({ notas: [pedT('agente-viejo'), resT('agente-viejo')] })] }); return !/Se cortó|esperando a|Sin respuesta/.test(raizA.h); })());
        check('agencia-ui.js · huérfano + POST de «completar» en vuelo: se bloquea igual (el doble clic no manda dos corridas)', (() => { sA.sA_AG.enVuelo.add('c2026-11-28-p1'); const r = hayCompletar({ ideasHoy: [propU({ notas: [pedT('agente-viejo')] })] }); sA.sA_AG.enVuelo.clear(); return r === false; })());
        check('agencia-ui.js · si se vuelve a pedir al mismo agente, el huérfano anterior ya no se avisa', (() => { hayCompletar({ ideasHoy: [propU({ notas: [pedT('agente-viejo'), pedT('agente-nuevo')] })], trabajos: [jobT('agente-nuevo')] }); return !/Se cortó/.test(raizA.h) && /esperando a Director de Marketing/.test(raizA.h); })());
        /* · cada espera se cierra con SU respuesta */
        hayCompletar({ ideasHoy: [propU({ notas: [pedT('t1'), pedT('t2'), resT('t1')] })], trabajos: [jobT('t2')] });
        check('agencia-ui.js · dos pedidos al mismo agente: la respuesta del primero NO cierra la espera del segundo', /esperando a Director de Marketing/.test(raizA.h) && (raizA.h.match(/esperando a/g) || []).length === 1);
        hayCompletar({ ideasHoy: [propU({ notas: [pedT('t1'), pedT('t2'), resT('t2')] })], trabajos: [jobT('t1')] });
        check('agencia-ui.js · dos pedidos al mismo agente: la respuesta del segundo tampoco cierra el primero', /esperando a Director de Marketing/.test(raizA.h));
        hayCompletar({ ideasHoy: [propU({ notas: [pedT('t1'), pedT('t2'), resT('t1'), resT('t2')] })] });
        check('agencia-ui.js · con las dos respuestas ya no queda ninguna espera', !/esperando a|Sin respuesta|Se cortó/.test(raizA.h));
        hayCompletar({ ideasHoy: [propU({ notas: [notaDir, { cuando: '2026-11-28T10:03:00Z', quien: 'mkt-cmo', texto: 'RESP_VIEJA' }] })] });
        check('agencia-ui.js · notas viejas sin id de trabajo: sigue valiendo el cierre por agente (respaldo)', !/esperando a|Sin respuesta/.test(raizA.h));

        /* · referencias como texto en el banco: la pestaña no se rompe */
        const errRefs = (() => { try { hayCompletar({ ideasHoy: [propU({ datos: { titulo: 'Mi propuesta', consigna: 'C', referencias: 'https://x.test/solo-texto', ejercicio: {} } })] }); return null; } catch (e) { return e.message; } })();
        check('agencia-ui.js · propuestaDe con las referencias como string: no lanza y se muestra como UNA referencia (enlace)', errRefs === null && /<a href="https:\/\/x\.test\/solo-texto"/.test(raizA.h));
        /* · lo que escribió la dirección se pinta escapado (el servidor ya no saca tags) */
        hayCompletar({ ideasHoy: [propU({ datos: { titulo: 'T <script>alert(2)</script>', consigna: '<script>alert(1)</script> y eFG%<TS% y USG%>20', referencias: ['<img src=x onerror=alert(3)>'], ejercicio: {} } })] });
        check('agencia-ui.js · una consigna con <script> y una referencia con <img> se pintan escapadas; «eFG%<TS% y USG%>20» se lee', !/<script>|<img /i.test(raizA.h) && /&lt;script>alert\(1\)/.test(raizA.h) && /eFG%&lt;TS% y USG%>20/.test(raizA.h) && /&lt;img src=x onerror/.test(raizA.h));

        /* · «Convertir en regla»: doble clic = una sola regla; si pasa de 600 se copia al campo con foco */
        reponer(); sA.sA_AG.est = estU({ historial: [{ cuando: '2026-11-28T09:00:00Z', de: 'dirección', texto: 'CORTA_PARA_REGLA' }, { cuando: '2026-11-28T09:01:00Z', de: 'dirección', texto: 'L'.repeat(700) }] }); sA.sA_pintar();
        respU = estU(); llamU.length = 0;
        const cv1 = clicU({ ag: 'crit-conv', k: '0' }), cv2 = clicU({ ag: 'crit-conv', k: '0' }); await cv1; await cv2;
        check('agencia-ui.js · doble clic en «Convertir en regla»: un solo POST y se libera la guarda', POST_CRIT().length === 1 && POST_CRIT()[0].cuerpo.texto === 'CORTA_PARA_REGLA' && !Array.from(sA.sA_AG.enVuelo).some((x) => /^crit-conv/.test(x)));
        sA.sA_AG.est = estU({ historial: [{ cuando: '2026-11-28T09:00:00Z', de: 'dirección', texto: 'CORTA_PARA_REGLA' }, { cuando: '2026-11-28T09:01:00Z', de: 'dirección', texto: 'L'.repeat(700) }] }); sA.sA_pintar();
        llamU.length = 0; alertasU.length = 0; enfocado = null; elsA['ag-c-nueva'] = { id: 'ag-c-nueva', dataset: {}, value: '' };
        await clicU({ ag: 'crit-conv', k: '1' });
        check('agencia-ui.js · «Convertir en regla» con más de 600: avisa, no manda nada, copia el texto a «Agregar una regla» y le da el foco', llamU.length === 0 && alertasU.length === 1 && elsA['ag-c-nueva'].value === 'L'.repeat(700) && enfocado === '#ag-c-nueva');
        delete elsA['ag-c-nueva']; reponer();

        /* Fuente: nada de fetch/eval y solo /api/agencia; las reglas no usan prompt() */
        const srcReglas = srcAg.slice(srcAg.indexOf('function filaRegla'), srcAg.indexOf('/* Cerrados por defecto'));
        check('agencia-ui.js · el criterio y el formulario: sin prompt(), sin fetch( ni eval, y solo rutas /api/agencia/*', srcReglas.length > 500 && !/prompt\(/.test(srcReglas) && (srcAg.match(/\bfetch\(/g) || []).length === 1 && !/\beval\(/.test(srcAg) && ['/api/agencia/criterio', '/api/agencia/proponer'].every((r) => srcAg.indexOf("'" + r + "'") !== -1) && (srcAg.match(/'\/api\/[^']*'/g) || []).every((x) => /^'\/api\/agencia/.test(x)));
        check('agencia-ui.js · el interruptor y los botones de la regla miden al menos 40 px y el formulario se apila (usable a 375 px)', /\.ag-regla button, #ag-prop button \{[^}]*min-height:40px[^}]*min-width:40px/.test(srcAg) && /#ag-prop textarea[^{]*\{ width:100%/.test(srcAg) && /\.ag-regla-t \{[^}]*overflow-wrap:anywhere/.test(srcAg));
        /* ===== Bucle A · borrador, supuestos, «sin cambios» y la tarea pesada por idea ===== */
        const cuerpoDe = (ruta) => llamU.filter((x) => x.ruta === ruta);
        const compl = { gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { formato: 'juego reducido', descripcion: 'desc', variable: 'v' }, placas: [{ n: 1, rol: 'gancho', titulo: 'T1', texto: 'TX1' }, { n: 2, rol: 'dolor', titulo: 'T2', texto: 'TX2' }, { n: 3, rol: 'cierre', titulo: 'T3', texto: 'TX3' }] };
        const ideaB = (extra) => propU(Object.assign({ datos: Object.assign({ titulo: 'Idea B', consigna: 'C', referencias: [] }, compl), faltaBorrador: [], sinCambios: false }, extra || {}));
        const pintaB = (iea, est, modo) => { reponer(); sA.sA_AG.vista = modo === 'curso' ? 'curso' : 'hoy'; sA.sA_AG.abiertas.add(iea.id); sA.sA_AG.est = estU(Object.assign(modo === 'curso' ? { enCurso: [iea], ideasHoy: [] } : { ideasHoy: [iea] }, est || {})); sA.sA_pintar(); return raizA.h; };
        const btnDe = (h, a) => (h.match(new RegExp('<button[^>]*data-ag="' + a + '"[^>]*>[^]*?</button>', 'g')) || []);
        /* sin borrador: se ofrece armarlo (con su costo) y NO «revisar puertas» */
        let hB = pintaB(ideaB({ faltaBorrador: ['gancho', 'dato', 'placas (mínimo 3 con texto)'], datos: { titulo: 'Idea B', consigna: 'C', referencias: [] } }), { costos: { borrador: { usd: 0.984, n: 5 } } });
        check('agencia-ui.js · sin borrador: «Armar borrador» con su costo (~0,98 USD) y NO se ofrece «Revisar puertas»', btnDe(hB, 'borrador').length >= 1 && /Armar borrador[^]*~0,98 USD/.test(btnDe(hB, 'borrador')[0]) && btnDe(hB, 'puertas').length === 0 && !/Elegir y pasar por las puertas/.test(hB));
        check('agencia-ui.js · sin borrador: dice QUÉ falta', /Falta el borrador: gancho, dato, placas \(mínimo 3 con texto\)/.test(hB));
        check('agencia-ui.js · sin historial de costos el botón dice «sin historial»', /sin historial/.test(pintaB(ideaB({ faltaBorrador: ['gancho'] }), { costos: {} })) && /~1,50 USD/.test(pintaB(ideaB({ faltaBorrador: ['gancho'] }), { costos: { borrador: { usd: 1.5, n: 2 } } })));
        /* con borrador: se ofrece revisar y rehacer */
        hB = pintaB(ideaB(), { costos: { puertas: { usd: 0.2, n: 3 }, borrador: { usd: 2, n: 1 } } });
        check('agencia-ui.js · con borrador completo: la «Revisión completa (10 puertas)» queda en «Más» (con costo) junto a «Rehacer borrador»; ya no «Armar borrador»', btnDe(hB, 'puertas').length === 1 && /Revisión completa \(10 puertas\)/.test(btnDe(hB, 'puertas')[0]) && /~0,20 USD/.test(btnDe(hB, 'puertas')[0]) && /Rehacer borrador/.test(hB) && !/📝 Armar borrador|Armar borrador<\/span>/.test(hB));
        /* supuestos, criterio de cancha y placas: visibles, separados y escapados */
        hB = pintaB(ideaB({ supuestos: [{ tipo: 'proxy', que: 'Se mide con <img src=x onerror=1>', valor: 'V <b>', porQue: 'POR_QUE', estado: 'a-validar', origen: 'borrador' }, { tipo: 'corte', que: 'Corte', valor: '15/11', estado: 'a-validar', origen: 'P3' }], datos: Object.assign({ titulo: 'Idea B', consigna: 'C', referencias: [], criterioCancha: 'CANCHA <script>x</script>' }, compl) }));
        check('agencia-ui.js · bloque «Supuestos / datos a validar» visible, con tipo, qué, valor, por qué y origen', /Supuestos \/ datos a validar · 2/.test(hB) && /class="ag-sup"/.test(hB) && /<span class="chip">proxy<\/span>/.test(hB) && /POR_QUE/.test(hB) && />V &lt;b>/.test(hB) && /a-validar · borrador/.test(hB) && /a-validar · P3/.test(hB));
        check('agencia-ui.js · lo que escribió el agente se escapa (ni <img> ni <script> sueltos)', !/<img |<script>/.test(hB) && /&lt;img src=x/.test(hB) && /CANCHA &lt;script>/.test(hB));
        check('agencia-ui.js · el criterio de cancha va en su propio bloque, aparte de los supuestos', /class="ag-cancha"/.test(hB) && /Criterio de cancha \(lectura del entrenador, no medido\)/.test(hB) && hB.indexOf('class="ag-cancha"') < hB.indexOf('class="ag-sup"') && !/class="ag-sup"[^]{0,40}ag-cancha/.test(hB));
        check('agencia-ui.js · el esquema de placas se lee (n · rol · título · texto)', /Esquema de placas · 3/.test(hB) && /<ol class="ag-placas"><li><span class="chip">gancho<\/span> <b[^>]*>T1<\/b> · TX1<\/li>/.test(hB));
        check('agencia-ui.js · sin supuestos no se pinta el bloque', !/class="ag-sup"/.test(pintaB(ideaB())));
        /* el botón arma el borrador por la API */
        reponer(); sA.sA_AG.est = estU({ ideasHoy: [ideaB({ faltaBorrador: ['gancho'] })] }); sA.sA_pintar(); respU = estU({ ideasHoy: [ideaB({ faltaBorrador: ['gancho'] })] });
        await clicU({ ag: 'borrador', id: '2026-11-28-p1' });
        check('agencia-ui.js · «Armar borrador» manda POST /api/agencia/borrador con la idea y libera la guarda', cuerpoDe('/api/agencia/borrador').length === 1 && cuerpoDe('/api/agencia/borrador')[0].cuerpo.idea === '2026-11-28-p1' && sA.sA_AG.enVuelo.size === 0);
        /* una tarea pesada por idea: apagados y sin POST */
        const corriendo = (tipo) => ({ id: tipo + '-1', tipo, estado: 'corriendo', idea: '2026-11-28-p1', inicio: '2026-11-28T10:00:00Z' });
        for (const tp of ['borrador', 'puertas', 'produccion']) {
          hB = pintaB(ideaB({ faltaBorrador: ['gancho'] }), { trabajos: [corriendo(tp)] });
          llamU.length = 0; respU = estU();
          await clicU({ ag: 'borrador', id: '2026-11-28-p1' }); await clicU({ ag: 'puertas', id: '2026-11-28-p1' }); await clicU({ ag: 'producir', id: '2026-11-28-p1' });
          check('agencia-ui.js · con un trabajo «' + tp + '» corriendo en la idea: «Armar borrador» sale apagado (aria-disabled) y borrador/puertas/producir no mandan nada', /aria-disabled="true"/.test(btnDe(hB, 'borrador')[0]) && cuerpoDe('/api/agencia/borrador').length + cuerpoDe('/api/agencia/puertas').length + cuerpoDe('/api/agencia/producir').length === 0);
        }
        hB = pintaB(ideaB(), { trabajos: [corriendo('borrador')] });
        check('agencia-ui.js · con un borrador corriendo, «Revisar puertas» también sale apagado; en otra idea no', /aria-disabled="true"/.test(btnDe(hB, 'puertas')[0]) && !/aria-disabled="true"/.test(btnDe(pintaB(ideaB(), { trabajos: [Object.assign(corriendo('borrador'), { idea: 'otra' })] }), 'puertas')[0]));
        /* sin cambios: botón apagado + «Revisar igual» en dos pasos con forzar */
        hB = pintaB(ideaB({ sinCambios: true, puertas: { P1: { estado: 'ok' } } }), { puertas: ['P1', 'P2'] }, 'curso');
        check('agencia-ui.js · sin cambios: «Volver a pasar por las puertas» sale apagado con «sin cambios desde la última revisión» y NO manda data-ag="puertas"', btnDe(hB, 'puertas').length === 0 && /data-ag="puertas-off"[^>]*aria-disabled="true"/.test(hB) && /sin cambios desde la última revisión/.test(hB) && /data-ag="igual"/.test(hB) && !/data-ag="igual-ok"/.test(hB));
        llamU.length = 0; respU = estU();
        await clicU({ ag: 'puertas-off', id: '2026-11-28-p1' });
        check('agencia-ui.js · clic en el botón apagado de «sin cambios»: no pasa nada (ningún POST)', llamU.filter((x) => /puertas/.test(x.ruta)).length === 0);
        await clicU({ ag: 'igual', id: '2026-11-28-p1' });
        check('agencia-ui.js · «Revisar igual», primer paso: pide confirmación y NO manda nada todavía', /data-ag="igual-ok"/.test(raizA.h) && /¿Revisar igual\? Gasta otra corrida/.test(raizA.h) && /data-ag="igual-no"/.test(raizA.h) && cuerpoDe('/api/agencia/puertas').length === 0 && sA.sA_AG.confirmaIgual === '2026-11-28-p1');
        await clicU({ ag: 'igual-no', id: '2026-11-28-p1' });
        check('agencia-ui.js · «No» cancela la confirmación y vuelve «Revisar igual»', /data-ag="igual"/.test(raizA.h) && !/data-ag="igual-ok"/.test(raizA.h) && sA.sA_AG.confirmaIgual === null);
        await clicU({ ag: 'igual', id: '2026-11-28-p1' }); respU = estU({ enCurso: [ideaB({ sinCambios: true, puertas: { P1: { estado: 'ok' } } })], ideasHoy: [] });
        await clicU({ ag: 'igual-ok', id: '2026-11-28-p1' });
        const pp = cuerpoDe('/api/agencia/puertas');
        check('agencia-ui.js · «Revisar igual», segundo paso: POST /api/agencia/puertas con forzar:true, y la confirmación se limpia', pp.length === 1 && pp[0].cuerpo.forzar === true && pp[0].cuerpo.id === '2026-11-28-p1' && sA.sA_AG.confirmaIgual === null && sA.sA_AG.enVuelo.size === 0);
        llamU.length = 0; hB = pintaB(ideaB({ puertas: { P1: { estado: 'ok' } } }), { puertas: ['P1', 'P2'] }, 'curso'); respU = estU();
        await clicU({ ag: 'puertas', id: '2026-11-28-p1' });
        check('agencia-ui.js · una revisión normal NO manda forzar', cuerpoDe('/api/agencia/puertas').length === 1 && !('forzar' in cuerpoDe('/api/agencia/puertas')[0].cuerpo));
        /* el chip «supuestos» */
        hB = pintaB(ideaB({ puertas: { P1: { estado: 'ok', veredicto: 'V1' }, P2: { estado: 'supuestos', veredicto: 'V2', observacion: 'OBS_P2 <x>' } } }), { puertas: ['P1', 'P2', 'P3'] }, 'curso');
        check('agencia-ui.js · chip de puerta «supuestos»: se pinta como PASADA (✓ con «1 nota», sin ⚠) con su observación, y la fila corta dice «2/3 ✓»', /<span class="ag-pt sup" title="V2 · Observación: OBS_P2 &lt;x>">✓ P2 · 1 nota<\/span>/.test(hB) && /2\/3 ✓/.test(hB) && !/⚠/.test(hB) && /P2 pasa con supuestos: OBS_P2 &lt;x>/.test(hB) && !/ag-pt frena/.test(hB));
        check('agencia-ui.js · las notas de las puertas van dentro de un <details> cerrado («1 nota de las puertas»)', /<details class="ag-pleg" data-pleg="notas-2026-11-28-p1"><summary>1 nota de las puertas<\/summary>/.test(hB));
        check('agencia-ui.js · el «desde» sugerido avanza sobre una puerta en «supuestos» (P3)', /<option selected>P3<\/option>/.test(hB));
        check('agencia-ui.js · fuente: el estilo .ag-pt.sup existe y los tipos pesados coinciden con los del servidor', /\.ag-pt\.sup \{/.test(srcAg) && /TIPOS_PESADOS = \['borrador', 'puertas', 'control', 'produccion', 'video'\]/.test(srcAg) && /TIPOS_PESADOS = \['borrador', 'puertas', 'control', 'produccion', 'video'\]/.test(fs.readFileSync('centro-mando/agencia.js', 'utf8')));
        reponer();
        sA.api = o3.api; sA.alert = o3.alert; sA.CSS = o3.CSS; sA.confirm = o3.confirm; sA.prompt = o3.prompt; reponer(); sA.sA_AG.pleg.clear();
      }
    }
    const html = fs.readFileSync('centro-mando/index.html', 'utf8');
    check('el index tiene la pestaña, su sección, el script y la carga', /data-tab="mesa"/.test(html) && /<section id="tab-mesa" role="tabpanel" hidden>/.test(html) && /\/mesa-ui\.js/.test(html) && /TAB === 'mesa'\) cargarMesa/.test(html));
    fs.rmSync(base, { recursive: true, force: true });
  }

  /* ===== Agencia viva · Proponer, el hilo por idea y «Mi criterio» (2026-11-28) =====
     El backend de agencia.js lee BASE de AGENCIA_DATOS AL CARGAR: carpeta temporal y require fresco, y se restaura el entorno.
     Sin `claude` real (el corredor se reemplaza), sin KV y sin red. */
  titulo('Agencia · Mi criterio, Proponer y el hilo por idea');
  {
    const osA = require('os');
    const envPrevio = process.env.AGENCIA_DATOS;
    const dirA = fsx.mkdtempSync(pth.join(osA.tmpdir(), 'ag-'));
    const rutaMod = require.resolve('./centro-mando/agencia.js');
    const cargarAg = () => { delete require.cache[rutaMod]; return require('./centro-mando/agencia.js'); };
    const leerBanco = () => JSON.parse(fsx.readFileSync(pth.join(dirA, 'agencia', 'banco.json'), 'utf8'));
    const mdVigente = () => { try { return fsx.readFileSync(pth.join(dirA, 'agencia', 'criterio-vigente.md'), 'utf8'); } catch (_) { return null; } };
    const lanza = (f) => { try { f(); return null; } catch (e) { return e.message; } };
    /* Un borrador completo escrito directo en el banco (sin pasar por el agente): lo mínimo para que las puertas lo acepten. */
    const BORRADOR_OK = { titulo: 'T', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { formato: 'juego reducido', variable: 'v', descripcion: 'desc' }, placas: [{ n: 1, rol: 'gancho', titulo: 'a', texto: 'x' }, { n: 2, rol: 'dolor', titulo: 'b', texto: 'y' }, { n: 3, rol: 'cierre', titulo: 'c', texto: 'z' }] };
    const editarBanco = (id, f) => { const bb = leerBanco(); f(bb.ideas.find((x) => x.id === id), bb); fsx.writeFileSync(pth.join(dirA, 'agencia', 'banco.json'), JSON.stringify(bb)); };
    const conBorrador = (id) => editarBanco(id, (i) => { i.datos = Object.assign({}, i.datos, JSON.parse(JSON.stringify(BORRADOR_OK))); });
    const espera = () => new Promise((r) => setImmediate(r));
    process.env.AGENCIA_DATOS = dirA;
    /* Hermético: la regla de estilo del repo (contenido/memoria/ESTILO_PIEZA.md, local) no entra a los prompts de los tests; cada test que la necesita la apunta a la suya. */
    const estiloPrevio = process.env.AGENCIA_ESTILO;
    process.env.AGENCIA_ESTILO = pth.join(dirA, 'sin-estilo.md');
    const HERMETICAS = ['AGENCIA_MEMORIA', 'AGENCIA_BRIEF', 'AGENCIA_CEREBRO', 'AGENCIA_HERRAMIENTAS', 'AGENCIA_INGESTA', 'AGENCIA_MOTOR'];
    const hermPrevio = HERMETICAS.map((k) => process.env[k]);
    HERMETICAS.forEach((k) => { process.env[k] = pth.join(dirA, 'no-hay-' + k); });
    try {
      let AGB = cargarAg();
      const llamadas = [];
      /* El corredor de prueba contesta como un agente; el real (`corredor.real`) no se usa nunca. */
      const respuestaAgente = JSON.stringify({ respuesta: 'RESP_AGENTE', cambios: { dolor: 'DOLOR_NUEVO' }, necesitaDecision: '' });
      /* El corredor REAL se reemplaza por uno que lanza: si algún camino llegara a «claude -p» sin pasar por corredor.fn, la suite cae en vez de gastar tokens. */
      const fnOriginal = AGB.corredor.fn;
      const realQueLanza = () => { throw new Error('CLAUDE_REAL: un test llegó al corredor real'); };
      const instalar = () => { llamadas.length = 0; AGB.corredor.real = realQueLanza; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, respuestaAgente)); }; };
      instalar();
      check('agencia · el corredor de prueba reemplaza al real (ningún test levanta «claude -p»)', AGB.corredor.fn !== AGB.corredor.real && typeof AGB.corredor.real === 'function');

      /* 1 · la siembra, una sola vez */
      const e0 = AGB.estado();
      check('siembra: un banco sin «criterio» arranca con las reglas iniciales, todas activas, ids c-1..c-7', e0.criterio.reglas.length === AGB.CRITERIO_INICIAL.length && e0.criterio.reglas.length >= 5 && e0.criterio.reglas.length <= 7 && e0.criterio.reglas.every((r, k) => r.activa === true && r.id === 'c-' + (k + 1) && r.texto && r.creada));
      check('siembra: las reglas resumen la mirada integral y la regla de oro, y no nombran clientes', /Mirada integral/.test(e0.criterio.reglas[0].texto) && /dato → interpretación integral → táctica en cancha/.test(e0.criterio.reglas[1].texto) && !/reconquista|jujuy|deportivo|atenas|platense/i.test(JSON.stringify(e0.criterio.reglas)));
      check('siembra: queda en el banco con el flag «sembrado» y escribe criterio-vigente.md con el bloque', leerBanco().criterio.sembrado === true && leerBanco().criterio.reglas.length === e0.criterio.reglas.length && /^CRITERIO VIGENTE DE LA DIRECCIÓN/.test(mdVigente() || ''));
      const todasLasIds = e0.criterio.reglas.map((r) => r.id);
      for (const id of todasLasIds) AGB.criterio({ accion: 'borrar', id });
      check('siembra: borrar todas las reglas las deja en cero', AGB.estado().criterio.reglas.length === 0 && leerBanco().criterio.reglas.length === 0);
      AGB = cargarAg(); instalar();
      check('siembra: tras releer con un require fresco NO se vuelven a sembrar (flag «sembrado»)', AGB.estado().criterio.reglas.length === 0 && leerBanco().criterio.sembrado === true);
      check('siembra: sin reglas activas el archivo del corredor queda sin bloque', (mdVigente() || '').trim() === '');

      /* 2 · el criterio: agregar / editar / desactivar / activar / borrar */
      const largo = 'x'.repeat(700);
      const eA = AGB.criterio({ accion: 'agregar', texto: '  Regla uno  ' });
      const r1 = eA.criterio.reglas[0];
      check('criterio: agregar crea la regla activa con id correlativo, recortada y con fechas', eA.criterio.reglas.length === 1 && r1.id === 'c-8' && r1.texto === 'Regla uno' && r1.activa === true && r1.creada && r1.editada);
      check('criterio: el texto se recorta a 600 caracteres', AGB.criterio({ accion: 'agregar', texto: largo }).criterio.reglas[1].texto.length === 600);
      check('criterio: editar cambia el texto y la fecha de edición', AGB.criterio({ accion: 'editar', id: 'c-8', texto: 'Regla uno editada' }).criterio.reglas[0].texto === 'Regla uno editada');
      check('criterio: desactivar y activar cambian solo el interruptor', AGB.criterio({ accion: 'desactivar', id: 'c-8' }).criterio.reglas[0].activa === false && AGB.criterio({ accion: 'activar', id: 'c-8' }).criterio.reglas[0].activa === true);
      check('criterio: borrar saca la regla y el id no se reutiliza al agregar otra', AGB.criterio({ accion: 'borrar', id: 'c-9' }).criterio.reglas.length === 1 && AGB.criterio({ accion: 'agregar', texto: 'Otra' }).criterio.reglas[1].id === 'c-10');
      check('criterio: texto vacío en agregar o editar es un error', /Escribí la regla/.test(lanza(() => AGB.criterio({ accion: 'agregar', texto: '   ' }))) && /Escribí la regla/.test(lanza(() => AGB.criterio({ accion: 'editar', id: 'c-8', texto: '' }))));
      check('criterio: un id inexistente es un error en editar, activar, desactivar y borrar', ['editar', 'activar', 'desactivar', 'borrar'].every((a) => /No existe esa regla/.test(lanza(() => AGB.criterio({ accion: a, id: 'c-999', texto: 'x' })))));
      check('criterio: una acción desconocida es un error y no cambia nada', /desconocida/.test(lanza(() => AGB.criterio({ accion: 'volar', id: 'c-8' }))) && AGB.estado().criterio.reglas.length === 2);

      /* 3 · textoCriterio y los TRES prompts */
      AGB.criterio({ accion: 'agregar', texto: 'AAA_ACTIVA regla viva' });
      AGB.criterio({ accion: 'agregar', texto: 'ZZZ_APAGADA regla muerta' });
      const idApagada = AGB.estado().criterio.reglas.find((r) => /ZZZ_APAGADA/.test(r.texto)).id;
      AGB.criterio({ accion: 'desactivar', id: idApagada });
      const bC = AGB.banco();
      const txt = AGB.textoCriterio(bC);
      check('textoCriterio: encabezado «manda sobre cualquier otra pauta», reglas ACTIVAS numeradas y ninguna desactivada', /^CRITERIO VIGENTE DE LA DIRECCIÓN \(manda sobre cualquier otra pauta si choca\):\n1\. /.test(txt) && /AAA_ACTIVA/.test(txt) && !/ZZZ_APAGADA/.test(txt) && /\n3\. AAA_ACTIVA/.test(txt));
      check('textoCriterio: sin reglas activas devuelve vacío', AGB.textoCriterio({ criterio: { reglas: [{ texto: 'x', activa: false }] } }) === '' && AGB.textoCriterio({}) === '');
      const eP = AGB.proponer({ titulo: 'Idea propia', consigna: 'CONSIGNA_PROPIA sobre el ritmo', formato: 'ambos', postura: 'POSTURA_PROPIA', referencias: 'https://ejemplo.test/a\nC:/ruta/local.md' });
      const idP = eP.ideasHoy[0].id;
      const iP = AGB.banco().ideas.find((x) => x.id === idP);
      const pPro = AGB.promptProducir(bC, iP), pPue = AGB.promptPuertas(bC, iP, idP, { desde: 'P1', obligatorios: ['contenido/memoria/MEMORIA_CONTENIDO.md'], aCorrer: AGB.ORDEN_PUERTAS, yaAprobadas: [], previas: {}, ficha: 'ficha.md' }), pCha = AGB.promptChat(bC, 'mkt-cmo', iP, 'Pedido de prueba');
      const conBloque = (p) => /CRITERIO VIGENTE DE LA DIRECCIÓN/.test(p) && /AAA_ACTIVA/.test(p) && !/ZZZ_APAGADA/.test(p);
      check('prompts: producir, puertas y chat llevan el bloque de criterio, y la regla desactivada no aparece', conBloque(pPro) && conBloque(pPue) && conBloque(pCha));
      check('prompts: lo de siempre sigue (SOLO_LECTURA, el pedido y la idea con consigna, postura y referencias)', /Nada se publica ni se aprueba/.test(pPro) && /Nada se publica ni se aprueba/.test(pCha) && /Pedido de la dirección: Pedido de prueba/.test(pCha) && /CONSIGNA_PROPIA/.test(pCha) && /POSTURA_PROPIA/.test(pPue) && /C:\/ruta\/local\.md/.test(pPro));
      check('prompts: producir manda la paleta del LOGO y el marco §2.5, sin los hex viejos ni la edad del buyer persona', !/f5a623|74acdf|22 a 40/i.test(pPro) && /#7BB5DA/.test(pPro) && /#F8AC2F/.test(pPro) && /§2\.5/.test(pPro));
      const bVacio = Object.assign({}, bC, { criterio: { reglas: [] } });
      check('prompts: sin reglas activas no se inventa el bloque en ninguno de los tres', !/CRITERIO VIGENTE/.test(AGB.promptProducir(bVacio, iP)) && !/CRITERIO VIGENTE/.test(AGB.promptPuertas(bVacio, iP, idP, { desde: 'P1', obligatorios: [], aCorrer: [], yaAprobadas: [], previas: {}, ficha: 'f' })) && !/CRITERIO VIGENTE/.test(AGB.promptChat(bVacio, 'mkt-cmo', iP, 'x')));

      /* 4 · el archivo del corredor diario */
      const md1 = mdVigente();
      check('criterio-vigente.md: tiene el mismo bloque, solo con las activas', md1.trim() === txt && /AAA_ACTIVA/.test(md1) && !/ZZZ_APAGADA/.test(md1));
      AGB.criterio({ accion: 'activar', id: idApagada });
      check('criterio-vigente.md: se reescribe al cambiar el criterio (ahora entra la reactivada)', /ZZZ_APAGADA/.test(mdVigente()));
      AGB.criterio({ accion: 'desactivar', id: idApagada });
      check('criterio-vigente.md: y vuelve a sacarla al desactivarla (sin archivo temporal huérfano)', !/ZZZ_APAGADA/.test(mdVigente()) && !fsx.existsSync(pth.join(dirA, 'agencia', 'criterio-vigente.md.tmp')));

      /* 5 · proponer */
      const hoyLocal = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
      check('proponer: crea la idea con origen, id <hoy>-p<n>, estado nueva y los campos de la propuesta', iP.origen === 'direccion' && iP.id === hoyLocal + '-p1' && iP.dia === hoyLocal && iP.estado === 'nueva' && iP.datos.titulo === 'Idea propia' && iP.datos.consigna === 'CONSIGNA_PROPIA sobre el ritmo' && iP.datos.formato === 'ambos' && iP.datos.postura === 'POSTURA_PROPIA' && iP.datos.dolor === '' && iP.datos.ejercicio && iP.datos.ejercicio.descripcion === '' && Array.isArray(iP.notas) && iP.notas.length === 0 && iP.historial[0].que === 'Propuesta de la dirección.');
      check('proponer: las referencias son una lista de texto (una por línea) y no se abren ni se descargan', JSON.stringify(iP.datos.referencias) === JSON.stringify(['https://ejemplo.test/a', 'C:/ruta/local.md']));
      const eP2 = AGB.proponer({ consigna: 'C'.repeat(200), formato: 'reel' });
      const iP2 = AGB.banco().ideas.find((x) => x.id === hoyLocal + '-p2');
      check('proponer: sin título usa la consigna recortada a 90 y el id correlativo no choca (-p2)', iP2 && iP2.datos.titulo === 'C'.repeat(90) && iP2.datos.consigna.length === 200);
      check('proponer: sin consigna es un error', /consigna/i.test(lanza(() => AGB.proponer({ consigna: '  ', formato: 'reel' }))));
      check('proponer: un formato fuera de la lista es un error', /formato/i.test(lanza(() => AGB.proponer({ consigna: 'x', formato: 'story' }))) && /formato/i.test(lanza(() => AGB.proponer({ consigna: 'x' }))));
      check('proponer: más de 10 referencias es un error; con 10 pasa', /10 referencias/.test(lanza(() => AGB.proponer({ consigna: 'x', formato: 'reel', referencias: Array.from({ length: 11 }, (_, k) => 'r' + k).join('\n') }))) && lanza(() => AGB.proponer({ consigna: 'x', formato: 'reel', referencias: Array.from({ length: 10 }, (_, k) => 'r' + k).join('\n') })) === null);
      const idH = AGB.proponer({ consigna: 'Con <b>html</b> y <script>x</script>', formato: 'carrusel', postura: 'p'.repeat(900), referencias: ['L'.repeat(400)] }).ideasHoy[0].id;
      const iH = AGB.banco().ideas.find((x) => x.id === idH);
      check('proponer: no se tocan los tags (se escapan al pintar), la postura se recorta a 800 y cada referencia a 300', iH && iH.datos.consigna === 'Con <b>html</b> y <script>x</script>' && iH.datos.postura.length === 800 && iH.datos.referencias[0].length === 300);

      /* 6 · visibilidad: el último archivo de ideas es de OTRO día */
      fsx.mkdirSync(pth.join(dirA, 'agencia', 'ideas'), { recursive: true });
      fsx.writeFileSync(pth.join(dirA, 'agencia', 'ideas', '2099-01-02.json'), JSON.stringify({ resumen: 'R', ideas: [{ rank: 1, titulo: 'Idea de la rutina', probabilidad: 70 }, { rank: 2, titulo: 'Otra de la rutina' }], decisiones: [], hallazgos: [] }));
      for (let k = 0; k < 20; k++) AGB.instruccionGeneral({ texto: 'Instrucción ' + k });
      const eV = AGB.estado();
      check('visibilidad: la propuesta con otro «dia» va PRIMERA en ideasHoy, con la etiqueta de origen, antes de las del último archivo', eV.dia === '2099-01-02' && eV.ideasHoy[0].origen === 'direccion' && eV.ideasHoy.findIndex((x) => x.origen !== 'direccion') > 0 && eV.ideasHoy.filter((x) => x.origen === 'direccion').length === 4 && eV.ideasHoy.some((x) => x.id === idP));
      check('visibilidad: la propuesta no aparece duplicada en «anteriores» y cuenta como idea por elegir', !eV.anteriores.some((x) => x.origen === 'direccion') && eV.necesitaTuDecision.ideas === eV.ideasHoy.filter((x) => x.estado === 'nueva').length);
      check('visibilidad: con 20 instrucciones el tope NO tapa las reglas (todas) ni las propuestas; el historial va aparte con tope 15', eV.criterio.reglas.length === 4 && eV.historial.length === 15 && eV.instrucciones.length === 10 && /Instrucción 19/.test(eV.historial[0].texto));
      check('visibilidad: ingerir no pisa ni deduplica a la propuesta (id, origen y consigna intactos tras releer)', (() => { AGB.estado(); const x = AGB.banco().ideas.find((y) => y.id === idP); return x && x.origen === 'direccion' && x.datos.consigna === 'CONSIGNA_PROPIA sobre el ritmo' && AGB.banco().ideas.filter((y) => y.origen === 'direccion').length === 4; })());
      const elegida = AGB.accion({ id: idP, accion: 'elegir' });
      check('visibilidad: una propuesta elegida sale de «Hoy» y pasa a «en trabajo» (mismas transiciones que una del corredor)', !elegida.ideasHoy.some((x) => x.id === idP) && elegida.enCurso.some((x) => x.id === idP));
      AGB.accion({ id: idP, accion: 'devolver' });

      /* 7 · el hilo: la nota de la dirección antes de la respuesta; aplicar por índice */
      AGB.accion({ id: iP2.id, accion: 'nota', texto: 'Nota previa' });
      instalar();
      const rH = AGB.hablarConAgente({ idea: iP2.id, agente: 'mkt-content-manager', texto: 'Completá lo que falta' });
      const notasAntes = AGB.banco().ideas.find((x) => x.id === iP2.id).notas;
      check('hilo: el pedido queda de inmediato como nota de la dirección (con el agente destinatario), después de las notas que ya había', rH.ok === true && notasAntes.length === 2 && notasAntes[0].texto === 'Nota previa' && notasAntes[1].quien === 'dirección' && notasAntes[1].para === 'mkt-content-manager' && notasAntes[1].texto === 'Completá lo que falta');
      check('hilo: el prompt del agente lleva el bloque de criterio y NO repite el pedido en las notas', conBloque(llamadas[0].prompt) && (llamadas[0].prompt.match(/Completá lo que falta/g) || []).length === 1);
      await espera();
      const notasDesp = AGB.banco().ideas.find((x) => x.id === iP2.id).notas;
      check('hilo: la respuesta del agente se agrega DESPUÉS, con sus cambios, y los índices anteriores no se movieron', notasDesp.length === 3 && notasDesp[2].quien === 'mkt-content-manager' && notasDesp[2].texto === 'RESP_AGENTE' && notasDesp[2].cambios.dolor === 'DOLOR_NUEVO' && notasDesp[0].texto === 'Nota previa' && notasDesp[1].quien === 'dirección');
      check('hilo: el pedido y la respuesta del agente guardan el MISMO id de trabajo (el que devuelve la ruta)', typeof rH.trabajo === 'string' && notasAntes[1].trabajo === rH.trabajo && notasDesp[2].trabajo === rH.trabajo);
      AGB.aplicarCambios({ idea: iP2.id, indice: 2 });
      check('hilo: «Aplicar» por índice sigue aplicando la nota del agente; la de la dirección no trae cambios', AGB.banco().ideas.find((x) => x.id === iP2.id).datos.dolor === 'DOLOR_NUEVO' && /no trae cambios/.test(lanza(() => AGB.aplicarCambios({ idea: iP2.id, indice: 1 }))));
      check('hilo: sin idea («en general») no se escribe ninguna nota de la dirección', (() => { const antes = JSON.stringify(AGB.banco().ideas.map((x) => x.notas)); AGB.hablarConAgente({ agente: 'mkt-cmo', texto: 'En general' }); return JSON.stringify(AGB.banco().ideas.map((x) => x.notas)) === antes; })());
      await espera();

      /* los otros dos caminos que arman prompt pasan por el mismo corredor de prueba y con el bloque */
      instalar();
      AGB.accion({ id: iP2.id, accion: 'elegir' });
      /* Con la guarda del borrador, las puertas piden la pieza armada: se la damos completa directo en el banco. */
      conBorrador(iP2.id);
      AGB.puertas({ id: iP2.id }); await espera();
      const pPuertasReal = llamadas.find((x) => x.op.tipo === 'puertas');
      /* Aprobar ahora exige un control en «ok» y YA NO dispara «producir»: la producción con IA es un paso opcional, aparte. */
      editarBanco(iP2.id, (i) => { i.control = { estado: 'ok', motivo: '', cuando: new Date().toISOString(), cambiosAplicados: 0 }; });
      const antesAprobar = llamadas.length;
      AGB.accion({ id: iP2.id, accion: 'aprobar' }); await espera();
      const aprobarNoProdujo = llamadas.length === antesAprobar && !llamadas.some((x) => x.op.tipo === 'producir');
      AGB.producir({ id: iP2.id }); await espera();
      const pProdReal = llamadas.find((x) => x.op.tipo === 'producir');
      check('corredor: aprobar NO llama al corredor; «puertas» y «producir» (el botón opcional) llegan con el bloque de criterio', aprobarNoProdujo && pPuertasReal && conBloque(pPuertasReal.prompt) && pProdReal && conBloque(pProdReal.prompt) && AGB.corredor.fn !== AGB.corredor.real);

      /* ---- vuelta 2 de la revisión ---- */
      const rutaBanco = pth.join(dirA, 'agencia', 'banco.json'), rutaMd = pth.join(dirA, 'agencia', 'criterio-vigente.md');
      const srcAgB = fsx.readFileSync('centro-mando/agencia.js', 'utf8');
      /* corredor: ningún camino llama a claude -p sin pasar por corredor.real */
      const despachaPorReal = /function correrClaude\([^)]*\) \{ return corredor\.real\(/.test(srcAgB) && (srcAgB.match(/\bcorrerClaude\(/g) || []).length === 1 && (srcAgB.match(/\blanzarClaude\(/g) || []).length === 1 && /corredor\.real = lanzarClaude;/.test(srcAgB) && /corredor\.fn = correrClaude;/.test(srcAgB);
      check('corredor (fuente): «correrClaude(» y «lanzarClaude(» aparecen solo en su definición; el real se enchufa en corredor.real y correrClaude despacha por él', despachaPorReal);
      /* solo se invoca si la fuente despacha por real: sin esa garantía, llamarlo levantaría «claude -p» de verdad */
      check('corredor: el despacho por defecto (corredor.fn) llega a corredor.real; con el real reemplazado por uno que lanza, lanza', despachaPorReal && /CLAUDE_REAL/.test(lanza(() => fnOriginal('p', {}, () => {}))));

      /* md del corredor: se repara solo si se borró o quedó viejo */
      const esperadoMd = AGB.textoCriterio(AGB.banco()) + '\n';
      fsx.unlinkSync(rutaMd); AGB.estado();
      check('criterio-vigente.md: si se borró, el próximo estado() lo reescribe igual al criterio', mdVigente() === esperadoMd);
      fsx.writeFileSync(rutaMd, 'CONTENIDO VIEJO\n'); AGB.estado();
      check('criterio-vigente.md: si quedó con otro contenido, el próximo estado() lo repara', mdVigente() === esperadoMd);
      /* y si la escritura falla: se dice por qué y no queda un .tmp (acá el destino es una carpeta: el rename no puede) */
      fsx.unlinkSync(rutaMd); fsx.mkdirSync(rutaMd);
      const errConsola = console.error, avisos = []; console.error = (...a) => { avisos.push(a.join(' ')); };
      try { AGB.estado(); AGB.estado(); } finally { console.error = errConsola; }
      check('criterio-vigente.md: si no se puede escribir, lo dice con el motivo (una sola vez por motivo) y no deja el .tmp', avisos.length === 1 && /criterio-vigente\.md/.test(avisos[0]) && !fsx.existsSync(rutaMd + '.tmp'));
      fsx.rmdirSync(rutaMd); AGB.estado();
      check('criterio-vigente.md: al volver a poder escribir, se reescribe solo', mdVigente() === esperadoMd);

      /* el banco ilegible no se pisa */
      const bancoBueno = fsx.readFileSync(rutaBanco);
      fsx.writeFileSync(rutaBanco, '{"ideas": [ {"id": "x", oops');
      const corrupto = fsx.readFileSync(rutaBanco);
      const errsBanco = [() => AGB.estado(), () => AGB.criterio({ accion: 'agregar', texto: 'x' }), () => AGB.proponer({ consigna: 'x', formato: 'reel' }), () => AGB.instruccionGeneral({ texto: 'x' }), () => AGB.accion({ id: 'x', accion: 'elegir' })].map(lanza);
      check('banco ilegible: estado, criterio, proponer, instrucción y acción lanzan un error claro (no siembran ni guardan)', errsBanco.every((m) => m && /no se pudo leer/.test(m)));
      check('banco ilegible: el archivo queda intacto byte a byte', Buffer.compare(fsx.readFileSync(rutaBanco), corrupto) === 0);
      fsx.writeFileSync(rutaBanco, bancoBueno);
      fsx.rmSync(rutaBanco); const eNuevo = AGB.estado();
      check('banco inexistente (no ilegible): sí se siembra y se crea', eNuevo.criterio.reglas.length === AGB.CRITERIO_INICIAL.length && fsx.existsSync(rutaBanco));
      fsx.writeFileSync(rutaBanco, bancoBueno); AGB.estado();

      /* sembrado con reglas que no son lista: sin reglas, sin volver a sembrar */
      const bj = JSON.parse(bancoBueno.toString('utf8')); bj.criterio = { sembrado: true, reglas: 'basura' };
      fsx.writeFileSync(rutaBanco, JSON.stringify(bj));
      const eRota = AGB.estado();
      check('sembrado con «reglas» que no es lista: queda en [] y NO se vuelve a sembrar', Array.isArray(eRota.criterio.reglas) && eRota.criterio.reglas.length === 0);
      fsx.writeFileSync(rutaBanco, bancoBueno); AGB.estado();

      /* una propuesta no se come a la idea de la rutina con el mismo título */
      AGB.proponer({ titulo: 'Titulo repetido QWE', consigna: 'consigna de la dirección', formato: 'reel' });
      fsx.writeFileSync(pth.join(dirA, 'agencia', 'ideas', '2099-01-05.json'), JSON.stringify({ resumen: 'R', ideas: [{ rank: 1, titulo: 'Titulo repetido QWE', probabilidad: 60 }, { rank: 2, titulo: 'Otra distinta' }], decisiones: [], hallazgos: [] }));
      AGB.estado();
      const delCorredor = AGB.banco().ideas.filter((x) => x.origen !== 'direccion' && x.datos.titulo === 'Titulo repetido QWE');
      check('ingerir: la idea de la rutina con el mismo título que una propuesta de la dirección entra igual (id -r1) y la propuesta sigue', delCorredor.length === 1 && delCorredor[0].id === '2099-01-05-r1' && AGB.banco().ideas.some((x) => x.origen === 'direccion' && x.datos.titulo === 'Titulo repetido QWE'));
      AGB.estado();
      check('ingerir: dos corridas seguidas no duplican a la de la rutina', AGB.banco().ideas.filter((x) => x.datos.titulo === 'Titulo repetido QWE').length === 2);

      /* referencias como texto en el banco: el prompt no se rompe */
      const iRef = JSON.parse(JSON.stringify(AGB.banco().ideas.find((x) => x.id === idP))); iRef.datos.referencias = 'https://suelta.test/solo-texto';
      let pRef = null; const errRef = lanza(() => { pRef = AGB.promptChat(AGB.banco(), 'mkt-cmo', iRef, 'x'); });
      check('resumenIdea: con las referencias como texto (no lista) no lanza y las incluye', errRef === null && /https:\/\/suelta\.test\/solo-texto/.test(pRef));

      /* «PPP < 0,9 y TS% > 55» sobrevive; el HTML real no */
      const idCmp = AGB.proponer({ consigna: 'Cuando PPP < 0,9 y TS% > 55 conviene ir al poste', formato: 'reel', postura: 'eFG% < 50 y PPP > 1', referencias: 'TS%>55 y PPP<0,9' }).ideasHoy[0].id;
      const iCmp = AGB.banco().ideas.find((x) => x.id === idCmp);
      check('proponer: «PPP < 0,9 y TS% > 55» sobrevive en consigna, postura y referencias (no se sanea nada: solo trim y recortes)', iCmp.datos.consigna === 'Cuando PPP < 0,9 y TS% > 55 conviene ir al poste' && iCmp.datos.postura === 'eFG% < 50 y PPP > 1' && iCmp.datos.referencias[0] === 'TS%>55 y PPP<0,9');

      /* dos pedidos al mismo agente en el mismo milisegundo: ids distintos, y cada respuesta lleva el suyo */
      const cbsPend = []; AGB.corredor.fn = (prompt, op, cb) => cbsPend.push(cb);
      const idDos = AGB.proponer({ consigna: 'Para dos pedidos', formato: 'reel' }).ideasHoy[0].id;
      const rA = AGB.hablarConAgente({ idea: idDos, agente: 'mkt-cmo', texto: 'Primer pedido' }), rB = AGB.hablarConAgente({ idea: idDos, agente: 'mkt-cmo', texto: 'Segundo pedido' });
      check('hilo: dos pedidos seguidos al mismo agente tienen ids de trabajo distintos y cada nota de pedido guarda el suyo', rA.trabajo !== rB.trabajo && AGB.banco().ideas.find((x) => x.id === idDos).notas.map((n) => n.trabajo).join() === rA.trabajo + ',' + rB.trabajo);
      cbsPend[1](null, JSON.stringify({ respuesta: 'Resp B' })); cbsPend[0]('falla A', '');
      const nDos = AGB.banco().ideas.find((x) => x.id === idDos).notas;
      check('hilo: la respuesta y la nota de error llevan el trabajo de SU pedido, aunque lleguen en otro orden', nDos.length === 4 && nDos[2].texto === 'Resp B' && nDos[2].trabajo === rB.trabajo && nDos[3].error === true && nDos[3].trabajo === rA.trabajo);

      /* resumenIdea: el hilo rotulado por autor, sin las notas de error ni el pedido fijo como «nota de la dirección» */
      const iHilo = { id: 'x', datos: { titulo: 'T', ejercicio: {} }, notas: [{ quien: 'dirección', texto: 'NOTA_LIBRE' }, { quien: 'dirección', para: 'mkt-content-manager', texto: 'PEDIDO_FIJO', trabajo: 'a-1' }, { quien: 'mkt-content-manager', texto: 'RESP_CM', trabajo: 'a-1' }, { quien: 'mkt-cmo', error: true, texto: 'No respondió: STDERR_RARO' }] };
      const pHilo = AGB.promptChat(AGB.banco(), 'mkt-cmo', iHilo, 'x');
      check('resumenIdea: la nota de error no entra al prompt', !/STDERR_RARO/.test(pHilo) && !/No respondió/.test(pHilo));
      check('resumenIdea: el pedido va como «La dirección pidió (a <agente>)», la respuesta como «<agente> respondió» y la nota libre como nota de la dirección', /La dirección pidió \(a Content Manager \(ideas y calendario\)\): PEDIDO_FIJO/.test(pHilo) && /Content Manager \(ideas y calendario\) respondió: RESP_CM/.test(pHilo) && /Nota de la dirección: NOTA_LIBRE/.test(pHilo) && !/Notas de la dirección: .*PEDIDO_FIJO/.test(pHilo) && !/Nota de la dirección: PEDIDO_FIJO/.test(pHilo));

      /* el banco se guarda atómico: temporal + rename, sin .tmp, y si el rename falla no queda el temporal ni se pisa el banco */
      AGB.accion({ id: idDos, accion: 'nota', texto: 'Para el tmp' });
      check('guardar: tras guardar no queda banco.json.tmp y el JSON es válido', !fsx.existsSync(rutaBanco + '.tmp') && (() => { try { JSON.parse(fsx.readFileSync(rutaBanco, 'utf8')); return true; } catch (_) { return false; } })());
      const bancoAntesRen = fsx.readFileSync(rutaBanco), renOrig = fsx.renameSync; let vistoTmp = false;
      fsx.renameSync = (a, b) => { vistoTmp = fsx.existsSync(rutaBanco + '.tmp') && /\.tmp$/.test(String(a)); throw new Error('rename roto'); };
      let errRen = null; try { AGB.accion({ id: idDos, accion: 'nota', texto: 'No se guarda' }); } catch (e) { errRen = e.message; } finally { fsx.renameSync = renOrig; }
      check('guardar: si el rename falla, escribió primero al .tmp, lo limpia, avisa el error y el banco queda intacto', vistoTmp && /rename roto/.test(errRen || '') && !fsx.existsSync(rutaBanco + '.tmp') && Buffer.compare(fsx.readFileSync(rutaBanco), bancoAntesRen) === 0);
      check('guardar (fuente): escribe a banco.json.tmp y hace renameSync, como escribirCriterioVigente', /const tmp = BANCO \+ '\.tmp'/.test(srcAgB) && /fs\.renameSync\(tmp, BANCO\)/.test(srcAgB));
      instalar();

      const idEfg = AGB.proponer({ consigna: 'eFG%<TS% y USG%>20', formato: 'reel', postura: '  PPP<1 y TS%>55  ' }).ideasHoy[0].id;
      const iEfg = AGB.banco().ideas.find((x) => x.id === idEfg);
      check('proponer: «eFG%<TS% y USG%>20» (parece un tag) sobrevive entero y la postura solo se recorta con trim', iEfg.datos.consigna === 'eFG%<TS% y USG%>20' && iEfg.datos.postura === 'PPP<1 y TS%>55');

      /* el hilo: error o respuesta ilegible quedan como nota del agente */
      const notasDeIdea = (id) => AGB.banco().ideas.find((x) => x.id === id).notas;
      AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb('boom: sin sesión\nde Claude', ''));
      AGB.hablarConAgente({ idea: idCmp, agente: 'mkt-cmo', texto: 'Pedido que falla' }); await espera();
      const nErr = notasDeIdea(idCmp);
      check('hilo: si el agente falla, queda una nota {quien: agente, error: true, texto: «No respondió: <motivo>»} después del pedido', nErr.length === 2 && nErr[0].quien === 'dirección' && nErr[1].quien === 'mkt-cmo' && nErr[1].error === true && nErr[1].texto === 'No respondió: boom: sin sesión de Claude' && nErr[1].trabajo === nErr[0].trabajo && !!nErr[0].trabajo);
      AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, 'esto no es un JSON'));
      AGB.hablarConAgente({ idea: idCmp, agente: 'mkt-copywriter', texto: 'Pedido ilegible' }); await espera();
      const nIleg = notasDeIdea(idCmp);
      check('hilo: una respuesta ilegible también deja la nota de error («respuesta ilegible»)', nIleg.length === 4 && nIleg[3].quien === 'mkt-copywriter' && nIleg[3].error === true && /No respondió: respuesta ilegible/.test(nIleg[3].texto));
      check('hilo: sin idea («en general») un fallo no escribe notas en ninguna idea', (() => { const antes = JSON.stringify(AGB.banco().ideas.map((x) => x.notas)); AGB.hablarConAgente({ agente: 'mkt-cmo', texto: 'General que falla' }); return antes === JSON.stringify(AGB.banco().ideas.map((x) => x.notas)); })());
      await espera();
      instalar();

      /* las rutas */
      const rutasA = []; const appF = { get() {}, post: (r, h) => rutasA.push(r) };
      AGB.montar(appF, (f) => f);
      check('montar: expone POST /api/agencia/criterio y /api/agencia/proponer, y deja /instruccion por compatibilidad', rutasA.includes('/api/agencia/criterio') && rutasA.includes('/api/agencia/proponer') && rutasA.includes('/api/agencia/instruccion'));
      check('montar: expone POST /api/agencia/borrador', rutasA.includes('/api/agencia/borrador'));

      /* ===== Bucle A (2026-11-28) · borrador, puertas con supuestos, modelos por tarea y guardas sin IA ===== */
      titulo('Agencia · borrador, supuestos, modelos y guardas');
      {
      const idea0 = (consigna) => AGB.proponer({ consigna, formato: 'carrusel', postura: 'POSTURA_B', referencias: 'https://ref.test/a' }).ideasHoy[0].id;
      const ideaDe = (id) => AGB.banco().ideas.find((x) => x.id === id);
      const OBLIG = ['contenido/memoria/MEMORIA_CONTENIDO.md', 'contenido/memoria/FICHA_PIEZA.md'];
      const infoBuena = { herramientas: OBLIG.map((f) => ({ nombre: 'Read', entrada: { file_path: f } })).concat(Object.keys(AGB.AGENTES).map((a) => ({ nombre: 'Agent', entrada: { subagent_type: a } }))), turnos: 3 };
      const fnPuertas = (puertasObj) => { AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, JSON.stringify({ puertas: puertasObj, frenaEn: '', resumen: 'R' }), infoBuena)); }; };
      const BORR_JSON = { titulo: 'Titulo del borrador', gancho: 'GANCHO_B', dolor: 'DOLOR_B', dato: 'DATO_B', lectura: 'LECTURA_B', limite: 'LIMITE_B', ejercicio: { formato: 'juego reducido', variable: 'VAR_B', descripcion: 'DESC_B' }, criterioCancha: 'CANCHA_B', placas: [1, 2, 3, 4].map((n) => ({ n, rol: 'evidencia', titulo: 'P' + n, texto: 'TEXTO_' + n })), supuestos: [{ tipo: 'corte', que: 'Corte a la fecha 10', valor: 'fecha 10', porQue: 'último dato cargado' }, { tipo: 'proxy', que: 'La última pelota se mide con el tiro final del cuarto', valor: 'tiro final', porQue: 'sin play-by-play' }] };

      /* 1 · la tabla de modelos y por dónde entra */
      check('modelos: MODELOS es la tabla única (coordinar, tareas y las diez puertas) y ESFUERZO tiene solo lo que se usa', ['coordinar', 'chat', 'borrador', 'producir'].every((k) => AGB.MODELOS[k]) && ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'].every((k) => AGB.MODELOS[k]) && AGB.MODELOS.borrador === 'sonnet' && AGB.MODELOS.P4 === 'opus' && AGB.MODELOS.producir === 'sonnet' && AGB.MODELOS.coordinar === 'haiku' && AGB.MODELOS.chat === 'sonnet' && AGB.ESFUERZO.coordinar === 'low' && Object.keys(AGB.ESFUERZO).every((k) => AGB.MODELOS[k]));
      check('modelos: las puertas con veto (P3 datos y P5 privacidad) van en opus (BRIEF_MARCA §9)', AGB.MODELOS.P3 === 'opus' && AGB.MODELOS.P5 === 'opus');
      const idM = idea0('CONSIGNA_MODELOS');
      instalar();
      AGB.hablarConAgente({ idea: idM, agente: 'mkt-cmo', texto: 'Pedido modelo' }); await espera();
      const opChat = llamadas.find((x) => x.op.tipo === 'chat').op;
      check('modelos: el chat llega al corredor con sonnet', opChat.modelo === 'sonnet' && opChat.esfuerzo === AGB.ESFUERZO.chat);
      AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, JSON.stringify(BORR_JSON))); };
      AGB.armarBorrador({ idea: idM }); await espera();
      const opBorr = llamadas.find((x) => x.op.tipo === 'borrador').op;
      check('modelos: el borrador llega al corredor con sonnet y su esfuerzo', opBorr.modelo === 'sonnet' && opBorr.esfuerzo === AGB.ESFUERZO.borrador);
      fnPuertas({ P1: { estado: 'ok', veredicto: 'v' } });
      AGB.puertas({ id: idM }); await espera();
      const opPue = llamadas.find((x) => x.op.tipo === 'puertas').op;
      check('modelos: las puertas llegan con el coordinador (haiku, esfuerzo bajo), no con sonnet fijo', opPue.modelo === 'haiku' && opPue.esfuerzo === 'low' && opPue.stream === true);
      editarBanco(idM, (i) => { i.estado = 'aprobada'; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, '{}')); };
      AGB.producir({ id: idM }); await espera();
      const opProd = llamadas.find((x) => x.op.tipo === 'producir').op;
      check('modelos: producir llega con sonnet', opProd.modelo === 'sonnet' && opProd.esfuerzo === AGB.ESFUERZO.producir);
      const aW = AGB.argumentosClaude({ modelo: 'opus', esfuerzo: 'low', extra: ['Bash(node:*)'], stream: true }, 'win32', true), aL = AGB.argumentosClaude({ modelo: 'haiku', esfuerzo: 'medium' }, 'linux', false), aD = AGB.argumentosClaude({}, 'linux', false);
      const val = (a, flag) => a[a.indexOf(flag) + 1];
      check('modelos: argumentosClaude arma --model y --effort desde las opciones (y el stream, la lista entre comillas en win32 y --add-dir)', val(aW, '--model') === 'opus' && val(aW, '--effort') === 'low' && aW.includes('--verbose') && val(aW, '--output-format') === 'stream-json' && /^".*Bash\(node:\*\)"$/.test(val(aW, '--allowedTools')) && aW.includes('--add-dir') && val(aL, '--model') === 'haiku' && !/^"/.test(val(aL, '--allowedTools')) && !aL.includes('--add-dir'));
      const dirsX = ['C:/x/motorstats cerebro', 'C:/x/herr'];
      const addDirs = (a) => a.map((x, n) => (a[n - 1] === '--add-dir' ? x : null)).filter(Boolean);
      { const me = AGB.mensajeDeError; const aviso = '\u001b[31mIgnoring 114 permissions.allow entries from .claude/settings.local.json: this workspace has not been trusted.\u001b[0m';
        const vencida = me(1, { is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed' }, aviso, '');
        check('error del CLI: con is_error manda el result del JSON aunque el código sea 1, y una sesión vencida pide volver a iniciar sesión (2026-12-22)', /volv. a iniciar sesi.n/.test(vencida) && /OAuth session expired/.test(vencida) && !/Ignoring/.test(vencida) && vencida.length <= 400);
        check('error del CLI: sin JSON cae a stderr sin códigos de color, y sin nada al código de salida', me(1, null, aviso, '') === aviso.replace(/\x1b\[[0-9;]*m/g, '').trim() && me(3, null, '', '') === 'Terminó con código 3' && !/iniciar sesi/.test(me(1, { is_error: true, result: 'Error del agente: tope de turnos' }, '', ''))); }
      check('carpetas hermanas: argumentosClaude suma un --add-dir por cada dirsExtra (entre comillas solo en win32) y sin dirsExtra queda igual que antes', JSON.stringify(addDirs(AGB.argumentosClaude({ dirsExtra: dirsX }, 'win32', false))) === JSON.stringify(dirsX.map((d) => '"' + d + '"')) && JSON.stringify(addDirs(AGB.argumentosClaude({ dirsExtra: dirsX }, 'linux', false))) === JSON.stringify(dirsX) && addDirs(AGB.argumentosClaude({ dirsExtra: dirsX }, 'win32', true)).length === 3 && JSON.stringify(AGB.argumentosClaude({ dirsExtra: [] }, 'win32', true)) === JSON.stringify(AGB.argumentosClaude({}, 'win32', true)) && addDirs(AGB.argumentosClaude({}, 'linux', false)).length === 0);
      check('carpetas hermanas (fuente): lanzarClaude pasa como dirsExtra solo las que existen', /dirsExtra: carpetasProyecto\(\)/.test(srcAgB) && /const carpetasProyecto = \(\) => \[dirCerebro\(\), dirHerramientas\(\), dirIngesta\(\), dirMotor\(\)\]\.filter\(\(d\) => fs\.existsSync\(d\)\)/.test(srcAgB));
      check('modelos: sin opciones queda lo de siempre (sonnet / medium)', val(aD, '--model') === 'sonnet' && val(aD, '--effort') === 'medium' && val(aD, '--output-format') === 'json');
      check('modelos (fuente): lanzarClaude arma los argumentos con argumentosClaude y registra el modelo y el esfuerzo de las opciones', /const args = argumentosClaude\(opciones, process\.platform, aislado\)/.test(srcAgB) && /const ef = modeloYEsfuerzo\(opciones\);\s*registrarConsumo\([^;]*ef\.modelo, ef\.esfuerzo/.test(srcAgB) && !/'--model', 'sonnet', '--effort', 'medium'/.test(srcAgB));

      /* 2 · el prompt de las puertas sale de la tabla */
      const bP = AGB.banco(), iPr = ideaDe(idM);
      const pPr = AGB.promptPuertas(bP, iPr, idM, { desde: 'P1', obligatorios: OBLIG, aCorrer: AGB.ORDEN_PUERTAS, yaAprobadas: [], previas: {}, ficha: 'f.md' });
      check('puertas · prompt: cada puerta nombra el model de la tabla (haiku / sonnet / opus)', AGB.ORDEN_PUERTAS.every((k) => new RegExp(k + ' mkt-[a-z-]+[^;]*Agent con model: "' + AGB.MODELOS[k] + '"').test(pPr)) && /P4 mkt-analista-tactico[^;]*model: "opus"/.test(pPr) && /P1 mkt-cmo[^;]*model: "haiku"/.test(pPr));
      const m4 = AGB.MODELOS.P4; AGB.MODELOS.P4 = 'modelo-de-prueba';
      check('puertas · prompt: se genera desde la tabla (cambiar MODELOS.P4 cambia el prompt)', /P4 mkt-analista-tactico[^;]*model: "modelo-de-prueba"/.test(AGB.promptPuertas(bP, iPr, idM, { desde: 'P1', obligatorios: OBLIG, aCorrer: ['P4'], yaAprobadas: [], previas: {}, ficha: 'f.md' })));
      AGB.MODELOS.P4 = m4;
      check('puertas · prompt: explica los tres estados y que solo P3 y P5 pueden frenar, y pide el JSON con supuestos', /«ok»/.test(pPr) && /«supuestos»/.test(pPr) && /«frena»/.test(pPr) && /SOLO pueden frenar P5 y P3/.test(pPr) && /"estado":"ok\|supuestos\|frena\|sin-revisar"/.test(pPr) && /"supuestos":\[\{"tipo"/.test(pPr) && /privacidad, debilidades o scouting privado de un cliente, formativas, scouting privado/.test(pPr) && /número inventado/.test(pPr));

      /* 3 · el consumo anota el modelo REAL y los costos salen del log */
      const logC = pth.join(dirA, 'logs', 'consumo.jsonl');
      AGB.registrarConsumo('borrador', { usage: { input_tokens: 1, output_tokens: 2 }, num_turns: 3, total_cost_usd: 1.5, duration_ms: 4000 }, Date.now(), true, 'opus', 'medium');
      AGB.registrarConsumo('puertas', { usage: {}, num_turns: 1, total_cost_usd: 0.5 }, Date.now(), true, 'haiku', 'low');
      const rg = fsx.readFileSync(logC, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      check('consumo: el renglón guarda el modelo y el esfuerzo reales y va al log de la carpeta de datos (no al del repo)', rg[0].tipo === 'borrador' && rg[0].modelo === 'opus' && rg[0].esfuerzo === 'medium' && rg[1].modelo === 'haiku' && rg[1].esfuerzo === 'low' && !/'contenido', 'vigilancia', 'logs'/.test(srcAgB.slice(srcAgB.indexOf('function registrarConsumo'), srcAgB.indexOf('function registrarConsumo') + 600)));
      check('consumo: consumoReciente lee el mismo archivo (último primero)', AGB.consumoReciente()[0].tipo === 'puertas' && AGB.consumoReciente()[0].modelo === 'haiku');
      for (let k = 1; k <= 25; k++) fsx.appendFileSync(logC, JSON.stringify({ tipo: 'producir', modelo: 'opus', costoUSD: k }) + '\n');
      fsx.appendFileSync(logC, JSON.stringify({ tipo: 'producir', modelo: 'opus' }) + '\n' + 'no es json\n');
      const cs = AGB.estado().costos;
      check('costos: promedio por tipo de las últimas 20 corridas con costoUSD (las demás y los renglones rotos no cuentan)', Math.abs(cs.borrador.usd - 1.5) < 1e-9 && cs.borrador.n === 1 && cs.producir.n === 20 && Math.abs(cs.producir.usd - 15.5) < 1e-9 && Math.abs(cs.puertas.usd - 0.5) < 1e-9 && !cs.chat);
      check('costos: sin log, estado() devuelve {} (la UI dice «sin historial»)', (() => { const v = fsx.readFileSync(logC); fsx.unlinkSync(logC); const r = AGB.estado().costos; fsx.writeFileSync(logC, v); return Object.keys(r).length === 0; })());

      /* 4 · «Armar borrador» */
      const idB = idea0('CONSIGNA_BORR sobre el cierre de partido');
      const antesB = JSON.parse(JSON.stringify(ideaDe(idB).datos));
      const pB = AGB.promptBorrador(AGB.banco(), ideaDe(idB));
      check('borrador · prompt: consigna, postura, referencias, criterio vigente y solo-lectura', /CONSIGNA_BORR/.test(pB) && /POSTURA_B/.test(pB) && /https:\/\/ref\.test\/a/.test(pB) && /CRITERIO VIGENTE DE LA DIRECCIÓN/.test(pB) && /Nada se publica ni se aprueba/.test(pB));
      check('borrador · prompt: no frenar por lo que falta (supuesto explícito), proxy declarado, node en solo lectura y medido separado del criterio de cancha', /NO frenes por lo que falte/.test(pB) && /SUPUESTO explícito/.test(pB) && /PROXY declarado/.test(pB) && /node en solo lectura/.test(pB) && /SEPARÁ SIEMPRE lo medido/.test(pB) && /"criterioCancha"/.test(pB) && /"supuestos":\[\{"tipo"/.test(pB) && /Entre 5 y 8 placas/.test(pB));
      instalar(); AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, 'Acá va el borrador: ' + JSON.stringify(BORR_JSON))); };
      const rBor = AGB.armarBorrador({ idea: idB });
      check('borrador · arranca un trabajo «borrador» visible en el estado y devuelve el id', rBor.ok === true && /^borrador-/.test(rBor.trabajo) && rBor.estado.trabajos.some((t) => t.tipo === 'borrador' && t.estado === 'corriendo' && t.idea === idB));
      await espera();
      const iB = ideaDe(idB);
      check('borrador · una respuesta válida llena datos, placas y supuestos', iB.datos.gancho === 'GANCHO_B' && iB.datos.dolor === 'DOLOR_B' && iB.datos.criterioCancha === 'CANCHA_B' && iB.datos.ejercicio.descripcion === 'DESC_B' && iB.datos.placas.length === 4 && iB.datos.placas[0].texto === 'TEXTO_1' && iB.supuestos.length === 2 && iB.supuestos.every((s) => s.estado === 'a-validar' && s.origen === 'borrador') && iB.borrador.modelo === 'sonnet' && !!iB.borrador.cuando && /Borrador armado/.test(iB.historial[iB.historial.length - 1].que));
      check('borrador · NO pisa la consigna, la postura, las referencias ni el formato de la dirección', iB.datos.consigna === antesB.consigna && iB.datos.postura === antesB.postura && JSON.stringify(iB.datos.referencias) === JSON.stringify(antesB.referencias) && iB.datos.formato === antesB.formato);
      check('borrador · el trabajo se cierra «listo» y la idea ya pasa borradorCompleto', AGB.estado().trabajos.find((t) => t.id === rBor.trabajo).estado === 'listo' && AGB.borradorCompleto(iB).ok === true && AGB.estado().ideasHoy.find((x) => x.id === idB).faltaBorrador.length === 0);
      /* rehacer: reemplaza SUS supuestos a validar, conserva los que la dirección ya resolvió y no duplica */
      editarBanco(idB, (i) => { i.supuestos[0].estado = 'validado'; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(Object.assign({}, BORR_JSON, { gancho: 'GANCHO_2', supuestos: [BORR_JSON.supuestos[0], { tipo: 'umbral', que: 'Umbral de muestra', valor: '5 partidos', porQue: 'mínimo' }] }))));
      AGB.armarBorrador({ idea: idB }); await espera();
      const iB2 = ideaDe(idB);
      check('borrador · rehacer: datos nuevos, el supuesto ya validado se conserva, no se duplica y el viejo a validar se reemplaza', iB2.datos.gancho === 'GANCHO_2' && iB2.supuestos.length === 2 && iB2.supuestos[0].estado === 'validado' && iB2.supuestos.some((s) => s.que === 'Umbral de muestra' && s.estado === 'a-validar') && !iB2.supuestos.some((s) => /última pelota/.test(s.que)));
      /* respuestas malas: nota de error, la idea intacta */
      const idMala = idea0('CONSIGNA_MALA'); const datosMala = JSON.stringify(ideaDe(idMala).datos);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, 'esto no es un JSON'));
      const rMala = AGB.armarBorrador({ idea: idMala }); await espera();
      const iMala = ideaDe(idMala), nMala = iMala.notas[iMala.notas.length - 1];
      check('borrador · respuesta ilegible: nota de error en el hilo, el trabajo se cierra con el motivo y la idea no cambia', nMala.error === true && nMala.quien === 'borrador' && nMala.trabajo === rMala.trabajo && /No se armó el borrador: respuesta ilegible/.test(nMala.texto) && JSON.stringify(iMala.datos) === datosMala && !iMala.supuestos && !iMala.borrador && AGB.estado().trabajos.find((t) => t.id === rMala.trabajo).estado === 'error');
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb('sin sesión\nde Claude', ''));
      AGB.armarBorrador({ idea: idMala }); await espera();
      const nErr2 = ideaDe(idMala).notas.slice(-1)[0];
      check('borrador · error del corredor: la nota dice el motivo en una línea y la idea sigue igual', nErr2.error === true && /No se armó el borrador: sin sesión de Claude/.test(nErr2.texto) && JSON.stringify(ideaDe(idMala).datos) === datosMala);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(Object.assign({}, BORR_JSON, { placas: BORR_JSON.placas.slice(0, 2) }))));
      AGB.armarBorrador({ idea: idMala }); await espera();
      check('borrador · con menos de 3 placas no se guardan, y el resto sí; faltan las placas', !(ideaDe(idMala).datos.placas || []).length && ideaDe(idMala).datos.gancho === 'GANCHO_B' && AGB.borradorCompleto(ideaDe(idMala)).faltan.some((f) => /placas/.test(f)));
      const v1 = AGB.validarBorrador({ titulo: 'x'.repeat(500), gancho: 12, placas: Array.from({ length: 20 }, (_, k) => ({ texto: 'p' + k })), supuestos: Array.from({ length: 30 }, (_, k) => ({ tipo: 'inventado', que: 'q' + k })) });
      check('borrador · validarBorrador recorta: título a 160, número a texto, placas a 12 numeradas, supuestos a 15 con tipo válido; vacío → null', v1.datos.titulo.length === 160 && v1.datos.gancho === '12' && v1.datos.placas.length === 12 && v1.datos.placas[11].n === 12 && v1.supuestos.length === 15 && v1.supuestos[0].tipo === 'proxy' && AGB.validarBorrador({}) === null && AGB.validarBorrador([1]) === null && AGB.validarBorrador(null) === null);

      /* 5 · borradorCompleto y las puertas sin borrador */
      const base5 = { datos: JSON.parse(JSON.stringify(BORRADOR_OK)) };
      check('borradorCompleto: con todo, ok y sin faltantes', AGB.borradorCompleto(base5).ok === true && AGB.borradorCompleto(base5).faltan.length === 0);
      const sin = (f) => { const x = JSON.parse(JSON.stringify(base5)); f(x.datos); return AGB.borradorCompleto(x); };
      check('borradorCompleto: cada campo que falta (o es solo espacios) se nombra', ['titulo', 'gancho', 'dolor', 'dato', 'lectura', 'limite'].every((k) => { const r = sin((d) => { d[k] = '   '; }); return !r.ok && r.faltan.length === 1 && r.faltan[0] === k; }) && sin((d) => { d.ejercicio.descripcion = ''; }).faltan[0] === 'ejercicio' && sin((d) => { delete d.ejercicio; }).faltan[0] === 'ejercicio');
      check('borradorCompleto: menos de 3 placas con texto no alcanza (una placa sin texto no cuenta) y no hay placas es un faltante', /placas/.test(sin((d) => { d.placas = d.placas.slice(0, 2); }).faltan[0]) && /placas/.test(sin((d) => { d.placas[2].texto = ''; }).faltan[0]) && /placas/.test(sin((d) => { delete d.placas; }).faltan[0]) && AGB.borradorCompleto({}).ok === false && AGB.borradorCompleto({ datos: {} }).faltan.length === 8);
      const idSin = idea0('CONSIGNA_SIN_BORRADOR'); instalar(); const nLl = llamadas.length;
      const errSin = lanza(() => AGB.puertas({ id: idSin }));
      check('puertas · sin borrador completo: rechaza con «Falta el borrador: …» (qué falta), sin lanzar el corredor ni abrir un trabajo', /^Falta el borrador: .*gancho.*placas/.test(errSin || '') && llamadas.length === nLl && !AGB.estado().trabajos.some((t) => t.tipo === 'puertas' && t.idea === idSin) && ideaDe(idSin).estado === 'nueva');
      check('puertas · la guarda vale también para ideas del corredor (sin origen «direccion»)', (() => { const x = AGB.banco().ideas.find((y) => y.origen !== 'direccion' && y.estado === 'nueva'); return !x || /Falta el borrador/.test(lanza(() => AGB.puertas({ id: x.id })) || ''); })());

      /* 5 bis · formato «historias» (2026-12-08) */
      const idHi = AGB.proponer({ consigna: 'CONSIGNA_HIST sobre el cierre', formato: 'historias', tipoHistoria: 'venta' }).idNueva;
      check('historias · proponer guarda el formato y el tipo; un tipo inválido es un error; con otro formato el tipo no se guarda', ideaDe(idHi).datos.formato === 'historias' && ideaDe(idHi).datos.tipoHistoria === 'venta' && /nutrición, venta o conexión/.test(lanza(() => AGB.proponer({ consigna: 'x', formato: 'historias', tipoHistoria: 'humor' })) || '') && !('tipoHistoria' in ideaDe(AGB.proponer({ consigna: 'x', formato: 'carrusel', tipoHistoria: 'venta' }).idNueva).datos) && AGB.proponer({ consigna: 'x', formato: 'historias' }).idNueva !== undefined);
      const iHi = ideaDe(idHi), bHi = AGB.banco(), iCar = ideaDe(idea0('CONSIGNA_CAR_HIST'));
      const pBH = AGB.promptBorrador(bHi, iHi), pBC = AGB.promptBorrador(bHi, iCar);
      check('historias · promptBorrador nombra HISTORIAS_SISTEMA.md y GUIONES_Y_COPY.md, «1 a 6», palabraClave y 1080×1920; el del carrusel no los nombra y sigue con 5 a 8 placas', /HISTORIAS_SISTEMA\.md/.test(pBH) && /GUIONES_Y_COPY\.md/.test(pBH) && /1 a 6/.test(pBH) && /palabraClave/.test(pBH) && /1080×1920/.test(pBH) && /formatoVisual/.test(pBH) && !/HISTORIAS_SISTEMA|palabraClave|1080×1920/.test(pBC) && /Entre 5 y 8 placas/.test(pBC));
      const HIST_JSON = { titulo: 'Titulo H', gancho: 'Gancho H', tipoHistoria: 'conexion', palabraClave: ' plan ', placas: [{ rol: 'gancho', formatoVisual: 'captura', texto: 'H1', visual: 'captura demo' }, { rol: 'inventado', formatoVisual: 'hologram', texto: 'H2' }], supuestos: [] };
      const vH = AGB.validarBorrador(HIST_JSON, iHi);
      check('historias · validarBorrador: palabra clave en mayúsculas, tipo de la lista, 1 historia alcanza, rol/formato desconocidos se normalizan; sin la idea de historias no se guarda nada de eso', vH.datos.palabraClave === 'PLAN' && vH.datos.tipoHistoria === 'conexion' && vH.datos.placas.length === 2 && vH.datos.placas[0].formatoVisual === 'captura' && vH.datos.placas[1].rol === '' && vH.datos.placas[1].formatoVisual === '' && AGB.validarBorrador({ palabraClave: 'DOS PALABRAS', tipoHistoria: 'venta', placas: [{ texto: 'a' }] }, iHi).datos.palabraClave === undefined && AGB.validarBorrador({ palabraClave: 'PLAN', gancho: 'g', placas: [{ texto: 'a' }] }, iCar).datos.palabraClave === undefined && AGB.validarBorrador({ gancho: 'g', placas: Array.from({ length: 9 }, (_, k) => ({ texto: 't' + k })) }, iHi).datos.placas.length === 6);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(HIST_JSON)));
      AGB.armarBorrador({ idea: idHi }); await espera();
      const iHi2 = ideaDe(idHi);
      check('historias · armarBorrador guarda palabraClave normalizada y placas; el tipo que eligió la dirección no lo pisa el agente; con 1 historia + palabra + tipo el borrador pasa', iHi2.datos.palabraClave === 'PLAN' && iHi2.datos.tipoHistoria === 'venta' && iHi2.datos.placas.length === 2 && AGB.borradorCompleto(iHi2).ok === true);
      const sinH = (f) => { const x = JSON.parse(JSON.stringify(iHi2)); f(x.datos); return AGB.borradorCompleto(x); };
      check('historias · borradorCompleto: falla sin palabra clave, sin tipo o sin historias con texto; NO exige ejercicio ni dolor/dato/lectura/límite en venta y conexión', sinH((d) => { d.palabraClave = ''; }).faltan.join() === 'palabraClave' && sinH((d) => { delete d.tipoHistoria; }).faltan.join() === 'tipoHistoria' && /historias/.test(sinH((d) => { d.placas = [{ texto: ' ' }]; }).faltan[0]) && AGB.borradorCompleto({ datos: { formato: 'historias', titulo: 't', palabraClave: 'X1', tipoHistoria: 'conexion', placas: [{ texto: 'a' }] } }).ok === true && sinH((d) => { d.tipoHistoria = 'nutricion'; }).faltan.join() === 'dato,lectura,limite' && AGB.borradorCompleto({ datos: { formato: 'historias', titulo: 't', palabraClave: 'X1', tipoHistoria: 'nutricion', dato: 'd', lectura: 'l', limite: 'm', placas: [{ texto: 'a' }] } }).ok === true);
      check('historias · un carrusel con 1 placa sigue sin pasar y exige lo de siempre (ejercicio, 8 faltantes en vacío)', AGB.borradorCompleto({ datos: Object.assign({}, BORRADOR_OK, { placas: [BORRADOR_OK.placas[0]] }) }).ok === false && /placas/.test(AGB.borradorCompleto({ datos: Object.assign({}, BORRADOR_OK, { placas: [BORRADOR_OK.placas[0]] }) }).faltan[0]) && AGB.borradorCompleto({ datos: {} }).faltan.length === 8);
      const argPu = { desde: 'P1', obligatorios: ['contenido/memoria/MEMORIA_CONTENIDO.md'], aCorrer: AGB.ORDEN_PUERTAS, yaAprobadas: [], previas: {}, ficha: 'f.md' };
      const pPH = AGB.promptPuertas(bHi, iHi2, idHi, argPu), pPC = AGB.promptPuertas(bHi, iCar, iCar.id, argPu);
      const conVideo = JSON.parse(JSON.stringify(iHi2)); conVideo.datos.placas[0].formatoVisual = 'video';
      check('historias · promptPuertas: el texto de P8 deja la condición («solo si alguna historia tiene formatoVisual "video"») al agente, la marca [video] de la historia llega al prompt, y el aviso a P2/P6/P7 solo está en historias', /P8 mkt-editor-video \(solo si alguna historia tiene formatoVisual "video"/.test(pPH) && /AVISO PARA P2, P6 y P7/.test(pPH) && /HISTORIAS_SISTEMA\.md/.test(pPH) && /tope de 3 puntos de venta por semana/.test(pPH) && /sin link comercial/.test(pPH) && /P8 mkt-editor-video \(solo si es reel\)/.test(pPC) && !/AVISO PARA P2/.test(pPC) && /\[video/.test(AGB.promptPuertas(bHi, conVideo, idHi, argPu)) && !/\[video/.test(pPH));
      const pPrH = AGB.promptProducir(bHi, iHi2), pPrC = AGB.promptProducir(bHi, iCar);
      check('historias · promptProducir pide placas de 1080×1920 y no las de 1080×1350 del carrusel; el del carrusel sigue en 1080x1350', /FORMATO HISTORIAS/.test(pPrH) && /1080×1920/.test(pPrH) && /no 1080x1350/.test(pPrH) && !/FORMATO HISTORIAS|1080×1920/.test(pPrC) && /1080x1350/.test(pPrC));
      const pVH = AGB.promptVideo(bHi, iHi2), pVC = AGB.promptVideo(bHi, iCar);
      check('historias · promptVideo: clips de hasta 15 s por historia en 1080×1920 y sin versión feed; el del carrusel conserva reel + feed 1080×1350', /hasta 15 s por cada historia/.test(pVH) && /1080×1920/.test(pVH) && !/1080×1350/.test(pVH) && /1080×1350/.test(pVC) && !/15 s/.test(pVC));

      /* 5 ter · historias, vuelta 2 */
      const ideaTipos = (f, t) => AGB.proponer({ consigna: 'x', formato: f, tipoHistoria: t });
      const idNut = ideaTipos('historias', 'Nutrición').idNueva, idCon = ideaTipos('historias', ' CONEXIÓN ').idNueva, idCarRaro = lanza(() => ideaTipos('carrusel', 'humor'));
      check('historias · proponer normaliza tildes y mayúsculas del tipo; con otro formato un tipo raro no tira error y se ignora', ideaDe(idNut).datos.tipoHistoria === 'nutricion' && ideaDe(idCon).datos.tipoHistoria === 'conexion' && idCarRaro === null && /nutrición, venta o conexión/.test(lanza(() => ideaTipos('historias', 'humor')) || ''));
      const idRec = AGB.proponer({ consigna: 'CONS_REC', formato: 'historias', tipoHistoria: 'conexion' }).idNueva;
      const ochoH = Object.assign({}, HIST_JSON, { palabraClave: '', placas: Array.from({ length: 8 }, (_, k) => ({ rol: 'desarrollo', formatoVisual: 'texto', texto: 'H' + k })) });
      check('historias · validarBorrador marca historiasRecortadas solo cuando hay más de 6', AGB.validarBorrador(ochoH, ideaDe(idRec)).historiasRecortadas === 8 && AGB.validarBorrador(ochoH, ideaDe(idRec)).datos.placas.length === 6 && AGB.validarBorrador(Object.assign({}, ochoH, { placas: ochoH.placas.slice(0, 6) }), ideaDe(idRec)).historiasRecortadas === undefined);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(ochoH)));
      AGB.armarBorrador({ idea: idRec }); await espera();
      const iRec = ideaDe(idRec);
      check('historias · con 8 historias se conservan las 6 primeras y queda una nota visible en el hilo y en el historial', iRec.datos.placas.length === 6 && iRec.datos.placas[5].texto === 'H5' && iRec.notas.some((n) => n.quien === 'borrador' && /El agente mandó 8 historias; se conservaron las 6 primeras/.test(n.texto)) && /se conservaron las 6 primeras/.test(iRec.historial[iRec.historial.length - 1].que));
      check('historias · sin palabra clave el borrador queda incompleto', AGB.borradorCompleto(iRec).faltan.join() === 'palabraClave');
      AGB.accion({ id: idRec, accion: 'editar', cambios: { palabraClave: ' plan ', tipoHistoria: 'Nutrición' } });
      const iEd = ideaDe(idRec);
      check('historias · «editar» acepta palabraClave (normalizada) y tipoHistoria (sin tildes) y el borrador pasa a completo (nutrición pide dato, lectura y límite)', iEd.datos.palabraClave === 'PLAN' && iEd.datos.tipoHistoria === 'nutricion' && AGB.borradorCompleto(iEd).faltan.join() === 'dato,lectura,limite');
      const rIgn = AGB.accion({ id: idRec, accion: 'editar', cambios: { palabraClave: 'dos palabras', tipoHistoria: 'humor' } });
      check('historias · editar devuelve «ignorados» con lo que descartó (y no lo devuelve si todo se guardó)', JSON.stringify(rIgn.ignorados) === JSON.stringify(['tipoHistoria', 'palabraClave']) && AGB.accion({ id: idRec, accion: 'editar', cambios: { palabraClave: 'PLAN' } }).ignorados === undefined);
      AGB.accion({ id: idRec, accion: 'editar', cambios: { tipoHistoria: 'venta' } });
      check('historias · editar ignora una palabra clave inválida y un tipo fuera de la lista (no borran lo que había) y acepta el tipo válido; completo con venta', ideaDe(idRec).datos.palabraClave === 'PLAN' && ideaDe(idRec).datos.tipoHistoria === 'venta' && AGB.borradorCompleto(ideaDe(idRec)).ok === true);
      const idCarEd = idea0('CONS_CAR_ED'); AGB.accion({ id: idCarEd, accion: 'editar', cambios: { palabraClave: 'PLAN', tipoHistoria: 'venta' } });
      const rCarEd = AGB.accion({ id: idCarEd, accion: 'editar', cambios: { palabraClave: 'PLAN' } });
      check('historias · en un carrusel editar ignora palabraClave y tipoHistoria (y lo dice en ignorados)', !('palabraClave' in ideaDe(idCarEd).datos) && !('tipoHistoria' in ideaDe(idCarEd).datos) && JSON.stringify(rCarEd.ignorados) === JSON.stringify(['palabraClave']));
      instalar();
      const errVid = lanza(() => AGB.producirVideo({ idea: idRec, confirmar: true }));
      check('historias · producirVideo sin ninguna historia de video: error claro y no se llama al corredor ni se abre trabajo', /Ninguna historia es de video/.test(errVid || '') && llamadas.length === 0 && !AGB.estado().trabajos.some((t) => t.tipo === 'video' && t.idea === idRec));
      editarBanco(idRec, (i) => { i.datos.placas[0].formatoVisual = 'video'; });
      check('historias · con una historia de video producirVideo pasa la guarda (pide confirmar el gasto, sin lanzar nada)', AGB.producirVideo({ idea: idRec }).necesitaConfirmar === true && llamadas.length === 0);

      /* 6 · puertas con tres estados: quién puede frenar (la regla vive en el servidor) */
      const audOk = { faltan: [], agentes: Object.keys(AGB.AGENTES) };
      const fus = (puertas) => AGB.fusionarPuertas({}, 'P1', { puertas }, audOk, 'cuando');
      const f4 = fus({ P1: { estado: 'ok', veredicto: 'v' }, P4: { estado: 'frena', veredicto: 'no cierra', correccion: 'CORR_P4' } });
      check('fusionar: «frena» de P4 se convierte en «supuestos», conserva su corrección como observación y no corta', f4.puertas.P4.estado === 'supuestos' && f4.puertas.P4.observacion === 'CORR_P4' && f4.puertas.P4.correccion === 'CORR_P4' && f4.puertas.P4.frenoConvertido === true && f4.frenaEn === '');
      const fs35 = fus({ P3: { estado: 'frena', veredicto: 'número inventado' }, P5: { estado: 'frena', veredicto: 'privacidad' } });
      check('fusionar: «frena» de P3 y de P5 se mantienen cada uno donde corta; frenaEn es la primera', fs35.puertas.P3.estado === 'frena' && fs35.frenaEn === 'P3' && fus({ P5: { estado: 'frena' } }).puertas.P5.estado === 'frena' && fus({ P5: { estado: 'frena' } }).frenaEn === 'P5');
      const fCorte = fus({ P1: { estado: 'ok' }, P3: { estado: 'frena', veredicto: 'inventado' }, P4: { estado: 'ok' }, P5: { estado: 'frena' }, P6: { estado: 'supuestos', supuestos: [{ que: 'Tarde' }] } });
      check('fusionar: se corta en el primer «frena»: las puertas posteriores de esta corrida no se guardan ni suman supuestos', fCorte.frenaEn === 'P3' && Object.keys(fCorte.puertas).join() === 'P1,P3' && fCorte.supuestos.length === 0 && !fCorte.puertas.P5);
      check('fusionar: de P1 a P10 solo P3 y P5 conservan el «frena» (las otras ocho pasan a «supuestos»)', AGB.ORDEN_PUERTAS.every((k) => { const r = fus({ [k]: { estado: 'frena', correccion: 'c' } }).puertas[k]; return (k === 'P3' || k === 'P5') ? r.estado === 'frena' : r.estado === 'supuestos'; }));
      const fSup = fus({ P6: { estado: 'supuestos', veredicto: 'v', correccion: 'OBS6', supuestos: [{ tipo: 'fuente', que: 'Fuente pública', valor: 'tabla', porQue: 'p' }] }, P7: { estado: 'ok' } });
      check('fusionar: «supuestos» no corta el recorrido (la P7 siguiente se conserva), lleva su observación y sus supuestos van con origen de la puerta', fSup.frenaEn === '' && fSup.puertas.P6.estado === 'supuestos' && fSup.puertas.P6.observacion === 'OBS6' && fSup.puertas.P7.estado === 'ok' && fSup.supuestos.length === 1 && fSup.supuestos[0].origen === 'P6' && fSup.supuestos[0].estado === 'a-validar' && !('supuestos' in fSup.puertas.P6));
      const fDesc = AGB.fusionarPuertas({}, 'P1', { puertas: { P6: { estado: 'supuestos', supuestos: [{ que: 'No cuenta' }] } } }, { faltan: ['x.md'], agentes: [] }, 'c');
      check('fusionar: una puerta descartada (no abrió los archivos o no llamó a su agente) queda «sin-revisar» y sus supuestos no entran', fDesc.puertas.P6.estado === 'sin-revisar' && fDesc.supuestos.length === 0 && AGB.fusionarPuertas({}, 'P1', { puertas: { P6: { estado: 'ok' } } }, { faltan: [], agentes: [] }, 'c').puertas.P6.estado === 'sin-revisar');
      check('fusionar: compatibilidad con respuestas viejas (ok | frena | sin-revisar) y «desde» conserva las anteriores', fus({ P1: { estado: 'ok' }, P2: { estado: 'sin-revisar', veredicto: 'No corresponde' } }).puertas.P2.estado === 'sin-revisar' && AGB.fusionarPuertas({ P1: { estado: 'ok', veredicto: 'previa' } }, 'P2', { puertas: { P2: { estado: 'frena' } } }, audOk, 'c').puertas.P1.veredicto === 'previa');
      const sums = AGB.sumarSupuestos([{ que: 'Corte de FECHA 10', estado: 'validado' }], [{ que: 'corte de fecha 10!', estado: 'a-validar' }, { que: 'Otro', estado: 'a-validar' }, { que: 'otro' }]);
      check('supuestos: se suman sin duplicar por «que» normalizado y no pisan el estado del que ya estaba', sums.length === 2 && sums[0].estado === 'validado' && sums[1].que === 'Otro');
      check('supuestos: limpiarSupuestos descarta lo que no dice «qué», recorta y deja origen y estado', AGB.limpiarSupuestos([{ que: '' }, null, 'x', { que: 'ok', valor: 5, tipo: 'corte' }], 'P3').length === 1 && AGB.limpiarSupuestos([{ que: 'ok', valor: 5, tipo: 'corte' }], 'P3')[0].valor === '5' && AGB.limpiarSupuestos('no lista') .length === 0);
      /* de punta a punta: las puertas guardan supuestos en la idea y el recorrido sigue */
      const idE = idea0('CONSIGNA_E2E'); conBorrador(idE); instalar();
      fnPuertas({ P1: { estado: 'ok', veredicto: 'v1' }, P2: { estado: 'ok', veredicto: 'v2' }, P3: { estado: 'supuestos', veredicto: 'v3', supuestos: [{ tipo: 'corte', que: 'Corte al 15 de noviembre', valor: '15/11', porQue: 'último dato' }] }, P4: { estado: 'frena', veredicto: 'no cierra', correccion: 'CORR_P4', supuestos: [{ tipo: 'umbral', que: 'corte al 15 de NOVIEMBRE', valor: 'x', porQue: 'repetido' }] } });
      AGB.puertas({ id: idE }); await espera();
      const iE = ideaDe(idE);
      check('puertas · de punta a punta: P3 con supuestos, P4 que «frena» pasa a supuestos, nada frena y los supuestos se suman a la idea sin duplicar', iE.puertas.P3.estado === 'supuestos' && iE.puertas.P4.estado === 'supuestos' && iE.puertas.P4.observacion === 'CORR_P4' && iE.frenaEn === '' && iE.supuestos.length === 1 && iE.supuestos[0].origen === 'P3' && /Ninguna puerta frenó/.test(iE.historial[iE.historial.length - 1].que));
      fnPuertas({ P5: { estado: 'frena', veredicto: 'tono negativo hacia un club', correccion: 'sacar' } });
      const nE = llamadas.length;
      AGB.puertas({ id: idE, desde: 'P5', forzar: true }); await espera();
      check('puertas · una puerta en «supuestos» no impide arrancar desde la siguiente; P5 sí frena', llamadas.length === nE + 1 && ideaDe(idE).frenaEn === 'P5' && ideaDe(idE).puertas.P4.estado === 'supuestos');
      check('puertas · «desde» sigue exigiendo ok o supuestos en las anteriores', /no está en «ok» ni «supuestos»/.test(lanza(() => AGB.puertas({ id: idE, desde: 'P7', forzar: true })) || ''));

      /* 7 · la huella */
      const idH = idea0('CONSIGNA_HUELLA'); conBorrador(idH);
      const hu = () => AGB.huella(AGB.banco(), ideaDe(idH));
      let h0 = hu();
      check('huella: es un sha1 y es igual tras releer el banco', /^[0-9a-f]{40}$/.test(h0) && hu() === h0 && AGB.huella(AGB.banco(), ideaDe(idH)) === h0);
      editarBanco(idH, (i) => { i.datos = Object.fromEntries(Object.entries(i.datos).reverse()); });
      check('huella: no depende del orden de las claves', hu() === h0);
      check('huella: una nota de agente o de error no la cambian (no son de la dirección)', (() => { editarBanco(idH, (i) => { i.notas.push({ quien: 'mkt-cmo', texto: 'respuesta de agente' }, { quien: 'dirección', error: true, texto: 'No respondió' }); }); return hu() === h0; })());
      AGB.accion({ id: idH, accion: 'nota', texto: 'una nota' });
      check('huella: una nota NUEVA de la dirección la cambia (entra al prompt de las puertas)', hu() !== h0);
      h0 = hu();
      AGB.accion({ id: idH, accion: 'editar', cambios: { dolor: 'DOLOR EDITADO' } });
      const h1 = hu();
      check('huella: cambia al editar un campo de la idea', h1 !== h0);
      const regla = AGB.estado().criterio.reglas.find((r) => r.activa);
      AGB.criterio({ accion: 'desactivar', id: regla.id }); const h2 = hu();
      AGB.criterio({ accion: 'activar', id: regla.id }); const h3 = hu();
      check('huella: cambia al desactivar una regla del criterio y vuelve al activarla', h2 !== h1 && h3 === h1);
      editarBanco(idH, (i) => { i.supuestos = [{ que: 'S', valor: '1', estado: 'a-validar' }]; }); const h4 = hu();
      editarBanco(idH, (i) => { i.supuestos[0].estado = 'validado'; }); const h5 = hu();
      editarBanco(idH, (i) => { i.supuestos[0].valor = '2'; }); const h6 = hu();
      check('huella: cambia con un supuesto nuevo, con su estado y con su valor', h4 !== h1 && h5 !== h4 && h6 !== h5);
      editarBanco(idH, (i) => { i.pieza = { producida: '2026-11-28T10:00:00Z', archivos: [] }; });
      check('huella: cambia cuando se produjo la pieza', hu() !== h6);
      editarBanco(idH, (i) => { delete i.pieza; i.supuestos = []; });
      /* las puertas: se rechazan sin cambios y aceptan con «forzar» */
      instalar(); fnPuertas(Object.assign(Object.fromEntries(AGB.ORDEN_PUERTAS.map((k) => [k, { estado: 'ok', veredicto: 'v' }])), { P2: { estado: 'supuestos', veredicto: 'v', supuestos: [{ que: 'Supuesto de la puerta', valor: '1', tipo: 'umbral', porQue: 'p' }] } }));
      check('huella: antes de la primera revisión no hay huellaPuertas y la idea no figura «sin cambios»', !ideaDe(idH).huellaPuertas && AGB.estado().ideasHoy.find((x) => x.id === idH).sinCambios === false);
      AGB.puertas({ id: idH }); await espera();
      const eH = AGB.estado().ideasHoy.concat(AGB.estado().enCurso).find((x) => x.id === idH);
      check('huella: al terminar una corrida sin error se guarda huellaPuertas (con los supuestos de las puertas ya sumados) y estado() expone sinCambios', ideaDe(idH).huellaPuertas === hu() && eH.sinCambios === true && ideaDe(idH).supuestos.length === 1);
      const nH = llamadas.length;
      const errH = lanza(() => AGB.puertas({ id: idH }));
      check('puertas · sin cambios desde la última revisión: rechaza sin lanzar el corredor', /Sin cambios desde la última revisión/.test(errH || '') && llamadas.length === nH);
      AGB.puertas({ id: idH, forzar: true }); await espera();
      check('puertas · con {forzar: true} vuelve a correr aunque no haya cambios', llamadas.length === nH + 1);
      AGB.accion({ id: idH, accion: 'editar', cambios: { lectura: 'LECTURA NUEVA' } });
      check('puertas · tras editar la idea, estado() la marca con cambios y se acepta otra revisión sin forzar', AGB.estado().enCurso.find((x) => x.id === idH).sinCambios === false && lanza(() => AGB.puertas({ id: idH })) === null);
      await espera();
      /* una corrida con error o descartada NO cuenta como revisión */
      const idHe = idea0('CONSIGNA_HUELLA_ERROR'); conBorrador(idHe);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb('se cayó', '', {}));
      AGB.puertas({ id: idHe }); await espera();
      check('huella: una corrida con error no guarda huellaPuertas (se puede volver a pedir sin forzar)', !ideaDe(idHe).huellaPuertas && lanza(() => { AGB.puertas({ id: idHe }); }) === null);
      await espera();
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify({ puertas: { P1: { estado: 'ok' } } }), { herramientas: [], turnos: 1 }));
      AGB.puertas({ id: idHe, forzar: true }); await espera();
      check('huella: una corrida descartada (no abrió los archivos) tampoco la guarda', !ideaDe(idHe).huellaPuertas);

      /* 8 · una tarea pesada por idea */
      const idP1 = idea0('CONSIGNA_PESADA_1'), idP2 = idea0('CONSIGNA_PESADA_2'); conBorrador(idP1); conBorrador(idP2);

      const cbsP = []; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); cbsP.push(cb); };
      instalar(); AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); cbsP.push(cb); };
      const rP = AGB.armarBorrador({ idea: idP1 }); const nP = llamadas.length; editarBanco(idP1, (i) => { i.estado = 'aprobada'; });
      const msgP = [() => AGB.puertas({ id: idP1 }), () => AGB.puertas({ id: idP1, forzar: true }), () => AGB.producir({ id: idP1 }), () => AGB.armarBorrador({ idea: idP1 })].map(lanza);
      check('una tarea pesada por idea: con un borrador corriendo, puertas, producir y otro borrador se rechazan sin lanzar nada', msgP.every((m) => !!m) && /Ya hay una tarea corriendo en esta idea/.test(msgP[0]) && /Ya hay una tarea corriendo en esta idea/.test(msgP[2]) && /Ya se está armando/.test(msgP[3]) && llamadas.length === nP);
      check('una tarea pesada por idea: otra idea sí puede arrancar su borrador al mismo tiempo', lanza(() => AGB.armarBorrador({ idea: idP2 })) === null && llamadas.length === nP + 1);
      cbsP[0](null, JSON.stringify(BORR_JSON)); cbsP[1](null, JSON.stringify(BORR_JSON));
      check('una tarea pesada por idea: al terminar el trabajo la idea queda libre otra vez', lanza(() => AGB.puertas({ id: idP1 })) === null);
      check('una tarea pesada por idea: con puertas corriendo se rechazan borrador y producir', /Ya hay una tarea corriendo/.test(lanza(() => AGB.armarBorrador({ idea: idP1 })) || '') && /Ya hay una tarea corriendo/.test(lanza(() => AGB.producir({ id: idP1 })) || '') && /ya están revisando/.test(lanza(() => AGB.puertas({ id: idP1, forzar: true })) || ''));
      cbsP[2](null, JSON.stringify({ puertas: {} }), { herramientas: [] });
      check('una tarea pesada por idea: un pedido a un agente (chat) NO cuenta como pesada', (() => { instalar(); AGB.corredor.fn = (prompt, op, cb) => { cbsP.push(cb); }; AGB.armarBorrador({ idea: idP2 }); return lanza(() => AGB.hablarConAgente({ idea: idP2, agente: 'mkt-cmo', texto: 'hola' })) === null; })());
      instalar();

      /* 9 · vuelta 2: lista blanca de modelo y esfuerzo */
      const aM = AGB.argumentosClaude({ modelo: 'opus & calc', esfuerzo: 'high; rm' }, 'win32', false);
      const vM = (a, k) => a[a.indexOf(k) + 1];
      check('modelos: argumentosClaude con valores fuera de lista cae al default (nada de «opus & calc» a la línea de comandos)', vM(aM, '--model') === 'sonnet' && vM(aM, '--effort') === 'medium' && !aM.some((x) => /[&;]/.test(x.replace(/"[^"]*"/, ''))) && vM(AGB.argumentosClaude({ modelo: 'opus', esfuerzo: 'high' }, 'linux', false), '--effort') === 'high' && vM(AGB.argumentosClaude({ modelo: 'haiku' }, 'linux', false), '--model') === 'haiku');
      check('modelos: MODELOS ya no trae «formato» (ninguna tarea lo usa)', !('formato' in AGB.MODELOS));

      /* huella de lanzamiento: un cambio DURANTE la corrida no puede dar «sin cambios» */
      const idL = idea0('CONSIGNA_LANZ'); conBorrador(idL); instalar();
      AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); editarBanco(idL, (x) => { x.datos.lectura = 'EDITADA_EN_CORRIDA'; }); /* directo al banco: AGB.accion editar ya no se acepta con una tarea corriendo */ setImmediate(() => cb(null, JSON.stringify({ puertas: { P1: { estado: 'ok', veredicto: 'v' } }, frenaEn: '', resumen: 'R' }), infoBuena)); };
      AGB.puertas({ id: idL }); await espera();
      check('huella: un cambio durante la corrida (aplicarCambios/edición) no guarda la huella y la idea queda con cambios', !ideaDe(idL).huellaPuertas && AGB.estado().ideasHoy.concat(AGB.estado().enCurso).find((x) => x.id === idL).sinCambios === false && lanza(() => { AGB.puertas({ id: idL }); }) === null);
      await espera();

      /* resumenIdea: gancho, criterio de cancha, placas y supuestos llegan a las puertas y al rehacer */
      const idR = idea0('CONSIGNA_RESUMEN'); instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(BORR_JSON)));
      AGB.armarBorrador({ idea: idR }); await espera();
      const bR = AGB.banco(), iR = ideaDe(idR);
      const pRp = AGB.promptPuertas(bR, iR, idR, { desde: 'P1', obligatorios: [], aCorrer: ['P1'], yaAprobadas: [], previas: {}, ficha: 'f.md' }), pRb = AGB.promptBorrador(bR, iR);
      const tiene = (p) => /Gancho: GANCHO_B/.test(p) && /Criterio de cancha: CANCHA_B/.test(p) && /Placas:/.test(p) && /2 · evidencia · P2 · TEXTO_2/.test(p) && /Supuestos:/.test(p) && /corte · Corte a la fecha 10 · fecha 10 · a-validar/.test(p);
      check('resumenIdea: el prompt de puertas y el de «Rehacer borrador» llevan gancho, criterio de cancha, placas y supuestos', tiene(pRp) && tiene(pRb));

      /* el corte en el primer «frena», dicho en el prompt */
      check('puertas · prompt: pide cortar en el primer «frena» y no correr las siguientes', /CORTE en el primer «frena»|CORTA en el primer «frena»/.test(pRp) && /cortá ahí y no corras las siguientes/.test(pRp));

      /* ejercicio: las subclaves vacías no pisan lo que ya había */
      const idF = idea0('CONSIGNA_FORMATO'); conBorrador(idF); editarBanco(idF, (i) => { i.datos.ejercicio = { formato: 'juego completo', variable: 'VAR_VIEJA', descripcion: 'DESC_VIEJA' }; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(Object.assign({}, BORR_JSON, { ejercicio: { formato: '', variable: '', descripcion: 'DESC_NUEVA' } }))));
      AGB.armarBorrador({ idea: idF }); await espera();
      const eF = ideaDe(idF).datos.ejercicio;
      check('borrador · rehacer con formato y variable vacíos conserva los que había y pisa la descripción', eF.formato === 'juego completo' && eF.variable === 'VAR_VIEJA' && eF.descripcion === 'DESC_NUEVA');

      /* respuesta parcial: no es «Borrador armado» */
      const idI = idea0('CONSIGNA_INCOMPLETO');
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(Object.assign({}, BORR_JSON, { placas: BORR_JSON.placas.slice(0, 2) }))));
      const rI = AGB.armarBorrador({ idea: idI }); await espera();
      const tI = AGB.estado().trabajos.find((t) => t.id === rI.trabajo), hI = ideaDe(idI).historial.slice(-1)[0].que;
      check('borrador · respuesta parcial: el trabajo cierra «Borrador incompleto: faltan …» (en error) y el historial lo dice, no «Borrador armado»', tI.estado === 'error' && /^Borrador incompleto: faltan .*placas/.test(tI.error) && /^Borrador incompleto: faltan/.test(hI) && !/Borrador armado/.test(hI) && ideaDe(idI).datos.gancho === 'GANCHO_B');
      /* vuelta 3 · 1 · la huella no se guarda si quedó una puerta sin dictamen */
      const todasOk = (extra) => Object.assign(Object.fromEntries(AGB.ORDEN_PUERTAS.map((k) => [k, { estado: 'ok', veredicto: 'v' }])), extra || {});
      const idS = idea0('CONSIGNA_SIN_DICTAMEN'); conBorrador(idS); instalar(); fnPuertas(todasOk({ P6: { estado: 'sin-revisar', veredicto: 'no se pudo' } }));
      AGB.puertas({ id: idS }); await espera();
      check('huella: con P6 sin dictamen no se guarda huellaPuertas, la idea no figura «sin cambios» y se puede rehacer desde P6 sin forzar', !ideaDe(idS).huellaPuertas && AGB.estado().enCurso.concat(AGB.estado().ideasHoy).find((x) => x.id === idS).sinCambios === false && lanza(() => { AGB.puertas({ id: idS, desde: 'P6' }); }) === null);
      await espera();
      const idS2 = idea0('CONSIGNA_PUERTA_AUSENTE'); conBorrador(idS2); instalar(); const sinP6 = todasOk(); delete sinP6.P6; fnPuertas(sinP6);
      AGB.puertas({ id: idS2 }); await espera();
      check('huella: una puerta ausente del JSON (sin frena) tampoco deja guardar la huella', !ideaDe(idS2).huellaPuertas);
      const idS3 = idea0('CONSIGNA_P8_NO_APLICA'); conBorrador(idS3); instalar(); fnPuertas(todasOk({ P8: { estado: 'sin-revisar', veredicto: 'No corresponde: la pieza no es un reel.' } }));
      AGB.puertas({ id: idS3 }); await espera();
      check('huella: P8 «no corresponde» cuenta como dictaminada y la huella sí se guarda', !!ideaDe(idS3).huellaPuertas);
      const idS4 = idea0('CONSIGNA_FRENA_P3'); conBorrador(idS4); instalar(); fnPuertas({ P1: { estado: 'ok', veredicto: 'v' }, P2: { estado: 'ok', veredicto: 'v' }, P3: { estado: 'frena', veredicto: 'inventado', correccion: 'c' } });
      AGB.puertas({ id: idS4 }); await espera();
      check('huella: si frena en P3, las puertas posteriores ausentes no impiden guardar la huella', ideaDe(idS4).frenaEn === 'P3' && !!ideaDe(idS4).huellaPuertas);

      /* 2 y 3 · borrador incompleto: nota en el hilo; < 3 placas no conserva las viejas */
      const idN = idea0('CONSIGNA_NOTA_INCOMPLETO'); conBorrador(idN);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(Object.assign({}, BORR_JSON, { placas: BORR_JSON.placas.slice(0, 2) }))));
      AGB.armarBorrador({ idea: idN }); await espera();
      const nN = ideaDe(idN).notas.filter((n) => n.quien === 'borrador').slice(-1)[0];
      check('borrador incompleto: queda una nota {quien:borrador, error:true} «Borrador incompleto: faltan …» en el hilo', !!nN && nN.error === true && /^Borrador incompleto: faltan .*placas/.test(nN.texto));
      check('borrador con < 3 placas: no conserva las viejas (placas vacías), borradorCompleto falla y la nota avisa que se descartaron', Array.isArray(ideaDe(idN).datos.placas) && ideaDe(idN).datos.placas.length === 0 && AGB.borradorCompleto(ideaDe(idN)).ok === false && /anteriores se descartaron/.test(nN.texto));
      check('validarBorrador: sin placas en la respuesta no toca las viejas; con 3 o más las reemplaza', AGB.validarBorrador({ gancho: 'g' }).datos.placas === undefined && AGB.validarBorrador({ placas: [1, 2, 3].map((n) => ({ texto: 't' + n })) }).datos.placas.length === 3 && AGB.validarBorrador({ gancho: 'g', placas: [{ texto: 'a' }] }).datos.placas.length === 0);

      /* cierre del líder · rehacer el borrador reabre las puertas y no hereda placas viejas */
      const idRP = idea0('CONSIGNA_REHACER_PUERTAS'); conBorrador(idRP);
      editarBanco(idRP, (i) => { i.borrador = { cuando: 'antes', modelo: 'opus' }; i.estado = 'en-curso'; i.puertas = Object.fromEntries(AGB.ORDEN_PUERTAS.map((k) => [k, { estado: 'ok', veredicto: 'v' }])); i.frenaEn = ''; i.huellaPuertas = 'HUELLA_VIEJA'; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(BORR_JSON)));
      AGB.armarBorrador({ idea: idRP }); await espera();
      check('rehacer borrador con puertas dictaminadas: las reabre desde P1 (puertas vacías, sin frenaEn ni huella) y lo dice el historial', Object.keys(ideaDe(idRP).puertas || {}).length === 0 && !ideaDe(idRP).frenaEn && !ideaDe(idRP).huellaPuertas && /reabren desde P1/.test(ideaDe(idRP).historial.map((h) => h.que).join(' ')));
      const idRS = idea0('CONSIGNA_REHACER_SIN_PLACAS'); conBorrador(idRS); editarBanco(idRS, (i) => { i.borrador = { cuando: 'antes', modelo: 'opus' }; });
      const sinPlacas = Object.assign({}, BORR_JSON); delete sinPlacas.placas;
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(sinPlacas)));
      AGB.armarBorrador({ idea: idRS }); await espera();
      const nRS = ideaDe(idRS).notas.filter((n) => n.quien === 'borrador').slice(-1)[0];
      check('rehacer sin placas: no hereda las placas viejas, el borrador queda incompleto y la nota avisa que se descartaron', Array.isArray(ideaDe(idRS).datos.placas) && ideaDe(idRS).datos.placas.length === 0 && AGB.borradorCompleto(ideaDe(idRS)).ok === false && !!nRS && /anteriores se descartaron/.test(nRS.texto));
      /* idea incompleta (sin gancho) con placas y sin borrador previo: no es un rehacer, conserva sus placas */
      const idPri = idea0('CONSIGNA_PRIMER_BORRADOR_SIN_PLACAS'); conBorrador(idPri); editarBanco(idPri, (i) => { delete i.datos.gancho; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(sinPlacas)));
      AGB.armarBorrador({ idea: idPri }); await espera();
      check('primer borrador sin placas sobre una idea incompleta: conserva las placas que ya tenía la idea', ideaDe(idPri).datos.placas.length >= 3);
      /* idea del corredor ya completa, sin borrador previo: cuenta como rehacer y no mezcla sus placas con texto nuevo */
      const idCo = idea0('CONSIGNA_CORREDOR_COMPLETA'); conBorrador(idCo);
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(sinPlacas)));
      AGB.armarBorrador({ idea: idCo }); await espera();
      check('idea ya completa sin borrador previo: un rehacer sin placas tampoco hereda las viejas', ideaDe(idCo).datos.placas.length === 0 && AGB.borradorCompleto(ideaDe(idCo)).ok === false);
      /* el aviso de descarte solo cuando había placas */
      const idSp = idea0('CONSIGNA_SIN_PLACAS_PREVIAS'); conBorrador(idSp); editarBanco(idSp, (i) => { delete i.datos.placas; delete i.datos.gancho; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(Object.assign({}, BORR_JSON, { placas: BORR_JSON.placas.slice(0, 1) }))));
      AGB.armarBorrador({ idea: idSp }); await espera();
      const nSp = ideaDe(idSp).notas.filter((n) => n.quien === 'borrador').slice(-1)[0];
      check('borrador incompleto sobre una idea sin placas: la nota no anuncia un descarte que no pasó', !!nSp && /^Borrador incompleto/.test(nSp.texto) && !/anteriores se descartaron/.test(nSp.texto));
      /* al reabrir las puertas se van los supuestos a validar que pusieron las puertas viejas; los validados quedan */
      const idSu = idea0('CONSIGNA_SUPUESTOS_VIEJOS'); conBorrador(idSu);
      editarBanco(idSu, (i) => { i.borrador = { cuando: 'antes' }; i.estado = 'en-curso'; i.puertas = { P1: { estado: 'ok', veredicto: 'v' }, P3: { estado: 'supuestos', veredicto: 'v' } }; i.supuestos = [{ tipo: 'umbral', que: 'SUP_VIEJO_P3', valor: 'x', estado: 'a-validar', origen: 'P3' }, { tipo: 'corte', que: 'SUP_VALIDADO_P3', valor: 'y', estado: 'validado', origen: 'P3' }]; });
      instalar(); AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify(BORR_JSON)));
      AGB.armarBorrador({ idea: idSu }); await espera();
      const qSu = ideaDe(idSu).supuestos.map((s) => s.que).join('|');
      check('reabrir puertas: se descartan los supuestos a validar de las puertas viejas y se conservan los validados', !/SUP_VIEJO_P3/.test(qSu) && /SUP_VALIDADO_P3/.test(qSu));
      /* huella: agente no llamado y corrida desde P6 con previas copiadas */
      const idNL = idea0('CONSIGNA_AGENTE_NO_LLAMADO'); conBorrador(idNL); instalar();
      const infoSinP6 = { herramientas: infoBuena.herramientas.filter((h) => !(h.nombre === 'Agent' && h.entrada.subagent_type === 'mkt-copywriter')), turnos: 3 };
      AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, JSON.stringify({ puertas: todasOk(), frenaEn: '', resumen: 'R' }), infoSinP6)); };
      AGB.puertas({ id: idNL }); await espera();
      check('huella: si no se llamó al agente de una puerta (queda descartada) no se guarda', ideaDe(idNL).puertas.P6.estado === 'sin-revisar' && !!ideaDe(idNL).puertas.P6.veredictoDescartado && !ideaDe(idNL).huellaPuertas);
      const idD6 = idea0('CONSIGNA_DESDE_P6'); conBorrador(idD6);
      editarBanco(idD6, (i) => { i.estado = 'en-curso'; i.puertas = Object.fromEntries(['P1', 'P2', 'P3', 'P4', 'P5'].map((k) => [k, { estado: 'ok', veredicto: 'v' }])); });
      instalar(); fnPuertas(Object.fromEntries(['P6', 'P7', 'P8', 'P9', 'P10'].map((k) => [k, { estado: 'ok', veredicto: 'v' }])));
      AGB.puertas({ id: idD6, desde: 'P6' }); await espera();
      check('huella: una corrida desde P6 con las previas copiadas y todo dictaminado sí guarda la huella', !!ideaDe(idD6).huellaPuertas && ideaDe(idD6).puertas.P1.estado === 'ok');

      /* 4 · armarBorrador rechaza ideas aprobadas o descartadas */
      const idAp = idea0('CONSIGNA_APROBADA'), idDe = idea0('CONSIGNA_DESCARTADA'); editarBanco(idAp, (i) => { i.estado = 'aprobada'; }); editarBanco(idDe, (i) => { i.estado = 'descartada'; });
      instalar(); const nAp = llamadas.length;
      const mAp = lanza(() => AGB.armarBorrador({ idea: idAp })), mDe = lanza(() => AGB.armarBorrador({ idea: idDe }));
      check('armarBorrador: rechaza una idea aprobada y una descartada, con mensaje claro y sin lanzar el corredor', /idea aprobada/.test(mAp || '') && /idea descartada/.test(mDe || '') && llamadas.length === nAp);

      /* 5 · el consumo anota el modelo y el esfuerzo EFECTIVOS (los de la lista blanca) */
      const ef5 = AGB.modeloYEsfuerzo({ modelo: 'opus & calc', esfuerzo: 'high; rm' }), ef5b = AGB.modeloYEsfuerzo({ modelo: 'opus', esfuerzo: 'high' });
      check('consumo: modeloYEsfuerzo da sonnet/medium para valores fuera de lista y respeta los válidos', ef5.modelo === 'sonnet' && ef5.esfuerzo === 'medium' && ef5b.modelo === 'opus' && ef5b.esfuerzo === 'high' && AGB.modeloYEsfuerzo().modelo === 'sonnet');
      AGB.registrarConsumo('borrador', { usage: {} }, Date.now(), false, ef5.modelo, ef5.esfuerzo);
      const rg5 = fsx.readFileSync(logC, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean).slice(-1)[0];
      check('consumo: con un modelo fuera de lista el log dice sonnet/medium, y lanzarClaude anota lo que devuelve modeloYEsfuerzo (no las opciones crudas)', rg5.modelo === 'sonnet' && rg5.esfuerzo === 'medium' && /const ef = modeloYEsfuerzo\(opciones\);\s*registrarConsumo\([^;]*ef\.modelo, ef\.esfuerzo\)/.test(srcAgB) && !/registrarConsumo\([^;]*opciones && opciones\.modelo/.test(srcAgB));
      instalar();
      }

      /* ===== Referencias de la dirección, perfiles, biblioteca y «Producir video» (2026-12-08) =====
         Todo en la carpeta temporal: sin claude, sin red y sin ffmpeg/ffprobe/yt-dlp reales (los tres pasan por AGB.procesos, que se
         reemplaza; los reales se cambian por funciones que LANZAN, así que un camino que llegue a un binario real hace caer el test). */
      titulo('Agencia · referencias, perfiles, biblioteca y producir video');
      {
      const ideaR = (c) => AGB.proponer({ consigna: c, formato: 'reel' }).idNueva;
      const ideaDeR = (id) => AGB.banco().ideas.find((x) => x.id === id);
      const refsPath = pth.join(dirA, 'agencia', 'referencias.json');
      const refsDisco = () => JSON.parse(fsx.readFileSync(refsPath, 'utf8')).referencias;
      const refDe = (id) => refsDisco().find((r) => r.id === id);
      const abs = (ruta) => pth.resolve(__dirname, ruta);
      const archivosEn = (d) => { const dir = pth.join(dirA, 'agencia', 'referencias', d); try { return fsx.readdirSync(dir).filter((f) => !fsx.statSync(pth.join(dir, f)).isDirectory()); } catch (_) { return []; } };
      const FIRMAS = {
        jpg: Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(32)]), png: Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]),
        gif: Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]), webp: Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(16)]),
        mp4: Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(16)]), mov: Buffer.concat([Buffer.alloc(4), Buffer.from('moov'), Buffer.alloc(24)]),
        webm: Buffer.concat([Buffer.from([0x1A, 0x45, 0xDF, 0xA3]), Buffer.alloc(32)]),
      };
      /* Los procesos externos: falsos. Los reales lanzan si alguien los llama. */
      const llProc = [];
      let modoFF = 'ok', modoYT = 'ok';
      const realLanza = () => { throw new Error('BINARIO_REAL: un test llegó a ffprobe/ffmpeg/yt-dlp de verdad'); };
      AGB.procesos.real = { ffprobe: realLanza, ffmpeg: realLanza, ytdlp: realLanza };
      const enoent = (p) => Object.assign(new Error('spawn ' + p + ' ENOENT'), { code: 'ENOENT' });
      AGB.procesos.ffprobe = (args, op, cb) => { llProc.push({ prog: 'ffprobe', args, op }); setImmediate(() => (modoFF === 'enoent' ? cb(enoent('ffprobe')) : cb(null, '12.5\n', ''))); };
      AGB.procesos.ffmpeg = (args, op, cb) => { llProc.push({ prog: 'ffmpeg', args, op }); setImmediate(() => { if (modoFF === 'enoent') return cb(enoent('ffmpeg')); fsx.writeFileSync(args[args.length - 1], Buffer.from('cuadro')); cb(null, '', ''); }); };
      AGB.procesos.ytdlp = (args, op, cb) => { llProc.push({ prog: 'ytdlp', args, op }); setImmediate(() => { if (modoYT === 'enoent') return cb(enoent('yt-dlp')); if (modoYT === 'error') return cb(new Error('HTTP Error 403: Forbidden')); if (['falso', 'mkv', 'solopart', 'csv', 'pdf'].includes(modoYT)) { const plantilla = args[args.indexOf('-o') + 1]; fsx.writeFileSync(plantilla.replace('%(ext)s', 'mp4.part'), 'x'); fsx.writeFileSync(plantilla.replace('%(ext)s', 'f4v.ytdl'), 'x'); if (modoYT !== 'solopart') fsx.writeFileSync(plantilla.replace('%(ext)s', ({ mkv: 'mkv', csv: 'csv', pdf: 'pdf' })[modoYT] || 'mp4'), Buffer.from(modoYT === 'pdf' ? '%PDF-1.4\nun pdf valido pero no es un video\n' : modoYT === 'csv' ? 'a,b\n1,2\n' : 'esto no es un video de verdad')); return cb(null, '', ''); } fsx.writeFileSync(args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp4'), FIRMAS.mp4); cb(null, '', ''); }); };
      check('referencias · los procesos reales de ffprobe, ffmpeg y yt-dlp lanzan si se llaman (ningún test llega a un binario)', ['ffprobe', 'ffmpeg', 'ytdlp'].every((k) => /BINARIO_REAL/.test(lanza(() => AGB.procesos.real[k]([], {}, () => {})))) && AGB.procesos.ffprobe !== AGB.procesos.real.ffprobe);

      /* 1 · subir: formatos, nombre saneado y firma */
      const idF = ideaR('REFS_FORMATOS');
      const rJpg = AGB.subirReferencia({ destino: idF, nombre: 'Mi Foto ñandú.jpg', buffer: FIRMAS.jpg });
      const refJpg = rJpg.referencia;
      check('subir: un jpg con firma correcta queda en la carpeta de la idea con el nombre saneado (sin tildes ni espacios) y prefijo único', /^[0-9a-f]{6}-Mi-Foto-nandu\.jpg$/.test(refJpg.archivo) && fsx.existsSync(abs(refJpg.ruta)) && refJpg.ruta.includes('/agencia/referencias/' + idF + '/') && refJpg.tipo === 'archivo' && refJpg.mime === 'image/jpeg' && refJpg.bytes === FIRMAS.jpg.length && refJpg.nombre === 'Mi Foto ñandú.jpg' && refJpg.ideas.length === 1 && refJpg.ideas[0] === idF && refJpg.biblioteca === false && refJpg.video === null);
      check('subir: el índice se escribe de forma atómica (referencias.json válido, sin .tmp huérfano) y la respuesta trae el estado de las referencias', refDe(refJpg.id).archivo === refJpg.archivo && !fsx.existsSync(refsPath + '.tmp') && Array.isArray(rJpg.referencias) && Array.isArray(rJpg.perfiles));
      const formatos = [['png', 'png'], ['webp', 'webp'], ['gif', 'gif'], ['jpeg', 'jpg'], ['mov', 'mov'], ['webm', 'webm'], ['mp4', 'mp4']];
      const subidos = formatos.map(([ext, firma]) => lanza(() => AGB.subirReferencia({ destino: idF, nombre: 'ref.' + ext.toUpperCase(), buffer: FIRMAS[firma] })));
      check('subir: png, webp, gif, jpeg, mov, webm y mp4 con su firma correcta se guardan (la extensión no distingue mayúsculas)', subidos.every((x) => x === null) && archivosEn(idF).length === 8);
      await AGB.esperarProcesos();
      const antesArch = archivosEn(idF).length, antesIdx = refsDisco().length;
      const malas = [['png', 'jpg'], ['jpg', 'png'], ['mp4', 'webm'], ['gif', 'webp'], ['webm', 'mp4'], ['mov', 'gif']];
      const rechazos = malas.map(([ext, firma]) => lanza(() => AGB.subirReferencia({ destino: idF, nombre: 'falso.' + ext, buffer: FIRMAS[firma] })));
      check('subir: una extensión válida con la firma de OTRO tipo es un error, y no se escribe nada (ni archivo ni índice)', rechazos.every((m) => /no coincide con la extensión/.test(m || '')) && archivosEn(idF).length === antesArch && refsDisco().length === antesIdx);
      check('subir: un contenido demasiado corto o vacío no pasa', /no coincide/.test(lanza(() => AGB.subirReferencia({ destino: idF, nombre: 'c.jpg', buffer: Buffer.from([0xFF, 0xD8, 0xFF]) }))) && /vacío/.test(lanza(() => AGB.subirReferencia({ destino: idF, nombre: 'v.jpg', buffer: Buffer.alloc(0) }))) && /vacío/.test(lanza(() => AGB.subirReferencia({ destino: idF, nombre: 'v.jpg', buffer: {} }))));
      const nombresMalos = ['../x.jpg', '..\\x.jpg', 'a/b.jpg', 'a\\b.jpg', '/etc/passwd.jpg', '..', 'x..jpg', 'a\u0000b.jpg', '', null];
      check('subir: nombres con «../», con barras (/ o \\), con «..», con NUL o vacíos son un error y no se escribe nada', nombresMalos.every((n) => /Nombre de archivo inválido/.test(lanza(() => AGB.subirReferencia({ destino: idF, nombre: n, buffer: FIRMAS.jpg })) || '')) && archivosEn(idF).length === antesArch);
      check('subir: extensiones fuera de la lista (exe, html, svg, js, sin extensión) son un error', ['a.exe', 'a.html', 'a.svg', 'a.js', 'a', 'a.jpg.exe', 'a.php'].every((n) => /no permitido/.test(lanza(() => AGB.subirReferencia({ destino: idF, nombre: n, buffer: FIRMAS.jpg })) || '')) && archivosEn(idF).length === antesArch);
      const destinosMalos = ['../x', '..', '2026-12-08-inexistente-zzz', 'no-es-una-idea', '', null, undefined, '2026-12-08-p1/../..', '_biblioteca/x', '_BIBLIOTECA'];
      check('subir: un destino inválido o que no existe en el banco es un error y no crea carpetas ni entradas', destinosMalos.every((d) => /Destino inválido|No existe esa idea/.test(lanza(() => AGB.subirReferencia({ destino: d, nombre: 'a.jpg', buffer: FIRMAS.jpg })) || '')) && refsDisco().length === antesIdx && !fsx.existsSync(pth.join(dirA, 'agencia', 'referencias', 'no-es-una-idea')));
      const grande = Buffer.alloc(50 * 1024 * 1024 + 1); FIRMAS.jpg.copy(grande);
      check('subir: más de 50 MB es un error y no se escribe nada', /más de 50 MB/.test(lanza(() => AGB.subirReferencia({ destino: idF, nombre: 'g.jpg', buffer: grande }))) && refsDisco().length === antesIdx && archivosEn(idF).length === antesArch);
      const idLim = ideaR('REFS_LIMITE');
      const diez = Array.from({ length: 10 }, (_, k) => lanza(() => AGB.subirReferencia({ destino: idLim, nombre: 'f' + k + '.jpg', buffer: FIRMAS.jpg })));
      check('subir: diez archivos por idea entran y el undécimo es un error (no se escribe)', diez.every((x) => x === null) && /Máximo 10 archivos/.test(lanza(() => AGB.subirReferencia({ destino: idLim, nombre: 'f11.jpg', buffer: FIRMAS.jpg }))) && archivosEn(idLim).length === 10);

      /* 2 · video: procesando → listo con duración y 6 cuadros; sin ffmpeg la referencia sigue */
      const idV = ideaR('REFS_VIDEO');
      llProc.length = 0;
      const rVid = AGB.subirReferencia({ destino: idV, nombre: 'clip.mp4', buffer: FIRMAS.mp4 });
      check('video: la respuesta llega enseguida con estado «procesando» (el procesamiento corre en segundo plano) y sin cuadros', rVid.referencia.video.estado === 'procesando' && rVid.referencia.video.cuadros.length === 0 && AGB.estadoReferencias().referencias.find((r) => r.id === rVid.referencia.id).video.estado === 'procesando');
      await AGB.esperarProcesos();
      const vListo = refDe(rVid.referencia.id).video;
      check('video: con ffprobe y ffmpeg falsos pasa a «listo» con la duración y 6 cuadros jpg que existen en la carpeta cuadros/', vListo.estado === 'listo' && vListo.duracion === 12.5 && vListo.cuadros.length === 6 && vListo.cuadros.every((c) => fsx.existsSync(c) && /\/cuadros\/[^/]+-[1-6]\.jpg$/.test(c)));
      check('video: una llamada a ffprobe y seis a ffmpeg, con los argumentos como lista y sin shell, repartidas a lo largo de la duración', llProc.filter((x) => x.prog === 'ffprobe').length === 1 && llProc.filter((x) => x.prog === 'ffmpeg').length === 6 && llProc.every((x) => Array.isArray(x.args) && !('shell' in (x.op || {}))) && llProc.filter((x) => x.prog === 'ffmpeg').map((x) => Number(x.args[x.args.indexOf('-ss') + 1])).every((t, k, a) => t > 0 && t < 12.5 && (k === 0 || t > a[k - 1])));
      modoFF = 'enoent';
      const rSin = AGB.subirReferencia({ destino: idV, nombre: 'otro.webm', buffer: FIRMAS.webm });
      await AGB.esperarProcesos();
      check('video: sin ffmpeg (ENOENT) queda «sin-ffmpeg», sin cuadros, y la referencia y su archivo siguen ahí', refDe(rSin.referencia.id).video.estado === 'sin-ffmpeg' && refDe(rSin.referencia.id).video.cuadros.length === 0 && fsx.existsSync(abs(refDe(rSin.referencia.id).ruta)) && AGB.estadoReferencias().ffmpeg === false);
      modoFF = 'ok';
      const idxCortado = JSON.parse(fsx.readFileSync(refsPath, 'utf8'));
      idxCortado.referencias.find((r) => r.id === rVid.referencia.id).video = { estado: 'procesando', duracion: null, cuadros: [], error: '' };
      fsx.writeFileSync(refsPath, JSON.stringify(idxCortado));
      check('video: un «procesando» sin proceso vivo (se reinició el servidor) se muestra como cortado, sin reescribir el índice', AGB.estadoReferencias().referencias.find((r) => r.id === rVid.referencia.id).video.estado === 'error' && refDe(rVid.referencia.id).video.estado === 'procesando');
      idxCortado.referencias.find((r) => r.id === rVid.referencia.id).video = vListo;
      fsx.writeFileSync(refsPath, JSON.stringify(idxCortado));

      /* 3 · links y descarga con yt-dlp */
      const idL = ideaR('REFS_LINKS');
      const rLk = AGB.agregarLink({ destino: idL, url: ' https://example.com/ref?a=1 ', nota: '  qué me gusta  ' });
      check('links: https se guarda (URL normalizada, nota recortada, tipo link, sin archivo) y http también, y una IP pública no se confunde con una privada', rLk.referencia.tipo === 'link' && rLk.referencia.url === 'https://example.com/ref?a=1' && rLk.referencia.nota === 'qué me gusta' && rLk.referencia.ruta === '' && AGB.agregarLink({ destino: idL, url: 'http://example.org/x' }).referencia.tipo === 'link' && AGB.agregarLink({ destino: idL, url: 'http://172.32.0.1/pub' }).referencia.url === 'http://172.32.0.1/pub');
      const urlsMalas = ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'file:///etc/passwd', 'data:text/html,hola', 'ftp://example.com/x', 'http://localhost:3000/x', 'http://LOCALHOST/x', 'http://127.0.0.1/x', 'http://127.1.2.3/x', 'http://0.0.0.0/x', 'http://[::1]/x', 'http://10.0.0.5/x', 'http://192.168.1.10/x', 'http://172.16.0.1/x', 'http://172.20.5.5/x', 'http://172.31.255.254/x', 'http://impresora.local/x', 'http://a.localhost/x', 'http://169.254.169.254/latest', 'http://2130706433/x', 'http://user:pass@example.com/x', 'http://localhost./x', 'http://foo.local./x', 'http://100.64.0.1/', 'http://100.127.255.255/', 'http://0.1.2.3/', 'http://x.internal/', 'no es una url', '', 'https://example.com/' + 'a'.repeat(500)];
      const nIdxL = refsDisco().length;
      check('links: javascript:, file:, data:, ftp:, localhost, 127.*, 0.0.0.0, [::1], 10.*, 192.168.*, 172.16-31.*, *.local, la metadata en la nube, con credenciales, inválidos y de más de 500 caracteres son un error', urlsMalas.every((u) => !!lanza(() => AGB.agregarLink({ destino: idL, url: u }))) && refsDisco().length === nIdxL);
      const idL2 = ideaR('REFS_LINKS_TOPE');
      const dl = Array.from({ length: 10 }, (_, k) => lanza(() => AGB.agregarLink({ destino: idL2, url: 'https://example.com/l' + k })));
      check('links: diez por idea entran y el undécimo es un error', dl.every((x) => x === null) && /Máximo 10 links/.test(lanza(() => AGB.agregarLink({ destino: idL2, url: 'https://example.com/l11' }))));
      llProc.length = 0;
      const idLk = rLk.referencia.id;
      const rDes = AGB.descargarReferencia({ id: idLk });
      check('descargar: deja «bajando» al instante, y un segundo pedido mientras baja es un error (una descarga a la vez por referencia)', rDes.referencias.find((r) => r.id === idLk).descarga.estado === 'bajando' && /Ya se está bajando/.test(lanza(() => AGB.descargarReferencia({ id: idLk }))));
      await AGB.esperarProcesos();
      const yt = llProc.find((x) => x.prog === 'ytdlp');
      check('descargar: llama al yt-dlp falso con la URL DESPUÉS de «--», los topes de tamaño y de playlist, el formato y sin shell', !!yt && yt.args[yt.args.length - 2] === '--' && yt.args[yt.args.length - 1] === 'https://example.com/ref?a=1' && yt.args.includes('--no-playlist') && yt.args[yt.args.indexOf('--max-filesize') + 1] === '200M' && yt.args[yt.args.indexOf('-f') + 1] === 'mp4/best[height<=1080]' && yt.op.timeout === 10 * 60 * 1000 && !('shell' in yt.op) && llProc.filter((x) => x.prog === 'ytdlp').length === 1);
      const dLista = refDe(idLk);
      check('descargar: deja «lista» con la ruta del archivo bajado y, siendo un video, lo procesa igual que una subida (6 cuadros)', dLista.descarga.estado === 'lista' && fsx.existsSync(abs(dLista.descarga.ruta)) && dLista.descarga.ruta.includes('/agencia/referencias/' + idL + '/') && dLista.video.estado === 'listo' && dLista.video.cuadros.length === 6 && dLista.mime === 'video/mp4');
      const idLk2 = AGB.agregarLink({ destino: idL, url: 'https://example.com/otro' }).referencia.id;
      modoYT = 'error'; AGB.descargarReferencia({ id: idLk2 }); await AGB.esperarProcesos();
      check('descargar: si yt-dlp falla queda «error» con el motivo', refDe(idLk2).descarga.estado === 'error' && /HTTP Error 403/.test(refDe(idLk2).descarga.error));
      modoYT = 'enoent'; AGB.descargarReferencia({ id: idLk2 }); await AGB.esperarProcesos();
      check('descargar: sin yt-dlp instalado el error lo dice y se puede reintentar', refDe(idLk2).descarga.estado === 'error' && /yt-dlp no está instalado/.test(refDe(idLk2).descarga.error));
      modoYT = 'ok';
      const ixU = JSON.parse(fsx.readFileSync(refsPath, 'utf8')); ixU.referencias.find((r) => r.id === idLk2).url = 'file:///etc/passwd'; fsx.writeFileSync(refsPath, JSON.stringify(ixU));
      const nAntesU = llProc.length, msgU = lanza(() => AGB.descargarReferencia({ id: idLk2 }));
      ixU.referencias.find((r) => r.id === idLk2).url = 'https://example.com/otro'; fsx.writeFileSync(refsPath, JSON.stringify(ixU));
      check('descargar: solo los links, y un link con URL insegura en el índice no se baja (se vuelve a validar)', /Solo se descargan los links/.test(lanza(() => AGB.descargarReferencia({ id: refJpg.id }))) && /No existe esa referencia/.test(lanza(() => AGB.descargarReferencia({ id: 'r-nada' }))) && !!msgU && llProc.length === nAntesU);

      /* 4 · perfiles */
      fsx.mkdirSync(pth.join(dirA, 'automatizacion'), { recursive: true });
      fsx.writeFileSync(pth.join(dirA, 'automatizacion', 'instagram.js'), "const PERFILES = ['fdf.estadisticas', \"stats.arg\", 'mal usuario!', // 'comentado'\n  'otro_perfil', 'FDF.estadisticas'];\nconst OTRA = ['no_soy_perfil'];\n");
      const pfPath = pth.join(dirA, 'agencia', 'perfiles.json'), pfDisco = () => JSON.parse(fsx.readFileSync(pfPath, 'utf8'));
      const pf0 = AGB.estadoReferencias();
      check('perfiles: sin perfiles.json la lista sale sembrada de instagram.js (solo textos válidos, sin duplicados ni comentarios), marcada porDefecto y SIN escribir el archivo', pf0.perfilesPorDefecto === true && JSON.stringify(pf0.perfiles.map((x) => x.usuario)) === JSON.stringify(['fdf.estadisticas', 'stats.arg', 'otro_perfil']) && !fsx.existsSync(pfPath));
      const pf1 = AGB.perfiles({ accion: 'alta', usuario: '@nuevo.perfil', nota: 'N1' });
      check('perfiles: la primera alta escribe el archivo con la lista completa (siembra + el nuevo, sin el @) y deja de ser «por defecto»', pf1.perfilesPorDefecto === false && pfDisco().perfiles.length === 4 && pfDisco().perfiles[3].usuario === 'nuevo.perfil' && pfDisco().perfiles[3].nota === 'N1' && !!pfDisco().perfiles[3].alta && !!pfDisco().actualizado && pfDisco().perfiles.slice(0, 3).map((x) => x.usuario).join() === 'fdf.estadisticas,stats.arg,otro_perfil');
      check('perfiles: un duplicado (sin distinguir mayúsculas ni el @) es un error', /ya está/.test(lanza(() => AGB.perfiles({ accion: 'alta', usuario: 'NUEVO.perfil' }))) && /ya está/.test(lanza(() => AGB.perfiles({ accion: 'alta', usuario: '@Stats.Arg' }))) && pfDisco().perfiles.length === 4);
      check('perfiles: usuarios inválidos (espacios, símbolos, vacío, más de 30, con «/» o URL) son un error', ['con espacio', 'raro!', '', '@', 'a'.repeat(31), 'a/b', 'https://instagram.com/x', '@@doble', null].every((u) => /Usuario inválido/.test(lanza(() => AGB.perfiles({ accion: 'alta', usuario: u })) || '')) && pfDisco().perfiles.length === 4);
      AGB.perfiles({ accion: 'nota', usuario: 'stats.arg', nota: 'x'.repeat(300) });
      check('perfiles: la nota se actualiza (con tope de 200 caracteres) y una baja saca el perfil', pfDisco().perfiles.find((x) => x.usuario === 'stats.arg').nota.length === 200 && AGB.perfiles({ accion: 'baja', usuario: '@otro_perfil' }).perfiles.length === 3 && pfDisco().perfiles.every((x) => x.usuario !== 'otro_perfil'));
      check('perfiles: baja o nota de uno que no está, y una acción desconocida, son un error', /no está en la lista/.test(lanza(() => AGB.perfiles({ accion: 'baja', usuario: 'noexiste' }))) && /no está en la lista/.test(lanza(() => AGB.perfiles({ accion: 'nota', usuario: 'noexiste', nota: 'x' }))) && /desconocida/.test(lanza(() => AGB.perfiles({ accion: 'volar', usuario: 'stats.arg' }))));
      const rotoP = '{"perfiles": [ rota';
      fsx.writeFileSync(pfPath, rotoP);
      check('perfiles: un perfiles.json roto NO se pisa (alta, baja y lectura dan el error) y el contenido queda intacto', /no se pudo leer/.test(lanza(() => AGB.perfiles({ accion: 'alta', usuario: 'otro.mas' }))) && /no se pudo leer/.test(lanza(() => AGB.estadoReferencias())) && fsx.readFileSync(pfPath, 'utf8') === rotoP);
      check('perfiles: con un perfiles.json roto el tablero no se cae: refs queda en null y errRefs dice el motivo', (() => { const e = AGB.estado(); return e.refs === null && /no se pudo leer/.test(e.errRefs); })());
      fsx.writeFileSync(pfPath, JSON.stringify({ perfiles: [{ usuario: 'stats.arg', nota: '', alta: null }, { usuario: 'fdf.estadisticas', nota: '', alta: null }, { usuario: 'nuevo.perfil', nota: 'N1', alta: null }] }));
      const llenar = Array.from({ length: 57 }, (_, k) => lanza(() => AGB.perfiles({ accion: 'alta', usuario: 'p' + k })));
      check('perfiles: el tope es 60 (el 61 es un error)', llenar.every((x) => x === null) && /Máximo 60/.test(lanza(() => AGB.perfiles({ accion: 'alta', usuario: 'sobra' }))));
      fsx.writeFileSync(pfPath, JSON.stringify({ perfiles: [{ usuario: 'stats.arg', nota: 'NOTA_PERFIL', alta: null }, { usuario: 'nuevo.perfil', nota: '', alta: null }] }));
      const refsBak = fsx.readFileSync(refsPath, 'utf8'), rotoR = 'esto no es json';
      fsx.writeFileSync(refsPath, rotoR);
      check('referencias: un referencias.json roto NO se pisa (subir, link, editar y borrar dan el error) y el contenido queda intacto', [() => AGB.subirReferencia({ destino: idF, nombre: 'z.jpg', buffer: FIRMAS.jpg }), () => AGB.agregarLink({ destino: idL, url: 'https://example.com/z' }), () => AGB.editarReferencia({ id: 'r-x', nota: 'x' }), () => AGB.borrarReferencia({ id: 'r-x' })].every((f) => /no se pudo leer/.test(lanza(f) || '')) && fsx.readFileSync(refsPath, 'utf8') === rotoR && !fsx.existsSync(refsPath + '.tmp') && archivosEn(idF).length === antesArch);
      fsx.writeFileSync(refsPath, '[1,2]');
      check('referencias: un índice con otro formato tampoco se pisa', /no tiene el formato/.test(lanza(() => AGB.estadoReferencias())) && fsx.readFileSync(refsPath, 'utf8') === '[1,2]');
      fsx.writeFileSync(refsPath, refsBak);

      /* 5 · biblioteca: etiquetas, nota, asociar y borrar */
      const rBib = AGB.subirReferencia({ destino: '_biblioteca', nombre: 'estilo.png', buffer: FIRMAS.png }).referencia;
      check('biblioteca: se sube a _biblioteca sin idea, marcada biblioteca', rBib.biblioteca === true && rBib.ideas.length === 0 && rBib.ruta.includes('/agencia/referencias/_biblioteca/') && fsx.existsSync(abs(rBib.ruta)));
      AGB.editarReferencia({ id: rBib.id, etiquetas: ['estilo', 'Ritmo', 'estilo', 'Tipografia'], nota: '  me gusta el ritmo  ' });
      check('biblioteca: las etiquetas válidas se guardan (sin repetir, normalizadas) y la nota se recorta', JSON.stringify(refDe(rBib.id).etiquetas) === JSON.stringify(['estilo', 'ritmo', 'tipografía']) && refDe(rBib.id).nota === 'me gusta el ritmo');
      check('biblioteca: una etiqueta inválida (o que no viene como lista) es un error y no cambia nada', /Etiqueta inválida/.test(lanza(() => AGB.editarReferencia({ id: rBib.id, etiquetas: ['estilo', 'mala'] }))) && /lista/.test(lanza(() => AGB.editarReferencia({ id: rBib.id, etiquetas: 'estilo' }))) && JSON.stringify(refDe(rBib.id).etiquetas) === JSON.stringify(['estilo', 'ritmo', 'tipografía']));
      AGB.editarReferencia({ id: rBib.id, nota: 'n'.repeat(700) });
      check('biblioteca: la nota se recorta a 500 y editar solo la nota no toca las etiquetas', refDe(rBib.id).nota.length === 500 && refDe(rBib.id).etiquetas.length === 3);
      const idAs = ideaR('REFS_ASOCIAR');
      AGB.asociarReferencia({ id: rBib.id, idea: idAs }); AGB.asociarReferencia({ id: rBib.id, idea: idAs });
      check('biblioteca: asociar suma la idea (una sola vez) y la referencia sale entre las de la idea', refDe(rBib.id).ideas.join() === idAs && AGB.estadoReferencias().referencias.filter((r) => r.ideas.includes(idAs)).length === 1);
      AGB.asociarReferencia({ id: rBib.id, idea: idAs, quitar: true });
      check('biblioteca: quitar la saca de la idea y NO borra la referencia ni su archivo', refDe(rBib.id).ideas.length === 0 && fsx.existsSync(abs(rBib.ruta)));
      check('biblioteca: asociar a una idea que no existe o a «_biblioteca», o asociar una que no es de la biblioteca, es un error', /No existe esa idea/.test(lanza(() => AGB.asociarReferencia({ id: rBib.id, idea: '2026-12-08-nadie-zzz' }))) && /Elegí una idea/.test(lanza(() => AGB.asociarReferencia({ id: rBib.id, idea: '_biblioteca' }))) && /Solo se asocian/.test(lanza(() => AGB.asociarReferencia({ id: refJpg.id, idea: idAs }))));
      const idTope = ideaR('REFS_ASOCIAR_TOPE');
      for (let k = 0; k < 10; k++) AGB.subirReferencia({ destino: idTope, nombre: 't' + k + '.jpg', buffer: FIRMAS.jpg });
      check('biblioteca: asociar cuenta para el tope de 10 archivos de la idea', /Máximo 10 archivos/.test(lanza(() => AGB.asociarReferencia({ id: rBib.id, idea: idTope }))) && refDe(rBib.id).ideas.length === 0);
      const sentinela = pth.join(dirA, 'agencia', 'NO_BORRAR.txt'), cuadroFalso = pth.join(dirA, 'agencia', 'NO_BORRAR_CUADRO.txt');
      fsx.writeFileSync(sentinela, 'vivo'); fsx.writeFileSync(cuadroFalso, 'vivo');
      const ixB = JSON.parse(fsx.readFileSync(refsPath, 'utf8')); const rb = ixB.referencias.find((r) => r.id === rBib.id);
      const rutaOriginal = rb.ruta;
      rb.ruta = sentinela.replace(/\\/g, '/'); rb.video = { estado: 'listo', duracion: 1, cuadros: [cuadroFalso.replace(/\\/g, '/'), '../../../etc/passwd'], error: '' };
      fsx.writeFileSync(refsPath, JSON.stringify(ixB));
      AGB.borrarReferencia({ id: rBib.id });
      check('biblioteca: borrar saca la entrada y NUNCA borra fuera de la carpeta de referencias (una ruta y unos cuadros trucados quedan en pie)', !refDe(rBib.id) && fsx.existsSync(sentinela) && fsx.existsSync(cuadroFalso));
      fsx.unlinkSync(abs(rutaOriginal));
      const rBib2 = AGB.subirReferencia({ destino: '_biblioteca', nombre: 'b2.jpg', buffer: FIRMAS.jpg }).referencia, rutaB2 = abs(rBib2.ruta);
      AGB.borrarReferencia({ id: rBib2.id });
      check('biblioteca: borrar una normal elimina la entrada y su archivo; una inexistente es un error', !refDe(rBib2.id) && !fsx.existsSync(rutaB2) && /No existe esa referencia/.test(lanza(() => AGB.borrarReferencia({ id: rBib2.id }))));
      const rVidB = AGB.subirReferencia({ destino: idV, nombre: 'borrame.mp4', buffer: FIRMAS.mp4 }).referencia;
      check('biblioteca: no se borra una referencia mientras se procesa', /Se está procesando/.test(lanza(() => AGB.borrarReferencia({ id: rVidB.id }))));
      await AGB.esperarProcesos();
      const cuadrosB = refDe(rVidB.id).video.cuadros.slice();
      AGB.borrarReferencia({ id: rVidB.id });
      check('biblioteca: borrar un video elimina también sus cuadros', cuadrosB.length === 6 && cuadrosB.every((c) => !fsx.existsSync(c)) && !refDe(rVidB.id));
      const falsas = Array.from({ length: 200 }, (_, k) => ({ id: 'r-f' + k, tipo: 'link', nombre: '', carpeta: '_biblioteca', archivo: '', ruta: '', mime: '', bytes: 0, video: null, url: 'https://example.com/' + k, descarga: { estado: 'no' }, etiquetas: [], nota: '', ideas: [], biblioteca: true, creada: 'x' }));
      const ixF = JSON.parse(fsx.readFileSync(refsPath, 'utf8')); const refsSinF = JSON.stringify(ixF); ixF.referencias = ixF.referencias.concat(falsas); fsx.writeFileSync(refsPath, JSON.stringify(ixF));
      check('biblioteca: el tope es de 200 entradas (la 201 es un error, por subida o por link)', /biblioteca está llena/.test(lanza(() => AGB.subirReferencia({ destino: '_biblioteca', nombre: 'x.jpg', buffer: FIRMAS.jpg }))) && /biblioteca está llena/.test(lanza(() => AGB.agregarLink({ destino: '_biblioteca', url: 'https://example.com/x' }))));
      fsx.writeFileSync(refsPath, refsSinF);

      /* 6 · los prompts: el borrador y las puertas ven las referencias y dicen qué toman */
      const idP = ideaR('REFS_PROMPTS'); conBorrador(idP);
      const pImg = AGB.subirReferencia({ destino: idP, nombre: 'portada.jpg', buffer: FIRMAS.jpg }).referencia;
      const pVid = AGB.subirReferencia({ destino: idP, nombre: 'ritmo.mp4', buffer: FIRMAS.mp4 }).referencia;
      await AGB.esperarProcesos();
      const pLnk = AGB.agregarLink({ destino: idP, url: 'https://referencias.test/reel-1', nota: 'NOTA_<LINK>' }).referencia;
      AGB.editarReferencia({ id: pImg.id, etiquetas: ['estilo', 'formato'], nota: 'NOTA_IMAGEN' });
      const idSin = ideaR('SIN_REFS_PROMPT');
      const pVidListo = refDe(pVid.id);
      const captura = (cuerpo) => { const op = []; AGB.corredor.fn = (prompt, o, cb) => { op.push({ prompt, o }); setImmediate(() => cb(null, cuerpo(), { herramientas: [], turnos: 1 })); }; return op; };
      const BORR_REFS = { titulo: 'T', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { formato: 'juego reducido', variable: 'v', descripcion: 'desc' }, placas: [1, 2, 3].map((n) => ({ n, rol: 'evidencia', titulo: 'P' + n, texto: 'X' + n })), referenciasUsadas: [{ id: pImg.id, toma: 'el encuadre', noToma: 'la cara del jugador' }, { id: pLnk.id, toma: 'el ritmo', noToma: 'el contenido' }, { toma: 'sin id' }, 'basura', { id: 'r-x' }] };
      let cap = captura(() => JSON.stringify(BORR_REFS));
      AGB.armarBorrador({ idea: idP }); await espera();
      const pB = cap[0].prompt;
      check('prompts: el borrador lleva las rutas de las imágenes, de los cuadros del video, el link, las etiquetas y la nota de cada referencia', pB.includes(pImg.ruta) && pB.includes(pVid.ruta) && pVidListo.video.cuadros.length === 6 && pVidListo.video.cuadros.every((c) => pB.includes(c)) && pB.includes('https://referencias.test/reel-1') && /etiquetas: estilo, formato/.test(pB) && pB.includes('NOTA_IMAGEN') && pB.includes('NOTA_<LINK>') && pB.includes(pImg.id) && /dura 12\.5 s/.test(pB));
      check('prompts: el borrador lleva los perfiles vigentes y pide abrir cada imagen con Read y decir qué TOMA y qué NO de cada referencia (y marcar menores, scouting privado o una debilidad de un club cliente para P5)', /Perfiles a tener en cuenta: @stats\.arg \(NOTA_PERFIL\), @nuevo\.perfil/.test(pB) && /abrí con Read cada imagen y cada cuadro/.test(pB) && /qué TOMÁS \(estilo, ritmo, tipografía, formato\) y qué NO/.test(pB) && /referenciasUsadas/.test(pB) && /muestra menores, scouting privado o una debilidad de un club cliente/.test(pB) && /P5/.test(pB));
      check('prompts: validarBorrador acepta referenciasUsadas opcional (sin id o sin toma/noToma se descartan) y armarBorrador lo guarda en la idea', JSON.stringify(ideaDeR(idP).referenciasUsadas) === JSON.stringify([{ id: pImg.id, toma: 'el encuadre', noToma: 'la cara del jugador' }, { id: pLnk.id, toma: 'el ritmo', noToma: 'el contenido' }]));
      const vbA = AGB.validarBorrador(Object.assign({}, BORR_REFS, { referenciasUsadas: undefined })), vbB = AGB.validarBorrador(Object.assign({}, BORR_REFS, { referenciasUsadas: 'no es lista' })), vbC = AGB.validarBorrador(Object.assign({}, BORR_REFS, { referenciasUsadas: Array.from({ length: 30 }, (_, k) => ({ id: 'r' + k, toma: 'x'.repeat(500) })) }));
      check('prompts: sin referenciasUsadas (o mal formado) el borrador valida igual y no trae esa clave; con más de 20 se corta y los textos se recortan', vbA && !('referenciasUsadas' in vbA) && vbB && !('referenciasUsadas' in vbB) && vbC.referenciasUsadas.length === 20 && vbC.referenciasUsadas[0].toma.length === 300 && vbA.datos.titulo === 'T');
      editarBanco(idP, (i) => { i.datos = Object.assign({}, i.datos, JSON.parse(JSON.stringify(BORRADOR_OK))); });
      cap = captura(() => JSON.stringify({ puertas: { P1: { estado: 'ok', veredicto: 'v' } }, frenaEn: '', resumen: 'R' }));
      AGB.puertas({ id: idP }); await espera();
      const pP = cap[0].prompt;
      check('prompts: las puertas llevan las mismas rutas (imágenes, cuadros, links, perfiles) y la instrucción para P7 y P8 de decir qué toma cada referencia', pP.includes(pImg.ruta) && pVidListo.video.cuadros.every((c) => pP.includes(c)) && pP.includes('https://referencias.test/reel-1') && /Perfiles a tener en cuenta/.test(pP) && /mkt-director-arte \(P7\) y a mkt-editor-video \(P8\)/.test(pP) && /qué toman \(estilo, ritmo, tipografía, formato\) y qué NO/.test(pP) && /marquen para P5/.test(pP));
      conBorrador(idSin); cap = captura(() => JSON.stringify(BORR_REFS));
      AGB.armarBorrador({ idea: idSin }); await espera();
      check('prompts: una idea SIN referencias no recibe la instrucción de abrir imágenes ni ninguna ruta, y las de otra idea no aparecen', !/qué TOMÁS/.test(cap[0].prompt) && !cap[0].prompt.includes('/agencia/referencias/') && /Sin referencias cargadas para esta idea/.test(cap[0].prompt) && !cap[0].prompt.includes(pImg.ruta) && AGB.bloqueReferencias({ id: idP }).includes(pImg.ruta));
      const bakP = fsx.readFileSync(refsPath, 'utf8'); fsx.writeFileSync(refsPath, 'roto');
      const bloqueRoto = AGB.bloqueReferencias({ id: idP }), chatRoto = AGB.promptChat(AGB.banco(), 'mkt-cmo', ideaDeR(idP), 'x');
      fsx.writeFileSync(refsPath, bakP);
      check('prompts: un índice ilegible no rompe los prompts: lo dice en una línea', /no se pudieron leer/.test(bloqueRoto) && /no se pudieron leer/.test(chatRoto));
      check('prompts: la carpeta de referencias cuelga de «contenido», que el entorno aislado ya enlaza (el agente la lee con Read sin sumar herramientas a PERMITIDAS)', /const CARPETAS_ENLAZADAS = \[[^\]]*'contenido'[^\]]*'\.claude'/.test(srcAgB) && /path\.join\(RAIZ, 'contenido', 'vigilancia'\)/.test(srcAgB) && !/PERMITIDAS = \[[^\]]*Bash\(ff/.test(srcAgB));

      /* 7 · «Producir video» */
      const idPv = ideaR('PRODUCIR_VIDEO'), idPv2 = ideaR('PRODUCIR_VIDEO_FALTA_BORRADOR');
      instalar(); const nLl0 = llamadas.length;
      check('producir video: sin borrador completo es un error y NO lanza el corredor', /Falta el borrador/.test(lanza(() => AGB.producirVideo({ idea: idPv2, confirmar: true }))) && llamadas.length === nLl0);
      conBorrador(idPv2); editarBanco(idPv2, (i) => { i.estado = 'descartada'; });
      const msgDesc = lanza(() => AGB.producirVideo({ idea: idPv2, confirmar: true })); editarBanco(idPv2, (i) => { i.estado = 'nueva'; });
      check('producir video: una idea inexistente o descartada es un error', /No existe esa idea/.test(lanza(() => AGB.producirVideo({ idea: 'nada', confirmar: true }))) && /descartada/.test(msgDesc || '') && llamadas.length === nLl0);
      conBorrador(idPv);
      fsx.appendFileSync(pth.join(dirA, 'logs', 'consumo.jsonl'), JSON.stringify({ tipo: 'producir-video', modelo: 'opus', costoUSD: 3 }) + '\n');
      const sinConf = AGB.producirVideo({ idea: idPv });
      check('producir video: sin «confirmar» devuelve {necesitaConfirmar, costo} (el promedio de las corridas anteriores) y NO llama al corredor ni abre un trabajo', sinConf.necesitaConfirmar === true && sinConf.costo.usd === 3 && sinConf.costo.n === 1 && llamadas.length === nLl0 && !AGB.estado().trabajos.some((t) => t.tipo === 'video' && t.idea === idPv) && ['si', 1, 'true', {}].every((c) => AGB.producirVideo({ idea: idPv, confirmar: c }).necesitaConfirmar === true) && llamadas.length === nLl0);
      const pvDir = pth.join(dirA, 'agencia', 'piezas', idPv, 'video');
      AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); fsx.mkdirSync(pvDir, { recursive: true }); fsx.writeFileSync(pth.join(pvDir, 'reel.mp4'), FIRMAS.mp4); fsx.writeFileSync(pth.join(pvDir, 'notas.txt'), 'x'); setImmediate(() => cb(null, JSON.stringify({ archivos: [{ ruta: 'reel.mp4', duracion: '28', resolucion: '1080x1920' }], pendientes: ['Falta música'] }))); };
      const rPv = AGB.producirVideo({ idea: idPv, confirmar: true });
      const lPv = llamadas[llamadas.length - 1];
      check('producir video: con confirmar llama al corredor UNA vez con sonnet, el tipo producir-video, 40 min y el extra de video (ffmpeg, ffprobe, auto-editor y npx, sobre PRODUCCION)', rPv.ok === true && llamadas.length === nLl0 + 1 && lPv.op.modelo === 'sonnet' && lPv.op.esfuerzo === AGB.ESFUERZO.producir && lPv.op.tipo === 'producir-video' && lPv.op.maxMs === 40 * 60 * 1000 && JSON.stringify(lPv.op.extra) === JSON.stringify(AGB.PRODUCCION_VIDEO) && ['Bash(node:*)', 'Bash(ffmpeg:*)', 'Bash(ffprobe:*)', 'Bash(auto-editor:*)', 'Bash(npx --no-install:*)'].every((x) => lPv.op.extra.includes(x)));
      check('producir video: el prompt nombra al agente mkt-productor-video, la carpeta piezas/<id>/video/, el reel 1080×1920 y que no se publica', /mkt-productor-video/.test(lPv.prompt) && lPv.prompt.includes('piezas/' + idPv + '/video/') && /1080×1920/.test(lPv.prompt) && /No des me gusta/.test(lPv.prompt) && /NO publiques ni programes/.test(lPv.prompt));
      check('producir video: el trabajo «video» corre, y un segundo pedido (o cualquier otra tarea pesada) sobre la misma idea es un error mientras tanto', AGB.estado().trabajos.some((t) => t.tipo === 'video' && t.idea === idPv && t.estado === 'corriendo') && /Ya se está produciendo el video/.test(lanza(() => AGB.producirVideo({ idea: idPv, confirmar: true }))) && /Ya hay una tarea corriendo/.test(lanza(() => AGB.armarBorrador({ idea: idPv }))) && /Ya hay una tarea corriendo/.test(lanza(() => AGB.puertas({ id: idPv }))));
      await espera();
      const vGuardado = ideaDeR(idPv).video;
      check('producir video: guarda i.video con los videos que dejó en disco (con la duración y la resolución que informó el agente), los pendientes y la fecha, y el trabajo queda listo', vGuardado.archivos.length === 1 && vGuardado.archivos[0].ruta === 'reel.mp4' && vGuardado.archivos[0].duracion === '28' && vGuardado.archivos[0].resolucion === '1080x1920' && vGuardado.pendientes.join() === 'Falta música' && !!vGuardado.fecha && AGB.estado().trabajos.find((t) => t.tipo === 'video' && t.idea === idPv).estado === 'listo' && AGB.estado().ideasHoy.find((i) => i.id === idPv).video.archivos.length === 1);
      AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb('claude cayó')); };
      AGB.producirVideo({ idea: idPv, confirmar: true }); await espera();
      check('producir video: si una corrida posterior falla el trabajo queda en error, el historial lo dice y el video anterior NO se pierde', AGB.estado().trabajos.filter((t) => t.tipo === 'video' && t.idea === idPv).some((t) => t.estado === 'error') && /El video falló/.test(ideaDeR(idPv).historial.slice(-1)[0].que) && ideaDeR(idPv).video.archivos.length === 1 && ideaDeR(idPv).video.archivos[0].ruta === 'reel.mp4');
      const idPv3 = ideaR('PRODUCIR_VIDEO_ERROR'); conBorrador(idPv3);
      AGB.producirVideo({ idea: idPv3, confirmar: true }); await espera();
      check('producir video: si falla la primera vez la idea no inventa un video (queda sin i.video)', !ideaDeR(idPv3).video && AGB.estado().trabajos.find((t) => t.tipo === 'video' && t.idea === idPv3).estado === 'error');
      let soltar; const idPv4 = ideaR('PRODUCIR_VIDEO_PESADO'); conBorrador(idPv4);
      AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); soltar = () => cb(null, '{}'); };
      AGB.armarBorrador({ idea: idPv4 });
      check('producir video: con una tarea pesada (el borrador) corriendo sobre la idea es un error, aun confirmando', /Ya hay una tarea corriendo/.test(lanza(() => AGB.producirVideo({ idea: idPv4, confirmar: true }))));
      soltar(); await espera();
      check('producir video: «video» es un tipo pesado en servidor y en la UI (una sola tarea pesada por idea)', /TIPOS_PESADOS = \['borrador', 'puertas', 'control', 'produccion', 'video'\]/.test(srcAgB) && /TIPOS_PESADOS = \['borrador', 'puertas', 'control', 'produccion', 'video'\]/.test(fsx.readFileSync('centro-mando/agencia-ui.js', 'utf8')));
      instalar();

      /* 8 · las rutas: se registran todas, y las de archivos rechazan traversal */
      const reg = { get: {}, post: {} };
      AGB.montar({ get: (r, ...h) => { reg.get[r] = h; }, post: (r, ...h) => { reg.post[r] = h; } }, (f) => f);
      const rutasPost = ['/api/agencia/referencias/subir', '/api/agencia/referencias/link', '/api/agencia/referencias/editar', '/api/agencia/referencias/asociar', '/api/agencia/referencias/borrar', '/api/agencia/referencias/descargar', '/api/agencia/perfiles', '/api/agencia/producir-video'];
      const rutasGet = ['/api/agencia/referencias', '/agencia/referencias/:carpeta/:archivo', '/agencia/referencias/:carpeta/cuadros/:archivo', '/agencia/piezas/:id/video/:archivo', '/agencia/piezas/:id/:archivo'];
      check('montar: registra todas las rutas nuevas (POST subir, link, editar, asociar, borrar, descargar, perfiles y producir-video; GET de referencias, de sus archivos, de los cuadros y del video producido)', rutasPost.every((r) => !!reg.post[r]) && rutasGet.every((r) => !!reg.get[r]));
      check('montar: la subida lleva su parser crudo (parser y handler) y ninguna otra ruta lo lleva', reg.post['/api/agencia/referencias/subir'].length === 2 && typeof reg.post['/api/agencia/referencias/subir'][0] === 'function' && rutasPost.filter((r) => r !== '/api/agencia/referencias/subir').every((r) => reg.post[r].length === 1));
      const subH = reg.post['/api/agencia/referencias/subir'][1];
      const idRt = ideaR('RUTAS_SUBIR');
      const rSub = await subH({ query: { destino: idRt, nombre: 'ruta.jpg' }, body: FIRMAS.jpg });
      check('montar: la ruta de subida arma {destino, nombre, buffer} desde la query y el cuerpo crudo; sin cuerpo crudo (JSON) o sin destino es un error', rSub.ok === true && rSub.referencia.ideas[0] === idRt && /vacío/.test(lanza(() => subH({ query: { destino: idRt, nombre: 'x.jpg' }, body: {} }))) && /Destino inválido/.test(lanza(() => subH({ query: {}, body: FIRMAS.jpg }))));
      const resFalsa = () => { const r = { codigo: 200, archivo: null, cabeceras: {} }; r.status = (c) => { r.codigo = c; return r; }; r.end = () => r; r.setHeader = (k, v) => { r.cabeceras[k] = v; }; r.sendFile = (p) => { r.archivo = p; return r; }; return r; };
      const llamar = (ruta, params) => { const res = resFalsa(); reg.get[ruta][reg.get[ruta].length - 1]({ params }, res); return res; };
      const cuadroOk = pth.basename(pVidListo.video.cuadros[0]);
      const sOk = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: idP, archivo: pImg.archivo });
      check('archivos: sirve una miniatura de la carpeta de la idea (sendFile con la ruta absoluta dentro de referencias/, con nosniff)', sOk.codigo === 200 && pth.resolve(sOk.archivo) === pth.resolve(dirA, 'agencia', 'referencias', idP, pImg.archivo) && sOk.cabeceras['X-Content-Type-Options'] === 'nosniff');
      check('archivos: sirve el cuadro de un video desde cuadros/', pth.resolve(llamar('/agencia/referencias/:carpeta/cuadros/:archivo', { carpeta: idP, archivo: cuadroOk }).archivo || '') === pth.resolve(dirA, 'agencia', 'referencias', idP, 'cuadros', cuadroOk));
      const trav = [['..', 'x.jpg'], ['../..', 'x.jpg'], [idP, '..'], [idP, '../x.jpg'], [idP, '..%2f..%2fbanco.json'], [idP, '.env'], [idP, '.hidden.jpg'], [idP, 'a/b.jpg'], [idP, 'a\\b.jpg'], [idP, 'x.exe'], [idP, 'x.html'], [idP, 'x.json'], ['no-es-idea', 'x.jpg'], ['2026-12-08-p1/..', 'x.jpg'], ['_biblioteca/..', 'x.jpg'], [idP, 'x'.repeat(120) + '.jpg']];
      check('archivos: traversal, ocultos, extensiones fuera de lista y carpetas inválidas dan 400 y nunca llegan a sendFile (referencias y cuadros)', trav.every(([c, a]) => { const r1 = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: c, archivo: a }), r2 = llamar('/agencia/referencias/:carpeta/cuadros/:archivo', { carpeta: c, archivo: a }); return r1.codigo === 400 && r1.archivo === null && r2.codigo === 400 && r2.archivo === null; }));
      check('archivos: un archivo que no existe es 404 y rutaReferenciaServible no deja pasar nada fuera de la carpeta', llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: idP, archivo: 'no-existe.jpg' }).codigo === 404 && AGB.rutaReferenciaServible(idP, 'ok.jpg', false) === pth.join(dirA, 'agencia', 'referencias', idP, 'ok.jpg') && AGB.rutaReferenciaServible('..', 'ok.jpg', false) === null);
      const vidOk = llamar('/agencia/piezas/:id/video/:archivo', { id: idPv, archivo: 'reel.mp4' });
      check('archivos: el video producido se sirve con sendFile (soporta rangos) desde piezas/<id>/video/ y rechaza traversal, ocultos y otras extensiones', pth.resolve(vidOk.archivo || '') === pth.resolve(pvDir, 'reel.mp4') && [[idPv, '..'], [idPv, '../pieza.json'], [idPv, 'notas.txt'], [idPv, '.x.mp4'], ['../x', 'reel.mp4'], [idPv, 'a/b.mp4']].every(([i, a]) => { const r = llamar('/agencia/piezas/:id/video/:archivo', { id: i, archivo: a }); return r.codigo === 400 && r.archivo === null; }) && llamar('/agencia/piezas/:id/video/:archivo', { id: idPv, archivo: 'no.mp4' }).codigo === 404);

      /* 9 · fuente: sin shell nuevo, sin binarios reales en los tests y el parser crudo solo en la subida */
      const srcSv = fsx.readFileSync('centro-mando/servidor.js', 'utf8');
      const bloqueNuevo = srcAgB.slice(srcAgB.indexOf('REFERENCIAS DE LA DIRECCIÓN · imágenes'), srcAgB.indexOf('function montar'));
      check('fuente: agencia.js no suma execSync, execFileSync ni shell:true, y los procesos externos van por execFile sin shell (la única opción «shell» del código es la de lanzarClaude, que ya estaba)', bloqueNuevo.length > 5000 && !/\bexecSync\b|\bexecFileSync\b|\bspawnSync\b/.test(srcAgB) && !/\bshell\s*:/.test(bloqueNuevo) && (srcAgB.match(/\bshell: process\.platform/g) || []).length === 1 && /execFile\(bin, args, \{ windowsHide: true, timeout:/.test(srcAgB) && !/execFile\([^)]*shell/.test(srcAgB));
      check('fuente: los binarios salen de AGENCIA_FFMPEG / AGENCIA_FFPROBE / AGENCIA_YTDLP o del nombre a secas, y ningún test los llamó de verdad (procesos.real sigue siendo el que lanza)', /AGENCIA_FFPROBE \|\| 'ffprobe'/.test(srcAgB) && /AGENCIA_FFMPEG \|\| 'ffmpeg'/.test(srcAgB) && /AGENCIA_YTDLP \|\| 'yt-dlp'/.test(srcAgB) && llProc.length > 0 && Object.values(AGB.procesos.real).every((f) => f === realLanza));
      check('fuente: express.raw aparece una sola vez (solo la ruta de subida, con tope de 50 MB) y servidor.js no cambió su parser JSON global', (srcAgB.match(/\.raw\(\{/g) || []).length === 1 && /type: 'application\/octet-stream', limit: '50mb'/.test(srcAgB) && !/\.raw\(/.test(srcSv) && /express\.json\(\{ limit: '2mb' \}\)/.test(srcSv));

      /* ===== Vuelta 2 (2026-12-08): salidas nuevas, hosts, descargas validadas, npx, huella, cuadros y nombres ===== */
      {
        const NL2 = String.fromCharCode(10);
        /* 1 · una corrida OK sin salidas NUEVAS no se da por buena ni pisa el video anterior */
        const idN = ideaR('VIDEO_SIN_SALIDAS_NUEVAS'); conBorrador(idN);
        const dirN = pth.join(dirA, 'agencia', 'piezas', idN, 'video');
        AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); fsx.mkdirSync(dirN, { recursive: true }); fsx.writeFileSync(pth.join(dirN, 'reel.mp4'), FIRMAS.mp4); setImmediate(() => cb(null, JSON.stringify({ archivos: [{ ruta: 'reel.mp4' }], pendientes: [] }))); };
        AGB.producirVideo({ idea: idN, confirmar: true }); await espera();
        const video1 = JSON.stringify(ideaDeR(idN).video);
        const pasado = new Date(Date.now() - 60000); fsx.utimesSync(pth.join(dirN, 'reel.mp4'), pasado, pasado);
        AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, JSON.stringify({ archivos: [{ ruta: 'reel.mp4' }], pendientes: ['nada'] }))); };
        AGB.producirVideo({ idea: idN, confirmar: true }); await espera();
        const tN = AGB.estado().trabajos.filter((t) => t.tipo === 'video' && t.idea === idN);
        check('vuelta 2 · una corrida que termina OK sin escribir un video NUEVO no pisa i.video, no dice «Video producido» y el trabajo no queda «listo» («sin salidas nuevas»)', !!JSON.parse(video1) && JSON.stringify(ideaDeR(idN).video) === video1 && tN.length === 2 && tN.filter((t) => t.estado === 'listo').length === 1 && tN.filter((t) => t.estado === 'error' && /sin salidas nuevas/i.test(t.error)).length === 1 && /sin salidas nuevas/i.test(ideaDeR(idN).historial.slice(-1)[0].que) && !/Video producido/.test(ideaDeR(idN).historial.slice(-1)[0].que));

        /* 2 · hosts */
        check('vuelta 2 · localhost., foo.local., CGNAT 100.64.0.0/10, 0.0.0.0/8 y *.internal se rechazan, y 100.63.0.1 y 100.128.0.1 (fuera del rango) siguen siendo válidas', ['http://localhost./x', 'http://foo.local./x', 'http://100.64.0.1/', 'http://100.127.255.255/', 'http://0.1.2.3/', 'http://x.internal/', 'http://x.internal./'].every((u) => !!lanza(() => AGB.urlSegura(u))) && !lanza(() => AGB.urlSegura('http://100.63.0.1/')) && !lanza(() => AGB.urlSegura('http://100.128.0.1/')));

        /* 3 · descarga validada */
        const idD = ideaR('DESCARGA_VALIDADA');
        const dirD = pth.join(dirA, 'agencia', 'referencias', idD);
        const bajar = async (modo) => { const l = AGB.agregarLink({ destino: idD, url: 'https://example.com/v-' + modo }).referencia; modoYT = modo; llProc.length = 0; AGB.descargarReferencia({ id: l.id }); await AGB.esperarProcesos(); modoYT = 'ok'; return l.id; };
        const idFalso = await bajar('falso'), idMkv = await bajar('mkv'), idPart = await bajar('solopart');
        check('vuelta 2 · una descarga con firma falsa o con extensión fuera de la lista queda en error con motivo, se borra el archivo inválido y NO pasa a ffmpeg; los .part y .ytdl no cuentan', refDe(idFalso).descarga.estado === 'error' && /no coincide/.test(refDe(idFalso).descarga.error) && refDe(idMkv).descarga.estado === 'error' && /no permitido/.test(refDe(idMkv).descarga.error) && refDe(idPart).descarga.estado === 'error' && /ningún archivo/.test(refDe(idPart).descarga.error) && !refDe(idFalso).video && !fsx.readdirSync(dirD).some((f) => f.includes('-dl.')) && llProc.filter((x) => x.prog !== 'ytdlp').length === 0);
        const idOk = await bajar('ok'); const ytOk = llProc.find((x) => x.prog === 'ytdlp');
        check('vuelta 2 · yt-dlp se llama con --ignore-config, la URL sigue después de «--» y una descarga válida (mp4 con firma) sigue funcionando', ytOk.args[0] === '--ignore-config' && ytOk.args[ytOk.args.length - 2] === '--' && ytOk.args[ytOk.args.length - 1] === 'https://example.com/v-ok' && refDe(idOk).descarga.estado === 'lista' && refDe(idOk).video.estado === 'listo');

        /* 4 · npx */
        check('vuelta 2 · PRODUCCION_VIDEO usa «npx --no-install» (nunca «npx» a secas)', AGB.PRODUCCION_VIDEO.includes('Bash(npx --no-install:*)') && !AGB.PRODUCCION_VIDEO.includes('Bash(npx:*)') && !AGB.PRODUCCION_VIDEO.some((x) => /^Bash\(npx:/.test(x)));

        /* 5 · la huella incluye las referencias */
        const idH = ideaR('HUELLA_REFERENCIAS'); conBorrador(idH);
        const fijar = () => editarBanco(idH, (i, bb) => { i.huellaPuertas = AGB.huella(bb, i); });
        const sinC = () => AGB.estado().ideasHoy.find((i) => i.id === idH).sinCambios;
        fijar();
        const base0 = sinC();
        const lkH = AGB.agregarLink({ destino: idH, url: 'https://huella.test/a' }).referencia;
        const trasAlta = sinC(); fijar(); const fija1 = sinC();
        AGB.editarReferencia({ id: lkH.id, nota: 'otra nota' });
        const trasNota = sinC(); fijar();
        AGB.editarReferencia({ id: lkH.id, etiquetas: ['ritmo'] });
        const trasEtq = sinC(); fijar();
        AGB.borrarReferencia({ id: lkH.id });
        const trasBorrar = sinC(); fijar();
        const idH2 = ideaR('HUELLA_SIN_REFS'); conBorrador(idH2);
        const canonico = (v) => (Array.isArray(v) ? '[' + v.map(canonico).join(',') + ']' : (v && typeof v === 'object') ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonico(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v));
        let hSinEsperada = '', hSinReal = '';
        editarBanco(idH2, (i, bb) => { hSinReal = AGB.huella(bb, i, 'CRITERIO_FIJO'); hSinEsperada = require('crypto').createHash('sha1').update(canonico({ datos: i.datos || {}, supuestos: (i.supuestos || []).map((x) => ({ que: x.que, valor: x.valor, estado: x.estado })), pieza: (i.pieza && i.pieza.producida) || null, notas: (i.notas || []).filter((n) => n && n.quien === 'dirección' && !n.error && n.texto).map((n) => n.texto), criterio: 'CRITERIO_FIJO' })).digest('hex'); i.huellaPuertas = AGB.huella(bb, i); });
        check('vuelta 2 · agregar, editar (nota o etiquetas) o quitar una referencia cambia la huella: «Volver a pasar por las puertas» deja de decir «sin cambios»', base0 === true && trasAlta === false && fija1 === true && trasNota === false && trasEtq === false && trasBorrar === false && sinC() === true);
        check('vuelta 2 · una idea SIN referencias conserva su huella (la clave no existe) y sigue «sin cambios»', AGB.estado().ideasHoy.find((i) => i.id === idH2).sinCambios === true && hSinEsperada === hSinReal);

        /* 6 · borrar saca los cuadros por patrón, y procesarVideo marca el error real */
        const idC = ideaR('BORRAR_CUADROS');
        const rC = AGB.subirReferencia({ destino: idC, nombre: 'cuadros.mp4', buffer: FIRMAS.mp4 }).referencia; await AGB.esperarProcesos();
        const dirCu = pth.join(dirA, 'agencia', 'referencias', idC, 'cuadros'), baseC = pth.basename(rC.archivo, '.mp4');
        fsx.writeFileSync(pth.join(dirCu, baseC + '-9.jpg'), 'huerfano'); fsx.writeFileSync(pth.join(dirCu, 'otro-1.jpg'), 'ajeno');
        AGB.borrarReferencia({ id: rC.id });
        check('vuelta 2 · borrar elimina también los cuadros <base>-*.jpg que no figuraban en el índice, y solo los suyos', !fsx.existsSync(pth.join(dirCu, baseC + '-9.jpg')) && !fsx.readdirSync(dirCu).some((f) => f.startsWith(baseC + '-')) && fsx.existsSync(pth.join(dirCu, 'otro-1.jpg')));
        const idC2 = ideaR('PROCESAR_FALLA');
        fsx.mkdirSync(pth.join(dirA, 'agencia', 'referencias', idC2), { recursive: true }); fsx.writeFileSync(pth.join(dirA, 'agencia', 'referencias', idC2, 'cuadros'), 'soy un archivo, no una carpeta');
        const rC2 = AGB.subirReferencia({ destino: idC2, nombre: 'falla.mp4', buffer: FIRMAS.mp4 }).referencia; await AGB.esperarProcesos();
        check('vuelta 2 · si procesar el video falla (por ejemplo el mkdir de cuadros/) queda estado «error» con el mensaje real en el índice, no «procesando» ni «se reinició»', refDe(rC2.id).video.estado === 'error' && refDe(rC2.id).video.error.length > 0 && !/reinici/.test(refDe(rC2.id).video.error) && /EEXIST|exist/i.test(refDe(rC2.id).video.error));

        /* 7 · un solo criterio de nombre para listar y servir los videos producidos */
        const idNm = ideaR('VIDEO_NOMBRES'); conBorrador(idNm);
        const dirNm = pth.join(dirA, 'agencia', 'piezas', idNm, 'video');
        AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); fsx.mkdirSync(dirNm, { recursive: true }); ['reel.mp4', '_final.mp4', '.x.mp4', 'ok-2.webm'].forEach((f) => fsx.writeFileSync(pth.join(dirNm, f), f.endsWith('.webm') ? FIRMAS.webm : FIRMAS.mp4)); setImmediate(() => cb(null, '{}')); };
        AGB.producirVideo({ idea: idNm, confirmar: true }); await espera();
        const resNm = (f) => llamar('/agencia/piezas/:id/video/:archivo', { id: idNm, archivo: f });
        check('vuelta 2 · _final.mp4 y .x.mp4 no se listan en i.video ni se sirven (el mismo criterio en los dos lados: arranca con letra o número)', ideaDeR(idNm).video.archivos.map((f) => f.ruta).sort().join() === 'ok-2.webm,reel.mp4' && resNm('_final.mp4').codigo === 400 && resNm('.x.mp4').codigo === 400 && resNm('reel.mp4').codigo === 200 && (srcAgB.match(/RE_NOMBRE_VIDEO/g) || []).length >= 3 && !/\[\\w\.-\]\+\$/.test(srcAgB.slice(srcAgB.indexOf('function archivosDeVideo'), srcAgB.indexOf('function promptVideo'))));
        instalar();
      }

      /* ===== Vuelta 3 (2026-12-08): cinco menores ===== */
      {
        /* 1 · el video listo (y sus cuadros) entra a la huella; el «procesando» transitorio no la mueve */
        const idV = ideaR('HUELLA_VIDEO_REF'); conBorrador(idV);
        const huellaDe = () => { let h = ''; editarBanco(idV, (i, bb) => { h = AGB.huella(bb, i, 'CRITERIO_FIJO'); }); return h; };
        AGB.subirReferencia({ destino: idV, nombre: 'clip.mp4', buffer: FIRMAS.mp4 });
        const hProc = huellaDe(), hProc2 = huellaDe();
        await AGB.esperarProcesos();
        const hListo = huellaDe();
        check('vuelta 3 · la huella de las puertas cambia cuando el video de una referencia pasa de «procesando» a «listo» (con sus cuadros), y mientras procesa es estable', hProc === hProc2 && hListo !== hProc && /"estado":"listo"/.test(JSON.stringify(refsDisco().find((r) => r.ideas.includes(idV)).video)));

        /* 2 · los cuadros se borran por `<base>-<número>.jpg` exacto */
        const idQ = ideaR('BORRAR_CUADROS_EXACTO');
        const rQ = AGB.subirReferencia({ destino: idQ, nombre: 'exacto.mp4', buffer: FIRMAS.mp4 }).referencia; await AGB.esperarProcesos();
        const dirQ = pth.join(dirA, 'agencia', 'referencias', idQ, 'cuadros'), baseQ = pth.basename(rQ.archivo, '.mp4');
        fsx.writeFileSync(pth.join(dirQ, baseQ + '-1.jpg'), 'mio'); fsx.writeFileSync(pth.join(dirQ, baseQ + '-b-1.jpg'), 'de otro');
        AGB.borrarReferencia({ id: rQ.id });
        check('vuelta 3 · borrar saca <base>-1.jpg pero no <base>-b-1.jpg (un archivo cuyo nombre empieza igual)', !fsx.existsSync(pth.join(dirQ, baseQ + '-1.jpg')) && fsx.existsSync(pth.join(dirQ, baseQ + '-b-1.jpg')));

        /* 3 · no se vuelve a descargar lo ya descargado ni lo que se está bajando */
        const idL = ideaR('DESCARGA_DOBLE');
        const lk = AGB.agregarLink({ destino: idL, url: 'https://example.com/v-doble' }).referencia;
        AGB.descargarReferencia({ id: lk.id }); await AGB.esperarProcesos();
        const nLlam = llProc.filter((x) => x.prog === 'ytdlp').length;
        const eLista = lanza(() => AGB.descargarReferencia({ id: lk.id }));
        const idxB = JSON.parse(fsx.readFileSync(refsPath, 'utf8')); idxB.referencias.find((r) => r.id === lk.id).descarga = { estado: 'bajando', ruta: '', error: '' }; fsx.writeFileSync(refsPath, JSON.stringify(idxB));
        const eBajando = lanza(() => AGB.descargarReferencia({ id: lk.id }));
        check('vuelta 3 · descargar una referencia ya «lista» o «bajando» se rechaza con un error claro y no lanza yt-dlp otra vez', /ya se descarg/i.test(eLista || '') && /ya se está bajando/i.test(eBajando || '') && llProc.filter((x) => x.prog === 'ytdlp').length === nLlam);

        /* 4 · una salida de video vacía o con firma falsa no es una salida */
        const idT = ideaR('VIDEO_TRUNCADO'); conBorrador(idT);
        const dirT = pth.join(dirA, 'agencia', 'piezas', idT, 'video');
        AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); fsx.mkdirSync(dirT, { recursive: true }); fsx.writeFileSync(pth.join(dirT, 'vacio.mp4'), Buffer.alloc(0)); fsx.writeFileSync(pth.join(dirT, 'trunco.mp4'), Buffer.from('ftyp')); fsx.writeFileSync(pth.join(dirT, 'texto.webm'), 'esto no es un webm'); setImmediate(() => cb(null, '{}')); };
        AGB.producirVideo({ idea: idT, confirmar: true }); await espera();
        const tT = AGB.estado().trabajos.filter((t) => t.tipo === 'video' && t.idea === idT);
        check('vuelta 3 · un .mp4 vacío o truncado y un .webm con firma falsa no cuentan: sin salidas nuevas, el trabajo cierra en error y no hay i.video', !ideaDeR(idT).video && tT.length === 1 && tT[0].estado === 'error' && /sin salidas nuevas/i.test(tT[0].error));
        instalar();
      }

      /* ===== El ejercicio sugerido es opcional (2026-12-09): servidor ===== */
      {
        const ideaE = (c, extra) => AGB.proponer(Object.assign({ consigna: c, formato: 'carrusel' }, extra || {})).idNueva;
        const idDef = ideaE('EJ_DEFAULT'), idNo = ideaE('EJ_NO', { conEjercicio: false }), idNoT = ideaE('EJ_NO_TXT', { conEjercicio: 'no' }), idSiT = ideaE('EJ_SI_TXT', { conEjercicio: 'si' });
        const idHisE = AGB.proponer({ consigna: 'EJ_HIST', formato: 'historias', tipoHistoria: 'venta', conEjercicio: false }).idNueva;
        check('ejercicio opcional · proponer: sin el campo vale true; false y «no» guardan false; «si» true; en historias no se guarda el campo y nunca hay ejercicio', ideaDeR(idDef).datos.conEjercicio === true && ideaDeR(idNo).datos.conEjercicio === false && ideaDeR(idNoT).datos.conEjercicio === false && ideaDeR(idSiT).datos.conEjercicio === true && !('conEjercicio' in ideaDeR(idHisE).datos) && AGB.conEjercicio(ideaDeR(idHisE)) === false);
        check('ejercicio opcional · compatibilidad: una idea sin el campo (vieja, del corredor) vale true; solo el false explícito lo apaga', AGB.conEjercicio({ datos: { formato: 'carrusel' } }) === true && AGB.conEjercicio({ datos: {} }) === true && AGB.conEjercicio({ datos: { conEjercicio: true } }) === true && AGB.conEjercicio({ datos: { conEjercicio: false } }) === false && AGB.conEjercicio({ datos: { formato: 'historias' } }) === false);
        const baseOk = { titulo: 't', gancho: 'g', dolor: 'd', dato: 'd', lectura: 'l', limite: 'l', placas: [{ texto: 'a' }, { texto: 'b' }, { texto: 'c' }], ejercicio: { descripcion: '' } };
        check('ejercicio opcional · borradorCompleto: con true (o sin el campo) exige el ejercicio; con false no lo exige', AGB.borradorCompleto({ datos: Object.assign({ formato: 'carrusel' }, baseOk) }).faltan.join() === 'ejercicio' && AGB.borradorCompleto({ datos: Object.assign({ formato: 'carrusel', conEjercicio: true }, baseOk) }).ok === false && AGB.borradorCompleto({ datos: Object.assign({ formato: 'carrusel', conEjercicio: false }, baseOk) }).ok === true);
        const bE = AGB.banco(), iCon = ideaDeR(idDef), iSin = ideaDeR(idNo);
        const pBCon = AGB.promptBorrador(bE, iCon), pBSin = AGB.promptBorrador(bE, iSin);
        check('ejercicio opcional · promptBorrador: con true pide el campo ejercicio y el criterio; con false no lo pide, no lo lista y dice que la pieza NO lleva ejercicio', /"ejercicio":\{"formato"/.test(pBCon) && /límite, ejercicio y el esquema/.test(pBCon) && /SUGERENCIA con el enfoque basado en juegos/.test(pBCon) && /Ejercicio \(/.test(pBCon) && !/"ejercicio":\{/.test(pBSin) && !/límite, ejercicio/.test(pBSin) && !/SUGERENCIA con el enfoque basado en juegos/.test(pBSin) && /NO lleva ejercicio sugerido/.test(pBSin) && /Sin ejercicio sugerido \(decisión de la dirección\)/.test(pBSin) && !/Ejercicio \(/.test(pBSin));
        const pPrCon = AGB.promptProducir(bE, iCon), pPrSin = AGB.promptProducir(bE, iSin);
        check('ejercicio opcional · promptProducir: con false no agrega el criterio de ejercicio ni lo pide en pieza.json y dice que no va; con true queda igual que hoy', /"copy","hashtags","ejercicio","datos"/.test(pPrCon) && /SUGERENCIA con el enfoque basado en juegos/.test(pPrCon) && !/"ejercicio"/.test(pPrSin) && !/SUGERENCIA con el enfoque basado en juegos/.test(pPrSin) && /NO lleva ejercicio sugerido/.test(pPrSin) && /"copy","hashtags","datos"/.test(pPrSin));
        const argPuE = { desde: 'P1', obligatorios: [], aCorrer: ['P1', 'P4'], yaAprobadas: [], previas: {}, ficha: 'f.md' };
        const pPuCon = AGB.promptPuertas(bE, iCon, idDef, argPuE), pPuSin = AGB.promptPuertas(bE, iSin, idNo, argPuE);
        check('ejercicio opcional · promptPuertas: con false avisa a P4 que la pieza no lleva ejercicio por decisión de la dirección (no es un faltante) y no manda el criterio; con true no', /AVISO PARA P4/.test(pPuSin) && /por decisión de la dirección/.test(pPuSin) && /No es un faltante/.test(pPuSin) && !/SUGERENCIA con el enfoque basado en juegos/.test(pPuSin) && !/AVISO PARA P4/.test(pPuCon) && /SUGERENCIA con el enfoque basado en juegos/.test(pPuCon));
        const pChCon = AGB.promptChat(bE, 'mkt-cmo', iCon, 'x'), pChSin = AGB.promptChat(bE, 'mkt-cmo', iSin, 'x');
        check('ejercicio opcional · promptChat: con false no ofrece el campo ejercicio en «cambios» y pide no proponer uno; con true queda igual', /"ejercicio":\{"formato"/.test(pChCon) && !/No propongas un ejercicio/.test(pChCon) && !/"ejercicio":\{/.test(pChSin) && /No propongas un ejercicio/.test(pChSin) && /NO lleva ejercicio sugerido/.test(pChSin));
        const iHisE = ideaDeR(idHisE), pPuHis = AGB.promptPuertas(bE, iHisE, idHisE, argPuE);
        check('ejercicio opcional · las historias no cambian: su prompt de puertas conserva el criterio de siempre y no recibe el aviso de «sin ejercicio»', /SUGERENCIA con el enfoque basado en juegos/.test(pPuHis) && !/AVISO PARA P4/.test(pPuHis));
        const rEj = { gancho: 'G', ejercicio: { formato: 'juego reducido', variable: 'V', descripcion: 'DESC' } };
        const vCon = AGB.validarBorrador(rEj, iCon), vSin = AGB.validarBorrador(rEj, iSin);
        check('ejercicio opcional · validarBorrador: con false ignora el ejercicio que el agente mande igual (con true lo graba)', !!vCon.datos.ejercicio && vCon.datos.ejercicio.descripcion === 'DESC' && vSin.datos.gancho === 'G' && !('ejercicio' in vSin.datos));
        AGB.accion({ id: idDef, accion: 'editar', cambios: { ejercicio: { formato: 'juego completo', variable: 'VV', descripcion: 'EJ_CARGADO' } } });
        AGB.accion({ id: idDef, accion: 'editar', cambios: { conEjercicio: false } });
        const trasDesmarcar = ideaDeR(idDef).datos;
        const promptSinUso = AGB.promptBorrador(AGB.banco(), ideaDeR(idDef));
        AGB.accion({ id: idDef, accion: 'editar', cambios: { conEjercicio: 'si' } });
        const trasMarcar = ideaDeR(idDef).datos;
        check('ejercicio opcional · editar: cambia el flag y desmarcar NO borra el ejercicio cargado (no se usa en los prompts mientras está en false y vuelve al marcar)', trasDesmarcar.conEjercicio === false && trasDesmarcar.ejercicio.descripcion === 'EJ_CARGADO' && !/EJ_CARGADO/.test(promptSinUso) && trasMarcar.conEjercicio === true && trasMarcar.ejercicio.descripcion === 'EJ_CARGADO');
        const rHis = AGB.accion({ id: idHisE, accion: 'editar', cambios: { conEjercicio: true } });
        check('ejercicio opcional · editar en historias: el flag se ignora (se avisa en ignorados) y no se graba', (rHis.ignorados || []).includes('conEjercicio') && !('conEjercicio' in ideaDeR(idHisE).datos));
        /* aplicarCambios por comportamiento: con false el ejercicio propuesto no se aplica (lo demás sí); con true sí */
        const idAp = ideaE('EJ_APLICAR', { conEjercicio: false }), idAp2 = ideaE('EJ_APLICAR_CON');
        const conCambios = (id) => editarBanco(id, (i) => { i.datos.ejercicio = { formato: 'juego reducido', variable: 'V0', descripcion: 'EJ_ORIGINAL' }; i.notas.push({ cuando: 'x', quien: 'mkt-content-manager', texto: 'r', cambios: { dolor: 'DOL_NUEVO', ejercicio: { descripcion: 'EJ_NUEVO' } } }); return i.notas.length - 1; });
        const iAp = (id) => ideaDeR(id).notas.length - 1;
        conCambios(idAp); conCambios(idAp2);
        AGB.aplicarCambios({ idea: idAp, indice: iAp(idAp) }); AGB.aplicarCambios({ idea: idAp2, indice: iAp(idAp2) });
        check('ejercicio opcional · aplicarCambios (chat): con conEjercicio:false el ejercicio propuesto no cambia la descripción (el resto de los cambios sí); con true se aplica', ideaDeR(idAp).datos.ejercicio.descripcion === 'EJ_ORIGINAL' && ideaDeR(idAp).datos.dolor === 'DOL_NUEVO' && ideaDeR(idAp2).datos.ejercicio.descripcion === 'EJ_NUEVO');

        /* «Modificar» manda siempre conEjercicio: en una idea vieja (sin el campo) no puede cambiar la huella ni la guarda «sin cambios» */
        const idVieja = ideaE('EJ_VIEJA'); conBorrador(idVieja);
        editarBanco(idVieja, (i, bb) => { delete i.datos.conEjercicio; i.huellaPuertas = AGB.huella(bb, i); });
        const huellaVieja = () => { let h = ''; editarBanco(idVieja, (i, bb) => { h = AGB.huella(bb, i); }); return h; };
        const sinCamb = () => AGB.estado().ideasHoy.find((i) => i.id === idVieja).sinCambios;
        const h0 = huellaVieja(), sc0 = sinCamb();
        AGB.accion({ id: idVieja, accion: 'editar', cambios: { conEjercicio: true } });
        check('ejercicio opcional · huella: guardar «Modificar» sin cambios (manda conEjercicio:true) en una idea vieja NO graba el campo, no cambia la huella y la guarda «sin cambios» sigue frenando', sc0 === true && !('conEjercicio' in ideaDeR(idVieja).datos) && huellaVieja() === h0 && sinCamb() === true);
        AGB.accion({ id: idVieja, accion: 'editar', cambios: { conEjercicio: false } });
        const scFalse = sinCamb(), hFalse = huellaVieja();
        AGB.accion({ id: idVieja, accion: 'editar', cambios: { conEjercicio: true } });
        check('ejercicio opcional · huella: pasar a false cambia la huella (hay que revisar) y volver a true después de false se graba', scFalse === false && hFalse !== h0 && ideaDeR(idVieja).datos.conEjercicio === true);

        /* una placa de ejercicio que ya estaba en el borrador: se avisa en el hilo al desmarcar */
        const idPl = ideaE('EJ_PLACA'), idPl2 = ideaE('EJ_PLACA_NO');
        editarBanco(idPl, (i) => { i.datos.placas = [{ n: 1, rol: 'gancho', titulo: 'G', texto: 'x' }, { n: 2, rol: 'propuesta', titulo: 'Ejercicio', texto: 'Juego reducido 3x3' }]; });
        editarBanco(idPl2, (i) => { i.datos.placas = [{ n: 1, rol: 'gancho', titulo: 'G', texto: 'x' }, { n: 2, rol: 'cierre', titulo: 'C', texto: 'y' }]; });
        AGB.accion({ id: idPl, accion: 'editar', cambios: { conEjercicio: false } }); AGB.accion({ id: idPl, accion: 'editar', cambios: { conEjercicio: false } });
        AGB.accion({ id: idPl2, accion: 'editar', cambios: { conEjercicio: false } });
        const avisos = (id) => ideaDeR(id).notas.filter((n) => /placa de ejercicio/.test(n.texto));
        check('ejercicio opcional · desmarcar con una placa de ejercicio en el borrador deja UNA nota del sistema en el hilo (sin repetirla ni dejarla si no hay placa)', avisos(idPl).length === 1 && avisos(idPl)[0].quien === 'sistema' && /rehacé el borrador o quitala/.test(avisos(idPl)[0].texto) && avisos(idPl2).length === 0);
        check('ejercicio opcional · producir y puertas con false dicen que una placa de ejercicio que haya quedado se quita', /placa de ejercicio, se quita/.test(pPrSin) && /placa de ejercicio, se quita/.test(pPuSin) && /placa de ejercicio, se quita/.test(pBSin));
      }
      /* ===== Documentos como referencia (2026-12-09): PDF, CSV, XLSX y links de Google Sheets ===== */
      {
        const PDF = Buffer.from('%PDF-1.4\n%referencia de prueba\n'), CSV = Buffer.from('jugador,puntos\nUNO,10\nDOS,12\n'), XLSX = Buffer.concat([Buffer.from([0x50, 0x4B, 3, 4]), Buffer.alloc(40)]);
        const SHEETS = 'https://docs.google.com/spreadsheets/d/PRUEBA/edit';
        const idDoc = ideaR('REFS_DOCUMENTOS'), idDoc2 = ideaR('REFS_DOCUMENTOS_RECHAZOS');
        const rPdf = AGB.subirReferencia({ destino: idDoc, nombre: 'Plan de juego ñ.PDF', buffer: PDF }).referencia;
        const rCsv = AGB.subirReferencia({ destino: idDoc, nombre: 'stats.csv', buffer: CSV }).referencia;
        const rXls = AGB.subirReferencia({ destino: idDoc, nombre: 'libro.xlsx', buffer: XLSX }).referencia;
        check('documentos · subir pdf, csv y xlsx válidos los guarda con su mime, su tipo de documento y SIN procesarlos como video', rPdf.mime === 'application/pdf' && rCsv.mime === 'text/csv' && rXls.mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && rPdf.documento === 'pdf' && rCsv.documento === 'csv' && rXls.documento === 'xlsx' && [rPdf, rCsv, rXls].every((r) => r.video === null && fsx.existsSync(abs(r.ruta))) && /^[0-9a-f]{6}-Plan-de-juego-n\.pdf$/.test(rPdf.archivo));
        const nLlDoc = llProc.length; await AGB.esperarProcesos();
        check('documentos · un documento no dispara ffprobe ni ffmpeg', llProc.length === nLlDoc);
        const bib = AGB.subirReferencia({ destino: '_biblioteca', nombre: 'bib.pdf', buffer: PDF }).referencia;
        check('documentos · la biblioteca también acepta documentos', bib.biblioteca === true && bib.documento === 'pdf');
        const nArchDoc = archivosEn(idDoc2).length, nIdxDoc = refsDisco().length;
        const renombrados = [['a.pdf', FIRMAS.png], ['a.xlsx', PDF], ['a.csv', FIRMAS.png], ['a.csv', Buffer.concat([CSV, Buffer.from([0]), CSV])], ['a.xlsx', Buffer.from('NOPK esto no es un zip, solo texto')], ['a.pdf', XLSX], ['a.csv', PDF], ['a.csv', XLSX], ['a.csv', FIRMAS.mp4], ['a.xlsx', FIRMAS.jpg], ['a.pdf', CSV]];
        check('documentos · png→.pdf, pdf→.xlsx, png→.csv, csv con byte nulo, texto→.xlsx, zip→.pdf, pdf/zip/mp4→.csv son un error y no escriben nada', renombrados.every(([n, b]) => /no coincide con la extensión|bytes nulos/.test(lanza(() => AGB.subirReferencia({ destino: idDoc2, nombre: n, buffer: b })) || '')) && archivosEn(idDoc2).length === nArchDoc && refsDisco().length === nIdxDoc);
        check('documentos · firmaOk de cada tipo (pdf, xlsx y csv de texto con tildes y comillas pasan)', AGB.firmaOk('pdf', PDF) && AGB.firmaOk('xlsx', XLSX) && AGB.firmaOk('csv', CSV) && AGB.firmaOk('csv', Buffer.from('"ñandú";"é"\n"a";"b"\n')) && !AGB.firmaOk('pdf', Buffer.from('PDF-1.4 sin el porcentaje')) && !AGB.firmaOk('xlsx', Buffer.from('PK\u0001\u0002 cabecera de otro registro zip')));
        const idDoc3 = ideaR('REFS_DOCUMENTOS_TOPE');
        const dz = Array.from({ length: 10 }, (_, k) => lanza(() => AGB.subirReferencia({ destino: idDoc3, nombre: 'd' + k + '.csv', buffer: CSV })));
        check('documentos · cuentan para el tope de 10 archivos por idea (el undécimo es un error) y el de 50 MB sigue valiendo', dz.every((x) => x === null) && /Máximo 10 archivos/.test(lanza(() => AGB.subirReferencia({ destino: idDoc3, nombre: 'd11.pdf', buffer: PDF }))) && /más de 50 MB/.test(lanza(() => AGB.subirReferencia({ destino: idDoc, nombre: 'g.pdf', buffer: Buffer.concat([PDF, Buffer.alloc(50 * 1024 * 1024)]) }))));
        check('documentos · tipoDocumento: pdf/csv/xlsx (con punto o mayúsculas) y vacío para lo demás', AGB.tipoDocumento('pdf') === 'pdf' && AGB.tipoDocumento('.CSV') === 'csv' && AGB.tipoDocumento('XLSX') === 'xlsx' && ['jpg', 'mp4', 'xls', 'docx', 'pdfx', '', null, undefined].every((e) => AGB.tipoDocumento(e) === ''));
        const sheetsSi = ['https://docs.google.com./spreadsheets/d/PRUEBA/', 'https://docs.google.com../spreadsheets/d/PRUEBA/', 'https://docs.google.com/%73preadsheets/d/PRUEBA/', 'https://docs.google.com/spreadsheets%2Fd/PRUEBA', SHEETS, 'https://docs.google.com/spreadsheets/d/PRUEBA/edit#gid=0', 'HTTPS://DOCS.GOOGLE.COM/spreadsheets/u/0/', ' https://docs.google.com/spreadsheets/d/PRUEBA/ '];
        const sheetsNo = ['http://docs.google.com/spreadsheets/d/PRUEBA/edit', 'https://docs.google.com/document/d/PRUEBA/edit', 'https://docs.google.com/spreadsheets', 'https://docs.google.com/spreadsheetsX/d/1', 'https://docs.google.com.evil.test/spreadsheets/d/1', 'https://evil.test/docs.google.com/spreadsheets/d/1', 'https://sub.docs.google.com/spreadsheets/d/1', 'https://drive.google.com/spreadsheets/d/1', 'https://user@docs.google.com/spreadsheets/d/1', 'https://example.com/?u=https://docs.google.com/spreadsheets/d/1', 'https://user@docs.google.com/spreadsheets/d/PRUEBA', 'https://u:p@docs.google.com/spreadsheets/d/PRUEBA', 'https://docs.google.com./document/d/PRUEBA/', 'https://docs.google.com./spreadsheetsX/d/PRUEBA/', 'https://docs.google.com.evil.test./spreadsheets/d/PRUEBA/', 'no es una url', '', null, undefined];
        check('documentos · esLinkSheets: solo https + host exacto docs.google.com + ruta /spreadsheets/ (http, /document/, /spreadsheets sin barra, host parecido, subdominio y otro host son falsos)', sheetsSi.every((u) => AGB.esLinkSheets(u) === true) && sheetsNo.every((u) => AGB.esLinkSheets(u) === false));
        const idCsv = ideaR('REFS_CSV_CORTO');
        const ya0 = refsDisco().length;
        const corto = lanza(() => AGB.subirReferencia({ destino: idCsv, nombre: 'c.csv', buffer: Buffer.from('a,b\n1,2\n') }));
        check('documentos · un CSV corto (8 bytes) válido se guarda; vacío sigue rechazado; los binarios siguen con su mínimo de 12 bytes', corto === null && AGB.firmaOk('csv', Buffer.from('a;b\n')) && !AGB.firmaOk('csv', Buffer.alloc(0)) && /vacío/.test(lanza(() => AGB.subirReferencia({ destino: idCsv, nombre: 'v.csv', buffer: Buffer.alloc(0) }))) && !AGB.firmaOk('pdf', Buffer.from('%PDF-')) && refsDisco().length === ya0 + 1);
        check('documentos · heurística CSV: «PK,jugador,pts» y «‰» (0x89 solo) pasan; PK 03 04, PK 05 06 y la firma PNG completa no', AGB.firmaOk('csv', Buffer.from('PK,jugador,pts\nA,1,2\n')) && AGB.firmaOk('csv', Buffer.from([0x89, 0x2C, 0x61, 0x0A, 0x31])) && !AGB.firmaOk('csv', Buffer.from([0x50, 0x4B, 3, 4, 0x41])) && !AGB.firmaOk('csv', Buffer.from([0x50, 0x4B, 5, 6, 0x41])) && !AGB.firmaOk('csv', Buffer.from('89504e470d0a1a0a41', 'hex')));
        const utf16 = Buffer.from('\ufeffa,b\n1,2\n', 'utf16le');
        check('documentos · un CSV en UTF-16 (bytes nulos) se rechaza con un mensaje propio que dice cómo exportarlo', /bytes nulos \(¿UTF-16\?\): exportalo como UTF-8/.test(lanza(() => AGB.subirReferencia({ destino: idCsv, nombre: 'u.csv', buffer: utf16 })) || '') && refsDisco().length === ya0 + 1);
        const nYt0 = llProc.filter((x) => x.prog === 'ytdlp').length;
        const rSh = AGB.agregarLink({ destino: idDoc, url: SHEETS, nota: 'tabla de la liga' }).referencia;
        const rNoSh = AGB.agregarLink({ destino: idDoc, url: 'https://example.com/spreadsheets/d/PRUEBA' }).referencia;
        check('documentos · agregarLink marca sheets:true solo en un link de Google Sheets (sigue pasando por urlSegura)', rSh.sheets === true && rSh.tipo === 'link' && rSh.url === SHEETS && !rNoSh.sheets && refDe(rSh.id).sheets === true && !!lanza(() => AGB.agregarLink({ destino: idDoc, url: 'http://localhost/spreadsheets/d/1' })));
        const msgSh = lanza(() => AGB.descargarReferencia({ id: rSh.id }));
        await AGB.esperarProcesos();
        check('documentos · descargar un link de Sheets falla con el mensaje claro, NO llama a yt-dlp y no deja la referencia «bajando»', /Los links de Google Sheets no se descargan: quedan como link/.test(msgSh || '') && llProc.filter((x) => x.prog === 'ytdlp').length === nYt0 && refDe(rSh.id).descarga.estado === 'no');
        const ixSh = JSON.parse(fsx.readFileSync(refsPath, 'utf8')); delete ixSh.referencias.find((r) => r.id === rSh.id).sheets; fsx.writeFileSync(refsPath, JSON.stringify(ixSh));
        check('documentos · aun sin la marca en el índice, la URL de Sheets tampoco se baja', /no se descargan/.test(lanza(() => AGB.descargarReferencia({ id: rSh.id })) || '') && llProc.filter((x) => x.prog === 'ytdlp').length === nYt0);

        const dlDoc = async (modo) => { const l = AGB.agregarLink({ destino: idDoc3b, url: 'https://example.com/doc-' + modo }).referencia; modoYT = modo; AGB.descargarReferencia({ id: l.id }); await AGB.esperarProcesos(); modoYT = 'ok'; return l.id; };
        const idDoc3b = ideaR('REFS_DESCARGA_DOC');
        const idDlCsv = await dlDoc('csv'), idDlPdf = await dlDoc('pdf');
        check('documentos · yt-dlp que devuelve un .csv o un .pdf (aunque la firma sea válida) queda en error claro y el archivo bajado se borra', [idDlCsv, idDlPdf].every((id) => refDe(id).descarga.estado === 'error' && /solo acepta imágenes y videos/.test(refDe(id).descarga.error) && !refDe(id).mime) && !fsx.readdirSync(pth.join(dirA, 'agencia', 'referencias', idDoc3b)).some((f) => f.includes('-dl.')));
        /* servir: Content-Type explícito, attachment solo para csv/xlsx, nosniff y traversal */
        const sPdf = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: idDoc, archivo: rPdf.archivo });
        const sCsv = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: idDoc, archivo: rCsv.archivo });
        const sXls = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: idDoc, archivo: rXls.archivo });
        check('documentos · servir: el pdf sale application/pdf SIN attachment', sPdf.codigo === 200 && sPdf.cabeceras['Content-Type'] === 'application/pdf' && sPdf.cabeceras['Content-Disposition'] === undefined && sPdf.cabeceras['X-Content-Type-Options'] === 'nosniff' && !!sPdf.archivo);
        check('documentos · servir: csv y xlsx con su Content-Type, attachment con el nombre guardado y nosniff', sCsv.cabeceras['Content-Type'] === 'text/csv' && sCsv.cabeceras['Content-Disposition'] === 'attachment; filename="' + rCsv.archivo + '"' && sXls.cabeceras['Content-Type'] === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && sXls.cabeceras['Content-Disposition'] === 'attachment; filename="' + rXls.archivo + '"' && sCsv.cabeceras['X-Content-Type-Options'] === 'nosniff' && sXls.cabeceras['X-Content-Type-Options'] === 'nosniff' && !/["\\]/.test(rCsv.archivo));
        const imgS = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: idP, archivo: pImg.archivo });
        check('documentos · servir: una imagen sale con su Content-Type explícito y sin attachment', imgS.cabeceras['Content-Type'] === pImg.mime && imgS.cabeceras['Content-Disposition'] === undefined);
        check('documentos · servir: el traversal sigue en 400 con las extensiones nuevas y no llega a sendFile', [['..', 'x.pdf'], [idDoc, '../x.csv'], [idDoc, '..%2fx.xlsx'], [idDoc, '.oculto.pdf'], [idDoc, 'a/b.csv'], [idDoc, 'a\\b.xlsx'], [idDoc, 'x.xls'], ['no-es-idea', 'x.pdf']].every(([c, a]) => { const r = llamar('/agencia/referencias/:carpeta/:archivo', { carpeta: c, archivo: a }); return r.codigo === 400 && r.archivo === null; }) && AGB.rutaReferenciaServible(idDoc, rPdf.archivo, false) === pth.join(dirA, 'agencia', 'referencias', idDoc, rPdf.archivo));

        /* prompts */
        const bq = AGB.bloqueReferencias({ id: idDoc });
        const lineaDe = (id) => bq.split('\n').find((l) => l.includes('- ' + id + ' ')) || '';
        check('documentos · el bloque de referencias dice el tipo y la ruta de cada documento, y la URL del Sheets con su aviso', /documento PDF/.test(lineaDe(rPdf.id)) && lineaDe(rPdf.id).includes(rPdf.ruta) && /documento CSV/.test(lineaDe(rCsv.id)) && /documento XLSX \(Read no lo lee\)/.test(lineaDe(rXls.id)) && lineaDe(rXls.id).includes(rXls.ruta) && /link de Google Sheets/.test(lineaDe(rSh.id)) && lineaDe(rSh.id).includes(SHEETS) && /no se descarga/.test(lineaDe(rSh.id)) && /^- \S+ · link · https:\/\/example\.com/.test(lineaDe(rNoSh.id)));
        const pBd = AGB.promptBorrador(AGB.banco(), ideaDeR(idDoc));
        check('documentos · el prompt del borrador incluye las aclaraciones: PDF y CSV con Read, XLSX no se lee y no se inventa, Sheets puede no ser accesible', /PDF y CSV leelos con Read/.test(pBd) && /XLSX Read no lo lee: si no podés abrirlo, decilo y no inventes su contenido/.test(pBd) && /Google Sheets puede no ser accesible sin permisos: si no lo podés abrir, decilo y no inventes su contenido/.test(pBd) && pBd.includes(rPdf.ruta) && pBd.includes(SHEETS));
        const pPd = AGB.promptPuertas(AGB.banco(), ideaDeR(idDoc), idDoc, { desde: 'P1', obligatorios: [], aCorrer: ['P1'], yaAprobadas: [], previas: {}, ficha: 'f.md' });
        check('documentos · el prompt de las puertas (P7 y P8) también las lleva', /PDF y CSV se leen con Read/.test(pPd) && /XLSX Read no lo lee/.test(pPd) && /Google Sheets puede no ser accesible/.test(pPd) && pPd.includes(rXls.ruta));
        const bqImg = AGB.bloqueReferencias({ id: idP });
        check('documentos · una idea sin documentos conserva el texto de imágenes y videos (sin «documento» ni «Sheets»)', /· imagen · /.test(bqImg) && !/documento (PDF|CSV|XLSX)|Google Sheets/.test(bqImg));

        /* coherencia: cada extensión de MIME_REF está en lo que acepta la UI */
        const srcUiD = fsx.readFileSync('centro-mando/agencia-ui.js', 'utf8');
        const aceptaD = (srcUiD.match(/const ACEPTA_REF = '([^']*)'/) || [])[1] || '';
        check('documentos · cada extensión y cada MIME de MIME_REF está en ACEPTA_REF (servidor y pantalla no se contradicen)', Object.keys(AGB.MIME_REF).every((e) => aceptaD.split(',').includes('.' + e)) && Object.values(AGB.MIME_REF).every((m) => aceptaD.split(',').includes(m)) && ['.pdf', '.csv', '.xlsx'].every((e) => aceptaD.includes(e)));
        check('documentos · los tres textos de subida de la pantalla dicen «imágenes, videos o documentos (PDF, CSV, XLSX)» y conservan los topes', (srcUiD.match(/Imágenes, videos o documentos \(PDF, CSV, XLSX\)|imágenes, videos o documentos \(PDF, CSV, XLSX\)/g) || []).length >= 4 && /hasta 10 archivos, 50 MB c\/u/.test(srcUiD) && /\(50 MB c\/u\)/.test(srcUiD));
        instalar();
      }

      /* 10 · la pantalla: se pinta con las referencias, escapa todo y sube por la ruta cruda */
      {
        const vmR = require('vm');
        const srcUi = fsx.readFileSync('centro-mando/agencia-ui.js', 'utf8');
        const elsR = {}, lsR = {}, raizR = { set innerHTML(h) { this.h = h; } };
        const docR = { createElement: () => ({}), head: { appendChild() {} }, addEventListener: (t, f) => { lsR[t] = f; }, querySelectorAll: () => [], querySelector: () => null, activeElement: null };
        const llamR = [], fetchR = [], alertasR = [];
        let respApi = () => ({}), confirmaR = true, respFetch = () => ({ ok: true, status: 200, json: async () => ({ ok: true, referencias: [] }) });
        const ctxR = { R_AG: null, R_pintar: null, R_proc: null, document: docR, $: (id) => (id === 'ag-raiz' ? raizR : (elsR[id] || null)), esc: (x) => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
          api: async (ruta, cuerpo) => { llamR.push({ ruta, cuerpo }); return typeof respApi === 'function' ? respApi(ruta, cuerpo) : respApi; }, fetch: async (u, o) => { fetchR.push({ u, o }); return respFetch(u, o); },
          TAB: 'agencia', setTimeout: () => 0, clearTimeout() {}, confirm: () => confirmaR, alert: (m) => alertasR.push(m), prompt: () => 'nota nueva', CSS: { escape: (x) => String(x) }, Date, Math, Object, Array, Number, String, isFinite };
        vmR.runInNewContext(srcUi + '\nR_AG = AG; R_pintar = pintarAgencia; R_proc = refsEnProceso;', ctxR);
        const AGR = ctxR.R_AG;
        /* La nota y el nombre hostiles se guardan en el servidor y se pintan escapados. */
        AGB.editarReferencia({ id: pImg.id, nota: '<img src=x onerror=alert(1)> "comillas"' });
        AGB.subirReferencia({ destino: idP, nombre: '<b onmouseover=1>x<b>.png', buffer: FIRMAS.png });
        const estR = () => JSON.parse(JSON.stringify(AGB.estado()));
        AGR.est = estR(); AGR.abiertas.add(idP); AGR.verTodas = true; AGR.vista = 'curso'; ctxR.R_pintar();
        const hR = raizR.h;
        check('UI: la idea abierta pinta el bloque «Referencias» con la miniatura de la imagen, el primer cuadro del video (con su duración), el link y los controles', hR.includes('id="ag-refs-' + idP + '"') && hR.includes('src="/agencia/referencias/' + idP + '/' + pImg.archivo + '"') && hR.includes('src="/agencia/referencias/' + idP + '/cuadros/' + cuadroOk + '"') && hR.includes('▶ · 0:13') && hR.includes('href="https://referencias.test/reel-1"') && hR.includes('data-ag-subir="' + idP + '"') && hR.includes('data-ag="ref-link"') && hR.includes('data-ag="ref-bajar"'));
        check('UI: todo texto de la dirección sale escapado (nota con HTML, nombre de archivo con HTML) y los enlaces externos llevan rel="noopener"', !hR.includes('<img src=x onerror') && hR.includes('&lt;img src=x onerror=alert(1)&gt; &quot;comillas&quot;') && !hR.includes('<b onmouseover') && /&lt;b onmouseover=1&gt;/.test(hR) && /href="https:\/\/referencias\.test\/reel-1" target="_blank" rel="noopener"/.test(hR));
        check('UI: las etiquetas son botones con aria-pressed (estilo y formato encendidas) y las notas y links se guardan para que el polling no las pise (data-persist)', /data-ag="ref-etq" data-id="[^"]*" data-e="estilo" aria-pressed="true"/.test(hR) && /data-e="ritmo" aria-pressed="false"/.test(hR) && /<textarea id="ag-rn-[^"]*" data-persist="1"/.test(hR) && /id="ag-link-[^"]*" data-persist="1"/.test(hR));
        check('UI: la biblioteca y los perfiles son plegables cerrados por defecto, con la lista y el alta', /<details class="ag-pleg ag-card card ag-refs" id="ag-biblioteca" data-pleg="biblioteca">/.test(hR) && /<details class="ag-pleg ag-card card" id="ag-perfiles" data-pleg="perfiles">/.test(hR) && /Perfiles a tener en cuenta · 2/.test(hR) && hR.includes('@stats.arg') && hR.includes('NOTA_PERFIL') && hR.includes('data-ag="perfil-alta"') && hR.includes('data-ag-subir="_biblioteca"') && !/<details[^>]*\bopen\b/.test(hR));
        AGR.est = estR(); AGR.vista = 'hoy'; AGR.abiertas.add(idPv); AGR.abiertas.add(idPv2);
        AGR.est.ideasHoy.forEach((i) => { if (i.id === idPv2) i.faltaBorrador = ['dolor']; });
        ctxR.R_pintar();
        const hPv = raizR.h, reBtn = (id) => new RegExp('data-ag="producir-video" data-id="' + id + '"');
        check('UI: «Producir video» solo aparece con el borrador completo y dice el costo; sin borrador no se ofrece', reBtn(idPv).test(hPv) && /🎬 Producir video <span class="ag-costo">~3,00 USD/.test(hPv) && !reBtn(idPv2).test(hPv));
        check('UI: la idea con video producido lo muestra en un <video controls> desde /agencia/piezas/<id>/video/, con duración y pendientes escapados', hPv.includes('<video controls preload="metadata" src="/agencia/piezas/' + idPv + '/video/reel.mp4">') && /reel\.mp4 · 28 s · 1080x1920/.test(hPv) && hPv.includes('Falta música'));
        /* documentos: un PDF, un XLSX y un Sheets (con una nota hostil) en una idea abierta */
        {
          const idUi = ideaR('UI_DOCUMENTOS');
          const dPdf = AGB.subirReferencia({ destino: idUi, nombre: 'plan.pdf', buffer: Buffer.from('%PDF-1.4\n%prueba\n') }).referencia;
          const dXls = AGB.subirReferencia({ destino: idUi, nombre: 'libro<x>.xlsx', buffer: Buffer.concat([Buffer.from([0x50, 0x4B, 3, 4]), Buffer.alloc(40)]) }).referencia;
          const dSh = AGB.agregarLink({ destino: idUi, url: 'https://docs.google.com/spreadsheets/d/PRUEBA/edit?a="x"&b=<y>', nota: '<script>alert(1)</script>' }).referencia;
          AGB.editarReferencia({ id: dSh.id, nota: '<script>alert(1)</script> "n"' });
          AGR.est = estR(); AGR.vista = 'hoy'; AGR.abiertas.add(idUi); ctxR.R_pintar();
          const hD = raizR.h, ini = hD.indexOf('id="ag-refs-' + idUi + '"'), bloqueD = hD.slice(ini, hD.indexOf('data-ag-subir="' + idUi + '"'));
          const tarj = (id) => { const k = bloqueD.indexOf('data-id="' + id + '"'); const a = bloqueD.lastIndexOf('<div class="ag-ref">', k); const b = bloqueD.indexOf('<div class="ag-ref">', k); return bloqueD.slice(a, b < 0 ? undefined : b); };
          const tPdf = tarj(dPdf.id), tXls = tarj(dXls.id), tSh = tarj(dSh.id);
          check('UI documentos: un PDF y un XLSX no pintan <img>, muestran su etiqueta de tipo y el nombre con link local escapado', ini > 0 && tPdf.length > 50 && !/<img/.test(tPdf) && !/<img/.test(tXls) && />PDF</.test(tPdf) && />XLSX</.test(tXls) && tPdf.includes('href="/agencia/referencias/' + idUi + '/' + dPdf.archivo + '"') && tXls.includes('libro&lt;x&gt;.xlsx') && !tXls.includes('libro<x>'));
          check('UI documentos: el link de Sheets lleva etiqueta «Google Sheets», target _blank con rel="noopener noreferrer", URL y nota escapadas y SIN botón Descargar', tSh.length > 50 && /Google Sheets/.test(tSh) && /target="_blank" rel="noopener noreferrer"/.test(tSh) && !/data-ag="ref-bajar"/.test(tSh) && !/<img/.test(tSh) && !tSh.includes('<script>') && tSh.includes('&lt;script&gt;alert(1)&lt;/script&gt; &quot;n&quot;') && !tSh.includes('a="x"') && !/<y>/.test(tSh) && tSh.includes('&amp;b=')); /* urlSegura ya codifica " y <; igual la pantalla escapa el & */
          check('UI documentos: un link común sigue con su botón Descargar y con rel="noopener"', /data-ag="ref-bajar"/.test(hR) && /href="https:\/\/referencias\.test\/reel-1" target="_blank" rel="noopener"/.test(hR));
          /* un link de Sheets viejo (sin la marca en el índice) y un link con un documento en la descarga (datos viejos): ni Descargar ni <img> */
          const lkDoc = AGB.agregarLink({ destino: idUi, url: 'https://example.com/doc-viejo' }).referencia;
          const ixV = JSON.parse(fsx.readFileSync(refsPath, 'utf8'));
          delete ixV.referencias.find((r) => r.id === dSh.id).sheets;
          const rLd = ixV.referencias.find((r) => r.id === lkDoc.id); rLd.descarga = { estado: 'lista', ruta: 'x', archivo: 'bajado.pdf', error: '' };
          fsx.writeFileSync(refsPath, JSON.stringify(ixV));
          AGR.est = estR(); ctxR.R_pintar();
          const hV = raizR.h, bV = hV.slice(hV.indexOf('id="ag-refs-' + idUi + '"'), hV.indexOf('data-ag-subir="' + idUi + '"'));
          const tV = (id) => { const k = bV.indexOf('data-id="' + id + '"'); const a2 = bV.lastIndexOf('<div class="ag-ref">', k); const b2 = bV.indexOf('<div class="ag-ref">', k); return bV.slice(a2, b2 < 0 ? undefined : b2); };
          check('UI documentos: un link de Sheets viejo (sin la marca en el índice) igual sale con etiqueta Google Sheets, noreferrer y sin botón Descargar', tV(dSh.id).length > 50 && /Google Sheets/.test(tV(dSh.id)) && /rel="noopener noreferrer"/.test(tV(dSh.id)) && !/data-ag="ref-bajar"/.test(tV(dSh.id)));
          check('UI documentos: una ref link con un documento como archivo bajado no pinta <img>', tV(lkDoc.id).length > 50 && !/<img/.test(tV(lkDoc.id)) && />PDF</.test(tV(lkDoc.id)));
        }
        /* click · Producir video en dos pasos */
        const clicR = (ds) => { const btn = { dataset: ds }; btn.closest = () => btn; return lsR.click({ target: btn }); };
        AGR.est = estR(); llamR.length = 0;
        respApi = (ruta, cuerpo) => (ruta === '/api/agencia/producir-video' ? (cuerpo.confirmar ? { ok: true } : { necesitaConfirmar: true, costo: { usd: 3, n: 1 } }) : estR());
        confirmaR = false; await clicR({ ag: 'producir-video', id: idPv });
        const pasos1 = llamR.filter((c) => c.ruta === '/api/agencia/producir-video');
        confirmaR = true; llamR.length = 0; await clicR({ ag: 'producir-video', id: idPv });
        const pasos2 = llamR.filter((c) => c.ruta === '/api/agencia/producir-video');
        check('UI: «Producir video» pregunta primero (sin confirmar) y solo manda confirmar:true si la dirección acepta el gasto', pasos1.length === 1 && !pasos1[0].cuerpo.confirmar && pasos2.length === 2 && pasos2[1].cuerpo.confirmar === true && pasos2[1].cuerpo.idea === idPv);
        /* subir: el archivo tal cual por la ruta cruda, con su error por archivo */
        respApi = () => estR(); fetchR.length = 0; alertasR.length = 0;
        respFetch = (u) => (/nombre=malo/.test(u) ? { ok: false, status: 400, json: async () => ({ error: 'El contenido no coincide con la extensión .jpg: no se guardó.' }) } : { ok: true, status: 200, json: async () => ({ ok: true, referencias: AGB.estadoReferencias().referencias, perfiles: [], perfilesPorDefecto: false, ffmpeg: null }) });
        const fBien = { name: 'bien ñ.jpg', size: 1000 }, fMalo = { name: 'malo.jpg', size: 10 }, fGrande = { name: 'enorme.mp4', size: 51 * 1024 * 1024 };
        const seq0 = AGR.seq;
        lsR.change({ target: { dataset: { agSubir: idP }, files: [fBien, fMalo, fGrande], value: 'x' } });
        for (let k = 0; k < 12; k++) await espera();
        check('UI: elegir archivos los sube de a uno con cuerpo crudo application/octet-stream a /api/agencia/referencias/subir (destino y nombre en la query, codificados), sin pasar por JSON', fetchR.length === 2 && fetchR[0].u === '/api/agencia/referencias/subir?destino=' + encodeURIComponent(idP) + '&nombre=' + encodeURIComponent('bien ñ.jpg') && fetchR[0].o.method === 'POST' && fetchR[0].o.headers['Content-Type'] === 'application/octet-stream' && fetchR[0].o.body === fBien);
        check('UI: un error de un archivo (el servidor lo rechaza, o pesa más de 50 MB y ni se manda) queda a la vista por archivo sin cortar los demás', /malo\.jpg: El contenido no coincide/.test(AGR.errRef[idP]) && /enorme\.mp4: pesa más de 50 MB/.test(AGR.errRef[idP]) && fetchR.every((c) => !/enorme/.test(c.u)) && AGR.abiertas.has(idP));
        check('UI: la subida sube AG.seq al empezar y al terminar (una lectura que salió antes no pisa lo que vuelve) y no deja mutaciones vivas', AGR.vivas === 0 && AGR.seq - seq0 >= 4);
        /* proponer con archivos y links: primero la idea, después sus referencias */
        elsR['ag-p-consigna'] = { value: 'CONSIGNA UI', id: 'ag-p-consigna' }; elsR['ag-p-links'] = { value: 'https://a.test/x\n\n https://b.test/y ' };
        AGR.propArchivos = [{ name: 'prop.png', size: 100 }]; AGR.proponiendo = true;
        respApi = (ruta) => (ruta === '/api/agencia/proponer' ? Object.assign(estR(), { idNueva: idF }) : (/referencias\/link/.test(ruta) ? { ok: true, referencias: AGB.estadoReferencias().referencias } : estR()));
        fetchR.length = 0; llamR.length = 0;
        await clicR({ ag: 'proponer-enviar' });
        const linksPost = llamR.filter((c) => /referencias\/link/.test(c.ruta));
        check('UI: proponer con archivos y links crea la idea y después sube cada archivo y agrega cada link a la idea NUEVA (idNueva del servidor)', llamR[0].ruta === '/api/agencia/proponer' && fetchR.length === 1 && fetchR[0].u.includes('destino=' + encodeURIComponent(idF)) && linksPost.length === 2 && linksPost.every((c) => c.cuerpo.destino === idF) && linksPost.map((c) => c.cuerpo.url).join() === 'https://a.test/x,https://b.test/y' && AGR.propArchivos.length === 0);
        AGR.proponiendo = true; AGR.propArchivos = Array.from({ length: 11 }, (_, k) => ({ name: 'f' + k + '.png', size: 1 })); llamR.length = 0; fetchR.length = 0;
        await clicR({ ag: 'proponer-enviar' });
        check('UI: más de 10 archivos en la propuesta se frena en la pantalla antes de crear nada', llamR.filter((c) => c.ruta === '/api/agencia/proponer').length === 0 && /Máximo 10 archivos/.test(AGR.errProp));
        /* referencias: acciones por mutar() contra las rutas nuevas */
        AGR.propArchivos = []; AGR.proponiendo = false; AGR.est = estR(); llamR.length = 0; confirmaR = true;
        respApi = (ruta) => (/agencia\/referencias|agencia\/perfiles/.test(ruta) ? { ok: true, referencias: AGB.estadoReferencias().referencias, perfiles: [], perfilesPorDefecto: false } : estR());
        await clicR({ ag: 'ref-etq', id: pImg.id, e: 'ritmo' });
        await clicR({ ag: 'ref-borrar', id: pImg.id });
        await clicR({ ag: 'ref-bajar', id: pLnk.id });
        await clicR({ ag: 'perfil-baja', id: 'stats.arg' });
        await clicR({ ag: 'perfil-nota', id: 'stats.arg' });
        const cll = (r) => llamR.find((c) => c.ruta === r);
        check('UI: etiquetar, borrar, descargar y los perfiles van por mutar() a sus rutas con el cuerpo esperado (la etiqueta se suma a las que ya tenía)', JSON.stringify(cll('/api/agencia/referencias/editar').cuerpo) === JSON.stringify({ id: pImg.id, etiquetas: ['estilo', 'formato', 'ritmo'] }) && cll('/api/agencia/referencias/borrar').cuerpo.id === pImg.id && cll('/api/agencia/referencias/descargar').cuerpo.id === pLnk.id && llamR.filter((c) => c.ruta === '/api/agencia/perfiles').map((c) => c.cuerpo.accion).join() === 'baja,nota' && llamR.filter((c) => c.ruta === '/api/agencia/perfiles')[1].cuerpo.nota === 'nota nueva');
        confirmaR = false; llamR.length = 0; await clicR({ ag: 'ref-borrar', id: pImg.id }); await clicR({ ag: 'ref-bajar', id: pLnk.id }); await clicR({ ag: 'perfil-baja', id: 'stats.arg' });
        check('UI: borrar, descargar y quitar un perfil piden confirmación y no hacen nada si se cancela', llamR.length === 0);
        AGR.est = estR(); AGR.est.refs.referencias[0].video = { estado: 'procesando', cuadros: [] };
        const procesando = ctxR.R_proc();
        AGR.est.refs.referencias.forEach((r) => { r.video = null; r.descarga = { estado: 'no' }; });
        const quieto = ctxR.R_proc();
        AGR.est.refs.referencias[0].descarga = { estado: 'bajando' };
        const bajando = ctxR.R_proc();
        AGR.est = estR(); AGR.est.refs = null; AGR.est.errRefs = 'roto <x>'; ctxR.R_pintar();
        check('UI: un video procesándose o un link bajándose mantiene el polling (refsEnProceso), y sin referencias (índice roto) el tablero se pinta igual y lo dice escapado', procesando === true && quieto === false && bajando === true && /No pude leer las referencias: roto &lt;x&gt;/.test(raizR.h));
        /* ===== Director, cerebro y aprendizaje (2026-12-10) ===== */
        titulo('Agencia · director, cerebro, moldes y aprendizaje');
        {
          instalar();
          const PNG2 = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
          const nuevaD = (formato) => AGB.proponer({ consigna: 'DIRECTOR ' + Math.random(), formato: formato || 'carrusel' }).idNueva;
          const ideaD = (id) => AGB.banco().ideas.find((x) => x.id === id);
          const aprFile = pth.join(dirA, 'agencia', 'aprendizaje.json');
          const leerApr = () => JSON.parse(fsx.readFileSync(aprFile, 'utf8'));
          const stubD = (resp) => { AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, typeof resp === 'string' ? resp : JSON.stringify(resp), { herramientas: [], turnos: 1 })); }; };
          const TODOS = ['gancho-marcador', 'duelo', 'barras', 'linea', 'perfil', 'cancha', 'captura', 'pregunta', 'texto'];
          const MALO = '<script>alert(1)</script>"\'&';
          const datosTodos = {
            'gancho-marcador': { marcadores: [{ valor: '−2', etiqueta: MALO }, { valor: '0:05', etiqueta: 'Reloj' }, { valor: '3', etiqueta: 'x' }, { valor: '4', etiqueta: 'sobra' }] },
            duelo: { a: { rol: MALO, valor: '48/142', detalle: [MALO, 'b', 'c', 'd'] }, b: { rol: 'B', valor: '31/90', detalle: ['x'] }, liga: { etiqueta: 'Liga', valor: '34%' }, filtro: [MALO, 'f2', 'f3', 'f4', 'f5'] },
            barras: { metricas: [{ nombre: MALO, liga: 150, filas: [{ q: 'A', valor: '18', pct: 72 }, { q: 'B', valor: '15', pct: 999 }] }], conclusion: MALO },
            linea: { ejes: [MALO, 'F2'], series: [{ q: 'A', puntos: [30, 34, 41, 'x', 38] }, { q: 'B', puntos: [40, 30] }], apoyo: [MALO] },
            perfil: { a: { rol: MALO, chips: [MALO, 'c2'], lectura: MALO }, b: { rol: 'B', chips: ['t'], lectura: 'l' }, sello: MALO },
            cancha: { jugadores: [{ id: '1', x: 50, y: 75, tono: 'a' }, { id: MALO, x: 500, y: -9, tono: 'zzz' }], pasos: [{ texto: MALO, flechas: [{ de: [50, 75], a: [22, 57], tipo: 'pase' }, { de: [30, 30], a: [25, 50], tipo: 'bloqueo' }, { de: [20, 55], a: [45, 15], tipo: 'corte' }] }], pie: MALO },
            captura: { lectura: MALO }, pregunta: { llamados: [MALO, 'dos', 'tres'] }, texto: {},
          };
          const ideaM = (molde, extra) => ({ id: 'x', datos: { formato: 'carrusel', direccion: { serie: 'BAJO LA LUPA', pie: 'Fase regular · 31 partidos · al 27/03/2026' }, placas: [Object.assign({ n: 1, rol: 'evidencia', molde, clave: 'tira', titulo: 'Quién tira la última', texto: 'Bajada ' + MALO, datos: datosTodos[molde] }, extra || {})] } });
          const dibujos = { 'gancho-marcador': /class="marcadores"/, duelo: /class="duelo"/, barras: /class="barras"/, linea: /<svg class="gl"/, perfil: /class="perfil"/, cancha: /<svg class="cancha-svg"/, captura: /class="lect/, pregunta: /class="pregunta"/, texto: /class="baj/ };
          for (const m of TODOS) {
            const h = AGB.renderPieza(ideaM(m), {});
            check('moldes · «' + m + '» se dibuja con su marca, la paleta del logo y todo escapado', dibujos[m].test(h) && /data-molde="/.test(h) && !/<script>alert/.test(h) && !/#f97316|#0b1220|#1e293b/i.test(h) && /#0A1930/.test(h) && /<em data-capa="clave">tira<\/em>/.test(h) && /BAJO LA LUPA/.test(h) && /Fase regular · 31 partidos · al 27\/03\/2026/.test(h) && /1 \/ 1/.test(h) && /class="firma">Link en Bio \| @motorstats\.ar<\/span>/.test(h) && (h.match(/@motorstats\.ar/g) || []).length === 1);
          }
          const hBar = AGB.renderPieza(ideaM('barras'), {});
          check('moldes · barras: el ancho sale del número acotado (999 → 100 %, liga 150 → 100 %) y las barras animan', /style="width:72%"/.test(hBar) && /style="width:100%"/.test(hBar) && /class="marca" style="left:100%"/.test(hBar) && /a-barra/.test(hBar));
          const hCan = AGB.renderPieza(ideaM('cancha'), {});
          check('moldes · cancha: líneas del módulo del panel, jugadores acotados 0-100, tres tipos de flecha y ningún número fuera de rango', /cancha-lineas/.test(hCan) && /fl-pase/.test(hCan) && /fl-bloqueo/.test(hCan) && /fl-corte/.test(hCan) && /jug-neutro/.test(hCan) && !/NaN|Infinity|undefined/.test(hCan) && /cx="150"/.test(hCan) && /cy="0"/.test(hCan));
          check('moldes · línea: un punto no numérico queda como hueco (null) y el trazo anima', (AGB.limpiarDatosMolde('linea', datosTodos.linea).series[0].puntos.length === 5 && AGB.limpiarDatosMolde('linea', datosTodos.linea).series[0].puntos[3] === null) && /a-traza/.test(AGB.renderPieza(ideaM('linea'), {})));
          const hDu = AGB.renderPieza(ideaM('duelo'), {});
          check('moldes · duelo: topes (3 detalles: el primero es la etiqueta del número y los otros dos van en la lista, 4 chips) y las dos cartas entran por los costados', (hDu.match(/<li>/g) || []).length === 2 && (hDu.match(/class="etq"/g) || []).length === 2 && (hDu.match(/<span>/g) || []).length === 5 && /a-izq/.test(hDu) && /a-der/.test(hDu));
          check('moldes · un molde inválido o sin datos cae a «texto» y nunca rompe', ['inventado', '', null, 7].every((m) => /data-molde="texto"/.test(AGB.renderPieza(ideaM(m), {}))) && ['duelo', 'barras', 'linea', 'perfil', 'cancha', 'gancho-marcador'].every((m) => /data-molde="texto"/.test(AGB.renderPieza(ideaM(m, { datos: 'basura' }), {}))) && /data-molde="texto"/.test(AGB.renderPieza(ideaM('barras', { datos: { metricas: [{ filas: [] }] } }), {})));
          check('moldes · limpiarDatosMolde es idempotente y acota (pct, liga, coordenadas)', (() => { const a = AGB.limpiarDatosMolde('barras', datosTodos.barras); return JSON.stringify(AGB.limpiarDatosMolde('barras', a)) === JSON.stringify(a) && a.metricas[0].filas[1].pct === 100 && a.metricas[0].liga === 100; })() && AGB.limpiarDatosMolde('cancha', datosTodos.cancha).jugadores[1].x === 100 && AGB.limpiarDatosMolde('cancha', datosTodos.cancha).jugadores[1].tono === 'neutro');
          check('moldes · la plantilla tiene animaciones a-*, retrasos d1…d9, reposo completo (both) y respeta prefers-reduced-motion', ['sube', 'izq', 'der', 'pop', 'barra', 'traza', 'aro', 'fade'].every((a) => new RegExp('\\.a-' + a + '\\{').test(hDu)) && /\.d9\{/.test(hDu) && /\.d1\{/.test(hDu) && /both/.test(hDu) && /prefers-reduced-motion:reduce/.test(hDu) && !/<script/i.test(hDu));
          const hCap = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'captura', titulo: 'Panel', texto: 't', ref: 'r1' }] } }, { referencias: [{ id: 'r1', tipo: 'archivo', ideas: ['x'], carpeta: '2026-12-10-p1', archivo: 'a.pdf' }] });
          check('moldes · captura con un ref que no es imagen no rompe y no pinta <img>', /data-molde="captura"/.test(hCap) && !/<img/.test(hCap));

          /* La captura con la imagen real, la regla de la captura y la dirección */
          const idC = nuevaD('carrusel');
          const rC = AGB.subirReferencia({ destino: idC, nombre: 'panel.png', buffer: PNG2 }).referencia;
          const placasV = [1, 2, 3].map((n) => ({ n, rol: n === 2 ? 'evidencia' : 'gancho', titulo: 'P' + n, texto: 'X' + n, molde: 'duelo', datos: { a: { rol: 'A' } } }));
          const bruto = { titulo: 'T', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { descripcion: 'd' }, placas: placasV,
            direccion: { sentido: 'S'.repeat(500), serie: 'BAJO LA LUPA', tono: 'T'.repeat(300), pie: 'P'.repeat(300), arco: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((n) => ({ molde: n === 2 ? 'nada' : 'duelo', para: 'q'.repeat(300) })) } };
          const vD = AGB.validarBorrador(bruto, ideaD(idC));
          check('regla de la captura: con imágenes y ninguna placa con ref, y todas con molde rico, entra una placa «captura» nueva antes del cierre y queda anotado', vD.datos.placas.length === 4 && vD.datos.placas[2].ref === rC.id && vD.datos.placas[2].molde === 'captura' && vD.datos.placas[1].molde === 'duelo' && !vD.datos.placas[0].ref && vD.ajustesAutomaticos.length === 1 && /captura/.test(vD.ajustesAutomaticos[0]));
          check('regla de la captura: si ya hay una placa con ref válido no se toca nada; sin imágenes tampoco', (() => { const p2 = JSON.parse(JSON.stringify(placasV)); p2[0].ref = rC.id; p2[0].molde = 'texto'; delete p2[0].datos; const v = AGB.validarBorrador(Object.assign({}, bruto, { placas: p2 }), ideaD(idC)); return !v.ajustesAutomaticos && v.datos.placas[0].ref === rC.id && v.datos.placas[1].molde === 'duelo'; })() && !AGB.validarBorrador(bruto, ideaD(nuevaD('carrusel'))).ajustesAutomaticos);
          check('validarBorrador: guarda direccion con topes (sentido 300, tono 200, pie 160, arco regenerado contra las 4 placas finales, molde inválido → texto, para 200)', vD.datos.direccion.sentido.length === 300 && vD.datos.direccion.tono.length === 200 && vD.datos.direccion.pie.length === 160 && vD.datos.direccion.arco.length === 4 && vD.datos.direccion.arco[1].molde === 'texto' && vD.datos.direccion.arco[0].para.length === 200 && vD.datos.direccion.serie === 'BAJO LA LUPA');
          check('validarBorrador: sin dirección o con basura no inventa nada', !('direccion' in AGB.validarBorrador(Object.assign({}, bruto, { direccion: 'x' }), ideaD(idC)).datos) && AGB.validarDireccion({}) === null && AGB.validarDireccion([1]) === null);
          const hImg = AGB.renderPieza({ id: idC, datos: { placas: [{ n: 1, molde: 'captura', titulo: 'Panel', texto: 't', ref: rC.id }] } }, { referencias: AGB.estadoReferencias().referencias.filter((r) => (r.ideas || []).includes(idC)) });
          check('moldes · captura con una imagen de la idea pinta <img class="ref"> en su marco', /data-capa="imagen">.*<img class="ref" src="\/agencia\/referencias\//.test(hImg) && /class="marco navegador/.test(hImg));

          /* servirPlantilla: visor, nonce y CSP */
          const regV = { get: {}, post: {} };
          AGB.montar({ get: (r, ...h) => { regV.get[r] = h; }, post: (r, ...h) => { regV.post[r] = h; } }, (f) => f);
          const resV = () => { const r = { codigo: 200, cuerpo: null, cab: {} }; r.status = (c) => { r.codigo = c; return r; }; r.end = (m) => { r.cuerpo = m; return r; }; r.setHeader = (k, v) => { r.cab[k] = v; }; return r; };
          const pideV = (id, query) => { const r = resV(); regV.get['/agencia/plantilla/:id'][0]({ params: { id }, query }, r); return r; };
          { let f = null; if (regV.get['/agencia/isotipo.png']) regV.get['/agencia/isotipo.png'][0]({}, { sendFile: (x) => { f = x; } });
            check('marco · el isotipo se sirve del propio servidor (icons/app-512.png), así la CSP img-src \'self\' no cambia', !!f && /icons[\\/]app-512\.png$/.test(f) && fs.existsSync(f)); }
          const idV = nuevaD('carrusel'); conBorrador(idV);
          const rSin = pideV(idV, {}), rVis = pideV(idV, { visor: '1' }), rVis2 = pideV(idV, { visor: '1' });
          const nonceCsp = (r) => (/script-src 'nonce-([A-Za-z0-9_-]+)'/.exec(r.cab['Content-Security-Policy']) || [])[1];
          check('plantilla sin visor: la CSP no tiene script-src y la página no lleva <script>', !/script-src/.test(rSin.cab['Content-Security-Policy']) && !/<script/i.test(rSin.cuerpo));
          check('plantilla con ?visor=1: el nonce de la CSP coincide con el del <script nonce>, es nuevo en cada respuesta y trae ▶, línea de tiempo y Confección', !!nonceCsp(rVis) && rVis.cuerpo.includes('<script nonce="' + nonceCsp(rVis) + '">') && nonceCsp(rVis) !== nonceCsp(rVis2) && /▶ todas/.test(rVis.cuerpo) && /type="range"/.test(rVis.cuerpo) && /Confección/.test(rVis.cuerpo) && /getAnimations/.test(rVis.cuerpo) && /data-capa=/.test(rVis.cuerpo) && (rVis.cuerpo.match(/<script/g) || []).length === 1);
          check('renderPieza: visor sin nonce válido no emite ningún <script>', !/<script/i.test(AGB.renderPieza(ideaM('duelo'), { visor: true })) && !/<script/i.test(AGB.renderPieza(ideaM('duelo'), { visor: true, nonce: '"><script>' })));

          /* El cerebro */
          const estiloTmp = pth.join(dirA, 'ESTILO_TEST.md');
          const estiloAntes = process.env.AGENCIA_ESTILO;
          fsx.writeFileSync(estiloTmp, 'REGLA_UNICA_DE_ESTILO ' + 'x'.repeat(50000));
          process.env.AGENCIA_ESTILO = estiloTmp;
          const bcCon = AGB.bloqueCerebro();
          fsx.writeFileSync(estiloTmp, 'OTRA_REGLA_EDITADA');
          check('bloqueCerebro: incluye el ESTILO_PIEZA.md si existe, con tope de 40 KB (el real ya pesa 24 KB con el §0), y lo relee en cada llamada (sin caché)', /REGLA_UNICA_DE_ESTILO/.test(bcCon) && bcCon.length < 40 * 1024 + 3000 && /node centro-mando\/consultar\.js --liga/.test(bcCon) && /GUIA_IDEA\.md/.test(bcCon) && bcCon.length > 39 * 1024 && /LA PLATAFORMA Y LA DEMO/.test(bcCon) && /OTRA_REGLA_EDITADA/.test(AGB.bloqueCerebro()) && !/REGLA_UNICA/.test(AGB.bloqueCerebro()) && /PATRONES_VISUALES\.md/.test(bcCon) && /GUIONES_Y_COPY\.md/.test(bcCon));
          process.env.AGENCIA_ESTILO = pth.join(dirA, 'no-existe.md');
          const bcSin = AGB.bloqueCerebro();
          check('bloqueCerebro: sin el archivo va el resumen embebido (paleta, moldes y voz) y sigue igual', /#0A1930/.test(bcSin) && /gancho-marcador/.test(bcSin) && /integrante más de tu cuerpo técnico/.test(bcSin) && /SGADD/.test(bcSin) && /PATRONES_VISUALES\.md/.test(bcSin));
          fsx.writeFileSync(estiloTmp, 'x'.repeat(20 * 1024) + ' MARCA_FINAL_ESTILO');
          process.env.AGENCIA_ESTILO = estiloTmp;
          check('estilo: un archivo de 20 KB entra entero, con su última regla (con el tope de 14 KB se cortaba)', /MARCA_FINAL_ESTILO/.test(AGB.bloqueCerebro()));
          process.env.AGENCIA_ESTILO = estiloAntes;

          /* Las carpetas hermanas: se nombran solo si existen */
          const cerTmp = pth.join(dirA, 'cerebro-t'), herTmp = pth.join(dirA, 'herr-t'), ingTmp = pth.join(dirA, 'ing-t'), motTmp = pth.join(dirA, 'mot-t');
          fsx.mkdirSync(cerTmp); fsx.mkdirSync(herTmp); fsx.mkdirSync(ingTmp); fsx.mkdirSync(motTmp);
          const herm = { c: process.env.AGENCIA_CEREBRO, h: process.env.AGENCIA_HERRAMIENTAS, i: process.env.AGENCIA_INGESTA, m: process.env.AGENCIA_MOTOR };
          const sinHermanas = AGB.bloqueCerebro();
          process.env.AGENCIA_CEREBRO = cerTmp; process.env.AGENCIA_HERRAMIENTAS = herTmp; process.env.AGENCIA_INGESTA = ingTmp; process.env.AGENCIA_MOTOR = motTmp;
          const conHermanas = AGB.bloqueCerebro();
          process.env.AGENCIA_CEREBRO = herm.c; process.env.AGENCIA_HERRAMIENTAS = herm.h; process.env.AGENCIA_INGESTA = herm.i; process.env.AGENCIA_MOTOR = herm.m;
          check('todo el proyecto: la plataforma y la demo se nombran siempre; la ingesta (ESPECIFICACION_DATOS_PBP) y el motor (METRICAS.md) solo si existen, y ninguna deja sacar config ni clientes a una pieza', /LA PLATAFORMA Y LA DEMO \(solo lectura/.test(sinHermanas) && /demo\//.test(sinHermanas) && !/DE DÓNDE SALE EL DATO/.test(sinHermanas) && conHermanas.includes(ingTmp) && /ESPECIFICACION_DATOS_PBP/.test(conHermanas) && conHermanas.includes(motTmp) && /METRICAS\.md/.test(conHermanas) && /Nada de config\//.test(conHermanas) && /Nada de cliente\//.test(conHermanas));
          /* Las decisiones del cerebro: los títulos de todas y la más nueva entera */
          const decDir = pth.join(cerTmp, 'decisiones'); fsx.mkdirSync(decDir);
          fsx.writeFileSync(pth.join(decDir, '2026-01-01-vieja.md'), '# Decisión VIEJA_TITULO\nCUERPO_VIEJO');
          fsx.writeFileSync(pth.join(decDir, '2026-02-01-nueva.md'), '# Decisión NUEVA_TITULO\nCUERPO_NUEVO ' + 'y'.repeat(6000));
          fsx.writeFileSync(pth.join(decDir, 'notas.txt'), 'NO_ES_DECISION');
          process.env.AGENCIA_CEREBRO = cerTmp;
          const dc = AGB.decisionesCerebro(), bcDec = AGB.bloqueCerebro();
          process.env.AGENCIA_CEREBRO = herm.c;
          check('cerebro: las decisiones van PEGADAS (títulos de todas, la más nueva primero, y la más nueva entera hasta 4 KB), sin otros archivos; sin carpeta, nada', /^DECISIONES DEL CEREBRO/.test(dc) && dc.indexOf('NUEVA_TITULO') < dc.indexOf('VIEJA_TITULO') && /CUERPO_NUEVO/.test(dc) && !/CUERPO_VIEJO/.test(dc) && !/NO_ES_DECISION/.test(dc) && dc.length < 4 * 1024 + 600 && bcDec.includes('CUERPO_NUEVO') && AGB.decisionesCerebro() === '');
          /* Las instrucciones generales llegan a los prompts */
          const bI = { criterio: { reglas: [] }, instrucciones: [{ cuando: '2026-12-01T10:00', de: 'dirección', texto: 'INSTR_VIEJA' }].concat(Array.from({ length: 8 }, (_, k) => ({ cuando: '2026-12-1' + k + 'T10:00', de: k === 7 ? 'decisión SÍ' : 'dirección', texto: 'INSTR_' + k }))).concat([{ cuando: '2026-12-20', de: 'mkt-cmo', texto: 'DE_UN_AGENTE' }]) };
          const bi = AGB.bloqueInstrucciones(bI);
          check('instrucciones generales: las 8 más nuevas de la dirección (y sus decisiones), la más nueva primero; lo que contesta un agente no entra; y viajan con el criterio', /^LO QUE LA DIRECCIÓN INDICÓ EN GENERAL/.test(bi) && bi.indexOf('INSTR_7') < bi.indexOf('INSTR_0') && /decisión SÍ: INSTR_7/.test(bi) && !/INSTR_VIEJA/.test(bi) && !/DE_UN_AGENTE/.test(bi) && AGB.bloqueCriterio(bI).includes('INSTR_7') && AGB.bloqueInstrucciones({ instrucciones: [] }) === '');
          check('carpetas hermanas: el cerebro nombra decisiones/ y repos solo si las carpetas existen', conHermanas.includes('CONTEXTO DE NEGOCIO (solo lectura') && conHermanas.includes(cerTmp) && /decisiones\//.test(conHermanas) && /nada de precios, clientes ni montos/.test(conHermanas) && conHermanas.includes(herTmp + '/repos') && !/decisiones\/|HERRAMIENTAS DE PRODUCCIÓN/.test(sinHermanas));

          /* El marco de marca, pegado */
          const marco = () => (typeof AGB.bloqueMarco === 'function' ? AGB.bloqueMarco() : null);
          const memTmp = pth.join(dirA, 'MEM_T.md'), briefTmp = pth.join(dirA, 'BRIEF_T.md');
          fsx.writeFileSync(memTmp, ['## 2. Cliente', '### 2.4 x', 'NO_24', '### 2.5 Marco operativo', 'SI_MARCO_25', '#### sub', 'SI_SUB_25', '## 3. Voz', 'NO_MEM_3'].join('\r\n'));
          fsx.writeFileSync(briefTmp, ['## 0. En una página', 'NO_BRIEF_0', '## 8. Para la Agencia (versión consumible)', 'SI_BRIEF_8', '### 8.1', 'SI_SUB_8', '## 9. Gestión', 'NO_BRIEF_9'].join('\n'));
          const sinMarco = marco();
          const hermM = { m: process.env.AGENCIA_MEMORIA, b: process.env.AGENCIA_BRIEF };
          process.env.AGENCIA_MEMORIA = memTmp; process.env.AGENCIA_BRIEF = briefTmp;
          const idMa = nuevaD('carrusel'); conBorrador(idMa);
          const bMa = AGB.banco(), iMa = ideaD(idMa), iMaH = Object.assign({}, iMa, { datos: Object.assign({}, iMa.datos, { formato: 'historias' }) });
          const argMa = { desde: 'P1', obligatorios: ['a'], aCorrer: ['P1'], yaAprobadas: [], previas: {}, ficha: 'f.md' };
          const conMarco = { borrador: AGB.promptBorrador(bMa, iMa), historias: AGB.promptBorrador(bMa, iMaH), producir: AGB.promptProducir(bMa, iMa), puertas: AGB.promptPuertas(bMa, iMa, idMa, argMa), control: AGB.promptControl(bMa, iMa, idMa) };
          check('marco: borrador, historias, producir, puertas y control llevan PEGADOS §2.5 y BRIEF §8 (y nada de las otras secciones), después del cerebro', Object.values(conMarco).every((p) => ['SI_MARCO_25', 'SI_SUB_25', 'SI_BRIEF_8', 'SI_SUB_8'].every((x) => p.includes(x)) && !/NO_24|NO_MEM_3|NO_BRIEF_0|NO_BRIEF_9/.test(p) && p.indexOf('EL MARCO DE MARCA') > p.indexOf('EL CEREBRO DE MOTORSTATS')));
          check('marco: borrador, historias, producir y control mandan leer también la investigación de cliente', ['borrador', 'historias', 'producir', 'control'].every((k) => /INVESTIGACION_CLIENTE_CLASE3\.md \(buyer persona §0/.test(conMarco[k])));
          fsx.writeFileSync(memTmp, '### 2.5 Editado\nRELEIDO_DEL_DISCO ' + 'y'.repeat(20000));
          const largo = marco();
          check('marco: se relee en cada llamada y el tope combinado es 16 KB; sin ninguno de los dos archivos el bloque es vacío', sinMarco === '' && /RELEIDO_DEL_DISCO/.test(largo) && largo.length < 16 * 1024 + 400 && largo.length > 16 * 1024);
          process.env.AGENCIA_MEMORIA = hermM.m; process.env.AGENCIA_BRIEF = hermM.b;

          /* Los prompts llevan cerebro, dirección y aprendizaje */
          const idP2 = nuevaD('carrusel'); conBorrador(idP2);
          editarBanco(idP2, (i) => { i.datos.direccion = { sentido: 'SENTIDO_DEL_DIRECTOR', serie: 'BAJO LA LUPA', tono: 'TONO_X', pie: 'PIE_X', arco: [{ n: 1, molde: 'duelo', para: 'PARA_X' }] }; });
          AGB.accion({ id: idP2, accion: 'editar', cambios: { lectura: 'LECTURA_CORREGIDA_ANTES_DESPUES' } });
          const bP = AGB.banco(), iP = ideaD(idP2);
          const pr = {
            borrador: AGB.promptBorrador(bP, iP), historias: AGB.promptBorrador(bP, Object.assign({}, iP, { datos: Object.assign({}, iP.datos, { formato: 'historias' }) })), control: AGB.promptControl(bP, iP, idP2),
            puertas: AGB.promptPuertas(bP, iP, idP2, { desde: 'P1', obligatorios: ['a'], aCorrer: ['P1'], yaAprobadas: [], previas: {}, ficha: 'f.md' }), chat: AGB.promptChat(bP, 'mkt-cmo', iP, 'hola'), producir: AGB.promptProducir(bP, iP), video: AGB.promptVideo(bP, iP),
          };
          check('prompts · todos llevan el cerebro (los 7 prompts)', Object.values(pr).every((p) => /EL CEREBRO DE MOTORSTATS/.test(p) && /PATRONES_VISUALES\.md/.test(p)));
          check('prompts · control, puertas, chat, producir y video llevan el BRIEF DEL DIRECTOR con su sentido y arco', ['control', 'puertas', 'chat', 'producir', 'video'].every((k) => /BRIEF DEL DIRECTOR/.test(pr[k]) && /SENTIDO_DEL_DIRECTOR/.test(pr[k]) && /1 · duelo · para PARA_X/.test(pr[k])));
          check('prompts · borrador (carrusel e historias), control y puertas llevan lo aprendido', ['borrador', 'historias', 'control', 'puertas'].every((k) => /LO QUE LA DIRECCIÓN YA CORRIGIÓ: no repitas esos errores/.test(pr[k]) && /LECTURA_CORREGIDA_ANTES_DESPUES/.test(pr[k])));
          check('prompts · el borrador se escribe como DIRECTOR (pide direccion, arco y moldes) y el control suma la línea ESTILO y acepta clave y ref', /ESCRIBÍ PRIMERO COMO DIRECTOR/.test(pr.borrador) && /"direccion"/.test(pr.borrador) && /gancho-marcador/.test(pr.borrador) && /ESCRIBÍ PRIMERO COMO DIRECTOR/.test(pr.historias) && /- ESTILO/.test(pr.control) && /"clave"/.test(pr.control) && /"ref"/.test(pr.control) && !/titular \+ bajada por placa/.test(pr.control));
          check('prompts · sin dirección no hay brief (queda vacío)', AGB.bloqueDireccion({ datos: {} }) === '' && AGB.bloqueDireccion(null) === '');

          /* armarBorrador con dirección guardada y ajustes */
          const idB = nuevaD('carrusel');
          AGB.subirReferencia({ destino: idB, nombre: 'p.png', buffer: PNG2 });
          stubD(Object.assign({}, bruto, { direccion: { sentido: 'SENT_BORR', serie: 'EL ERROR', tono: 't', pie: 'p', arco: [{ molde: 'duelo', para: 'a' }] } }));
          AGB.armarBorrador({ idea: idB }); await espera(); await espera();
          check('armarBorrador: guarda la dirección en la idea y los ajustes automáticos (placa captura con ref)', ideaD(idB).datos.direccion.sentido === 'SENT_BORR' && ideaD(idB).ajustesAutomaticos.length === 1 && ideaD(idB).datos.placas.some((p) => p.molde === 'captura' && p.ref));
          const h1 = AGB.huella(AGB.banco(), ideaD(idB));
          editarBanco(idB, (i) => { i.datos.direccion.tono = 'otro'; });
          check('la dirección entra en la huella (cambiarla cambia lo que miran las puertas)', AGB.huella(AGB.banco(), ideaD(idB)) !== h1);

          /* editar direccion + aprendizaje */
          AGB.accion({ id: idB, accion: 'editar', cambios: { direccion: { sentido: 'SENTIDO_NUEVO', tono: 't'.repeat(500) } } });
          check('editar con direccion: cambia el sentido, topea el tono, conserva la serie y queda en el aprendizaje', ideaD(idB).datos.direccion.sentido === 'SENTIDO_NUEVO' && ideaD(idB).datos.direccion.tono.length === 200 && ideaD(idB).datos.direccion.serie === 'EL ERROR' && leerApr().correcciones.some((c) => c.campo === 'direccion.sentido' && c.antes === 'SENT_BORR' && c.despues === 'SENTIDO_NUEVO'));
          editarBanco(idB, (i) => { i.control = { estado: 'ok', cuando: new Date().toISOString() }; });
          AGB.accion({ id: idB, accion: 'editar', cambios: { direccion: { pie: 'PIE_NUEVO' } } });
          check('editar con direccion no invalida el control (como cualquier edición de texto)', ideaD(idB).control && ideaD(idB).control.estado === 'ok' && ideaD(idB).datos.direccion.pie === 'PIE_NUEVO');
          const nCorr = leerApr().correcciones.length;
          AGB.accion({ id: idB, accion: 'editar', cambios: { direccion: { pie: 'PIE_NUEVO' } } });
          check('aprendizaje: una edición que no cambia nada no registra', leerApr().correcciones.length === nCorr);

          /* placa, clave, descartar, aprobar */
          const idA = nuevaD('carrusel'); conBorrador(idA);
          const aprAntes = leerApr().correcciones.length;
          AGB.accion({ id: idA, accion: 'placa', n: 1, titulo: 'Titular nuevo', clave: 'nuevo' });
          const ultima = leerApr().correcciones.slice(-1)[0];
          check('accion placa: acepta clave, registra molde, antes y después, y solo si algo cambió', ideaD(idA).datos.placas[0].clave === 'nuevo' && ultima.idea === idA && ultima.n === 1 && ultima.molde === 'texto' && ultima.antes.titulo === 'a' && ultima.despues.titulo === 'Titular nuevo' && ultima.despues.clave === 'nuevo');
          AGB.accion({ id: idA, accion: 'placa', n: 1, titulo: 'Titular nuevo' });
          check('accion placa: sin cambios reales no suma una corrección y vaciar la clave la borra', leerApr().correcciones.length === aprAntes + 1 && (AGB.accion({ id: idA, accion: 'placa', n: 1, clave: '' }), !('clave' in ideaD(idA).datos.placas[0])));
          AGB.accion({ id: idA, accion: 'descartar', texto: 'MOTIVO_DESCARTE' });
          check('descartar con motivo registra {idea, titulo, motivo}; sin motivo no registra', leerApr().descartes.slice(-1)[0].motivo === 'MOTIVO_DESCARTE' && leerApr().descartes.slice(-1)[0].idea === idA && (() => { const n0 = leerApr().descartes.length; const x = nuevaD('carrusel'); AGB.accion({ id: x, accion: 'descartar' }); return leerApr().descartes.length === n0; })());
          editarBanco(idP2, (i) => { i.control = { estado: 'ok', cuando: new Date().toISOString() }; });
          AGB.accion({ id: idP2, accion: 'aprobar' });
          const apv = leerApr().aprobadas.slice(-1)[0];
          check('aprobar registra título, sentido y el arco (molde y titular)', apv.idea === idP2 && apv.sentido === 'SENTIDO_DEL_DIRECTOR' && apv.arco.length === 3 && /^texto: a/.test(apv.arco[0]));
          for (let k = 0; k < 70; k++) { const x = nuevaD('carrusel'); conBorrador(x); AGB.accion({ id: x, accion: 'placa', n: 1, titulo: 'T' + k }); }
          check('aprendizaje: los topes de las listas se respetan (correcciones ≤ 60)', leerApr().correcciones.length === 60);
          for (let k = 0; k < 35; k++) { const x = nuevaD('carrusel'); AGB.accion({ id: x, accion: 'descartar', texto: 'm' + k }); }
          check('aprendizaje: descartes ≤ 30 y aprobadas ≤ 12', leerApr().descartes.length === 30 && leerApr().aprobadas.length <= 12);
          check('estado() expone el aprendizaje (correcciones, pendientes, propuestas, nuevas desde la destilación)', (() => { const a = AGB.estado().aprendizaje; return a.correcciones === 60 && a.pendientes === 0 && Array.isArray(a.propuestas) && a.nuevasDesdeDestilacion > 0; })());
          check('bloqueAprendizaje: antes → después, motivos y piezas aprobadas, con tope de 5 KB', (() => { const t = AGB.bloqueAprendizaje(); return /Correcciones \(antes → después\)/.test(t) && /m34/.test(t) && /Piezas que la dirección aprobó/.test(t) && t.length <= 5 * 1024; })());

          /* Destilar */
          instalar(); llamadas.length = 0;
          stubD({ propuestas: [{ texto: 'Regla nueva uno', porQue: 'p1', evidencia: 'e1' }, { texto: 'Regla nueva uno', porQue: 'dup', evidencia: '' }, { texto: AGB.CRITERIO_INICIAL[1], porQue: 'ya existe', evidencia: '' }, { texto: 'Regla nueva dos', porQue: 'p2', evidencia: 'e2' }, { texto: 'Regla tres', porQue: '', evidencia: '' }, { texto: 'Regla cuatro', porQue: '', evidencia: '' }] });
          AGB.criterio({ accion: 'agregar', texto: AGB.CRITERIO_INICIAL[1] });
          const rAp = AGB.aprender();
          await espera(); await espera();
          check('aprender: corre con el corredor reemplazado (sonnet, esfuerzo medio, tipo aprender) y guarda como mucho 3 propuestas pendientes, deduplicadas', rAp.ok === true && llamadas.length === 1 && llamadas[0].op.tipo === 'aprender' && llamadas[0].op.modelo === 'sonnet' && llamadas[0].op.esfuerzo === 'medium' && leerApr().propuestas.length === 3 && leerApr().propuestas.every((p) => p.estado === 'pendiente' && p.id && p.texto.length <= 300) && !leerApr().propuestas.some((p) => /dup|ya existe/.test(p.porQue)));
          check('aprender: no toca el criterio por su cuenta y fija ultimaDestilacion', !AGB.estado().criterio.reglas.some((r) => r.texto === 'Regla nueva uno') && !!leerApr().ultimaDestilacion && AGB.estado().aprendizaje.pendientes === 3 && AGB.estado().aprendizaje.nuevasDesdeDestilacion === 0);
          llamadas.length = 0;
          const rNada = AGB.aprender();
          check('aprender: sin nada nuevo no corre y avisa «Nada nuevo para aprender»', llamadas.length === 0 && /Nada nuevo para aprender/.test(rNada.aviso));
          const pend = leerApr().propuestas;
          AGB.decidirAprendizaje({ id: pend[0].id, decision: 'aceptar' });
          const regA = AGB.estado().criterio.reglas.find((r) => r.texto === pend[0].texto);
          check('aceptar suma la regla a «Mi criterio» con origen «aprendida» y la escribe en criterio-vigente.md', !!regA && regA.origen === 'aprendida' && regA.activa === true && mdVigente().includes(pend[0].texto) && leerApr().propuestas[0].estado === 'aceptada');
          const nReglas = AGB.estado().criterio.reglas.length;
          AGB.decidirAprendizaje({ id: pend[1].id, decision: 'rechazar' });
          check('rechazar no suma la regla; una propuesta ya decidida, inexistente o una decisión inválida dan error', AGB.estado().criterio.reglas.length === nReglas && leerApr().propuestas[1].estado === 'rechazada' && !!lanza(() => AGB.decidirAprendizaje({ id: pend[1].id, decision: 'aceptar' })) && !!lanza(() => AGB.decidirAprendizaje({ id: 'a-999', decision: 'aceptar' })) && !!lanza(() => AGB.decidirAprendizaje({ id: pend[2].id, decision: 'x' })));
          check('montar: registra las rutas de aprender y decidir', !!regV.post['/api/agencia/aprender'] && !!regV.post['/api/agencia/aprender/decidir']);
          fsx.writeFileSync(aprFile, '{roto');
          check('aprendizaje.json ilegible: no se pisa, la acción de la dirección sigue y lo aprendido queda vacío', (() => { const x = nuevaD('carrusel'); conBorrador(x); AGB.accion({ id: x, accion: 'placa', n: 1, titulo: 'OK' }); return fsx.readFileSync(aprFile, 'utf8') === '{roto' && AGB.bloqueAprendizaje() === '' && !!AGB.estado().aprendizaje.error; })());
          fsx.rmSync(aprFile, { force: true });
          instalar();
        }

        /* ===== Director, cerebro y aprendizaje · vuelta 2 (2026-12-10) ===== */
        titulo('Agencia · vuelta 2: lo que ven control y puertas, captura sin pisar, densidad, es-AR y visor');
        {
          instalar();
          const tick = () => { const t0 = Date.now(); while (Date.now() === t0) { /* un ms de diferencia entre lo registrado y la destilación */ } };
          const regW = { get: {}, post: {} };
          AGB.montar({ get: (r, ...h) => { regW.get[r] = h; }, post: (r, ...h) => { regW.post[r] = h; } }, (f) => f);
          const PNGv = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
          const PDFv = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(32, 32)]);
          const nuevaV = () => AGB.proponer({ consigna: 'V2 ' + Math.random(), formato: 'carrusel' }).idNueva;
          const ideaV = (id) => AGB.banco().ideas.find((x) => x.id === id);
          const aprF = pth.join(dirA, 'agencia', 'aprendizaje.json');
          const leerA = () => JSON.parse(fsx.readFileSync(aprF, 'utf8'));
          const stubV = (resp) => { AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, typeof resp === 'string' ? resp : JSON.stringify(resp), { herramientas: [], turnos: 1 })); }; };
          const base = (placas, extra) => Object.assign({ titulo: 'T', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { descripcion: 'd' }, placas }, extra || {});
          const DUELO = { a: { rol: 'A', valor: '48/142', detalle: ['eFG% 52'] }, b: { rol: 'B', valor: '31/90' } };

          /* BLOQUEA · control y puertas ven molde, clave, ref y datos con todos sus números */
          const idR = nuevaV(); conBorrador(idR);
          const rImg = AGB.subirReferencia({ destino: idR, nombre: 'c.png', buffer: PNGv }).referencia;
          editarBanco(idR, (i) => { i.datos.placas = [{ n: 1, rol: 'gancho', titulo: 'a', texto: 'x', molde: 'duelo', clave: 'PAR', ref: rImg.id, datos: DUELO }, { n: 2, rol: 'dolor', titulo: 'b', texto: 'y' }, { n: 3, rol: 'cierre', titulo: 'c', texto: 'z' }]; });
          const iR = ideaV(idR), bR = AGB.banco();
          const pC = AGB.promptControl(bR, iR, idR), pP = AGB.promptPuertas(bR, iR, idR, { desde: 'P1', obligatorios: ['a'], aCorrer: ['P1'], yaAprobadas: [], previas: {}, ficha: 'f.md' }), pV = AGB.promptProducir(bR, iR);
          check('resumenIdea · control, puertas y producir ven por placa el molde, la clave, el ref y los datos del molde con TODOS sus números', [pC, pP, pV].every((p) => /molde duelo/.test(p) && /clave «PAR»/.test(p) && new RegExp('ref ' + rImg.id).test(p) && /"valor":"48\/142"/.test(p) && /"valor":"31\/90"/.test(p)));

          /* S1 · una placa con molde y datos no se descarta por la bajada vacía */
          const BARRAS = { metricas: [{ nombre: 'm', filas: [{ q: 'A', valor: '1', pct: 50 }] }] };
          const s1 = AGB.validarBorrador(base([{ rol: 'gancho', titulo: 'a', texto: 'x' }, { rol: 'evidencia', titulo: 'b', texto: '', molde: 'barras', datos: BARRAS }, { rol: 'propuesta', titulo: 'c', texto: '', molde: 'cancha', datos: { jugadores: [{ id: '1', x: 1, y: 2 }] } }, { rol: 'cierre', titulo: 'd', texto: '', molde: 'texto' }]), ideaV(nuevaV()));
          check('S1 · validarBorrador conserva las placas con molde y datos aunque el texto esté vacío (3 de 4) y descarta la vacía de molde texto', s1.datos.placas.length === 3 && s1.datos.placas[1].molde === 'barras' && s1.datos.placas[2].molde === 'cancha' && s1.datos.placas.map((p) => p.n).join() === '1,2,3');
          check('S1 · borradorCompleto cuenta esas placas (3 con contenido = completo)', AGB.borradorCompleto({ id: 'x', datos: { titulo: 't', gancho: 'g', dolor: 'd', dato: 'da', lectura: 'l', limite: 'li', ejercicio: { descripcion: 'd' }, placas: s1.datos.placas } }).ok === true);

          /* S2 · la captura nunca pisa un molde rico */
          const idS = nuevaV(); const rS = AGB.subirReferencia({ destino: idS, nombre: 's.png', buffer: PNGv }).referencia;
          const ricas = [{ rol: 'gancho', titulo: 'a', texto: 'x', molde: 'duelo', datos: DUELO }, { rol: 'evidencia', titulo: 'b', texto: 'y', molde: 'barras', datos: BARRAS }, { rol: 'cierre', titulo: 'c', texto: 'z' }];
          const sA = AGB.validarBorrador(base(ricas.map((p) => Object.assign({}, p))), ideaV(idS));
          check('S2 · si todas las placas intermedias son ricas, la captura entra como placa NUEVA antes del cierre y los moldes ricos quedan intactos', sA.datos.placas.length === 4 && sA.datos.placas[2].molde === 'captura' && sA.datos.placas[2].ref === rS.id && sA.datos.placas[0].molde === 'duelo' && sA.datos.placas[1].molde === 'barras' && sA.datos.placas[1].datos.metricas && sA.datos.placas[3].titulo === 'c' && sA.datos.placas.map((p) => p.n).join() === '1,2,3,4' && /se agregó la placa 3/.test(sA.ajustesAutomaticos[0]));
          const sB = AGB.validarBorrador(base([ricas[0], { rol: 'dolor', titulo: 'b', texto: 'y' }, { rol: 'evidencia', titulo: 'c', texto: 'z', molde: 'duelo', datos: DUELO }, ricas[2]].map((p) => Object.assign({}, p))), ideaV(idS));
          check('S2 · prefiere una placa «texto» (aunque no sea evidencia) y no toca la rica de evidencia', sB.datos.placas.length === 4 && sB.datos.placas[1].molde === 'captura' && sB.datos.placas[1].ref === rS.id && sB.datos.placas[2].molde === 'duelo' && !sB.datos.placas[2].ref);
          const sC = AGB.validarBorrador(base([ricas[0], { rol: 'evidencia', titulo: 'b', texto: 'y' }, { rol: 'dolor', titulo: 'c', texto: 'z' }, ricas[2]].map((p) => Object.assign({}, p))), ideaV(idS));
          check('S2 · entre placas «texto» elige la de rol evidencia/propuesta', sC.datos.placas[1].molde === 'captura' && sC.datos.placas[2].molde === 'texto' && sC.datos.placas.length === 4);
          const sD = AGB.validarBorrador(base(ricas.map((p) => Object.assign({}, p)), { direccion: { sentido: 's', arco: [{ molde: 'duelo' }, { molde: 'barras' }, { molde: 'pregunta', para: 'cierre' }] } }), ideaV(idS));
          check('S2 · al insertar una placa se renumera también el arco de la dirección (el cierre pasa al 4 y la captura entra en el 3)', sD.datos.direccion.arco.map((a) => a.n + ':' + a.molde).join() === '1:duelo,2:barras,3:captura,4:pregunta');

          /* S3 · densidad */
          const perfilCargado = { a: { rol: 'Creador de ventaja con mucho volumen', chips: ['USG alto y sostenido', 'AST 24% sobre el equipo', 'TS 58% en la fase', 'PPP 1,05 en jugadas'], lectura: 'Fuerza la ayuda del lado fuerte y decide con la pelota en las manos casi siempre.' }, b: { rol: 'Finalizador de transición y lado débil', chips: ['TS 61% en la fase', 'USG medio y estable', 'eFG% 55 desde el perímetro', 'TOV bajo'], lectura: 'Recibe, define rápido y se mueve sin pelota para generar la segunda opción del ataque.' }, sello: 'lectura, no dato medido' };
          const hDen = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'perfil', titulo: 'Qué tipo de jugador es cada uno', texto: 'Una bajada larga que explica por qué los dos perfiles se complementan en la cancha cuando el rival cambia.', datos: perfilCargado }, { n: 2, titulo: 'Corta', texto: 'x' }] } }, {});
          check('S3 · (reemplaza a la densidad) una placa perfil cargada NO se achica: sin data-densidad ni reglas de densidad en el CSS, y la letra del titular es la de siempre', !/data-densidad/.test(hDen) && !/densidad/.test(hDen) && /\bh2\{[^}]*font-size:7\.4cqw/.test(hDen));

          /* S4 · es-AR y leyenda */
          const hAR = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'linea', titulo: 'T', texto: 't', datos: { ejes: ['a', 'b'], series: [{ q: 'Beta', puntos: [30.6, 41.25] }] } }, { n: 2, molde: 'duelo', titulo: 'D', texto: 't', datos: { a: { rol: 'A', valor: '52.1%' }, b: { rol: 'B', valor: '1.05' }, liga: { etiqueta: 'l', valor: '34.5' } } }, { n: 3, molde: 'gancho-marcador', titulo: 'G', texto: 't', datos: { marcadores: [{ valor: '3.5', etiqueta: 'x' }] } }] } }, {});
          check('S4 · los números de la línea y los valores van con coma (30,6 · 41,3 · 52,1% · 1,05 · 34,5 · 3,5) y ninguno con punto', />30,6</.test(hAR) && />41,3</.test(hAR) && />52,1%</.test(hAR) && />1,05</.test(hAR) && />34,5</.test(hAR) && />3,5</.test(hAR) && !/>30\.6<|>52\.1%<|>1\.05<|>34\.5<|>3\.5</.test(hAR));
          check('S4 · la leyenda A/B de la línea es legible (5cqw con punto de color)', /\.leyenda\{[^}]*font-size:5cqw/.test(hAR) && /\.lc:before\{/.test(hAR) && />Beta</.test(hAR));

          /* S5 y S6 · el visor */
          const iV = { id: 'x', datos: { placas: [{ n: 1, titulo: 'T', texto: 't' }] } };
          const hVis = AGB.renderPieza(iV, { visor: true, nonce: 'abcdef0123456789' }), hNo = AGB.renderPieza(iV, {});
          check('S5 · el visor es una grilla de placas de ~380 px (auto-fill), con ▶ por placa y los controles arriba; sin visor la plantilla queda igual (sin grilla)', /grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,380px\),380px\)\)/.test(hVis) && /min\(100%,380px\)/.test(hVis) && hVis.indexOf('visor-barra') < hVis.indexOf('<main>') && /data-play/.test(hVis) && !/auto-fill/.test(hNo) && !/data-play|visor-barra/.test(hNo) && /main\{display:flex/.test(hNo));
          check('S6 · en el visor la serie deja lugar al ▶ (padding derecho) y sin visor no', /\.in header\{padding-right:14cqw\}/.test(hVis) && !/padding-right:14cqw/.test(hNo));

          /* barras sin pct y línea con huecos */
          const hBn = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'barras', titulo: 'T', texto: 't', datos: { metricas: [{ nombre: 'm', filas: [{ q: 'A', valor: '18,2' }, { q: 'B', valor: '15', pct: 40 }] }] } }] } }, {});
          check('barras · un pct ausente NO dibuja barra (nunca 0 %): queda el rótulo del valor; el que sí lo trae la dibuja', !/width:0%/.test(hBn) && (hBn.match(/<i class="barra/g) || []).length === 1 && /sin barra/.test(hBn) && />18,2</.test(hBn) && AGB.limpiarDatosMolde('barras', { metricas: [{ filas: [{ q: 'A', valor: '1' }] }] }).metricas[0].filas[0].pct === null);
          const hHu = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'linea', titulo: 'T', texto: 't', datos: { ejes: ['a', 'b', 'c', 'd'], series: [{ q: 'A', puntos: [10, null, 30, 20] }] } }] } }, {});
          const cxs = (hHu.match(/<circle class="pt[^>]*cx="([\d.]+)"/g) || []).map((x) => Number(/cx="([\d.]+)"/.exec(x)[1]));
          check('línea · un hueco (null) parte el trazo, no dibuja punto y NO corre los demás (3 puntos en los ejes 1, 3 y 4)', (hHu.match(/<circle class="pt/g) || []).length === 3 && (/class="traza[^>]* d="(M[^"]*)"/.exec(hHu)[1].match(/M/g) || []).length === 2 && cxs[0] === 70 && cxs[1] === 643.3 && cxs[2] === 930 && AGB.limpiarDatosMolde('linea', { series: [{ q: 'A', puntos: [1, null, 3] }] }).series[0].puntos[1] === null);

          /* aplicarCambiosControl */
          const dRef = { placas: [{ n: 1, titulo: 'a', texto: 'x' }, { n: 2, titulo: 'b', texto: 'y', molde: 'duelo', datos: DUELO }, { n: 3, titulo: 'c', texto: 'z', molde: 'captura' }] };
          const acRefs = (cambios, ids) => AGB.aplicarCambiosControl(dRef, cambios, ids);
          const okRef = acRefs([{ placa: 1, ref: 'r-1' }], ['r-1']);
          check('aplicarCambiosControl · un ref de la idea (imagen) se aplica y la placa «texto» pasa a captura', okRef.datos.placas[0].ref === 'r-1' && okRef.datos.placas[0].molde === 'captura' && okRef.aplicados === 1 && okRef.rechazados.length === 0);
          const ajeno = acRefs([{ placa: 1, ref: 'r-ajeno' }], ['r-1']);
          check('aplicarCambiosControl · un ref ajeno (o un PDF, que no está en la lista de imágenes) se rechaza con motivo', !('ref' in ajeno.datos.placas[0]) && ajeno.aplicados === 0 && /no es una imagen de esta idea/.test(ajeno.rechazados[0]));
          const sinLista = acRefs([{ placa: 1, ref: 'r-1' }]);
          check('aplicarCambiosControl · sin la lista de ids (idsRef ausente) el ref se rechaza y nada se aplica', !('ref' in sinLista.datos.placas[0]) && sinLista.aplicados === 0 && /sin la lista/.test(sinLista.rechazados[0]));
          const rico = acRefs([{ placa: 2, ref: 'r-1' }], ['r-1']);
          check('aplicarCambiosControl · en un molde rico (duelo) el ref se rechaza con motivo y el duelo no cambia; en una captura sí vale', !('ref' in rico.datos.placas[1]) && rico.datos.placas[1].molde === 'duelo' && /no muestra imagen/.test(rico.rechazados[0]) && acRefs([{ placa: 3, ref: 'r-1' }], ['r-1']).datos.placas[2].ref === 'r-1');
          check('aplicarCambiosControl · la clave se aplica y un cambio idéntico no cuenta', acRefs([{ placa: 1, clave: 'KEY' }]).datos.placas[0].clave === 'KEY' && acRefs([{ placa: 1, clave: 'KEY' }]).aplicados === 1 && AGB.aplicarCambiosControl({ placas: [{ n: 1, titulo: 'a', texto: 'x', clave: 'KEY' }] }, [{ placa: 1, clave: 'KEY' }]).aplicados === 0);
          const idCtl = nuevaV(); conBorrador(idCtl);
          const rCtlI = AGB.subirReferencia({ destino: idCtl, nombre: 'i.png', buffer: PNGv }).referencia, rCtlP = AGB.subirReferencia({ destino: idCtl, nombre: 'd.pdf', buffer: PDFv }).referencia;
          stubV({ estado: 'ok', motivo: 'ok', cambios: [{ placa: 1, ref: rCtlP.id }, { placa: 2, ref: rCtlI.id }] });
          AGB.controlar({ id: idCtl }); await espera(); await espera();
          check('controlar · el control solo acepta imágenes de la idea como ref: el PDF se rechaza, la imagen se aplica y el motivo queda en control.rechazados y en el historial', ideaV(idCtl).datos.placas[1].ref === rCtlI.id && !ideaV(idCtl).datos.placas[0].ref && /no es una imagen/.test((ideaV(idCtl).control.rechazados || [])[0]) && ideaV(idCtl).historial.some((h) => /no se aplicó/.test(h.que)));

          /* conClave */
          const hCl = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, clave: 'a.b', titulo: 'axb a.b fin', texto: 't' }, { n: 2, clave: 'última', titulo: 'İstanbul ÚLTIMA vez', texto: 't' }, { n: 3, clave: '<b>', titulo: 'x <b> y', texto: 't' }] } }, {});
          check('conClave · la clave se busca como texto literal (no regex) con índices del original, también con letras que cambian de largo al pasar a minúscula, y se escapa', /axb <em data-capa="clave">a\.b<\/em> fin/.test(hCl) && /İstanbul <em data-capa="clave">ÚLTIMA<\/em> vez/.test(hCl) && /x <em data-capa="clave">&lt;b&gt;<\/em> y/.test(hCl));

          /* menores: editar, prompts, aprender */
          const idE = nuevaV(); conBorrador(idE);
          const pendE = []; AGB.corredor.fn = (prompt, op, cb) => { pendE.push(cb); };
          AGB.armarBorrador({ idea: idE });
          check('editar · con una tarea pesada corriendo en la idea se rechaza (no se pierde el cambio) y sin tarea vale', /tarea corriendo/.test(lanza(() => AGB.accion({ id: idE, accion: 'editar', cambios: { dolor: 'X' } })) || ''));
          pendE.forEach((cb) => cb('se cayó', '')); await espera();
          check('editar · terminada la tarea vuelve a funcionar', lanza(() => AGB.accion({ id: idE, accion: 'editar', cambios: { dolor: 'DOLOR_OK' } })) === null && ideaV(idE).datos.dolor === 'DOLOR_OK');
          editarBanco(idE, (i) => { i.datos.direccion = { sentido: 'S', serie: '', tono: '', pie: '', arco: [] }; i.control = { estado: 'ok', cuando: new Date().toISOString() }; });
          AGB.accion({ id: idE, accion: 'aprobar' });
          check('editar direccion en una pieza aprobada se rechaza', /pieza aprobada/.test(lanza(() => AGB.accion({ id: idE, accion: 'editar', cambios: { direccion: { sentido: 'otro' } } })) || '') && ideaV(idE).datos.direccion.sentido === 'S');
          const idPb = nuevaV(); conBorrador(idPb);
          editarBanco(idPb, (i) => { i.datos.direccion = { sentido: 'SENT_PARTIDA', serie: '', tono: '', pie: '', arco: [] }; });
          check('promptBorrador (carrusel e historias) parte de la dirección ya corregida', /SENT_PARTIDA/.test(AGB.promptBorrador(AGB.banco(), ideaV(idPb))) && /partí de ella/.test(AGB.promptBorrador(AGB.banco(), ideaV(idPb))) && /SENT_PARTIDA/.test(AGB.promptBorrador(AGB.banco(), Object.assign({}, ideaV(idPb), { datos: Object.assign({}, ideaV(idPb).datos, { formato: 'historias' }) }))));
          AGB.accion({ id: idPb, accion: 'placa', n: 1, titulo: 'CORR_PARA_CHAT' });
          check('promptChat lleva lo aprendido', /LO QUE LA DIRECCIÓN YA CORRIGIÓ/.test(AGB.promptChat(AGB.banco(), 'mkt-cmo', ideaV(idPb), 'hola')) && /CORR_PARA_CHAT/.test(AGB.promptChat(AGB.banco(), 'mkt-cmo', null, 'hola')));
          check('el prompt de borrador sigue sin pedir HISTORIAS_SISTEMA.md en un carrusel', !/HISTORIAS_SISTEMA/.test(AGB.promptBorrador(AGB.banco(), ideaV(idPb))));

          const pendA = []; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); pendA.push(cb); };
          const antesU = leerA().ultimaDestilacion, propAntes = JSON.stringify(leerA().propuestas);
          AGB.aprender();
          check('aprender · ya corriendo: un segundo pedido se rechaza', /Ya se está destilando/.test(lanza(() => AGB.aprender()) || '') && pendA.length === 1);
          pendA[0]('se cayó el corredor', '');
          check('aprender · un error del corredor NO avanza ultimaDestilacion (se puede reintentar) ni guarda propuestas', leerA().ultimaDestilacion === antesU && JSON.stringify(leerA().propuestas) === propAntes && AGB.estado().aprendizaje.nuevasDesdeDestilacion > 0);
          stubV('esto no es JSON'); AGB.aprender(); await espera(); await espera();
          check('aprender · una respuesta ilegible tampoco avanza ultimaDestilacion', leerA().ultimaDestilacion === antesU);
          stubV({ propuestas: [{ texto: 'Regla RECHAZADA_X', porQue: 'a', evidencia: '' }] }); llamadas.length = 0; AGB.aprender(); await espera(); await espera();
          const pRx = leerA().propuestas.find((p) => p.texto === 'Regla RECHAZADA_X');
          AGB.decidirAprendizaje({ id: pRx.id, decision: 'rechazar' });
          tick(); AGB.accion({ id: idPb, accion: 'placa', n: 2, titulo: 'OTRA_CORR' });
          stubV({ propuestas: [{ texto: 'Regla RECHAZADA_X', porQue: 'repite', evidencia: '' }, { texto: 'Regla fresca', porQue: 'n', evidencia: '' }] }); llamadas.length = 0; AGB.aprender(); await espera(); await espera();
          check('aprender · el prompt recibe las reglas rechazadas para no repetirlas, y una repetida no vuelve a quedar pendiente', /RECHAZÓ estas reglas/.test(llamadas[0].prompt) && /Regla RECHAZADA_X/.test(llamadas[0].prompt) && leerA().propuestas.filter((p) => p.texto === 'Regla RECHAZADA_X').length === 1 && leerA().propuestas.some((p) => p.texto === 'Regla fresca' && p.estado === 'pendiente'));
          /* tope de 30: se podan las ACEPTADAS más viejas; las rechazadas (lista de «no repitas») no se tocan */
          const aa = leerA(); aa.propuestas = []; for (let k = 0; k < 40; k++) aa.propuestas.push({ id: 'a-' + (k + 1), texto: 'vieja ' + k, porQue: '', evidencia: '', estado: k === 39 ? 'pendiente' : (k % 8 === 0 ? 'rechazada' : 'aceptada'), creada: 'x' }); aa.proximo = 40; fsx.writeFileSync(aprF, JSON.stringify(aa));
          tick(); AGB.accion({ id: idPb, accion: 'placa', n: 3, titulo: 'TERCERA_CORR' });
          stubV({ propuestas: [{ texto: 'Regla nueva tope', porQue: '', evidencia: '' }] }); AGB.aprender(); await espera(); await espera();
          check('aprender · la poda al tope de 30 borra solo aceptadas viejas: las 5 rechazadas (incluida la más vieja) y la pendiente quedan', leerA().propuestas.filter((p) => p.estado !== 'rechazada').length === 30 && leerA().propuestas.filter((p) => p.estado === 'rechazada').length === 5 && leerA().propuestas.some((p) => p.texto === 'vieja 0' && p.estado === 'rechazada') && !leerA().propuestas.some((p) => p.texto === 'vieja 1') && leerA().propuestas.some((p) => p.texto === 'vieja 39' && p.estado === 'pendiente') && leerA().propuestas.some((p) => p.texto === 'Regla nueva tope'));
          /* decidir: una regla que ya existe en el criterio no se duplica */
          const aq = leerA(); aq.propuestas.push({ id: 'a-77', texto: 'Regla ya escrita por la dirección', porQue: '', evidencia: '', estado: 'pendiente', creada: 'x' }); fsx.writeFileSync(aprF, JSON.stringify(aq));
          AGB.criterio({ accion: 'agregar', texto: 'Regla ya escrita por la dirección' });
          const nR = AGB.estado().criterio.reglas.length;
          AGB.decidirAprendizaje({ id: 'a-77', decision: 'aceptar' });
          check('decidir · aceptar una regla que ya está en «Mi criterio» no la duplica y marca la propuesta aceptada', AGB.estado().criterio.reglas.length === nR && leerA().propuestas.find((p) => p.id === 'a-77').estado === 'aceptada');
          check('montar · quedan SOLO las rutas con /api (sin las duplicadas sin prefijo)', !!regW.post['/api/agencia/aprender'] && !!regW.post['/api/agencia/aprender/decidir'] && !regW.post['/agencia/aprender'] && !regW.post['/agencia/aprender/decidir']);
          check('prompt de borrador · la cancha aclara la orientación (y=0 línea de fondo, aro arriba, x de izquierda a derecha) y el SVG la respeta (el aro arriba, y crece hacia abajo)', /y=0 es la línea de fondo/.test(AGB.promptBorrador(AGB.banco(), ideaV(idPb))) && /x va de 0 a 100 de izquierda a derecha/.test(AGB.promptBorrador(AGB.banco(), ideaV(idPb))) && (() => { const h = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'cancha', titulo: 'T', texto: 't', datos: { jugadores: [{ id: '1', x: 50, y: 75 }] } }] } }, {}); return /cx="75" cy="105"/.test(h) && /<circle cx="75" cy="15.8"|cy="15.75"|cy="15.8"/.test(h); })());
          fsx.rmSync(aprF, { force: true });
          instalar();
        }

        /* ===== Director, cerebro y aprendizaje · vuelta 3 (2026-12-10) ===== */
        titulo('Agencia · vuelta 3: ref solo en captura/texto, es-AR de miles, sin desborde, arco coherente y poda que respeta lo rechazado');
        {
          instalar();
          const PNG3 = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
          const nuevaT = (formato) => AGB.proponer({ consigna: 'V3 ' + Math.random(), formato: formato || 'carrusel' }).idNueva;
          const ideaT = (id) => AGB.banco().ideas.find((x) => x.id === id);
          const baseT = (placas, extra) => Object.assign({ titulo: 'T', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { descripcion: 'd' }, placas }, extra || {});
          const DU = { a: { rol: 'A', valor: '48/142' }, b: { rol: 'B', valor: '31/90' } };

          /* 1 · el ref de un molde rico se descarta y no cuenta como captura cumplida */
          const idRef = nuevaT();
          const rRef = AGB.subirReferencia({ destino: idRef, nombre: 'p.png', buffer: PNG3 }).referencia;
          const ricasRef = [1, 2, 3].map((n) => ({ n, rol: n === 3 ? 'cierre' : 'evidencia', titulo: 'P' + n, texto: 'X' + n, molde: 'duelo', datos: DU, ref: rRef.id }));
          const vRef = AGB.validarBorrador(baseT(ricasRef), ideaT(idRef));
          check('conRef · un molde rico (duelo) con ref NO lo conserva: ninguna placa rica queda con ref', vRef.datos.placas.filter((p) => p.molde === 'duelo').every((p) => !p.ref));
          check('conRef · la regla de captura NO se da por cumplida con un ref de molde rico: entra la placa «captura» con su ref antes del cierre', vRef.datos.placas.length === 4 && vRef.datos.placas[2].molde === 'captura' && vRef.datos.placas[2].ref === rRef.id && vRef.ajustesAutomaticos.length === 1);
          const vOk = AGB.validarBorrador(baseT([{ n: 1, rol: 'gancho', titulo: 'a', texto: 'x', molde: 'duelo', datos: DU }, { n: 2, rol: 'evidencia', titulo: 'b', texto: 'y', molde: 'captura', ref: rRef.id }, { n: 3, rol: 'cierre', titulo: 'c', texto: 'z' }]), ideaT(idRef));
          check('conRef · una placa «captura» con ref válido sí cumple la regla y lo conserva (sin ajustes)', !vOk.ajustesAutomaticos && vOk.datos.placas[1].ref === rRef.id && vOk.datos.placas.length === 3);

          /* 2 · es-AR: solo 1 o 2 decimales; el punto de miles no se toca */
          const hAr = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'duelo', titulo: 'D', texto: 't', datos: { a: { rol: 'A', valor: '1.250' }, b: { rol: 'B', valor: '30.6' }, liga: { etiqueta: 'l', valor: '42.2%' } } }] } }, {});
          check('ar · «1.250» (miles) queda igual, «30.6» pasa a «30,6» y «42.2%» a «42,2%»', />1\.250</.test(hAr) && !/>1,250</.test(hAr) && />30,6</.test(hAr) && />42,2%</.test(hAr));

          /* 3 · el peor caso de cada molde, en carrusel e historias, y los topes (sin densidad: la plantilla no achica la letra) */
          const W = (n) => 'Momentum '.repeat(Math.ceil(n / 9)).slice(0, n).trim();
          const lado = () => ({ rol: W(40), valor: '8'.repeat(14), detalle: [W(80), W(80), W(80)], chips: [W(40), W(40), W(40), W(40)], lectura: W(160) });
          const peor = {
            'gancho-marcador': { marcadores: [0, 1, 2].map(() => ({ valor: '8'.repeat(14), etiqueta: W(40) })) },
            duelo: { a: lado(), b: lado(), filtro: [W(40), W(40), W(40), W(40)], liga: { etiqueta: W(40), valor: '8'.repeat(14) } },
            barras: { metricas: [0, 1].map(() => ({ nombre: W(60), liga: 50, filas: [0, 1, 2].map(() => ({ q: W(40), valor: '8'.repeat(14), pct: 70 })) })), conclusion: W(200) },
            linea: { ejes: [0, 1, 2, 3, 4, 5].map(() => W(20)), series: [0, 1].map(() => ({ q: W(40), puntos: [10, 20, 30, 25, 35, 15] })), apoyo: [W(100), W(100), W(100)] },
            perfil: { a: lado(), b: lado(), sello: W(60) },
            cancha: { jugadores: [0, 1, 2, 3, 4].map((k) => ({ id: 'X' + k, x: 10 + k * 15, y: 30, tono: 'a' })), pasos: [0, 1, 2].map(() => ({ texto: W(120), flechas: [{ de: [10, 30], a: [50, 60] }] })), pie: W(120) },
          };
          for (const fmt of ['carrusel', 'historias']) {
            const hP = AGB.renderPieza({ id: 'x', datos: { formato: fmt, direccion: { serie: W(40), pie: W(160) }, placas: Object.keys(peor).map((m, k) => ({ n: k + 1, molde: m, clave: 'Momentum', titulo: W(120), texto: W(400), datos: peor[m] })) } }, {});
            check('peor caso en ' + fmt + ': cada molde rico (duelo, perfil, barras, línea, cancha…) se pinta SIN densidad (la letra no se achica) y con el lienzo correcto', !/data-densidad/.test(hP) && (hP.match(/<section class="placa"/g) || []).length === Object.keys(peor).length && /aspect-ratio:1080\/(1350|1920)/.test(hP) && !/NaN|Infinity|undefined/.test(hP));
          }
          const caps = AGB.limpiarDatosMolde('barras', peor.barras), cG = AGB.limpiarDatosMolde('gancho-marcador', peor['gancho-marcador']), cD = AGB.limpiarDatosMolde('duelo', peor.duelo);
          check('topes · los números grandes valen 14 caracteres, las barras 3 filas EN TOTAL, la línea 2 de apoyo y el titular/bajada de un molde rico se recortan con «…»', caps.metricas.reduce((n, m) => n + m.filas.length, 0) === 3 && cG.marcadores.every((k) => k.valor.length === 14) && cD.a.valor.length === 14 && AGB.limpiarDatosMolde('linea', peor.linea).apoyo.length === 2 &&
            /…<\/h2>/.test(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'duelo', titulo: W(120), texto: 't', datos: DU }] } }, {})) && !/…<\/h2>/.test(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, titulo: W(50), texto: 't' }] } }, {})));
          check('números grandes · el ajuste de un número a su columna sigue (--fit) con un piso de 3cqw, y la plantilla ya no trae niveles de densidad ni zoom', /--fit:/.test(hAr) && /font-size:min\(11cqw,var\(--fit,11cqw\)\)/.test(hAr) && !/data-densidad|zoom\s*:/.test(hAr) && AGB.pesoPlaca === undefined && AGB.densidadDe === undefined && Number(/--fit:([\d.]+)cqw/.exec(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'duelo', titulo: 'T', texto: 't', datos: { a: { rol: 'A', valor: '8'.repeat(14) }, b: { rol: 'B', valor: '1' } } }] } }, {}))[1]) >= 3);
          /* Líder (vuelta 3) · un número NUNCA se recorta a medias: el molde que no entra no se dibuja, y el recorte de texto corta en palabra. */
          check('valor · «1.250,75%» y «+12.345 pts» entran enteros (14) y uno de 15 o más NO se recorta: el molde vuelve null (la placa pasa a texto)',
            AGB.limpiarDatosMolde('gancho-marcador', { marcadores: [{ valor: '1.250,75%', etiqueta: 'x' }, { valor: '+12.345 pts', etiqueta: 'y' }] }).marcadores.map((m) => m.valor).join('|') === '1.250,75%|+12.345 pts' &&
            AGB.limpiarDatosMolde('gancho-marcador', { marcadores: [{ valor: '1234567890.12345', etiqueta: 'x' }] }) === null &&
            AGB.limpiarDatosMolde('duelo', { a: { rol: 'A', valor: '33,8% de 142 triples' }, b: { rol: 'B', valor: '42,2%' } }) === null &&
            AGB.limpiarDatosMolde('barras', { metricas: [{ nombre: 'n', filas: [{ q: 'A', valor: '1.250.000 minutos', pct: 50 }] }] }) === null);
          {
            const hR = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'duelo', titulo: 'T', texto: 'xxxx '.repeat(24) + 'en 1.250 posesiones y más', datos: DU }] } }, {});
            const baj = (hR.match(/<p class="baj[^>]*>([^<]*)</) || [])[1] || '';
            check('recorte · la bajada de un molde rico corta en palabra: no queda «1.» de «1.250» y termina en «…»', /…$/.test(baj) && /1\.250/.test(baj) && !/1\.\d{0,2}…/.test(baj) && baj.length <= 160 && (() => {
              /* el corte cae DENTRO del número: la palabra sale entera, no queda ningún dígito suelto */
              const h2 = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'duelo', titulo: 'T', texto: 'xxxx '.repeat(27) + '1.250,75 más', datos: DU }] } }, {});
              const b2 = (h2.match(/<p class="baj[^>]*>([^<]*)</) || [])[1] || '';
              return /…$/.test(b2) && (!/\d/.test(b2) || /1\.250,75/.test(b2)) && !/1\.\d{0,2}…|1\.250,…/.test(b2);
            })());
          }
          check('aprender · con 9 propuestas pendientes no se paga otra destilación (error claro, el corredor no corre)', (() => {
            const fsA = require('fs'), pA = require('path').join(process.env.AGENCIA_DATOS, 'agencia', 'aprendizaje.json');
            let previo = null; try { previo = fsA.readFileSync(pA, 'utf8'); } catch (_) { /* no había */ }
            const base = previo ? JSON.parse(previo) : {};
            const prueba = Object.assign({}, base, { correcciones: [{ cuando: new Date().toISOString(), idea: 'x', n: 1, antes: { titulo: 'a' }, despues: { titulo: 'b' } }].concat(base.correcciones || []), ultimaDestilacion: '2000-01-01T00:00:00.000Z', propuestas: Array.from({ length: 9 }, (_, k) => ({ id: 'a-p' + k, texto: 'Pendiente ' + k, estado: 'pendiente' })) });
            fsA.writeFileSync(pA, JSON.stringify(prueba));
            let corrio = false; const fnA = AGB.corredor.fn; AGB.corredor.fn = (pr, op, cb) => { corrio = true; cb(null, '{}'); };
            let msg = ''; try { AGB.aprender(); } catch (e) { msg = e.message; }
            AGB.corredor.fn = fnA;
            if (previo === null) fsA.unlinkSync(pA); else fsA.writeFileSync(pA, previo);
            return /9 propuestas sin decidir/.test(msg) && !corrio;
          })());
          /* Líder (tras la vuelta 3) · pie y serie de la dirección al control y a la huella; la liga de las barras no se chequea; formativas ampliadas; tarjetas con cierre */
          {
            const cinco = [1, 2, 3, 4, 5].map((n) => ({ n, titulo: 'Placa ' + n, texto: 'Texto', molde: 'texto' }));
            const conDir = (dir) => ({ id: 'x', datos: { dato: '49,8%', direccion: dir, placas: JSON.parse(JSON.stringify(cinco)) } });
            const malo = conDir({ pie: 'Atenas da vergüenza · 87,3', serie: 'U13 FORMATIVAS' }), mm = AGB.controlLocal(malo).motivos.join(' | ');
            check('control local · el pie y la serie de la dirección (se pintan en todas las placas) se controlan: tono, menores y número sin fuente frenan', AGB.controlLocal(malo).estado === 'frena' && /vergüenza/.test(mm) && /Menores/.test(mm) && /87,3/.test(mm) && AGB.controlLocal(conDir({ pie: 'Fase regular · al 27/03/2026', serie: 'BAJO LA LUPA' })).estado === 'ok');
            const rev = conDir({ pie: 'Fase regular', serie: 'BAJO LA LUPA' }); rev.revisadoPor = { huella: AGB.huellaRevision(rev) }; const h0 = rev.revisadoPor.huella; rev.datos.direccion.pie = 'Otro pie';
            check('«Lo revisé» · cambiar el pie o la serie de la dirección invalida la confirmación (la huella los incluye)', AGB.huellaRevision(rev) !== h0);
            const bar = { n: 1, titulo: 'B', texto: '', molde: 'barras', datos: { metricas: [{ nombre: 'eFG', liga: 62, filas: [{ q: 'A', valor: '49,8%', pct: 50 }] }] } };
            /* 2026-12-23 · en una pieza de PLATAFORMA el pie «Demo · datos de muestra» se pinta en todas las placas: es el sello de sus números (no hace falta «(demo)» pegado).
               En una pieza táctica el sello sigue yendo pegado: el mismo pie no exime. */
            const conNum = (tipo, pie) => { const i = conDir({ pie }); i.datos.placas[1].texto = 'Anota 84,4 por partido'; if (tipo) i.datos.brief = { tipo }; return i; };
            check('control local · plataforma con el pie «Demo · datos de muestra»: un número sin «(demo)» pegado no frena; en una táctica, o sin ese pie, frena', !AGB.controlLocal(conNum('plataforma', 'Demo · Fase regular · datos de muestra anónimos')).motivos.some((x) => /sin fuente/.test(x)) && AGB.controlLocal(conNum('tactica', 'Demo · Fase regular · datos de muestra anónimos')).estado === 'frena' && AGB.controlLocal(conNum('plataforma', 'Fase regular')).estado === 'frena' && AGB.controlLocal(conNum(null, 'Demo · datos de muestra')).estado === 'frena');
            check('control local · la liga de las barras (solo ubica la marca, no se lee) no frena como número sin fuente', AGB.controlLocal({ id: 'x', datos: { dato: '49,8%', placas: [bar].concat(cinco.slice(1)) } }).estado === 'ok');
            const fr = (w) => AGB.controlLocal({ id: 'x', datos: { placas: [{ n: 1, titulo: w, texto: '', molde: 'texto' }].concat(cinco.slice(1)) } }).motivos.some((m) => /Menores/.test(m));
            check('formativas · juveniles, juvenil, minis, premini, Sub-19 y «U 13» frenan; «mini-ciclo», «menores riesgos», «7 u 8 posesiones» y «Sub 20» no', ['juveniles', 'categoría juvenil', 'minis', 'premini', 'Sub-19', 'U 13'].every(fr) && !fr('mini-ciclo') && !fr('menores riesgos') && !fr('7 u 8 posesiones') && !fr('Sub 20'));
            const it = () => ({ icono: 'reloj', titulo: 'Entrenadores', texto: 'Ven al rival antes de entrar' });
            const plT = [1, 2, 3, 4].map((n) => ({ n, titulo: 'Placa ' + n, texto: 'Bajada' })).concat([{ n: 5, titulo: 'Para quién es', texto: '', molde: 'tarjetas', datos: { items: [it(), it(), it()] } }]);
            const vT = AGB.validarBorrador({ titulo: 'T', placas: plT }, { id: 'x', datos: { brief: { cta: 'Probá la demo gratis en motorstats.ar y mirá cómo tu equipo lee el partido antes de salir a la cancha hoy mismo' }, placas: JSON.parse(JSON.stringify(plT)) } });
            const uT = vT.datos.placas[vT.datos.placas.length - 1];
            check('tarjetas · con un cierre largo del brief, los textos de las tarjetas que respetan su tope salen enteros (el cierre no les come palabras)', uT.datos.items.every((x) => x.texto === 'Ven al rival antes de entrar') && /motorstats/.test(uT.cta));
            { const cort = AGB.limpiarDatosMolde('tarjetas', { items: [{ titulo: 'x', texto: 'Ve el rival antes de entrar a la cancha con todo el contexto' }] }).items[0].texto; check('tarjetas y contraste · el tope de cada campo corta en palabra (nunca a mitad) y coincide con lo que promete el prompt', cort === 'Ve el rival antes de entrar a la cancha con todo…' && AGB.limpiarDatosMolde('contraste', { apagado: { titulo: 'Hoy', items: ['Planillas eternas sin ningún contexto real ni nada'] } }).apagado.items[0] === 'Planillas eternas sin ningún…'); }
            check('contraste · las columnas no se ensanchan por una palabra larga (minmax(0,1fr)) y el texto se parte dentro de la caja', /\.contraste\{[^}]*minmax\(0,1fr\) minmax\(0,1fr\)/.test(AGB.cssPieza(1350, false)) && /\.cara li\{[^}]*overflow-wrap:break-word/.test(AGB.cssPieza(1350, false)));
          }
          /* 10 · hueco mínimo fijo entre la serie y el titular */
          check('serie ↔ titular · el cuerpo crece hacia abajo (safe center), lleva un padding-top fijo y el contenedor deja un gap: nunca se tocan', /\.cuerpo\{[^}]*justify-content:safe center[^}]*padding:1cqw 0 1\.5cqw/.test(hAr) && /\.in\{[^}]*gap:2cqw/.test(hAr));

          /* 4 · el arco se regenera contra las placas finales; 5 · historias: la captura insertada lleva formatoVisual */
          const arcoLleno = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({ n, molde: n === 3 ? 'pregunta' : 'duelo', para: 'p' + n }));
          const vArco = AGB.validarBorrador(baseT([1, 2, 3].map((n) => ({ n, rol: n === 3 ? 'cierre' : 'evidencia', titulo: 'P' + n, texto: 'X' + n, molde: n === 3 ? 'pregunta' : 'duelo', datos: n === 3 ? {} : DU })), { direccion: { sentido: 's', arco: arcoLleno } }), ideaT(idRef));
          const arcoF = vArco.datos.direccion.arco;
          check('arco · con el arco lleno (12) y una captura insertada queda coherente: placas 1-4, la captura en la 3, el cierre corrido a la 4 y nada apunta a una placa que no existe', vArco.datos.placas.length === 4 && arcoF.map((a) => a.n).join() === '1,2,3,4' && arcoF[2].molde === 'captura' && arcoF[3].molde === 'pregunta' && arcoF[3].para === 'p3' && arcoF.every((a) => a.n <= vArco.datos.placas.length));
          const idH = nuevaT('historias');
          const rH = AGB.subirReferencia({ destino: idH, nombre: 'h.png', buffer: PNG3 }).referencia;
          const ideaH = Object.assign({}, ideaT(idH));
          const vH = AGB.validarBorrador({ titulo: 'T', gancho: 'G', placas: [{ n: 1, rol: 'gancho', titulo: 'a', texto: 'x', molde: 'duelo', datos: DU }, { n: 2, rol: 'llamado', titulo: 'c', texto: 'z', molde: 'pregunta', datos: { llamados: ['x'] } }] }, ideaH);
          const pCap = vH.datos.placas.find((p) => p.molde === 'captura');
          check('historias · la placa «captura» insertada lleva formatoVisual «captura», un rol válido de historias y su ref', !!pCap && pCap.formatoVisual === 'captura' && pCap.ref === rH.id && ['gancho', 'dolor', 'desarrollo', 'solucion', 'llamado', ''].includes(pCap.rol) && vH.datos.placas.length === 3 && vH.datos.placas.map((p) => p.n).join() === '1,2,3');

          fsx.rmSync(pth.join(dirA, 'agencia', 'aprendizaje.json'), { force: true });
          /* 7 · la poda nunca borra rechazadas; las rechazadas tienen su propio tope (60) */
          const aprFT = pth.join(dirA, 'agencia', 'aprendizaje.json');
          const lecT = () => JSON.parse(fsx.readFileSync(aprFT, 'utf8'));
          const idPt = nuevaT(); conBorrador(idPt);
          const tickT = () => { const t0 = Date.now(); while (Date.now() === t0) { /* ms */ } };
          tickT(); AGB.accion({ id: idPt, accion: 'placa', n: 1, titulo: 'CORR_T3' });
          const ap0 = lecT(); ap0.propuestas = []; for (let k = 0; k < 70; k++) ap0.propuestas.push({ id: 'r-' + (k + 1), texto: 'rechazada ' + k, porQue: '', evidencia: '', estado: 'rechazada', creada: 'x' }); ap0.proximo = 100; fsx.writeFileSync(aprFT, JSON.stringify(ap0));
          AGB.corredor.fn = (prompt, op, cb) => setImmediate(() => cb(null, JSON.stringify({ propuestas: [{ texto: 'Regla fresca T3', porQue: 'n', evidencia: '' }] }), { herramientas: [], turnos: 1 }));
          AGB.aprender(); await espera(); await espera();
          const apT = lecT();
          check('aprender · la poda NO borra rechazadas: con 70 rechazadas quedan las 60 más nuevas (las 10 más viejas salen por SU tope) y la pendiente nueva se conserva', apT.propuestas.filter((p) => p.estado === 'rechazada').length === 60 && !apT.propuestas.some((p) => p.texto === 'rechazada 0') && apT.propuestas.some((p) => p.texto === 'rechazada 69') && apT.propuestas.some((p) => p.texto === 'Regla fresca T3' && p.estado === 'pendiente'));
          fsx.rmSync(aprFT, { force: true });
          instalar();
        }

        /* ===== Producción con aire, control local, mockup y brief de la idea (2026-12-12) ===== */
        titulo('Agencia · control local gratis, aire en las placas, molde mockup, tarjetas, contraste y brief');
        {
          instalar();
          const PNGq = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
          const nuevaQ = (extra) => AGB.proponer(Object.assign({ consigna: 'AIRE ' + Math.random(), formato: 'carrusel' }, extra || {})).idNueva;
          const ideaQ = (id) => AGB.banco().ideas.find((x) => x.id === id);
          const stubQ = (resp) => { AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, JSON.stringify(resp), { herramientas: [], turnos: 1 })); }; };
          const palQ = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
          /* cuenta las palabras de una placa sin pasar por el módulo: titular + bajada + todas las cadenas del molde */
          const totalQ = (p) => { let n = palQ(p.titulo) + palQ(p.texto); const ir = (v, k) => { if (typeof v === 'string') { if (!['id', 'tono', 'tipo', 'icono', 'marco'].includes(k)) n += palQ(v); } else if (Array.isArray(v)) v.forEach((x) => ir(x, k)); else if (v && typeof v === 'object') Object.keys(v).forEach((kk) => ir(v[kk], kk)); }; ir(p.datos, ''); return n; };
          const cinco = (extra) => [1, 2, 3, 4, 5].map((n) => Object.assign({ n, rol: n === 1 ? 'gancho' : (n === 5 ? 'cierre' : 'evidencia'), titulo: 'Placa ' + n, texto: 'Bajada corta ' + n }, extra && extra[n - 1]));
          const brQ = (placas, extra) => Object.assign({ titulo: 'T', gancho: 'G', dolor: 'D', dato: 'eFG% de 52,3 en 31 partidos', lectura: 'L', limite: 'LI', ejercicio: { formato: 'juego reducido', variable: 'v', descripcion: 'd' }, placas }, extra || {});
          const ideaCL = (placas, datos) => ({ id: 'x', datos: Object.assign({ formato: 'carrusel', consigna: 'El eFG% es 52,3 y el PPP 1.05', dato: 'Muestra de 31 partidos', placas }, datos || {}) });

          /* 1 · UNA corrida paga y el control local queda listo para aprobar */
          const idA = nuevaQ({ consigna: 'El eFG% de la liga es 52,3% en 31 partidos' });
          stubQ(brQ(cinco([{ titulo: 'Tiran con 52,3%' }])));
          llamadas.length = 0; AGB.armarBorrador({ idea: idA }); await espera(); await espera();
          const cA = ideaQ(idA).control;
          check('control local · armarBorrador llama al corredor UNA vez y deja control.local ok con la forma del control de IA (estado, motivo, cambios, cuando, huella)', llamadas.length === 1 && !!cA && cA.local === true && cA.estado === 'ok' && Array.isArray(cA.cambios) && !!cA.cuando && !!cA.huella && typeof cA.motivo === 'string' && Array.isArray(cA.avisos));
          check('control local · deja la idea «lista» (métrica de minutos) y se puede aprobar sin una segunda corrida', !!ideaQ(idA).lista && typeof ideaQ(idA).minutosHastaLista === 'number' && !ideaQ(idA).huellaControl && lanza(() => { AGB.accion({ id: idA, accion: 'aprobar' }); }) === null && llamadas.length === 1 && ideaQ(idA).estado === 'aprobada');

          /* 2 · un número que no está en la fuente frena, y «Corregir» (editar la placa) levanta el frena gratis */
          const idB = nuevaQ({ consigna: 'El eFG% de la liga es 52,3% en 31 partidos' });
          stubQ(brQ(cinco([{ titulo: 'Tiran con 61,9%' }])));
          llamadas.length = 0; AGB.armarBorrador({ idea: idB }); await espera(); await espera();
          check('control local · un número inventado (61,9%) frena el borrador, con el motivo a la vista, y aprobar se rechaza', ideaQ(idB).control.estado === 'frena' && ideaQ(idB).control.local === true && /61,9/.test(ideaQ(idB).control.motivo) && /el control frenó/.test(lanza(() => AGB.accion({ id: idB, accion: 'aprobar' })) || '') && !ideaQ(idB).lista);
          AGB.accion({ id: idB, accion: 'placa', n: 1, titulo: 'Tiran con 52,3%' });
          check('control local · corregir la placa re-corre el control gratis (sin otra corrida) y levanta el frena', llamadas.length === 1 && ideaQ(idB).control.estado === 'ok' && ideaQ(idB).control.local === true && lanza(() => { AGB.accion({ id: idB, accion: 'aprobar' }); }) === null);

          /* 2 bis · los veredictos locales guardados con reglas viejas se recalculan solos al leer el banco (versión del control) */
          {
            const NOTA = 'Las capturas tienen escudos reales de un club cliente: hay que taparlos antes de publicar';
            const armar = async (titulo, autochequeo) => { const id = nuevaQ({ consigna: 'El eFG% de la liga es 52,3% en 31 partidos' }); stubQ(brQ(cinco([{ titulo }]), autochequeo ? { autochequeo } : {})); AGB.armarBorrador({ idea: id }); await espera(); await espera(); return id; };
            const duda = { datos: 'ok', privacidad: 'duda', notas: [NOTA] };
            const idVieja = await armar('Tiran con 52,3%', duda), idApr = await armar('Tiran con 52,3%', duda), idAlDia = await armar('Tiran con 52,3%', duda), idTono = await armar('Qué desastre');
            const envejecer = (id, extra, sinVersion) => editarBanco(id, (i) => { i.control = { estado: 'frena', motivo: 'viejo', cambios: [], local: true, avisos: [], cuando: '2026-12-01T00:00:00Z', huella: 'h' }; if (!sinVersion) i.control.version = 2; delete i.lista; Object.assign(i, extra || {}); });
            envejecer(idVieja, null, true); envejecer(idApr, { estado: 'aprobada' }, true); envejecer(idAlDia); envejecer(idTono, null, true);
            const revisadoAntes = JSON.stringify(ideaQ(idVieja).revisadoPor);
            llamadas.length = 0; AGB.estado();
            const enDisco = (id) => leerBanco().ideas.find((x) => x.id === id);
            const v = enDisco(idVieja), recal = (i) => i.historial.filter((h) => h.que === 'Control local recalculado con las reglas vigentes (versión 2).').length;
            check('versión · un «frena» local sin versión, que hoy no frena, queda ok con version 2, guardado en disco, sin IA y sin marcar «Lo revisé»', v.control.estado === 'ok' && v.control.version === 2 && v.control.local === true && !!v.lista && llamadas.length === 0 && JSON.stringify(v.revisadoPor) === revisadoAntes && recal(v) === 1);
            check('versión · una idea aprobada no se toca y una con version 2 no se recalcula (su «cuando» no cambia)', enDisco(idApr).control.motivo === 'viejo' && !('version' in enDisco(idApr).control) && enDisco(idAlDia).control.cuando === '2026-12-01T00:00:00Z' && enDisco(idAlDia).control.estado === 'frena');
            const tn = enDisco(idTono);
            check('versión · lo que sigue frenando de verdad (tono negativo) sigue frenado, con version 2 y sin línea de recálculo en el historial', tn.control.estado === 'frena' && /Tono negativo/.test(tn.control.motivo) && tn.control.version === 2 && recal(tn) === 0);
            const antes = fsx.readFileSync(pth.join(dirA, 'agencia', 'banco.json'), 'utf8'); AGB.estado();
            check('versión · recalculado una vez, la lectura siguiente no vuelve a escribir nada', fsx.readFileSync(pth.join(dirA, 'agencia', 'banco.json'), 'utf8') === antes);
            stubQ(brQ(cinco()));
          }

          /* 3 · controlLocal puro */
          const placaN = (titulo, texto, extra) => Object.assign({ n: 1, titulo, texto: texto || '', molde: 'texto' }, extra || {});
          const rl = (placas, datos) => AGB.controlLocal(ideaCL(placas, datos));
          check('controlLocal · el número de la fuente pasa aunque venga con coma o punto («52.3» y «52,3»; «1.05» y «1,05»), con % y dentro de «datos» del molde', rl([placaN('Con 52,3% de eFG', 'PPP 1,05')]).estado === 'ok' && rl([placaN('x', '', { molde: 'duelo', datos: { a: { rol: 'A', valor: '52,3%' }, b: { rol: 'B', valor: '1,05' } } })]).estado === 'ok');
          const rInv = rl([placaN('El 48,7% decide', 'y el 71 también')]);
          check('controlLocal · frena un número que no está en la fuente (en el titular, la bajada o los datos del molde) y lo nombra', rInv.estado === 'frena' && /48,7/.test(rInv.motivos.join()) && /71/.test(rInv.motivos.join()) && rl([placaN('x', '', { molde: 'barras', datos: { metricas: [{ nombre: 'm', filas: [{ q: 'A', valor: '77,7', pct: 50 }] }] } })]).estado === 'frena');
          check('controlLocal · el sello «estimado», «ejemplo» o «demo» (o el sello del perfil) deja pasar el número', ['Dato estimado: 48,7%', 'Ejemplo: 48,7%', 'demo 48,7%'].every((t) => rl([placaN(t)]).estado === 'ok') && rl([placaN('x', '', { molde: 'perfil', datos: { a: { rol: 'A', chips: ['TS 99'] }, b: { rol: 'B' }, sello: 'lectura, no dato medido' } })]).estado === 'ok');
          check('controlLocal · ignora n/N, los años y los números de 10 para abajo sueltos en el texto (pasos, «3 tarjetas»)', rl([placaN('Tres pasos en 2026', 'Mirá 3 tarjetas y 5 ideas. Paso 10.')]).estado === 'ok' && rl([placaN('Con 10,5')]).estado === 'frena');
          check('controlLocal · cualquier palabra de tono negativo frena REVISABLE con la palabra a la vista, sin depender de nombres propios ni de mayúsculas', ['La vergüenza de Atenas A', 'Qué desastre de defensa', 'DESASTRE TOTAL EN LA PINTURA', 'Atenas, un desastre en el rebote', 'Una humillación para el club', 'Un ritmo patético', 'Jugador inútil', 'Ridículo ORTG'].every((t) => { const r = rl([placaN(t)]); return r.estado === 'frena' && r.revisable === true && /^Tono negativo: “[^”]+” en la placa 1; si va dirigido a una persona o un club, reescribilo\.$/.test(r.motivos[0]); }) && /“desastre”/.test(rl([placaN('Atenas, un desastre en el rebote')]).motivos[0]) && rl([placaN('PASE Y CORTE', 'el ORTG sube')]).estado === 'ok');
          check('controlLocal · el tono negativo se mira en la bajada y en los datos del molde también, y «Lo revisé» (huella) lo pasa a aviso', rl([placaN('Titular', 'una vergüenza total')]).estado === 'frena' && rl([placaN('T', '', { molde: 'tarjetas', datos: { items: [{ icono: 'reloj', titulo: 'X', texto: 'un desastre' }] } })]).estado === 'frena' && (() => { const idea = ideaCL([placaN('Qué desastre')]); const r0 = AGB.controlLocal(idea); idea.revisadoPor = { huella: AGB.huellaRevision(idea) }; const r1 = AGB.controlLocal(idea); return r0.estado === 'frena' && r1.estado === 'ok' && r1.avisos.some((a) => /^Revisado por la dirección: Tono negativo: “desastre”/.test(a)); })());
          check('controlLocal · frena formativas y menores (sub-13, u15, infantil, menores); una Sub-21 no', ['Sub-13 en cancha', 'La U15 juega', 'sub 15 de Atenas', 'Categoría infantil', 'Las categorías menores aprenden', 'formativas del club', 'El técnico de menores', 'Las inferiores del club', 'Menores de edad'].every((t) => rl([placaN(t)]).estado === 'frena') && ['La U21 gana', 'Con menores pérdidas', 'Un equipo de menores pérdidas', 'Valores inferiores a la liga', 'Los menores turnovers'].every((t) => rl([placaN(t)]).estado === 'ok'));
          check('controlLocal · un brief «formativa» frena SIEMPRE, pero revisable y con la advertencia fuerte (nombres, caras y datos de menores); sin brief formativa, solo si la placa lo menciona', (() => { const r = rl([placaN('Pase y corte', 'dos contra uno en juego reducido')], { brief: { tipo: 'formativa' } }); return r.estado === 'frena' && r.revisable === true && /Menores\/formativas: confirmá que no hay nombres, caras ni datos de jugadores menores \(pieza «formativa»\)/.test(r.motivos.join()); })() && rl([placaN('Pase y corte')], { brief: { tipo: 'tactica' } }).estado === 'ok' && rl([placaN('Formativas: el ejercicio')], { brief: { tipo: 'tactica' } }).estado === 'frena');
          check('controlLocal · una duda de privacidad del propio borrador frena; una duda de datos solo avisa', rl([placaN('Algo')], { autochequeo: { datos: 'ok', privacidad: 'duda', notas: ['nombra un club'] } }).estado === 'frena' && (() => { const r = rl([placaN('Algo')], { autochequeo: { datos: 'duda', privacidad: 'ok', notas: ['una muestra corta'] } }); return r.estado === 'ok' && r.avisos.some((a) => /dudó de sus datos/.test(a)); })());
          const conDuda = (notas) => rl([placaN('Algo')], { autochequeo: { datos: 'ok', privacidad: 'duda', notas } });
          const NOTA_ESC = 'Las capturas tienen escudos reales mezclados en datos de muestra: hay que taparlos antes de publicar y P5 tiene que confirmar';
          const pasaEsc = (r) => r.estado === 'ok' && r.avisos.some((a) => a === 'El borrador dudó por escudos o nombres reales: el criterio vigente los permite (MEMORIA §15.3); no frena.');
          check('privacidad · una duda SOLO por escudos o nombres reales no frena: va como aviso', pasaEsc(conDuda([NOTA_ESC])) && pasaEsc(conDuda(['El logo se ve', 'Usa nombres reales: ¿anonimizar?'])));
          const TRES_NOTAS = ['Las capturas tienen escudos reales mezclados en datos de muestra: hay que taparlos antes de publicar y P5 tiene que confirmar que ninguno es de un club cliente.',
            'La pieza lleva 10 placas, como pidió la dirección, por encima del tope de 5 a 8 del estilo: la dirección tiene que confirmarlo en P11.',
            'El perfil del mapa es un proxy a ojo (DRTG ≈ 103); el tiempo que se pierde con las planillas va como pregunta, sin cifra.'];
          check('privacidad · el caso real (escudos, club cliente y notas de formato y datos mezcladas) no frena: va como aviso', pasaEsc(conDuda(TRES_NOTAS)));
          check('privacidad · el escudo o el nombre de un club cliente no es duda', pasaEsc(conDuda(['P5 tiene que confirmar que ninguno es de un club cliente: hay escudos'])) && pasaEsc(conDuda(['escudos de un club cliente'])));
          check('privacidad · sigue frenando una duda por la debilidad de un cliente, scouting privado, formativas, tono, sin explicación de escudos o sin notas', [['jugadores de categoría formativa'], ['escudo junto a la debilidad de un club cliente'], ['tono agresivo con el escudo del rival'], ['jugadores sub-15'], ['scouting privado de un equipo nombrado'], TRES_NOTAS.concat('nombra la debilidad de un club cliente'), TRES_NOTAS.slice(1), [NOTA_ESC, 'nombra una debilidad de un equipo'], ['Los nombres reales de la Sub 15'], ['El escudo va al lado de un tono agresivo hacia el club'], ['Escudo junto a una crítica al entrenador'], []].every((n) => { const r = conDuda(n); return r.estado === 'frena' && /duda de privacidad/.test(r.motivos.join()); }));
          const rAv = rl([placaN('uno dos tres cuatro cinco seis siete ocho nueve', Array.from({ length: 45 }, () => 'palabra').join(' '))]);
          check('controlLocal · AVISA (no frena) una placa de más de 40 palabras, un titular de más de 8, un carrusel fuera de 5-8 y un color prohibido', rAv.estado === 'ok' && rAv.avisos.some((a) => /palabras \(el tope es 40\)/.test(a)) && rAv.avisos.some((a) => /titular/.test(a)) && rAv.avisos.some((a) => /1 placas/.test(a)) &&
            !rl(cinco()).avisos.length && rl(cinco(), { formato: 'historias' }).avisos.length === 0 && rl(cinco([{ texto: 'fondo #F97316' }])).avisos.some((a) => /color prohibido/.test(a)));

          /* 4 · el CSS: sin zoom, sin letra menor a 2,8cqw, margen de seguridad y dos familias */
          const cssC = AGB.cssPieza(1350, false), cssH = AGB.cssPieza(1920, true);
          const tamanos = (css) => [].concat((css.match(/font-size:\s*[\d.]+cqw/g) || []).map((x) => parseFloat(x.split(':')[1])), (css.match(/font:[^;}]*?([\d.]+)cqw/g) || []).map((x) => parseFloat(/([\d.]+)cqw/.exec(x)[1])));
          check('CSS · ningún font-size del CONTENIDO baja de 2,8cqw (carrusel, historias y visor; la marca y la firma del marco van en los tamaños de la placa real) y hay tamaños declarados', [cssC, cssH].map((c) => c.replace(/\.(logo-ms|firma)( [a-z]+)?\{[^}]*\}/g, '')).every((c) => tamanos(c).length > 20 && tamanos(c).every((n) => n >= 2.8)));
          check('CSS · no hay zoom ni densidades: la plantilla no achica la letra', !/zoom\s*:/.test(cssC) && !/data-densidad|densidad/.test(cssC) && !/data-densidad/.test(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'perfil', titulo: 'T', texto: 't', datos: { a: { rol: 'A', chips: ['a'], lectura: 'l' }, b: { rol: 'B' } } }] } }, {})));
          check('CSS · el margen de seguridad de 8,33cqw (90 px) rodea todo; en historias hay 23,15cqw libres arriba y 27,78cqw abajo', /\.in\{[^}]*padding:8\.33cqw 8\.33cqw 10\.76cqw/.test(cssC) && /\.in\{[^}]*padding:26\.65cqw 8\.33cqw 37\.38cqw/.test(cssH) && /\.esq\.nw\{top:2\.78cqw;left:2\.78cqw/.test(cssC) && /\.esq\.se\{bottom:2\.78cqw;right:2\.78cqw/.test(cssC));
          const famsC = (cssC.match(/font-family:[^;}]+/g) || []).map((x) => x.split(':')[1].trim());
          check('CSS · dos familias nada más (--f-tit y --f-txt): ningún font-family nombra otra', famsC.length > 5 && famsC.every((f) => /^var\(--f-(tit|txt)\)$/.test(f)) && (cssC.match(/--f-[a-z]+:/g) || []).length === 2 && !/--disp|--cuerpo/.test(cssC) && /--f-tit:'Barlow Condensed','Bahnschrift Condensed','Arial Narrow'/.test(cssC) && /--f-txt:'Segoe UI',Roboto,Arial,sans-serif/.test(cssC) && /font-variant-numeric:tabular-nums/.test(cssC));
          check('CSS · el cuerpo deja 4cqw entre titular, dibujo y bajada, y el contador y la muestra van siempre en el pie', /\.cuerpo\{[^}]*gap:4cqw/.test(cssC) && /<footer><span class="cont" data-capa="contador">1 \/ 2<\/span><div class="pie" data-capa="pie">/.test(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, titulo: 'A', texto: 'a' }, { n: 2, titulo: 'B', texto: 'b' }] } }, {})));
          check('CSS · el titular mide 60-90 px (5,6-8,3cqw) y la bajada 36-48 px (3,3-4,4cqw)', (() => { const h2 = parseFloat(/\bh2\{[^}]*font-size:([\d.]+)cqw/.exec(cssC)[1]), gran = parseFloat(/h2\.gran\{font-size:([\d.]+)cqw/.exec(cssC)[1]), baj = parseFloat(/\.baj\{[^}]*font-size:([\d.]+)cqw/.exec(cssC)[1]); return h2 >= 5.6 && h2 <= 8.3 && gran >= 5.6 && gran <= 8.3 && baj >= 3.3 && baj <= 4.4; })());

          /* 5 · el presupuesto de palabras: se parte o se recorta en los datos guardados */
          const larga = Array.from({ length: 90 }, (_, k) => 'palabra' + k).join(' ');
          const idP = nuevaQ(), ideaP = ideaQ(idP);
          const vP = AGB.validarBorrador(brQ(cinco([null, null, { texto: larga }])), ideaP);
          check('presupuesto · una placa «texto» de 90 palabras se parte (la segunda hereda «desarrollo», sin molde rico) y ninguna placa guardada pasa de 40 palabras', vP.datos.placas.length > 5 && vP.datos.placas.every((p) => totalQ(p) <= 40 && (p.titulo || '').length + (p.texto || '').length <= 240) && vP.datos.placas[3].rol === 'desarrollo' && vP.datos.placas[3].molde === 'texto' && !vP.datos.placas[3].datos && vP.datos.placas.map((p) => p.n).join() === vP.datos.placas.map((p, k) => k + 1).join() && vP.ajustesAutomaticos.some((a) => /se partió en dos/.test(a)) && vP.datos.placas.slice(2, 6).map((p) => p.texto).join(' ').includes('palabra89'));
          const ocho = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ n, rol: 'evidencia', titulo: 'Placa ' + n, texto: n === 4 ? larga : 'corta' }));
          const v8 = AGB.validarBorrador(brQ(ocho), ideaP);
          check('presupuesto · con 8 placas ya no hay lugar: se recorta EN PALABRA con «…», se anota y ninguna pasa de 40', v8.datos.placas.length === 8 && v8.datos.placas.every((p) => totalQ(p) <= 40) && /palabra\d+…$/.test(v8.datos.placas[3].texto) && v8.ajustesAutomaticos.some((a) => /se recortó en palabra/.test(a)));
          const vT = AGB.validarBorrador(brQ(cinco([{ titulo: 'uno dos tres cuatro cinco seis siete ocho nueve diez' }])), ideaP);
          check('presupuesto · el titular pasa a 8 palabras como máximo', palQ(vT.datos.placas[0].titulo) === 8 && /…$/.test(vT.datos.placas[0].titulo) && vT.ajustesAutomaticos.some((a) => /titular de la placa 1/.test(a)));
          const rico = { molde: 'perfil', datos: { a: { rol: larga.slice(0, 80), chips: ['uno dos tres cuatro', 'cinco seis siete'], lectura: larga.slice(0, 110) }, b: { rol: 'B rol largo largo largo', chips: ['x y z w'], lectura: larga.slice(0, 110) }, sello: 'lectura' } };
          const vR = AGB.validarBorrador(brQ(cinco([null, Object.assign({ titulo: 'Perfil', texto: larga.slice(0, 120) }, rico)])), ideaP);
          check('presupuesto · un molde rico se recorta (bajada primero, después su texto más largo) sin pasar de 40 palabras', vR.datos.placas.every((p) => totalQ(p) <= 40) && vR.datos.placas[1].molde === 'perfil');
          const vV = AGB.validarBorrador(brQ(cinco([null, { molde: 'duelo', datos: { a: { rol: 'A', valor: '48/142', detalle: ['uno dos tres cuatro cinco seis seis'] }, b: { rol: 'B', valor: '31/90' } }, texto: larga }])), ideaP);
          check('presupuesto · los VALORES de un molde (los números) no se recortan nunca', vV.datos.placas[1].datos.a.valor === '48/142' && vV.datos.placas[1].datos.b.valor === '31/90' && totalQ(vV.datos.placas[1]) <= 40);
          const hVj = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, titulo: 'T', texto: larga }, { n: 2, titulo: 'x', texto: 'y' }] } }, {});
          check('presupuesto · al PINTAR una placa vieja que pasa de 40 palabras se recorta (nunca se achica la letra ni se parte)', (hVj.match(/<section class="placa"/g) || []).length === 2 && !/palabra89/.test(hVj) && /palabra\d+…/.test(hVj));

          const charQ = (p) => String(p.titulo || '').length + String(p.texto || '').length;
          const largas = Array.from({ length: 36 }, () => 'Momentum').join(' ');
          const vL = AGB.validarBorrador(brQ(cinco([null, { titulo: 'Momentum Momentum Momentum Momentum Momentum Momentum Momentum Momentum', texto: largas }, { molde: 'duelo', texto: largas, datos: { a: { rol: 'A', valor: '48/142' }, b: { rol: 'B', valor: '31/90' } } }])), ideaP);
          const pL = vL.datos.placas.filter((p) => p.molde !== 'texto' || p.titulo);
          check('presupuesto · las palabras largas también cuentan: una placa de texto no pasa de 240 caracteres, una con molde de 150, y el titular de 56 (sin zoom, lo único que la mantiene adentro es el texto)', vL.datos.placas.every((p) => (p.molde === 'duelo' ? charQ(p) <= 150 : charQ(p) <= 240) && String(p.titulo || '').length <= 56) && vL.datos.placas.some((p) => p.molde === 'duelo' && p.datos.a.valor === '48/142') && pL.length > 0 && AGB.TOPE_CARACTERES === 240 && AGB.TOPE_CARACTERES_MOLDE === 150);

          /* 6 · mockup: marco, lupa, marcas */
          const idM = nuevaQ();
          const rM = AGB.subirReferencia({ destino: idM, nombre: 'panel (1).png', buffer: PNGq }).referencia;
          const refsM = () => AGB.estadoReferencias().referencias.filter((r) => (r.ideas || []).includes(idM));
          const mock = (extra) => ({ n: 2, rol: 'evidencia', titulo: 'La función', texto: 'Se ve así', molde: 'mockup', ref: rM.id, datos: Object.assign({ marco: 'navegador', zoom: { x: 60, y: 20, w: 30, h: 25 }, marcas: [{ x: 65, y: 30, texto: '<script>alert(1)</script>' }, { x: 150, y: -5, texto: 'dos' }, { x: 10, y: 10, texto: 'tres' }], lectura: 'Mirá <b>esto</b>' }, extra || {}) });
          const vM = AGB.validarBorrador(brQ(cinco([null, mock()])), ideaQ(idM));
          const pM = vM.datos.placas.find((p) => p.molde === 'mockup');
          check('mockup · validarBorrador lo conserva con su ref (como la captura), acota el zoom y deja solo 2 marcas con posiciones 0-100', !!pM && pM.ref === rM.id && pM.datos.marco === 'navegador' && pM.datos.zoom.w === 30 && pM.datos.zoom.x === 60 && pM.datos.marcas.length === 2 && pM.datos.marcas[1].x === 100 && pM.datos.marcas[1].y === 0 && !vM.ajustesAutomaticos);
          const hM = AGB.renderPieza({ id: idM, datos: { placas: [pM] } }, { referencias: refsM() });
          check('mockup · pinta el marco y la pantalla con la cámara (la imagen y la zona adentro), SIN la lupa fija ni la línea, y SIN marcas encima aunque el borrador las traiga (2026-12-22: ninguna etiqueta sobre la captura)', /class="marco navegador mockup/.test(hM) && /class="bar"/.test(hM) && /class="pantalla" style="aspect-ratio:[\d.]+"><div class="camara" data-capa="zoom" style="--fin:[^"]*;--ini:[^"]*;aspect-ratio:[\d.]+"><img class="ref" src="\/agencia\/referencias\//.test(hM) && /class="zona"/.test(hM) && !/class="lupa|class="union/.test(hM) && !/class="punto|class="marca-t|data-capa="marca"/.test(hM));
          check('mockup · la cámara se acerca a la zona (30 × 25 % en 60,20 → ×3,33 centrada en la zona y sin mostrar el borde) ', (() => { const c = AGB.camaraDeZoom({ x: 60, y: 20, w: 30, h: 25 }); return c.s.toFixed(2) === '3.33' && c.tx === -200 && Math.abs(c.ty + 58.33) < 0.01; })() && /border-width:0\.\d+cqw/.test(hM));
          /* 2026-12-22, la dirección: «a veces es mejor vertical, otra horizontal, según el recorte». La pantalla toma la forma del recorte (4:5 a 16:9) y la cámara mide en % de la imagen entera. */
          const cV = AGB.camaraDeZoom({ x: 0, y: 60, w: 40, h: 30 }, 1280 / 2900, AGB.formaPantalla({ x: 0, y: 60, w: 40, h: 30 }, 1280 / 2900));
          check('mockup · la pantalla toma la forma del recorte: uno alto sale vertical (tope 4:5), uno ancho horizontal (tope 16:9) y sin zoom manda la forma de la imagen', AGB.formaPantalla({ x: 0, y: 60, w: 40, h: 30 }, 1280 / 2900) === 0.8 && Math.abs(AGB.formaPantalla({ x: 0, y: 0, w: 90, h: 20 }, 1.6) - 16 / 9) < 1e-9 && Math.abs(AGB.formaPantalla({ x: 0, y: 0, w: 50, h: 50 }, 1.2) - 1.2) < 1e-9 && AGB.formaPantalla(null, 0.3) === 0.8);
          check('mockup · en una captura alta (1280×2900) la cámara arranca con la imagen CUBRIENDO la pantalla (sin franjas vacías, 2026-12-23) y llega a la zona de abajo sin mostrar el borde', cV.ini.s === 1 && cV.ini.tx === 0 && cV.ini.ty < 0 && cV.s > 1 && cV.ty < 0 && cV.ty >= (1280 / 2900 / 0.8) * 100 - 100 * cV.s - 1e-9 && cV.tx <= 0);
          /* 2026-12-23, la dirección: «esos espacios entre la ventana web y la imagen no deben estar». Para cualquier forma de imagen y de pantalla, al arrancar, al llegar y al terminar
             de recorrer, la captura tapa la pantalla entera: escala >= max(1, k) y las traslaciones entre (pantalla - capa) y 0. */
          const tapa = (c, k) => c.s >= Math.max(1, k) - 1e-9 && c.tx <= 1e-9 && c.ty <= 1e-9 && c.tx >= 100 - 100 * c.s - 1e-9 && c.ty >= 100 * k - 100 * c.s - 1e-9;
          const casosT = [[0.44, 0.8, { x: 0, y: 7, w: 33, h: 93 }], [2.2, 16 / 9, { x: 5, y: 10, w: 90, h: 30 }], [1.6, 1.6, { x: 22, y: 10, w: 77, h: 84 }], [0.6, 0.8, { x: 50, y: 17, w: 46, h: 56 }], [1.2, 0.8, { x: 10, y: 10, w: 20, h: 70 }]];
          check('mockup · la captura tapa la pantalla de punta a punta (al arrancar, al acercarse y al recorrer): nunca un hueco entre la ventana y la imagen', casosT.every(([ai, ap, z]) => { const c = AGB.camaraDeZoom(z, ai, ap), k = ai / ap; return tapa(c, k) && tapa(Object.assign({ s: c.ini.s }, c.ini), k) && (!c.pan || tapa(Object.assign({ s: c.s }, c.pan), k)); }));
          /* La tabla de posiciones de 2026-12-22-p3 (zona 33 × 93 % de una captura alta): antes la cámara la achicaba hasta entrar entera y no se leía. Ahora se acerca al ANCHO de la zona y la recorre de arriba abajo. */
          const cTab = AGB.camaraDeZoom({ x: 0, y: 7, w: 33, h: 93 }, 0.44, 0.8);
          check('mockup · una zona mucho más alta que la pantalla (la tabla) se acerca a su ancho (×3) y la cámara la RECORRE de arriba abajo; una zona que entra no recorre', cTab.s > 2.9 && cTab.pan && cTab.pan.ty < cTab.ty - 50 && cTab.pan.tx === cTab.tx && AGB.camaraDeZoom({ x: 60, y: 20, w: 30, h: 25 }).pan === null);
          const hTab = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'navegador', zoom: { x: 0, y: 7, w: 25, h: 93 } } })] } }, { referencias: refsM() });
          check('mockup · la cámara que recorre lleva la clase «recorre», su --fin2 distinto de --fin y una duración más larga que la de acercarse (4 s); el CSS tiene las dos animaciones', /class="camara recorre"/.test(hTab) && (() => { const m = /--fin:([^;]+);--fin2:([^;]+);--ini:[^;]+;--dur:([\d.]+)s/.exec(hTab.replace(/&#39;|&quot;/g, '')); return m && m[1] !== m[2] && parseFloat(m[3]) > 4; })() && /@keyframes camaraRec\{/.test(AGB.cssPieza(1350)) && /--dur:[\d.]+s/.test(hM));
          const pD = require('path'), dirD = fs.mkdtempSync(pD.join(require('os').tmpdir(), 'dims-')), png = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a', 'hex').copy(png, 0); png.writeUInt32BE(1280, 16); png.writeUInt32BE(2900, 20);
          const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x01, 0x2c, 0x02, 0x58, 3, 0, 0, 0, 0]);
          fs.writeFileSync(pD.join(dirD, 'a.png'), png); fs.writeFileSync(pD.join(dirD, 'b.jpg'), jpg); fs.writeFileSync(pD.join(dirD, 'c.png'), Buffer.from('nada'));
          const dA = AGB.dimsImagen(pD.join(dirD, 'a.png')), dB = AGB.dimsImagen(pD.join(dirD, 'b.jpg'));
          check('mockup · lee ancho y alto de la cabecera de un PNG y de un JPEG; un archivo que no es imagen o que no existe da null (la pantalla vuelve a 16:10)', dA && dA.w === 1280 && dA.h === 2900 && dB && dB.w === 600 && dB.h === 300 && AGB.dimsImagen(pD.join(dirD, 'c.png')) === null && AGB.dimsImagen(pD.join(dirD, 'no.png')) === null);
          const camC = AGB.camaraDeZoom({ x: 0, y: 0, w: 5, h: 5 }), camE = AGB.camaraDeZoom({ x: 0, y: 0, w: 100, h: 100 });
          check('mockup · el acercamiento tiene tope (×3,5: más pixela la captura) y nunca deja ver el borde; una zona de toda la imagen no se mueve', camC.s === 3.5 && camC.tx === 0 && camC.ty === 0 && camE.s === 1 && camE.tx === 0 && camE.ty === 0);
          const hPar = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'navegador', marcas: [{ x: 20, y: 50, texto: 'uno' }, { x: 70, y: 54, texto: 'dos' }] } })] } }, { referencias: refsM() });
          check('mockup · un borrador viejo con marcas y sin zoom se sigue viendo (marco y captura) y las marcas no se pintan', /class="marco navegador mockup/.test(hPar) && /<img class="ref/.test(hPar) && !/class="punto|>uno<|>dos</.test(hPar));
          const cssM = AGB.cssPieza(1350);
          check('mockup · el estado de base es el ACERCADO (sin animación se ve el zoom) y el movimiento va de la captura entera a la zona; sin etiquetas encima', /\.camara\{[^}]*transform:var\(--fin\)[^}]*animation:camara/.test(cssM) && /@keyframes camara\{0%,12%\{transform:var\(--ini,none\)\}45%\{transform:var\(--fin\)\}88%,100%\{transform:var\(--fin2,var\(--fin\)\)\}\}/.test(cssM) && /\.a-tras\{animation:fade[^}]*3\.6s/.test(cssM) && !/\.lupa\{/.test(cssM) && /\.mockup\{flex-shrink:0;width:min\(100%,calc\(var\(--ar,1\.6\) \* 47cqw\)\);align-self:center\}/.test(cssM) && /\.mockup~\.lect\{font-size:3cqw;line-height:1\.25\}/.test(cssM) && /\.mlect\.v\{flex-direction:row/.test(cssM));
          check('mockup · todo lo que se pinta va escapado (la lectura con etiquetas queda como texto) y el texto de una marca no llega al HTML', !/<script>alert/.test(hM) && !/alert\(1\)/.test(hM) && />Mirá<\/span> <span class="w" style="animation-delay:[\d.]+s">&lt;b&gt;esto&lt;\/b&gt;/.test(hM) && !/<b>esto/.test(hM));
          const numsEstilo = (h) => (h.match(/(?:left|top|width|height):\s*(-?[\d.]+)%/g) || []).map((x) => parseFloat(/(-?[\d.]+)%/.exec(x)[1]));
          const hMx = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: Object.assign({}, pM.datos, { zoom: { x: 99999, y: -50, w: 7, h: 6 }, marcas: [{ x: 'NaN', y: 5, texto: 'a' }, { x: 99999, y: 99999, texto: 'b' }] }) })] } }, { referencias: refsM() });
          check('mockup · los números del CSS salen acotados aunque el banco traiga basura (ninguno fuera de 0-100 ni NaN)', numsEstilo(hMx).length >= 4 && numsEstilo(hMx).every((n) => n >= 0 && n <= 100) && !/NaN|Infinity|undefined/.test(hMx) && /left:93%;top:0%;width:7%;height:6%/.test(hMx) && /--fin:translate\(-250%,0%\) scale\(3\.50\)/.test(hMx));
          const iSec = hM.indexOf('class="sec'), iTit = hM.indexOf('data-capa="titular"'), iLec = hM.indexOf('class="lect');
          check('mockup · la bajada va ARRIBA del titular como rótulo de sección y ya no debajo de la lectura (se encimaba con el pie, 2026-12-22-p3)', iSec > -1 && iSec < iTit && iTit < iLec && !/class="baj/.test(hM) && />Se ve así</.test(hM) && />Resumen general</.test(AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { texto: 'Resumen general.' })] } }, { referencias: refsM() })) && /\.sec\{[^}]*text-transform:uppercase/.test(AGB.cssPieza(1350)));
          const hSc = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'navegador' } })] } }, { referencias: refsM() });
          check('mockup · sin zoom la captura se desliza como un scroll (vertical si es alta, horizontal si es ancha) y con zoom manda la cámara, sin scroll', /class="ref desliza"/.test(hSc) && !/class="camara/.test(hSc) && !/class="ref desliza"/.test(hM) && /\.pantalla \.desliza\{object-position:0 0;animation:desliza/.test(cssM) && /@keyframes desliza\{0%,15%\{object-position:0 0\}85%,100%\{object-position:100% 100%\}/.test(cssM) && /animation:desliza var\(--dur,8s\)/.test(cssM) && /class="ref desliza" data-capa="scroll" style="--dur:[\d.]+s"/.test(hSc));
          const hDos = AGB.renderPieza({ id: idM, datos: { direccion: { serie: 'LA PORTADA, EN 30 SEGUNDOS' }, placas: [{ n: 1, titulo: 'Uno', texto: '', molde: 'texto' }, { n: 2, titulo: 'Dos', texto: '', molde: 'texto' }, { n: 3, titulo: 'Tres', texto: '', molde: 'texto' }] } }, {});
          check('serie · va SOLO en la portada: repetida en cada placa era ruido (2026-12-22)', (hDos.match(/data-capa="serie"/g) || []).length === 1 && (hDos.match(/LA PORTADA, EN 30 SEGUNDOS/g) || []).length === 1);
          /* 2026-12-23, la dirección: resaltar «Qué ves» y «Para qué sirve», que aparezca como si lo leyera el usuario y con los emojis de la plataforma. */
          const pLe = AGB.partesLectura('Qué ves: los líderes en puntos, rebotes y asistencias; la tabla con sus zonas de color; el mapa por cuadrantes · Para qué te sirve: priorizar qué scoutear.');
          check('lectura · «Qué ves: a; b; c · Para qué te sirve: x» se parte en hasta 4 partes y la decisión; sin ese formato da null (se pinta entera)', pLe && pLe.ves.length === 3 && pLe.ves[1] === 'la tabla con sus zonas de color' && pLe.sirve === 'priorizar qué scoutear.' && AGB.partesLectura('Una lectura cualquiera') === null && AGB.partesLectura('Qué ves: a; b; c; d; e · Para qué sirve: x').ves.length === 4);
          const hLe = AGB.lecturaHtml('Qué ves: los líderes en puntos; la tabla con sus zonas; el mapa por cuadrantes · Para qué te sirve: priorizar <b>.', 2);
          const delays = (hLe.match(/animation-delay:([\d.]+)s/g) || []).map((x) => parseFloat(x.slice(16)));
          check('lectura · «Para qué sirve» va en UNA línea con su rótulo resaltado y las palabras aparecen de a una, en orden, desde t0; sin emojis (2026-12-23: en la vertical rompían la lectura)', /^<p class="sirve-l" data-capa="conclusion"><b class="rot">Para qué sirve<\/b> <span class="w" style="animation-delay:2\.00s">Priorizar<\/span>/.test(hLe) && delays[0] === 2 && delays.every((v, j) => j === 0 || v > delays[j - 1]) && /&lt;b&gt;/.test(hLe) && !/<b>\./.test(hLe) && !/\p{Extended_Pictographic}/u.test(hLe));
          check('lectura · una lectura sin «Qué ves · Para qué sirve» igual aparece palabra por palabra, escapada, y el CSS deja las palabras visibles al final (fill both)', /^<div class="lect" data-capa="lectura"><span class="w" style="animation-delay:1\.00s">Ver<\/span> <span class="w" style="animation-delay:1\.11s">&lt;i&gt;todo&lt;\/i&gt;<\/span><\/div>$/.test(AGB.lecturaHtml('Ver <i>todo</i>', 1)) && /\.lect \.w\{animation:fade [^}]*both\}/.test(AGB.cssPieza(1350)));
          /* «(demo)» en cualquier placa sobra si el pie ya lo dice: se saca de lo que se PINTA (titular, bajada, datos de cada molde); los datos guardados no cambian. */
          const ideaDemo = (pie) => ({ id: 'x', datos: { direccion: { pie }, placas: [{ n: 1, molde: 'contraste', titulo: 'Gancho', texto: 'a', datos: { apagado: { titulo: 'El que más anota', items: ['84,4 puntos por partido (demo)'] }, encendido: { titulo: 'El que más rinde', items: ['ORTG 110,5 (datos demo)'] } } }] } });
          const iDemo = ideaDemo('Demo · Fase regular · datos de muestra anónimos'), hDemo = AGB.renderPieza(iDemo, {}), hSinPie = AGB.renderPieza(ideaDemo('Fase regular'), {});
          check('demo · con el pie «Demo · datos de muestra» el «(demo)» no se pinta en ninguna placa (lo dice el pie) y el banco no cambia; sin ese pie se pinta como está', />84,4 puntos por partido<\/li>/.test(hDemo) && />ORTG 110,5<\/li>/.test(hDemo) && !/\(demo\)|\(datos demo\)/.test(hDemo) && iDemo.datos.placas[0].datos.apagado.items[0] === '84,4 puntos por partido (demo)' && /84,4 puntos por partido \(demo\)/.test(hSinPie));
          /* Captura vertical: lado a lado con la lectura (la captura más grande); horizontal: una debajo de la otra (2026-12-23: con 2-3 partes se pasaba del pie). */
          /* «Qué ves» va en la BANDA del marco (debajo de la pantalla, no encima de la captura) y abajo queda solo la decisión: la imagen gana lugar (2026-12-23). */
          const hBan = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'navegador', zoom: { x: 10, y: 10, w: 40, h: 30 }, lectura: 'Qué ves: la tabla con sus zonas de color · Para qué te sirve: ver qué te jugás' } })] } }, { referencias: refsM() });
          const iPan = hBan.indexOf('class="pantalla"'), iSub = hBan.indexOf('class="subt"'), iSir = hBan.indexOf('class="sirve-l"');
          check('mockup · «Qué ves» va en la banda del marco, debajo de la pantalla y adentro del marco; «Para qué sirve» en una línea debajo del marco; sin emojis', iPan > -1 && iSub > iPan && iSir > iSub && /<div class="subt" data-capa="lectura"><b class="rot">Qué ves<\/b><div class="subt-t"><span class="uno">/.test(hBan) && /<\/div><\/div><\/div><p class="sirve-l"/.test(hBan) && !/\p{Extended_Pictographic}/u.test(hBan.slice(iSub)));
          /* 2026-12-23, la dirección: «el zoom de la tabla debe mostrar la distinción de cada zona e ir recorriéndola por bloques; lo mismo con el mapa, cada cuadrante». */
          const pars = AGB.limpiarDatosMolde('mockup', { paradas: [{ x: 0, y: 16, w: 40, h: 22, texto: 'Del 1 al 4 (demo): directo a cuartos' }, { x: 0, y: 37, w: 40, h: 43, texto: 'x'.repeat(120) }, { x: 0, y: 80, w: 1, h: 20 }, { x: 95, y: 90, w: 40, h: 20, texto: 'Descenso' }, { x: 1, y: 1, w: 10, h: 10 }, { x: 2, y: 2, w: 10, h: 10 }] });
          check('paradas · de 2 a 6 zonas válidas (w y h ≥ 2, acotadas para no salirse), el texto sin «(demo)» y cortado en 70; con una sola parada no hay recorrido', pars.paradas.length === 5 && pars.paradas[0].texto === 'Del 1 al 4: directo a cuartos' && pars.paradas[1].texto.length <= 70 && pars.paradas[2].x === 60 && pars.paradas[2].y === 80 && !('paradas' in AGB.limpiarDatosMolde('mockup', { paradas: [{ x: 0, y: 0, w: 50, h: 50 }] })));
          const paradasTab = [{ x: 0, y: 16, w: 40, h: 22, texto: 'Del 1 al 4: <b>directo</b>' }, { x: 0, y: 37, w: 40, h: 43, texto: 'Del 5 al 12: reclasificación' }, { x: 0, y: 80, w: 40, h: 20, texto: '' }];
          const hRec = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'navegador', paradas: paradasTab, lectura: 'Qué ves: zonas; bloques; el descenso abajo · Para qué te sirve: ver qué te jugás' } })] } }, { referencias: refsM() });
          const kf = /<style>@keyframes (r[0-9a-f]{8})c0\{([^}]*\}[^@]*)\}@keyframes/.exec(hRec), pcts = kf ? (kf[2].replace(/\{[^}]*\}/g, '|').match(/([\d.]+)%/g) || []).map(parseFloat) : [];
          check('paradas · la cámara tiene sus @keyframes propios (nombre por huella, solo números): arranca en la captura entera y para en cada zona, en orden', !!kf && pcts[0] === 0 && pcts.every((v, j) => j === 0 || v >= pcts[j - 1]) && pcts[pcts.length - 1] === 100 && (kf[2].match(/transform:translate/g) || []).length >= 4 && new RegExp('class="camara" data-capa="zoom" style="--fin:[^"]*animation:' + kf[1] + 'c0 [\\d.]+s').test(hRec));
          check('paradas · cada zona se recuadra solo mientras la cámara está ahí y la banda dice qué es ese bloque (escapado; sin texto toma la parte de «Qué ves» del mismo orden); sin animación queda a la vista la última', (hRec.match(/<i class="zona[^"]*" style="[^"]*animation:r[0-9a-f]{8}v[0-2] /g) || []).length === 3 && /<i class="zona ult"/.test(hRec) && (hRec.match(/<span class="(?:pp|ult)" style="animation:r[0-9a-f]{8}v[0-2] /g) || []).length === 3 && /Del 1 al 4: &lt;b&gt;directo&lt;\/b&gt;/.test(hRec) && />El descenso abajo<\/span><\/div><\/div>/.test(hRec) && /\.subt-t>\.pp\{opacity:0\}/.test(AGB.cssPieza(1350)) && /\.zona\.ult\{opacity:1\}/.test(AGB.cssPieza(1350)));
          const apRec = /class="pantalla" style="aspect-ratio:([\d.]+)"/.exec(hRec);
          check('paradas · la pantalla del recorrido es horizontal o cuadrada (la cámara se mueve: no hace falta que sea alta) y en cada parada la captura tapa la pantalla', apRec && parseFloat(apRec[1]) >= 1.4 && paradasTab.every((z) => { const ai = 1.6, ap = parseFloat(apRec[1]), c = AGB.camaraDeZoom(z, ai, ap, true), k = ai / ap; return c.pan === null && c.s >= Math.max(1, k) - 1e-9 && c.tx <= 1e-9 && c.ty <= 1e-9 && c.tx >= 100 - 100 * c.s - 1e-9 && c.ty >= 100 * k - 100 * c.s - 1e-9; }));
          /* 2026-12-23, la dirección: en Principal la cámara «hace un zoom out cuando va a clasificación: debe mantener el zoom del principio». Una sola escala en todo el recorrido;
             la parada más alta que la pantalla se recorre de arriba abajo en vez de achicarse. */
          const hPri = AGB.mockupHtml({ marco: 'navegador', paradas: [{ x: 22, y: 10.5, w: 76, h: 6.6, texto: 'a' }, { x: 22, y: 18, w: 76, h: 13, texto: 'b' }, { x: 22, y: 31.5, w: 76, h: 33.5, texto: 'c' }, { x: 22, y: 65.5, w: 76, h: 28, texto: 'd' }] }, '/x.png', 't', { w: 1280, h: 2900 }, null);
          const escalas = ((/@keyframes r[0-9a-f]{8}c0\{([^@]*)\}@keyframes/.exec(hPri) || [])[1] || '').match(/scale\(([\d.]+)\)/g) || [];
          check('paradas · el zoom se mantiene en todo el recorrido (una sola escala después del arranque) y la parada alta se recorre: dos posiciones con la misma escala', escalas.length >= 6 && new Set(escalas.slice(1)).size === 1 && parseFloat(escalas[0].slice(6)) <= parseFloat(escalas[1].slice(6)));
          /* 2026-12-23, la dirección: «el recorrido va de lo general a lo particular» y «cada parte que se muestre no debe mostrar la barra lateral». */
          const kfP = (/@keyframes r[0-9a-f]{8}c0\{0%,([\d.]+)%\{transform:translate\((-?[\d.]+)%/.exec(hPri) || []);
          check('paradas · arranca en la VISTA GENERAL: el contorno de todas las paradas (deja afuera el menú lateral, a la izquierda), quieta un rato antes del detalle', kfP.length && parseFloat(kfP[2]) < -20 && parseFloat(kfP[1]) >= 10);
          const hGen = AGB.mockupHtml({ marco: 'navegador', paradas: [{ x: 50, y: 18, w: 45, h: 24, texto: 'Atacan y defienden mejor' }, { x: 6, y: 18, w: 45, h: 24, texto: 'Defienden mejor' }] }, '/x.png', 't', { w: 1183, h: 618 }, AGB.partesLectura('Qué ves: los escudos según ataque y defensa · Para qué te sirve: ubicar a tu equipo'));
          check('paradas · durante la vista general la banda dice el «Qué ves» de síntesis y después cada bloque', /<div class="subt-t"><span class="pp" style="animation:r[0-9a-f]{8}g [\d.]+s linear \.5s both">Los escudos según ataque y defensa<\/span><span class="pp"/.test(hGen) && /@keyframes r[0-9a-f]{8}g\{0%,/.test(hGen));
          check('paradas · el recuadro lleva 1,5 % de aire alrededor de la zona (lo estimado cortaba el borde del bloque), sin salirse de la imagen', /<i class="zona[^"]*" style="left:20\.5%;top:9%;width:79%;height:9\.6%/.test(hPri) && /left:0%;top:0%;width:41\.5%/.test(AGB.mockupHtml({ marco: 'navegador', paradas: [{ x: 0, y: 0, w: 40, h: 20 }, { x: 0, y: 50, w: 40, h: 20 }] }, '/x.png', 't', null, null)));
          const dirMd = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'md-')), pngMd = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a', 'hex').copy(pngMd, 0); pngMd.writeUInt32BE(1089, 16); pngMd.writeUInt32BE(358, 20);
          fs.writeFileSync(require('path').join(dirMd, 'l.png'), pngMd);
          check('referencias · el prompt le pasa al agente las medidas en píxeles de cada imagen (para medir el zoom y las paradas sobre la imagen); un link o un video no llevan medidas', typeof AGB.medidasDe === 'function' && AGB.medidasDe({ tipo: 'link', url: 'x' }) === '' && AGB.medidasDe({ tipo: 'archivo', video: {}, carpeta: dirMd, archivo: 'l.png' }) === '');
          const lecLi = 'Qué ves: los primeros en cada rubro, por partido y con su equipo · Para qué te sirve: ver si tu próximo rival, o tu equipo, tiene a alguno de los líderes';
          const rLi = AGB.recortarPlaca({ n: 4, molde: 'mockup', titulo: 'Sabé a quién tener en cuenta', texto: '', datos: { marco: 'navegador', lectura: lecLi, paradas: [1, 2, 3].map((k) => ({ x: k, y: 10, w: 30, h: 80, texto: 'Líderes en un rubro que se lee de a uno en la banda' })) } });
          check('paradas · sus textos (se ven de a uno, en la banda) no cuentan en el presupuesto de la placa: la lectura no se recorta por ellos', rLi.placa.datos.lectura === lecLi);
          check('paradas · hasta 6 (el mapa en una placa: los filtros, los cuatro cuadrantes y lo de abajo del gráfico)', AGB.limpiarDatosMolde('mockup', { paradas: Array.from({ length: 8 }, (_, k) => ({ x: k * 5, y: 10, w: 20, h: 20, texto: 'b' + k })) }).paradas.length === 6);
          /* 2026-12-23, la dirección, sobre el mapa: «hacer zoom + slide en cada uno para ver de cerca de qué se está hablando». */
          const psMapa = [{ x: 1.7, y: 7.3, w: 39.5, h: 5.3, texto: 'Filtros' }, { x: 51.6, y: 17, w: 44.8, h: 24.1, texto: 'q1' }, { x: 51.6, y: 41.1, w: 44.8, h: 31.8, texto: 'q2' }, { x: 7.4, y: 17, w: 44.2, h: 24.1, texto: 'q3' }, { x: 7.4, y: 41.1, w: 44.2, h: 31.8, texto: 'q4' }, { x: 1.7, y: 81.5, w: 96.6, h: 16.5, texto: 'abajo' }];
          const recM = AGB.recorridoParadas(psMapa, { '': 1216 / 796 }, null);
          check('paradas · el zoom de la escena es el de la parada típica (cada cuadrante llena la pantalla, más cerca que hacerlo entrar a lo ancho) y lo que queda afuera se desliza', recM.s > 100 / (44.8 + 3) + 0.2 && recM.pos[5].b && Math.abs(recM.pos[5].b.tx - recM.pos[5].a.tx) > 1 && recM.escenas.length === 1);
          const recG = AGB.recorridoParadas([{ x: 2, y: 10, w: 25, h: 22 }, { x: 2, y: 33, w: 25, h: 38 }], { '': 1216 / 963 }, { x: 0, y: 0, w: 100, h: 100 });
          check('paradas · con `general` la vista general es esa zona (la tabla entera) y no el contorno de las paradas', Math.abs(recG.inicio.tx) < 1 && recG.inicio.s < recG.s && AGB.limpiarDatosMolde('mockup', { paradas: [{ x: 0, y: 0, w: 20, h: 20 }, { x: 0, y: 30, w: 20, h: 20 }], general: { x: 0, y: 0, w: 100, h: 100 } }).general.w === 100 && !('general' in AGB.limpiarDatosMolde('mockup', { zoom: { x: 0, y: 0, w: 20, h: 20 }, general: { x: 0, y: 0, w: 100, h: 100 } })));
          /* 2026-12-23, la dirección, sobre la campanita: «mostrar la parte principal, zoom a la campanita y luego abrirla, todo en la misma pantalla». */
          const dEsc = AGB.limpiarDatosMolde('mockup', { marco: 'navegador', paradas: [{ x: 90, y: 0, w: 10, h: 3, texto: 'La campanita' }, { x: 0, y: 0, w: 100, h: 10, texto: 'Abierta', captura: 'r-a919ce' }, { x: 0, y: 20, w: 100, h: 40, texto: 'Sin responder', captura: 'r-a919ce' }, { x: 0, y: 0, w: 50, h: 50, captura: 'no es un id' }] });
          const hEsc = AGB.mockupHtml(Object.assign({}, dEsc, { paradas: dEsc.paradas.slice(0, 3) }), '/principal.png', 't', { w: 1280, h: 2663 }, null, (rid) => (rid === 'r-a919ce' ? { src: '/campanita.png', dims: { w: 416, h: 900 } } : null));
          check('escenas · una parada con `captura` cambia de imagen en la misma pantalla: una cámara por escena, cada una con su imagen; la primera arranca a la vista y la última queda a la vista sin animación', dEsc.paradas[1].captura === 'r-a919ce' && !('captura' in dEsc.paradas[3]) && (hEsc.match(/<div class="camara/g) || []).length === 2 && /<div class="camara previa"[^>]*><img class="ref" src="\/principal\.png"/.test(hEsc) && /<div class="camara" [^>]*><img class="ref" src="\/campanita\.png"/.test(hEsc) && /@keyframes r[0-9a-f]{8}e1\{0%,[\d.]+%\{opacity:0\}/.test(hEsc) && /\.camara\.previa\{opacity:0\}/.test(AGB.cssPieza(1350)));
          check('brief · el «qué mirar» de una captura llega hasta 400 caracteres (un recorrido de varios pasos no entraba en 160)', typeof AGB.limpiarBrief === 'function' && AGB.limpiarBrief({ mensaje: 'm', capturas: { 'a.png': 'x'.repeat(390) } }).capturas['a.png'].length === 390);
          { const pl = (m) => ({ molde: m, titulo: 't', datos: {} }); const idPl = (ms) => ({ datos: { formato: 'carrusel', brief: { tipo: 'plataforma', mensaje: 'm' }, placas: ms.map(pl) } });
            check('control local · una pieza de plataforma llega a 9 placas sin aviso; una táctica de 9, con aviso', !AGB.controlLocal(Object.assign(idPl(['contraste','mockup','mockup','mockup','mockup','mockup','mockup','tarjetas','pregunta']), {})).avisos.some((x) => /placas/.test(x)) && AGB.controlLocal({ datos: { formato: 'carrusel', brief: { tipo: 'tactica', mensaje: 'm' }, placas: Array(9).fill('mockup').map(pl) } }).avisos.some((x) => /9 placas/.test(x)));
            check('control local · una pieza de plataforma sin la placa «para quién» (tarjetas) como anteúltima frena; con ella, no; en una táctica no se pide', AGB.controlLocal(idPl(['contraste', 'mockup', 'mockup', 'pregunta'])).motivos.some((x) => /para quién/.test(x)) && !AGB.controlLocal(idPl(['contraste', 'mockup', 'tarjetas', 'pregunta'])).motivos.some((x) => /para quién/.test(x)) && !AGB.controlLocal({ datos: { brief: { tipo: 'tactica', mensaje: 'm' }, placas: ['contraste', 'mockup', 'mockup', 'pregunta'].map(pl) } }).motivos.some((x) => /para quién/.test(x))); }
          /* 2026-12-24 · el socio entra por Tailscale, la Agencia lee los libros reales y la idea trae su guía. */
          { const rq = (ip, h) => ({ socket: { remoteAddress: ip }, headers: h });
            check('autor · el nombre de Tailscale vale solo si el pedido llega desde el propio equipo (lo pone el proxy), sin control ni < >, hasta 60; sin encabezado es la dirección (null)', AGB.autorDe(rq('127.0.0.1', { 'tailscale-user-name': 'Socio <b>' })) === 'Socio b' && AGB.autorDe(rq('::ffff:127.0.0.1', { 'tailscale-user-name': 'x'.repeat(80) })).length === 60 && AGB.autorDe(rq('100.64.0.7', { 'tailscale-user-name': 'Socio' })) === null && AGB.autorDe(rq('127.0.0.1', {})) === null && AGB.autorDe(null) === null); }
          { const CQ = require('./centro-mando/consultar.js');
            check('consultar.js · arma el pedido sin red: --ligas, --texto (libre) y --nivel (Explorador), y explica lo que falta', CQ.pedido(CQ.args(['--ligas'])).tipo === 'ligas' && CQ.pedido(CQ.args(['--liga', 'lnb', '--texto', 'TS% de los bases'])).cuerpo.texto === 'TS% de los bases' && CQ.pedido(CQ.args(['--liga', 'apb', '--zona', 'a', '--nivel', 'equipos', '--metricas', 'ORTG, DRTG', '--top', '5'])).cuerpo.metricas.join() === 'ORTG,DRTG' && /--liga/.test(CQ.pedido(CQ.args(['--texto', 'x'])).error) && /--texto/.test(CQ.pedido(CQ.args(['--liga', 'lnb'])).error));
            const largo = { ok: true, filas: Array.from({ length: 300 }, (_, k) => ({ puesto: k + 1, valores: { A: k * 1.123456 } })) };
            const rec = JSON.parse(CQ.recortar(largo, 4000));
            check('consultar.js · recorta lo que vuelve para que entre en la corrida, y lo DICE', rec.filas.length < 300 && rec.filas.length >= 5 && /Se muestran \d+ de 300/.test(rec.recortado) && CQ.recortar({ ok: true }, 4000) === '{"ok":true}'); }
          { const srcUi = fsx.readFileSync(pth.join(__dirname, 'centro-mando', 'agencia-ui.js'), 'utf8');
            check('guía de la idea · el formulario de proponer abre con el paso a paso y cada campo del brief trae su ayuda; la etiqueta dice de quién es la idea', /guiaIdeaHtml\(\) \+ '<label>Título/.test(srcUi) && ['Consigna', 'Mensaje', 'Público', 'Tipo', 'Cierre', 'Postura', 'Capturas'].every((k) => srcUi.includes("ayuda('" + k + "')")) && /const deQuien = /.test(srcUi) && /De la dirección/.test(srcUi)); }
            check('guía de la idea · cada campo tiene su 💡: abre la sugerencia y un ejemplo sin repintar, y «Usar el ejemplo» lo escribe en el campo (los select toman su valor)', /data-ag="tip" data-k="' \+ n \+ '" aria-expanded="false"/.test(srcUi) && /id="ag-tip-' \+ n \+ '" hidden>/.test(srcUi) && /if \(a === 'tip'\) \{ const p = \$\('ag-tip-'/.test(srcUi) && /el\.value = g\.valor \|\| g\.ej/.test(srcUi) && (srcUi.match(/ej: '/g) || []).length >= 8 && /campo: 'ag-p-b-tipo', valor: 'plataforma'/.test(srcUi) && srcUi.includes("ayuda('Formato')"));
          check('visor · la línea de tiempo cubre 24 s (la cámara que recorre y la lectura palabra por palabra no entraban en 3,5 s)', /L\.value\/100\*24000/.test(AGB.renderPieza(iDemo, { visor: true, nonce: 'abcdef0123456789' })));
          check('mockup · «(demo)» sale de la lectura: lo dice el pie de la pieza', AGB.limpiarDatosMolde('mockup', { lectura: 'Qué ves: la tabla (demo) · Para qué te sirve: ubicarte (datos demo)' }).lectura === 'Qué ves: la tabla · Para qué te sirve: ubicarte');
          const preg = (cta, llamados) => AGB.renderPieza({ id: idM, datos: { placas: [{ n: 1, rol: 'cierre', titulo: '¿Y tu liga?', texto: '', molde: 'pregunta', datos: { llamados }, cta }] } }, {});
          const hPr = preg('Pedí la demo y mirá tu liga', ['Pedí la demo y mirá tu liga.', 'Link en la bio']), hPr2 = preg('', ['Pedí la demo y mirá tu liga', 'Link en la bio']);
          check('pregunta · el llamado del brief sale UNA vez: queda la banda dorada y se saca de la lista (mismo texto con otra puntuación); sin cta la lista queda entera', (hPr.match(/Pedí la demo y mirá tu liga/g) || []).length === 1 && /class="cta"/.test(hPr) && />Link en la bio</.test(hPr) && (hPr2.match(/<li /g) || []).length === 2);
          const lecLarga = 'Qué ves: 17 equipos, 260 jugadores, 272 partidos y mejor ataque, 84,4 puntos · Para qué te sirve: saber la muestra y la vara de anotación de la liga entera antes del partido del fin de semana que viene contra el puntero del torneo, el que mejor defiende y el que más corre la cancha';
          const lm = AGB.limpiarDatosMolde('mockup', { lectura: lecLarga.slice(0, 160) }).lectura, lc = AGB.limpiarDatosMolde('mockup', { lectura: lecLarga }).lectura;
          check('mockup · la lectura «Qué ves · Para qué te sirve» entra entera hasta 240 caracteres (antes se cortaba en 120 a mitad de palabra) y si se pasa corta en palabra entera con «…»', lm === lecLarga.slice(0, 160) && lc.length <= 240 && /…$/.test(lc) && lecLarga.startsWith(lc.slice(0, -1)) && lecLarga.charAt(lc.length - 1) === ' ');
          const zInv = AGB.limpiarDatosMolde('mockup', { zoom: { x: 10, y: 10, w: 3, h: 40 }, marcas: [] }), zNo = AGB.limpiarDatosMolde('mockup', { zoom: 'x' });
          check('mockup · un zoom inválido (w o h menor a 5, o no numérico) se descarta: el molde sigue sin acercamiento', !('zoom' in zInv) && !('zoom' in zNo) && zInv.marco === 'navegador' && !/class="camara/.test(AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'laptop', zoom: { x: 1, y: 1, w: 2, h: 2 } } })] } }, { referencias: refsM() })) && /marco laptop mockup/.test(AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM, { datos: { marco: 'laptop' } })] } }, { referencias: refsM() })));
          const vMs = AGB.validarBorrador(brQ(cinco([null, Object.assign(mock(), { ref: 'r-inexistente' })])), ideaP);
          check('mockup · con un ref inexistente (o ajeno) el molde vuelve a «texto» con aviso, sin datos', vMs.datos.placas[1].molde === 'texto' && !vMs.datos.placas[1].datos && !vMs.datos.placas[1].ref && vMs.ajustesAutomaticos.some((a) => /sin una imagen válida/.test(a)));
          const vReg = AGB.validarBorrador(brQ(cinco([null, mock()])), ideaQ(idM));
          check('mockup · la regla «la idea tiene imágenes y ninguna placa las usa» se da por cumplida con un mockup (no inserta captura)', !vReg.ajustesAutomaticos && vReg.datos.placas.length === 5);
          const hSinImg = AGB.renderPieza({ id: idM, datos: { placas: [Object.assign({}, pM)] } }, { referencias: [] });
          check('mockup · sin imagen disponible al pintar se ve como texto (nunca una pantalla vacía)', !/class="pantalla"/.test(hSinImg) && /La función/.test(hSinImg));
          check('mockup · el control de IA puede asignar un ref a un mockup sin cambiarle el molde', (() => { const r = AGB.aplicarCambiosControl({ placas: [{ n: 1, titulo: 'a', texto: 'x', molde: 'mockup', datos: { marco: 'navegador' } }] }, [{ placa: 1, ref: 'r-1' }], ['r-1']); return r.datos.placas[0].molde === 'mockup' && r.datos.placas[0].ref === 'r-1'; })());
          const hCap = AGB.renderPieza({ id: idM, datos: { placas: [{ n: 1, molde: 'captura', titulo: 'Panel', texto: 't', ref: rM.id }] } }, { referencias: refsM() });
          check('marco · la captura va en el MISMO marco que el mockup (una sola clase .marco: radio, borde y sombra iguales en toda la pieza)', /class="marco navegador/.test(hCap) && (AGB.cssPieza(1350, false).match(/\.marco\{[^}]*border-radius:2cqw[^}]*box-shadow/g) || []).length === 1 && !/\.marco\.mockup\{/.test(AGB.cssPieza(1350, false)));

          /* 7 · tarjetas y contraste */
          const tj = AGB.limpiarDatosMolde('tarjetas', { items: [{ icono: 'reloj', titulo: 'T'.repeat(50), texto: 'x'.repeat(200) }, { icono: 'inventado', titulo: 'B' }, { icono: 'jugador', texto: 'solo texto' }, { titulo: 'cuarta' }, {}] });
          check('tarjetas · hasta 3 ítems saneados (titulo ≤ 24, texto ≤ 50 cortados en palabra, icono de la lista o «pizarra»), sin vacíos; 0 ítems → null y la placa vuelve a texto', tj.items.length === 3 && tj.items[0].titulo.length === 24 && tj.items[0].texto.length === 50 && tj.items[0].icono === 'reloj' && tj.items[1].icono === 'pizarra' && AGB.limpiarDatosMolde('tarjetas', { items: [] }) === null && AGB.camposMolde({ molde: 'tarjetas', datos: { items: [{}] } }).molde === 'texto' && JSON.stringify(AGB.limpiarDatosMolde('tarjetas', tj)) === JSON.stringify(tj));
          const hTj = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'tarjetas', titulo: 'Para quién', texto: 'b', datos: { items: [{ icono: 'entrenador', titulo: 'Entrenador <i>', texto: 've el partido' }, { icono: 'analista', titulo: 'Analista', texto: 'cruza datos' }, { icono: 'grafico', titulo: 'Club', texto: 'decide' }] } }] } }, {});
          check('tarjetas · pinta una fila por ítem con su ícono SVG propio (sin recursos externos) y todo escapado', (hTj.match(/class="tj /g) || []).length === 3 && (hTj.match(/<span class="ic"><svg viewBox="0 0 24 24"/g) || []).length === 3 && /Entrenador &lt;i&gt;/.test(hTj) && !/<i>/.test(hTj) && !/<img|url\(/.test(hTj.replace('url("/agencia/isotipo.png")', '')));
          const ct = AGB.limpiarDatosMolde('contraste', { apagado: { titulo: 'Sin'.repeat(20), items: ['a', 'b', 'c', 'd', ''] }, encendido: { titulo: 'Con', items: ['x'.repeat(100)] } });
          check('contraste · apagado y encendido con titulo ≤ 24 e hasta 3 ítems de ≤ 36; vacío del todo → null y la placa vuelve a texto', ct.apagado.titulo.length === 24 && ct.apagado.items.length === 3 && ct.encendido.items[0].length === 36 && AGB.limpiarDatosMolde('contraste', { apagado: {}, encendido: { items: [] } }) === null && AGB.camposMolde({ molde: 'contraste', datos: {} }).molde === 'texto');
          const hCt = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'contraste', titulo: 'El problema', texto: 'b', datos: { apagado: { titulo: 'Sin <b>MotorStats</b>', items: ['a mano'] }, encendido: { titulo: 'Con MotorStats', items: ['en un click'] } } }] } }, {});
          check('contraste · pinta las dos caras (apagado y encendido, con su semáforo) y todo escapado', /class="cara off/.test(hCt) && /class="cara on/.test(hCt) && /Sin &lt;b&gt;MotorStats&lt;\/b&gt;/.test(hCt) && !/<b>MotorStats/.test(hCt) && /\.cara\.on\{border-top-color:var\(--sube\)\}/.test(AGB.cssPieza(1350, false)) && /border-top:1cqw solid var\(--baja\)/.test(AGB.cssPieza(1350, false)));
          check('moldes · los tres nuevos están en MOLDES, la dirección los acepta y el prompt del borrador los describe', ['mockup', 'tarjetas', 'contraste'].every((m) => AGB.MOLDES.includes(m)) && AGB.validarDireccion({ arco: [{ molde: 'mockup' }, { molde: 'tarjetas' }, { molde: 'contraste' }] }).arco.map((a) => a.molde).join() === 'mockup,tarjetas,contraste' && /mockup \{marco/.test(AGB.promptBorrador(AGB.banco(), ideaQ(idM))) && /tarjetas \{items/.test(AGB.promptBorrador(AGB.banco(), ideaQ(idM))) && /contraste \{apagado/.test(AGB.promptBorrador(AGB.banco(), ideaQ(idM))));

          /* semáforo y micro-etiqueta */
          const hSem = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'duelo', titulo: 'T', texto: 'b', datos: { a: { rol: 'A', valor: '48/142', detalle: ['eficiencia', 'otro'], tono: 'sube' }, b: { rol: 'B', valor: '31/90', tono: 'rojo' } } }, { n: 2, molde: 'barras', titulo: 'B', texto: 'b', datos: { metricas: [{ nombre: 'm', filas: [{ q: 'eFG%', valor: '52', pct: 50, tono: 'baja' }, { q: 'TS%', valor: '55', pct: 60, tono: 'vigilar' }, { q: 'PPP', valor: '1,1', pct: 70 }] }] } }] } }, {});
          check('semáforo · el tono sube/vigilar/baja pinta el número y la barra; sin tono (o inválido) queda neutro', /class="gr t-sube"/.test(hSem) && /class="gr"/.test(hSem) && !/t-rojo/.test(hSem) && /class="barra f0 t-baja/.test(hSem) && /class="barra f1 t-vigilar/.test(hSem) && /class="barra f2 a-barra/.test(hSem) && /\.t-sube\{color:var\(--sube\)\}/.test(AGB.cssPieza(1350, false)));
          check('micro-etiqueta · el número grande lleva su etiqueta pegada debajo (el primer detalle del duelo, la fila de las barras) y sin etiqueta no se inventa', /<b class="gr t-sube"[^>]*>48\/142<\/b><span class="etq">eficiencia<\/span>/.test(hSem) && !/<b class="gr"[^>]*>31\/90<\/b><span class="etq"/.test(hSem) && /<b[^>]*>52<\/b><span class="q">eFG%<\/span>/.test(hSem));

          /* 8 · el hilo conductor */
          const hH = AGB.renderPieza({ id: 'x', datos: { placas: [1, 2, 3].map((n) => ({ n, titulo: 'P' + n, texto: 't' })) } }, {});
          const hilos = hH.match(/<svg class="hilo"[^>]*><g transform="translate\((-?\d+) 0\)"><path class="h-arco" d="([^"]+)"/g) || [];
          const tr = hilos.map((x) => Number(/translate\((-?\d+)/.exec(x)[1])), ds = hilos.map((x) => /class="h-arco" d="([^"]+)"/.exec(x)[1]);
          check('hilo conductor · cada placa n trae el SVG con translate de -(n-1)×1080 y la MISMA curva (d), detrás del texto y sin capturar clics', hilos.length === 3 && tr.join() === '0,-1080,-2160' && new Set(ds).size === 1 && /^M0 \d+(c160 -420 920 -420 1080 0){3}$/.test(ds[0]) && /\.hilo\{opacity:\.13\}/.test(AGB.cssPieza(1350, false)) && /\.textura,\.hilo\{[^}]*pointer-events:none/.test(AGB.cssPieza(1350, false)) && hH.indexOf('class="hilo"') < hH.indexOf('class="in"'));
          check('hilo conductor · la textura de cancha va al 4 % detrás de cada placa', (hH.match(/<svg class="textura"/g) || []).length === 3 && /\.textura\{opacity:\.04\}/.test(AGB.cssPieza(1350, false)) && /<svg class="hilo" viewBox="0 0 1080 1920"/.test(AGB.renderPieza({ id: 'x', datos: { formato: 'historias', placas: [{ n: 1, titulo: 'a', texto: 'b' }] } }, {})));

          /* 9 · el brief de la idea */
          const idBr = nuevaQ({ brief: { mensaje: 'M'.repeat(300), publico: 'Entrenadores de LNB', tipo: 'Plataforma', cta: 'Probá la demo', capturas: { 'panel.png': 'Mirá el filtro de fase', '': 'vacía', 'x.png': '' } } });
          const brG = ideaQ(idBr).datos.brief;
          check('brief · proponer lo guarda saneado (mensaje ≤ 200, tipo en minúscula válido, capturas sin vacías)', brG.mensaje.length === 200 && brG.publico === 'Entrenadores de LNB' && brG.tipo === 'plataforma' && brG.cta === 'Probá la demo' && JSON.stringify(brG.capturas) === '{"panel.png":"Mirá el filtro de fase"}');
          check('brief · tipo inválido o brief vacío no se guardan; una idea sin brief funciona igual', !('brief' in ideaQ(nuevaQ({ brief: { tipo: 'otra' } })).datos) && !('brief' in ideaQ(nuevaQ({ brief: 'x' })).datos) && !('brief' in ideaQ(nuevaQ()).datos) && AGB.limpiarBrief({ tipo: 'otra', mensaje: 'm' }).tipo === '');
          const pBr = AGB.promptBorrador(AGB.banco(), ideaQ(idBr));
          check('brief · el prompt del borrador EMPIEZA por «LO QUE PIDE LA DIRECCIÓN, MANDA» con el mensaje literal, el público, el cierre y la estructura del tipo', pBr.startsWith('LO QUE PIDE LA DIRECCIÓN, MANDA:') && pBr.includes('M'.repeat(200)) && /Entrenadores de LNB/.test(pBr) && /Probá la demo/.test(pBr) && /ESTRUCTURA SUGERIDA \(plataforma\): gancho → problema \(molde «contraste»\) → vista general \(molde «mockup»\) → una placa por sección de la plataforma/.test(pBr) && /lectura «Qué ves · Para qué te sirve»/.test(pBr) && /para quién \(molde «tarjetas», OBLIGATORIA y SIEMPRE la ANTEÚLTIMA placa[^)]*\) → cierre con «Todo esto, de tu equipo y tu liga»/.test(pBr) && !/con las marcas adentro/.test(pBr));
          check('brief · las estructuras de táctica y formativa, y el prompt de historias también arranca por el brief', /ESTRUCTURA SUGERIDA \(táctica\): gancho-marcador → duelo o barras → línea → perfil o cancha → captura → pregunta/.test(AGB.promptBorrador(AGB.banco(), ideaQ(nuevaQ({ brief: { mensaje: 'x', tipo: 'tactica' } })))) && /sin nombres de jugadores/.test(AGB.promptBorrador(AGB.banco(), ideaQ(nuevaQ({ brief: { mensaje: 'x', tipo: 'formativa' } })))) && AGB.promptBorrador(AGB.banco(), ideaQ(nuevaQ({ formato: 'historias', brief: { mensaje: 'Para historias' } }))).startsWith('LO QUE PIDE LA DIRECCIÓN, MANDA:'));
          check('brief · sin brief el prompt no trae el bloque, y trae el autochequeo, las reglas de la placa y el JSON con «autochequeo» y «entendi»', !/LO QUE PIDE LA DIRECCIÓN/.test(AGB.promptBorrador(AGB.banco(), ideaQ(nuevaQ()))) && /AUTOCHEQUEO/.test(pBr) && /hasta 40 palabras por placa/.test(pBr) && /"autochequeo":\{"datos":"ok\|duda","privacidad":"ok\|duda"/.test(pBr) && /"entendi":""/.test(pBr) && /Y `entendi`/.test(pBr));
          const rBr = AGB.subirReferencia({ destino: idBr, nombre: 'panel.png', buffer: PNGq }).referencia;
          const pBr2 = AGB.promptBorrador(AGB.banco(), ideaQ(idBr));
          check('brief · «qué mirar» de cada captura va con el nombre del archivo y el id de su referencia, y exige un mockup con el zoom sobre eso', new RegExp('Captura «panel\\.png» \\(referencia ' + rBr.id + '\\) · qué mirar: Mirá el filtro de fase').test(pBr2) && /TIENE que usar esa referencia en un molde «mockup»/.test(pBr2));
          const idCta = nuevaQ({ brief: { cta: 'Probá la demo' } });
          const vCta = AGB.validarBorrador(brQ(cinco()), ideaQ(idCta)), vCta2 = AGB.validarBorrador(brQ(cinco([null, null, null, null, { texto: 'Escribinos: probá la demo hoy' }])), ideaQ(idCta));
          check('brief · si trae un llamado a la acción, la última placa lo lleva ENTERO en su campo `cta` (no toca la bajada); si ya lo dice, no se toca', vCta.datos.placas[4].cta === 'Probá la demo' && vCta.datos.placas[4].texto === 'Bajada corta 5' && vCta.ajustesAutomaticos.some((a) => /línea propia al pie de la última placa/.test(a)) && !vCta2.datos.placas[4].cta && vCta2.datos.placas[4].texto === 'Escribinos: probá la demo hoy' && !vCta2.ajustesAutomaticos && !vCta.datos.placas.slice(0, 4).some((p) => 'cta' in p));
          llamadas.length = 0;
          AGB.accion({ id: idBr, accion: 'editar', cambios: { brief: { mensaje: 'Nuevo mensaje', tipo: 'tactica', publico: '', cta: '', capturas: {} } } });
          check('brief · editar cambios.brief lo reemplaza (gratis, sin corredor) y un brief vacío lo borra', ideaQ(idBr).datos.brief.mensaje === 'Nuevo mensaje' && ideaQ(idBr).datos.brief.tipo === 'tactica' && llamadas.length === 0 && (AGB.accion({ id: idBr, accion: 'editar', cambios: { brief: {} } }), !('brief' in ideaQ(idBr).datos)));
          const idRe = nuevaQ({ consigna: 'Hay 52,3 de eFG', brief: { mensaje: 'x' } });
          stubQ(brQ(cinco([{ titulo: 'Con 52,3' }])));
          AGB.armarBorrador({ idea: idRe }); await espera(); await espera();
          {
            /* Líder · editar el brief mueve el cierre de la última placa, sin duplicarlo si la placa ya lo dice */
            const idC = nuevaQ({ brief: { mensaje: 'm', cta: 'Probá la demo' } });
            editarBanco(idC, (i) => { i.datos.placas = [1, 2, 3, 4, 5].map((n) => ({ n, titulo: 'Placa ' + n, texto: n === 5 ? 'Escribinos y probá la demo hoy' : 'Texto', molde: 'texto' })); });
            AGB.accion({ id: idC, accion: 'editar', cambios: { brief: { mensaje: 'm', publico: 'entrenadores', cta: 'Probá la demo' } } });
            const sinDup = !('cta' in ideaQ(idC).datos.placas[4]);
            AGB.accion({ id: idC, accion: 'editar', cambios: { brief: { mensaje: 'm', cta: 'Pedí tu acceso' } } });
            const nuevoCta = ideaQ(idC).datos.placas[4].cta === 'Pedí tu acceso';
            AGB.accion({ id: idC, accion: 'editar', cambios: { brief: { mensaje: 'm', cta: '' } } });
            check('brief · editar el cierre lo actualiza o lo borra en la última placa; cambiar solo el público no lo duplica si la placa ya lo dice', sinDup && nuevoCta && !('cta' in ideaQ(idC).datos.placas[4]));
          }
          check('brief · editar el brief re-corre el control LOCAL (gratis): con un brief formativa el motivo pasa a ser la advertencia de menores y no gasta una corrida', (() => { const n0 = llamadas.length; editarBanco(idRe, (i) => { i.datos.placas[1].titulo = 'Sub-13 en acción'; }); AGB.accion({ id: idRe, accion: 'editar', cambios: { dolor: 'x' } }); const frena = ideaQ(idRe).control.estado === 'frena' && /placa 2/.test(ideaQ(idRe).control.motivo); AGB.accion({ id: idRe, accion: 'editar', cambios: { brief: { mensaje: 'x', tipo: 'formativa' } } }); return frena && ideaQ(idRe).control.estado === 'frena' && /pieza «formativa»/.test(ideaQ(idRe).control.motivo) && ideaQ(idRe).control.revisable === true && ideaQ(idRe).control.local === true && llamadas.length === n0; })());
          const ideaIA = nuevaQ(); conBorrador(ideaIA); editarBanco(ideaIA, (i) => { i.control = { estado: 'ok', motivo: 'IA', cuando: new Date().toISOString(), cambiosAplicados: 0 }; });
          AGB.accion({ id: ideaIA, accion: 'editar', cambios: { dolor: 'otro' } });
          check('control · un control de IA no lo pisa el local al editar (solo se re-corre el que es local)', ideaQ(ideaIA).control.motivo === 'IA' && !ideaQ(ideaIA).control.local);

          /* 10 · «El director entendió» */
          const vEn = AGB.validarBorrador(brQ(cinco(), { direccion: { sentido: 's', entendi: 'E'.repeat(300), arco: [] } }), ideaP);
          check('director · direccion.entendi se guarda con tope de 200 y viaja en validarDireccion; sin él, la dirección sigue igual', vEn.datos.direccion.entendi.length === 200 && AGB.validarDireccion({ entendi: 'Quiere una pieza de plataforma' }).entendi === 'Quiere una pieza de plataforma' && AGB.validarDireccion({ sentido: 's' }).entendi === undefined);
          const idEn = nuevaQ(); editarBanco(idEn, (i) => { i.datos.direccion = { sentido: 'S', serie: '', tono: '', pie: '', arco: [] }; });
          AGB.accion({ id: idEn, accion: 'editar', cambios: { direccion: { entendi: 'Entendí otra cosa' } } });
          check('director · la dirección puede corregir «entendi» a mano (gratis) y queda en lo aprendido', ideaQ(idEn).datos.direccion.entendi === 'Entendí otra cosa' && AGB.leerAprendizaje().correcciones.some((c) => c.campo === 'direccion.entendi'));
          /* ===== Vuelta 2 de la revisión (2026-12-12): números que no son datos, «Lo revisé», sello pegado, letra de los SVG, aire y brief ===== */
          const estRl = (t) => rl([placaN(t)]).estado;
          check('controlLocal · fechas (27/03, 27/03/2026), temporadas (2026-27, 2026/27), años, relojes (0:05, 12:30) y n/N (3/5) no necesitan fuente; un número real a su lado sí', ['El 27/03 jugó', 'Al 27/03/2026 cerró', 'Temporada 2026-27', 'Temporada 2026/27', 'Desde 2019', 'Faltan 0:05 y 12:30', 'Placa 3/5'].every((t) => estRl(t) === 'ok') && estRl('Con 48/142') === 'frena' && estRl('A los 12:30 con 61') === 'frena' && /61/.test(rl([placaN('A los 12:30 con 61')]).motivos.join()) && !/12:30/.test(rl([placaN('A los 12:30 con 61')]).motivos.join()));
          check('controlLocal · los números de 10 para abajo en la PROSA de un molde (tarjetas, contraste, perfil, pasos de la cancha) no necesitan fuente; un VALOR (el número grande) sí', rl([placaN('T', '', { molde: 'tarjetas', datos: { items: [{ icono: 'reloj', titulo: 'Paso 3', texto: 'En 5 minutos' }] } })]).estado === 'ok' &&
            rl([placaN('x', '', { molde: 'contraste', datos: { apagado: { titulo: 'A', items: ['Con 4 planillas'] }, encendido: { titulo: 'B', items: ['En 1 click'] } } })]).estado === 'ok' && rl([placaN('x', '', { molde: 'perfil', datos: { a: { rol: 'A', chips: ['Top 5'] }, b: { rol: 'B' } } })]).estado === 'ok' &&
            rl([placaN('x', '', { molde: 'cancha', datos: { jugadores: [], pasos: [{ texto: 'Corte del 4 al 5', flechas: [] }] } })]).estado === 'ok' && rl([placaN('x', '', { molde: 'gancho-marcador', datos: { marcadores: [{ valor: '7', etiqueta: 'x' }] } })]).estado === 'frena' && rl([placaN('x', '', { molde: 'duelo', datos: { a: { rol: 'A', valor: '8' }, b: { rol: 'B' } } })]).estado === 'frena');
          const pBrN = AGB.promptBorrador(AGB.banco(), ideaQ(nuevaQ()));
          check('prompts · el autochequeo y los moldes piden que TODO número usado en las placas esté también en `dato` con su fuente, y que el sello vaya pegado al número', /TODO número que uses en una placa \(también los que sacaste de los datos\) tiene que estar además escrito en el campo `dato`/.test(pBrN) && /tiene que repetirse en el campo `dato` de la idea con su fuente/.test(pBrN) && /PEGADO al número/.test(pBrN) && /vale solo pegado al número, en la misma frase/.test(pBrN));

          /* «Lo revisé»: la salida GRATIS de los frenos de número sin fuente y duda de privacidad */
          const idR = nuevaQ({ consigna: 'El eFG% de la liga es 52,3% en 31 partidos' });
          stubQ(brQ(cinco([{ titulo: 'Tiran con 61,9%' }]))); llamadas.length = 0; AGB.armarBorrador({ idea: idR }); await espera(); await espera();
          check('revisado · el frena por número sin fuente queda marcado `revisable` (la UI ofrece «Lo revisé»)', ideaQ(idR).control.estado === 'frena' && ideaQ(idR).control.revisable === true && !('revisadoPor' in ideaQ(idR)));
          AGB.accion({ id: idR, accion: 'revisado' });
          const cR1 = ideaQ(idR).control, revR = ideaQ(idR).revisadoPor;
          check('revisado · es local y gratis (el corredor no corre otra vez): guarda revisadoPor {cuando, huella}, deja el control local en ok con el número como AVISO y se puede aprobar', llamadas.length === 1 && !!revR && !!revR.cuando && /^[0-9a-f]{40}$/.test(revR.huella) && cR1.estado === 'ok' && cR1.local === true && !cR1.revisable && cR1.avisos.some((a) => /^Revisado por la dirección: Número sin fuente en la placa 1: 61,9/.test(a)) && /revisado por la dirección/.test(cR1.motivo) && !!ideaQ(idR).lista);
          AGB.accion({ id: idR, accion: 'placa', n: 2, titulo: 'Con 77,7%' });
          check('revisado · cualquier cambio de placas INVALIDA la confirmación: el número nuevo vuelve a frenar (y se puede volver a revisar)', ideaQ(idR).control.estado === 'frena' && /77,7/.test(ideaQ(idR).control.motivo) && ideaQ(idR).control.revisable === true && /el control frenó/.test(lanza(() => AGB.accion({ id: idR, accion: 'aprobar' })) || '') && (AGB.accion({ id: idR, accion: 'revisado' }), ideaQ(idR).control.estado === 'ok') && lanza(() => { AGB.accion({ id: idR, accion: 'aprobar' }); }) === null && llamadas.length === 1);
          check('revisado · una pieza aprobada no se confirma (error) y sin placas tampoco', /No se confirma una pieza aprobada/.test(lanza(() => AGB.accion({ id: idR, accion: 'revisado' })) || '') && /Falta el borrador/.test(lanza(() => AGB.accion({ id: nuevaQ(), accion: 'revisado' })) || ''));
          const idT = nuevaQ({ consigna: 'El eFG% es 52,3' });
          stubQ(brQ(cinco([{ titulo: 'La vergüenza de Atenas A' }, { titulo: 'Con 61,9' }]))); AGB.armarBorrador({ idea: idT }); await espera(); await espera();
          AGB.accion({ id: idT, accion: 'revisado' });
          check('revisado · levanta TAMBIÉN el tono negativo y los menores (todo es revisable); un cambio del brief (su tipo) o de las placas vuelve a frenar', ideaQ(idT).control.estado === 'ok' && ideaQ(idT).control.avisos.some((a) => /^Revisado por la dirección: Tono negativo/.test(a)) && ideaQ(idT).control.avisos.some((a) => /^Revisado por la dirección: Número sin fuente/.test(a)) && (() => { const idea = ideaCL([placaN('Sub-13 en cancha', 'con 61,9')]); idea.revisadoPor = { huella: AGB.huellaRevision(idea) }; const a = AGB.controlLocal(idea); idea.datos.brief = { tipo: 'formativa' }; const b = AGB.controlLocal(idea); return a.estado === 'ok' && b.estado === 'frena' && b.revisable === true; })() && (AGB.accion({ id: idT, accion: 'placa', n: 3, titulo: 'Un desastre otra vez' }), ideaQ(idT).control.estado === 'frena' && ideaQ(idT).control.revisable === true) && /cualquier cambio de placas o del brief vuelve a pedir la confirmación/.test(ideaQ(idT).historial.map((h) => h.que).join('|')));
          const idDu = nuevaQ({ consigna: 'El eFG% es 52,3' });
          stubQ(brQ(cinco([{ titulo: 'Con 52,3' }]), { autochequeo: { datos: 'ok', privacidad: 'duda', notas: ['nombra un club'] } })); AGB.armarBorrador({ idea: idDu }); await espera(); await espera();
          check('revisado · la duda de privacidad del autochequeo frena (revisable) y «Lo revisé» la pasa a aviso; si el borrador cambia, la confirmación se borra', ideaQ(idDu).control.estado === 'frena' && ideaQ(idDu).control.revisable === true && (AGB.accion({ id: idDu, accion: 'revisado' }), ideaQ(idDu).control.estado === 'ok' && ideaQ(idDu).control.avisos.some((a) => /Revisado por la dirección: El borrador marcó una duda de privacidad/.test(a))) && (stubQ(brQ(cinco([{ titulo: 'Con 52,3' }]))), AGB.armarBorrador({ idea: idDu }), true));
          await espera(); await espera();
          check('revisado · un borrador nuevo borra la confirmación anterior (era de otras placas)', !('revisadoPor' in ideaQ(idDu)));
          const idLb = nuevaQ(); let cbPend = null; AGB.corredor.fn = (prompt, op, cb) => { cbPend = cb; };
          AGB.armarBorrador({ idea: idLb });
          check('revisado · con una tarea pesada corriendo en la idea se rechaza (exigirLibre), como cualquier edición', /tarea corriendo/.test(lanza(() => AGB.accion({ id: idLb, accion: 'revisado' })) || ''));
          cbPend(new Error('cortado en el test')); await espera(); await espera(); stubQ(brQ(cinco()));

          /* el sello vale PEGADO al número, no en cualquier parte de la placa */
          check('sello · «73% (demo)» y «Ejemplo: 61,9%» pasan; un «demo» en OTRA frase de la placa o a más de 3 palabras del número no exime nada', estRl('73% (demo)') === 'ok' && estRl('Ejemplo: 61,9%') === 'ok' && estRl('Con 73% uno dos demo') === 'ok' && rl([placaN('Con 73% de aciertos', 'Probá la demo')]).estado === 'frena' && estRl('Con 73% uno dos tres demo') === 'frena' && rl([placaN('73% (demo)', 'y también 88%')]).estado === 'frena');
          const idCtaS = nuevaQ({ brief: { cta: 'Probá la demo' } });
          const vCtaS = AGB.validarBorrador(brQ(cinco([null, null, null, null, { titulo: '73% de aciertos' }])), ideaQ(idCtaS));
          check('sello · el llamado a la acción forzado del brief («Probá la demo») NO exime los números de la última placa', vCtaS.datos.placas[4].cta === 'Probá la demo' && (() => { const r = AGB.controlLocal({ id: 'x', datos: { formato: 'carrusel', consigna: 'c', brief: { cta: 'Probá la demo' }, placas: vCtaS.datos.placas } }); return r.estado === 'frena' && /73/.test(r.motivos.join()); })());
          check('claveNumero · «1,250» es 1,25 (la coma es decimal, también con tres decimales) y «1.250» es mil doscientos cincuenta: no se confunden', rl([placaN('Con 1,25 de PPP')], { consigna: 'PPP 1,250' }).estado === 'ok' && rl([placaN('Con 1,250')], { consigna: 'son 1.250' }).estado === 'frena' && rl([placaN('Con 1.250')], { consigna: 'son 1.250' }).estado === 'ok' && rl([placaN('Con 1.250')], { consigna: 'son 1,250' }).estado === 'frena');
          check('controlLocal · menores y formativas: «Clínica para menores», «Entrenar a los menores», «minibásquet», cadetes y mini frenan (revisable); «menores pérdidas», un ritmo menor o inferiores a la media pasan; Sub-21 y U23 no son menores', ['Clínica para menores', 'Entrenar a los menores', 'minibásquet', 'Minibasquet en el club', 'Los cadetes', 'Un cadete', 'Torneo mini', 'Las categorías menores', 'El técnico de menores', 'Las inferiores del club', 'Divisiones inferiores', 'Menores de edad', 'Infantiles', 'Formativas', 'sub 13', 'U-15'].every((t) => { const r = rl([placaN(t)]); return r.estado === 'frena' && r.revisable === true && /^Menores\/formativas: confirmá que no hay nombres, caras ni datos de jugadores menores \(placa 1\)\.$/.test(r.motivos[0]); }) && ['El equipo con menores pérdidas', 'Menores turnovers', 'Un ritmo menor', 'Valores inferiores a la media', 'Menores porcentajes', 'Con menores errores', 'La U21 gana', 'Sub-23'].every((t) => estRl(t) === 'ok'));
          check('controlLocal · ya no queda ningún freno duro: todo lo que frena es revisable (tono, menores, número, privacidad) y sin placas no hay nada que revisar', [rl([placaN('Una vergüenza')]), rl([placaN('Sub-13')]), rl([placaN('Con 99,9')]), rl([placaN('Algo')], { autochequeo: { privacidad: 'duda' } })].every((r) => r.estado === 'frena' && r.revisable === true) && rl([]).revisable === false && !('duro' in rl([placaN('Una vergüenza')])));

          /* el llamado a la acción del brief en la bajada, el recorte que no vacía nada y el tope de caracteres al partir */
          const idCta2 = nuevaQ({ brief: { cta: 'Probá la demo hoy mismo' } });
          const largaCta = Array.from({ length: 28 }, () => 'abcdefg').join(' ');
          const vCta3 = AGB.validarBorrador(brQ(cinco([null, null, null, null, { texto: largaCta }])), ideaQ(idCta2));
          check('brief · un cierre largo NO reemplaza ni recorta nada de sí mismo: va entero en `cta` y es la BAJADA la que se recorta en palabra (con aviso del motivo real)', vCta3.datos.placas[4].cta === 'Probá la demo hoy mismo' && /abcdefg/.test(vCta3.datos.placas[4].texto) && /…$/.test(vCta3.datos.placas[4].texto) && vCta3.ajustesAutomaticos.some((a) => /pasaba de \d+ (palabras|caracteres)/.test(a) && /el cierre del brief quedó entero/.test(a)));
          /* M1 · el cierre del brief (120) en una última placa con «tarjetas»: sale ENTERO, la bajada se recorta primero y hay aire medido en Chrome */
          const ctaLargo = 'Probá la demo gratis en motorstats.ar y mirá cómo tu equipo lee el partido antes de salir a la cancha hoy'.padEnd(120, ' ya').slice(0, 120);
          const itT = (ti, x) => ({ icono: 'reloj', titulo: ti, texto: x });
          const placasT = cinco().slice(0, 3).concat([{ n: 4, rol: 'cierre', titulo: 'Tres cosas para llevarte', texto: 'Una bajada que explica por qué estas tres tarjetas importan para el partido del fin de semana', molde: 'tarjetas', datos: { items: [itT('Entrenador', 'Ve el rival antes de entrar a la cancha'), itT('Analista', 'Ahorra horas de video por semana'), itT('Club', 'Decide con datos y no con intuición')] } }]);
          const idCtaT = nuevaQ({ brief: { cta: ctaLargo } });
          const vCtaT = AGB.validarBorrador(brQ(placasT), ideaQ(idCtaT)), ultT = vCtaT.datos.placas[3];
          check('brief · un cierre de 120 caracteres en una última placa «tarjetas» sale ENTERO (campo `cta`), sin tocar sus palabras: se recorta primero la bajada, en palabra, y se avisa con el motivo real', ctaLargo.length === 120 && ultT.cta === ctaLargo && ultT.texto.length < 95 && ultT.datos.items.every((x) => x.titulo && x.texto) && vCtaT.ajustesAutomaticos.some((a) => /pasaba de \d+ palabras/.test(a) && /el cierre del brief quedó entero/.test(a)));
          const htmlT = AGB.renderPieza({ id: 'x', datos: { placas: vCtaT.datos.placas } }, {});
          check('brief · el cierre se pinta en su propia línea destacada (oro, dentro del margen, encima del pie), escapado y completo; solo en la última placa', (htmlT.match(/<div class="cta" data-capa="cierre">/g) || []).length === 1 && htmlT.includes(ctaLargo) && htmlT.indexOf('class="cta"') > htmlT.indexOf('class="cuerpo"') && htmlT.indexOf('class="cta"') < htmlT.lastIndexOf('class="pie"') && /\.cta\{[^}]*color:var\(--oro\)/.test(AGB.cssPieza(1350, false)) && /class="cta"[^>]*>a &lt;b&gt;/.test(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, titulo: 'A', texto: 'a', cta: 'a <b>' }] } }, {})));
          {
            const cp = require('child_process'), osT = require('os'), pT = require('path');
            /* Abrir Chrome en cada corrida de la suite la vuelve lenta y frágil (dio un rojo al azar bajo carga): solo con MEDIR_CHROME=1. Sin eso se mide el CSS. */
            const chromeT = !process.env.MEDIR_CHROME ? null : [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((x) => x && fs.existsSync(x));
            if (!chromeT) check('aire · el cierre del brief con «tarjetas» (sin MEDIR_CHROME=1 o sin Chrome: se mide el CSS, no el render): ≥ 3cqw entre el último bloque y el cierre', AGB.cssPieza(1350, false).match(/\.in\{[^}]*gap:([\d.]+)cqw/)[1] * 1 + parseFloat(/\.cuerpo\{[^}]*padding:[\d.]+cqw 0 ([\d.]+)cqw/.exec(AGB.cssPieza(1350, false))[1]) >= 3);
            else {
              const med = '<script>window.onload=function(){var p=document.querySelector(".placa:last-child"),c=p.getBoundingClientRect().width/100,ct=p.querySelector(".cta"),ft=p.querySelector("footer"),hs=[].slice.call(p.querySelectorAll(".cuerpo > *")),u=hs.pop().getBoundingClientRect(),r=ct.getBoundingClientRect(),i=p.querySelector(".in");document.body.setAttribute("data-m",JSON.stringify({aire:(r.top-u.bottom)/c,pie:(ft.getBoundingClientRect().top-r.bottom)/c,izq:(r.left-p.getBoundingClientRect().left)/c,der:(p.getBoundingClientRect().right-r.right)/c,desborda:i.scrollHeight>i.clientHeight+1,cortado:ct.scrollHeight>ct.clientHeight+1}))}</script>';
              const arch = pT.join(DATOS_TMP, 'aire-cta.html'); /* Animaciones apagadas: medir a mitad de una entrada animada da posiciones corridas (el rojo al azar venía de ahí). */ fs.writeFileSync(arch, htmlT.replace('</head>', '<style>*{animation:none!important;transition:none!important}</style></head>').replace('</body>', med + '</body>'));
              const sal = cp.spawnSync(chromeT, ['--headless=new', '--disable-gpu', '--no-sandbox', '--window-size=1080,1500', '--virtual-time-budget=3000', '--dump-dom', 'file:///' + arch.replace(/\\/g, '/')], { encoding: 'utf8', timeout: 60000 });
              const mm = /data-m="([^"]*)"/.exec(String(sal.stdout || '')), me = mm ? JSON.parse(mm[1].replace(/&quot;/g, '"')) : null;
              if (!(me && me.aire >= 3 && me.pie >= 2 && me.izq >= 8 && me.der >= 8 && !me.desborda && !me.cortado)) console.log('    medida:', JSON.stringify(me));
              check('aire · medido en Chrome headless: con el cierre de 120 y «tarjetas» hay ≥ 3cqw entre el último bloque y el cierre, el cierre no desborda ni se corta y queda dentro del margen (≥ 8cqw a cada lado)', !!me && me.aire >= 3 && me.pie >= 2 && me.izq >= 8 && me.der >= 8 && !me.desborda && !me.cortado);
            }
          }
          /* M2 · el aviso dice el motivo REAL */
          const vMot = AGB.validarBorrador(brQ(cinco([null, null, { titulo: 'Titular', texto: 'x'.repeat(430), molde: 'texto' }]).map((p, k) => (k === 2 ? Object.assign(p, { texto: Array.from({ length: 16 }, () => 'palabraxxxxxxxxxxxxxxx').join(' ') }) : p))), ideaP);
          const avMot = (vMot.ajustesAutomaticos || []).join('|');
          check('presupuesto · el aviso dice el motivo real: «pasaba de 240 caracteres» cuando son las letras y «pasaba de 40 palabras» cuando son las palabras', /pasaba de 240 caracteres/.test(avMot) && !/pasaba de 40 palabras/.test(avMot) && (() => { const av = AGB.aplicarPresupuesto([{ n: 1, titulo: 'T', texto: Array.from({ length: 45 }, () => 'a').join(' '), molde: 'texto' }, { n: 2, titulo: 'U', texto: 'b' }, { n: 3, titulo: 'V', texto: 'c' }], false, null).join('|'); return /pasaba de 40 palabras/.test(av); })());
          /* M4 (corregido por el líder) · la liga de las barras no se lee en la placa: no se chequea */
          const placaLiga = (liga) => placaN('T', '', { molde: 'barras', datos: { ejes: [], metricas: [{ nombre: 'eFG%', filas: [{ q: 'A', valor: '52,3%', pct: 52 }], liga }] } });
          check('controlLocal · la «liga» (0-100) de las barras solo ubica la marca (no se lee en la placa): no se chequea como número, ni con un 87 que no está en la fuente', rl([placaLiga(87)], { consigna: 'El eFG% es 52,3%' }).estado === 'ok');
          const rp = (p) => AGB.recortarPlaca(Object.assign({ n: 1, titulo: 'T', texto: Array.from({ length: 40 }, () => 'palabra').join(' ') }, p)).placa;
          const rLin = rp({ molde: 'linea', datos: { ejes: ['F1', 'F2', 'F3'], series: [{ q: 'Ataque', puntos: [1, 2, 3] }], apoyo: ['uno dos tres cuatro cinco seis siete ocho nueve diez', 'once doce trece catorce quince'] } });
          const rDue = rp({ molde: 'duelo', datos: { a: { rol: 'Atenas A', valor: '48/142', detalle: ['eficiencia ofensiva', 'otro detalle largo largo largo', 'y un tercero largo largo'] }, b: { rol: 'Platense B', valor: '31/90', detalle: ['eficiencia', 'otro detalle largo largo largo'] }, liga: { etiqueta: 'Liga', valor: '1,5' }, filtro: ['Fase regular uno', 'Local uno dos tres'] } });
          const rTar = rp({ molde: 'tarjetas', datos: { items: [{ icono: 'reloj', titulo: 'Entrenador', texto: 'uno dos tres cuatro cinco seis siete ocho' }, { icono: 'analista', titulo: 'Analista', texto: 'uno dos tres cuatro cinco seis siete ocho' }, { icono: 'grafico', titulo: 'Club', texto: 'uno dos tres cuatro cinco seis siete ocho' }] } });
          const rPer = rp({ molde: 'perfil', datos: { a: { rol: 'Atenas A', chips: ['uno dos', 'tres cuatro'], lectura: 'lectura larga larga larga larga larga larga larga' }, b: { rol: 'Platense B', chips: ['x y'], lectura: 'lectura larga larga larga larga larga larga larga' }, sello: 'lectura, no dato medido' } });
          const rCon = rp({ molde: 'contraste', datos: { apagado: { titulo: 'Sin la herramienta', items: ['item uno largo largo largo', 'item dos largo largo largo'] }, encendido: { titulo: 'Con la herramienta', items: ['item uno largo largo largo', 'item dos largo largo largo'] } } });
          check('recortarPlaca · nunca vacía los ejes, la etiqueta del número (rol y primer detalle), el título de una tarjeta o cara ni el sello: recorta otros textos y deja al menos una palabra', JSON.stringify(rLin.datos.ejes) === '["F1","F2","F3"]' && rLin.datos.series[0].q === 'Ataque' && rLin.datos.apoyo.every((x) => x) && rDue.datos.a.detalle[0] === 'eficiencia ofensiva' && rDue.datos.b.detalle[0] === 'eficiencia' && rDue.datos.a.rol === 'Atenas A' && rDue.datos.liga.etiqueta === 'Liga' && rDue.datos.a.valor === '48/142' &&
            rTar.datos.items.map((x) => x.titulo).join() === 'Entrenador,Analista,Club' && rTar.datos.items.every((x) => x.texto && /\S/.test(x.texto)) && rPer.datos.sello === 'lectura, no dato medido' && rPer.datos.a.rol === 'Atenas A' && rCon.datos.apagado.titulo === 'Sin la herramienta' && rCon.datos.encendido.titulo === 'Con la herramienta' && rCon.datos.apagado.items.every((x) => x));
          const vPart = AGB.validarBorrador(brQ(cinco([null, null, { texto: Array.from({ length: 70 }, (_, k) => 'palabragrande' + k).join(' ') }])), ideaP);
          check('presupuesto · al PARTIR una placa de texto cada mitad entra en el tope de caracteres (240) además del de palabras, y ninguna palabra se pierde antes de llegar al máximo de placas', vPart.datos.placas.length > 5 && vPart.datos.placas.every((p) => String(p.titulo || '').length + String(p.texto || '').length <= 240 && totalQ(p) <= 40) && vPart.datos.placas.slice(2).map((p) => p.texto).join(' ').includes('palabragrande0') && vPart.datos.placas.slice(2, 5).every((p) => p.texto && !/…$/.test(p.texto)));

          /* el editor y el tope REAL de la bajada */
          const idTp = nuevaQ(); editarBanco(idTp, (i) => { i.datos.placas = [{ n: 1, rol: 'gancho', titulo: 'T', texto: 'x', molde: 'duelo', datos: { a: { rol: 'A', valor: '1' }, b: { rol: 'B' } } }, { n: 2, rol: 'evidencia', titulo: 'U', texto: 'y', molde: 'texto' }, { n: 3, rol: 'cierre', titulo: 'V', texto: 'z' }]; });
          const tpE = AGB.estado().topes;
          check('editor · estado() expone los topes que usa el render (bajada 400 en texto y 160 en un molde, placa 240 y 150) y son los de topesPlaca', tpE.bajadaTexto === 400 && tpE.bajadaMolde === 160 && tpE.caracteres === 240 && tpE.caracteresMolde === 150 && tpE.tituloMolde === 70 && tpE.tituloTexto === 100);
          check('editor · la acción «placa» sigue aplicando los topes duros de siempre (120 y 400) y el editor de la UI limita al real: el servidor no rechaza lo ya guardado', lanza(() => AGB.accion({ id: idTp, accion: 'placa', n: 2, texto: 'x'.repeat(300) })) === null && ideaQ(idTp).datos.placas[1].texto.length === 300 && lanza(() => AGB.accion({ id: idTp, accion: 'placa', n: 1, texto: 'x'.repeat(150) })) === null);
          check('controlLocal · AVISA por caracteres (no solo por palabras): una placa de más de 240 caracteres dice que se recorta al pintar', rl([placaN('Titular', 'x'.repeat(300))]).avisos.some((a) => /307 caracteres \(el tope es 240\): al pintar se recorta/.test(a)) && !rl(cinco()).avisos.length);

          /* L1: el brief nuevo sobre una idea con borrador */
          const idBn = nuevaQ(); stubQ(brQ(cinco())); AGB.armarBorrador({ idea: idBn }); await espera(); await espera();
          check('brief · agregar un brief a una idea que YA tiene borrador marca `briefNuevo` (la UI sugiere «Rehacer borrador»); repetirlo igual no lo vuelve a marcar', !('briefNuevo' in ideaQ(idBn)) && (AGB.accion({ id: idBn, accion: 'editar', cambios: { brief: { mensaje: 'Pieza de plataforma', tipo: 'plataforma' } } }), !!ideaQ(idBn).briefNuevo) && (editarBanco(idBn, (i) => { delete i.briefNuevo; }), AGB.accion({ id: idBn, accion: 'editar', cambios: { brief: { mensaje: 'Pieza de plataforma', tipo: 'plataforma' } } }), !ideaQ(idBn).briefNuevo));
          AGB.accion({ id: idBn, accion: 'editar', cambios: { brief: { mensaje: 'Otro mensaje', tipo: 'plataforma' } } });
          stubQ(brQ(cinco())); AGB.armarBorrador({ idea: idBn }); await espera(); await espera();
          check('brief · «Rehacer borrador» toma el brief nuevo: `briefNuevo` se limpia, y el prompt lo trae primero', !('briefNuevo' in ideaQ(idBn)) && llamadas[llamadas.length - 1].prompt.startsWith('LO QUE PIDE LA DIRECCIÓN, MANDA:') && /Otro mensaje/.test(llamadas[llamadas.length - 1].prompt) && !('briefNuevo' in ideaQ(idBn)) && !('briefNuevo' in ideaQ(nuevaQ())) && (AGB.accion({ id: nuevaQ(), accion: 'editar', cambios: { brief: { mensaje: 'x' } } }), true));
          { const idSb = nuevaQ(); AGB.accion({ id: idSb, accion: 'editar', cambios: { brief: { mensaje: 'x' } } }); check('brief · sin borrador, guardar el brief no marca `briefNuevo` (no hay nada que rehacer)', !('briefNuevo' in ideaQ(idSb))); }

          /* los SVG: la letra efectiva (viewBox contra el ancho útil y el max-height) mide ≥ 2,8cqw */
          const cssV = AGB.cssPieza(1350, false), ANCHO_UTIL = 100 - 2 * 8.33;
          const hLin = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, molde: 'linea', titulo: 'T', texto: 'b', datos: { ejes: ['a', 'b'], series: [{ q: 'q', puntos: [1, 2] }] } }, { n: 2, molde: 'cancha', titulo: 'C', texto: 'b', datos: { jugadores: [{ id: '1', x: 50, y: 50 }], pasos: [{ texto: 'p', flechas: [{ de: [10, 10], a: [40, 40], tipo: 'corte' }] }] } }] } }, {});
          const vbL = /<svg class="gl" viewBox="0 0 (\d+) (\d+)"/.exec(hLin), vbC = /<svg class="cancha-svg" viewBox="(-?\d+) (-?\d+) (\d+) (\d+)"/.exec(hLin);
          const maxH = (sel) => parseFloat(new RegExp('\\.' + sel + '\\{[^}]*max-height:([\\d.]+)cqw').exec(cssV)[1]);
          const pxDe = (re) => parseFloat(re.exec(cssV)[1]);
          const escL = Math.min(ANCHO_UTIL / Number(vbL[1]), maxH('gl') / Number(vbL[2])), escC = Math.min(0.6 * ANCHO_UTIL / Number(vbC[3]), maxH('cancha-svg') / Number(vbC[4]));
          const tamL = [pxDe(/\.gl \.vl\{[^}]*font-size:(\d+)px/), pxDe(/\.gl \.ej\{[^}]*font-size:(\d+)px/)], tamC = [pxDe(/\.jug text\{[^}]*font-size:(\d+)px/), pxDe(/\.fl \.np\{[^}]*font-size:(\d+)px/)];
          check('SVG · el texto del gráfico de línea mide ≥ 2,8cqw con la escala REAL (el viewBox llena el ancho útil y el max-height ya no lo achica)', !!vbL && tamL.every((f) => f * escL >= 2.8) && escL === ANCHO_UTIL / Number(vbL[1]));
          check('SVG · el texto de la cancha (ids de los jugadores y números de paso) mide ≥ 2,8cqw con la escala real (60 % del ancho o el max-height, lo que achique más)', !!vbC && tamC.every((f) => f * escC >= 2.8));

          /* L2: aire entre el último bloque y el pie, y la firma dentro del pie */
          const gapIn = pxDe(/\.in\{[^}]*gap:([\d.]+)cqw/), padAbajo = pxDe(/\.cuerpo\{[^}]*padding:[\d.]+cqw 0 ([\d.]+)cqw/);
          const hFirma = AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, titulo: 'A', texto: 'a' }, { n: 2, titulo: 'B', texto: 'b' }] } }, {});
          check('aire · entre el último bloque del cuerpo y el pie hay ≥ 3cqw (el gap del lienzo más el padding inferior del cuerpo), en carrusel y en historias', gapIn + padAbajo >= 3 && /\.cuerpo\{[^}]*flex:1;min-height:0/.test(cssV) && gapIn + parseFloat(/\.cuerpo\{[^}]*padding:[\d.]+cqw 0 ([\d.]+)cqw/.exec(AGB.cssPieza(1920, true))[1]) >= 3);
          const tres = (formato) => AGB.renderPieza({ id: 'x', datos: { formato, direccion: { pie: 'Muestra: 31 partidos' }, placas: [1, 2, 3].map((n) => ({ n, titulo: 'T' + n, texto: 'b' })) } }, {});
          const marcoOk = (h) => { const ss = h.split('<section').slice(1); return ss.length === 3 && ss.every((s, k) => ['nw', 'ne', 'sw', 'se'].every((e) => s.split('<i class="esq ' + e + '"></i>').length === 2) && (s.match(/class="esq /g) || []).length === 4 &&
            s.split('<span class="logo-ms"><b>MOTOR</b>STATS<sup>AR</sup></span>').length === 2 && s.split('<span class="firma">Link en Bio | @motorstats.ar</span>').length === 2 && (s.match(/@motorstats\.ar/g) || []).length === 1 &&
            s.split('<i class="iso-ms" aria-hidden="true"></i>').length === 2 && s.indexOf('<span class="cont" data-capa="contador">' + (k + 1) + ' / 3</span>') !== -1 && /<div class="pie" data-capa="pie">Muestra: 31 partidos<\/div><\/footer><\/div><i class="esq nw">/.test(s)); };
          check('marco · en CADA placa (carrusel e historias): cuatro escuadras, la marca MOTORSTATS AR, el isotipo, «Link en Bio | @motorstats.ar» y el contador con la muestra', marcoOk(tres('carrusel')) && marcoOk(tres('historias')));
          const cssHi = AGB.cssPieza(1920, true);
          check('marco · medidas: escuadras a 30 px (2,78cqw) con trazo de 3 px, marca en x 45 / y 40, isotipo de 95 px al centro, firma hasta x 1020; el contenido termina arriba del isotipo', /\.esq\.ne\{top:2\.78cqw;right:2\.78cqw;border-top-width:\.?0?\.28cqw/.test(cssV) && /\.esq\.sw\{bottom:2\.78cqw;left:2\.78cqw;/.test(cssV) && /\.logo-ms\{[^}]*left:4\.17cqw;top:3\.7cqw/.test(cssV) &&
            /\.iso-ms\{[^}]*left:50%;bottom:1\.16cqw;width:8\.8cqw/.test(cssV) && /url\("\/agencia\/isotipo\.png"\)/.test(cssV) && /\.firma\{[^}]*right:5\.56cqw;bottom:3\.7cqw/.test(cssV) && /\.in\{[^}]*padding:8\.33cqw 8\.33cqw 10\.76cqw/.test(cssV));
          check('marco · historias: la marca, el isotipo y la firma quedan fuera de las zonas de la app (250 arriba / 300 abajo) y el contenido entre ellos', /\.logo-ms\{[^}]*top:23\.15cqw/.test(cssHi) && /\.iso-ms\{[^}]*bottom:27\.78cqw/.test(cssHi) && /\.firma\{[^}]*bottom:30\.32cqw/.test(cssHi) && /\.in\{[^}]*padding:26\.65cqw 8\.33cqw 37\.38cqw/.test(cssHi));
          instalar();
        }

        /* ===== Flujo rápido en 4 pasos (2026-12-09) · plantilla fija, control único, aprobar sin producir y corregir placas ===== */
        titulo('Agencia · flujo rápido: plantilla, control único y aprobar');
        {
          instalar();
          const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
          const PDFB = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(32, 32)]);
          const nueva = (formato) => AGB.proponer({ consigna: 'FLUJO_RAPIDO ' + Math.random(), formato: formato || 'carrusel' }).idNueva;
          const conBorr = (formato) => { const id = nueva(formato); conBorrador(id); return id; };
          const ideaN = (id) => AGB.banco().ideas.find((x) => x.id === id);
          const stub = (resp, info) => { AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb(null, typeof resp === 'string' ? resp : JSON.stringify(resp), info)); }; };
          const enEstado = (id) => { const e = AGB.estado(); return [].concat(e.ideasHoy, e.enCurso, e.aprobadas, e.anteriores, e.banco).find((x) => x.id === id); };
          const nCorridas = (tipo) => llamadas.filter((x) => x.op.tipo === tipo).length;

          /* 1 · renderPieza: pura, sin IA */
          const idR1 = conBorr('carrusel');
          editarBanco(idR1, (i) => { i.datos.titulo = 'Pieza <b>X</b>'; i.datos.placas = [{ n: 1, rol: 'gancho', titulo: 'Título <script>alert(1)</script>', texto: 'Bajada "comillas" & \'simples\'' }, { n: 2, rol: 'dolor', titulo: 'Dos', texto: 'dos' }, { n: 3, rol: 'cierre', titulo: 'Tres', texto: 'tres' }, { n: 4, rol: 'cierre', titulo: 'Cuatro', texto: 'cuatro' }]; });
          const rImg = AGB.subirReferencia({ destino: idR1, nombre: 'captura.png', buffer: PNG }).referencia;
          const rPdf = AGB.subirReferencia({ destino: idR1, nombre: 'doc.pdf', buffer: PDFB }).referencia;
          const idR2 = conBorr('carrusel');
          const rAjena = AGB.subirReferencia({ destino: idR2, nombre: 'otra.png', buffer: PNG }).referencia;
          const refsDe = (id) => AGB.estadoReferencias().referencias.filter((r) => (r.ideas || []).includes(id));
          let htmlR = AGB.renderPieza(ideaN(idR1), { referencias: refsDe(idR1) });
          check('renderPieza: un carrusel arma una <section> por placa con aspecto 1080/1350 y n/total', (htmlR.match(/<section class="placa"/g) || []).length === 4 && (htmlR.match(/aspect-ratio:1080\/1350/g) || []).length === 4 && /1 \/ 4/.test(htmlR) && /4 \/ 4/.test(htmlR));
          check('renderPieza: es un documento autónomo con el sello, el pie y la paleta fija, sin <script> ni recursos externos', /^<!doctype html>/i.test(htmlR) && /MotorStats AR/.test(htmlR) && /motorstats\.ar/.test(htmlR) && /#0A1930/.test(htmlR) && /#7BB5DA/.test(htmlR) && !/#f97316|#0b1220|#1e293b/i.test(htmlR) && !/<script/i.test(htmlR) && !/https?:\/\//.test(htmlR) && !/<link/i.test(htmlR) && /Bahnschrift/.test(htmlR));
          check('renderPieza: todo lo que viene de la idea sale escapado (script, comillas, &, apóstrofo, título del documento)', !/<script>alert/.test(htmlR) && /Título &lt;script&gt;alert\(1\)&lt;\/script&gt;/.test(htmlR) && /&quot;comillas&quot; &amp; &#39;simples&#39;/.test(htmlR) && /<title>Pieza &lt;b&gt;X&lt;\/b&gt; · MotorStats AR<\/title>/.test(htmlR));
          check('renderPieza: se ve una debajo de otra y escala (ancho de diseño 1080 con container units, ancho 100%) sin desbordar', /max-width:1080px/.test(htmlR) && /container-type:inline-size/.test(htmlR) && /cqw/.test(htmlR) && /width:100%/.test(htmlR) && /overflow-wrap:anywhere/.test(htmlR) && /<meta name="viewport"/.test(htmlR));
          check('renderPieza: sin referencias en las placas no hay <img>', !/<img/.test(htmlR));
          const idHis = AGB.proponer({ consigna: 'HIST', formato: 'historias', tipoHistoria: 'venta' }).idNueva;
          editarBanco(idHis, (i) => { i.datos.placas = [{ n: 1, rol: 'gancho', titulo: 'Uno', texto: 'u' }, { n: 2, rol: 'llamado', titulo: 'Dos', texto: 'd' }]; });
          const htmlH = AGB.renderPieza(ideaN(idHis), {});
          check('renderPieza: historias mide 1080/1920 por sección', (htmlH.match(/aspect-ratio:1080\/1920/g) || []).length === 2 && !/aspect-ratio:1080\/1350/.test(htmlH));
          check('renderPieza: una idea sin placas (o con placas vacías) devuelve null', AGB.renderPieza(ideaN(nueva('reel')), {}) === null && AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1 }, null] } }, {}) === null && AGB.renderPieza(null, {}) === null);
          const conRefs = (refId, lista, idea) => AGB.renderPieza({ id: idR1, datos: { formato: 'carrusel', placas: [{ n: 1, titulo: 'A', texto: 'a', ref: refId }] } }, { referencias: lista || refsDe(idR1) });
          const srcImg = '/agencia/referencias/' + idR1 + '/' + rImg.archivo;
          check('renderPieza: pinta <img> cuando el ref es una IMAGEN de esa idea, con la ruta servible ya existente', conRefs(rImg.id).includes('<img class="ref" src="' + srcImg + '"'));
          check('renderPieza: NO pinta <img> con el ref de un PDF, el de otra idea, un id inexistente ni uno inventado', ![rPdf.id, rAjena.id, 'r-nunca', '../x'].some((id) => /<img/.test(conRefs(id, refsDe(idR1).concat(refsDe(idR2))))));
          check('renderPieza: un archivo con traversal o una carpeta inválida en la referencia no arma ninguna ruta', !/<img/.test(conRefs('r-mal', [{ id: 'r-mal', tipo: 'archivo', ideas: [idR1], carpeta: '../..', archivo: 'x.png' }])) && !/<img/.test(conRefs('r-mal', [{ id: 'r-mal', tipo: 'archivo', ideas: [idR1], carpeta: idR1, archivo: '../x.png' }])) && !/<img/.test(conRefs('r-mal', [{ id: 'r-mal', tipo: 'link', ideas: [idR1], carpeta: idR1, archivo: 'x.png' }])));

          /* 2 · la ruta GET /agencia/plantilla/:id */
          const regN = { get: {}, post: {} };
          AGB.montar({ get: (r, ...h) => { regN.get[r] = h; }, post: (r, ...h) => { regN.post[r] = h; } }, (f) => f);
          const resN = () => { const r = { codigo: 200, cuerpo: null, cab: {} }; r.status = (c) => { r.codigo = c; return r; }; r.end = (m) => { r.cuerpo = m; return r; }; r.setHeader = (k, v) => { r.cab[k] = v; }; return r; };
          const pideN = (id) => { const r = resN(); regN.get['/agencia/plantilla/:id'][0]({ params: { id } }, r); return r; };
          const rp = pideN(idR1);
          check('montar: registra GET /agencia/plantilla/:id y POST /api/agencia/control', !!regN.get['/agencia/plantilla/:id'] && !!regN.post['/api/agencia/control']);
          check('plantilla: responde el HTML de la pieza al vuelo con nosniff, charset utf-8 y una CSP que no permite scripts', rp.codigo === 200 && /^text\/html; charset=utf-8$/.test(rp.cab['Content-Type']) && rp.cab['X-Content-Type-Options'] === 'nosniff' && rp.cab['Content-Security-Policy'] === "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" && !/script-src/.test(rp.cab['Content-Security-Policy']) && /<section class="placa"/.test(rp.cuerpo) && rp.cuerpo === AGB.renderPieza(ideaN(idR1), { referencias: refsDe(idR1) }));
          check('plantilla: un id inválido (traversal, vacío, otra forma) es 400 y no toca el banco', ['../banco', '', 'x', '2026-12-01-p1/..', '2026-12-01-P1', '..%2f..'].every((id) => pideN(id).codigo === 400));
          const r404 = pideN('2099-01-01-p9'), rSinPl = pideN(nueva('reel'));
          check('plantilla: una idea inexistente o sin placas es 404 con un mensaje claro (texto plano)', r404.codigo === 404 && /No existe esa idea/.test(r404.cuerpo) && rSinPl.codigo === 404 && /todavía no tiene placas/.test(rSinPl.cuerpo) && /text\/plain/.test(rSinPl.cab['Content-Type']));
          check('plantilla: no escribe archivos (se genera al vuelo) y refleja una corrección al recargar', !fsx.existsSync(pth.join(dirA, 'agencia', 'piezas', idR1)) && (() => { AGB.accion({ id: idR1, accion: 'placa', n: 2, titulo: 'OTRO TITULAR', texto: 'otra bajada' }); return /OTRO TITULAR/.test(pideN(idR1).cuerpo) && /otra bajada/.test(pideN(idR1).cuerpo); })());

          /* 3 · validarBorrador: el ref de la placa */
          const brr = (ref, formato) => AGB.validarBorrador({ titulo: 'T', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { descripcion: 'd' }, placas: [1, 2, 3].map((n) => ({ n, rol: 'gancho', titulo: 'P' + n, texto: 'X' + n, ref: n === 1 ? ref : undefined })) }, ideaN(idR1));
          check('validarBorrador: conserva el ref que es el id de una referencia de ESA idea (y solo en esa placa)', brr(rImg.id).datos.placas[0].ref === rImg.id && !('ref' in brr(rImg.id).datos.placas[1]));
          check('validarBorrador: descarta en silencio el ref de otra idea, uno inventado o uno sin texto', !('ref' in brr(rAjena.id).datos.placas[0]) && !('ref' in brr('r-inventado').datos.placas[0]) && !('ref' in brr(undefined).datos.placas[0]) && brr(rAjena.id).datos.placas.length === 3);
          const vHis = AGB.validarBorrador({ tipoHistoria: 'venta', palabraClave: 'GUIA', placas: [{ rol: 'gancho', formatoVisual: 'captura', texto: 'uno', ref: rImg.id }, { rol: 'llamado', formatoVisual: 'texto', texto: 'dos', ref: rAjena.id }] }, Object.assign({}, ideaN(idR1), { datos: Object.assign({}, ideaN(idR1).datos, { formato: 'historias' }) }));
          check('validarBorrador: lo mismo en historias (válido se conserva, ajeno se descarta)', vHis.datos.placas[0].ref === rImg.id && !('ref' in vHis.datos.placas[1]));

          /* 4 · controlar */
          instalar();
          const idC0 = nueva('carrusel');
          const n0 = llamadas.length;
          check('controlar: sin borrador es un error claro y NO llama al corredor', /Falta el borrador/.test(lanza(() => AGB.controlar({ id: idC0 }))) && llamadas.length === n0);
          check('controlar: una idea inexistente es un error', /No existe esa idea/.test(lanza(() => AGB.controlar({ id: '2099-01-01-p9' }))));
          const idC = conBorr('carrusel');
          const antes = JSON.stringify(ideaN(idC).datos);
          const respOk = { estado: 'ok', motivo: 'Todo bien\nlinea 2\nlinea 3\nlinea 4 que sobra', cambios: [{ placa: 1, titulo: 'TITULAR NUEVO', texto: 'bajada nueva' }, { placa: 99, titulo: 'placa que no existe' }, { campo: 'gancho', valor: 'GANCHO CORREGIDO' }, { campo: 'ejercicio', valor: 'no permitido' }, { campo: 'huellaControl', valor: 'x' }, { placa: 2, titulo: 'b' }, null, 'basura'] };
          stub(respOk, { herramientas: [], turnos: 1, costoUSD: 0.07 });
          const rc = AGB.controlar({ id: idC });
          const trabajoC = rc.trabajo;
          check('controlar: lanza UNA corrida de tipo «control» con sonnet y esfuerzo medio (sin stream ni agentes) y devuelve el trabajo', rc.ok === true && nCorridas('control') === 1 && llamadas[llamadas.length - 1].op.modelo === 'sonnet' && llamadas[llamadas.length - 1].op.esfuerzo === 'medium' && !llamadas[llamadas.length - 1].op.stream && AGB.MODELOS.control === 'sonnet' && AGB.ESFUERZO.control === 'medium');
          check('controlar: mientras corre, otra llamada y las demás tareas pesadas de la idea se rechazan', /Ya se está controlando/.test(lanza(() => AGB.controlar({ id: idC }))) && /Ya hay una tarea corriendo/.test(lanza(() => AGB.armarBorrador({ idea: idC }))));
          await espera();
          const iC = ideaN(idC);
          check('controlar: el SERVIDOR aplica los cambios: placa 1 corregida, gancho corregido, y se cuentan solo los aplicados (2)', iC.datos.placas[0].titulo === 'TITULAR NUEVO' && iC.datos.placas[0].texto === 'bajada nueva' && iC.datos.gancho === 'GANCHO CORREGIDO' && iC.control.cambiosAplicados === 2);
          check('controlar: ignora placas inexistentes, campos no permitidos y entradas basura (el ejercicio y el resto no se tocan)', iC.datos.placas.length === 3 && iC.datos.placas[1].titulo === 'b' && iC.datos.ejercicio.descripcion === 'desc' && !('huellaControl' in iC.datos) && JSON.stringify(Object.keys(iC.datos).sort()) === JSON.stringify(Object.keys(JSON.parse(antes)).sort()));
          check('controlar: guarda control {estado, motivo recortado a 3 líneas, cuando, cambiosAplicados, costoUSD si el corredor lo informó}', iC.control.estado === 'ok' && iC.control.motivo === 'Todo bien\nlinea 2\nlinea 3' && iC.control.motivo.length <= 400 && !!Date.parse(iC.control.cuando) && iC.control.costoUSD === 0.07);
          check('controlar: estado ok graba lista y minutosHastaLista desde la creación de la idea', !!Date.parse(iC.lista) && Number.isInteger(iC.minutosHastaLista) && iC.minutosHastaLista >= 0 && iC.minutosHastaLista < 5);
          check('controlar: la huella del control se toma DESPUÉS de aplicar los cambios, y el estado dice «controlSinCambios»', iC.huellaControl === AGB.huella(AGB.banco(), iC) && enEstado(idC).controlSinCambios === true);
          check('controlar: el trabajo cierra sin error y el historial lo anota', AGB.estado().trabajos.find((t) => t.id === trabajoC).estado === 'listo' && iC.historial.some((h) => /Control: lista para aprobar/.test(h.que)));
          const nAntes = llamadas.length;
          check('controlar: un segundo control sin cambios es un error y NO llama al corredor', /Sin cambios desde el último control: no se gasta otra corrida\./.test(lanza(() => AGB.controlar({ id: idC }))) && llamadas.length === nAntes);
          const listaAntes = iC.lista;
          stub(Object.assign({}, respOk, { cambios: [] }));
          AGB.controlar({ id: idC, forzar: true }); await espera();
          check('controlar: con «forzar» sí corre, y la lista original no se pisa', llamadas.length === nAntes + 1 && ideaN(idC).lista === listaAntes);
          AGB.accion({ id: idC, accion: 'editar', cambios: { dolor: 'DOLOR EDITADO a mano' } });
          check('controlar: tras editar la idea el control ya no está «sin cambios» y vuelve a correr', enEstado(idC).controlSinCambios === false && lanza(() => { AGB.controlar({ id: idC }); }) === null);
          await espera();
          /* frena */
          const idF = conBorr('carrusel');
          stub({ estado: 'frena', motivo: 'Número inventado en la placa 2', cambios: [{ campo: 'dato', valor: 'DATO TOCADO' }] });
          AGB.controlar({ id: idF }); await espera();
          const iF = ideaN(idF);
          check('controlar: «frena» guarda el control frenado y NO graba lista ni minutosHastaLista', iF.control.estado === 'frena' && /inventado/.test(iF.control.motivo) && !iF.lista && !('minutosHastaLista' in iF));
          check('controlar: aun frenando, lo que corrigió en `cambios` se aplica (el servidor lo decide)', iF.datos.dato === 'DATO TOCADO' && iF.control.cambiosAplicados === 1);
          /* inválido y error */
          const idI = conBorr('carrusel');
          stub('esto no es json');
          const rI = AGB.controlar({ id: idI }); await espera();
          check('controlar: una respuesta que no es JSON cierra con error y NO toca control, lista ni huella (solo el historial)', AGB.estado().trabajos.find((t) => t.id === rI.trabajo).estado === 'error' && !('control' in ideaN(idI)) && !('lista' in ideaN(idI)) && !('huellaControl' in ideaN(idI)) && ideaN(idI).historial.some((h) => /El control no salió/.test(h.que)));
          stub({ estado: 'quizas', motivo: 'x' });
          AGB.controlar({ id: idI }); await espera();
          check('controlar: un estado que no es ok ni frena también es inválido', !('control' in ideaN(idI)));
          AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => cb('claude se cayó', '')); };
          const rE = AGB.controlar({ id: idI }); await espera();
          check('controlar: si el corredor falla, el trabajo queda en error con el motivo y la idea intacta', AGB.estado().trabajos.find((t) => t.id === rE.trabajo).error === 'claude se cayó' && !('control' in ideaN(idI)));
          /* la idea cambia mientras corre */
          const idV = conBorr('carrusel');
          AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => { editarBanco(idV, (i) => { i.datos.dolor = 'CAMBIÓ MIENTRAS CORRÍA'; }); cb(null, JSON.stringify({ estado: 'ok', motivo: 'ok', cambios: [] })); }); };
          AGB.controlar({ id: idV }); await espera();
          check('controlar: si la idea cambió durante la corrida NO graba huellaControl y avisa en el historial (un nuevo control no queda bloqueado)', !('huellaControl' in ideaN(idV)) && !('control' in ideaN(idV)) && !('lista' in ideaN(idV)) && ideaN(idV).historial.some((h) => /el control no vale, volvé a controlar/.test(h.que)) && lanza(() => { AGB.controlar({ id: idV }); }) === null);
          await espera();
          check('controlar: no se controla una idea aprobada o descartada', (() => { const a = conBorr('carrusel'), d = conBorr('carrusel'); editarBanco(a, (i) => { i.estado = 'aprobada'; }); editarBanco(d, (i) => { i.estado = 'descartada'; }); return /aprobada/.test(lanza(() => AGB.controlar({ id: a }))) && /descartada/.test(lanza(() => AGB.controlar({ id: d }))); })());
          /* el prompt */
          const pCtl = AGB.promptControl(AGB.banco(), ideaN(idC), idC);
          check('promptControl: una sola revisión (sin agentes), lista de chequeo corta, regla de «no frenar si se arregla con texto» y JSON de salida', /NO llames a otros agentes/.test(pCtl) && /DATOS/.test(pCtl) && /PRIVACIDAD/.test(pCtl) && /CMO/.test(pCtl) && /titular de 6 palabras o menos/.test(pCtl) && /NO FRENES: corregilo vos en `cambios`/.test(pCtl) && /"estado":"ok\|frena"/.test(pCtl) && /"cambios":\[\{"placa":1/.test(pCtl) && /CRITERIO VIGENTE/.test(pCtl) && pCtl.includes('/agencia/plantilla/' + idC));

          /* 5 · aprobar: ya no dispara producir y exige haber controlado */
          const idA1 = conBorr('carrusel'), idA2 = conBorr('carrusel'), idA3 = conBorr('carrusel'), idA4 = conBorr('carrusel'), idA5 = conBorr('carrusel');
          const nA = llamadas.length;
          check('aprobar: sin control ni puertas es un error claro y la idea sigue sin aprobar', /Controlá la pieza antes de aprobar/.test(lanza(() => AGB.accion({ id: idA1, accion: 'aprobar' }))) && ideaN(idA1).estado !== 'aprobada');
          editarBanco(idA2, (i) => { i.control = { estado: 'ok', motivo: '', cuando: new Date().toISOString(), cambiosAplicados: 0 }; });
          AGB.accion({ id: idA2, accion: 'aprobar' }); await espera();
          check('aprobar: con el control en «ok» queda aprobada y NO llama al corredor (producir ya no se dispara)', ideaN(idA2).estado === 'aprobada' && !!ideaN(idA2).aprobada && llamadas.length === nA && !/Se pone a producir/.test(JSON.stringify(ideaN(idA2).historial)) && !AGB.estado().trabajos.some((t) => t.idea === idA2 && t.tipo === 'produccion'));
          check('aprobar: con el control frenado es un error', (() => { editarBanco(idA3, (i) => { i.control = { estado: 'frena', motivo: 'x', cuando: new Date().toISOString() }; }); return /el control frenó/.test(lanza(() => AGB.accion({ id: idA3, accion: 'aprobar' }))); })());
          editarBanco(idA4, (i) => { i.puertas = { P1: { estado: 'ok' }, P3: { estado: 'ok' }, P4: { estado: 'ok' }, P5: { estado: 'supuestos' } }; });
          /* las puertas valen sobre la versión que revisaron: con huella vieja (o sin huella) no aprueban */
          check('aprobar: P3 y P5 pasadas pero sobre OTRA versión (huellaPuertas vieja o ausente) es un error', /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idA4, accion: 'aprobar' }))) && (() => { editarBanco(idA4, (i) => { i.huellaPuertas = 'huella-vieja'; }); return /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idA4, accion: 'aprobar' }))); })() && ideaN(idA4).estado !== 'aprobada');
          editarBanco(idA4, (i) => { i.huellaPuertas = AGB.huella(AGB.banco(), ideaN(idA4)); });
          AGB.accion({ id: idA4, accion: 'aprobar' });
          check('aprobar: sin control pero con P3 y P5 pasadas (ok o supuestos) y ninguna frenando, se aprueba', ideaN(idA4).estado === 'aprobada');
          editarBanco(idA5, (i) => { i.puertas = { P3: { estado: 'ok' }, P4: { estado: 'frena' }, P5: { estado: 'ok' } }; });
          check('aprobar: con una puerta frenando (o P3/P5 sin dictamen) sigue siendo un error', /Controlá la pieza|una puerta frenó/.test(lanza(() => AGB.accion({ id: idA5, accion: 'aprobar' }))) && (() => { editarBanco(idA5, (i) => { i.puertas = { P3: { estado: 'ok' } }; }); return /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idA5, accion: 'aprobar' }))); })());
          check('producir: sigue siendo el botón opcional de una idea aprobada (y solo de esa)', /Solo se produce una idea que aprobaste/.test(lanza(() => AGB.producir({ id: idA1 }))) && lanza(() => { AGB.producir({ id: idA2 }); }) === null);
          await espera();

          /* 6 · accion('placa') */
          const idP = conBorr('carrusel');
          const hPlaca = AGB.huella(AGB.banco(), ideaN(idP));
          AGB.accion({ id: idP, accion: 'placa', n: 2, titulo: '  Nuevo titular  ', texto: 'Nueva bajada' });
          check('placa: cambia titular y bajada de la placa n (recortados) y deja constancia en el historial', ideaN(idP).datos.placas[1].titulo === 'Nuevo titular' && ideaN(idP).datos.placas[1].texto === 'Nueva bajada' && ideaN(idP).datos.placas[0].titulo === 'a' && ideaN(idP).historial.some((h) => h.que === 'La dirección corrigió la placa 2.'));
          check('placa: aplica los topes de validarBorrador (120 y 400) y es gratis (no llama al corredor)', (() => { const n1 = llamadas.length; AGB.accion({ id: idP, accion: 'placa', n: 1, titulo: 'T'.repeat(300), texto: 'X'.repeat(900) }); return ideaN(idP).datos.placas[0].titulo.length === 120 && ideaN(idP).datos.placas[0].texto.length === 400 && llamadas.length === n1; })());
          check('placa: solo la bajada o solo el titular también valen, y la bajada no puede quedar vacía', (() => { AGB.accion({ id: idP, accion: 'placa', n: 3, titulo: 'Solo titular' }); return ideaN(idP).datos.placas[2].titulo === 'Solo titular' && ideaN(idP).datos.placas[2].texto === 'z'; })() && /vacía/.test(lanza(() => AGB.accion({ id: idP, accion: 'placa', n: 3, texto: '   ' }))) && /titular o la bajada/.test(lanza(() => AGB.accion({ id: idP, accion: 'placa', n: 3 }))));
          check('placa: una placa inexistente es un error y no cambia nada', /No existe la placa 9/.test(lanza(() => AGB.accion({ id: idP, accion: 'placa', n: 9, titulo: 'x', texto: 'y' }))) && /No existe la placa/.test(lanza(() => AGB.accion({ id: idP, accion: 'placa', n: 'abc', titulo: 'x' }))) && ideaN(idP).datos.placas.length === 3);
          check('placa: en una idea aprobada o descartada es un error', /aprobada/.test(lanza(() => AGB.accion({ id: idA2, accion: 'placa', n: 1, titulo: 'x', texto: 'y' }))));
          check('placa: la edición cambia la huella pero NO invalida un control «ok»', ideaN(idP).datos.placas[1].titulo !== 'a' && AGB.huella(AGB.banco(), ideaN(idP)) !== hPlaca && (() => { const idQ = conBorr('carrusel'); editarBanco(idQ, (i) => { i.control = { estado: 'ok', motivo: '', cuando: new Date().toISOString() }; i.huellaControl = 'huella-vieja'; }); AGB.accion({ id: idQ, accion: 'placa', n: 1, titulo: 'Corregido' }); const e = enEstado(idQ); return ideaN(idQ).control.estado === 'ok' && e.controlSinCambios === false && lanza(() => { AGB.accion({ id: idQ, accion: 'aprobar' }); }) === null; })());

          /* 7 · los prompts: el criterio vigente de nombres y escudos */
          const bP = AGB.banco(), iPr = ideaN(idP), iHis = ideaN(idHis);
          const todos = { borrador: AGB.promptBorrador(bP, iPr), historias: AGB.promptBorrador(bP, iHis), producir: AGB.promptProducir(bP, iPr), puertas: AGB.promptPuertas(bP, iPr, idP, { desde: 'P1', obligatorios: [], aCorrer: AGB.ORDEN_PUERTAS, yaAprobadas: [], previas: {}, ficha: 'f.md' }), control: AGB.promptControl(bP, iPr, idP) };
          const sinPermiso = (p) => p.split(/\r?\n/).map((l) => l.replace('No pidas tapar escudos ni anonimizar nombres por defecto: están permitidos por el criterio vigente.', '')).join('\n');
          check('prompts: ninguno dice «nunca nombres equipos…» ni pide anonimizar a los jugadores', Object.values(todos).every((p) => !/nunca nombres (de )?equipos/i.test(p) && !/jugadores anónimos|y ANÓNIMOS|ANÓNIMOS \(/.test(p)));
          check('prompts: ninguno pide tapar, difuminar u ocultar escudos (la única mención es «No pidas tapar escudos…»)', Object.values(todos).every((p) => !/(tap[aáe]\w*|difumin\w*|ocult\w*|blur\w*|pixel\w*)[^.\n]{0,60}escud|escud\w*[^.\n]{0,60}(tap[aáe]\w*|difumin\w*|ocult\w*|blur\w*)/i.test(sinPermiso(p))));
          check('prompts: borrador, historias, producir, puertas y control llevan la regla: nombres, jugadores y escudos reales permitidos con tono descriptivo; los datos de la demo se rotulan', Object.values(todos).every((p) => /NOMBRES Y ESCUDOS \(criterio vigente\)/.test(p) && /escudos reales están permitidos en todas las ligas/.test(p) && /tono descriptivo, analítico e interpretativo/.test(p) && /EQUIPO N/.test(p) && /scouting privado y las formativas/.test(p)));
          check('prompts: puertas y control dicen «No pidas tapar escudos ni anonimizar nombres por defecto»; borrador y producir no lo necesitan', [todos.puertas, todos.control].every((p) => /No pidas tapar escudos ni anonimizar nombres por defecto: están permitidos por el criterio vigente\./.test(p)));
          check('prompts: el borrador (con y sin historias) pide el TEXTO FINAL: titular de 6 palabras, bajada corta, ref y máximo 5 supuestos', [todos.borrador, todos.historias].every((p) => /TEXTO FINAL DE LAS PLACAS/.test(p) && /6 palabras como máximo/.test(p) && /"ref":"id de la referencia que la respalda/.test(p) && /como mucho 5/.test(p)));

          check('privacidad · la regla de nombres y el autochequeo del borrador (con y sin historias) dicen que los escudos de la demo no son duda', [todos.borrador, todos.historias].every((p) => /Las capturas de la DEMO pública muestran a propósito escudos reales/.test(p) && /no son una duda de privacidad/.test(p) && /las capturas de la demo NO son duda \(criterio vigente, MEMORIA_CONTENIDO §15\.3\)/.test(p) && /Marcá «duda» SOLO por menores o formativas/.test(p) && !/OTRAS ligas/.test(p) && /escudos reales de clubes de cualquier liga, clientes incluidos/.test(p) && /El nombre o el escudo de un club cliente no son una duda/.test(p) && /escudos reales \(también de clubes clientes\)/.test(p)));

          /* 7 bis · vuelta 2: invalidar el control, cambio en vuelo, «elegida», KPI P11, placa con tarea corriendo, rol, promptVideo */
          const BORR_NUEVO = { titulo: 'T2', gancho: 'G2', dolor: 'D2', dato: 'DA2', lectura: 'L2', limite: 'LI2', ejercicio: { formato: 'juego reducido', variable: 'v', descripcion: 'd2' }, placas: [1, 2, 3].map((n) => ({ n, rol: 'gancho', titulo: 'N' + n, texto: 'NT' + n })) };
          const conControlOk = (id) => editarBanco(id, (i) => { i.control = { estado: 'ok', motivo: '', cuando: new Date().toISOString(), cambiosAplicados: 0 }; i.huellaControl = 'h'; i.lista = new Date().toISOString(); i.minutosHastaLista = 3; });
          const sinControl = (id) => { const i = ideaN(id); return !('control' in i) && !('huellaControl' in i) && !('lista' in i) && !('minutosHastaLista' in i); };
          const idRb = conBorr('carrusel'); conControlOk(idRb);
          stub(BORR_NUEVO); AGB.armarBorrador({ idea: idRb }); await espera();
          check('invalidar: rehacer el borrador tras un control «ok» borra el control viejo (huellaControl, lista y minutosHastaLista) y lo reemplaza por el control LOCAL del borrador nuevo', !('huellaControl' in ideaN(idRb)) && ideaN(idRb).control.local === true && ideaN(idRb).control.estado === 'ok' && ideaN(idRb).minutosHastaLista !== 3 && ideaN(idRb).datos.placas[0].titulo === 'N1' && ideaN(idRb).historial.some((h) => /el control anterior ya no vale/.test(h.que)));
          const idAc = conBorr('carrusel'); conControlOk(idAc);
          editarBanco(idAc, (i) => { i.notas.push({ cuando: new Date().toISOString(), quien: 'mkt-cmo', texto: 'propuesta', cambios: { dolor: 'DOLOR DEL AGENTE' } }); });
          AGB.aplicarCambios({ idea: idAc, indice: ideaN(idAc).notas.length - 1 });
          check('invalidar: aplicar el cambio propuesto por un agente borra el control y aprobar falla', ideaN(idAc).datos.dolor === 'DOLOR DEL AGENTE' && sinControl(idAc) && /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idAc, accion: 'aprobar' }))));
          const idEf = conBorr('carrusel'); conControlOk(idEf);
          AGB.accion({ id: idEf, accion: 'editar', cambios: { formato: 'reel' } });
          check('invalidar: editar cambiando el formato borra el control y aprobar falla', sinControl(idEf) && /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idEf, accion: 'aprobar' }))));
          const idEt = conBorr('carrusel'); conControlOk(idEt);
          AGB.accion({ id: idEt, accion: 'editar', cambios: { dolor: 'solo un texto', formato: 'carrusel' } });
          check('invalidar: editar solo un texto (o «cambiar» al mismo formato) NO invalida el control y aprobar sigue permitido', ideaN(idEt).control.estado === 'ok' && ideaN(idEt).datos.dolor === 'solo un texto' && lanza(() => { AGB.accion({ id: idEt, accion: 'aprobar' }); }) === null);
          /* cambio en vuelo: los cambios del control NO se aplican */
          const idCv = conBorr('carrusel');
          AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); setImmediate(() => { editarBanco(idCv, (i) => { i.datos.dolor = 'EDICIÓN MANUAL EN VUELO'; }); cb(null, JSON.stringify({ estado: 'ok', motivo: 'ok en vuelo', cambios: [{ campo: 'dolor', valor: 'PISADO POR EL CONTROL' }, { placa: 1, titulo: 'PISADO' }] })); }); };
          AGB.controlar({ id: idCv }); await espera();
          check('controlar: si la idea cambió en vuelo NO aplica los cambios del control (la edición manual sobrevive), NO graba control, lista ni huella (aprobar falla) y solo avisa en el historial', ideaN(idCv).datos.dolor === 'EDICIÓN MANUAL EN VUELO' && ideaN(idCv).datos.placas[0].titulo === 'a' && sinControl(idCv) && ideaN(idCv).historial.some((h) => /el control no vale, volvé a controlar/.test(h.que)) && /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idCv, accion: 'aprobar' }))));
          await espera();
          /* controlar elige la idea y el KPI P11 cuenta las controladas */
          const idEl = conBorr('carrusel');
          const p11a = AGB.estado().necesitaTuDecision.p11;
          stub({ estado: 'ok', motivo: 'ok', cambios: [] }); AGB.controlar({ id: idEl });
          check('controlar: pasa la idea de «nueva» a «elegida» (sale de «Ideas por elegir», entra en «En trabajo») apenas arranca', ideaN(idEl).estado === 'elegida' && AGB.estado().enCurso.some((x) => x.id === idEl) && ideaN(idEl).historial.some((h) => /eligió para controlarla/.test(h.que)));
          await espera();
          check('estado: «Por aprobar (P11)» cuenta también la idea con control «ok» no aprobada (y una frenada no)', AGB.estado().necesitaTuDecision.p11 === p11a + 1 && (() => { const idFr = conBorr('carrusel'); stub({ estado: 'frena', motivo: 'x', cambios: [] }); AGB.controlar({ id: idFr }); return true; })());
          await espera();
          check('estado: la idea con control frenado no suma al KPI P11 y al aprobar sale de la cuenta', AGB.estado().necesitaTuDecision.p11 === p11a + 1 && (() => { AGB.accion({ id: idEl, accion: 'aprobar' }); return AGB.estado().necesitaTuDecision.p11 === p11a; })());
          /* placa con una tarea corriendo en la idea */
          const idPl = conBorr('carrusel');
          let suelta = null; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); suelta = () => cb(null, JSON.stringify({ estado: 'ok', motivo: 'ok', cambios: [] })); };
          AGB.controlar({ id: idPl });
          check('placa: mientras corre un control (o borrador o producción) de la idea se rechaza, y al terminar se puede', /Ya hay una tarea corriendo/.test(lanza(() => AGB.accion({ id: idPl, accion: 'placa', n: 1, titulo: 'x', texto: 'y' }))) && ideaN(idPl).datos.placas[0].titulo === 'a' && (suelta(), true));
          await espera();
          check('placa: terminada la tarea vuelve a permitirse', lanza(() => { AGB.accion({ id: idPl, accion: 'placa', n: 1, titulo: 'ya sí', texto: 'y' }); }) === null && ideaN(idPl).datos.placas[0].titulo === 'ya sí');
          /* renderPieza: el rol no se ve */
          const htmlRol = AGB.renderPieza({ id: 'x', datos: { formato: 'carrusel', placas: [{ n: 1, rol: 'evidencia', titulo: 'Titular', texto: 'Bajada' }] } }, {});
          check('renderPieza: el rol interno NO se imprime en la placa (queda solo como data-rol escapado)', /data-rol="evidencia"/.test(htmlRol) && !/>evidencia</i.test(htmlRol) && !/class="rol"/.test(htmlRol) && /Titular/.test(htmlRol) && /data-rol="&lt;b&gt;"/.test(AGB.renderPieza({ id: 'x', datos: { placas: [{ n: 1, rol: '<b>', titulo: 'T' }] } }, {})));
          /* promptVideo con el criterio vigente */
          const pVid = AGB.promptVideo(AGB.banco(), ideaN(idP));
          check('promptVideo: ya no dice «datos reales y anónimos»: lleva la regla de nombres y escudos vigente y no pide tapar escudos', /NOMBRES Y ESCUDOS \(criterio vigente\)/.test(pVid) && !/anónimos, igual que la pieza/.test(pVid) && !/(tap[aáe]\w*|difumin\w*|ocult\w*)[^.\n]{0,60}escud/i.test(pVid));

          const idAr = conBorr('carrusel'); editarBanco(idAr, (i) => { i.notas.push({ cuando: new Date().toISOString(), quien: 'mkt-cmo', texto: 'p', cambios: { dolor: 'DEL AGENTE' } }); });
          let sueltaAr = null; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); sueltaAr = () => cb(null, JSON.stringify({ estado: 'ok', motivo: 'ok', cambios: [] })); };
          AGB.controlar({ id: idAr });
          check('aplicarCambios: se rechaza mientras corre un control de esa idea y no cambia nada; al terminar se puede', /Ya hay una tarea corriendo/.test(lanza(() => AGB.aplicarCambios({ idea: idAr, indice: ideaN(idAr).notas.length - 1 }))) && ideaN(idAr).datos.dolor === 'D' && (sueltaAr(), true));
          await espera();
          check('aplicarCambios: terminada la tarea vuelve a aplicarse', lanza(() => { AGB.aplicarCambios({ idea: idAr, indice: ideaN(idAr).notas.length - 1 }); }) === null && ideaN(idAr).datos.dolor === 'DEL AGENTE');

          /* vuelta 3 (líder): aprobar y descartar exigen la idea libre; un borrador o un control que llega con la idea aprobada no la toca */
          const idAp = conBorr('carrusel'); conControlOk(idAp);
          let sueltaAp = null; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); sueltaAp = () => cb(null, JSON.stringify(BORR_NUEVO)); };
          AGB.armarBorrador({ idea: idAp });
          check('aprobar: mientras corre un «Rehacer borrador» se rechaza (la pieza ya aprobada quedaría reescrita por IA)', /Ya hay una tarea corriendo/.test(lanza(() => AGB.accion({ id: idAp, accion: 'aprobar' }))) && ideaN(idAp).estado !== 'aprobada');
          check('descartar: mientras corre una tarea pesada de la idea se rechaza', /Ya hay una tarea corriendo/.test(lanza(() => AGB.accion({ id: idAp, accion: 'descartar' }))) && ideaN(idAp).estado !== 'descartada');
          editarBanco(idAp, (i) => { i.estado = 'aprobada'; }); /* defensa en profundidad: aunque quedara aprobada por otra vía */
          sueltaAp(); await espera();
          check('borrador: si llega con la idea ya aprobada NO toca las placas y lo deja en el historial', ideaN(idAp).datos.placas[0].titulo === 'a' && ideaN(idAp).historial.some((h) => /El borrador llegó con la idea aprobada: no se aplicó/.test(h.que)));
          const idAq = conBorr('carrusel');
          editarBanco(idAq, (i) => { i.puertas = { P3: { estado: 'ok' }, P5: { estado: 'ok' } }; i.huellaPuertas = AGB.huella(AGB.banco(), i); });
          let sueltaAq = null; AGB.corredor.fn = (prompt, op, cb) => { llamadas.push({ prompt, op }); sueltaAq = () => cb(null, JSON.stringify({ estado: 'frena', motivo: 'x', cambios: [{ placa: 1, titulo: 'CAMBIO IA' }] })); };
          AGB.controlar({ id: idAq });
          check('aprobar: mientras corre un control se rechaza aunque las puertas viejas pasen', /Ya hay una tarea corriendo/.test(lanza(() => AGB.accion({ id: idAq, accion: 'aprobar' }))) && ideaN(idAq).estado !== 'aprobada');
          editarBanco(idAq, (i) => { i.estado = 'aprobada'; });
          sueltaAq(); await espera();
          check('controlar: si llega con la idea ya aprobada NO aplica cambios ni graba control', ideaN(idAq).datos.placas[0].titulo === 'a' && !ideaN(idAq).control && ideaN(idAq).historial.some((h) => /El control llegó con la idea aprobada: no se aplicó/.test(h.que)));
          /* aplicar una propuesta de un agente después de las puertas: las puertas ya no cubren esa versión */
          const idAg = conBorr('carrusel');
          editarBanco(idAg, (i) => { i.puertas = { P3: { estado: 'ok' }, P5: { estado: 'ok' } }; i.notas.push({ cuando: new Date().toISOString(), quien: 'mkt-copywriter', texto: 'p', cambios: { dolor: 'DOLOR ESCRITO POR IA' } }); i.huellaPuertas = AGB.huella(AGB.banco(), i); });
          AGB.aplicarCambios({ idea: idAg, indice: ideaN(idAg).notas.length - 1 });
          check('aprobar: P3 y P5 pasadas y después se aplica la propuesta de un agente → ya no se puede aprobar por puertas', ideaN(idAg).datos.dolor === 'DOLOR ESCRITO POR IA' && /Controlá la pieza/.test(lanza(() => AGB.accion({ id: idAg, accion: 'aprobar' }))));
          /* líder, revisión final: un «frena» vigente manda; nada de texto de IA sobre una aprobada */
          const idFv = conBorr('carrusel'); editarBanco(idFv, (i) => { i.puertas = { P3: { estado: 'ok' }, P5: { estado: 'ok' } }; i.huellaPuertas = AGB.huella(AGB.banco(), i); i.control = { estado: 'frena', motivo: 'tono negativo', cuando: new Date().toISOString() }; });
          check('aprobar: control «frena» vigente bloquea aunque las puertas P3+P5 pasen sobre esta versión', /el control frenó/.test(lanza(() => AGB.accion({ id: idFv, accion: 'aprobar' }))) && ideaN(idFv).estado !== 'aprobada');
          const idPv = conBorr('carrusel'); editarBanco(idPv, (i) => { i.puertas = { P3: { estado: 'ok' }, P5: { estado: 'frena' } }; i.huellaPuertas = AGB.huella(AGB.banco(), i); i.control = { estado: 'ok', motivo: '', cuando: new Date().toISOString() }; });
          check('aprobar: una puerta en «frena» sobre esta versión bloquea aunque el control dé «ok»; con las puertas de otra versión, el control manda', /una puerta frenó/.test(lanza(() => AGB.accion({ id: idPv, accion: 'aprobar' }))) && (() => { editarBanco(idPv, (i) => { i.huellaPuertas = 'vieja'; }); return lanza(() => { AGB.accion({ id: idPv, accion: 'aprobar' }); }) === null && ideaN(idPv).estado === 'aprobada'; })());
          const idAa = conBorr('carrusel'); conControlOk(idAa); editarBanco(idAa, (i) => { i.notas.push({ cuando: new Date().toISOString(), quien: 'mkt-cmo', texto: 'p', cambios: { titulo: 'TITULO DE IA', dato: 'DATO INVENTADO' } }); });
          AGB.accion({ id: idAa, accion: 'aprobar' });
          check('aplicarCambios: sobre una idea aprobada se rechaza y no cambia nada (ni borra el control)', /No se aplican cambios a una idea aprobada/.test(lanza(() => AGB.aplicarCambios({ idea: idAa, indice: ideaN(idAa).notas.length - 1 }))) && ideaN(idAa).datos.dato !== 'DATO INVENTADO' && ideaN(idAa).control.estado === 'ok' && ideaN(idAa).estado === 'aprobada');
          check('editar: una pieza aprobada no se modifica (hay que devolverla a trabajo)', /No se modifica una pieza aprobada/.test(lanza(() => AGB.accion({ id: idAa, accion: 'editar', cambios: { dolor: 'otro' } }))) && ideaN(idAa).datos.dolor !== 'otro');
          /* revisión de diff-5: un «frena» de puerta no se esquiva con una nota, editar o corregir una placa sobre un «ok» viejo del control */
          const tViejo = new Date(Date.now() - 60000).toISOString();
          const prepFrena = () => { const id = conBorr('carrusel'); editarBanco(id, (i) => { i.control = { estado: 'ok', motivo: '', cuando: tViejo }; i.puertas = { P3: { estado: 'ok' }, P5: { estado: 'frena' } }; i.puertasCuando = new Date().toISOString(); i.huellaPuertas = AGB.huella(AGB.banco(), i); }); return id; };
          const idN1 = prepFrena(), idN2 = prepFrena(), idN3 = prepFrena();
          AGB.accion({ id: idN1, accion: 'nota', texto: 'mirar después' });
          AGB.accion({ id: idN2, accion: 'editar', cambios: { titulo: 'Otro título' } });
          AGB.accion({ id: idN3, accion: 'placa', n: 1, titulo: 'Corregido', texto: 'y' });
          check('aprobar: P5 frenó después del control «ok»; una nota, editar o corregir una placa NO levantan el frena (hay que volver a controlar)', [idN1, idN2, idN3].every((id) => /una puerta frenó/.test(lanza(() => AGB.accion({ id, accion: 'aprobar' }))) && ideaN(id).estado !== 'aprobada'));
          check('estado: frenaPuertaManda viaja decorado para que la UI use la misma regla', [idN1, idN2, idN3].every((id) => enEstado(id).frenaPuertaManda === true));
          editarBanco(idN3, (i) => { i.control = { estado: 'ok', motivo: '', cuando: new Date(Date.now() + 1000).toISOString() }; });
          check('aprobar: un control «ok» POSTERIOR a las puertas y sobre otra versión levanta el frena', enEstado(idN3).frenaPuertaManda === false && lanza(() => { AGB.accion({ id: idN3, accion: 'aprobar' }); }) === null && ideaN(idN3).estado === 'aprobada');
          check('momentoPuertas: sin puertasCuando usa la última línea del historial «revisaron las puertas» (ideas viejas)', AGB.momentoPuertas({ historial: [{ cuando: 'A', que: 'Los agentes revisaron las puertas desde P1.' }, { cuando: 'B', que: 'otra cosa' }] }) === 'A' && AGB.momentoPuertas({ puertasCuando: 'Z', historial: [] }) === 'Z');

          /* 8 · la pantalla (mismo patrón vm que el resto de la sección, con su propio contexto) */
          {
            const vmN = require('vm');
            const srcN = fsx.readFileSync('centro-mando/agencia-ui.js', 'utf8');
            const raizN = { h: '' }; Object.defineProperty(raizN, 'innerHTML', { set(h) { raizN.h = h; raizN.sets = (raizN.sets || 0) + 1; } });
            const lstN = {}, elsN = {}, llamN = [], alertN = [];
            const docN = { createElement: () => ({}), head: { appendChild() {} }, addEventListener(t, f) { lstN[t] = f; }, querySelectorAll: () => [], querySelector: () => null, activeElement: null };
            const escN = (x) => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            let respN = null;
            const cN = { U_AG: null, U_pintar: null, document: docN, $: (id) => (id === 'ag-raiz' ? raizN : (elsN[id] || null)), esc: escN, api: async (ruta, cuerpo) => { llamN.push({ ruta, cuerpo }); if (ruta === '/api/agencia/consumo') return { consumo: [] }; return typeof respN === 'function' ? respN(ruta, cuerpo) : respN; }, TAB: 'agencia', setTimeout: () => 1, clearTimeout() {}, confirm: () => true, alert: (m) => alertN.push(m), prompt() {}, Date, Math, Object, Array, Number, String, isFinite, CSS: { escape: (x) => String(x) } };
            vmN.runInNewContext(srcN + '\nU_AG = AG; U_pintar = pintarAgencia;', cN);
            const clicN = (ds) => { const btn = { dataset: ds }; btn.closest = () => btn; return lstN.click({ target: btn }); };
            const placasN = [1, 2, 3].map((n) => ({ n, rol: 'gancho', titulo: 'T' + n, texto: 'X' + n }));
            const ideaUI = (extra) => Object.assign({ id: '2026-12-09-p1', rank: 0, origen: 'direccion', estado: 'nueva', dia: '2026-12-09', datos: { titulo: 'Idea UI', consigna: 'C', formato: 'carrusel', gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { descripcion: 'd' }, placas: placasN }, puertas: {}, notas: [], faltaBorrador: [], sinCambios: false, controlSinCambios: false }, extra || {});
            const estUI = (idea, extra) => Object.assign({ dia: '2026-12-09', resumen: 'R', necesitaTuDecision: { ideas: 1, decisiones: 0, p11: 0 }, decisiones: [], ideasHoy: [idea], enCurso: [], anteriores: [], banco: [], aprobadas: [], hallazgos: [], noPudeVer: [], trabajos: [], instrucciones: [], informes: [], consumo: [], agentes: {}, puertas: AGB.PUERTAS, costos: {}, criterio: { reglas: [] }, historial: [] }, extra || {});
            const pinta = (idea, extra, abierta) => { cN.U_AG.abiertas.clear(); cN.U_AG.pleg.clear(); cN.U_AG.enVuelo.clear(); cN.U_AG.vista = 'hoy'; if (abierta !== false) cN.U_AG.abiertas.add(idea.id); cN.U_AG.est = estUI(idea, extra); cN.U_pintar(); return raizN.h; };
            const pintaVista = (idea, vista) => { cN.U_AG.abiertas.clear(); cN.U_AG.pleg.clear(); cN.U_AG.enVuelo.clear(); cN.U_AG.vista = vista; cN.U_AG.est = estUI(idea, { ideasHoy: [], aprobadas: vista === 'aprobadas' ? [idea] : [], banco: vista === 'banco' ? [idea] : [] }); cN.U_pintar(); cN.U_AG.vista = 'hoy'; return raizN.h; };
            const lineas = (h) => (h.match(/<div class="ag-estado[^"]*">[^<]*<\/div>/g) || []).map((x) => x.replace(/<[^>]*>/g, ''));
            /* la línea de estado */
            check('UI · línea de estado: sin borrador dice «Falta el borrador»', lineas(pinta(ideaUI({ faltaBorrador: ['gancho'] }))).join('|') === 'Falta el borrador');
            check('UI · línea de estado: con borrador y sin control dice «Borrador listo · falta controlar»', lineas(pinta(ideaUI())).join('|') === 'Borrador listo · falta controlar');
            check('UI · línea de estado: trabajo en vuelo «⏳ Armando borrador…» y «⏳ Controlando…»', lineas(pinta(ideaUI(), { trabajos: [{ id: 't1', tipo: 'borrador', estado: 'corriendo', idea: '2026-12-09-p1', inicio: '2026-12-09T10:00:00Z' }] })).join('|') === '⏳ Armando borrador…' && lineas(pinta(ideaUI(), { trabajos: [{ id: 't2', tipo: 'control', estado: 'corriendo', idea: '2026-12-09-p1', inicio: '2026-12-09T10:00:00Z' }] })).join('|') === '⏳ Controlando…');
            check('UI · línea de estado: control frena «🔴 Frenada: <motivo>» (escapado, una línea) y control ok «🟢 Lista para aprobar · N min»', lineas(pinta(ideaUI({ control: { estado: 'frena', motivo: 'Número <b>inventado</b>\nsegunda línea' } }))).join('|') === '🔴 Frenada: Número &lt;b&gt;inventado&lt;/b&gt;' && lineas(pinta(ideaUI({ control: { estado: 'ok' }, minutosHastaLista: 12 }))).join('|') === '🟢 Lista para aprobar · 12 min' && lineas(pinta(ideaUI({ control: { estado: 'ok' } }))).join('|') === '🟢 Lista para aprobar');
            check('UI · línea de estado: aprobada «✅ Aprobada»; descartada no lleva línea; cerrada o abierta sale UNA sola vez por idea', (() => { const h = pintaVista(ideaUI({ estado: 'aprobada' }), 'aprobadas'); return lineas(h).join('|') === '✅ Aprobada'; })() && lineas(pintaVista(ideaUI({ estado: 'descartada' }), 'banco')).length === 0 && lineas(pinta(ideaUI(), {}, false)).length === 1 && lineas(pinta(ideaUI(), {}, true)).length === 1);
            /* el botón principal por paso */
            const prin = (h) => (h.match(/<span class="ag-prin">([^]*?)<\/span><\/div>/) || [])[1] || '';
            check('UI · paso 1: sin borrador el principal es «Armar borrador» (con su costo)', /data-ag="borrador"/.test(prin(pinta(ideaUI({ faltaBorrador: ['gancho'] }), { costos: { borrador: { usd: 1, n: 1 } } }))) && /Armar borrador[^]*~1,00 USD/.test(prin(raizN.h)));
            check('UI · paso 2: con borrador y sin control el principal es «Controlar» con su costo, y NO aparece «Aprobar»', (() => { const p = prin(pinta(ideaUI(), { costos: { control: { usd: 0.3, n: 2 } } })); return /data-ag="control"/.test(p) && /Controlar[^]*~0,30 USD/.test(p) && !/data-ag="aprobar"/.test(prin(raizN.h)) && !/data-ag="aprobar"/.test(raizN.h.replace(/<details class="ag-pleg ag-mas"[^]*?<\/details>/g, '')); })());
            check('UI · paso 2 sin cambios: «Controlar» sale apagado («sin cambios desde el último control») y no manda nada; «Controlar igual» vive en «Más»', (() => { const h = pinta(ideaUI({ controlSinCambios: true, control: { estado: 'frena', motivo: 'x' } })); return /data-ag="control-off"[^>]*aria-disabled="true"/.test(prin(h)) && /sin cambios desde el último control/.test(prin(h)) && !/data-ag="control"/.test(h) && /data-ag="control-forzar"/.test(h); })());
            check('UI · paso 3: con el control en «ok» el principal es «Aprobar (no publica)»; con puertas P3 y P5 pasadas también', /data-ag="aprobar"[^>]*>✅<span class="ag-txt"> Aprobar \(no publica\)/.test(prin(pinta(ideaUI({ control: { estado: 'ok' } })))) && /data-ag="aprobar"/.test(prin(pinta(ideaUI({ sinCambios: true, puertas: { P3: { estado: 'ok' }, P5: { estado: 'supuestos' } } })))) && !/data-ag="aprobar"/.test(prin(pinta(ideaUI({ sinCambios: false, puertas: { P3: { estado: 'ok' }, P5: { estado: 'supuestos' } } })))) && !/data-ag="aprobar"/.test(prin(pinta(ideaUI({ puertas: { P3: { estado: 'ok' }, P5: { estado: 'supuestos' }, P6: { estado: 'frena' } } })))));
            check('UI · «Más» (cerrado por defecto) trae la revisión de 10 puertas, rehacer, modificar, pedir a un agente y descartar; el principal no', (() => { const h = pinta(ideaUI({ control: { estado: 'ok' } })); const mas = (h.match(/<details class="ag-pleg ag-mas"[^>]*>[^]*?<\/details>/) || [''])[0]; return /<details class="ag-pleg ag-mas" data-pleg="mas-2026-12-09-p1"><summary>Más<\/summary>/.test(h) && !/<details[^>]*ag-mas[^>]*\bopen\b/.test(h) && ['puertas', 'borrador', 'editar', 'hablar', 'descartar'].every((a) => new RegExp('data-ag="' + a + '"').test(mas)) && /Revisión completa \(10 puertas\)/.test(mas) && !/data-ag="(puertas|borrador|editar|hablar|descartar)"/.test(prin(h)); })());
            check('UI · «Más» recuerda que el usuario lo abrió (AG.pleg) y los botones de «Más» no son el principal', /<details class="ag-pleg ag-mas" data-pleg="mas-2026-12-09-p1" open>/.test((() => { cN.U_AG.pleg.add('mas-2026-12-09-p1'); cN.U_pintar(); return raizN.h; })()));
            /* ver la pieza y la vista previa */
            const hVer = pinta(ideaUI());
            check('UI · «Ver la pieza» abre /agencia/plantilla/:id en pestaña nueva con rel="noopener" en cuanto hay placas; sin placas no se ofrece', /<a class="btn" target="_blank" rel="noopener" href="\/agencia\/plantilla\/2026-12-09-p1\?visor=1"/.test(prin(hVer)) && !/\/agencia\/plantilla\//.test(pinta(ideaUI({ datos: { titulo: 'Sin placas', consigna: 'C', formato: 'carrusel' } }))));
            check('UI · vista previa embebida: iframe con sandbox="allow-same-origin" (el navegador bloquea el vacío) y sin allow-scripts y el alto acotado por CSS, solo con placas', /<iframe class="ag-prev"[^>]*sandbox="allow-same-origin"[^>]*src="\/agencia\/plantilla\/2026-12-09-p1"/.test(hVer) && !/allow-scripts/.test(hVer) && /\.ag-prev \{[^}]*height:420px[^}]*max-height:70vh/.test(srcN) && !/<iframe/.test(pinta(ideaUI({ datos: { titulo: 'Sin placas', consigna: 'C', formato: 'carrusel' } }))));
            /* supuestos: pasada, no alarma */
            const hSup = pinta(ideaUI({ puertas: { P1: { estado: 'ok' }, P2: { estado: 'supuestos', veredicto: 'v', observacion: 'obs' } }, supuestos: [{ tipo: 'corte', que: 'Corte', valor: '15/11', estado: 'a-validar', origen: 'P3' }] }));
            check('UI · «supuestos» se pinta con ✓ (y «1 nota»), no con ⚠, en el chip y en la fila corta', /✓ P2 · 1 nota/.test(hSup) && !/⚠/.test(hSup));
            check('UI · supuestos y notas de puertas van dentro de <details> cerrados por defecto', /<details class="ag-sup"[^>]*><summary><b>Supuestos \/ datos a validar · 1<\/b><\/summary>/.test(hSup) && !/<details[^>]*ag-sup[^>]*\bopen\b/.test(hSup) && /<details class="ag-pleg" data-pleg="notas-2026-12-09-p1"><summary>1 nota de las puertas/.test(hSup) && !/<details[^>]*notas-[^>]*\bopen\b/.test(hSup));
            /* corregir placas en pantalla */
            const hEd = pinta(ideaUI());
            check('UI · cada placa tiene su titular y su bajada editables (escapados) y su «Guardar»; aprobada o descartada no se edita', /id="ag-pt-2026-12-09-p1-2" data-ped="1" maxlength="120" value="T2"/.test(hEd) && /<textarea id="ag-px-2026-12-09-p1-2" data-ped="1" maxlength="400"[^>]*>X2<\/textarea>/.test(hEd) && (hEd.match(/data-ag="placa-guardar"/g) || []).length === 3 && !/placa-guardar/.test(pinta(ideaUI({ estado: 'aprobada' }))) && !/<script>/.test(pinta(ideaUI({ datos: Object.assign({}, ideaUI().datos, { placas: [{ n: 1, titulo: '<script>x</script>', texto: '"><img src=x>' }] }) }))));
            elsN['ag-pt-2026-12-09-p1-2'] = { value: 'Titular corregido' }; elsN['ag-px-2026-12-09-p1-2'] = { value: 'Bajada corregida' };
            llamN.length = 0; respN = estUI(ideaUI());
            await clicN({ ag: 'placa-guardar', id: '2026-12-09-p1', n: '2' });
            const cPl = llamN.find((x) => x.ruta === '/api/agencia/accion');
            check('UI · «Guardar» manda accion «placa» con n, titular y bajada, por mutar() (sin IA)', !!cPl && JSON.stringify(cPl.cuerpo) === JSON.stringify({ id: '2026-12-09-p1', accion: 'placa', n: 2, titulo: 'Titular corregido', texto: 'Bajada corregida' }) && cN.U_AG.vivas === 0);
            /* el control por la API */
            cN.U_AG.est = estUI(ideaUI()); llamN.length = 0; respN = estUI(ideaUI());
            await clicN({ ag: 'control', id: '2026-12-09-p1' });
            check('UI · «Controlar» manda POST /api/agencia/control con la idea, sin forzar, y libera la guarda', llamN.filter((x) => x.ruta === '/api/agencia/control').length === 1 && JSON.stringify(llamN.find((x) => x.ruta === '/api/agencia/control').cuerpo) === '{"id":"2026-12-09-p1"}' && cN.U_AG.enVuelo.size === 0);
            llamN.length = 0; await clicN({ ag: 'control-forzar', id: '2026-12-09-p1' });
            check('UI · «Controlar igual» pide confirmar y manda forzar:true', JSON.stringify(llamN.find((x) => x.ruta === '/api/agencia/control').cuerpo) === '{"id":"2026-12-09-p1","forzar":true}');
            cN.confirm = () => false; llamN.length = 0; await clicN({ ag: 'control-forzar', id: '2026-12-09-p1' }); await clicN({ ag: 'control-off', id: '2026-12-09-p1' });
            check('UI · si se cancela «Controlar igual» o se toca el botón apagado no se manda nada', llamN.filter((x) => /control/.test(x.ruta)).length === 0);
            cN.confirm = () => true;
            cN.U_AG.est = estUI(ideaUI(), { trabajos: [{ id: 't9', tipo: 'control', estado: 'corriendo', idea: '2026-12-09-p1', inicio: '2026-12-09T10:00:00Z' }] }); llamN.length = 0;
            await clicN({ ag: 'control', id: '2026-12-09-p1' });
            check('UI · con un control corriendo en la idea, otro clic no manda nada (una tarea pesada por idea)', llamN.filter((x) => x.ruta === '/api/agencia/control').length === 0);
            /* aprobada: ver la pieza sin obligar a producir */
            const hAp = pinta(ideaUI({ estado: 'aprobada', control: { estado: 'ok' } }), { ideasHoy: [], aprobadas: [ideaUI({ estado: 'aprobada', control: { estado: 'ok' } })] });
            cN.U_AG.vista = 'aprobadas'; cN.U_pintar();
            check('UI · una idea aprobada con placas muestra «Ver la pieza» (plantilla) y deja «Producir con IA (opcional)» en «Más»', /class="btn pri"[^>]*href="\/agencia\/plantilla\/2026-12-09-p1\?visor=1"/.test(prin(raizN.h)) && !/data-ag="producir"/.test(prin(raizN.h)) && /Producir con IA \(opcional\)/.test(raizN.h));
            /* vuelta 2 de la revisión */
            const hOrd = pinta(ideaUI({ notas: [{ cuando: '2026-12-09T10:00:00Z', quien: 'dirección', texto: 'HILO_LARGO' }], datos: Object.assign({}, ideaUI().datos, { consigna: 'CONSIGNA_LARGA', postura: 'POSTURA_LARGA', criterioCancha: 'CANCHA_LARGA' }), supuestos: [{ tipo: 'corte', que: 'SUP_LARGO', estado: 'a-validar' }] }));
            const dDet = (hOrd.match(/<details class="ag-pleg ag-completo"[^>]*>[^]*?<\/details>\s*<details class="ag-pleg ag-mas"/) || [''])[0];
            check('UI · detalle: arriba la línea de estado, la vista previa y el editor de placas; la vista previa va ANTES de «Dolor del entrenador»', hOrd.indexOf('class="ag-estado') < hOrd.indexOf('<iframe') && hOrd.indexOf('<iframe') < hOrd.indexOf('ag-plac-ed') && hOrd.indexOf('ag-plac-ed') < hOrd.indexOf('Dolor del entrenador') && hOrd.indexOf('<iframe') < hOrd.indexOf('Dolor del entrenador'));
            check('UI · «Detalle completo» (cerrado por defecto, recuerda su estado en AG.pleg) contiene TODO el texto largo: consigna, postura, hilo, dolor, dato, lectura, límite, criterio de cancha, supuestos, esquema, fuentes y puertas', /<details class="ag-pleg ag-completo" data-pleg="det-2026-12-09-p1"><summary>Detalle completo<\/summary>/.test(hOrd) && ['CONSIGNA_LARGA', 'POSTURA_LARGA', 'HILO_LARGO', 'Dolor del entrenador', 'Dato de MotorStats', 'Lectura táctica', 'Límite del dato', 'CANCHA_LARGA', 'SUP_LARGO', 'Esquema de placas', 'Fuentes', 'Puertas que debería pasar'].every((t) => dDet.includes(t)) && !/<details[^>]*ag-completo[^>]*\bopen\b/.test(hOrd) && (() => { cN.U_AG.pleg.add('det-2026-12-09-p1'); cN.U_pintar(); const h2 = raizN.h; cN.U_AG.pleg.clear(); return /ag-completo" data-pleg="det-2026-12-09-p1" open>/.test(h2); })());
            check('UI · los supuestos siguen en su propio <details> cerrado (dentro del detalle completo)', /<details class="ag-sup"[^>]*><summary>/.test(dDet) && !/<details[^>]*ag-sup[^>]*\bopen\b/.test(hOrd));
            check('UI · un «frena» vigente manda: control frenado con P3+P5 pasadas dice «🔴 Frenada: <motivo>» y NO ofrece Aprobar; puerta frenada vigente con control ok dice «🔴 Frenada en una puerta (P5)» y NO ofrece Aprobar', (() => { const h = pinta(ideaUI({ sinCambios: true, control: { estado: "frena", motivo: "Motivo <x>" }, puertas: { P3: { estado: "ok" }, P5: { estado: "ok" } } })); return lineas(h).join('|') === '🔴 Frenada: Motivo &lt;x&gt;' && !/data-ag="aprobar"/.test(prin(h)); })() && (() => { const h = pinta(ideaUI({ sinCambios: true, frenaPuertaManda: true, control: { estado: "ok" }, puertas: { P3: { estado: "ok" }, P5: { estado: "frena" } } })); return lineas(h).join('|') === '🔴 Frenada en una puerta (P5)' && !/data-ag="aprobar"/.test(prin(h)); })() && /data-ag="aprobar"/.test(prin(pinta(ideaUI({ sinCambios: false, frenaPuertaManda: false, control: { estado: "ok" }, puertas: { P5: { estado: "frena" } } })))));
            check('UI · puertas que pasaron sobre otra versión: «Las puertas son de otra versión · falta controlar»', lineas(pinta(ideaUI({ sinCambios: false, puertas: { P3: { estado: "ok" }, P5: { estado: "supuestos" } } }))).join('|') === 'Las puertas son de otra versión · falta controlar');
            check('UI · con una tarea pesada corriendo «Aprobar» sale apagado (aria-disabled)', /data-ag="aprobar"[^>]*aria-disabled="true"/.test(prin(pinta(ideaUI({ control: { estado: "ok" } }), { trabajos: [{ id: 't9', tipo: 'produccion', estado: 'corriendo', idea: '2026-12-09-p1', inicio: '2026-12-09T10:00:00Z' }] }))) && !/aria-disabled/.test(prin(pinta(ideaUI({ control: { estado: "ok" } })))));
            check('UI · en una idea aprobada no se ofrece «Aplicar el cambio propuesto»', (() => { const nt = [{ cuando: '2026-12-09T10:00:00Z', quien: 'mkt-cmo', texto: 'p', cambios: { dolor: 'x' } }]; return /data-ag="aplicar"/.test(pinta(ideaUI({ notas: nt }))) && !/data-ag="aplicar"/.test(pinta(ideaUI({ estado: 'aprobada', notas: nt }))); })());
            check('UI · «sin cambios» se distingue del activo aun a 375 px (ícono ⏸ distinto y estilo atenuado, punteado y sin color)', /data-ag="control-off"[^>]*>⏸/.test(prin(pinta(ideaUI({ controlSinCambios: true })))) && /\.ag-prin button\[data-ag="control-off"\] \{[^}]*opacity:\.45[^}]*grayscale[^}]*dashed/.test(srcN));
            check('UI · el editor de placas marca sus campos como editables para que el repintado conserve solo lo que el usuario tocó (data-ped)', /data-ped="1"/.test(pinta(ideaUI())) && /querySelectorAll\('#ag-raiz \[data-ped\]'\)[^;]*el\.value !== el\.defaultValue/.test(srcN));
            /* el iframe no se recrea en cada repintado */
            { const sets = () => raizN.sets || 0; raizN.sets = 0;
              cN.U_AG.abiertas.clear(); cN.U_AG.pleg.clear(); cN.U_AG.abiertas.add('2026-12-09-p1'); cN.U_AG.htmlPrevio = null; cN.U_AG.est = estUI(ideaUI()); cN.U_pintar(); const s1 = sets(); cN.U_pintar(); cN.U_pintar(); const s2 = sets();
              check('UI · repintar sin cambios (el polling de 4 s) NO reasigna el HTML cuando hay vista previa: el iframe no se recrea ni recarga', s1 === 1 && s2 === 1);
              const placasCambiadas = placasN.map((p) => (p.n === 2 ? Object.assign({}, p, { titulo: 'OTRO' }) : p));
              cN.U_AG.est = estUI(ideaUI({ datos: Object.assign({}, ideaUI().datos, { placas: placasCambiadas }) })); cN.U_pintar();
              check('UI · si la idea cambió (otro HTML) sí se repinta y la vista previa se recarga', sets() === 2 && /value="OTRO"/.test(raizN.h));
              cN.U_AG.est = estUI(ideaUI({ datos: { titulo: 'Sin placas', consigna: 'C', formato: 'carrusel' } })); cN.U_pintar(); cN.U_pintar(); const s3 = sets();
              cN.U_pintar();
              check('UI · sin vista previa (sin placas) el repintado sigue siendo siempre completo (como antes)', sets() === s3 + 1);
              }
            /* Control local, brief y «el director entendió» en la pantalla (2026-12-12) */
            { const ctlOk = { estado: 'ok', motivo: 'Control local: todo bien.', cambios: [], local: true, avisos: ['La placa 2 tiene 44 palabras <b>x</b>'], cuando: '2026-12-12T10:00:00Z', huella: 'h' };
              const hL = pinta(ideaUI({ control: ctlOk, sinCambios: false, minutosHastaLista: 7 }));
              check('UI · control local ok: «🟢 Lista para aprobar · control local», Aprobar como paso principal y «Controlar con IA (opcional)» en «Más»', /🟢 Lista para aprobar · control local/.test(hL) && /data-ag="aprobar"/.test(hL) && /<details[^>]*ag-mas[\s\S]*data-ag="control"[^>]*>🤖 Controlar con IA \(opcional\)/.test(hL) && !/class="pri"[^>]*data-ag="control"/.test(hL));
              check('UI · los avisos del control local van en un <details> cerrado y escapados (no frenan)', /<details class="ag-pleg ag-avisos" data-pleg="avi-2026-12-09-p1"><summary>1 aviso del control local<\/summary><ul><li>La placa 2 tiene 44 palabras &lt;b&gt;x&lt;\/b&gt;<\/li><\/ul><\/details>/.test(hL) && !/<b>x<\/b>/.test(hL));
              check('UI · sin avisos (o con un control de IA) no hay <details> de avisos, y el control de IA conserva «🟢 Lista para aprobar» sin «control local»', !/ag-avisos/.test(pinta(ideaUI({ control: Object.assign({}, ctlOk, { avisos: [] }) }))) && !/ag-avisos/.test(pinta(ideaUI({ control: { estado: 'ok', motivo: 'IA', cuando: '2026-12-12T10:00:00Z', cambios: [] } }))) && !/control local/.test(pinta(ideaUI({ control: { estado: 'ok', motivo: 'IA', cuando: '2026-12-12T10:00:00Z', cambios: [] } }))));
              const hF = pinta(ideaUI({ control: { estado: 'frena', motivo: 'Número sin fuente en la placa 1: 61,9 <i>', cambios: [], local: true, avisos: [], cuando: '2026-12-12T10:00:00Z', huella: 'h' } }));
              check('UI · control local que frena: «🔴 Frenada: motivo» escapado, «Corregir» de principal, sin «Aprobar» y el control de IA sigue en «Más»', /🔴 Frenada: Número sin fuente en la placa 1: 61,9 &lt;i&gt;/.test(hF) && /<button class="pri" data-ag="corregir" data-id="2026-12-09-p1"[^>]*>✏️<span class="ag-txt"> Corregir<\/span>/.test(hF) && !/data-ag="aprobar"/.test(hF) && /data-ag="control"[^>]*>🤖 Controlar con IA/.test(hF));
              cN.U_AG.pleg.clear(); cN.U_AG.abiertas.clear();
              llamN.length = 0; await clicN({ ag: 'corregir', id: '2026-12-09-p1' });
              check('UI · «Corregir» abre la idea y su editor de placas (gratis, sin llamar a la API)', cN.U_AG.pleg.has('ped-2026-12-09-p1') && cN.U_AG.abiertas.has('2026-12-09-p1') && llamN.every((x) => x.ruta === '/api/agencia/consumo'));
              check('UI · una idea sin control sigue pidiendo «Controlar» (IA) como paso: el flujo viejo no se rompe', /class="pri"[^>]*data-ag="control"/.test(pinta(ideaUI())) && !/Controlar con IA \(opcional\)/.test(pinta(ideaUI())));
              const briefUI = { mensaje: 'Mostrar el <b>filtro</b> de fase', publico: 'Entrenadores', tipo: 'plataforma', cta: 'Probá la demo', capturas: { 'panel <1>.png': 'Mirá el filtro' } };
              const hB = pinta(ideaUI({ datos: Object.assign({}, ideaUI().datos, { brief: briefUI }) }));
              check('UI · la tarjeta «Brief» muestra mensaje, público, tipo, cierre y «qué mirar» de cada captura, todo escapado y con «Editar el brief»', /class="ag-brief" data-brief="2026-12-09-p1"/.test(hB) && /Mostrar el &lt;b&gt;filtro&lt;\/b&gt; de fase/.test(hB) && /Público: Entrenadores/.test(hB) && /Tipo: Plataforma/.test(hB) && /Cierre: Probá la demo/.test(hB) && /<li>panel &lt;1&gt;\.png: Mirá el filtro<\/li>/.test(hB) && /data-ag="brief-editar"/.test(hB) && !/<b>filtro<\/b>/.test(hB));
              check('UI · sin brief y sin borrador se ofrece «＋ Agregar brief»; con brief no se repite el botón de agregar y una idea aprobada no se edita', /＋ Agregar brief/.test(pinta(ideaUI({ faltaBorrador: ['placas'] }))) && !/＋ Agregar brief/.test(pinta(ideaUI({ datos: Object.assign({}, ideaUI().datos, { brief: briefUI }) }))) && !/data-ag="brief-editar"/.test(pintaVista(ideaUI({ estado: 'aprobada', datos: Object.assign({}, ideaUI().datos, { brief: briefUI }) }), 'aprobadas')));
              /* Vuelta 2: «Lo revisé», Corregir con disabled, el brief con borrador y el tope real de la bajada */
              const ctlRev = { estado: 'frena', motivo: 'Número sin fuente en la placa 1: 61,9', cambios: [], local: true, avisos: [], cuando: '2026-12-12T10:00:00Z', huella: 'h', revisable: true };
              const hRv = pinta(ideaUI({ control: ctlRev })), hNoRv = pinta(ideaUI({ control: Object.assign({}, ctlRev, { revisable: false }) }));
              check('UI · si el control local frena por número sin fuente o privacidad (revisable), junto a «Corregir» aparece «✔ Lo revisé, está bien»; si frena por tono negativo o menores TAMBIÉN (y dice qué confirma); sin revisable no', /data-ag="corregir"/.test(hRv) && /<button data-ag="revisado" data-id="2026-12-09-p1"[^>]*>✔<span class="ag-txt"> Lo revisé: los números<\/span><\/button>/.test(hRv) && /title="Confirmás que revisaste los números: levanta el freno, gratis/.test(hRv) && /Frenada: Número sin fuente[^<]*· «Lo revisé» confirma los números/.test(hRv) && hRv.indexOf('data-ag="corregir"') < hRv.indexOf('data-ag="revisado"') && /data-ag="corregir"/.test(hNoRv) && !/data-ag="revisado"/.test(hNoRv) && !/data-ag="revisado"/.test(pinta(ideaUI({ control: { estado: 'ok', motivo: 'ok', cambios: [], local: true, avisos: [], cuando: '2026-12-12T10:00:00Z', huella: 'h' } }))) && !/data-ag="revisado"/.test(pinta(ideaUI({ control: { estado: 'frena', motivo: 'IA', cambios: [], cuando: '2026-12-12T10:00:00Z', revisable: true } }))));
              const hTn = pinta(ideaUI({ control: Object.assign({}, ctlRev, { motivo: 'Tono negativo: “desastre” en la placa 2; si va dirigido a una persona o un club, reescribilo.' }) })), hMn = pinta(ideaUI({ control: Object.assign({}, ctlRev, { motivo: 'Menores/formativas: confirmá que no hay nombres, caras ni datos de jugadores menores (placa 1).\nNúmero sin fuente en la placa 2: 9,9' }) }));
              check('UI · «Lo revisé» dice qué se confirma: el tono, que no hay menores (y los números si también frenan), en el botón, el title y la línea de estado', /> Lo revisé: el tono<\/span>/.test(hTn) && /Confirmás que revisaste el tono:/.test(hTn) && /confirma el tono/.test(hTn) && /> Lo revisé: los números y que no hay menores<\/span>|> Lo revisé: que no hay menores y los números<\/span>/.test(hMn));
              const ocupadaRv = { trabajos: [{ id: 'tb', tipo: 'borrador', estado: 'corriendo', idea: '2026-12-09-p1', inicio: '2026-12-12T10:00:00Z' }] };
              const hRvOc = pinta(ideaUI({ control: ctlRev }), ocupadaRv);
              check('UI · con una tarea pesada en la idea, «Corregir» y «Lo revisé» salen con disabled REAL y el motivo en el title; sin tarea no llevan disabled', /<button class="pri" data-ag="corregir" data-id="2026-12-09-p1" aria-label="Corregir" disabled title="Hay una tarea corriendo/.test(hRvOc) && /<button data-ag="revisado" data-id="2026-12-09-p1" aria-label="Lo revisé, está bien" disabled title="Hay una tarea corriendo/.test(hRvOc) && !/data-ag="(corregir|revisado)"[^>]*\sdisabled/.test(hRv));
              pinta(ideaUI({ control: ctlRev })); llamN.length = 0; respN = estUI(ideaUI());
              await clicN({ ag: 'revisado', id: '2026-12-09-p1' });
              const llRv = llamN.find((x) => x.ruta === '/api/agencia/accion');
              check('UI · «Lo revisé, está bien» manda la acción «revisado» (gratis y local: ninguna ruta de IA)', !!llRv && llRv.cuerpo.accion === 'revisado' && llRv.cuerpo.id === '2026-12-09-p1' && !llamN.some((x) => /borrador|control|puertas|producir/.test(x.ruta)));
              check('UI · el brief: «＋ Agregar brief» se ofrece también en una idea CON borrador (editable); en una aprobada no; y sin borrador explica que hay que rehacer', /<button data-ag="brief-editar" data-id="2026-12-09-p1">＋ Agregar brief<\/button>/.test(pinta(ideaUI())) && /＋ Agregar brief/.test(pinta(ideaUI({ faltaBorrador: ['placas'] }))) && !/data-ag="brief-editar"/.test(pinta(ideaUI({ estado: 'aprobada' }))) && !/data-ag="brief-editar"/.test(pinta(ideaUI({ estado: 'descartada' }))));
              const hBn = pinta(ideaUI({ briefNuevo: '2026-12-12T10:00:00Z' }));
              check('UI · un brief guardado DESPUÉS del borrador sugiere en la línea de estado «Rehacer borrador» (y «Rehacer borrador» sigue en «Más»); sin `briefNuevo` no se sugiere', /Brief nuevo: «Rehacer borrador» para que el director lo tome/.test(hBn) && /data-ag="borrador"[^>]*>📝 Rehacer borrador/.test(hBn) && !/Brief nuevo: «Rehacer borrador»/.test(pinta(ideaUI())) && !/Brief nuevo: «Rehacer borrador»/.test(pinta(ideaUI({ briefNuevo: 'x', estado: 'aprobada' }))));
              const datosTp = Object.assign({}, ideaUI().datos, { placas: [{ n: 1, rol: 'gancho', molde: 'duelo', titulo: 'T1', texto: 'x1' }, { n: 2, rol: 'evidencia', molde: 'texto', titulo: 'T2', texto: 'x2' }] });
              const hTp = pinta(ideaUI({ datos: datosTp })), hTp2 = pinta(ideaUI({ datos: datosTp }), { topes: { bajadaTexto: 333, bajadaMolde: 111, caracteres: 222, caracteresMolde: 99 } });
              check('UI · el editor de placas limita la bajada al tope REAL de la plantilla (160 con molde, 400 en texto; los números salen del servidor en `est.topes`) y lo dice debajo', /<textarea id="ag-px-2026-12-09-p1-1" data-ped="1" maxlength="160"/.test(hTp) && /<textarea id="ag-px-2026-12-09-p1-2" data-ped="1" maxlength="400"/.test(hTp) && /hasta 160 caracteres de bajada en una placa con molde «duelo» y 150 entre titular, bajada y molde/.test(hTp) && /hasta 400 caracteres de bajada y 240 entre/.test(hTp) &&
                /<textarea id="ag-px-2026-12-09-p1-1" data-ped="1" maxlength="111"/.test(hTp2) && /<textarea id="ag-px-2026-12-09-p1-2" data-ped="1" maxlength="333"/.test(hTp2) && /hasta 333 caracteres de bajada y 222 entre/.test(hTp2));
              const dirE = { sentido: 'S', tono: 'T', serie: 'SERIE', pie: 'P', entendi: 'Pidió una pieza <i>de plataforma</i>', arco: [] };
              const hE = pinta(ideaUI({ datos: Object.assign({}, ideaUI().datos, { direccion: dirE }) }));
              check('UI · «El director entendió: …» va escapado, con «Corregir» que abre la dirección; sin «entendi» no se pinta', /class="ag-entendi"><b>El director entendió:<\/b> Pidió una pieza &lt;i&gt;de plataforma&lt;\/i&gt; <button data-ag="dir-editar" data-id="2026-12-09-p1">Corregir<\/button>/.test(hE) && !/<i>de plataforma/.test(hE) && !/ag-entendi"/.test(pinta(ideaUI({ datos: Object.assign({}, ideaUI().datos, { direccion: Object.assign({}, dirE, { entendi: '' }) }) }))));
              /* el formulario de «Proponer» con el brief y «qué mirar» por captura */
              cN.U_AG.proponiendo = true; cN.U_AG.propArchivos = [{ name: 'panel <1>.png', size: 2048 }, { name: 'otra.png', size: 1024 }]; cN.U_AG.propQue = {};
              const hPr = pinta(ideaUI(), {}, false);
              check('UI · «Proponer» trae el brief (mensaje, público, tipo de 3 opciones, cierre) y «Qué mirar en esta captura» al lado de cada archivo adjunto, escapado', ['ag-p-b-mensaje', 'ag-p-b-publico', 'ag-p-b-tipo', 'ag-p-b-cta'].every((k) => hPr.indexOf('id="' + k + '"') >= 0) && /value="tactica">Táctica/.test(hPr) && /value="plataforma">Plataforma/.test(hPr) && /value="formativa">Formativa/.test(hPr) && (hPr.match(/Qué mirar en esta captura/g) || []).length === 2 && /id="ag-p-cap-0"[^>]*data-cap-nombre="panel &lt;1&gt;\.png"/.test(hPr) && /id="ag-p-cap-1"[^>]*maxlength="160"/.test(hPr) && !/panel <1>/.test(hPr));
              const setE = (o) => { Object.keys(o).forEach((k) => { elsN[k] = { id: k, dataset: {}, value: o[k] }; }); };
              respN = estUI(ideaUI());
              setE({ 'ag-p-consigna': 'Una consigna', 'ag-p-titulo': '', 'ag-p-formato': 'carrusel', 'ag-p-postura': '', 'ag-p-refs': '', 'ag-p-links': '', 'ag-p-b-mensaje': ' Mostrar el filtro ', 'ag-p-b-publico': 'Entrenadores', 'ag-p-b-tipo': 'plataforma', 'ag-p-b-cta': 'Probá la demo', 'ag-p-cap-0': ' Mirá el filtro ', 'ag-p-cap-1': '' });
              llamN.length = 0; await clicN({ ag: 'proponer-enviar' });
              const envP = llamN.find((x) => x.ruta === '/api/agencia/proponer');
              check('UI · «Proponer» manda el brief saneado (mensaje, público, tipo, cierre y «qué mirar» por nombre de archivo, sin las vacías)', !!envP && envP.cuerpo.brief && envP.cuerpo.brief.mensaje === 'Mostrar el filtro' && envP.cuerpo.brief.publico === 'Entrenadores' && envP.cuerpo.brief.tipo === 'plataforma' && envP.cuerpo.brief.cta === 'Probá la demo' && JSON.stringify(envP.cuerpo.brief.capturas) === '{"panel <1>.png":"Mirá el filtro"}' && envP.cuerpo.consigna === 'Una consigna');
              cN.U_AG.proponiendo = true; cN.U_AG.propArchivos = [];
              setE({ 'ag-p-consigna': 'Otra', 'ag-p-titulo': '', 'ag-p-formato': 'carrusel', 'ag-p-postura': '', 'ag-p-refs': '', 'ag-p-links': '', 'ag-p-b-mensaje': '', 'ag-p-b-publico': '', 'ag-p-b-tipo': '', 'ag-p-b-cta': '' });
              llamN.length = 0; await clicN({ ag: 'proponer-enviar' });
              check('UI · sin tocar el brief, «Proponer» no manda la clave «brief» (una idea sin brief viaja igual que antes)', llamN.some((x) => x.ruta === '/api/agencia/proponer') && !('brief' in llamN.find((x) => x.ruta === '/api/agencia/proponer').cuerpo));
              Object.keys(elsN).forEach((k) => { delete elsN[k]; }); cN.U_AG.proponiendo = false; cN.U_AG.propArchivos = []; cN.U_AG.propQue = {};
              check('UI · fuente: el brief se edita con cambios.brief, la dirección con «entendi» y lo nuevo no desborda a 375 px (min-width:0, botones de 40 px)', /cambios: \{ brief \}/.test(srcN) && /entendi: \$\('dr-entendi'\)\.value/.test(srcN) && /\.ag-avisos > summary \{[^}]*min-height:40px/.test(srcN) && /\.ag-brief \{[^}]*min-width:0/.test(srcN) && /#ag-prop \.ag-cap-q input \{[^}]*max-width:100%/.test(srcN));
            }
            /* Director, aprendizaje y molde en el editor (2026-12-10) */
            { const dirUI = { sentido: 'Sentido <b>x</b> del director', tono: 'Directo', serie: 'BAJO LA LUPA', pie: 'Fase regular · 31 PJ', arco: [{ n: 1, molde: 'duelo', para: 'comparar <i>' }, { n: 2, molde: 'barras', para: 'el error' }] };
              const placasM = [{ n: 1, rol: 'gancho', molde: 'duelo', clave: 'tira "x"', titulo: 'T1', texto: 'x1' }, { n: 2, rol: 'dolor', titulo: 'T2', texto: 'x2' }, { n: 3, rol: 'cierre', titulo: 'T3', texto: 'x3' }];
              const hD = pinta(ideaUI({ datos: Object.assign({}, ideaUI().datos, { direccion: dirUI, placas: placasM }), ajustesAutomaticos: ['La placa 2 <pasó> a captura'] }));
              check('UI · tarjeta «Director»: sentido, tono, serie, pie y arco (n · molde · para), todo escapado, con botón de editar', /class="ag-dir"/.test(hD) && /Sentido &lt;b&gt;x&lt;\/b&gt; del director/.test(hD) && /Tono: Directo/.test(hD) && /Serie: BAJO LA LUPA/.test(hD) && /Pie: Fase regular · 31 PJ/.test(hD) && /<li>1 · duelo · comparar &lt;i&gt;<\/li>/.test(hD) && /data-ag="dir-editar"/.test(hD) && !/<b>x<\/b> del/.test(hD));
              check('UI · el editor de placas muestra el molde de cada placa y la palabra clave escapada (y «texto» por defecto)', /ag-molde">duelo</.test(hD) && /ag-molde">texto</.test(hD) && /id="ag-pk-2026-12-09-p1-1"[^>]*value="tira &quot;x&quot;"/.test(hD));
              check('UI · el ajuste automático se muestra como nota chica, escapada', /class="ag-ajuste">Ajuste automático: La placa 2 &lt;pasó&gt; a captura/.test(hD));
              check('UI · la tarjeta del Director no se ofrece sin dirección, ni el botón de editar en una idea aprobada', !/class="ag-dir"/.test(pinta(ideaUI())) && !/data-ag="dir-editar"/.test(pintaVista(ideaUI({ estado: 'aprobada', datos: Object.assign({}, ideaUI().datos, { direccion: dirUI }) }), 'aprobadas')));
              const hApr = pinta(ideaUI(), { aprendizaje: { correcciones: 5, descartes: 2, aprobadas: 1, pendientes: 1, nuevasDesdeDestilacion: 4, propuestas: [{ id: 'a-1', texto: 'Regla <script>x</script>', porQue: 'por "qué"', evidencia: 'ev', estado: 'pendiente' }] } });
              check('UI · panel «Aprendizaje»: conteo de correcciones nuevas, botón «Aprender de lo corregido» y propuestas con Aceptar y Rechazar, escapado', /4 novedades/.test(hApr) && /data-ag="aprender"/.test(hApr) && /Aprender de lo corregido/.test(hApr) && /data-ag="apr-aceptar" data-id="a-1"/.test(hApr) && /data-ag="apr-rechazar" data-id="a-1"/.test(hApr) && /Regla &lt;script&gt;x&lt;\/script&gt;/.test(hApr) && !/<script>x/.test(hApr));
              check('UI · sin datos de aprendizaje el panel igual se pinta (servidor viejo) y con un trabajo «aprender» corriendo el botón queda apagado', /data-ag="aprender"/.test(pinta(ideaUI())) && /data-ag="aprender" disabled/.test(pinta(ideaUI(), { trabajos: [{ id: 'ta', tipo: 'aprender', estado: 'corriendo', idea: null, inicio: '2026-12-10T10:00:00Z' }] })));
              check('UI · fuente: el diálogo de dirección edita con cambios.direccion, usa las rutas de aprender y las nuevas clases no desbordan, con botones de 40 px', /cambios: \{ direccion \}/.test(srcN) && /\/api\/agencia\/aprender\/decidir/.test(srcN) && /\.ag-dir \{[^}]*min-width:0[^}]*overflow-wrap:anywhere/.test(srcN) && /\.ag-dir button \{[^}]*min-height:40px/.test(srcN));
              { const dirOc = { sentido: 'S', tono: 'T', serie: 'BAJO LA LUPA', pie: 'P', arco: [] };
                const datosOc = Object.assign({}, ideaUI().datos, { direccion: dirOc, placas: placasM });
                const ocupada = { trabajos: [{ id: 'tb', tipo: 'borrador', estado: 'corriendo', idea: '2026-12-09-p1', inicio: '2026-12-10T10:00:00Z' }] };
                const hOc = pinta(ideaUI({ datos: datosOc }), ocupada), hLi = pinta(ideaUI({ datos: datosOc }));
                const dis = (h, a) => new RegExp('<button[^>]*data-ag="' + a + '"[^>]*\\sdisabled[\\s>][^>]*title="[^"]+"').test(h) || new RegExp('<button[^>]*\\sdisabled\\s[^>]*data-ag="' + a + '"').test(h);
                check('UI · con una tarea pesada en la idea, «Editar la dirección» y «Modificar» salen con disabled REAL y el motivo en el title', dis(hOc, 'dir-editar') && dis(hOc, 'editar') && /title="Hay una tarea corriendo en esta idea/.test(hOc));
                check('UI · con una tarea pesada, los campos del editor de placas y «Guardar la placa» salen disabled; sin tarea no hay ningún disabled en ellos', /<input id="ag-pt-2026-12-09-p1-1" data-ped="1" disabled/.test(hOc) && /<input id="ag-pk-2026-12-09-p1-1" data-ped="1" disabled/.test(hOc) && /<textarea id="ag-px-2026-12-09-p1-1" data-ped="1" disabled/.test(hOc) && /data-ag="placa-guardar"[^>]*\sdisabled/.test(hOc) &&
                  !/<input id="ag-pt-2026-12-09-p1-1"[^>]*disabled/.test(hLi) && !dis(hLi, 'placa-guardar') && !dis(hLi, 'dir-editar') && !dis(hLi, 'editar'));
                check('UI · «Aprender» sale disabled REAL (con motivo) mientras se destila, y habilitado si no', /data-ag="aprender" disabled title="Ya se está destilando/.test(pinta(ideaUI(), { trabajos: [{ id: 'ta', tipo: 'aprender', estado: 'corriendo', idea: null, inicio: '2026-12-10T10:00:00Z' }] })) && !/data-ag="aprender"[^>]*disabled/.test(pinta(ideaUI()))); } }
            check('UI · la tabla de trabajos rotula el tipo «control» como «Control» (no «Agente»)', /<b>Control<\/b>/.test(pinta(ideaUI(), { trabajos: [{ id: 'tc', tipo: 'control', estado: 'listo', idea: '2026-12-09-p1', inicio: '2026-12-09T10:00:00Z' }] })));
            /* data-ped por comportamiento: el campo tocado sobrevive al repintado y el que no se tocó toma el valor nuevo del servidor */
            { const tocado = { id: 'ag-pt-x-1', value: 'tipeado por mí', defaultValue: 'orig' }, intacto = { id: 'ag-pt-x-2', value: 'viejo', defaultValue: 'viejo' };
              const qsAntes = docN.querySelectorAll; docN.querySelectorAll = (q) => (/data-ped/.test(q) ? [tocado, intacto] : []);
              elsN['ag-pt-x-1'] = { value: 'orig-nuevo-servidor' }; elsN['ag-pt-x-2'] = { value: 'NUEVO DEL SERVIDOR' };
              cN.U_AG.htmlPrevio = null; cN.U_AG.est = estUI(ideaUI()); cN.U_pintar();
              check('UI · repintar: el campo del editor que el usuario tocó conserva lo tipeado y el que no se tocó toma el valor nuevo del servidor', elsN['ag-pt-x-1'].value === 'tipeado por mí' && elsN['ag-pt-x-2'].value === 'NUEVO DEL SERVIDOR');
              docN.querySelectorAll = qsAntes; delete elsN['ag-pt-x-1']; delete elsN['ag-pt-x-2']; }
            check('UI · fuente: sin eval ni fetch nuevos, solo rutas /api/agencia/*, y el iframe nunca lleva allow-scripts', !/\beval\(|new Function/.test(srcN) && (srcN.match(/\bfetch\(/g) || []).length === 1 && !/allow-scripts/.test(srcN) && (srcN.match(/'\/api\/[^']*'/g) || []).every((x) => /^'\/api\/agencia/.test(x)));
          }
        }
        check('UI: fuente · el CSS de las referencias no desborda a 375 px (min-width:0, flex-wrap, miniaturas con max-width) y los botones y campos miden 40 px', /\.ag-ref \{[^}]*flex-wrap:wrap[^}]*min-width:0/.test(srcUi) && /\.ag-th \{[^}]*max-width:100%/.test(srcUi) && /\.ag-ref-inf \{[^}]*min-width:0/.test(srcUi) && /\.ag-ref button[^{]*\{[^}]*min-height:40px/.test(srcUi) && /\.ag-linkrow input[^{]*\{[^}]*min-height:40px/.test(srcUi) && /\.ag-video video \{[^}]*max-width:100%/.test(srcUi));
      }
      }
    } finally {
      if (envPrevio === undefined) delete process.env.AGENCIA_DATOS; else process.env.AGENCIA_DATOS = envPrevio;
      if (estiloPrevio === undefined) delete process.env.AGENCIA_ESTILO; else process.env.AGENCIA_ESTILO = estiloPrevio;
      HERMETICAS.forEach((k, n) => { if (hermPrevio[n] === undefined) delete process.env[k]; else process.env[k] = hermPrevio[n]; });
      delete require.cache[rutaMod];
      fsx.rmSync(dirA, { recursive: true, force: true });
    }
  }

  fsx.rmSync(DATOS_TMP, { recursive: true, force: true });
  console.log(NL + (fail ? '✗ HAY FALLAS' : '✓ TODO OK') + '   ' + ok + ' pasaron, ' + fail + ' fallaron');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
