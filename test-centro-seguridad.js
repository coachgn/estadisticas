'use strict';
/* test-centro-seguridad.js · las guardas del Centro de Mando: Host/Origin, el entorno de los hijos, los permisos de los agentes,
   el anonimato al aprobar y el push de Canva. Ni red, ni git, ni `claude`, ni datos reales: todo a carpetas temporales. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-cm-seg-'));
process.env.AGENCIA_DATOS = path.join(tmp, 'vigilancia');
process.env.CENTRO_MANDO_DATOS = tmp;
process.env.AGENCIA_SIN_AISLAR = '1';
process.env.PDF_PUERTO = '9341';
const SEG = require('./centro-mando/seguridad.js');
const AG = require('./centro-mando/agencia.js');
const M = require('./centro-mando/motor.js');
const C = require('./centro-mando/canva.js');
const S = require('./centro-mando/servidor.js');

let pasan = 0, fallan = 0;
function check(n, c) { if (c) pasan++; else { fallan++; console.log('  ✗ ' + n); } }
const falla = async (f) => { try { await f(); return null; } catch (e) { return e.message; } };

(async () => {
  // 1 · Host y Origin
  for (const h of ['127.0.0.1:8770', 'localhost', 'localhost:8770', '[::1]:8770', 'pc', 'PC:8770', 'pc.tail1234.ts.net', '100.64.1.2']) check('host permitido: ' + h, SEG.hostPermitido(h));
  for (const h of ['evil.com:8770', 'ts.net.evil.com', 'a.ts.net.evil.com:8770', '127.0.0.1.evil.com', 'localhost.evil.com', 'pc.tail1234.ts.net@evil.com', '', undefined]) check('host rechazado: ' + h, !SEG.hostPermitido(h));
  check('CENTRO_MANDO_HOSTS suma nombres', SEG.hostPermitido('mando.casa.lan:8770', 'otro.x, mando.casa.lan') && !SEG.hostPermitido('mando.casa.lan', ''));
  const r = (m, ruta, h) => SEG.motivoDeRechazo(m, ruta, Object.assign({ host: '127.0.0.1:8770' }, h));
  check('POST del propio front pasa', r('POST', '/api/aprobar', { origin: 'http://127.0.0.1:8770', 'sec-fetch-site': 'same-origin' }) === null);
  check('POST por Tailscale (https, sin puerto) pasa', SEG.motivoDeRechazo('POST', '/api/aprobar', { host: 'pc.tail1234.ts.net', origin: 'https://pc.tail1234.ts.net' }) === null);
  check('POST sin Origin ni Sec-Fetch-Site (curl) pasa', r('POST', '/api/aprobar', {}) === null);
  check('POST con otro Origin, con Origin null o con otro puerto se rechaza', !!r('POST', '/api/aprobar', { origin: 'https://evil.com' }) && !!r('POST', '/api/aprobar', { origin: 'null' }) && !!r('POST', '/api/x', { origin: 'http://127.0.0.1:9999' }));
  check('/api desde otro sitio se rechaza, también en GET y en mayúsculas', !!r('GET', '/api/mesa', { 'sec-fetch-site': 'cross-site' }) && !!r('GET', '/API/mesa', { 'sec-fetch-site': 'cross-site' }));
  check('la página y sus imágenes no miran Sec-Fetch-Site (la pieza aislada pide imágenes)', r('GET', '/agencia/referencias/a/b.png', { 'sec-fetch-site': 'cross-site' }) === null);
  const srv = await new Promise((ok) => { const s = S.app().listen(0, '127.0.0.1', () => ok(s)); });
  const pedir = (metodo, ruta, headers) => new Promise((ok) => {
    const q = http.request({ host: '127.0.0.1', port: srv.address().port, method: metodo, path: ruta, headers }, (res) => { res.resume(); res.on('end', () => ok(res)); });
    q.end();
  });
  check('servidor: Host ajeno → 403', (await pedir('GET', '/', { host: 'evil.com:8770' })).statusCode === 403);
  check('servidor: el pedido propio → 200', (await pedir('GET', '/', {})).statusCode === 200);
  check('servidor: POST con Origin ajeno → 403 antes de la ruta', (await pedir('POST', '/api/agencia/accion', { origin: 'https://evil.com' })).statusCode === 403);
  const piezas = path.join(tmp, 'vigilancia', 'agencia', 'piezas', 'x1');
  fs.mkdirSync(piezas, { recursive: true });
  fs.writeFileSync(path.join(piezas, 'carrusel.html'), '<p>x</p>');
  fs.writeFileSync(path.join(piezas, 'copy.md'), 'x');
  const h = (await pedir('GET', '/agencia/piezas/x1/carrusel.html', {})).headers, m = (await pedir('GET', '/agencia/piezas/x1/copy.md', {})).headers;
  check('la pieza HTML sale en una caja opaca y sin sniff', h['content-security-policy'] === 'sandbox allow-scripts allow-popups' && h['x-content-type-options'] === 'nosniff' && !m['content-security-policy']);
  srv.close();

  // 2 · el entorno de los hijos
  const env = { PATH: 'p', USERPROFILE: 'u', APPDATA: 'a', MOTORSTATS_X: '1', AGENCIA_CEREBRO: 'c', JWT_SECRET: 's', KV_REST_API_TOKEN: 't', UPSTASH_REDIS_REST_URL: 'u', GOOGLE_PRIVATE_KEY: 'k', GOOGLE_CLIENT_EMAIL: 'e', SMTP_PASS: 'p', CANVA_CLIENT_ID: 'i', ANTHROPIC_API_KEY: 'k', SHEET_ID: 's', CRON_SECRET: 's', AGENDA_URL: 'u', CLAUDE_CODE_SESSION_ID: 'x' };
  check('el agente arranca sin secretos ni sesión heredada', Object.keys(AG.entornoLimpio(env)).sort().join(',') === 'AGENCIA_CEREBRO,APPDATA,MOTORSTATS_X,PATH,USERPROFILE');
  check('la redacción conserva sus credenciales de Claude', SEG.sinSecretos(env, ['ANTHROPIC_API_KEY']).ANTHROPIC_API_KEY === 'k' && !SEG.sinSecretos(env, ['ANTHROPIC_API_KEY']).JWT_SECRET);

  // 3 y 4 · los argumentos
  const capturadas = [];
  const val = (a, f) => a[a.indexOf(f) + 1];
  const a = AG.argumentosClaude({ extra: AG.CONSULTA }, 'linux', false), neg = val(a, '--disallowedTools').split(',');
  check('deniega leer credenciales en todo el disco y en el cwd', ['Read(//**/.env)', 'Read(//**/.env.*)', 'Read(**/.env)', 'Read(//**/.canva-token.json)', 'Read(//**/*.local.json)'].every((x) => neg.includes(x)));
  const abs = SEG.rutaDeRegla(path.join(__dirname));
  check('deniega editar el código y la cola, relativo y absoluto', ['centro-mando', 'server', 'js', '.github', '.claude', 'contenido/vigilancia/automatizacion', 'contenido/centro-mando'].every((d) => neg.includes('Edit(' + d + '/**)') && neg.includes('Edit(' + abs + '/' + d + '/**)')));
  check('no deniega lo que los agentes escriben', !neg.some((x) => /^Edit\(.*(vigilancia\/(\*\*|agencia)|memoria)/.test(x)));
  check('ruta de Windows → //c/...', SEG.rutaDeRegla('C:\\a\\b') === '//c/a/b' && SEG.rutaDeRegla('/home/x') === '//home/x');
  const w = AG.argumentosClaude({ extra: AG.CONSULTA, dirsExtra: ['C:/x/cerebro', 'C:/x/herramientas', 'C:/x/ingesta', 'C:/x/motor'] }, 'win32', true);
  check('en win32 va entre comillas y la línea entra en cmd.exe', /^".*"$/.test(val(w, '--disallowedTools')) && w.join(' ').length < 7500);

  // el corredor reemplazado: qué herramientas lleva cada tarea
  AG.corredor.fn = (prompt, op) => { capturadas.push({ prompt, op }); };
  AG.proponer({ consigna: 'una idea', formato: 'carrusel' });
  const id = AG.banco().ideas[0].id;
  AG.armarBorrador({ id });
  const borr = capturadas[capturadas.length - 1];
  const sinNodeConWeb = (op) => { const l = val(AG.argumentosClaude(op, 'linux', false), '--allowedTools').split(','); return !(l.includes('Bash(node:*)') && (l.includes('WebSearch') || l.includes('WebFetch'))); };
  check('borrador: la web sí, node a secas no', sinNodeConWeb(borr.op) && val(AG.argumentosClaude(borr.op, 'linux', false), '--allowedTools').includes('Bash(node centro-mando/consultar.js:*)'));
  const src = fs.readFileSync(path.join(__dirname, 'centro-mando', 'agencia.js'), 'utf8');
  check('puertas lleva la misma lista acotada', /tipo: 'puertas', extra: CONSULTA,/.test(src));
  const video = { sinWeb: true, extra: AG.PRODUCCION_VIDEO };
  check('video: node sin web, y la web negada', /tipo: 'producir-video', sinWeb: true,/.test(src) && sinNodeConWeb(video) && val(AG.argumentosClaude(video, 'linux', false), '--disallowedTools').split(',').includes('WebFetch'));
check('toda corrida con node libre va sin web (ninguna se escapa)', src.split('\n').filter((x) => /corredor\.fn\(/.test(x) && /extra: PRODUCCION/.test(x)).every((x) => /sinWeb: true/.test(x)));

  // tope de corridas (y lo que lanza no se queda con el lugar)
  AG.corredor.fn = () => { throw new Error('no arrancó'); };
  for (let k = 0; k < 3; k++) await falla(() => AG.hablarConAgente({ agente: 'mkt-cmo', texto: 'rompe' }));
  check('un trabajo que lanza queda cerrado con su error', AG.estado().trabajos.every((t) => t.tipo !== 'agente' || (t.estado === 'error' && t.error === 'no arrancó')));
  AG.corredor.fn = (prompt, op) => { capturadas.push({ prompt, op }); };
  AG.hablarConAgente({ agente: 'mkt-cmo', texto: 'uno' });
  AG.hablarConAgente({ agente: 'mkt-cmo', texto: 'dos' });
  AG.proponer({ consigna: 'otra idea', formato: 'carrusel' });
  const id2 = AG.banco().ideas.find((x) => x.id !== id).id;
  const completa = path.join(tmp, 'vigilancia', 'agencia', 'banco.json');
  const bj = JSON.parse(fs.readFileSync(completa, 'utf8'));
  Object.assign(bj.ideas.find((x) => x.id === id2).datos, { gancho: 'G', dolor: 'D', dato: 'DA', lectura: 'L', limite: 'LI', ejercicio: { descripcion: 'd' }, placas: [1, 2, 3, 4, 5].map((n) => ({ n, titulo: 'T' + n, texto: 'x' })) });
  fs.writeFileSync(completa, JSON.stringify(bj));
  check('sin lugar, las puertas no cambian la idea', /3 tareas corriendo/.test(await falla(() => AG.puertas({ id: id2 })) || '') && AG.banco().ideas.find((x) => x.id === id2).estado === 'nueva');
  check('la cuarta corrida simultánea se rechaza', /3 tareas corriendo/.test(await falla(() => AG.hablarConAgente({ agente: 'mkt-cmo', texto: 'tres' })) || ''));

  const den = (op) => val(AG.argumentosClaude(op, 'linux', false), '--disallowedTools').split(',');
  check('toda corrida niega git que escribe, pip y PowerShell', [{}, video].every((op) => ['Bash(git push:*)', 'Bash(git commit:*)', 'Bash(git add:*)', 'Bash(git rm:*)', 'Bash(git reset:*)', 'Bash(git checkout:*)', 'Bash(pip:*)', 'PowerShell'].every((x) => den(op).includes(x))));
  check('sin node libre se niega node -e y --eval; con node libre no', den({ extra: AG.CONSULTA }).includes('Bash(node -e:*)') && den({}).includes('Bash(node --eval:*)') && !den(video).includes('Bash(node -e:*)'));
  check('python: negado donde se navega, libre para los scripts del video', den({ extra: AG.CONSULTA }).includes('Bash(python:*)') && !den(video).includes('Bash(python:*)'));
  check('tiempo máximo: el motivo lo dice y la rutina tiene tope de 60 min', /if \(vencida\) return fin\(VENCIDA/.test(src) && /60 \* 60 \* 1000\)/.test(src));
  const ui2 = fs.readFileSync(path.join(__dirname, 'centro-mando', 'agencia-ui.js'), 'utf8');
  check('la UI no lista el ejercicio si la idea no lo lleva, y .ag-cambios tiene estilo', /cambiosDe\(n\.cambios, conEjercicio\(i\)\)/.test(ui2) && /if \(conEj && c\.ejercicio/.test(ui2) && /\.ag-cambios \{[^}]*var\(--borde\)/.test(ui2));

  // 5 · la regla viaja en lo que se escribe en el stdin
  check('la regla de dato va delante de todo prompt', AG.promptFinal('X') === AG.REGLA_DATO + '\n\nX' && /proc\.stdin\.write\(promptFinal\(prompt\)\)/.test(src));

  // 6 · la ficha
  check('ficha válida', AG.fichaValida('contenido/memoria/fichas/2026-12-27_agencia_x.md'));
  for (const f of ['contenido/memoria/fichas/../../server/x.md', 'server/.env', 'contenido/memoria/fichas/a/b.md', 'C:/x.md', 'contenido/memoria/fichas/..md/..', 5]) check('ficha rechazada: ' + f, !AG.fichaValida(f));

  // 9 y 10 · motor
  const t0 = Date.now();
  M.ganchos('t', 'd', ['¿'.repeat(200000)]);
  check('un guion lleno de ¿ no traba el servidor', Date.now() - t0 < 2000);
  check('formato y estilo no se cuelan por el prototipo', !M.normalizarRegistro({ pieza: 'X', formato: 'constructor', alcance: 1 }).ok);
  const prop = { id: 'LAB-X', ok: true, titulo: 'T', dato: 'D', guion: [], ganchos: [], muestra: { filasDelGrupo: '<b>9</b>' },
    datos: { filas: [{ puesto: 1, jugador: 'J', texto: { x: '1' } }], columnas: [{ id: 'x', label: 'X' }], cruce: { n: '<img src=x onerror=1>', labelB: 'b', medianaB: 1 } } };
  const html = M.placasHtml(prop, 'g', '');
  check('cz.n y total salen escapados', !html.includes('<img src=x') && html.includes('&lt;img src=x') && !html.includes('<b>9</b>'));

  // 11 · aprobar en una liga sin nombres
  const idx = { liga: { jugadores: [{ NOMBRES: 'PEREZ, JUAN' }], jugadorPartidos: new Map() }, lista: () => [{ nombre: 'CLUB SECRETO', clave: 'CLUB SECRETO' }] };
  const deps = { indice: async () => idx };
  check('liga sin nombres: una propuesta que nombra frena', !!(await falla(() => S.verificarAprobacion({ liga: 'lnb-unica', propuesta: { titulo: 'vs Club Secreto' } }, deps))));
  check('el contexto escrito a mano no se verifica', (await falla(() => S.verificarAprobacion({ liga: 'lnb-unica', propuesta: { titulo: 'ok' }, contexto: 'vs Club Secreto' }, deps))) === null);
  check('sin libro no frena: aprueba con aviso', /No pude leer el libro/.test(await S.verificarAprobacion({ liga: 'lnb-unica', propuesta: {} }, { indice: async () => { throw new Error('sin red'); } })));
  check('manda la liga de la pieza, y si contradice al pedido se rechaza', !!(await falla(() => S.verificarAprobacion({ meta: { liga: 'lnb', zonaId: 'unica' }, propuesta: { titulo: 'Club Secreto' } }, deps))) && /volvé a generarla/.test(await falla(() => S.verificarAprobacion({ liga: 'apb-a', meta: { liga: 'lnb', zonaId: 'unica' }, propuesta: {} }, deps)) || ''));
  const front = fs.readFileSync(path.join(__dirname, 'centro-mando', 'index.html'), 'utf8');
  check('el front manda la liga de la pieza y limpia las propuestas al cambiar de zona', /liga: meta\.liga \+ '-' \+ meta\.zonaId, meta \}/.test(front) && /turnoM\+\+; META_M = null; \$\('propuestas'\)\.innerHTML = ''/.test(front));
  check('liga sin nombres: lo anónimo pasa', (await falla(() => S.verificarAprobacion({ liga: 'lnb-unica', propuesta: { titulo: 'Equipo A' } }, deps))) === null);
  check('una liga desconocida se rechaza', !!(await falla(() => S.verificarAprobacion({ liga: 'inventada', propuesta: {} }, deps))));
  check('APdeB va con nombres: no se lee el libro', (await falla(() => S.verificarAprobacion({ liga: 'apb-a', propuesta: { titulo: 'CLUB SECRETO' } }, { indice: async () => { throw new Error('no'); } }))) === null);

  // 13 · el push
  const git = (sinSubir, tocados, ops) => (x) => {
    ops.push(x[0]);
    if (x[0] === 'rev-parse') return 'main';
    if (x[0] === 'rev-list') return x[2] === 'origin/main..HEAD' ? String(sinSubir) : '0';
    return x[0] === 'log' ? tocados : '';
  };
  let ops = [];
  check('con commits ajenos sin subir no se publica', /sin subir/.test(await falla(() => C.publicarCarpeta(git(1, 'placas-tmp/a.pdf\njs/x.js', ops), 'm')) || '') && !ops.includes('push') && !ops.includes('commit'));
  ops = [];
  check('el commit propio que no salió se sube', C.publicarCarpeta(git(1, 'placas-tmp/a.pdf', ops), 'm') === true && ops.includes('push'));

  const dir = path.join(tmp, 'centro-mando');
  fs.mkdirSync(dir, { recursive: true });
  const ajeno = path.join(tmp, 'ajeno.html');
  fs.writeFileSync(ajeno, 'x');
  const cfg = { clientId: 'c', clientSecret: 's', tokenArchivo: path.join(tmp, 'token.json'), pages: 'https://ej/', esperaPagesMs: 0 };
  fs.writeFileSync(cfg.tokenArchivo, JSON.stringify({ refresh_token: 'r', access_token: 'a', expira: Date.now() + 3600000 }));
  const cola = { pendientes: [{ pieza: 'P', estado: 'pendiente', html: ajeno }] };
  ops = [];
  await C.importar({}, { config: cfg, raiz: tmp, git: git(0, '', ops), cola, guardarCola: () => {}, log: () => {}, pdfDe: async () => ({ pdf: Buffer.from('%PDF') }) });
  check('un HTML fuera de contenido/centro-mando no se publica', cola.pendientes[0].estado === 'error' && !ops.includes('push'));
  const item = { pieza: 'P', estado: 'importada', html: path.join(dir, 'a.html'), publicado: { url: 'u' } };
  const deps2 = { config: cfg, raiz: tmp, cola: { pendientes: [item] }, guardarCola: () => {}, log: () => {} };
  const roto = (x) => { if (x[0] === 'push') throw new Error('sin red'); if (x[0] === 'rev-parse') return 'main'; if (x[0] === 'rev-list') return '0'; return x[0] === 'diff' ? 'placas-tmp/a.pdf' : ''; };
  check('si el push de la limpieza falla, no queda marcada como retirada', !!(await falla(() => C.importar({}, Object.assign({ git: roto }, deps2)))) && !item.publicado.retirado);
  ops = [];
  await C.importar({}, Object.assign({ git: git(1, 'placas-tmp/a.pdf', ops) }, deps2));
  check('la corrida siguiente la sube y recién ahí la marca', ops.includes('push') && !!item.publicado.retirado);

  // 14 · se ve lo que se va a aplicar
  const ui = fs.readFileSync(path.join(__dirname, 'centro-mando', 'agencia-ui.js'), 'utf8');
  check('la UI muestra campos y valores con esc()', /cambiosDe\(n\.cambios, conEjercicio\(i\)\) \+ '<div class="ag-btns">/.test(ui) && /esc\(String\(v\)\)/.test(ui));

  /* El PDF no se cuelga si las tipografías no contestan. Por diseño tarda
     hasta 18 s (10 de carga + 8 de fuentes): 35 deja margen a una PC cargada. */
  const mudo = http.createServer(() => { /* nunca contesta */ });
  await new Promise((ok) => mudo.listen(0, '127.0.0.1', ok));
  const P = require('./centro-mando/pdf.js');
  let chrome = null;
  try { chrome = await P.abrirChrome(); }
  catch (e) { if (!/No encontré Chrome/.test(e.message)) throw e; console.log('  (sin Chrome: se saltea la prueba del PDF)'); }
  if (chrome) {
    const pieza = path.join(tmp, 'colgada.html');
    fs.writeFileSync(pieza, '<!doctype html><style>@import url("http://127.0.0.1:' + mudo.address().port + '/f.css");section{width:400px;height:500px}</style><section data-document-role="page">hola</section>');
    const desde = Date.now();
    let pdf = null, error = null;
    try { pdf = await P.pdfDe(chrome, pieza); } catch (e) { error = e.message; } finally { chrome.cerrar(); }
    check('PDF con la red muda: termina solo (hasta 35 s) (' + (error || Math.round((Date.now() - desde) / 1000) + ' s') + ')', !!pdf && pdf.placas === 1 && pdf.fuentesListas === false && Date.now() - desde < 35000);
  }
  mudo.closeAllConnections(); mudo.close();

  console.log('\n  test-centro-seguridad · ' + pasan + ' pasan · ' + fallan + ' fallan');
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* queda en temp */ }
  process.exit(fallan ? 1 : 0);
})();
