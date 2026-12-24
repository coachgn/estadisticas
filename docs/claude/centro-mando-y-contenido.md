# Centro de Mando y contenido

Parte de la documentación técnica de SGADD que vivía en `CLAUDE.md`. Los números de punto son los de siempre.

## 103. `generar-contenido.js` · LOS NÚMEROS DEL CONTENIDO DE REDES (2026-10-12)

Se corre a mano, como `generar-demo.js`. Lee un libro con la credencial
local (catálogo de KV + Service Account), arma el índice con el núcleo y
escribe `stories.json`, `feed.json` y `resumen.md` en
`contenido/<liga>-<zona>/<día>/` (en `.gitignore`: el repo es público).

    node generar-contenido.js --liga apb --zona a|b|c [--desde --hasta] [--fecha-n N] [--feed ro] [--anonimo]
    node generar-contenido.js --liga lnb
    node generar-contenido.js --liga lab --zona norte|sur

- **STORIES**: el «Top 3 de la fecha» de la plantilla de la cuenta (portada,
  cinco rankings, cierre con el quinteto ideal). Cada categoría ordena por
  VOLUMEN de la noche y después por EFICIENCIA (`CATEGORIAS[].orden`), con
  piso de 10 minutos. Contrastado con las placas publicadas de la fecha 20
  de la Zona A: los mismos puestos en las cuatro categorías que se vieron.
- **FEED**: por categoría, los tres de la noche contra su temporada y los 10
  de más volumen contra la mediana de eficiencia de los calificados. Propone
  la de mayor contraste; `--feed` la pisa. El fondo de eficiencia sale SIN
  nombre («Caso 1») también en APdeB.
- **LOS NOMBRES SOLO SALEN EN APdeB** (decisión del club, 2026-10-12;
  `LIGAS[].nombres`). LNB y LAB se anonimizan y `verificarAnonimo` lanza si
  queda un nombre del libro en la salida. `--con-nombres` fuera de APdeB se
  rechaza. No hay formativas en `LIGAS`.
- **La fecha se INFIERE** de los días con partidos (hueco de hasta 3 días =
  misma fecha) y se avisa: una reprogramación la corre, así que `--fecha-n`
  y `--desde/--hasta` mandan. Con calendario continuo (LNB) toma la última
  semana.
- Un partido con el box truncado (punto 66) queda afuera, con aviso. Con
  menos de tres candidatos sale el aviso, no un ranking a medias.
- La foto del jugador no sale del libro: se pone a mano en la plantilla.
- `test-contenido.js` corre sobre el snapshot de la demo, renombrado para
  que una fuga de nombres se pueda ver.

## 104. EL NIVEL 2 DEL CONTENIDO · LAS DIEZ RECETAS (2026-10-12)

    node generar-contenido.js --liga apb --zona b --nivel2
    node generar-contenido.js --liga lnb --piezas CR-01,RL-03
    node generar-contenido.js --liga lab --zona norte --piezas RL-01 --pbp <carpeta de paquetes>

Con `--nivel2` o `--piezas` el script escribe `nivel2.json` y `nivel2.md`
en vez de las Stories. Cada receta es pura y devuelve `{ id, ok, dato,
datos, guion, muestra }`, o `ok: false` con su motivo.

| Pieza | Sale de | Qué cuenta |
|---|---|---|
| CR-01 | `e.totales` y `RTNG OFF` del núcleo | equipos que cambian de puesto entre ORTG por jugada y por posesión |
| CR-02 | `SGADD_SCOUT.senales().amenazaExteriorPrimaria` | tiradores rentables que anotan menos que la mediana |
| CR-03 | `senales().faltaRentable` | con cuántos de los que van a la línea la falta es negocio |
| CR-04 | `percentil` del núcleo + `SGADD_NIVELES.definicion` | en qué percentil cae una vara fija en ESTA liga |
| CR-05 | `SGADD_COMP.ciclos` y `comparar` | ciclo ganador con el eFG% en baja, y su puesto en NET |
| CR-06 | `jugadoresAdnLiga` y `jugadoresSimilitud` | el de más uso contra sus tres perfiles afines de otros equipos |
| RL-01 | `quintetos` del paquete | quintetos que ganan en cancha y dan negativo por jugada |
| RL-02 | `clutch` y `tiros.detalle` | equipos donde el de más usos en el cierre no es el que más tira |
| RL-03 | `liga.familias` y `liga.zonas` | puntos por tiro por zona, de toda la liga |
| RL-04 | `cuartos` y `momentum` | peor cuarto de cada equipo y parciales de 8+ en contra |

- **Las RL leen los paquetes de `motorstats-ingestion/salida/<liga>/web`**
  (`LIGAS[].zonas[].pbp`, o `--pbp`). `MOTORSTATS_INGESTION` cambia la
  carpeta base.
- **EL PLAY-BY-PLAY NO SE PRESTA NI SE CRUZA ENTRE LIGAS** (decisión del
  club, 2026-10-12, que revierte la de ese mismo día). Una liga sin
  paquetes propios deja a sus RL en `ok: false` con «Sin datos de PBP para
  esta liga.» (`SIN_PBP`). `--pbp` cambia la CARPETA de una liga que
  declara el suyo; a una que no declara no le da uno. Para los reels se
  elige la liga que sí lo tiene: `--liga lab25` (Conferencia Norte 25/26,
  libro `jujuy/jujuy-primera` + paquetes `conferencia-norte`) o `--liga lnb`.
- **CR-02 exige 3 triples intentados por partido** (`PISO_TRIPLES_CASO`):
  con 1 por partido, 1,80 por intento es una noche.
- **El caso de RL-01 es el quinteto de MÁS MINUTOS** entre los que ganan en
  cancha y dan negativo por jugada, no el de mayor salto.
- **RL-04 abre con el mayor parcial SIN RESPUESTA** («29-0»: la ingesta
  arma las corridas así) y la corrida promedio que recibe un equipo por
  partido. El reparto por cuartos queda como dato secundario.
- **SALEN ANÓNIMAS SIEMPRE, también en APdeB**, salvo `--con-nombres` (que
  solo APdeB acepta). La guarda suma los nombres de los paquetes a los del
  libro. Las recetas ponen a toda persona bajo `jugador` y a todo club bajo
  `equipo`; ningún `dato` lleva un nombre, y el `guion` (plantilla fija) no
  se revisa.
- **CR-03 mide sobre TODOS los que van seguido a la línea**:
  `faltaEvaluable` ya viene recortado a los de menos de 58 % y daba 100 %.
- **RL-02 compara contra el que más TIRA en la temporada**, no contra el de
  más usos: el paquete no trae los usos de temporada.
- **Una receta sin caso lo dice** (CR-05 sin ciclo ganador en baja, CR-06
  sin tres afines, RL-01 sin quintetos que cambien de lectura).
- El índice declara el nivel de la liga (`LIGAS[].nivel`) antes de armar
  los perfiles, así las señales usan la vara de esa competencia.
- Verificado al revés: sin el piso de quinteto caen 4 tests, CR-01 sin
  posesiones 2, el equipo sin rotular 5, sin el piso de minutos 4 y CR-03
  con el universo recortado 2.

## 105. EL CENTRO DE MANDO EDITORIAL · LOCAL (2026-10-12)

    node centro-mando/servidor.js        →  http://127.0.0.1:8770

Pantalla para elegir liga, zona, formato y eje táctico y recibir las
propuestas sin pasar por la terminal. `test-centro-mando.js` fija todo.

```
centro-mando/motor.js      PURO: propuestas, ganchos, aprendizaje, placas HTML
centro-mando/servidor.js   Express (el de server/node_modules), solo 127.0.0.1
centro-mando/index.html    la página, sin dependencias
```

- **Es LOCAL a propósito** (decisión del club): lee los libros con
  `server/.env`, como `generar-contenido.js`. No hay endpoint en Vercel ni
  sección en el panel. La página queda publicada en Pages porque el repo es
  público, pero sin el servidor local no hace nada (y lleva `noindex`).
- **No calcula.** Pide los números a `GC.armarNivel1` / `GC.armarNivel2`,
  que son el MISMO camino de la línea de comandos: anonimizan y verifican
  antes de devolver. El servidor no llama a `nivel2()` ni a `paquete()`
  directo; hay test.
- **Sin LLM ni búsqueda web.** Los tres ganchos por pieza (dato, titular,
  pregunta) se arman con frases de la propia receta: ningún gancho trae un
  número que no esté en ella (test). La pregunta sale del guion; si no hay,
  ese estilo no se inventa. El «contexto de tendencia» es un campo que
  escribe quien opera y viaja a la exportación rotulado como manual.
- **Formatos**: Stories (solo APdeB: van con nombre), feed, carrusel y
  reel. Un reel de una zona sin play-by-play sale deshabilitado en el
  selector y el servidor lo rechaza igual (punto 104).
- **Nombres**: Nivel 1 de APdeB con nombres por defecto, Nivel 2 anónimo;
  fuera de APdeB la casilla está deshabilitada y `resolverPedido` lo rechaza.
- **Aprendizaje** (`contenido/aprendizaje.json`, en .gitignore: NO tiene
  respaldo en git): se carga A MANO lo que muestra Instagram. Puntaje =
  (compartidos×4 + guardados×3 + comentarios×2 + me gusta) cada 100 de
  alcance. El peso de un formato, una pieza o un estilo de gancho es su
  puntaje sobre la media, acotado a [0,5 ; 2], y **con menos de 3
  publicaciones medidas vale 1**. Reordena, no filtra.
- **«Destacadas de la fecha»** (`M.AUTO`, el formato por defecto): todo lo
  que la zona puede dar, junto. Las diez piezas de Nivel 2, las Stories si
  la liga va con nombres, y del feed SOLO los posteos con `contraste > 0`
  (con 0 no hay anomalía que contar), del mayor al menor. Elegir liga,
  zona, formato o eje **genera solo**, con 350 ms de espera y una guarda
  de turno para que una respuesta vieja no pise a la nueva.
- **El visor**: cada propuesta trae sus placas a escala en un `<iframe
  sandbox srcdoc>`, y cambiar el gancho o el contexto las repinta.
  `POST /api/placas` devuelve el MISMO HTML que escribe «Aprobar»
  (`placas()` en el servidor es el único que lo arma; hay test). Las
  Stories con nombres usan la plantilla diseñada de
  `contenido/placas/generar-stories.js` (exporta `html`; fuera del repo:
  si no está, cae a la genérica). El resto usa la GENÉRICA: portada con el
  gancho y una placa por línea del guion. `generar-placas.js` NO se
  invoca: sus tres piezas tienen el texto escrito a mano y mostrarían
  números viejos.
- **«Aprobar»** escribe en `contenido/centro-mando/` el JSON, el guion y
  el HTML; anota la pieza en `aprendizaje.json` como `aprobada` **sin
  métricas** (no entra a las ponderaciones hasta que se le cargan con
  «Cargar métricas» → `M.medir`); y la deja en `cola-canva.json`. Aprobar
  la misma pieza el mismo día reemplaza, no duplica. La fecha es la del
  día LOCAL (`diaLocal`): con `toISOString()` a las 21 h quedaba fechada
  mañana.
- **LA IMPORTACIÓN A CANVA NO SALE DE LA PÁGINA.** El servidor no tiene
  credencial de Canva ni dónde publicar el HTML para que Canva lo lea. La
  cola se procesa desde una sesión de Claude con el conector (publicar en
  Pages, importar, borrar), con confirmación antes de publicar. Hacerlo de
  un clic pide una integración propia con la API de Canva (OAuth) y un
  lugar público para los HTML: no está hecho.
- **Instagram tampoco se lee**: alcance, guardados y compartidos se cargan
  a mano.
- El libro se guarda 10 minutos por zona en la memoria del proceso;
  «Volver a leer el libro» lo fuerza.

## 106. EL CENTRO DE MANDO, REDISEÑADO · bandeja, Explorador táctico y enfoque/tono (2026-10-12)

Cuatro pestañas sobre una liga y una zona elegidas arriba:
📥 Bandeja · 🔬 Explorador táctico · 🎛 A medida (el flujo del punto 105) ·
📈 Aprendizaje. Sigue siendo LOCAL y SIN LLM: lo que el pedido original
llamaba «agentes» son funciones deterministas, y la página lo dice.

```
centro-mando/explorador.js   PURO: tabla por nivel, entre zonas, anomalías, hallazgo → propuesta
centro-mando/motor.js        suma ENFOQUES, TONOS y la bandeja (armar, cambiar enfoque/tono, marcar)
centro-mando/servidor.js     /api/explorar · /anomalias · /bandeja · /bandeja/accion · /laboratorio
```

### El Explorador

- **Cuatro niveles**: jugadores, equipos, comparativa entre zonas (la
  MEDIANA de los equipos de cada zona; pide dos zonas con libro) y partidos
  (un equipo en una noche).
- **No hay métrica propia**: equipos por `idx.leer` (ORTG/DRTG por
  posesión, punto 66), jugadores y partidos por su fila. El Explorador
  filtra, ordena y compara.
- **Las métricas son las del libro.** «Puntos tras pérdida» y «segunda
  oportunidad» no están en ninguna hoja, y la eficiencia por zona de tiro
  solo existe con play-by-play (RL-03): se listan como NO DISPONIBLES en
  vez de ofrecerse.
- **El que no tiene el dato queda afuera y se cuenta** (`sinDato`), como
  en Fichajes. **El porcentaje no viaja solo**: ordenar o filtrar por T3%
  suma T3I a las columnas.
- **Los porcentajes se escriben como 35**, no 0,35.
- **EL ÁNGULO NO SE INTERPRETA.** No hay lenguaje natural: lo que se
  escribe ahí es el TÍTULO de la propuesta. Lo que decide son las métricas,
  el orden y hasta tres condiciones. Un parser de texto libre que entienda
  mal devuelve una tabla plausible y equivocada.

### Las anomalías (`E.anomalias`)

| | Regla |
|---|---|
| ⬆ Puntos altos | noches de la última fecha con MIN ≥ 10, z ≥ 1,5 contra su propio promedio **y** sobre el PISO de la métrica (`PISO_NOCHE`: 18 PTS, 6 AST, 5 RO, 8 RD, 4 T3C); más rachas de 3+ |
| ⬇ Puntos de fuga | la métrica más floja de cada equipo (`METRICAS_FUGA`), si cae en el percentil 25 o menos de su zona |
| ⇄ Entre zonas | métricas donde las medianas se separan ≥ 0,5 desvíos del conjunto de equipos |

**El piso es la mitad de la regla**: sin él, al que promedia cero triples
UNO le daba z de 5,6 (su media está hundida por las noches sin minutos,
punto 3 ter). Los puntos de fuga son de EQUIPO; de jugador no hay.

### Del laboratorio a la bandeja

`POST /api/laboratorio` arma la propuesta (`E.aPropuesta`), la pasa por
`GC.anonimizar` + `GC.verificarAnonimo` contra los nombres de todos los
libros leídos y recién ahí la guarda. **Sale anónima siempre**, también en
APdeB. Un ángulo que nombre a un club del libro hace fallar la verificación.

### La bandeja (`contenido/centro-mando/bandeja.json`, una por liga-zona)

- Se arma al abrir la pestaña si no hay una o si tiene más de 14 días, y
  con «Rearmar». **No hay un proceso de fondo ni propuestas que «lleguen»**.
- Entran las Stories (si la liga va con nombres) y hasta 6 piezas
  repartidas entre ataque, defensa y faltas (`ENFOQUE_DE`); el resto con
  datos queda en RESERVA. Rearmar conserva lo pendiente del laboratorio.
- **🔄 Cambiar enfoque** cambia la PIEZA por la primera de la reserva del
  enfoque que sigue; la que sale vuelve a la reserva. Sin reserva lo dice.
- **🌶️ Ajustar tono** (Táctico → Polémico → Educativo) elige qué gancho va
  primero (dato / titular / pregunta) y la píldora de la portada. **No
  reescribe el texto**: no hay quien lo redacte.
- **✅ Aprobar** es el `aprobar` del punto 105 (archivos, cola de Canva,
  historial) y además anota enfoque y tono; el aprendizaje los agrupa.

### Verificado

En el navegador contra los libros reales de APdeB: bandeja de Zona B (7
pendientes, 3 en reserva), cambio de tono y de enfoque, anomalías, el
filtro «T3% con menos de 15 minutos y al menos 1 triple intentado» (30 de
235), la comparativa de las tres zonas y un hallazgo mandado a la bandeja
y aprobado, con su tabla anónima en la placa. Sin captura de pantalla.

## 107. LOS AGENTES CON CLAUDE EN EL CENTRO DE MANDO (2026-10-12)

Decisión del club: sumar la API de Claude al servidor LOCAL para dos
trabajos —interpretar la pregunta táctica y redactar— con una condición:
**la extracción de datos sigue 100 % en las funciones locales**.
`centro-mando/llm.js`; lo fija `test-centro-mando.js` con un cliente
simulado.

### Configurar la clave

    cd centro-mando && npm install        # una vez: @anthropic-ai/sdk y zod
    copiar .env.ejemplo como .env y pegar ANTHROPIC_API_KEY
    node centro-mando/servidor.js

`centro-mando/.env` y `centro-mando/node_modules/` están en .gitignore.
El modelo es `claude-opus-5-5`; `CENTRO_MANDO_MODELO` lo cambia. **Sin
clave el Centro de Mando funciona igual** (plantillas y filtros a mano) y
el encabezado dice «IA apagada». Las dependencias viven en
`centro-mando/package.json`, no en `server/`: el backend de Vercel no
las necesita.

### Qué hace el modelo, y qué no

| | Entra al modelo | Sale del modelo | Quién pone los números |
|---|---|---|---|
| **Pregunta táctica** (`interpretar`) | la pregunta y el CATÁLOGO de métricas; ni una fila del libro | un PEDIDO del Explorador (nivel, métricas, orden, condiciones) | `E.explorar`, local |
| **Redacción** (`redactar`) | UNA pieza ya calculada y el tono | título, tres ganchos y el guion | la receta; el modelo solo los repite |

### Las guardas, todas DESPUÉS de la respuesta

No se confía en el prompt: cada una se verifica en código.

- **Numérica** (`numerosAjenos`, pura): todo número del texto tiene que
  estar, tal cual, en la pieza (coma o punto dan igual; 58 no vale por
  58,3 ni «casi 60»). El gancho que trae uno ajeno se descarta; el título
  vuelve al del generador; UNA línea del guion con un número ajeno tira el
  guion entero. La tarjeta dice cuántos textos descartó.
