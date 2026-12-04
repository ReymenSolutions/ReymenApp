# Auditoría de Workshop y de la web de Taller Wolf — 3 de diciembre de 2026

Rama `codex/workshop-wolf-site-crm`. Alcance:
- las 34 acciones del servidor de `src/actions/workshop.ts`;
- las rutas `src/app/api/workshop/*`, `api/v1/workshop/*` y `webhooks/n8n/workshop-*`;
- la página del portal y la landing Next `/taller-wolf`;
- la web estática `sites/taller-wolf/v8` y su nginx de TEST.

Métodos:
- lectura completa del código;
- Playwright y axe-core en las 9 páginas (390 px, ES y EN en la portada);
- medición de transferencia detrás del nginx real (Docker);
- `nginx -t`;
- pruebas de integración en PostgreSQL local;
- `npm audit`.

Esta auditoría es **independiente** de `docs/workshop/AUDITORIA_INTEGRAL.md`, que existe sin seguimiento solo en otro checkout.

## Resumen

| Área | Corregido en esta pasada | Pendiente |
|---|---|---|
| Seguridad | 6 | 4 |
| Rendimiento | 6 | 1 |
| Funcional / UX | 3 | 6 |
| Web (contenido, accesibilidad) | 2 | 5 |

Lo que se encontró bien:
- Toda acción exige rol y filtra por `organizationId`. Las escrituras sin filtro van precedidas de una lectura con candado `FOR UPDATE` acotada a la organización (salvo el caso S1, ya corregido).
- Los pagos, las líneas adicionales y las compras son idempotentes por `requestKey`.
- Las fotos se validan por firma de bytes y se recodifican con sharp, lo que elimina EXIF y GPS. Tienen cuota.
- Los PDF del cliente no reciben costos.
- El formulario público valida con zod, limita el cuerpo a 8 KB, revisa el origen y tiene trampa (honeypot).
- La web no tiene JavaScript en línea ni enlaces internos rotos, y no presentó errores de consola.

## Seguridad

| # | Sev. | Hallazgo | Estado |
|---|---|---|---|
| S1 | Media | **Escritura entre organizaciones.** Al *editar* una cotización, el `requestId` del cliente no se validaba y se usaba en `workshopLeadRequest.update({ where: { id } })`, lo que permitía marcar como vista una solicitud de otra organización. | Corregido: solo al crear y con `organizationId`. Hay una prueba de regresión que falla con el código anterior. |
| S2 | Alta (TEST) | El nginx de la web enviaba el formulario a `app:3000`. En `proxy-net`, producción también tiene ese alias, así que la mitad de los envíos llegaba a producción. | Corregido (`reymen-test-app:3000`). |
| S3 | Media | **Limitador del formulario:** (a) IPv6 se limitaba por dirección y era fácil de rotar; (b) sin IP confiable, todo el sitio compartía una cubeta de 6 envíos por hora; (c) un reintento del mismo envío gastaba cupo; (d) no había límite por teléfono. | Corregido: IPv6 por /64, cubeta «unknown» de 30/h con aviso, reintentos gratis, 5 por teléfono al día y `limit_req` en nginx (10/min, ráfaga de 5). Con pruebas. |
| S4 | Media | Con muchas IPs se puede llenar el tope de 120/h de la organización y bloquear a clientes reales. | Pendiente. Se registra en el log. Si se observa abuso, agregar captcha (p. ej. Cloudflare Turnstile). |
| S5 | Media | La web de TEST quedó pública sin `noindex`, con los textos legales en borrador. | Corregido: `X-Robots-Tag: noindex` y `robots.txt` que bloquea todo. **En producción hay que quitarlos.** |
| S6 | Baja | La CSP mantenía `wasm-unsafe-eval` y `blob:` del visor 3D ya retirado. Google Fonts recibía la IP del visitante antes del consentimiento. | Corregido: CSP más estricta y fuente servida desde el sitio (licencia OFL incluida). Se actualizó la política de cookies. |
| S7 | Baja | Un mecánico (AGENT) puede abrir por id el PDF de cualquier cotización de su organización, con el teléfono del cliente. La interfaz no lo enlaza y los ids no son adivinables. | Pendiente: limitarlo a cotizaciones de sus órdenes asignadas. |
| S8 | Baja | `n8nWebhookSecret` sirve a la vez para leer pendientes (que incluyen teléfonos) y para firmar acuses. | Pendiente: considerar una llave dedicada para recordatorios. |
| S9 | Info | `npm audit --omit=dev`: 3 altas (`prisma`/`@prisma/config`, `effect`) y 5 moderadas (`next`, `glob`, `minimatch`, `node-forge`, `terser`). Todas tienen corrección disponible. | Pendiente. Es de toda la plataforma: actualizar en un PR propio con su prueba completa. |
| S10 | Baja | Las devoluciones de pago no generaban registro de auditoría. | Corregido. |

## Rendimiento

