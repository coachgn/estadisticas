---
name: bucle
description: Bucle de trabajo de MotorStats (SGADD) sobre una tarea de código. Explore junta el contexto, el líder planea, implementer escribe en un worktree aislado, revisor revisa, puntuador decide si hay otra vuelta (tope 3). Deja el trabajo commiteado en una rama local, nunca en main ni pusheado.
argument-hint: "<tarea en una frase>"
---

Tarea: `$ARGUMENTS`

Sos el **líder** (Opus). Planeás, delegás, auditás y decidís. No escribís código salvo que el implementer se trabe (paso 6).
Hablá en español rioplatense, breve. Si `$ARGUMENTS` está vacío, pedí la tarea en una línea y pará.

## Lo que NUNCA hace el bucle sin un «sí» del usuario en el chat

Push (a cualquier rama), merge a `main`, deploy, escribir en KV o en planillas reales, mandar mails a clientes,
cambiar permisos de Drive, crear repos o cuentas. Si la tarea lo necesita, el bucle llega hasta dejarlo listo y lo pregunta al cerrar.
Nunca escribas secretos, sheetIds ni mails reales en el repo (es público), ni los muestres en el chat.

## 0 · Preparar

1. `slug` = la tarea en kebab-case, 4-5 palabras, sin tildes. `fecha` = hoy (AAAA-MM-DD).
2. Carpeta de estado: `.bucle/<fecha>-<slug>/` en la raíz del repo (está en `.gitignore`). Ahí van `plan.md`,
   `diff-N.patch`, `tests-N.txt`, `revision-N.md`, `gemini-N.md`, `nota-N.md` e `informe.md`.
3. Worktree propio, desde el `HEAD` actual:
   ```bash
   git worktree add "../estadisticas-bucle/<slug>" -b "bucle/<slug>"
   ```
   Si la rama ya existe, frená y preguntá (puede ser trabajo de otra corrida). Guardá la ruta absoluta: `WT`.
4. Lo ignorado por git NO está en el worktree (`server/.env`, `server/node_modules`, `contenido/`,
   `centro-mando/node_modules`, los `mkt-*`). Para que la suite sea comparable con `main`:
   ```bash
   cp server/.env "<WT>/server/.env"      # secretos locales: ignorado por server/.gitignore, NUNCA se commitea
   cd "<WT>/server" && npm ci             # sin esto, test-centro-mando y test-cortesias rompen con «Cannot find module express»
   ```
   Sin la copia del `.env`, 12 tests dan rojo con `SIN_SECRETO`. No muestres su contenido. Si el plan toca `centro-mando/`,
   corré además `cd "<WT>/centro-mando" && npm ci`; si no, `test-centro-mando.js` queda como rojo de ambiente.
   Lo que igual falle por ambiente lo separa la línea de base (paso 2).

## 1 · Encontrar el contexto · `Explore` (haiku)

Lanzá el subagente `Explore` con la tarea: que busque en `CLAUDE.md` (mapa de puntos) y en `docs/claude/<tema>.md`
los puntos que la tocan, y en el código los archivos y funciones afectados y los `test-*.js` que los cubren.
Pedile `ruta:línea` + una frase. Si hace falta, lanzá dos en paralelo (código y documentación).

## 2 · Planear (vos)

Escribí `plan.md` con:
- **Objetivo** en una frase y **fuera de alcance** (lo que NO se toca).
- **Archivos** a tocar y **puntos de CLAUDE.md** a respetar.
- **Criterios de aceptación** verificables (comportamiento + tests nuevos que tienen que existir y fallar sin el cambio).
- **Tests a correr**: los afectados + la suite entera al final.
- Obligaciones de la casa que apliquen: subir `?v=`, `node generar-css.js`, `node server/bin/sincronizar-compartido.js`.

Línea de base: en `WT` corré los tests afectados y guardá en `tests-0.txt` cuáles dan rojo ANTES de tocar nada.

Si la tarea es ambigua o choca con una regla del proyecto, preguntale al usuario ANTES de seguir. Si no, seguí sin pedir permiso.