- **El DATO no se reescribe nunca** (`aplicarRedaccion` no lo toca), ni
  `datos` ni `muestra`.
- **Anonimato**: una pieza anónima se manda ANÓNIMA, así que el modelo no
  recibe un nombre que filtrar; igual, si la redacción de una pieza
  anónima nombra a alguien del libro, se descarta ENTERA
  (`redactarItem` + `GC.verificarAnonimo`). Las Stories y el feed de
  APdeB van con nombres, como siempre.
- **La traducción de la pregunta no se degrada en silencio**: si el modelo
  pide una métrica de orden o una condición que el catálogo de ese nivel
  no tiene, `E.pedido` la descartaría y la tabla contestaría OTRA
  pregunta; `preguntar` lo detecta y rechaza. Lo que no está en ningún
  libro vuelve como `sePuede: false` con el motivo.
- **Lo que entendió queda a la vista**: la consulta se vuelca en los
  controles del laboratorio («Entendí: …») y se puede corregir a mano.

### La bandeja

- Al pintarse, cada pieza pendiente sin redacción de su tono se le pide a
  Claude (de a tres a la vez) y su tarjeta se cambia sola. **Una vez por
  pieza y tono**: se guarda en `bandeja.json` (`item.redacciones[tono]`,
  con `item.base` = la pieza del generador) y no se vuelve a pagar.
- **🌶️ Ajustar tono** ahora reescribe: parte SIEMPRE de `base`, no de la
  redacción anterior. Volver a un tono ya redactado lo repone sin pedirlo.
- Los ganchos de la IA van primero; los del generador quedan detrás,
  elegibles. Si la IA falla, queda la plantilla y la tarjeta lo dice.
- `redactarItem` relee la bandeja DESPUÉS de esperar al modelo: varias
  redacciones corren a la vez y cada una pisaría una foto vieja.
- El historial anota `redaccion: 'ia' | 'plantilla'`.

### Lo que hay que respetar al tocarlo

- **SDK oficial** (`client.beta.messages.parse` + `betaZodOutputFormat`),
  con `fallbacks: 'default'` (beta `server-side-fallback-2026-07-01`).
  En Opus 5.5 el razonamiento está siempre activo: NO mandar `thinking`,
  `temperature` ni `tool_choice` forzado (dan 400); se regula con
  `output_config.effort` (`low` para interpretar, `medium` para redactar).
- **Los tests no llaman a la API**: `deps.cliente` inyecta uno simulado, y
  `CENTRO_MANDO_DATOS` manda la bandeja y el historial a una carpeta
  temporal. Ningún test toca `contenido/`.
- **El motor de todos los días ya no es éste: es Claude Code (punto 108).**
  La API quedó de resguardo, apagada sin clave.
- **NO VERIFICADO CONTRA LA API REAL**: el 2026-10-12 no había clave en la
  máquina. Verificado: la forma del pedido contra los tipos del SDK
  0.133, las guardas, y la pantalla con la IA apagada.
- Sigue sin haber búsqueda web ni «agente de tendencias»: el contexto de
  tendencia lo escribe quien opera.

## 108. CLAUDE CODE COMO MOTOR DE REDACCIÓN, SIN API PAGA · y `/agencia` (2026-10-12)

El plan Pro y la API de desarrollador se cobran por separado, y el club no
quiere sumar un costo de API. Decisión: **el servidor redacta con
`claude -p`**, o sea con la sesión de Claude Code que ya está iniciada en
la máquina. La API del punto 107 queda de **resguardo, apagada** salvo que
haya `ANTHROPIC_API_KEY` en `centro-mando/.env`.

### El motor (`LLM.motor()`)

```
sin clave  →  claude-code   (si el comando «claude» está en la máquina)
con clave  →  api           (el resguardo no se enciende solo)
CENTRO_MANDO_MOTOR = cli | api | no   lo fuerza
```

`pedirPorCli` ejecuta:

    claude -p --safe-mode --tools "" --strict-mcp-config --no-session-persistence
           --output-format json --effort <low> --system-prompt <…> --json-schema <…>

con la pieza por la **entrada estándar** y en una **carpeta vacía** del
temporal del sistema.

- **`--safe-mode` y la carpeta vacía no son prolijidad**: en el repo, cada
  llamada cargaría este CLAUDE.md entero (lento y caro) y los conectores
  del usuario. Así es texto que entra y JSON que sale.
- **`--bare` NO sirve**: exige API key y saltea el login del plan.
- **Sin herramientas** y sin saltear permisos: el modelo no puede leer ni
  tocar nada. Hay test.
- **De a una** (`enFila`): cada llamada levanta un proceso y gasta del
  plan. Techo de 120 s.
- El esquema va como JSON Schema escrito a mano (`ESQUEMAS_JSON`); un test
  exige que nombre los mismos campos que los de Zod del SDK.
- El modelo es el de la configuración de Claude Code del usuario
  (`CENTRO_MANDO_MODELO_CLI` lo cambia); la respuesta dice cuál fue.
- Un error o el límite de uso del plan se dice y la pieza queda en plantilla.

### Medido el 2026-10-12, en esta máquina (claude 2.1.227, plan del usuario)

```
llamada mínima de prueba                 11 s
interpretar una pregunta táctica         12 s
redactar una pieza · esfuerzo medium     50 s
redactar una pieza · esfuerzo low        18 a 23 s   ← el que quedó (CENTRO_MANDO_ESFUERZO)
```

Probado de punta a punta desde la pantalla con el libro real de APdeB
Zona B: «Redactar con IA» sobre CR-02, 23 s, guarda limpia, dato intacto.
La pregunta del ejemplo se tradujo bien, y «puntos tras pérdida» volvió
como «no se puede».

### La redacción es A PEDIDO

Ya no se redacta sola al abrir la bandeja: cada tarjeta tiene **✍️ Redactar
con IA**, una llamada por pieza y tono, que queda guardada. **🌶️ Ajustar
tono** vuelve a ser instantáneo (cambia el orden de los ganchos y la
píldora) y deja el botón de redactar listo para ese tono. Al cambiar de
zona las tarjetas viejas se van en el acto: un clic sobre una de ellas
mandaba su pieza con la zona nueva.

### LO QUE LA GUARDA NO VE

La guarda numérica comprueba que cada número EXISTA en la pieza, no que
esté bien usado. En la prueba real el modelo escribió «esa diferencia de
14 puestos» con un 14 que en la pieza era una diferencia de rating, y
pasó. Se reforzó el prompt (cada número conserva su unidad) y la tarjeta
de toda pieza redactada por IA dice que hay que leerla contra el dato
antes de aprobar. **La revisión humana no es opcional.** También puede
agregar una condición de volumen a una pregunta («al menos 2 triples»):
queda dicha en «Entendí:» y a la vista en los controles.

### La redacción que llega HECHA · `POST /api/bandeja/redactar` con `redaccion`

Una sesión de Claude Code puede escribir la redacción y mandarla. Pasa
por **las mismas guardas** (`LLM.filtrar` contra `LLM.piezaDe(base)` y el
anonimato) y no llama a ningún modelo. Es lo que usa `/agencia`, y es el
motivo por el que el comando tiene prohibido editar `bandeja.json` a mano.

### `/agencia` · `.claude/commands/agencia.md`

| | |
|---|---|
| `/agencia` | estado: qué hay en la cola de Canva y qué falta medir |
| `/agencia canva` | publica los HTML en `placas-tmp/`, espera a Pages, importa a Canva, marca la cola y BORRA la carpeta. Pide confirmación antes de publicar |
| `/agencia quincena <liga> <zona>` | arma la bandeja, redacta las piezas elegidas, muestra lo que rechazó la guarda y aprueba las que el usuario diga |

Corre en una sesión de Claude Code (terminal o app), que es donde vive el
conector de Canva: la página sigue sin poder importar. No está probado de
punta a punta: la importación real pide la confirmación del usuario.

## 109. LA NARRATIVA DE REFERENTE · placas dinámicas, copy y prompt alternativo (2026-10-12)

Pedido del club: que los agentes escriban como **referente y analista
táctico de autoridad**, con la estructura y la línea gráfica del carrusel
«PROBLEMA REAL» de la cuenta en Canva (*¿A qué velocidad se juega en La
Plata?*, diseño `DAHWBVml8X8`), que se leyó con el conector.

### Los cuatro momentos, y la cantidad de placas LIBRE

```
gancho      1     la tensión, la paradoja o el punto de quiebre
evidencia   1+    el problema y los números del libro, un concepto por placa
propuesta   1+    qué significa en cancha · es LECTURA, no un hecho medido
cierre      1     conclusión + pregunta que invita a comentar
```

Entre 4 y 10 (`MIN_PLACAS`, `MAX_PLACAS`), en ese orden:
`M.estructuraDePlacas`. El modelo decide cuántas según el tema; en las
pruebas reales dio 7 y 8 para CR-01.

- **Carrusel** → `placas` (`{rol, titulo, texto, destacado}`), `guion` vacío.
  **Reel** → `guion` con sus marcas de tiempo, `placas` vacío. **Stories** →
  ninguno: sus placas son los rankings diseñados.
- **Sin IA también hay placas**: `M.placasDe(p)` reparte el guion del
  generador en los cuatro momentos, sin agregar una palabra.

### Las guardas sobre lo nuevo (`LLM.filtrar`)

- El **texto, el título y el destacado** de cada placa y el **copy** pasan
  la guarda numérica. Una placa del medio con un número ajeno se SACA; si
  falla el gancho o el cierre, o lo que queda ya no tiene la estructura,
  se descartan todas y la pieza vuelve a su guion. Un copy con un número
  ajeno se descarta entero y queda el de plantilla.
- El anonimato se verifica también sobre placas y copy.
- `*así*` resalta en naranja SOLO en el título de una placa; en cualquier
  otro campo los asteriscos se sacan (el modelo los ponía en el copy).
- **La lectura táctica es opinión del analista**: el prompt la pide como
  lectura («esto te pide…») y prohíbe hechos sobre equipos, jugadores,
  planteles o canchas que la pieza no trae. El carrusel de referencia sí
  los tiene («bases con experiencia», «dimensiones de las canchas»):
  eso lo sabe quien lo escribió, no el libro, y ninguna guarda puede
  verificarlo. **Leer la propuesta antes de aprobar.**

### El copy y el prompt alternativo

- **Copy sugerido**: el de la IA (`p.copy`) o, sin IA, `M.copyPlantilla`
  (gancho, dato, pregunta, llamado a comentar y hashtags, todo de la pieza).
- **Prompt alternativo** (`M.promptDeCopy`): lo arma EL CÓDIGO, no un
  modelo. Lleva la pieza, las placas, los números de respaldo y la regla
  de no inventar números escrita adentro. Está siempre, con o sin IA.
- Los dos salen en la tarjeta con su botón de copiar (`POST /api/copy`), y
  al aprobar van al `.md` y al `.json` de la pieza.
- Desde el punto 110 los hashtags del copy los pone el código, no el modelo.
- El llamado a la acción es fijo: «Comentá «CONTEXTO»…» (`CTA_COMENTARIO`),
  el mismo del carrusel de referencia. Lo pone el diseño en la placa de
  cierre; al modelo se le dice que no lo escriba ahí.

### La línea gráfica de `placasHtml`

Azul noche `#0a1930` con el isotipo de marca de agua, esquinas celestes,
«MOTORSTATS AR» arriba, píldora naranja `#f5a623` en el gancho, barra
celeste `#74acdf` con texto oscuro por sección, tarjetas, flecha de
«seguí» y el pie «Link en Bio | @motorstats.ar» con el logo. Barlow
Condensed 800 en títulos, Barlow en el cuerpo. El cuerpo baja de tamaño
según el largo del texto (`cuerpoDe`). No reproduce los gráficos del
original (semáforos, flechas): eso sigue siendo trabajo de Canva.

### Medido

Redactar con placas y copy tarda **~43 s** por Claude Code (antes ~20 s:
escribe bastante más). En las pruebas reales los números salieron bien y
la guarda no descartó nada, pero el modelo volvió a llamar «puestos» a
una diferencia de rating: la clave de CR-01 pasó a llamarse
`diferenciaMaximaDeOrtgEntreLasDosVaras` para que diga qué mide. **Un
nombre de dato ambiguo en una receta es una invitación a ese error.**

## 110. «A MEDIDA» CON TEXTO LIBRE Y LA VOZ DE ENTRENADOR-ANALISTA (2026-10-13)

Dos pedidos del club: que «A medida» deje de estar atada a una lista de
métricas precargadas, y que la redacción deje de describir el número y
pase a interpretarlo. `test-centro-mando.js` fija todo lo de acá.

```
centro-mando/libre.js        PURO: el intérprete LOCAL del texto libre
centro-mando/explorador.js   suma el catálogo completo del libro y el cruce de dos métricas
centro-mando/servidor.js     POST /api/libre
centro-mando/motor.js        VOZ, CAPAS y ESTILO: una sola voz para el redactor y el prompt alternativo
```

### 1 · La idea libre · sin modelo

En «A medida» se escribe una métrica, dos para cruzar o una hipótesis
entera, y `LIBRE.interpretarLibre(texto, E.catalogo(idx))` la lleva a un
pedido del Explorador. **Es local y determinista: no llama a Claude**, así
que es instantáneo y no gasta del plan. La pregunta táctica con IA sigue
en el Explorador (punto 107).

- **EL CATÁLOGO ES EL DEL LIBRO** (`E.catalogo(idx)`): toda métrica del
  registro del núcleo con al menos un valor en ese nivel. Medido en la
  demo: 44 por jugador, 55 por equipo y 44 por partido, contra las 26, 18
  y 17 de la lista corta (`E.METRICAS`, que sigue siendo la de las
  casillas del laboratorio). `E.explorar` valida contra el catálogo
  completo; `E.pedido` sin libro, contra la lista corta. `VAL` y `+/-`
  quedan afuera (puntos 3 bis y 4).
- **Cómo lee**: siglas de la planilla tal cual («USG%», «drtg», «efg opp»);
  conceptos de cancha (`CONCEPTOS`: «ritmo», «corren», «pérdidas», «van a
  la línea»…) con candidatas EN ORDEN —«eficiencia» es ORTG en un equipo y
  PPP en un jugador—; y por parecido de raíz («reboteadores» → rebote),
  salvo las raíces de `RAIZ_AMBIGUA` («contra» abre «contrario», «genera»
  abre «general»).
- **NUNCA APROXIMA EN SILENCIO.** Cada cosa entendida viaja con la frase
  que la disparó y cómo se resolvió (sigla, concepto, parecido o
  APROXIMACIÓN). «Puntos de segunda oportunidad» usa el rebote ofensivo y
  lo dice; «suplentes» usa los minutos y dice que el libro no sabe quién
  arranca (la regla de titularidad del punto 9).
- **Lo que no existe se dice y no se inventa** (`NO_EXISTE`): altura,
  edad, posición, cuartos, clutch, quintetos, zona de tiro. Sin ninguna
  métrica reconocida, `ok: false` con cómo escribirlo.
- **Las condiciones** («menos de 15 minutos», «al menos 3,5 libres
  intentados») van con la métrica que tienen pegada después, o antes. Una
  sin métrica cerca NO se aplica y se avisa. El número es el que escribió
  quien opera: el intérprete no decide ninguno.
- **Un porcentaje sin piso de intentos se AVISA**, no se le inventa la
  condición: el aviso dice cómo pedirla.
- **El nivel**: el que se fuerza en el selector, el que nombra el texto, o
  jugadores si se habla de personas («tiradores», «suplentes»); si no,
  equipos. La lectura lo dice siempre.

### 2 · El cruce de dos métricas · lo único que el Explorador calcula

Con dos métricas, `E.explorar(..., { cruce: [a, b], grupo })` parte a los
que cumplen por la MEDIANA de cada una, cuenta los cuatro grupos y, con 8
casos o más (`MIN_CRUCE`), informa Pearson a dos decimales con su fuerza
(nula < 0,2 · débil < 0,4 · moderada < 0,7 · fuerte).

- La tabla es SOLO el grupo pedido (por defecto, altos en la primera y
  bajos en la segunda). El grupo lo lee el intérprete de la palabra
  pegada a cada métrica: «más»/«menos» van por el valor; «mejor»/«peor»
  se dan vuelta en una métrica invertida (peor defensa = DRTG alto). El
  selector de la pantalla le gana al texto.
- «Alto» y «bajo» son contra la mediana de ese grupo, no un juicio.
- Entre zonas no se cruza.
- La propuesta (`E.aPropuesta`) cuenta el grupo, las medianas, el n y la
  relación, y su guion trae la línea «que dos números se muevan juntos no
  dice cuál causa al otro».

### 3 · `POST /api/libre`

Devuelve `{ ok, lectura, consulta, resultado, propuesta, avisos }`. La
tabla va con nombres (es local, como la del Explorador); la propuesta sale
por `propuestaAnonima`, el mismo camino del laboratorio: anónima SIEMPRE y
verificada. Si el texto nombra a un club o a un jugador, la propuesta sale
con el título del generador y se avisa. Con `aBandeja: true` queda arriba
de la bandeja, que es donde se redacta con IA.

### 4 · La voz · interpretar, no describir

`M.VOZ`, `M.CAPAS` y `M.ESTILO` son UNA sola voz: las usa
`LLM.SISTEMA_REDACCION` y `M.promptDeCopy` (hay test que exige las mismas
líneas en los dos). Las capas que tiene que tener una pieza:

| Capa | Qué es |
|---|---|
| EL POR QUÉ | el mecanismo de juego detrás del número, como lectura general |
| EL DOLOR | qué decide a ciegas el cuerpo técnico que no lo mira |
| EL BENEFICIO | qué decide distinto el que lo domina |
| LA OTRA MIRADA | el ángulo que discute el sentido común de la categoría |
| PREGUNTAS DISPARADORAS | de auditoría, contestables mirando al propio equipo |

Los cuatro roles de placa NO cambiaron (`estructuraDePlacas`): el por qué
va en una placa de evidencia propia; dolor, beneficio y otra mirada, en
las de propuesta; las preguntas, en el campo `destacado` y en el cierre.
El copy va más hondo que las placas, hasta 2.100 caracteres.

**Las guardas no se aflojaron**: «la profundidad se gana con lectura, no
con números nuevos», y el por qué y el dolor son lecturas GENERALES del
juego, nunca un hecho sobre alguien.

### 5 · Tres correcciones que salieron de leer la redacción real

