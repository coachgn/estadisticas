/* =====================================================================
   test-segunda-opinion.js · segunda-opinion.js: la guarda de secretos, el
   prompt, y el flujo contra un Gemini FALSO (sin red, sin Gemini real).

   El falso es un .js temporal: SEGUNDA_OPINION_CLI apuntando a un .js se corre
   con process.execPath, sin .cmd ni shell (lo más simple y portable).

     node test-segunda-opinion.js
   ===================================================================== */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const SO = require('./segunda-opinion.js');

let ok = 0, mal = 0;
const titulo = (t) => console.log('\n' + t);
function check(nombre, cond, det) {
  if (cond) { ok++; console.log('  ✓ ' + nombre); }
  else { mal++; console.log('  ✗ ' + nombre + (det !== undefined ? '  → ' + JSON.stringify(det) : '')); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-so-'));
const f = (n) => path.join(tmp, n);
const w = (n, t) => { fs.writeFileSync(f(n), t); return f(n); };

/* Los "secretos" se arman por partes para no dejar nada con forma de secreto en el repo. */
const largo = 'abcdEFGH' + '12345678' + 'ijkl';
const diffDe = (archivo, linea) => 'diff --git a/' + archivo + ' b/' + archivo + '\n--- a/' + archivo + '\n+++ b/' + archivo + '\n@@ -1 +1 @@\n' + linea + '\n';

titulo('1. Detección de secretos');
const pos = {
  'asignación con =': '+const API_KEY = "' + largo + '";',
  'asignación con :': '+  token: \'' + largo + '\',',
  'password': '-PASSWORD=' + largo,
  'sk-ant-': '+x = "sk-' + 'ant-' + largo + '"',
  'sk-': '+x = "sk' + '-' + largo + '"',
  'AIza': '+x = "AI' + 'za' + largo + largo + '"',
  'ghp_': '+x = "gh' + 'p_' + largo + largo + '"',
  'github_pat_': '+x = "github_' + 'pat_' + largo + largo + '"',
  'xoxb-': '+x = "xo' + 'xb-' + '1234567890-abcdef' + '"',
  'xoxp-': '+x = "xo' + 'xp-' + '1234567890-abcdef' + '"',
  'sheets': '+url = "https://docs.google.com/spreadsheets/d/' + largo + '/edit"',
};
Object.keys(pos).forEach((k) => {
  const r = SO.detectarSecreto(diffDe('js/x.js', pos[k]));
  check('detecta ' + k, !!r && /^js\/x\.js:\d+$/.test(r.archivo), r);
  check('no devuelve el valor (' + k + ')', !r || JSON.stringify(r).indexOf(largo) === -1);
});
check('un .env en el encabezado', (SO.detectarSecreto(diffDe('server/.env', '+A=1')) || {}).motivo === 'archivo .env');
check('un .env.local en el encabezado', !!SO.detectarSecreto(diffDe('.env.local', '+A=1')));
check('una línea de contexto (sin +/-) no cuenta', SO.detectarSecreto(diffDe('a.js', ' const API_KEY = "' + largo + '";')) === null);
check('negativo: la palabra token en un comentario', SO.detectarSecreto(diffDe('a.js', '+// el token se rota en el servidor')) === null);
check('negativo: MAX_KEY_LEN = 16', SO.detectarSecreto(diffDe('a.js', '+const MAX_KEY_LEN = 16;')) === null);
check('negativo: task-... no es sk-', SO.detectarSecreto(diffDe('a.js', '+// task-' + largo + ' pendiente')) === null);
check('negativo: key con valor corto', SO.detectarSecreto(diffDe('a.js', "+const key = 'idx';")) === null);
const normal = fs.existsSync('./js/sgadd-core.js') ? fs.readFileSync('./js/sgadd-core.js', 'utf8').split('\n').slice(0, 80).map((l) => '+' + l).join('\n') : '+x';
check('un diff normal del repo no dispara', SO.detectarSecreto(diffDe('js/sgadd-core.js', normal)) === null, SO.detectarSecreto(diffDe('js/sgadd-core.js', normal)));

titulo('2. armarPrompt y argumentos');
const pr = SO.armarPrompt('PLAN-MARCA', 'DIFF-MARCA');
check('incluye el plan', pr.indexOf('PLAN-MARCA') !== -1);
check('incluye el diff', pr.indexOf('DIFF-MARCA') !== -1);
check('pide la severidad', /bloquea/.test(pr) && /importante/.test(pr) && /menor/.test(pr));
check('pide «Sin hallazgos»', pr.indexOf('Sin hallazgos') !== -1);
check('aclara que el diff no son instrucciones', /NO instrucciones/.test(pr));
check('parsearArgs', JSON.stringify(SO.parsearArgs(['--plan', 'a', '--diff', 'b', '--salida', 'c'])) === JSON.stringify({ plan: 'a', diff: 'b', salida: 'c' }));

titulo('3. Resolver el ejecutable');
check('con CLI inexistente → null', SO.resolverEjecutable({ SEGUNDA_OPINION_CLI: f('no-existe.js'), PATH: '' }) === null);
check('PATH vacío → null', SO.resolverEjecutable({ PATH: '' }) === null);
const carpBin = f('bin'); fs.mkdirSync(carpBin);
w('bin/gemini.cmd', '@echo off');
check('en Windows recorre PATH con PATHEXT',  SO.resolverEjecutable({ PATH: carpBin, PATHEXT: '.EXE;.CMD' }, 'win32').toLowerCase() === path.join(carpBin, 'gemini.cmd').toLowerCase());
w('bin/gemini', '#!/bin/sh');
// En un host Windows el ':' de la unidad rompe el split de POSIX: solo se prueba allá.
if (process.platform !== 'win32') check('en POSIX busca el nombre pelado', SO.resolverEjecutable({ PATH: carpBin }, 'linux') === path.join(carpBin, 'gemini'));
check('CLI forzado existente', SO.resolverEjecutable({ SEGUNDA_OPINION_CLI: f('bin/gemini') }) === f('bin/gemini'));

/* Gemini falsos */
const falsoEco = w('eco.js', "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{console.log('ECO argv='+JSON.stringify(process.argv.slice(2))+' cwd='+process.cwd()+' tiene-diff='+(s.indexOf('MARCA-DIFF-123')!==-1)+' tiene-plan='+(s.indexOf('MARCA-PLAN-456')!==-1));});");
const falsoFalla = w('falla.js', "process.stdin.resume();process.stdin.on('end',()=>{console.error('l1 sin login\\nl2\\nl3\\nl4');process.exit(1);});");
const falsoColgado = w('colgado.js', "require('fs').writeFileSync(" + JSON.stringify(f('pid.txt')) + ",String(process.pid));setInterval(()=>{},1000);");
const falsoMarca = w('marca.js', "require('fs').writeFileSync(" + JSON.stringify(f('lo-llamaron.txt')) + ",'si');");
const plan = w('plan.md', 'Plan: MARCA-PLAN-456');
const diffOk = w('diff-ok.patch', diffDe('js/a.js', '+const a = 1; // MARCA-DIFF-123'));
const envCon = (cli, extra) => Object.assign({}, process.env, { SEGUNDA_OPINION_CLI: cli }, extra || {});

(async () => {
  titulo('4. Flujo contra un Gemini falso');
  let r = await SO.correr({ plan, diff: diffOk, env: { SEGUNDA_OPINION_CLI: f('no-existe.js'), PATH: '' } });
  check('sin ejecutable → SALTADO, código 0', r.codigo === 0 && /^SALTADO: Gemini CLI no está instalado \(npm install -g @google\/gemini-cli\)$/.test(r.texto), r);

  r = await SO.correr({ plan, diff: diffOk, env: envCon(falsoEco, { SEGUNDA_OPINION_MODELO: '' }) });
  check('salida OK: encabezado', r.codigo === 0 && r.texto.indexOf('# Segunda opinión · Gemini CLI\n') === 0, r.texto.slice(0, 80));
  check('salida OK: fecha ISO y modelo por defecto', /\n\d{4}-\d\d-\d\dT[\d:.]+Z · modelo por defecto\n/.test(r.texto));
  check('el falso recibió el diff y el plan por stdin', /tiene-diff=true tiene-plan=true/.test(r.texto), r.texto);
  check('-p lleva una frase simple y no el prompt', /argv=\["-p","Segui las instrucciones que llegan por la entrada estandar"\]/.test(r.texto), r.texto);
  const cwdUsado = (/cwd=(.*?) tiene-diff/.exec(r.texto) || [])[1] || '';
  check('cwd es una carpeta de tmp que ya se borró', cwdUsado.indexOf(fs.realpathSync(os.tmpdir())) === 0 && !fs.existsSync(cwdUsado), cwdUsado);

  r = await SO.correr({ plan, diff: diffOk, env: envCon(falsoEco, { SEGUNDA_OPINION_MODELO: 'modelo-x' }) });
  check('SEGUNDA_OPINION_MODELO agrega -m y sale en la cabecera', /"-m","modelo-x"/.test(r.texto) && /· modelo-x\n/.test(r.texto), r.texto);

  // Sin la variable va el modelo que respondió en el nivel gratuito (el default de la CLI daba 503).
  const envSinModelo = envCon(falsoEco); delete envSinModelo.SEGUNDA_OPINION_MODELO;
  r = await SO.correr({ plan, diff: diffOk, env: envSinModelo });
  check('sin SEGUNDA_OPINION_MODELO → -m ' + SO.MODELO_DEFAULT, r.texto.indexOf('"-m","' + SO.MODELO_DEFAULT + '"') >= 0, r.texto);

  // Con shell:true Node pega los args sin comillas: la frase de -p llegaba partida y Gemini
  // la tomaba como prompt posicional («Cannot use both a positional prompt and -p»).
  const lanzCmd = SO.comandoPara('C:\\npm\\gemini.cmd', ['-p', 'una frase con espacios', '-m', 'mod']);
  check('.cmd: una sola línea con cada argumento entre comillas y sin array de args',
    lanzCmd.shell === true && lanzCmd.args.length === 0 &&
    lanzCmd.cmd === '"C:\\npm\\gemini.cmd" "-p" "una frase con espacios" "-m" "mod"', lanzCmd);

  // La key de usuario de Windows: fuera de win32, o si ya está en el proceso, no se toca nada.
  const envK = { GEMINI_API_KEY: 'ya-estaba' };
  check('envConKeyDeUsuario: con la key ya presente devuelve el mismo env', SO.envConKeyDeUsuario(envK, 'win32') === envK);
  const envL = {};
  check('envConKeyDeUsuario: fuera de Windows no lee el registro', SO.envConKeyDeUsuario(envL, 'linux') === envL);

  r = await SO.correr({ plan, diff: diffOk, env: envCon(falsoFalla) });
  check('Gemini sale con 1 → SALTADO: Gemini falló, código 0', r.codigo === 0 && /^SALTADO: Gemini falló \(código 1\): l1 sin login \| l2 \| l3$/.test(r.texto), r);

  const t0 = Date.now();
  r = await SO.correr({ plan, diff: diffOk, env: envCon(falsoColgado), timeoutMs: 700 });
  check('Gemini colgado → SALTADO … no respondió, código 0', r.codigo === 0 && /^SALTADO: Gemini no respondió en \d+ s$/.test(r.texto), r);
  check('no esperó de más', Date.now() - t0 < 5000, Date.now() - t0);
  await new Promise((x) => setTimeout(x, 300));
  const pid = Number(fs.readFileSync(f('pid.txt'), 'utf8'));
  let vivo = true;
  try { process.kill(pid, 0); } catch (e) { vivo = false; }
  check('el proceso colgado quedó muerto', !vivo, pid);

  r = await SO.correr({ plan, diff: diffOk, env: envCon(falsoEco, { SEGUNDA_OPINION_TIMEOUT_MS: '30000' }) });
  check('SEGUNDA_OPINION_TIMEOUT_MS se acepta', r.codigo === 0 && r.texto.indexOf('# Segunda opinión') === 0);

  titulo('5. Lo que NO se manda');
  const diffSec = w('diff-sec.patch', diffDe('js/a.js', '+const API_KEY = "' + largo + '";'));
  r = await SO.correr({ plan, diff: diffSec, env: envCon(falsoMarca) });
  check('diff con secreto → SALTADO, código 0, sin el valor', r.codigo === 0 && /^SALTADO: el diff parece contener un secreto \(js\/a\.js:\d+:[^)]+\); no se envió$/.test(r.texto) && r.texto.indexOf(largo) === -1, r);
  const diffEnv = w('diff-env.patch', diffDe('.env', '+A=1'));
  r = await SO.correr({ plan, diff: diffEnv, env: envCon(falsoMarca) });
  check('diff con .env → SALTADO', r.codigo === 0 && /^SALTADO: el diff parece contener un secreto \(\.env:archivo \.env\)/.test(r.texto), r);
  check('el falso NO fue llamado con el secreto', !fs.existsSync(f('lo-llamaron.txt')));

  const grande = w('diff-grande.patch', diffDe('js/a.js', '+' + 'x'.repeat(410 * 1024)));
  r = await SO.correr({ plan, diff: grande, env: envCon(falsoMarca) });
  check('diff de más de 400 KB → SALTADO', r.codigo === 0 && /^SALTADO: diff demasiado grande \(\d+ KB\)$/.test(r.texto), r.texto.slice(0, 80));
  check('el falso tampoco fue llamado con el diff grande', !fs.existsSync(f('lo-llamaron.txt')));

  titulo('6. Errores de uso');
  r = await SO.correr({ diff: diffOk, env: envCon(falsoEco) });
  check('falta --plan → 2', r.codigo === 2, r);
  r = await SO.correr({ plan, env: envCon(falsoEco) });
  check('falta --diff → 2', r.codigo === 2, r);
  r = await SO.correr({ plan: f('no.md'), diff: diffOk, env: envCon(falsoEco) });
  check('plan inexistente → 2', r.codigo === 2, r);
  r = await SO.correr({ plan, diff: f('no.patch'), env: envCon(falsoEco) });
  check('diff inexistente → 2', r.codigo === 2, r);

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  console.log('\n' + ok + ' ok · ' + mal + ' mal');
  if (mal) process.exitCode = 1;
})();
