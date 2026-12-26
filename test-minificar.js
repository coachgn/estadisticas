/* =====================================================================
   test-minificar.js · `minificar-sitio.js`, lo que de verdad se publica

     node test-minificar.js

   Necesita esbuild 0.28.2, que NO es dependencia del repo (lo instala el
   workflow de Pages). Sin él se SALTEA, con aviso:
     npm install --no-save --prefix <carpeta-fuera-del-repo> esbuild@0.28.2
     NODE_PATH=<carpeta-fuera-del-repo>/node_modules node test-minificar.js
   ===================================================================== */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const zlib = require('zlib');

let ok = 0, mal = 0;
function check(n, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + n); }
  else { mal++; console.log('  ✗ ' + n + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}

/* El workflow se controla siempre, haya esbuild o no. */
const YML = fs.readFileSync('.github/workflows/pages.yml', 'utf8');
check('el workflow fija esbuild 0.28.2', /esbuild@0\.28\.2\b/.test(YML));
check('y en CI prueba antes de minificar, sin permitir el salteo',
  YML.indexOf('EXIGIR_ESBUILD=1 node test-minificar.js') > YML.indexOf('esbuild@0.28.2')
  && YML.indexOf('EXIGIR_ESBUILD=1 node test-minificar.js') < YML.indexOf('node minificar-sitio.js _site'));
check('minifica después de armar _site', YML.indexOf('node minificar-sitio.js _site') > YML.indexOf('Armar _site'));
check('y el control de archivos internos corre después de minificar',
  YML.indexOf('Hay archivos internos') > YML.indexOf('node minificar-sitio.js _site'));
check('lo indispensable se sigue controlando', /FALTA \$f en _site/.test(YML));
check('minificar-sitio.js no se publica', !/ARCHIVOS="[^"]*minificar/.test(YML));