Medido el 2026-10-13 con `claude -p` sobre APdeB Zona B: CR-01 en 29 s
(10 placas) y un cruce libre uso × pérdidas en 30 s (8 placas), nada
descartado por la guarda. Los dos arreglos que estaban sin probar
funcionan: el copy sale sin asteriscos y la diferencia de rating ya no se
llama «puestos».

- **LOS HASHTAGS LOS PONE EL CÓDIGO** (`filtrar`: saca los del modelo y
  agrega `M.HASHTAGS`). El modelo escribió `#basquetfemenino` en una liga
  masculina: un hashtag es una afirmación sobre el torneo que ninguna
  guarda puede revisar.
- **Los decimales se piden con coma**: salían «86.2» porque así figuran en
  el JSON de la pieza. La guarda ya los toma como el mismo número.
- **Una pregunta de gancho sin cerrar se cierra**, no se tira.
- La regla «las capas no se anuncian como rótulos» («El dolor de no
  verlo:») se sumó DESPUÉS de la última redacción real y no se volvió a
  probar contra el modelo.

### Lo que sigue igual

- La revisión humana no es opcional: la guarda comprueba que el número
  exista, no que esté bien usado; el por qué y la propuesta son opinión.
- El intérprete libre es un vocabulario escrito a mano: un concepto que no
  esté en `CONCEPTOS` no se reconoce. Se agrega ahí (un test exige que
  toda candidata sea una métrica del registro del núcleo).
- Verificado al revés, once mutaciones, todas caen: aproximar en silencio
  2, callar lo que no existe 3, la tabla del cruce sin filtrar 2, sin
  verificar el anonimato 2, el redactor sin las capas 2, y 1 cada una el
  aviso del piso, «peores» sin dirección, la correlación con muestra
  chica, explorar con la lista corta, el reintento sin anonimizar y el
  prompt alternativo sin las capas.
- `.claude/launch.json` suma `centro-mando-prueba` (puerto 8771, datos en
  una carpeta temporal) para probar sin tocar la bandeja de verdad.

## 111. VICTORIAS EN EL EXPLORADOR, TEXTOS SIN CORTAR Y LA TESIS DE VESTUARIO (2026-10-13)

Auditoría del club sobre la pregunta «¿cómo influye el RO% en las
victorias?»: no había métrica de resultado, el título salía cortado
(«…en toda la lig»), el dato decía «1 quedan altos» y la redacción leía
la tabla. `test-centro-mando.js` fija todo lo de acá.

### 1 · `% de victorias` · una métrica de resultado, fuera del núcleo

`E.EXTRAS['WIN%']` (rótulo «% Victorias»): ganados sobre partidos, del
`e.record` que el índice ya arma. **No se agregó al registro del núcleo**
(el servidor lo copia byte a byte): vive en el Explorador, y `def`,
`rotulo`, `mostrar` y `leerEquipo` la resuelven. Existe para equipos y
zonas; a nivel jugadores o partidos el intérprete dice que no hay dato.

- **Desde el punto 112 el récord es el de la tabla de posiciones**, con los
  partidos sin estadísticas cargados a mano.
- El rating neto ya estaba (`NET RTNG`); se sumaron las formas de
  escribirlo («netrtg»), «TOV%» → `PePP%`, «victorias», «ganan», «win%»,
  «%V» → `WIN%`, y «dominan el cristal» → `RO%`.

### 2 · Una pregunta de INFLUENCIA pide la tabla entera

Con «influye», «decisivo», «impacta», «pesa», «relación» y sin una palabra
de dirección, el grupo del cruce es `todos`: la tabla completa ordenada por
la primera métrica, no una esquina. El cruce informa además **cuánto tiene
de la segunda cada mitad de la primera** (`medianaBEnAltosA`,
`medianaBEnBajosA`): es la lectura de influencia que una correlación sola
no deja ver.

### 3 · Ni un texto cortado, ni una concordancia rota

- **`E.tituloDe(texto, max)`**: si entra, entero; si no, su primera
  oración; si tampoco, vacío y el título lo arma el generador
  («Rebote ofensivo y % de victorias: qué dice el cruce»). La idea libre
  usa 90 caracteres.
- **`M.recortar(texto, max)`**: lo que la IA manda de más se corta en el
  fin de una oración o de una palabra, con «…». Reemplaza a todos los
  `slice` de `LLM.filtrar` (gancho, título, texto y destacado de placa,
  copy).
- **`E.datoDeCruce`**: la concordancia sale de n («1 queda alto», «4
  quedan altos», «De 1 equipo», «Con 1 caso»).

### 4 · La voz · tesis de vestuario

`M.VOZ`, `M.CAPAS` y `M.ESTILO` suman:

- **LA TESIS DE VESTUARIO**: una postura táctica discutible, plantada en la
  placa 1. El prompt dice qué NO es una tesis (una generalidad, o el dato).
- **El dolor en la moneda del juego**: posesiones regaladas, puntos por
  posesión, desgaste, golpe anímico del cierre — **sin números inventados**.
- **Punch**: títulos de hasta ocho palabras y léxico de cancha rioplatense.
- **El copy es un artículo de opinión**: tres párrafos y tres preguntas de
  auditoría.
- **«Si el dato es flojo, la postura es ESA»**: no se infla.

### La prueba de fuego · medida el 2026-10-13, APdeB Zona B

59 s con `claude -p`, 8 placas, nada descartado. Los 6 equipos sobre la
mediana de RO% tienen una mediana de 54,8 % de victorias contra 45,0 % de
los de abajo, con r = 0,23 sobre 12 casos. **El modelo tituló «El rebote
ofensivo no te garantiza nada»**: tomó la postura que el dato sostiene, que
es la contraria a la intuición del pedido. Es lo que se le pide; con otro
libro la tesis puede ser la opuesta.

Leída contra el dato: los números están bien usados; escribió «prioridad
número uno» (un número en letras, que el prompt prohíbe y la guarda no ve)
y un par de frases de lectura flojas. **La revisión humana sigue siendo
obligatoria.**

## 112. TRES AJUSTES DE CIERRE DEL CENTRO DE MANDO (2026-10-13)

El club aprobó la voz del punto 111 y pidió tres ajustes.

### 1 · El % de victorias es el de la tabla de posiciones

El libro no trae una hoja de posiciones: la tabla del panel es el récord
del índice MÁS los partidos sin estadísticas que el club cargó a mano
(punto 44), que viven en el catálogo. `E.conRecordDeTabla(idx, mapa)` le
cuelga al índice ese récord (`idx.recordOficial`), armado con la MISMA
fusión de Clasificación (`SGADD_CLASIF.filasPorEquipo` +
`manualesDelTramo`), y `WIN%` lo usa.

- El servidor lo hace en `indiceDe`, con `MUT.manualesDeZona`: en la
  zona de un torneo son la unión de lo que cargaron sus clientes (punto 102).
- **Los promedios no se tocan**: `e.record`, `e.pj` y toda métrica siguen
  saliendo solo de los partidos con box score.
- Si el catálogo no se puede leer, queda el récord del libro. La tabla dice
  cuál se usó (`resultado.victorias: { fuente: 'tabla' | 'box', manuales }`).
- Medido en APdeB Zona B: 2 partidos manuales; el % de tres equipos cambió
  (35,0 → 33,3 · 40,0 → 42,9 · 20,0 → 19,0) y el r del cruce con RO% pasó de
  0,23 a 0,21.

### 2 · La guarda de números en letras · `LLM.numerosEnLetras`

La guarda numérica solo ve cifras: «prioridad número uno» la esquivaba.
`filtrar` descarta ahora también el texto que escribe un número en
letras, en TRES familias y solo tres:

| Familia | Ejemplos |
|---|---|
| orden y prioridad | «número uno», «el primero», «en segundo lugar», «top tres» |
| cantidades de la liga | «seis equipos», «tres de cada cinco», «doce puntos» |
| fracciones | «la mitad de la liga», «más de la mitad», «un tercio» |

**Un cardinal suelto NO se marca**, y se midió por qué: con «dos», «cuatro»
a secas, una redacción real perdía cuatro textos válidos («dos métricas,
dos decisiones», «los cuatro grupos») y con el cierre caían todas las
placas. Tampoco el léxico del juego (`LEXICO_CON_NUMERO`: «segunda
oportunidad», «tiro de tres», «uno contra uno») ni «la mitad de arriba».

### 3 · Términos exactos de cancha

`M.ESTILO` suma «TÉRMINOS EXACTOS, no metáforas»: contraataque rival,
balance defensivo, puntos de transición, retroceso; y que quienes corren o
defienden son jugadores y equipos, nunca una zona de la cancha (el modelo
había escrito «la pintura rival que corre»).

### Medido

Redacción real de control (44 s): «el rival sale de contraataque», «el
balance defensivo de transición»; la guarda de letras descartó una placa
del medio por «la mitad», y las otras siete quedaron en pie.

Verificado al revés, cuatro mutaciones, cae una cada una: el % ignorando la
tabla, sin la guarda de letras, la guarda sin respetar el léxico y el
servidor sin colgar el récord.

## 113. LO QUE SE VE ES LO QUE SE CUENTA · filas, volumen, autochequeo y conectores (2026-10-13)

Auditoría del club: el resumen hablaba de 12 equipos y la tabla mostraba
10, así que al contar filas parecía que la IA se equivocaba. No se
equivocaba: el resumen se calculaba sobre todos y la tabla salía con el
tope de un ranking. `test-centro-mando.js` fija todo lo de acá.

### 1 · Un cruce se muestra entero

- **`libre.js`**: un cruce sin tope pedido va con el máximo del
  Explorador (50), no con los 10 de un ranking. Con 12 equipos se ven los 12.
- **Cada fila trae `sobreA` y `sobreB`**: de qué lado de cada mediana cae.
  La pantalla y la placa dibujan la **línea de la mediana** (cuando la
  tabla va ordenada por la primera métrica) y ▲▼ contra la segunda.
  Contando las marcas sale el resumen; hay un test que lo cuenta.
- **`cruce.base`**: «Medianas calculadas sobre N = 12 equipos del libro,
  todos los que tienen las dos métricas.»
- **`enTabla`** (cuántos hay) contra `filas.length` (cuántos se
  muestran): la pantalla dice «Se muestran las 12 filas: todas» o «50 de
  130», y cuando no entran todos la propuesta lo lleva en `avisos`.
- **La IA lee las mismas filas que se ven** (`piezaDe` → `numeros.filas`,
  con sus marcas) y los `avisos` de la pieza como `limites`.
- **La placa «LOS NÚMEROS»** muestra hasta `M.FILAS_EN_PLACA` (12), con la
  línea de la mediana, las marcas, la N y «se muestran X de Y» si recorta.

### 2 · El volumen, en la columna de al lado

`E.VOLUMEN` suma `eFG%`, `TS%` y `RTL%` → `TCI`, y `PePP%` y `PPP` →
`PLAYS`. `E.pedido` pone el volumen **pegado a cada efectividad de la
tabla**, no solo a la que ordena (`columnas[].volumenDe`). Si quien pide
ya lo ubicó, no se mueve. Entre zonas solo acompaña a la métrica de orden:
una columna de intentos no es una «diferencia entre zonas».

### 3 · El autochequeo · `M.autochequeo(p)`

Tres preguntas por pieza, a la vista en cada tarjeta (`/api/copy`):

| | Qué comprueba el código |
|---|---|
| filas | que las filas en pantalla, en la placa y en lo que lee la IA sean la N del resumen |
| volumen | que cada efectividad tenga su volumen a la vista y, en jugadores o partidos, un piso pedido |
| copy | 3 párrafos, 3 preguntas, sin rótulos, sin copiar el dato del generador, y las tres capas señaladas |

**Las capas las señala el modelo y las verifica el código**: la redacción
devuelve `capas: { porQue, dolor, beneficio }` con la oración TEXTUAL del
copy donde está cada una, y `LLM.filtrar` solo acepta la cita que está en
el copy, mide una oración y no repite a otra. **Es un chequeo de forma**:
si la capa está bien pensada lo decide quien aprueba, y la tarjeta lo dice.
`ok` es `null` cuando no aplica (una receta sin tabla, un copy sin redactar).

### 4 · La redacción reemplaza, no se superpone

`aplicarRedaccion`: con ganchos de la IA, los de plantilla se van de la
tarjeta (quedan solo si la guarda tiró todos los de la IA). El copy de la
IA reemplaza al de plantilla en la tarjeta, el `.md` y el `.json`.

### 5 · Los conectores · `GET /api/conectores`

Botón «Conectores…» del encabezado. Comprueba, sin leer un libro: el
catálogo (y si es el de Upstash o el respaldo), el libro de cada zona de
`GC.LIGAS`, el `torneos/<id>.json` de la zona, los paquetes de
play-by-play, el manifiesto de escudos, la cola de Canva **con sus HTML**,
la bandeja, el historial, la plantilla de Stories y el motor de IA.

- Lo que se lee del repo va por `REPO`; lo que se escribe, por `RAIZ` a
  `contenido/` (hay un test que lo separa).
- **Qué liga usa qué libro sigue escrito en `GC.LIGAS`**: no se descubre
  solo. Una liga nueva se agrega ahí.
- Medido el 2026-10-13: 25 de 27 en orden; faltan los paquetes de
  play-by-play de LAB 2026-27 Norte y Sur (la temporada no arrancó).

### Medido

Prueba de fuego en APdeB Zona B, redacción real (68 s): 12 filas en
pantalla, placa e IA; 3 ▲ arriba de la línea de la mediana, que es el «3
altos en las dos» del resumen; autochequeo 3 de 3, con las tres citas en
el copy. La guarda de letras sacó una placa por «la mitad de los equipos».

Verificado al revés, diez mutaciones, todas caen: el cruce recortado a 10
(8), las marcas mal puestas (2), la tabla recortada sin avisar (2), el
autochequeo de filas en verde fijo (2), y una cada una el volumen solo
para el orden, los otros dos autochequeos, las capas sin verificar, los
ganchos superpuestos y la cola sin revisar.

## 114. EL BUSCADOR DEL CENTRO DE MANDO · honestidad muestral antes que redacción (2026-10-13)

Pedido del club: frenar la generación de piezas y asegurar la base. Si el
dato es flojo, la IA redacta bien algo que está mal. `test-centro-mando.js`
fija todo lo de acá; alcanza a «A medida» (`libre.js`) y al Explorador.

### 1 · Una variable que el libro no trae NO se ignora en silencio

`NO_EXISTE` distingue las VARIABLES que faltan (`v`: EDAD, ALTURA,
NACIONALIDAD, POSICIÓN, datos por cuarto, clutch, quintetos, zona de tiro)
de lo que el panel no usa (`+/-`, valoración). Con «U23», «menos de 23
años», «extranjeros», «más de 1,95 de altura»:

- sale `omitidos: [{ variable, texto }]` con el aviso literal: «⚠️ El libro
  actual de <liga> no contiene la variable EDAD. Se desactiva este filtro
  para evitar datos engañosos.»;
- **el número de esa condición NO se le pasa a la métrica de al lado**:
  «puntos de jugadores de menos de 23 años» ya no filtra PTS < 23. Era el
  peor modo de fallar —un filtro que nadie pidió— y estaba ahí;
- **el servidor no arma la pieza** (`propuesta: null`, `pideAceptar`): la
  tabla se muestra con el aviso, y la propuesta recién sale con «Seguir sin
  los filtros desactivados». Aceptada, el título lo arma el generador —el
  texto prometería el filtro— y el aviso viaja en la pieza hasta la IA.

### 2 · El cruce ya no se fuerza

| Lo que se escribe | Lo que sale |
|---|---|
| dos métricas con «contra», «vs», una dirección en cada una o una pregunta de influencia | cruce por mediana (punto 110) |
| dos métricas sin esa señal, o tres o más | **tabla multivariable** con todas las columnas, ordenada por la primera |
| «índice», «combinado», «en conjunto» | la misma tabla, ordenada por el **índice combinado** |

El índice es el promedio de los percentiles de cada métrica ENTRE LOS QUE
CUMPLEN, con el mismo peso y la dirección de cada una dada vuelta donde
menos es mejor. Es una posición relativa, no un dato del libro, y la
columna lo dice.

### 3 · Dos escalas, y no se mezclan

`escala: 'total'` («totales», «acumulados», «en la temporada», o el
selector): las CUENTAS (`E.ACUMULABLES`) pasan al total del tramo y la
columna se rotula «tot.»; una tasa es la misma en las dos. El total de un
jugador sale de su acumulado y, si el libro no lo trae, de **sumar su
partido a partido con ese equipo** — nunca de multiplicar el promedio (hay
un test con un promedio mal cargado). «Rebotes totales» es una métrica,
no una escala: las palabras de la consulta se leen FUERA de las métricas.

### 4 · El piso de volumen automático · `E.pisoDeVolumen`

Al ordenar o cruzar por una efectividad a nivel jugadores (`pisoAuto`,
que pide el intérprete), el Explorador aplica y DICE:

- MIN ≥ el umbral de calificación de la liga (`idx.liga.minJugador`),
  salvo que se haya filtrado por minutos a propósito;
- PJ ≥ 3, la regla de la muestra del punto 4;
- el volumen de esa efectividad ≥ el **cuartil más bajo** de los que
  califican (medido en APdeB Zona B: T3I ≥ 1,2; en la demo, 1,9).

Lo pedido a mano no se pisa. En equipos no hace falta (temporada entera).
En partidos y en el laboratorio armado a mano no se aplica: ahí el
diagnóstico dice «SIN PISO» y no certifica. **Esto revierte la decisión
del punto 110** de solo avisar: el club pidió que el piso se aplique.

### 5 · Solo activos

`activos: N` («activos», «sin bajas», «últimas 6 fechas», o el selector):
quedan los que sumaron minutos en alguna de las últimas N fechas de SU
equipo (4 por defecto, la racha del buzón). Es lo que el libro puede decir;
el estado que marca el cuerpo técnico vive en el panel de cada club y no
se lee acá.

### 6 · El diagnóstico de calidad · `resultado.calidad`

Va ANTES de la tabla y adentro de la pieza (`datos.calidad`):

| | |
|---|---|
| muestra | la N validada y si la vista la muestra entera |
| filtros | los aplicados (con cuántos sacó cada uno) y los desactivados por falta de columna |
| piso | el piso de volumen confirmado, con sus números |
| escala | por partido o totales |

`certificado` es los tres en verde y nada desactivado. **Un ranking no es
un recorte** (sus 10 primeros son lo pedido); un cruce o un índice que no
entran enteros en la vista SÍ lo son, porque sus números salen de todos.

### Lo que este diagnóstico NO certifica

