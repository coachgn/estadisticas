# Equipos y diagnóstico

Parte de la documentación técnica de SGADD que vivía en `CLAUDE.md`. Los números de punto son los de siempre.

## 14. Guía de diseño oficial · Checklist Design

**https://www.checklist.design/** es la referencia del proyecto para todo lo
que sea interfaz. Ante una duda de UI —un estado que falta, una transición,
un contraste dudoso— **se consulta ahí antes de inventar**.

No es una librería de CSS: es una lista de verificación por componente. Se
usa como control, no como fuente de código — de ahí no se copia ni un color
ni una clase, porque el sistema visual del panel es propio y por club.

### El catálogo está EN EL REPO, no hay que ir a buscarlo

`.agents/skills/checklist-design/` trae las **118 checklists** publicadas
como archivos, más los dos modos de revisión (`audit` item por item y
`critique`). Es la skill oficial del sitio, MIT, instalada con:

```bash
npx skills add checklist-design/skills --tool claude-code
```

Reinstalar solo hace falta para actualizar el catálogo. El symlink que el
instalador deja en `.claude/skills/` apunta a una ruta absoluta de la
máquina y está en `.gitignore`; los archivos de verdad viven en `.agents/`
y viajan con el repo, así que **un clon nuevo ya tiene el catálogo** y
cualquier cliente que se sume arranca con el mismo criterio.

Antes esto era un link en un documento: había que acordarse de entrar,
buscar el componente y leerlo. Ahora la checklist que corresponde se lee
desde el repo, sin red.

### Las otras skills del repo (2026-11-13)

Instaladas igual (`npx skills add <repo> --tool claude-code -y`), en
`.agents/skills/` y registradas en `skills-lock.json`. Son guías de
trabajo: **no cambian el criterio del punto 14 ni del proyecto** (sin
dependencias, CSS por club, contraste medido, `prefers-reduced-motion`).
Si una skill propone otra cosa, manda este archivo.

| Para qué | Skill | Repo |
|---|---|---|
| Que la UI no se vea genérica | `design-taste-frontend` · **solo local** (37 MB de fotos, en `.gitignore`) | Leonxlnx/taste-skill |
| Layout, espaciado, tipografía, auditoría de UI | `impeccable` | pbakaus/impeccable |
| Movimiento y transiciones | `animate`, `review-animations`, `improve-animations`, `remove-animations`, `choreograph`, `emil-design-eng`, `break-ui`, `mobile-native`… | emilkowalski/skills |
| Revisar seguridad antes de producción | `security-start` (punto de entrada), `owasp-audit`, `api-audit`, `secrets-audit`, `cloud-audit` (Vercel), `prompt-injection` (Centro de Mando)… | briiirussell/cybersecurity-skills |

- Del set de Emil sobran para este proyecto `write-swift`, `animate-expo`
  y `ask-sonner` (Swift, React Native y una librería de React): no aplican.
- **No se instalaron**, a propósito: las de Supabase y Postgres (el stack
  no tiene base de datos: Vercel + Upstash) y los packs de mukul975 (817
  skills) y Masriyan.
- Un clon nuevo trae todas menos Taste: `npx skills add Leonxlnx/taste-skill --tool claude-code -y`.

### Para qué se consulta

| Tema | Qué resuelve |
|---|---|
| **Drawer / Modal** | overlay, desenfoque, animación, trampa de foco, cierre |
| **Toast** | duración, posición, anuncio a lectores de pantalla |
| **Empty states** | qué mostrar cuando no hay nada, y con qué tono |
| **Tablas** | jerarquía, estados de fila, alineación de números |
| **Botones** | hover, active, disabled, focus |
| **Formularios** | etiquetas, errores, ayuda contextual |
| **Contraste** | WCAG AA como piso, siempre |

### Reglas que ya están aplicadas y no se negocian

**Foco visible con `:focus-visible`, nunca con `:focus`.** El anillo aparece
al navegar con teclado y no en cada clic del mouse — con `:focus` era ruido
permanente y terminaba desactivándose, que es peor que no tenerlo.

**Contraste AA en todo el sistema.** Auditado sobre los 15 pares de color del
panel (texto, `dato-sec`, acento, verde/rojo de atípicos, `mm-pos`/`mm-neg`,
badges, fila destacada): **los 15 pasan 4.5:1**. Al agregar un color nuevo hay
que medirlo, no estimarlo.

**Ningún estado se comunica solo con color.** El `+/-` lleva signo además de
tinte, los atípicos llevan flecha, los estados de plantel llevan emoji y
texto. Un daltónico tiene que poder leer el panel entero.

**`prefers-reduced-motion` desactiva todas las animaciones.** Drawer, toast y
transiciones de fila.

**Empty states positivos, no listas vacías.** El buzón sin alertas muestra
"Plantel al día" con su marca, no un contenedor en blanco.

**Descartar tan fácil como confirmar.** Toda acción destructiva o de
compromiso tiene su opción neutra igual de visible ("Mantener activo").

**Todo lo que se puede clickear se puede usar con el teclado.** Media app se
navega haciendo clic en una FILA —un partido abre su detalle, un jugador su
ficha, un equipo la suya— y con un `onclick` sobre un `<tr>` esa navegación
**no existía para el teclado**: la fila no se enfocaba, no se activaba con
Enter y un lector de pantalla la leía como texto suelto.

`SGADD_UI.atributosFila(etiqueta)` emite `tabindex`, `role="button"` y un
`aria-label` que dice qué pasa al activarla; `teclaActiva()` reusa el
`onclick` que la fila ya tiene, así no hay dos caminos que mantener
sincronizados. Hay un test que recorre los módulos y **falla si aparece una
fila con `cursor-pointer` sin esos atributos**.

**Las tabs son tabs de verdad**: `role="tablist"`/`role="tab"`,
`aria-selected` y **tabindex rodante** —el tabulador entra una vez al grupo,
a la pestaña activa, y adentro mandan las flechas—. Activar repinta la
sección y destruye el nodo, así que `teclaTabs()` devuelve el foco buscando
la pestaña por su `data-tab` después del repintado; sin eso el teclado queda
en el `<body>` y hay que empezar de nuevo.

**El foco de una FILA no se marca con `outline`.** En `display: table-row`
los motores lo dibujan despareja — el mismo motivo por el que el fondo de
una fila va en los `<td>` (ver abajo). Se repite el tratamiento de la fila
destacada, que ya tiene el contraste medido, más la barra del acento en la
primera celda.

**Salto al contenido.** Con un menú de seis secciones, sin él el teclado lo
atraviesa entero en CADA pantalla. Va como `<button>` y no como ancla a
`#view-root`: **el hash es la ruta de la app**, y un ancla lo pisaría
mandando al DT a la pantalla de inicio.

### Lo que la auditoría dejó abierto

Honestidad sobre lo que NO está hecho, para no darlo por cerrado:

- **Sin pruebas con lector de pantalla real** (VoiceOver/NVDA). Los roles y
  las etiquetas están puestos y verificados en el DOM, pero eso no es lo
  mismo que escuchar la pantalla.
- **Las tabs no declaran `aria-controls`/`role="tabpanel"`**: el contenido
  de cada pestaña no es un contenedor único y estable, así que apuntarle
  sería mentir. Se anuncian como pestañas y se navegan con flechas, que es
  la parte que el DT usa.
- **Las tablas no tienen búsqueda ni paginación**, dos items de la checklist
  de Table. Es deliberado: los rankings ya salen recortados al top 20 y el
  filtro real del panel es el selector de equipo, que está arriba de todo.
  Si alguna tabla crece, entra la búsqueda.

### El error de CSS que hay que recordar

**En una tabla, el fondo de la fila va en los `<td>`, no en el `<tr>`.** La
card pinta las celdas con `#141414` propio y ese fondo **tapa** el del `tr`:
la regla se aplicaba, el `getComputedStyle` del `tr` la mostraba, y en
pantalla no se veía nada.

Por lo mismo, el desplazamiento de la fila destacada se hace con
`padding-left` y no con `transform`: en `display: table-row` los motores
directamente lo ignoran.

### Estados de fila del plantel

```css
tr.fila-jug > td            → transición .2s de fondo, .15s de padding
tr.fila-jug:hover > td      → tinte del acento al 12%
tr.fila-destacada > td      → ídem, y llega desde el hover en el scatter
   > td:first-child         → barra lateral de 3px + padding-left 9px
```

**El texto NO cambia de color al destacarse.** Repintarlo obliga a revalidar
el contraste de cada celda —verde de atípico, rojo de `+/-` negativo, naranja
de acento— contra un fondo nuevo. El tinte al 12% deja todo por encima de
4.5:1 sin tocar un solo color de texto.

### La tabla del plantel muestra TODO, el gráfico solo los de 10+

Son dos cosas distintas y hubo que separarlas:

- **La tabla es la lista del equipo**: muestra el plantel completo. Esconder a
  la mitad no la aclara, la deja incompleta.
- **El peso visual** lo decide el mismo corte que el gráfico
  (`SGADD_CHARTS.MIN_SCATTER`, leído y no repetido): los de 10 minutos o más
  van en blanco, el resto atenuado. Antes eso lo decidía `__califica` y
  quedaban grises jugadores que sí estaban en el scatter — el DT los veía de
  un color en la tabla y de otro en el nodo.
- **"Sin percentil"** es una nota al costado, no un atenuado de toda la fila:
  no llegar al umbral de calificación de la liga es otra pregunta.

La insignia con las iniciales (`.fila-inicial`) es el puente visual entre las
dos vistas: sin ella hay que leer el nombre completo para saber qué punto del
gráfico es cuál.

---

## 20. GLOSARIO de métricas · `sgadd-glosario.js` + `sgadd-glosarioui.js`

Qué mide cada columna, en castellano. **Es público**: son definiciones, no
números de un club, y un DT que quiere saber qué mide `eFG%` no debería
necesitar un link (`MODULOS.glosario: null`).

### El archivo se GENERA, no se escribe

```bash
node generar-glosario.js     # lee el manual del MOTOR, escribe js/sgadd-glosario.js
```

Sale de `MOTORSTATS_MANUAL_3_RECORRIDO_Y_GLOSARIO.html`, que vive en
`C:\\Users\\Pc\\mi-motor-stats\\manuales` — o sea en el otro proyecto. Se copia y no se
lee en vivo por dos motivos: el panel es estático y no tiene acceso al disco
de nadie, y el manual cambia con el calendario del motor. Misma convención que
`generar-css.js` y `generar-manual-etiquetas.js`: se corre a mano y el
resultado se commitea. **76 entradas (73 del manual + RCA, TCDP e IDE de la card de Rendimiento, que declara `EXTRAS` en el generador), cobertura 100% de las 59 `METRICAS`** del
panel, y hay un test que falla si alguna queda sin definición.

