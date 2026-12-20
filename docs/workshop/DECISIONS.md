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

### 19 dic 2026 · Revisión F1 en la rama completa

Se confirmaron los siete hallazgos en 146ad0f. La frecuencia de la diferencia de IVA y el formato efectivo de los registros del servidor no se midieron. La cotización redondea por bloque y cada adicional con requestKey de forma independiente. Conservamos ambos importes y rechazamos discrepancias ajenas a ese redondeo.

El documento del emisor verificado queda identificado incluso si las descargas o el total fallan. Si el total difiere, se permite consultar o cancelar con el mismo ID y UUID, sin reenviar, publicar archivos ni alterar el importe de Caja. Un emisor inactivo permite consultar, nunca emitir. La cancelación rechazada por 400/422 requiere confirmar vigencia y ausencia de solicitud por GET antes de liberar el motivo. Si había diferencia de total, vuelve a INCIERTA para conservar esa alerta. Timeout, conflicto y fallos del servicio mantienen la solicitud pendiente.

Bloqueo provisional de devoluciones y cancelación de orden con factura ENVIANDO, INCIERTA, TIMBRADA o CANCELACION_PENDIENTE bajo el bloqueo de la orden. **Revisar con contador** cuándo exigir cancelación, sustitución o nota de crédito. La configuración de Nginx de staging omite el acceso a descargas fiscales en su registro. Antes de activar, comprobar además registros de errores, aplicación, proxies externos y telemetría. No se modificó ningún servidor.

### 19 dic 2026 · F2

El proveedor simulado y el doble de persistencia existen solo en pruebas. El recorrido automático invoca las acciones y rutas privadas con su control de acceso. No se incorpora ningún modo de suplantación ni se habilita la emisión.

### 19 dic 2026 · F3a, tarjeta por factura