Que el libro esté bien cargado. Un box score truncado o un promedio a
medio recalcular (puntos 3 ter y 66) los denuncia el Diagnóstico del
panel, no este buscador: acá se certifica que la tabla dice lo que se
pidió, sobre quiénes, y con qué piso.

### Verificado

En el navegador contra APdeB Zona B: «jugadores U23 con más puntos» no
arma la pieza hasta aceptar; «minutos, uso, plays y puntos de los
jugadores activos» da una tabla de cuatro columnas sobre 93 (25 afuera por
inactividad); «triples de los jugadores» sale con su piso. Al revés, doce
mutaciones, todas caen (el piso sin el volumen, 4).

## 122. LA CORRIDA SIN NADIE · `npm run auto-process`, render local y Bahía Blanca (2026-10-15)

- **`npm run auto-process`** (`auto-process.js`, con un `package.json` de raíz
  que SOLO declara comandos: el panel sigue sin dependencias). Corre ingesta →
  auditar → contenido → render. Los hijos corren con `CENTRO_MANDO_MOTOR=no`:
  ningún paso llama a un modelo. Un paso que falla no frena a los demás.
  Log e informe en `contenido/auto-process/`. Aprobar piezas sigue siendo
  manual. La tarea de Windows NO se cambió: la acción nueva está en
  `OPERACION_ECOSISTEMA.md`, punto 0.
- ~~**`centro-mando/renderizar.js`**~~ **REEMPLAZADO por el punto 123** (el club no quiere archivos locales). Era: cada `section[data-document-role="page"]`
  pasa a PNG del tamaño de la placa, y el HTML entero a un PDF de una placa por
  hoja. Usa el Chrome de la máquina por CDP (sin puppeteer ni playwright). Con
  `--pendientes` recorre la cola y anota `render` en cada pieza, sin cambiarle
  el estado. Medido: 4 piezas, 26 placas, 1080×1350 y 1080×1920.
- **LICENCIAS sale del auditor** salvo con `--licencias`: todo se opera con la
  cuenta de administración, y el motor le saltea la licencia (v104). El gate
  del motor NO se tocó.
- **Prefijo de división**: `SGADD.quitarOrdinal` (núcleo, y `LOGOS.normalizar`
  la usa) saca `1°` / `1º` / `1ª` del principio del nombre. **Exige el signo
  ordinal**: el regex que se pidió (`/^(\d+[°ºª\.\-]?\s*)+/`) también comía el
  número de «9 DE JULIO» o «25 DE MAYO». `limpiarNombre` y `claveEquipo` lo
  aplican, así que lo heredan el servidor, la ingesta y los generadores.
- **`logos/bahia-blanca/index.json`**: los 12 equipos del libro resuelven.

## 123. LAS PIEZAS A CANVA POR LA API, SIN CLAUDE Y SIN ARCHIVOS LOCALES (2026-10-16)

Pedido del club: nada de PNG ni PDF en carpetas locales; el circuito es
Drive ↔ Sheets ↔ Pages ↔ Plataforma ↔ Canva, y corre solo. Guía y la
configuración de una vez en `OPERACION_ECOSISTEMA.md`, punto 0 bis.

```
centro-mando/pdf.js     el PDF de un HTML aprobado, EN MEMORIA (Chrome por CDP, sin dependencias)
centro-mando/canva.js   autorizar (una vez) · estado · importar [--ensayo]
```

- **La Connect API de Canva NO importa HTML** (solo PDF, PPTX, DOCX y formatos
  de Office/Adobe). Lo único que convertía HTML en diseño era el conector de
  Claude. Por eso viaja un PDF: una placa por hoja, del tamaño de la placa.
- Circuito: pendiente → `placas-tmp/<pieza>.pdf` (+ el HTML) → commit SOLO de
  esa carpeta y push → Pages → `POST /rest/v1/url-imports` (`mime_type:
  application/pdf`) → sondeo del job → `importada` con `canva` (edit_url) y
  `canvaId` → se borra de `placas-tmp/`, commit y push.
- **OAuth con PKCE, una vez**, con redirección a `http://127.0.0.1:8772/oauth/redirect`.
  El permiso vive en `centro-mando/.canva-token.json` (gitignore). Canva ROTA el
  refresh token en cada uso: se guarda el nuevo antes de usar el acceso.
- **El permiso se mira ANTES de publicar**: sin él no queda nada a la vista.
- **Publicar exige main al día con origin** y nunca arrastra otros cambios.
- Pages que no sirve a los 20 min → `publicada`, se importa la corrida
  siguiente. Errores transitorios de Canva, hasta 3 intentos; uno definitivo
  deja `error` y retira el PDF.
- `auto-process` corre `canva` como paso 4 (en lugar del render). Con la cola
  vacía no necesita la app; con piezas pendientes y sin app, falla diciéndolo.
- Se conservan el saneo de `1°`, el matcheo de escudos y el salto de LICENCIAS.
- **No verificado contra Canva**: hace falta crear la app y autorizarla. El
  PDF en memoria sí se midió (CR-03: 6 placas, 6 hojas, 855 KB).

## 181. LA AGENCIA, A LA VISTA · rutinas sin sesión, banco de ideas y tablero (2026-11-17)

Las rutinas de marketing corren **solas en Windows**, sin la app de Claude abierta, y la dirección las maneja desde el Centro de Mando. Todo vive en `contenido/` (ignorada por git) salvo `centro-mando/agencia.js` y `agencia-ui.js`.

- **Tareas de Windows**: `MotorStats Agencia Diaria` (08:06), `MotorStats Agencia Semanal` (lunes 09:30) y `MotorStats Centro de Mando` (al iniciar sesión, deja el servidor en `http://127.0.0.1:8770`; acceso directo «Agencia MotorStats» en el escritorio). Se registran con `contenido/vigilancia/automatizacion/programar.ps1 -Registrar`. Si la PC estaba apagada, corren al prenderse. Las tareas equivalentes de la app («Programadas») quedan en pausa.
- **El ejecutor** (`correr.ps1 -Tipo diaria|semanal`): lee Instagram y sitios con un Chrome propio (`instagram.js`, solo lectura, 11 perfiles y los sitios que cargan por JS), baja las transcripciones de YouTube con **yt-dlp** (`transcripciones.js`, pip --user) y recién ahí llama a `claude -p` con permisos mínimos (lee todo, escribe solo en `contenido/vigilancia/`). La sesión de `claude` en la terminal tiene que estar iniciada (`claude auth login`).
- **La salida es estructurada**: `agencia/ideas/AAAA-MM-DD.json` con **5 ideas ordenadas de más a menos probable** (probabilidad con su porqué), hallazgos, decisiones sí/no y lo que no pudo ver, más el informe `.md` de lectura rápida.
- **El banco** (`agencia/banco.json`): cada idea con estado nueva · elegida · en-curso · aprobada · descartada. Lo descartado queda de reserva; la rutina lo lee para no repetir y respeta las notas y criterios de la dirección.
- **El tablero** (pestaña «Agencia» del Centro de Mando): lo que necesita decisión arriba, las 5 ideas, el trabajo en curso con las puertas P1-P10, lo que encontraron los agentes, el banco y un chat para hablarle a cualquier agente. «Elegir» lanza el circuito de puertas con los agentes `mkt-*` y escribe la ficha; **«Aprobar» solo anota la puerta P11: nada se publica ni se programa desde ahí**.
- **Instagram/YouTube**: sin login se leen los últimos posteos (texto completo, fecha, me gusta) y los videos (descripción y transcripción automática). Cursos pagos y apps con login no se tocan.
- **Agencia viva · Fase 1 (2026-11-28)**: tres cosas nuevas, todas en el banco local (nada a KV ni a planillas, nada se publica). **«Mi criterio»** (`POST /api/agencia/criterio`): reglas vigentes con interruptor, que se siembran UNA vez desde MEMORIA §15 (flag `sembrado`: si la dirección las borra no vuelven) y llegan a los TRES prompts (`promptProducir`, `promptPuertas`, `promptChat`, un solo helper `textoCriterio`) y al corredor diario por `agencia/criterio-vigente.md`; `estado()` devuelve todas las reglas y el `historial` aparte, para que el tope de 10 no las tape.
- **«Proponer»** (`POST /api/agencia/proponer`): la dirección carga consigna, formato, postura y referencias (texto: links o rutas que el servidor NO abre) y la idea entra con id `<hoy>-p<n>` y `origen:'direccion'` al mismo circuito (elegir, puertas, producir, aprobar); va primera en «Hoy» con la etiqueta «Tuya» aunque su día no sea el del último archivo de ideas, e `ingerir()` no la pisa. «Pedir que la completen» le pide al Content Manager los campos vacíos por el chat de siempre.
- **El hilo por idea**: `hablarConAgente` guarda el pedido como nota de la dirección (`para: <agente>`) ANTES de que conteste el agente y la respuesta se agrega al final, así «Aplicar» por índice no se mueve. Para probar sin `claude` real, `agencia.js` exporta `corredor.fn` (los tests lo reemplazan; `corredor.real` es el proceso real (`lanzarClaude`) y `correrClaude` despacha siempre por él, así un test que lo reemplaza por una función que lanza detecta cualquier camino al `claude -p` real); el backend se prueba con `AGENCIA_DATOS` en una carpeta temporal y un `require` fresco, porque `BASE` se fija al cargar.
- **Endurecido en la vuelta 2**: un banco que existe pero no se puede leer ya NO se siembra ni se pisa (error claro, archivo intacto; "no existe" sí siembra); `criterio-vigente.md` se reescribe en cada lectura si no coincide con el criterio y un fallo de escritura se loguea sin dejar `.tmp`; el doble clic en agregar regla es una sola regla; el título de una propuesta no se come a la idea de la rutina; un "PPP < 0,9" sobrevive (y desde la vuelta 3 no se quita ningún tag: todo se escapa al pintar); un agente que falla o contesta ilegible deja una nota de error que cierra la espera del hilo; «Pedir que la completen» no se ofrece con trabajo o pedido sin respuesta; una regla de más de 600 caracteres avisa en vez de recortarse.
- **Vuelta 3**: el servidor ya no saca tags de lo que escribe la dirección (`proponer` solo hace trim y recortes; todo se escapa al pintar, y «eFG%<TS% y USG%>20» parecía un tag); cada pedido y su respuesta (o su nota de error) guardan el mismo `trabajo`, así que cada espera se cierra con SU respuesta y un pedido cuyo trabajo ya no existe (el servidor se reinició) se avisa como «Se cortó… volvé a pedirlo» sin bloquear «Pedir que la completen»; `resumenIdea` rotula el hilo por autor y no mete las notas de error; «Convertir en regla» tiene guarda de doble clic y, si pasa de 600, copia el texto a «Agregar una regla»; `banco.json` se guarda atómico (`.tmp` + rename).
- **Deuda conocida (2026-11-28)**: `pedidosDe` mira solo los 12 trabajos más recientes, así que con un chat largo y 12 trabajos posteriores puede mostrar «Se cortó» con el trabajo vivo (y un error sin nota también dice «se reinició»): el arreglo es marcar el huérfano en el servidor con el Map completo. Los `guardar(b2)` dentro de los callbacks no tienen `try` ni reintento del `renameSync`: un EPERM/EBUSY de Windows tira el servidor y pierde la respuesta del agente.
- **Bucle A · borrador, supuestos, modelos y guardas sin IA (2026-11-28)**. Todo en el banco local; nada a KV ni a planillas, nada se publica.
  - **«Armar borrador»** (`POST /api/agencia/borrador {idea}`, trabajo `borrador`): `promptBorrador` pide la pieza completa (gancho, dolor, dato, lectura, límite, ejercicio, `criterioCancha`, placas 3 a 12) y le dice que **no frene por lo que falta**: un corte, una fuente o un umbral que no está se anota como SUPUESTO explícito, y un dato que no existe (sin play-by-play no hay «última pelota») se cubre con un PROXY declarado. Lo medido y el criterio de cancha van en campos separados. `validarBorrador` recorta lo que vuelve y se guarda en `i.datos` (sin pisar consigna, postura, referencias ni formato de la dirección), `i.supuestos` (cada uno `estado:'a-validar'`, `origen:'borrador'`) e `i.borrador`. Respuesta ilegible o error: nota `{quien:'borrador', error:true}` en el hilo y la idea queda igual. Rehacer reemplaza SUS supuestos a validar y conserva los que la dirección ya resolvió.
  - **Puertas con tres estados** (`ok` · `supuestos` · `frena`): la regla de quién frena se aplica en el servidor (`fusionarPuertas`, constante `PUERTAS_QUE_FRENAN`), no solo en el prompt. **Solo P3 y P5 pueden frenar**; el «frena» de cualquier otra pasa a `supuestos` y su corrección queda en `observacion`. P5 frena por privacidad, clientes, formativas, scouting privado o tono negativo; P3 solo por número inventado, contradicción con los datos o promesa imposible. Los `supuestos` que devuelve cada puerta se suman a `i.supuestos` sin duplicar (por `que` normalizado) con `origen:'Pk'`; una puerta descartada por la auditoría no aporta supuestos. Una puerta en `supuestos` pasa: no corta el recorrido y deja arrancar «desde» la siguiente.
  - **Modelos por tarea**: `MODELOS` (exportada) es la ÚNICA tabla (coordinar/P1/P2/P9/P10 haiku, P3/P5/P6/P7/P8/chat sonnet, borrador/P4/producir opus) y `ESFUERZO` solo lo que se usa. `argumentosClaude(opciones, plataforma, aislado)` es pura y arma `--model`/`--effort` desde `opciones.modelo`/`opciones.esfuerzo` (default sonnet/medium); cada `corredor.fn` pasa el de su tarea y el coordinador de puertas lleva en el prompt, generado desde la tabla, el `model` con el que tiene que llamar a cada agente. El renglón de `logs/consumo.jsonl` guarda el modelo y el esfuerzo REALES, y el log cuelga de `BASE` (en producción es el mismo archivo; en los tests, la carpeta temporal).
  - **Guardas sin IA**: (1) `puertas()` rechaza si `borradorCompleto(i)` falla («Falta el borrador: …», para TODAS las ideas); (2) `huella(b, i)` (sha1 de datos + supuestos que/valor/estado + pieza producida + criterio vigente, con claves ordenadas) se guarda en `i.huellaPuertas` al terminar una corrida de puertas válida y `estado()` expone `sinCambios` por idea: sin cambios se rechaza salvo `{forzar:true}` (la UI lo ofrece como «Revisar igual», en dos pasos); (3) borrador, puertas y producir no corren a la vez sobre la misma idea; (4) `estado()` expone `costos` por tipo (promedio de las últimas 20 corridas con `costoUSD`) y cada botón pesado dice «~0,98 USD» o «sin historial». Los supuestos salen en la tarjeta en un bloque propio, separado del criterio de cancha.
  - **Ajustes de la vuelta 2**: (1) `argumentosClaude` usa lista blanca (modelo ∈ valores de `MODELOS`, esfuerzo ∈ low|medium|high; lo demás cae a sonnet/medium: con `shell:true` en win32 un `opus & calc` llegaba a la línea de comandos); (2) `puertas()` calcula la huella de lanzamiento y el cierre solo guarda `huellaPuertas` si la huella del banco ANTES de sumar los supuestos de las puertas coincide con ella (una edición durante la corrida deja la idea «con cambios»); (3) `resumenIdea` suma gancho, criterio de cancha, placas y supuestos, así que llegan a las puertas, al chat y al «Rehacer borrador»; (4) se corta en el primer «frena»: el prompt dice «cortá ahí y no corras las siguientes» y `fusionarPuertas` no guarda (ni suma supuestos de) las puertas posteriores a `frenaEn`; (5) la huella incluye las notas de la dirección que no son error (una nota de agente o de error no la cambia); (6) en un rehacer las subclaves de `ejercicio` solo pisan cuando traen valor; (7) una respuesta que tras fusionar no pasa `borradorCompleto` guarda lo que trajo pero el trabajo cierra en error «Borrador incompleto: faltan …» y el historial lo dice; (8) `MODELOS.formato` se sacó (nada lo usaba).
  - **Ajustes de la vuelta 3**: (1) `puertas()` no guarda `huellaPuertas` si alguna puerta de la corrida anterior al primer «frena» (o todas, sin frena) quedó sin dictamen: `sin-revisar`, descartada o ausente del JSON (P8 «no corresponde» sí cuenta); (2) un borrador incompleto deja además una nota `{quien:'borrador', error:true}` en el hilo; (3) una respuesta con placas pero menos de 3 vacía las viejas (`placas: []`) y la nota lo avisa; (4) `armarBorrador` rechaza ideas aprobadas o descartadas; (5) el log de consumo anota el modelo y el esfuerzo EFECTIVOS (`modeloYEsfuerzo`), no los crudos.