> **Desde 2026-09-13 el glosario NO trae hojas**: ni la columna «Hoja» ni la
> card con las abreviaturas `4F`, `AC`, `BD`, `E / J`. Y `PPP OF`/`PPP DEF`
> dicen «por jugada», corregido en el generador (`CORRECCIONES`) porque el
> manual del motor dice «por posesión» y es de otro proyecto. Ver el punto 61.

**Las columnas se mapean por NOMBRE de encabezado, no por posición.** Las
tablas del manual no tienen todas la misma forma —unas traen *Fórmula*, otras
*Para qué se usa*— y una tabla con otro formato se **saltea** en vez de
producir filas con los campos corridos, que es el modo de fallar que nadie
nota hasta que lee una definición equivocada.

**Se descarta lo que no define nada.** La tabla de referencias cruzadas repite
siglas con la hoja donde vive cada una (`4F: NET PPP`), sin nombre ni
explicación: son punteros. En el glosario salían como filas de guiones, que es
peor que no estar — el que las ve concluye que el glosario está incompleto. El
corte es tener al menos una de las tres cosas que a alguien le sirven: cómo se
lee, para qué se usa, o el nombre completo.

### El tooltip se engancha UNA vez, por delegación

En el `document`, no por celda. Las tablas se repintan enteras en cada cambio
de tramo: con listeners por nodo habría cientos y cada repintado dejaría los
viejos colgados. Un listener, sobrevive a cualquier repintado, y no hay nada
que limpiar.

**No es un `title=""`.** El nativo tarda un segundo largo, no se puede leer con
el teclado y en una tabla de veinte columnas queda tapado por el cursor.

Reglas que hay que respetar al tocarlo:

- **Una cabecera ordenable se marca con `data-metrica`, no se deja al
  reconocimiento por texto.** La flecha de orden (`⇅` `▲` `▼`) vive DENTRO
  del `th`, así que su `textContent` deja de coincidir con la sigla. Medido en
  producción antes del fix: **cero cabeceras reconocibles** en los dos
  rankings. Hay un test que exige además que las 35 columnas rankeables tengan
  definición — sin eso el subrayado punteado promete un tooltip que no aparece.
- **El texto suelto solo se acepta si coincide EXACTO** con una sigla y mide
  ≤ 12 caracteres: sin eso, cualquier celda que dijera "PTS" —el apodo de un
  jugador, una nota— abriría un tooltip donde no corresponde.
- **Responde al foco además del mouse** y cierra con ESC (punto 14).
- **En papel no se imprime**: sin hover sería un recuadro suelto en la hoja.
- **La definición corta prefiere `lectura` sobre `nombre`.** El nombre completo
  de `eFG%` no le dice nada a quien no lo sabe ya; lo que sirve es qué
  significa el número.
- **Tipear no repinta la sección**, solo la tabla: la misma regla del buscador
  del buzón y de los campos de scouting.

### Sumar una sección toca DOS listas

`SGADD.SECCIONES` (el vocabulario del router, punto 16) **y** `VALID_SECTIONS`
en el `index.html`. Con la segunda sin actualizar el item del menú se dibuja y
no navega — sin ningún síntoma.

---

## 22. Módulo COMPARATIVA · especificado, no implementado

[`ESPECIFICACION_COMPARATIVA.md`](ESPECIFICACION_COMPARATIVA.md) traduce a
estructura de datos los **6 informes reales de Jujuy** que el cuerpo técnico
armaba a mano en Canva. La misma relación que hay entre los PDF de *REPORTE
SCOUTING* y la sección Scouting.

Lo que hay que entender antes de encararlo: **un informe de ciclo no es una
foto de la temporada, es la comparación de dos cortes** de N partidos (4 en los
informes 4 y 5, 5 en el 6 — la ventana es un parámetro, no una constante). Y
**tendencia y status son ejes distintos**: la primera es el delta contra el
ciclo anterior, el segundo el nivel contra la liga. Un equipo puede venir
subiendo y seguir último.

Los PDF están en `.gitignore`: pesan 7,4 MB y son material del cliente.

---

## 26. Sección COMPARATIVA · `sgadd-comparativa.js` + `sgadd-comparativaui.js`

La réplica calculada de los 6 informes de ciclo que el cuerpo técnico armaba a
mano en Canva. La especificación de dónde sale cada bloque está en
[`ESPECIFICACION_COMPARATIVA.md`](ESPECIFICACION_COMPARATIVA.md).

**Es exclusiva de ADMIN** (`soloAdmin`), como Simulador, Panel Master y
Diagnóstico: cruza ciclos de cualquier equipo de la liga, que es justo lo que el
gate del cliente acota.

### La distinción que sostiene el módulo entero

```
TENDENCIA  =  el delta contra el ciclo ANTERIOR   ¿mejoró?
NIVEL      =  dónde está parado contra la LIGA    ¿alcanza?
```

**Son dos ejes y van en dos columnas.** Un equipo puede venir subiendo y seguir
último, y puede caer fuerte y seguir siendo primero. Medido con DEPORTIVO real:
su ciclo actual es **4-0** y aun así el `eFG%` se derrumbó de 57,4% a 39,9% —
tendencia en rojo— mientras el `NET RTNG` sigue **2º de la liga**. Colapsarlos en
un solo semáforo pierde exactamente esa lectura.

### Lo que hay que respetar al tocarlo

- **La ventana es un PARÁMETRO**, no una constante: 4 en los informes 4º y 5º, 5
  en el 6º. El default es el `PARTIDOS_POR_CICLO` del plan ORO.
- **El signo se corrige por la DIRECCIÓN de cada métrica.** Bajar las pérdidas
  es mejorar; pintarlo de rojo por «bajó» es el error que el proyecto ya evita
  en los rankings invertidos. Las invertidas son `PePP%`, `RO Opp%`, `RTNG DEF`
  y `eFG Opp%`.
- **Las críticas se ordenan por el cambio RELATIVO.** Con el absoluto ganarían
  siempre las de escala grande —un rating se mueve en decenas y un porcentaje en
  centésimas— y la lista sería siempre la misma.
- **El NIVEL se mide contra la temporada de los rivales, no contra su ciclo.** Un
  puesto calculado sobre cuatro partidos de cada equipo sería ruido. La fila
  mezcla dos ventanas a propósito y la pantalla lo rotula.
- **Un partido sin fecha no entra a ningún rango**, y se cuenta aparte para
  avisarlo (misma regla que el calendario del punto 18). A un ciclo sí entra:
  ahí el corte es por posición.
- **El volumen del corte se muestra siempre.** Un `T3%` de 24,8% con 113
  intentos y otro con 20 no significan lo mismo, y sobre cuatro partidos eso
  pesa más que en ninguna otra pantalla.

### Jugadores · NO se ordena de mejor a peor

Dos jugadores no se ordenan: se distinguen. El bloque dice **en qué se separan**,
medido en relación a la escala de cada métrica, y **sin contar `MIN` ni `PJ`** —
describen la muestra, no el juego, y separan siempre. Con empate no gana nadie:
marcar uno al azar diría algo que el dato no dice.

El tope son **tres**: con cuatro la tabla deja de entrar a lo ancho. Al llegar al
tope se descarta el más viejo en vez de ignorar el clic — ignorarlo se siente
como si la pantalla estuviera rota.

### El tab «Comparar Jugadores» de Scouting se mudó acá

Era la comparativa legacy de dos filas de `PROMEDIOS J` y contestaba otra
pregunta que el informe pre-partido. Tenerla ahí obligaba a entrar a Scouting
para algo que no es scouting, y dejaba **dos comparadores distintos** en la app.
Scouting quedó como una sola cosa y perdió su barra de pestañas: una pestaña
sola no es una elección.

`buildScoutingCompare` y su cadena quedan en el `index.html` sin llamador. Se
limpian aparte: sacar ese hilo entero en la misma vuelta que se agrega una
sección es cambiar dos cosas a la vez.

---

## 33. `data-glosa` · cuando la misma sigla significa otra cosa

En la tabla de posiciones `PP` es **Partidos Perdidos**. En el glosario del
motor, `PP` es **Pérdidas** — cierto en el box score y falso en esa tabla.

Un tooltip que dice algo verdadero en otra pantalla es peor que no decir nada,
así que `data-glosa` lleva la definición literal de la tabla que la escribe y
**gana sobre el glosario**. No se agregan al glosario: ahí `PP` ya está, y
ocupado.

Las catorce columnas de la tabla de posiciones la llevan. `Equipo` no: no es
una sigla y explicarla sería ruido — sin `data-glosa` el tooltip ni la
considera.

---

## 88. EL MENÚ SE MINIMIZA HACIA LA IZQUIERDA (2026-10-05)

Pedido: liberar pantalla para la tabla de marcas, los radares y el
comparador. El botón va en el header, al lado del título (`#botonMenu`,
solo desde 768px), y el menú pasa de 256 a **72px**: un RIEL de íconos,
no un menú escondido. La navegación sigue a un clic y se ganan ~184px
(medido en la demo a 1280: el contenido pasa de 1014 a 1198px).

- **Minimizado, cada sección conserva su nombre** en el `title` y el
  `aria-label`, tomado del propio botón para no repetir los nombres. El
  texto se apaga con `font-size: 0` porque es un nodo de texto suelto al
  lado del ícono, no un elemento.
- **En celular no aplica**: ahí el menú ya es un cajón que se abre
  encima, y apagarle el texto lo dejaría ilegible. Con la preferencia en
  «minimizado», a 375px el cajón sigue de 256px y con el texto a 14px.
- **La preferencia es de ESE navegador** (`sgadd.menuColapsado` en
  `localStorage`, con try/catch) y se restaura en `init()` ANTES de pintar
  el menú, para que no se abra y se cierre en cada carga.
- Al terminar la transición se dispara un `resize`, para que Chart.js
  tome el ancho nuevo.

Ojo al verificarlo: con la pestaña oculta el navegador no avanza las
transiciones y el ancho queda congelado en 256px. No es un bug, es la
pestaña; `getAnimations().forEach(a => a.finish())` lo destraba.
`test-responsive.js` fija las seis reglas.

---

## 143. LA BARRA SIMÉTRICA, QUINTETOS Y MAPA SIEMPRE, Y EL DIAGNÓSTICO CON PROYECCIÓN (2026-10-26)

Assets en `?v=310`. Decisiones del club, consultadas antes de escribir: Equipos
conserva sus solapas propias; Quintetos y Mapa de tiro se ven siempre; los
quintetos del jugador son SUS alineaciones; los ajustes siguen en 40-69.

### Las barras

```
Jugadores  General · Tiro · Rendimiento · Evolución · Partidos · Quintetos · Mapa de tiro · Diagnóstico
Equipos    General · Ofensiva · Defensiva · 4 Factores · Local/Vis. · Personalidad · Plantel ·
           Partidos · Quintetos · Mapa de tiro · Diagnóstico
```

