/* =====================================================================
   SGADD · RESPONSIVE, TARGETS TACTILES Y MODALES

   Lo que este archivo defiende salio de MEDIR la app real en el navegador
   a 320, 375 y 768px, con puntero grueso emulado y datos reales de
   DEPORTIVO (12 equipos, 224 jugadores). No de leer el CSS.

   EL RESULTADO DE ESA MEDICION, para que se pueda contrastar:

     desborde horizontal      0 en las 9 secciones, en los 3 anchos
     tablas sin caja scroll   0
     targets < 44x44          87 → 1   (el que queda es una COLUMNA de
                                        43,6px de ancho por 44 de alto)

   Y dos defectos funcionales que el ojo no ve hasta que pasan:

     1. el modal de confirmacion no acotaba su alto ni scrolleaba, asi
        que a 320x568 con un diff de 16 cambios media 1053px, arrancaba
        en -242 y los botones quedaban en y=746: FUERA de la pantalla y
        sin forma de llegar. El admin no podia publicar desde el telefono.
     2. el bloque tactil iba en `@media (pointer: coarse)` a secas. Al
        imprimir, Chrome sigue evaluando `pointer` contra el DISPOSITIVO,
        asi que un PDF generado desde un telefono entraba en esa rama y
        salia con otra altura de fila y otra paginacion que el mismo PDF
        desde escritorio. Es la familia del punto 7.4 bis.
   ===================================================================== */

const fs = require('fs');
const path = require('path');

let pasados = 0, fallados = 0;
function ok(cond, nombre, detalle) {
  if (cond) { pasados++; return; }
  fallados++;
  console.log('  ✗ ' + nombre + (detalle ? '  →  ' + detalle : ''));
}
function igual(a, b, nombre) {
  ok(JSON.stringify(a) === JSON.stringify(b), nombre,
     'esperaba ' + JSON.stringify(b) + ' y dio ' + JSON.stringify(a));
}
function bloque(t) { console.log('\n' + t); }

const RAIZ = __dirname;
const HTML = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(RAIZ, 'sgadd.css'), 'utf8');
/* `\r?\n` y no `\n`: el repo alterna entre LF y CRLF —git normaliza al
   hacer checkout— y con el ancla dura un rebase dejaba el bloque sin
   extraer, asi que TODAS las verificaciones de CSS pasaban a fallar de
   golpe sin que hubiera cambiado una sola regla. */
const ESTILO = (HTML.match(/\r?\n<style>\r?\n[\s\S]*?<\/style>/) || [''])[0];
/* LOS COMENTARIOS NO SON REGLAS, Y ESTE TEST PARSEA REGLAS.

   El bloque del pie explica su mecanismo nombrando `@page` en prosa, y
   el matcher de abajo —`@page` … `{` … `}`— arrancaba AHI: se comia el
   comentario entero hasta la primera llave que encontrara, que resulto
   ser la de un `.demo-barra` con un `font-size` adentro. Resultado: el
   test denunciaba una `@page` sin reserva que no existe, y lo hacia
   recien cuando alguien insertaba una regla nueva en el medio — o sea
   lejisimos de la causa.

   Es la misma familia que el ancla `\r?\n` de arriba: no cambia la
   propiedad que se defiende, cambia que se pueda romper por algo que no
   tiene nada que ver con ella. */
const REGLAS = ESTILO.replace(/\/\*[\s\S]*?\*\//g, '');

/* =====================================================================
   1 · NINGUNA MEDIA QUERY DEL PANEL SE CUELA EN EL PAPEL

   La regla del proyecto: toda consulta que dependa del ANCHO o del
   DISPOSITIVO va acotada a `screen`. Si no, se activa al imprimir —las
   de impresion se evaluan contra la HOJA y contra el dispositivo real— y
   el PDF deja de ser el mismo desde un telefono que desde el escritorio.

   Se parsea el bloque `<style>` en vez de buscar una cadena: asi una
   consulta NUEVA sin `screen` rompe esto, aunque nadie se acuerde.
   ===================================================================== */
bloque('1 · Las media queries del panel no entran al papel');

const CONSULTAS = (REGLAS.match(/@media[^{]+/g) || []).map(m =>
  m.replace(/^@media\s*/, '').trim().toLowerCase());

ok(CONSULTAS.length > 10, 'se parsearon las media queries del <style>', CONSULTAS.length);

const DEPENDE_DEL_DISPOSITIVO = /max-width|min-width|pointer|hover|orientation/;
const coladas = CONSULTAS.filter(c =>
  DEPENDE_DEL_DISPOSITIVO.test(c) && !/\bscreen\b/.test(c) && !/\bprint\b/.test(c));
igual(coladas, [],
      'toda consulta de ancho o de puntero va acotada a `screen`');

/* Y la del bloque tactil en particular, que es la que rompia el PDF
   generado desde un telefono. */
ok(/@media screen and \(pointer: coarse\)/.test(ESTILO),
   'el bloque de targets tactiles es `screen and (pointer: coarse)`');
ok(!/@media \(pointer: coarse\)/.test(ESTILO),
   '  y no queda la version sin acotar');

/* No lleva tope de ancho A PROPOSITO: una tablet de 1024px con dedo
   necesita los 44px igual que un telefono de 320. */
const TACTIL = ESTILO.slice(ESTILO.indexOf('@media screen and (pointer: coarse)'));
/* El cierre del bloque se busca con un regex tolerante al fin de linea:
   con `'\n  }\n'` a mano, un checkout que normaliza a CRLF dejaba el
   cuerpo vacio y las doce verificaciones de abajo fallaban juntas sin
   que hubiera cambiado una regla. */
const CIERRE = /\r?\n  \}\r?\n/.exec(TACTIL);
const CUERPO_TACTIL = TACTIL.slice(0, CIERRE ? CIERRE.index + CIERRE[0].length : 0);
ok(!/max-width/.test(CUERPO_TACTIL.split('{')[0]),
   'el bloque tactil no se acota por ancho: la tablet tambien tiene dedos');

/* =====================================================================
   2 · QUE CUBRE EL BLOQUE TACTIL

   La version anterior listaba `button`, `select` y `[role=button]`.
   Medido a 375px con puntero grueso, quedaban afuera:

     cabeceras ordenables   23px de alto   (×6 en Jugadores, ×4 en Equipos)
     filas interactivas     32,5px
     inputs                 30px           (×7 en Configuracion)
     summary                31px
     enlaces del pie        15px
     botones de icono       40px de ANCHO
   ===================================================================== */
bloque('2 · Que cubre');

const CUBRE = [
  ['summary', 'los `summary` plegables'],
  ['input:not\\(\\[type="checkbox"\\]\\)', 'los inputs, menos las casillas'],
  ['th\\[aria-sort\\]', 'las cabeceras ordenables'],
  ['tr\\[role="button"\\] > td', 'las filas interactivas'],
  ['\\.pie-enlace', 'los enlaces del pie'],
  ['button \\{ min-width', 'el ANCHO de los botones de icono'],
];
CUBRE.forEach(([re, eti]) =>
  ok(new RegExp(re).test(CUERPO_TACTIL), 'cubre ' + eti));

/* LAS CASILLAS NO. Un checkbox de 44px es una caja gigante; lo que tiene
   que crecer es su etiqueta, que es lo que el dedo toca. */
ok(/input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)/.test(CUERPO_TACTIL),
   'y deja las casillas afuera a proposito');

