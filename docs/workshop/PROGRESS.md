# Estado de implementación

Estado: **módulo parcial en PR borrador; publicado solo en TEST privado, sin aprobación para producción**.

## Panel de botones grandes (24 dic 2026)

El Panel de Talleres del dueño ahora pregunta «¿Qué vas a hacer?» y ofrece cinco acciones que llenan la pantalla: Recibir un auto, Cotizar, Autorizaciones, En el taller y Cobrar y entregar. Cada una abre una lista con un auto por renglón y un solo botón con lo que sigue.

- **Los pendientes salen de los mismos registros** (`src/lib/workshop/panel-board.ts`) y las acciones usan las funciones del servidor que ya existían, con sus mismos candados: recepción completa, diagnóstico, foto del proceso y saldo.
- **Recibir un auto** busca primero entre los autos que ya han venido, para no capturarlos dos veces.
- **Autorizaciones** registra cómo autorizó el cliente y crea la orden en el mismo paso.
- **Cobrar** propone el saldo completo; repetir el envío no duplica el ingreso. Descartar un aviso de pago del mecánico pide un segundo toque.
- **Balance, gráfica, órdenes recientes y filtros de fecha** están en «Ver ingresos y órdenes recientes» (`?tab=panel&view=resumen`). El modo demo pasó al final de la Guía de uso. Se quitaron «Primer uso» y los accesos rápidos.

Cotizar, completar la recepción y entregar todavía abren las pantallas anteriores.

## C4: WhatsApp listo para conectarse (19 dic 2026)

Rama `claude/wolf-whatsapp`, sin publicar. **Todo apagado.** No se contrató, compró ni conectó nada. Guía: [WHATSAPP_CONEXION.md](WHATSAPP_CONEXION.md).

- **Canal de WhatsApp:** usa el flujo que ya existía (`n8n/workflows/reymen-inbox-whatsapp-twilio.json`). En «Agente IA» queda en Sugerir aunque el chat del sitio esté en Automático; ahora hay una prueba que lo fija.
- **Avisos de citas** (`src/lib/workshop/appointment-whatsapp.ts`): el reloj los toma de la bandeja de salida y n8n los envía como plantilla. Antes de cada envío se vuelven a leer la versión, el estado y el permiso, y el mensaje va al teléfono autorizado para esa cita, no al actual del contacto. Un aviso de más de un día no sale.
- **Si n8n rechaza un aviso**, la bandeja lo reintenta. Si no contesta a tiempo, no se repite, para no mandar dos: queda en la bitácora como incierto.
- **Respuesta del dueño** (`/api/webhooks/n8n/workshop-whatsapp`): usa el mismo servicio que la app. Cada botón lleva una clave firmada por Reymen, que n8n no puede fabricar.
- **Permiso del cliente:** la casilla del chat aparece sola cuando se encienden los avisos al cliente. Viene sin marcar y es opcional.
- **BAJA / STOP** llega ahora desde el flujo de WhatsApp, y vale aunque los avisos estén apagados.
- **Otros negocios que usan el mismo flujo** no cambian: lo nuevo solo se activa con `dueno` en su renglón.

Probado en local con dobles, incluido el código de los nodos de n8n. **NO PROBADO (local):** un n8n real, Twilio, WhatsApp, la aprobación de las plantillas y el recorrido con PostgreSQL.

**Límite conocido:** «enviado» significa que Twilio lo aceptó. Si después no se entrega, se ve en Twilio, no en Reymen.

## Citas del chat: cuatro correcciones antes de los avisos (19 dic 2026)

Rama `claude/wolf-whatsapp`, sin publicar.

- **Dos personas en el mismo navegador.** La sesión guardada de una cita sirve solo para verla, responderla o cancelarla. Conversar o dejar datos empieza una sesión nueva. Si ahí mismo alguien pide otra cita mientras la primera sigue en pie, la ventana lo dice y manda a Agendar cita o a dejar su WhatsApp.
- **El contacto con una cita en pie no cambia desde el chat.** Si en esa conversación dejan otro nombre u otro número, el contacto queda igual, el equipo ve una nota con los datos nuevos y recibe el aviso de mensaje. Si lo que dejaron fue otra solicitud de cita, su ficha dice quién la pidió. También aplica a quien solo corrige su propio número: el equipo lo confirma y lo cambia.
- **Tope por teléfono.** Cada solicitud guarda el teléfono con el que se pidió (`phoneKey`, migración aditiva `20270104090000_appointment_request_phone`). Alternar números ya no reinicia la cuenta.
- **Lo que corrigió el equipo no se pisa** cuando el visitante vuelve a escribir: la conversación nueva copia los datos actuales del contacto y no los modifica.
- **Reactivar como Programada** tiene su propio texto, en el aviso y en la tarjeta del chat: dice que todavía no está confirmada. Reactivar una cita que pasó por autorización exige el permiso de autorizar citas; cancelarla, no.

**NO PROBADO (local):** la migración y `appointment-requests.integration.test.ts`, que necesitan PostgreSQL.

## C1: chat con IA en tallerwolf.com (19 dic 2026)

Rama `claude/wolf-chat-web`, sin publicar. El chat de muestra del ZIP v8 se conectó a `/api/public/chat`; sigue siendo el único del sitio.

- **Destino:** el endpoint mandaba todo a la organización de Reymen. Ahora Wolf exige que coincidan `WORKSHOP_WOLF_SITE_ORIGIN` y el host que reporta su proxy, y entra a `WORKSHOP_WOLF_ORG_ID`. Si solo coincide uno, o la petición no trae origen, se rechaza con 403; si Wolf no está disponible responde 503. Nunca cae en otra organización.
- **Cuándo contesta la IA en Wolf:** solo con el canal «Chat web» en Automático. En Sugerir guarda el mensaje y lo deja a una persona. En Apagado responde 503 y la ventana pide el WhatsApp.
- **WhatsApp del cliente:** entra por `/api/public/leads`, queda en la misma conversación del Inbox (Escalada, con aviso al equipo) y crea su contacto con `doNotContact`, todo en una transacción. El visitante no ocupa cupo del plan antes de eso. Si corrige el teléfono, se actualiza el mismo contacto, salvo que el equipo ya lo haya cambiado a mano; la versión la asigna el servidor, y una pestaña o un reintento atrasados reciben un conflicto visible en vez de un éxito. Con el plan lleno, la conversación queda como pendiente con su teléfono y un aviso, y el reloj de 5 minutos crea el contacto cuando haya cupo. No modifica otros contactos que tengan ese teléfono.
- **La IA no redacta:** clasifica el mensaje y elige un identificador de un catálogo cerrado (`src/lib/workshop/chat-catalog.ts`), hecho solo con lo publicado en el sitio. El servidor valida el identificador y entrega el texto aprobado en español o inglés. Cualquier otra cosa pasa a una persona. El texto del modelo no llega al visitante ni al Inbox. La ventana muestra siempre que ninguna cita está confirmada hasta que el taller la confirme.
- **Si el equipo cierra la conversación** y el visitante vuelve a escribir en la misma pestaña, la nueva lleva su nombre, teléfono y contacto vigentes.
- **Festivos y «¿abren hoy?»** pasan a una persona: el horario publicado no los contesta.
- **Espera de la IA:** 20 segundos sin reintento, solo en este chat; la ventana espera 45.
- **Reintentos:** cada mensaje lleva un identificador del navegador; repetirlo devuelve la misma respuesta sin duplicar mensajes.
- **Una sola respuesta:** el chat ya no entra también a la cola automática, y una respuesta que termina de redactarse cuando la conversación ya la tomó una persona se descarta. Esto corrige también el chat de reymen.mx.
- **Mensajes sin respuesta:** si un mensaje se guardó y en 10 minutos nadie lo contestó, el reloj lo pasa a una persona.
- **Límites de Wolf:** 40 mensajes por hora por visitante y 240 entre todos.
- **Ventana:** celular y escritorio, teclado, lector de pantalla, español e inglés. El texto del servidor se muestra como texto. Si algo falla, el mensaje regresa al cuadro. La conversación se conserva al cambiar de página y se borra al cerrar la pestaña.
- **Nginx:** rutas exactas para `chat` y `leads`; TEST apunta a `reymen-test-app`.

**Para verlo en TEST:** Wolf necesita los módulos CRM y Agente IA, el canal «Chat web» en Automático, `AI_DRAFT_PROVIDER=mock` y recargar el sitio con `deploy/test/refresh-wolf-site.sh` para aplicar Nginx. La respuesta simulada siempre es la misma.

Probado en local: pruebas unitarias sin base de datos y `e2e/wolf-chat.spec.ts` en Chromium con la API simulada. **NO PROBADO (local):** las pruebas de `src/app/api/public/public-api.test.ts` (requieren PostgreSQL), `nginx -t`, el recorrido con la app real, iPhone/Safari y un lector de pantalla real.

**Pendiente:** revisar con el taller el texto del aviso de privacidad sobre el chat. El aviso ya no promete plazos de conservación ni borrados automáticos, porque el sistema no los aplica; el plazo lo define Reynol. El plazo de 20 días hábiles para responder solicitudes ARCO es un compromiso del taller que ya estaba en el aviso y se conservó.

Incremento de organización de Workshop (27 nov 2026): la pestaña Cotizaciones ahora separa «Nueva cotización» (captura de precios por Owner/Admin) de «Solicitudes recibidas» (bandeja accesible al personal operativo). Las solicitudes web se paginan de 10 en 10 y permanecen consultables tras abrirlas. Abrir el detalle de una solicitud nueva registra `viewedAt` una sola vez; el contador de pendientes baja al actualizar y se consulta cada 30 segundos mientras la pestaña está visible. Owner/Admin/Manager/Agent pueden marcar vista, sin recibir permisos sobre costos ni precios. El estado «Nueva/New» conserva verde; la navegación y las acciones del taller usan rojo. Contactos muestra una tabla con ficha, tipo, origen, vehículo, detalle de solicitudes y enlace al flujo de duplicados/fusión existente en el CRM. Un Lead ya vinculado a Customer se muestra una sola vez como cliente, conservando sus solicitudes web en esa fila. No se modificó la lógica de fusión. Typecheck, lint focalizado y build pasaron; dos pruebas de navegación y conteo pasaron en Vitest. Las pruebas de integración de duplicados no pudieron ejecutarse porque este entorno no tiene PostgreSQL en `localhost:5432`. Falta validar la nueva interacción en TEST real. Pendiente: decidir si el mecánico puede crear un borrador de cotización sin precios; el flujo actual de cotización con precios sigue restringido al administrador por la regla de permisos del piloto.

Incremento posterior a la prueba de formulario del 26 nov 2026: los `datalist` de marca/modelo no abrían un menú utilizable en el navegador móvil del cliente. Se sustituyeron por listas explícitas con buscador en la web v8 y en el formulario de vehículos del portal; se mantiene la opción de escribir una marca/modelo nuevo. El envío confirmado de la web ahora reemplaza el formulario con una tarjeta bilingüe «Solicitud enviada» y botón «Cotizar de nuevo». Se probó localmente en Chromium móvil el despliegue de 27 marcas, 10 modelos de Nissan, ausencia de scroll horizontal y el estado de éxito con reenvío disponible.

Las solicitudes de la web se muestran en Workshop → Cotizaciones con los datos de vehículo y servicio, fecha y estados Nueva/Vista/Vehículo creado. `viewedAt` y `viewedById` son aditivos y solo Owner/Admin puede marcar Vista o convertir a vehículo; el rol operativo puede leer la bandeja sin precios ni controles financieros. Workshop → Contactos reúne clientes y prospectos del CRM de la misma organización, con búsqueda y vehículos vinculados, accesible al rol operativo. El usuario de Taller Wolf veía solo Órdenes y Vehículos porque su rol no estaba entre Owner/Admin/Super Admin; la vista de importes sigue restringida. El correo mostrado en el saludo se debía a que el campo de nombre de esa cuenta contenía el correo; el usuario corrigió el dato y no se cambió el dashboard. Falta probar estos cambios en TEST real.

