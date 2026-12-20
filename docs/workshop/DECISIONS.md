# Decisiones

- Realty es el patrón técnico comprobado. Contractors aún no existe y queda fuera de este trabajo, conforme a la aclaración del usuario.
- El código actual usa Next.js 16, no la versión 15 mencionada en el prompt.
- El ejemplo de cotización muestra netos que suman $3,793.11, frente al subtotal declarado de $3,793.10. El motor toma el total bruto $4,400 como referencia, deriva $3,793.10 netos y distribuye el centavo de ajuste en la última línea con importe positivo. Es una prueba de formato, no una orden real.
- La tarifa de $1,999 mensual para Taller Wolf es tentativa y no se codifica como precio contratado; fecha de inicio pendiente.
- No se crea usuario mecánico ni se inventan costos, precios o fotografías.
- El ZIP v8 entregado después de la especificación inicial es la fuente para el sitio web. Sustituye la propuesta anterior de una sola página y nueve servicios en la web; incluye nueve páginas y once servicios. El logotipo limpio del ZIP ya está en `sites/taller-wolf/v8/` y en `public/`. No se usa la imagen con puntos.
- Los HTML y el diccionario inglés se regeneran desde `sites/taller-wolf/herramientas/paginas-v8.js`; `assets/app.js` conserva las interacciones editables. El formulario guarda un Lead y una solicitud en CRM. WhatsApp queda como opción directa. El sitio de prueba consume el endpoint por el mismo origen y el servidor fija la organización.
- La revisión general de seis meses es una sugerencia interna derivada de la última entrega. No se enviará nada hasta tener reglas, historial, consentimiento vigente, control de duplicados y un canal verificado. n8n solo entregará los mensajes; ReymenApp decidirá qué y cuándo enviar.
- Costo y precio de venta de refacciones permanecen separados. La utilidad de la cotización es estimada hasta conciliar el costo efectivamente consumido por orden.
- A petición posterior del usuario, placas y kilometraje son opcionales **en la solicitud pública**. Se conservan como requisitos al convertir la solicitud en vehículo completo para cotizar, junto con el VIN; no se inventan valores faltantes. Marca y modelo usan sugerencias buscables compartidas entre web y Workshop y aceptan texto libre para vehículos no listados.
- Realty sigue siendo el patrón de permisos, tenant y navegación, pero Taller Wolf solicitó acentos rojos en su módulo. Encabezado, pestaña activa, enlaces y acciones principales de Workshop usan la paleta negro/rojo de su identidad; los colores que representan ingresos o errores conservan su significado.
- El PDF del cliente para la organización configurada como Taller Wolf usa su logo limpio exacto en el encabezado y una silueta tenue derivada del mismo archivo como marca de agua. El archivo maestro no se modifica. Otras organizaciones con Workshop mantienen el PDF genérico. Costos y utilidad nunca entran al contrato de datos del PDF.
- El nombre del PDF de Taller Wolf se forma con los datos reales `cotizacion-servicio-marca-modelo-año-tallerwolf.pdf`; el folio oficial permanece visible dentro. Sin año registrado se omite esa parte, sin inventarlo. Las notas del formulario se etiquetan como visibles para el cliente.

## 27 nov 2026: vínculo entre solicitud y cotización

Para distinguir de forma durable las solicitudes pendientes de las cotizadas, se permite una relación opcional y única `WorkshopQuote.requestId`. Para Descartar se conservan la solicitud y el Lead y se marca `discardedAt`/`discardedById`. Es una excepción aditiva y mínima al pedido de no modificar el modelo: sin estos campos no era posible cumplir el contador, la persistencia del descarte y el vínculo con el Lead tras reintentos. No se agregan estados de cotización. El requisito de VIN y kilometraje aplica al PDF con folio, no al alta del vehículo ni al borrador. Un Lead fusionado se re-vincula solo si hay exactamente un candidato activo por teléfono dentro de la organización.

## 27 nov 2026: IVA opcional por cotización

El nuevo booleano `incluyeIva` está en `WorkshopQuote` y tiene default `true` a nivel de base y Prisma, de modo que las cotizaciones anteriores mantienen su cálculo. No se almacena precio bruto como neto. La orden deriva la opción de su cotización original; las líneas autorizadas después de convertir respetan esa misma opción. Una solicitud de factura con IVA apagado genera advertencia visual y permite continuar, según instrucción del cliente. El PDF sin IVA omite el renglón de impuesto y etiqueta explícitamente el total.

## 18 dic 2026: respuestas de Reynol (facturación, IA y mensualidades)

