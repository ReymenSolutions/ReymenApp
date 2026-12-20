# Citas públicas de llegada — Taller Wolf

Implementación para probar en TEST. No está activada en producción.

## Decisión confirmada por Lance

- Separar llegadas cada **30 minutos**. Es una ventana de recepción, no la duración de la reparación ni una promesa de atención inmediata.
- Apartar un horario disponible al enviar el formulario: `Appointment.status = SCHEDULED` (Agendada). El taller lo confirma después en **Citas**.
- Reutilizar el módulo Citas existente; no crear otra agenda dentro de Workshop.
- Horarios publicados del taller: lunes a viernes 09:00–19:00; sábado 09:00–15:00; domingo cerrado, zona horaria de la organización.

## Activar TEST en la VPS

```bash
sudo /home/emilianorm/reymen-test/app/deploy/test/update.sh codex/wolf-public-arrival-booking && sudo bash /home/emilianorm/reymen-test/app/deploy/test/configure-wolf-booking.sh
```

El segundo script solo acepta `REYMEN_ENV=test` y la base `reymen_test`. Crea una única configuración de recepción de 30 minutos, sin precio. Agrega los horarios publicados solo si no existe ninguna regla; conserva horarios ya configurados. Ante duplicados, servicio incompatible o disponibilidad desactivada se detiene para revisión. No crea citas ficticias. Actualiza dos variables de `.env.test`, conservando sus demás valores y permisos, y reinicia App y la web TEST.

La web ofrece **Agendar cita** en portada y navegación. Formulario:

`https://test.tallerwolf.com/agendar.html`

1. Elegir día y horario, llenar nombre y teléfono, aceptar el uso de datos para esta cita. Motivo y datos del auto son opcionales.
2. Enviar. La pantalla confirma la llegada y aclara que falta confirmación del taller.
3. En ReymenApp TEST, entrar con el usuario de Wolf → **Citas**. Verificar nombre, teléfono, motivo y fecha. Confirmar, reprogramar o cancelar con las opciones existentes.
4. Abrir de nuevo el formulario: el horario ocupado debe desaparecer. Cancelar desde Citas debe liberarlo.

No llenar el formulario de producción para pruebas.

## SmartCard

El botón existente ya es un enlace configurable; conserva su diseño, icono y seguimiento `/l/[linkId]`. Su URL debe apuntar al mismo formulario con `?source=smartcard`, que identifica el origen de la cita.

- Probar el acceso de SmartCard directamente: `https://test.tallerwolf.com/agendar.html?source=smartcard`.
- En una SmartCard exclusivamente TEST, editar el enlace **Agendar cita** y usar esa URL.
- Tras aprobar y publicar producción: en ReymenApp → SmartCard → editar perfil/enlaces, cambiar únicamente la URL del botón **Agendar cita** a `https://tallerwolf.com/agendar.html?source=smartcard`.

**No se cambió el enlace de la SmartCard pública de producción ni Supabase durante esta implementación TEST.** No poner una URL de TEST en la tarjeta que usan los clientes reales.

## Configuración técnica

Requiere la configuración Wolf existente (`WORKSHOP_WOLF_LANDING_ENABLED`, `WORKSHOP_WOLF_ORG_ID`, `WORKSHOP_WOLF_SITE_ORIGIN`), organización activa con slug `taller-wolf`, módulos Workshop y CRM activos, y:

```dotenv
WORKSHOP_WOLF_BOOKING_ENABLED=true
WORKSHOP_WOLF_ARRIVAL_SERVICE_ID=<servicio de recepción de ESA organización>
```

Sin estas condiciones, servicio activo o disponibilidad explícita, falla cerrado. No hereda el fallback manual de disponibilidad 24/7. El servicio y los horarios se administran en **Citas → Configuración**. La consulta pública muestra como máximo los próximos 30 días.