- **Quintetos y Mapa de tiro no se habían sacado**: solo existían con la capa
  `pbp`. Ahora se ven SIEMPRE y, sin la capa, muestran `SGADD_PBP.avisoSinCapa`
  (◆, `data-pbp-sin-capa`). Rendimiento sigue exclusiva de la capa (punto 140).
- **El mapa del jugador salió de Tiro** a su solapa (`jugadoresBloqueMapaPbp`).
  Sus marcas del PDF pasaron de `tiro.*` a `mapa.zonas`, `mapa.reloj`,
  `mapa.reloj-tramos` y `mapa.reloj-franjas`.
- **Quintetos del jugador** (`SGADD_PBP.quintetosJugador`, puro): los quintetos,
  tríos y dúos de su equipo en los que está él, con la tabla de la card del
  equipo, y su On/Off (`onOffDe`: Net con él y sin él por 100 posesiones, de
  `rendimiento.jugadores[].on/off`). Sale del mismo paquete.
- **La ficha en PDF** suma `quintetos` (destildada) y `mapa` (tildada), las dos
  `soloPbp`: sin la capa no entran al papel. Y `diagnostico`, entero.

### El Diagnóstico · Bloque A y Bloque B (`sgadd-conclusiones.js`)

- **Bloque A · las cuatro dimensiones** (`DIMENSIONES`, `dimensiones()`): ritmo
  y transición, selección de tiro y espaciado, agresividad física y disciplina
  operativa, cada una en ATAQUE y DEFENSA, con el percentil promedio de sus
  métricas (lo descriptivo en azul, sin percentil). Cada ítem de los tres ejes
  lleva su dimensión y su lado (`dimDe`).
- **Bloque B · la proyección de umbrales de mejora** (`proyeccionEquipo`,
  `proyeccionJugador`): cuánto vale llevar cada métrica bajo el p70 al
  percentil 70 de la liga (`valorObjetivo`, con la dirección), en puntos por
  partido y en Net Rating por 100 posesiones, con el puesto en NET antes y
  después. **Es la cuenta de posesiones con los datos reales**, no una
  regresión (`PALANCAS_EQ`, `PALANCAS_J`): tiro = Δ × 2 × tiros de campo;
  pérdida evitada = lo que rinde una jugada que termina; rebote = una jugada
  más (o una menos del rival) al valor de la jugada; libres = Δ × intentos.
  **Cada palanca se mide sola, no se suman** (se pisan entre sí). AST-PP no
  se proyecta: no tiene camino directo a puntos. Del jugador, una sola
  palanca por familia de tiro (TS%/eFG%/PPP).
- **Con la capa `pbp`, prescripciones del mapa y del reloj**: la trampa de
  media distancia (llevar el exceso de dobles largos a la parte de la liga, a
  los pts/tiro de sus otras zonas) y el final del reloj pobre (resolver antes
  el 25 % de esos tiros, al rédito de su juego armado).
- **El tono**: «Costo de oportunidad», identidad y sostenibilidad; audita el
  libreto, no lo reemplaza.

### Papel y terna

- La card de Diagnóstico se parte entre sus piezas (ejes, dimensiones y
  palancas no se cortan); en el informe la portada que la trae también
  (`:has(...)`), o saltaba entera y dejaba la hoja 1 sola. Dimensiones a 4
  columnas y palancas a 2 en papel.
- **El PDF de scouting lleva en la terna el escudo del RIVAL** analizado
  (`SCOUT_UI.__claveRival`).

Medido con el PDF real sobre la demo: informe completo 19 hojas A3 (17 en
v309: las dos de más son la proyección y las dimensiones); ficha del jugador
7 hojas A4 (5: el Diagnóstico pasó de 1 a 2 hojas). **No medido con la capa
`pbp`.**

## 144. LA FILOSOFÍA DEL EQUIPO · `DetectarFilosofiaDT` (2026-10-26)

Assets en `?v=311`. En `sgadd-conclusiones.js`: una etiqueta de identidad del
EQUIPO (no del jugador) que sale de los percentiles ya leídos contra la liga,
para calibrar el tono del Diagnóstico. **No mueve ningún corte** (70 / 40), ni
las franjas del reloj, ni la ingesta.

- Puntajes: Transición / Vértigo = percentil de PACE · Set / Control = ritmo
  bajo y PePP% alto · Perímetro / Analítica = PT3% · Físico / Interior =
  promedio de RO% y RTL%.
- Gana la mayor si llega a 60 y le saca 5 puntos a la segunda; si no,
  **Equilibrado**. Ninguna filosofía es mejor que otra (punto 4).
- `equipo()` suma `out.filosofia`; la card agrega una línea `data-filosofia`
  con la frase de identidad, la fórmula «para que sea sostenible…» y, si hay
  puntos de quiebre, el costo de oportunidad propio de ese estilo.
- Sin índice o sin percentiles devuelve `null`; el jugador no lleva filosofía.

## 145. DetectarFilosofiaDT HÍBRIDA · box score + play-by-play (2026-10-26)

Assets en `?v=312`. `DetectarFilosofiaDT(idx, e, paq)`: con el paquete de la
capa `pbp` cruza sus señales; sin él, exactamente la del punto 144.

- **Señales del play-by-play** (`senalesPbp`, PURA), todas contra la liga del
  mismo paquete y llevadas a la escala 0-100 (`escala`: 1,4 veces la liga =
  100, 0,6 = 0): ritmo (parte de los tiros en 0-7 s), triple y aro (parte de
  los tiros de Z10-Z14 y Z1-Z4 en el mapa), línea (faltas recibidas que van a
  la línea contra la mediana `cortes.linea`), cuidado (TCDP contra
  `cortes.tcdp`, menos es mejor) y bonus (cuartos del rival en bonus contra
  los propios, `faltasEq`). Lo que el paquete no trae queda en null y no pesa.
- **Tapones no entran**: el paquete no trae una vara de tapones por equipo, y
  sin vara no se compara.
- `puntajesPbp` arma las cuatro filosofías con esas señales y
  `filosofiaHibrida` promedia box y PBP donde existen los dos (si falta uno,
  manda el otro). La elección es la misma: 60 y 5 de ventaja, o Equilibrado.
- **Cómo llega a la card**: la línea del box se pinta con sus puntajes
  (`data-filosofia-box`); cuando el montaje de las conclusiones baja el
  paquete, `refinarFilosofia` la reemplaza por la híbrida y dice «box score +
  play-by-play». Un fallo deja la del box score.
- Medido sobre los 17 paquetes de la Conferencia Norte (solo PBP): 5
  Perímetro, 4 Transición, 1 Set y 7 Equilibrado.

## 173. LA MATRIZ DE TRADE-OFFS EN EL DIAGNÓSTICO · y las metas escalonadas por ciclo (2026-11-09)

Assets en `?v=368`. Todo en `js/sgadd-conclusiones.js` (sección TRADE-OFFS); `test-conclusiones.js` (sección 7) lo fija. Solo front: el módulo no está en `server/lib/compartido/`.

- **Problema**: cada palanca de la proyección (punto 143) se medía sola, sin el daño colateral en otra métrica.
- **Cómo se mide** (`tendenciasLiga`, una vez por índice, `WeakMap`): partido a partido y **dentro de cada equipo** (cada valor menos el promedio de su equipo; `pendienteDentro`, efecto fijo por grupo, grupos de 3+ partidos). Así no se confunde «los equipos rápidos pierden más» con «el mismo equipo, una noche más rápida, pierde más»: con el pool crudo el signo puede salir al revés (hay test). Es UNA pendiente para toda la liga y se rotula «tendencia de la liga»: con ~30 partidos por equipo, una propia sería ruido. **Es correlación, no causa**, y la card lo dice.
- **Estado**: firme con |t| ≥ 2 y 60+ partidos; señal débil con |t| entre 1 y 2; si no, sin tendencia. **Solo los firmes se descuentan.**
- **Pares** (`PARES_EQ`): ritmo +3 posesiones → pérdidas y rebote ofensivo; triples +5 pp de jugadas → rebote ofensivo y viajes a la línea; presión +2 pp de pérdidas forzadas → libres concedidos y acierto del rival; rebote ofensivo +3 pp → acierto del rival (la transición); viajes a la línea +3 pp → pérdidas. Jugador (`PARES_J`, su log de partidos de 8+ min): uso +5 pp → TS% y pérdidas; triples +10 pp → TS%.
- **Puntos**: el costo sale de las mismas `PALANCAS_EQ` / `PALANCAS_J` de la proyección (una sola cuenta de posesiones). El rédito del ritmo = las posesiones de más para los dos lados al neto por posesión del equipo (ORTG − DRTG); el del triple = jugadas que pasan del doble al triple a la diferencia de rédito. Al jugador no se le calcula rédito (depende de a quién se le saca el uso).
- **Medido en la demo** (544 filas equipo-partido): firmes ritmo→pérdidas (+0,12 pp por posesión, t 2,9), triples→línea (t −4,9) y presión→acierto rival (t 2,6). **Triple→rebote ofensivo y presión→libres concedidos, los dos ejemplos del pedido, NO son firmes en esta liga**: salen como señal débil y no se les cobra nada. En jugadores, uso→eficiencia no aparece (t 1,0); triples→TS% sí.
- **En cada palanca**: «⚖ Trade-off · tendencia de la liga: si se busca el umbral en X, la liga proyecta −Y en Z (−W pts)» y «Neto en el marcador». Las palancas se ordenan por el NETO, ya no por los puntos brutos.
- **Metas escalonadas** (`escalonar`): Hoy (percentil) → **Próximo ciclo** (la mitad del camino, la meta real del informe de ciclo, punto 165, con su percentil y sus puntos netos) → Umbral p70. Equipo y jugador.
- **La matriz** (`matrizHtml`, debajo de la proyección): una micro-card por par con la consecuencia, el rédito, el costo y el neto, el estado con ▲ ● ◆ (no solo color), r y n.
- Verificado al revés: cobrar las señales débiles caen 2, el ciclo en el umbral 2, sin restar el promedio del equipo 4.
- **No verificado en el navegador ni en el PDF** (hay CSS de papel: la advertencia en blanco con borde ámbar oscuro y las micro-cards sin partirse).

---

## 174. UN SOLO CRITERIO DE METAS · LOS TERCIOS DE LA LIGA (2026-11-10)

Assets en `?v=370`. `js/sgadd-escalones.js` (puro, `test-escalones.js`) es la ÚNICA lógica de
meta del Diagnóstico (proyección y trade-offs) y de Ciclos (hoja de ruta, plan, tablero, evolución).