Caja conserva TARJETA. La vista previa pide crédito (04) o débito (28) por operación y guarda la forma predominante en el documento. No usa el valor de la configuración histórica del emisor. En pagos mixtos con empate se mantiene el bloqueo. Revisar con contador los pagos que combinan varias tarjetas y las clasificaciones propuestas. Fuente consultada para los códigos de tarjeta, [SAT, RMF 2026, página 255](https://www.sat.gob.mx/minisitio/NormatividadRMFyRGCE/documentos2026/rmf/rmf/RMF_2026-DOF-28122025.pdf#page=255). Validar el catálogo vigente antes de emitir.

### 19 dic 2026 · F3b, documentos de prueba

Se mantiene el CHECK de ingreso PUE. Una migración aditiva crea WorkshopFiscalSimulation y WorkshopFiscalLink con relaciones compuestas por organización, identidad única por operación y registro inmutable de quién confirmó, cuándo y qué vio. Los identificadores son UUID simulados. Solo dueño activo de Wolf con la misma compuerta de sandbox. No hay folio ni timbrado PAC. Se recalcula antes de confirmar, con bloqueo de órdenes en orden estable. Un reintento de la misma revisión devuelve el documento existente. Probar solo en bases desechables. Una simulación confirmada reserva la orden para evitar duplicidad y bloquea devolución y cancelación. No usar datos operativos.

PPD usa saldo positivo, crédito explícito, receptor confirmado y la forma 99 como propuesta para revisión. El complemento se prepara en orden de fecha e ID, por movimiento de ingreso. Se bloquean egresos y avisos abiertos. Se registra el abono aplicado, no una nueva venta. Revisar con contador los abonos anteriores al comprobante, vencimiento, impuestos del complemento y cobros mixtos. Fuentes del SAT consultadas, [complemento de pagos](https://wwwmat.sat.gob.mx/consultas/92764/comprobante-de-recepcion-de-pagos), [Anexo 20](https://wwwmat.sat.gob.mx/consultas/35025/formato-de-factura-electronica-%28anexo-20%29) y [ejemplo de parcialidades](https://www.sat.gob.mx/minisitio/Factura/documentos/Guia_llenadoCFDI_DPA.pdf#page=45). El ejemplo de DPA solo ilustra los campos de saldo.

### 19 dic 2026 · F3c, anticipos

El campo anticipo de una orden agrega cobros y no acredita por sí solo un anticipo fiscal. La simulación exige un ingreso real de la orden de prueba, receptor, confirmación expresa de que faltaba definir el servicio o precio al cobrar y justificación. Se permite un anticipo por orden y aplicaciones parciales sobre la misma operación ya pagada. No se generan movimientos adicionales. Revisar con contador el soporte histórico, el método de aplicación, tratamiento de IVA, claves SAT, remanentes entre órdenes y CFDI vinculados. No se asignan claves ni relaciones fiscales dudosas. Fuente consultada, [SAT, guía de llenado, apéndice de anticipos](https://www.sat.gob.mx/cs/Satellite?blobcol=urldata&blobkey=id&blobtable=MungoBlobs&blobwhere=1461173536663&ssbinary=true#page=72).

### 19 dic 2026 · F3d, nota de crédito

La simulación exige factura de ingreso timbrada en sandbox, emisor y UUID correspondientes, motivo e importe. Hereda receptor y prorratea el IVA acumulado sobre el total de origen, sin excederlo. No devuelve dinero ni cambia el estado de la factura. Se bloquea cancelar el ingreso mientras exista una nota simulada. Revisar con contador la procedencia, relación SAT, impuestos por concepto y notas sobre PPD. Fuente consultada, [SAT, esquema de cancelación y nota de crédito, página 31](https://www.sat.gob.mx/minisitio/Factura/documentos/Esquema_de_cancelacion_de_CFDI_2026.pdf#page=31).

### 19 dic 2026 · F3e, global al público en general

El ejercicio usa un día de entrega ya cerrado según la zona horaria de la organización y una sola global por organización y día. Toma de una a cien órdenes entregadas, pagadas, sin crédito, solicitud individual, factura, simulación anterior, devolución ni aviso pendiente. No trunca el corte si hay más. Una segunda tarjeta sin clasificar detiene la agrupación. Las órdenes y sus importes se vuelven a verificar bajo bloqueo al confirmar la revisión. La global muestra folios e importes por operación y omite la identidad de los clientes individuales.

El nombre y RFC genéricos identifican el escenario de público general. Régimen 616 y uso S01 son propuestas editables del ejemplo del SAT, **revisar con contador**. No se supone CP de expedición. El ejemplo es de otro giro y no acredita la configuración del taller. Fuentes consultadas, [SAT, comprobantes de operaciones con el público en general](https://wwwmat.sat.gob.mx/cs/Satellite?c=Articulo&childpagename=SatTyR%2FArticulo%2FSAT_LandingArticulo&cid=1462228890959&packedargs=d%3DTouch&pagename=TySWrapper) y [ejemplo del receptor genérico del SAT, página 15](https://wwwmat.sat.gob.mx/cs/Satellite?blobcol=urldata&blobkey=id&blobtable=MungoBlobs&blobwhere=1461176320290&ssbinary=true#page=15).

Preguntas para Reynol y el contador antes de ampliar el piloto

- ¿Qué periodicidad, fecha de operación, zona de corte y emisor corresponden al taller? ¿Cómo atender una solicitud individual posterior al cierre?
- ¿Qué datos del receptor, claves por concepto, impuestos y forma de pago se validan? ¿Cómo conciliar diferencias de centavos con el PAC y clasificar varias tarjetas sin evidencia histórica?
- ¿Cómo se distinguen abonos, anticipos y pagos de crédito? ¿Qué documentos y relaciones respaldan aplicaciones, notas, cancelaciones o sustituciones? ¿Cómo se corrigen los ejercicios sin perder su historial?

## 19 dic 2026 · Revisión de F1 a F3, decisiones vigentes

Estas decisiones sustituyen los bloqueos descritos en F3b y F3d y el receptor editable de F3e. **Aplicar las migraciones antes de publicar código, incluso con facturación apagada.** Tras la fiscal de F1 van `20270102090000_workshop_fiscal_simulations` y `20270103090000_workshop_simulation_void`. La segunda añade tres columnas opcionales y exige datos de anulación completos si existen. No reescribe registros. En esta revisión Caja ya no consulta simulaciones, aunque sigue consultando las facturas de F1. El cliente y las consultas fiscales deben encontrar el esquema completo. Ver [ensayo de actualización](FACTURACION_F3.md).

- **A · Redondeo.** Caja y la orden conservan su cálculo histórico. La proyección provisional para el PAC usa exclusivamente cantidad, precio sin IVA y tasa de los conceptos enviados. Suma en decimal sin redondeos intermedios y redondea el total al centavo, con mitades hacia arriba. Se exige igualdad antes de guardar la vista previa y antes de emitir. El origen de cada línea no interviene en la proyección. Se compara también el total recibido con el importe local. Con respuesta incierta se consulta primero y se conserva la identidad. El ejemplo de 100.03 dos veces reproduce el problema. La frecuencia de la muestra aleatoria del informe no se extrapola al taller. Falta confirmar la hipótesis con Facturapi.
- **B · Simulaciones.** PPD, complemento, anticipo y aplicación, nota y global se limitan a ejercicios locales sin validez fiscal. Ningún vínculo simulado condiciona el PUE, su cancelación, una devolución o el cierre de la orden. Las facturas en envío, inciertas, timbradas o pendientes de cancelación mantienen su protección. Las simulaciones activas sí evitan duplicados entre ellas. El propietario puede anular en orden inverso, con motivo, usuario y fecha. Se conserva lo confirmado y sus vínculos, se archiva la clave de operación y se invalida la vista previa anterior. Si cambia Caja, el ejercicio histórico no se actualiza automáticamente.
- **C · Cancelación.** Un estado ausente o desconocido en la consulta inicial deja la factura sin cambios y permite reintentar. Una solicitud anterior conserva su motivo si la respuesta es incierta. Tras 400, 404 o 422 del envío se verifica el mismo documento. Con vigencia confirmada y estado `none` se registra el rechazo y se libera el motivo. Se conserva INCIERTA cuando ya difería el importe. Un 409, 429, 5xx o pérdida de conexión no demuestra rechazo. El 404 por sustituto citado en la revisión es una posibilidad sin confirmar.
- **D y E · Corte.** La [guía de factura global del SAT](http://omawww.sat.gob.mx/tramitesyservicios/Paginas/documentos/Guia_llenado_CFDI_global.pdf) y el [ejemplo del receptor](https://wwwmat.sat.gob.mx/cs/Satellite?blobcol=urldata&blobkey=id&blobtable=MungoBlobs&blobwhere=1461176320290&ssbinary=true#page=15) orientan la simulación. Se usa el CP configurado del emisor como lugar de expedición, régimen 616 y uso S01. Se muestran folios con causa y exclusiones antes de confirmar. Se avisa al exceder las 24 horas desde el cierre local del día. La [RMF 2026 compilada, regla 2.7.1.21](https://wwwnp.sat.gob.mx/minisitio/NormatividadRMFyRGCE/documentos2026/rmf/compiladas/Compilado_Tercera_Modificacion_a_la-Resolucion_Miscelanea_Fiscal_para_2026.pdf#page=138) contempla una opción para operaciones a plazos. El informe la presenta como mandato universal. Por prudencia, la simulación bloquea PPD individual y sus complementos con el RFC genérico nacional y aparta crédito del corte. Revisar con contador el régimen aplicable, la fecha de acumulación y los pagos posteriores. Para rehacer un corte simulado se anula y se prepara otro.
- **F · Complementos.** Solo se simula IVA 16 % con objeto 02. La diferencia entre el IVA proporcional acumulado antes y después del cobro absorbe centavos en la última parcialidad. Se presenta base, IVA, saldo y el quinto día natural del siguiente mes local. Un abono anterior al PPD genera aviso. Revisar con contador su procedencia y el desglose por documento antes de cualquier ampliación. Véanse la [guía de Pagos 2.0](https://wwwmat.sat.gob.mx/cs/Satellite?blobcol=urldata&blobkey=id&blobtable=MungoBlobs&blobwhere=1461175070885&ssbinary=true#page=14) y la [regla 2.7.1.32](https://wwwmatnp.sat.gob.mx/articulo/22029/regla-2.7.1.35).
- **G y H · Alcance.** La simulación diaria incorpora periodicidad, mes, año y una Venta por folio con cantidad 1, 01010101 y ACT. El escenario de anticipo incluye 84111506 y ACT, con relación 07 y forma 30 en la aplicación. La nota ensaya PUE y relación 01 con forma editable, conforme al escenario de los [apéndices del SAT](https://www.sat.gob.mx/cs/Satellite?blobcol=urldata&blobkey=id&blobtable=MungoBlobs&blobwhere=1461173536663&ssbinary=true#page=63). Revisar con contador si corresponden esos procedimientos. La vista previa identifica las claves y unidades predeterminadas por concepto. Se pueden configurar por emisor o clasificar en la orden antes de preparar. Los documentos anteriores carecen de ese dato y se advierte en pantalla. Las fechas de cobro usan la zona del taller.

Reynol debe confirmar el CP efectivo de expedición, día de corte y evidencia de crédito o débito. Revisar con contador la diferencia de centavos, las claves de servicio y refacción, abonos previos, anticipos, notas y el tratamiento de solicitudes y pagos posteriores al corte. Mantener la función apagada hasta validar el ensayo y el redondeo. Este cambio no autoriza emisión real.

## U2 · Decisiones operativas provisionales del 19 de diciembre de 2026

Reynol puede cambiar estos criterios. Las decisiones fiscales siguen reservadas al contador.

- Una compra, abono o cotización manual conserva un UUID de intento por organización, persona y operación en este navegador. El abono usa la identidad de la cotización vinculada de forma única a su orden, incluso al convertirla. Solo se guarda la clave en el navegador. Se recupera el resultado desde el servidor. Otro movimiento requiere una acción expresa. El mismo proveedor y folio produce un aviso que permite continuar. Borrar el almacenamiento local o cambiar de dispositivo pierde esa referencia. Comprobar el historial en ese caso.
- Solicitud, recepción y diagnóstico se cotejan con las versiones leídas. Una captura en conflicto se mantiene en la pestaña. La recepción permite traer los campos cambiados por otra persona y revisar diferencias. Los selectores de compras, cotización y adicionales buscan por código o nombre dentro del taller en páginas de 20.
- En el borrador se completan las placas y el kilometraje. Se permite emitir con «Sin placas» si hay motivo y VIN u otra identificación única en el taller. «Odómetro no legible» requiere motivo. Las excepciones se guardan con la cotización y el usuario. El PDF muestra la situación y la identificación, sin motivos internos. No se rellena una lectura desconocida con cero. P1-14 permite el ingreso sin lectura con marca y motivo. Si la lectura ya está disponible al entregar, se registra en la salida sin reconstruir el ingreso.
- Para aprobación, elegir el medio sin valor inicial. WhatsApp requiere referencia o fecha. Llamada o autorización presencial exige nombre, fecha, hora y nota. Sugerir confirmación por WhatsApp.
- Solo dueño o administrador corrige un aviso de pago descartado o un crédito autorizado, con motivo y conservación del registro anterior.
- Para avanzar desde recepción exigir lectura o ilegibilidad, combustible, daños o declaración expresa de que no hay daños, objetos de valor y una foto. En entrega declarar expresamente cuando no se sustituyeron piezas.

### U2 · P1-14 y lectura de ingreso ausente

La autorización posterior del coordinador permite quitar la obligatoriedad de WorkshopWorkOrder.kilometrajeIngreso sin alterar lecturas históricas. Primero 20270105094000 agrega una marca, un motivo y un CHECK que se exige a toda escritura nueva sin escanear el histórico (NOT VALID). La migración 20270105094100 contiene exclusivamente DROP NOT NULL. Según [PostgreSQL 16, ALTER TABLE](https://www.postgresql.org/docs/16/sql-altertable.html) y [ATExecDropNotNull en PostgreSQL 16](https://github.com/postgres/postgres/blob/REL_16_STABLE/src/backend/commands/tablecmds.c), la relajación cambia metadatos, sin conversión ni reescritura. Requiere bloqueo exclusivo. Programar una ventana breve y verificar el fichero físico en nube. No se ejecutó localmente.

El ingreso nulo exige marca y motivo. Conversión los copia de la cotización si sigue faltando la lectura. Recepción exige el mismo par cuando se desconoce el dato. El PDF de orden lo señala. Entrega compara con ingreso solo si hay lectura y una nueva lectura real actualiza la ficha. Próximo servicio y recordatorios usan el kilometraje actual del vehículo, que ya distingue null. Las recomendaciones por distancia solo vencen si se conoce la lectura. No hay consumidores directos de kilometrajeIngreso en reportes, exportaciones o n8n en esta revisión del repositorio. Integraciones externas sin comprobar.

**Reversa.** Detener escrituras. Antes de volver a una versión que espera un entero, identificar y resolver las filas nulas con lecturas documentadas y conservar el registro de la excepción. Si no hay evidencia, no retroceder a ese cliente. No sustituir por cero, por lectura de salida ni por un cálculo. Verificar cero filas nulas antes de restaurar la obligación en una migración supervisada. No editar el historial de Prisma ni eliminar columnas.

Ensayo opcional de la transición en una base desechable nueva. Ejecutar con el mismo entorno local de la nube descrito en PROGRESS y con el código de P1-14 o posterior.

```bash
set -euo pipefail
createdb ux_odo_test
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/ux_odo_test
tmp=$(mktemp -d)
cp prisma/schema.prisma "$tmp/"
mkdir "$tmp/migrations"
cp prisma/migrations/migration_lock.toml "$tmp/migrations/"
for mig in prisma/migrations/2*; do
  [[ "$mig" < prisma/migrations/20270105094100 ]] && cp -r "$mig" "$tmp/migrations/"
done
npx prisma migrate deploy --schema "$tmp/schema.prisma"
file_id() { psql -XAt "$DATABASE_URL" -c "SELECT pg_relation_filenode('\"WorkshopWorkOrder\"'::regclass)"; }
before=$(file_id)
npx prisma migrate deploy
test -n "$before" && test "$before" = "$(file_id)"
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -c 'ALTER TABLE "WorkshopWorkOrder" VALIDATE CONSTRAINT "workshop_arrival_mileage"'
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -c 'SELECT id, "motivoOdometro" FROM "WorkshopWorkOrder" WHERE "kilometrajeIngreso" IS NULL'
```

### U2 · Revisión posterior a los P0 y decisiones provisionales

- **Reintentos.** Si el mismo autor cambia el contenido tras una respuesta perdida, se muestra lo registrado, se conserva el formulario y solo «Guardar esta como otra» reserva otra clave. Abrir el resultado permite comparar en otra pestaña. Una revisión de cotización tiene su propia clave por cotización de origen. Un cambio de clave al recuperar el abono elimina el recibo anterior de esa vista. Se espera a terminar la recuperación antes de aceptar datos. Se mantienen dos limitaciones opcionales de la revisión. M4 conserva el último recibo hasta elegir explícitamente otra operación. M6 exige almacenamiento local disponible. Un vencimiento automático o un segundo almacén sin coordinación pueden hacer perder la referencia de un cobro incierto. Ante almacenamiento bloqueado, revisar el historial y habilitarlo en el navegador original.
- **Autos.** Placa, VIN e identificación alterna se comparan en el taller sin espacios, guiones ni diferencias de mayúsculas. Las acciones de alta y de identificación serializan la comprobación por organización. Las escrituras externas deben seguir la misma regla. La ficha sin identificador previo muestra su ID interno como referencia de ficha. Ese ID no se captura como placa ni sustituye la identificación que se exige para emitir. Al asignar el primer folio se descartan las excepciones que hayan dejado de aplicar. Se mantienen las de documentos ya emitidos.
- **Recepción.** Si ambas personas modificaron la misma respuesta hay que escogerla antes de combinar. Se elige en conjunto la lectura con su motivo y los daños con su declaración. Confirmar «No se sustituyeron piezas» deja constancia separada de la devolución o retención de piezas. Una salida sin lectura también requiere motivo.
- **Citas.** Una cancelación contrasta organización, inicio, fin y estado con la ficha vista. Tanto el botón como el selector requieren confirmación. El aviso al cliente, cuando corresponde, se registra dentro de la misma transacción que el cambio. Se conservan los permisos y el control de solicitud incorporados desde 74ff814.
- **Mecánico.** La propuesta interna se crea desde Órdenes con una referencia escrita del auto, conceptos, cantidades y unidades. No se enlaza automáticamente usando ese texto. Administración comprueba el vehículo, selecciona la ficha y las piezas y completa los precios desde Cotizaciones. El vínculo a la propuesta se crea una sola vez. El rol AGENT queda fuera de la descarga e impresión del PDF con precios, incluso por enlace directo. El mecánico solo recibe identificador, título y estado del intento técnico. Sus propios avisos de dinero recibido siguen visibles en sus órdenes. Los permisos de emisión, envío y conversión siguen reservados a los roles financieros existentes.
- **Despliegue.** Aplicar todas las migraciones antes de publicar la aplicación, incluso con facturación apagada. Ocho de U2 y dos de Citas incorporadas por la unión respecto a e4f6151. La excepción a la regla aditiva sigue limitada a quitar NOT NULL en la migración separada y con la reversa documentada arriba.