Impresión para mecánicos: en Workshop → Cotizaciones, Agente y Manager pueden abrir el PDF de cliente de una cotización ya emitida (con folio). La ruta PDF valida organización, módulo y rol en backend y solo selecciona precios de venta; no selecciona costo ni utilidad. Emitir el folio, editar precios y aprobar la cotización continúan reservados a Owner/Admin. Un usuario Viewer no puede abrir ese PDF. La solicitud web inicial no tiene PDF: el administrador debe completar el vehículo y emitir una cotización primero.

Diseño de cotización de Taller Wolf: se añadió una plantilla de PDF específica de su organización, con cabecera negro/rojo, el logo limpio en el encabezado, marca de agua derivada de ese mismo logo, bloques de vehículo/cliente/servicio, tabla de importes netos y total con IVA resaltado. El nombre del archivo sigue `cotizacion-servicio-marca-modelo-año-tallerwolf.pdf`. Se validó visualmente un PDF de muestra y se agregaron pruebas para el título, el nombre y texto largo repartido entre páginas. El módulo Workshop cambió sus acentos propios de verde/azul a rojo; los estados semánticos de dinero conservan verde/rojo. Falta validar en TEST con una cotización real del taller y confirmar el diseño con el cliente.

Prueba real de la web privada (26 nov 2026): `test.tallerwolf.com` ya tiene DNS, TLS y autenticación HTTP. El usuario envió una solicitud: el CRM de TEST creó el Lead, pero el navegador mostró un error genérico y la ficha de CRM no enseñaba vehículo, kilometraje ni servicio. Los datos se guardan juntos en `WorkshopLeadRequest` y se ven en Workshop → Vehículos → Solicitudes de la landing. Se añadió también su resumen a la ficha del Lead, con filtro de organización y entitlement WORKSHOP. El formulario ahora valida la longitud de la falla, comprueba el JSON de confirmación, repite como máximo una vez con el mismo `requestKey` si se pierde la respuesta y distingue un rechazo confirmado de un envío incierto. Falta repetir la prueba real tras actualizar TEST y confirmar la respuesta del navegador. Los registros muestran un POST 307 y luego otro POST 200; la causa exacta del 307 aún no está confirmada. No reenviar solicitudes de TEST sin comprobar antes si ya se guardaron.

Actualización del sitio v8: se importó el ZIP entregado por el cliente en `sites/taller-wolf/v8/`, con el generador en `sites/taller-wolf/herramientas/`. El formulario envía al endpoint de Workshop, que crea Lead y solicitud en CRM de forma idempotente; conserva WhatsApp como alternativa. Se añadieron textos bilingües y la casilla separada y opcional para recordatorios, cuya preferencia se guarda en el Lead sin iniciar ningún envío. El sitio ya se publicó con contraseña en `test.tallerwolf.com`; no se ha publicado en `tallerwolf.com`. El aviso de privacidad aún necesita confirmación de nombre legal y contacto antes de la apertura pública.

Publicación en test: `test.tallerwolf.com` y `tallerwolf.com` resuelven al VPS. El sitio de test exige usuario/contraseña HTTP y el script `deploy/test/configure-wolf-site.sh` verificó DNS, organización, entitlement, contraseña y configuración antes de arrancarlo. `tallerwolf.com` aún devuelve 503 porque no tiene servicio público configurado; los PR #191 y #201 tampoco están fusionados a `main`. La ruta antigua `/taller-wolf` en ReymenApp redirige al dominio v8 configurado. La CI de la versión anterior del PR #201 pasó lint, tipos, integración, build y las cinco suites E2E.

Validación local de v8: las nueve páginas cargaron en Chromium a 360 px sin errores de JavaScript ni scroll horizontal. Se corrigió una colisión de la variable `input` entre formulario y chatbot heredada del ZIP que impedía validar campos. La última revisión móvil a 390 px muestra seis servicios en el inicio, acceso rápido a cuatro de ellos, botón rojo de cotización, y marca/modelo con búsqueda. El formulario aceptó placas y kilometraje vacíos y envió ambos como `null`; la búsqueda de Nissan ofreció diez modelos. Una simulación de pérdida de respuesta hizo dos POST con el mismo `requestKey` y mostró confirmación tras el segundo. En PostgreSQL desechable pasaron 13 pruebas de integración de Workshop, incluida la nueva prueba de solicitud sin placas/km y la obligación de completarlos al convertirla en vehículo. Typecheck, lint de archivos modificados, validación del esquema Prisma y sintaxis JavaScript pasaron. Falta repetir el flujo real en TEST después de actualizar la rama.

Recomendaciones de mantenimiento: la ficha del vehículo ya muestra al mecánico una revisión general seis meses después de la última orden entregada, y el próximo servicio por fecha o kilometraje que se haya registrado. Es una sugerencia interna basada en hechos, sin mensaje automático. Falta un historial estructurado de trabajos por tipo, reglas configurables, deduplicación persistente por evento y entrega a n8n con consentimiento vigente, opt-out, control de reintentos y auditoría. La casilla de la web no convierte automáticamente al Lead en contacto autorizable.

Interfaz operativa: la lista de órdenes ahora identifica vehículo y cliente, enlaza al historial y presenta la tarea actual como cuatro pasos cortos. Recepción/diagnóstico tienen etiquetas visibles y el checklist queda en una sección desplegable. El mecánico no recibe controles financieros. Falta probar esta secuencia con personal del taller y simplificar las pantallas de creación de cotizaciones, refacciones y compras a partir de esa observación.

Costo de refacciones: se registra el costo real de cada compra y el precio de venta por separado; la utilidad de la cotización sigue siendo **estimada** porque el costo de salida de inventario puede provenir del costo anotado en la cotización. Falta una conciliación de costo por lote o costo promedio y un indicador de utilidad final por orden antes de presentarlo como ganancia real.

El archivo `public/taller-wolf-logo-limpio.png` se incorporó a partir de la imagen que el usuario adjuntó en el chat, con limpieza y remuestreo. Antes de publicar la landing, Taller Wolf debe confirmar visualmente que esta versión respeta su marca; no se presentó como archivo maestro original.

Implementado en la rama: especificación y auditoría, modelos y cinco migraciones aditivas, registro de `WORKSHOP`, navegación bilingüe, portal protegido, vehículos del CRM, cotizaciones con cálculo neto/IVA y folio transaccional, PDF de cotización sin costos, aprobación y conversión única a orden, recepción y fotos privadas, estados básicos de la orden, inventario derivado de movimientos, compras, caja, pagos, crédito explícito, entrega y panel con cifras de la base. También hay historial paginado por vehículo, PDF de orden sin costos, registro de solicitud de factura y edición de vigencia, garantía y próximo servicio. La landing bilingüe de Taller Wolf y su formulario de Lead están implementados con publicación bloqueada por configuración y logotipo. El cuarto incremento registra líneas adicionales solo con autorización anotada, suma su importe al saldo y descuenta las refacciones inmediatamente si la reparación ya comenzó. El quinto agrega catálogo editable de servicios. Para nuevas organizaciones precarga once conceptos provisionales sin precio ni costo, alineados con v8; los talleres que ya tienen catálogo pueden añadir manualmente los dos nuevos sin sobrescribir sus datos.

Verificación: la CI del segundo incremento pasó con sus suites E2E. Para el tercero pasaron 22 pruebas focalizadas con PostgreSQL desechable, incluidas PDF de orden, solicitud de factura, cobro de crédito tras entrega, solicitud pública idempotente, conversión a cliente/vehículo y organización cruzada. El cuarto incremento pasó 22 pruebas focalizadas, incluidas las negativas de rol y organización para líneas adicionales; typecheck, lint de los archivos editados y compilación de producción pasaron. El quinto pasó 21 pruebas de Talleres y módulos, 10 pruebas de planes y 20 pruebas finales de Talleres y módulos, incluidas precarga, reactivación y aislamiento del catálogo. Typecheck, lint de archivos editados y compilación de producción pasaron. Después pasaron 13 pruebas de integración, incluidas negativas de stock, compras, pagos y órdenes entre organizaciones y un reintento simultáneo de línea adicional. Las cinco migraciones se aplicaron solo a una base desechable y la diferencia entre esquema y base fue nula. Falta verificar la CI del último incremento. No se han aplicado migraciones a una base real.

Pendiente para el MVP: archivo verificable del logotipo limpio; validación de la landing en navegador, aceptación de extremo a extremo y revisión independiente de seguridad. La revisión manual detectó y corrigió el enlace de un teléfono público no verificado con clientes y conversaciones existentes y limitó el tamaño de la carga multipart antes de parsearla. El escaneo formal no estuvo disponible en este entorno. Los datos de próximo servicio ya se capturan; los recordatorios automáticos por WhatsApp pertenecen a la fase siguiente según la especificación. No hay cobro de Taller Wolf configurado.

El listado de criterios está en [TASKS.md](./TASKS.md). No se declara el MVP aprobado mientras haya pendientes de ese listado.

Incremento de cotizaciones y búsqueda (27 nov 2026, rama `codex/workshop-wolf-site-crm`, pendiente de actualizar TEST): la cabecera de Workshop vuelve al gradiente azul de Realty con texto claro. Las pestañas principales usan texto neutro y subrayado rojo, con menú Más para alcanzar las nueve secciones a 390 px; el estado Nueva conserva verde y Vista usa azul. La lista de solicitudes separa sus tarjetas, muestra tiempo relativo y ofrece Cotizar, WhatsApp y Descartar. Cotizar abre una pantalla independiente, prepara el cliente/vehículo con confirmación de identidad y rellena el servicio; un borrador enlazado retira la solicitud de Por atender. El contador muestra solo solicitudes sin cotización ni descarte. Mis cotizaciones incluye los seis filtros del enum existente y paginación. Se añadieron filtros de texto, cliente, vehículo y fechas de calendario sin límite temporal a cotizaciones, solicitudes, contactos, órdenes, vehículos, compras y caja; inventario filtra por SKU/nombre y fecha de alta. La opción de revisar y fusionar duplicados ahora también es visible desde Clientes del CRM. VIN, placas y kilometraje son opcionales al crear vehículo; emitir PDF con folio sigue requiriéndolos.

**Discrepancia con el prompt:** el modelo anterior no tenía relación entre solicitud y cotización ni descarte persistente. Se añadieron solo `WorkshopQuote.requestId` único y `WorkshopLeadRequest.discardedAt/discardedById`, mediante migración aditiva; no se cambiaron estados ni importes. No se eliminaron registros. El flujo de cliente/vehículo detecta un Lead archivado tras fusión y resuelve un único Lead activo con el mismo teléfono y organización, previa confirmación de identidad. Si hay más de un candidato, pide revisión en CRM para evitar una asociación errónea. El personal operativo conserva su límite de permisos: puede ver solicitudes, estados, totales de venta y PDFs emitidos, pero no crear cotizaciones con precios ni ver costos, utilidad o acciones financieras.

Verificación local de este incremento: `npm run typecheck`, ESLint de los archivos editados y 3 pruebas unitarias focalizadas pasaron. La integración con PostgreSQL y el recorrido en navegador TEST siguen pendientes de CI y actualización de TEST; las cifras de las 2 solicitudes existentes deben verificarse allí, sin crear datos de prueba en la base real. El código no se ha desplegado en producción.

Cambio de diseño y fiscalidad solicitado el 27 nov 2026: se conservan cuatro pestañas superiores visibles y Más, con letras blancas y solo la línea activa roja. Las solicitudes web sin cotizar ni descartar se ordenan de la más antigua a la más nueva, muestran origen Web y tiempo normal/ámbar/rojo según menos de 1 h, 1–4 h y más de 4 h; toda su zona de resumen abre detalle. Los botones principales del módulo ahora son del mismo azul. Mis cotizaciones muestra total, con/sin IVA y vigencia relativa; la fila aprobada expone Ver PDF y Convertir a orden. El formulario de borrador avisa si faltan placas, VIN o kilometraje, sin bloquear el guardado.