API GET `/api/workshop/public/arrival-slots?date=YYYY-MM-DD`: devuelve solo horas libres y zona horaria, nunca citas ni datos de clientes. API POST `/api/workshop/public/appointments`: crea Lead y Appointment en una transacción Serializable, con comprobación de disponibilidad que considera también citas manuales y buffers existentes. Canceladas/completadas no bloquean. Reenvíos con la misma clave no duplican registros; carreras por un mismo espacio dejan una sola reserva y ningún contacto huérfano. Respeta el límite de contactos del plan.

No se reconoce identidad por un teléfono no verificado ni se sobrescriben clientes existentes. El contacto queda con `doNotContact=true`; el consentimiento se registra para gestionar esta cita, sin habilitar publicidad o recordatorios de mantenimiento. No se envía confirmación automática por WhatsApp ni se crea una orden de reparación.

Protecciones: organización/servicio resueltos en servidor, payload estricto, consentimiento explícito, origen permitido, cuerpo máximo 8 KiB, honeypot y límites de IP/teléfono/global. Nginx abre exclusivamente los métodos y endpoints necesarios, con destino explícito a cada ambiente. No requiere migraciones Prisma nuevas.

## Validación realizada

Base PostgreSQL local descartable: reservas simultáneas, idempotencia, aislamiento de organización/servicio, horas/fechas válidas, buffers, cancelación y falta de configuración. Pruebas de API: origen, tamaño, consentimiento, inyección de organización, honeypot y límites. Regresión de acciones Citas existentes. Formulario con respuestas simuladas a 390/1440/1920 px: sin desbordamiento, selección, confirmación, nuevo envío e inglés. Nginx en Docker: GET/POST permitidos, métodos incorrectos rechazados y límite de cuerpo.

La verificación contra la VPS queda pendiente de ejecutar el comando TEST y enviar una cita controlada desde allí.

## Correcciones tras la prueba real en TEST

- Fecha de llegada: ancho nativo acotado al formulario y `min-inline-size: 0` para evitar el desbordamiento de controles Safari.
- Marca/modelo: se reutiliza el selector editable de cotización y el mismo catálogo. Campos opcionales, con opción de escribir valores nuevos.
- Lupa separada del texto y flecha SVG centrada en ambos formularios.
- Acciones de WhatsApp en verde; Agendar cita y Cotizar ahora conservan su estilo.
- Citas: el título y «Ver detalle» abren `/portal/appointments/[id]`, con contacto, teléfono, marca/modelo/placas y descripción completa. Conserva estado/reprogramación existentes. Autenticación y módulo CRM obligatorios; cita y contacto se consultan con la organización de sesión, sin publicar hashes, claves de reenvío ni consentimiento interno.

Validación de estas correcciones: pruebas de lectura/aislamiento del detalle, lint, TypeScript y build; Chromium a 375/390/768/1920 px con selección y captura libre, límites del campo fecha, alineación de iconos y color de WhatsApp. Pendiente confirmar el control nativo en el iPhone del usuario: WebKit local no pudo arrancar por bibliotecas del sistema faltantes.

## Presentación actual de Agenda y Ficha

La UI interna usa las rutas y acciones existentes y sirve a cualquier organización con CRM activo; no está ligada al nombre o programas de Wolf. Los datos de autos y atajos de Talleres aparecen solo si la organización tiene Workshop habilitado.