### Lo que la auditoría encontró (tres criterios para lo mismo)
| Dónde | Antes |
|---|---|
| Diagnóstico · proyección | todo lo que está bajo P70 apuntaba a P70 (un P3 «a la mitad» caía en ~P40); clasificación 70/40 |
| Ciclos · hoja de ruta | ajuste → P70, quiebre → P40, mitad del camino; clasificación 70/40 |
| Ciclos · plan | franjas del reloj, pérdidas, T3%, transición y zona fría **enteras a la mediana** de la liga, mientras el tablero medía la **mitad** del camino (el plan decía una meta y el tablero evaluaba otra) |

### El criterio
Tercios: Inferior P0-33 · Medio P34-66 · Superior P67-100. Escalón realista = el techo del tercio
actual (P33 / P66), o el inicio del siguiente si faltan menos de 5 puntos. Superior = SE SOSTIENE
(piso P67). La meta del ciclo es la mitad del camino al escalón (`FRACCION_CICLO`). Nunca un salto
de tercio y medio, y nunca una meta peor que hoy. Los cortes verde/ámbar/rojo pasan a 67/34 en los dos módulos.

### Lo que no tiene distribución por equipo
Zonas de tiro, franjas del reloj, transición y cuartos solo conocen el valor de la LIGA: ahí la
referencia es la liga (cae en el tercio medio) a la mitad del camino (`haciaReferencia`). Es el
límite de la unificación y está dicho acá, no en la card. El plan ya no lleva nada «entero a la liga».

### Compatibilidad
`p.umbral` y `p.escalon` son el mismo objeto; `valorObjetivo` sigue exportado (por defecto P67);
`escalonar` suma el parámetro `escPct`. Cambian los textos: «Escalón realista» reemplaza a «Umbral p70».
**No verificado en el navegador ni en el PDF**, y el Ciclo 0 ya publicado conserva las metas con la
vara vieja (las reconstruidas se rearman con la nueva).


---

## 175. LA PWA · INSTALAR EL PANEL COMO APP (2026-11-10)

Assets en `?v=370`. `test-pwa.js` fija todo. Sin bundler ni tiendas: el panel se instala desde el navegador.

```
manifest.json        nombre «MotorStats», standalone, #0B1121, rutas RELATIVAS (el sitio vive en /estadisticas/)
icons/               app-192 y app-512 con FONDO TRANSPARENTE (solo el isotipo, generados con Chrome sin ventana); sin maskable: un ícono adaptable no puede ser transparente
sw.js                service worker: RED PRIMERO, caché de respaldo
js/sgadd-pwa.js      registra el SW y maneja el botón «⤓ Instalar app» (#pwaInstalar: un item más del menú, con las MISMAS clases que Principal y su ícono de descarga)
```

- **Red primero, no caché primero**: la trampa de este proyecto es la versión vieja que no se va (punto 2). Con red siempre se sirve lo publicado y cada respuesta buena se guarda; sin red abre lo último visto y una navegación cae al `index.html` guardado. La clave incluye el `?v=` de cada script.
- **Solo el propio sitio y solo GET**: la API del backend, GViz, Sheets y las tipografías son de otro origen y nunca pasan por el SW. **No es un modo offline de datos**: sin red el panel abre pero no baja planillas nuevas.
- Para invalidar todo, subir `VERSION` en `sw.js` (activate borra las cachés `sgadd-pwa-*` viejas y no toca las ajenas).
- **El botón nace oculto**: aparece con `beforeinstallprompt` (Chrome/Edge/Android) o, en iOS, siempre que no esté instalada, con la nota «Compartir → Agregar a inicio». Instalada (standalone) no se muestra. No se imprime.
- El SW solo se registra en https o localhost; todo va con try/catch: la PWA no puede tumbar el panel.
- **Lo que no se verificó**: la instalación real en un celular y en iOS (el prompt depende del navegador). Probado en un `vm` y en el navegador de la vista previa.

---


---

## 185. LA FORMA CONTRA LO PROYECTADO · desvío, volatilidad y calendario (2026-11-29)

Assets en `?v=397`. `js/sgadd-forma.js` (motor PURO + armadores de HTML + el emergente, `SGADD_FORMA`) y `test-forma.js` (258 tests, sobre una liga armada con nombres reales de La Plata, el pegamento de Equipos en un `vm` y la demo). El pegamento con la app vive en `sgadd-equipos.js` (`equiposForma*`).

**Qué hace.** Cada partido de un equipo se mide contra lo que el modelo del Simulador proyectaba ANTES de jugarlo: `desvío = margen real − margen proyectado`, desde el lado del equipo (+ = rindió por encima de lo esperado). Separa el número de temporada del MOMENTO.

### La proyección sin trampa
- Walk-forward: el modelo (`SGADD_4F.ajustarModelo`) se ajusta **una vez por JORNADA**: un bloque de `SGADD_CLASIF.DIAS_JORNADA` (6) días anclado en el primer partido de la liga, con los partidos ESTRICTAMENTE anteriores al primer día del bloque. Es honesto (nunca ve el futuro) y usa un poco menos de datos que «un modelo por fecha»: lo ya jugado dentro del mismo bloque no cuenta. A cambio se ajustan 20 modelos en la demo y no 107 (el ajuste es lo caro). `backtest()` reajusta por partido. Se ajusta sobre COPIAS de las filas (el ajuste muta `peso`, `adj`, `resid`): `modeloDe(idx)` del Simulador queda idéntico, y hay un test que espía `extraerJuegos`/`ajustarModelo` y FALLA si se pasan filas originales, además de comparar dos jornadas contra un ajuste fresco.
- Piso: `max(20, 2 × nEquipos)` partidos distintos previos. Por debajo, la fila sale con `proyectado: null` y el motivo «la liga tenía N partidos previos (hacen falta M)».
- **Un partido con una fecha distinta en cada lado** (el libro corrido, punto 71; en la demo `2026-01-31` / `2026-02-01`, y ahí la hoja de factores y la de partidos ni siquiera comparten id) llegaba como dos «partidos» de una fila y entraba «medio partido» al entrenamiento. Ahora se reúnen (mismo cruce, ≤ 3 días, el rival se lee del texto `A vs B`): un solo id para el modelo, **fecha = la MÁXIMA de las dos** (nunca entra al entrenamiento un partido cuyo otro lado es posterior; el pedido decía excluirlo con la mínima, la máxima es más conservadora y cumple lo mismo), y cada equipo lo conoce por SU id (`fila.ids` trae los dos, para que la pestaña Partidos lo encuentre).
- **Congeladas** (punto 171): si el partido tiene una, gana sobre el backtest. **Se emparejan desde la congelada**, como `SGADD_PREDICCIONES.resultadoDe`: a cada una, el partido más cercano con el mismo cruce y la misma localía, a ≤ 3 días; con dos a la misma distancia no se elige ninguno (ni dos congeladas igual de cerca del mismo partido). Y **nunca para un partido anterior al día de su `congeladaEl`**: esa predicción no existía. (Emparejando desde el partido, la congelada del partido siguiente de una serie se la quedaba el anterior.) Cada fila lleva `fuente: 'congelada' | 'backtest' | null`. En la app solo se usan si la card de Calibración del Simulador (admin) ya las leyó (`simuladorPrediccionesCargadas()` en `sgadd-4factores.js`, que solo lee `SIM_CALIB`): no se agregó ningún fetch.
- Visitante: proyectado = −margen del local; real = PTS − PTSopp propios.

### El puesto del rival sale de TODA la regular (v407)
El puesto del rival el día del cruce sale de la tabla de la fase REGULAR de la categoría **sumando todos sus torneos/ruedas** (IDA + VUELTA, o los que tenga el libro), igual que Clasificación por defecto (`GENERAL|REGULAR`). Antes se filtraba por el `TORNEO` del partido: en LAB 2026-27 Conferencia Norte `TORNEO` vale `IDA` o `VUELTA` (dos ruedas de la MISMA regular), así que el primer partido de la vuelta (SP. SUARDI, 01/12/2026) tenía la tabla «VUELTA» vacía y decía «el rival todavía no había jugado en la fase regular» aunque Suardi llevaba 10 partidos; el segundo de la vuelta habría armado un puesto con UN partido (plausible y falso). Sigue en pie el punto 176: no se mezclan fases (reclasificación o playoff no suman) y un partido de postemporada se mide contra la regular. `equiposFormaSoloRegular(base, memo)` ya no recibe torneo, `equiposFormaPuestoAntes` cachea por fecha y `puestoPorVictorias` (respaldo puro) cuenta toda la regular.

### Ajustes del gráfico (v400)
Las barras del termómetro tienen ancho máximo (`maxBarThickness: 56`) para que con 2 partidos no ocupen todo el ancho. El margen habitual pasó de banda rellena a **dos líneas punteadas** finas: con pocos partidos el polígono gris parecía un error de render. El valor se imprime sobre cada barra y en el último punto de la media móvil (plugin local `pluginValoresTermometro`, sin dependencias), para que el papel se lea sin hover; con muchas barras solo las de |desvío| > 10 y la última. Bug corregido: el T3% de las etiquetas se multiplicaba por 100 aunque ya viniera en escala 0–100 (Jujuy, liga-argentina: «rival 5000 %»); `pct0` ahora detecta la escala (|v| ≤ 1 es fracción) y muestra «50,0 %».

### Los cortes, relativos a la competencia
σ = RMSE de todas las filas con proyección de la liga (fuera de muestra). Con menos de 10, el `σ` del modelo; si tampoco, 10 (`sigmaFuente`: `liga | modelo | respaldo`, y `nSigma`).
- **Forma** (media del desvío de los últimos 4 con proyección): `ee = σ/√n`. 🟢 alza si ≥ +ee, 🔴 caída si ≤ −ee, 🟡 estable; «marcada» si |forma| ≥ 2·ee. Con n < 2 no hay semáforo.
- **Volatilidad** (MAE de la ventana; lo esperado bajo normal ≈ 0,8σ): 🎯 previsible < 0,6σ, 🎢 montaña rusa > 1,1σ. Con σ ≈ 10: 6 y 11.
- El tooltip dice «los cortes salen del error típico de ESTA liga: σ = X». Desvío grande (⚑): |desvío| > 10 (`UMBRAL_GRANDE`).
- En la cabecera, `2L · 2V · 2G-2P`: L/V es la CONDICIÓN y G-P el resultado («2V-2D» se leía como visitante).
- Card Local/Visitante: el desvío medio va en gris neutro dentro de ±σ/√n (no se distingue de cero); verde o rojo solo fuera de ese rango.