Se agregó `WorkshopQuote.incluyeIva` con valor por defecto `true` para que las cotizaciones antiguas conserven el 16 %. La calculadora deja IVA e IVA por línea en cero cuando se desactiva, mantiene precios y costos netos y utilidad neta, y la orden conserva la elección para líneas adicionales y PDF. Los PDFs de cotización y orden omiten la línea de IVA en ese caso y dicen «Total sin IVA». Se advierte si la cotización va sin IVA y un cliente pidió factura; la advertencia no bloquea. La tasa del modo con IVA permanece en 16 %. La nueva migración es aditiva y no modifica planes ni otros módulos.

La CI del commit anterior falló solo porque faltaban seis traducciones de mensajes nuevos de Workshop; pasaron 1886 pruebas, incluidas las 13 de integración de Workshop. Se añadieron esas traducciones y el test local de mensajes pasa. Falta CI del nuevo commit con IVA y prueba de integración que verifica cotización, conversión y línea adicional sin IVA. No actualizar TEST hasta que esa CI pase.

El interruptor Incluye IVA también se muestra en la ficha de cada borrador sin folio para Owner/Admin. Al cambiarlo, el servidor bloquea la cotización, recalcula cada línea y los totales en una transacción, registra auditoría y actualiza la vista. Una vez emitido el folio, queda bloqueado para preservar la oferta enviada. El rol operativo y otras organizaciones no pueden modificarlo.

Validación local del 27 nov 2026: se aplicaron las 110 migraciones a una base PostgreSQL 16 desechable, `prisma migrate status` confirmó que estaba al día y las 14 pruebas de `workshop.integration.test.ts` pasaron. La prueba nueva cubre IVA apagado, cambio reversible del interruptor antes del folio, rechazo después del folio, límites por rol y organización, conversión a orden y línea adicional sin IVA. Se corrigió una expectativa antigua del test de folios que dependía del orden de las pruebas; ahora comprueba formato e idempotencia. El contenedor local se detuvo al finalizar. La verificación en las dos solicitudes reales de TEST sigue pendiente de desplegar este PR y recorrer el navegador; no se insertaron datos ficticios allí.

## Diseño de Workshop alineado con Real Estate

Workshop usa el estilo de encabezado, indicadores, tarjetas, pestañas y filtros de Real Estate. El acento del módulo es rojo, los botones operativos siguen azules y «Nueva» conserva su color de estado. Los periodos Hoy, 7 días, 30 días, Mes y Rango usan la zona horaria de la organización. El rango personalizado y los filtros de texto, cliente, vehículo y estado se conservan en la URL. La vista inicial conserva el historial completo y el saldo de caja sigue representando el acumulado.

Los filtros navegan con Next.js y Workshop usa el mismo indicador de carga que Real Estate. La bandeja sin filtros reaprovecha el contador de pendientes. Órdenes carga los saldos autorizados en la consulta de la lista y consulta el catálogo en paralelo. Estas son reducciones de consultas verificables en el código. La latencia percibida en el VPS se valida en TEST.

## Validación de estados de órdenes

El servidor comprueba el destino de cada avance y verifica su estado previo dentro de la transacción. La entrega conserva sus validaciones de fotos, saldo y crédito. Las 33 pruebas focalizadas de Workshop pasaron con PostgreSQL desechable. La regresión cubre entradas inválidas, falta de evidencia, permisos por rol y organización, y el avance permitido para el mecánico.

## Saneamiento de copias para TEST

El clon prepara y valida la base candidata antes de sustituir la activa. El saneador reemplaza fotos, referencias de vehículos y texto de Workshop, limpia metadatos y notas de contactos relacionados y conserva folios, montos y vínculos. Solo las cuentas activas indicadas en `TEST_CLONE_LOGIN_ALLOWLIST` quedan habilitadas en un clon nuevo. La base anterior se conserva para recuperación. Pasaron 18 pruebas de saneamiento e integración de Workshop con PostgreSQL desechable, lint, tipos y la comprobación de sintaxis de Bash. La guía de TEST explica la lista de cuentas y la conservación de bases anteriores.

## Solicitudes, fotos y aviso de privacidad

El sitio privado de Wolf conserva la IP del visitante cuando la petición llega del proxy de entrada identificado en Docker. El formulario limita a 6 solicitudes por visitante y 120 por organización por hora, y muestra un aviso bilingüe al recibir 429. Las fotos verifican orden, organización y fase antes de procesar el archivo. Se limitan a 30 por orden, 1,000 por organización y 60 intentos por usuario por hora. Cada JPEG nuevo puede ocupar hasta 2 MiB una vez normalizado. El servidor registra rechazos por cuota sin guardar imágenes ni datos del cliente en el log. La cuota se comprueba dentro de la transacción para evitar que dos cargas simultáneas superen el límite.

El aviso ES/EN conserva la marca de borrador. Propone 90 días para solicitudes sin orden y 12 meses desde la entrega para fotos, sujetos a confirmación y a los plazos de garantía o legales que correspondan (esos plazos se retiraron del aviso el 19 dic 2026). Quedan pendientes la confirmación de identidad, un correo controlado por Taller Wolf y la política de retención. Los datos existentes se conservan. La retención propuesta no aplica borrado automático.

Pasaron 39 pruebas focalizadas de Workshop y saneamiento con PostgreSQL desechable, lint y typecheck. La prueba local de Nginx confirmó dos IP distintas a través de la cadena de proxy. Se debe comprobar en el VPS que su proxy de entrada identifica al visitante. Después de actualizar la app de TEST, iniciar `deploy/test/refresh-wolf-site.sh` en el mismo bloque para recargar el sitio privado con el proxy resuelto. Si el contenedor de entrada cambia de IP, volver a ejecutar la recarga.

## Panel operativo de Workshop · 30 de noviembre de 2026

El panel abre en Hoy (zona horaria del taller). Cada indicador lleva a su lista filtrada. El balance es histórico y el reporte de ingresos suma todos los movimientos que coinciden con sus filtros. La gráfica tiene un periodo independiente y agrupa ingresos por hora o día local. Registrar ingreso abre las órdenes por cobrar; registrar gasto abre una compra marcada como pagada. Los accesos conservan los permisos y las validaciones de esos flujos. Validado localmente con PostgreSQL y Chromium; pendiente de revisión en el VPS de TEST.

## Flujo guiado del piloto · 30 de noviembre de 2026

El Panel prioriza solicitudes por atender (misma consulta que el contador de navegación), entregas y alertas independientemente del periodo de ingresos. El buscador lleva a vehículos por placa, modelo, color, nombre o teléfono. La gráfica sin cuadrícula aparece cuando hay movimientos. La guía inicial se basa en apertura de caja, servicio con precio y primera cotización. La práctica local usa estado del navegador y ejemplos aislados.

La captura avanza por vehículo, servicio y precio a una pantalla de envío. Las plantillas toman el precio y costo netos del catálogo de la organización. El enlace de WhatsApp prepara conceptos, folio, importe y solicitud de autorización. Tras enviar y recibir la respuesta, el taller registra envío y aprobación. Marcar como pagada requiere confirmar saldo y medio de pago; conversión y liquidación son una transacción, con bloqueo y clave de idempotencia. La caja puede abrirse y cerrarse sin crear ingresos o egresos.

El rol AGENT toma órdenes disponibles y ve sus trabajos abiertos, incluyendo arrastres de días anteriores. La recepción, avance, entrega y acceso a fotos requieren asignación. Se alerta por vencimientos en las próximas 48 horas, órdenes listas hace más de 48 horas y caja abierta desde un día anterior en la zona del taller. La migración recupera fechas históricas de lista para entregar cuando existe evidencia de auditoría.

Verificación local con PostgreSQL desechable y navegador móvil autenticado: flujo de plantilla a pago, apertura y cierre, demo aislada y confirmaciones concurrentes de un mismo cobro. Pendiente recorrido en TEST con el personal del taller.

## Anticipos y cobro por confirmar

Desde una cotización aprobada, Caja puede registrar un anticipo por el importe recibido. La conversión a orden y el movimiento se guardan juntos. Las etapas previas a reparación clasifican el ingreso como anticipo. Un abono posterior disminuye el mismo saldo; el estado Pagada aparece al liquidarlo.

El mecánico puede reportar un pago en una orden asignada. Ve el estado de sus avisos. Un administrador revisa importe, método y remitente en el panel. La confirmación contabiliza el dinero con la fecha del aviso, vincula el ingreso al aviso y conserva la identidad de quien lo confirmó. Descartar un aviso conserva el historial. Mientras hay avisos pendientes, se deben revisar antes de registrar directamente otro cobro de esa orden.

Las órdenes listas con saldo generan aviso a partir de 24 horas de la fecha de lista registrada. Se puede aplazar 24 horas. El panel reúne cobro y recogida tardía en una tarjeta por orden y se actualiza mientras está visible. La revisión de cancelación permite consultar conceptos, diagnóstico, movimientos de inventario, pagos y saldo; decidir el tratamiento de una cancelación o devolución es una operación separada. Aviso interno en Workshop, sin mensajería externa.

## Guía de uso integrada

Workshop incorpora una pestaña Guía de uso, disponible para administración y mecánicos. Explica recepción, cotización, aprobación, reparación, anticipos, confirmación de caja y entrega. Incluye instrucciones por apartado, problemas habituales y enlaces a las pantallas permitidas. El contenido está disponible en español e inglés, con temas desplegables y pasos numerados para leer desde celular. Validado a 390 px con los temas abiertos para ambos idiomas y perfiles.

## Edición, revisión, cancelación y devolución

Administración puede editar un borrador sin folio usando la captura existente. Se valida la versión y se recalculan precios netos, IVA y utilidad. Cotizaciones emitidas se copian a una revisión editable que requiere aprobación propia. Cancelar una cotización sin orden registra motivo, fecha y estado Rechazada.

La orden expone historial de pagos, devolución y cancelación. Una devolución registra egreso con motivo y medio, reduce pagos netos y restaura el saldo por cobrar. Cancelar requiere confirmar el importe acordado que conserva el taller (hasta los pagos recibidos), la devolución realmente realizada y las cantidades de piezas que regresan físicamente al inventario. El saldo pendiente se condona. Cualquier cobro adicional se registra antes del cierre. Se conservan movimientos originales, motivo y auditoría. Órdenes entregadas o canceladas quedan cerradas. La migración es aditiva.

La guía contiene instrucciones de corrección para el administrador. Las pruebas con base desechable cubren borrador y revisión, versiones obsoletas, devolución concurrente, cancelación concurrente con piezas, dinero, permisos y aislamiento por organización.

## Adaptación del diseño web de Muse a v8

La portada del PR #203 se había modificado en la raíz antigua. Su diseño se trasladó al generador activo de v8: WOLF plateado, servicios con iconos, selector de necesidades, garantías, cuatro pasos con ejemplo de conversación y cierre rojo. Se conserva el catálogo actual de once servicios y el visor 3D. Los nuevos textos están traducidos al inglés. El selector prepara el servicio en el formulario conectado al CRM. La preferencia inicial es oscura y se conserva la elección de tema guardada.

## Diseño v4 de Claude integrado en TEST

La fuente del PR #204 se trasladó a la portada v8 con las imágenes y animaciones del video, formato centrado de 560 px, servicios, selector de necesidades, pasos, chat ilustrativo, garantía, ubicación y cierre rojo. El formulario de la portada se reutiliza desde la página Cotizar generada, con conexión al CRM, datos opcionales y ES/EN. Se mantienen mapa por consentimiento, catálogo completo y visor 3D desplegable. Los identificadores y el CSS del diseño se aislaron de las interacciones compartidas de v8.

## Portada adaptable y fotos por servicio

La portada v4 aprovecha hasta 1240 px en escritorio, con distribución amplia de servicios, pasos, ubicación, formulario y cierre. Conserva el formato móvil bajo 768 px. El selector de necesidades cambia imagen, descripción y enlace del servicio. Frenos mantiene el cuadro del video; afinación, diagnóstico y suspensión reutilizan sus ilustraciones del catálogo. Verificado en 390, 768, 1440 y 1920 px.

## Acceso público a la web de prueba y entrada de portada