Respuestas que Reynol le dio a Lance. Siguen pendientes de confirmar los datos que se indican.

- **Facturación:** se hará con un proveedor de timbrado (PAC), probablemente **Facturapi**; podría ser otro. Coincide con el adaptador de `codex/workshop-fiscal-sandbox` (Facturapi detrás de `FiscalProvider`, que permite cambiar de proveedor). Faltan la cuenta live, el CSD del taller y la revisión del contador.
- **Chat con IA en la web y en WhatsApp:** no se construye un chat nuevo. ReymenApp ya tiene el **módulo de agentes de IA** (WhatsApp, Messenger, chat web y correo), donde cada conversación la lleva una persona o se delega al agente. El trabajo de Wolf es configurar y conectar ese módulo: el chat web en `tallerwolf.com`, el número de WhatsApp y el flujo de citas con autorización del dueño (`CHAT_IA_CITAS_DISENO.md`). Así, ese diseño se vuelve una extensión del módulo existente, no una pieza aparte.
- **Modelo de IA:** según Reynol, en producción se usa un modelo Sonnet por API, con la clave en el `.env` del servidor. No son modelos gratuitos: lo paga la cuenta de la empresa. En TEST, `AI_DRAFT_PROVIDER=mock` y `ANTHROPIC_API_KEY` vacía. Probar el agente real en TEST necesita que Reynol decida si TEST lleva una clave (con un límite de gasto) o si se prueba con el modo simulado.
- **Mensualidades:** Reynol confirma que **producción ya genera las mensualidades**. Lance tiene luz verde para dejar configurados los precios de los planes también en producción. Hacerlo implica precios **live** en Stripe y ligarlos en `app.reymen.mx` → Admin → Planes. Es un cambio en producción: va paso a paso, sin mezclar claves test/live y sin tocar a Wolf hasta definir qué paga.
- Sin respuesta todavía: lo de subir la INE a Stripe (verificación de la cuenta live), el número de WhatsApp y el teléfono del dueño, qué paga Wolf, los datos fiscales, el aviso de privacidad, los borradores sin precio y el logotipo.

## 19 dic 2026: chat de tallerwolf.com

- Se usa el endpoint público existente con la organización decidida por el servidor según el origen. No hay otro servidor de chat ni identificadores de organización en el sitio.
- En Wolf, Sugerir significa que la IA no contesta al visitante. El endpoint sí contesta en Sugerir para reymen.mx; ese comportamiento se conservó y queda por decidir si se iguala.
- El teléfono del chat no está verificado. Se guarda en el contacto de esa sesión (llave `webchat:<sesión>`), sin unir ni modificar clientes existentes; los duplicados se fusionan desde el CRM.
- El visitante anónimo no crea contacto. `processConversationEvent` recibe dos opciones apagadas por defecto (`anonymous`, `answeredByCaller`); los demás canales y negocios no cambian.
- En el chat de Wolf la IA solo clasifica; el visitante lee textos aprobados. Filtrar texto libre no tenía fin: siempre aparecía otra frase que prometía una cita. A cambio, el chat contesta menos y pasa más conversaciones a una persona. El Rulebook no influye en este chat: para cambiar una respuesta se edita el catálogo, junto con el sitio.
- Una pestaña o un reintento atrasados no cambian el WhatsApp. La persona ve la terminación del vigente y confirma; el número sin confirmar queda anotado en el Inbox.
- Tope de 240 mensajes por hora para todo el chat de Wolf y de 40 por visitante (IPv6 agrupado por /64), además de los límites por IP y sesión. Son valores provisionales.

## 19 dic 2026: citas del chat con autorización

- El diseño proponía guardar la solicitud como Agendada. Se agregó un estado propio, `PENDING_APPROVAL`: todo lo que ya filtraba por Agendada o Confirmada la excluye sin cambios, y solo el bloqueo de horarios la incluye de forma explícita. Es más difícil que una pantalla futura la trate como cita en firme.
- El historial de la solicitud está en la bitácora de auditoría, con la versión y las horas de antes y después. No se creó otra tabla de eventos.
- Aceptar la hora propuesta confirma la cita. El diseño sugería una segunda autorización; se omitió porque el dueño ya eligió esa hora.
- Una solicitud rechazada, retirada o vencida no se reactiva: el cliente ya recibió esa respuesta. Se crea una cita nueva.
- Una solicitud abierta por sesión de chat, para que una persona no aparte varios horarios.
- Con el plan de contactos lleno no se aparta la cita; el chat ofrece dejar el WhatsApp, que sí queda como pendiente.
- Para que el cliente vea la respuesta si cierra la pestaña, el navegador guarda el identificador de la sesión (`tw-appt`) hasta un día después de la cita. En un equipo compartido, quien abra el chat puede ver y cancelar esa cita.