## 3 · Hacer · `implementer` (sonnet)

Lanzá `implementer` (sin `isolation`: el worktree ya existe) con:
- el contenido de `plan.md`;
- «Trabajás SOLO en `WT` = <ruta absoluta>. Todo Read/Edit/Write con rutas absolutas dentro de `WT`; todo comando
  Bash empieza con `cd "<WT>" &&`. No toques la carpeta principal del repo. No commitees. Para editar usá Edit/Write,
  no `python3 - <<EOF` (en Windows `python3` es el alias de la Store: se queda esperando para siempre).»
- al cerrar la vuelta, buscá procesos que hayan quedado colgados con el worktree en la línea de comandos
  (`Get-CimInstance Win32_Process | ? CommandLine -match 'estadisticas-bucle'`) y detenelos de padres a hijos.
- en la vuelta 2 o 3: la lista exacta de arreglos del puntuador y los hallazgos «bloquea»/«importante» del revisor;
- «Cerrá SIEMPRE con una línea `ESTADO: hecho`, `ESTADO: no hecho — <motivo concreto>` o
  `ESTADO: bloqueado — <qué falta y de quién depende>`. Nada de "casi listo" ni de cerrar sin estado.»

Leé el estado antes que nada: si no viene, es `no hecho` y se lo pedís de nuevo. `bloqueado` por una decisión
que no está en el plan → frenás y le preguntás al usuario (no hay vuelta nueva que lo arregle). `no hecho` con
motivo → otra vuelta del paso 3 con ese motivo, sin pasar por revisor ni puntuador. Solo con `hecho` se sigue.

Cuando vuelva con `hecho`, guardá vos (no le creas al informe):
```bash
cd "<WT>" && git add -N . && git diff > "<estado>/diff-N.patch" && git status --short
```
y corré en `WT` los tests del plan + la suite entera (`for f in test-*.js; do node "$f" ...`), salida resumida a `tests-N.txt`.
Rojo que ya estaba en `tests-0.txt` = ambiente, se anota y no cuenta. Rojo nuevo = cuenta.

**Smoke con datos reales, en solo lectura** (lo hace el líder, no el implementer): si el cambio lee datos (KV, catálogo,
`contenido/`, tareas), llamá la función nueva con las dependencias reales y mirá la SALIDA, no solo que no lance
(`node -e` con `require('./server/lib/env.js').cargar()` si necesita KV; apuntá `CENTRO_MANDO_DATOS`/`AGENCIA_DATOS` a la
carpeta real si hace falta). Solo lecturas: nada con `--real`, `--confirmar`, `--enviar` ni escrituras. Enmascará mails e
IDs al mostrarlo. Los tests con fixtures pueden pasar con una salida inservible (en la Mesa de control pasaron con 313
ciclos «listos» que eran de todos los equipos del torneo): eso se ve acá o no se ve.

**Tests que no salen a la red**: un test que hace `require` del servidor o de `server/lib/` hereda `server/.env` (el
proceso ya lo cargó), y `kv.configurado()` mira `process.env`, no lo que le pases. Exigile al implementer que inyecte
un KV falso en TODAS las llamadas y que haya un check que falle si se usa el real. Señal de alarma: un test que tarda
decenas de segundos.

**Probar que el test nuevo falla sin el arreglo** (reversiones): siempre sobre una COPIA en el scratchpad
(`cp -r` de los archivos necesarios y se corre el test ahí). Nunca `git checkout <archivo>`, `git restore` ni `git stash`
sobre archivos que tocó el implementer: borran o esconden su trabajo. Después de cualquier prueba, `git -C "<WT>" diff`
tiene que dar idéntico a `diff-N.patch` (`cmp`).

## 4 · Revisar · `revisor` (opus)

Lanzá `revisor` con el plan, la ruta `WT`, la ruta de `diff-N.patch` y `tests-N.txt`. Que revise con
`git -C "<WT>" diff` y lea los archivos en `WT`. Guardá su respuesta en `revision-N.md`.
El revisor nunca es el mismo agente que escribió: no le pases el informe del implementer como verdad.

