/* Arranque local. En Vercel no se usa: ahí entra por `api/index.js`. */
'use strict';

/* Carga el `.env` a mano, sin `dotenv`: son doce líneas y evita una
   dependencia en el arranque. En Vercel las variables ya vienen del
   entorno, así que este bloque no hace nada. */
require('./lib/env.js').cargar();

const { crearApp } = require('./app.js');
const { entorno } = require('./lib/config.js');

const env = entorno();
/* SOLO 127.0.0.1: el arranque local usa las credenciales reales y no tiene
   por qué quedar a la vista de la red. */
crearApp().listen(env.puerto, '127.0.0.1', () => {
  console.log('SGADD API en http://localhost:' + env.puerto);
  console.log('  origenes CORS: ' + (env.origenes.join(', ') || '(ninguno configurado)'));
  console.log('  probar:        curl http://localhost:' + env.puerto + '/api/v1/salud');
});
