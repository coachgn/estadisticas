# SGADD · Hoja de ruta

Qué está hecho, qué falta y **por qué el orden es ese**. El detalle técnico
de cada pieza vive en `CLAUDE.md`; acá va la vista de producto.

Última revisión: **2026-08-27** · versión de assets `?v=139` · 2246 tests.

---

## La capacidad que ordena todo lo demás: una categoría, un libro

**Cada categoría de un club es un Sheet independiente**, con su propio
`sheetId` y su propio bloque de configuración. Reconquista tiene tres hoy
(Primera, U21, U23) y son tres libros distintos.

Eso no es un detalle de implementación: es lo que permite vender el sistema
**de a una categoría**.

### Qué habilita, concretamente

| | |
|---|---|
| **Riesgo cero para lo que ya anda** | Conectar U17 no puede romper Primera: son libros distintos y bloques distintos. No hay una migración que salga mal |
| **El alta es una hoja y un bloque** | Cero código, cero deploy. Dar de alta DEPORTIVO como cliente nuevo costó exactamente eso: un JSON y su carpeta de escudos |
| **Cada categoría se certifica sola** | El club puede tener Primera auditada y cerrada mientras las formativas recién arrancan. No hay que esperar a que todo esté completo para que algo valga |
| **El sistema dice qué falta** | Si se conecta una hoja y no se declara su torneo, el Diagnóstico la reclama por su nombre. La expansión se vuelve una lista de tareas visible en vez de una conversación |
| **La trazabilidad viaja en git** | Cada certificación es un commit con fecha. Si el club audita su temporada dentro de dos años, el historial está |

### El argumento, en una frase

> **Empezá por una categoría. Si funciona, sumás la siguiente sin tocar
> nada de lo que ya está andando.**

### Lo que lo sostiene técnicamente

- El aislamiento está **fijado con tests**: los tramos, los sellos y las
  zonas de una categoría no alcanzan a las otras (punto 18).
- `cobertura()` cruza el catálogo del club contra lo declarado y reporta
  los dos sentidos: libros sin declarar y categorías que apuntan a una hoja
  que no existe.
- **Cero nombres asumidos**: las categorías y los tramos se llaman como el
  cliente los llame. Hay un test que falla si la UI vuelve a ofrecer una
  lista con "Ida / Vuelta / Apertura".

### El camino de alta de una categoría nueva

1. El club comparte la hoja (**Cualquiera con el enlace · Lector** — un
   libro privado da 401 y la categoría no carga).
2. Se agrega la planilla a `clubes/<club>.json` con su `sheetId`.
3. El Diagnóstico la reclama: *"tiene libro conectado pero nadie declaró su
   torneo"*.
4. Se declara en la pestaña **Torneo** de Configuración —que abre en
   cualquier club, con o sin bloque previo—: tramos, fechas, equipos
   esperados y la `clave` que la ata al libro.
5. Se exporta el bloque y se commitea. Ahí le llega al resto.

Una planilla **sin `sheetId`** entra igual, como inactiva: aparece en el
selector deshabilitada con *"— sin datos"*, así el club ve que la categoría
existe sin poder entrar a una vista vacía.

---

## Estado por bloque

### Cerrado

| Bloque | Qué quedó |
|---|---|
| **Núcleo y adaptador** | 9 hojas por GViz, índice scopeado a un tramo, dos capas de caché |
| **Multi-cliente** | 3 clientes con un solo deploy. Sumar uno = un JSON + escudos |
| **Rendimiento** | Tailwind compilado al repo: primer pintado de **26,4 s a 5,9 s** a 200 kbps |
| **Secciones** | Principal, Clasificación, Equipos, Jugadores, Scouting, Simulador, Configuración, Diagnóstico |
| **Cuatro PDF** | Scouting, informe de equipo, post-partido y ficha del jugador |
| **Nombre del PDF** | Cada exportación nombra su archivo por lo que muestra, en vez del título de la app |
| **Roles y planes** | Admin / Cliente, Básico / Pro, con el cruce de scouting acotado al equipo propio. **Gate de interfaz, no seguridad** — ver abajo |
| **Estados y buzón** | Alertas de inactividad en dos niveles, buscador, estados confirmados |
| **Configuración de competencia** | Zonas de tabla con tonos AA en pantalla y papel, por tramo |
| **`TOTAL REGULAR`** | La unión de los torneos de una fase, con las 22 fórmulas auditadas contra el motor |
| **Preconfiguración y certificación** | Categorías y tramos libres, calendario, semáforo y huella |

### Pendiente · pedidos del cuerpo técnico

| | Pedido | Estado |
|---|---|---|
| **B-4** | Por qué esta marca defensiva y no otra | El motor ya lo sabe; falta que la ficha muestre el discriminante |

Cerrados desde la versión anterior de este archivo: **B-1** (Comparativa y Ciclos), **B-5** (grupo de pares, punto 42),
**B-6** (Fixture y zonas, puntos 67 a 79) y **B-7** (play-by-play de las ligas con ingesta, punto 62).

---

## Deuda técnica que sigue abierta

- **No hay maestra de jugadores con ID estable** en todas las ligas. Donde la clave es el nombre, dos homónimos de
  equipos distintos mezclan sus estadísticas. Condiciona la ley del ex y el antes y después de un fichaje.
- **El Simulador acierta el ganador el 62,8 % de las veces** (62,3 % da decir siempre «local») y erra unos 9 puntos:
  se usa por el margen y las chances. Cada cambio se mide con `medir-simulador.js`.

El backend ya existe: login, permisos, catálogo en KV y predicciones congeladas (puntos 19, 29, 171 y 193).

---

## Lo próximo, en orden (ranking del 2026-12-27)

| # | Cambio | Estado |
|---|---|---|
| 1 | **Baches y ráfagas** (punto 194) | Post-partido, publicado el 2026-12-29. Informe de ciclo, en curso |
| 2 | **RESUMEN del equipo** e informe PDF a elección (puntos 131 y 195) | Publicado el 2026-12-29 |
| 3 | **Etapas por DT**: antes y después de un cambio de entrenador | Pendiente. El dato viene en las ligas con ingesta |
| 4 | **Contexto cargado a mano**: motivo, fecha y link de una baja; ley del ex; antes y después de un fichaje | Pendiente |
| 5 | **Encargos y libreta del scout** | Pendiente. Hoy Fichajes es de administración |
| 6 | **Adaptabilidad jugador-equipo** | Después del 5. Sin porcentaje de compatibilidad hasta validarlo |

**Medido y descartado por ahora:** la tabla de fuerza real (el orden ajustado por rivales al lado de la de posiciones): no paga lo que cuesta (904 partidos: +2,4 puntos de acierto sobre la tabla, IC −0,2 a +5,0); el cansancio en el Simulador (días seguidos: 0,4 ± 1,9 puntos). **Bloqueado:** perfil
de árbitros, la fuente no los publica. **Postergado:** motor automático de noticias, por mantenimiento y permisos.
