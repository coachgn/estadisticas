/* =====================================================================
   SGADD · Las RESPUESTAS de las encuestas, ordenadas (punto 191)
   MOTOR PURO: sin `document`, sin red, sin KV. Entra lo que el Panel Master
   ya tiene (`adm.links` con su plantilla congelada y `adm.respuestas`), sale
   una fila por respuesta, los agregados por pregunta y el CSV.

   DECISIONES
   · LA PLANTILLA ES OBLIGATORIA al filtrar: A y B preguntan cosas distintas
     y mezclarlas daría porcentajes sin sentido.
   · CADA FILA LLEVA LAS PREGUNTAS CONGELADAS DE SU LINK: si la dirección
     editó el texto de una pregunta entre dos links, no son la misma
     pregunta. La clave es id + texto EXACTO; si el texto cambió salen dos
     preguntas y la segunda va marcada («texto distinto»).
   · ROL CANÓNICO: la lista de persona dice «Entrenador principal» y la de
     equipo «DT principal»: es el mismo rol. Se muestra «DT principal»; el
     resto de los roles coincide por texto exacto.
   · El % de «varias» es de PERSONAS que marcaron la opción, por eso no suma
     100 (`noSuman100`). Con menos de 5 respuestas se avisa (`muestraChica`).
   ===================================================================== */