/* La cabecera va con `height` y no con `min-height`: en `display:
   table-cell` el minimo no manda, y el alto de una tabla se da asi. */
ok(/th\[aria-sort\] \{ height: 44px/.test(CUERPO_TACTIL),
   'la cabecera usa `height`, que en tablas se comporta como minimo');
/* Y la fila con PADDING: el alto de un `tr` lo decide su contenido. */
ok(/tr\[role="button"\] > td \{ padding-top/.test(CUERPO_TACTIL),
   'y la fila con padding en las celdas, no con alto en el `tr`');

/* Los chips de leyenda NO son botones: no se tocan, y estirarlos rompe
   la linea de la leyenda. */
ok(/\.legend-chip \{ min-height: 0/.test(CUERPO_TACTIL),
   'los chips de leyenda quedan exentos');

/* =====================================================================
   3 · EL MODAL SE ACOTA Y SCROLLEA

   `.login-fondo` centra con flex. Sin alto declarado, un contenido mas
   alto que la pantalla desborda para los DOS lados y no scrollea
   ninguno: los botones quedan inalcanzables.
   ===================================================================== */
bloque('3 · Los modales');

const CAJA = ESTILO.slice(ESTILO.indexOf('.login-caja {'), ESTILO.indexOf('.login-caja {') + 400);
ok(/max-height:\s*calc\(100vh/.test(CAJA), '`.login-caja` acota su alto al viewport');
ok(/overflow-y:\s*auto/.test(CAJA), '  y scrollea por dentro');
ok(/overscroll-behavior:\s*contain/.test(CAJA),
   '  sin arrastrar la pagina de atras al llegar al borde');

/* LA BARRA DE ACCIONES NO SE VA CON EL SCROLL. Alcanzarlos scrolleando
   ya no alcanza: un modal que se abre sin mostrar sus botones genera
   justo la duda que un modal no tiene que generar. */
ok(/\.modal-acciones \{[\s\S]{0,200}position: sticky/.test(ESTILO),
   'la fila de acciones queda pegada abajo');
ok(/\.modal-acciones \{[\s\S]{0,240}background:/.test(ESTILO),
   '  con fondo opaco, o el contenido pasa por detras');

/* Y su contenedor pierde el padding de abajo: `bottom: 0` se ancla a la
   caja de PADDING, asi que con el `p-5` intacto quedan 20px por debajo
   de los botones y se ve el contenido pasando por ahi. */
ok(/:has\(> \.modal-acciones\)[\s\S]{0,80}padding-bottom: 0/.test(ESTILO),
   'y el contenedor con barra pegajosa no lleva padding abajo');

/* Los TRES modales la usan. Uno solo que se olvide vuelve a dejar sus
   botones fuera de pantalla, y es el mismo bug con otro nombre. */
[['sgadd-confirmar.js', 'el de confirmacion'],
 ['sgadd-ficha.js', 'el de la ficha'],
 ['sgadd-informe.js', 'el del informe']].forEach(([f, eti]) => {
  const src = fs.readFileSync(path.join(RAIZ, 'js', f), 'utf8');
  ok(src.indexOf('modal-acciones') > -1, eti + ' usa la barra pegajosa');
});

/* El de la ficha tiene que acotarse como ya hacia el del informe. */
const FICHA = fs.readFileSync(path.join(RAIZ, 'js', 'sgadd-ficha.js'), 'utf8');
ok(/max-h-\[90vh\][\s\S]{0,24}overflow-y-auto/.test(FICHA),
   'el modal de la ficha acota su alto y scrollea');
/* Y la clase tiene que EXISTIR en el CSS compilado: el scan de Tailwind
   es estatico, asi que una clase que nadie mas usa se puede caer. */
ok(/\.max-h-\\\[90vh\\\]\{max-height:90vh\}/.test(CSS),
   '  y `max-h-[90vh]` esta en el CSS compilado, no solo en el markup');
ok(/\.overflow-y-auto\{/.test(CSS), '  igual que `overflow-y-auto`');

/* =====================================================================
   4 · LOS MODALES NO SE IMPRIMEN

   La lista de ocultado nombraba `#modalInforme` y dejaba afuera al de la
   ficha, al de confirmacion y al de login: un Ctrl+P con uno abierto
   imprimia su tarjeta encima de la pagina. Sus botones y campos ya caian
   por `button, select, input`, asi que salia una caja con el titulo y
   las etiquetas sueltas — peor que la caja entera.
   ===================================================================== */
bloque('4 · Impresion');

/* El selector abarca VARIAS LINEAS: se toma la regla entera, desde
   `aside, nav` hasta su llave. Con un match de una sola linea el test
   leia la mitad de la regla y no veia `.no-imprimir`. */
const OCULTA = (ESTILO.match(/aside, nav, header\.sticky[\s\S]*?\}/) || [''])[0];
ok(/\[role="dialog"\]/.test(OCULTA),
   'los modales se ocultan por ROL, no por una lista de ids', OCULTA.slice(0, 90));
ok(/\.login-fondo/.test(OCULTA), '  y el fondo del modal tambien');
ok(/\.no-imprimir/.test(OCULTA) && /display:\s*none\s*!important/.test(OCULTA),
   '  junto con `.no-imprimir`, y con !important');

/* Todos los modales declaran el rol, o la regla de arriba no los alcanza. */
['sgadd-confirmar.js', 'sgadd-ficha.js', 'sgadd-informe.js', 'sgadd-buzon.js', 'sgadd-login.js']
  .forEach(f => {
    const src = fs.readFileSync(path.join(RAIZ, 'js', f), 'utf8');
    ok(src.indexOf('role="dialog"') > -1, f + ' declara role="dialog"');
  });

/* La vara de medicion no va al papel: el PDF de la ficha reusa los
   bloques del tab y es la hoja de la charla con UN jugador. */
const JUG = fs.readFileSync(path.join(RAIZ, 'js', 'sgadd-jugadores.js'), 'utf8');
const BLOQUE_VARA = JUG.slice(JUG.indexOf('function jugadoresBloqueVara'),
                              JUG.indexOf('function jugadoresBloqueCondicion'));
ok(/<details class="no-imprimir/.test(BLOQUE_VARA),
   'la vara de medicion sigue sin imprimirse');

/* Y el papel sigue apagando el `color-scheme` oscuro, que es lo que
   pintaba los margenes de negro (punto 7.1). */
ok(/color-scheme:\s*light\s*!important/.test(ESTILO),
   'el modo papel sigue forzando `color-scheme: light`');

/* =====================================================================
   4 bis · EL PIE INSTITUCIONAL, EN TODAS LAS HOJAS

   `pieInforme()` iba EN EL FLUJO: salía una vez, al final, o sea en la
   última hoja. Con un informe de nueve páginas eso deja ocho sin firmar,
   y una hoja suelta de un PDF compartido no dice de dónde salió.

   MEDIDO SOBRE LOS PDF REALES, generando el MISMO documento con y sin
   el pie y contando los dibujos de imagen:

     ficha    9 hojas · 17 imágenes sin pie → 26 con pie · +9
     ranking  8 hojas · una imagen por hoja en las ocho

   O sea: el logo del pie se dibuja EXACTAMENTE una vez por hoja.
   ===================================================================== */
bloque('4 bis · El pie institucional');

const UI = fs.readFileSync(path.join(__dirname, 'js/sgadd-ui.js'), 'utf8');

ok(/function inyectarPieMotorStats/.test(UI), 'existe el helper de inyección');
ok(/function quitarPieMotorStats/.test(UI), 'y el que lo saca');

/* VA COLGADO DEL BODY. `position: fixed` se ancla al primer ancestro con
   `transform`, `filter` o `contain`: adentro de una card con
   `backdrop-filter` dejaría de repetirse sin ningún síntoma. */
/* Se mira el CUERPO del helper y se exige que el unico destino sea el
   body: un `(otro || document.body).appendChild(n)` pasaria un regex
   laxo y colgaria el pie de otro nodo — que es justo lo que rompe la
   repeticion por hoja. */
const CUERPO_PIE = UI.slice(UI.indexOf('function inyectarPieMotorStats'),
                            UI.indexOf('function quitarPieMotorStats'));
const DESTINOS = (CUERPO_PIE.match(/[\w.()\[\]'"|? ]+\.appendChild\(n\)/g) || [])
  .map(t => t.trim());
igual([...new Set(DESTINOS)], ['document.body.appendChild(n)'],
      'el pie cuelga SOLO del body, no de un contenedor de salida');

/* Idempotente: se llama desde cinco exportaciones y llamarla dos veces
   no puede apilar dos pies. */
ok(/getElementById\(ID_PIE\)/.test(UI),
   'reusa el nodo si ya existe: no apila dos pies');

/* LA FECHA SE CALCULA AL IMPRIMIR y no al armar el documento: entre que
   se abre el modal y se toca Generar puede pasar la medianoche. */
ok(/n\.innerHTML = '<div class="pie-motorstats-barra">'/.test(UI)
   && /pieInforme\(fecha\)/.test(UI),
   'el contenido se rearma en cada inyección, con la fecha de ese momento');

/* --- EL CSS --- */
ok(/\.pie-motorstats \{ display: none; \}/.test(ESTILO),
   'en PANTALLA no se ve: la firma no aporta navegando y taparía la última fila');
const BLOQUE_PIE = (ESTILO.match(/\.pie-motorstats \{[\s\S]{0,400}?\}/g) || []).join('\n');
ok(/display: flex !important/.test(BLOQUE_PIE), 'y al imprimir sí, con !important');
ok(/position: fixed/.test(BLOQUE_PIE), 'fijo, que es lo que lo repite hoja por hoja');
ok(/bottom: 0/.test(BLOQUE_PIE), 'abajo');
ok(/z-index: 9999/.test(BLOQUE_PIE), 'y por encima del contenido');

/* Y el del FLUJO se esconde al imprimir: sale al final del documento, o
   sea en la última hoja, y ahí coincidiría con el fijo. */
ok(/\.informe-pie \{ display: none !important; \}/.test(ESTILO),
   'el pie del flujo se esconde: si no, la última hoja saldría con dos');

/* LAS DOS MITADES. El pie ocupa la franja de abajo Y cada `@page` se la
   reserva. Con una sola, el texto de la última línea queda debajo de la
   barra — y no se ve auditando en pantalla, solo en el PDF.

   Medido: el pie mide 9,2mm en los tres anchos de hoja (A4 vertical, A4
   apaisada y A3 apaisada) contra los 15mm reservados. */
const PAGES = REGLAS.match(/@page[^{]*\{[^}]*\}/g) || [];
ok(PAGES.length >= 4, 'se parsearon las reglas @page', PAGES.length);
const sinReserva = PAGES.filter(r => /size:/.test(r) && !/margin-bottom: 15mm/.test(r));
igual(sinReserva, [],
      'TODA @page que declara tamaño reserva los 15mm del pie');

/* --- LAS CINCO EXPORTACIONES, CON DOS MECANISMOS --- */

/* Las TRES que tienen contenedor propio firman con un <tfoot> REAL, que
   es la misma maquinaria que repite los <thead> de las tablas — y el PDF
   del club prueba que su Chrome la respeta: sus ocho hojas traen la fila
   de encabezados. El `position: fixed` no le funcionaba: de todo el pie
   le salia unicamente el <sup>. */
[['sgadd-ficha.js', 'la ficha del jugador', 'fichaSalida'],
 ['sgadd-informe.js', 'el informe de equipo', 'informeSalida'],
 ['sgadd-rankingpdf.js', 'el ranking del plantel', 'rankingSalida'],
 ['sgadd-scouting.js', 'el informe pre-partido', 'scoutInforme']].forEach(
  ([f, eti, cid]) => {
    const src = fs.readFileSync(path.join(__dirname, 'js', f), 'utf8');
    ok(new RegExp("inyectarPieDeHoja\\('" + cid + "'[,)]").test(src),
       eti + ' firma con el <tfoot> de su contenedor');
    ok(src.indexOf("quitarPieDeHoja('" + cid + "')") > -1,
       '  y lo saca al terminar');
    /* Y NO el fijo: los dos juntos darian dos firmas en la misma hoja. */
    ok(!/inyectarPieMotorStats\(/.test(src),
       '  y no inyecta ademas el fijo');
  });

/* El post-partido era el ÚLTIMO con el pie fijo. Desde el 2026-10-09 va
   también a la tabla firmada (#detallePartido): ninguna exportación usa
   ya el `position: fixed` que en el Chrome del club solo dibujaba «AR». */
['sgadd-equipos.js', 'sgadd-ficha.js', 'sgadd-informe.js', 'sgadd-rankingpdf.js', 'sgadd-scouting.js', 'sgadd-fichajes.js'].forEach((f) => {
  const src = fs.readFileSync(path.join(__dirname, 'js', f), 'utf8');
  ok(!/inyectarPieMotorStats\(\)/.test(src), f + ' no usa el pie fijo');
});

/* EL ELEMENTO IMPORTA, NO LA PROPIEDAD. `display: table-footer-group`
   sobre un <div> NO se repite —medido: sale solo en la ultima hoja—; un
   <tfoot> de verdad si, en las 6 hojas de una prueba de 220 filas. */
const CUERPO_HOJA = (UI.match(/function inyectarPieDeHoja[\s\S]*?\n  \}/) || [''])[0];
ok(/createElement\('table'\)/.test(CUERPO_HOJA),
   'el envoltorio es una <table> de verdad');
ok(/createElement\('tfoot'\)/.test(CUERPO_HOJA),
   '  con un <tfoot> de verdad, que es lo que Chromium repite');
ok(/createElement\('tbody'\)/.test(CUERPO_HOJA),
   '  y el contenido dentro de un <tbody>');
ok(/pieInforme\(fecha\)/.test(CUERPO_HOJA),
   'la fecha se calcula al imprimir, no al armar el documento');
ok(/hijoPorClase\(c, CLASE_TABLA\)/.test(CUERPO_HOJA),
   'es idempotente: no envuelve dos veces');

/* PUNTO 97 · EL ENCABEZADO Y LA MARCA DE AGUA, con la misma maquinaria. */
ok(CUERPO_HOJA.indexOf("createElement('thead')") !== -1,
   'el encabezado de cada hoja es un <thead> de verdad (lo que el ranking ya repite)');
ok(CUERPO_HOJA.indexOf('encabezadoInforme(contextoEncabezado(') !== -1 && !/marca-agua/.test(CUERPO_HOJA),
   '  con el logo, y la celda del cuerpo va LIMPIA: sin marca de agua (2026-10-19)');
const UI_ENC = require('./js/sgadd-ui.js');
ok(/<img[^>]*cabecera-logo/.test(UI_ENC.encabezadoInforme()) && UI_ENC.encabezadoInforme().replace(/<[^>]+>/g, '').trim() === '',
   '  el encabezado es SOLO el logo: sin «MotorStats · Análisis de datos deportivos»');
ok(ESTILO.indexOf('.hoja-firmada > thead { display: table-header-group') !== -1,
   'el thead se repite arriba de cada hoja');
ok(!/marca-agua/.test(ESTILO) && !/fill-opacity='0[.]04/.test(ESTILO),
   'no queda ninguna regla de marca de agua en la hoja de estilos');
/* El post-partido también va en la hoja firmada (2026-10-09), y su papel
   no trata a esa tabla como una del informe. */
const EQ_SRC = fs.readFileSync('./js/sgadd-equipos.js', 'utf8');
ok(EQ_SRC.indexOf("inyectarPieDeHoja('detallePartido')") !== -1 && EQ_SRC.indexOf("quitarPieDeHoja('detallePartido')") !== -1
   && EQ_SRC.indexOf('inyectarPieMotorStats()') === -1,
   'el post-partido firma cada hoja con la tabla (encabezado y pie), no con el pie fijo');
ok(/#detallePartido table[.]hoja-firmada \{[^}]*table-layout: auto !important[^}]*break-inside: auto !important/.test(ESTILO)
   && /#detallePartido [.]hoja-cuerpo-celda > \* \{[^}]*break-inside: avoid/.test(ESTILO),
   '  y la tabla firmada se puede partir; cada bloque del informe, no');
ok(!/#detallePartido td[.]hoja-cuerpo-celda[.]marca-agua/.test(ESTILO),
   '  y el post-partido tampoco la recupera');

/* La celda del cuerpo va SIN padding: el maquetado de las tres
   exportaciones esta medido y presupuestado (puntos 7.6 y 50). */
ok(/[.]hoja-firmada > tbody > tr > td[.]hoja-cuerpo-celda \{[^}]*padding: 0/.test(ESTILO),
   'la celda del cuerpo no mueve el maquetado');
ok(/[.]hoja-firmada \{[^}]*width: 100%/.test(ESTILO),
   'la tabla ocupa el ancho: si no, encoge al contenido');

/* EL PIE SE EXCEPTÚA DE LOS TRES OCULTADOS. Esas reglas esconden todo lo
   que no es el contenedor de salida, y el pie es hermano del contenedor,
   así que sin la excepción desaparece del PDF. */
['modo-impresion', 'modo-ficha-print', 'modo-ranking-print'].forEach(m => {
  const re = new RegExp('body\\.' + m + ' > \\*:not\\([^)]+\\):not\\(\\.pie-motorstats\\)');
  ok(re.test(ESTILO), m + ' exceptúa al pie de su ocultado');
});

/* --- LA VISTA PREVIA, para no tener que generar un PDF para saberlo ---

   El pie SOLO se ve al imprimir, asi que «¿quedo aplicado?» no se podia
   contestar sin generar un PDF y auditarlo. Eso convirtio una entrega en
   tres idas y vueltas con el club: reportaba que no salia, y la
   diferencia era la version cacheada. */
ok(/function pieVistaPrevia/.test(UI), 'existe la vista previa del pie');
/* Usa el MISMO `pieInforme()` que se imprime: una maqueta aparte mentiria
   en cuanto una de las dos cambie (punto 8). */
ok(/pieInforme\(\)/.test(UI.slice(UI.indexOf('function pieVistaPrevia'),
                                   UI.indexOf('function pieVistaPrevia') + 900)),
   '  y arma el contenido con el mismo helper que imprime');
/* Y trae la VERSION de assets, que es el diagnostico de la trampa del
   cache (punto 2): si dice una vieja, lo que se imprime es codigo viejo. */
ok(/asset-version/.test(UI.slice(UI.indexOf('function pieVistaPrevia'),
                                 UI.indexOf('function pieVistaPrevia') + 900)),
   '  y muestra la version de assets al lado');
const RANK = fs.readFileSync(path.join(__dirname, 'js/sgadd-rankingpdf.js'), 'utf8');
ok(/pieVistaPrevia\(\)/.test(RANK), 'y el modal del ranking la pinta');
/* En papel la previa no va: seria el pie dos veces. */
ok(/@media print \{ \.pie-previa \{ display: none !important; \} \}/.test(ESTILO),
   'la previa no se imprime: seria el pie dos veces');

/* --- EL MANUAL, que es un HTML SUELTO --- */
const GEN = fs.readFileSync(path.join(__dirname, 'generar-manual-etiquetas.js'), 'utf8');
ok(/function pieMotorStats/.test(GEN),
   'el manual emite su propio pie: no carga un solo `.js` del panel');
ok(/data:image\/png;base64/.test(GEN),
   '  con el logo embebido, porque el archivo se comparte solo');
ok(/margin: 16mm 14mm 15mm/.test(GEN),
   '  y su @page reserva los mismos 15mm');

const MANUAL = path.join(__dirname, 'MANUAL_ETIQUETADO_SGADD.html');
if (fs.existsSync(MANUAL)) {
  const m = fs.readFileSync(MANUAL, 'utf8');
  ok(/class="pie-motorstats"/.test(m), 'y el manual generado lo trae');
  ok(/position: fixed; bottom: 0/.test(m), '  fijo, o sea en todas las hojas');
  ok(/Generado el \d{2}\/\d{2}\/\d{4}/.test(m), '  con la fecha del día');
} else {
  ok(false, 'el manual está generado (correr `node generar-manual-etiquetas.js`)');
}

/* =====================================================================
   4 ter · Y EL PIE TIENE QUE LEERSE, no solo estar

   Los checks de arriba pasaban en verde mientras el club reportaba tres
   veces que el pie no salia — y tenian razon a medias: el pie SI estaba
   en las ocho hojas del PDF, medido, pero a 7,5pt.

   MEDIDO a la resolucion de la vista previa de impresion, que dibuja un
   A4 de 794px CSS sobre unos 463px de pantalla (~56dpi):

     7,5pt  ->  5,8px de alto  ->  no se resuelve una letra: es una mancha
     9pt    ->  7,0px de alto  ->  se lee la linea entera

   `position: fixed` y `z-index` no eran la propiedad que hacia falta
   defender: era el CUERPO. Un test que solo mira el mecanismo deja pasar
   una firma invisible, que es exactamente lo que paso.
   ===================================================================== */
bloque('4 ter · El pie se lee');

/* El CUERPO y el FILETE viven ahora en `.pie-motorstats-barra`: el
   elemento fijo cubre la hoja entera y no lleva ni fondo ni borde, asi
   que medir sobre el exterior seria medir la caja equivocada. */
const PIE_PRINT = (ESTILO.match(/[.]pie-motorstats-barra [{][^}]*[}]/g) || []).join('|');
const PIE_CAJA = (ESTILO.match(/[.]pie-motorstats [{][^}]*[}]/g) || []).join('|');

/* EL ANCLA. Antes era una barra de 9,5mm con `bottom: 0` y eso resulto un
   filo de navaja: en los dos PDF que mando el club el logo no se dibuja en
   ninguna hoja y de la firma solo sobrevive el «AR» del <sup>, que es el
   unico glifo que se pinta por encima de la linea de base. Ahora el
   elemento fijo cubre la HOJA ENTERA y la firma se apoya abajo por layout,
   asi que la posicion deja de depender de como se resuelva un borde. */
ok(/top: 0/.test(PIE_CAJA) && /bottom: 0/.test(PIE_CAJA),
   'el elemento fijo cubre la hoja entera, de arriba a abajo');
ok(/align-items: flex-end/.test(PIE_CAJA),
   '  y la firma se apoya abajo por layout, no por resolver el borde');
/* Cubre la hoja entera: un fondo ahi taparia el contenido. */
ok(/background: none/.test(PIE_CAJA),
   '  sin fondo: el blanco y el filete van en la barra interior');
ok(/font-size: 9pt/.test(PIE_PRINT), 'la linea del pie va a 9pt');
ok(!/font-size: 7[.]5pt/.test(PIE_PRINT),
   '  y NO a 7,5pt, que es el cuerpo que no se leia');
ok(/[.]pie-motorstats [.]pie-marca [{][^}]*font-size: 10pt/.test(ESTILO),
   'la marca va un punto mas grande que el resto de la linea');

/* El filete de arriba en #cbd5e1 da 1,48 de contraste sobre blanco: en
   papel es una linea que no existe. #94a3b8 (2,56) es el mismo gris con
   el que el papel ya dibuja el borde de las tarjetas. */
ok(/border-top: [.]4mm solid #94a3b8/.test(PIE_PRINT), 'el filete se ve en papel');
ok(!/border-top: 1px solid #cbd5e1/.test(PIE_PRINT),
   '  y ya no es el gris invisible');

/* LA FRANJA DECLARADA TIENE QUE ENTRAR EN LOS 15mm RESERVADOS, y se
   calcula de las propias declaraciones: si alguien agranda el cuerpo sin
   mirar el `@page`, el pie pisa la ultima linea de cada hoja — y eso no
   se ve auditando en pantalla, solo en el PDF. */
const unoDe = (fuente, re) => { const m = fuente.match(re); return m ? parseFloat(m[1]) : null; };
const pad = PIE_PRINT.match(/padding: ([0-9.]+)mm 10mm ([0-9.]+)mm/);
const cuerpoPt = unoDe(PIE_PRINT, /font-size: ([0-9.]+)pt/);
const marcaPt = unoDe(ESTILO, /[.]pie-motorstats [.]pie-marca [{][^}]*font-size: ([0-9.]+)pt/);
const interlinea = unoDe(PIE_PRINT, /line-height: ([0-9.]+)/);
const borde = unoDe(PIE_PRINT, /border-top: ([0-9.]+)mm/);
ok(!!pad && cuerpoPt && marcaPt && interlinea && borde,
   'se pudieron leer las seis medidas del pie');
const altoPie = parseFloat(pad[1]) + parseFloat(pad[2]) + borde
              + (Math.max(cuerpoPt, marcaPt) * interlinea) / 72 * 25.4;
ok(altoPie < 15, 'la franja del pie entra en los 15mm reservados',
   altoPie.toFixed(2) + 'mm');
ok(altoPie > 6, '  y no queda tan fina que la firma se pegue al borde',
   altoPie.toFixed(2) + 'mm');

/* LA VISTA PREVIA DEL MODAL NO PUEDE MENTIR SOBRE EL TAMANO: es lo que
   el admin mira para decidir si generar. Si se imprime a 9pt (12px) y la
   previa se dibuja a 10px, la previa promete otra cosa. */
ok(/[.]pie-previa-caja [{][^}]*font-size: 12px/.test(ESTILO),
   'la previa se dibuja al mismo cuerpo que se imprime');

/* Y EL MANUAL FIRMA IGUAL: son dos documentos del mismo producto y
   terminan uno al lado del otro en la carpeta de la categoria. */
const GEN_PIE = fs.readFileSync(path.join(__dirname, 'generar-manual-etiquetas.js'), 'utf8');
ok(/font-size: 9pt; line-height: 1[.]25/.test(GEN_PIE),
   'el manual firma con el mismo cuerpo que los cinco PDF');
ok(/border-top: [.]4mm solid #94a3b8/.test(GEN_PIE), '  y con el mismo filete');
/* =====================================================================
   4 quater · EL AVISO DE VERSION ATRASADA

   `index.html` NO lleva `?v=` —es el archivo que trae el CSS y el mapa de
   versiones— asi que cuando queda cacheado, en el navegador o en el CDN de
   Pages (max-age=600), la app entera se queda en la entrega anterior SIN
   NINGUN SINTOMA.

   El pie institucional costo TRES vueltas por esto: el club imprimia con
   codigo viejo y el PDF salia distinto del que se habia medido, sin nada
   que lo dijera. El diagnostico existia —la version en el pie del menu—
   pero estaba lejos del lugar donde se decide imprimir.
   ===================================================================== */
bloque('4 quater · El aviso de version');

ok(/function versionCargada/.test(UI), 'existe el lector de la version cargada');
ok(/function comprobarVersionPublicada/.test(UI), 'y el que la contrasta con el server');

const CUERPO_VER = (UI.match(/function comprobarVersionPublicada[\s\S]*?\n  \}/) || [''])[0];
ok(CUERPO_VER.length > 100, 'se pudo recortar el cuerpo de la comprobacion');

/* EL CACHE-BUSTER VA EN LOS DOS LADOS: el CDN responde por URL y el
   navegador por su propia politica. Con uno solo se vuelve a leer la copia
   vieja, que es justo lo que se esta tratando de detectar. */
ok(/index\.html\?cb=/.test(CUERPO_VER), 'la URL lleva cache-buster');
ok(/cache: 'no-store'/.test(CUERPO_VER), '  y el fetch pide no-store');

/* FALLA EN SILENCIO. Un aviso de version que aparece porque fallo una
   peticion es peor que no tener aviso. */
ok(/\.catch\(/.test(CUERPO_VER), 'sin red no se opina sobre la version');
ok(/typeof fetch === 'undefined'/.test(CUERPO_VER),
   '  y sin fetch (Node, file://) se retira antes de intentar');

/* Solo avisa si esta ATRAS. Estar adelantado —un dev con su propia copia—
   no es un problema del que imprime. */
const CUERPO_AV = (UI.match(/function avisarVersion[\s\S]*?\n  \}/) || [''])[0];
ok(/!dato\.atrasada/.test(CUERPO_AV), 'solo avisa cuando el navegador quedo atras');
ok(/pieVersionRotulo/.test(CUERPO_AV), 'y reescribe el rotulo de la vista previa');
ok(/id=\"pieVersionRotulo\"/.test(UI), 'que la previa emite con su id');

/* SE COMPRUEBA AL ABRIR EL MODAL, no en el arranque: es el momento en que
   la version importa —de ahi sale el PDF— y es un gesto del usuario, asi
   que la peticion de mas no esta en el camino critico del primer pintado. */
const RANKPDF = fs.readFileSync(path.join(__dirname, 'js/sgadd-rankingpdf.js'), 'utf8');
const ABRIR = (RANKPDF.match(/function abrir\([\s\S]*?\n  \}/) || [''])[0];
ok(/comprobarVersionPublicada\(\)/.test(ABRIR),
   'el modal de exportacion comprueba la version al abrirse');
ok(!/comprobarVersionPublicada/.test(RANKPDF.replace(ABRIR, '')),
   '  y en ningun otro lado del modulo');

/* El aviso va en ambar —el tono `aviso` del punto 15— y con el simbolo
   delante: ningun estado se comunica solo con color (punto 14). */
ok(/\.pie-previa-rotulo\.pie-previa-atrasada \{[^}]*color: #fbbf24/.test(ESTILO),
   'el aviso se pinta con el ambar del semaforo');
ok(/\\u26a0/.test(UI) || /\u26a0/.test(UI),
   '  y lleva un simbolo, no solo color');

/* =====================================================================
   4 quinquies · EL DIAGNOSTICO DEL PIE, en el navegador de quien imprime

   El pie se repite hoja por hoja porque es `position: fixed` colgado del
   `body`. Se rompe de tres maneras y NINGUNA deja un error en consola:

     1. el nodo no llega a inyectarse;
     2. la REGLA de @media print no esta en el CSS cargado —`index.html`
        no lleva `?v=`, asi que su <style> es justo lo que se queda viejo;
     3. un ancestro declara transform / filter / perspective / contain /
        will-change / backdrop-filter, y el fixed se ancla A ESE ELEMENTO
        en vez de a la hoja: el pie deja de repetirse.

   Existe porque el defecto se reporto CUATRO veces sin poder reproducirse
   de este lado, con la auditoria dando limpia las cuatro. Cuando no se
   puede medir el caso, hay que darle al otro lado la forma de medirlo.
   ===================================================================== */
bloque('4 quinquies · El diagnostico del pie');

['diagnosticarPie', 'reglaPieImpresion', 'excepcionesDelPie',
 'ancestrosQueRompenElPie'].forEach(f => {
  ok(new RegExp('function ' + f).test(UI), 'existe ' + f + '()');
  ok(new RegExp('\\b' + f + '\\b[,\\s]').test(UI.slice(UI.lastIndexOf('return {'))),
     '  y esta exportado');
});

/* Las SEIS propiedades que crean un bloque contenedor para `fixed`. Si se
   saca una, el diagnostico deja de ver justo el caso que denuncia. */
const CUERPO_ANC = (UI.match(/function ancestrosQueRompenElPie[\s\S]*?\n  \}/) || [''])[0];
['transform', 'filter', 'perspective', 'contain', 'willChange',
 'backdropFilter'].forEach(k => {
  ok(CUERPO_ANC.indexOf(k) > -1, 'se mira ' + k);
});

/* Solo `body` y `html` pueden ser ancestros: el pie cuelga del body. */
ok(/document\.body, document\.documentElement/.test(CUERPO_ANC),
   'se recorre body y html, que son los unicos ancestros posibles');

/* EL CSSOM DE CHROME SERIALIZA `> *:not(...)` SIN EL UNIVERSAL, o sea
   `> :not(...)`. Exigir el `*` daba un falso positivo que denunciaba las
   tres reglas estando bien — medido en el navegador antes de corregirlo. */
const CUERPO_EXC = (UI.match(/function excepcionesDelPie[\s\S]*?\n  \}/) || [''])[0];
ok(CUERPO_EXC.indexOf("' > \\\\*") === -1,
   'la deteccion NO exige el selector universal, que Chrome no serializa');
ok(/modo-impresion/.test(CUERPO_EXC) && /modo-ficha-print/.test(CUERPO_EXC)
   && /modo-ranking-print/.test(CUERPO_EXC),
   'se comprueban los tres modos de papel');

/* Una hoja de otro origen —la de las tipografias— lanza al leer cssRules.
   Sin el catch, el diagnostico se cae antes de mirar la nuestra. */
const CUERPO_REG = (UI.match(/function reglaPieImpresion[\s\S]*?\n  \}/) || [''])[0];
ok(/catch \(e\) \{ continue; \}/.test(CUERPO_REG),
   'una hoja de otro origen se saltea en vez de tumbar el diagnostico');
ok(/print/i.test(CUERPO_REG) && /conditionText/.test(CUERPO_REG),
   'la regla se busca DENTRO de un @media print');

/* En el modal, y SOLO cuando algo falla: un cartel que aparece siempre se
   deja de leer (punto 14). */
const RANKPDF2 = fs.readFileSync(path.join(__dirname, 'js/sgadd-rankingpdf.js'), 'utf8');
const ABRIR2 = (RANKPDF2.match(/function abrir\([\s\S]*?\n  \}/) || [''])[0];
ok(/diagnosticarPie\(\)/.test(ABRIR2), 'el modal diagnostica al abrirse');
ok(/if \(!d\.ok/.test(ABRIR2), '  y solo escribe cuando algo falla');

/* =====================================================================
   5 · LO QUE NO SE TOCO

   El escritorio no cambia: todo lo de arriba vive dentro del bloque
   tactil. Si alguna de estas reglas se escapa de ahi, el DT con mouse
   pierde la densidad de sus tablas.
   ===================================================================== */
bloque('5 · El escritorio no se movio');

const FUERA = ESTILO.replace(CUERPO_TACTIL, '');
ok(!/th\[aria-sort\] \{ height: 44px/.test(FUERA),
   'los 44px de la cabecera viven SOLO en el bloque tactil');
ok(!/tr\[role="button"\] > td \{ padding-top: \.75rem/.test(FUERA),
   'y el padding de la fila tambien');

/* La columna fija de celular sigue acotada a `screen`: es la regla que
   pintaba la primera columna de negro en el papel (punto 7.4 bis). */
ok(/@media screen and \(max-width: 767px\)[\s\S]{0,400}position: sticky; left: 0/.test(ESTILO),
   'la columna fija de celular sigue en `screen`');

/* =====================================================================
   EL CSS COMPILADO TIENE QUE CUBRIR LO QUE EL FUENTE USA (punto 74)

   El scan de Tailwind es ESTÁTICO y el CSS se genera A MANO
   (`node generar-css.js`), así que una clase nueva que nadie regeneró no
   existe: la utilidad simplemente no se aplica y no hay ningún síntoma.
   Pasó con el punto 73, que se commiteó y se publicó con `sm:px-5` y
   `sm:pb-5` sin compilar — medido en el navegador, los cuerpos de los tres
   formularios del Panel Master quedaban en 16px donde el markup pedía 20.

   Se verifican SOLO las clases con VARIANTE (`sm:`, `hover:`, …), y no
   todas: los dos puntos son sintaxis exclusiva de Tailwind — una clase
   propia no los puede llevar sin escaparlos — así que ahí no hay falso
   positivo posible. Una utilidad base nueva no la caza esto; la caza
   regenerar, que necesita red y por eso no vive en la suite.
   ===================================================================== */
bloque('CSS compilado · las variantes que el fuente usa');
{
  const VARIANTES = ['sm', 'md', 'lg', 'xl', '2xl', 'hover', 'focus', 'focus-visible',
    'active', 'disabled', 'last', 'first', 'placeholder', 'group-hover', 'print'];
  const fuentes = [HTML].concat(fs.readdirSync(path.join(RAIZ, 'js'))
    .filter(f => /\.js$/.test(f))
    .map(f => fs.readFileSync(path.join(RAIZ, 'js', f), 'utf8')));

  /* De cada `class="..."` del fuente, las clases con variante. El markup se
     arma con template literals, así que se acepta la interpolación adentro
     del atributo y se descarta cualquier token que la contenga: una clase
     compuesta en runtime el scan tampoco la ve (punto 5 bis). */
  const pedidas = new Set();
  fuentes.forEach((src) => {
    const attrs = src.match(/class="[^"]*"/g) || [];
    attrs.forEach((a) => {
      a.slice(7, -1).split(/\s+/).forEach((tok) => {
        /* El markup sale de template literals: un ternario deja la comilla
           del literal pegada al token (`'hover:bg-surface2'`). Se recorta
           en vez de descartar el token, para seguir verificandolo. */
        const c = tok.replace(/^['"]+|['"]+$/g, '');
        if (!c || /[${}`]/.test(c)) return;
        const v = c.split(':');
        if (v.length < 2) return;
        if (!VARIANTES.includes(v[0])) return;
        pedidas.add(c);
      });
    });
  });

  /* El selector compilado escapa los dos puntos y los corchetes. */
  const enElCss = (c) => CSS.indexOf('.' + c.replace(/[:\[\]\/.]/g, m => '\\' + m)) >= 0;
  const faltan = Array.from(pedidas).filter(c => !enElCss(c)).sort();

  ok(pedidas.size > 40, 'el fuente usa variantes de Tailwind', 'encontré ' + pedidas.size);
  ok(faltan.length === 0, 'y sgadd.css las tiene TODAS compiladas',
    faltan.length ? faltan.join(' ') + '  →  corré `node generar-css.js`' : '');
}

/* EL MENÚ MINIMIZADO HACIA LA IZQUIERDA (punto 88). Solo escritorio: en
   celular el menú ya es un cajón, y apagarle el texto ahí lo dejaría
   ilegible. */
bloque('El menú minimizado hacia la izquierda');
{
  /* Cierre tolerante a CRLF, por lo mismo que el bloque tactil. */
  const bloqueCss = ESTILO.slice(ESTILO.indexOf('#botonMenu { display: none; }'));
  const finMedia = /\r?\n  \}\r?\n/.exec(bloqueCss);
  const media = bloqueCss.slice(0, finMedia ? finMedia.index + finMedia[0].length : 0);
  ok(/@media screen and \(min-width: 768px\)/.test(media) && /body\.menu-colapsado #sidebar \{ width: 4\.5rem; \}/.test(media),
    'el menú minimizado es un riel de 72px, y SOLO desde 768px');
  ok(/#botonMenu \{ display: none; \}/.test(HTML), 'el botón no existe en celular');
  ok(/id="botonMenu"[^>]*aria-controls="sidebar"[^>]*aria-expanded="true"[^>]*aria-label=/.test(HTML),
    'el botón dice qué controla y en qué estado está');
  ok(/function aplicarMenuColapsado[\s\S]{0,900}btn\.title = nombre[\s\S]{0,80}setAttribute\('aria-label', nombre\)/.test(HTML),
    'minimizado, cada sección conserva su nombre en el tooltip y para el lector');
  ok(/try \{ localStorage\.setItem\(CLAVE_MENU/.test(HTML) && /try \{ on = localStorage\.getItem\(CLAVE_MENU\)/.test(HTML),
    'la preferencia va en localStorage y no rompe sin él');
  ok(/SGADD_AUTH\.cargarSesion\(\);[\s\S]{0,300}restaurarMenuColapsado\(\);\r?\n  aplicarPermisosNav\(\);/.test(HTML),
    'se restaura al arrancar, justo antes de pintar el menú');
}

console.log('\n' + '─'.repeat(60));
{
  bloque('Botón «volver arriba» (2026-10-26)');
  const ui = fs.readFileSync(path.join(RAIZ, 'js', 'sgadd-ui.js'), 'utf8');
  ok(/scrollTo\(\{ top: 0, behavior: quieta \? 'auto' : 'smooth' \}\)/.test(ui) && /prefers-reduced-motion: reduce\)'\)\.matches/.test(ui)
    && /@media print \{ \.subir-arriba \{ display: none !important/.test(HTML),
  'sube suave, sin animar con reduced-motion y no se imprime');
  ok(/getElementById\('subirArriba'\)\) return null/.test(ui) && /typeof document\.createElement !== 'function'/.test(ui),
    'es idempotente y no revienta con un document de mentira');
}
/* v393 · el mapa ORTG/DRTG: los equipos se deslizan entre ventanas y no caen en cascada. */
{
  const ini = HTML.indexOf('function drawOrtgDrtgChart(');
  const fin = HTML.indexOf('const CUADRANTES = {', ini);
  const f = HTML.slice(ini, fin);
  ok(/animation: false,/.test(f) && /canvas\.style\.opacity = '0'/.test(f),
    'el mapa NACE en su lugar (sin la caída desde el borde) y aparece con un fundido');
  ok(/if \(transicion && mismos\)/.test(f) && /vivo\.update\(\);[\s\S]{0,400}?return;/.test(f),
    'al cambiar de ventana se actualiza la MISMA instancia: cada equipo se desliza');
  ok(/chartData\.sort\(/.test(f) && /d\.name === chartData\[i\]\.name/.test(f),
    'el punto i es siempre el mismo equipo (orden por nombre y verificado)');
  ok(/ortgMovimientoReducido\(\)/.test(f), 'con reduced-motion no hay animación');

  /* v434 · ida y vuelta: Temporada → Últimos 4 → 6 → 10 → Temporada tiene que
     terminar EXACTAMENTE como empezó. El marco solo se agrandaba y la vuelta
     quedaba con los equipos amontonados. Corre la función real, con un Chart
     de mentira de 1000 × 500 px. */
  const VENTANAS = {
    0:  [['A', 95, 77], ['B', 80, 90], ['C', 87, 95]],
    4:  [['A', 120, 60], ['B', 60, 110], ['C', 90, 99]],
    6:  [['A', 85, 88], ['B', 86, 87], ['C', 87, 89]],
    10: [['A', 99, 70], ['B', 75, 104], ['C', 88, 90]],
  };
  const correr = (reducido) => {
    const idxDe = (n) => ({ lista: () => VENTANAS[n].map(([nombre, of, de]) =>
      ({ nombre, clave: nombre, factores: { 'RTNG OFF': of, 'RTNG DEF': de } })) });
    const canvas = { style: {}, getContext: () => ({}) };
    const chartInstances = {};
    function Chart(ctx, cfg) {
      this.canvas = canvas; this.data = cfg.data; this.options = cfg.options; this.$plugins = cfg.plugins;
      const eje = (k, largo) => ({
        getPixelForValue: (v) => { const o = this.options.scales[k]; return (v - o.min) / (o.max - o.min) * largo; },
        getValueForPixel: (p) => { const o = this.options.scales[k]; return o.min + p / largo * (o.max - o.min); },
      });
      this.scales = { x: eje('x', 1000), y: eje('y', 500) };
      this.update = () => {};
      this.destroy = () => {};
    }
    const api = new Function('document', 'Chart', 'SGADD_APP', 'chartInstances', 'LOGOS', 'ortgMovimientoReducido', 'requestAnimationFrame',
      'let ORTG_VENTANA = 0, ORTG_VENTANA_FALTA = false, equipoDestacado = -1; const ORTG_ANIM_MS = 950, BP = { movil: () => false };' +
      'const CUADRANTES = { elite: {}, def: {}, of: {}, bajo: {} }, esTactil = () => false, removeHighlight = () => {}, highlightPoint = () => {}, principalLideresOrtg = () => {}, renderPanelLogosFaltantes = () => {};' +
      HTML.match(/function ortgNet\([\s\S]*?\n\}/)[0] + f.replace(/\/\* Definicion de los cuatro cuadrantes[\s\S]*$/, '') +
      ';return (n, op) => { ORTG_VENTANA = n; drawOrtgDrtgChart(op); };')(
      { getElementById: (id) => (id === 'ortgDrtgChart' ? canvas : null) }, Chart,
      { estado: { idx: idxDe(0) }, idxUltimos: idxDe }, chartInstances,
      { resolver: () => ({ then() {} }) }, () => reducido, () => {});
    const foto = () => {
      const c = chartInstances.ortgDrtg, o = c.options.scales;
      return JSON.stringify([o.x.min, o.x.max, o.y.min, o.y.max, c.$ortg.avgX, c.$ortg.avgY,
        c.data.datasets[0].data.map((d) => [d.name, c.scales.x.getPixelForValue(d.x), c.scales.y.getPixelForValue(d.y)])]);
    };
    // Pararse sobre un equipo, ya quieto: Chart.js reusa el onProgress del gráfico desde el paso 0.
    const hover = () => {
      const g = chartInstances.ortgDrtg.$ortg, v0 = [g.avgX, g.avgY], ahora = Date.now;
      Date.now = () => ahora() + 5000;
      try { chartInstances.ortgDrtg.options.animation.onProgress({ currentStep: 0, numSteps: 950 }); } finally { Date.now = ahora; }
      return Math.max(Math.abs(g.avgX - v0[0]), Math.abs(g.avgY - v0[1]));
    };
    api(0); const antes = foto(), inst = chartInstances.ortgDrtg;
    let salto = 0, corrido = 0;
    [4, 6, 10, 0].forEach((n) => {
      const px = () => [inst.scales.x.getPixelForValue(inst.$ortg.avgX), inst.scales.y.getPixelForValue(inst.$ortg.avgY)];
      const p0 = px();
      api(n, { transicion: true });
      const p1 = px();
      if (!reducido) {
        salto = Math.max(salto, Math.abs(p0[0] - p1[0]), Math.abs(p0[1] - p1[1]));
        inst.options.animation.onComplete();
        corrido = Math.max(corrido, hover());
      }
    });
    return { igual: foto() === antes, misma: inst === chartInstances.ortgDrtg, salto, corrido, inst };
  };
  const ida = correr(false), quieto = correr(true);
  ok(ida.misma && ida.igual, 'Temporada → 4 → 6 → 10 → Temporada: mismo marco, mismas medias y cada equipo en su lugar');
  ok(ida.salto < 0.001, 'las líneas de media arrancan del píxel donde estaban, sin salto');
  ok(quieto.igual, 'con reduced-motion la vuelta a Temporada también queda igual');
  ok(ida.corrido < 1e-9, 'pararse sobre un equipo no mueve las líneas de media');

  /* La diagonal del NET medio: pasa por el cruce de las medias, baja de izquierda a
     derecha y deja del lado de arriba a la derecha a los de mejor NET. */
  const c = ida.inst, trazos = [], textos = [];
  let desdeP = null;
  c.chartArea = { left: 0, right: 1000, top: 0, bottom: 500 };
  ['x', 'y'].forEach((k) => { c.scales[k].min = c.options.scales[k].min; c.scales[k].max = c.options.scales[k].max; });
  c.ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? (t) => ({ width: t.length * 6 }) : k === 'moveTo' ? (x, y) => { desdeP = [x, y]; }
    : k === 'lineTo' ? (x, y) => { trazos.push([desdeP, [x, y]]); } : k === 'fillText' ? (t) => { textos.push(t); } : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const plug = c.$plugins.find((p) => p.id === 'quadrant-plugin');
  plug.beforeDatasetsDraw(c);
  const diag = trazos.find(([a, b]) => Math.abs(a[0] - b[0]) > 1 && Math.abs(a[1] - b[1]) > 1);
  const lado = (x, y) => (y - diag[0][1]) - (diag[1][1] - diag[0][1]) / (diag[1][0] - diag[0][0]) * (x - diag[0][0]);
  ok(diag && diag[1][0] > diag[0][0] && diag[1][1] > diag[0][1]
    && Math.abs(lado(c.scales.x.getPixelForValue(c.$ortg.avgX), c.scales.y.getPixelForValue(c.$ortg.avgY))) < 0.001,
  'la diagonal del NET medio pasa por el cruce de las dos medias');
  const netM = c.$ortg.avgX - c.$ortg.avgY;
  ok(c.data.datasets[0].data.every((d) => (d.x - d.y > netM) === (lado(c.scales.x.getPixelForValue(d.x), c.scales.y.getPixelForValue(d.y)) < 0)),
    'arriba y a la derecha de la diagonal, mejor NET que la media; del otro lado, peor');
  ok(textos.includes('NET medio 0.0'), 'la diagonal lleva su rótulo con el valor · ' + textos.join(' | '));
}
if (fallados === 0) console.log('✓ TODO OK · ' + pasados + ' tests');
else { console.log('✗ ' + fallados + ' FALLARON de ' + (pasados + fallados)); process.exitCode = 1; }