Por petición del usuario, la web de Taller Wolf deja de solicitar autenticación básica. El contenedor estático y los scripts de configuración/recarga ya no requieren el archivo de contraseñas. La autenticación de la aplicación continúa siendo independiente. Se retiran las capas recortadas de la portada que causaban superposiciones al recargar. La imagen entra completa con zoom, desenfoque y transición a foco. La animación independiente de la marca requiere un fondo limpio y una capa transparente; se añadió un prompt para obtener esos recursos en 16:9.

Validación local: Nginx acepta la configuración y entrega HTTP 200 sin desafío de autenticación. Playwright comprueba la portada en 390×844, 1366×768, 1600×900 y 1920×1080, sin desbordamiento horizontal y con una sola imagen sin máscaras durante la entrada. Las dos últimas resoluciones se verificaron aislando el visor 3D para comprobar la composición; no se valida aquí el visor ni el envío al backend del VPS. Scripts de despliegue pasan `bash -n` y el diff pasa la revisión de espacios.

## Portada panorámica del motor — 3 de diciembre de 2026

Se compararon las dos entregas de fondo del usuario, ambas PNG de 1672×941 aunque los nombres no tenían extensión. Se seleccionó «Motor de alto rendimiento en taller oscuro2» por el detalle del cofre. El original se conserva en `sites/taller-wolf/v8/assets/hero/wolf-engine-source.png`; la web utiliza `wolf-engine.webp` (188,958 bytes) y precarga ese recurso. No se utiliza la composición con marca incrustada para evitar duplicarla al animar.

El fondo y la marca son elementos separados. Se reutiliza el logo oficial existente en el repo, `taller-wolf-logo-limpio.png`, con composición CSS screen para su fondo negro; no se afirma que este archivo sea RGBA. Los adjuntos inline con rutas Windows no se recibieron como archivos accesibles en el entorno. La entrada anima fondo, marca y texto de manera independiente, sin dividir la imagen en recortes. Escritorio tiene portada 16:9 y móvil un encuadre vertical con degradado para los botones y textos. Se respeta reducción de movimiento. El generador sigue siendo la fuente HTML y no se cambia el formulario, CRM, servicios ni permisos.

Validación: Playwright pasó en 320×740, 390×844, 768×1024, 900×600, 1366×768, 1600×900 y 1920×1080. Sin desbordamiento durante la entrada, una sola marca, fondo cargado, ratio 16:9 en escritorio y animaciones desactivadas bajo reducción de movimiento. Se comprobaron ES/EN, el destino del botón Cotizar y WhatsApp y la presencia del formulario. Visor 3D aislado para estas pruebas visuales; envío al CRM no probado contra VPS en esta revisión. Se inspeccionaron capturas móvil y escritorio.

## Tarjeta de lealtad Taller Wolf

Se reutiliza el módulo LOYALTY existente, sin duplicar socios ni programas dentro de Workshop. La identidad se resuelve únicamente para el slug exacto `taller-wolf`: valores visuales predeterminados negro/rojo, icono auto, logo oficial y datos públicos confirmados (dirección, WhatsApp y horario). Aparece en inscripción, tarjeta personal y vista previa administrativa. Se conservan personalizaciones guardadas y se ofrece «Aplicar diseño Wolf» para cambiarlas explícitamente sin tocar reglas. Wallet toma la misma paleta; Google y Apple disponen del logo local oficial. La disponibilidad de Wallet sigue dependiendo de credenciales válidas.

Configuración: habilitar LOYALTY mediante la administración existente si aún no está habilitado; entrar en Lealtad → Programa como administrador. Los nuevos programas de Wolf se presentan pausados y con objetivo 0 inválido hasta que el administrador defina visitas y beneficio. No se inventan descuentos ni servicios gratis; tampoco se activa automáticamente el programa ni se vinculan reparaciones como visitas. Se preguntó al usuario qué beneficio y criterio desea. No se accedió ni modificó la base del VPS.

Verificación local: 15 pruebas de identidad, contraste y proveedores Wallet pasaron. La identidad exacta por tenant y la conservación de personalizaciones tienen cobertura específica. Pendiente comprobar el alta real del programa en TEST con reglas aprobadas y credenciales Wallet si se desea usar esos proveedores.

El usuario definió tres beneficios, todos a 10 visitas: 10% de descuento, cambio de aceite gratis y cambio de balatas al 50%. Se agregaron las tres plantillas seleccionables a Lealtad → Programa para Wolf. El beneficio de balatas se representa como CUSTOM para que el 50% no se aplique indiscriminadamente a cualquier venta en POS; su canje se verifica contra el servicio. No se inventaron vigencias, límites por vehículo, aceite incluido ni precios. Cada plantilla rellena el formulario; cada programa debe guardarse por separado y su activación se hace desde los controles existentes. No se crearon registros en la base del VPS. Se preparó captura comparativa renderizada con el componente real LoyaltyCardFace, 0/10 visitas, sin socios ni QR ficticios. Typecheck y lint focalizado pasaron.

## TEST: el formulario de la web llegaba también a producción — 3 de diciembre de 2026

Revisión en vivo de `test.tallerwolf.com` (sirve exactamente `ccfb832`, sin contraseña). Doce envíos de prueba sin datos a `/api/workshop/public/inquiries`: seis respondieron desde la app de TEST (400 de validación, cookie de `apptest.reymen.mx`) y seis desde **producción** (307 a `https://app.reymen.mx/login`). Causa: `docker/nginx.wolf-site.conf` apuntaba a `http://app:3000`, y en la red compartida `proxy-net` el alias `app` lo tienen la app de TEST y la de producción; Nginx alternaba entre ambas. Hoy producción no tiene esa ruta pública y no guardó datos, pero la mitad de los envíos reales de TEST fallaba y, si producción activara Workshop, la web de prueba escribiría en producción.

Corrección: `proxy_pass http://reymen-test-app:3000` (nombre único del contenedor de TEST). `nginx -t` pasa con la plantilla. También se corrigió el lint de `herramientas/home-v4.js` que dejaba el CI en rojo desde `d8aa80f`. Aplicar en el VPS con `deploy/test/refresh-wolf-site.sh` y repetir la prueba: los doce envíos deben responder desde `apptest.reymen.mx`.

## Portada centrada con láser y sin lag — 3 de diciembre de 2026

Petición de Lance (video de la portada en su PC): la página se sentía lenta. Causas encontradas en la portada:
- Cada visita descargaba e iniciaba el visor 3D aunque estuviera cerrado: `three.module.min.js` (690 KB) y `auto/airtsel.glb` (4.1 MB), con WebGL. Ahora `home-v4.js` lo carga solo al abrir «Explorar el auto 3D».
- Efectos que se repintaban sin parar: la mezcla `screen` del logo sobre un fondo con zoom infinito, la página entera entrando con `filter: blur`, bloques que se desenfocaban al bajar, sombras de botones y escudo animadas y el encabezado con `backdrop-filter`. Todos se reemplazaron por animaciones de `opacity` y `transform`, o se dejaron estáticos.
- El scroll leía la altura de la portada en cada evento; ahora se lee al cambiar el tamaño de la ventana y el encabezado se actualiza una vez por cuadro.

Imágenes: el fondo baja de 189 KB a 98 KB (más una versión de 960 px de 46 KB para celular). El logo pasa de PNG con fondo negro (294 KB) a WebP con transparencia real (106 KB), en `assets/hero/wolf-mark.webp`.

Diseño: lobo, texto y botones en el centro exacto. La entrada es suave: el fondo aparece desde negro, luego el lobo, después un láser rojo cruza WOLF de izquierda a derecha y al final entran los botones. El láser se queda encendido con un destello que lo recorre. Se reinicia al recargar o al volver a la portada desde otra página. Respeta la reducción de movimiento.

Validación con Playwright en 1366×768, 1920×1080 y 390×844:
- logo centrado en el eje horizontal;
- láser a menos de 0.1 px de la mitad de WOLF;
- sin desbordamiento horizontal;
- sin errores de consola;
- cero descargas del 3D al cargar.

No se midió en la PC de Lance ni en una PC económica.

## Utilidad real por orden — 3 de diciembre de 2026

`src/lib/workshop/profit.ts` calcula, por orden:
- **Refacciones:** se toman de los movimientos de inventario (salidas menos devoluciones), valuadas al **costo promedio ponderado de las compras registradas hasta la fecha de salida**. Ya no se usa el costo estimado de la cotización. Si una refacción salió sin ninguna compra previa, se usa el costo de la línea o del catálogo y se avisa.
- **Mano de obra y servicios:** no tienen un costo real registrado, así que se usa el costo capturado en la línea y se avisa cuando falta.
- **Órdenes canceladas:** solo cuentan el importe acordado.

En la pestaña Órdenes, dueño y administradores ven «Utilidad real» frente a la estimada, con el desglose. Los mecánicos no lo ven: el dato sigue la misma regla `canManageFinancials`.

Pruebas: `profit.test.ts` (4 casos: promedio por fecha, real contra estimada, devoluciones y avisos, cancelación). `tsc` sin errores. No se probó contra una base con órdenes reales.

Pendiente: la utilidad real no incluye costos indirectos (renta, sueldos) ni un costo real de la mano de obra.

## Compartir antes y después — 3 de diciembre de 2026

En cada orden con fotos, dueño y administración tienen «Compartir antes y después»:
1. Eligen hasta 8 fotos de recepción, proceso o entrega y agregan una descripción breve (máximo 160 caracteres).
2. Eligen el idioma del documento.
3. Generan un PDF.

El PDF lleva logo y marca (los de Taller Wolf cuando la organización es la de `WORKSHOP_WOLF_ORG_ID`; en otro taller, su nombre), folio, vehículo, placas, servicio, fecha y las fotos con etiquetas ANTES / PROCESO / DESPUÉS. Se puede revisar, descargar o compartir:
- En el celular se usa el menú de compartir del sistema, que incluye WhatsApp.
- En computadora se descarga el PDF y se abre WhatsApp para adjuntarlo.

El envío automático sigue sujeto a la integración de WhatsApp.

Seguridad: `POST /api/workshop/orders/[id]/before-after`
- exige el mismo origen y un rol de finanzas;
- valida que cada foto pertenezca a esa orden y organización;
- limita a 30 documentos por hora;
- no guarda el PDF ni expone costos o teléfono.

Las fotos originales siguen privadas.

Pruebas: `before-after-pdf.test.ts` (paginación, límites, fotos verticales y caracteres fuera de la fuente). Además se agregaron casos a `workshop.integration.test.ts`:
- PDF válido para el dueño;
- 403 sin origen;
- 400 con fotos duplicadas;
- 404 con una foto ajena;
- rechazo a un mecánico y a otra organización;
- utilidad real con aislamiento por organización.

Resultado: 23/23 en PostgreSQL local.

## Recordatorios de mantenimiento con consentimiento — 3 de diciembre de 2026

**Datos.** Migración `20261216090000_workshop_maintenance_reminders` con dos tablas:
- `WorkshopReminderConsent`: un permiso por cliente, con origen `web`, `staff` u `optout`, versión del texto y fechas;
- `WorkshopReminderLog`: bitácora con una clave única por organización.

**Consentimiento.**
- Al vincular una solicitud web, la casilla opcional «recordatorios de mantenimiento» se vuelve permiso del cliente. No reactiva una baja previa.
- En el historial del vehículo, dueño y administración pueden activar el permiso (confirmando que el cliente aceptó) o desactivarlo, y ven los últimos 5 recordatorios.

**Entrega con n8n.** Usa el blueprint genérico 02 y sigue el principio de las citas: la plataforma decide y n8n envía.
- `GET /api/v1/workshop/maintenance-reminders/due`: exige `X-Api-Key` con la llave de la organización; no acepta la sesión del navegador porque devuelve teléfonos.
- `POST /api/webhooks/n8n/workshop-reminder-ack`: acuse firmado e idempotente.
- `POST /api/webhooks/n8n/workshop-consent-revoke`: baja por «BAJA» o «STOP».