### Las etiquetas («probable ruido»: una alerta, no una sentencia)
Ninguna descarta el partido: se muestran junto al desvío. **Todas son walk-forward** (lo «normal» del equipo sale de sus partidos ANTERIORES a ese) y **se muestran solo si |desvío| ≥ σ/2**: un +0,7 no necesita explicación. Sin proyección (sin desvío) no hay etiquetas automáticas.
- `triples`: T3% propio o del rival con |z| ≥ 2 contra la distribución POR PARTIDO de los partidos previos del equipo (mínimo 5 previos y 5 intentos en esa noche). **Tiene que explicar el desvío**: un triple alto propio o uno bajo del rival solo marcan si el desvío fue positivo, y a la inversa.
- `baja`: uno de los 5 de más minutos promedio, que jugó al menos el 75 % de los partidos previos del equipo (mínimo 4 previos) **y jugó los 2 últimos**, ausente del box de ese partido. Solo con desvío NEGATIVO (una baja con +6 no es la causa de nada). El filtro de «jugó los últimos 2» no estaba en el pedido: sin él, el que viene faltando seguido marcaba en cada partido.
- `rotacion`: jugadores con ≥ 8 min ≤ mediana de los partidos previos del equipo − 2 (mínimo 5 previos). Solo con desvío negativo.
- `sin-estadisticas`: el partido manual.

### El tercio del rival al momento del cruce
Puesto ≤ ceil(n/3) alto, ≤ ceil(2n/3) medio, si no bajo; `provisorio` si el rival o la mediana de la liga tienen menos de 3 PJ. **La tabla es la de la fase REGULAR COMPLETA de la categoría** (punto 176: ningún total junta instancias de postemporada; un cuarto de final se mide contra la regular) **sumando todos sus torneos/ruedas, IDA + VUELTA** (desde v407; ver «El puesto del rival sale de TODA la regular»), y de los equipos de la zona de este libro (el índice de la temporada ya trae solo a los que juegan su regular). En la app sale de `SGADD_CLASIF.idxHasta(regular, fecha − 1)` + `SGADD_CLASIF.tabla` con las reglas de `clasifReglasDeTramo()`, cacheado **por fecha** (ya no por torneo); el motor llama `puestoAntes(fechaMs, claveRival, { fase, torneo })`. Si no se puede determinar (partido sin fase, el rival no jugó la regular, un manual que no declara fase, la tabla no se pudo armar) el tercio es `null` y la fila trae `tercioMotivo` (sale en el `title`). Los manuales solo suman a la tabla si el tramo abierto es la regular. El tercio de cada fila se calcula la primera vez que se lee (getter). El motor trae un respaldo puro por % de victorias para los tests.

### Partidos manuales
**Entran.** Con `opciones.manuales` (el formato de la tabla) suman filas con el real de la carga, la proyección del modelo de esa fecha y la etiqueta `sin-estadisticas`; no entran al modelo. Límite: solo los del tramo abierto (`clasifManualesVigentes()`), no los de otros torneos de la temporada.

### Dónde se ve (Equipos)
- **Cabecera**: una ficha con el mismo marco que las cuatro cards de arriba (`.rend-ficha`, con el tono del semáforo: verde / ámbar / rojo / neutro): `FORMA (ÚLT. 4): 🟡 En lo esperado (0,0) · Ritmo parejo · 2L · 2V · 2G-2P · [▲][▲][▬][▼]`.
  - Semáforo: «🟢 Por encima de lo esperado (+X,X)», «🟡 En lo esperado», «🔴 Por debajo de lo esperado (−X,X)»; «Claramente…» si es fuerte. Volatilidad: «Ritmo previsible» / «Ritmo parejo» / «🎢 Montaña rusa». **El MAE no se ve**: va al emergente («Volatilidad normal · margen habitual ±7,3 pts») junto con los cortes y σ de la liga. «(3 de 4)» si la ventana es incompleta.
  - **Cuatro mini-badges**, del partido más viejo al más nuevo: el COLOR es el resultado (verde G, rojo P), la FLECHA el nivel del rival en ese momento (▲ tercio alto, ▬ medio, ▼ bajo, · sin tercio) y un borde amarillo marca el desvío grande. Van juntos en un contenedor que no se parte (la línea sí, en 375 px). Tocar o pasar el mouse abre el emergente del partido.
- **Pestaña Partidos**: `Proy.`, `Real`, `Desvío`, todas las filas de la misma altura (una línea por celda, sin texto debajo). El desvío es `+6,1 ⚑`; el ⚑ abre un emergente con un título corto en negrita y el detalle debajo (`⚠️ Baja sensible` / «Ausente: X (prom. 26 min)», `⚠️ Rotación corta`, `⚠️ Noche anormal de 3P`, `⚠️ Desvío grande` cuando es solo |d| > 10; varias etiquetas, una debajo de otra). «Sin proyección» es un `—` gris tenue en Proy. y Desvío, con el motivo en el emergente («Faltan partidos previos de la liga: 23 de 34»). La fuente (congelada / backtest) está en el emergente del número proyectado, no como marca suelta.
- **General · Termómetro** (`equipo.general.termometro`, `SGADD_CHARTS.termometro`): barras del desvío, media móvil de 4 y banda ±MAE móvil; **el eje X lleva los ESCUDOS de los rivales** (la fecha y el rival quedan en el tooltip). Es `pluginEscudosRival` generalizado con `{ dataset, eje }`: el uso de la evolución del jugador no cambia. Sin logos (Node) quedan las fechas.
- **Local/Visitante** (`equipo.condicion.desvio`): desvío medio por condición (gris dentro de ±σ/√n) y calendario reciente; el desvío y las notas (⚑) abren el emergente.
- **Conclusiones** (la card «Diagnóstico para el cuerpo técnico» de arriba de las pestañas): una línea de lectura en su contexto, solo si el semáforo no es estable y n ≥ 3 (`SGADD_FORMA.lectura`), con matices de calendario y de ruido. Las dos sub-cards están en `SGADD_INFORME.estructura()`. Los textos dicen «hasta la jornada anterior», no «el día anterior» (el modelo se reajusta por jornada).
- **Los empty states dicen el motivo REAL** (`SGADD_FORMA.motivoVacio`): la liga todavía no junta los N partidos previos, el partido no tiene fecha, el rival no está en el libro, el equipo no está. Un texto fijo mentía cuando era otra cosa.

### El emergente · `data-forma-pop`
Un solo nodo flotante (`.forma-pop`), con delegación en `document` (`SGADD_FORMA.iniciarPop`, se instala solo en el navegador). El `title` nativo no sirve con el dedo y el del Glosario es solo hover y foco; este abre con **mouseover, foco y click/tap** (en el celular el toque dispara mouseover y después click: el click de los primeros 400 ms no lo cierra) y cierra con **ESC, scroll, resize, mouseleave, foco afuera y tap afuera**. Va arriba del disparador si entra y abajo si no, y nunca se sale del ancho de la pantalla (6 px de margen, 375 px probados). La tarjeta es oscura con borde amarillo suave y se oculta en `@media print`.
- El contenido va en `data-forma-pop` como un JSON `[{ t: título en negrita, d: detalle con saltos de línea }]` **ya escapado**; el nodo se arma con `textContent`, así que un nombre con comilla o con `<` nunca se interpreta como HTML (el test arma un nombre con `'`, `"`, `<B>` y `&`, y hace fallar el nodo si alguien usa `innerHTML`).
- Los disparadores llevan `tabindex="0"`, `role="button"` y `aria-label`, y **no llevan `title`** (se duplicaría). `SGADD_FORMA.popAttr(items, aria)` arma todo eso. Los estilos están a mano en el `<style>` del `index.html` (punto 12); no se agregaron clases de Tailwind.

### El render diferido y la firma
- El primer cálculo NO bloquea el render: la ficha se pinta con «Forma: calculando…» y `equiposFormaLiga` programa el cálculo con `setTimeout` y repinta al terminar. Si se está imprimiendo, repinta en `afterprint` (si no, la ficha quedaba en «calculando…»). **El PDF lo calcula sincrónico** (`armar` pide `equiposFormaLiga(idx, true)`).
- **El fallo se lleva POR ÍNDICE** (`WeakMap` base → firma), no por firma sola: un fallo en una categoría no bloquea a otro club con la misma firma. Un fallo del cálculo síncrono del PDF también se registra: el papel sale con «no se pudo calcular…», no con «calculando…», y no reintenta.
- **La firma es un hash del contenido** (`SGADD_FORMA.hashDe`): ids, fechas y tanteos de los manuales; fecha, cruce, margen y `congeladaEl` de las congeladas; el orden de desempate; las claves y puntos del arrastre; la fase abierta. Un manual corregido con el mismo largo, o una congelada nueva en el mismo cupo, recalculan.

### Medido en la demo (17 equipos, 272 partidos)
σ = 11,77 (de 237 partidos proyectados, 20 modelos ajustados). **`deLiga` tarda ≈ 0,6–0,9 s la primera vez** con las tablas reales del tercio de Clasificación (antes 2–3,5 s con un modelo por fecha); 0 ms después (caché por índice). Como sigue por encima de ~400 ms, el render es diferido.

**Filas marcadas (demo, filas con proyección)**: `baja` 5,1 %, `triples` 7,2 %, `rotacion` 1,1 %; alguna de las tres, 13,1 %. Con los criterios del primer corte (|z| ≥ 1,5, la mitad de los partidos, sin mirar el desvío) eran ≈ 30 %, ≈ 25 % y ≈ 5 %: un ⚑ en 1 de cada 3 partidos.

### Lo que NO hace · pendientes
- **No corrige el Simulador**: la Fase 4 (v411, abajo) la muestra en el Simulador como CONTEXTO; la medición dijo que sumarla al margen no mejora la predicción.
- **Pendiente 13 · el rival de otra zona**: un partido contra un rival de otra zona (cruce interzonal, punto 169) no está en el libro de la zona: no hay congelada ni fila del rival, y queda sin proyección con su motivo. Falta proyectarlo con el libro de la otra zona.
- **Pendiente 14 · doble cálculo al cambiar de categoría**: el caché es por índice y el índice de la temporada se rearma al cambiar de categoría; el primer render de la nueva categoría recalcula (≈ 0,7 s, diferido), aunque la liga sea la misma. Falta compartir el caché entre categorías que leen el mismo libro.
- **No verificado en el navegador**: el motor, el pegamento y el emergente se ejercieron en Node y en un `vm` (con `document`/`window` simulados); no se vio a 375 px real, el toque en un celular, los escudos del termómetro dibujados con Chart.js (ni en el PDF) ni los badges impresos.