let esbuild = null;
try { esbuild = require('esbuild'); } catch (e) { /* se avisa abajo */ }
if (!esbuild && process.env.EXIGIR_ESBUILD) check('esbuild está instalado (EXIGIR_ESBUILD)', false);
if (!esbuild) {
  console.log('\n  SALTADO · esbuild no está instalado: no se probó la minificación (ver la cabecera de este archivo).');
  console.log((mal ? '✗ HAY FALLAS · ' : '✓ TODO OK · ') + ok + ' pasaron, ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
}

const M = require('./minificar-sitio.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sgadd-min-'));
try {
  fs.cpSync('js', path.join(tmp, 'js'), { recursive: true });
  ['index.html', 'encuesta.html', 'sgadd.css', 'sw.js'].forEach((f) => fs.copyFileSync(f, path.join(tmp, f)));
  const listos = M.minificarSitio(tmp, esbuild);
  const gz = (t) => zlib.gzipSync(t, { level: 9 }).length;
  const total = (k, filtro) => listos.filter((x) => filtro(x.p)).reduce((a, x) => a + gz(x[k]), 0);
  const esJs = (p) => p.endsWith('.js'), esHtml = (p) => p.endsWith('.html');
  console.log('  · JS gzip ' + total('antes', esJs) + ' -> ' + total('despues', esJs)
    + ' · HTML ' + total('antes', esHtml) + ' -> ' + total('despues', esHtml)
    + ' · CSS ' + total('antes', (p) => p.endsWith('.css')) + ' -> ' + total('despues', (p) => p.endsWith('.css')));
  check('el JS publicado (gzip) queda por debajo de 3/4 del original', total('despues', esJs) < total('antes', esJs) * 0.75);

  const fallan = listos.filter((x) => esJs(x.p)).filter((x) => {
    try { execFileSync(process.execPath, ['--check', x.p], { stdio: 'pipe' }); return false; } catch (e) { return true; }
  }).map((x) => path.basename(x.p));
  check('node --check pasa en todos', fallan.length === 0, fallan);

  /* Lo que exporta cada módulo, igual antes y después. Los que tocan el
     navegador al cargar no se pueden requerir ni antes: se comparan igual. */
  const forma = (p) => {
    try {
      const m = require(path.resolve(p));
      return (typeof m) + ':' + (m && typeof m === 'object' ? Object.keys(m).sort().join(',') : '');
    } catch (e) { return 'no-carga'; }
  };
  const distintos = fs.readdirSync('js').filter((f) => forma('js/' + f) !== forma(path.join(tmp, 'js', f)));
  check('cada módulo exporta lo mismo', distintos.length === 0, distintos);

  /* LOS NOMBRES DE NIVEL SUPERIOR: los usan los handlers inline y los otros
     módulos. Se buscan los declarados en el fuente dentro de la salida. */
  const perdidos = [];
  const nombres = (s) => {
    const out = [];
    const re = /^(?:const|let|var|async function|function)\s+([A-Za-z_$][\w$]*)/gm;
    let m;
    while ((m = re.exec(s))) out.push(m[1]);
    return out;
  };
  const globales = (codigo) => {
    /* Se le pregunta al motor: compilado como script, cada nombre tiene que
       seguir declarado en el nivel superior. */
    return (n) => {
      try { new vm.Script(codigo + '\n;let ' + n + ';'); return false; } catch (e) { return /already been declared/.test(e.message); }
    };
  };
  listos.filter((x) => esJs(x.p)).forEach((x) => {
    const esta = globales(x.despues);
    nombres(x.antes).filter((n) => !esta(n)).forEach((n) => perdidos.push(path.basename(x.p) + ':' + n));
  });
  check('ningún nombre global de nivel superior se renombró', perdidos.length === 0, perdidos.slice(0, 8));

  const inline = (html) => (html.replace(/<!--[\s\S]*?-->/g, '').match(/<script>[\s\S]*?<\/script>/g) || [])
    .map((s) => s.slice(8, -9)).join('\n;\n');
  const pag = listos.find((x) => x.p.endsWith('index.html'));
  const enPag = globales(inline(pag.despues));
  const faltan = nombres(inline(pag.antes)).filter((n) => !enPag(n));
  check('tampoco los del <script> inline de index.html', faltan.length === 0, faltan);
  check('index.html queda sin comentarios HTML fuera de script/style',
    !/<!--/.test(pag.despues.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '')));
  check('los <script> con src y los diferidos quedan intactos',
    (pag.antes.match(/<script[^>]*\ssrc="[^"]*"[^>]*><\/script>/g) || [])
      .every((t) => pag.despues.indexOf(t) !== -1));
  /* La CSP la pone el primer <script> inline: se ejecutan el original y el
     minificado, y tienen que dejar la misma política. */
  const csp = (html) => {
    const cuerpo = (/<script>([\s\S]*?)<\/script>/.exec(html.replace(/<!--[\s\S]*?-->/g, '')) || [])[1] || '';
    const agregadas = [];
    vm.runInNewContext(cuerpo, { document: {
      createElement: () => ({}), head: { appendChild: (n) => agregadas.push(n) },
    } });
    const m = agregadas[0] || {};
    return m.httpEquiv === 'Content-Security-Policy' ? m.content : '';
  };
  const antesCsp = csp(pag.antes);
  check('la CSP que pone el script es la misma después de minificar',
    /^default-src 'self';/.test(antesCsp) && csp(pag.despues) === antesCsp, csp(pag.despues));
  check('el referrer sigue en su lugar', /name="referrer"/.test(pag.despues));

  /* O todo o nada. */
  fs.copyFileSync('sgadd.css', path.join(tmp, 'sgadd.css'));
  fs.writeFileSync(path.join(tmp, 'js', 'zzz-roto.js'), 'const = ;');
  const antesCss = fs.readFileSync(path.join(tmp, 'sgadd.css'), 'utf8');
  let lanzo = false;
  try { M.minificarSitio(tmp, esbuild); } catch (e) { lanzo = true; }
  check('un archivo roto corta sin escribir nada', lanzo && fs.readFileSync(path.join(tmp, 'sgadd.css'), 'utf8') === antesCss);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('\n' + (mal ? '✗ HAY FALLAS · ' : '✓ TODO OK · ') + ok + ' pasaron, ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