Las reglas de vencimiento salen de `recommendations.ts`: revisión a 6 meses de la última entrega, y fecha o km de próximo servicio. Solo se consideran los vencimientos de los últimos 30 días, para no mandar el historial atrasado.

**Pruebas.** `maintenance-reminders.integration.test.ts` (4 casos) cubre:
- sin permiso no hay recordatorios y con permiso sale el contrato;
- la llave debe ser la propia de la organización;
- un fallo se reofrece como `:r1`, un envío no se repite y el acuse es idempotente;
- firma vieja, ajena o de otra organización;
- la baja aplica solo en su organización.

Suite de Workshop: 61/61. `tsc` y lint sin errores.

**Sin probar:** el envío real por WhatsApp (requiere una plantilla aprobada en Meta y el número del taller). El texto de la casilla de consentimiento y el aviso de privacidad deben confirmarse con el taller antes de activar el envío.

## Cierre con el logo sin fondo y fuera el auto 3D — 3 de diciembre de 2026

A petición de Lance, el cierre rojo («¿Tu auto ya necesita servicio?») deja de usar `video-v4/cierre-wolf.jpg`, que traía su fondo oscuro pegado. Ahora usa el logo oficial con transparencia (`assets/hero/wolf-mark.webp`): solo el lobo, WOLF y «Mecánica que te respalda».

Se quitó el auto 3D de la portada. También se borraron `car3d.js`, `assets/auto/airtsel.glb` (4.1 MB) y `assets/vendor/` (three.js), porque ninguna página los usa; siguen en el historial de Git por si se retoman.

Validado con Playwright en 1366 px y 390 px: cierre sin recuadro, sin errores de consola y sin desbordamiento horizontal.

## Auditoría, optimización y seguridad — 3 de diciembre de 2026

Informe completo en `docs/workshop/AUDITORIA_2026-12-03.md`.

Corregido:
- escritura entre organizaciones al editar una cotización con un `requestId` ajeno, con prueba de regresión;
- limitador del formulario reforzado (IPv6 /64, reintentos, límite por teléfono, cubeta sin IP y `limit_req` en nginx);
- noindex en TEST;
- CSP más estricta y fuente propia;
- web 4 a 5 veces más ligera;
- existencias con SUM en la base;
- miniaturas de fotos;
- índices por fecha;
- auditoría de devoluciones.

Quedan pendientes: captcha si hay abuso, alcance de PDF para mecánicos, actualización de dependencias de la plataforma, prefijo y año de folio, y legales.

## VIN opcional, orden con formato Wolf, contraste y aviso de privacidad — 3 de diciembre de 2026

**VIN opcional.** Ya no se exige para emitir el folio, convertir a orden ni pasar a diagnóstico. Los PDF muestran «VIN: —» cuando falta. Siguen siendo obligatorios nombre, teléfono, placas y kilometraje. También se actualizaron los textos de la guía y de la vinculación de solicitudes.

**Orden de trabajo con el formato de Taller Wolf.** `buildWolfOrderPdf` reutiliza el diseño de la cotización (logo, rojo y negro, marca de agua). Muestra estado, fecha de entrega, factura solicitada, garantía desde la entrega y la firma «Recibo mi vehículo de conformidad». La ruta `/api/workshop/orders/[id]/pdf` la usa cuando la organización es `WORKSHOP_WOLF_ORG_ID`; los demás talleres conservan el genérico. Además se corrigió el espaciado de los renglones en ambos PDF: la descripción queda bajo su concepto.

**Contraste.** El botón rojo en modo oscuro pasa a `#d6272e` (5.1:1) y el texto del chat de ejemplo a `#666`. axe-core marca 0 problemas en las 9 páginas, en ambos temas.

**Aviso de privacidad.** Ya no es borrador:
- responsable: Taller Wolf (no se recibió razón social; si es otra, cambiarla en `paginas-v8.js`);
- ARCO: `ricardo@tallerwolf.com` y WhatsApp;
- conservación: 90 días para solicitudes sin orden, 12 meses para fotos y, para órdenes y pagos, lo que exijan la garantía y las leyes;
- fecha de actualización: 3 de diciembre de 2026.

Pendiente en TASKS: aplicar esos plazos automáticamente y crear el buzón.

**Prueba inestable resuelta.** `workshop.integration.test.ts` tomaba el vehículo con `findFirst` sin orden y a veces caía en uno sin placas ni kilometraje. Ahora filtra y ordena. Se agregaron pruebas de cotización sin VIN y de la orden con formato Wolf (unitaria e integración).

Activación aprobada por el usuario: se añadió `deploy/test/activate-wolf-loyalty.sh` y su script TypeScript, limitado a REYMEN_ENV=test y a reymen_test en hosts permitidos. Resuelve el slug exacto, bloquea la organización y crea/activa los tres programas y LOYALTY en una transacción con auditoría. Aplica diseño Wolf automáticamente, conserva reglas existentes y aborta si difieren o hay duplicados. Verificado dos veces sobre PostgreSQL desechable, sin duplicación ni socios ficticios. El acceso SSH al VPS no está configurado aquí; el usuario debe ejecutar el comando entregado para efectuar la activación remota.

## Plantilla Premium de Lealtad

Aprobada por el usuario como plantilla reutilizable, manteniendo Clásica para mejorarla después. Se añadió `LoyaltyProgram.cardTemplate` nullable con migración aditiva y selección validada en configuración; no forma parte de la regla financiera ni reinicia visitas. Wolf usa Premium por defecto; los demás negocios conservan Clásica salvo selección expresa. Colores, logo, icono y datos provienen de cada negocio/programa. Se conserva una elección expresa de Clásica en Wolf.

Premium incluye textura CSS discreta, logo oficial, referencia/antigüedad reales, barra con porcentaje proporcional, próxima recompensa/disponible según los registros y un único control Cambiar programa debajo de la tarjeta. No se inventan vehículos ni niveles. Wallet mantiene su formato compatible. Pruebas de servicio sobre PostgreSQL desechable cubren cambio de plantilla sin alterar QR, progreso ni premios. Vista móvil revisada a 320/390/768 px. No se desplegó al VPS desde Cloud; requiere actualizar TEST con la migración.

Verificación final de Premium: 20 pruebas de componente/identidad/Wallet y 20 del servicio pasaron; tipos, lint focalizado y build completo de Next.js pasaron. La migración se aplicó junto con las 115 migraciones del repositorio en PostgreSQL desechable. No se tocaron bases reales.

## Logo transparente y selector Premium de la referencia

Se reutilizó sin redibujar el recurso RGBA oficial `sites/taller-wolf/v8/assets/hero/wolf-mark.webp`, servido también como `public/taller-wolf-logo-transparente.webp`. Solo Wolf Premium sustituye el logo oficial de fondo negro predeterminado; Clásica y logos personalizados de otros negocios permanecen intactos. La tipografía de WOLF forma parte del logo real, no texto generado.

El selector Premium ahora es una cápsula con nombre y botón Cambiar integrado. Cambiar despliega las opciones accesibles; Elegir programa confirma mediante la acción existente, conservando tokens y permisos. No son dos botones que guardan lo mismo. Se conserva la selección Clásica. Pasaron 12 pruebas focalizadas (abrir sin mutar, selección/confirmación, navegación con token retornado, error de servidor, alternativa Clásica, identidad y progreso), tipos y lint. Se revisó móvil/tablet a 320/390/768 px sin desbordamiento y con objetivos de interacción de al menos 44 px. Captura local ilustrativa, sin acceso a socios del VPS ni despliegue remoto.

## Premium unificada y fibra de carbono

Por petición del usuario, la tarjeta personal Premium ahora comparte un único contenedor con borde y fondo continuo: cabecera, programa, QR y datos del taller se separan solo con líneas sutiles. El QR conserva su zona blanca para lectura. Las recompensas usan verde con contraste adaptado a la paleta clara/oscura, sin cambiar la condición pendiente/disponible. El fondo utiliza un SVG vectorial local con haces de fibras entrelazadas y reflejos, no solo rayas o gris plano. Colores del programa, Clásica, reglas, QR y permisos se conservan. No se modificaron registros ni se desplegó al VPS.

Verificación de este ajuste: 12 pruebas focalizadas, tipos y lint pasaron. Compilación de Next completó; emitió avisos de falta de DATABASE_URL al intentar consultar otras páginas durante el build, por lo que no se toma como validación de datos del VPS. Captura local y revisión a 320/390/768 px con textura cargada y sin desbordamientos. La textura atenúa su contraste en paletas claras para conservar legibilidad.

## Corrección de superficies Premium según referencia

El usuario aclaró que el carbono debe aparecer solo en la sección superior. Se retiró del contenedor completo: selector en gris oscuro mate, QR en gris claro con grano fino y pie gris oscuro. Se conserva un solo borde exterior y la recompensa verde; esta entrada sustituye el diseño anterior con carbono continuo. Se agregó la textura vectorial local `matte-grain.svg`. Cambios exclusivamente de estilos, sin modificar datos, reglas ni canje. Doce pruebas focalizadas pasaron y se verificó en 320/390/768 px que el carbono solo aparece en la cabecera y no hay desbordamientos. Captura ilustrativa local; no se actualizó el VPS desde este entorno.

## Wolf black: ajuste visual explícito, sin cambios operativos

El usuario pidió sustituir para esta vista la presentación anterior por la referencia black: carbono sutil con borde plata de 1 px/radio 22 px, logo oficial grande (cabeza y letras originales encuadradas por CSS), WOLF CLUB / BLACK MEMBER, progreso rojo, recompensa roja y ausencia de verde. Selector independiente a 16 px, QR blanco con recompensa negra grande y pie oscuro, sin itálica. Se limita a Wolf Premium; no se reconstruyen servicios ni se cambia la acción del selector, generación de QR, reglas, datos de socios o planes. Los nombres de Carlos/Audi y Nº WOLF-0042/Nov 2026 se usan solo en la captura ilustrativa; la tarjeta real conserva nombre, referencia y fecha reales y no inventa un vehículo. Doce pruebas focalizadas y revisión de 320/390/640 px pasaron. No se accedió al VPS.

Ajuste posterior solicitado: únicamente los textos/icono de recompensa de Wolf black pasan a verde (claro sobre negro, oscuro sobre blanco). Se conserva el diseño black aprobado, progreso y botones rojos, selector, QR, datos y reglas.

## Renovación visual de Clásica

Solicitud posterior: renovar solo la presentación estándar para los demás negocios, con tarjeta marino metalizada, logo/inicial, datos reales de miembro, barra y porcentaje en el color de marca, selector separado, QR blanco y pie dinámico. Se reutilizan rutas/acciones y el cálculo del progreso; no hay cambios de reglas, modelo, datos o generación QR. Tokens --brand-color / --brand-contrast / --card-bg resueltos desde configuración existente; naranja solo como default. Wallet conserva sus requisitos de credenciales y rutas; sin configuración, el nuevo botón visual queda deshabilitado. Campos públicos de dirección/horarios no existen en Organization: la presentación del pie los admite, pero la ruta real omite lo no disponible, sin inventar ni exponer conocimiento privado. Detalles en docs/loyalty/CLASSIC-TEMPLATE.md. Las capturas contienen solo ejemplos pedidos por el usuario.

### 2026-12-04 — Citas públicas de llegada (implementación TEST)

Lance confirmó llegadas cada 30 minutos, con reserva de horario, sin garantía de atención inmediata. Nueva página `agendar.html` enlazada desde portada y menú, APIs públicas limitadas al Wolf configurado y reutilización de Citas/CRM con reserva Serializable e idempotencia. Configuración de recepción TEST sin inventar duraciones de reparación ni crear citas ficticias. El enlace existente de SmartCard admite la misma URL con origen identificado; no se modificó la SmartCard de producción. Activación, pruebas y límites en [APPOINTMENTS.md](APPOINTMENTS.md). Pendiente probar en VPS TEST antes de publicar/activar en producción.

### 2026-12-04 — Ajustes después de probar citas en TEST