### Fase 3 · la forma en el Scouting (v410)
El informe pre-partido trabaja con números de TEMPORADA; ahora cada equipo del cruce dice si llega por encima o por debajo de ese nivel. Sin cards nuevas: va DENTRO de la card existente `data-bloque="ciclo"`, que pasó a llamarse «🔀 Splits local/visitante, forma y tendencia reciente» (título y rótulo del modal de exportación). El registro de cards y la poda del PDF no cambian de estructura.
- **Qué se ve**: en cada columna, debajo del nombre y los chips de splits L/V y antes de las alertas y la matriz Gana vs Pierde (ver «La card de escenarios», `scouting-y-simulador.md`), la MISMA línea de Equipos (`SGADD_FORMA.cabeceraHtml`: «Últimos 4 partidos: 🟡 En lo esperado (+1,4) · … [badges]») y, si el semáforo no es estable y n ≥ 3, la frase de `SGADD_FORMA.lectura(res)`. Además, en el «🧠 Resumen de criterio estratégico», una oración aparte «<Rival>: el número de temporada …» con la lectura del RIVAL, **solo si el cruce tiene equipo propio** (el scouteado no es del club y el otro sí); si ninguno es propio, o el DT scoutea al propio, el resumen queda como estaba.
- **Fuente**: `scoutFormaDe(clave)` en el pegamento de `sgadd-scouting.js` (el motor puro `informePrePartido` NO conoce SGADD_FORMA; hay un test que lo verifica). Usa `equiposFormaLiga(scoutBase())`, que tiene SIEMPRE como base el índice de la temporada: el número es el mismo que en Equipos.
- **Estados**: `ok` (la línea); `calculando` → «Forma: calculando…» (gris, `data-forma-vacia`); `fallo` → «no se pudo calcular»; `otra-zona` (rival injertado desde otro libro, `SCOUT_EXT`, punto 169) → «Forma: sin proyección (equipo de otra zona: no está en el libro de esta zona)» —sigue siendo el pendiente 13: no se proyecta, se dice—, y ESTA línea sí va al papel porque aclara el alcance del número; `sin-proyeccion` (equipo de esta zona fuera de la forma); `no-disponible` (sin el módulo: no deja ni el contenedor).
- **El repintado NO repinta el informe**: cada línea vive en un `<div data-scout-forma="clave">` (y la lectura del rival en `data-scout-lectura-rival`) y `scoutFormaRefrescar()` reescribe solo esos nodos. `equiposFormaLiga` la llama al terminar el cálculo diferido si `#scoutInforme` está en el DOM, con la misma guarda de `afterprint` (ahora también para `modo-scout-print`). Repintar con `scoutPintar()` tiraba el laboratorio ya montado y el foco de los inputs de las marcas.
- **Papel**: `scoutImprimir` pide `equiposFormaLiga(scoutBase(), true)` (síncrono) y refresca los nodos antes de embeber escudos: el PDF no sale con «calculando…». Las reglas de `html.modo-scout-print #scoutInforme [data-forma-cabecera]` replican las de v409 del informe (colores exactos, texto oscuro, `.text-muted` legible, sin subrayado del disparador, sin partirse) y `[data-forma-vacia]` se oculta.
- **Tests**: `test-forma-scouting.js` (35).

### Fase 4 · la forma en el Simulador, como contexto (v411)
La Fase 4 era «corregir el Simulador por forma». **Se midió antes y no entra**: con `medir-simulador.js` (walk-forward, ver `scouting-y-simulador.md`, «La vara del Simulador») sobre la demo, la media de los últimos k desvíos no anticipa el desvío siguiente (r de −0,02 a +0,06 para k = 1…8), y sumar β·(formaL − formaV) al margen con β estimado solo con partidos anteriores EMPEORA el error (MAE 9,36 → 9,43). Con β encogido (James-Stein: β·max(0, 1 − 1/t²)) la corrección queda en 0 sola en 174 de 179 partidos y el MAE no se mueve (9,37). Una corrección que da cero no mejora nada: no se agregó, `SGADD_PREDICCIONES.VERSION` sigue en v318 y `modelo.reconciliacion` no cambia.
- **Qué se ve**: en `simuladorResultado`, después del Monte Carlo, la card «📈 Cómo llegan · forma contra lo proyectado» con la MISMA línea de Equipos y del Scouting por equipo (`SGADD_FORMA.cabeceraHtml` + `lectura`, base de la temporada de `equiposFormaLiga`) y la nota «No mueve la proyección: es contexto», con los números de la medición en la liga de referencia y aclarando que no son de esa liga (`SIMULADOR_FORMA_NOTA`; el test verifica que coincidan con los que mide el script). Pendiente: medir con el libro de cada cliente y mostrar SUS números. Si la sección queda en el DOM al cambiar de categoría y la forma termina de calcular para la nueva, la ficha vieja dice «sin proyección» hasta el próximo repintado (menor).
- **Diferido**: «Calculando la forma…» en los dos lados y, al terminar, `equiposFormaLiga` llama a `simuladorFormaRefrescar()` si `#simuladorRoot` está en el DOM, que reescribe SOLO `[data-sim-forma]` (repintar el Simulador relanzaba el Monte Carlo). Sin el módulo de forma o sin Equipos no deja ni el nodo.
- **El motor no la conoce**: `test-medir-simulador.js` verifica que la parte del motor de `sgadd-4factores.js` no nombre a `SGADD_FORMA`, `equiposFormaLiga` ni `deLiga(`.
- **Verificado en el navegador** (demo, `localhost:8768/?demo=1`): el Simulador es de admin y la demo entra como PLATA, así que se montó la salida de `simuladorResultado` sobre el índice de la demo en la página: «calculando…» y a los ≈ 0,8 s la ficha con las dos líneas y sus badges, sin errores en consola.
- **Lo que la medición dejó a la vista** (no se tocó, queda para después): la cobertura del P10–P90 con el σ del modelo de ese día es 86 % (el rango es un poco ancho); la banda 60–70 % del favorito dice 64 % y gana 57 % (optimista), la de 70–80 % dice 74 % y gana 84 %. Volver a medir con datos reales antes de tocar σ.

### Cabecera en una línea y el botón `?` (v398)
- **Cabecera**: el rótulo pasa a `Últimos 4 partidos:` (o `(3 de 4):` con la ventana corta) y vive como primer elemento DENTRO de `.forma-linea`; el `·` queda solo entre semáforo, volatilidad y calendario, y los badges se separan por el gap del flex.
- **`SGADD_FORMA.botonAyudaHtml(titulo, items)`** es el patrón para cualquier card de gráfico: un `<button class="card-ayuda">?</button>` en el vértice superior derecho, alineado con el título (`equiposPanel(titulo, cuerpo, narrativa, ayuda)` lo acomoda en un flex). Reusa el emergente único `[data-forma-pop]`; cada ítem es `{t, d, m?}` y `m: {k: 'linea'|'barra'|'borde'|'banda', c, c2?}` pinta una muestra visual (lista blanca de `k` y color `#hex`, validados en `muestraDe`: nada del JSON se interpreta como HTML ni CSS libre). Se usó en la sub-card «Evolución de forma · rendimiento vs. pronóstico» (`equipo.general.termometro`), que reemplazó la nota de debajo del gráfico. Sin datos no hay botón.

## 195. EL RESUMEN DEL EQUIPO · cómo llega y qué se le viene (2026-12-27)

Assets en `?v=421`. `js/sgadd-resumen.js` (motor PURO), `js/sgadd-resumenui.js` (vista, estado y PDF). `test-resumen.js` fija todo.

Primera pestaña de la ficha de Equipos, a la izquierda de General; sin entrada nueva en el menú. El equipo PROPIO sin pestaña en la ruta abre Resumen, los demás General (`equiposResolverTab`); una ruta con pestaña no cambia.

- **Un solo selector** (Temporada · Últimos 4; «Año completo» solo en eliminación, con el índice de la temporada). La pestaña no muestra la fila de muestra de la barra. «Últimos 4» se arma como la muestra «sus últimos 4» y con menos de 8 partidos queda deshabilitado.
- **Tablero, sin párrafos** (vuelta 3): fila 1 Forma (márgenes de los últimos 10, NET RTNG U4, ORTG/DRTG U4), Próximos 4 (récord probable, distribución con «lo normal», rivales con % ) y Descanso; fila 2 Sostener · Corregir (KPI) y Tiro (reparto de plays equipo y liga, eFG%, TS%, PPP contra la liga); fila 3 plantel en cards y el panel del próximo partido (fijo al recorrer; en el teléfono va antes y deja una barra compacta mientras se ve el plantel). La grilla mira el ancho del contenedor (`@container`), no el de la ventana. Las aclaraciones van en el `?` de cada bloque.
- **Componentes reusados**: `bento-chip`, `delta-chip`, `rend-ficha`, `vbar`, `dbar`, `uni-avatar`, `equiposBarraVictoria`, `botonAyudaHtml`, `pedirPlan`.
- **Flechas y «▲ En alza» contra el vaivén real** (`SGADD_RESUMEN.vaiven`): la banda fija del 6 % daba 38 a 76 % de falsos cambios. Se mide el desvío partido a partido de esa métrica en ese equipo o jugador (desvío del estimador de razón, sin remuestreo ni semilla) y hay cambio solo si |ventana − temporada| > 1,5 · s · √(1/m − 1/n), con n ≥ 8. «En alza»: sube minutos, TS% o USG% y ninguna de las otras cae; usa 1,65 porque con 1,5 la unión de las tres daba 15,6 % de falsos; el TS% pide 20 tiros de campo más libres en la ventana. `test-resumen.js` sortea 4 partidos en toda la demo y exige ≤ 15 %.
- **Sostener · Corregir** usa el criterio de `SGADD_CONCLUSIONES` (`equipo(..., { sinTope: true })`), sin las cuatro de la cabecera ni sus gemelas por play, solo con distancias contra la liga mayores que s/√n (o alertas del motor) y con un solo lado de los pares complementarios (RD% / RO% rival). Puede haber menos de 3.
- **Próximos 4**: la distribución existe solo si todos los cruces se proyectan. Adaptador de `SGADD_4F.simularEnfrentamiento` con caché. En eliminación el panel y Próximos proyectan con la temporada completa, igual que Scouting, que es a donde lleva el botón (el Simulador no se toca). Sin `equipos.resumen-escenario` y con un solo próximo no hay distribución: sería la probabilidad.
- **El escenario**: interruptor «Juega» en la card. La base son las bajas del buzón; lo tocado no se guarda ni toca el buzón. Siempre hay respuesta: «No juega», «+N min» en todos los que suman 1 o más (`reparto` de `impactoBajas`, enteros que cierran con lo liberado: `minutosEnteros`), antes → después en el panel y, con play-by-play, «Se rompe el quinteto más usado». A quien el box score no le mide costo se le dice ANTES de tocar («On/Off neutro · N PJ» si el On/Off no es positivo, «Sin costo medible · N PJ» si no; un On/Off positivo se muestra en el emergente como dato que no entra en la cuenta). Los cruces clave salen de los planteles completos: apagar un jugador no los mueve.
- **On/Off por categoría**: `SIMULADOR.onOff` se indexa por `planilla|equipo` (`simuladorClaveOnOff`), fijada al pedir; se pide al montar la pestaña y un pedido en curso se devuelve tal cual. Solo el del equipo propio: desde v438 el On/Off no entra en la cuenta de las bajas (punto 172). Un error de red borra la clave y se reintenta al volver a entrar, al tocar un interruptor o con «Actualizar».
- **Eliminación**: el reemplazo de la liga sale del índice regular también para administración; con `Base Datos J` recortada y sin él, no hay interruptores.
- **Juntos, los «sin costo» aportan 0** (`impactoBajas`): sumar una baja neutra subía la probabilidad. Además agregar una baja nunca mejora el Net respecto de ningún subconjunto (`test-bajas.js`, todos los pares y tríos de la demo). La probabilidad sale del Monte Carlo y puede moverse hasta ~1,2 puntos en contra por ruido: el desempate consume del mismo generador.
- **Calendario**: mientras falta una fuente y no hay próximos, «Cargando el calendario…»; si falla, «Reintentar»; «Sin próximos» solo con todo leído.
- **Accesibilidad**: una región `aria-live` fija fuera de lo repintado; el foco solo se restaura si estaba dentro de la pestaña y «Restablecer» lo lleva al último interruptor.
- **Teléfono** (≤ 480 px): un jugador por renglón (71 px con el plantel real), los cinco números en una línea.
- **Permisos**: `equipos.resumen-escenario` (ORO: % y interruptores) y `equipos.resumen-cruce` (PLATA: cruces). Pase de cortesía: calendario, sede, historial y bajas; nada proyectado.
- **Partidos a mano** cuentan en márgenes e historial. **Suspendidos** quedan fuera y se avisan solo de hoy en adelante; **años atípicos**, siempre.
- **Exportar PDF**, una hoja (`body.modo-resumen-print`, `#resumenSalida`): el mismo tablero sin controles, escalado a una A4, con el sello «ESCENARIO SIMULADO». Además, sus ocho widgets propios se pueden elegir en el informe del equipo (sección «Resumen», punto 131).
- **Fixture**: un fallo de la fuente se vuelve a pedir («Actualizar» olvida lo leído) y una respuesta de otra categoría no pisa la abierta.