- **Cierre del líder (2026-11-28)**: rehacer el borrador sobre una idea con puertas ya dictaminadas las reabre desde P1 (se limpian `puertas`, `frenaEn` y la huella), porque la pieza cambió entera y P3/P5 tienen que verla; un rehacer que no trae placas no hereda el esquema viejo (queda incompleto y la nota lo avisa solo si había placas); una idea ya completa sin borrador previo cuenta como rehacer; al reabrir las puertas se descartan los supuestos «a validar» que habían puesto las puertas viejas (los validados quedan).
- **Referencias y producir video (2026-12-08)**. La dirección carga, por idea y en una biblioteca general, imágenes, videos, links y perfiles de referencia; el borrador y las puertas P7/P8 los ven y dicen qué toman de cada uno; una idea con borrador se puede mandar a producir video. Todo local: nada va a KV, planillas, Instagram ni Canva, y nada se publica.
  - **Almacenamiento** (bajo `BASE/agencia/`, o sea `AGENCIA_DATOS`): índice único `referencias.json` (`{referencias:[…]}`, tmp + rename; un índice que existe y no se puede leer NO se pisa, da el error, igual que el banco), archivos en `referencias/<idIdea>/` o `referencias/_biblioteca/`, cuadros de video en `…/cuadros/<base>-N.jpg`, y `perfiles.json`. Cada referencia: `{id, tipo:'archivo'|'link', nombre, carpeta, archivo, ruta (relativa a RAIZ, con «/»; absoluta si BASE está afuera), mime, bytes, video:{estado:'procesando'|'listo'|'sin-ffmpeg'|'error', duracion, cuadros, error}, url, descarga:{estado:'no'|'bajando'|'lista'|'error', ruta}, etiquetas, nota, ideas, biblioteca, creada}`. El estado del tablero (`GET /api/agencia`) trae `refs` (referencias + perfiles) y `errRefs` si el índice está roto: una sola lectura y cada mutación las devuelve frescas; `GET /api/agencia/referencias` queda por si se necesita sola.
  - **Validaciones SIEMPRE en el servidor**: destino = id de idea (`^\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,40}$`) que exista en el banco, o `_biblioteca`; nombre sin barras ni «..», saneado (`[^A-Za-z0-9._-]` → «-», sin tildes, ≤ 60 + prefijo de 6 hex); extensión ∈ jpg/jpeg/png/webp/gif/mp4/mov/webm Y firma coherente (la extensión sola no alcanza); tope 50 MB, 10 archivos y 10 links por idea (los asociados de la biblioteca cuentan) y 200 en la biblioteca; links solo http(s) ≤ 500 caracteres, sin credenciales, sin localhost / 127.* / 0.0.0.0 / [..] / 10.* / 192.168.* / 172.16-31.* / 169.254.* / *.local; etiquetas ∈ estilo, ritmo, tipografía, formato, otra; nota ≤ 500. Borrar solo toca archivos dentro de `referencias/` aunque el índice traiga una ruta trucada.
  - **Procesos externos inyectables** (`procesos.{ffprobe, ffmpeg, ytdlp}`, exportado; el real vive en `procesos.real` y los tests lo reemplazan por funciones que LANZAN, como `corredor.real`): `execFile` SIN shell, `windowsHide`, timeout; binarios de `AGENCIA_FFPROBE` / `AGENCIA_FFMPEG` / `AGENCIA_YTDLP` o el nombre a secas del PATH. Un video subido vuelve enseguida «procesando» y en segundo plano ffprobe da la duración y ffmpeg saca 6 cuadros (sin binario: `sin-ffmpeg`, la referencia y el archivo siguen). yt-dlp corre SOLO con `POST …/referencias/descargar` (un clic con confirmación): la URL va después de «--», `--no-playlist --max-filesize 200M -f "mp4/best[height<=1080]"`, 10 min; si baja un video, se procesa como una subida. Un «procesando»/«bajando» sin proceso vivo (se reinició el servidor) se MUESTRA cortado, sin reescribir el índice.
  - **Rutas**: `POST /api/agencia/referencias/subir?destino=&nombre=` (cuerpo crudo `application/octet-stream`; `express.raw` va SOLO en esa ruta dentro de `montar`: el `express.json` global de `servidor.js` no se tocó), `…/link`, `…/editar` (etiquetas, nota), `…/asociar` (`quitar`), `…/borrar`, `…/descargar`, `POST /api/agencia/perfiles {accion:'alta'|'baja'|'nota', usuario, nota}`, `POST /api/agencia/producir-video`, y los GET de archivos `/agencia/referencias/:carpeta/:archivo`, `…/:carpeta/cuadros/:archivo` y `/agencia/piezas/:id/video/:archivo` (los tres con `sendFile`, que soporta rangos; extensión en lista, nombre sin «.» inicial y ruta resuelta dentro de la carpeta, si no 400). `proponer` devuelve además `idNueva` para que la UI suba los archivos y links de la propuesta a la idea recién creada.
  - **Perfiles**: `perfiles.json` = `{perfiles:[{usuario, nota, alta}], actualizado}`. Si no existe, el GET devuelve la lista fija leída (regex tolerante, solo textos que pasan la validación, sin duplicados) del array `PERFILES` de `BASE/automatizacion/instagram.js`, marcada `perfilesPorDefecto`, SIN escribir; la primera alta/baja/nota escribe la lista completa. Usuario `^[A-Za-z0-9._]{1,30}$` (se le saca un «@»), sin duplicados (case-insensitive), máx 60. **Pendiente del líder**: `contenido/vigilancia/automatizacion/instagram.js` está fuera del repo (`contenido/` es ignorado) y hay que cambiarlo a mano para que la rutina lea `perfiles.json` cuando exista.
  - **Prompts**: `resumenIdea` suma el bloque «REFERENCIAS DE LA DIRECCIÓN» (por referencia: id, tipo, ruta, cuadros, url, etiquetas, nota, y los perfiles vigentes; un índice ilegible se dice en una línea y no rompe el prompt), así llega al borrador, las puertas, el chat y la producción. Cuando la idea TIENE referencias, `promptBorrador` pide abrir cada imagen/cuadro con Read y decir en una línea qué TOMA (estilo, ritmo, tipografía, formato) y qué NO (contenido, caras), marcar para P5 lo que muestre un club cliente, menores o scouting privado, y devolverlo en `referenciasUsadas:[{id,toma,noToma}]` (opcional en `validarBorrador`, se guarda en la idea); `promptPuertas` le pide lo mismo a P7 y P8. La lectura no necesita herramientas nuevas: la carpeta cuelga de `contenido/`, que `CARPETAS_ENLAZADAS` ya enlaza al entorno aislado, y `Read` ya está en `PERMITIDAS`. **La huella de las puertas SÍ incluye las referencias** (ids ordenados, etiquetas, nota y descarga): agregar, editar o quitar una reabre «sin cambios». Una idea sin referencias conserva su huella de siempre. **Vuelta 2 (2026-12-08)**: producir video cuenta solo archivos con mtime >= inicio de la corrida (sin salidas nuevas = trabajo en error, no pisa i.video); urlSegura saca el punto final del host y rechaza 0.0.0.0/8, CGNAT 100.64.0.0/10 y *.internal; la descarga ignora .part/.ytdl, exige extensión de MIME_REF y firma válida (si no, error y se borra el archivo) y yt-dlp va con --ignore-config; PRODUCCION_VIDEO usa npx --no-install; borrar una referencia borra sus cuadros por patrón; procesarVideo marca el error real; listar y servir videos usan un único RE_NOMBRE_VIDEO (arranca con letra o número).
  - **Producir video** (`POST /api/agencia/producir-video {idea, confirmar}`): exige `borradorCompleto` y una idea no descartada; `video` es tipo pesado (una tarea pesada por idea); sin `confirmar:true` devuelve `{necesitaConfirmar, costo}` (promedio del log de consumo para el tipo `producir-video`) y NO lanza nada. Con confirmar, `corredor.fn` con `MODELOS.producir` (opus), `extra = PRODUCCION_VIDEO` (PRODUCCION + `Bash(ffmpeg:*)`, `Bash(ffprobe:*)`, `Bash(auto-editor:*)`, `Bash(npx:*)`; no se sumó nada a `PERMITIDAS`) y 40 min. El prompt manda llamar al agente `mkt-productor-video` (su definición vive en `.claude/agents/`, que el entorno aislado ya enlaza; si no se pudiera llamar, el prompt dice que siga esa definición) con la pieza y las referencias, escribir SOLO en `piezas/<id>/video/` (reel 1080×1920 mp4, feed 1080×1350 si el formato no es solo reel) y repetir `SOLO_LECTURA`. Se guarda `i.video = {fecha, archivos:[{ruta, duracion, resolucion}], pendientes}` con los videos que HAY en disco; una corrida que falla o no deja nada NO pisa un video anterior.
  - **UI** (`agencia-ui.js`): la idea abierta tiene el bloque «Referencias» (miniaturas; video con primer cuadro y duración, «procesando…» o «sin ffmpeg»; links con «Descargar»; etiquetas como botones con `aria-pressed`; nota editable; quitar; asociar de la biblioteca; subir más; agregar link) y el visor `<video controls>` del video producido; el formulario «Proponer» suma archivos y links (los archivos elegidos viven en `AG.propArchivos` porque el input se repinta); `<details>` cerrados «Biblioteca de referencias» y «Perfiles a tener en cuenta»; botón «🎬 Producir video» con el costo y confirmación en dos pasos. El único `fetch(` del archivo es el de la subida (`subirArchivo`, cuerpo crudo que `api()` no sabe mandar); sube `AG.seq` como `mutar()`. Notas, links y selects llevan `data-persist` para que el polling no los pise; el polling sigue mientras haya un video procesándose o un link bajándose. Los tests viejos que prohibían todo `fetch(` en el archivo (y fijaban `TIPOS_PESADOS`) se ajustaron a esto.
  - **Tests**: `test-centro-mando.js`, sección «Agencia · referencias, perfiles, biblioteca y producir video» (151 checks con los documentos y el ejercicio opcional): subir (formatos, firma, nombres, destino, 50 MB, topes), video (procesando → listo, ENOENT), links y descarga con yt-dlp falso, perfiles (siembra, alta, roto), biblioteca (etiquetas, asociar, borrar sin salir de la carpeta, tope), prompts, producir video, rutas y traversal, fuente (sin shell nuevo) y la pantalla en un harness de `vm`.