Decisiones provisionales del 19 dic 2026, tomadas a petición del usuario para cerrar una versión usable. Reynol puede cambiarlas:

- El gerente también autoriza citas: el cliente no debería esperar a que el dueño deje el auto que está revisando.
- `agendar.html` y SmartCard siguen como Agendada, sin autorización previa; el taller las confirma en Citas.
- El plazo son 2 horas corridas, también con el taller cerrado. Solo dispara un aviso al cliente; no cancela nada.
- La hora que propone el taller queda confirmada cuando el cliente la acepta, sin una segunda autorización.
- WhatsApp será con Twilio, que ya tiene flujo en n8n. Falta el número.
- TEST sigue en modo simulado, sin clave de IA.

## 19 dic 2026: avisos de citas por WhatsApp

- **El aviso al dueño lleva siempre un enlace a la app; decidir dentro de WhatsApp es un interruptor aparte y apagado.** La clave del botón impide falsificarlo, reenviarlo o usarlo tarde, pero no comprueba quién tiene el teléfono en la mano. La app sí pide iniciar sesión.
- **El número y el usuario que autoriza se fijan en el servidor**, no en la base ni en n8n. El permiso se comprueba en cada respuesta.
- **«Proponer otra hora» abre la app**, porque hay que elegir un horario libre. El texto escrito nunca decide.
- **Siempre plantilla, también dentro de las 24 horas:** un solo camino, sin depender de cuándo escribió el cliente por última vez.
- **Ante la duda, no se repite un aviso.** Si se corta la conexión no se sabe si salió; es mejor que una persona escriba a que el cliente reciba dos mensajes.
- **La BAJA manda sobre cualquier casilla.** El número que se escribe en el chat no está verificado; solo quien tiene ese WhatsApp puede levantarla, con ALTA.
- **«Atendida» y «No asistió» no se mandan por WhatsApp:** se dicen en el chat. Cuestan un mensaje y no ayudan al cliente.
- **Tres interruptores separados** (dueño, cliente y botones), para encender y apagar cada uno sin afectar a los demás. En TEST no sale nada.
- **El contacto con una cita en pie no cambia desde el chat.** Puede ser otra persona en el mismo navegador; el equipo ve la nota y decide.

## 19 dic 2026 — F1, integración fiscal de Wolf

- Partimos de `e259d73` e integramos `5022772` por merge. Reventa conserva las 14 migraciones y el esquema de la rama de TEST. Su última migración es `20261229090000_resale_reply_versions`. La fiscal pasa al final como `20261230090000_workshop_fiscal_sandbox`. La fecha sirve para ordenar los archivos.
- `072f73f` introdujo `20261218090000_workshop_fiscal_sandbox`. El historial de la rama fiscal documenta PostgreSQL desechable y su workflow crea una base por ejecución. Solo esa rama remota contenía dicho commit al revisar. No encontramos evidencia de aplicación persistente y no tenemos inventario de bases. Por eso cambiamos solo el nombre del directorio y conservamos el SQL byte por byte, SHA-256 `47770cc47e292000910e56c97bf0e799697ce93e4f5cd5a81766dc83fbce3f9a`.
- **Antes de cualquier deploy**, consultar el historial. Si ya figura el nombre anterior, Prisma podría repetir el DDL. Recrear las bases desechables o ensayar la conciliación manual del nombre en una copia según [el procedimiento F1](FACTURACION_F1.md). Ante una base persistente, detenerse, respaldar, validar restauración y esquema, y solicitar revisión del responsable de base antes de autorizar un cambio de historial. No registrar un éxito ficticio ni borrar filas. Revisar en copia representativa el tiempo y bloqueo del índice único de Customer.
- El MVP sigue con facturación externa. La función queda apagada por defecto. Solo el propietario activo de Wolf en sesión directa puede operar en sandbox. Para compartir, el proxy delega exclusivamente GET de PDF o XML con token no vacío. La ruta conserva la validación de firma, organización, factura, formato y vigencia de hasta 15 minutos. Ocultar el token en registros y capturas.
- Reynol debe confirmar proveedor, emisores y alcance PUE. Claves SAT, unidades, impuestos, cobros mixtos, tarjeta, operaciones históricas y criterios de cancelación y sustitución quedan como «revisar con contador». Sin aprobación para timbrado externo ni uso real.