| # | Hallazgo | Estado |
|---|---|---|
| P1 | La portada descargaba el auto 3D (4.8 MB) aunque estuviera cerrado. | Retirado. |
| P2 | Todas las páginas bajaban dos veces el logo PNG de 287 KB (favicon y encabezado, más la máscara CSS). | Corregido: `logo-sm.webp` de 9 KB, favicon de 5 KB e ícono de Apple. |
| P3 | nginx sin gzip ni caché. | Corregido: gzip; caché de 1 día para imágenes y fuentes, 10 min con revalidación para CSS/JS y `no-cache` para HTML. |
| P4 | `workshopStock` traía todos los movimientos para sumar. | Corregido: `groupBy` con SUM en la base. También en la pestaña Inventario. |
| P5 | Las miniaturas de «antes y después» descargaban fotos de hasta 2400 px. | Corregido: `?size=thumb` (360 px, caché privada de 1 día). |
| P6 | Faltaban índices para listar cotizaciones y órdenes por fecha. | Corregido en la migración nueva `20261216090000…`. |
| P7 | Las fotos viven en Postgres (`bytea`), lo que hace crecer la base y los respaldos. | Pendiente a futuro: almacenamiento de objetos. |

**Transferencia medida** detrás del nginx de TEST (escritorio, primera visita):

| Página | Antes | Después |
|---|---|---|
| Garantía | ~710 KB | 144 KB |
| Cotizar | ~714 KB | 147 KB |
| Servicios (sin bajar) | ~710 KB | 145 KB |
| Portada | ~938 KB | 392 KB |

Ninguna página hace peticiones externas.

## Funcional / UX del módulo

| # | Hallazgo | Estado |
|---|---|---|
| F1 | El prefijo del folio de cotización es `TW-` para **todas** las organizaciones; el módulo es multi-taller. | Pendiente: prefijo configurable por taller. |
| F2 | El año del folio se toma en UTC: del 31 de diciembre a las 18:00 en adelante (hora de Monterrey) se numera con el año siguiente. | Pendiente: usar la zona horaria de la organización. |
| F3 | Se exige el VIN para emitir el folio y para pasar a diagnóstico, lo que puede frenar la operación cuando el cliente no lo tiene. | **Corregido (3 dic):** el VIN es opcional en el folio, la orden, el diagnóstico y los PDF (muestran «—»). Siguen obligatorios nombre, teléfono, placas y kilometraje. |
| F4 | El error de existencias mostraba el id interno de la refacción. | Corregido: muestra el nombre (traducido). |
| F5 | Un SKU duplicado daba un error genérico. | Corregido. |
| F6 | Varias acciones usan `zod.parse`/`findFirstOrThrow` y muestran «error genérico» en vez de un mensaje claro: aviso y revisión de pago del mecánico, cierre de cotización, devolución, cancelación, caja, tomar orden. | Pendiente (bajo). |
| F7 | Dos altas simultáneas con las mismas placas dan un error genérico (P2002). | Pendiente (bajo). |
| F8 | El IVA solo admite 16 % o 0 % (no la tasa fronteriza de 8 %). | Info. |
| F9 | Una corrida en paralelo de `workshop.integration.test.ts` falló una vez y no se reprodujo en 3 corridas. | **Corregido (3 dic):** no era por el paralelismo. Las pruebas elegían el vehículo con `findFirst` sin orden y a veces tomaban uno sin placas ni kilometraje. Ahora filtran y ordenan; 6/6 corridas en verde. |

## Web: contenido y accesibilidad

| # | Hallazgo | Estado |
|---|---|---|
| W1 | axe-core: contraste bajo en algunos textos (`#999` sobre blanco en el chat de ejemplo de la portada; botón rojo `#e5343b` con texto blanco = 4.29:1). En «Proceso», varios avisos se deben a la animación de entrada a medio aparecer. | **Corregido (3 dic):** botón rojo en modo oscuro `#d6272e` (5.1:1) y texto del chat `#666`. axe-core: 0 problemas de contraste en las 9 páginas, en tema claro y oscuro. |
| W2 | Orden de encabezados (`h4` del pie, `h3` sin `h2`) y botón flotante de WhatsApp fuera de un landmark. | Pendiente (menor). |
| W3 | Aviso de privacidad y términos siguen en borrador: falta responsable, correo y plazos (pendiente 4). | **Aviso de privacidad listo (3 dic):** responsable Taller Wolf, ARCO por `ricardo@tallerwolf.com` o WhatsApp, y plazos de 90 días (solicitudes sin orden) y 12 meses (fotos). Términos y condiciones sigue con nota de borrador. |
| W4 | La calle aparece como «Burocratas» (sin acento) y la colonia como «Burócratas». | Confirmar con el taller la forma correcta. |
| W5 | No hay `canonical` ni `sitemap.xml`. | Pendiente para producción, junto con el DNS y HTTPS de `tallerwolf.com`, que desde aquí no responde. |
| W6 | Teléfono (871 107 9931), horario (L-V 9-19, S 9-15) y dirección coinciden en todas las páginas y en los datos estructurados. | Correcto. |
| W7 | La portada en inglés traduce todo (solo quedan nombres propios). | Correcto. No se verificó EN en las demás páginas en esta pasada. |

## Para instalar en TEST

```bash
sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh codex/workshop-wolf-site-crm && sudo /home/emilianorm/reymen-test/app/deploy/test/refresh-wolf-site.sh
```

`refresh-wolf-site.sh` recarga la nueva configuración de nginx (gzip, caché, noindex y límite). Después:
- abrir `test.tallerwolf.com` con Ctrl+F5;
- repetir la prueba de 12 envíos de `PROGRESS.md`: todos deben responder desde `apptest.reymen.mx`.