- Tema controlado exclusivamente por Reymen App. Citas hereda claro/oscuro; no añade otro selector.
- Orden de filtros: Buscador → Estado/Datos del auto → Fecha. La fecha se elige en el calendario o con Hoy/Todas las fechas; no hay atajo fijo al lunes. Todas las condiciones se combinan y Limpiar filtros las restablece.
- Tira de cuatro días con navegación, mes/año y contorno de puntos en días con citas. Lista agrupada por día/hora con contacto y auto disponibles, sin cambio de estado fuera de la ficha.
- Ficha con ventana de recepción/inicio-fin, auto/placa cuando corresponda, contacto/origen y motivo completo. Los datos opcionales vacíos no generan filas vacías. Se distingue Sin descripción del aviso de recepción automático.
- Acciones dentro de la ficha, identificadas con su cliente/fecha/hora, sin barras fijadas al viewport. WhatsApp abre un borrador específico de esa cita; no lo envía automáticamente. Confirmar/Cancelar, selector y Reprogramar reutilizan las acciones existentes y coordinan su bloqueo mientras se guarda.
- Abrir registro de vehículos y Nueva cotización son atajos a los flujos existentes: no enlazan metadata de la cita automáticamente.
- Crear manualmente y reprogramar usan la zona del negocio y envían UTC explícito. No se usa la zona del dispositivo ni se adivina la del servidor. La duración procede del servicio/intervalo configurado para cada negocio.
- Programada: contraste azul verificado en ambos temas; héroe siempre oscuro. Datos incompletos usa ámbar oscuro sobre claro y ámbar claro sobre oscuro.

La URL del CSS de la web Wolf está versionada para evitar conservar en caché el rojo anterior de Enviar solicitud.

Auditoría funcional, verificaciones y pendientes actuales: `docs/appointments/AUDIT_2026-12-04.md`.

## Pase autorizado a producción

PR #214 contiene la UI y reserva aprobadas. Para publicar y conectar el botón existente de SmartCard:

```bash
sudo /home/emilianorm/reymen-ai-ops-preview/deploy/update.sh && sudo bash /home/emilianorm/reymen-ai-ops-preview/deploy/activate-wolf-booking-production.sh
```

El segundo script exige main, el compose y contenedores conocidos de producción. Primero verifica la empresa SmartCard ligada a la organización Wolf (`companies.external_org_id`) y un único botón activo «Agendar Cita». Si hay ambigüedad, otro destino o falta configuración, se detiene. Respalda PostgreSQL y el overlay, prepara solo el servicio de recepción/horarios confirmados si no existen (conserva horarios existentes), y activa los dos parámetros de booking. Se conservan automáticamente al regenerar el sitio en actualizaciones futuras; no se copian otros secretos al overlay.

Tras comprobar que el formulario público y su API funcionan, respalda el enlace y cambia **solo su URL y updated_at**, con comparación del destino anterior y filtros de ID/perfil. Conserva icono, título, orden y `/l/[id]` para seguimiento. Verifica el resolver público sin generar clics/citas de prueba; si falla la verificación, restaura la URL anterior.

Destino final: `https://tallerwolf.com/agendar.html?source=smartcard`. La configuración usa datos/IDs de producción; no copia citas, contactos, credenciales o progresos de TEST. Los respaldos quedan en `backups/`; la copia temporal de credenciales se elimina al salir. Solo se muestran IDs públicos y estados de operación, nunca claves.

El despliegue requiere ejecutar el comando en la VPS. El merge a main no implica que el servidor o la SmartCard ya se hayan actualizado.

## Citas desde el chat, con autorización del dueño

Código en `src/lib/workshop/appointment-requests.ts`. Las citas de `agendar.html` y SmartCard no cambian: siguen entrando como Agendada, sin autorización.

| Estado de la solicitud | Cita | Quién sigue |
|---|---|---|
| PENDING | Por autorizar, horario apartado | El taller |
| PROPOSED | Por autorizar, con la hora propuesta apartada y la anterior libre | El cliente |
| APPROVED | Confirmada | — |
| REJECTED, WITHDRAWN, EXPIRED | Cancelada, horario libre | — |