- **Documentos como referencia (2026-12-09)**. Las referencias aceptan PDF, CSV y XLSX subidos (idea y biblioteca) y links de Google Sheets. `MIME_REF` suma `pdf`, `csv` y `xlsx`; `tipoDocumento(ext)` es la lista única y la ref guarda `documento: 'pdf'|'csv'|'xlsx'` (la UI y el prompt caen a la extensión si falta). `firmaOk`: pdf exige `%PDF-`, xlsx `PK\x03\x04`; csv se evalúa ANTES del mínimo de 12 bytes (un CSV de 8 bytes es válido; vacío no), no puede traer bytes nulos y no puede empezar con la firma de un binario (`%PDF-`, `PK\x03\x04`, `PK\x05\x06`, JPEG, PNG completo de 8 bytes, GIF, RIFF, mp4, webm; «PK,jugador,pts» y «‰» pasan). Un CSV con bytes nulos (UTF-16) tiene su mensaje: «El CSV tiene bytes nulos (¿UTF-16?): exportalo como UTF-8». Los documentos no pasan por ffprobe/ffmpeg. `esLinkSheets(url)`: https, host exacto `docs.google.com` (sin punto final, sin usuario), ruta `/spreadsheets/` ya decodificada (`/%73preadsheets/` vale); `agregarLink` marca `sheets: true`, `estadoReferencias` la deriva en un link viejo que no la traiga y `descargarReferencia` lo rechaza («Los links de Google Sheets no se descargan: quedan como link») sin llamar a yt-dlp. La descarga con yt-dlp solo puede dejar imagen o video: un `.pdf`/`.csv`/`.xlsx` bajado se rechaza y se borra. Al servir, el `Content-Type` sale explícito de `MIME_REF`; csv y xlsx con `Content-Disposition: attachment`, el PDF inline; `nosniff` y la protección de rutas no cambian. Los prompts (borrador y puertas P7/P8) y `bloqueReferencias` dicen el tipo y la ruta: PDF y CSV con Read (un PDF de más de 10 páginas, con el parámetro `pages`); XLSX Read no lo lee; Sheets puede no ser accesible; si no se puede abrir, se dice y no se inventa el contenido. En la UI el documento no pinta `<img>` (tampoco un link con un documento en la descarga): etiqueta PDF/CSV/XLSX y nombre con link local; el Sheets sale con etiqueta «Google Sheets», `rel="noopener noreferrer"` y sin botón Descargar. XLSX y Sheets no se convierten a texto. Los tests usan un id de Sheets de 6 letras (`PRUEBA`) porque la guarda de `segunda-opinion.js` bloquea ids de 10+ caracteres.
- **El ejercicio sugerido es opcional (2026-12-09)**. `datos.conEjercicio` (booleano): sin el campo (ideas viejas y del corredor) vale `true`; en historias nunca hay ejercicio y el campo no se guarda. `proponer` lo acepta (booleano o «si»/«no», default `true`) y `accion('editar')` lo cambia (en historias se ignora y se avisa en `ignorados`). Con `false`: `borradorCompleto` no exige el ejercicio; `promptBorrador` no lo lista ni pide el campo y dice que la pieza NO lleva ejercicio (y `resumenIdea` imprime «Sin ejercicio sugerido (decisión de la dirección)»); `promptProducir` no agrega el criterio ni `"ejercicio"` en `pieza.json`; `promptPuertas` avisa a P4 que no es un faltante; `promptChat` no ofrece el campo ni propone uno; `validarBorrador` y `aplicarCambios` no graban un ejercicio que llegue igual. Desmarcar NO borra el ejercicio cargado: se conserva, no se usa ni se muestra, y vuelve al volver a marcar. UI: checkbox «Incluir ejercicio sugerido» (marcado por defecto, oculto con historias, sobrevive al repintado con `guardarForm`/`restaurarForm`) en Proponer y en «Modificar» (desmarcado oculta los campos y no manda el ejercicio); `faltaCompletar` y el pedido «completar» no piden el ejercicio, y la fila dice «sin ejercicio». «Modificar» manda siempre el flag, pero el servidor lo graba SOLO si el valor efectivo cambia (sin el campo vale true): si no, guardar sin cambios movía la huella de las puertas y habilitaba pagarlas de nuevo. Al desmarcar con una placa de ejercicio ya en el borrador queda una nota del sistema en el hilo («rehacé el borrador o quitala»); los prompts de producir y puertas dicen que esa placa se quita.
- **Tests (documentos y ejercicio opcional)**: `test-centro-mando.js` 1076 → 1131 (+55), incluido el cruzado `MIME_REF` ↔ `ACEPTA_REF`, la huella de una idea vieja y `aplicarCambios` por comportamiento.
- **Flujo rápido en 4 pasos (2026-12-09)**. Una idea llega a «pieza visible lista para aprobar» con DOS corridas de IA (borrador + control) y una pieza armada GRATIS con una plantilla fija; las diez puertas, `producir` y `producirVideo` siguen, pero como opción. Los pasos: **Armar borrador → Controlar → Aprobar (no publica)**, y el botón principal de cada idea es siempre el paso que toca (el resto vive en un `<details>` «Más»).
  - **`renderPieza(idea, {referencias})`** (PURA, `agencia.js`): HTML autónomo sin `<script>` ni recursos externos (pila `'Oswald','Bebas Neue','Arial Narrow',Impact`), fondo `#0b1220`, acento `#f97316`, sello «MotorStats AR», `n/total` y pie fijo «motorstats.ar». Una `<section>` por placa con `aspect-ratio:1080/1350` (carrusel, reel, ambos) o `1080/1920` (historias); el ancho de diseño (1080) escala con `container-type:inline-size` + `cqw`, así que una debajo de otra no desborda a 375 px. Todo lo que viene de la idea se escapa (`escHtml`). Una placa con `ref` pinta `<img>` SOLO si ese id es un archivo de IMAGEN de esa idea y su carpeta/archivo pasan por `rutaReferenciaServible` (un PDF, una referencia de otra idea, un link o un id inventado se ignoran). Sin placas devuelve `null`. El pie dice siempre «motorstats.ar»: no se inventa un rótulo de «dato de demo» que el borrador no pidió.
  - **`GET /agencia/plantilla/:id`** (`servirPlantilla`): id validado con `RE_IDEA` (400), idea inexistente o sin placas (404, texto plano), y si no `text/html; charset=utf-8`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'` y `no-store`. Se genera al vuelo (no escribe archivos): una corrección se ve al recargar. La UI la abre en pestaña nueva (`rel="noopener"`) y la embebe en un `<iframe sandbox="allow-same-origin">` (nunca permiso de scripts; con `sandbox` vacío el navegador la bloquea) de alto acotado.
  - **El borrador pide el texto final**: `TEXTO_FINAL_PLACAS` (`titulo` ≤ 6 palabras, `texto` corto, `ref` con el id de la captura que respalda la placa, máximo 5 supuestos) en `promptBorrador` y en `promptBorradorHistorias`. `validarBorrador` guarda `ref` solo si es el id de una referencia vinculada a ESA idea (si no, la descarta en silencio), en historias y fuera de ellas.
  - **`controlar({id, forzar})`** y `POST /api/agencia/control`: una sola corrida (`tipo: 'control'`, `MODELOS.control = 'sonnet'`, `ESFUERZO.control = 'medium'`; `control` es tipo pesado: una por idea). Guardas sin IA, igual que `puertas`: idea existente, no ocupada, no aprobada/descartada, `borradorCompleto` ok, y «Sin cambios desde el último control: no se gasta otra corrida.» si `i.huellaControl === huella` y no hay `forzar`. `promptControl` NO llama agentes: lista de chequeo corta (DATOS ≈ P3, PRIVACIDAD ≈ P5, y CMO, copy, arte, SEO y community en una línea cada una). Responde `{estado:'ok'|'frena', motivo, cambios:[{placa,titulo,texto}|{campo,valor}]}`. Lo que se arregla cambiando texto NO frena: se corrige en `cambios`; «frena» es solo por número inventado, contradicción con los datos o privacidad/tono negativo que no se puede reformular.
  - **El servidor decide qué se aplica**: `aplicarCambiosControl(datos, cambios)` (PURA) toca solo placas que existen (por `n`) y los campos de `CAMPOS_TEXTO`, con los topes de `validarBorrador`, e ignora el resto; cuenta los cambios que realmente cambiaron algo. Después guarda `i.control = {estado, motivo (≤ 3 líneas / 400), cuando, cambiosAplicados, costoUSD?}` (el costo solo si el corredor lo informó: `lanzarClaude` ahora pasa `costoUSD` en `info`) y `i.huellaControl` DESPUÉS de aplicar los cambios (un segundo control sin cambios no gasta). Si la idea cambió mientras corría el control, el control NO vale (ver Vuelta 3). Con `ok`, la primera vez graba `i.lista` y `i.minutosHastaLista` (desde `creada`): es la métrica del flujo, y va en la línea de estado. `estado()` decora cada idea con `controlSinCambios`; el costo estimado sale de `costosPorTipo()` (el log ya anota `tipo: 'control'`).
  - **Aprobar (P11) exige haber mirado la pieza**: `i.control.estado === 'ok'`, o las puertas con P3 y P5 pasadas (`ok` o `supuestos`), ninguna frenando y sobre ESTA versión (`huellaPuertas` = huella actual); nunca con una tarea pesada corriendo (`exigirLibre`); si no, «Controlá la pieza antes de aprobar…». Aprobar YA NO dispara `producir` (30 min de IA): «Producir con IA» es un botón opcional de la idea aprobada (en «Más» si ya hay placas). Nada se publica ni se programa.
  - **`accion('placa', {id, n, titulo, texto})`**: corrige titular y bajada de una placa que existe, gratis y sin IA, con los topes del borrador (120 y 400; la bajada no puede quedar vacía), y se niega en una idea aprobada o descartada. No invalida un control «ok» (es la dirección corrigiendo) pero cambia la huella, así que un nuevo control no queda bloqueado.
  - **Nombres y escudos en los prompts**: `REGLA_NOMBRES` (el criterio vigente: nombres de equipos, jugadores y escudos reales permitidos en todas las ligas con tono descriptivo; afuera el tono negativo, lo específico y explotable de un equipo nombrado, las debilidades de un cliente, el scouting privado y las formativas; los datos de la DEMO ya vienen anónimos, «EQUIPO N», y se rotulan) reemplaza al «nunca nombres equipos o jugadores de clientes» y al «ANÓNIMOS» de los prompts de borrador, historias y producir. `promptPuertas` y `promptControl` suman `NO_TAPAR` («No pidas tapar escudos ni anonimizar nombres por defecto…»). Un test verifica sobre los prompts generados que ninguno pida tapar o difuminar escudos.
  - **UI** (`agencia-ui.js`): `lineaEstado(i)` (una línea, escapada: «Falta el borrador» · «⏳ Armando borrador…» · «⏳ Controlando…» · «Borrador listo · falta controlar» · «🔴 Frenada: …» · «🟢 Lista para aprobar · N min» · «✅ Aprobada») arriba de la fila cerrada y al principio del detalle; botón principal por paso (con su costo y «sin cambios desde el último control» apagado; «Controlar igual» pide confirmar y va en «Más»); «Más» (`data-pleg="mas-<id>"`, cerrado por defecto) con la revisión de 10 puertas, rehacer, producir con IA, producir video, modificar, pedir a un agente y descartar; «👁 Ver la pieza» y la vista previa en cuanto hay placas; editor de titular y bajada por placa con «Guardar» (`data-ag="placa-guardar"`); las puertas en «supuestos» se pintan como pasadas (✓ «1 nota», «N/10 ✓») y sus notas y los supuestos van en `<details>` cerrados.
  - **Vuelta 2 (revisión)**: el control vale para UNA versión del contenido: `invalidarControl(i)` borra `control`, `huellaControl`, `lista` y `minutosHastaLista` cuando la IA reescribe (`armarBorrador`, `aplicarCambios`) o cuando `accion('editar')` cambia el `formato`; editar un texto y `accion('placa')` son ediciones manuales y NO lo invalidan. `controlar` pasa la idea de «nueva» a «elegida»,  El KPI «Por aprobar (P11)» cuenta también las ideas con control «ok». `accion('placa')` hace `exigirLibre`. `renderPieza` no imprime el `rol` (queda como `data-rol`). `promptVideo` usa `REGLA_NOMBRES`. UI: el detalle abre con la línea de estado, la vista previa y el editor de placas; todo el texto largo va en «Detalle completo» (`data-pleg="det-<id>"`, cerrado); el repintado no reasigna el HTML si no cambió y hay vista previa (el iframe no recarga cada 4 s); el editor conserva solo lo que el usuario tocó (`data-ped`); la línea de estado es coherente con el botón principal (control frenado pero P3+P5 pasadas: «Lista para aprobar (por puertas)»); «sin cambios» usa ⏸ y estilo punteado.
  - **Vuelta 3**: si la idea cambió mientras corría el control, el control NO vale: `controlar` llama a `invalidarControl`, no graba `control`, `lista` ni `huellaControl` y deja solo el aviso en el historial (aprobar falla hasta volver a controlar). `aplicarCambios` hace `exigirLibre`. La vista previa usa `sandbox="allow-same-origin"` (con `sandbox` vacío el navegador la bloquea) y nunca permiso de scripts. La tabla de trabajos rotula `control` como «Control». Además (líder): aprobar y descartar hacen `exigirLibre` (un borrador o un control en vuelo reescribiría la pieza aprobada; en la UI «Aprobar» sale apagado con una tarea corriendo), los callbacks de borrador y control no tocan una idea que llegó aprobada o descartada (lo dejan en el historial), y aprobar por puertas exige `huellaPuertas === huella` actual (una propuesta de un agente aplicada después ya no está revisada; para eso está el control). Un «frena» manda sobre cualquier «ok»: el control en «frena» bloquea hasta otro control; una puerta en «frena» (`puertaFrenaManda`) bloquea si es sobre esta versión o si no hay un control en «ok» POSTERIOR a esas puertas (`puertasCuando`, o en ideas viejas la última línea «revisaron las puertas» del historial, vía `momentoPuertas`): una nota, editar o corregir una placa ya no lo esquivan con un «ok» viejo. `estado()` decora `frenaPuertaManda` y la UI usa ese valor, así que la regla es una sola (privacidad primero; la UI dice «🔴 Frenada…» y no ofrece Aprobar). `aplicarCambios` y `accion('editar')` se niegan sobre una idea aprobada (aplicar, también sobre una descartada) y la UI no ofrece «Aplicar el cambio propuesto» ahí. Si las puertas pasaron pero sobre otra versión, la línea dice «Las puertas son de otra versión · falta controlar».
  - **Tests**: `test-centro-mando.js` 1131 → 1254 (+123): `renderPieza`, la ruta de la plantilla (headers, 400/404), `ref` en `validarBorrador`, `controlar` (guardas, cambios aplicados e ignorados, huella, `lista`, forzar, frena, JSON inválido, error del corredor, cambio en vuelo), aprobar sin producir, `accion('placa')`, los prompts y la UI (línea de estado, paso principal, «Más», iframe, ✓ en vez de ⚠, editor de placas). Los tests viejos que asumían que aprobar disparaba `producir` ahora llaman a `producir` explícito.
  - **Director, cerebro y aprendizaje (2026-12-10)**: la Agencia deja de girar sobre lo mismo. Archivos: `centro-mando/agencia.js`, `agencia-ui.js` y `test-centro-mando.js` 1254 → 1366 (+112). `contenido/` sigue sin commitearse.
    - **Cerebro** (`bloqueCerebro()`): lee `contenido/memoria/ESTILO_PIEZA.md` del disco en CADA llamada (sin caché, tope 14 KB; `AGENCIA_ESTILO` lo apunta a otro archivo en los tests), pide leer `PATRONES_VISUALES.md` y `GUIONES_Y_COPY.md` y, si el archivo no existe, usa un resumen embebido (paleta, moldes y voz). Va en los 7 prompts: borrador (carrusel e historias), control, puertas, producir, video y chat. Los tests apuntan `AGENCIA_ESTILO` a un archivo inexistente para ser herméticos.
    - **Director**: el borrador se escribe primero como director y devuelve `direccion {sentido ≤300, serie, tono ≤200, pie ≤160, arco ≤12 {n, molde, para}}` (`validarDireccion`, guardada en `datos.direccion`: entra en la huella). `bloqueDireccion(i)` («BRIEF DEL DIRECTOR») viaja a control, puertas, producir, video y chat; vacío si no hay dirección. `accion editar` acepta `cambios.direccion` (sentido, tono, serie, pie): no invalida el control y queda registrada en lo aprendido. Un rehacer sin dirección no hereda la vieja.
    - **Moldes** (`MOLDES`, `limpiarDatosMolde`/`camposMolde`, PURAS e idempotentes): gancho-marcador, duelo, barras, linea, perfil, cancha, captura, pregunta y texto. `validarBorrador` guarda `molde`, `clave`, `serie` y `datos` con topes y números acotados; sin datos útiles el molde cae a `texto`. **Regla de la captura**: con imágenes de la idea y ninguna placa `captura`/`texto` con `ref` de imagen válido (el `ref` de un molde rico se DESCARTA: solo «captura» y «texto» muestran imagen), se usa una placa `texto` (evidencia/propuesta, o cualquiera que no sea la 1ª ni la última); si no hay, se inserta una placa `captura` nueva antes del cierre. Nunca se pisa un molde rico. Queda en `i.ajustesAutomaticos` (la UI lo muestra); detalle en «Vuelta 2» y «Vuelta 3».
    - **`renderPieza` nueva** (sigue PURA): paleta del logo en variables CSS (noche, panel, panel2, linea, tinta, tenue, celeste, oro, ambar, sube, baja; prohibidos `#f97316`, `#0b1220`, `#1e293b`), tipografías Barlow Condensed / Bahnschrift (viene con Windows 10), lienzo con escuadras de visor, serie arriba, pie con `direccion.pie` y «n / N» (la última lleva «Link en Bio \| @motorstats.ar»), palabra `clave` en `<em>` celeste, un dibujo por molde (la cancha usa `lineasCancha` de `js/sgadd-cancha.js` por `require`, con un SVG simple de respaldo) y animaciones solo CSS `a-sube/izq/der/pop/barra/traza/aro/fade` con retrasos `d1`…`d9` (la placa queda completa en reposo y respeta `prefers-reduced-motion`). Todo se escapa y los números del SVG son números validados. Con `opts.visor` y un `nonce` válido suma el único `<script>`: ▶ por placa y «▶ todas», línea de tiempo con Web Animations API y «Confección» (capas `data-capa`).
    - **`servirPlantilla`**: con `?visor=1` arma un nonce aleatorio por respuesta y manda CSP `…; script-src 'nonce-X'`; sin visor la CSP queda sin scripts (el iframe de vista previa no cambia). El botón «Ver la pieza» abre `?visor=1`.
    - **Aprendizaje** (`BASE/agencia/aprendizaje.json`, escritura atómica; un archivo ilegible NO se pisa): se registran solos, sin IA, `placa` (antes → después, molde), `editar`, `descartar` con motivo y `aprobar` (sentido y arco), con topes 60 / 30 / 12. `bloqueAprendizaje()` (≤5 KB) vuelve a borrador, control y puertas. `POST /api/agencia/aprender` destila con una corrida de sonnet en esfuerzo medio por el corredor de siempre (`tipo: 'aprender'`, con registro de costo): como mucho 3 propuestas `pendiente`, deduplicadas contra el criterio y entre sí; sin entradas nuevas desde `ultimaDestilacion` no corre y avisa «Nada nuevo para aprender». `POST /api/agencia/aprender/decidir {id, decision}`: aceptar suma la regla con `origen: 'aprendida'` por `criterio()` y reescribe `criterio-vigente.md`; rechazar solo la marca. `estado().aprendizaje` = `{correcciones, descartes, aprobadas, pendientes, propuestas, nuevasDesdeDestilacion}`.
    - **Control mira el estilo**: línea ESTILO en la lista de chequeo (moldes coherentes con el arco, captura si hay imágenes, palabra clave, serie y pie, voz); `cambios` acepta `{placa, clave}` y `{placa, ref}` (el `ref` se valida contra las referencias de la idea; `aplicarCambiosControl(datos, cambios, idsRef)`). `accion placa` acepta `clave`.
    - **Vuelta 2 (revisión)**: `resumenIdea` lleva por placa molde, clave, ref y los datos del molde en JSON compacto (control, puertas y producir ven los números que verifican); una placa con molde y datos válidos no se descarta por la bajada vacía (`placaConContenido`, también en `borradorCompleto`); la regla de la captura NUNCA pisa un molde rico (ver arriba); densidad automática (`data-densidad` 1, 2 y 3, ver «Vuelta 3»); números en es-AR (coma) en la línea y en los valores; leyenda A/B legible; `barras` con `pct` ausente no dibuja barra (rótulo «sin barra», nunca 0 %); `linea` conserva los huecos (`null` parte el trazo y no corre los ejes); `?visor=1` es una grilla de placas de ~380 px (1 columna a 375 px) con ▶ por placa y controles arriba, y deja padding a la serie; `aplicarCambiosControl(datos, cambios, idsRef)` devuelve `rechazados` (ref ajeno, sin lista, no imagen, o molde rico que no muestra imagen: queda en `control.rechazados` y en el historial); `editar` exige tarea libre; `promptBorrador` parte de la dirección ya corregida; el chat lleva lo aprendido; propuestas con tope 30 (la poda solo borra ACEPTADAS viejas; ver «Vuelta 3») y las rechazadas viajan al prompt de aprender; aceptar no duplica una regla que ya está en el criterio; el prompt de cancha fija la orientación (y=0 línea de fondo, aro arriba, x de izquierda a derecha); `conClave` busca literal con regex escapada; solo existen las rutas `/api/agencia/aprender` y `/api/agencia/aprender/decidir`; rótulo «N novedades».
    - **Vuelta 3 (revisión 2)**: (1) el `ref` de una placa de molde rico se descarta en `validarBorrador` y la captura se da por cumplida solo con una placa `captura`/`texto` con imagen pintable. (2) `ar()` solo pasa a coma con 1 o 2 decimales: «1.250» (miles) no se toca. (3) Sin desborde garantizado: topes por molde (números grandes 8 caracteres, etiquetas 24-30, barras 3 filas EN TOTAL, línea 2 de apoyo, titular 70 y bajada 160 en un molde rico —100 y 400 en «texto» y «pregunta»—, recortados con «…»), tamaño de los números ajustado a su columna (`--fit`), peso estructural por molde (`PESO_ESTRUCTURA`) y cuatro niveles (`densidadDe`: >220 → 1, >380 → 2, >520 → 3; el 3 es la letra del 2 con `zoom:.66` del cuerpo y la línea acotada). Se midió en Chrome el peor caso de cada molde en carrusel (1080×1350) e historias (1080×1920), con letras anchas (`M`), sin desborde; los tests fijan los topes y que el peor caso salga con la densidad 3. (4) Al insertar la captura el arco se regenera contra las placas finales (corre lo que apuntaba al cierre, entra la captura, descarta lo que apunta a una placa que no existe, tope 12). (5) En historias la placa insertada lleva `formatoVisual: 'captura'` (rol `desarrollo`). (6) Un test tautológico (`|| true`) pasó a comparar las propuestas antes y después. (7) La poda de propuestas nunca borra una rechazada (es la lista de «no repitas»): poda aceptadas viejas hasta 30 sin contar rechazadas, y las rechazadas tienen su tope propio de 60. (8) UI: «Editar la dirección», «Modificar», los campos del editor de placas y «Aprender» salen con `disabled` real y el motivo en el `title` mientras una tarea pesada corre en la idea (o se destila). (10) Hueco fijo entre la serie y el titular: `.cuerpo` con `justify-content:safe center` (si algo desborda crece hacia abajo, nunca sube a la serie) y `padding-top`, además del `gap` del contenedor.
    - **UI**: tarjeta «Director» (editable por diálogo), molde y palabra clave en el editor de placas, nota de ajustes automáticos y panel «Aprendizaje» junto a «Mi criterio» (conteo, «Aprender de lo corregido», Aceptar / Rechazar). Todo escapado, sin desborde a 375 px y botones de 40 px.
    - **Arreglos del líder tras la vuelta 3 (2026-12-11)**: el valor de un molde (el número grande) NUNCA se recorta a medias: tiene 14 caracteres como máximo y, si no entra, el molde no se dibuja y la placa queda como texto (el prompt se lo avisa al modelo). El recorte de titular y bajada corta en palabra, así que nunca deja «1.» de «1.250». Con 9 propuestas sin decidir, «Aprender» no corre. La placa texto que pasa a captura actualiza su entrada del arco. Test: 1366.

### Formato historias (2026-12-08)

La dirección puede proponer el formato `historias` (stories de Instagram 1080×1920). Las reglas de contenido viven en `contenido/memoria/HISTORIAS_SISTEMA.md` y `GUIONES_Y_COPY.md` (`contenido/` es local e ignorado: el prompt los nombra por ruta, no se copian al repo).

- **`proponer`**: `FORMATOS_PROPUESTA` suma `historias`; `tipoHistoria` opcional ∈ nutricion | venta | conexion (otro valor es error) y solo se guarda con formato historias. `esHistorias(i)` es el único chequeo de formato.
- **`promptBorrador`** (rama aparte `promptBorradorHistorias`; los demás formatos no cambian): pide 1 a 6 historias en `placas`, cada una `{rol: gancho|dolor|desarrollo|solucion|llamado, formatoVisual: captura|texto|video|foto, texto ≤ ~15 palabras, visual}`, más `palabraClave` y `tipoHistoria`, y manda leer ambos documentos.
- **`validarBorrador(r, idea)`** (segundo parámetro nuevo): con una idea de historias acepta hasta 6 historias (1 alcanza), `palabraClave` (mayúsculas, `^[A-ZÁÉÍÓÚÑ0-9]{2,20}$`; si no cumple se descarta) y `tipoHistoria`; `rol` y `formatoVisual` fuera de la lista quedan vacíos, sin romper. `armarBorrador` los guarda; el tipo que ya eligió la dirección NO lo pisa el agente.
- **`borradorCompleto` para historias**: exige `titulo`, al menos 1 historia con texto, `palabraClave` y `tipoHistoria`. Decisión: dolor, gancho (la primera historia ya es el gancho) y ejercicio NO se exigen nunca (una venta o una charla de conexión no tiene ejercicio de cancha; exigirlo empuja al agente a inventarlo); `dato`, `lectura` y `limite` se exigen solo si el tipo es `nutricion`, que enseña con un dato. Los demás formatos, igual que siempre.
- **Puertas**: `promptPuertas` marca P8 «solo si alguna historia tiene formatoVisual "video"; si ninguna, «no corresponde»» (como siempre, es el agente quien dictamina; el servidor ya trata «no corresponde» como no bloqueante) y agrega el aviso a P2/P6/P7 con las reglas de HISTORIAS_SISTEMA (tope de 3 puntos de venta por semana, una palabra clave, sin link comercial, 1080×1920 con zona segura, poco texto).
- **Producción**: `promptProducir` de historias pide secciones de 1080×1920 (una por historia; el archivo sigue llamándose `carrusel.html`); `promptVideo`, clips de hasta 15 s por historia con `formatoVisual` video, 1080×1920, sin versión feed. `resumenIdea` suma tipo, palabra clave y el formato visual de cada historia.
- **UI**: el select de formato ofrece «Historias»; el de tipo (oculto por defecto, `hidden`) aparece solo con ese formato (evento `change`); la fila abierta y el detalle muestran tipo y palabra clave escapados, y cada historia su chip de formato visual.
- **Vuelta 2**: el tipo se normaliza sin tildes en `proponer`, `validarBorrador` y `accion('editar')` (`normTipo`) y solo se valida con formato historias (con otro formato se ignora). Más de 6 historias: se conservan las 6 primeras y `armarBorrador` deja una nota del hilo y lo suma al historial («El agente mandó N historias; se conservaron las 6 primeras»). `editar` acepta `palabraClave` y `tipoHistoria` solo en historias (un valor inválido no borra el anterior) y el diálogo «Modificar» muestra ambos campos. `producirVideo` rechaza una idea de historias sin ninguna `formatoVisual: 'video'` («Ninguna historia es de video») y la UI oculta el botón con la misma condición. El repintado del formulario de Proponer guarda `ag-p-tipo` y alinea el `hidden` del select de tipo con el formato restaurado.
- **Vuelta 3**: el diálogo «Modificar» de una historia no pinta ni manda el ejercicio (mandarlo grababa «juego reducido» y cambiaba la huella de las puertas). La palabra clave inválida se frena en el cliente con la misma regex y se dice en el diálogo (`ed-err`) sin cerrarlo. `accion('editar')` devuelve `ignorados: [...]` cuando descarta `palabraClave` o `tipoHistoria` (inválidos, o pedidos en una idea que no es de historias) y la UI lo avisa.
    - **Arreglos del líder tras la vuelta 3 (2026-12-12)**: el pie y la serie de la dirección (se pintan en todas las placas) entran al control local y a la huella de «Lo revisé»; la `liga` de las barras ya no se chequea (solo ubica la marca, no se lee); formativas suma juveniles, premini, Sub-19/U19 y «U 13», y «mini-ciclo» o «menores riesgos» no frenan; tarjetas (título ≤ 24, texto ≤ 50) y contraste (título ≤ 24, ítems ≤ 36) cortan en palabra y tienen tope propio de caracteres (300), y el cierre del brief no les descuenta palabras (medido en Chrome: entran con un cierre de 120 sin desborde ni salir del margen); el contraste usa `minmax(0,1fr)`; cambiar o borrar el cierre del brief actualiza la última placa sin pagar otro borrador. La medición en Chrome de la suite corre solo con `MEDIR_CHROME=1` (abrir Chrome en cada corrida dio un rojo al azar bajo carga). Test: 1495. Tras la revisión acotada: el cierre se pone al editar el brief solo si cambió y la placa no lo dice; «u» suelta («7 u 8») no frena, «U 18» con mayúscula sí y no cuenta como número; suman «juvenil» y «minis».