## 4 bis · Segunda opinión · Gemini CLI (otra familia de modelos)

En paralelo con el revisor (no depende de él), desde la carpeta principal del repo:
```bash
node segunda-opinion.js --plan "<estado>/plan.md" --diff "<estado>/diff-N.patch" --salida "<estado>/gemini-N.md"
```
- Si `gemini-N.md` empieza con `SALTADO:` (no instalado, sin login, sin cuota, diff con forma de secreto, demasiado grande),
  se anota en el informe y el bucle sigue igual. Nunca frena el bucle.
- El script ya bloquea diffs con secretos o sheetIds y corre a Gemini en una carpeta vacía: no lee el repo, solo el plan y el diff.
- **Gemini opina, no decide.** Cada hallazgo suyo lo verificás vos contra el código en `WT` antes de que cuente:
  agregá al final de `revision-N.md` una sección `## Segunda opinión (Gemini), verificada por el líder` con SOLO los
  hallazgos que confirmaste (con `ruta:línea` y escenario), y una línea con cuántos descartaste y por qué en una frase.
  Lo que encontró Gemini y el revisor no, es justo lo que buscamos: miralo con más cuidado, no menos.

## 5 · Puntuar · `puntuador` (sonnet)

Lanzá `puntuador` con las rutas de `plan.md`, `diff-N.patch`, `tests-N.txt` y `revision-N.md` (solo lee archivos).
Guardá la tabla en `nota-N.md`. Nota final = el mínimo de los cinco criterios.

## 6 · Decidir

| Veredicto | Qué hacés |
|---|---|
| **TERMINADO** (≥ 8) | paso 7 |
| **OTRA VUELTA** (5-7) y quedan vueltas | volvés al paso 3 con la lista exacta |
| **ESCALAR** (< 5, o el mismo problema dos vueltas seguidas) | lo resolvés vos en `WT` si es acotado (y vuelve a pasar por revisor y puntuador), o frenás y le explicás al usuario qué decisión falta |
| Vuelta 3 sin TERMINADO | frenás: informe con lo que quedó y por qué. No se commitea |

Vos auditás también: si la nota dice TERMINADO pero el diff toca algo fuera de alcance o hay un rojo nuevo, no es TERMINADO.

## 7 · Cerrar

1. Commit en la rama del worktree (local, sin push):
   ```bash
   cd "<WT>" && git add -A && git commit -m "tipo: descripción en imperativo" -m "Bucle <fecha>-<slug>: N vuelta(s), nota X/10." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
   ```
   Formato de mensaje del punto 11 (`feat`, `fix`, `refactor`, `test`, `docs`, `style`, `chore`). Antes del commit:
   - que no entren `*-extraido.js`, `server/.env` ni nada ignorado (`git status --short` y agregar por nombre si dudás);
   - la suite regenera `MANUAL_ETIQUETADO_SGADD.html`: si el plan no lo pedía y su diff es solo de finales de línea
     (`git diff --ignore-cr-at-eol --quiet -- MANUAL_ETIQUETADO_SGADD.html` da 0), restauralo con
     `git -C "<WT>" checkout -- MANUAL_ETIQUETADO_SGADD.html`. Si cambió contenido de verdad, es un hallazgo: frená y avisá.
   - al borrar el worktree (`git worktree remove`) la copia de `server/.env` se va con él.
2. `informe.md`: tarea, vueltas con su nota, archivos tocados, tests (con los rojos de ambiente aparte), lo que quedó
   fuera, y la rama `bucle/<slug>`.
3. Al usuario, corto: qué se hizo, nota final, rama, y lo que espera su OK:
   - integrar: `git merge --no-ff bucle/<slug>` en `main` (y después `/entregar`);
   - o descartar: `git worktree remove "<WT>"` + `git branch -D bucle/<slug>`.
   No hagas ninguna de las dos sin su «sí».