El usuario confirmó que la reserva funciona. Se corrigió el ancho de fecha nativa en móvil, se compartió el selector editable marca/modelo con cotización, se alinearon lupa y flecha SVG y se restauró verde en los botones WhatsApp de portada. Citas ahora enlaza a una ficha completa con contacto, auto, motivo y controles existentes, protegida por sesión, CRM y organización. Detalles y validación en APPOINTMENTS.md; permanece en la misma rama TEST, sin activación productiva.

### 2026-12-04 — UI Agenda/Ficha de Citas, mezcla V1/V2

Nueva presentación de las rutas existentes: calendario con puntos en días ocupados, tarjetas por día/hora, contacto y auto visibles, búsqueda y chips combinables, estado vacío y contador. Ficha con ventana de recepción, banner auto/placa, datos opcionales sin filas vacías y acciones existentes. Estado se cambia solo en ficha; datos/acciones/esquema conservados. Toggle claro/oscuro y contraste exacto verificados, al igual que días sin citas y registro incompleto. No se cargaron ejemplos en la base: los datos reales se siguen consultando por organización. Agregar auto/cotización son atajos a flujos actuales. Detalles en APPOINTMENTS.md. CSS de la web versionado para evitar conservar en caché el rojo anterior de Enviar solicitud.

### 2026-12-04 — Auditoría Citas y compatibilidad con otros negocios

Corregidos control de tema duplicado (se hereda solo el global), acciones flotantes (ahora dentro de su ficha con contexto), atajo arbitrario al lunes, filtros mezclados, contadores de próximas y concurrencia visual de controles. Detectado y corregido envío manual de fecha sin zona horaria y reprogramación según dispositivo: ambos usan zona del negocio y UTC explícito. Verificados dos negocios sin Workshop con servicios 45/90 minutos y zonas Nueva York/Kolkata, sin cruces de datos. Pendientes funcionales claramente separados de atajos UI: asociación cita→vehículo/cotización, selector de contacto manual, historial paginado y Safari real. Informe en `docs/appointments/AUDIT_2026-12-04.md`; solo rama TEST.

### 2026-12-04 — Pase a producción autorizado

El usuario aprobó el resultado y pidió publicar y conectar Agendar Cita de SmartCard al formulario web productivo. PR #214 fusionado tras seis checks verdes. Se añade activación productiva con respaldo, preparación idempotente de recepción (sin registros ficticios), persistencia de flags de booking y cambio del único enlace SmartCard perteneciente a la empresa de Wolf. El enlace conserva ID/diseño/tracking y solo se cambia después de verificar la reserva pública. La ejecución en VPS y verificación externa siguen siendo necesarias; no se afirma activación por el solo merge. Comando y detalles en APPOINTMENTS.md.

### 2026-12-18 — Guion de prueba de apptest

Nuevo [GUION_PRUEBA_TEST.md](GUION_PRUEBA_TEST.md) para que Lance recorra en TEST, un paso por bloque, la solicitud web v8, la bandeja Solicitudes recibidas, contacto y vehículo, cotización con y sin IVA, PDF, orden, recepción con fotos, trabajo, cobro y entrega, con datos ficticios y la cita del archivo de cada pantalla. Incluye repetir tres envíos reales desde la web (antes hubo POST 307 y error genérico) y la revisión de la IP del visitante: no se ve en el portal, pero queda como IPv4 o prefijo IPv6 /64 en RateLimitHit; Reynol la clasifica (pública, privada o desconocida) con consultas de solo lectura a la base y al registro del sitio, sin compartir la IP. Antes del primer envío, Reynol acredita destino, aislamiento y salidas bloqueadas de TEST. Solo documentación; falta que Lance lo ejecute.

### 2026-12-18 — Diagnóstico del POST 307 de la solicitud web

Nuevo [SOLICITUD_307_DIAGNOSTICO.md](SOLICITUD_307_DIAGNOSTICO.md). El 307 no sale del formulario, de la ruta pública ni de src/proxy.ts actual: lo daba la app de producción cuando el Nginx del sitio de prueba alternaba entre los dos contenedores con nombre app en proxy-net. La plantilla ya usa reymen-test-app desde d47995e, pero solo se aplica al recrear el contenedor con deploy/test/refresh-wolf-site.sh (también lo invocan configure-wolf-site.sh y configure-wolf-booking.sh), que update.sh no ejecuta. El documento separa lo comprobado de lo no comprobado (alias activo hoy, origen del 200, comportamiento del navegador). Sin cambios de código. Se deja un solo comando de solo lectura en el VPS, sin POST desde fuera; 14 pruebas focalizadas pasan. Falta correr la comprobación en el VPS.
2026-12-18 — [plan de integración de facturación](FACTURACION_INTEGRACION_PLAN.md). Simulación de conflictos y brechas fiscales. Sin integración ni timbrado.

2026-12-18 — Revisión fiscal del acceso firmado, índice compartido del CRM y orden de migración. Sin ejecutar migraciones.
2026-12-18 — [diseño de chat y citas con autorización del dueño](CHAT_IA_CITAS_DISENO.md). Diseño pendiente de implementación. TEST sin envíos externos.

2026-12-18 — Diseño de citas pendiente de revisión. Se documentó el riesgo actual de recordatorios y el permiso específico para avisos de estado. Sin cambios de código.

## C3: recordatorios de citas sin autorización (19 dic 2026)

`/api/v1/appointments/due-reminders` ya no entrega citas de contactos con `doNotContact` ni reservas con origen `wolf_web` o `wolf_smartcard`, aunque estén confirmadas. Se mantiene así hasta que exista la autorización del dueño (C2). Las citas sin contacto o sin origen se siguen entregando. Es la única ruta que entrega estos recordatorios: `appointment-reminder-sent` solo registra el envío, `leads/due-followups` ya filtraba `doNotContact` y los recordatorios de mantenimiento usan su propio permiso. El filtro actúa al consultar; no retira mensajes que n8n ya hubiera tomado antes.

La prueba de integración cubre exclusiones, valores nulos y aislamiento por organización. **NO PROBADO (local)**: requiere PostgreSQL.

## C2: citas del chat con autorización del dueño (en curso, 19 dic 2026)

Rama `claude/wolf-citas-autorizacion`. Pieza 1: estado `PENDING_APPROVAL` y tabla `AppointmentRequest` (migración aditiva `20261231090000`). Una cita por autorizar aparta su horario, pero queda fuera de recordatorios, Hoy, inicio y reportes, y no se puede confirmar ni reprogramar con las acciones normales. **NO PROBADO (local):** la migración y las pruebas con PostgreSQL.

Pieza 2: servicio `src/lib/workshop/appointment-requests.ts` (pedir, autorizar, proponer, rechazar, responder) con versión, doble toque, auditoría y avisos en la conversación y en la bandeja de salida. El reloj de 5 minutos avisa una vez que la solicitud sigue en revisión y cierra las que llegan a su hora sin respuesta. Pruebas en memoria, en `appointment-requests.test.ts`; las carreras están en `appointment-requests.integration.test.ts`, **NO PROBADO (local)**.

Pieza 3: en la ficha de la cita, dueño y administradores ven Autorizar, Proponer otra hora y Rechazar, cada una con confirmación (permiso `appointments:authorize`). Citas avisa cuántas esperan autorización y la campana las muestra primero. Gerentes y agentes ven el estado, sin botones.

Pieza 4: el cliente pide la cita dentro del chat. La IA solo detecta la intención; el servidor entrega el texto aprobado, la ventana abre el formulario y el servidor valida horario, datos y versión (`/api/workshop/public/appointment-requests`). Arriba de la conversación ve el estado, acepta otra hora o cancela. Si cierra la pestaña, al volver en el mismo navegador ve la respuesta.

Está **apagado por defecto** (`WORKSHOP_WOLF_CHAT_BOOKING_ENABLED`). Apagado, el chat manda a «Agendar cita», como antes. La activación está en `APPOINTMENTS.md`.

Probado en local: pruebas en memoria y e2e en Chromium con la API simulada (`e2e/wolf-citas.spec.ts`). **NO PROBADO (local):** la migración, `appointment-requests.integration.test.ts` y las demás pruebas con PostgreSQL, `nginx -t`, el panel del portal en navegador (solo con pruebas de componente), el recorrido con la app real e iPhone/Safari.

- 19 dic 2026 · U1 · [Auditoría de UX a prueba de errores](UX_FOOLPROOF_AUDITORIA.md), revisión estática con 8 P0, 12 P1 y 3 P2. Capturas y pruebas visuales pendientes.

## 9 diciembre 2026 — Facturación Fase 2A sandbox

Implementación inicial Fase 2A sandbox: esquema/migración, adaptador Facturapi intercambiable, cifrado CSD local, preview/emisión idempotente/conciliación, UI Owner, archivos privados, reenvío y cancelación auditada. No se usaron credenciales ni CSD reales; no se emitió contra PAC ni se desplegó. La aceptación contra sandbox real queda pendiente de credenciales de prueba y validación del contador. Ver informe para límites concretos.

Detalle de operación, variables, decisiones y pendientes: [FACTURACION_2A.md](FACTURACION_2A.md). Auditoría previa: [FACTURACION_2A_AUDITORIA.md](FACTURACION_2A_AUDITORIA.md).

Verificación local de la entrega fiscal: migración desde cero en PostgreSQL desechable, 46 pruebas aprobadas (9 archivos), tipos, lint y build aprobados. Incluye doble clic concurrente, timeout, rechazo corregible, CSD sintético, límites de Owner/tenant y regresión de Talleres. Pendiente integración con sandbox real del PAC y aceptación visual autenticada; no desplegado.


### Cierre técnico independiente — Fase 2A

Cierre independiente sin datos del cliente: 56 pruebas de unidad/integración y 8 Playwright autenticadas (móvil/escritorio, claro/oscuro) aprobadas localmente. Corregidos contraste por tema global, enlaces firmados bloqueados por proxy, motivo pendiente al recargar, edición del borrador, autorización ligada a revisión y cobro vigente, y respuestas tardías de leases. Añadidos preflight y CI fiscal dedicado. Sin emisión ni mensajes reales; integración PAC permanece pendiente de credenciales sandbox. Ver [FACTURACION_2A.md](FACTURACION_2A.md) para reproducir pruebas y lista de insumos externos.

Owner fiscal exige usuario vigente en BD y sesión directa; no suplantación. Verificadas revisiones, lease fencing y consistencia por concepto antes de enviar al PAC.

### 2026-12-19 — F1, integración de facturación en codex/wolf-fiscal-integracion

Merge de la rama fiscal `5022772` sobre `e259d73`. En Prisma conservamos íntegro el bloque de Reventa y agregamos los cinco modelos fiscales, sus relaciones inversas, el índice compuesto de Customer y campos opcionales en conceptos. En el proxy mantuvimos el feed y las demás protecciones. Solo GET a la ruta exacta de PDF o XML con token no vacío llega sin sesión al verificador original `verifyFiscalFile`. Este registro conserva las dos cronologías. Las cifras del 9 de diciembre pertenecen a la rama anterior.

Se ordenó la migración fiscal después de Reventa sin alterar su SQL. **No ejecutar deploy sobre una base con la migración anterior sin revisar el historial**. Ver [decisión](DECISIONS.md) y [comandos para la nube](FACTURACION_F1.md). La interfaz fiscal admite español e inglés. El sandbox permanece apagado por defecto.

- PASA en WSL con Node 22.24.0 y Prisma 6.19.3. `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit -p .`, ESLint en 30 archivos TS/TSX y `git diff --cached --check`. Para Prisma se usó `DATABASE_URL=postgresql://localhost:5432/f1_ficticia`.
- PASA `npx vitest run src/lib/workshop src/proxy.test.ts src/components/workshop/FiscalForms.test.tsx --exclude '**/*.integration.test.ts'`. 65/65 en 16 archivos, 16 fiscales de biblioteca, 3 de formularios, 16 del proxy y 30 adicionales de Talleres.
- El preflight sin configuración bloqueó las siete condiciones previstas, salida 1. Playwright enumeró 8 casos con `--list`. El workflow fiscal usa PostgreSQL 16 desechable, datos sintéticos y ningún secreto PAC. Playwright fuerza asociaciones PAC vacías. Los scripts de fixtures exigen base local `fiscal_browser_test` y consentimiento explícito. El workflow fiscal corre en PR según rutas o al subir a main. Este push de rama no lo dispara.
- **NO PROBADO (local)**. PostgreSQL, historial y deploy en los tres escenarios, comparación de esquemas, bloqueo del índice de Customer, cuatro archivos de integración con base y ejecución de Playwright. CI pendiente. Sin llamadas al PAC, timbrado, despliegue ni activación. F2 y F3 fuera de este cambio.

