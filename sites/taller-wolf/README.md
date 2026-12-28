# Taller Wolf — sitio v8

La fuente del sitio es el ZIP v8 entregado por el cliente. `v8/` es el sitio estático completo; `herramientas/paginas-v8.js` genera los nueve HTML, `v8/assets/i18n-en.js` y `v8/assets/vehicle-catalog.js`. Las sugerencias de marca y modelo se editan en `src/lib/workshop/vehicle-catalog.json`, compartido con el formulario de Workshop; se permite escribir marcas y modelos fuera de la lista. `v0`–`v7` no se importaron. No edites los archivos generados directamente.

Marca y modelo usan una lista visible con búsqueda en vez de `datalist` por compatibilidad con Safari móvil. La confirmación de recepción reemplaza el formulario con una tarjeta y un botón para volver a cotizar. Las solicitudes recibidas se consultan en Workshop → Cotizaciones; los datos de servicio/vehículo permanecen en `WorkshopLeadRequest` y no son aún una cotización con precio.

Desde esta carpeta:

```bash
node herramientas/paginas-v8.js v8
```

`v8/assets/app.js` contiene las interacciones y envía el formulario a `POST /api/workshop/public/inquiries` en el mismo origen. El endpoint crea una solicitud y un Lead CRM para la organización fijada por el servidor; no crea una cotización con precio ni identifica a un cliente por teléfono sin verificación. Placas y kilometraje son opcionales en la web, pero se exigen junto con el VIN al convertirla en vehículo para cotizar. Los datos enviados aparecen en Workshop → Vehículos y en el resumen del Lead CRM. WhatsApp queda disponible como contacto alternativo.

El servidor del sitio debe servir `v8/` como raíz y pasar al ReymenApp correspondiente únicamente las rutas exactas de solicitudes, citas y chat (`/api/workshop/public/inquiries`, `arrival-slots`, `business`, `appointments`, `/api/public/chat` y `/api/public/leads`). El ejemplo de Nginx está en `docker/nginx.wolf-site.conf`. El servicio opcional `wolf-site` de `docker/docker-compose.test.yml` usa el perfil `workshop-wolf` y permite abrir la web sin contraseña. La app de Reymen mantiene su autenticación independiente. Configura en la app de **test** `WORKSHOP_WOLF_LANDING_ENABLED=true`, `WORKSHOP_WOLF_ORG_ID` con el ID real de la organización de prueba que tenga `WORKSHOP`, y `WORKSHOP_WOLF_SITE_ORIGIN=https://<dominio-test>`; configura `TEST_WOLF_DOMAIN` en el entorno de Compose. Requiere DNS y TLS del proxy externo. No actives esta compuerta en producción hasta completar las pruebas de aceptación.

En el VPS de prueba, el script `deploy/test/configure-wolf-site.sh` verifica que el DNS del subdominio apunte a la misma IP que `apptest.reymen.mx`, lista las organizaciones Wolf de **test**, exige que `WORKSHOP` esté activo para el ID elegido, guarda la configuración de forma atómica y arranca `wolf-site`. Ejemplo:

```bash
sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh codex/workshop-wolf-site-crm
sudo /home/emilianorm/reymen-test/app/deploy/test/configure-wolf-site.sh test.tallerwolf.com
```

El registro DNS `A` de `test.tallerwolf.com` apunta a la misma IP de `apptest.reymen.mx`. El script no modifica producción ni configura `tallerwolf.com`.

Prueba desde el dominio de test: envío válido, resultado en CRM y solicitud del vehículo, reintento de la misma solicitud sin duplicado, error de red conservando el formulario, origen distinto rechazado, y vista en español/inglés y móvil. El consentimiento opcional de recordatorios solo queda registrado como evidencia de preferencia; **no habilita aún envíos automáticos**. La identidad del responsable y un correo de privacidad siguen pendientes de confirmación en el aviso legal.

## Diseño v4 integrado en v8

La portada adapta el PR #204 de Claude (0f94e40). La fuente de la portada está en herramientas/home-v4.html, herramientas/home-v4-texts.json y herramientas/home-v4.js. El generador paginas-v8.js inserta el formulario conectado generado para Cotizar, las traducciones y el visor 3D. No editar el index.html generado ni publicar el index.html de la raíz antigua.

Los estilos y animaciones están en v8/assets/home-v4.css y home-v4.js. Las imágenes del video están en v8/assets/video-v4/. La portada muestra las nueve tarjetas del video y enlaza al catálogo completo de once servicios. En escritorio (desde 768 px) utiliza hasta 1240 px de ancho, con secciones y formulario distribuidos en columnas. En móvil conserva las proporciones del video. El visor 3D queda en un apartado desplegable. Las palabras incrustadas en las imágenes conservan el español original del video. El diseño de esta portada es oscuro; las demás páginas conservan su selector de tema.

El formulario integrado y cotizar.html envían solicitudes al CRM con placas y kilometraje opcionales, búsqueda de marcas/modelos y confirmación visual. El mapa de la portada conserva la carga por consentimiento de v8. Las pestañas de servicios funcionan con teclado y preparan el servicio en Cotizar. Cada pestaña muestra su propia imagen: frenos usa el cuadro del video y afinación, diagnóstico y suspensión usan las ilustraciones existentes del catálogo.

Después de actualizar TEST, ejecuta deploy/test/refresh-wolf-site.sh para volver a montar los archivos estáticos. Verificar el formulario con el backend real del VPS antes de producción.

La portada anima la imagen completa al cargar. El prompt de herramientas/PROMPT-HERO-16-9.md describe la composición panorámica y los dos recursos que permitirán animar la marca por separado.

La portada actual (3 dic 2026) centra el lobo, el texto y los botones. Fondo: `v8/assets/hero/wolf-engine.webp` (1672 px, ~98 KB) y `wolf-engine-960.webp` para celular, desde el PNG fuente «oscuro2». Marca: `v8/assets/hero/wolf-mark.webp`, creado del logo oficial `taller-wolf-logo-limpio.png` con transparencia real (sin mezcla screen ni la línea del borde del lienzo). Un láser rojo de 2 px cruza WOLF a la mitad (79.4 % del alto del logo), se dibuja al entrar y queda encendido con un destello que lo recorre. Las animaciones usan solo opacity/transform. El auto 3D se retiró de la web (3 dic 2026) junto con three.js y el modelo; quedan en el historial de Git.

## Chat

La ventana está en `herramientas/paginas-v8.js` (función `tail`) y su comportamiento en `v8/assets/app.js`. Habla con `/api/public/chat` y deja el WhatsApp del visitante en `/api/public/leads`, ambos en el mismo origen y sin claves en el sitio. Prueba con la API simulada, desde la raíz del repositorio:

```bash
E2E_BASE_URL=https://wolf.test npx playwright test e2e/wolf-chat.spec.ts
```
