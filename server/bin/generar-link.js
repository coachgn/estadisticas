#!/usr/bin/env node
/* =====================================================================
   Genera el link de acceso de un cliente.

     node server/bin/generar-link.js \
       --email dt@deportivo.com \
       --club deportivo \
       --equipo "DEPORTIVO LA PLATA" \
       --plan PRO \
       --expira 30d

   El link se le manda al club y reemplaza al `?usuario=…&plan=PRO`
   editable de hoy: el rol viaja firmado y el cliente no lo puede cambiar.
   ===================================================================== */
'use strict';

require('../lib/env.js').cargar();
const { generarLinkCliente } = require('../lib/auth.js');
const catalogo = require('../lib/catalogo.js');
const AUTH = require('../lib/compartido/sgadd-auth.js');

/* El link de un cliente circula por WhatsApp: más de un mes es una llave
   olvidada. El admin no tiene tope acá (y entra con su clave). */
const DIAS_MAX_CLIENTE = 30;
function dias(v) {
  const m = /^(\d+)\s*([smhd])$/.exec(String(v).trim());
  return m ? Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 })[m[2]] / 86400 : null;
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.indexOf('--') !== 0) continue;
    const clave = a.slice(2);
    const sig = argv[i + 1];
    if (sig === undefined || sig.indexOf('--') === 0) { o[clave] = true; }
    else { o[clave] = sig; i++; }
  }
  return o;
}

const o = args(process.argv.slice(2));

/* El catálogo puede venir de KV, así que la validación del club es
   ASÍNCRONA. Sin esto, dar de alta un club por el CLI y después emitirle
   un link fallaba con "ese club no está en el catálogo" — mirando una
   copia vieja horneada en el código. */
(async () => {
  const cascada = await catalogo.cargar();
  const CAT = cascada.catalogo;

  if (o.help || !o.email) {
    console.log(`
Uso:
  node server/bin/generar-link.js --email <mail> [opciones]

Opciones:
  --email    <mail>     obligatorio
  --club     <slug>     obligatorio para un cliente: ${Object.keys(CAT).join(' | ')}
  --equipo   <EQUIPO>   el equipo asignado, como lo escribe la planilla
  --plan     BRONCE|PLATA|ORO  por defecto BASICO
  --expira   <7d|30d|12h> por defecto 7d; hasta ${DIAS_MAX_CLIENTE}d para clientes
  --base     <url>      por defecto https://motorstats.ar/

OJO con el nombre del equipo: se compara con claveEquipo(), así que la
LETRA importa. "RECONQUISTA" no reconoce a "RECONQUISTA 'A'" y el cliente
se queda sin ver ningún equipo (punto 19 de CLAUDE.md).
`);
    process.exit(o.email ? 0 : 1);
  }

  if (cascada.aviso) console.warn('  AVISO · ' + cascada.aviso);

  const club = o.club ? String(o.club).toLowerCase() : null;
  if (club && !CAT[club]) {
    console.error('Ese club no está en el catálogo (' + cascada.origen + '): ' + club);
    console.error('Disponibles: ' + Object.keys(CAT).join(', '));
    process.exit(1);
  }

  const esAdmin = AUTH.esAdmin(AUTH.normalizarEmail(o.email));
  if (!esAdmin && !club) {
    console.error('Falta --club: un link de cliente sin club no abre nada.');
    console.error('Disponibles: ' + Object.keys(CAT).join(', '));
    process.exit(1);
  }
  if (!esAdmin && dias(o.expira || '7d') > DIAS_MAX_CLIENTE) {
    console.error('El vencimiento máximo de un link de cliente es de ' + DIAS_MAX_CLIENTE + ' días.');
    process.exit(1);
  }

  /* Aviso, no error: un cliente sin equipo asignado NO ve ningún equipo
     —es la regla de fallar cerrado del punto 19— pero puede ser lo que se
     quiere para un acceso de solo tabla de posiciones. */
  if (club && !o.equipo) {
    console.warn('AVISO: sin --equipo, este cliente no va a ver ninguna ficha de equipo.');
    console.warn('       El equipo propio de ' + club + ' es: ' + CAT[club].equipoPropio);
  }
  try {
    const r = generarLinkCliente({
      base: o.base || 'https://motorstats.ar/',
      email: o.email,
      club: club,
      categoria: o.categoria || null,
      equipo: o.equipo || null,
      plan: o.plan || 'BASICO',
      expiraEn: o.expira || '7d',
    });

    console.log('');
    console.log('  mail      ' + r.sesion.email);
    console.log('  rol       ' + AUTH.rol(r.sesion));
    console.log('  plan      ' + r.sesion.plan);
    console.log('  equipo    ' + (r.sesion.equipoAsignado || '(ninguno)'));
    console.log('  vence     ' + r.expiraEn);
    console.log('');
    console.log(r.url);
    console.log('');
    console.log('  El token queda en el historial del navegador y en los logs de');
    console.log('  cualquier proxy. Mandalo por un canal privado y usá vencimientos');
    console.log('  cortos. Ver docs/ARQUITECTURA-BACKEND.md punto 7.2.');
    console.log('');
  } catch (e) {
    console.error('No se pudo generar el link: ' + e.message);
    process.exit(1);
  }
})();