### 2026-12-19 · Correcciones de revisión F1

Se reprodujo el redondeo de 100.03 más 100.03 con IVA 32.00 y total 232.06. Pruebas con dobles cubren discrepancia de total, documento cancelado en el PAC, conciliación inactiva, cancelación 400/422 frente a 409/5xx y pérdida de respuesta, y los dos bloqueos de Caja. Ver DECISIONS. Se corrigió el inventario de Reventa y se documentó el fallo esperado de un deploy sin conciliar la migración anterior.

En la nube, usar PostgreSQL desechable y repetir los comandos de FACTURACION_F1.md desde el commit F1 para el ensayo histórico. Para esta rama usar una base nueva, sin secretos, bajo el mismo aislamiento. Ejecutar en la raíz con las dependencias instaladas y PostgreSQL local desechable configurado como en F1.

```bash
set -euo pipefail
createdb -h 127.0.0.1 -U postgres wolf_fiscal_completa
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/wolf_fiscal_completa
export TEST_DATABASE_URL="$DATABASE_URL"
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
npx vitest run --no-file-parallelism src/actions/workshop.integration.test.ts src/lib/workshop src/components/workshop src/proxy.test.ts
```

NO PROBADO (local) PostgreSQL, Nginx, Playwright y Facturapi. Para la configuración de staging, validar en contenedor aislado con el servicio app de pruebas disponible mediante `nginx -t` y comprobar que una descarga con token sintético no figure en access.log.

PASA localmente en la corrección de F1. Prisma validate y generate, TypeScript, ESLint de los archivos TS/TSX modificados y 82 de 82 pruebas en 23 archivos sin PostgreSQL.

### 2026-12-19 · F2, recorrido automático simulado

`npx vitest run src/lib/workshop/fiscal/flow.test.ts` pasó 2 de 2 recorridos en memoria. Se ejercitan las acciones, comprobación de acceso, vista previa persistida, confirmación, doble toque, timbrado, rutas GET de PDF y XML, rechazo a otro tenant y a un agente y cancelación con motivo. El segundo caso pierde la respuesta después de emitir y recupera por identidad con una sola emisión. El proveedor, sesión, base y archivos son sintéticos. PASA la suite sin base, 84 de 84 en 24 archivos. NO PROBADO (local) el bloqueo concurrente real y la entrega contra un PAC. La prueba PostgreSQL existente de concurrencia se incluye en el comando de nube anterior.

### 2026-12-19 · F3a

Elección bilingüe de tarjeta al facturar. Los dos casos nuevos del recorrido F2 exigen elección explícita y verifican que Caja conserva TARJETA. Pasan 86 pruebas sin base en 24 archivos. PostgreSQL y PAC siguen NO PROBADO (local).

### 2026-12-19 · F3b

Desde Facturar en la orden, abrir la simulación de PPD, revisar el receptor y confirmar la vista previa. Seleccionar después cada cobro confirmado para simular su complemento. El historial se conserva en la orden. Pruebas en memoria cubren dos parcialidades, tarjeta, saldo final, exceso y reintento. Prisma validate y generate pasaron. La migración 20270102090000_workshop_fiscal_simulations agrega dos tablas sin alterar migraciones anteriores. NO PROBADO (local) deploy, concurrencia PostgreSQL, navegador y PAC. Para la nube usar los comandos de la sección de correcciones F1 de este archivo, que incluyen fiscal.integration.test.ts. No usar el recuento histórico de 130 migraciones para esta rama.

### 2026-12-19 · F3c

La orden permite identificar un cobro histórico como anticipo de prueba, confirmar el receptor y aplicar importes contra el remanente. Se bloquean excesos y reintentos duplicados. Esta pieza simula la aplicación a la orden identificada, sin timbrar ni crear un egreso en Caja. Pruebas locales con importes 50, 30 y 20. Para PostgreSQL seguir la verificación de nube de esta rama. NO PROBADO (local) base, navegador y PAC.

### 2026-12-19 · F3d

Nota de crédito simulada desde la orden. Se comprueba UUID, motivo, saldo acreditable, desglose neto e IVA y reintento. Pasan 90 pruebas locales en 25 archivos. NO PROBADO (local) concurrencia de PostgreSQL, navegador y PAC.

### 2026-12-19 · F3e y verificación de la rama completa

En Facturación, abrir la simulación global, elegir un día cerrado y un emisor, comprobar las propuestas del receptor y capturar el CP. La vista previa bilingüe muestra los importes por ticket y se invalida al editar. La confirmación reserva esas órdenes de prueba. Las simulaciones de F3b a F3e no llaman al proveedor, no producen CFDI válidos, archivos PAC ni efectos en Caja y no tienen reversión automática. Usar únicamente datos desechables. Las preguntas fiscales y referencias oficiales están en DECISIONS.

Verificación reproducible desde la raíz de esta rama con Node 22 y sin datos del taller

```bash
set -euo pipefail
export DATABASE_URL=postgresql://localhost:5432/f3_ficticia
npx prisma validate
npx prisma generate
npx tsc --noEmit -p .
git diff 146ad0f HEAD --name-only -z -- '*.ts' '*.tsx' | xargs -0 npx eslint
npx vitest run src/lib/workshop src/proxy.test.ts src/components/workshop --exclude '**/*.integration.test.ts'
```

**NO PROBADO (local)**. Migraciones, pruebas de integración con PostgreSQL, Nginx, navegador y proveedor externo. Se enumeraron ocho casos Playwright sin ejecutarlos. En nube usar el bloque anterior de «Correcciones de revisión F1» para una base nueva, incluida la suite fiscal de PostgreSQL que ahora prueba concurrencia de PPD, global, anticipo y nota. Para verificar la actualización desde F1 y el navegador con bases independientes, en un clúster local de pruebas desechable con rol postgres ya configurado y sin credenciales externas, ejecutar lo siguiente. Instalar el navegador antes de bloquear salidas externas y dejar únicamente loopback para las pruebas.

```bash
set -euo pipefail
npx playwright install --with-deps chromium
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres NEXT_TELEMETRY_DISABLED=1
createdb wolf_fiscal_desde_f1
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/wolf_fiscal_desde_f1
tmp=$(mktemp -d)
git archive 146ad0f prisma/schema.prisma prisma/migrations | tar -x -C "$tmp"
npx prisma migrate deploy --schema "$tmp/prisma/schema.prisma"
npx prisma migrate deploy
npx prisma migrate status
npx prisma migrate deploy
createdb fiscal_browser_test
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/fiscal_browser_test
npx prisma migrate deploy
FISCAL_E2E_DISPOSABLE=true npx playwright test --config=playwright.fiscal.config.ts
```

El segundo deploy desde F1 debe agregar solo 20270102090000_workshop_fiscal_simulations y el tercero no debe aplicar nada. La rama cuenta con 131 migraciones. Si la base conserva la migración fiscal de nombre anterior, detenerse antes de deploy y consultar FACTURACION_F1.md. El ensayo histórico con tres bases y 130 migraciones corresponde al commit 146ad0f. No se autoriza llamar a Facturapi en esta fase. Para comprobar la simulación de respuestas del PAC en la nube basta `npx vitest run src/lib/workshop/fiscal/flow.test.ts src/lib/workshop/fiscal/recovery.test.ts`.

PASA localmente en la rama completa. Prisma validate y generate, TypeScript, ESLint sobre los 18 archivos TS/TSX cambiados respecto de 146ad0f y 92 de 92 pruebas sin base en 26 archivos. El resultado incluye el formulario global en inglés y la invalidación de la vista previa. Los comandos Bash de nube se revisaron sintácticamente, sin ejecutar migraciones.

## 19 dic 2026 · Revisión fiscal F1–F3 en codex/wolf-fiscal-completa

Se integró TEST 3d7d821 por merge 7f46889 sin conflictos, conservando las citas y la documentación. Sin cambios propios en Reventa, Loyalty, producción ni servidores. Facturación sigue apagada por defecto. **Primero migrar y comprobar el esquema, después publicar, incluso apagada.** Ver [comandos de la nube y protocolo del PAC](FACTURACION_F3.md) y [decisiones vigentes](DECISIONS.md).

- A y C en 2ec46d1 y 4daa447. Un único cálculo provisional basado en el envío bloquea diferencias antes de emitir y explica ambos importes. Una cancelación sin estado inicial se puede reintentar sin dejarla como solicitada. Se conservan las solicitudes de resultado incierto.
- B y F3 en 0d5b3bf, 13b2c38, 9250283 y 91e4c1f. Las simulaciones no impiden facturar, cancelar o devolver. Hay anulación auditada sin borrar ejercicios. La global indica plazo, CP, folios afectados y exclusiones. El complemento muestra base, IVA acumulado por diferencias, vencimiento y cobros previos. Los textos en ambos idiomas advierten que los ejercicios carecen de validez fiscal y la vista previa identifica propuestas por concepto.
- Prisma validate y generate, TypeScript y ESLint de los 17 archivos TS/TSX cambiados pasaron. ESLint completo dio 0 errores y 71 avisos. Vitest sin base pasó 115 de 115 en 28 archivos. Incluye 55 fiscales en 10 archivos. Playwright enumeró ocho casos sin ejecutarlos.

```bash
export DATABASE_URL=postgresql://localhost:5432/f3_ficticia
npx prisma validate
npx prisma generate
npx tsc --noEmit -p .
git diff 7f89926 HEAD --name-only -z -- '*.ts' '*.tsx' | xargs -0 npx eslint
npx eslint .
npx vitest run src/lib/workshop src/components/workshop src/actions/workshop.test.ts src/app/api/workshop src/proxy.test.ts --exclude '**/*.integration.test.ts'
npx vitest run src/lib/workshop/fiscal src/components/workshop/Fiscal*.test.tsx --exclude '**/*.integration.test.ts'
DATABASE_URL=postgresql://127.0.0.1:5432/fiscal_browser_test FISCAL_E2E_DISPOSABLE=true npx playwright test --config=playwright.fiscal.config.ts --list
```

**NO PROBADO (local)** para PostgreSQL, las 132 migraciones, integración, concurrencia real, ejecución de Playwright, Nginx y Facturapi. La suite de recordatorios de citas incorporada desde TEST requiere PostgreSQL pese al nombre route.test.ts. Falló la preparación local y quedaron ocho casos sin ejecutar, fuera del recuento anterior. No se ha demostrado la regla de redondeo del PAC ni se ha autorizado activar el sandbox.

## U2 · Ocho P0 del 19 de diciembre de 2026

Rama codex/wolf-ux-p0 desde e4f6151. Se reprodujeron por lectura los ocho recorridos. Compras y cotización manual ahora recuperan el intento, y la orden y la cotización comparten el recibo del abono. Se conservan capturas al detectar conflictos en solicitud o recepción y se bloquea el avance con cambios pendientes. El catálogo usa consultas paginadas. El mismo borrador permite completar la identificación o justificar excepciones. Las migraciones aditivas de las 09:00, 09:10 y 09:20 del 5 de enero de 2027 deben preceder a la publicación del código.

Vitest sin base pasó 121 pruebas en 32 archivos, incluido el texto extraído de los PDF genérico y Wolf. **NO PROBADO (local)** PostgreSQL, migraciones, dos sesiones reales, aplicación en móvil y Playwright. Se enumeraron ocho recorridos a 390 px en playwright.workshop-ux.config.ts. Ensayo en nube en un clúster nuevo de PostgreSQL local desechable, sin accesos externos tras instalar dependencias, con rol postgres autorizado y bases aún inexistentes.

