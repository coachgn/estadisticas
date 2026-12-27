'use strict';
/* =====================================================================
   centro-mando/seguridad.js · las guardas del Centro de Mando, PURAS

   El servidor no tiene login porque escucha en 127.0.0.1 (y entra el
   socio por Tailscale). Pero «solo local» no alcanza: cualquier página
   que se abra en esta PC puede mandarle pedidos, y un dominio ajeno puede
   apuntar a 127.0.0.1 (DNS rebinding). Y lo que se lanza como `claude`
   hereda el entorno, donde el servidor cargó todos los `.env`.
   ===================================================================== */
const net = require('net');

/* ---------- quién puede hablarle al servidor ---------- */
const partirHost = (h) => {
  const s = String(h || '').trim().toLowerCase();
  if (!s || /[\s\/\\@?#,]/.test(s)) return null;
  try { const u = new URL('http://' + s); return { nombre: u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, ''), crudo: s }; }
  catch (_) { return null; }
};

/* El rebinding necesita un NOMBRE público que resuelva a esta PC: una IP literal, un nombre sin punto (la red local) y los de Tailscale no se pueden falsificar así. */
function hostPermitido(host, extra) {
  const h = partirHost(host);
  if (!h) return false;
  const n = h.nombre;
  if (n === 'localhost' || net.isIP(n) || n.indexOf('.') === -1 || n.endsWith('.ts.net')) return true;
  return String(extra || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).some((x) => x === n || x === h.crudo);
}

/* El motivo del rechazo, o null. Sin Origin ni Sec-Fetch-Site (curl, scripts locales) pasa: un navegador siempre manda alguno en lo que importa. */
function motivoDeRechazo(metodo, ruta, cabeceras, extra) {
  const c = cabeceras || {};
  if (!hostPermitido(c.host, extra)) return 'Host no permitido (ver CENTRO_MANDO_HOSTS).';
  /* Las rutas de Express no distinguen mayúsculas: /API/ también es /api/. */
  if (/^\/api(\/|$)/i.test(String(ruta || '')) && String(c['sec-fetch-site'] || '').toLowerCase() === 'cross-site') return 'Pedido desde otro sitio.';
  if (/^(GET|HEAD)$/i.test(String(metodo || '')) || c.origin === undefined) return null;
  try {
    const o = new URL(String(c.origin));
    /* El Host se normaliza con el esquema del Origin: por Tailscale es https y el 443 no viaja. */
    if (/^https?:$/.test(o.protocol) && o.host === new URL(o.protocol + '//' + c.host).host) return null;
  } catch (_) { /* «null» o ilegible */ }
  return 'Origen no permitido.';
}

/* ---------- el entorno de un proceso hijo ---------- */
const SECRETO = /SECRET|TOKEN|PASS|PRIVATE_KEY|API_KEY|_KEY$|CREDENTIAL|UPSTASH|KV_|REDIS|SMTP|GOOGLE_|CANVA_|SHEET|CRON|AGENDA/i;
const SIEMPRE = /^(PATH|PATHEXT|USERPROFILE|APPDATA|LOCALAPPDATA)$|^(MOTORSTATS_|AGENCIA_)/i;
/* `conservar`: las credenciales que ESE hijo usa a propósito. `consultar.js` no pierde nada: vuelve a leer server/.env del disco. */
function sinSecretos(env, conservar) {
  const dejar = new Set((conservar || []).map((x) => x.toUpperCase()));
  const out = {};
  for (const [k, v] of Object.entries(env || {})) if (dejar.has(k.toUpperCase()) || SIEMPRE.test(k) || !SECRETO.test(k)) out[k] = v;
  return out;
}

/* ---------- lo que un agente no puede ni leer ni tocar ---------- */
const CREDENCIALES = ['.env', '.env.*', '.canva-token.json', '.clasprc.json', '*credential*', '*service-account*.json', 'client_secret*.json', '*.pem', '*.local.json', 'Puente_Secreto.js', 'TOKEN_LICENCIAS.txt'];
/* El código, la configuración de los agentes, la rutina y la cola de Canva. Lo que los agentes SÍ escriben (contenido/vigilancia/agencia y
   contenido/memoria/fichas) queda afuera de esta lista. */
const INTOCABLES = ['centro-mando', 'server', 'js', '.github', '.claude', 'contenido/vigilancia/automatizacion', 'contenido/centro-mando'];
/* Sintaxis de Claude Code: una ruta absoluta empieza con «//» (C:\x → //c/x); las relativas valen desde el cwd. */
function rutaDeRegla(p) {
  const s = String(p).replace(/\\/g, '/');
  const m = s.match(/^([A-Za-z]):(.*)$/);
  return m ? '//' + m[1].toLowerCase() + m[2] : '/' + s;
}
function denegaciones(raiz) {
  const out = [];
  /* «//**» es todo el disco: cubre la raíz, el cwd aislado y las carpetas hermanas sin alargar la línea de comandos (cmd.exe corta en 8191). */
  for (const c of CREDENCIALES) out.push('Read(**/' + c + ')', 'Read(//**/' + c + ')');
  const abs = rutaDeRegla(raiz);
  for (const d of INTOCABLES) out.push('Edit(' + d + '/**)', 'Edit(' + abs + '/' + d + '/**)');
  return out;
}

module.exports = { hostPermitido, motivoDeRechazo, sinSecretos, denegaciones, rutaDeRegla };