- **Tests**: `test-centro-mando.js`, 29 checks nuevos (1047 → 1076): 19 de servidor y 10 de UI en el harness `vm`.

### Producción con aire, control local gratis, molde mockup y brief de la idea (2026-12-12)

Reemplaza la «densidad automática» (`data-densidad` 1-3, `pesoPlaca`, `densidadDe`, `zoom` del cuerpo) de la «Vuelta 2» y los tests viejos que la medían: **la plantilla ya no achica la letra para que entre más**. Lo que no entra se parte o se recorta en los datos guardados.

- **Control local, gratis** (`controlLocal(idea)`, PURO, sin IA): `{estado: 'ok'|'frena', motivos, avisos}`. **Frena** por un número sin fuente (que no esté en consigna, postura, referencias, brief, dato o lectura; el sello «estimado / ejemplo / demo / dato de muestra / ilustrativo» lo deja pasar; ignora años y enteros ≤ 10 sueltos y las etiquetas «U21», «Sub-13»), por CUALQUIER palabra de tono negativo (vergüenza, desastre, patético, humill-, ridícul-, inútil) en el titular, la bajada o los datos —sin depender de detectar nombres propios: «Tono negativo: “<palabra>” en la placa N; si va dirigido a una persona o un club, reescribilo»—, por formativas o menores (sub-N, uN, infantil, cadete, mini, minibásquet, formativas, inferiores, «menores de edad», «menores» como sustantivo salvo «menores pérdidas / valores / errores…»; con un brief tipo `formativa` frena siempre: «Menores/formativas: confirmá que no hay nombres, caras ni datos de jugadores menores») y por una duda de privacidad del propio autochequeo. **No queda ningún freno duro**: todo lo que frena es `revisable` y se levanta con «Lo revisé» (la dirección decide). El número de `liga` (0-100) de las barras se chequea contra la fuente como los demás (enteros ≤ 10 exentos). **Avisa** (no frena) con más de 40 palabras en una placa, un titular de más de 8, un carrusel fuera de 5-8 placas, un color prohibido o una duda de datos. `armarBorrador` lo corre UNA vez al terminar (una sola corrida de Claude) y guarda `idea.control = {estado, motivo, cambios: [], local: true, avisos, cuando, huella}` (la misma forma que el control de IA, con `local: true`; NO escribe `huellaControl`). Si da ok, la idea queda «lista» y se puede aprobar. Editar placas, dirección o brief re-corre el control local (solo si el control vigente ya era local: un control de IA no se pisa). El control con IA (`/api/agencia/control`) sigue, como botón opcional en «Más».
- **El borrador se autochequea**: `AUTOCHEQUEO_BORRADOR` (la lista P3/P5) en `promptBorrador` y en el de historias; el JSON devuelve `autochequeo: {datos, privacidad, notas ≤ 3}` y se guarda en `datos.autochequeo`.
- **Reglas de producción en `renderPieza`** (todas medidas): lienzo 1080×1350 (historias 1080×1920); margen de 8,33cqw (90 px) en los cuatro bordes; en historias 23,15cqw libres arriba y 27,78cqw abajo (zonas de la interfaz de Instagram); ninguna letra por debajo de 2,8cqw; ningún `zoom`; 4cqw entre titular, dibujo y bajada; dos familias nada más (`--f-tit`, `--f-txt`); contador n / N y `@motorstats.ar` fijos en el pie; hilo conductor SVG por placa (la misma curva `d` con `translate(-(n-1)×1080)`, así las placas contiguas se empalman) y textura de cancha al 4 %; semáforo `tono: sube|vigilar|baja` en el número grande y en las barras; micro-etiqueta pegada debajo de cada número grande (el primer `detalle` del duelo); el dibujo ≤ ~55 % del alto útil (`.gl` y `.cancha-svg` con `max-height`).
- **Presupuesto de texto** (`aplicarPresupuesto`, en `validarBorrador`; `recortarPlaca` al pintar una placa vieja): 40 palabras por placa, titular de 8 palabras y 56 caracteres, y 240 caracteres de texto (150 en un molde con dibujo): las palabras largas también ocupan y sin zoom es lo único que mantiene la placa adentro. Una placa «texto» o «pregunta» sin imagen con bajada larga se **parte en dos** si hay lugar (la segunda es «desarrollo», sin molde rico); si no, se **recorta en palabra con «…»** y se anota en `ajustesAutomaticos`. Los valores de un molde (los números) no se recortan nunca. El carrusel pide 5 a 8 placas.
- **Tres moldes nuevos**: `mockup` (`{marco: navegador|laptop, zoom?: {x,y,w,h}, marcas ≤ 2, lectura ≤ 120}`: la pantalla con la imagen de la idea, la zona resaltada, la línea y una **lupa** que es la misma imagen como fondo ampliado al recorte; un zoom inválido —w o h menores a 5 o no numérico— se descarta y x, y se acotan a `100 - w`, `100 - h`; **la lupa supone que la captura es 16:10**, como la `.pantalla` con `object-fit: cover`: con otra proporción el recorte se corre), `tarjetas` (hasta 3 `{icono, titulo ≤ 30, texto ≤ 80}`, íconos SVG propios) y `contraste` (apagado / encendido, titulo ≤ 30 y hasta 3 ítems de ≤ 60). Un mockup sin imagen válida de la idea vuelve a «texto» con aviso; la regla «la idea tiene imágenes» lo da por cumplido. La `captura` va en el mismo `.marco` (radio, borde y sombra únicos). `aplicarCambiosControl` deja que un mockup reciba un `ref` sin cambiarle el molde.
- **Brief de la idea** (`datos.brief`): `proponer` y `editar` (`cambios.brief`, gratis) aceptan `{mensaje ≤ 200, publico ≤ 120, tipo: tactica|plataforma|formativa, cta ≤ 120, capturas: {nombre|refId: «qué mirar» ≤ 160}}`. El prompt del borrador **empieza** por «LO QUE PIDE LA DIRECCIÓN, MANDA: …» (con la estructura sugerida por tipo y el «qué mirar» de cada captura, que exige un mockup con el zoom sobre eso); la última placa usa el cierre: `validarBorrador` lo pone ENTERO en el campo `cta` (≤ 120) de la última placa, que se pinta como una línea destacada fija (oro, dentro del margen, encima del pie, `data-capa="cierre"`) y NUNCA se recorta; si la bajada ya lo dice no se toca. El director devuelve `direccion.entendi` (≤ 200), editable, que la pantalla muestra como «El director entendió: …» con «Corregir».
- **Pantalla** (`agencia-ui.js`): «🟢 Lista para aprobar · control local» / «🔴 Frenada: motivo», los avisos en un `<details>` cerrado; el paso principal es Aprobar, o «Corregir» (abre el editor de placas) si el control local frenó; «🤖 Controlar con IA (opcional)» y «Revisión completa (10 puertas)» viven en «Más». La tarjeta «Brief» (editable por diálogo) y, en «Proponer», los campos del brief y «Qué mirar en esta captura» al lado de cada archivo adjunto. Sin `fetch` nuevos ni rutas fuera de `/api/agencia`, todo escapado, 375 px sin desborde.
- **Medido en Chrome headless** (1080 px de ancho, animaciones apagadas, sin zoom): el peor caso de los 12 moldes (todo al tope, palabras de 8 letras, pie de 160 caracteres) en carrusel y en historias da desborde 0 en vertical y en horizontal y nada sale del margen de 8,33cqw; el dibujo ocupa entre 0 y 53 % del alto útil. Para repetirlo hay que armar la pieza con `renderPieza` y medir `.cuerpo` (`scrollHeight - clientHeight`) y `.in` con `getBoundingClientRect`.
- **Tests**: `test-centro-mando.js` pasa de 1374 a 1480 (la vuelta 2 suma 35). Se reemplazaron los tests de densidad (`S3 · … densidad`, `densidad · peor caso`, `densidad · el CSS trae el nivel 3`) por los del presupuesto de texto y el CSS sin zoom, y se adaptaron los de topes y recorte (el titular ahora corta en 56 caracteres; el recorte de la bajada lo hace el presupuesto, no `recorte` a 160).

#### Vuelta 2 de la revisión (2026-12-12)

- **«Lo revisé»** (la salida gratis de un frena): acción `revisado` (`accion({id, accion: 'revisado'})`, local, pasa por `exigirLibre`, rechaza aprobadas, descartadas y piezas sin placas). Guarda `idea.revisadoPor = {cuando, huella}` con `huellaRevision(idea)` (placas + fuente de los números + tipo del brief + autochequeo). Mientras la huella no cambie, `controlLocal` convierte en AVISO («Revisado por la dirección: …») TODO lo que frena: número sin fuente, tono negativo, menores y duda de privacidad. Cualquier cambio de placas o del brief invalida la confirmación y un borrador nuevo la borra. `controlLocal` devuelve además `revisable` (frena y hay placas) y `aplicarControlLocal` lo guarda en `control.revisable`: la UI ofrece «✔ Lo revisé: <qué confirma>» (los números, el tono, que no hay menores, la privacidad) al lado de «Corregir» siempre que frene, y la línea de estado dice lo mismo; los dos botones salen con `disabled` real si la idea está ocupada.
- **Qué es un número sin fuente** (`numerosDe`): se ignoran fechas (`27/03`, `27/03/2026`), temporadas (`2026-27`, `2026/27`), años 19xx/20xx, relojes (`0:05`), contadores n/N y las etiquetas «U21»/«Sub-13»; los enteros ≤ 10 quedan exentos en toda la PROSA de un molde (tarjetas, contraste, pasos, etiquetas, chips), no así en un `valor` (el número grande). `AUTOCHEQUEO_BORRADOR` y `MOLDES_BORRADOR` le piden al agente que todo número usado en las placas esté también en `dato` (o `lectura`) con su fuente: ahí lo busca el control.
- **El sello vale pegado al número** (`selloCerca`): solo el campo `sello` del molde exime la placa; «estimado / ejemplo / demo» exime el número que tiene a ≤ 3 palabras en la misma cadena. Un «demo» en otra frase y el llamado a la acción forzado del brief («Probá la demo») ya no eximen nada. **Excepción (2026-12-23):** en una pieza de plataforma (`brief.tipo` «plataforma») con el pie «Demo · datos de muestra», el pie —que se pinta en cada placa— sella todos los números; al pintar se saca el «(demo)» pegado de todas las placas (`sinDemo`), sin tocar los datos guardados.
- **El molde mockup, 2026-12-23** (pedido de la dirección): la captura **tapa la pantalla** siempre (`camaraDeZoom` escala >= max(1, k); antes quedaban franjas vacías); una zona mucho más alta o ancha que la pantalla se acerca a su ancho y **se recorre** (`pan`, clase `recorre`); con `paradas` (2 a 4 zonas con `texto`) la cámara **para en cada bloque** con sus propios @keyframes por placa (nombre por huella sha1, solo números adentro), recuadra cada zona solo mientras está ahí y la **banda del marco** (`.subt`, debajo de la pantalla, no encima de la captura) dice qué es cada bloque. «Qué ves» va en la banda; abajo, una línea «Para qué sirve» (`.sirve-l`). Sin emojis. Las palabras aparecen de a una (`palabrasEnOrden`). La línea de tiempo del visor cubre 16 s. Después (misma fecha): el recorrido va con **una sola escala** (la que hace entrar la parada más ancha) y la parada más alta que la pantalla se recorre en vez de achicarse; el paso entre paradas es de 0,6 s; cada recuadro lleva 1,5 % de aire (`ampliarZona`); la pantalla del recorrido es de al menos 1,4 de ancho por alto; los textos de `paradas` no cuentan en el presupuesto de la placa (`CLAVES_NO_TEXTO`) y el prompt pasa las medidas en píxeles de cada imagen (`medidasDe`). El recorrido arranca en la **vista general**: el contorno de todas las paradas (deja afuera el menú lateral), quieta 1,8 s con el «Qué ves» de síntesis en la banda; hasta 6 paradas (los filtros, los cuatro cuadrantes y lo de abajo: el mapa en una placa) y el visor cubre 24 s. **Escenas** (misma fecha): una parada con `captura` (id de otra referencia de la idea) cambia de imagen en la misma pantalla, con un fundido; cada escena tiene su vista general y su zoom, el de la parada **típica** (mediana de lo que hace falta para que cada parada llene la pantalla) y lo que sobra se desliza en uno o los dos ejes. `general` elige la vista del arranque de la primera escena. El «qué mirar» del brief llega a 400 caracteres y una parada puede medir desde 2 % (un botón en una captura alta). **La placa «para quién»** (2026-12-24): en una pieza de plataforma el prompt la pide obligatoria y anteúltima, y el control local frena si la anteúltima no es un molde «tarjetas»; una pieza de plataforma llega a 9 placas sin aviso. El llamado directo a la API (`llm.js`) usa `claude-opus-5-6` por defecto; la Agencia sigue con los alias `opus`/`sonnet`/`haiku`, que el CLI resuelve a la versión vigente (medido: 5.6).
- **«menores»** frena (revisable) como categoría o sustantivo («Clínica para menores», «Entrenar a los menores», minibásquet, cadetes); «menores pérdidas», un ritmo menor o «inferiores a la media» pasan. `claveNumero`: «1,250» es 1,25 (la coma es decimal) y «1.250» es mil doscientos cincuenta. `hayNombrePropio` y `COMUNES_MAYUS` se borraron: adivinar nombres propios daba frenos falsos («DESASTRE TOTAL EN LA PINTURA») y huecos («Atenas, un desastre…»); ahora lo dudoso lo ve siempre la dirección.
- **Presupuesto**: `recortarPlaca` nunca vacía los ejes, `etiqueta`, `rol`, `nombre`, `q`, el título de una tarjeta o cara, el sello ni el primer `detalle` (la etiqueta del número); deja al menos una palabra en lo demás. Al partir una placa de texto cada mitad entra en los dos topes (40 palabras y 240 caracteres). El `cta` del brief no entra en el recorte pero reserva lugar (50 % de sus palabras y letras, `RESERVA_CTA`): se recorta primero la BAJADA, en palabra, y el aviso lo dice; al partir una placa el cierre se va con la última mitad. El aviso dice el motivo real («pasaba de 40 palabras» o «pasaba de N caracteres»). El aire (≥ 3cqw entre el último bloque y el cierre) se mide en Chrome headless en el test (sin Chrome, mide el CSS). `estado().topes` expone los números del render (`topesPlaca`: bajada 400 en texto/pregunta y 160 con molde; placa 240/150) y el editor de placas limita la bajada a ese tope y lo dice debajo; `controlLocal` avisa también por caracteres. El `@motorstats.ar` ya no se repite en la última placa: la firma «Link en Bio» va dentro del pie, entre el contador y la marca.
- **Letra de los SVG**: la línea es un `viewBox` 1000×410 que llena el ancho útil sin `max-height` que lo achique (texto de 36 unidades = 3cqw) y la cancha lleva texto de 11 unidades (≈ 3,3cqw con la escala real). El test calcula la escala efectiva (viewBox contra el ancho útil y el `max-height`) y falla por debajo de 2,8cqw.
- **Aire (L2)**: `.cuerpo` lleva `padding: 1cqw 0 1,5cqw` y el lienzo `gap: 2cqw`: ≥ 3,5cqw entre el último bloque del cuerpo y el pie. Medido en Chrome headless (1080 px, animaciones apagadas) con el peor caso de los 12 moldes en carrusel e historias, también como última placa (con firma) y con la pieza de plataforma (mockup con lectura + bajada): aire mínimo 3,5cqw (captura y mockup, que son los que absorben la altura achicando el marco), desborde 0 y nada fuera del margen. Barras se compactó (`.mn`, `.fila`, `.concl`) para entrar en el peor caso.
- **Brief (L1)**: «＋ Agregar brief» se ofrece también con borrador (no aprobada). `editar` con un brief que cambió sobre una idea con borrador marca `idea.briefNuevo` y la línea de estado sugiere «Rehacer borrador»; el borrador nuevo lo limpia.

### 2026-12-22 · Agencia viva: marca, privacidad, modelos y carpetas hermanas