```bash
set -euo pipefail
export PGHOST=127.0.0.1 PGUSER=postgres PGPORT=5432
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/workshop_ux_test
export TEST_DATABASE_URL="$DATABASE_URL" WORKSHOP_FISCAL_SANDBOX_ENABLED=false
npm ci
npx playwright install --with-deps chromium
createdb workshop_ux_test
npx prisma validate
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
npx tsc --noEmit -p .
git diff e4f6151 HEAD --name-only -z -- '*.ts' '*.tsx' | xargs -0 npx eslint
npx vitest run --no-file-parallelism src/lib/workshop src/components/workshop src/actions/workshop.test.ts src/actions/workshop.integration.test.ts src/app/api/workshop src/proxy.test.ts
createdb fiscal_browser_test
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/fiscal_browser_test
export TEST_DATABASE_URL="$DATABASE_URL" FISCAL_E2E_DISPOSABLE=true
npx prisma migrate deploy
npx playwright test --config=playwright.workshop-ux.config.ts
```

Usar un clúster limpio por ensayo. La configuración de navegador reutiliza el sembrado sintético local con facturación deshabilitada. Revisar doble toque, respuesta perdida, recarga y nueva operación intencionada con dos pestañas y dos cuentas. Para la segunda organización comprobar que no se recuperan resultados ni se modifican datos del primer taller. En particular verificar una sola compra con su egreso, un recibo por abono, conservación del precio de la segunda captura, checklist combinado, diagnóstico actualizado antes del avance, pieza 201 y PDF con ambas excepciones.

## U2 · Cierre de revisión y recorridos del taller

Rama `codex/wolf-ux-p0`, desde `e4f6151`. El corte de los ocho P0 fue `2bc66bf`. Tras los once P1 previos a Citas, la revisión se contrastó de nuevo con `d483b11`. Los hallazgos B1, B2 y B4 seguían presentes. B3 era correcto en el corte revisado y la conversión ya estaba corregida en P1-14. Se amplió la prueba hasta la entrega. Cada pieza se subió por separado.

| Área | Resultado |
|---|---|
| B1 a B4 | `9131725` conserva el segundo formulario con decisión expresa. `c1e6765` muestra, busca y contrasta identificaciones. `1effb1a` cubre odómetro ilegible hasta cobrar y entregar con lectura. `bbb12d5` limpia excepciones al emitir. |
| M1, M2, M3 y M5 | `60e9dbc`, `555ed39`, `3b3de53`, `90aae02`. Recibo actualizado en dos pestañas, conflicto de la misma respuesta con elección, espera antes de capturar y revisión recuperable. M4 y M6 quedan como limitaciones documentadas en DECISIONS. |
| P1-09 a P1-14 | Descarte de solicitud con resultado real, lectura de km, contraste de identificadores, vista previa del folio, medio y prueba de aprobación, recepción completa y lectura ausente con motivo. |
| P1-15 a P1-20 | Confirmación y corrección de crédito o aviso descartado con auditoría, entrega expresa, cancelación con vigencia de la cita, Caja con folio, hora y totales filtrados y compra con desglose previo calculado por el servidor. |
| Citas | Unión de `origin/claude/wolf-whatsapp` en `74ff814` mediante `d6a0e5c`, sin conflictos de texto. P1-18 en `9e1667a`. Se probaron también autorización de reactivación, versión y avisos con base en memoria. |
| Mecánico | `0bd44a9`. Propuesta separada sin precios, validación estricta, recuperación por autor y organización, una sola cotización administrativa y PDF protegido. |
| P2-21 a P2-23 | `c8f4cc5`, `f0ccf3a`, `baea59a`. Código de refacción con enlace, contactos paginados en móvil y origen, advertencia y deshacer en borradores. |
| CI | `d799ffd` añade `.github/workflows/workshop-ux.yml` para PR, push a main o ejecución manual. PostgreSQL temporal, Chromium y credenciales sintéticas locales. `23b4647` amplía las pruebas con correcciones tras respuesta perdida. El workflow no se dispara automáticamente en los pushes de esta rama. |

**Comprobación local.** Prisma validó el esquema y generó el cliente. TypeScript sin errores. ESLint sobre los archivos TypeScript modificados dio cero errores y dos advertencias de variables sin uso incorporadas desde la unión. ESLint completo dio cero errores y 78 advertencias. Pasaron 401 pruebas sin PostgreSQL en 46 archivos. Playwright enumeró 19 recorridos en Chromium a 390 px. Contarlos no acredita su ejecución.

```bash
export DATABASE_URL=postgresql://localhost:5432/ux_ficticia
npx prisma validate
npx prisma generate
npx tsc --noEmit -p .
git diff e4f6151 HEAD --name-only -z -- '*.ts' '*.tsx' | xargs -0 npx eslint
npx eslint .
npx vitest run src/lib/workshop src/components/workshop src/actions/workshop.test.ts src/app/api/workshop src/proxy.test.ts src/actions/appointments-chat.test.ts src/components/appointments --exclude '**/*.integration.test.ts'
DATABASE_URL=postgresql://127.0.0.1:5432/fiscal_browser_test FISCAL_E2E_DISPOSABLE=true npx playwright test --config=playwright.workshop-ux.config.ts --list
```

**NO PROBADO (local)** PostgreSQL, las 142 migraciones, concurrencia real, navegador con la aplicación, compilación de producción, matriz completa de CI e integraciones externas. No se activó ninguna función fiscal. En nube usar un clúster local desechable sin datos del taller, Node 22 y Chromium. Ejecutar el bloque de «U2 · Ocho P0» para la base nueva y el navegador, ahora con 19 recorridos. Además, en otra base nueva del mismo clúster, correr la matriz general y comprobar las integraciones de Citas.

```bash
set -euo pipefail
export PGHOST=127.0.0.1 PGUSER=postgres PGPORT=5432
unset FISCAL_E2E_DISPOSABLE
export WORKSHOP_FISCAL_SANDBOX_ENABLED=false
createdb reymen_ops_test
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/reymen_ops_test
export TEST_DATABASE_URL="$DATABASE_URL"
npx prisma migrate deploy
npx prisma migrate status
npx vitest run --no-file-parallelism src/actions/workshop.integration.test.ts src/actions/appointments.test.ts src/lib/workshop/appointment-requests.integration.test.ts
npm test
npm run build
```

Ensayar también la actualización desde el corte fiscal, en una base nueva. El historial previo ya contiene la migración fiscal y las simulaciones. Verificar las diez pendientes, la identidad física de la tabla de órdenes, la lectura, los folios, IVA y saldo. La comprobación separada de la restricción y las condiciones de reversa están en DECISIONS.

```bash
set -euo pipefail
export PGHOST=127.0.0.1 PGUSER=postgres PGPORT=5432
createdb ux_upgrade_test
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/ux_upgrade_test
tmp=$(mktemp -d)
git archive e4f6151 prisma/schema.prisma prisma/migrations | tar -x -C "$tmp"
npx prisma migrate deploy --schema "$tmp/prisma/schema.prisma"
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" <<'SQL'
INSERT INTO "Organization" (id,name,slug,"n8nWebhookSecret","updatedAt") VALUES ('ux','Prueba','ux-test',gen_random_uuid()::text,now());
INSERT INTO "Customer" (id,"organizationId",phone,"phoneKey","updatedAt") VALUES ('u-c','ux','8180000000','8180000000',now());
INSERT INTO "WorkshopVehicle" (id,"organizationId","customerId","updatedAt") VALUES ('u-v','ux','u-c',now());
INSERT INTO "WorkshopQuote" (id,"organizationId","customerId","vehicleId","servicioTitulo",folio,"subtotalNeto",iva,total,"updatedAt")
VALUES ('u-q','ux','u-c','u-v','Prueba','UX-TW',100,16,116,now());
INSERT INTO "WorkshopWorkOrder" (id,"organizationId","customerId","vehicleId","quoteId",folio,"kilometrajeIngreso",saldo,"updatedAt")
VALUES ('u-o','ux','u-c','u-v','u-q','UX-WO',43210,116,now());
SQL
snapshot_ux() {
  psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" <<'SQL'
SELECT pg_relation_filenode('"WorkshopWorkOrder"'::regclass), o.folio, o."kilometrajeIngreso", o.saldo, q.folio, q."subtotalNeto", q.iva, q.total
FROM "WorkshopWorkOrder" o JOIN "WorkshopQuote" q ON q.id=o."quoteId" WHERE o.id='u-o';
SQL
}
previous=$(snapshot_ux)
applied() { psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'; }
count=$(applied)
npx prisma migrate deploy
npx prisma migrate status
test "$(( $(applied) - count ))" -eq 10
test -n "$previous" && test "$previous" = "$(snapshot_ux)"
npx prisma migrate deploy
```

Con dos cuentas y dos organizaciones repetir pérdida de respuesta y doble toque en compra, abono y cotización. Probar el cambio de método o de importe, la consulta tras volver al navegador y un segundo movimiento deliberado. Probar también las dos elecciones ante el mismo dato de recepción, los dos autos sin placas, el PDF tras completar otro borrador, entrega con lectura rehabilitada y sin ella, una cita reprogramada en otra sesión sin doble aviso y acceso directo del mecánico al PDF. Confirmar inglés y español con teclado abierto a 390 px. El CI general se mantiene aparte.

## 2026-12-22 · Cierre de Talleres para Taller Wolf (sin CFDI)

- Un contacto ganado pasa a ser cliente del taller, sin duplicarse; el alta de auto y la cotización aceptan cliente nuevo. El sitio reutiliza el contacto con el mismo teléfono y nombre.
- Teléfono público y días cerrados en Talleres → Configuración. Los días cerrados cuentan para el sitio, el chat y las citas internas. El sitio estático y la SmartCard se cambian aparte.
- La cita interna usa los mismos horarios que el sitio y queda ligada al auto.
- El costo de una refacción es el de su última compra. Los servicios guardan duración estimada.
- Un taller no ve Bienes Raíces ni Restaurante aunque el módulo esté encendido.
- Pasos de publicación, sin ejecutar: `PUBLICACION_PRODUCCION.md`. La facturación sigue fuera de esta ronda.

## 2026-12-28 · Correcciones tras la segunda vuelta en TEST

**Foto de recepción (#9).** La ruta de fotos comparaba el `Origin` del navegador con `new URL(request.url).origin`. Detrás del proxy esa URL trae el host interno (`https://0.0.0.0:3000`), así que rechazaba con 403 todas las fotos, sin importar el archivo. Comprobado en TEST con una ruta que hace la misma comparación. Las pruebas no lo veían porque usaban `localhost` en los dos lados y la de cancelación saltaba la recepción escribiendo en la base.
- Fotos y «Antes y después» usan `isSameOriginRequest`, igual que Reventa.
- El proxy corta en 1 MB aunque la pantalla prometía 5 MB. La foto se reduce en el celular antes de subir (`compressImage`).
- HEIC se acepta donde el navegador puede abrirlo (Safari). Donde no, se dice qué hacer.
- Cada rechazo dice su causa y qué hacer (`src/lib/workshop/photo-errors.ts`). Si solo falta la foto para pasar a diagnóstico, el aviso lo dice.

**Contactos repetidos (#5).** La fusión ya movía solicitudes, citas, tareas, chat, cliente y autos. Se agregó que conserve la nota de la ficha repetida, y una prueba con el par PRUEBA-MUSE y envíos posteriores por los tres formularios.

**Dirección y horario.** Una fuente por dato: `WorkshopSettings.direccion` (Talleres → Configuración) y `AvailabilityRule` (Citas → Configurar). El sitio los lee de `GET /api/workshop/public/business`; lo escrito en el HTML queda como respaldo si no contesta. No se cambió ningún valor guardado.
- La SmartCard publicada vive en otra base y se cambia aparte.
- La ruta nueva necesita la regla de nginx incluida en esta rama: en TEST hay que correr también `refresh-wolf-site.sh`.

**Pruebas:** `workshop-tercera-vuelta.integration.test.ts` y `photo-errors.test.ts`.
