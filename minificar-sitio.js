/* =====================================================================
   minificar-sitio.js · minifica LO QUE SE PUBLICA, no el fuente

     node minificar-sitio.js _site

   Lo corre `.github/workflows/pages.yml` después de armar `_site/`. El repo
   se sigue editando y sirviendo sin compilar: acá solo se achica la copia.

   Con `transform` y sin `format`, esbuild NO renombra los nombres de nivel
   superior: es lo que necesitan los handlers inline (`onclick="configGuardar()"`)
   y los módulos que se hablan por globales.

   O SALE TODO O NO SALE NADA: primero se calculan todos los archivos y
   recién al final se escriben. Un error corta con código 1 y el workflow no
   publica a medias. Necesita `esbuild` 0.28.2 (por NODE_PATH).
   ===================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const PAGINAS = ['index.html', 'encuesta.html'];

function minificarJs(esbuild, codigo, archivo) {
  return esbuild.transformSync(codigo, { loader: 'js', minify: true, charset: 'utf8', sourcefile: archivo }).code;
}
function minificarCss(esbuild, codigo, archivo) {
  return esbuild.transformSync(codigo, { loader: 'css', minify: true, charset: 'utf8', sourcefile: archivo }).code;
}

/* Comentarios HTML, <style> y <script> en UNA sola pasada: gana el que
   empieza primero, así un comentario que nombra `<script>` no abre un bloque
   y un `<!--` dentro de un script no se toma por comentario. */
function minificarHtml(esbuild, html, archivo) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi,
    (todo, etiqueta, atributos, cuerpo) => {
      if (!etiqueta) return '';
      if (!cuerpo.trim()) return todo;
      if (etiqueta.toLowerCase() === 'style') {
        return '<style' + atributos + '>' + minificarCss(esbuild, cuerpo, archivo).trim() + '</style>';
      }
      /* Con `src` no hay cuerpo que importe y con `type` puede no ser JS. */
      if (/\s(src|type)\s*=/i.test(atributos)) return todo;
      return '<script' + atributos + '>' + minificarJs(esbuild, cuerpo, archivo).trim() + '</script>';
    });
}

/** Los archivos a tocar dentro de la carpeta publicada. */
function archivos(carpeta) {
  const out = [];
  const js = path.join(carpeta, 'js');
  if (fs.existsSync(js)) fs.readdirSync(js).filter((f) => f.endsWith('.js')).forEach((f) => out.push(path.join(js, f)));
  ['sw.js', 'sgadd.css'].concat(PAGINAS).forEach((f) => {
    const p = path.join(carpeta, f);
    if (fs.existsSync(p)) out.push(p);
  });
  return out;
}

function minificarSitio(carpeta, esbuild) {
  const lista = archivos(carpeta);
  if (!lista.length) throw new Error('No hay nada para minificar en ' + carpeta);
  const listos = lista.map((p) => {
    const antes = fs.readFileSync(p, 'utf8');
    const despues = p.endsWith('.js') ? minificarJs(esbuild, antes, p)
      : p.endsWith('.css') ? minificarCss(esbuild, antes, p)
        : minificarHtml(esbuild, antes, p);
    return { p, antes, despues };
  });
  listos.forEach((x) => fs.writeFileSync(x.p, x.despues));
  return listos;
}

if (require.main === module) {
  const carpeta = process.argv[2];
  try {
    if (!carpeta) throw new Error('Uso: node minificar-sitio.js <carpeta>');
    /* Sobre el repo mismo pisaría el fuente. */
    if (path.resolve(carpeta) === path.resolve(__dirname)) throw new Error('No se minifica el repo: pasá la carpeta publicada (_site).');
    const esbuild = require('esbuild');
    const listos = minificarSitio(carpeta, esbuild);
    const zlib = require('zlib');
    const gz = (t) => zlib.gzipSync(t, { level: 9 }).length;
    const antes = listos.reduce((a, x) => a + gz(x.antes), 0);
    const despues = listos.reduce((a, x) => a + gz(x.despues), 0);
    console.log('Minificados ' + listos.length + ' archivos · gzip ' + antes + ' -> ' + despues + ' bytes');
  } catch (e) {
    console.error('No se minificó el sitio: ' + e.message);
    process.exit(1);
  }
}

module.exports = { minificarSitio, minificarHtml, minificarJs, minificarCss, archivos };