**Vuelta 4 · «% de aciertos» y tablero personalizable.**

- **Aciertos** (`aciertos`, al lado de «De dónde tira · % de las plays»): T2%, T3%, T1% y TC% contra la mediana, con los puntos por partido que suma o cuesta esa puntería: (acierto − liga) × intentos × valor, con el acierto en fracción. TC suma 2P y 3P. Sin intentos, texto.
- **Personalizar**: sin tablero guardado se pinta la composición de siempre; con uno, 12 columnas en el orden literal del DT (sin `dense`). Widgets propios más las sub-cards de Equipos, con los nombres de `SGADD_INFORME.estructura()` (no duplicar la lista). La lógica es pura (`sgadd-resumen.js`); el guardado está aislado en `almacen`. Un id que no existe o no se permite se saltea y se conserva.
- Lo que se calcula contra la temporada (termómetro, desvío local/visitante, Diagnóstico, Partidos y play-by-play) dice «Temporada» aunque el selector esté en Últimos 4; el pase de cortesía no ofrece lo proyectado.
- **El tablero sigue a la persona** (`server/rutas/tablero.js`, `/api/v1/tablero/:clubId`): hash `sgadd:tableros:<club>`, campo HMAC del mail del token (rotar `JWT_SECRET` deja huérfanos los tableros). La cuenta manda y `localStorage` es la copia, con una huella por persona (cerrar sesión la borra, después de intentar subir lo pendiente con `keepalive`). La validación es `SGADD_RESUMEN.paraGuardar`, copiada al servidor. `orden: null` = original. Demo, pase y sin sesión: solo el navegador.
- **Conflictos**: el POST manda `base`; si la cuenta tiene algo posterior, 409 con el vigente y no escribe (no hay forma de forzar: elegir lo propio manda como `base` la versión que se vio). El cliente anota lo enviado sin confirmar (`enviado`): si la cuenta vuelve con eso, toma su hora y sube lo último sin preguntar. Fuera de la edición se muestra lo de la cuenta y lo del dispositivo queda a un botón; editando se pregunta. Entre la lectura y la escritura del servidor queda una ventana de milisegundos (cerrarla pide un comando atómico de KV).
- **Reintentos**: 30 s, 1, 2 y 5 min; ante 400, 401, 403, 404 y 413 no se reintenta.
- **Edición**: el catálogo tiene alto máximo (50vh) y scroll propio; la barra del teléfono no se muestra. Las cards de Equipos pierden su primer encabezado (`sinTitulo`, menos «convertidos»). «Nuevo» se apaga al agregarlo una vez. Aciertos: menos de 0,5 pts es «igual que la liga» y 0 intentos aporta 0 al TC. En eliminación el chip dice «Temporada completa» o «Regular + fase» según lo que la card muestra. El PDF saca la grilla de fotos de quintetos si no hay unidad elegida y la invitación «Tocá un desvío o un ⚑».
- **Play-by-play**: solo quintetos, clutch y mapa de tiro. Se monta la card entera y se sacan los hermanos (así sus manejadores siguen). Las rotaciones no: sus controles viven en el bloque de quintetos.
- **Cada repintado** hace `SGADD_CHARTS.limpiar()` y `dibujarPendientes()`; la primera pintada la hace `equiposPintar`.
- **PDF** del tablero propio: canvas → imagen, paleta de papel (`modo-resumen-papel`), renglones armados a mano (una grilla superpone al partirse entre hojas) y piso de zoom 0,73 (nada bajo 8 px).

**Vuelta 6 · arrastre en vivo, enlaces y barra.**

- **Arrastre**: una copia inerte (sin ids ni `name`, canvas copiados) sigue al puntero y el widget real queda como hueco. Se mueven los OTROS nodos (sacar el que se lleva del DOM le corta los eventos al dedo), sin `innerHTML`: al soltar no se repinta, se guarda una vez y los gráficos siguen. El destino se mide contra el layout (`offsetLeft`), con histéresis (`destinoArrastre`, `colocar`, `debeReacomodar`, puros). Esc, `pointercancel`, `blur` y `hashchange` vuelven al orden original. El fantasma sigue al puntero por rAF y el destino sale del puntero real; se reacomoda tras 75 ms sobre el mismo destino (300 ms, interrumpible) y al soltar se evalúa el último punto sin esa demora. El hueco oculta su contenido con `opacity`, no `visibility`, para que la manija reciba el foco. FLIP cancela solo su propia animación. Con movimiento reducido no hay nada de eso. Un repintado asíncrono espera a que se suelte.
- **Títulos que llevan**: un solo mapa (`DESTINOS`, `destinoDe`, `SIN_DESTINO`) en el motor; la vista decide si hay enlace (`destinoVisible`: plan, pase, capa y rival). Navegan con `pushState` (`equiposSaltar`, sin tocar `equiposVerTab`) para que «Atrás» vuelva a Resumen.
- **Barra**: período a la izquierda; Personalizar (o Listo) y «Exportar PDF» contra el margen derecho.
- **En los tests** (`vm`), un `typeof SGADD_INFORME` evaluado antes de cargar el módulo queda `undefined` en esa función: el título de un widget propio no arma el catálogo.

## 196. LAS CUENTAS DE BOX SCORE (2026-12-29)

Assets en `?v=424`. Una categoría sin la capa veía huecos (Quintetos y Mapa de tiro con aviso, cinco widgets menos, dos secciones muertas en el PDF, Ciclos con error). `js/sgadd-box.js` (motor PURO) y `js/sgadd-boxui.js` (vista) los llenan con la planilla, y desde el 2026-12-30 arman también Plantel para todas las cuentas. `test-box.js` lo fija.

**Reglas**
- Quién ve qué lo decide `SGADD_PBP.activa()`. **Con la capa nada cambia** (hay test). La excepción: un partido sin play-by-play muestra las cards de box score en su lugar (`equiposRespaldoBox`).
- Nunca se inventa reloj, zonas, tramos, parciales, quintetos ni minutos. No se nombra lo que la cuenta no tiene.
- `origenDelMargen`: dobles + triples + libres = margen, exacto; volumen y acierto por punto medio. Pérdidas y rebote ofensivo explican el volumen y **no se suman**. Sin las columnas que cierran los puntos, `null`.
- **El +/- queda solo como columna del box score del partido** (los dos equipos) y donde ya estaba antes del punto 196. Se descartaron «Con quién se ganó y con quién se perdió», «Con él y sin él» y el +/- cada 40: la regla 3 bis dice que el +/- no ordena jugadores, comparar su +/- contra el resto del partido compara minutos distintos y atribuye causa, y la planilla trae el total de minutos, no cuándo se jugaron ni con quién.
- **En sus propios partidos el cliente ve la planilla del rival.** `Base Datos J` sigue recortada a su plantel; el servidor agrega la pseudo-hoja `Box del rival` (`reglas.recortarLibro`, opción `boxRival`) con las filas de los otros equipos SOLO en los partidos donde figura el suyo. Todos los planes; no en el pase de cortesía; al admin no, que ya tiene la hoja. El núcleo la lee en un mapa aparte que usa únicamente `partido(id)` (lado con `boxDelRival: true`): no entra a jugadores, distribuciones, rachas ni alertas, y la ficha ajena sigue en 403. La forma (baja, rotación corta) ignora ese box porque es de una muestra partida.
  - El partido es FECHA|PARTIDO (criterio de `multilibro.js`; el texto solo si falta la fecha y no se repite en el torneo y la fase; equipos por `claveEquipo` y fechas normalizadas) y el equipo de la fila tiene que ser rival ahí según `Base Datos E`.
  - Al rival no se le calculan desvíos (`statJugador` busca por nombre). Su «Atención al rival» nombra sus tres mejores con el promedio del tramo, rotulado.