const SGADD_ENCUESTAS_RESULTADOS = (function () {
  'use strict';

  /* La lista de roles de las plantillas de arranque (la misma de server/lib/encuestas.js).
     Sirve SOLO para reconocer, como hace `rolPorDefecto` en el servidor, la pregunta de rol
     de un link viejo que se congeló antes de que existiera la marca `rol`. */
  const ROLES_ARRANQUE = ['Entrenador principal', 'Asistente', 'Analista', 'Coordinador', 'Dirigente', 'Otro'];
  const SIN_ROL = 'Sin rol';
  const SIN_CLUB = '__sin_club';
  const CLAVE_ROL = '__rol';
  const MUESTRA_MINIMA = 5;

  /* id + TIPO + texto: con el mismo id y texto pero otro tipo (una → varias, escala → una, sino → una)
     las respuestas guardadas no tienen la misma forma; mezclarlas inventaría opciones fantasma. */
  const claveDe = (q) => q.id + '|' + q.tipo + '|' + q.texto;
  const vacio = (v) => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'string' && !v.trim());

  function rolCanonico(r) {
    const s = String(r == null ? '' : r).trim();
    if (!s) return SIN_ROL;
    return s === 'Entrenador principal' ? 'DT principal' : s;
  }

  /** La pregunta del rol de una lista de preguntas congeladas, o null. Mismo criterio que el
      servidor: la que trae `rol: true`; si NINGUNA trae la propiedad `rol` (link viejo), la
      primera «una» cuyas opciones son la lista de arranque. */
  function preguntaRolDe(preguntas) {
    const ps = Array.isArray(preguntas) ? preguntas : [];
    const marcada = ps.find(q => q && q.rol === true);
    if (marcada) return marcada;
    if (ps.some(q => q && typeof q.rol !== 'undefined')) return null;
    const q = ps[0];
    if (q && q.tipo === 'una' && Array.isArray(q.opciones) && JSON.stringify(q.opciones) === JSON.stringify(ROLES_ARRANQUE)) return q;
    return null;
  }

  /* ------------------------------------------------------------ FILAS */

  function filas(links, respuestasPersona) {
    const out = [];
    const rp = respuestasPersona || {};
    (links || []).forEach((l) => {
      if (!l) return;
      const preguntas = (l.plantilla && Array.isArray(l.plantilla.preguntas)) ? l.plantilla.preguntas : [];
      const base = { linkId: l.id, linkNombre: l.nombre || '', tipo: l.tipo === 'equipo' ? 'equipo' : 'persona',
        clubId: l.clubId || '', plantillaId: l.plantillaId || (l.plantilla && l.plantilla.id) || '', preguntas: preguntas };
      if (l.tipo === 'equipo') {
        (l.respuestasEquipo || []).forEach((x) => {
          out.push(Object.assign({}, base, { nombre: x.nombre || '', rol: rolCanonico(x.rol), fecha: x.fecha || '', respuestas: x.respuestas || {} }));
        });
        return;
      }
      const r = rp[l.id];
      if (!r) return;
      const qr = preguntaRolDe(preguntas);
      const v = qr && (r.respuestas || {})[qr.id];
      out.push(Object.assign({}, base, { nombre: l.nombre || '', rol: vacio(v) ? SIN_ROL : rolCanonico(Array.isArray(v) ? v[0] : v),
        fecha: r.fecha || '', respuestas: r.respuestas || {} }));
    });
    return out;
  }

  /** ¿La pregunta de la clave existe en la fila? Devuelve la pregunta congelada o null. */
  function preguntaEnFila(fila, clave) {
    return (fila.preguntas || []).find(q => claveDe(q) === clave) || null;
  }

  function coincideOpcion(fila, op) {
    if (!op || !op.clave) return true;
    if (op.clave === CLAVE_ROL) return fila.rol === op.valor;
    if (!preguntaEnFila(fila, op.clave)) return false;
    const id = op.clave.slice(0, op.clave.indexOf('|'));
    const v = (fila.respuestas || {})[id];
    if (Array.isArray(v)) return v.indexOf(op.valor) !== -1;
    return v != null && String(v) === String(op.valor);
  }

  function filtrar(fs, f) {
    const c = f || {};
    /* Sin plantilla no se devuelve nada, a propósito: es la garantía de que A y B no se mezclan. */
    if (!c.plantillaId) return [];
    return (fs || []).filter((x) => {
      if (x.plantillaId !== c.plantillaId) return false;
      if (c.clubId === SIN_CLUB) { if (x.clubId) return false; }
      else if (c.clubId && x.clubId !== c.clubId) return false;
      if (c.linkId && x.linkId !== c.linkId) return false;
      if (c.rol && x.rol !== rolCanonico(c.rol)) return false;
      return coincideOpcion(x, c.opcion);
    });
  }

  /** Los roles presentes, en el orden de la lista de equipo y después los demás. */
  function rolesDe(fs) {
    const orden = ['DT principal', 'Asistente', 'Preparador físico', 'Analista', 'Coordinador', 'Dirigente', 'Otro', SIN_ROL];
    const vistos = [];
    (fs || []).forEach((x) => { if (vistos.indexOf(x.rol) === -1) vistos.push(x.rol); });
    return vistos.sort((a, b) => {
      const ia = orden.indexOf(a), ib = orden.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'es');
    });
  }

  /* -------------------------------------------------------- PREGUNTAS */

  function preguntasDe(fs) {
    const out = [], porClave = {};
    (fs || []).forEach((fila) => {
      const qr = preguntaRolDe(fila.preguntas);
      (fila.preguntas || []).forEach((q) => {
        if (!q || q === qr) return;
        const k = claveDe(q);
        let e = porClave[k];
        if (!e) {
          e = { clave: k, id: q.id, texto: q.texto, tipo: q.tipo, opciones: [], textoDistinto: false, tipoDistinto: false };
          porClave[k] = e; out.push(e);
        }
        (q.opciones || []).forEach((o) => { if (e.opciones.indexOf(o) === -1) e.opciones.push(o); });
      });
    });
    /* Las DOS variantes se marcan (no solo la segunda): quien lee la primera también tiene que
       saber que hay otra con el mismo id que se cuenta aparte. */
    out.forEach((e) => {
      out.forEach((o) => {
        if (o === e || o.id !== e.id) return;
        if (o.texto !== e.texto) e.textoDistinto = true; else e.tipoDistinto = true;
      });
    });
    return out;
  }

  /* ------------------------------------------------------------ AGREGAR */

  const redondear = (x) => Math.round(x * 10) / 10;
  const pct = (c, n) => n ? redondear(c * 100 / n) : 0;

  /** El nombre legible de un club: del mapa id→nombre que arma el panel, con el id de respaldo. */
  function nombreClub(id, mapa) {
    if (!id) return '';
    /* hasOwnProperty: un clubId como «constructor» no puede resolver a una función del prototipo. */
    const n = mapa && Object.prototype.hasOwnProperty.call(mapa, id) ? mapa[id] : '';
    return n ? String(n) : String(id);
  }

  /** dd/mm/aaaa en hora de Argentina: las fechas del servidor son ISO en UTC y de noche (21 a 24 h AR)
      caen en el día siguiente. Una fecha sin hora no se corre. */
  function fechaAR(iso) {
    const s = String(iso || '');
    const solo = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (solo) return solo[3] + '/' + solo[2] + '/' + solo[1];
    const d = new Date(s);
    if (!s || isNaN(d.getTime())) return '—';
    const p = {};
    new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' })
      .formatToParts(d).forEach((x) => { p[x.type] = x.value; });
    return p.day + '/' + p.month + '/' + p.year;
  }

  function sumarRol(mapa, rol) { mapa[rol] = (mapa[rol] || 0) + 1; }

  function opcionesAgregadas(respondieron, valoresDe, orden, porRol) {
    const cuenta = {}, roles = {};
    orden.forEach((o) => { cuenta[o] = 0; roles[o] = {}; });
    respondieron.forEach((fila) => {
      valoresDe(fila).forEach((v) => {
        if (!(v in cuenta)) { cuenta[v] = 0; roles[v] = {}; orden.push(v); }
        cuenta[v]++;
        if (porRol) sumarRol(roles[v], fila.rol);
      });
    });
    const n = respondieron.length;
    const lista = orden.map((o, i) => ({ opcion: o, valor: o, conteo: cuenta[o], pct: pct(cuenta[o], n), porRol: porRol ? roles[o] : undefined, _i: i }));
    /* Mayor a menor; en el empate manda el orden de las opciones de la plantilla. */
    lista.sort((a, b) => b.conteo - a.conteo || a._i - b._i);
    lista.forEach((x) => { delete x._i; });
    return lista;
  }

  function agregar(fs, pregunta, opts) {
    const porRol = !!(opts && opts.porRol);
    const clubes = (opts && opts.clubes) || {};
    const aplican = (fs || []).filter(f => preguntaEnFila(f, pregunta.clave || claveDe(pregunta)));
    const clave = pregunta.clave || claveDe(pregunta);
    const idq = pregunta.id;
    const respondieron = aplican.filter(f => !vacio((f.respuestas || {})[idq]));
    const n = respondieron.length;
    const base = { clave: clave, id: idq, texto: pregunta.texto, tipo: pregunta.tipo, n: n, muestraChica: n < MUESTRA_MINIMA, textoDistinto: !!pregunta.textoDistinto, tipoDistinto: !!pregunta.tipoDistinto };

    if (pregunta.tipo === 'abierta') {
      const lista = respondieron.map(f => ({ texto: String(f.respuestas[idq]).trim(), rol: f.rol, clubId: f.clubId, club: nombreClub(f.clubId, clubes), nombre: f.nombre, fecha: f.fecha }))
        .filter(x => x.texto)
        .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
      return Object.assign(base, { n: lista.length, muestraChica: lista.length < MUESTRA_MINIMA, abiertas: lista });
    }
    if (pregunta.tipo === 'escala') {
      const val = respondieron.map(f => ({ f: f, v: Number(f.respuestas[idq]) })).filter(x => Number.isInteger(x.v) && x.v >= 1 && x.v <= 5);
      const total = val.length;
      const dist = [1, 2, 3, 4, 5].map((v) => {
        const de = val.filter(x => x.v === v);
        const roles = {};
        if (porRol) de.forEach(x => sumarRol(roles, x.f.rol));
        return { opcion: String(v), valor: String(v), conteo: de.length, pct: pct(de.length, total), porRol: porRol ? roles : undefined };
      });
      const suma = val.reduce((s, x) => s + x.v, 0);
      const altos = val.filter(x => x.v >= 4).length;
      return Object.assign(base, { n: total, muestraChica: total < MUESTRA_MINIMA, dist: dist, opciones: dist,
        promedio: total ? redondear(suma / total) : null, pct45: pct(altos, total) });
    }
    if (pregunta.tipo === 'varias') {
      const ops = opcionesAgregadas(respondieron, f => (Array.isArray(f.respuestas[idq]) ? f.respuestas[idq] : [f.respuestas[idq]]).map(String),
        (pregunta.opciones || []).slice(), porRol);
      return Object.assign(base, { opciones: ops, noSuman100: true });
    }
    /* 'una' y 'sino' */
    const sino = pregunta.tipo === 'sino';
    const ops = opcionesAgregadas(respondieron, f => [String(f.respuestas[idq])], sino ? ['si', 'no'] : (pregunta.opciones || []).slice(), porRol);
    ops.forEach((o) => { if (sino) o.opcion = o.valor === 'si' ? 'Sí' : (o.valor === 'no' ? 'No' : o.valor); });
    return Object.assign(base, { opciones: ops });
  }

  /** La card «Rol»: cuántas respuestas hay de cada rol (solo los presentes). */
  function agregarRol(fs) {
    const lista = rolesDe(fs).map(r => ({ opcion: r, valor: r, conteo: fs.filter(x => x.rol === r).length }));
    const n = (fs || []).length;
    lista.forEach((x) => { x.pct = pct(x.conteo, n); });
    lista.sort((a, b) => b.conteo - a.conteo);
    return { clave: CLAVE_ROL, id: '__rol', texto: 'Rol', tipo: 'una', n: n, muestraChica: n < MUESTRA_MINIMA, opciones: lista };
  }

  /** Búsqueda sin tildes ni mayúsculas sobre el texto de las abiertas. */
  const plano = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function buscar(lista, q) {
    const t = plano(q).trim();
    if (!t) return lista.slice();
    return lista.filter(x => plano(x.texto).indexOf(t) !== -1);
  }

  /* -------------------------------------------------------------- CSV */
  /* Separador «;»: el Excel en es-AR usa la coma como decimal y abre un «,» en una sola columna. */

  /** Un valor de planilla que arranca con = + - @ (o tab / CR) lo ejecutaría Excel como
      fórmula: se le antepone un apóstrofo. Se aplica a TODO campo, también a los nombres. */
  function celda(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function textoRespuesta(q, v) {
    if (vacio(v)) return '';
    if (Array.isArray(v)) return v.join('; ');
    if (q.tipo === 'sino') return v === 'si' ? 'Sí' : (v === 'no' ? 'No' : String(v));
    return String(v);
  }
  function csv(fs, preguntas, clubes) {
    const ps = preguntas || [];
    /* Dos preguntas con el mismo id que se cuentan aparte (otro tipo u otro texto) saldrían con el mismo
       encabezado y dos columnas idénticas: el sufijo las distingue. */
    const rotulo = (q) => {
      let t = q.texto;
      if (q.tipoDistinto) t += ' (' + q.tipo + ')';
      if (q.textoDistinto) t += ' (versión ' + (ps.filter(x => x.id === q.id && x.tipo === q.tipo).indexOf(q) + 1) + ')';
      return t;
    };
    const cab = ['Fecha', 'Nombre', 'Rol', 'Club', 'Link', 'Tipo'].concat(ps.map(rotulo));
    const lineas = [cab.map(celda).join(';')];
    (fs || []).forEach((f) => {
      /* La fecha en hora de Argentina (dd/mm/aaaa), no el ISO en UTC del servidor. */
      const fijas = [fechaAR(f.fecha), f.nombre, f.rol, nombreClub(f.clubId, clubes), f.linkNombre, f.tipo];
      const resp = ps.map((q) => (preguntaEnFila(f, q.clave || claveDe(q)) ? textoRespuesta(q, (f.respuestas || {})[q.id]) : ''));
      lineas.push(fijas.concat(resp).map(celda).join(';'));
    });
    return '﻿' + lineas.join('\r\n');
  }

  return { filas, filtrar, preguntasDe, agregar, agregarRol, buscar, csv, rolesDe, nombreClub, fechaAR, rolCanonico, preguntaRolDe, claveDe, textoRespuesta,
    SIN_CLUB, SIN_ROL, CLAVE_ROL, MUESTRA_MINIMA };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SGADD_ENCUESTAS_RESULTADOS;