1. **Modelos según la tabla de la dirección** (`contenido/memoria/BRIEF_MARCA.md` §9): Opus para la idea y las puertas con veto (P3 datos, P5 privacidad) y P4; Sonnet redacta y produce (`borrador`, `producir` y el productor de video, que toma `MODELOS.producir`). Reemplaza el reparto del Bucle A de arriba (borrador/producir en opus, P3/P5 en sonnet).
2. **Tope del estilo**: `TOPE_ESTILO` pasó de 14 KB a 24 KB. El `ESTILO_PIEZA.md` real estaba a unos 600 bytes del tope y la próxima regla se cortaba sin aviso.
3. **El marco de marca va pegado** (`bloqueMarco()`): la §2.5 de `MEMORIA_CONTENIDO.md` y la §8 de `BRIEF_MARCA.md` viajan en borrador, historias, producir, puertas y control, después del cerebro; antes estaban solo como «leelo». Se leen del disco en cada llamada (`AGENCIA_MEMORIA` / `AGENCIA_BRIEF` los apuntan a otro archivo), tope combinado 16 KB, y van solo esas dos secciones porque el resto tiene precios, clientes y estado comercial. Las líneas «Leé …» suman `INVESTIGACION_CLIENTE_CLASE3.md`.
4. **Escudos y nombres reales no frenan**: el borrador frenó por los escudos de las capturas de la demo, que la plataforma ya resolvió (punto 177). `REGLA_NOMBRES` y el autochequeo lo dicen, y `controlLocal` convierte en aviso una duda de privacidad cuyas notas hablan SOLO de escudos, logos, tapar, anonimizar o nombres reales. Sin notas, o si alguna menciona menores, clientes, scouting, tono negativo o una debilidad, frena como antes.
5. **Carpetas hermanas**: `../motorstats-cerebro` (contexto de negocio) y `../motorstats-herramientas` (skills de producción), sobrescribibles con `AGENCIA_CEREBRO` / `AGENCIA_HERRAMIENTAS`. Si existen, `lanzarClaude` las suma con `--add-dir` y `bloqueCerebro()` las nombra. El «solo lectura» lo dice el prompt: con `acceptEdits`, `--add-dir` no impide escribir ahí.

6. **Los clientes tampoco frenan, y los veredictos viejos se recalculan solos** (misma tarde). El criterio vigente permite nombres y escudos en todas las ligas, clientes incluidos: de un cliente queda afuera su debilidad, su scouting privado y decir que es cliente. `RE_DUDA_DE_VERDAD` ya no lleva `client`, y `dudaSoloDeEscudos` ignora las notas del autochequeo que no son de privacidad (la lista mezcla datos, formato y privacidad). `VERSION_CONTROL_LOCAL` va guardada en `i.control`; `ingerir()` recalcula sin IA los controles locales de otra versión (no aprobadas ni descartadas, con borrador completo y sin trabajo corriendo). **Subir el número cada vez que cambie `controlLocal`**: si no, las ideas viejas siguen mostrando el veredicto anterior y la única salida es «Lo revisé», que anota una revisión que no pasó.

## 183. LA MESA DE CONTROL · una sola pantalla, solo lectura (2026-11-27)

Pestaña «Mesa de control» del Centro de Mando (`centro-mando/mesa.js` + `mesa-ui.js`): junta en `GET /api/mesa` lo que estaba desparramado y lo muestra en tres columnas: **Decidí hoy** (primero lo que rompe, después riesgo, después info), **Corre solo** y **Datos**.

- **Qué junta y de dónde**: (A) el último `DATOS/auto-process/*_auditoria.json` (no corre el auditor: tarda ~1 min y sale a la red; si el informe tiene más de 7 días el aviso va a «Decidí hoy» con `npm run auditar`, cada ítem lleva la fecha en el título y sus ERROR bajan a riesgo en «Datos»); (B) las tareas `MotorStats*` de Windows con `Get-ScheduledTask` (solo Windows; una que termina con error apunta al log real, p. ej. `<AGENCIA_DATOS>/logs/AAAA-MM-DD_semanal.log`; 0xC000013A es «se cerró con la sesión», no un error); (C) el candado `salida/.corrida.lock` de la ingesta (`ECOSISTEMA_INGESTA` o `../motorstats-ingestion`; más de 70 min = colgado, se avisa y NO se borra); (D) la cola de Canva; (E) el banco de ideas de la agencia (`AGENCIA_DATOS`) y las ideas nuevas del último día; (F) los ciclos de 4 partidos cerrados, aptos y sin sello (mismo criterio que `server/rutas/ciclos.js`: `armarVentana` + `auditar` + hash `sgadd:ciclos:<club>:<cat>`; solo categorías con la capa `pbp` y con EQUIPO PROPIO (resuelto por `catalogo.resolver`): lee solo el campo de ese equipo, como `paqueteDe`, saltea los torneos y lista en UN ítem de «Datos» las categorías sin equipo propio; necesita KV, que viene del `server/.env` que carga el servidor); (G) los partidos manuales por cargar, corriendo `server/bin/carga-manual.js control` en simulación (si sale con error pero trae `{codigo, mensaje}`, es un dato y no una fuente caída); (H) los pendientes del cerebro.
- **Qué NO hace**: no escribe nada (ni KV, ni Calendar, ni archivos, ni la cola ni el banco) y no registra ninguna ruta POST. Los comandos de arreglo (`/cerrar-ciclo …`, `/fecha-manual`, `/agencia canva`, `npm run auditar`) se MUESTRAN como texto: la mesa no ejecuta ninguno. Un test lee el fuente y falla si aparece una escritura o una bandera de escritura.
- **Una fuente caída no rompe las demás**: queda en `fuentes[nombre] = { ok:false, error }` y la pestaña la muestra arriba. Cada fuente tiene su propio tope de tiempo (la de partidos manuales, 95 s).
- **Caché de 5 minutos** en memoria y una sola lectura en vuelo (un segundo pedido recibe la misma promesa); «Actualizar» pide `?fresco=1` (sigue siendo una lectura).
- **Variables**: `MESA_CEREBRO` (carpeta con el `pendientes.md` del cerebro; sin default a propósito: el repo es público y no lleva ese nombre), más las que ya usan `CENTRO_MANDO_DATOS`, `AGENCIA_DATOS` y `ECOSISTEMA_INGESTA`.
- Test: `test-centro-mando.js`, sección «La Mesa de control · solo lectura».

**Fase 2 · preparar sin ejecutar (2026-11-28)**

- **El tablero**: la pestaña deja las tres columnas en cascada. Arriba una franja de KPIs (Rompe, Riesgo, Para decidir —clic filtra, otro clic quita el filtro— y Rutinas `ok/total` con punto verde/naranja/rojo) y una barra con la hora, «de caché», UN chip «N fuentes caídas» (detalle en el `title`) y «Actualizar». Abajo, grilla `2fr 1fr` desde 1000 px (una columna debajo): a la izquierda «Decidí hoy» en filas de UNA línea (punto de gravedad, título con ellipsis, chip de origen y «Preparar»; el detalle se despliega al tocar la fila; las primeras 8 y «Ver N más»; chips de filtro por origen); a la derecha «Corre solo» como tabla compacta y «Datos» en grupos `<details>` cerrados por origen.
- **«Preparar» no ejecuta nada**: abre un drawer (hoja de abajo en angosto, `role="dialog"`, foco, Esc) con el aviso «Este panel no ejecuta nada». Cada paso muestra su etiqueta, «Ensayo · no escribe» o «Escribe · espera tu OK», el comando para copiar y su nota; las guardas con ✓ / ⚠ / ⛔; si alguna bloquea, los pasos que escriben se ven atenuados con «Bloqueado: …». No hay rutas POST nuevas ni `exec` nuevo: el único sigue siendo el control de manuales sin la bandera de escritura, y PowerShell `Get-*`.
- **Las operaciones** (`operacion(tipo, datos, contexto)`, PURA, entre las marcas `<operaciones>` de `mesa.js`: es lo único del fuente que nombra banderas de escritura, y el test lo recorta antes de vigilar el resto): ciclo listo (informe y publicar sin envío como ensayo; sellar y mandar es el modal del panel, sin comando de shell), partidos manuales (control en simulación; publicar desde el Panel Master; alerta real aparte), cola de Canva (`importar --ensayo`, luego `npm run canva`), auditor viejo (`npm run auditar`) y el arreglo de un hallazgo (tal cual viene, siempre como paso que escribe). Los ensayos nunca llevan `--real`, `--confirmar`, `--enviar` ni `--reintentar`: un test lo verifica sobre todas las operaciones armadas desde una mesa de fixture.
- **Nombres seguros**: equipo, club y categoría vienen de KV y terminan pegados en una consola. club y categoría pasan por `slugSeguro` (`^[a-z0-9][a-z0-9-]{0,59}$`, van sin comillas) y el equipo por `nombreSeguro`: normaliza a NFC, no admite guion inicial y solo acepta letras (con tildes y ñ), dígitos, espacio y `. - _ ' ( )`, hasta 60 caracteres. Si algo no pasa, la operación sale SIN pasos de shell y con una guarda que bloquea. Nunca se escapa a mano.
- **Guardas de ingesta** (`guardasIngesta(candado, ahora)`): corrida en curso = bloquea; candado colgado = mirar; a menos de 15 min de la ingesta de las 02:00 / 10:00 de Argentina (UTC-3) = mirar. El candado se lee UNA vez por lectura de la mesa y lo comparten la fuente «candado» y las guardas. `--ciclo N` es el mismo número 0-based que muestra la mesa.
- **Los tres menores de la Fase 1**: la guardia de KV de los tests deja huella (cuenta sus usos y lanza GUARDIA si alguien lee) y el check final compara usos contra llamadas; un 502 del fixture con `fallaron` ya no descarta la lista (va al detalle y el ítem es riesgo); los sellos se leen con `leerCampos` solo de los ciclos cerrados del equipo, no con el hash entero.

**Fase 2 · vuelta 2 de la revisión (2026-11-28)**

- **Nombres**: `nombreSeguro` normaliza a NFC antes de testear (y el comando usa el valor normalizado) y rechaza el guion inicial: `--enviar` o `-x` serían banderas de `ciclos.js`, no un nombre. Club y categoría van sin comillas, así que se validan con `slugSeguro` (`^[a-z0-9][a-z0-9-]{0,59}$`); el equipo sigue entre comillas con `nombreSeguro`. Si algo no pasa: sin pasos de shell y guarda `bloquea`.
- **`ciclos.js informe` lleva `--salida contenido/ciclos-informes`** (carpeta ignorada por git: sin eso dejaba HTML y PDF en la raíz del repo público). El ensayo de `publicar` avisa de `SIN_GESTION` (guardar y auditar en Comparativa → Ciclos · gestión) y de que imprime los mails de los destinatarios: no compartirlos.
- **Ciclos agrupados**: UNA fila por club+categoría+equipo («EQ · 10 ciclos listos para cerrar (0 a 9)»; con uno solo, el título de siempre). La operación es la del ciclo más viejo apto y sin sello. El título lista los números («0, 2 y 3»; «0 a 3» solo si no hay huecos) y, si un ciclo no apto es anterior al preparado, el detalle dice que sigue abierto (ver Datos). Los «cerrado pero NO apto» siguen individuales en Datos.
- **El candado falla cerrado**: «sin corrida» (ok) solo si el lock da ENOENT y la carpeta `<ingesta>/salida` existe. Carpeta ausente o cualquier otro error (EPERM…) es «desconocido»: la guarda pasa a `mirar` («No encontré la carpeta de la ingesta (ruta): no puedo saber si hay una corrida») y la fuente «candado» lo dice como riesgo en vez de «Sin corrida». En la ruta de caché también se rearma el ítem de candado de la copia (la caché no se muta).
- **Guardas frescas**: aunque el resto venga de la caché de 5 min, cada GET relee el candado (un `statSync`) y recalcula las guardas de ingesta de las operaciones de ciclo; la respuesta trae `guardasA` y el panel dice «Guardas calculadas a las HH:MM».
- **UI**: `min-width:0` en la fila para que el ellipsis corte a 375 px; chips de origen, «Copiar», «Ver N más» y KPIs a 40 px con selectores de la mesa (el `.chico` global del index no se toca); el filtro por origen o gravedad que quedó sin ítems tras «Actualizar» se limpia; tras filtrar o «Ver N más» el foco vuelve al botón equivalente o a la primera fila nueva.
- **Test**: la guardia de KV cuenta dentro de un wrapper (`mesaW`) que cubre TODAS las llamadas, incluida la lectura en vuelo.

**Ciclos de clientes activos y la Agencia sin cascada (2026-11-28)**

- **Solo ORO con acceso**: `fuenteCiclos` aplica el mismo gate que la sección Ciclos de la plataforma (`suscripcionDeCategoria`: `acceso` y plan ORO). Antes recorría todo el catálogo con laboratorio `pbp` y «Decidí hoy» mostraba ocho ciclos «cerrados» de la temporada pasada de una categoría BRONCE, que nadie iba a cerrar, y ciclos de clientes sin ORO. Lo salteado no se calla: UN ítem `info` de Datos (origen `ciclos`) lista `club/slug (plan o estado)`.
- **El momento real**: si la última ventana del equipo está abierta, `itemsCiclosEquipo` devuelve en `correSolo` «EQUIPO · ciclo N en curso: 3 de 4 partidos» con «Se puede cerrar cuando se juegue el partido 4». La fila de Decidí hoy dice «cerrado (4 de 4 partidos), apto y sin publicar».
- **Agencia compacta** (`agencia-ui.js`, solo UI, mismos endpoints `/api/agencia`): barra de una línea, 4 KPIs que cambian la vista, grilla 2fr 1fr con las ideas en filas de una línea (rank, título con ellipsis, %, chip de puertas, botón principal; el resto al desplegar, recordado en `AG.abiertas`), decisiones, trabajos (5 últimos) y hallazgos con chips de filtro. Hablar, criterios, consumo e informes quedan en `<details>` cerrados (`AG.pleg`); «Pedir algo a un agente» abre «Hablar» y enfoca el textarea. Los `confirm` de correr y aprobar siguen.
  - **Decisiones legibles (2026-11-28)**: «Decisiones para vos» salió de la columna angosta y va en la principal (`.ag-princ`: Ideas + Decisiones; `.ag-lado` queda con Trabajos + Hallazgos). Cada pregunta sale completa, multilínea (`.ag-tit-dec`, `white-space:normal`, `max-width:80ch`); `.ag-tit` de ideas y hallazgos conserva el ellipsis.
  - **La lectura que llega tarde no pisa (2026-11-28)**: toda mutación pasa por `mutar()` (`AG.seq` sube al empezar y al terminar) y `cargarAgencia` descarta la respuesta si hubo una mutación en el medio o salió una lectura más nueva (`AG.lect`): antes, el polling que salió antes de decidir resucitaba la decisión ya respondida. Descartar no corta el polling (`reprogramar()`), y una lectura que falla tampoco: con trabajo corriendo reintenta cada 4 s. Entre mutaciones simultáneas (dc1 y dc2 en vuelo) cada una se numera (`AG.mut`): solo la última que salió asigna `AG.est`; si alguna quedó vieja, al terminar todas (`AG.vivas` = 0) se lanza UNA lectura; mientras tanto `AG.respondidas` oculta las decisiones respondidas «si»/«no» (no «despues») aunque la respuesta vieja las traiga pendientes, con el KPI «Decisiones» descontado en el cliente, sin tocar `agencia.js`.
  - **Menores**: `decidir` cierra la fila solo si la API respondió (si falla: `alert`, la fila sigue abierta y el foco vuelve al botón); `puertas` descarta el «desde» elegido solo tras una respuesta buena.
- **Vuelta 2 de la Agencia**: el link «abrir» de un hallazgo solo es `<a>` si empieza con http(s) (si no, texto escapado); el polling de 4 s conserva `ag-texto`, `ag-sobre`, `ag-agente`, cada `select[data-ag-desde]` y el foco; el hallazgo abierto se identifica por tipo+título normalizado; las decisiones son UNA fila (la recomendación y Sí/No/Después al desplegar, primeras 5 y «Ver N más»); a 375 px el botón principal queda en ícono con `aria-label`/`title`; filas con `aria-controls`; «Corre solo» de la Mesa separa la tabla de tareas de las filas de ciclos/candado.

**Tres menores de la Mesa y el encabezado en celular (2026-11-28)**

- **Ciclo no apto en el medio**: `itemsCiclosEquipo` toma los no aptos por DEBAJO del apto más nuevo (antes, solo los anteriores al más viejo): con aptos 0 y 2 y el 1 no apto, el título dice «(0 y 2) · el 1 NO apto» y el detalle «Para cerrar el 2 hay que resolver antes el 1» (con varios, «el 1 y el 2»; un solo texto «cerrado pero no es apto: ver Datos» para todos los que traban). La operación sigue siendo la del apto más viejo; sin no aptos por debajo el texto no cambia.
- **Candado en la caché**: la lectura fresca junta por fuente y concatena en el orden de `FUENTES` (no el de llegada), y el ítem recalculado entra donde caería en ella (gravedad, y a igual gravedad la fuente). **«Actualizar» que falla** trae «Reintentar» (`#ms-reintentar`, 40 px) con el foco, y un clic repite `?fresco=1`.
- **Encabezado a 375 px**: solo dentro de `@media (max-width: 700px)` el header deja de ser sticky (ocupaba el 30 % de la pantalla), sin subtítulo, con Liga y Zona en dos columnas. Fuera de alcance: los `input.c-val` del Explorador táctico se desbordan a 375 px.

### La guía de la idea, los números reales y el socio (2026-12-24)

- **Guía de la idea.** El formulario «＋ Proponer una idea» abre con un paso a paso plegable (`GUIA_IDEA` en `agencia-ui.js`) y cada campo trae un 💡 que abre (sin repintar) de qué trata y un ejemplo; «Usar el ejemplo» lo escribe en el campo (un select toma su `valor`). Los ejemplos son los de la pieza modelo de plataforma. La versión completa es `contenido/memoria/GUIA_IDEA.md` (ignorado por git, con copia en la carpeta privada de negocio), y `bloqueCerebro()` la nombra en cada prompt. Si cambia una, se cambia la otra.
- **Los números reales.** `centro-mando/consultar.js` llama en proceso a `libre()` y `explorar()` de `servidor.js` (el motor de «A medida» y del Explorador): `--ligas`, `--liga <id> [--zona <id>] --texto "…"` o `--nivel equipos|jugadores|partidos --metricas A,B --top N`. Solo lee. La salida es JSON de una línea con la `fuente` y se recorta a 12 KB diciendo cuántas filas muestra. El borrador y producir ya tenían `Bash(node:*)`; `bloqueCerebro()` les explica cómo usarlo. Corre igual desde la carpeta aislada `~/agencia-run` (los enlaces resuelven al repo).
- **El socio por Tailscale.** El servidor sigue escuchando solo en 127.0.0.1: `tailscale serve` lo reenvía dentro de la red privada. `autorDe(req)` toma el encabezado `Tailscale-User-Name` SOLO si el pedido llega desde 127.0.0.1 (lo pone el proxy) y guarda solo el nombre (el login es un mail). `proponer()` lo anota en `idea.autor` y en el historial; `/api/agencia` devuelve `quienMira`, y la UI dice «Tuya», «De <nombre>» o «De la dirección». El paso a paso de instalación vive fuera de este repo, en la carpeta privada de negocio (`contenido/ACCESO_SOCIO_AGENCIA.md`).