- **Un solo rótulo de jugador por lado** (`SGADD_PARTIDO.rotulador`): apellido; repetido, apellido e inicial; si aún coincide, nombre completo. El plan de ajuste juzga la consigna por la clave de la fila, nunca por el apellido.
- Segundas oportunidades pide 3 pp sobre la liga, con o sin nombres. Los box scores van uno debajo del otro. Los minutos avisan los partidos no contados (la planilla falta o tiene otra fecha que `Base Datos E`, y no cruza). Si el rival pasa el piso de rebote y nadie sobresale, la lectura es de equipo.
- La card de minutos del jugador (`general.minutos`) sale solo con 3 o más partidos ganados y 3 o más perdidos suyos; el primer número se rotula «En los partidos contados» (el PJ de la ficha puede contar partidos sin minutos o sin cruzar). Sin card, el PDF de la ficha no la ofrece.
- En el post-partido del cliente «Atención al rival» muestra sus tres mejores de la noche con el promedio de temporada (no hay partido a partido para medir desvíos).
- Sin planilla del rival (o sin minutos), `planAjuste` arma las cuatro directrices con la fila de EQUIPO (triples, dobles, asistencias, rebote ofensivo; el habitual es el de los partidos PREVIOS y el RO% va contra la liga del tramo, con 3 puntos de piso para «mejor» o «peor»; sin partidos previos, solo el dato) y no nombra a nadie (**también con la capa**). El texto es «Sin planilla de jugadores del rival en este partido»; en un pase, «La muestra no incluye a los jugadores del rival».
- **Habilitada no es con datos:** `alcance.capas` declara `pbp` solo si existe el índice del paquete, propio o del torneo (`pbp.capasConDatos`, memo 5 min / 1 min). Con KV caído o lento (1,5 s) se conserva lo declarado. Los permisos de `/api/v1/pbp` no cambian.
- **Un error de red nunca cae al modo box:** el respaldo del post-partido y el ciclo de box score salen solo con `SIN_DATOS` (o sin servidor); con 5xx o timeout va el error. En Ciclos, antes de la respuesta se muestra «cargando».
- Lo de poca muestra va plegado y en el papel no sale, con la línea que dice cuántos. La Diferencia de minutos pide 3 partidos de cada lado. Dato ausente es `null`, nunca cero ni derrota.

**Plantel · igual para TODAS las cuentas** (con y sin la capa)
Las tablas largas escondían lo que importaba. En orden: jugadores para tocar (formato de Quintetos, `.uni-*`, avatar compartido `SGADD_UNIDADES.avatarHtml`; hasta 5), panel, minutos partido a partido, Uso vs eficiencia y la tabla completa plegada (abierta en el papel y en un widget de Resumen).
- Motor: `SGADD_BOX.plantelVentana` y `sumaPlantel` (reemplazan a `rotacionTemporada`). Los totales del equipo son la suma de las filas de jugadores de los partidos contados. Una fila repetida del mismo jugador se suma.
- **MIN/PJ es el de la plataforma:** cada partido en que figura en la planilla, incluido el de 0 (grilla, panel y orden); «jugó X de Y» cuenta los de más de 0. Frente a la tabla solo puede diferir por un partido no contado.
- Tres casos distintos: ausente (celda vacía), 0 minutos («0») y MIN en blanco con otros datos («s/d», sin minutos cargados: no divide, y sus puntos y tiros entran al total).
- Con una muestra «en condición» el índice no tiene el lado del rival: el nombre, el marcador y «lo que nos tiran» se leen del índice completo, para los partidos de la muestra. Sin ventanas ni «Últimos 4 del equipo».
- Columnas: escudo del rival, fecha y G/P (nombre completo en el título); sin escudo, palabras enteras, las necesarias para no confundir dos rivales. La grilla arranca mostrando los partidos recientes (`direction: rtl` en el contenedor).
- Si lo abierto no es la temporada (la regular, o su total cuando el libro la parte en torneos), botón, grilla, panel y PDF dicen «Esta fase».
- «Últimos N» solo se ofrece si N es menor que los partidos del tramo (sin ninguna, no hay grupo); «Últimos 4 del equipo» pide más de 4. Con menos de 12 columnas la grilla tiene ancho máximo y queda a la izquierda.
- En un widget de Resumen la grilla es la temporada entera (la elección se conserva, los filtros no); un sexto elegido se avisa ahí, sin saltar. Los elegidos de otra fase o torneo se descartan antes de contar.
- Filtros: Temporada · Últimos 4 · 6 · 10 (partidos DEL EQUIPO) y Todos · Ganados · Perdidos. Con una muestra en la barra no se ofrecen ventanas.
- Panel: sin elegidos, «Los 5 que más juegan» y «Con 10 min o más»; con uno, sus minutos, últimos 4 contra la temporada, ganados y perdidos (la diferencia pide 3 de cada lado), dobles, triples, libres y «Ver su ficha»; con 2 a 5, la parte del equipo en minutos, puntos y tiros de 2 y de 3, con el aviso de que no dice si estuvieron juntos (con la capa, eso está en Quintetos). No hay +/- nuevo ni titulares.
- La elección vive en memoria por categoría y equipo, se comparte con Tiro, marca la tabla (`fila-elegida`) y el gráfico (color del punto, no `activeElements`: el hover lo pisaba). Al tocar se repinta solo el bloque (`#plantelVivo` / `#tiroVivo`), sin perder foco ni desplazamiento.
- Sin ninguna planilla de jugadores, los puntos 1 a 3 no aparecen y Plantel queda como antes.
- **El PDF no depende de lo tocado:** el informe arma `equiposTab` dentro de `SGADD_BOXUI.conPapel` (y `modo-resumen-papel` en el Resumen): solo la grilla de la temporada y las tablas.

**Dónde aparece**
- Sin la capa NO hay solapa de Rotación: un link a `pbp` abre Plantel (`equiposTabReal`). `pbp-tiro` se llama **Tiro**: primero «Lo nuestro contra lo que nos tiran», después «Quién tira y cuánto rinde» (jugadores para tocar, barras contra la marca de la liga, atenuado con menos de 10 tiros, tabla plegada). Con la capa, Quintetos y Mapa de tiro no cambian. Jugadores: sin solapa de Rotación; los minutos en ganados y en perdidos son una card de **General**.
- Post-partido: «De dónde salió la diferencia» y la quinta directriz «Cuidado de la pelota». Reemplaza a `avisoSinCapa` (punto 143).
- Resumen → Personalizar: los minutos están en el grupo Plantel (`equipo.plantel.minutos`; el guardado `equipo.box.minutos` se convierte solo) y el grupo «Tiro» (`equipo.box.*`). Informe PDF: la grilla es una sub-card de Plantel (también con la capa) y «Tiro» es sección propia sin la capa.
- Ciclos sin paquete y sin la capa: resultados, ratings contra la temporada, 4 factores, margen. Se calcula sobre la **temporada**, no sobre la fase abierta. No se sella ni se publica.
- Fase que el equipo no jugó: «No jugó esta fase» y el botón al tramo donde sí.

---

## 199 · EL NIVEL DEL RIVAL Y EL PRÓXIMO TRAMO (2027-01-01)

Dos preguntas: qué tengo por delante (Resumen) y a quién me enfrento (Scouting). Clasificación no se toca. Los textos siguen [voz-en-pantalla.md](voz-en-pantalla.md).

**Motor** (`js/sgadd-nivel.js`, puro)
- Nivel = `mu.pos × (ORTG − DRTG) / 100` del modelo del Simulador (`modeloDe`), centrado en la liga. No es un cálculo nuevo.
- Dificultad de un partido = probabilidad de que un equipo medio lo pierda, con la localía (de visitante, la del club rival).
- **Calendario contra la vara propia.** Nadie se enfrenta a sí mismo: con la media a secas, en una liga que jugó todos contra todos el 1.º sale «el más accesible» y el último «el más difícil». Calendario = media(dificultad de sus partidos) − `basePropia` (jugar una vez de local y una de visitante contra cada otro). Así se ordenan lo jugado, lo que queda y el tramo, y se dibujan las dos escaleras. La barra por partido, «El más exigente» y «los más accesibles» usan la dificultad absoluta.
- **Calendario parejo** (`U.PAREJO`, 0,02 entre extremos): no hay puesto ni escalera; se dice que es parejo (Resumen, tramo y Scouting).
- Siempre puesto de N, nunca un índice de 0 a 100. Con menos de 6 equipos con nivel no hay card. Un calendario entra al orden con 3 de cada 4 partidos conocidos, y el orden pide 6 equipos y 3 de cada 4 de la liga; si no, se dice por qué. El total de lo jugado es el PJ de la tabla: lo cargado a mano cuenta como jugado y sin dificultad.
- Lo que queda solo se compara con 4 pendientes o más y al menos la mitad de la mediana de la liga. El tramo compara el mismo número de partidos de todos. Un solo partido no es un tramo.
- «Rival directo»: a un partido o menos en la tabla, desde los 5 jugados; con pase no aparece. «Provisorio»: menos de 5 partidos.
- Reglas que no afirman de más: «los de local son los que hay que ganar» exige que lo esperable sean esas victorias; afuera y en casa nunca se dicen iguales y con 1 o 2 partidos no se marca diferencia; «les compite» desde 4 cruces; «lo más difícil viene ahora/ya pasó» exige que la dificultad media acompañe; tabla contra nivel pide 3 puestos en 17 (mínimo 2) sobre los mismos equipos; el récord no se ata al calendario si no lo cubre entero.
- La probabilidad de un partido sale de `SGADD_RESUMENUI.proyectar` (reemplazo de la regular y bajas incluidos), en Resumen y en Scouting.
- Las conclusiones son reglas fijas y los textos de los «?» (`AYUDA`) salen de un solo lugar, también para el Glosario.

**Dónde**
- Resumen: «Próximos N» en filas (dificultad y, con Plan Oro, probabilidad) y la card «Tu calendario» («Su calendario» y sin «vos» si el equipo no es el del club; «en la zona» solo si todos los comparados son de la zona). El escenario de bajas mueve la probabilidad y el récord, no el nivel ni la dificultad. En eliminación no hay calendario de liga.
- Scouting: card «A quién te enfrentás», después del encabezado. Usa la base del informe (la misma que proyecta el Resumen) y la forma del punto 185. Un rival de otra zona no tiene nivel comparable y se dice.
- **Bajas del rival** en esa card (`lineaBajas`): suspendidos y bajas del buzón (`simuladorBajasDe`, la fuente de la probabilidad), con los minutos por partido. Los 3 de más minutos y «y N más». Quien promedia menos de `BAJAS.MIN_JUGADOR` no se nombra; si alguno jugó menos de la mitad (`U.BAJA_PJ_MINIMO`) se aclara «jugó 2 de 32» y no hay total, igual que si falta un minuto. Si la probabilidad no las cuenta, se dice. En eliminación sin plantel ajeno se usa la regular ya cargada; sin ninguna, «su plantel no está en esta vista». Sin bajas cargadas no se escribe nada y la nota del buzón no sale. Sin gate de plan propio: el «Próximo partido» del Resumen ya muestra las bajas del rival a todos.
- **Tabla contra nivel** dice «Juega mejor/peor de lo que muestra su puesto. Es una señal, no una garantía.»: a igual récord la diferencia va en la dirección correcta, sin certeza.
- Sin Plan Oro no hay probabilidades y la conclusión no las delata: los partidos se nombran por dificultad. Con pase de cortesía no hay nivel, dificultad ni card.

- Los «?» se pueden recorrer: el puntero pasa al globo, se desliza y cierra al salir (`sgadd-forma.js`).
- El PDF del Resumen no se achica por debajo de 8/11 con ningún tablero: sigue en otra hoja sin cortar filas.

Tests: `test-nivel.js`.
