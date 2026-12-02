# Taller Wolf — sitio v8

La fuente del sitio es el ZIP v8 entregado por el cliente. `v8/` es el sitio estático completo; `herramientas/paginas-v8.js` genera los nueve HTML, `v8/assets/i18n-en.js` y `v8/assets/vehicle-catalog.js`. Las sugerencias de marca y modelo se editan en `src/lib/workshop/vehicle-catalog.json`, compartido con el formulario de Workshop; se permite escribir marcas y modelos fuera de la lista. `v0`–`v7` no se importaron. No edites los archivos generados directamente.

Marca y modelo usan una lista visible con búsqueda en vez de `datalist` por compatibilidad con Safari móvil. La confirmación de recepción reemplaza el formulario con una tarjeta y un botón para volver a cotizar. Las solicitudes recibidas se consultan en Workshop → Cotizaciones; los datos de servicio/vehículo permanecen en `WorkshopLeadRequest` y no son aún una cotización con precio.

Desde esta carpeta:

```bash
node herramientas/paginas-v8.js v8
```

`v8/assets/app.js` contiene las interacciones y envía el formulario a `POST /api/workshop/public/inquiries` en el mismo origen. El endpoint crea una solicitud y un Lead CRM para la organización fijada por el servidor; no crea una cotización con precio ni identifica a un cliente por teléfono sin verificación. Placas y kilometraje son opcionales en la web, pero se exigen junto con el VIN al convertirla en vehículo para cotizar. Los datos enviados aparecen en Workshop → Vehículos y en el resumen del Lead CRM. WhatsApp queda disponible como contacto alternativo.

El servidor del sitio debe servir `v8/` como raíz y pasar únicamente `/api/workshop/public/inquiries` al ReymenApp correspondiente. El ejemplo de Nginx está en `docker/nginx.wolf-site.conf`. El servicio opcional `wolf-site` de `docker/docker-compose.test.yml` usa el perfil `workshop-wolf` y exige autenticación básica con un archivo privado `.wolf-site.htpasswd` en la raíz del repo de test; el script lo crea con permisos de lectura para el grupo del proceso Nginx y no debe subirse a Git. Configura en la app de **test** `WORKSHOP_WOLF_LANDING_ENABLED=true`, `WORKSHOP_WOLF_ORG_ID` con el ID real de la organización de prueba que tenga `WORKSHOP`, y `WORKSHOP_WOLF_SITE_ORIGIN=https://<dominio-test>`; configura `TEST_WOLF_DOMAIN` en el entorno de Compose. Requiere DNS y TLS del proxy externo. No actives esta compuerta en producción hasta completar las pruebas de aceptación.

En el VPS de prueba, el script `deploy/test/configure-wolf-site.sh` verifica que el DNS del subdominio apunte a la misma IP que `apptest.reymen.mx`, lista las organizaciones Wolf de **test**, exige que `WORKSHOP` esté activo para el ID elegido, solicita una contraseña privada, guarda la configuración de forma atómica y arranca `wolf-site`. Ejemplo:

```bash
sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh codex/workshop-wolf-site-crm
sudo /home/emilianorm/reymen-test/app/deploy/test/configure-wolf-site.sh test.tallerwolf.com
```

El registro DNS `A` de `test.tallerwolf.com` apunta a la misma IP de `apptest.reymen.mx`. El script no modifica producción ni configura `tallerwolf.com`.

Prueba desde el dominio de test: envío válido, resultado en CRM y solicitud del vehículo, reintento de la misma solicitud sin duplicado, error de red conservando el formulario, origen distinto rechazado, y vista en español/inglés y móvil. El consentimiento opcional de recordatorios solo queda registrado como evidencia de preferencia; **no habilita aún envíos automáticos**. La identidad del responsable y un correo de privacidad siguen pendientes de confirmación en el aviso legal.

## Portada idéntica al video v3 (PR #204) — 3 dic 2026

Por decisión de Reynol, la portada de v8 (`index.html`) queda **idéntica al video v3** con sus animaciones y **sin el auto 3D**. Reemplaza la adaptación anterior del diseño de Muse (`home-muse.js`, eliminado). Se generan con `herramientas/home-video.js` (desde `paginas-v8.js`):

1. imagen del video con el botón «Cotizar por WhatsApp»;
2. 11 servicios en 3×3, que abren Cotizar con el servicio prellenado;
3. «¿Qué necesita tu auto?», con pestañas sobre el disco de freno;
4. los 4 pasos y un celular con chat;
5. «Confianza y Ubicación», con escudo de garantía, mapa (solo con permiso de cookies), horario y WhatsApp;
6. «Cotiza tu servicio», que lleva al formulario conectado al CRM;
7. cierre rojo con el lobo.

Imágenes en `v8/assets/video/`. Estilos y animaciones: bloques «Portada video v3» al final de `v8/assets/styles.css` y en `v8/assets/app.js`. Se apagan con `prefers-reduced-motion` y sin JS todo queda visible. Textos en ES/EN.

Sin cambios: el formulario de `cotizar.html` (envío al CRM, placas y kilometraje opcionales), las demás páginas, el chatbot y el aviso de cookies. El visor 3D (`assets/car3d.js`, `assets/auto/`) ya no se carga en ninguna página; los archivos se conservan por si se retoma.

Después de actualizar TEST, ejecuta `deploy/test/refresh-wolf-site.sh` para recrear el contenedor estático.