- **Por autorizar** (`PENDING_APPROVAL`) ocupa el horario, pero no cuenta como cita en Hoy, inicio, reportes ni recordatorios. No se puede confirmar ni reprogramar con las acciones normales.
- **Deciden** dueño, administradores y gerente (`appointments:authorize`). Cada decisión lleva la versión que se tenía a la vista: si otra persona se adelantó, falla y muestra cómo quedó. Un doble toque no repite nada.
- **Otra hora:** se confirma cuando el cliente la acepta, sin una segunda autorización.
- **Sin respuesta:** a las 2 horas (`WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS`) el cliente ve una vez «está en revisión» y la solicitud sigue pendiente. Cuentan también las horas con el taller cerrado.
- **Si llega la hora** sin respuesta, la solicitud vence, la cita se cancela y el cliente lo ve. Nunca se confirma por silencio.
- **Una a la vez:** mientras haya una solicitud abierta o una cita confirmada por llegar, el chat muestra esa y no deja pedir otra.
- **WhatsApp:** los avisos están construidos y apagados ([WHATSAPP_CONEXION.md](WHATSAPP_CONEXION.md)). Mientras lo estén, el formulario no pide ese permiso y dice que la respuesta sale en el chat. El taller tiene en la ficha un botón para escribirle a mano, también mientras está pendiente y tras proponer otra hora. El permiso (`wolf-appointment-status-v1`) vale solo para el estado de esa cita: no cubre recordatorios ni publicidad, el contacto conserva `doNotContact` y la baja (BAJA / STOP) también lo retira.
- **Apagar** `WORKSHOP_WOLF_CHAT_BOOKING_ENABLED` detiene solo las solicitudes nuevas. Las abiertas se pueden seguir viendo, respondiendo, cancelando y decidiendo.
- **Avisos:** al dueño, en la campana, en Citas y en el Inbox. Los eventos `appointment_request.owner_notice` y `appointment_request.customer_notice` quedan en la bandeja de salida (`DomainEvent`), sin nombre ni teléfono. Si los avisos están apagados, el reloj los marca como procesados, así que al encenderlos no salen avisos viejos.

- **Cambios del equipo:** reprogramar, cancelar o reactivar una cita autorizada queda en la conversación del cliente y sale en su chat. La app le recuerda al equipo avisarle por WhatsApp. «No asistió» se muestra como tal, no como cancelación.
- **Topes:** 5 solicitudes creadas por teléfono en 24 horas. Repetir un envío ya guardado no gasta ningún tope.

### Volver a una versión anterior

Una versión sin esta función no conoce el estado `PENDING_APPROVAL` y falla al leer Citas mientras exista una cita así. Antes de volver atrás, en este orden:

1. `WORKSHOP_WOLF_CHAT_BOOKING_ENABLED=false` y reiniciar la app, para que no entren nuevas.
2. En Citas → «Ver por autorizar», autorizar o rechazar todas, y avisar a cada cliente por WhatsApp. Las que esperan al cliente por otra hora también hay que cerrarlas: rechazarlas o esperar su respuesta.
3. Comprobar que no queda ninguna: `SELECT count(*) FROM "Appointment" WHERE status = 'PENDING_APPROVAL';` debe dar 0.
4. Volver a la versión anterior. La migración no se revierte: la tabla y el estado nuevos no estorban si no hay citas pendientes. No borrar la tabla, porque guarda qué aceptó cada cliente.

Después de volver, los clientes dejan de ver el estado en el chat.

### Activar en TEST

1. Actualizar TEST, para aplicar la migración `20261231090000_appointment_requests`, y tener activas las citas públicas (sección «Activar TEST en la VPS»).
2. En `.env.test`: `WORKSHOP_WOLF_CHAT_BOOKING_ENABLED=true` y, si se quiere otro plazo, `WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS`. Reiniciar la app.
3. Recargar el sitio con `deploy/test/refresh-wolf-site.sh`, para aplicar Nginx.
4. Comprobar que el reloj corre en TEST; a mano se llama con `APP_CONTAINER=reymen-test-app deploy/cron-run.sh tick`. Sin él no hay aviso «en revisión» ni vencimiento, aunque una cita vencida tampoco se puede autorizar.

En producción no se activa sin aprobación de Reynol. `deploy/render-wolf-production.py` no conserva todavía estas dos variables al regenerar el overlay.
