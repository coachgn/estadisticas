/* Lo mínimo de un DOM para correr `SGADD_FICHA.podarDom` sobre un render real
   en Node: elementos, atributos, `querySelectorAll('[attr]')` y `remove()`.
   `marcasSolas` es el chequeo «cada tilde, solo, deja únicamente sus marcas». */
'use strict';
const VACIOS = /^(area|br|col|embed|hr|img|input|link|meta|source|wbr)$/i;

function nodo(tag, attrs, padre) {
  const n = { tag, attrs, hijos: [], padre };
  n.getAttribute = k => (k in n.attrs ? n.attrs[k] : null);
  n.remove = () => { if (n.padre) n.padre.hijos = n.padre.hijos.filter(h => h !== n); n.padre = null; };
  n.querySelectorAll = (sel) => {
    const k = sel.slice(1, -1), out = [];
    (function baja(x) { x.hijos.forEach((h) => { if (k in h.attrs) out.push(h); baja(h); }); })(n);
    return out;
  };
  return n;
}

function parsear(html) {
  const raiz = nodo('#raiz', {}, null);
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let actual = raiz, m;
  while ((m = re.exec(html))) {
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      let p = actual;
      while (p && p.tag !== tag) p = p.padre;
      if (p && p.padre) actual = p.padre;
      continue;
    }
    const attrs = {};
    m[3].replace(/([^\s=\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g, (x, k, a, b) => { attrs[k] = a || b || ''; return x; });
    const n = nodo(tag, attrs, actual);
    actual.hijos.push(n);
    if (!VACIOS.test(tag) && !/\/\s*$/.test(m[3])) actual = n;
  }
  return raiz;
}

const marcasDe = raiz => Array.from(new Set(raiz.querySelectorAll('[data-subcard]').map(n => n.getAttribute('data-subcard')))).sort();

/** Para cada marca de `html`: elegida sola, ¿queda ella y nada más? Devuelve las que fallan. */
function marcasSolas(html, ids, podarDom) {
  const todas = marcasDe(parsear(html));
  const fallan = [];
  todas.forEach((id) => {
    const r = parsear(html);
    const act = {};
    ids.forEach((x) => { act[x] = x === id; });
    podarDom(r, act);
    const quedan = marcasDe(r);
    if (quedan.join() !== id) fallan.push([id, quedan]);
  });
  return { todas, fallan };
}

module.exports = { parsear, marcasDe, marcasSolas };
